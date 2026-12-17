package webui

import (
	"fmt"
	"strings"
	"testing"
)

// 布局的两条硬约束。这类问题**不会报错**，只会让人用不了：导航滚不动、
// 手机上内容被地址栏盖住。改 CSS 时很容易顺手删掉，所以钉在这里。

// cssRule 取 index.html 里以 sel 开头的第一条规则体（到下一个 "}" 为止）。
func cssRule(t *testing.T, css, sel string) string {
	t.Helper()
	i := strings.Index(css, sel+"{")
	if i < 0 {
		t.Fatalf("index.html 里找不到 %s 规则", sel)
	}
	body := css[i+len(sel)+1:]
	if j := strings.Index(body, "}"); j >= 0 {
		body = body[:j]
	}
	return body
}

// TestShellUsesDVH .shell 的高度必须同时给 100vh 与 100dvh。
//
// 手机浏览器的 100vh 是「地址栏收起时」的高度，竖屏下比可视区高一截：底部内容
// （设置页的常驻操作条、最后一张卡片）落在地址栏后面，滑不到也点不到。
// dvh 跟着可视区变；不认识 dvh 的浏览器取前一行，所以两行都要留。
func TestShellUsesDVH(t *testing.T) {
	body := cssRule(t, string(indexHTML), ".shell")
	if !strings.Contains(body, "100dvh") {
		t.Error(".shell 没有 100dvh：手机竖屏下底部内容会落到地址栏后面")
	}
	if !strings.Contains(body, "100vh") {
		t.Error(".shell 缺少 100vh 兜底（老浏览器不认识 dvh）")
	}
}

// TestNavScrollsWhenShort 导航区必须自己滚。
//
// .shell 是 overflow:hidden，窗口高度不够时（笔记本半屏、浏览器控制台占了下半屏）
// 十一个入口加起来比视口高，没有 overflow-y 就被裁掉且滑不到——表现是「导航滚不动，
// 下面几个页面进不去」。min-height:0 必须一起给：flex 子项默认 min-height:auto，
// 不归零它不会收缩，只会把 .side 撑破。
func TestNavScrollsWhenShort(t *testing.T) {
	body := cssRule(t, string(indexHTML), "#nav")
	if !strings.Contains(body, "overflow-y:auto") {
		t.Error("#nav 没有 overflow-y:auto：窗口不够高时导航滚不动")
	}
	if !strings.Contains(body, "min-height:0") {
		t.Error("#nav 缺 min-height:0：flex 子项默认 min-height:auto，不会收缩，会撑破侧栏")
	}
}

// TestNoInlineGridColumns 不许在 HTML 上写内联 grid-template-columns。
//
// 内联样式的优先级高于媒体查询，窄屏退不回一列：手机上两列各 ~150px，
// 里面的分段按钮组撑破列宽，把整页顶出横向滚动条（「界面显示不全」）。
// 需要固定列数就用 .frm-2 / .grid-2 这类带媒体查询的类。
// stripCSSComments 去掉整段 CSS 注释：注释里为了说明问题会引用旧写法，不该算违规。
func stripCSSComments(css string) string {
	for {
		i := strings.Index(css, "/*")
		if i < 0 {
			return css
		}
		j := strings.Index(css[i:], "*/")
		if j < 0 {
			return css[:i]
		}
		css = css[:i] + css[i+j+2:]
	}
}

func TestNoInlineGridColumns(t *testing.T) {
	css := stripCSSComments(string(indexHTML))
	for _, line := range strings.Split(css, "\n") {
		if strings.Contains(line, "grid-template-columns") && strings.Contains(line, "style=") {
			t.Errorf("index.html 用内联 grid-template-columns 写死了列数（媒体查询盖不掉）: %s",
				strings.TrimSpace(line))
		}
	}
}

// ---- Android 老内核（微信 X5 / Chromium 86）----
// 这几条都是「桌面和现代手机完全正常、X5 上直接坏掉」的写法，预览看不出来。

// 目标下限是 Android 微信内置浏览器。它不认 dvh（108+）、inset 简写（87+），
// backdrop-filter 缺失时半透明顶栏会透出滚动内容（看着像闪烁）。四处兜底缺一不可。
func TestAndroidCompatFallbacks(t *testing.T) {
	css := string(indexHTML)
	for _, frag := range []string{
		"text-size-adjust:100%",         // 关掉 Android 的 Text Autosizing
		"@supports not (height:100dvh)", // 老内核改用 --app-h
	} {
		if !strings.Contains(css, frag) {
			t.Errorf("缺 Android 老内核兜底 %q", frag)
		}
	}
	// 顶栏在方案 B 里并进了 .cmdbar，命令条用不透明底色，不再依赖
	// backdrop-filter，原来那条 @supports 兜底随之作废。但「常驻栏不能是
	// 半透明」这条约束仍然成立，改成直接校验规则体：一旦有人改回 --glass，
	// 在 X5 上滚过去的内容就会透出来。
	if i := strings.Index(css, ".cmdbar{"); i < 0 {
		t.Error("找不到 .cmdbar 规则：命令条已被改名或删除")
	} else {
		body := css[i:]
		if j := strings.Index(body, "}"); j > 0 {
			body = body[:j]
		}
		if !strings.Contains(body, "background:var(--bg)") {
			t.Error(".cmdbar 必须用不透明底色 var(--bg)：X5 上没有 backdrop-filter，半透明会透出滚动内容")
		}
		if strings.Contains(body, "var(--glass)") {
			t.Error(".cmdbar 不能用 var(--glass)：X5 缺 backdrop-filter，顶栏会变成半透明")
		}
	}
	if !strings.Contains(string(mustReadAsset(t, "app.js")), "--app-h") {
		t.Error("app.js 没有写入 --app-h：老内核上 .shell 会回落到 100vh，底部被地址栏盖住")
	}
}

// inset 简写是 Chrome 87+ 的。X5 不认，position:fixed/absolute 的元素会直接
// 没有尺寸——弹窗遮罩铺不满、开关轨道消失。必须写四边。
func TestNoInsetShorthand(t *testing.T) {
	css := stripCSSComments(string(indexHTML))
	for _, line := range strings.Split(css, "\n") {
		if strings.Contains(line, "inset:") {
			t.Errorf("用了 inset 简写（X5 / Chromium 86 不支持，元素会没有尺寸）: %s",
				strings.TrimSpace(line))
		}
	}
}

