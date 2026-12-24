package webui

import (
	"fmt"
	"math"
	"os"
	"regexp"
	"sort"
	"strings"
	"testing"
)

// 主题契约：配色表 × 亮暗两套（当前 8 套 16 个组合），必须由生成器展开**同一组**四层令牌。
// 手写 CSS 时最容易漏的就是「某个方案少覆盖几个中性色键、语义色与阴影只挂在
// mode 层」——换配色于是只改了几个按钮。这里从 index.html 的真实内容解析，
// 而不是去读生成器，保证测的是浏览器实际会拿到的那份样式。
func themeBlock(t *testing.T) string {
	t.Helper()
	b, err := os.ReadFile("index.html")
	if err != nil {
		t.Fatal(err)
	}
	s := string(b)
	i := strings.Index(s, "/* THEME:BEGIN")
	j := strings.Index(s, "/* THEME:END */")
	if i < 0 || j < 0 || j <= i {
		t.Fatal("index.html 找不到 THEME:BEGIN / THEME:END 标记，主题令牌块被删了")
	}
	return s[i:j]
}

var comboRe = regexp.MustCompile(`\[data-mode="(\w+)"\]\[data-scheme="(\w+)"\]\{([^}]*)\}`)
var declRe = regexp.MustCompile(`(--[\w-]+):([^;]+);`)

func parseCombos(t *testing.T) map[string]map[string]string {
	t.Helper()
	out := map[string]map[string]string{}
	for _, m := range comboRe.FindAllStringSubmatch(themeBlock(t), -1) {
		key := m[1] + "/" + m[2]
		if _, dup := out[key]; dup {
			t.Fatalf("组合 %s 定义了两次", key)
		}
		vars := map[string]string{}
		for _, d := range declRe.FindAllStringSubmatch(m[3], -1) {
			vars[d[1]] = d[2]
		}
		out[key] = vars
	}
	return out
}

func TestThemeHasAllSchemeCombos(t *testing.T) {
	combos := parseCombos(t)
	gen, err := os.ReadFile("../../deploy/build-theme.py")
	if err != nil {
		t.Fatal(err)
	}
	// 方案清单必须与生成器、app.js、boot.js 四处同步。新增配色忘了同步首屏
	// 白名单时，深色用户刷新会先画一帧没有样式的一页。
	ids := regexp.MustCompile(`dict\(id="([a-z]+)"`).FindAllStringSubmatch(string(gen), -1)
	want := make([]string, 0, len(ids))
	for _, m := range ids {
		want = append(want, m[1])
	}
	// 套数不再钉死成常量：加一套配色只需改配色表与应用清单，这里只守住
	// 「生成器里的每套都必须有亮暗两套组合」这条不变量。
	if len(want) < 2 {
		t.Fatalf("生成器里的配色数不对：%d 套", len(want))
	}
	for _, mode := range []string{"light", "dark"} {
		for _, id := range want {
			if _, ok := combos[mode+"/"+id]; !ok {
				t.Errorf("缺少组合 %s/%s", mode, id)
			}
		}
	}
	if len(combos) != len(want)*2 {
		t.Errorf("组合数应为 %d，实际 %d", len(want)*2, len(combos))
	}
	for _, f := range []string{"app.js", "boot.js"} {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for _, id := range want {
			if !strings.Contains(string(b), `"`+id+`"`) {
				t.Errorf("%s 缺少配色 %q：首屏白名单或主题弹窗会与 CSS 脱节", f, id)
			}
		}
	}
}

