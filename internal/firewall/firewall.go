// Package firewall 提供入站端口的运行时防火墙管理。
//
// 设计目标：新增入站时自动放行其端口，删除/改端口入站时回收旧端口。
// 探测逻辑与 deploy/install.sh 的 ensure_port_open 对齐：优先 firewalld（running）
// → ufw（active）→ iptables（INPUT 默认 DROP/REJECT 才需要），三者皆无则视为
// 「系统默认放行」，此时 OpenPort/ClosePort 直接返回 nil（不执行任何命令），
// 因此在无对应防火墙的机器（如本机开发环境、云主机默认放行）上完全无副作用。
//
// 注意：云厂商的安全组在机器之外，本包无法代改，只能管机器内防火墙；
// 若 DetectBackend 返回 none，意味着本机无需额外放行（或仅安全组层面控制）。
package firewall

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"triune/internal/extprobe"
)

// Backend 防火墙后端类型。
const (
	BackendFirewalld = "firewalld"
	BackendUFW       = "ufw"
	BackendIptables  = "iptables"
	BackendNone      = "none"
)

// ProtoOf 根据协议/传输推断端口的**主**协议（端口探测、提示文案用）。
//
// 纯 UDP 的三种来源必须都认：
//   - 协议本身即 UDP：hysteria2 / tuic / wireguard；
//   - 传输层是 UDP：quic / kcp。
//
// 曾经只列了 hysteria2 / tuic / quic，于是 wireguard 与 xray 的 kcp 传输被当成
// TCP：防火墙只放行 tcp（用户连不上），健康检查又用 TCP 拨号探测（必然拨不通），
// 于是一份完全正常的配置在 apply 后报「端口没有监听」，把人往改配置的方向带。
func ProtoOf(protocol, transport string) string {
	switch protocol {
	case "hysteria2", "tuic", "wireguard":
		return "udp"
	}
	switch transport {
	case "quic", "kcp":
		return "udp"
	}
	return "tcp"
}

// ProtoList 返回该入站需要放行（或回收）的全部端口协议。
//
// 多数协议只有一种，但下面这些是双栈的，只放 TCP 会让其中一半能力不可用：
//   - socks / mixed：UDP ASSOCIATE；
//   - shadowsocks：UDP relay（xray 默认 network=tcp,udp）；
//   - direct（sing-box 端口转发）：未限定 network 时 TCP/UDP 都转发。
//
// 多放一个 udp 端口比少放好：漏放的表现是「节点能连上但某些应用不通」，
// 极难归因到防火墙。
func ProtoList(protocol, transport string) []string {
	if ProtoOf(protocol, transport) == "udp" {
		return []string{"udp"}
	}
	switch protocol {
	case "socks", "mixed", "shadowsocks", "direct":
		return []string{"tcp", "udp"}
	}
	return []string{"tcp"}
}

// ProtoOverlap 两组端口协议是否有交集。
// 用于判断两个入站是否抢同一个 socket：同端口但一组只有 tcp、另一组只有 udp 时不冲突。
func ProtoOverlap(a, b []string) bool {
	for _, x := range a {
		for _, y := range b {
			if x == y {
				return true
			}
		}
	}
	return false
}

// DetectBackend 探测当前系统生效（或最可能生效）的防火墙后端。
func DetectBackend() string { return Detect().Backend }

// 三类探测命令的「生效」形态：各家原话不同，判据只能分别写。
var (
	// firewalld：`--state` 打 running；未启动时打 **not running** 并以 252 退出。
	// 后者含 "running" 子串，必须先排掉，否则「没启用」会被认成「生效」。
	activeFirewalld = func(line string) bool {
		low := strings.ToLower(line)
		return strings.Contains(low, "running") && !strings.Contains(low, "not running")
	}
	// ufw：`status` 打 `Status: active`；没启用打 `Status: inactive`。
	activeUFW = func(line string) bool { return strings.Contains(strings.ToLower(line), "status: active") }
	// iptables 没有「启不启用」：INPUT 链默认策略是 DROP/REJECT 才需要放行。
	activeIptables = func(line string) bool {
		return strings.Contains(line, "-P INPUT DROP") || strings.Contains(line, "-P INPUT REJECT")
	}
)

// probeBudget 单条探测命令的预算。这类命令要么立刻回话，要么卡住（网络文件系统、
// 半启的守护进程），卡住时不该拖住状态页。
const probeBudget = 3 * time.Second