// TestFrostedChromeIsGuarded 把「悬浮玻璃」这套最终效果的关键参数钉在测试里。
// 效果好不好看 Go 单测量不出来，但参数被谁顺手改掉、或把半透明底色直接写进
// 基础规则（X5 上会透出滚动内容）必须立刻报红——设计图与实现不能各走各的。
func TestFrostedChromeIsGuarded(t *testing.T) {
	css := string(indexHTML)
	for _, frag := range []string{
		"--float-gap:14px", // 侧栏与命令条共用同一离屏距离
		"margin:var(--float-gap) 0 var(--float-gap) var(--float-gap)", // 四边离屏
		"border-radius:var(--r-xl)",                                   // 侧栏是圆角卡片，不是贴边的墙
		"var(--float-shadow)",                                         // 浮起阴影带主色晕
		"@media (min-width:961px){",                                   // 窄屏不上磨砂（Android 滚动闪白）
		"@supports ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px))){",
		"backdrop-filter:blur(24px) saturate(170%)",
		"background:var(--glass)", // 磨砂层用高不透明度玻璃
	} {
		if !strings.Contains(css, frag) {
			t.Errorf("悬浮玻璃设计缺 %q：实现与最终效果图不一致", frag)
		}
	}
	// 基础 .cmdbar 必须留不透明兜底，且玻璃覆盖层不能早于它出现。
	base := strings.Index(css, ".cmdbar{")
	glass := strings.Index(css, "background:var(--glass)")
	if base < 0 || glass < 0 || glass < base {
		t.Error(".cmdbar 的不透明底色必须在玻璃覆盖层之前：老内核会先拿到半透明顶栏")
	}
}

// TestSectionTabsHaveNoShell 钉住分段条「只有标签、没有外壳」。
//
// 它换过三次形态：先是左右 padding 为 0 的实色带（玻璃层一开变成通栏白带），
// 再是跟卡片同一套玻璃外壳（描边 + 圆角 + 浮起阴影 + 吸顶）。后者在整页圆角
// 卡片铺点阵底的版面上，等于在顶上凭空多出一块「另一个系统的顶栏」——材质和
// 厚度都跟周围不是一回事。现在它只是标签那一行：与下方卡片同左缘，间距跟卡片
// 之间一致（18px），跟着内容一起滚。
//
// 判据反过来写：外壳的每一件（描边、圆角、阴影、玻璃、吸顶）都不许回来。
// 只断言「现在是 padding:0」不够——下一个人补上 shadow 时这条还会绿。
func TestSectionTabsHaveNoShell(t *testing.T) {
	css := stripCSSComments(string(indexHTML))

	tabs := cssRule(t, css, ".set-tabs")
	// 下距不再由标签自己给：块间距统一由 .view 的 gap（= 皮肤的 --sh-gap-card）管，
	// 自己再带一份就是「标签到卡 18、卡到卡 20」这种一页两距离。
	if strings.Contains(tabs, "margin:0 0") {
		t.Errorf(".set-tabs 又自带下距了：%q（应由 .view 的 gap 统一给）", tabs)
	}
	if !strings.Contains(cssRule(t, css, ".view.active"), "gap:var(--sh-gap-card,20px)") {
		t.Error(".view.active 没有给列间距：没有 .view-inner 的页会退回各自 margin")
	}
	if strings.Contains(tabs, "border:1px") || strings.Contains(tabs, "box-shadow:") ||
		strings.Contains(tabs, "border-radius:") || strings.Contains(tabs, "position:sticky") {
		t.Errorf(".set-tabs 又长出外壳了：%q", tabs)
	}
	// 玻璃守卫块不许再点它的名：透明底色上叠 backdrop-filter 等于又做回玻璃条。
	if strings.Contains(css, ".set-tabs,.login-card") || strings.Contains(css, ".tpop,.set-tabs") {
		t.Error(".set-tabs 还在玻璃守卫块的选择器里：分段条会重新变成玻璃横条")
	}

	seg := cssRule(t, css, ".seg-lg")
	for _, frag := range []string{"border:none", "background:none", "padding:0"} {
		if !strings.Contains(seg, frag) {
			t.Errorf(".seg-lg 缺 %q：卡片里再套一层灰胶囊，和侧栏导航的选中语言不一致", frag)
		}
	}
	// 选中态仍是「自己上色」的胶囊，不能退回白卡片那套（深色主题会变成凹进去）。
	if on := cssRule(t, css, ".seg-lg button.on"); !strings.Contains(on, "background:var(--acc-soft)") {
		t.Error(".seg-lg button.on 必须用主色浅底胶囊")
	}
}

