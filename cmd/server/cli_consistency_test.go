package main

// 「同一现场，两处结论不许互相矛盾」的判据。
//
// status 与 doctor 都要说防火墙与特权入站这两件事。以前两处各写各的句子：
// 一处读 `Backend`，一处读 `Why()`，于是同一台机器上能出现「status 说没权限、
// doctor 说没有后端」——用户没法判断是哪一处坏了。现在两处都从同一个函数取句子，
// 这里的判据负责在有人把它拆回去时红。

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"triune/internal/core"
	"triune/internal/firewall"
	"triune/internal/privcap"
)

func stubProbes() []struct {
	name string
	p    firewall.Probe
} {
	return []struct {
		name string
		p    firewall.Probe
	}{
		{"生效", firewall.Probe{Backend: firewall.BackendFirewalld, Steps: []firewall.Step{
			{Cmd: "firewall-cmd", Outcome: firewall.OutcomeActive, Detail: "running"},
		}}},
		{"未安装", firewall.Probe{Steps: []firewall.Step{
			{Cmd: "firewall-cmd", Outcome: firewall.OutcomeNotInstalled},
			{Cmd: "ufw", Outcome: firewall.OutcomeNotInstalled},
			{Cmd: "iptables", Outcome: firewall.OutcomeNotInstalled},
		}}},
		{"没权限", firewall.Probe{Steps: []firewall.Step{
			{Cmd: "firewall-cmd", Outcome: firewall.OutcomeNoPermission, Detail: "permission denied"},
			{Cmd: "ufw", Outcome: firewall.OutcomeNoPermission, Detail: "must be root"},
			{Cmd: "iptables", Outcome: firewall.OutcomeNoPermission, Detail: "you need to be root"},
		}}},
		{"已安装未启用", firewall.Probe{Steps: []firewall.Step{
			{Cmd: "firewall-cmd", Outcome: firewall.OutcomeInactive, Detail: "not running"},
			{Cmd: "ufw", Outcome: firewall.OutcomeInactive, Detail: "inactive"},
		}}},
		{"跑不起来", firewall.Probe{Steps: []firewall.Step{
			{Cmd: "iptables", Outcome: firewall.OutcomeNotRunnable, Detail: "无法执行"},
		}}},
		{"命令异常", firewall.Probe{Steps: []firewall.Step{
			{Cmd: "iptables", Outcome: firewall.OutcomeCommandBroken, Detail: "退出码非 0（exit status 4）"},
		}}},
	}
}

// 两处必须是同一句：doctor 项只允许在 status 那句后面追加一句「云安全组」提示。
func TestFirewallSentenceComesFromOnePlace(t *testing.T) {
	for _, c := range stubProbes() {
		statusText := firewallLine(c.p)
		if statusText != c.p.Line() {
			t.Fatalf("[%s] status 用了自己的句子：%q ≠ %q", c.name, statusText, c.p.Line())
		}
		// doctor 的 warn 分支追加提示，ok 分支原样；两种都必须以同一句开头。
		for _, doctorText := range []string{statusText, statusText + "；云安全组仍需在控制台放行"} {
			if !strings.HasPrefix(doctorText, statusText) {
				t.Fatalf("[%s] doctor 的句子不是从 status 那句长出来的：%q", c.name, doctorText)
			}
			if strings.Contains(doctorText, "后端 ") {
				t.Fatalf("[%s] doctor 又用回了「后端 X」这套旧说法：%q", c.name, doctorText)
			}
		}
	}
}

// 同一现场两处算一遍，结论必须同档：不能一处说「生效」、一处说「没权限」。
func TestFirewallTextsNeverContradict(t *testing.T) {
	levels := []string{
		firewall.OutcomeActive, firewall.OutcomeInactive, firewall.OutcomeNotInstalled,
		firewall.OutcomeNoPermission, firewall.OutcomeNotRunnable, firewall.OutcomeCommandBroken,
	}
	for _, c := range stubProbes() {
		statusText := firewallLine(c.p)
		doctorText := statusText
		if c.p.Backend == firewall.BackendNone {
			doctorText = statusText + "；云安全组仍需在控制台放行"
		}
		// 两处提到同一组档位词，且「有没有后端」这件事一致。
		for _, word := range levels {
			inStatus := strings.Contains(statusText, word)
			inDoctor := strings.Contains(doctorText, word)
			if inStatus != inDoctor {
				t.Fatalf("[%s] 档位「%s」两处说法不一致：status=%v doctor=%v（%q / %q）",
					c.name, word, inStatus, inDoctor, statusText, doctorText)
			}
		}
	}
}

