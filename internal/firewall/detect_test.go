package firewall

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// fakeFirewallPath 造一个只含指定假命令的 PATH，避免本机真命令混进来。
func fakeFirewallPath(t *testing.T, bins map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	for name, body := range bins {
		p := filepath.Join(dir, name)
		if err := os.WriteFile(p, []byte("#!/bin/sh\n"+body), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("PATH", dir)
	return dir
}

// TestDetectSaysNotInstalled 三个命令一个都没有：结论要说「未安装」，
// 不能只丢一句「本机没有生效的防火墙后端」——那和「装了但没权限」长得一样。
func TestDetectSaysNotInstalled(t *testing.T) {
	t.Setenv("PATH", t.TempDir())
	p := Detect()
	if p.Backend != BackendNone {
		t.Fatalf("空 PATH 下不该认出后端，实际 %q", p.Backend)
	}
	if len(p.Steps) != 3 {
		t.Fatalf("三个命令各要有一条结论，实际 %d 条：%+v", len(p.Steps), p.Steps)
	}
	for _, s := range p.Steps {
		if s.Outcome != OutcomeNotInstalled {
			t.Errorf("%s 判成 %q，应为 %q", s.Cmd, s.Outcome, OutcomeNotInstalled)
		}
	}
	why := p.Why()
	for _, name := range []string{"firewall-cmd", "ufw", "iptables", OutcomeNotInstalled} {
		if !strings.Contains(why, name) {
			t.Errorf("Why 里缺 %q：%s", name, why)
		}
	}
}

// TestDetectSaysNoPermission 命令都在、都被拒（非 root）：结论要写「没权限」，
// 并且原文能看见（运维据此知道该 sudo 还是该装）。
func TestDetectSaysNoPermission(t *testing.T) {
	fakeFirewallPath(t, map[string]string{
		"firewall-cmd": "echo 'Authorization failed.' >&2\nexit 1\n",
		"ufw":          "echo 'ERROR: You need to be root to run this script' >&2\nexit 1\n",
		"iptables":     "echo 'iptables v1.8.9 (legacy): Permission denied (you must be root)' >&2\nexit 4\n",
	})
	p := Detect()
	if p.Backend != BackendNone {
		t.Fatalf("被拒时不该认出后端，实际 %q", p.Backend)
	}
	for _, s := range p.Steps {
		if s.Outcome != OutcomeNoPermission {
			t.Errorf("%s 判成 %q（原文 %q），应为 %q", s.Cmd, s.Outcome, s.Detail, OutcomeNoPermission)
		}
	}
	why := p.Why()
	if !strings.Contains(why, OutcomeNoPermission) {
		t.Fatalf("Why 该说「没权限」：%s", why)
	}
	if !strings.Contains(why, "root") && !strings.Contains(strings.ToLower(why), "permission") {
		t.Fatalf("Why 该带一段原文让人自己认：%s", why)
	}
}

// TestDetectSaysCommandBroken 命令在但跑不起来/报错：要与「没装」「没权限」分开，
// 否则会把「本机的 iptables 是坏的」误报成「不需要放行」。
func TestDetectSaysCommandBroken(t *testing.T) {
	fakeFirewallPath(t, map[string]string{
		"firewall-cmd": "echo 'bash: unsupported: invalid option' >&2\nexit 2\n",
		"ufw":          "echo 'Segmentation fault' >&2\nexit 139\n",
	})
	// iptables 放一个不可执行的文件：存在但 fork/exec 不了。
	dir := os.Getenv("PATH")
	if err := os.WriteFile(filepath.Join(dir, "iptables"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	p := Detect()
	if p.Backend != BackendNone {
		t.Fatalf("命令异常时不该认出后端，实际 %q", p.Backend)
	}
	got := map[string]string{}
	for _, s := range p.Steps {
		got[s.Cmd] = s.Outcome
	}
	if got["firewall-cmd"] != OutcomeCommandBroken || got["ufw"] != OutcomeCommandBroken {
		t.Errorf("非 0 退出应判 %q，实际 firewall-cmd=%q ufw=%q", OutcomeCommandBroken, got["firewall-cmd"], got["ufw"])
	}
	if got["iptables"] != OutcomeNotRunnable {
		t.Errorf("存在但执行不了应判 %q，实际 %q", OutcomeNotRunnable, got["iptables"])
	}
	why := p.Why()
	if !strings.Contains(why, OutcomeCommandBroken) || !strings.Contains(why, OutcomeNotRunnable) {
		t.Fatalf("Why 要把两种异常分开写：%s", why)
	}
}

// TestDetectSaysInstalledButInactive 命令能跑、状态却是「没启用」：
// 这是「装了但没开」，与「没装」完全不同的一句结论。
func TestDetectSaysInstalledButInactive(t *testing.T) {
	fakeFirewallPath(t, map[string]string{
		"firewall-cmd": "echo 'not running'\nexit 252\n",
		"ufw":          "echo 'Status: inactive'\nexit 0\n",
		"iptables":     "echo '-P INPUT ACCEPT'\nexit 0\n",
	})
	p := Detect()
	if p.Backend != BackendNone {
		t.Fatalf("未启用时不该认出后端，实际 %q", p.Backend)
	}
	for _, s := range p.Steps {
		if s.Outcome != OutcomeInactive {
			t.Errorf("%s 判成 %q，应为 %q", s.Cmd, s.Outcome, OutcomeInactive)
		}
	}
	if why := p.Why(); !strings.Contains(why, OutcomeInactive) {
		t.Fatalf("Why 该说「已安装未启用」：%s", why)
	}
}

// TestDetectFindsActiveBackend 真生效的那一档仍要认出来（别把分开说做成一律不可用）。
func TestDetectFindsActiveBackend(t *testing.T) {
	fakeFirewallPath(t, map[string]string{
		"firewall-cmd": "echo 'running'\nexit 0\n",
	})
	p := Detect()
	if p.Backend != BackendFirewalld {
		t.Fatalf("应认成 firewalld，实际 %q（%s）", p.Backend, p.Why())
	}
	if p.Why() != "" {
		t.Errorf("有后端时不该有「为什么不可用」：%s", p.Why())
	}
	for _, st := range p.Steps {
		if st.Cmd != "firewall-cmd" {
			continue
		}
		if st.Outcome != OutcomeActive {
			t.Errorf("生效那条应记 %q，实际 %q", OutcomeActive, st.Outcome)
		}
	}
}
