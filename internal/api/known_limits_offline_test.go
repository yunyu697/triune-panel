package api

// 上游策略类已知限制的离线判据（KL-01 / KL-13 / KL-19 / KL-20）。
//
// 这四条的共同点：结论由**上游**决定（momo 的启动检查、上游分类里收了什么、xray 的
// ClientHello 要求、上游客户端有没有实现某种传输），面板改不了它们，只能在产物与提示里
// 把现状钉死。以前它们的状态是「未验证」，每次发版都靠一条 WARN 放行——放行得多了，
// 谁也不再读那几行。这里的判据不假装「真机跑过了」，只钉一件事：
//
//	现状是什么、我们答了什么、什么时候这个答案会失效。
//
// 判据红了有明确含义：要么产物形态变了（真机那边大概也起不来了），要么上游的策略
// 变了而我们的话还停在旧的——两种都该回去改文案，而不是再发一次 WARN。

import (
	"encoding/json"
	"strings"
	"testing"

	"triune/internal/model"
	"triune/internal/privcap"
)

// TestMomoProfileCheckContractHolds 钉住 momo.init 启动时会核对的那几项（KL-01）。
//
// momo 不读我们的注释，它按 /etc/config/momo 里 core 段的 tag 去 inbounds 里找：
// dns-in（direct，要 listen_port）、redirect-in（redirect）、tproxy-in（tproxy）、
// tun-in（tun，要 interface_name）。少一个、类型错一个、tag 拼错一个，现象都不是
// 「配置报错」，而是日志里一句 Check failed 之后直接退出——sing-box 根本没起来，
// 用户以为面板导出的文件是坏的。所以产物形态必须由判据钉住，而不是靠人记得。
func TestMomoProfileCheckContractHolds(t *testing.T) {
	v, _ := parseSBVersion("1.14")
	warns := []string{}
	g := genMomo(v, testNodes(), nil, nil, &warns, genOpts{})

	inbounds, _ := g.doc["inbounds"].([]any)
	byTag := map[string]map[string]any{}
	for _, raw := range inbounds {
		m, ok := raw.(map[string]any)
		if !ok {
			t.Fatalf("入站不是对象：%#v", raw)
		}
		tag, _ := m["tag"].(string)
		if tag == "" {
			t.Fatalf("momo 产物里有入站没写 tag：%#v（momo 按 tag 核对，没 tag 等于不存在）", m)
		}
		if _, dup := byTag[tag]; dup {
			t.Fatalf("tag 重复：%s（momo 按 tag 找入站，重名会取到错的那个）", tag)
		}
		byTag[tag] = m
	}

	// 类型与必填项都按 momo.init 的核对口径写：它不只看 tag 在不在。
	want := []struct{ tag, typ string }{
		{"dns-in", "direct"},
		{"redirect-in", "redirect"},
		{"tproxy-in", "tproxy"},
		{"tun-in", "tun"},
	}
	for _, w := range want {
		m, ok := byTag[w.tag]
		if !ok {
			t.Errorf("缺入站 %s：momo 的 Profile Check 会在这里失败，然后整个内核起不来", w.tag)
			continue
		}
		if m["type"] != w.typ {
			t.Errorf("%s 的类型是 %v，momo 核对的是 %s", w.tag, m["type"], w.typ)
		}
		if w.typ == "tun" {
			if m["interface_name"] != "momo" {
				t.Errorf("tun-in 的 interface_name 是 %v，momo 要求 momo", m["interface_name"])
			}
			// momo 自己用 ip rule 铺路由，profile 里开 auto_route 就是和它抢路由表。
			if m["auto_route"] != false {
				t.Errorf("tun-in 的 auto_route 是 %v，必须是 false（momo 自己接管路由）", m["auto_route"])
			}
			continue
		}
		if port, _ := m["listen_port"].(int); port == 0 {
			t.Errorf("%s 没写 listen_port，momo 会认为它不可用", w.tag)
		}
	}

	// fake-ip 的 DNS server tag 也要在：momo 用 fakeip 让嗅探出的域名不必真解析就能分流，
	// 少了它，A/AAAA 落到真实解析，TUN 进来的流量按域名分流就失效。
	dns, _ := g.doc["dns"].(map[string]any)
	servers, _ := dns["servers"].([]any)
	found := false
	for _, raw := range servers {
		if m, ok := raw.(map[string]any); ok && m["tag"] == momoFakeIPTag && m["type"] == "fakeip" {
			found = true
		}
	}
	if !found {
		t.Errorf("没有 %s 这个 fakeip DNS：momo 的 TUN 分流要靠它把域名换成假 IP", momoFakeIPTag)
	}
}

