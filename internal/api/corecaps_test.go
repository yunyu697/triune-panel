package api

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// ==================== 产物目标版本的判据（T41） ====================
//
// 这一组用例钉的是「哪个字段从哪个版本起支持」这张表本身：表里的每一条都必须
// 来自真起一次内核的读数（见 docs/known-limits.md KL-10 / KL-11），不许凭心智
// 模型推断；命中冲突时必须说清**该改哪个字段**，而不是只说「版本不支持」。

// TestVersionRulesMihomoMRS 产物里的 mrs 规则集对 1.17 是不兼容组合。
// 实测：mihomo 1.17.0 → ERRO unsupported format type: mrs；1.18.10 → 通过。
func TestVersionRulesMihomoMRS(t *testing.T) {
	content := "rule-providers:\n    geosite-cn:\n        format: mrs\n        url: https://x/cn.mrs\n"
	if got := checkProductVersion("mihomo", mustVer(t, "1.17"), content); len(got) != 1 {
		t.Fatalf("mihomo 1.17 + mrs 应命中 1 条冲突，实际 %d: %+v", len(got), got)
	} else {
		c := got[0]
		if !strings.Contains(c.Field, "rule-providers") || !strings.Contains(c.Field, "format") {
			t.Errorf("冲突应点名 rule-providers 的 format 字段，实际 %q", c.Field)
		}
		if !strings.Contains(c.Fix, "1.18") || !strings.Contains(c.Fix, "yaml") {
			t.Errorf("修法应同时给出「升内核」与「换 format」两条出口，实际 %q", c.Fix)
		}
		if !strings.Contains(c.Reading, "1.17.0") || !strings.Contains(c.Reading, "unsupported format type") {
			t.Errorf("读数必须带被测二进制与内核原话，实际 %q", c.Reading)
		}
	}
	if got := checkProductVersion("mihomo", mustVer(t, "1.18"), content); len(got) != 0 {
		t.Errorf("mihomo 1.18 + mrs 不应有冲突，实际 %+v", got)
	}
}

// TestVersionRulesSBDownloadDetour 1.15 起 download_detour 被 legacy 门禁拦成 FATAL。
// 实测：1.13.9 接受 / 1.14.4 接受（打 deprecation）/ 1.15.0-beta.6 FATAL。
func TestVersionRulesSBDownloadDetour(t *testing.T) {
	content := `{"route":{"rule_set":[{"tag":"geosite-cn","type":"remote","format":"binary","download_detour":"direct"}]}}`
	for _, v := range []string{"1.13", "1.14"} {
		if got := checkProductVersion("singbox", mustVer(t, v), content); len(got) != 0 {
			t.Errorf("sing-box %s 仍接受 download_detour，不该报冲突: %+v", v, got)
		}
	}
	got := checkProductVersion("singbox", mustVer(t, "1.15"), content)
	if len(got) != 1 {
		t.Fatalf("sing-box 1.15 + download_detour 应命中 1 条，实际 %d: %+v", len(got), got)
	}
	if !strings.Contains(got[0].Fix, "http_client") {
		t.Errorf("修法必须点名该换成 http_client，实际 %q", got[0].Fix)
	}
	if !strings.Contains(got[0].Reading, "1.15.0-beta.6") {
		t.Errorf("读数必须带真起过的二进制版本，实际 %q", got[0].Reading)
	}
}

// TestVersionRulesSBHTTPClients http_clients 是 1.14 才有的字段，喂给 1.13 是
// unknown field。实测：1.13.9 → FATAL unknown field "http_clients"。
func TestVersionRulesSBHTTPClients(t *testing.T) {
	content := `{"http_clients":[{"tag":"ruleset-direct"}],"route":{"rule_set":[{"tag":"geosite-cn","http_client":"ruleset-direct"}]}}`
	got := checkProductVersion("singbox", mustVer(t, "1.13"), content)
	if len(got) == 0 {
		t.Fatal("sing-box 1.13 + http_clients 应报冲突")
	}
	joined := got[0].Field + " | " + got[0].Fix
	if !strings.Contains(joined, "http_client") || !strings.Contains(joined, "download_detour") {
		t.Errorf("冲突应点名 http_client 并指出 1.13 可用的替代字段 download_detour，实际 %q", joined)
	}
	if got := checkProductVersion("singbox", mustVer(t, "1.14"), content); len(got) != 0 {
		t.Errorf("1.14 起 http_clients 合法，不该报冲突: %+v", got)
	}
}

