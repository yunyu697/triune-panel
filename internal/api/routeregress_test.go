package api

// 分流回归的判据测试。样本表是「已知会坏的域名」，判据必须能区分三件事：
// 走对了、走错了、判不了（靠规则集、面板读不到集合内容）。
//
// 这里不重复 ExplainRoute 的求解测试——那批在 routeexplain_test.go。这一层只测
// 「回归卡会不会把该红的判红、该黄的判黄」。

import (
	"strings"
	"testing"
)

// 拿真生成器产物跑一遍：均衡日常预设（广告拦截 + 国内直连）、没有游戏集合。
// 预期：系统规则类全过；米哈游两条因「没引用集合」而 skip；拦截豁免两条在
// 广告集之前，按域名规则判过，但前面有拒绝类集合——应判 warn 而不是 pass。
func TestRegressOnGeneratedConfig(t *testing.T) {
	g := genMihomo("client", testNodes(), adSets(), nil, new([]string), genOpts{})
	v := evalRegress("mihomo", g.doc)

	if v.Total != len(regressCases()) {
		t.Fatalf("应逐条跑完样本，实际 total=%d cases=%d", v.Total, len(regressCases()))
	}
	if v.Fail != 0 {
		for _, it := range v.Items {
			if it.Status == "fail" {
				t.Errorf("%s 不应判红：实际走 %s（%q）", it.Domain, it.Actual, it.Rule)
			}
		}
	}
	// 系统直连类是产物里的固定规则，必须全部走到位。
	if v.Pass < 8 {
		t.Errorf("系统规则类应有足够多通过项，实际 pass=%d（items=%d）", v.Pass, len(v.Items))
	}
	// 没勾游戏集合：这两条不是失败，是「不适用」。
	if v.Skip < 2 {
		t.Errorf("没引用游戏集合时应至少 2 条 skip，实际 %d", v.Skip)
	}
	for _, it := range v.Items {
		if it.Set != "" && it.Status != "skip" {
			t.Errorf("%s 依赖 %s，当前产物没有它，应判 skip，实际 %s", it.Domain, it.Set, it.Status)
		}
	}
}

// 真产物里豁免排在广告集之前（applyBuiltin 先落系统直连规则），所以红果那条
// 现在应当判 pass——这条断言同时是「那次事故没有被改回去」的证据。
func TestRegressExemptionOrderIsCorrect(t *testing.T) {
	g := genMihomo("client", testNodes(), adSets(), nil, new([]string), genOpts{})
	v := evalRegress("mihomo", g.doc)

	var got *regressItem
	for i := range v.Items {
		if v.Items[i].Domain == "log5-applog.fqnovel.com" {
			got = &v.Items[i]
		}
	}
	if got == nil {
		t.Fatal("样本里应含 log5-applog.fqnovel.com")
	}
	if got.Status != "pass" {
		t.Errorf("豁免排在广告集之前，应判 pass，实际 %s（%q）", got.Status, got.Hint)
	}
	if got.Actual != "DIRECT" {
		t.Errorf("应判 DIRECT，实际 %q", got.Actual)
	}
}

// 顺序反过来的情形：拒绝类集合在前、豁免在后。域名规则仍能算出 DIRECT，但
// 集合先命中就 RST——红果那次正是这样。判不了就别说死，必须降成 warn。
func TestRegressWarnsWhenRejectSetComesFirst(t *testing.T) {
	doc := map[string]any{"rules": []any{
		"RULE-SET,geosite-category-ads-all,REJECT",
		"DOMAIN-KEYWORD,applog,DIRECT",
		"MATCH,PROXY",
	}}
	v := evalRegress("mihomo", doc)

	var got *regressItem
	for i := range v.Items {
		if v.Items[i].Domain == "log5-applog.fqnovel.com" {
			got = &v.Items[i]
		}
	}
	if got == nil {
		t.Fatal("样本里应含 log5-applog.fqnovel.com")
	}
	if got.Status != "warn" {
		t.Errorf("前面有拒绝类规则集时应判 warn，实际 %s（hint=%q）", got.Status, got.Hint)
	}
	if got.Actual != "DIRECT" {
		t.Errorf("按域名规则应判 DIRECT，实际 %q", got.Actual)
	}
	if v.Warn == 0 {
		t.Error("汇总里 warn 计数应大于 0")
	}
}