// TestComponentTableKeepsActionsVisible 组件更新表的列宽与对齐不许被改坏。
//
// 这张表走过三代坑：
//  1. 内核 `-v` 的整行输出（mihomo 是「Mihomo Meta v1.19.1 linux amd64 with
//     go1.24.1 Sat Jun 21 2025」）塞进「当前版本」列，td 默认 nowrap，整张表被
//     这一格顶宽，「操作」列被推出卡片——用户看到的就是「按钮被版本号遮住了」；
//  2. 修好之后，「组件」列反而吃掉了全部剩余空间（实测 573px，里面只有
//     「singbox」四个字），比例完全失调；且列宽写死 px，卡片宽度跟着侧栏变
//     （侧栏展开时 701～1116px）时「操作」列会被压成 0；
//  3. 「操作」列的下拉比按钮高 2px（29 vs 27），一列看下来按钮不在一条基线上。
//
// 现在：table-layout:fixed + 百分比列宽（随卡片等比缩放）、「可更新」列有独立
// 一列、操作列用 flex 统一 26px 高。这些都是「看不见的布局」，最容易在改表格
// 样式时被顺手删掉，钉住。
func TestComponentTableKeepsActionsVisible(t *testing.T) {
	html := string(indexHTML)
	css := stripCSSComments(html)

	if !strings.Contains(html, `<table class="upd-tbl">`) {
		t.Fatal("组件更新表丢了 class=\"upd-tbl\"，下面的列宽规则会全部失效")
	}
	// 表头必须还是六列，少一列整张表就会错位。
	head := `<thead><tr><th>组件</th><th>路径</th><th>当前版本</th><th>可更新</th><th>状态</th><th class="ta-r">操作</th></tr></thead>`
	if !strings.Contains(html, head) {
		got := ""
		for _, ln := range strings.Split(html, "\n") {
			if strings.Contains(ln, "<th>组件") {
				got = strings.TrimSpace(ln)
				break
			}
		}
		t.Errorf("组件更新表表头应固定为六列（组件/路径/当前版本/可更新/状态/操作），实际：%s", got)
	}

	// 固定布局 + 百分比列宽：卡片宽度随侧栏变化，px 会把操作列压成 0。
	if tbl := cssRule(t, css, ".upd-tbl"); !strings.Contains(tbl, "table-layout:fixed") {
		t.Errorf(".upd-tbl 必须 table-layout:fixed，实际 %q", tbl)
	}
	for i, want := range []string{"13%", "20%", "23%", "14%", "10%"} {
		sel := fmt.Sprintf(".upd-tbl th:nth-child(%d)", i+1)
		got := cssRule(t, css, sel)
		if !strings.Contains(got, "width:"+want) {
			t.Errorf("%s 应为百分比列宽 width:%s，实际 %q", sel, want, got)
		}
	}

	// 版本列与路径列必须允许换行，否则长串会把表格顶宽。
	for _, sel := range []string{".upd-tbl td:nth-child(2)", ".upd-tbl td:nth-child(3)"} {
		rule := cssRule(t, css, sel)
		for _, frag := range []string{"white-space:normal", "overflow-wrap:anywhere"} {
			if !strings.Contains(rule, frag) {
				t.Errorf("%s 缺 %q：长串会把表格顶宽，操作列被推出卡片", sel, frag)
			}
		}
	}

	// 操作列：flex + 统一高度，否则下拉比按钮高 2px，按钮不在一条基线上。
	acts := cssRule(t, css, ".upd-acts")
	for _, frag := range []string{"display:flex", "align-items:center", "justify-content:flex-end", "gap:6px"} {
		if !strings.Contains(acts, frag) {
			t.Errorf(".upd-acts 缺 %q：操作按钮会不在同一基线上", frag)
		}
	}
	if h := cssRule(t, css, ".upd-acts .btn.sm,.upd-acts .sel-sm"); !strings.Contains(h, "height:26px") {
		t.Errorf("操作列的下拉与按钮应统一 26px 高，实际 %q", h)
	}

	// 窄屏兜底：卡片窄到放不下六列时改成两行式，而不是靠横向滑动藏按钮。
	// 注意 index.html 里有多处 @media (max-width:760px)，得找「装着 .upd-tbl 规则」
	// 的那一处，不能只认第一处。
	grid := strings.Index(css, ".upd-tbl tr{display:grid")
	if grid < 0 {
		t.Fatal("缺少窄屏两行式兜底：六列在窄卡片上挤不下，操作按钮会被挤出卡片")
	}
	q := strings.LastIndex(css[:grid], "@media (max-width:")
	if q < 0 {
		t.Fatal("两行式兜底不在媒体查询里")
	}
	if !strings.Contains(css[q:grid], "max-width:760px") {
		t.Errorf("两行式兜底应落在 ≤760px（卡片窄于这个宽度就放不下六列），实际 %q",
			css[q:q+40])
	}
	for _, frag := range []string{".upd-tbl thead{display:none}", ".upd-tbl tr{display:grid"} {
		if !strings.Contains(css[q:grid+40], frag) {
			t.Errorf("窄屏兜底缺 %q：六列在窄卡片上挤不下，按钮又会被挤出去", frag)
		}
	}

	// 渲染侧：版本串来自二进制输出，必须转义后再进 innerHTML（别只当样式问题）。
	app, _, err := AssetFile("app.js")
	if err != nil {
		t.Fatalf("读 app.js 失败: %v", err)
	}
	src := string(app)
	for _, frag := range []string{
		`class="mono upd-ver" title="${escHtml(c.version || "")}"`,
		`class="muted mono upd-bin" title="${escHtml(c.bin || "")}"`,
		// 「可更新」列：徽标位置每行要一致，所以必须是表格里独立的一格。
		`class="upd-upd" id="upd_${escHtml(c.component)}"`,
		`<div class="upd-acts">`,
	} {
		if !strings.Contains(src, frag) {
			t.Errorf("app.js 缺 %q：版本/路径未转义或丢了 title（长串截断后看不到全文）", frag)
		}
	}
}

// TestComponentUpdateCheckIsCached 更新检测会打 GitHub，必须有频率控制。
//
// 匿名 GitHub API 每 IP 每小时只有 60 次请求。这张表一进来就要问四个组件的
// 最新版本，没有缓存就是每次进设置页都问一遍，必然被限流——而限流表现为
// 「可更新」列永远是空的，还很难联想到是频率问题。
func TestComponentUpdateCheckIsCached(t *testing.T) {
	app, _, err := AssetFile("app.js")
	if err != nil {
		t.Fatalf("读 app.js 失败: %v", err)
	}
	src := string(app)
	for _, frag := range []string{
		`const UPD_TTL = 6 * 3600 * 1000`,
		`localStorage.setItem(UPD_KEY`,
		`localStorage.getItem(UPD_KEY)`,
		`&channel=stable`,
	} {
		if !strings.Contains(src, frag) {
			t.Errorf("app.js 缺 %q：更新检查没有频率控制会撞 GitHub 匿名限流", frag)
		}
	}
}

