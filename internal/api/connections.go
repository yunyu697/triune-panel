package api

import (
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"sort"
	"strings"
	"time"

	"triune/internal/core"
	"triune/internal/model"
)

// GET /api/connections?core=xray|singbox|mihomo
//
// 「这条连接到底走了哪条规则」是排障的最后一环：域名查询给的是**预测**（按规则顺序
// 求解），这里给的是**事实**（内核自己记的命中结果）。
//
// 三个内核在 2026-12-20 用真二进制实测过，能力不同，所以结论必须三态而不是「有/没有」：
//
//	mihomo 1.19  /connections 每条含 metadata.host、sniffHost、destinationIP/Port、
//	              network、type、chains、rule + rulePayload、start、upload/download；
//	sing-box 1.14 结构兼容，但 rule 是渲染后的整句（"domain=localhost => route(direct)"）、
//	              没有 sniffHost，destinationIP 可能为空串；
//	xray          没有 clash 兼容接口——API 只有 stats / balancer / inbounds / outbounds，
//	              拿不到逐连接明细。这一项如实说「不支持」，不拿累计值冒充。
//
// 域名来源要分清：host 有值是客户端自己给的域名（socks 域名请求 / HTTP Host），
// 只有 sniffHost 有值说明是嗅探补回来的，两者都空就只剩 IP —— 那正是 KL-12 的症状，
// 域名规则匹配不到，流量落进兜底。这个区分是本接口存在的理由，所以它进响应而不是进界面文档。

type connItem struct {
	Start   string `json:"start"`    // 原始 RFC3339，前端按本地时区显示
	AgeSec  int    `json:"age_sec"`  // 已经活了多久
	Host    string `json:"host"`     // 域名；空表示没补回来
	HostSrc string `json:"host_src"` // request | sniff | none
	Target  string `json:"target"`   // 目的 ip:port（域名也在时有意义：它解析到了哪）
	Network string `json:"network"`
	Proto   string `json:"proto"`   // 入站类型，mihomo 是 "Socks5" / sing-box 是 "socks/in-3"
	Inbound string `json:"inbound"` // 入站名/标签，能取到才给
	Rule    string `json:"rule"`    // 命中的规则，原文
	Chain   string `json:"chain"`   // 出站链，" → " 连接
	Up      int64  `json:"up"`
	Down    int64  `json:"down"`
}

type connView struct {
	Core      string     `json:"core"`
	Supported bool       `json:"supported"`
	Reason    string     `json:"reason,omitempty"` // core | stats-off | read-fail：界面据此选状态词，不去猜 note
	Note      string     `json:"note,omitempty"`
	Total     int        `json:"total"`
	Items     []connItem `json:"items"`
	FetchedAt string     `json:"fetched_at"`
}

// clash 兼容 /connections 的字段子集：三内核的交集 + mihomo 独有的 sniffHost。
type clashConnRaw struct {
	ID       string   `json:"id"`
	Upload   int64    `json:"upload"`
	Download int64    `json:"download"`
	Start    string   `json:"start"`
	Chains   []string `json:"chains"`
	Rule     string   `json:"rule"`
	RulePay  string   `json:"rulePayload"`
	Metadata struct {
		Network     string `json:"network"`
		Type        string `json:"type"`
		Host        string `json:"host"`
		SniffHost   string `json:"sniffHost"`
		SourceIP    string `json:"sourceIP"`
		DestIP      string `json:"destinationIP"`
		SourcePort  string `json:"sourcePort"`
		DestPort    string `json:"destinationPort"`
		InboundName string `json:"inboundName"`
		InboundUser string `json:"inboundUser"`
		User        string `json:"user"`
	} `json:"metadata"`
}

// connLimit 是返回上限：这一页是「现在正连着谁」，不是流量台账，
// 上千条会把表格撑成墙，也没人读。按开始时间倒序取前 N 条。
const connLimit = 60

func (a *Server) handleConnections(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimSpace(r.URL.Query().Get("core"))
	if name == "" {
		name = a.runningCoreName()
	}
	if _, err := core.Get(name); err != nil {
		fail(w, 400, "内核无效："+err.Error())
		return
	}

	view := connView{Core: name, Items: []connItem{}, FetchedAt: time.Now().Format(time.RFC3339)}

	// xray 没有逐连接接口，直接如实回答——比返回空表格好，空表格会被读成「现在没有连接」。
	if name == model.CoreXray {
		view.Reason = "core"
		view.Note = "xray 不提供逐连接明细：它的管理接口只有累计统计与入出站管理。要看逐条命中请切到 mihomo 或 sing-box 内核。"
		writeJSON(w, 200, view)
		return
	}

	enabled, _ := a.Store.GetSetting("stats_enabled")
	if enabled != "1" {
		view.Reason = "stats-off"
		view.Note = "没开流量统计：内核就没起管理接口，面板读不到连接。到「偏好与安全 → 流量统计、指标与兼容内核」勾上「开启流量统计」并应用，再回来刷新。"
		writeJSON(w, 200, view)
		return
	}

	port, _ := a.Store.GetSetting("stats_port_" + name)
	if port == "" {
		port = defaultStatsPort(name)
	}
	secret, _ := a.Store.GetSetting("stats_secret")
	if secret == "" {
		secret = "triune-stats"
	}

	raw, err := clashGet(fmt.Sprintf("http://127.0.0.1:%s/connections", port), secret)
	if err != nil {
		// 不返回 5xx：这一页本来就是用来查问题的，把「为什么读不到」写在页面上比一个红色报错有用。
		view.Reason = "read-fail"
		view.Note = "读不到内核连接列表：" + err.Error() + "。内核可能没在跑，或管理接口端口被占用。"
		writeJSON(w, 200, view)
		return
	}

	view = normalizeConnections(name, raw, time.Now())
	writeJSON(w, 200, view)
}

