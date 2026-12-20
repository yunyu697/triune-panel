package api

// 「分流回归」：把已知会坏的域名拿去跑一遍**当前产物**，回答一个问题——
// 我改完配置，那几次踩过的坑还在不在原位。
//
// 为什么不做成一张静态清单：清单会漂。样本直接从 systemClasses 派生，加一条
// 系统规则自动进回归；拦截豁免与规则集两条另写，因为它们不在系统类里。
//
// 判据分两种，因为面板手里的信息就两种：
//
//	rule     域名规则能直接判——ExplainRoute 求解，期望与实际比。
//	ruleset  靠规则集判——集合内容在内核那边（远程 mrs），面板不读，所以只验
//	         「产物引用了这个集合、方向对、并且在兜底之前」。少验一层要说清楚，
//	         不能拿「规则在」冒充「域名走对了」。
//
// 兜底之后等于没插：这条判据来自 v2 那次事故——豁免规则插在规则集后面，规则
// 列表看着齐全，REJECT 先命中就 RST 了。只看「规则存在没有」的检查发现不了。

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"time"

	"triune/internal/model"
)

type regressItem struct {
	Class  string `json:"class"`
	Domain string `json:"domain"`
	Want   string `json:"want"`             // DIRECT / PROXY / REJECT
	Actual string `json:"actual,omitempty"` // 当前产物判出来的走向
	Rule   string `json:"rule,omitempty"`   // 命中/依据的那条规则
	Index  int    `json:"index,omitempty"`  // 产物里的第几条（1 起）
	Basis  string `json:"basis,omitempty"`  // rule | ruleset
	Set    string `json:"set,omitempty"`    // 依赖的规则集标签
	Status string `json:"status"`           // pass | warn | fail | skip
	Hint   string `json:"hint,omitempty"`   // 坏了会怎样；skip 时是不适用的原因
	Why    string `json:"why,omitempty"`    // 这条为什么进回归（一句话，来自故障单）
}

type regressView struct {
	Core      string        `json:"core"`
	Total     int           `json:"total"`
	Pass      int           `json:"pass"`
	Warn      int           `json:"warn"`
	Fail      int           `json:"fail"`
	Skip      int           `json:"skip"`
	Items     []regressItem `json:"items"`
	FetchedAt string        `json:"fetched_at"`
	Source    string        `json:"source,omitempty"`   // 验的是哪份产物（导出文件名）
	Warnings  []string      `json:"warnings,omitempty"` // 导出时的警告，原样带过来
	Notes     []string      `json:"notes"`
	// 渲染失败时不为空：这一页是排障用的，给原因比给 500 有用。
	RenderError string `json:"render_error,omitempty"`
}

// regressCase 一条样本。Why 只写「为什么它会进回归」，Hint 写「坏了会怎样」。
type regressCase struct {
	Class  string
	Domain string
	Want   string
	Set    string // 非空表示靠规则集判
	// NeedReject 表示「只有产物里存在拒绝类规则时，这条才有意义」。
	// 拦截豁免就是这一类：没开广告拦截时，豁免规则本来就不该出现在产物里，
	// 这时候判红是冤枉——它不适用。
	NeedReject bool
	Why        string
	Hint       string
}