// TestExportMihomoOldTargetRejected 导出侧硬拦：给 1.17 生成 mrs 产物是「生成了
// 也用不了」，必须在导出时就 422 并说清改哪个字段——不能只留一句文档里的限制。
func TestExportMihomoOldTargetRejected(t *testing.T) {
	a := newAuthTestServer(t)
	tok := loginForToken(t, a)
	// 入站内核用 sing-box（mihomo 是兼容内核，建不了入站），导出内核才是 mihomo
	exportFixture(t, a, tok,
		`{"name":"hk","core":"singbox","protocol":"vless","port":24443,"tag":"hk","enabled":true}`)

	w := apiReq(t, a.Handler(), tok, "POST", "/api/export/config",
		`{"core":"mihomo","target":"client","inbound_ids":[1],"scenario":"balanced","core_version":"1.17",`+
			`"sets":[{"id":"geosite-cn","policy":"DIRECT"}]}`)
	if w.Code != http.StatusUnprocessableEntity {
		t.Fatalf("mihomo 1.17 目标应 422，实际 %d: %s", w.Code, w.Body.String())
	}
	body := w.Body.String()
	for _, want := range []string{"rule-providers", "1.18", "version_conflict"} {
		if !strings.Contains(body, want) {
			t.Errorf("422 文案缺少 %q，实际: %s", want, body)
		}
	}
	if strings.Contains(body, `"content"`) {
		t.Error("被拦下的导出不该回传产物正文")
	}

	// 1.18 目标必须照常生成，且产物里确实是 mrs
	w = apiReq(t, a.Handler(), tok, "POST", "/api/export/config",
		`{"core":"mihomo","target":"client","inbound_ids":[1],"scenario":"balanced","core_version":"1.18",`+
			`"sets":[{"id":"geosite-cn","policy":"DIRECT"}]}`)
	if w.Code != http.StatusOK {
		t.Fatalf("mihomo 1.18 目标应 200，实际 %d: %s", w.Code, w.Body.String())
	}
	if !strings.Contains(w.Body.String(), "format: mrs") {
		t.Error("1.18 产物里应保留 mrs 规则集")
	}
	if !strings.Contains(w.Body.String(), `"core_version":"1.18"`) {
		t.Error("mihomo 产物也要回传 core_version，前端要显示这份配置是给哪个版本写的")
	}
}

// TestMihomoVersionParse 版本字符串解析：mihomo 的 version 输出是启动日志，
// 而且用户手填的形态会有 v 前缀 / 三段 / 两段。
func TestMihomoVersionParse(t *testing.T) {
	cases := map[string]string{
		"":            defaultMihomoVersion.String(),
		"1.18":        "1.18",
		"v1.18.10":    "1.18.10",
		"1.17.0":      "1.17",
		"1.19.33":     "1.19.33",
		"Meta 1.18.0": "",
	}
	for in, want := range cases {
		v, err := parseMihomoVersion(in)
		if want == "" {
			if err == nil {
				t.Errorf("%q 应报解析失败（不能把日志当版本号）", in)
			}
			continue
		}
		if err != nil {
			t.Errorf("%q 解析失败: %v", in, err)
			continue
		}
		if v.String() != want {
			t.Errorf("%q → %s，期望 %s", in, v.String(), want)
		}
	}
}

func mustVer(t *testing.T, s string) sbVersion {
	t.Helper()
	v, err := parseSBVersion(s)
	if err != nil {
		t.Fatalf("parse %q: %v", s, err)
	}
	return v
}

// TestBinVersionMihomoDoesNotHang 复现「mihomo version 子命令其实在起实例」：
// 老实现先试 `version`，3 秒超时被 kill，接着同一个已超时的 ctx 让 `-v` 必然失败，
// 于是版本行是空串——预检红了却说不出该改哪个字段（T41 取证时撞到）。
func TestBinVersionMihomoDoesNotHang(t *testing.T) {
	dir := t.TempDir()
	bin := filepath.Join(dir, "fake-mihomo")
	// version：睡 10 秒（模拟真 mihomo 起实例不退出）；-v：正常打印版本
	script := "#!/bin/sh\nif [ \"$1\" = \"version\" ]; then sleep 10; fi\necho 'Mihomo Meta v1.17.0 darwin arm64'\n"
	if err := os.WriteFile(bin, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	t0 := time.Now()
	got := binVersion("mihomo", bin)
	if !strings.Contains(got, "1.17.0") {
		t.Fatalf("应拿到 -v 的版本行，实际 %q", got)
	}
	if v, ok := kernelVersion(got); !ok || v.String() != "1.17" {
		t.Fatalf("版本行应能解析成 1.17，实际 %q → %v", got, v)
	}
	if d := time.Since(t0); d > 6*time.Second {
		t.Fatalf("不该等满 version 的超时（耗时 %v）", d)
	}
	// sing-box 的 version 子命令是真的打印版本，别为了 mihomo 把它绕开
	bin2 := filepath.Join(dir, "fake-sing")
	if err := os.WriteFile(bin2, []byte("#!/bin/sh\necho 'sing-box version 1.15.0-beta.6'\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	if got := binVersion("singbox", bin2); !strings.Contains(got, "1.15.0-beta.6") {
		t.Fatalf("sing-box 应从 version 子命令取到版本，实际 %q", got)
	}
}

// TestFirstVersionLineSkipsStartupLogs 启动日志里也有时间戳，不能被当成版本行。
func TestFirstVersionLineSkipsStartupLogs(t *testing.T) {
	logs := "INFO[2026-12-27T08:57:01.200632+08:00] Start initial configuration in progress\n" +
		"time=\"2026-12-27T08:57:01+08:00\" level=info msg=\"Geodata Loader mode: memconservative\"\n"
	if got := firstVersionLine(logs); got != "" {
		t.Errorf("纯启动日志不该给出「版本行」，实际 %q", got)
	}
}
