package api

// 「这个域名会走哪」的 HTTP 出口。
//
// ExplainRoute 只认逗号分隔的规则行（DOMAIN-SUFFIX,x.com,DIRECT 这种形状），
// 而真实产物是结构化的：mihomo 是字符串行、sing-box 与 xray 是 map。这一层
// 做两件事——把结构化规则归一成行，以及**如实交代哪些规则没参与判断**。
//
// 为什么后一件更重要：ExplainRoute 只回答「按域名顺序命中的第一条」，而产物里
// 夹着 IP / 端口 / 规则集三类它对不上的规则（KL-12）。只给一个「落到 MATCH」
// 的结论，用户会当成「确定走代理」，而在真实连接里它可能早被某条规则集拦下了。
// 所以命中位置之前的跳过项必须列出来，结论才立得住。

import (
	"net/http"
	"strconv"
	"strings"

	"triune/internal/core"
	"triune/internal/model"
)

type routeHitJSON struct {
	Policy string `json:"policy"` // DIRECT / PROXY / REJECT
	Index  int    `json:"index"`  // 命中产物里的第几条（1 起，与出站页一致）
	Rule   string `json:"rule"`
	Kind   string `json:"kind"` // exact / suffix / keyword / match
}

type skippedRule struct {
	Index int    `json:"index"`
	Kind  string `json:"kind"` // ruleset / ip / port / process / regex / other
	Rule  string `json:"rule"`
	// Note 只在「这条规则自身还有别的条件」时写：域名命中了，但还要过 IP /
	// 端口才成立。它不进「命中之前」的统计，由前端单独提一句。
	Note string `json:"note,omitempty"`
}

type routeExplainView struct {
	Domain string        `json:"domain"`
	Core   string        `json:"core"`
	Hit    *routeHitJSON `json:"hit,omitempty"`
	// Verdict 是这次结论的可信程度，前端据此决定用哪种口气展示：
	//   certain        命中域名规则，且它前面的规则全部参与过判断
	//   after-skipped  命中了，但前面有没参与判断的规则，真实连接可能被它们先拦
	//   never          一条都没命中（产物末尾缺 MATCH 时才会出现）
	Verdict string        `json:"verdict"`
	Rules   int           `json:"rules_total"`
	Skipped []skippedRule `json:"skipped"`
	Notes   []string      `json:"notes"`
	// 渲染失败时不为空：这本来就是排障用的接口，给原因比给 500 有用。
	RenderError string `json:"render_error,omitempty"`
}

// GET /api/route/explain?domain=x.com&core=xray|singbox|mihomo
//
// 按只读档（auth）而不是 write：与 /api/outbounds 同类，只是把当前产物读一遍，
// 不落盘、不校验、不重启。它确实会暴露规则策略，但那是能给只读角色看的——
// 规则里没有凭据，而排障的人往往正是只读角色。
func (a *Server) handleRouteExplain(w http.ResponseWriter, r *http.Request) {
	domain := normalizeDomainQuery(r.URL.Query().Get("domain"))
	if domain == "" {
		fail(w, 400, "缺少 domain 参数")
		return
	}
	if len(domain) > 253 || strings.ContainsAny(domain, " /\\") {
		fail(w, 400, "域名不合法")
		return
	}
	name := strings.TrimSpace(r.URL.Query().Get("core"))
	if name == "" {
		name = a.runningCoreName()
	}
	c, err := core.Get(name)
	if err != nil {
		fail(w, 400, "内核无效："+err.Error())
		return
	}
	view := routeExplainView{Domain: domain, Core: name, Skipped: []skippedRule{}, Notes: []string{}}
	ins, err := a.buildRenderInput(name)
	if err != nil {
		fail(w, 500, err.Error())
		return
	}
	// Pipe 在生产环境一定存在；测试或极早期启动时可能为 nil。
	opts := core.RenderOpts{}
	if a.Pipe != nil {
		opts = a.Pipe.RenderOptsFor(name)
	}
	content, rerr := c.Render(ins, opts)
	if rerr != nil {
		view.RenderError = rerr.Error()
		view.Notes = append(view.Notes, "当前入站渲染不出产物，先修生成页的报错再看这里。")
		writeJSON(w, 200, view)
		return
	}
	doc, derr := decodeConfigDoc(name, content)
	if derr != nil {
		view.RenderError = "解析渲染结果失败：" + derr.Error()
		writeJSON(w, 200, view)
		return
	}
	writeJSON(w, 200, explainDoc(domain, name, doc))
}