// TestBlockExemptIsCatalogOnlyAndExactlyTwo 钉住 KL-13 的两条边界。
//
// ① 豁免只在「目录里的集合」上判断：你自己贴的第三方清单（custom-*）不参与，
// 因为面板不知道那份清单里有没有应用日志域名。
// ② 豁免内容只有实测过的两条，不是「所有应用日志域名」——没证据的厂商不往里加，
// 猜错的代价是把真广告放行。这条判据红了只说明一件事：有人扩了清单，请同时把
// KL-13 的影响与证据一起改。
func TestBlockExemptIsCatalogOnlyAndExactlyTwo(t *testing.T) {
	want := []string{"DOMAIN-KEYWORD,applog,DIRECT", "DOMAIN-SUFFIX,zijieapi.com,DIRECT"}
	if len(blockExemptRules) != len(want) {
		t.Fatalf("豁免清单有 %d 条，登记册写的是 %d 条：扩清单就要同步改 KL-13 的影响段与证据",
			len(blockExemptRules), len(want))
	}
	for i, w := range want {
		if blockExemptRules[i] != w {
			t.Errorf("第 %d 条是 %q，登记册写的是 %q", i+1, blockExemptRules[i], w)
		}
	}

	// ① 自定义规则集不参与判断：同样的 REJECT，目录集插豁免、自定义集一条不插。
	catalog := []normSet{{Tag: "geosite-category-ads-all", Policy: "REJECT"}}
	custom := []normSet{{Tag: "custom-1789", Policy: "REJECT"}}
	if !blockExemptDecision(catalog).Insert {
		t.Error("目录里的广告集设为 REJECT 时没插豁免——红果那次就是这么卡住首屏的")
	}
	if plan := blockExemptDecision(custom); plan.Insert || plan.Warn != "" {
		t.Errorf("自定义规则集不该参与豁免判断，实际 %#v", plan)
	}
}

// TestRealityNoticePinsXrayOnly 钉住 KL-19 的那句结论与三条出路。
//
// 这条限制改不了：上游服务端没有开关，面板能做的最多是「别让人拿着正确链接白试」。
// 判据要保证的是这句话还在、还点得出门限版本、还给得出出路——一旦文案被删或被
// 改成「请检查网络」，这个坑就又回到「用户自己猜」的状态。
func TestRealityNoticePinsXrayOnly(t *testing.T) {
	xrayReality := &model.Inbound{TLS: "reality", Core: model.CoreXray}
	note := realityClientNotice(xrayReality)
	for _, must := range []string{"26.9.9", "X25519MLKEM768", "v2rayN", "sing-box", "reality verification failed"} {
		if !strings.Contains(note, must) {
			t.Errorf("提示里少了 %q：读者要能从这句话判断「这是上游版本问题，不是链接错了」\n实际：%s", must, note)
		}
	}
	// 三条出路得都在：换客户端内核 / 换面板侧内核 / 明确讲清哪个能连。
	if !strings.Contains(note, "改成 sing-box") {
		t.Errorf("没给出「把入站内核改成 sing-box」这条出路：%s", note)
	}

	// sing-box 承载的 REALITY 没有这个问题（问题出在 xray 服务端的 ClientHello 要求）。
	if s := realityClientNotice(&model.Inbound{TLS: "reality", Core: model.CoreSingBox}); s != "" {
		t.Errorf("sing-box 承载的 REALITY 不该挂这句提示，实际 %q", s)
	}
	// 非 REALITY 的一句都不该有：提示挂错地方等于每次导出都在喊狼来了。
	if s := realityClientNotice(&model.Inbound{TLS: "tls", Core: model.CoreXray}); s != "" {
		t.Errorf("TLS 入站不该有 REALITY 提示，实际 %q", s)
	}
}