// TestTableHeaderRoundsOnlyTop 表头只圆上面两个角，下面必须跟数据行齐平。
//
// 原来的写法是 left 给 `8px 0 0 8px`、right 给 `0 8px 8px 0`——四角全圆，
// 而下方的数据行是直角，接缝处多出两块缺口，整张表看着像两种形状拼起来的。
// 这条规则是全局的（所有表格共用），所以只改一处就能全部对齐，也正因如此
// 它很容易在某次「调表格样式」时被顺手改回去。
func TestTableHeaderRoundsOnlyTop(t *testing.T) {
	css := stripCSSComments(string(indexHTML))
	if first := cssRule(t, css, "th:first-child"); !strings.Contains(first, "border-radius:8px 0 0 0") {
		t.Errorf("th:first-child 应只圆左上角，实际 %q", first)
	}
	if last := cssRule(t, css, "th:last-child"); !strings.Contains(last, "border-radius:0 8px 0 0") {
		t.Errorf("th:last-child 应只圆右上角，实际 %q", last)
	}
}

// TestLoginSplitLayoutIsGuarded 把登录页「左侧中间登录 + 右侧同材质品牌面板」
// 的最终效果参数钉住。三条最容易在后续改样式时被顺手破坏的约束：
//  1. #login 必须是 flex —— boot.js 首帧显隐、view-restore / first-paint-server
//     的 e2e 都按 computedStyle(#login).display === "flex" 判，改 grid 会假红；
//  2. 玻璃只叠在文末守卫块里，基础规则必须是不透明实底（X5 兜底）；登录卡片
//     和背景模糊圆都不能带入场动画 / filter 离屏层——2x DPR 下它们会和
//     backdrop-filter 抢合成层，把卡片下半截的表单整个吞掉（实测）；
//  3. 登录表单的 id / data-act 一个都不能少。右侧面板是纯展示，重排 DOM 时
//     漏掉任何一个都会让登录直接失效，而不是报个错让人看见。
func TestLoginSplitLayoutIsGuarded(t *testing.T) {
	html := string(indexHTML)
	css := stripCSSComments(html)

	// 1. 两栏：左栏固定 44% 且内部居中，右栏吃掉剩余宽度并填到整屏高度
	wrap := cssRule(t, css, ".login-wrap")
	for _, frag := range []string{
		"display:flex", "align-items:stretch",
		"gap:var(--float-gap)", "padding:var(--float-gap)",
		"background-color:transparent", // 露出 body 点阵，玻璃才有东西可糊
		"radial-gradient(circle at 1px 1px,var(--grid) 1px",
	} {
		if !strings.Contains(wrap, frag) {
			t.Errorf("登录页两栏布局缺 %q：悬浮玻璃与最终效果图不一致", frag)
		}
	}
	left := cssRule(t, css, ".login-left")
	for _, frag := range []string{"flex:0 0 44%", "align-items:center", "justify-content:center"} {
		if !strings.Contains(left, frag) {
			t.Errorf("登录卡片没落在左侧中间（.login-left 缺 %q）", frag)
		}
	}
	aside := cssRule(t, css, ".login-aside")
	for _, frag := range []string{"flex:1 1 0", "var(--float-shadow)", "var(--r-xl)",
		"flex-direction:column", "overflow:hidden"} {
		if !strings.Contains(aside, frag) {
			t.Errorf("右侧品牌面板缺 %q：右半屏会显得空 / 浮不起来", frag)
		}
	}
	if !strings.Contains(cssRule(t, css, ".login-card"), "var(--float-shadow)") {
		t.Error("登录卡片没用 --float-shadow：与主界面的玻璃卡片不同材质")
	}

	// 2. 玻璃是「增强」：基础实底 + 文末守卫块叠加，且只能在那里叠加
	cardBase := cssRule(t, css, ".login-card")
	asideBase := cssRule(t, css, ".login-aside")
	if strings.Contains(cardBase, "var(--glass)") || strings.Contains(asideBase, "var(--glass)") {
		t.Error("登录页基础规则直接写了 var(--glass)：X5 没有 backdrop-filter，表单会透出背景")
	}
	if !strings.Contains(css, ".login-card,.login-aside{") {
		t.Error("玻璃守卫块没带上登录卡片与品牌面板：登录页会退回两块实色板")
	}
	// 3. 合成层防线：入场动画 / filter 模糊圆都必须不存在
	for _, bad := range []string{"animation:float", "animation:pop", "@keyframes float"} {
		if strings.Contains(css, bad) {
			t.Errorf("登录页又引入了 %q：2x DPR 下会与 backdrop-filter 抢合成层，表单下半截会消失", bad)
		}
	}
	// 4. 窄屏与矮窗口
	block := cssBlock(t, css, "@media (max-width:960px){")
	for _, frag := range []string{
		".login-wrap{flex-direction:column", ".login-aside{order:-1",
		".la-features,.la-orbit,.la-safe{display:none}",
	} {
		if !strings.Contains(block, frag) {
			t.Errorf("窄屏登录页缺 %q：手机上会把表单挤到要滚两屏", frag)
		}
	}
	if !strings.Contains(css, "@media (max-height:760px){") {
		t.Error("缺矮窗口收紧规则：笔记本半屏时登录页会被说明文字撑出整页滚动条")
	}
	// 5. 右侧必须有实质内容，且登录表单的挂钩一个都不能丢
	if n := strings.Count(html, `class="la-feature"`); n != 3 {
		t.Errorf("右侧特性条有 %d 条（应为 3）：右半屏会显得空", n)
	}
	for _, frag := range []string{
		`class="la-orbit"`, `class="la-foot"`, `class="login-aside"`,
		`id="lu"`, `id="lp"`, `id="lcode"`, `id="l2fa_row"`, `id="l2fa_resend"`,
		`id="forgot_hint"`, `id="demoTag"`, `id="login_ver"`, `id="login_last"`,
		`data-act="login"`, `data-enter="login"`, `data-act="loginResend"`,
	} {
		if !strings.Contains(html, frag) {
			t.Errorf("登录页重排后丢了 %q：登录流程会失效", frag)
		}
	}
	// 说明文字必须单独认 class：图标本身也是 span，写 .la-feature span 会把它
	// 一起 margin-left:auto 推到中间（浅色截图里三行图标全歪了）。
	if !strings.Contains(css, ".la-feature .la-note{") {
		t.Error("特性条说明没用 .la-note：图标会被 margin-left:auto 推到中间")
	}
}