// regressCases 是回归样本表。顺序即展示顺序：系统类在前，人工补的在后。
func regressCases() []regressCase {
	out := make([]regressCase, 0, 16)
	// 系统规则类：每类取第一条探针（Probes[0]），期望由 Expect 派生。
	// ntp 是「按端口直连」，没有域名可判，不进回归。
	for _, c := range systemClasses {
		if c.Expect == "port" || len(c.Probes) == 0 {
			continue
		}
		want := "DIRECT"
		if c.Expect == "proxy" {
			want = "PROXY"
		}
		out = append(out, regressCase{
			Class: c.Name, Domain: c.Probes[0], Want: want,
			Why:  "系统规则类「" + c.Name + "」的代表域名",
			Hint: c.Hint,
		})
	}
	// 拦截豁免：这两条不在系统类里，但它们错了会当场坏——红果那次就是它们。
	out = append(out,
		regressCase{
			Class: "拦截豁免", Domain: "log5-applog.fqnovel.com", Want: "DIRECT", NeedReject: true,
			Why:  "红果首屏卡死：广告集把应用日志也收了",
			Hint: "被广告规则 RST 后，埋点 SDK 冷启动等首屏事件等到超时",
		},
		regressCase{
			Class: "拦截豁免", Domain: "log.zijieapi.com", Want: "DIRECT", NeedReject: true,
			Why:  "同上次：同域下广告集里也有它",
			Hint: "日志上报被拒后反复重试，应用启动变慢",
		},
	)
	// 规则集类：面板不读集合内容，只验引用与顺序。
	out = append(out,
		regressCase{
			Class: "米哈游国服", Domain: "mihoyo.com", Want: "DIRECT", Set: "geosite-mihoyo-cn",
			Why:  "国服走代理：延迟高、登录失败",
			Hint: "国服域名绕出去一圈回来，登录与对局都受影响",
		},
		regressCase{
			Class: "米哈游国际服", Domain: "genshinimpact.com", Want: "PROXY", Set: "geosite-hoyoverse",
			Why:  "国际服直连：连不上",
			Hint: "国际服域名走直连，握手阶段就失败",
		},
	)
	return out
}