// explainDoc 是纯函数部分：doc 进去，结论出来。抽出来是为了能直接喂构造的
// 产物测三套内核，不必为了测一句结论去起一个完整的渲染链路。
func explainDoc(domain, name string, doc map[string]any) routeExplainView {
	view := routeExplainView{Domain: domain, Core: name, Skipped: []skippedRule{}, Notes: []string{}}
	lines, skipped, ruleCount, lineRuleNo := domainRulesOf(name, doc)
	view.Rules = ruleCount
	view.Skipped = skipped

	hit, ok := ExplainRoute(lines, nil, domain)
	if !ok {
		view.Verdict = "never"
		view.Notes = append(view.Notes, "没有一条域名规则接住它，产物里也没有兜底的 MATCH。这类流量按内核默认出口处理，不受上面这些规则约束——所以「查不到」本身也是个结论。")
		return view
	}
	// ExplainRoute 的 Index 是「归一后的行号」，产物里一条规则可能展开成多行
	// （sing-box 的 domain_suffix 是数组），所以映射回原规则号再给前端。
	ruleNo := 1
	if hit.Index >= 0 && hit.Index < len(lineRuleNo) {
		ruleNo = lineRuleNo[hit.Index]
	}
	view.Hit = &routeHitJSON{Policy: hit.Policy, Index: ruleNo, Rule: hit.Rule, Kind: hit.Kind}

	var before, after []skippedRule
	for _, s := range skipped {
		if s.Index < ruleNo {
			before = append(before, s)
		} else {
			after = append(after, s)
		}
	}
	if len(before) == 0 {
		view.Verdict = "certain"
	} else {
		view.Verdict = "after-skipped"
	}
	view.Notes = append(view.Notes, routeExplainNotes(hit, before)...)
	// 命中这条规则自己带了额外条件（域名命中 ≠ 最终命中），单独提一句。
	for _, s := range after {
		if s.Index == ruleNo && s.Note != "" {
			view.Notes = append(view.Notes, s.Note)
			break
		}
	}
	return view
}

// normalizeDomainQuery 让用户能直接粘贴 URL 或带通配符的写法进来。
// 只做「去掉协议、路径、端口、前导 *.,」这几件事，不猜它是不是合法域名——
// 合法性由 ExplainRoute 的匹配过程自然给出结论（匹配不上就是 never）。
func normalizeDomainQuery(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	if s == "" {
		return ""
	}
	if i := strings.Index(s, "://"); i >= 0 {
		s = s[i+3:]
	}
	if i := strings.IndexAny(s, "/?#"); i >= 0 {
		s = s[:i]
	}
	if i := strings.LastIndex(s, "@"); i >= 0 {
		s = s[i+1:]
	}
	// 端口只在「非 IPv6」时剥：域名里出现多个冒号说明是 v6 字面量，原样留给
	// 上层按不合法处理。
	if strings.Count(s, ":") == 1 {
		if i := strings.LastIndex(s, ":"); i > 0 {
			s = s[:i]
		}
	}
	s = strings.TrimPrefix(s, "*.")
	s = strings.TrimSuffix(s, ".")
	return s
}

func routeExplainNotes(hit RouteHit, before []skippedRule) []string {
	notes := []string{}
	kinds := map[string]int{}
	for _, s := range before {
		kinds[s.Kind]++
	}
	if n := kinds["ruleset"]; n > 0 {
		notes = append(notes, "命中的规则之前有 "+strconv.Itoa(n)+" 条规则集规则没参与判断：集合内容在内核那边（远程拉取或本地缓存），面板不读它。真实连接若被其中一条先拦下，以那条为准。")
	}
	if n := kinds["ip"] + kinds["port"] + kinds["process"] + kinds["other"] + kinds["regex"]; n > 0 {
		notes = append(notes, "另有 "+strconv.Itoa(n)+" 条 IP / 端口 / 进程 / 正则类规则没参与判断——域名在解析前不知道 IP 与端口（KL-12）。")
	}
	notes = append(notes, "不含嗅探补回域名：客户端直连 IP 时没有域名可匹配。")
	if hit.Kind == "match" {
		notes = append(notes, "命中第 "+strconv.Itoa(hit.Index+1)+" 条兜底规则（MATCH）：前面没有一条域名规则接住它。")
	}
	return notes
}

