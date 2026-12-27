package api

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
)

// ==================== 产物目标版本 → 字段分支的兼容表 ====================
//
// 一张表管两件事：
//   1. 生成器按目标版本写哪个字段（sing-box 走 sbversion.go 的 capsFor）；
//   2. 产物里出现了目标版本不接受的字段时，导出/预检**当场拦成红档**，
//      并点名「该改哪个字段」。以前这些限制只写在 docs/known-limits.md 里，
//      用户的体验是：面板生成成功 → 客户端起不来 → 回面板翻文档。
//
// 表里每一条 Reading 都是「真起一次内核、看它接不接受」的读数，不是推断：
// 被测二进制与内核原话都写在里面（复测方式见 docs/known-limits.md）。
// 1.16 至今没有正式版，所以「1.16 移除」这一档只能按 1.15 实测的 legacy 门禁
// 处理，表里不写 1.16 的假读数。

// fieldRule 一条字段门限。
type fieldRule struct {
	Core  string // singbox | mihomo
	Field string // 字段在产物里的位置（给人看）
	// Has 判断产物里是否真的用了这个字段。产物是文本，这里不做完整解析：
	// 判错方向的代价不对称——多报一条冲突会拦掉一份本来能用的配置，
	// 所以只认「确实出现」的证据（JSON 键 / YAML 行）。
	Has     func(content string) bool
	Since   sbVersion // 起始版本；零值表示自始就有
	Until   sbVersion // 第一个不再接受的版本；零值表示还没终止
	Fix     string    // 命中时该改哪个字段、怎么改
	Reading string    // 实测读数（二进制 + 结论 + 原话）
}

// defaultMihomoVersion 用户没指定时的默认值：mrs 规则集要求 1.18+。
var defaultMihomoVersion = sbVersion{Major: 1, Minor: 18}

// minMihomoVersion 低于这个版本不再生成：mihomo 1.17 及以前没有 mrs 规则集
// 格式（实测 unsupported format type: mrs），而这套产物全部用 mrs。
var minMihomoVersion = sbVersion{Major: 1, Minor: 17}

// parseMihomoVersion 解析 mihomo 版本：1.18 / v1.18.10 / 1.19.33。
//
// mihomo 的 `version` 子命令输出的是启动日志（不是一行版本串），所以这里
// 只吃「像版本号」的输入；拿到日志文本要报错而不是猜——把日志当版本号，
// 后面所有字段判断都会静默走错分支。
func parseMihomoVersion(s string) (sbVersion, error) {
	s = strings.TrimSpace(s)
	s = strings.TrimPrefix(strings.TrimPrefix(s, "v"), "V")
	if s == "" {
		return defaultMihomoVersion, nil
	}
	if i := strings.IndexAny(s, "-+"); i >= 0 {
		s = s[:i]
	}
	parts := strings.Split(s, ".")
	if len(parts) < 2 || len(parts) > 3 {
		return sbVersion{}, fmt.Errorf("mihomo 版本应形如 1.18 或 1.18.10，收到 %q", s)
	}
	nums := make([]int, 0, 3)
	for _, p := range parts {
		if p == "" {
			return sbVersion{}, fmt.Errorf("mihomo 版本 %q 无法解析", s)
		}
		n := 0
		for _, r := range p {
			if r < '0' || r > '9' {
				return sbVersion{}, fmt.Errorf("mihomo 版本 %q 无法解析（只接受数字段，日志文本请勿当版本号传入）", s)
			}
			n = n*10 + int(r-'0')
		}
		nums = append(nums, n)
	}
	v := sbVersion{Major: nums[0], Minor: nums[1]}
	if len(nums) == 3 {
		v.Patch = nums[2]
	}
	return v, nil
}

// mihomoVersionNote mihomo 版本状态说明。
func mihomoVersionNote(v sbVersion) string {
	if !v.atLeast(1, 18) {
		return "1.17 及以前不支持 mrs 规则集（实测 unsupported format type: mrs）：产物里的规则集会全部加载失败。请用 1.18+。"
	}
	return ""
}

// jsonHasKey 产物（JSON 文本）里是否出现了某个键。
func jsonHasKey(content, key string) bool {
	var v any
	if err := json.Unmarshal([]byte(content), &v); err != nil {
		// 解析失败时退回保守的文本判断：宁可只认明确的键名，也不误伤。
		return strings.Contains(content, `"`+key+`"`)
	}
	var walk func(any) bool
	walk = func(x any) bool {
		switch t := x.(type) {
		case map[string]any:
			if _, ok := t[key]; ok {
				return true
			}
			for _, vv := range t {
				if walk(vv) {
					return true
				}
			}
		case []any:
			for _, vv := range t {
				if walk(vv) {
					return true
				}
			}
		}
		return false
	}
	return walk(v)
}