// Detect 探测当前生效的防火墙后端，并留下**逐个命令**的结论。
//
// 「没有可用后端」这一句话背后至少有四种完全不同的处境：三个命令一个都没装、
// 装了但当前用户不是 root、装了也提权了但服务没启用、命令本身是坏的。
// 处置分别是「不用管 / 加 sudo / 去启用服务 / 修这台机器」——
// 只说「不可用」等于把四种处置混成一种猜测。
func Detect() Probe {
	p := Probe{Backend: BackendNone}
	steps := []struct {
		name   string
		args   []string
		active func(string) bool
		back   string
	}{
		{"firewall-cmd", []string{"--state"}, activeFirewalld, BackendFirewalld},
		{"ufw", []string{"status"}, activeUFW, BackendUFW},
		{"iptables", []string{"-S", "INPUT"}, activeIptables, BackendIptables},
	}
	for _, st := range steps {
		step := probeOne(st.name, st.args, st.active)
		p.Steps = append(p.Steps, step)
		if p.Backend == BackendNone && step.Outcome == OutcomeActive {
			p.Backend = st.back
		}
	}
	return p
}

// probeOne 跑一条探测命令并给出结论。执行与「取那一行」走 extprobe（独立预算、
// 只认形态对得上的行、取不到带原文），分类留在本包——这里的「像样的行」是三家
// 各自的措辞，而且失败要按权限 / 坏命令 / 没启用分开，不能只判退出码。
func probeOne(name string, args []string, active func(string) bool) Step {
	step := Step{Cmd: name, Args: strings.Join(args, " ")}
	path, err := exec.LookPath(name)
	if err != nil {
		// 「找不到」与「找到了但不可执行」要分开：前者是没装，后者是这台机器坏了
		// （丢执行位、坏软链），处置完全不同。
		if fileFoundOnPath(name) {
			step.Outcome = OutcomeNotRunnable
			step.Detail = "文件在但不可执行（丢了执行位或软链坏了）"
		} else {
			step.Outcome = OutcomeNotInstalled
			step.Detail = "PATH 里没有这个命令"
		}
		return step
	}
	res := extprobe.Ask(path, [][]string{args}, probeBudget, func(line string) (string, bool) {
		if active(line) {
			return line, true
		}
		return "", false
	})
	out := res.LastOut()
	step.Detail = out
	if res.Got() {
		step.Outcome = OutcomeActive
		step.Detail = strings.TrimSpace(res.Line)
		return step
	}
	if len(res.Attempts) == 0 {
		step.Outcome = OutcomeCommandBroken
		return step
	}
	last := res.Attempts[len(res.Attempts)-1]
	switch {
	case strings.Contains(last.Outcome, "无法执行"):
		step.Outcome = OutcomeNotRunnable
	case permissionDenied(out):
		// 工具自己说「你没权限」时退出码也非 0，这一档要排在「命令异常」前面。
		step.Outcome = OutcomeNoPermission
	case daemonSaysOff(out):
		// firewalld 未启动时打 not running 并以 252 退出：这是「装了没启用」。
		step.Outcome = OutcomeInactive
	case strings.Contains(last.Outcome, "退出码非 0"), strings.Contains(last.Outcome, "超时"):
		step.Outcome = OutcomeCommandBroken
	default:
		// 命令正常回话，只是没说自己在干活（ufw 的 inactive、iptables 的 ACCEPT 策略）。
		step.Outcome = OutcomeInactive
	}
	return step
}

// fileFoundOnPath 报告 PATH 里有没有这个名字的文件（不看执行位）。
func fileFoundOnPath(name string) bool {
	for _, dir := range strings.Split(os.Getenv("PATH"), string(os.PathListSeparator)) {
		if dir == "" {
			continue
		}
		if fi, err := os.Stat(filepath.Join(dir, name)); err == nil && !fi.IsDir() {
			return true
		}
	}
	return false
}

// permissionDenied 认工具自己打出来的「权限不够」原话。
func permissionDenied(out string) bool {
	low := strings.ToLower(out)
	for _, s := range []string{
		"permission denied", "operation not permitted", "must be root",
		"you need to be root", "authorization failed", "access denied",
	} {
		if strings.Contains(low, s) {
			return true
		}
	}
	return false
}

// daemonSaysOff 认「装上了但没启用」的原话。
func daemonSaysOff(out string) bool {
	low := strings.ToLower(out)
	return strings.Contains(low, "not running") || strings.Contains(low, "inactive") ||
		strings.Contains(low, "not started")
}

// Why 一句话说清「为什么没有可用后端」，逐条命令带结论与原文；有后端时是空串。
func (p Probe) Why() string {
	if p.Backend != BackendNone {
		return ""
	}
	if len(p.Steps) == 0 {
		return "没有可探测的防火墙命令"
	}
	parts := make([]string, 0, len(p.Steps))
	for _, s := range p.Steps {
		text := s.Cmd + " " + s.Outcome
		if d := strings.TrimSpace(s.Detail); d != "" && !strings.HasPrefix(d, s.Cmd) {
			text += "（" + d + "）"
		}
		parts = append(parts, text)
	}
	return "本机没有可用的防火墙后端：" + strings.Join(parts, " / ")
}