// 期望与产物对不上时必须判红，而不是沉默地算过。
func TestRegressDetectsWrongDirection(t *testing.T) {
	doc := map[string]any{"rules": []any{
		"DOMAIN,mesu.apple.com,PROXY", // 系统更新被写成代理：错
		"MATCH,PROXY",
	}}
	v := evalRegress("mihomo", doc)
	var hit bool
	for _, it := range v.Items {
		if it.Domain == "mesu.apple.com" {
			hit = true
			if it.Status != "fail" {
				t.Errorf("系统更新走代理应判 fail，实际 %s", it.Status)
			}
			if it.Actual != "PROXY" {
				t.Errorf("actual 应为 PROXY，实际 %q", it.Actual)
			}
		}
	}
	if !hit {
		t.Fatal("样本里应含 mesu.apple.com")
	}
	if v.Fail == 0 {
		t.Error("应统计出 fail")
	}
}

// 规则集排在兜底之后等于没插：位置不对必须红，不能只看「规则在不在」。
func TestRegressRuleSetAfterFallback(t *testing.T) {
	doc := map[string]any{"rules": []any{
		"MATCH,PROXY",
		"RULE-SET,geosite-mihoyo-cn,DIRECT", // 在兜底之后，永远不会生效
	}}
	v := evalRegress("mihomo", doc)
	for _, it := range v.Items {
		if it.Set != "geosite-mihoyo-cn" {
			continue
		}
		if it.Status != "fail" {
			t.Errorf("集合规则排在兜底之后应判 fail，实际 %s", it.Status)
		}
		if !strings.Contains(it.Hint, "兜底") {
			t.Errorf("hint 应说明它排在兜底之后，实际 %q", it.Hint)
		}
		return
	}
	t.Fatal("样本里应含依赖 geosite-mihoyo-cn 的一条")
}

// 样本表本身：类名、域名、期望都不能空；期望只能是三个走向之一。
func TestRegressCasesWellFormed(t *testing.T) {
	seen := map[string]bool{}
	for _, c := range regressCases() {
		if c.Class == "" || c.Domain == "" || c.Why == "" {
			t.Errorf("样本字段不全：%+v", c)
		}
		switch c.Want {
		case "DIRECT", "PROXY", "REJECT":
		default:
			t.Errorf("%s 的期望 %q 不是合法走向", c.Domain, c.Want)
		}
		key := c.Class + "/" + c.Domain
		if seen[key] {
			t.Errorf("样本重复：%s", key)
		}
		seen[key] = true
	}
}

// 三套内核同一件事的写法不一样：「直连」在 mihomo 里是 DIRECT，在 sing-box /
// xray 里是 direct（outbound 名）。判据必须归一，否则会整片误红。
func TestRegressSingboxAndXrayWording(t *testing.T) {
	ver, err := parseSBVersion("1.14")
	if err != nil {
		t.Fatal(err)
	}
	sb := genSingbox("main-router", ver, testNodes(), adSets(), nil, new([]string), genOpts{})
	v := evalRegress("singbox", sb.doc)
	if v.Fail != 0 {
		for _, it := range v.Items {
			if it.Status == "fail" {
				t.Errorf("sing-box：%s 不该判红（实际 %q）", it.Domain, it.Actual)
			}
		}
	}

	// xray 的规则来自导入的路由段：outboundTag + domain 数组。
	xr := map[string]any{"routing": map[string]any{"rules": []any{
		map[string]any{"domain": []any{"mesu.apple.com"}, "outboundTag": "direct"},
		map[string]any{"outboundTag": "proxy", "network": "tcp,udp"},
	}}}
	xv := evalRegress("xray", xr)
	for _, it := range xv.Items {
		if it.Domain != "mesu.apple.com" {
			continue
		}
		if it.Status != "pass" {
			t.Errorf("xray：mesu.apple.com 走 direct 应判 pass，实际 %s（%q）", it.Status, it.Actual)
		}
		if it.Index != 1 {
			t.Errorf("xray：应指向第 1 条规则，实际 %d", it.Index)
		}
	}
}

// 没开广告拦截时，拦截豁免这两条不适用：产物里没有拒绝规则，谈豁免没意义。
// 判红会让人以为「配置坏了」，实际只是这一项没开。
func TestRegressExemptionSkipsWithoutBlocking(t *testing.T) {
	g := genMihomo("client", testNodes(), nil, nil, new([]string), genOpts{})
	v := evalRegress("mihomo", g.doc)
	seen := 0
	for _, it := range v.Items {
		if it.Class != "拦截豁免" {
			continue
		}
		seen++
		if it.Status != "skip" {
			t.Errorf("%s 在没开拦截时应判 skip，实际 %s", it.Domain, it.Status)
		}
		if !strings.Contains(it.Hint, "没有开广告拦截") {
			t.Errorf("skip 的理由要说明是没开拦截，实际 %q", it.Hint)
		}
	}
	if seen != 2 {
		t.Fatalf("拦截豁免应有 2 条样本，实际 %d", seen)
	}
}