func mustReadAsset(t *testing.T, name string) []byte {
	t.Helper()
	b, err := scriptAssets.ReadFile(name)
	if err != nil {
		t.Fatalf("读不到内嵌资源 %s: %v", name, err)
	}
	return b
}

// ---- 手机端 ----
// 这几条同样「改坏了不报错，只会在真机上用不了」，而且桌面预览完全看不出来。

// viewport-fit=cover 是 env(safe-area-inset-*) 生效的前提；少了它，下面所有
// 让开安全区的写法都取 0，加到主屏后底部按钮会被 Home Indicator 压住。
//
// 导航条挪到底部之后，顶部安全区改由顶栏让开、底部安全区由导航条自己让开
// （--nav-h 把这段内距一起量进去，所以内容区的底部留白自动跟着变）。
func TestMobileSafeArea(t *testing.T) {
	css := string(indexHTML)
	if !strings.Contains(css, "initial-scale=1,viewport-fit=cover") {
		t.Error("viewport 缺 viewport-fit=cover：env(safe-area-inset-*) 会全部取 0")
	}
	for _, frag := range []string{
		"padding:calc(12px + env(safe-area-inset-top))", // 顶栏让开状态栏 / 刘海
		"calc(8px + env(safe-area-inset-bottom))",       // 底部导航条让开 Home Indicator
		"max(8px,env(safe-area-inset-right))",           // 横屏刘海
		"calc(28px + var(--nav-h,60px))",                // .content 底部留白
	} {
		if !strings.Contains(css, frag) {
			t.Errorf("CSS 缺安全区适配 %q：iPhone 上内容会被状态栏/Home Indicator 遮住", frag)
		}
	}
}

// iOS Safari 遇到 font-size < 16px 的输入控件会自动放大整页，且不缩回。
// 搜索框、规则集策略下拉、2FA 地址框都带内联 font-size，普通选择器盖不住，
// 所以窄屏那条规则必须是 !important。
func TestMobileInputFontPreventsIOSZoom(t *testing.T) {
	if !strings.Contains(string(indexHTML), "font-size:16px!important") {
		t.Error("窄屏输入控件缺 font-size:16px!important：iOS 上点输入框会放大整页且不会缩回")
	}
}

// 小屏弹窗（320×568 的「新增入站」）内容比视口长，底部「保存」原本要滚完
// 整屏表单才看得见。操作条必须吸附在滚动容器底部。
// bottom 取 0：负值（曾用 -18px / -24px）是把条压进容器底部内边距，代价是滚到底时
// 最后一行被条盖掉一半；那条内边距改用 .foot::after 补色，既不露缝也不吃内容。
func TestMobileModalFootSticky(t *testing.T) {
	css := string(indexHTML)
	if !strings.Contains(css, ".modal .foot{position:sticky;bottom:0") {
		t.Error("窄屏弹窗操作条缺 sticky：小屏上「保存」按钮落在视口外")
	}
	if !strings.Contains(css, ".modal .foot::after{content:\"\"") || !strings.Contains(css, ".modal .foot::after{height:18px}") {
		t.Error("吸附条底部补色缺 ::after：条与容器底边会漏一条空白")
	}
	if strings.Contains(css, ".modal .foot{position:sticky;bottom:-") {
		t.Error("吸附条 bottom 又写成负值：滚到底时最后一行会被盖住")
	}
}

// 窄屏导航条是横向可滑的一行，切到靠后的页面时选中项会在视口外；表格被
// 横向截断时也得给用户「还能往右滑」的提示。两件事都由 app.js 在布局后处理，
// 只写 CSS 不行（display:none 的 view 量不出 scrollWidth）。
func TestMobileNavAndTableHints(t *testing.T) {
	js, err := scriptAssets.ReadFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	s := string(js)
	// 减掉函数定义本身，数的是「真的被调用了几处」：切页、数据加载完、
	// 窗口缩放，少一处就有一个场景漏掉。只检查函数是否存在会假绿。
	navCalls := strings.Count(s, "scrollNavToActive()") - strings.Count(s, "function scrollNavToActive()")
	if navCalls < 3 {
		t.Errorf("scrollNavToActive 只被调了 %d 处（应至少 3 处：切页/加载完/缩放）", navCalls)
	}
	tblCalls := strings.Count(s, "markScrollableTables()") - strings.Count(s, "function markScrollableTables()")
	if tblCalls < 4 {
		t.Errorf("markScrollableTables 只被调了 %d 处（应至少 4 处：切页/加载完/开弹窗/缩放）", tblCalls)
	}
	if !strings.Contains(s, "class = \"tbl-hint\"") && !strings.Contains(s, "className = \"tbl-hint\"") {
		t.Error("表格提示元素类名变了，CSS 里的 .tbl-hint 会失配")
	}
}

// cssBlock 取出以 header 开头的那段（含 @media 头）大括号平衡的内容。
// 窄屏规则全在 @media 里，cssRule 只会命中桌面那条同名规则，所以需要这个。
func cssBlock(t *testing.T, css, header string) string {
	t.Helper()
	i := strings.Index(css, header)
	if i < 0 {
		t.Fatalf("index.html 里找不到 %q", header)
	}
	depth := 0
	for j := i; j < len(css); j++ {
		switch css[j] {
		case '{':
			depth++
		case '}':
			depth--
			if depth == 0 {
				return css[i : j+1]
			}
		}
	}
	t.Fatalf("%q 的大括号不闭合", header)
	return ""
}

