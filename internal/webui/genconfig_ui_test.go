package webui

import (
	"strings"
	"testing"
)

// 「绕过节点服务器」是自动带出地址的开关，前端这一层最容易漏的是**参数没进
// buildGenParams**：界面上看得见勾选、配置里也有规则，但保存下来的 params
// 少了这个字段，一周后「重新生成」就悄悄丢掉防回环规则。整条链钉住。
func TestBypassServerOptionWired(t *testing.T) {
	html := string(indexHTML)
	appJS, _, err := AssetFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	src := string(appJS)

	// 1) 开关存在、默认勾选、走 data-act 委托（不能写内联 onclick：CSP 会忽略）
	if !strings.Contains(html, `id="gen_bypass" checked`) {
		t.Error("生成配置页缺少默认开启的 gen_bypass 开关")
	}
	if !strings.Contains(html, `id="gen_bypass"`) ||
		!strings.Contains(html, `data-act="genOptionChanged"`) {
		t.Error("gen_bypass 没有走 data-act 事件委托")
	}
	if !strings.Contains(html, "绕过节点服务器") {
		t.Error("缺少开关说明文案")
	}

	// 2) 参数必须进请求体，且随 params 保存/重新生成
	params := funcBody(src, "function buildGenParams() {")
	if !strings.Contains(params, `body.bypass_server = !!$("gen_bypass").checked`) {
		t.Error("buildGenParams() 没有收集 bypass_server，保存后重新生成会丢掉这个选项")
	}
	if !strings.Contains(src, `p.bypass_server !== false`) {
		t.Error("applyGenParams 没有把保存时的开关状态填回 gen_bypass，调整参数会丢掉防回环规则")
	}

	// 3) 开关切换后旧结果要失效，否则「下载」拿到的是上一份配置
	invalidate := funcBody(src, "function genOptionChanged() {")
	for _, s := range []string{"genLast = null", "gen_dl", "gen_verify", "gen_save"} {
		if !strings.Contains(invalidate, s) {
			t.Errorf("genOptionChanged() 缺少 %q", s)
		}
	}

	// 4) 生成结果要回显实际直连的地址：TUN 下这是「能不能连上节点」的关键信息
	if !strings.Contains(src, "j.bypass_servers") ||
		!strings.Contains(src, "节点服务器直连") {
		t.Error("生成结果没有显示实际直连的节点服务器地址")
	}

	// 5) 离线演示也要按开关出规则，否则演示页和真实面板长得不一样
	demo := funcBody(src, "function demoGenConfig(core, target, ver, bypass) {")
	for _, s := range []string{
		"  - DOMAIN,demo.example.com,DIRECT",
		`{ domain: ["demo.example.com"], outbound: "direct" }`,
	} {
		if !strings.Contains(demo, s) {
			t.Errorf("demoGenConfig() 缺少直连规则 %q", s)
		}
	}
}