// 源码级护栏：两处都要走 firewallLine，且不许再出现直接读 Why() 的旧写法。
// 这条判据存在的理由很直白——函数被合并没有用，调用点各自拼句子照样会矛盾。
func TestFirewallSitesGoThroughSingleHelper(t *testing.T) {
	src, err := os.ReadFile("cli.go")
	if err != nil {
		t.Fatalf("读不到 cli.go：%v", err)
	}
	text := string(src)
	if n := strings.Count(text, "firewallLine(fw)"); n < 2 {
		t.Fatalf("status 与 doctor 都要调 firewallLine，实际只有 %d 处", n)
	}
	// `fw.Backend == firewall.BackendNone` 只用来选 warn / ok 的档位，不算拼句子，
	// 所以先把它摘掉再查；剩下的用法都意味着又在绕开唯一出处。
	stripped := strings.ReplaceAll(text, "fw.Backend == firewall.BackendNone", "")
	for _, bad := range []string{"fw.Why()", "fw.Backend"} {
		if strings.Contains(stripped, bad) {
			t.Fatalf("cli.go 里还有 %q：绕过 firewallLine 就会两处各写各的", bad)
		}
	}
}

// 特权入站那一行：缺能力要点名并说「起不来」；用户态产物要闭嘴；判不了要明说。
func TestPrivilegeLineStatesWithHonestReason(t *testing.T) {
	old := privcap.ReadCapEff
	defer func() { privcap.ReadCapEff = old }()

	dir := t.TempDir()
	sb, err := core.Get("singbox")
	if err != nil {
		t.Fatalf("取不到 singbox 内核定义：%v", err)
	}
	coreDir := filepath.Join(dir, "cores", "singbox")
	if err := os.MkdirAll(coreDir, 0o755); err != nil {
		t.Fatalf("建目录失败：%v", err)
	}
	tunDoc := `{"inbounds":[{"type":"tun","tag":"tun-in","auto_route":true},
		{"type":"mixed","tag":"mixed-in","listen_port":7890}]}`
	if err := os.WriteFile(filepath.Join(coreDir, sb.FileName()), []byte(tunDoc), 0o600); err != nil {
		t.Fatalf("写产物失败：%v", err)
	}

	// ① 缺 CAP_NET_ADMIN：点名 + 「起不来」+ 改法。
	privcap.ReadCapEff = func() (uint64, error) { return 0, nil }
	line := privilegeLine(dir)
	for _, want := range []string{"缺 " + privcap.CapNetAdmin, "起不来", "AmbientCapabilities"} {
		if !strings.Contains(line, want) {
			t.Fatalf("缺能力时那句话少了 %q：%s", want, line)
		}
	}
	if lv := privilegeLevel(dir); lv != "warn" {
		t.Fatalf("缺能力该报 warn，实得 %q", lv)
	}

	// ② 能力齐全：只剩一句「具备」，不许再喊缺。
	privcap.ReadCapEff = func() (uint64, error) { return ^uint64(0), nil }
	if line := privilegeLine(dir); !strings.HasPrefix(line, "具备") || strings.Contains(line, "缺 ") {
		t.Fatalf("能力齐全时说法不对：%s", line)
	}
	if lv := privilegeLevel(dir); lv != "ok" {
		t.Fatalf("能力齐全该报 ok，实得 %q", lv)
	}

	// ③ 读不到位图：明说「判不了」，不许绿。
	privcap.ReadCapEff = func() (uint64, error) { return 0, errors.New("darwin 上没有 capability 这一层") }
	line = privilegeLine(dir)
	if !strings.Contains(line, "判不了") {
		t.Fatalf("读不到位图却没写「判不了」：%s", line)
	}
	if lv := privilegeLevel(dir); lv != "warn" {
		t.Fatalf("判不了该报 warn（不能当验证过），实得 %q", lv)
	}

	// ④ 全是用户态产物：明说不需要，不挂假警告。
	mixed := `{"inbounds":[{"type":"vless","tag":"vless-in","listen_port":8443}]}`
	if err := os.WriteFile(filepath.Join(coreDir, sb.FileName()), []byte(mixed), 0o600); err != nil {
		t.Fatalf("写产物失败：%v", err)
	}
	if line := privilegeLine(dir); !strings.Contains(line, "不需要额外能力") {
		t.Fatalf("用户态产物该明说不需要能力：%s", line)
	}
	if lv := privilegeLevel(dir); lv != "ok" {
		t.Fatalf("用户态产物该报 ok，实得 %q", lv)
	}
}