// TestMobileUsesDocumentScroll 窄屏必须交还给文档滚动。
//
// 原来窄屏是「.shell 固定 100dvh + .main 内部滚动」。Android（Edge / 系统浏览器 /
// Chrome 都一样）上地址栏伸缩会让 .shell 反复改高度，而滚动发生在 .main 内部，
// 合成器在重排中途会丢栅格 tile——表现是整页从某一行开始变白、后面的内容不再
// 绘制、底部滑也滑不到。桌面没有地址栏伸缩，所以这个问题在桌面上完全看不出来。
//
// 现在窄屏改成文档滚动（外壳高度由内容决定、.main 不再裁剪），导航条固定在底部，
// 顶栏不 sticky。这几条少一条就会退回「白块」或「顶部导航」。
func TestMobileUsesDocumentScroll(t *testing.T) {
	block := cssBlock(t, string(indexHTML), "@media (max-width:960px){")
	for _, frag := range []string{
		"html,body{height:auto}",
		".shell{flex-direction:column;height:auto;min-height:0;overflow:visible}",
		".main{overflow:visible;min-height:0}",
		"position:fixed;left:0;right:0;bottom:0", // 导航条钉在底部
		"position:static;background:var(--bg)",   // 顶栏
	} {
		if !strings.Contains(block, frag) {
			t.Errorf("窄屏缺 %q：Android 上会退回「固定高度外壳 + 内部滚动」或顶部导航", frag)
		}
	}
}

// 导航条固定到底部之后，内容区必须让出它的高度，否则最后一张卡片被压在导航条下面。
// 高度用 JS 量的 --nav-h（导航条随字号、安全区变化），不能写死。
func TestMobileContentClearsBottomNav(t *testing.T) {
	block := cssBlock(t, string(indexHTML), "@media (max-width:960px){")
	if !strings.Contains(block, "calc(28px + var(--nav-h,60px))") {
		t.Error("窄屏 .content 底部没让出 --nav-h：最后一张卡片会被底部导航条压住")
	}
	if strings.Contains(string(indexHTML), ".set-bar") {
		t.Error("窄屏仍存在底部常驻保存条：它会横跨全宽、只剩一个按钮，并压住内容")
	}
}

// 「应用配置」是每次改完配置都要走的动作（渲染 → 校验 → 原子替换），埋在导航列表里
// 每次都得翻，所以两端都常驻。
//
// 桌面：钉在侧栏底部、账号区上方。侧栏是固定高度、只有 #nav 自己滚，导航滚到哪儿
// 它都在；早先只给手机做，PC 上还得去「配置」分组里找「应用 / 修订」。
// 手机：导航条横排，它占最左侧一格（order:-1，DOM 里排在 #nav 之后）。
// 两处都在导航区域内部——浮在内容上会挡住卡片，还得为它多留一段底部空白。
func TestPinnedApplyButton(t *testing.T) {
	css := string(indexHTML)
	// 桌面：默认就显示，且是侧栏里的一条整宽按钮
	base := cssRule(t, css, ".side-apply")
	if strings.Contains(base, "display:none") {
		t.Error("桌面把「应用」按钮藏起来了：PC 上又得去导航列表里翻「应用 / 修订」")
	}
	for _, frag := range []string{"display:inline-flex", "width:100%"} {
		if !strings.Contains(base, frag) {
			t.Errorf("桌面「应用」按钮缺 %q：不是侧栏底部那条整宽按钮", frag)
		}
	}
	// DOM 位置：夹在 #nav 与 .side-foot 之间。放进 #nav 会跟着导航一起滚走，
	// 放到 .side-foot 之后会被账号区挤到视口外。
	iNav := strings.Index(css, `<nav id="nav"></nav>`)
	iBtn := strings.Index(css, `id="sideApply"`)
	iFoot := strings.Index(css, `<div class="side-foot">`)
	if iNav < 0 || iBtn < 0 || iFoot < 0 {
		t.Fatalf("侧栏结构变了：nav=%d btn=%d foot=%d", iNav, iBtn, iFoot)
	}
	if !(iNav < iBtn && iBtn < iFoot) {
		t.Error("「应用」按钮必须夹在 #nav 与 .side-foot 之间：放进 #nav 会跟着导航滚走")
	}
	// 点它是开弹窗，不是切页——应用是动作，不该把当前页换走
	if !strings.Contains(css, `data-act="openApply"`) {
		t.Error("常驻按钮仍指向 goto：点一下会切页，应用入口必须开弹窗")
	}
	// 窄屏：让出品牌图标的位置，并用 order 挪到导航条最左侧
	block := cssBlock(t, css, "@media (max-width:960px){\n  .side .logo{display:none}")
	for _, frag := range []string{".side .logo{display:none}", "order:-1", "width:auto"} {
		if !strings.Contains(block, frag) {
			t.Errorf("窄屏缺 %q：常驻「应用」按钮没地方放", frag)
		}
	}
}

// 「应用配置」仍是动作（常驻按钮 → 弹窗），但「修订与日志」现在是**页面**：
// v3 定稿 p10 把修订表与日志卡放在同一个导航位上，属于事后可查的列表页。
// 以前点它是 goto("apply")——改完配置点一下页面就被换走，回来还得重新找位置；
// 而「应用 / 修订」占着一个导航位，和它承担的「动作」语义也不对。
func TestApplyOpensAsModal(t *testing.T) {
	html := string(indexHTML)
	js, err := scriptAssets.ReadFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	s := string(js)

	// 1. 修订与日志是可见页面：VIEWS 第 5 位为 true 表示占导航位，副标照稿写
	if !strings.Contains(s, `["apply","修订与日志","配置","谁改了什么，出了什么错", true]`) {
		t.Error("VIEWS 里的 apply 不再是可见页面，或副标没按稿写")
	}
	// 2. 弹窗存在，按钮开的是弹窗
	if !strings.Contains(html, `id="mApply"`) {
		t.Fatal("缺 #mApply 弹窗：常驻按钮没有地方开")
	}
	if !strings.Contains(html, `data-act="openApply"`) {
		t.Error("常驻按钮不是 openApply：点一下会切页")
	}
	if strings.Contains(html, `data-act="goto" data-args='["apply"]'`) {
		t.Error("还有入口在 goto(\"apply\")：应用入口必须统一走弹窗")
	}
	if !strings.Contains(s, `openModal("mApply")`) {
		t.Error("openApply 没有打开 #mApply")
	}
	// 3. 应用成功后关掉弹窗：动作做完了，遮罩不该继续压着结果
	i := strings.Index(s, "async function applyCfg()")
	j := strings.Index(s, "async function rollback()")
	if i < 0 || j < i {
		t.Fatal("applyCfg / rollback 的位置变了，测试切不出函数体")
	}
	if !strings.Contains(s[i:j], `closeModal("mApply")`) {
		t.Error("applyCfg 成功后没关弹窗：应用完还压着遮罩，用户看不到结果")
	}
	// 4. 修订历史读自己的内核筛选（rev_core），不能再去抢弹窗里的 ap_core
	if !strings.Contains(s, `const core = $("rev_core")?.value || "";`) {
		t.Error("修订历史没读 rev_core：会和弹窗里的 ap_core 互相串台")
	}
}

