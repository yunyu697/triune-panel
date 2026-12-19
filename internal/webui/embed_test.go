package webui

import (
	"bytes"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// buildDemo 按 deploy/build-demo.py 的同一规则生成离线演示页：把
// /assets/*.js 的引用换回内联脚本。
//
// 为什么不再是「逐字节副本」：CSP 收紧到 script-src 'self' 之后，脚本必须
// 作为独立文件加载；而 demo.html 是双击用 file:// 打开的，拿不到 /assets，
// 只能把两份脚本贴回去。内容仍与面板服务的页面严格对应。
func buildDemo(t *testing.T) []byte {
	t.Helper()
	html := indexHTML
	for _, name := range []string{"boot.js", "qr.js", "app.js"} {
		tag := []byte(`<script src="/assets/` + name + `"></script>`)
		if bytes.Count(html, tag) != 1 {
			t.Fatalf("index.html 里 %s 应恰好出现一次（实际 %d）", tag, bytes.Count(html, tag))
		}
		js, _, err := AssetFile(name)
		if err != nil {
			t.Fatalf("读 %s 失败: %v", name, err)
		}
		inline := append(append([]byte("<script>\n"), js...), []byte("</script>")...)
		html = bytes.Replace(html, tag, inline, 1)
	}
	return html
}

// TestDemoHTMLMatchesIndex demo.html 必须等于「index.html + 内联脚本」的生成结果。
//
// 这条断言是防手滑的：每次改 UI 都要 `python3 deploy/build-demo.py`，
// 忘了的话仓库里的离线演示会停留在旧版，而日常使用与测试都不会碰到它。
func TestDemoHTMLMatchesIndex(t *testing.T) {
	demo, err := os.ReadFile(filepath.Join("..", "..", "demo.html"))
	if err != nil {
		t.Fatalf("读 demo.html 失败: %v", err)
	}
	if want := buildDemo(t); !bytes.Equal(demo, want) {
		t.Error("demo.html 与 index.html 不同步——改完 UI 记得 `python3 deploy/build-demo.py`")
	}
}

// TestFirstPaintBootGuard 刷新时「先闪一下登录页」的修复由四个环节组成，
// 少任何一环都会静默退化成旧行为（页面不报错，只是又闪一下），所以整条链钉住。
func TestFirstPaintBootGuard(t *testing.T) {
	html := string(indexHTML)
	appJS, _, err := AssetFile("app.js")
	if err != nil {
		t.Fatalf("读 app.js 失败: %v", err)
	}
	bootJS, _, err := AssetFile("boot.js")
	if err != nil {
		t.Fatalf("读 boot.js 失败: %v (检查 embed.go 与 api.go 的 /assets 路由)", err)
	}

	// 1) boot.js 必须在 <head> 里同步加载：放到 body 末尾就晚了，登录页已经画过了。
	head := html
	if i := strings.Index(head, "<body"); i > 0 {
		head = head[:i]
	}
	if !strings.Contains(head, `<script src="/assets/boot.js"></script>`) {
		t.Error("index.html 的 <head> 里没有同步加载 boot.js（首屏仍会闪登录页）")
	}
	// 2) CSS 必须据此在首帧把登录页藏掉、把主界面显示出来；存着 token 但还没
	//    跟服务端确认过的那一帧（pending）两层都要藏：否则服务端会话已消失时，
	//    用户会先看见一帧概览再被打回登录页。
	for _, rule := range []string{
		`html[data-boot="app"] #login{display:none!important}`,
		`html[data-boot="app"] #app{display:flex!important}`,
		`html[data-boot="pending"] #login{display:none!important}`,
		`html[data-boot="pending"] #app{display:none!important}`,
	} {
		if !strings.Contains(html, rule) {
			t.Errorf("index.html 缺少首屏规则 %q", rule)
		}
	}
	// 3) boot.js 真的按 token 写标记，且不能是 defer/async 之后才生效的形态。
	if !strings.Contains(string(bootJS), `localStorage.getItem("triune_token")`) ||
		!strings.Contains(string(bootJS), `setAttribute("data-boot"`) {
		t.Error("boot.js 没有按本地 token 设置 data-boot")
	}
	// 4) app.js 接手显隐后必须撤掉标记，否则 !important 会一直压着 .hide，
	//    会话过期时回不去登录页。showLogin / showApp 两条路径都要撤。
	src := string(appJS)
	if !strings.Contains(src, "function clearBootFlag()") {
		t.Fatal("app.js 缺少 clearBootFlag()")
	}
	if !strings.Contains(src, "function showLogin(){ clearBootFlag();") {
		t.Error("showLogin() 没有撤掉 data-boot——会话过期回不去登录页")
	}
	showApp := funcBody(src, "function showApp(){")
	if !strings.Contains(showApp, "clearBootFlag();") {
		t.Error("showApp() 没有撤掉 data-boot——data-boot 会一直压着 .hide")
	}
	// 5) 启动分支不能再用 /api/status 的回包当 showApp() 的开关。
	if !strings.Contains(src, "  applyRole();\n  showApp();") {
		t.Error("启动仍在等 /api/status 才 showApp()（首屏优化会失效）")
	}
	// 6) 401 必须清掉本地身份，否则失效 token 会让每次刷新都重演一次闪屏。
	if !strings.Contains(src, `if (r.status === 401) { dropSession(); showLogin();`) {
		t.Error("401 没有清会话：失效 token 会一直触发「画主界面 → 打回登录」")
	}
}

// normLiteral 规范化对象/数组字面量文本用于两处副本比对：JS 结尾逗号与
// 缩进不是事实，逐字比会让「只差一个尾逗号」变成假红。
func normLiteral(s string) string {
	s = strings.ReplaceAll(s, "\n", "")
	s = strings.ReplaceAll(s, "\t", "")
	s = strings.ReplaceAll(s, " ", "")
	s = strings.ReplaceAll(s, ",}", "}")
	s = strings.ReplaceAll(s, ",]", "]")
	s = strings.TrimSpace(s)
	return strings.TrimSuffix(s, ",") // blockUntil 截在 }; 之前，app 副本尾部多一个逗号
}

// funcBody 取出一个顶层函数体，用来断言语句**顺序**。
// 截到下一个顶层函数而不是第一个 }：函数体里有 if / try / 箭头函数，
// 按 } 截会把后面的语句全丢掉，断言就变成假绿。
func funcBody(src, sig string) string {
	i := strings.Index(src, sig)
	if i < 0 {
		return ""
	}
	rest := src[i+len(sig):]
	if j := strings.Index(rest, "\nfunction "); j >= 0 {
		return rest[:j]
	}
	return rest
}

// keysIn 抽一段数组字面量里的双引号键（VIEWS / BOOT_VIEWS 都写成
// ["key", ...] 或 ["key", ...]，取第一个字符串即可）。
func keysIn(block string) []string {
	re := regexp.MustCompile(`"([a-z]+)"`)
	var out []string
	for _, m := range re.FindAllStringSubmatch(block, -1) {
		out = append(out, m[1])
	}
	return out
}

// TestAudit20261205FixesPinned 钉住 v2.6.1 全量审计后这一轮的界面修复，
// 防止后续重构把「空态又裁掉」「macOS 又能编辑」「危险按钮又亮起来」带回来。
func TestAudit20261205FixesPinned(t *testing.T) {
	appJS, _, err := AssetFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	app, html := string(appJS), string(indexHTML)
	for _, frag := range []struct{ name, want, src string }{
		{"手机已保存配置空态", "table.is-empty", html},
		{"空态流量卡收掉零值统计", ".wb-card.is-empty .mini-stats{display:none}", html},
		{"主机状态左卡不拉伸", "#v-hostopt .grid-2{align-items:start}", html},
		{"手机入站一行一卡", `grid-template-areas:"sel name st" "sel meta meta" "acts acts acts"`, html},
		{"手机入站次要列按语义藏", `[data-col="addr"]`, html},
		{"待办行触控下限", ".todo-row{min-height:44px", html},
		{"macOS 平台只读判定", "function hoPlatformLinux()", app},
		{"macOS 表单整块禁用", "form.querySelectorAll(\"input,select\").forEach", app},
		{"备份危险按钮禁用态", "function syncBackupActions()", app},
		{"入站运行态总说明", "还没有安装：${n} 条已启用的入站现在无法运行", app},
	} {
		if !strings.Contains(frag.src, frag.want) {
			t.Errorf("%s 的修复不见了：缺 %q", frag.name, frag.want)
		}
	}
	// 空态表必须在手机媒体查询里放弃 8 列的 min-content 宽度。
	if !strings.Contains(html, "#v-gen [data-vsect=\"saved\"] table.is-empty td.empty{") {
		t.Error("手机空态没有改成块级换行：整句仍会被 .tbl-wrap 横向裁掉")
	}
	// 稿 08 每行一个动作（恢复 / 删除），不再有批量勾选，所以这里钉的是新口径：
	// 「按策略清理」没东西可清时必须先禁用；行内三个动作一个都不能丢。
	sync := funcBody(app, "function syncBackupActions() {")
	if !strings.Contains(sync, "BK_PLANNED === 0") {
		t.Error("syncBackupActions() 缺 BK_PLANNED === 0：没东西可清时「按策略清理」仍可点")
	}
	for _, frag := range []string{`data-act="deleteOneBackup"`, `data-act="restoreBackup"`} {
		if !strings.Contains(app, frag) {
			t.Errorf("备份行的动作不见了：缺 %q", frag)
		}
	}
	if !strings.Contains(html, `data-act="createBackup"`) {
		t.Error("工具条上的「新建备份」不见了：稿 08 的右上是它，不是概览里的快捷动作")
	}
}

// TestViewRestoreOnReload 刷新后停留在原页面的链路：
//
//	goto() 持久化 → boot.js 首帧打标记 → CSS 首帧画对页 →
//	showApp() 恢复视图并补齐标题/数据 → clearBootFlag() 撤标记
//
// 少任何一环都不报错，只是用户又看到「刷新跳回概览」，所以整条链钉住，
// 连三份视图清单（HTML / app.js / boot.js）也钉住同步——新增页面时漏补
// CSS 的表现是「只有那一页刷新会白屏」，很难在别处发现。
func TestViewRestoreOnReload(t *testing.T) {
	html := string(indexHTML)
	appJS, _, err := AssetFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	bootJS, _, err := AssetFile("boot.js")
	if err != nil {
		t.Fatal(err)
	}
	src, boot := string(appJS), string(bootJS)

	// 1) 三份视图清单必须一致。boot.js 只认白名单里的值，CSS 只给这些值写规则。
	var htmlViews []string
	for _, m := range regexp.MustCompile(`id="v-([a-z]+)" class="view`).FindAllStringSubmatch(html, -1) {
		htmlViews = append(htmlViews, m[1])
	}
	vi := strings.Index(src, "const VIEWS = [")
	if vi < 0 {
		t.Fatal("app.js 里找不到 VIEWS")
	}
	vend := strings.Index(src[vi:], "];")
	appViews := keysIn(src[vi : vi+vend])
	bi := strings.Index(boot, "var BOOT_VIEWS = [")
	if bi < 0 {
		t.Fatal("boot.js 里找不到 BOOT_VIEWS 白名单")
	}
	bend := strings.Index(boot[bi:], "];")
	bootViews := keysIn(boot[bi : bi+bend])
	if len(htmlViews) == 0 || len(appViews) == 0 {
		t.Fatalf("视图清单解析失败: html=%v app=%v", htmlViews, appViews)
	}
	if strings.Join(htmlViews, ",") != strings.Join(appViews, ",") {
		t.Errorf("index.html 的视图与 app.js VIEWS 不一致: %v vs %v", htmlViews, appViews)
	}
	if strings.Join(bootViews, ",") != strings.Join(appViews, ",") {
		t.Errorf("boot.js 白名单与 app.js VIEWS 不一致: %v vs %v", bootViews, appViews)
	}

	// 2) 首帧 CSS：概览被藏掉、每个非概览页都有对应显示规则、入场动画压掉。
	for _, rule := range []string{
		`html[data-boot-view] #v-overview{display:none!important}`,
		`html[data-boot-view] .view{animation:none!important}`,
	} {
		if !strings.Contains(html, rule) {
			t.Errorf("index.html 缺少首屏视图规则 %q", rule)
		}
	}
	for _, v := range appViews {
		if v == "overview" {
			continue
		}
		sel := `html[data-boot-view="` + v + `"] #v-` + v
		if !strings.Contains(html, sel) {
			t.Errorf("index.html 缺少 %s 的首屏显示规则（刷新这一页会白屏）", v)
		}
	}

	// 3) boot.js 读偏好、校验白名单后才打标记（非法值必须退回默认概览）。
	for _, s := range []string{
		`localStorage.getItem("triune_view")`,
		`BOOT_VIEWS.indexOf(view) >= 0`,
		`setAttribute("data-boot-view", view)`,
	} {
		if !strings.Contains(boot, s) {
			t.Errorf("boot.js 缺少 %q", s)
		}
	}

	// 4) goto() 持久化的是纠正后的 v；restoreView() 校验非法值并恢复页面。
	//    第三参数 animate=false 同时钉住「刷新恢复不播入场动画」。
	if !strings.Contains(funcBody(src, "function goto(v, sect, animate = true) {"),
		`localStorage.setItem("triune_view", v)`) {
		t.Error("goto() 没有保存当前页，刷新时无从恢复")
	}
	restore := funcBody(src, "function restoreView() {")
	for _, s := range []string{
		`localStorage.getItem("triune_view")`,
		"VIEWS.some(([k]) => k === v)",
		"goto(v, undefined, false);",
	} {
		if !strings.Contains(restore, s) {
			t.Errorf("restoreView() 缺少 %q", s)
		}
	}

	// 5) 顺序：先恢复视图（.active 落到目标页）再撤标记，反了会露一帧概览。
	showApp := funcBody(src, "function showApp(){")
	ri, ci := strings.Index(showApp, "restoreView();"), strings.Index(showApp, "clearBootFlag();")
	if ri < 0 || ci < 0 || ri > ci {
		t.Errorf("showApp() 必须先 restoreView() 再 clearBootFlag()，实际: %q", showApp)
	}
	clear := funcBody(src, "function clearBootFlag() {")
	if !strings.Contains(clear, `removeAttribute("data-boot-view")`) {
		t.Error("clearBootFlag() 没有撤掉 data-boot-view，之后切页会被首屏 CSS 压住")
	}
}

// TestMergedViewSections 钉住「页面合并后的别名与页内分段」在三处一致：
// app.js（运行时）、boot.js（首帧）、index.html 的首屏 CSS。
//
// 这三处是同一次重排手工写出来的三份事实，少任何一份都只在特定入口暴露：
// boot 少一个别名 → 旧书签刷新先闪默认段；CSS 少一段 → 首帧几段全摊开；
// app 与 boot 的 def 不同 → app.js 接手时跳段。三者都不报任何错。
func TestMergedViewSections(t *testing.T) {
	appJS, _, err := AssetFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	bootJS, _, err := AssetFile("boot.js")
	if err != nil {
		t.Fatal(err)
	}
	app, boot, html := string(appJS), string(bootJS), string(indexHTML)

	// 1) 别名表逐项一致：旧页名 → 新页 + 段。两份表是同一份事实的手写副本，
	//    漂移后某一处仍是旧映射：boot 首帧落空、app.js 接手再跳，白闪一次。
	appAlias := blockUntil(app, "const VIEW_ALIAS = {", "};")
	bootAlias := blockUntil(boot, "var BOOT_VIEW_ALIAS = {", "};")
	if normLiteral(appAlias) != normLiteral(bootAlias) {
		t.Errorf("旧页名别名表不一致:\napp=%s\nboot=%s", appAlias, bootAlias)
	}
	// 别名指向的页面与段必须在白名单里，否则深链接落空（落回默认段）。
	appVs := blockUntil(app, "const VSECTS = {", "};")
	for _, old := range modeKeys(appAlias) {
		to := regexp.MustCompile(`(?s)` + old + `:\s*\[\s*"([a-z]+)",\s*"([a-z]+)"`).FindStringSubmatch(appAlias)
		if len(to) != 3 {
			t.Errorf("别名 %s 没写成 [页, 段]", old)
			continue
		}
		if !strings.Contains(appVs, to[1]+":") || !strings.Contains(appVs, `"`+to[2]+`"`) {
			t.Errorf("别名 %s → %s/%s 指向的页或段不在 VSECTS 里", old, to[1], to[2])
		}
	}

	// 2) 分段白名单与默认段逐项一致：order 与 def 都要比，改一个不改另一个
	//    就是「首帧画 A 段、app.js 接手跳 B 段」的那一下闪。
	bootVs := blockUntil(boot, "var BOOT_VIEW_SECTS = {", "};")
	if normLiteral(appVs) != normLiteral(bootVs) {
		t.Errorf("合并页分段表不一致:\napp=%s\nboot=%s", appVs, bootVs)
	}

	// 3) 每段都要有首屏 CSS：藏其它卡片 + 高亮对应按钮。从白名单驱动，
	//    新增一段时忘了补 CSS 这里直接红，不用等肉眼看见闪。
	// 只取顶层页名（形如 `inbounds: {`），不要 modeKeys——它会把 order/def 也当键。
	viewKeys := regexp.MustCompile(`([a-z]+):\s*\{`).FindAllStringSubmatch(appVs, -1)
	if len(viewKeys) == 0 {
		t.Fatal("VSECTS 里解析不出任何合并页")
	}
	for _, vk := range viewKeys {
		view := vk[1]
		one := blockUntil(appVs, view+":", "},")
		for _, sec := range keysIn(blockUntil(one, "order: [", "]")) {
			hide := `html[data-boot-vsec="` + view + `:` + sec + `"] #v-` + view +
				` .card[data-vsect]:not([data-vsect="` + sec + `"])`
			hi := `html[data-boot-vsec="` + view + `:` + sec + `"] .vsec-seg button[data-vsec-go="` + sec + `"]`
			if !strings.Contains(html, hide) {
				t.Errorf("index.html 缺少 %s/%s 段的首屏藏卡片规则 %q", view, sec, hide)
			}
			if !strings.Contains(html, hi) {
				t.Errorf("index.html 缺少 %s/%s 段的首屏高亮规则 %q", view, sec, hi)
			}
		}
	}
	if !strings.Contains(html, `html[data-boot-vsec] .vsec-seg button.on{background:none`) {
		t.Error("index.html 缺少分段按钮的 .on 复位规则：写死的默认段会一直高亮")
	}

	// 4) 分段按钮必须有点击入口。只写 setVSect() 不接委托时，界面看着能点、
	//    实际什么都不发生——Go 层的文本断言全绿，只有浏览器实测能抓到。
	//    这里钉住按钮选择器与 setVSect 的调用都在同一条 click 监听里。
	// 选择器不再绑 .vsec-seg / .vsec-tabs：03 的页签用 .ap-tabs 同一套 data-vsec-go，
	// 旧断言按类名找会漏掉新页签，改成按属性找——只要还是 data-vsec-go 就必须有委托。
	pg := strings.Index(app, `closest("button[data-vsec-go]")`)
	if pg < 0 {
		t.Error("没有分段按钮的 click 委托：点了不切段，界面看起来正常")
	} else {
		near := app[pg:]
		if end := strings.Index(near, "});"); end > 0 {
			near = near[:end]
		}
		if !strings.Contains(near, "setVSect(") {
			t.Error("分段按钮的 click 委托没调用 setVSect()：点了不切段")
		}
	}

	// 5) goto() 必须先用别名改写视图再做权限检查、再恢复段：clients 已不在
	//    VIEWER_VIEWS 里，顺序反了只读账号会被踢回概览。
	gt := funcBody(app, "function goto(v, sect, animate = true) {")
	a, perm, vs := strings.Index(gt, "VIEW_ALIAS"), strings.Index(gt, "isViewer()"), strings.Index(gt, "setVSect(")
	if a < 0 || perm < 0 || vs < 0 || a > perm || perm > vs {
		t.Errorf("goto() 的顺序必须是别名改写 → 权限检查 → 分段恢复，实际 %d/%d/%d", a, perm, vs)
	}

	// 6) 段自己的接口。审计并进流量页后，goto 里原来的 `if (v === "audit")`
	//    永远不会命中；漏掉映射表就是「切到审计段一片空」，刷新也一样。
	loadMap := blockUntil(app, "const VSECT_LOAD = {", "};")
	if !strings.Contains(loadMap, `audit: "loadAudit"`) {
		t.Error("VSECT_LOAD 缺少审计段：切过去不拉审计列表")
	}
	sv := funcBody(app, "function setVSect(view, name, persist = false) {")
	if !strings.Contains(sv, "loadVSect(") {
		t.Error("setVSect 没调 loadVSect：刷新恢复段时那一段的数据不会被拉")
	}

	// 7) 只读账号原来进不了审计页。并进流量页后权限必须落到段上，
	//    否则跟着 traffic 一起放行，点审计段只会看到 403。
	if !strings.Contains(app, `const VIEWER_VSECTS = { traffic:`) ||
		!strings.Contains(sv, "VIEWER_VSECTS[view]") {
		t.Error("审计段没有段级权限过滤：只读账号会看到 403")
	}

	// 8) 命令面板要能直达段。audit 已不在 VIEWS 里，cmdExec 只传页名的话，
	//    搜「审计」会落到流量页默认段，用户以为搜索坏了。
	ce := funcBody(app, "function cmdExec(i) {")
	if !strings.Contains(ce, "goto(c.view, c.sect)") {
		t.Error("cmdExec 没把段传给 goto：命令面板搜审计段落到默认段")
	}

	// 9) 更新与证书页：进页默认段的第一张卡必须是组件更新表。用户是来
	//    看版本、装/降级的，证书表单不该占掉第一屏。
	opsBlock := blockUntil(html, `<section id="v-ops" class="view">`, `</section>`)
	firstCard := regexp.MustCompile(`(?s)<div class="card"[^>]*>\s*<h3>([^<]+)`).FindStringSubmatch(opsBlock)
	if len(firstCard) < 2 || !strings.Contains(firstCard[1], "组件更新与版本管理") {
		t.Errorf("更新与证书页第一张卡应是组件更新，实际 %v", firstCard)
	}
	if !strings.Contains(appVs, "ops: { order: [\"update\", \"cert\"], def: \"update\" }") {
		t.Error("更新与证书页的默认段不是更新：进页看不到组件更新表")
	}
}

// TestSaveEntryPointsAreCardLocal 钉住「保存入口只在卡片内」：
// 设置页与更新/证书页都不再有底部常驻条。旧条把同一动作复制成第二个入口，
// 手机窄屏还会只剩一个全宽按钮；onclick 与 data-act 双绑时一次点击发两次 PUT。
func TestSaveEntryPointsAreCardLocal(t *testing.T) {
	appJS, _, err := AssetFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	app, html := string(appJS), string(indexHTML)

	// 1) 两条旧常驻条必须从 DOM 与样式里消失。
	for _, gone := range []string{`id="set_bar"`, `id="ops_bar"`, `class="set-bar"`, `SET_BAR_SECTIONS`, `updateSetBar`} {
		if strings.Contains(html, gone) || strings.Contains(app, gone) {
			t.Errorf("旧常驻保存条残留 %q：同一保存动作又有了第二个入口", gone)
		}
	}

	// 2) 四张有保存按钮的卡必须各保留自己的入口。
	cardActs := map[string]string{
		"set_card_basic":  "saveSettings",
		"set_card_notify": "saveNotify",
		"set_card_cert":   "saveCertSettings",
		"set_card_update": "saveUpdateSettings",
	}
	for id, act := range cardActs {
		if !strings.Contains(html, `id="`+id+`"`) {
			t.Errorf("index.html 缺少保存卡 %s", id)
		}
		if !strings.Contains(html, `data-act="`+act+`"`) {
			t.Errorf("%s 卡内缺少 data-act=%q 的保存按钮", id, act)
		}
	}

	// 3) 输入监听要挂两个宿主：只挂一个时另一页改了卡不打脏点。
	on := funcBody(app, `["input", "change"].forEach(ev => {`)
	for _, sel := range []string{`"#v-settings"`, `"#v-ops"`} {
		if !strings.Contains(on, sel) {
			t.Errorf("脏点输入监听漏了 %s：那一页改了配置不打脏点", sel)
		}
	}

	// 4) 四张有保存按钮的卡都要参与脏点，漏一张时改它不显示「未保存」。
	cards := blockUntil(app, "const SET_SAVE_CARDS = [", "];")
	for id := range cardActs {
		if !strings.Contains(cards, `"`+id+`"`) {
			t.Errorf("SET_SAVE_CARDS 漏了 %s", id)
		}
	}

	// 5) 脏点要同时打到设置分组与更新/证书分段，不能只打一处。
	md := funcBody(app, "function markDirty(id, on) {")
	// 页签的类名会随样式改版（v2.8.0 起 .vsec-seg → .ap-tabs），
	// 所以这里钉的是「按 data-vsec-go 找页签」这个契约，不钉旧类名——
	// 钉类名的话改一次样式，脏点静默失效而守卫还绿。
	for _, sel := range []string{`#set_sect_seg button`, `#v-ops [data-vsec-go]`} {
		if !strings.Contains(md, sel) {
			t.Errorf("markDirty() 没更新 %s 的脏点", sel)
		}
	}
}

// TestEmbeddedMarker 页面头部的 build 标记是「升级后不服务旧 UI」的唯一依据，
// 丢了它 EmbedIfNeeded 会永远覆盖用户自定义的 index.html（或者反过来，
// 永远不覆盖导致升级后界面停在旧版）。
func TestEmbeddedMarker(t *testing.T) {
	if embeddedMarker() == "" {
		t.Fatal("index.html 头部缺少 <!-- triune-panel-web/<ver> --> 标记")
	}
}

// TestPWAEmbedded PWA 资源必须都在内嵌文件里——漏一个的表现是浏览器静默
// 忽略清单（图标 404），手机上装不了，而服务端不会报任何错。
func TestPWAEmbedded(t *testing.T) {
	names := []string{
		"manifest.webmanifest",
		"sw.js",
		"icons/icon.svg",
		"icons/icon-192.png",
		"icons/icon-512.png",
		"icons/icon-maskable-512.png",
		"icons/apple-touch-icon.png",
	}
	for _, n := range names {
		data, etag, err := PWAFile(n)
		if err != nil {
			t.Errorf("%s 未内嵌: %v", n, err)
			continue
		}
		if len(data) == 0 {
			t.Errorf("%s 是空文件", n)
		}
		if etag == "" {
			t.Errorf("%s 没有 ETag", n)
		}
	}
	// 同一个文件两次读取的 ETag 必须一致，不同文件必须不同
	_, a, _ := PWAFile("sw.js")
	_, b, _ := PWAFile("sw.js")
	if a != b {
		t.Errorf("同一文件两次 ETag 不一致: %s vs %s", a, b)
	}
	_, c, _ := PWAFile("manifest.webmanifest")
	if a == c {
		t.Error("不同文件的 ETag 相同，说明摘要算错了")
	}
}