func TestThemeTokenSetsIdentical(t *testing.T) {
	combos := parseCombos(t)
	var base map[string]bool
	var baseKey string
	for k, vars := range combos {
		set := map[string]bool{}
		for name := range vars {
			set[name] = true
		}
		if base == nil {
			base, baseKey = set, k
			continue
		}
		for name := range base {
			if !set[name] {
				t.Errorf("组合 %s 缺少令牌 %s（基准 %s）", k, name, baseKey)
			}
		}
		for name := range set {
			if !base[name] {
				t.Errorf("组合 %s 多出令牌 %s（基准 %s）", k, name, baseKey)
			}
		}
	}
	// 四层里每层至少要有代表键，防止「集合一致但大家都很空」。
	need := []string{
		"--bg", "--side", "--card", "--text", "--muted", "--line", "--hover",
		"--acc", "--acc2", "--acc-btn", "--acc2-btn", "--acc-soft", "--acc-text", "--on-acc",
		"--ok", "--ok-soft", "--err", "--err-soft", "--warn", "--warn-soft",
		"--chart-up", "--chart-down", "--chart-3", "--chart-4", "--chart-5", "--grid",
		"--shadow-sm", "--shadow", "--shadow-lg", "--elev-0", "--elev-1", "--elev-2",
		"--glass", "--glass-edge", "--glass-hi", "--float-shadow", "--mask", "--glow", "--tint", "--focus", "--code-bg", "--zebra",
	}
	sort.Strings(need)
	for _, n := range need {
		if !base[n] {
			t.Errorf("四层令牌契约缺少 %s", n)
		}
	}
}

func hexRGB(s string) (r, g, b float64, ok bool) {
	s = strings.TrimSpace(s)
	if len(s) != 7 || s[0] != '#' {
		return 0, 0, 0, false
	}
	var v [3]int
	for i := 0; i < 3; i++ {
		if _, err := fmt.Sscanf(s[1+i*2:3+i*2], "%02x", &v[i]); err != nil {
			return 0, 0, 0, false
		}
	}
	return float64(v[0]), float64(v[1]), float64(v[2]), true
}

func lum(s string) (float64, bool) {
	r, g, b, ok := hexRGB(s)
	if !ok {
		return 0, false
	}
	f := func(c float64) float64 {
		c /= 255
		if c <= 0.03928 {
			return c / 12.92
		}
		return math.Pow((c+0.055)/1.055, 2.4)
	}
	return 0.2126*f(r) + 0.7152*f(g) + 0.0722*f(b), true
}

func contrast(a, b string) (float64, bool) {
	la, ok1 := lum(a)
	lb, ok2 := lum(b)
	if !ok1 || !ok2 {
		return 0, false
	}
	if la < lb {
		la, lb = lb, la
	}
	return (la + 0.05) / (lb + 0.05), true
}

// 正文与卡片、主按钮的文字都要过 WCAG AA 4.5:1。老实现里有个别方案的
// --text 覆盖不全，深色下会落回浅色文字——肉眼可见的一处「主题没换干净」。
func TestThemeContrastWCAG(t *testing.T) {
	for k, vars := range parseCombos(t) {
		for _, pair := range [][2]string{
			{"--text", "--bg"}, {"--text", "--card"},
			{"--text", "--side"},
			// 实心品牌面用专用加深色 --acc-btn：主色本身还要兼顾图表与边框，
			// 不能只为了按钮上的白字压暗。
			{"--on-acc", "--acc-btn"}, {"--on-acc", "--acc2-btn"},
			{"--muted", "--bg"}, {"--muted", "--card"}, {"--muted", "--side"},
			// 小字真正坐着的不止上面三块面：卡片里还有悬停底、斑马纹、代码块，
			// 常驻外壳是半透明玻璃，登录页特性行铺的是品牌浅底。以前只校正三块
			// 面，这些位置的实际渲染值掉到 4.0～4.4，也就是「换主题后小字发灰」。
			{"--muted", "--hover"}, {"--muted", "--zebra"}, {"--muted", "--code-bg"},
			{"--muted", "--acc-soft"},
			// 选中态与链接用的是 --acc-text，压在品牌浅底上。
			{"--acc-text", "--acc-soft"}, {"--acc-text", "--card"},
			// 语义色既做状态点也做文字，浅底上同样要达标。
			{"--ok", "--ok-soft"}, {"--ok", "--card"},
			{"--err", "--err-soft"}, {"--err", "--card"},
			{"--warn", "--warn-soft"}, {"--warn", "--card"},
		} {
			fg, bg := vars[pair[0]], vars[pair[1]]
			c, ok := contrast(fg, bg)
			if !ok {
				t.Errorf("%s %s/%s 不是纯色值：%q / %q", k, pair[0], pair[1], fg, bg)
				continue
			}
			// muted 是小号辅助文字，同样按正文标准要求。
			if c < 4.5 {
				t.Errorf("%s %s on %s 对比度 %.2f 低于 4.5:1（%s / %s）",
					k, pair[0], pair[1], c, fg, bg)
			}
		}
	}
}

