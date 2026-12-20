package api

// 「这个域名会走哪」的测试。
//
// 断言的重点不是「能不能算出来」，而是**结论可不可信**：同一句「走 PROXY」，
// 在「前面没有任何规则」和「前面压着三条规则集」两种情况下含义完全不同。
// 所以每条用例都钉住 verdict 与 skipped，而不只看 policy。

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"triune/internal/model"
)

func mihomoDoc() map[string]any {
	return map[string]any{
		"rules": []any{
			"DOMAIN-SUFFIX,apple.com,DIRECT", // 1
			"RULE-SET,cn-domain,DIRECT",      // 2 规则集，面板没内容
			"IP-CIDR,1.2.3.0/24,DIRECT",      // 3 IP，按域名判不了
			"DOMAIN-KEYWORD,google,PROXY",    // 4
			"MATCH,PROXY",                    // 5 兜底
		},
	}
}

func singboxDoc() map[string]any {
	return map[string]any{
		"route": map[string]any{
			"rules": []any{
				// 一条规则的域名是数组：展开成两行，但对外仍算第 1 条
				map[string]any{"domain_suffix": []any{"apple.com", "icloud.com"}, "outbound": "DIRECT"},
				// 规则集：没内容可判
				map[string]any{"rule_set": []any{map[string]any{"tag": "geosite-cn"}}, "outbound": "DIRECT"},
				// 域名 + IP 双条件：域名命中不等于最终命中
				map[string]any{"domain": []any{"exact.example"}, "ip_cidr": []any{"10.0.0.0/8"}, "outbound": "PROXY"},
				// udp-only：对 HTTPS 连接不成立，不能当兜底
				map[string]any{"network": "udp", "outbound": "REJECT"},
				// 真正的兜底
				map[string]any{"outbound": "PROXY"},
			},
		},
	}
}

func xrayDoc() map[string]any {
	return map[string]any{
		"routing": map[string]any{
			"rules": []any{
				map[string]any{"domain": []any{"domain:apple.com", "full:exact.example"}, "outboundTag": "direct"},
				map[string]any{"ip": []any{"1.1.1.1"}, "outboundTag": "block"},
				map[string]any{"network": "tcp,udp", "outboundTag": "direct"},
			},
		},
	}
}

func TestExplainDocMihomo(t *testing.T) {
	cases := []struct {
		domain  string
		policy  string
		ruleNo  int
		verdict string
	}{
		{"apple.com", "DIRECT", 1, "certain"},
		{"www.apple.com", "DIRECT", 1, "certain"},
		// 命中的关键字规则前面压着规则集与 IP 两类没参与判断的规则
		{"www.google.com.hk", "PROXY", 4, "after-skipped"},
		// 落到兜底，同样要交代前面跳过了什么
		{"bing.com", "PROXY", 5, "after-skipped"},
	}
	for _, c := range cases {
		v := explainDoc(c.domain, model.CoreMihomo, mihomoDoc())
		if v.Hit == nil {
			t.Fatalf("%s 应命中，实际未命中", c.domain)
		}
		if v.Hit.Policy != c.policy || v.Hit.Index != c.ruleNo {
			t.Errorf("%s 应落到第 %d 条 %s，实际第 %d 条 %s",
				c.domain, c.ruleNo, c.policy, v.Hit.Index, v.Hit.Policy)
		}
		if v.Verdict != c.verdict {
			t.Errorf("%s verdict 应 %s，实际 %s", c.domain, c.verdict, v.Verdict)
		}
	}
	// 规则集与 IP 两类都必须出现在 skipped 里，否则用户看不到「哪些没算」
	v := explainDoc("bing.com", model.CoreMihomo, mihomoDoc())
	kinds := map[string]int{}
	for _, s := range v.Skipped {
		kinds[s.Kind]++
	}
	if kinds["ruleset"] != 1 || kinds["ip"] != 1 {
		t.Errorf("skipped 应含 1 条 ruleset 与 1 条 ip，实际 %v", kinds)
	}
}