// domainRulesOf 把三套内核的结构化规则归一成 ExplainRoute 认的规则行。
//
// 返回四样东西：可判断题的行、没参与判断的规则、产物里的规则总数，以及
// 「行号 → 产物里的第几条」的映射（一条 sing-box 规则的 domain_suffix 是数组，
// 会展开成多行，但对外仍是一条规则）。
//
// 规则集一律不进行列表：ExplainRoute 对 RULE-SET 只看调用方给的集合内容，
// 面板手里没有那份内容，放进去只会被静默跳过，不如显式记进 skipped 让用户看见。
func domainRulesOf(name string, doc map[string]any) (lines []string, skipped []skippedRule, total int, lineRuleNo []int) {
	var list []any
	switch name {
	case model.CoreSingBox:
		list = asAnyList(asAnyMap(doc["route"])["rules"])
	case model.CoreMihomo:
		list = asAnyList(doc["rules"])
	default: // xray
		list = asAnyList(asAnyMap(doc["routing"])["rules"])
	}
	total = len(list)
	for i, it := range list {
		no := i + 1
		if s, ok := it.(string); ok { // mihomo 的规则是逗号分隔的字符串行
			addClashRule(&lines, &lineRuleNo, &skipped, s, no)
			continue
		}
		addStructuredRule(name, asAnyMap(it), &lines, &lineRuleNo, &skipped, no)
	}
	return lines, skipped, total, lineRuleNo
}

// addClashRule 处理 mihomo 的字符串规则。能认且不是规则集的直接进行列表；
// 其余按类型归到 skipped，让用户知道「这条它没算」。
func addClashRule(lines *[]string, lineRuleNo *[]int, skipped *[]skippedRule, raw string, no int) {
	kind, _, _, ok := parseRouteRule(raw)
	if ok && kind != "ruleset" {
		*lines = append(*lines, raw)
		*lineRuleNo = append(*lineRuleNo, no)
		return
	}
	typ := ""
	if f := strings.Split(raw, ","); len(f) > 0 {
		typ = strings.ToUpper(strings.TrimSpace(f[0]))
	}
	k := "other"
	switch {
	case typ == "RULE-SET", typ == "GEOSITE":
		k = "ruleset"
	case strings.HasPrefix(typ, "IP-CIDR"), typ == "GEOIP", strings.HasPrefix(typ, "SRC-IP-CIDR"):
		k = "ip"
	case strings.Contains(typ, "PORT"):
		k = "port"
	case strings.HasPrefix(typ, "PROCESS"):
		k = "process"
	}
	*skipped = append(*skipped, skippedRule{Index: no, Kind: k, Rule: raw})
}

type domainCond struct{ kind, val string }

// addStructuredRule 处理 sing-box / xray 的 map 形态规则。
//
// 两类「额外条件」要分开看：
//   - hard（IP / 端口 / 进程 / 规则集 / 正则 / 协议）真的会改写结论，域名对上了
//     也不算命中，所以要提示；
//   - soft（network / 入站 / 来源 / 用户）只是在描述「哪种连接」，不筛域名，
//     可以当兜底用，但同样要提一句。
//
// 单独的 network 不含 tcp 的规则（典型是 DNS 的 udp 规则）对「这个域名的 HTTPS
// 连接」不成立，按不相关处理——否则它会把真正的 MATCH 顶掉。
func addStructuredRule(name string, m map[string]any, lines *[]string, lineRuleNo *[]int, skipped *[]skippedRule, no int) {
	if len(m) == 0 {
		return
	}
	pol := structuredPolicy(name, m)
	if pol == "" || isNonRouteAction(pol) {
		// 没有出站、或动作不是「转到某出站」（hijack-dns 之类）：对「走哪个出口」
		// 没有答案，记下来即可。
		*skipped = append(*skipped, skippedRule{Index: no, Kind: "other", Rule: summarizeRule(m)})
		return
	}
	conds := domainConds(name, m)
	if blocksTCP(m) {
		*skipped = append(*skipped, skippedRule{Index: no, Kind: "other", Rule: summarizeRule(m)})
		return
	}
	hard := hardConditions(m)
	soft := softConditions(m)
	if len(conds) == 0 {
		if len(hard) == 0 {
			*lines = append(*lines, "MATCH,"+pol)
			*lineRuleNo = append(*lineRuleNo, no)
			if len(soft) > 0 {
				*skipped = append(*skipped, skippedRule{
					Index: no, Kind: "other", Rule: summarizeRule(m),
					Note: "这条兜底规则还带 " + strings.Join(soft, "/") + " 条件：它只对符合条件的连接成立。",
				})
			}
			return
		}
		*skipped = append(*skipped, skippedRule{Index: no, Kind: kindOfConditions(hard), Rule: summarizeRule(m)})
		return
	}
	for _, c := range conds {
		*lines = append(*lines, ruleLine(c.kind, c.val, pol))
		*lineRuleNo = append(*lineRuleNo, no)
	}
	extra := append(append([]string{}, hard...), soft...)
	if len(extra) > 0 {
		*skipped = append(*skipped, skippedRule{
			Index: no, Kind: kindOfConditions(extra), Rule: summarizeRule(m),
			Note: "命中的这条规则还额外要求 " + strings.Join(extra, "/") + " 条件：域名对上了不等于最终命中，内核还要过那一关。",
		})
	}
}

