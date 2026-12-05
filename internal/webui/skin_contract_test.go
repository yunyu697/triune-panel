package webui

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

// 皮肤契约：外观弹窗里有第三根轴「皮肤」，取值 base/hig/m3。
// 这四件事必须同时存在，少一件就会出现「按钮能点、样式没换」或
// 「刷新先闪一帧原版」这类只在真机上才看得见的问题：
//  1. index.html 有 #skinSeg 三枚按钮，且在亮暗之后、色彩方案之前；
//  2. index.html 的皮肤样式块由生成器写入（SKINS:BEGIN/END 标记在）；
//  3. app.js 有 triune_skin / setSkin（点了能切、切了记得住）；
//  4. boot.js 首帧就写 data-skin（不闪）。
func TestSkinAxisWiring(t *testing.T) {
	html, err := os.ReadFile("index.html")
	if err != nil {
		t.Fatal(err)
	}
	s := string(html)

	for _, frag := range []string{
		`id="skinSeg"`,
		`data-skin-id="base"`, `data-skin-id="hig"`, `data-skin-id="m3"`,
		`data-act="setSkin"`,
		"/* SKINS:BEGIN", "/* SKINS:END */",
		`html[data-skin="hig"]`, `html[data-skin="m3"]`,
	} {
		if !strings.Contains(s, frag) {
			t.Errorf("index.html 缺少皮肤契约片段 %q", frag)
		}
	}

	// 位置：皮肤行必须在亮暗分段之后、色彩方案之前，否则会打乱「由粗到细」
	// 的阅读顺序（先定明暗，再定骨架，再挑配色）。
	iMode := strings.Index(s, `id="modeSeg"`)
	iSkin := strings.Index(s, `id="skinSeg"`)
	iScheme := strings.Index(s, `<div class="tpop-sub">色彩方案`)
	if !(iMode > 0 && iSkin > iMode && iScheme > iSkin) {
		t.Errorf("外观弹窗顺序不对：modeSeg=%d skinSeg=%d 色彩方案=%d", iMode, iSkin, iScheme)
	}

	// 皮肤样式块里不能出现颜色字面量：色值只能来自主题令牌，
	// 这条在 design/v2 的验收脚本里也查，这里兜住「绕过生成器手改 index.html」。
	block := s[strings.Index(s, "/* SKINS:BEGIN"):strings.Index(s, "/* SKINS:END */")]
	if m := regexp.MustCompile(`#[0-9a-fA-F]{3,8}\b`).FindString(block); m != "" {
		t.Errorf("皮肤块出现颜色字面量 %q：皮肤只改形状与材质", m)
	}

	app, err := os.ReadFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	for _, frag := range []string{"triune_skin", "function setSkin", "paintSkin", `const SKINS = ["base", "hig", "m3", "ant"]`} {
		if !strings.Contains(string(app), frag) {
			t.Errorf("app.js 缺少皮肤入口 %q", frag)
		}
	}

	boot, err := os.ReadFile("boot.js")
	if err != nil {
		t.Fatal(err)
	}
	for _, frag := range []string{"BOOT_SKINS", `setAttribute("data-skin", skin)`} {
		if !strings.Contains(string(boot), frag) {
			t.Errorf("boot.js 缺少首帧皮肤写入 %q", frag)
		}
	}

	if _, err := os.Stat("../../deploy/build-skins.py"); err != nil {
		t.Errorf("缺少皮肤生成器 deploy/build-skins.py：index.html 的皮肤块将无法复现")
	}
}

// 皮肤的第二层契约：入口之外的两件事，属于「用户会立刻察觉、但测试不看就漏」的：
//  1. 弹窗外面的那一行摘要（#themeNow）必须把皮肤也算进去，
//     否则切到 Apple HIG 后头部仍写着「浅色 · 蔚蓝」，看着像没生效；
//  2. 用 ?skin= 打开过一次，这次选择要落到本机，关掉链接再开面板不该退回原版；
//     boot.js 也必须认这个参数，否则首帧先画原版再跳。
func TestSkinHeaderAndPersistence(t *testing.T) {
	app, err := os.ReadFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	a := string(app)
	for _, frag := range []string{
		"function themeLabel",
		"function paintThemeHead",
		`themeSkin === "base" ? base : base + " · "`, // 原版不挂尾巴
		`localStorage.setItem("triune_skin", sk)`,    // ?skin= 写回本机
	} {
		if !strings.Contains(a, frag) {
			t.Errorf("app.js 缺少皮肤摘要/记忆片段 %q", frag)
		}
	}
	// paintSkin 必须刷新头部，否则只有重开弹窗才更新。
	body := a[strings.Index(a, "function paintSkin"):strings.Index(a, "function setSkin")]
	if !strings.Contains(body, "paintThemeHead()") {
		t.Error("paintSkin 没有刷新 #themeNow：切皮肤后头部摘要会停在旧值")
	}

	boot, err := os.ReadFile("boot.js")
	if err != nil {
		t.Fatal(err)
	}
	b := string(boot)
	if !strings.Contains(b, `get("skin")`) {
		t.Error("boot.js 首帧没读 ?skin=：带参数的链接会先闪一帧原版")
	}
	// boot 只读不写：写回由 app.js 负责，两边都写容易出现「预览链接污染本机」。
	if strings.Contains(b, `setItem("triune_skin"`) {
		t.Error("boot.js 不该写 triune_skin，写回只放在 app.js")
	}
}

// TestSkinNumericSeparation DPP-1.0 v1.2.1 §7.1 原则二：
// 尺寸、内距、字号、圆角只能写在各自的皮肤块里；共用层只放结构与颜色。
// 二〇二五这一轮新增的四个控件（状态徽标 / 筛选计数 / 筛选 chip / toast 动作）
// 最初把数值写在共用层、只给 M3 补了一份，等于「共用层替 base 和 HIG 做了决定」。
// 这里把口径钉死，以后加组件必须三套同时进，否则这条测试直接红。
func TestSkinNumericSeparation(t *testing.T) {
	comps := []string{".badge", ".nav-item .badge", ".ib-q-n.on", ".cl-chip", ".toast-act"}
	for _, sk := range []string{"base", "hig", "m3", "ant"} {
		css, err := os.ReadFile("../../design/v2/skins/" + sk + ".css")
		if err != nil {
			t.Fatalf("读不到 %s 皮肤源文件：%v", sk, err)
		}
		for _, c := range comps {
			want := `html[data-skin="` + sk + `"] ` + c + `{`
			if !strings.Contains(string(css), want) {
				t.Errorf("%s.css 缺少 %s 的数值块（应写成 %s）", sk, c, want)
			}
		}
	}

	html, err := os.ReadFile("index.html")
	if err != nil {
		t.Fatal(err)
	}
	shared := string(html[:strings.Index(string(html), "/* SKINS:BEGIN")])
	numeric := []string{"height:", "padding:", "border-radius:", "font-size:"}
	for _, c := range comps {
		i := strings.Index(shared, "\n"+c+"{")
		if i < 0 {
			t.Errorf("共用层找不到 %s 的结构规则", c)
			continue
		}
		j := strings.Index(shared[i:], "}")
		rule := shared[i : i+j+1]
		for _, prop := range numeric {
			if strings.Contains(rule, prop) {
				t.Errorf("共用层的 %s 仍写着 %s：皮肤专属数值必须移进各自皮肤块\n%s", c, prop, rule)
			}
		}
	}
}
