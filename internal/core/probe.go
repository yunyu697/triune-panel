package core

// 预检的「真起一下」：静态校验之外，再把配置交给内核跑一小段。
//
// 为什么非做不可：`ValidateCmd` 走的是内核自带的检查（mihomo `-t`、sing-box
// `check`、xray `run -test`），它们只证明这份配置能被解析。KL-08 已经证明
// `check` 不 bind socket、不读证书、不初始化 DNS，于是「校验通过、应用之后
// 内核直接停」这件事在生成页一直是静默的——用户点预检看到绿的，点应用
// 才发现节点全断。
//
// 三个出口各自成形，谁也不许冒充谁：
//
//	alive   窗口到点时进程还活着，且每个入站端口都被它占住了；
//	crash   进程在窗口内自己退出（Detail 给 FATAL 那一行 + 处置建议）；
//	timeout 到点仍活着、但端口没占住（或者还在拉上游 rule-set）——
//	        没判出来就是没判出来：不算通过，也不写成「未通过」。
//	handshake 端口占住了，但对 mixed / http / socks 入站发一次真实 CONNECT
//	        走不到本机 echo——端口在、链路不通，这也不是通过（见 handshake.go）。
//
// 试跑必须和运行中的内核错开端口：面板自己身上就有一个内核正占着 8990/8443
// 这些口，照原样起必定 `address already in use`，那是假崩溃。所以渲染一份
// 「端口换到临时空口」的副本（`RenderOpts.PortRemap`），验的是同一套结构。

