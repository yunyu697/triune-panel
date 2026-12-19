package api

import (
	"strings"
	"testing"
)

// 这一组钉住两类真实故障：
//
//  1. 中国区变体没有被系统直连清单覆盖。上游 apple / microsoft 名单里，
//     Siri（guzzoni）、iMessage 注册（init.ess）、更新目录（swcatalog）、
//     天气与私有 DNS、世纪互联的 microsoftonline.cn / msftauth.cn，以及
//     交付优化与商店分发（*.mp.microsoft.com，含 storeedgefd.dsx / delivery）都标了 @cn——
//     默认规则集不含它们，只靠 geosite-apple / geosite-microsoft 兜不住。
//     走代理的表现不是「慢」，是激活转圈、登录登不上、更新下载 0%。
//
//  2. 分流域名错配：米哈游合并集含国服域名，一律 PROXY 会把国服也绕去代理；
//     流媒体预设漏了 Prime Video；balanced / streaming 把 microsoft 整类
//     强制直连，连 Office / Store 内容也一起直连（与 systemClasses 的准入
//     判据冲突：内容服务不该被内置直连）。

func TestAppleMicrosoftCnVariantsAreDirect(t *testing.T) {
	want := []string{
		"DOMAIN,guzzoni.apple.com,DIRECT",
		"DOMAIN,init.ess.apple.com,DIRECT",
		"DOMAIN,swcatalog.apple.com,DIRECT",
		"DOMAIN-SUFFIX,weather-data.apple.com,DIRECT",
		"DOMAIN-SUFFIX,apple-dns.net,DIRECT",
		"DOMAIN-SUFFIX,microsoftonline.cn,DIRECT",
		"DOMAIN-SUFFIX,msftauth.cn,DIRECT",
		"DOMAIN-SUFFIX,mp.microsoft.com,DIRECT",
		"DOMAIN-SUFFIX,storeedge.microsoft.com,DIRECT",
		// v3.0.0：deploy/check-cn-drift.py 巡检出的 11 条缺口
		"DOMAIN-SUFFIX,apple-dns.com.cn,DIRECT",
		"DOMAIN-SUFFIX,appledns.com.cn,DIRECT",
		"DOMAIN-SUFFIX,weather-data.apple.com.akadns.net,DIRECT",
		"DOMAIN-SUFFIX,swscan-cdn.apple.com.akadns.net,DIRECT",
		"DOMAIN-SUFFIX,swdist.apple.com.akadns.net,DIRECT",
		"DOMAIN-SUFFIX,swcdn.g.aaplimg.com,DIRECT",
		"DOMAIN,init.gc.apple.com,DIRECT",
		"DOMAIN-SUFFIX,init.gc-lb.apple.com.akadns.net,DIRECT",
		"DOMAIN-SUFFIX,guzzoni-apple-com.v.aaplimg.com,DIRECT",
		"DOMAIN,microsoftonline-i.cn,DIRECT",
		"DOMAIN,microsoftonline-p.cn,DIRECT",
		"DOMAIN-SUFFIX,microsoftonline-p-i.net.cn,DIRECT",
		"DOMAIN-SUFFIX,msauthimages.cn,DIRECT",
	}
	for _, w := range want {
		if !hasSystemRule(systemDirectRules, w) {
			t.Errorf("系统直连清单缺 %s：这条在上游是 @cn 条目，规则集兜不住", w)
		}
	}

	// 只写进清单不够：位置错了照样被 PROXY 规则集抢先命中。
	sets, _ := normalizeSets(genReq{Core: "mihomo", Sets: []setPolicy{
		{ID: "geosite-apple", Policy: "PROXY"},
		{ID: "geosite-microsoft", Policy: "PROXY"},
	}})
	g := genMihomo("client", testNodes(), sets, nil, new([]string), genOpts{})
	rules := g.doc["rules"].([]any)
	firstSet := firstRuleSetIndex(rules)
	for _, w := range want {
		at := sysRuleIndex(rules, w)
		if at < 0 {
			t.Errorf("mihomo 生成结果缺 %s", w)
			continue
		}
		if firstSet >= 0 && at > firstSet {
			t.Errorf("%s 排在 RULE-SET 之后（%d > %d）：会被 PROXY 规则集抢先命中", w, at, firstSet)
		}
	}

	// sing-box 走的是同一份清单，但渲染路径不同，单独确认没有丢。
	ver, err := parseSBVersion("1.14")
	if err != nil {
		t.Fatal(err)
	}
	sb, _ := normalizeSets(genReq{Core: "singbox", Sets: []setPolicy{{ID: "geosite-apple", Policy: "PROXY"}}})
	gs := genSingbox("client", ver, testNodes(), sb, nil, new([]string), genOpts{})
	sbRules := gs.doc["route"].(map[string]any)["rules"].([]any)
	for _, w := range want {
		kind := "domain"
		v := strings.TrimSuffix(w, ",DIRECT")
		if strings.HasPrefix(v, "DOMAIN-SUFFIX,") {
			kind, v = "domain_suffix", strings.TrimPrefix(v, "DOMAIN-SUFFIX,")
		} else {
			v = strings.TrimPrefix(v, "DOMAIN,")
		}
		found := false
		for _, r := range sbRules {
			m, ok := r.(map[string]any)
			if ok && m["outbound"] == "direct" && hasInSlice(m[kind], v) {
				found = true
				break
			}
		}
		if !found {
			t.Errorf("sing-box 生成结果缺 %s=%s（direct）", kind, v)
		}
	}
}