// 玻璃面板与高光那一层不是令牌，没法在上面两两比对，只能按生成器的合成
// 口径算一次：小字要在一块「比背景更亮」的面上也达标，否则暗色侧栏里的
// 未选中导航会掉到 4:1 以下（实测 3.96）。
//
// 底色取 --bg 而不是 --side：磨砂分支里 .side 铺的是 --glass（半透明白），
// 它后面就是 body 的 --bg，--side 那一层在 @supports 里已经被覆盖掉了。
func TestMutedSurvivesGlassPanels(t *testing.T) {
	for k, vars := range parseCombos(t) {
		dark := strings.HasPrefix(k, "dark/")
		r, g, bl, ok := hexRGB(vars["--bg"])
		if !ok {
			t.Fatalf("%s 的 --bg 不是纯色：%q", k, vars["--bg"])
		}
		bg := [3]float64{r, g, bl}
		// 侧栏自己铺 --glass，顶上一段还有 --glass-hi 高光；两层都按最亮处取。
		glass := blend(bg, [3]float64{255, 255, 255}, 0.10)
		if !dark {
			glass = blend(bg, [3]float64{255, 255, 255}, 0.82)
		}
		hi := blend(glass, [3]float64{255, 255, 255}, 0.11)
		if !dark {
			hi = blend(glass, [3]float64{255, 255, 255}, 0.85)
		}
		for _, surface := range [][3]float64{glass, hi} {
			hex := fmt.Sprintf("#%02x%02x%02x",
				int(surface[0]+.5), int(surface[1]+.5), int(surface[2]+.5))
			c, ok := contrast(vars["--muted"], hex)
			if !ok {
				t.Fatalf("%s 合成面色 %s 解析失败", k, hex)
			}
			if c < 4.5 {
				t.Errorf("%s --muted 在玻璃面 %s 上只有 %.2f:1（--muted=%s）",
					k, hex, c, vars["--muted"])
			}
		}
	}
}

// blend 与生成器的 mix() 同一口径：把 white 按 t 混进 c，得到不透明色。
func blend(c [3]float64, white [3]float64, t float64) [3]float64 {
	out := [3]float64{}
	for i := 0; i < 3; i++ {
		out[i] = c[i]*(1-t) + white[i]*t
	}
	return out
}

// 令牌对了不等于用对了：这一版的两处「换主题后看不清」都不是配色表的问题，
// 而是 CSS 用错了令牌。
//
//	· 实心品牌面写死 color:#fff —— 暗色方案的 --on-acc 是深色，白字压浅色
//	  渐变只剩 1.7:1；
//	· .todo-row 是 <button>，没写 color 就被 UA 样式表钉成 buttontext（黑），
//	  暗色主题下待办标题成了黑字压深底。
//
// 这两条只有浏览器量得到，令牌测试全绿也照样出事，所以在这里用静态断言兜住。
func TestBrandFillsUseOnAccInk(t *testing.T) {
	b, err := os.ReadFile("index.html")
	if err != nil {
		t.Fatal(err)
	}
	s := string(b)
	for _, bad := range []string{"color:#fff;", "color:#ffffff;", "color: #fff;", "color:#fff}"} {
		if strings.Contains(s, bad) {
			t.Errorf("index.html 里还有写死的白字 %q：品牌实心面必须用 var(--on-acc)"+
				"（暗色 --on-acc 是深色，写死白字会掉到 1.7:1）", bad)
		}
	}
	rule := regexp.MustCompile(`(?s)\.todo-row\{[^}]*\}`).FindString(s)
	if rule == "" {
		t.Fatal("找不到 .todo-row 规则")
	}
	if !strings.Contains(rule, "color:var(--text)") {
		t.Error(".todo-row 必须显式写 color:var(--text)：<button> 不继承 body 的 color，" +
			"UA 的 buttontext 是黑色，暗色主题下待办标题会变成黑字压深底")
	}
}