// defaultStatsPort 与 internal/ops 的采样器保持一致：两个内核各占一个固定端口。
func defaultStatsPort(name string) string {
	if name == model.CoreMihomo {
		return "9091"
	}
	return "9090"
}

func clashGet(url, secret string) ([]byte, error) {
	req, err := http.NewRequest("GET", url, nil)
	if err != nil {
		return nil, err
	}
	if secret != "" {
		req.Header.Set("Authorization", "Bearer "+secret)
	}
	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("内核返回 %d", resp.StatusCode)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 8<<20))
}

// normalizeConnections 把内核原始响应归一成界面能直接用的行。纯函数，便于用实测样例做单测。
func normalizeConnections(coreName string, raw []byte, now time.Time) connView {
	view := connView{Core: coreName, Items: []connItem{}, FetchedAt: now.Format(time.RFC3339)}
	var resp struct {
		Connections []clashConnRaw `json:"connections"`
	}
	if err := json.Unmarshal(raw, &resp); err != nil {
		view.Reason = "read-fail"
		view.Note = "内核返回的不是预期的连接结构：" + err.Error()
		return view
	}
	view.Supported = true
	view.Total = len(resp.Connections)

	for _, c := range resp.Connections {
		host, src := connHost(c.Metadata.Host, c.Metadata.SniffHost)
		item := connItem{
			Start:   c.Start,
			AgeSec:  connAge(c.Start, now),
			Host:    host,
			HostSrc: src,
			Target:  connTarget(c.Metadata.DestIP, c.Metadata.DestPort),
			Network: c.Metadata.Network,
			Proto:   c.Metadata.Type,
			Inbound: firstNonEmpty(c.Metadata.InboundName, connInboundFromType(c.Metadata.Type)),
			Rule:    ruleText(c.Rule, c.RulePay),
			Chain:   strings.Join(c.Chains, " → "),
			Up:      c.Upload,
			Down:    c.Download,
		}
		view.Items = append(view.Items, item)
	}

	// 新的在前：这一页问的是「刚才那一下走了哪」，越新越相关。
	sort.SliceStable(view.Items, func(i, j int) bool {
		return view.Items[i].Start > view.Items[j].Start
	})
	if len(view.Items) > connLimit {
		view.Items = view.Items[:connLimit]
	}
	return view
}

// connHost 判定域名来源。优先级：客户端自己给的域名 > 嗅探补回的 > 都没有。
//
// 为什么不能只看 host 非空：mihomo 在客户端直连 IP 时会把 host 填成那个 IP，
// 而域名规则是按名字匹配的，填了 IP 并不等于「匹配得到」。实测一条
// `--socks5-hostname` 的连接 host=localhost、sniffHost=""，说明 host 来自请求本身；
// 若客户端只给了 IP，host 会是 IP 或空，能补回名字的只有 sniffHost。
func connHost(host, sniff string) (string, string) {
	if host != "" && net.ParseIP(host) == nil {
		return host, "request"
	}
	if sniff != "" && net.ParseIP(sniff) == nil {
		return sniff, "sniff"
	}
	return "", "none"
}

func connTarget(ip, port string) string {
	switch {
	case ip == "" && port == "":
		return ""
	case ip == "":
		return ":" + port
	case port == "":
		return ip
	default:
		return net.JoinHostPort(ip, port)
	}
}

// connInboundFromType 从 sing-box 的 type 里取入站 tag："socks/in-3" → "in-3"。
func connInboundFromType(t string) string {
	if i := strings.LastIndex(t, "/"); i >= 0 {
		return t[i+1:]
	}
	return ""
}

// ruleText 拼出命中的规则。mihomo 把规则名与参数分两栏给（Domain + localhost），
// sing-box 直接给整句，两种都原样保留——改写会把「内核实际用了什么」这个事实抹掉。
func ruleText(rule, payload string) string {
	rule = strings.TrimSpace(rule)
	payload = strings.TrimSpace(payload)
	switch {
	case rule == "":
		return ""
	case payload == "":
		return rule
	default:
		return rule + " · " + payload
	}
}

func connAge(start string, now time.Time) int {
	t, err := time.Parse(time.RFC3339Nano, start)
	if err != nil {
		if t2, err2 := time.Parse(time.RFC3339, start); err2 == nil {
			t = t2
		} else {
			return 0
		}
	}
	sec := int(now.Sub(t).Seconds())
	if sec < 0 {
		return 0
	}
	return sec
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}