func hasSystemRule(rules []string, want string) bool {
	for _, r := range rules {
		if r == want {
			return true
		}
	}
	return false
}

func presetByID(t *testing.T, id string) scenarioDef {
	t.Helper()
	for _, p := range scenarioPresets {
		if p.ID == id {
			return p
		}
	}
	t.Fatalf("预设 %s 不存在", id)
	return scenarioDef{}
}

func presetPolicy(p scenarioDef, id string) (string, bool) {
	for _, s := range p.Sets {
		if s.ID == id {
			return s.Policy, true
		}
	}
	return "", false
}

// 米哈游：国服必须直连，国际服才走代理；合并集不能再进预设。
func TestGamingPresetSplitsMihoyo(t *testing.T) {
	p := presetByID(t, "gaming")
	if pol, ok := presetPolicy(p, "geosite-mihoyo"); ok {
		t.Errorf("gaming 预设仍在用合并集 geosite-mihoyo（%s）：国服会被绕去代理", pol)
	}
	if pol, ok := presetPolicy(p, "geosite-hoyoverse"); !ok || pol != "PROXY" {
		t.Errorf("gaming 预设应含 geosite-hoyoverse=PROXY，实际 %q ok=%v", pol, ok)
	}
	if pol, ok := presetPolicy(p, "geosite-mihoyo-cn"); !ok || pol != "DIRECT" {
		t.Errorf("gaming 预设应含 geosite-mihoyo-cn=DIRECT，实际 %q ok=%v", pol, ok)
	}
	// 目录里两条细分集都必须存在且策略与语义一致。
	if d, ok := ruleSetIndex["geosite-hoyoverse"]; !ok || d.Policy != "PROXY" {
		t.Errorf("目录缺 geosite-hoyoverse 或默认策略不是 PROXY：%+v", d)
	}
	if d, ok := ruleSetIndex["geosite-mihoyo-cn"]; !ok || d.Policy != "DIRECT" {
		t.Errorf("目录缺 geosite-mihoyo-cn 或默认策略不是 DIRECT：%+v", d)
	}
}

// 流媒体：漏 Prime Video 等于预设名不副实；微软整类直连——开代理时
// 商店打不开、更新卡 0% 是最高频报障，实测优于走代理（微软在国内有完整 CDN）。
func TestStreamingPresetCoversPrimeAndKeepsMicrosoftDirect(t *testing.T) {
	p := presetByID(t, "streaming")
	if pol, ok := presetPolicy(p, "geosite-primevideo"); !ok || pol != "PROXY" {
		t.Errorf("streaming 预设应含 geosite-primevideo=PROXY，实际 %q ok=%v", pol, ok)
	}
	if pol, ok := presetPolicy(p, "geosite-apple"); !ok || pol != "PROXY" {
		t.Errorf("streaming 预设应含 geosite-apple=PROXY（Apple TV+ 只有整类集），实际 %q ok=%v", pol, ok)
	}
	if pol, ok := presetPolicy(p, "geosite-microsoft"); !ok || pol != "DIRECT" {
		t.Errorf("streaming 预设应含 geosite-microsoft=DIRECT（否则商店加载不出、更新卡 0%%），实际 %q ok=%v", pol, ok)
	}
}

func TestBalancedPresetKeepsMicrosoftDirect(t *testing.T) {
	p := presetByID(t, "balanced")
	if pol, ok := presetPolicy(p, "geosite-microsoft"); !ok || pol != "DIRECT" {
		t.Errorf("balanced 预设应含 geosite-microsoft=DIRECT，实际 %q ok=%v", pol, ok)
	}
	// 系统类再兜一层：即便用户自己把 microsoft 设成 PROXY，更新与商店也直连。
	for _, w := range []string{"DOMAIN-SUFFIX,windowsupdate.com,DIRECT", "DOMAIN-SUFFIX,mp.microsoft.com,DIRECT"} {
		if !hasSystemRule(systemDirectRules, w) {
			t.Errorf("系统类没兜住 %s", w)
		}
	}
}

// 直连域名必须在 fake-ip-filter 里：否则 DNS 回 198.18.x，流量看着「进过代理」，
// 体检脚本会把「已直连」判成「没生效」，用户也会以为规则没起作用。
func TestCnVariantsExcludedFromFakeIP(t *testing.T) {
	sets, _ := normalizeSets(genReq{Core: "mihomo", Sets: []setPolicy{{ID: "geosite-microsoft", Policy: "PROXY"}}})
	g := genMihomo("client", testNodes(), sets, nil, new([]string), genOpts{})
	filter := g.doc["dns"].(map[string]any)["fake-ip-filter"].([]any)
	got := map[string]bool{}
	for _, v := range filter {
		if s, ok := v.(string); ok {
			got[s] = true
		}
	}
	for _, want := range []string{"+.microsoftonline.cn", "+.mp.microsoft.com", "+.apple-dns.net"} {
		if !got[want] {
			t.Errorf("fake-ip-filter 缺 %s：直连域名会拿到假 IP", want)
		}
	}
}