// TestConnectMatrixUncoveredCellsCarryReason 钉住 KL-20：矩阵里没覆盖的格子必须写理由。
//
// 「没覆盖」和「没测过」是两件事。留空会让下一次跑矩阵的人以为那里本来就没格子；
// 写了理由才知道要补的是导出还是客户端实现。这条也顺手守住「未覆盖不得为零」——
// 全绿的表通常意味着格子被悄悄删了，而不是所有组合都通了。
func TestConnectMatrixUncoveredCellsCarryReason(t *testing.T) {
	cells := connMatrix()
	got := map[string]bool{}
	for _, c := range cells {
		if c.skip == "" {
			continue
		}
		name := c.core + "/" + c.proto + "/" + trOrTCP(c.transport) + "+" + c.tls
		got[name] = true
		if len([]rune(c.skip)) < 12 {
			t.Errorf("%s 的未覆盖理由太短，说不清为什么测不了：%q", name, c.skip)
		}
		// 理由里要指得出「是谁的限制」，否则下次还是没人知道该找谁。
		if !strings.Contains(c.skip, "上游") && !strings.Contains(c.skip, "不支持") &&
			!strings.Contains(c.skip, "没有") && !strings.Contains(c.skip, "被拒") {
			t.Errorf("%s 的理由没说清限制来自哪里：%q", name, c.skip)
		}
	}
	// 逐格点名，而不是只数个数：某格从「未覆盖」变成「真跑」时数字可以不疼不痒地变，
	// 但那条结论就悄悄过期了。要变成「已验证」，得同时改 KL-20 与 README 表。
	want := map[string]bool{
		"singbox/anytls/tcp+tls": true, // 可导出协议清单里没有 anytls
		"xray/vless/xhttp+tls":   true, // sing-box 客户端没有 xhttp 实现
		"xray/vmess/kcp+none":    true, // kcp 传输 sing-box 客户端不支持
		"xray/vless/tcp+reality": true, // xray 服务端 + sing-box 客户端（KL-19 同源）
	}
	for name := range want {
		if !got[name] {
			t.Errorf("%s 这格没登记未覆盖理由了：要么它真被测通了（请同步 KL-20 与 README 表），要么理由被删了", name)
		}
	}
	for name := range got {
		if !want[name] {
			t.Errorf("%s 是新出现的未覆盖格：给理由之外，还要在 KL-20 里登记", name)
		}
	}
	if len(cells) < 20 {
		t.Errorf("矩阵只剩 %d 格，登记册写的是「可数、逐格跑」——格子少了要说明", len(cells))
	}
}

// TestPrivilegedProductsDeclareNeededCaps 把 KL-07 的「需要哪些特权」钉在真实产物上。
//
// KL-07 原来的形状是一条 WARN：特权入站不纳入自动启动验证。WARN 本身没错，
// 但它不是结论——用户看完不知道该做什么。现在产物要先算得清「起我要哪条能力」：
// momo 的三个特权入站（tun / redirect / tproxy）与主路由的 TUN 入站，
// 一旦有人在生成器里改掉这几个形态，privcap 就会算出「不需要能力」，
// 那条 WARN 也就又变回一句没有实际含义的话。
func TestPrivilegedProductsDeclareNeededCaps(t *testing.T) {
	toJSON := func(doc map[string]any) []byte {
		raw, err := json.Marshal(doc)
		if err != nil {
			t.Fatalf("产物不是能序列化的 JSON：%v", err)
		}
		return raw
	}

	// momo：tun-in / redirect-in / tproxy-in 三条各要一条 CAP_NET_ADMIN。
	mv, _ := parseSBVersion("1.14")
	mwarns := []string{}
	momo := toJSON(genMomo(mv, testNodes(), nil, nil, &mwarns, genOpts{}).doc)
	mneeds, err := privcap.NeedsForDoc("json", momo)
	if err != nil {
		t.Fatalf("momo 产物读不出能力需求：%v", err)
	}
	named := map[string]bool{}
	for _, n := range mneeds {
		if n.Cap == privcap.CapNetAdmin {
			for _, tag := range []string{"tun-in", "redirect-in", "tproxy-in"} {
				if strings.Contains(n.For, tag) {
					named[tag] = true
				}
			}
		}
		if n.What == "" {
			t.Fatalf("需求没写为什么要它：%+v", n)
		}
	}
	if len(named) != 3 {
		t.Fatalf("momo 的三个特权入站没被逐条点名（点到 %d 条：%v）：产物形态变了，KL-07 的体检会算成「不需要能力」", len(named), named)
	}

	// 主路由：TUN 入站要 CAP_NET_ADMIN，且必须点名 tun-in。
	sv, _ := parseSBVersion("1.14")
	swarns := []string{}
	main := toJSON(genSingbox("main-router", sv, testNodes(), nil, nil, &swarns, genOpts{}).doc)
	sneeds, err := privcap.NeedsForDoc("json", main)
	if err != nil {
		t.Fatalf("主路由产物读不出能力需求：%v", err)
	}
	found := false
	for _, n := range sneeds {
		if n.Cap == privcap.CapNetAdmin && strings.Contains(n.For, "tun") {
			found = true
		}
	}
	if !found {
		t.Fatalf("主路由产物的 TUN 入站没算出 CAP_NET_ADMIN：%+v", sneeds)
	}

	// 客户端产物是用户态入站，不该凭空要能力（否则每个面板都挂一条假警告）。
	cwarns := []string{}
	client := toJSON(genSingbox("client", sv, testNodes(), nil, nil, &cwarns, genOpts{}).doc)
	cneeds, err := privcap.NeedsForDoc("json", client)
	if err != nil {
		t.Fatalf("客户端产物读不出能力需求：%v", err)
	}
	for _, n := range cneeds {
		if n.Cap == privcap.CapNetAdmin {
			t.Fatalf("客户端产物要了 CAP_NET_ADMIN：%+v", cneeds)
		}
	}
}