// 整页入场动画会为整个 view 建一个合成层，部分 Android GPU 上这层画不出来，
// 切页后就是一片白；全屏 backdrop-filter 则会让弹窗打开瞬间白闪/黑闪。
// 两者都只在窄屏关掉。
func TestMobileDropsHeavyEffects(t *testing.T) {
	css := string(indexHTML)
	if !strings.Contains(css, "@media (max-width:960px){.view.active.enter{animation:none}}") {
		t.Error("窄屏没关掉 .view 入场动画：整页合成层在部分 Android GPU 上画不出来")
	}
	if !strings.Contains(css, "@media (max-width:960px){.overlay{backdrop-filter:none;-webkit-backdrop-filter:none}}") {
		t.Error("窄屏没关掉遮罩的 backdrop-filter：弹窗打开瞬间会白闪/黑闪")
	}
}

// 切页要把滚动位置归零：窄屏是文档滚动、桌面是 .main 内部滚动，两个都要清。
// 不清的话从长页切到短页会停在半空，看着像「上面缺了一块」。
func TestGotoResetsScroll(t *testing.T) {
	js, err := scriptAssets.ReadFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	s := string(js)
	for _, frag := range []string{"window.scrollTo(0, 0)", "mn.scrollTop = 0"} {
		if !strings.Contains(s, frag) {
			t.Errorf("goto 里缺 %q：切页会停在上一个页面的滚动位置", frag)
		}
	}
}

// 弹窗开着时要锁住页面滚动（窄屏是文档滚动，不锁的话手指在遮罩上一拖，
// 背后的页面跟着滑）。锁必须按 DOM 现状重算，不能计数——计数漏减会把页面永久锁死。
func TestBodyScrollLockFollowsModal(t *testing.T) {
	js, err := scriptAssets.ReadFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	s := string(js)
	if !strings.Contains(s, `document.querySelector(".overlay.show") ? "hidden" : ""`) {
		t.Error("syncBodyLock 没按 .overlay.show 重算：用计数锁会漏减，页面可能被永久锁死")
	}
	if n := strings.Count(s, "syncBodyLock()") - strings.Count(s, "function syncBodyLock()"); n < 4 {
		t.Errorf("syncBodyLock 只被调了 %d 处（openModal/closeModal/mMustChange/mHttps）", n)
	}
}

// 图表画布绝不能把宽度钉成内联像素值。
//
// 旧实现是 `clientWidth || 父宽 || 600` 再 `style.width = W + "px"`：容器还没布局
// （display:none 的 view、刚插入的节点）时量到 0，就回落到 600 并把画布钉成 600px
// 固定宽。卡片内宽只有 314px，右边直接被裁掉——手机上「模块太宽、显示不全」就是
// 这么来的。宽度一律交给 CSS（.chart-wrap canvas{width:100%}），JS 只设位图尺寸。
func TestChartSetupNeverPinsWidth(t *testing.T) {
	js, err := scriptAssets.ReadFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	s := string(js)
	if strings.Contains(s, `cv.style.width = W + "px"`) {
		t.Error("chartSetup 又把画布宽度钉成内联像素了：容器量到 0 时会画成 600px 宽，手机上右侧被裁掉")
	}
	if !strings.Contains(s, "if (!W) return null;") {
		t.Error("chartSetup 量不到宽度时必须放弃这一轮（返回 null），否则会拿兜底值硬画")
	}
}

// 命令条是全局壳层，不放任何跨页创建入口。
//
// 「新增入站」「生成配置」已经在概览快捷区、入站页头和生成页各自出现；
// 顶栏再常驻一份，设置页、流量页也会看到同一个动作，一屏两个同等权重的
// 入口在抢注意力。壳层只保留搜索与状态，创建动作回到任务所在页面。
func TestCmdbarHasNoCrossPageCreateCTA(t *testing.T) {
	html := string(indexHTML)
	i := strings.Index(html, `<div class="cmdbar"`)
	if i < 0 {
		t.Fatal("命令条结构变了：找不到 .cmdbar")
	}
	j := strings.Index(html[i:], `<div class="content">`)
	if j < 0 {
		t.Fatal("命令条结构变了：找不到 .content 边界")
	}
	block := html[i : i+j]
	if strings.Contains(block, `class="cmd-quick"`) {
		t.Error("命令条又把跨页快捷动作放回来了：创建入口应留在各自页面内")
	}
	for _, act := range []string{`openInboundModal`, `genGenerate`, `openApply`} {
		if strings.Contains(block, `data-act="`+act+`"`) {
			t.Errorf("命令条出现跨页动作 %s：设置页/流量页不该有创建入口", act)
		}
	}
	if !strings.Contains(html, `data-act="openInboundModal"`) {
		t.Error("页面内丢了「新增入站」入口")
	}
	if !strings.Contains(html, `data-act="genGenerate"`) {
		t.Error("生成页丢了「生成配置」入口")
	}
}

// Reality 的三项次要参数默认折叠，别再把 dest / 端口 / SNI 挤到下面。
// 折叠不等于藏起来：这三个 input 仍在 DOM 里，保存时照常被 ibFormToSettings 读到。
func TestRealityAdvFieldsCollapsed(t *testing.T) {
	js, err := scriptAssets.ReadFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	s := string(js)
	i := strings.Index(s, `details class="ib-adv"`)
	if i < 0 {
		t.Fatal("Reality 高级参数没有折叠组（details.ib-adv）：六项平铺会把主字段挤下去")
	}
	seg := s[i : i+1800]
	for _, id := range []string{"ib_f_shortids", "ib_f_spider", "ib_f_mtd"} {
		if !strings.Contains(seg, id) {
			t.Errorf("%s 不在折叠组里：又回到平铺了", id)
		}
	}
	if !strings.Contains(s, `g("ib_f_shortids")`) {
		t.Error("保存路径读不到 ib_f_shortids：折叠后字段被丢了")
	}
}