// --acc-btn / --acc2-btn 是按 --on-acc 反推出来的实心面色（见 build-theme.py 的
// button_color）：反白文字坐在上面必须达标。--acc 不是这个角色——它还要给描边、
// 图表、浅底当色源，不能为了文字压暗。所以「带文字的实心面」只能用 *-btn。
func TestOnAccMeetsContrastOnButtonFills(t *testing.T) {
	combos := parseCombos(t)
	keys := make([]string, 0, len(combos))
	for k := range combos {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		v := combos[k]
		for _, bg := range []string{"--acc-btn", "--acc2-btn"} {
			c, ok := contrast(v["--on-acc"], v[bg])
			if !ok {
				t.Errorf("%s: 解析不了 %s=%q", k, bg, v[bg])
				continue
			}
			if c < 4.5 {
				t.Errorf("%s: --on-acc %s 压在 %s %s 上只有 %.2f:1", k, v["--on-acc"], bg, v[bg], c)
			}
		}
	}
}

// 皮肤不许把带 --on-acc 文字的实心面画在 --acc 上。这两套色分工不同（安全色 vs
// 品牌色），混用只在浅色强调色的配色下暴露：蔚蓝是 3.68 已经压线，暖阳 2.68、
// 森野 3.30 才明显。默认配色恰好"勉强能看"，于是这类问题能活过好几轮对账。
func TestNoOnAccTextOnRawAccFill(t *testing.T) {
	files := []string{"index.html", "../../design/v2/skins/hig.css", "../../design/v2/skins/m3.css"}
	blockRe := regexp.MustCompile(`(?s)\{[^}]*\}`)
	rawAccFill := regexp.MustCompile(`background:var\(--acc\);`)
	for _, f := range files {
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for _, block := range blockRe.FindAllString(string(b), -1) {
			if strings.Contains(block, "color:var(--on-acc)") && rawAccFill.MatchString(block) {
				t.Errorf("%s: 带 --on-acc 文字的实心面用了 --acc 当底色，应改用 --acc-btn —— %s",
					f, strings.Join(strings.Fields(block), " "))
			}
		}
	}
}

// 配色必须真的改变整套表面与语义层，而不是大家一起指向同一组值。
func TestThemeSchemesAreDistinct(t *testing.T) {
	combos := parseCombos(t)
	seen := map[string]string{}
	for k, vars := range combos {
		sig := strings.Join([]string{
			vars["--bg"], vars["--side"], vars["--card"], vars["--text"],
			vars["--ok-soft"], vars["--err-soft"], vars["--chart-down"],
			vars["--shadow"], vars["--elev-2"], vars["--code-bg"],
		}, "|")
		if prev, ok := seen[sig]; ok {
			t.Errorf("%s 与 %s 的四层令牌完全相同，配色方案只是换了名字", k, prev)
		}
		seen[sig] = k
	}
}

func TestThemeDensityAndRadiusAxes(t *testing.T) {
	blk := themeBlock(t)
	// 轴本身（档位选择器 + 乘数）在主题块；由乘数展开的语义量（--dens-pad/--r-xl）
	// 与皮肤的形状刻度一起放在主题块之后的 SHAPE 段，所以整页一起找。
	html, err := os.ReadFile("index.html")
	if err != nil {
		t.Fatal(err)
	}
	for _, frag := range []string{
		`html[data-density="compact"]`, `html[data-density="comfortable"]`,
		`html[data-radius="sharp"]`, `html[data-radius="soft"]`,
		"--dens-f", "--shape-f",
	} {
		if !strings.Contains(blk, frag) {
			t.Errorf("主题块缺少密度或圆角轴 %q", frag)
		}
	}
	for _, frag := range []string{"--dens-pad", "--r-xl", "--shape-card", "--shape-nav"} {
		if !strings.Contains(string(html), frag) {
			t.Errorf("index.html 缺少由轴展开的语义量 %q", frag)
		}
	}
	// 皮肤源文件不在 webui 目录内，禁止用 calc(var(--r…) + N) 这条由
	// design/v2/scripts/verify-shape.mjs 静态扫描把关。
	app, err := os.ReadFile("app.js")
	if err != nil {
		t.Fatal(err)
	}
	for _, frag := range []string{"triune_density", "triune_radius", "setDensity", "setRadius"} {
		if !strings.Contains(string(app), frag) {
			t.Errorf("app.js 缺少 %q：密度或圆角档位没有落地入口", frag)
		}
	}
}
