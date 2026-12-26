package core

// 预检「真起一下」的单元用例。
//
// 三个出口各自一条：起得来（alive）、起来就退（crash）、到点没起来（timeout）。
// 真内核那一路在 internal/livecheck 里跑（要 TRINE_*_BIN），这里用假内核把
// 状态机与清理钉住——它们不该依赖某个内核版本的日志措辞。

import (
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

// TestProbeHelperBind 只在被预检试跑拉起来时干活：绑住给定端口（TCP + UDP），
// 然后一直活着，等父进程把它杀掉。
func TestProbeHelperBind(t *testing.T) {
	s := os.Getenv("PROBE_HELPER_PORT")
	if s == "" {
		t.Skip("仅作为预检试跑的子进程使用")
	}
	if _, err := strconv.Atoi(s); err != nil {
		t.Fatalf("PROBE_HELPER_PORT 不是端口：%q", s)
	}
	ln, err := net.Listen("tcp", "127.0.0.1:"+s)
	if err != nil {
		t.Fatalf("helper 绑 TCP 失败: %v", err)
	}
	defer ln.Close()
	pc, err := net.ListenPacket("udp", "127.0.0.1:"+s)
	if err != nil {
		t.Fatalf("helper 绑 UDP 失败: %v", err)
	}
	defer pc.Close()
	time.Sleep(5 * time.Second)
}

// probeCore 是只服务于本文件的假内核：Render 记下被替换的端口，
// StartCmd 按 mode 起一个「绑端口 / 立刻退 / 干睡」的进程。
type probeCore struct {
	name         string
	mode         string // bind / crash / hang
	validateFail bool
	ports        []int
}

func (p *probeCore) Name() string     { return p.name }
func (p *probeCore) Ext() string      { return "json" }
func (p *probeCore) FileName() string { return "config.json" }

func (p *probeCore) Render(_ []InboundWithClients, o RenderOpts) ([]byte, error) {
	port := 8990 // 故意用一个「像真的」端口，好验证它确实被替换掉了
	if o.PortRemap != nil {
		port = o.PortRemap(port)
	}
	p.ports = []int{port}
	return []byte(fmt.Sprintf(`{"listen_port":%d}`, port)), nil
}

func (p *probeCore) ValidateCmd(_, _ string) *exec.Cmd {
	if p.validateFail {
		return exec.Command("false")
	}
	return exec.Command("true")
}

func (p *probeCore) StartCmd(_, _, _ string) *exec.Cmd {
	switch p.mode {
	case "bind":
		c := exec.Command(os.Args[0], "-test.run=TestProbeHelperBind")
		c.Env = append(os.Environ(), "PROBE_HELPER_PORT="+strconv.Itoa(p.ports[0]))
		return c
	case "crash":
		return exec.Command("/bin/sh", "-c", "echo 'FATAL start service: invalid field rule' >&2; exit 1")
	case "hang":
		return exec.Command("/bin/sh", "-c", "sleep 5")
	}
	return exec.Command("true")
}

// fakeKernelBin 造一个「存在 + 普通文件 + 有执行位」的路径：
// runnableBin 只认这三样，真正被跑的是 StartCmd 给的命令。
func fakeKernelBin(t *testing.T) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "kernel")
	if err := os.WriteFile(p, []byte("#!/bin/sh\nexit 0\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	return p
}

func newProbePipeline(t *testing.T, pc *probeCore) (*PipelineManager, string) {
	t.Helper()
	return newProbePipelineWithWindow(t, pc, 300*time.Millisecond)
}

func newProbePipelineWithWindow(t *testing.T, pc *probeCore, window time.Duration) (*PipelineManager, string) {
	t.Helper()
	Register(pc)
	dir := t.TempDir()
	settings := mapSettings{"bin_" + pc.name: fakeKernelBin(t)}
	return &PipelineManager{DataDir: dir, Settings: settings, ProbeWindow: window}, dir
}

// TestProbeAlive 起得来：窗口到点进程还活着、端口被它占住，判活；
// 判完必须把探针收掉——端口要还回来，试跑目录要删干净。
func TestProbeAlive(t *testing.T) {
	pc := &probeCore{name: "probe-alive", mode: "bind"}
	// 子进程是这个测试二进制自己，起得比内核慢一点：窗口给足，看的不是启动速度。
	m, dir := newProbePipelineWithWindow(t, pc, 3*time.Second)
	res, _, err := m.DryRun(pc.name, nil)
	if err != nil {
		t.Fatalf("DryRun: %v", err)
	}
	if res.Start == nil {
		t.Fatal("校验通过却没试跑：Start 为空")
	}
	if res.Start.State != ProbeAlive {
		t.Fatalf("期望判活，实际 %q（%s）", res.Start.State, res.Start.Detail)
	}
	if len(pc.ports) != 1 || pc.ports[0] == 8990 {
		t.Fatalf("试跑没换端口：%v", pc.ports)
	}
	if portOccupied(pc.ports[0]) {
		t.Errorf("探针收尾没释放端口 %d", pc.ports[0])
	}
	assertNoProbeLeftovers(t, dir, pc.name)
}

// TestProbeCrash 起来就退：状态是 crash，Detail 要给出 FATAL 那一行，
// 不许含糊成「未通过但没说哪句」。
func TestProbeCrash(t *testing.T) {
	pc := &probeCore{name: "probe-crash", mode: "crash"}
	m, dir := newProbePipeline(t, pc)
	res, _, err := m.DryRun(pc.name, nil)
	if err != nil {
		t.Fatalf("DryRun: %v", err)
	}
	if res.Start == nil || res.Start.State != ProbeCrash {
		t.Fatalf("期望崩溃，实际 %+v", res.Start)
	}
	if !strings.Contains(res.Start.Detail, "FATAL") {
		t.Errorf("Detail 里没有 FATAL 那一行：%q", res.Start.Detail)
	}
	assertNoProbeLeftovers(t, dir, pc.name)
}

// TestProbeTimeout 到点没起来：进程活着但端口没占住，判超时——这一面
// 绝不能写成 alive（用户的原话：不许把超时当成通过）。
func TestProbeTimeout(t *testing.T) {
	pc := &probeCore{name: "probe-timeout", mode: "hang"}
	m, dir := newProbePipeline(t, pc)
	res, _, err := m.DryRun(pc.name, nil)
	if err != nil {
		t.Fatalf("DryRun: %v", err)
	}
	if res.Start == nil || res.Start.State != ProbeTimeout {
		t.Fatalf("期望超时，实际 %+v", res.Start)
	}
	if res.Start.State == ProbeAlive {
		t.Fatal("超时被判成了通过")
	}
	if !strings.Contains(res.Start.Detail, "没起来") {
		t.Errorf("超时 Detail 没说清缺哪个口：%q", res.Start.Detail)
	}
	assertNoProbeLeftovers(t, dir, pc.name)
}

// TestProbeOnlyWhenValidated 没二进制（unset）或静态校验被拒时都不试跑：
// 没有能起的东西，硬起也只是把「没验」说成「起不来」。
func TestProbeOnlyWhenValidated(t *testing.T) {
	t.Run("没配二进制", func(t *testing.T) {
		pc := &probeCore{name: "probe-unset", mode: "bind"}
		Register(pc)
		m := &PipelineManager{DataDir: t.TempDir(), Settings: mapSettings{}, ProbeWindow: 300 * time.Millisecond}
		res, _, err := m.DryRun(pc.name, nil)
		if err != nil {
			t.Fatalf("DryRun: %v", err)
		}
		if res.Skip != "unset" || res.Start != nil {
			t.Fatalf("没配二进制不该试跑：skip=%q start=%+v", res.Skip, res.Start)
		}
	})
	t.Run("静态校验被拒", func(t *testing.T) {
		pc := &probeCore{name: "probe-invalid", mode: "bind", validateFail: true}
		m, _ := newProbePipeline(t, pc)
		res, _, err := m.DryRun(pc.name, nil)
		if err == nil {
			t.Fatal("校验失败时 DryRun 应返回错误")
		}
		if res.Start != nil {
			t.Fatalf("配置都没通过静态校验，不该试跑：%+v", res.Start)
		}
	})
}

func assertNoProbeLeftovers(t *testing.T, dataDir, name string) {
	t.Helper()
	ents, err := os.ReadDir(filepath.Join(dataDir, "cores", name))
	if err != nil {
		return
	}
	for _, e := range ents {
		if strings.HasPrefix(e.Name(), ".probe-") {
			t.Errorf("试跑目录没清掉：%s", e.Name())
		}
	}
}