// OpenPort 在生效防火墙放行指定端口/协议，幂等（已放行则跳过）。
// 无可用防火墙后端时返回 nil（无需操作）。
func OpenPort(port int, proto string) error {
	backend := DetectBackend()
	if backend == BackendNone {
		return nil
	}
	p := strconv.Itoa(port)
	switch backend {
	case BackendFirewalld:
		if out, e := exec.Command("firewall-cmd", "--query-port", p+"/"+proto).CombinedOutput(); e == nil &&
			strings.Contains(string(out), "yes") {
			return nil // 已放行
		}
		if out, e := exec.Command("firewall-cmd", "--permanent", "--add-port", p+"/"+proto).CombinedOutput(); e != nil {
			return fmt.Errorf("firewalld add-port: %s (%s)", e, strings.TrimSpace(string(out)))
		}
		if out, e := exec.Command("firewall-cmd", "--reload").CombinedOutput(); e != nil {
			return fmt.Errorf("firewalld reload: %s (%s)", e, strings.TrimSpace(string(out)))
		}
	case BackendUFW:
		// ufw allow 幂等：重复 allow 不会产生重复规则
		if out, e := exec.Command("ufw", "allow", p+"/"+proto).CombinedOutput(); e != nil {
			return fmt.Errorf("ufw allow: %s (%s)", e, strings.TrimSpace(string(out)))
		}
	case BackendIptables:
		// 仅当规则不存在时插入（避免重复）
		match := []string{"INPUT", "-p", proto, "--dport", p, "-j", "ACCEPT"}
		if _, e := exec.Command("iptables", append([]string{"-C"}, match...)...).CombinedOutput(); e != nil {
			if out2, e2 := exec.Command("iptables", append([]string{"-I"}, match...)...).CombinedOutput(); e2 != nil {
				return fmt.Errorf("iptables insert: %s (%s)", e2, strings.TrimSpace(string(out2)))
			}
		}
	}
	return nil
}

// ClosePort 在生效防火墙回收指定端口/协议，幂等（未放行则跳过）。
// 调用方需先确认该端口/协议不再被其它入站使用——本函数仅负责防火墙规则本身。
// 注意：ufw/firewalld 是按端口删除该协议的全部规则，若已确认无其他入站占用则安全；
// iptables 按精确规则删除（仅删我们这类 ACCEPT 规则）。
func ClosePort(port int, proto string) error {
	backend := DetectBackend()
	if backend == BackendNone {
		return nil
	}
	p := strconv.Itoa(port)
	switch backend {
	case BackendFirewalld:
		if out, e := exec.Command("firewall-cmd", "--query-port", p+"/"+proto).CombinedOutput(); e != nil ||
			!strings.Contains(string(out), "yes") {
			return nil // 未放行，跳过
		}
		if out, e := exec.Command("firewall-cmd", "--permanent", "--remove-port", p+"/"+proto).CombinedOutput(); e != nil {
			return fmt.Errorf("firewalld remove-port: %s (%s)", e, strings.TrimSpace(string(out)))
		}
		exec.Command("firewall-cmd", "--reload").CombinedOutput()
	case BackendUFW:
		// ufw delete allow 幂等：规则不存在时仅打印提示，无副作用
		exec.Command("ufw", "delete", "allow", p+"/"+proto).CombinedOutput()
	case BackendIptables:
		match := []string{"INPUT", "-p", proto, "--dport", p, "-j", "ACCEPT"}
		if out, e := exec.Command("iptables", append([]string{"-D"}, match...)...).CombinedOutput(); e != nil {
			_ = out // 规则不存在时 -D 失败，忽略
		}
	}
	return nil
}

// Step 一次命令探测的结论。
type Step struct {
	Cmd     string // 命令名：firewall-cmd / ufw / iptables
	Args    string // 参数形态
	Outcome string // 生效 / 已安装未启用 / 未安装 / 没权限 / 跑不起来 / 命令异常
	Detail  string // 原文尾部（≤200 字）；生效时是命中的那一行
}

// Probe 一次完整探测：结论 + 逐个命令的结论。
type Probe struct {
	Backend string
	Steps   []Step
}

// 探测结论的词表：这六个词就是「为什么判成不可用」的全部分支，
// 别再把它们合并成一句「不可用」——处置完全不同。
const (
	OutcomeActive        = "生效"
	OutcomeInactive      = "已安装未启用"
	OutcomeNotInstalled  = "未安装"
	OutcomeNoPermission  = "没权限"
	OutcomeNotRunnable   = "跑不起来"
	OutcomeCommandBroken = "命令异常"
)

// Line 是「防火墙」那一行的唯一出处：status 与 doctor 都从这里取。
//
// 两处各写各的就会出现自相矛盾——status 说「没权限」，doctor 说「后端 firewalld」，
// 因为一处读 Backend 一处读 Why()。六档词表只在这里拼一次，
// 谁要显示防火墙结论就调这里，不再各自拼句子。
func (p Probe) Line() string {
	if p.Backend != BackendNone {
		return p.Backend + " " + OutcomeActive
	}
	return "无（" + p.Why() + "）"
}