// TestOpenWrtMomoTargetWired OpenWrt-momo 是「目标」，但它绑死了 sing-box 内核
// 与 1.12+ 版本。这条链最容易漏的是：按钮加了、界面还停在 mihomo，请求体
// 发出去直接 400；或者离线演示没有 momo 分支，demo.html 显示的是主路由配置。
func TestOpenWrtMomoTargetWired(t *testing.T) {
	html := string(indexHTML)
	appJS, _, err := AssetFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	src := string(appJS)

	if !strings.Contains(html, `data-v="openwrt-momo"`) {
		t.Error("配置生成页缺 OpenWrt-momo 目标按钮")
	}
	if !strings.Contains(src, `"openwrt-momo": "OpenWrt-momo：`) ||
		!strings.Contains(src, `"openwrt-momo": "OpenWrt-momo"`) {
		t.Error("目标提示或保存配置的目标标签没登记 openwrt-momo")
	}

	sync := funcBody(src, "function syncGenTargetCore() {")
	for _, s := range []string{
		`genTarget === "openwrt-momo"`,
		`genCore = "singbox"`,
		`mihomoBtn.disabled = momo`,
		`genSBVer = "1.12"`,
		`renderSets(); filterSets()`,
	} {
		if !strings.Contains(sync, s) {
			t.Errorf("syncGenTargetCore() 缺少 %q", s)
		}
	}
	// 目标切换必须调用它，并让上一份生成结果失效
	targetClick := src[strings.Index(src, `$("g_target_seg").addEventListener("click"`):]
	targetClick = targetClick[:strings.Index(targetClick, "});")+3]
	for _, s := range []string{"syncGenTargetCore()", "genOptionChanged()"} {
		if !strings.Contains(targetClick, s) {
			t.Errorf("切换目标的事件处理缺少 %q", s)
		}
	}

	// 演示数据必须和后端 genMomo 同形：momo 按 tag 找入站，少一个就起不来
	demo := funcBody(src, "function demoGenConfig(core, target, ver, bypass) {")
	for _, s := range []string{
		`if (target === "openwrt-momo")`,
		`"dns-in"`, `"redirect-in"`, `"tproxy-in"`, `"tun-in"`,
		`"fake-ip-dns-server"`, `auto_route: false`, `interface_name: "momo"`,
	} {
		if !strings.Contains(demo, s) {
			t.Errorf("demoGenConfig() 的 momo 分支缺少 %q", s)
		}
	}
}

// TestGenParamsRoundTrip 「调整参数」能不能用，取决于两件事：保存时收集到的每个
// 字段，都能被 applyGenParams 填回控件。少回填一个，用户就会以为自己在原参数上改，
// 实际那个字段被悄悄重置成默认值。
// 这里不手抄字段清单——字段从 buildGenParams 里现读，新增参数忘了回填会直接红。
func TestGenParamsRoundTrip(t *testing.T) {
	appJS, _, err := AssetFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	src := string(appJS)
	build := funcBody(src, "function buildGenParams() {")
	apply := funcBody(src, "function applyGenParams(p) {")
	if build == "" || apply == "" {
		t.Fatal("找不到 buildGenParams / applyGenParams：保存与回填这对函数必须同时存在")
	}

	for _, k := range genParamKeys(build) {
		if !strings.Contains(apply, "p."+k) {
			t.Errorf("buildGenParams 收集了 %q，但 applyGenParams 没有回填它（调整参数会把它重置成默认值）", k)
		}
	}

	// 回填必须在旧结果失效之前：先按新参数重画控件，再清掉上一次的生成结果。
	if strings.Index(apply, "genOptionChanged()") < strings.Index(apply, "genChecked = {}") {
		t.Error("applyGenParams 应该先回填控件、最后调 genOptionChanged()")
	}
}

// genParamKeys 从 buildGenParams 的函数体里读字段名：
// 对象字面量里的 `key:` 与后续的 `body.key =` 赋值都算。
func genParamKeys(body string) []string {
	seen := map[string]bool{}
	var keys []string
	add := func(k string) {
		if k == "" || seen[k] {
			return
		}
		seen[k] = true
		keys = append(keys, k)
	}
	start := strings.Index(body, "const body = {")
	if start < 0 {
		return nil
	}
	lit := body[start:]
	if lb := strings.Index(lit, "{"); lb >= 0 {
		lit = lit[lb+1:]
	}
	if end := strings.Index(lit, "};"); end > 0 {
		lit = lit[:end]
	}
	for _, part := range strings.Split(lit, ",") {
		part = strings.TrimSpace(part)
		if i := strings.Index(part, ":"); i > 0 {
			add(strings.TrimSpace(part[:i]))
		}
	}
	for rest := body; ; {
		i := strings.Index(rest, "body.")
		if i < 0 {
			break
		}
		rest = rest[i+len("body."):]
		j := 0
		for j < len(rest) && (rest[j] == '_' || rest[j] >= 'a' && rest[j] <= 'z' || rest[j] >= 'A' && rest[j] <= 'Z' || rest[j] >= '0' && rest[j] <= '9') {
			j++
		}
		add(rest[:j])
	}
	return keys
}
