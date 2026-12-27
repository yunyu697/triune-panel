package extprobe

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// fake 造一个可执行脚本当「外部命令」。
func fake(t *testing.T, body string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "fake-bin")
	if err := os.WriteFile(p, []byte("#!/bin/sh\n"+body), 0o755); err != nil {
		t.Fatal(err)
	}
	return p
}

// 只要行里带「数字.数字」就当值（这一层形态判据由调用方给，这里用同一份简化版）。
func versionLike(line string) (string, bool) {
	for _, ln := range strings.Split(line, "\n") {
		ln = strings.TrimSpace(ln)
		if ln == "" || strings.HasPrefix(ln, "INFO") || strings.HasPrefix(ln, "time=") {
			continue
		}
		if strings.Contains(ln, ".") && strings.ContainsAny(ln, "0123456789") {
			return ln, true
		}
	}
	return "", false
}

// 用例 1：第一个候选睡死。每个候选必须有**独立**预算，否则前一个吃满超时之后，
// 后一个拿着同一个已过期的 ctx 必然失败，值永远取不到。
func TestAskGivesEachCandidateItsOwnBudget(t *testing.T) {
	bin := fake(t, "if [ \"$1\" = \"version\" ]; then sleep 10; fi\necho 'v1.17.0 darwin arm64'\n")
	budget := 1 * time.Second
	t0 := time.Now()
	res := Ask(bin, [][]string{{"version"}, {"-v"}}, budget, versionLike)
	elapsed := time.Since(t0)
	if !res.Got() {
		t.Fatalf("第二个候选应取到值，实际没取到：%s", res.Why())
	}
	if !strings.Contains(res.Value, "1.17.0") {
		t.Fatalf("值不对：%q", res.Value)
	}
	// 独立预算：总耗时约等于「一个候选的预算」，不是「两个候选各等一次」更不是「等到天荒地老」。
	if elapsed > 3*budget {
		t.Fatalf("耗时 %v，说明候选之间在共用/叠加预算", elapsed)
	}
}

// 用例 2：命令正常退出但一个字都没输出。取不到要说「没有输出」，不能只留个空串。
func TestAskSaysWhyWhenOutputEmpty(t *testing.T) {
	bin := fake(t, "exit 0\n")
	res := Ask(bin, [][]string{{"-v"}}, 1*time.Second, versionLike)
	if res.Got() {
		t.Fatalf("空输出不该被当成值：%q", res.Value)
	}
	why := res.Why()
	if !strings.Contains(why, "-v") || !strings.Contains(why, "没有输出") {
		t.Fatalf("Why 该点名候选参数与「没有输出」，实际 %q", why)
	}
}

// 用例 3：有输出，但没有一行像值（启动日志里也有时间戳，不能拿来当版本）。
func TestAskRejectsOutputThatDoesNotLookLikeValue(t *testing.T) {
	bin := fake(t, "echo 'INFO[2026-12-27T08:57:01+08:00] Start initial configuration in progress'\necho 'time=\"2026-12-27T08:57:01+08:00\" level=info msg=\"Geodata Loader mode: memconservative\"'\n")
	res := Ask(bin, [][]string{{"version"}}, 1*time.Second, versionLike)
	if res.Got() {
		t.Fatalf("启动日志被当成了值：%q", res.Value)
	}
	if why := res.Why(); !strings.Contains(why, "没有像值的行") {
		t.Fatalf("Why 该说「输出里没有像值的行」，实际 %q", why)
	}
}

// 用例 4：候选以非 0 退出。Why 要说清是退出码失败，而不是「输出不像值」。
func TestAskSaysWhyWhenCommandFails(t *testing.T) {
	bin := fake(t, "echo 'unknown flag' >&2\nexit 3\n")
	res := Ask(bin, [][]string{{"--bogus"}}, 1*time.Second, versionLike)
	if res.Got() {
		t.Fatalf("非 0 退出不该被当成取到值：%q", res.Value)
	}
	if why := res.Why(); !strings.Contains(why, "退出码") {
		t.Fatalf("Why 该说退出码，实际 %q", why)
	}
}

// 用例 5：值必须是被 accept 挑出来的**那一行**，不是整段输出拼起来的字符串。
func TestAskReturnsTheAcceptedLineOnly(t *testing.T) {
	bin := fake(t, "echo 'booting...'\necho 'Mihomo Meta v1.19.33 darwin arm64 with go1.26.10'\necho 'Use tags: with_gvisor'\n")
	res := Ask(bin, [][]string{{"version"}}, 1*time.Second, versionLike)
	if !res.Got() {
		t.Fatalf("应取到版本行：%s", res.Why())
	}
	if strings.Contains(res.Value, "booting") || strings.Contains(res.Value, "Use tags") {
		t.Fatalf("值里混进了别的行：%q", res.Value)
	}
	if !strings.Contains(res.Value, "1.19.33") {
		t.Fatalf("值不是版本行：%q", res.Value)
	}
}
