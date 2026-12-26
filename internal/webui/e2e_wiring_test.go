package webui

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// TestE2ECIWhitelist 钉住「首屏回归真的在 CI 里跑」这条链路。
//
// .e2e/ 整目录默认被 .gitignore 忽略，靠逐条白名单把脚本放进来。这里最容易出现
// 一种**不报错的假绿**：新增/改名了脚本却没加白名单，CI 照旧绿，只是那份回归
// 从来没被执行过（Git 不会提示「有文件被忽略了」）。反过来，白名单加了却没写进
// workflow 也是一样。所以从两个方向各查一遍，并顺带钉住 bundled Chromium 与
// demo.html 同步检查——少了前者 CI 上根本没浏览器，少了后者测的是过期页面。
func TestE2ECIWhitelist(t *testing.T) {
	root := filepath.Join("..", "..")
	read := func(rel string) string {
		b, err := os.ReadFile(filepath.Join(root, rel))
		if err != nil {
			t.Fatalf("读不到 %s: %v", rel, err)
		}
		return string(b)
	}
	ci := read(filepath.Join(".github", "workflows", "ci.yml"))
	ignore := read(".gitignore")

	// 1) workflow 里必须有 first-paint job，且关键开关都在。
	for _, s := range []string{
		"  first-paint:",
		"playwright install --with-deps chromium",
		// 断言完整的 run 行：只搜测试名的话，注释里提一嘴也能蒙混过关。
		"run: go test ./internal/webui/ -run TestDemoHTMLMatchesIndex -count=1",
		"node .e2e/first-paint-server.js",
	} {
		if !strings.Contains(ci, s) {
			t.Errorf("ci.yml 缺少 %q：首屏回归不会按预期在 CI 里执行", s)
		}
	}
	// 发布核验的真实覆盖方式不是「ci.yml 里出现这个文件名」——发版要线上 Release，
	// CI 里跑不了；原先这条只是 shellcheck 的输入列表里提了它一次，靠字符串凑命中。
	// 真正的保证是：脚本在仓库里可执行，且离线回归 deploy/tests 有一条专门覆盖它。
	for _, rel := range []string{"deploy/verify-release.sh", "deploy/tests/verify-release-offline.sh"} {
		st, err := os.Stat(filepath.Join(root, rel))
		if err != nil {
			t.Errorf("%s 不存在：发布核验没有覆盖", rel)
			continue
		}
		if rel == "deploy/verify-release.sh" && st.Mode()&0111 == 0 {
			t.Errorf("%s 不可执行", rel)
		}
	}

	// 离线循环与真后端回归是两个独立 step，各自都要设 bundled；只留一个时
	// 另一个会去 launch 本机 Chrome，CI 上没有，报错还容易被误读成脚本问题。
	if n := strings.Count(ci, "E2E_CHANNEL: bundled"); n < 2 {
		t.Errorf("ci.yml 里 E2E_CHANNEL: bundled 只有 %d 处（两个浏览器 step 都要设）", n)
	}

	// 2) 白名单里的每个 js 必须真实存在，且被 workflow 点名。
	listed := regexp.MustCompile(`(?m)^!(\.e2e/[A-Za-z0-9_.-]+\.js)$`).FindAllStringSubmatch(ignore, -1)
	// 用 Errorf 不用 Fatalf：少了哪一条，下面的逐项检查还能把名字报出来。
	if len(listed) < 8 {
		t.Errorf(".gitignore 白名单的 js 只有 %d 条，是不是整条规则被删了？", len(listed))
	}
	for _, m := range listed {
		rel := m[1]
		if _, err := os.Stat(filepath.Join(root, rel)); err != nil {
			t.Errorf("白名单里的 %s 不存在: %v", rel, err)
		}
		name := strings.TrimSuffix(filepath.Base(rel), ".js")
		// browser.js 是公共依赖，由其它脚本 require，不会出现在 node 的循环里。
		if name != "browser" && !strings.Contains(ci, name) {
			t.Errorf("%s 在白名单里但 ci.yml 没点名：这份回归永远不会跑", rel)
		}
	}

	// 2.5) 订阅链路的配置校验必须真跑内核：既要去取内核，也要在取到之后声明
	//      「不许跳过」。只取不声明 = 取了也可能被静默 SKIP；只声明不取 = 必红。
	kernelFetch := strings.Index(ci, "deploy/fetch-test-kernels.sh .e2e/bin")
	if kernelFetch < 0 {
		t.Error("ci.yml 没有取测试内核（deploy/fetch-test-kernels.sh）：订阅链的配置校验只剩 SKIP")
	}
	requireLine := "TRINE_REQUIRE_KERNEL=1 E2E_TP_BIN=\"$PWD/.e2e/tp-first-paint\" node .e2e/sub-link.js"
	subLink := strings.Index(ci, requireLine)
	if subLink < 0 {
		t.Error("ci.yml 的 sub-link 一行没带 TRINE_REQUIRE_KERNEL=1：缺内核会退成 SKIP 而不报错")
	}
	if kernelFetch >= 0 && subLink >= 0 && kernelFetch > subLink {
		t.Error("取内核排在 sub-link 之后：取证那一步看到的还是空目录")
	}

	// 2.6) 稿侧预览是不入库的生成物（.gitignore 挡着 design/v2/panel.html），
	//      几何反证的 R5 要读它。CI 不先构建，那一步只会 ENOENT 崩，
	//      看起来像脚本坏了，实际是稿不在盘上——而 R5 从此永远抓不住东西。
	draftBuild := strings.Index(ci, "node design/v2/scripts/build-preview.mjs")
	mutate := strings.Index(ci, "node .e2e/geometry.js --mutate=all")
	if draftBuild < 0 {
		t.Error("ci.yml 没有构建稿侧预览（build-preview.mjs）：几何反证的 R5 会读不到稿")
	}
	if mutate < 0 {
		t.Error("ci.yml 没有几何反证这一步，五条规则没人证")
	}
	if draftBuild >= 0 && mutate >= 0 && draftBuild > mutate {
		t.Error("构建稿侧预览排在几何反证之后：反证那一步看到的还是没有稿")
	}

	// 2.7) 控件族反证要覆盖只写在 m3 上的注入（R9/R26/R33）：单跑 hig 那一档，
	//      这三条在汇总里只会显示「本次未验」，等于从没被证过。
	if !strings.Contains(ci, "node .e2e/controls-fit.js --self-test --vp=1440 --skin=m3") {
		t.Error("ci.yml 缺 m3 档的控件族自检：R9/R26/R33 的注入只写在 m3 上")
	}

	// 3) CI 里有两类离线循环：.e2e 的首屏脚本（逐项点名）与 deploy/tests 的
	//    发布链回归（glob 自动覆盖新增脚本）。分别校验，别让正则抓错对象。
	loops := regexp.MustCompile(`(?s)for s in ([^;]+); do`).FindAllStringSubmatch(ci, -1)
	e2eLoop := ""
	testsGlob := false
	for _, m := range loops {
		if strings.Contains(m[1], "deploy/tests/") {
			testsGlob = strings.Contains(m[1], "*.sh")
		} else {
			e2eLoop = m[1]
		}
	}
	if e2eLoop == "" {
		t.Fatal("ci.yml 里找不到 .e2e 的离线回归循环")
	}
	if !testsGlob {
		t.Error("ci.yml 缺少 deploy/tests/*.sh 的 glob 循环：新增发布链回归不会被跑到")
	}
	// 逐项点名的脚本必须真的在白名单里（否则 CI 直接 node: cannot find module，
	// 或者更糟：本地有、CI 里没有）。
	names := strings.Fields(strings.ReplaceAll(e2eLoop, "\\", " "))
	if len(names) < 6 {
		t.Fatalf("离线回归循环只剩 %d 个脚本: %v", len(names), names)
	}
	for _, n := range names {
		if !strings.Contains(ignore, "!.e2e/"+n+".js") {
			t.Errorf("ci.yml 要跑 .e2e/%s.js，但 .gitignore 没有白名单它", n)
		}
	}
	if !strings.Contains(ignore, "!.e2e/browser.js") {
		t.Error("browser.js 没白名单，所有脚本 require(\"./browser\") 在 CI 上都会失败")
	}
	// glob 那侧的假绿风险是「脚本被 .gitignore 吃掉，本地有、CI 里没有」。
	if strings.Contains(ignore, "deploy/tests") {
		t.Error(".gitignore 提到了 deploy/tests：确认离线回归脚本没有被忽略")
	}
	entries, err := os.ReadDir(filepath.Join(root, "deploy", "tests"))
	if err != nil {
		t.Fatalf("读不到 deploy/tests: %v", err)
	}
	if len(entries) < 4 {
		t.Errorf("deploy/tests 只剩 %d 个文件，发布链离线回归是不是被删了？", len(entries))
	}

	// 4) 依赖清单也必须入库，否则 npm ci --prefix .e2e 在 CI 上没东西可装。
	for _, rel := range []string{".e2e/browser.js", ".e2e/package.json", ".e2e/package-lock.json"} {
		if !strings.Contains(ignore, "!"+rel) {
			t.Errorf(".gitignore 没有白名单 %s", rel)
		}
	}
}