// POST /api/route/regress
//
// 请求体与 POST /api/export/config 完全相同——这是有意的：回归验的必须是
// **用户真要下载的那份配置**，不是另一份长得像的。
//
// 上一版我把这件事接到了「出站与路由」页、拿 core.Render 的产物去跑，结论是
// 16 条全红。那不是 bug，是我认错了对象：面板下发给自己内核的配置里本来就不写
// 这些系统直连规则（它的默认出口就是直连），systemDirectRules 只服务**导出的
// 客户端配置**。在错的产物上跑对的判据，只会得到一整屏假警报。
//
// 所以这里直接把请求交给导出那条路（内部调同一个 handler），拿回刚生成的正文
// 再解析——校验、警告、规则集归一、版本分支全部与用户点「生成」一致，
// 不会出现「界面说通过、下载下来的却是另一份」。
func (a *Server) handleRouteRegress(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(io.LimitReader(r.Body, 8<<20))
	if err != nil {
		fail(w, 400, "读不到请求体："+err.Error())
		return
	}
	var req struct {
		Core string `json:"core"`
	}
	_ = json.Unmarshal(body, &req)
	name := req.Core
	if name == "" {
		fail(w, 400, "缺 core：回归要按哪个内核的产物验")
		return
	}

	// 内部走一遍导出：与 POST /api/export/config 同一份逻辑。
	rec := httptest.NewRecorder()
	inner := httptest.NewRequest(http.MethodPost, "/api/export/config", bytes.NewReader(body))
	inner.Header.Set("Content-Type", "application/json")
	inner.Host = r.Host
	a.handleExportConfig(rec, inner)
	if rec.Code != http.StatusOK {
		var e struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &e)
		msg := e.Error
		if msg == "" {
			msg = strings.TrimSpace(rec.Body.String())
		}
		fail(w, rec.Code, msg)
		return
	}
	var gen struct {
		Content  string   `json:"content"`
		Filename string   `json:"filename"`
		Warnings []string `json:"warnings"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &gen); err != nil {
		fail(w, 500, "读不到导出结果："+err.Error())
		return
	}
	doc, derr := decodeConfigDoc(name, []byte(gen.Content))
	if derr != nil {
		view := regressView{Core: name, Items: []regressItem{}, Notes: []string{},
			RenderError: "解析导出的配置失败：" + derr.Error()}
		writeJSON(w, 200, view)
		return
	}
	view := evalRegress(name, doc)
	view.Source = gen.Filename
	// 导出时的警告照搬：比如「这些入站导不出节点，已跳过」——回归跑的那份配置
	// 本来就少了那几个节点，不说明会让人对着结论猜。
	view.Warnings = gen.Warnings
	writeJSON(w, 200, view)
}

// evalRegress 是纯函数部分：产物进去，逐条结论出来。
func evalRegress(name string, doc map[string]any) regressView {
	view := regressView{Core: name, Items: []regressItem{}, FetchedAt: time.Now().Format(time.RFC3339), Notes: []string{}}
	lines, skipped, _, lineRuleNo := domainRulesOf(name, doc)
	list := rawRuleList(name, doc)
	fallbackAt := fallbackIndex(name, list)
	// ExplainRoute 的 Index 是归一后的行号，产物里一条规则可能展开成多行。
	toRuleNo := func(i int) int {
		if i >= 0 && i < len(lineRuleNo) {
			return lineRuleNo[i]
		}
		return 0
	}

	rejectInProduct := hasRejectRule(name, list)
	for _, c := range regressCases() {
		it := regressItem{Class: c.Class, Domain: c.Domain, Want: c.Want, Set: c.Set, Why: c.Why, Hint: c.Hint}
		// 前置条件不成立就不判：没开拦截时谈「豁免有没有生效」没有意义。
		if c.NeedReject && !rejectInProduct {
			it.Status = "skip"
			it.Hint = "这份配置没有开广告拦截：拦截豁免规则不需要，这条回归不适用。"
			view.Items = append(view.Items, it)
			continue
		}
		if c.Set != "" {
			pol, idx, text, ok := ruleSetPolicy(name, list, c.Set)
			switch {
			case !ok:
				it.Status = "skip"
				it.Hint = "当前配置没有引用 " + c.Set + "：这条回归不适用，不是失败。"
			case policyKind(pol) != c.Want:
				it.Status = "fail"
				it.Actual = pol
				it.Rule = text
				it.Index = idx
				it.Basis = "ruleset"
			case fallbackAt > 0 && idx > fallbackAt:
				// 在兜底之后：域名先被 MATCH 接走，这条集合再对也不会生效。
				it.Status = "fail"
				it.Actual = "不可达"
				it.Rule = text
				it.Index = idx
				it.Basis = "ruleset"
				it.Hint = "这条规则排在兜底之后：兜底先命中，它永远不会生效。"
			default:
				it.Status = "pass"
				it.Actual = pol
				it.Rule = text
				it.Index = idx
				it.Basis = "ruleset"
			}
			view.Items = append(view.Items, it)
			continue
		}

		hit, ok := ExplainRoute(lines, nil, c.Domain)
		if !ok {
			it.Status = "fail"
			it.Actual = "没命中"
			it.Hint = "产物里没有一条规则接住它，也没有兜底的 MATCH。"
			view.Items = append(view.Items, it)
			continue
		}
		it.Actual = hit.Policy
		it.Rule = hit.Rule
		it.Index = toRuleNo(hit.Index)
		it.Basis = "rule"
		switch {
		case policyKind(hit.Policy) != c.Want:
			it.Status = "fail"
		default:
			it.Status = "pass"
			// 前面有「拒绝类」规则集没参与判断：域名规则判它走直连，但那条集合
			// 若先命中就会 RST——红果那次正是这样。判不了就别说死。
			if n := rejectRulesetsBefore(skipped, it.Index); n > 0 {
				it.Status = "warn"
				it.Hint = "前面有 " + strconv.Itoa(n) + " 条拒绝类规则集没参与判断：集合内容在内核那边，面板不读它。按规则它走对了，实测才准。"
			}
		}
		// 命中了期望，但前面有没参与判断的规则集：结论没那么硬，说一句。
		if it.Status == "pass" && hit.Kind == "match" && c.Want == "PROXY" {
			it.Hint = "按兜底走代理（没有更具体的规则接住它）"
		}
		view.Items = append(view.Items, it)
	}

	for _, it := range view.Items {
		switch it.Status {
		case "pass":
			view.Pass++
		case "warn":
			view.Warn++
		case "fail":
			view.Fail++
		default:
			view.Skip++
		}
	}
	view.Total = len(view.Items)
	if view.Fail > 0 {
		view.Notes = append(view.Notes, "红的那几条代表「改了配置之后，当初出过事的情形又回来了」。点开对应规则看它在第几条、被谁抢先。")
	}
	if view.Warn > 0 {
		view.Notes = append(view.Notes, "黄的那几条按域名规则判是通的，但前面排着拒绝类规则集——集合内容面板读不到，只有实连一次才算数。")
	}
	return view
}

// rawRuleList 取产物里的原始规则项（mihomo 是字符串行，其余是 map）。
// domainRulesOf 内部也走这一支，抽出来共用，免得两处各写一遍 switch 再漂。
func rawRuleList(name string, doc map[string]any) []any {
	switch name {
	case model.CoreSingBox:
		return asAnyList(asAnyMap(doc["route"])["rules"])
	case model.CoreMihomo:
		return asAnyList(doc["rules"])
	default: // xray
		return asAnyList(asAnyMap(doc["routing"])["rules"])
	}
}

// rawRuleText 把一条原始规则压成可读的一行，同时用于「包含某个集合标签吗」的判断。
// 名字带 raw 前缀：connections.go 里已有同名函数处理内核 /connections 的规则文案。
func rawRuleText(name string, item any) string {
	if s, ok := item.(string); ok {
		return s
	}
	return summarizeRule(asAnyMap(item))
}

// rulePolicyOf 取一条原始规则的策略/出站名。
func rulePolicyOf(name string, item any) string {
	if s, ok := item.(string); ok {
		f := strings.Split(s, ",")
		if len(f) >= 2 {
			return strings.TrimSpace(f[len(f)-1])
		}
		return ""
	}
	return structuredPolicy(name, asAnyMap(item))
}

// ruleSetPolicy 找第一条引用了 setTag 的规则，返回它的策略、规则号与原文。
func ruleSetPolicy(name string, list []any, setTag string) (policy string, index int, text string, ok bool) {
	for i, it := range list {
		t := rawRuleText(name, it)
		if !strings.Contains(t, setTag) {
			continue
		}
		return rulePolicyOf(name, it), i + 1, t, true
	}
	return "", 0, "", false
}

// fallbackIndex 返回兜底规则（无域名条件、无硬条件）的规则号，取第一条。
// 找不到返回 0（表示这个产物没有兜底，后面的 ruleSet 位置检查就不做）。
func fallbackIndex(name string, list []any) int {
	for i, it := range list {
		if s, ok := it.(string); ok {
			typ := strings.ToUpper(strings.TrimSpace(strings.SplitN(s, ",", 2)[0]))
			if typ == "MATCH" {
				return i + 1
			}
			continue
		}
		m := asAnyMap(it)
		if len(domainConds(name, m)) > 0 || blocksTCP(m) {
			continue
		}
		if len(hardConditions(m)) == 0 && rulePolicyOf(name, it) != "" {
			return i + 1
		}
	}
	return 0
}

// rejectRulesetsBefore 数命中位置之前有几条「策略是拒绝」的规则集。
// 只看规则原文的最后一段（clash 语法 POLICY 在末尾，map 形态走 rulePolicyOf）。
func rejectRulesetsBefore(skipped []skippedRule, before int) int {
	n := 0
	for _, s := range skipped {
		if s.Kind != "ruleset" || s.Index >= before {
			continue
		}
		if strings.EqualFold(lastField(s.Rule), "REJECT") {
			n++
		}
	}
	return n
}

func lastField(line string) string {
	f := strings.Split(line, ",")
	return strings.TrimSpace(f[len(f)-1])
}

// policyKind 把三套内核的策略写法归一成 DIRECT / PROXY / REJECT。
//
// 必须归一：同一个「直连」在产物里长得不一样——mihomo 是 DIRECT/PROXY/REJECT，
// sing-box 与 xray 的 outbound 名是小写 direct/proxy/block。不归一就会出现
// 「全部判红」的假警报（写这条判据时就先撞了一次）。
func policyKind(s string) string {
	u := strings.ToUpper(strings.TrimSpace(s))
	switch {
	case u == "":
		return ""
	case u == "BLOCK" || strings.Contains(u, "REJECT") || strings.Contains(u, "BLOCK"):
		return "REJECT"
	case strings.Contains(u, "DIRECT"):
		return "DIRECT"
	case strings.Contains(u, "PROXY"), strings.Contains(u, "SELECT"),
		strings.Contains(u, "BALANCE"), strings.Contains(u, "URLTEST"),
		strings.Contains(u, "AUTO"):
		return "PROXY"
	}
	return u
}

// hasRejectRule 判断产物里有没有「拒绝类」规则（含规则集）。
// 拦截豁免这两条只在有拒绝规则时才有意义：没开广告拦截时它们本来就该缺席。
func hasRejectRule(name string, list []any) bool {
	for _, it := range list {
		if policyKind(rulePolicyOf(name, it)) == "REJECT" {
			return true
		}
	}
	return false
}
