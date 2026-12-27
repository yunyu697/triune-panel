package api

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"triune/internal/core"
	"triune/internal/proc"
)

// fakeBin 造一个「外部命令」：把所有参数都当噪音，按 body 行为。
func fakeBin(t *testing.T, body string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "fake-core")
	if err := os.WriteFile(p, []byte("#!/bin/sh\n"+body), 0o755); err != nil {
		t.Fatal(err)
	}
	return p
}

// TestBinVersionResultExplainsFailure 「取不到版本」必须带着原因回来，
// 不能只是一个空串：空串到了响应里，人就只剩「预检没过」一句话。
func TestBinVersionResultExplainsFailure(t *testing.T) {
	// 一个字都不输出
	silent := fakeBin(t, "exit 0\n")
	res := binVersionResult("singbox", silent)
	if res.Got() {
		t.Fatalf("空输出不该算取到版本：%q", res.Value)
	}
	if why := res.Why(); !strings.Contains(why, "没有输出") {
		t.Fatalf("原因该说「没有输出」，实际 %q", why)
	}

	// 有输出，但只有启动日志（时间戳长得像版本号）
	logs := fakeBin(t, "echo 'INFO[2026-12-27T08:57:01+08:00] Start initial configuration in progress' 1>&2\nexit 1\n")
	res = binVersionResult("mihomo", logs)
	if res.Got() {
		t.Fatalf("启动日志不该被当成版本：%q", res.Value)
	}
	why := res.Why()
	if !strings.Contains(why, "-v") || !strings.Contains(why, "version") {
		t.Fatalf("原因该点名两个候选参数，实际 %q", why)
	}
}

// TestExportVerifySaysWhenVersionUnavailable 内核拒绝配置、又取不到版本时，
// 响应里必须自己说出「取不到版本」，而不是静默跳过字段级诊断。
func TestExportVerifySaysWhenVersionUnavailable(t *testing.T) {
	a := newAuthTestServer(t)
	// 校验会在数据目录下建 cores/<内核>（内核 home），所以这台 Server 得有 Pipe。
	a.Pipe = &core.PipelineManager{DataDir: a.DataDir, ProcMgr: proc.NewManager(), Settings: a.Store}
	tok := loginAs(t, a, "admin", "admin")
	bin := fakeBin(t, "echo 'INFO[2026-12-27T08:57:01+08:00] Start initial configuration in progress' 1>&2\nexit 1\n")
	if err := a.Store.SetSetting("bin_singbox", bin); err != nil {
		t.Fatal(err)
	}
	w := do(a, tok, "POST", "/api/export/verify", map[string]any{
		"core":    "singbox",
		"content": `{"log":{"level":"info"},"outbounds":[{"type":"direct","tag":"direct"}]}`,
	})
	if w.Code != 200 {
		t.Fatalf("状态码 %d：%s", w.Code, w.Body.String())
	}
	var resp map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if ok, _ := resp["ok"].(bool); ok {
		t.Fatalf("内核都退出了，不该算通过：%v", resp)
	}
	note, _ := resp["version_note"].(string)
	if !strings.Contains(note, "取不到") || !strings.Contains(note, "试过") {
		t.Fatalf("version_note 该说清取不到版本与试过什么，实际 %q", note)
	}
	hint, _ := resp["hint"].(string)
	if !strings.Contains(hint, "取不到") || !strings.Contains(hint, "singbox") {
		t.Fatalf("hint 该明说取不到版本并指出内核，实际 %q", hint)
	}
}
