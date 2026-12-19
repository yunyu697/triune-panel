package api

import (
	"strings"
	"testing"
)

// 这一组用例来自真实故障单，不是构造的样例。每个断言抓的是「规则顺序 +
// 豁免 / 系统直连是否生效」，不判上游集合内容是否漂移（那是 check-cn-drift.py）。
// 加新故障时，先在这里补一行，再改代码——这样下一个同类问题会先红。

func nsOne(tag, policy string) []normSet {
	name := strings.TrimPrefix(tag, "geosite-")
	return []normSet{{
		Tag: tag, URL: "http://mirror/geosite/" + name + ".mrs",
		Behavior: "domain", Policy: policy, Format: "mrs", Interval: 86400,
	}}
}

func explainGen(t *testing.T, sets []normSet, custom []string, stub map[string][]string, domain string) RouteHit {
	t.Helper()
	g := genMihomo("client", testNodes(), sets, custom, new([]string), genOpts{})
	rules := mihomoRuleList(t, g)
	hit, ok := ExplainRoute(rules, stub, domain)
	if !ok {
		t.Fatalf("%s 没有命中任何规则（产物最后一条应是 MATCH）\n规则: %v", domain, rules)
	}
	return hit
}

func assertHit(t *testing.T, hit RouteHit, domain, policy, rule string) {
	t.Helper()
	if hit.Policy != policy {
		t.Errorf("%s 期望 %s，实际 %s（命中第 %d 条 %q）", domain, policy, hit.Policy, hit.Index, hit.Rule)
	}
	if rule != "" && hit.Rule != rule {
		t.Errorf("%s 期望命中 %q，实际 %q", domain, rule, hit.Rule)
	}
}

// 红果短剧首屏卡死（2026-11-23）：ads-all 把应用日志拒了，SDK 等首屏事件。
func TestExplainHongguoFirstScreen(t *testing.T) {
	stub := map[string][]string{
		"geosite-category-ads-all": {"fqnovel.com", "zijieapi.com"},
	}
	hit := explainGen(t, adSets(), nil, stub, "log5-applog.fqnovel.com")
	assertHit(t, hit, "log5-applog.fqnovel.com", "DIRECT", "DOMAIN-KEYWORD,applog,DIRECT")

	hit = explainGen(t, adSets(), nil, stub, "log.zijieapi.com")
	assertHit(t, hit, "log.zijieapi.com", "DIRECT", "DOMAIN-SUFFIX,zijieapi.com,DIRECT")
}

// 微软商店加载不出来（2026-12-20 用户实测）：即使用户把 microsoft 整类设成
// PROXY，商店目录与分发也必须直连。
func TestExplainMicrosoftStore(t *testing.T) {
	sets := nsOne("geosite-microsoft", "PROXY")
	for _, d := range []string{
		"storeedgefd.dsx.mp.microsoft.com",
		"displaycatalog.mp.microsoft.com",
		"dl.delivery.mp.microsoft.com",
		"storeedge.microsoft.com",
	} {
		hit := explainGen(t, sets, nil, nil, d)
		if hit.Policy != "DIRECT" {
			t.Errorf("%s 期望 DIRECT，实际 %s（命中 %q）——商店会转圈", d, hit.Policy, hit.Rule)
		}
	}
}

// 开代理后 Siri 不可用 / iMessage 收不到验证码：都是中国区专属入口。
func TestExplainAppleChinaOnlyEndpoints(t *testing.T) {
	sets := nsOne("geosite-apple", "PROXY")
	cases := map[string]string{
		"guzzoni.apple.com":      "DOMAIN,guzzoni.apple.com,DIRECT",
		"init.ess.apple.com":     "DOMAIN,init.ess.apple.com,DIRECT",
		"swcatalog.apple.com":    "DOMAIN,swcatalog.apple.com,DIRECT",
		"weather-data.apple.com": "DOMAIN-SUFFIX,weather-data.apple.com,DIRECT",
	}
	for d, want := range cases {
		hit := explainGen(t, sets, nil, nil, d)
		assertHit(t, hit, d, "DIRECT", want)
	}
}

// 米哈游：国服直连、国际服代理，靠预设里的两个集合分开。
func TestExplainMihoyoRegions(t *testing.T) {
	p := presetByID(t, "gaming")
	sets, _ := normalizeSets(genReq{Core: "mihomo", Sets: p.Sets})
	stub := map[string][]string{
		"geosite-mihoyo-cn": {"mihoyo.com", "miyoushe.com"},
		"geosite-hoyoverse": {"genshinimpact.com", "hoyoverse.com"},
	}
	hit := explainGen(t, sets, nil, stub, "mihoyo.com")
	assertHit(t, hit, "mihoyo.com", "DIRECT", "RULE-SET,geosite-mihoyo-cn,DIRECT")

	hit = explainGen(t, sets, nil, stub, "genshinimpact.com")
	assertHit(t, hit, "genshinimpact.com", "PROXY", "RULE-SET,geosite-hoyoverse,PROXY")
}

// 未收录域名必须仍然按兜底走代理：求解器不能因为「没匹配到」就默认直连。
func TestExplainFallsBackToMatch(t *testing.T) {
	hit := explainGen(t, adSets(), nil, nil, "example.org")
	if hit.Policy != "PROXY" || hit.Kind != "match" {
		t.Errorf("未收录域名应落到 MATCH,PROXY，实际 %s（%s / %q）", hit.Policy, hit.Kind, hit.Rule)
	}
}

// 求解器自身：后缀不能误匹配（notapple.com 不该算 apple.com 的后缀）。
func TestExplainSuffixBoundary(t *testing.T) {
	rules := []string{
		"DOMAIN-SUFFIX,apple.com,DIRECT",
		"MATCH,PROXY",
	}
	if hit, _ := ExplainRoute(rules, nil, "notapple.com"); hit.Policy != "PROXY" {
		t.Errorf("notapple.com 被 apple.com 的后缀规则误命中：%q", hit.Rule)
	}
	if hit, _ := ExplainRoute(rules, nil, "guzzoni.apple.com"); hit.Policy != "DIRECT" {
		t.Errorf("guzzoni.apple.com 应命中 apple.com 后缀，实际 %q", hit.Rule)
	}
}
