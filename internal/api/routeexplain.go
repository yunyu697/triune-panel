package api

import "strings"

// RouteHit 是一个域名在产物规则里的归属结论。
//
// 它只回答「按域名顺序匹配，最终落到哪条规则」。嗅探补回域名、fake-ip、
// IP 归属这些要真内核参与的部分不在范围内（见 KL-12）；命中规则集时用的是
// 调用方给的集合内容，不是内核现场拉的那份——判断「上游集合内容有没有变」是
// deploy/check-cn-drift.py 的职责，两者互补。
type RouteHit struct {
	Policy string // DIRECT / PROXY / REJECT
	Index  int    // 命中第几条规则（0 起）
	Rule   string // 命中的规则原文
	Kind   string // exact / suffix / keyword / ruleset / match
}

// ExplainRoute 按规则顺序求解一个域名最终落到哪个出站。
//
// setHosts 是「规则集 tag → 域名后缀列表」；传 nil 表示不判规则集内容，
// 此时 RULE-SET 行会被跳过（只看显式规则与 MATCH）。第二个返回值是
// 是否命中（产物最后一条按约定是 MATCH，正常总为 true）。
func ExplainRoute(rules []string, setHosts map[string][]string, domain string) (RouteHit, bool) {
	domain = strings.ToLower(strings.TrimSuffix(strings.TrimSpace(domain), "."))
	if domain == "" {
		return RouteHit{}, false
	}
	for i, raw := range rules {
		kind, val, pol, ok := parseRouteRule(raw)
		if !ok {
			continue
		}
		switch kind {
		case "exact":
			if domain == val {
				return RouteHit{Policy: pol, Index: i, Rule: raw, Kind: kind}, true
			}
		case "suffix":
			if matchDomainSuffix(domain, val) {
				return RouteHit{Policy: pol, Index: i, Rule: raw, Kind: kind}, true
			}
		case "keyword":
			if strings.Contains(domain, val) {
				return RouteHit{Policy: pol, Index: i, Rule: raw, Kind: kind}, true
			}
		case "ruleset":
			if hosts, ok := setHosts[val]; ok {
				for _, h := range hosts {
					if matchDomainSuffix(domain, strings.ToLower(h)) {
						return RouteHit{Policy: pol, Index: i, Rule: raw, Kind: kind}, true
					}
				}
			}
		case "match":
			return RouteHit{Policy: pol, Index: i, Rule: raw, Kind: kind}, true
		}
	}
	return RouteHit{}, false
}

// parseRouteRule 只认按域名判断的规则类型；IP / 端口 / 进程类返回 ok=false，
// 因为「这个域名会走哪」在解析前就不知道 IP 与端口。
func parseRouteRule(raw string) (kind, val, pol string, ok bool) {
	fields := strings.Split(raw, ",")
	if len(fields) < 2 {
		return "", "", "", false
	}
	typ := strings.ToUpper(strings.TrimSpace(fields[0]))
	val = strings.TrimSpace(fields[1])
	pol = strings.TrimSpace(fields[len(fields)-1])
	if pol == "no-resolve" && len(fields) >= 3 {
		pol = strings.TrimSpace(fields[len(fields)-2])
	}
	if pol == "" {
		return "", "", "", false
	}
	switch typ {
	case "DOMAIN":
		return "exact", strings.ToLower(val), pol, true
	case "DOMAIN-SUFFIX":
		return "suffix", strings.ToLower(val), pol, true
	case "DOMAIN-KEYWORD":
		return "keyword", strings.ToLower(val), pol, true
	case "RULE-SET":
		return "ruleset", val, pol, true
	case "MATCH", "FINAL":
		return "match", "", pol, true
	}
	return "", "", "", false
}

func matchDomainSuffix(domain, suffix string) bool {
	if suffix == "" {
		return false
	}
	return domain == suffix || strings.HasSuffix(domain, "."+suffix)
}
