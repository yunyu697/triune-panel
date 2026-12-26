// Package proc 管理内核子进程：启动、停止、重启、日志环形缓冲。
package proc

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"syscall"
	"time"
)

const logRingSize = 500

type procInfo struct {
	cmd     *exec.Cmd
	logFile *os.File
	logBuf  []string
	workDir string
	started time.Time
	// exited 由 Wait goroutine 在回收后置位。只用 Signal(0) 判活不够：
	// 进程刚死、还没被 Wait 回收时是僵尸，Signal(0) 照样返回 nil，
	// 于是「启动即退出」在健康检查窗口里会被误判成存活。
	exited bool
	mu     sync.Mutex
}

type Manager struct {
	mu    sync.Mutex
	procs map[string]*procInfo
}

func NewManager() *Manager {
	m := &Manager{procs: map[string]*procInfo{}}
	go m.watchLogs()
	return m
}

// watchLogs 每 5 分钟检查一次在管内核的日志体积。
//
// 只在 Start 时检查不够：内核连续跑一个月、中间没人点「应用配置」，日志
// 照样能涨到几个 G。轮转本身对运行中的进程安全（O_APPEND 句柄 + 清零）。
func (m *Manager) watchLogs() {
	t := time.NewTicker(5 * time.Minute)
	defer t.Stop()
	for range t.C {
		m.mu.Lock()
		dirs := make([]string, 0, len(m.procs))
		for _, p := range m.procs {
			p.mu.Lock()
			running := p.workDir != "" && !p.exited
			dir := p.workDir
			p.mu.Unlock()
			if running {
				dirs = append(dirs, dir)
			}
		}
		m.mu.Unlock()
		for _, d := range dirs {
			_, _ = rotateLog(d)
		}
	}
}

// Start 启动内核进程（若已在运行则先停止）。
func (m *Manager) Start(name, binPath, cfgPath, workDir string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.stopLocked(name)

	// 统一转绝对路径：内核进程的 cwd 会被切到 workDir，
	// 相对路径会导致内核读不到配置（真实踩过的坑）
	if abs, err := filepath.Abs(binPath); err == nil {
		binPath = abs
	}
	if abs, err := filepath.Abs(cfgPath); err == nil {
		cfgPath = abs
	}
	if abs, err := filepath.Abs(workDir); err == nil {
		workDir = abs
	}

	if _, err := os.Stat(binPath); err != nil {
		return fmt.Errorf("core binary not found: %s", binPath)
	}
	_ = os.MkdirAll(workDir, 0o755)

	logPath := logPathOf(workDir)
	// 上次运行留下的日志可能已经很大（重启不清空、一直追加）。开新进程前
	// 先收敛一次，失败不阻断启动——限制日志不该阻止内核跑起来。
	_, _ = rotateLog(workDir)
	logFile, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	cmd := exec.Command(binPath, RunArgs(name, cfgPath, workDir)...)
	cmd.Dir = workDir
	cmd.Stdout = logFile
	cmd.Stderr = logFile
	if err := cmd.Start(); err != nil {
		logFile.Close()
		return fmt.Errorf("start %s: %w", name, err)
	}
	p := &procInfo{cmd: cmd, logFile: logFile, workDir: workDir, started: time.Now()}
	go func() {
		_ = cmd.Wait() // 进程退出后保留信息供状态查询
		p.mu.Lock()
		defer p.mu.Unlock()
		p.exited = true
		if p.logFile != nil {
			p.logFile.Close()
			p.logFile = nil
		}
	}()
	m.procs[name] = p
	return nil
}

func (m *Manager) stopLocked(name string) {
	p, ok := m.procs[name]
	if !ok {
		return
	}
	if p.cmd.Process != nil {
		_ = p.cmd.Process.Kill()
		_, _ = p.cmd.Process.Wait()
	}
	p.mu.Lock()
	if p.logFile != nil {
		p.logFile.Close()
		p.logFile = nil
	}
	p.mu.Unlock()
	delete(m.procs, name)
}

func (m *Manager) Stop(name string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.stopLocked(name)
}

// StopAll 停掉所有在管的内核。
//
// exec 换进程映像前必须调用：exec 只换自己，子进程原样留着，而新进程的
// Manager 是空的——那些内核会变成没人认领的孤儿，端口一直占着，
// 之后每次「应用配置」都死在端口预检上（见 reap.go 的说明）。
func (m *Manager) StopAll() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	var names []string
	for name := range m.procs {
		names = append(names, name)
		m.stopLocked(name)
	}
	return names
}

func (m *Manager) Restart(name, binPath, cfgPath, workDir string) error {
	return m.Start(name, binPath, cfgPath, workDir)
}

// Status 返回 (运行中, 启动时间或零值, 错误)。
func (m *Manager) Status(name string) (bool, time.Time) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.statusLocked(name)
}

// statusLocked 是 Status 的无锁版本，供已持 m.mu 的调用方使用。
//
// 必须共用同一份判活逻辑：RunningCores 曾经持着 m.mu 又去调 Status，
// 而 Status 内部再 Lock 同一把非重入的 sync.Mutex——一次 /metrics 采集
// 就会把整个内核管理器永久卡死，之后所有「应用 / 停止 / 重启」都阻塞在这里，
// 界面既不报错也没有任何进展。
func (m *Manager) statusLocked(name string) (bool, time.Time) {
	p, ok := m.procs[name]
	if !ok {
		return false, time.Time{}
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	// 已经 Wait 回收过：确定死了，不必再看 Signal。
	if p.exited || p.cmd.Process == nil {
		return false, time.Time{}
	}
	if p.cmd.Process.Signal(syscall.Signal(0)) != nil {
		return false, time.Time{}
	}
	return true, p.started
}

func (m *Manager) RunningCores() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []string
	for name := range m.procs {
		if running, _ := m.statusLocked(name); running {
			out = append(out, name)
		}
	}
	return out
}

// Logs 返回某内核最近的运行日志。
//
// 只读文件尾部 tailReadBytes 字节。这里原来是 os.ReadFile 整文件读取，
// 文件涨到 14G 后点一次「刷新日志」就等于把 14G 塞进内存再切行，
// 面板直接卡死或 OOM。
func (m *Manager) Logs(name, workDir string, lines int) []string {
	if lines <= 0 {
		lines = 100
	}
	out, err := readTailLines(logPathOf(workDir), TailReadBytes, lines)
	if err != nil {
		return nil
	}
	return out
}

// RunArgs 各内核的运行参数。
// mihomo 需要显式 -d：否则 home 目录落到 ~/.config/mihomo，
// 证书路径白名单（SAFE_PATHS / home）与面板数据目录不重合。
//
// 导出是给预检的「真起一下」用的：判活必须用与运行时**同一组**参数，
// 两份参数各写各的迟早会分叉（那时候预检绿的配置运行起来是另一回事）。
func RunArgs(name, cfgPath, workDir string) []string {
	switch name {
	case "singbox":
		return []string{"run", "-c", cfgPath}
	case "xray":
		return []string{"run", "-c", cfgPath}
	case "mihomo":
		return []string{"-d", workDir, "-f", cfgPath}
	}
	return []string{"-c", cfgPath}
}