// coreFieldRules 兼容表本体。新增一条 = 一次真内核实测 + 一行 Fix。
var coreFieldRules = []fieldRule{
	{
		Core:  "singbox",
		Field: "route.rule_set[].download_detour",
		Has:   func(c string) bool { return jsonHasKey(c, "download_detour") },
		Until: sbVersion{Major: 1, Minor: 15},
		Fix: "把规则集下载改走 http_client：顶层加 http_clients: [{tag: ruleset-direct, detour: direct}]，" +
			"每个 rule_set 里把 download_detour: direct 换成 http_client: ruleset-direct。http_client 是 1.14 起的字段，" +
			"1.15 起也是唯一能用的写法。",
		Reading: "真起内核实测：1.13.9 接受；1.14.4 接受（打 deprecation 日志）；" +
			"1.15.0-beta.6 拒绝——FATAL legacy `download_detour` remote rule-set option is deprecated in sing-box 1.14.0 and will be removed in sing-box 1.16.0" +
			"（要它继续跑必须设 ENABLE_DEPRECATED_LEGACY_RULE_SET_DOWNLOAD_DETOUR=true）。1.16 无正式版，未测得。",
	},
	{
		Core:  "singbox",
		Field: "http_clients / route.rule_set[].http_client",
		Has:   func(c string) bool { return jsonHasKey(c, "http_clients") || jsonHasKey(c, "http_client") },
		Since: sbVersion{Major: 1, Minor: 14},
		Fix: "目标版本低于 1.14 时没有 http_client：把 rule_set 里的 http_client: <tag> 换回 download_detour: direct" +
			"（1.13 及以前唯一可用的写法），并删掉顶层的 http_clients。",
		Reading: "真起内核实测：1.13.9 拒绝——FATAL decode config: http_clients: json: unknown field \"http_clients\"；" +
			"1.14.4 接受；1.15.0-beta.6 接受。",
	},
	{
		Core:  "mihomo",
		Field: "rule-providers.<name>.format: mrs",
		Has:   func(c string) bool { return strings.Contains(c, "format: mrs") },
		Since: sbVersion{Major: 1, Minor: 18},
		Fix: "两条出口：①把 mihomo 升到 1.18 或更高（推荐，mrs 是二进制格式，加载快、体积小）；" +
			"②留在 1.17 及以前的话，把 rule-providers.<name>.format 改成 yaml，并把 url 换成同一规则集的 yaml 源" +
			"（MetaCubeX/meta-rules-dat 的 geo/<dir>/<name>.yaml）。面板不做②的自动降级：那要换掉整批 url，悄悄换源比报错更难查。",
		Reading: "真起内核实测：mihomo 1.17.0 拒绝——ERRO unsupported format type: mrs（-t 配置测试与真起进程两条判据同时红）；" +
			"1.18.10 接受（配置通过 -t，进程活着；只有假源下载报 magic number 错，那是源的问题不是格式）。 1.19.33 同样接受：-t 拒绝为 0、真起 3 秒存活且日志无 level=fatal（T47，v3.8.2）。",
	},
}

// versionConflict 一条「目标版本用不了这个字段」的结论，直接给前端渲染。
type versionConflict struct {
	Field string `json:"field"`
	// Target 目标版本，Need 该字段的可用区间，两句都是给人看的。
	Target  string `json:"target"`
	Need    string `json:"need"`
	Fix     string `json:"fix"`
	Reading string `json:"reading"`
}

// checkProductVersion 查产物内容与目标版本是否兼容。
//
// 传进来的 target 应当是**真正要去跑这份产物的内核版本**：导出时是用户选的
// 目标版本，预检时是本机那枚二进制实测出来的版本。两者都可能对不上产物。
func checkProductVersion(core string, target sbVersion, content string) []versionConflict {
	var out []versionConflict
	for _, r := range coreFieldRules {
		if r.Core != core || !r.Has(content) {
			continue
		}
		if !r.Until.isZero() && !target.before(r.Until) {
			out = append(out, versionConflict{
				Field:   r.Field,
				Target:  target.String(),
				Need:    fmt.Sprintf("%s 之前（%s 起该字段不再被接受）", r.Until.String(), r.Until.String()),
				Fix:     r.Fix,
				Reading: r.Reading,
			})
			continue
		}
		if !r.Since.isZero() && target.before(r.Since) {
			out = append(out, versionConflict{
				Field:   r.Field,
				Target:  target.String(),
				Need:    fmt.Sprintf("%s 及以后", r.Since.String()),
				Fix:     r.Fix,
				Reading: r.Reading,
			})
		}
	}
	return out
}

// versionConflictError 把冲突列表拼成一句能直接显示的错误。
func versionConflictError(core string, probs []versionConflict) string {
	var b strings.Builder
	fmt.Fprintf(&b, "这份配置不能给 %s %s 用（%d 处字段不兼容）：", coreLabel(core), probs[0].Target, len(probs))
	for i, p := range probs {
		if i > 0 {
			b.WriteString("；")
		}
		fmt.Fprintf(&b, "%s 需要 %s", p.Field, p.Need)
	}
	b.WriteString("。" + probs[0].Fix)
	return b.String()
}

// kernelVersionRe 从内核的版本行里抓主次版本。
//
// 两个内核的版本行格式完全不同：
//
//	sing-box version 1.15.0-beta.6
//	Mihomo Meta v1.18.10 darwin arm64 with go1.23.2 ...
//
// 所以要抓「第一个像版本号的片段」，而不是按位置切。
var kernelVersionRe = regexp.MustCompile(`(\d+)\.(\d+)(?:\.(\d+))?`)

// kernelVersion 解析内核版本行。取不到就返回 false（不做任何猜测）。
func kernelVersion(line string) (sbVersion, bool) {
	m := kernelVersionRe.FindStringSubmatch(line)
	if m == nil {
		return sbVersion{}, false
	}
	atoi := func(s string) int {
		n := 0
		for _, r := range s {
			n = n*10 + int(r-'0')
		}
		return n
	}
	v := sbVersion{Major: atoi(m[1]), Minor: atoi(m[2])}
	if m[3] != "" {
		v.Patch = atoi(m[3])
	}
	return v, true
}
