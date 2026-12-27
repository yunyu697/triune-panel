package api

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

// versionResp 取一次 /api/version 的响应体。
func versionResp(t *testing.T, a *Server, tok string) map[string]any {
	t.Helper()
	w := do(a, tok, "GET", "/api/version", nil)
	if w.Code != 200 {
		t.Fatalf("状态码 %d：%s", w.Code, w.Body.String())
	}
	var resp map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	return resp
}

// TestVersionSaysWhyBinaryVersionUnreadable 磁盘上的二进制读不到版本时，
// 响应要带一句原因：界面上「（读不到）」这三个字解释不了任何一步，
// 而这里恰好是「二进制换了、进程没换」唯一的现场。
func TestVersionSaysWhyBinaryVersionUnreadable(t *testing.T) {
	a := newAuthTestServer(t)
	tok := loginAs(t, a, "admin", "admin")
	oldProbe := probeVer
	defer func() { probeVer = oldProbe }()
	probeVer = func(string) (string, error) {
		return "", errors.New("取不到 triune-panel 的版本：试过 -version（退出码非 0（exit status 1））")
	}

	resp := versionResp(t, a, tok)
	if v, _ := resp["binary_version"].(string); v != "" {
		t.Fatalf("读不到时 binary_version 应是空串（界面据此判「读不到」），实际 %q", v)
	}
	note, _ := resp["binary_version_note"].(string)
	if !strings.Contains(note, "取不到") || !strings.Contains(note, "-version") {
		t.Fatalf("原因要带上探测过程原话，实际 %q", note)
	}
	if from, _ := resp["binary_version_from"].(string); from != "现场读取" {
		t.Fatalf("第一次读该标「现场读取」，实际 %q", from)
	}
}

// TestVersionDistinguishesCacheHit 缓存命中与现场读取要分得清，
// 且命中时不能再 fork 一次进程（页面每次加载都会问）。
func TestVersionDistinguishesCacheHit(t *testing.T) {
	a := newAuthTestServer(t)
	tok := loginAs(t, a, "admin", "admin")
	oldProbe := probeVer
	defer func() { probeVer = oldProbe }()
	calls := 0
	probeVer = func(string) (string, error) {
		calls++
		return "triune-panel v9.9.9 (linux/amd64)", nil
	}

	first := versionResp(t, a, tok)
	if from, _ := first["binary_version_from"].(string); from != "现场读取" {
		t.Fatalf("第一次该是现场读取，实际 %q", from)
	}
	if v, _ := first["binary_version"].(string); !strings.Contains(v, "9.9.9") {
		t.Fatalf("版本行不对：%q", v)
	}
	second := versionResp(t, a, tok)
	if from, _ := second["binary_version_from"].(string); from != "缓存" {
		t.Fatalf("10 秒内第二次该是缓存，实际 %q", from)
	}
	if calls != 1 {
		t.Fatalf("缓存命中不该再探测，实际探测 %d 次", calls)
	}
	if note, _ := second["binary_version_note"].(string); note != "" {
		t.Fatalf("读到了就不该有「读不到」的原因，实际 %q", note)
	}
}

// TestVersionCacheAlsoCarriesTheReason 缓存命中时原因也要跟着走：
// 否则界面在第二次刷新时又变回「（读不到）」三个字，人以为换了台机器。
func TestVersionCacheAlsoCarriesTheReason(t *testing.T) {
	a := newAuthTestServer(t)
	tok := loginAs(t, a, "admin", "admin")
	oldProbe := probeVer
	defer func() { probeVer = oldProbe }()
	probeVer = func(string) (string, error) { return "", errors.New("取不到：试过 -version（没有输出）") }

	first := versionResp(t, a, tok)
	second := versionResp(t, a, tok)
	n1, _ := first["binary_version_note"].(string)
	n2, _ := second["binary_version_note"].(string)
	if n1 == "" || n1 != n2 {
		t.Fatalf("两次的原因要一致且非空：%q / %q", n1, n2)
	}
	if from, _ := second["binary_version_from"].(string); from != "缓存" {
		t.Fatalf("第二次该标缓存，实际 %q", from)
	}
}