import (
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// 判活状态。四个值都是终态，互不兜底。
const (
	ProbeAlive     = "alive"
	ProbeCrash     = "crash"
	ProbeTimeout   = "timeout"
	ProbeHandshake = "handshake" // 端口起来了，但真实连接走不通（见 handshake.go）
	ProbeOff       = "off"       // 压根没试起来（试跑目录/副本写不出来），Detail 说明原因
)

// DefaultProbeWindow 是判活窗口。3 秒足够三个内核把入站绑上，又不至于让
// 「点一下预检」等成十几秒。测试把它调小以缩短耗时。
const DefaultProbeWindow = 3 * time.Second

// StartProbe 是一次试跑的结果。
type StartProbe struct {
	State  string `json:"state"`            // alive / crash / timeout / off
	Detail string `json:"detail,omitempty"` // crash 时是 FATAL 那几行；timeout 时是缺哪个端口
	Ports  []int  `json:"ports,omitempty"`  // 这次试跑实际用的端口（副本里的，不是运行配置的）
	Ms     int64  `json:"ms"`               // 试跑耗时
}

// probeWindow 返回判活窗口。
func (m *PipelineManager) probeWindow() time.Duration {
	if m.ProbeWindow > 0 {
		return m.ProbeWindow
	}
	return DefaultProbeWindow
}

// probeStart 试跑一次；「临时口刚好被抢」会伪装成崩溃，那种情况换一组口再来一次。
func (m *PipelineManager) probeStart(name string, c Core, bin string, ins []InboundWithClients) *StartProbe {
	start := time.Now()
	probe, retry := m.probeOnce(name, c, bin, ins)
	if retry {
		probe, _ = m.probeOnce(name, c, bin, ins)
	}
	probe.Ms = time.Since(start).Milliseconds()
	return probe
}

func (m *PipelineManager) probeOnce(name string, c Core, bin string, ins []InboundWithClients) (*StartProbe, bool) {
	opts := m.RenderOptsFor(name)
	// 统计入站也是固定端口（xray 的 api :10085、mihomo 的 external-controller
	// :9091），运行中的内核正占着，而且它不是这次要判的对象。
	opts.StatsEnabled = false
	// 日志抬到 info：这份日志只活在试跑临时目录里、用完就删（不进运行配置，
	// 也不改用户设的级别）。抬它的唯一理由是失败时得说得出「这次连接走了哪个
	// 出口」——warn 级别下内核压根不打路由命中，那就只剩一句「没通」。
	opts.LogLevel = "info"
	var ports []int
	picked := map[int]int{}
	opts.PortRemap = func(p int) int {
		if q, ok := picked[p]; ok {
			return q // 同一个端口的多条入站要落到同一个临时口，否则副本本身就自相矛盾
		}
		q, err := freePort()
		if err != nil {
			return p
		}
		picked[p] = q
		ports = append(ports, q)
		return q
	}
	content, rerr := c.Render(ins, opts)
	if rerr != nil {
		return &StartProbe{State: ProbeOff, Detail: "试跑副本渲染失败：" + rerr.Error()}, false
	}

	root := m.coreDir(name)
	if err := os.MkdirAll(root, 0o755); err != nil {
		return &StartProbe{State: ProbeOff, Detail: "试跑目录不可用：" + err.Error()}, false
	}
	dir, err := os.MkdirTemp(root, ".probe-")
	if err != nil {
		return &StartProbe{State: ProbeOff, Detail: "试跑目录不可用：" + err.Error()}, false
	}
	defer os.RemoveAll(dir)

	// mihomo 的 `-d` home 要放 GeoIP 库：不带就得现场下载，3 秒窗口会全花在
	// 下载上（判成超时）。有就复制一份，没有就让内核自己去取。
	copyProbeAssets(root, dir)

	cfgPath := filepath.Join(dir, c.FileName())
	if werr := os.WriteFile(cfgPath, content, 0o600); werr != nil {
		return &StartProbe{State: ProbeOff, Detail: "试跑配置写不出来：" + werr.Error()}, false
	}
	logPath := filepath.Join(dir, "probe.log")
	lf, lerr := os.Create(logPath)
	if lerr != nil {
		return &StartProbe{State: ProbeOff, Detail: "试跑日志写不出来：" + lerr.Error()}, false
	}

	cmd := c.StartCmd(bin, cfgPath, dir)
	cmd.Dir = dir
	cmd.Stdout = lf
	cmd.Stderr = lf
	if serr := cmd.Start(); serr != nil {
		lf.Close()
		return &StartProbe{State: ProbeCrash, Detail: fmt.Sprintf("%s 起不来：%v", name, serr), Ports: ports}, true
	}
	done := make(chan struct{})
	go func() { _ = cmd.Wait(); close(done) }()

	window := m.probeWindow()
	timer := time.NewTimer(window)
	defer timer.Stop()
	exited := false
	select {
	case <-done:
		exited = true
	case <-timer.C:
	}

	// 端口必须**在杀掉探针之前**看：杀完进程它当然不再占端口，那时候再问
	// 「端口起来了没有」，问的是一具尸体（第一版就写成这样，判活全变超时）。
	var missing []int
	if !exited {
		for _, p := range ports {
			if !portOccupied(p) {
				missing = append(missing, p)
			}
		}
	}
	// 端口全在，再往前一步：真连一次。这一步必须在收尸之前跑——尸体不会握手。
	var hsDetail, hsEcho string
	hsOK := true
	if !exited && len(missing) == 0 {
		hsDetail, hsEcho, hsOK = probeHandshake(ins, picked)
	}
	// 不论是活是死，探针都要收掉：判活的进程留着会占端口，
	// 下一轮预检、甚至一次真的「应用」都会被它绊住。
	killProbe(cmd, done)
	lf.Close()

	out := readProbeLog(logPath)
	if exited {
		// 临时口是「先探后放」的，中间几十毫秒被别的程序占掉就 bind 失败，
		// 那和内核对不对无关：换一组端口再判一次。
		retry := strings.Contains(strings.ToLower(out), "address already in use")
		return &StartProbe{State: ProbeCrash, Detail: crashProbeDetail(name, out), Ports: ports}, retry
	}
	if len(missing) == 0 {
		if !hsOK {
			// 「走到哪个出口」只能从内核日志取：失败本身只说得清没通。
			return &StartProbe{State: ProbeHandshake,
				Detail: hsDetail + handshakeRouteEvidence(out, hsEcho), Ports: ports}, false
		}
		return &StartProbe{State: ProbeAlive, Ports: ports}, false
	}
	return &StartProbe{
		State:  ProbeTimeout,
		Detail: fmt.Sprintf("到点（%s）进程还活着，但端口 %s 没起来", window, joinPorts(missing)),
		Ports:  ports,
	}, false
}

// killProbe 杀掉试跑进程并等它真的退出。
func killProbe(cmd *exec.Cmd, done <-chan struct{}) {
	if cmd.Process != nil {
		_ = cmd.Process.Kill()
	}
	select {
	case <-done:
	case <-time.After(2 * time.Second):
	}
}

// readProbeLog 读试跑日志（只留尾部，内核启动日志前面全是噪音）。
func readProbeLog(path string) string {
	f, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	const tail = 32 << 10
	if fi, err := f.Stat(); err == nil && fi.Size() > tail {
		_, _ = f.Seek(-tail, io.SeekEnd)
	}
	b, _ := io.ReadAll(f)
	return string(b)
}

// crashProbeDetail 把「起来就退」的日志收敛成两三行：FATAL 那一行 + 该改哪里。
// 原文留在试跑日志里，但界面只给这几行——让用户在几百行启动日志里找那一句
// 是把成本推给用户。
func crashProbeDetail(name, out string) string {
	var hits []string
	for _, raw := range strings.Split(out, "\n") {
		l := strings.TrimSpace(raw)
		if l == "" {
			continue
		}
		low := strings.ToLower(l)
		if !strings.Contains(low, "fatal") && !strings.Contains(low, "panic") &&
			!strings.Contains(low, "error") && !strings.Contains(low, "failed") {
			continue
		}
		if len(hits) > 0 && hits[len(hits)-1] == l {
			continue
		}
		hits = append(hits, l)
		if len(hits) >= 2 {
			break
		}
	}
	detail := strings.Join(hits, "\n")
	if detail == "" {
		detail = fmt.Sprintf("%s 起来后立刻退出，日志里没有 FATAL 行", name)
	}
	if hint := KernelHint(out); hint != "" {
		detail += "\n建议：" + hint
	}
	// 上游拉不到不该读成「配置错」：远程 rule-set 503、DNS 解析不了都会让
	// 内核起不来，而那不是这份配置的问题（T35 在测试侧已经分过一次界）。
	low := strings.ToLower(out)
	if strings.Contains(low, "unexpected status: 5") || strings.Contains(low, "i/o timeout") ||
		strings.Contains(low, "no such host") || strings.Contains(low, "connection refused") {
		detail += "\n注意：这段来自上游资源拉取（rule-set / GeoIP），可能只是这次没拉到，重跑预检再看一眼"
	}
	return detail
}

// portOccupied 判断端口上有没有人在听。
//
// 两步走，因为「绑不上」和「连得上」是两种反证：
//  1. 连一下 127.0.0.1：连得上就是在听（内核绑 0.0.0.0 或 127.0.0.1 都命中）；
//  2. 连不上时反过来问「我能不能占住它」：占不住说明有人在听——这条覆盖
//     只绑 UDP 的入站（hysteria2 / tuic），TCP 连不上但 UDP 口已被占。
func portOccupied(port int) bool {
	addr := net.JoinHostPort("127.0.0.1", strconv.Itoa(port))
	if c, err := net.DialTimeout("tcp", addr, 300*time.Millisecond); err == nil {
		c.Close()
		return true
	}
	wild := net.JoinHostPort("0.0.0.0", strconv.Itoa(port))
	if l, err := net.Listen("tcp", wild); err == nil {
		l.Close()
	} else {
		return true
	}
	if u, err := net.ListenPacket("udp", wild); err == nil {
		u.Close()
	} else {
		return true
	}
	return false
}

// freePort 拿一个当前空闲的端口。内核起来之前没人占着它，所以严格说这是一次
// 「借号」：真被抢了由 probeOnce 的重试兜底，不在这里做占用协调。
func freePort() (int, error) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer l.Close()
	addr, ok := l.Addr().(*net.TCPAddr)
	if !ok {
		return 0, fmt.Errorf("拿不到端口")
	}
	return addr.Port, nil
}

// copyProbeAssets 把 GeoIP 库复制到试跑目录。取不到不算错：内核会自己下载，
// 只是把窗口花在网络上。
func copyProbeAssets(from, to string) {
	for _, n := range []string{"geoip.dat", "geosite.dat", "Country.mmdb", "geoip.metadb", "GeoLite2-Country.mmdb"} {
		src := filepath.Join(from, n)
		if _, err := os.Stat(src); err != nil {
			continue
		}
		in, err := os.Open(src)
		if err != nil {
			continue
		}
		out, err := os.Create(filepath.Join(to, n))
		if err != nil {
			in.Close()
			continue
		}
		_, _ = io.Copy(out, in)
		out.Close()
		in.Close()
	}
}

func joinPorts(ps []int) string {
	out := make([]string, 0, len(ps))
	for _, p := range ps {
		out = append(out, strconv.Itoa(p))
	}
	return strings.Join(out, "、")
}