// 表格里的「更多」浮层只能在自己展开时布局。
//
// 行内浮层原来用 ID 选择器直接给 .cl-more-list / .ib-more-list 设 display，
// 优先级高于 details 的折叠规则：收起时元素仍有尺寸，读屏和命中测试都当它存在，
// 展开后反而被行内其他格子压住。带 [open] 才布局，收起时统一交给全局折叠规则。
func TestMoreMenuOnlyLayoutsWhenOpen(t *testing.T) {
	css := stripCSSComments(string(indexHTML))
	if !strings.Contains(css, "details:not([open]) > *:not(summary){display:none}") {
		t.Error("全局折叠规则被删了：收起的 details 会继续占位")
	}
	for _, bad := range []string{"#cltbody .cl-more-list{", "#ibtbody .ib-more-list{"} {
		if strings.Contains(css, bad) {
			t.Errorf("发现未限定 [open] 的规则 %s：收起时仍会参与布局", bad)
		}
	}
	for _, want := range []string{
		"#cltbody details.cl-more[open] > .cl-more-list{",
		"#ibtbody details.ib-more[open] > .ib-more-list{",
	} {
		if !strings.Contains(css, want) {
			t.Errorf("缺少展开态规则 %s", want)
		}
	}
}

// 覆盖提示属于生成页默认面，不能跟着「规则集」列表一起折叠。
//
// 它把「勾了哪些规则集」翻译成「哪一类服务只剩内置兜底」，是勾选前就要看到的
// 判断信息。整张规则集卡折进 details 时，它被一起藏了；e2e 读不到可见文本才暴露。
func TestCoverageSummaryStaysOutsideFolds(t *testing.T) {
	html := string(indexHTML)
	i := strings.Index(html, `id="gen_cover"`)
	if i < 0 {
		t.Fatal("生成页缺少覆盖提示 #gen_cover")
	}
	start := strings.LastIndex(html[:i], `<div class="card"`)
	if start < 0 {
		t.Fatal("找不到覆盖提示所在的卡片")
	}
	before := html[start:i]
	if strings.Count(before, "<details") > strings.Count(before, "</details>") {
		t.Error("#gen_cover 被折进了 details：默认面看不到关键服务保障")
	}
	if strings.Index(html, `id="gen_cover"`) > strings.Index(html, `id="gen_sets"`) {
		t.Error("#gen_cover 掉到规则集列表后面：应先给判断，再展开调整")
	}
}

// 2FA 的两种方式不能同时铺开。
//
// 原来 TOTP 与邮箱两张表单并排常驻，两个 primary 按钮同屏：用户先要判断
// 「选哪种」，却先看到两套完整配置。默认面只铺一种，另一种用分段控件切换。
func TestAuth2FAMethodSwitchShowsOnePane(t *testing.T) {
	html := string(indexHTML)
	i := strings.Index(html, `id="fa_method"`)
	if i < 0 {
		t.Fatal("2FA 缺少方式切换 #fa_method")
	}
	cardStart := strings.LastIndex(html[:i], `<div class="card"`)
	if cardStart < 0 {
		t.Fatal("找不到 2FA 卡片")
	}
	cardEnd := strings.Index(html[i:], `id="set_card_diag"`)
	if cardEnd < 0 {
		t.Fatal("找不到 2FA 卡片的结束位置")
	}
	card := html[cardStart : i+cardEnd]
	if n := strings.Count(card, `data-act="faMethod"`); n != 2 {
		t.Errorf("方式切换应有 2 个按钮，实际 %d 个", n)
	}
	if !strings.Contains(card, `id="fa_pane_email" class="hide"`) {
		t.Error("邮箱表单默认未收起：两种方式又同时铺开了")
	}
	if strings.Contains(card, `id="fa_pane_totp" class="hide"`) {
		t.Error("TOTP 表单默认被收起：未开启时应先看到可执行的一种方式")
	}
	for _, id := range []string{"fa_pane_totp", "fa_pane_email"} {
		if !strings.Contains(card, `id="`+id+`"`) {
			t.Errorf("缺少方式面板 #%s", id)
		}
	}
	js, err := scriptAssets.ReadFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(js), `$("fa_pane_email").classList.toggle("hide", !email)`) {
		t.Error("app.js 没有把方式切换接到两个面板上")
	}
}

// 排障卡的长说明属于解释层，默认面只留「做什么」和两个动作。
// opkg 安装、脚本在哪跑这些内容必须进折叠组，不能继续占卡片正文。
func TestDiagInstructionsStayFolded(t *testing.T) {
	html := string(indexHTML)
	i := strings.Index(html, `id="set_card_diag"`)
	if i < 0 {
		t.Fatal("偏好页缺少排障卡 #set_card_diag")
	}
	// 锚点用 need-admin 块的收尾注释：管理员卡会随按稿排序移动，不能拿它当边界；
	// 三条空壳安全策略卡已删（无数据源，值恒为「—」），原来那句注释不再存在。
	end := strings.Index(html[i:], `<!-- /need-admin -->`)
	if end < 0 {
		t.Fatal("找不到排障卡结束位置")
	}
	card := html[i : i+end]
	act := strings.Index(card, `data-act="downloadCheckScript"`)
	fold := strings.Index(card, `<details class="hint-more"`)
	opkg := strings.Index(card, `opkg update`)
	closeFold := strings.Index(card[fold:], `</details>`)
	if act < 0 || fold < 0 || opkg < 0 {
		t.Fatalf("排障卡结构不完整：act=%d fold=%d opkg=%d", act, fold, opkg)
	}
	if fold < act {
		t.Error("说明折叠组跑到动作前面：默认面又被长文占满")
	}
	if closeFold < 0 || opkg > fold+closeFold {
		t.Error("opkg 安装说明不在折叠组内：默认面仍会看到依赖细节")
	}
	if strings.Contains(card[:fold], `OpenWrt`) {
		t.Error("OpenWrt 说明仍在折叠组之前")
	}
}