func ruleLine(kind, val, pol string) string {
	switch kind {
	case "exact":
		return "DOMAIN," + val + "," + pol
	case "suffix":
		return "DOMAIN-SUFFIX," + val + "," + pol
	case "keyword":
		return "DOMAIN-KEYWORD," + val + "," + pol
	}
	return ""
}

func structuredPolicy(name string, m map[string]any) string {
	if name == model.CoreXray {
		s, _ := m["outboundTag"].(string)
		return s
	}
	if s, _ := m["outbound"].(string); s != "" {
		return s
	}
	if s, _ := m["action"].(string); s == "reject" {
		return "REJECT"
	}
	return ""
}

// isNonRouteAction 判断 policy 是不是「不落到出站」的动作（sing-box 的
// hijack-dns / sniff / resolve 等）。这类规则在本查询里没有出口可言。
func isNonRouteAction(pol string) bool {
	switch strings.ToLower(pol) {
	case "hijack-dns", "sniff", "resolve", "route-options":
		return true
	}
	return false
}

// domainConds 只抽「按域名判断」的条件。xray 的 domain 数组自带前缀
// （domain: / full: / regexp:），必须单独解析，不能当 sing-box 的精确域名。
func domainConds(name string, m map[string]any) []domainCond {
	var cs []domainCond
	if name == model.CoreXray {
		for _, v := range asAnyList(m["domain"]) {
			s, _ := v.(string)
			switch {
			case strings.HasPrefix(s, "full:"):
				cs = append(cs, domainCond{"exact", strings.TrimPrefix(s, "full:")})
			case strings.HasPrefix(s, "regexp:"):
				// 正则留给 skipped，别假装能精确判断
			default:
				cs = append(cs, domainCond{"suffix", strings.TrimPrefix(s, "domain:")})
			}
		}
		return cs
	}
	for _, k := range []string{"domain", "domain_suffix", "domain_keyword"} {
		for _, v := range asAnyList(m[k]) {
			s, _ := v.(string)
			if s == "" {
				continue
			}
			switch k {
			case "domain":
				cs = append(cs, domainCond{"exact", s})
			case "domain_suffix":
				cs = append(cs, domainCond{"suffix", s})
			case "domain_keyword":
				cs = append(cs, domainCond{"keyword", s})
			}
		}
	}
	return cs
}

// hardConditions 是「域名不知道」或「这条只管某类连接」的关卡：不满足它，
// 域名对上了也不成立。入站 / 来源 / 用户都在此类——它们确实是强约束，当成
// 兜底会把「只服务于 API 入站的一条规则」变成「所有域名都走这里」。
func hardConditions(m map[string]any) []string {
	return presentKeys(m, []string{"ip_cidr", "ip", "port", "port_range", "protocol",
		"process_name", "process_path", "rule_set", "geosite", "geoip", "domain_regex",
		"inbound", "inboundTag", "source", "user", "clash_mode", "attrs"})
}

// softConditions 里只剩 network：它不是关卡，只是「哪种连接」的描述，
// 含 tcp 时仍可当兜底用（udp-only 的已被 blocksTCP 提前排除）。
func softConditions(m map[string]any) []string {
	return presentKeys(m, []string{"network"})
}

func presentKeys(m map[string]any, keys []string) []string {
	var out []string
	for _, k := range keys {
		if _, ok := m[k]; ok {
			out = append(out, k)
		}
	}
	return out
}

// blocksTCP 判断这条规则是否把 TCP 排除在外。network 写成 udp 的规则通常是
// DNS 分流，对「这个域名的 HTTPS 连接」没有意义，当成不相关比当成兜底安全。
func blocksTCP(m map[string]any) bool {
	v, ok := m["network"]
	if !ok || v == nil {
		return false
	}
	s := strings.ToLower(shortValue(v))
	return s != "" && !strings.Contains(s, "tcp")
}

func kindOfConditions(conds []string) string {
	for _, c := range conds {
		switch {
		case c == "rule_set", c == "geosite", c == "geoip":
			return "ruleset"
		case strings.HasPrefix(c, "ip"):
			return "ip"
		case strings.Contains(c, "port"):
			return "port"
		case strings.HasPrefix(c, "process"):
			return "process"
		case c == "domain_regex":
			return "regex"
		}
	}
	return "other"
}