func TestExplainDocSingBox(t *testing.T) {
	// 域名数组展开成多行，但对外仍是第 1 条
	v := explainDoc("icloud.com", model.CoreSingBox, singboxDoc())
	if v.Hit == nil || v.Hit.Index != 1 || v.Hit.Policy != "DIRECT" || v.Hit.Kind != "suffix" {
		t.Fatalf("icloud.com 应命中第 1 条 suffix DIRECT，实际 %+v", v.Hit)
	}
	if v.Verdict != "certain" {
		t.Errorf("icloud.com 前面没有跳过项，verdict 应 certain，实际 %s", v.Verdict)
	}

	// 域名 + IP 双条件：结论要带「还要求 ip_cidr」的提示
	v = explainDoc("exact.example", model.CoreSingBox, singboxDoc())
	if v.Hit == nil || v.Hit.Index != 3 {
		t.Fatalf("exact.example 应命中第 3 条，实际 %+v", v.Hit)
	}
	if !hasNote(v.Notes, "额外要求") || !hasNote(v.Notes, "ip_cidr") {
		t.Errorf("双条件规则应在 notes 里提示额外关卡，实际 %v", v.Notes)
	}

	// udp-only 的那条不能顶掉真正的兜底
	v = explainDoc("unknown.test", model.CoreSingBox, singboxDoc())
	if v.Hit == nil || v.Hit.Index != 5 || v.Hit.Policy != "PROXY" {
		t.Fatalf("unknown.test 应落到第 5 条兜底，实际 %+v", v.Hit)
	}
}

func TestExplainDocXray(t *testing.T) {
	v := explainDoc("www.apple.com", model.CoreXray, xrayDoc())
	if v.Hit == nil || v.Hit.Index != 1 || v.Hit.Kind != "suffix" {
		t.Fatalf("www.apple.com 应命中第 1 条 suffix，实际 %+v", v.Hit)
	}
	// full: 前缀是精确匹配，不是后缀
	v = explainDoc("exact.example", model.CoreXray, xrayDoc())
	if v.Hit == nil || v.Hit.Kind != "exact" {
		t.Fatalf("full: 应解析成精确匹配，实际 %+v", v.Hit)
	}
	// network=tcp,udp 的兜底仍然算兜底（它不筛域名）
	v = explainDoc("other.test", model.CoreXray, xrayDoc())
	if v.Hit == nil || v.Hit.Index != 3 || v.Verdict != "after-skipped" {
		t.Fatalf("other.test 应落到第 3 条且 after-skipped，实际 %+v / %s", v.Hit, v.Verdict)
	}
}

func TestExplainDocNeverWhenNoMatch(t *testing.T) {
	doc := map[string]any{
		"routing": map[string]any{
			"rules": []any{
				map[string]any{"domain": []any{"domain:apple.com"}, "outboundTag": "direct"},
			},
		},
	}
	v := explainDoc("nothing.test", model.CoreXray, doc)
	if v.Verdict != "never" || v.Hit != nil {
		t.Fatalf("没有兜底时应 never 且不给 hit，实际 %s / %+v", v.Verdict, v.Hit)
	}
}

func TestNormalizeDomainQuery(t *testing.T) {
	cases := map[string]string{
		"  Apple.COM  ":                  "apple.com",
		"https://www.apple.com/cn/store": "www.apple.com",
		"www.apple.com:443":              "www.apple.com",
		"*.apple.com":                    "apple.com",
		"apple.com.":                     "apple.com",
		"user@app.apple.com":             "app.apple.com",
		"":                               "",
	}
	for in, want := range cases {
		if got := normalizeDomainQuery(in); got != want {
			t.Errorf("归一 %q 应得 %q，实际 %q", in, want, got)
		}
	}
}

func TestRouteExplainHTTP(t *testing.T) {
	a := newAuthTestServer(t)
	withPipeline(t, a)
	mkXrayInbound(t, a, "vless", 24443)
	h := a.Handler()
	tok := loginForToken(t, a)

	// 缺参数与非法参数都必须是 400，且话说清楚
	for _, path := range []string{"/api/route/explain", "/api/route/explain?domain=", "/api/route/explain?domain=a%20b"} {
		w := apiReq(t, h, tok, "GET", path, "")
		if w.Code != http.StatusBadRequest {
			t.Errorf("%s 应 400，实际 %d: %s", path, w.Code, w.Body.String())
		}
	}

	// 真实产物的形状每次内核升级都可能变，所以只断言「能算、字段齐全」，
	// 具体规则条数交给上面三套构造用例。
	w := apiReq(t, h, tok, "GET", "/api/route/explain?domain=www.apple.com&core=xray", "")
	if w.Code != http.StatusOK {
		t.Fatalf("应 200，实际 %d: %s", w.Code, w.Body.String())
	}
	var v routeExplainView
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatalf("解析响应: %v", err)
	}
	if v.Domain != "www.apple.com" || v.Core != model.CoreXray {
		t.Errorf("响应应回显域名与内核，实际 %s / %s", v.Domain, v.Core)
	}
	if v.Verdict == "" {
		t.Error("verdict 不能为空——前端靠它决定口气")
	}
	if !strings.Contains(w.Body.String(), "verdict") {
		t.Error("响应里必须有 verdict 字段")
	}
}
