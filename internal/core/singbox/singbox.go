// Package singbox 实现 sing-box 内核适配器。
package singbox

import (
	"encoding/json"
	"fmt"
	"os/exec"
	"strings"

	"triune/internal/core"
	"triune/internal/model"
	"triune/internal/proc"
)

type SingBox struct{}

func init() { core.Register(&SingBox{}) }

func (s *SingBox) Name() string     { return model.CoreSingBox }
func (s *SingBox) Ext() string      { return "json" }
func (s *SingBox) FileName() string { return "config.json" }

func (s *SingBox) ValidateCmd(bin, cfg string) *exec.Cmd {
	return exec.Command(bin, "check", "-c", cfg)
}

func (s *SingBox) StartCmd(bin, cfg, workDir string) *exec.Cmd {
	return exec.Command(bin, proc.RunArgs(s.Name(), cfg, workDir)...)
}

func (s *SingBox) Render(ins []core.InboundWithClients, opts core.RenderOpts) ([]byte, error) {
	doc := map[string]any{
		// 级别由设置注入，默认 warn：info 下每条连接、每次 DNS 一行，
		// 无上限写盘能把宿主写满（v2.6.9 起因）。
		"log": map[string]any{
			"level":     core.LogLevelFor(s.Name(), opts.LogLevel),
			"timestamp": true,
		},
	}
	if opts.StatsEnabled {
		// clash_api 的 /connections 含每连接上下行计数与 inboundUser，
		// 面板采样器据此做每用户流量统计
		doc["experimental"] = map[string]any{
			"clash_api": map[string]any{
				"external_controller": "127.0.0.1:9090",
				"secret":              opts.StatsSecret,
			},
		}
	}
	var inbounds []any
	for _, iw := range ins {
		ib, err := s.renderInboundOpts(iw, opts)
		if err != nil {
			return nil, fmt.Errorf("inbound %q: %w", iw.Inbound.Name, err)
		}
		inbounds = append(inbounds, ib)
	}
	if inbounds == nil {
		inbounds = []any{}
	}
	doc["inbounds"] = inbounds
	doc["outbounds"] = s.outbounds(opts)
	s.applyGlobal(doc, opts)
	return json.MarshalIndent(doc, "", "  ")
}

// outbounds 组装出站：direct + 需要时补 block（路由规则里 action=reject 不必补，
// 但导入的旧格式配置会用 outbound=block，所以两种都要兼容）。
func (s *SingBox) outbounds(opts core.RenderOpts) []any {
	out := []any{map[string]any{"type": "direct", "tag": "direct"}}
	if routeUsesBlock(opts.RouteJSON) {
		out = append(out, map[string]any{"type": "block", "tag": "block"})
	}
	return out
}

func routeUsesBlock(routeJSON string) bool {
	if routeJSON == "" {
		return false
	}
	var r map[string]any
	if err := json.Unmarshal([]byte(routeJSON), &r); err != nil {
		return false
	}
	rules, _ := r["rules"].([]any)
	for _, it := range rules {
		m, ok := it.(map[string]any)
		if !ok {
			continue
		}
		if m["outbound"] == "block" || m["action"] == "reject" {
			return true
		}
	}
	return false
}

// applyGlobal 把导入并转换过的 DNS / 路由段并进文档。
//
// 屏蔽 BT 的两条规则**前置**插入：路由按顺序首条命中，若排在 geoip / geosite
// 之后，一个「国内直连」就把 P2P 流量先放行了，开关看起来是开的、实际只在
// 少数流量上生效。嗅探规则同样要前置——没有它，规则里的 protocol 字段永远
// 是空的，等于整条规则不成立。
func (s *SingBox) applyGlobal(doc map[string]any, opts core.RenderOpts) {
	if opts.DNSJSON != "" {
		var d map[string]any
		if err := json.Unmarshal([]byte(opts.DNSJSON), &d); err == nil && len(d) > 0 {
			doc["dns"] = d
		}
	}
	route := map[string]any{}
	if opts.RouteJSON != "" {
		var r map[string]any
		if err := json.Unmarshal([]byte(opts.RouteJSON), &r); err == nil && len(r) > 0 {
			route = r
		}
	}
	if opts.BlockBitTorrent {
		prependBTBlock(route)
	}
	if len(route) > 0 {
		doc["route"] = route
	}
}

// prependBTBlock 把「嗅探 → 识别出 bittorrent 就 reject」插到规则最前。
//
// 已经在别处写了 sniff 动作就不重复加（sing-box 允许重复，但多一条无意义
// 规则会让人在只读的「出站与路由」页看到两行一样的 sniff，误以为配置重了）。
func prependBTBlock(route map[string]any) {
	rules, _ := route["rules"].([]any)
	hasSniff := false
	for _, it := range rules {
		if m, ok := it.(map[string]any); ok && m["action"] == "sniff" {
			hasSniff = true
			break
		}
	}
	head := []any{}
	if !hasSniff {
		head = append(head, map[string]any{"action": "sniff"})
	}
	head = append(head, map[string]any{
		"protocol": []any{"bittorrent"},
		"action":   "reject",
	})
	route["rules"] = append(head, rules...)
}

// renderInbound 渲染单个入站；inbound.Settings 中的键原样并入，
// 面板计算的字段最后覆盖，保证透传字段不会破坏基础结构。
// renderInbound 渲染单个入站（不带预检的端口替换）。
func (s *SingBox) renderInbound(iw core.InboundWithClients) (map[string]any, error) {
	return s.renderInboundOpts(iw, core.RenderOpts{})
}

func (s *SingBox) renderInboundOpts(iw core.InboundWithClients, opts core.RenderOpts) (map[string]any, error) {
	in := iw.Inbound
	obj := map[string]any{
		"type":        in.Protocol,
		"tag":         core.TagOf(in),
		"listen":      core.ListenOrAll(in.Listen),
		"listen_port": in.Port,
	}
	if opts.PortRemap != nil {
		obj["listen_port"] = opts.PortRemap(in.Port) // 预检真起时换到临时端口
	}
	// 透传用户自带的协议级配置
	if in.Settings != "" && in.Settings != "{}" {
		var extra map[string]any
		if err := json.Unmarshal([]byte(in.Settings), &extra); err != nil {
			return nil, fmt.Errorf("invalid settings json: %w", err)
		}
		for k, v := range extra {
			obj[k] = v
		}
	}
	// 面板托管/客户端专用的键不透传到顶层（由下方结构化消费或剔除）
	core.StripManagedKeys(obj)
	// sniffing / allocate 是 xray 入站专属字段，由 xray 渲染器原样透传；
	// sing-box 对未知字段是严格校验的，留着会直接拒收整份配置。
	core.StripXrayOnlyKeys(obj)

	var users []any
	for _, c := range iw.Clients {
		if !c.Enabled {
			continue
		}
		switch in.Protocol {
		case "vless":
			u := map[string]any{"name": c.Name, "uuid": c.Credential}
			// flow（xtls-rprx-vision）是 vless 的用户级参数，3x-ui 导出的
			// vision 入站不带它客户端会退回普通 TLS，性能差一截
			if flow := core.Field(in.Settings, "flow"); flow != "" {
				u["flow"] = flow
			}
			users = append(users, u)
		case "vmess":
			users = append(users, map[string]any{"name": c.Name, "uuid": c.Credential})
		case "trojan", "hysteria2", "anytls":
			users = append(users, map[string]any{"name": c.Name, "password": c.Credential})
		case "tuic":
			// TUIC 的认证是 uuid + password（v5），只给 password 会被拒收
			// （missing uuid for user N）
			users = append(users, map[string]any{
				"name": c.Name, "uuid": c.Credential, "password": c.Credential,
			})
		case "mixed", "socks", "http":
			// sing-box 的 socks/mixed/http 用户只有 username/password 两个字段，
			// 多余的 name 会被严格校验拒收（unknown field "name"）。
			// 凭据在面板里存成 "user:pass"，这里必须拆开。
			u, p := core.SplitUserPass(c.Credential, c.Name)
			users = append(users, map[string]any{"username": u, "password": p})
		case "direct":
			// sing-box 的 direct 入站 = 端口转发，没有用户概念
		case "shadowsocks":
			// shadowsocks 的密码在入站级别（下方统一设置），不进 users 数组
		default:
			return nil, fmt.Errorf("protocol %q not supported by sing-box renderer", in.Protocol)
		}
	}
	if len(users) > 0 {
		obj["users"] = users
	}
	if in.Protocol == "shadowsocks" {
		method := core.Field(in.Settings, "method")
		if method == "" {
			method = "aes-256-gcm"
		}
		if len(iw.Clients) > 0 {
			obj["password"] = iw.Clients[0].Credential
		}
		obj["method"] = method
	}

	if in.Protocol == "direct" {
		// sing-box 的 direct 入站：override_address / override_port 就是
		// xray dokodemo-door 的 address / port
		if a := core.Field(in.Settings, "dd_address"); a != "" {
			obj["override_address"] = a
		}
		if p := core.FieldInt(in.Settings, "dd_port"); p > 0 {
			obj["override_port"] = p
		}
		if n := core.Field(in.Settings, "dd_network"); n != "" {
			obj["network"] = n
		}
	}

	// transport
	// hysteria2/tuic/anytls 是自带传输的协议（QUIC / 自定义），
	// 没有 transport 字段；把表单里的 udp 或 tcp 原样写进去会被
	// 严格校验拒收（unknown field "transport"）。
	if !singboxHasTransport(in.Protocol) {
		// 跳过
	} else if in.Transport != "" && in.Transport != "tcp" && in.Transport != "udp" {
		tr := map[string]any{}
		switch in.Transport {
		case "ws":
			tr["type"] = "ws"
			if p := core.Field(in.Settings, "path"); p != "" {
				tr["path"] = p
			}
			if h := core.Field(in.Settings, "ws_host"); h != "" {
				tr["headers"] = map[string]any{"Host": h}
			}
		case "grpc":
			tr["type"] = "grpc"
			if sn := core.Field(in.Settings, "service_name"); sn != "" {
				tr["service_name"] = sn
			}
		case "h2":
			// sing-box 把 HTTP/2 传输叫 http（不是 h2）
			tr["type"] = "http"
			if p := core.Field(in.Settings, "path"); p != "" {
				tr["path"] = p
			}
			if h := core.Field(in.Settings, "ws_host"); h != "" {
				tr["host"] = []string{h}
			}
		case "httpupgrade":
			tr["type"] = "httpupgrade"
			if p := core.Field(in.Settings, "path"); p != "" {
				tr["path"] = p
			}
			if h := core.Field(in.Settings, "ws_host"); h != "" {
				tr["host"] = h
			}
		case "quic":
			// sing-box 的 quic 传输必须跑在 TLS 上（否则启动直接 FATAL: quic: TLS required）
			if in.TLS != "tls" {
				return nil, fmt.Errorf("sing-box 的 quic 传输必须配 TLS：请把 TLS 设为 tls 并填好证书，或改用 ws/grpc 传输")
			}
			tr["type"] = "quic"
		default:
			// kcp / xhttp 在 sing-box 里没有对应实现。硬写会得到
			// "unknown transport type"，不如在这里说清楚。
			return nil, fmt.Errorf("sing-box 不支持传输 %q（可选 tcp/ws/grpc/h2/httpupgrade/quic）；如需该传输请改用 xray 内核", in.Transport)
		}
		obj["transport"] = tr
	}

	// TLS
	// hysteria2 / tuic / anytls 在 sing-box 里**强制** TLS（QUIC 本身跑在
	// TLS 上）。TLS 选成 none / reality 时渲染器不写 tls 段，sing-box 的
	// check 会抛一句英文 `initialize inbound[0]: TLS required`；更麻烦的是
	// 这条错误出现在「应用」时，用户很难对上号。这里提前拦下并说清楚。
	if singboxTLSOnly(in.Protocol) && in.TLS != "tls" {
		return nil, fmt.Errorf("%s 在 sing-box 中必须使用 TLS：请把 TLS 设为 tls 并填写证书路径与私钥路径（不支持 reality / 无 TLS）", in.Protocol)
	}
	switch in.TLS {
	case "tls":
		tls := map[string]any{"enabled": true}
		if sn := core.Field(in.Settings, "server_name"); sn != "" {
			tls["server_name"] = sn
		}
		if alpn := core.FieldList(in.Settings, "alpn"); len(alpn) > 0 {
			tls["alpn"] = alpn
		} else if in.Protocol == "tuic" || in.Protocol == "hysteria2" {
			// QUIC 类协议的 ALPN 就是 h3，不写时 sing-box 服务端不分发 ALPN，
			// 客户端（我们自己导出的、以及 mihomo 的）会报
			// `tls: server did not select an ALPN protocol` / `no application protocol`。
			tls["alpn"] = []any{"h3"}
		}
		if cp := core.Field(in.Settings, "certificate_path"); cp != "" {
			tls["certificate_path"] = cp
		}
		if kp := core.Field(in.Settings, "key_path"); kp != "" {
			tls["key_path"] = kp
		}
		// sing-box 只认文件路径，不认内联 PEM。JSON 导入会自动把 PEM 落盘，
		// 走到这里说明是手工填的 settings，得说清楚怎么改。
		if _, has := tls["certificate_path"]; !has && core.Field(in.Settings, "certificate_pem") != "" {
			return nil, fmt.Errorf("sing-box 只支持证书文件路径（不支持内联 PEM）：请把证书写到磁盘并填写路径，或改用 xray 内核")
		}
		// 这些协议在 sing-box 里 TLS 是强制的，没证书只会得到
		// "missing certificate" 这种内核内部报错，这里提前说清楚。
		if singboxRequiresCert(in.Protocol) {
			if _, hasCert := tls["certificate_path"]; !hasCert {
				return nil, fmt.Errorf("%s 入站必须配置 TLS 证书：请填写证书路径与私钥路径（或先用面板 ACME 签发）", in.Protocol)
			}
			// 只填证书不填私钥时 sing-box check 会报 `missing key`，
			// 同样是一句指不到表单字段的英文；这里点名字段。
			if _, hasKey := tls["key_path"]; !hasKey {
				return nil, fmt.Errorf("%s 入站填了证书路径但缺少私钥路径（key_path），请一并填写", in.Protocol)
			}
		}
		obj["tls"] = tls
	case "reality":
		priv := core.Field(in.Settings, "private_key")
		if priv == "" {
			return nil, fmt.Errorf("Reality 入站缺少服务端私钥（private_key）：请在入站编辑里点「生成密钥对」后保存")
		}
		// 握手目标必须与 xray 渲染器用同一套推导：面板里同一个入站经常是
		// 「先按 xray 配好现实，再一键切到 sing-box」，只在一边认字段就会
		// 渲染出 handshake.server="" 的配置——sing-box check 不拦空值，
		// 面板显示已启用，客户端却永远握不上手。
		hs, hp := core.RealityDestParts(in)
		if hs == "" {
			return nil, fmt.Errorf("Reality 入站的握手目标为空：请在入站里填写 handshake_server（或 dest），例如 www.apple.com:443")
		}
		reality := map[string]any{
			"enabled":     true,
			"handshake":   map[string]any{"server": hs, "server_port": hp},
			"private_key": priv,
		}
		// sing-box 的 short_id 是字符串数组（1.12+）；只配空短 ID 时不写，
		// 写 [""] 会被校验拒收
		if sids := core.ShortIDs(in.Settings); len(sids) > 0 && !(len(sids) == 1 && sids[0] == "") {
			reality["short_id"] = sids
		}
		// tls.server_name 在 sing-box 的 REALITY 服务端上是**必填**的，缺了它
		// 内核照样启动、端口照样监听、`sing-box check` 也过，但**每个客户端都
		// 在握手阶段被拒**：服务端日志只有一句
		// `TLS handshake: REALITY: processed invalid connection`，
		// 客户端收到的是回落目标的真证书（xray 报
		// `REALITY: received real certificate`）。
		//
		// 这一项只在 sing-box 上会漏：xray 的 REALITY 用 serverNames 列表，
		// 根本没有 tls.server_name 这个字段，所以照着 xray 的字段写就会丢掉它。
		// 实测（sing-box 1.14.4，同一对密钥、同一个 short_id、同一个握手目标，
		// 只差这一项）：不加 → 握手失败；加上 → 立刻 204 通。
		//
		// 取值与 xray 的 serverNames 对齐：server_names 第一个 → server_name →
		// 握手目标主机名。客户端发来的 SNI 必须是服务端认得的那个，
		// 而面板导出的链接取的也是这三个来源里最靠前的同一个。
		sni := ""
		if names := core.FieldList(in.Settings, "server_names"); len(names) > 0 {
			sni = strings.TrimSpace(names[0])
		}
		if sni == "" {
			sni = strings.TrimSpace(core.Field(in.Settings, "server_name"))
		}
		if sni == "" {
			sni = hs
		}
		obj["tls"] = map[string]any{"enabled": true, "server_name": sni, "reality": reality}
	}
	return obj, nil
}

// singboxHasTransport 判断该协议是否支持 transport 字段。
// hysteria2/tuic/anytls 自带传输层，写入 transport 会被严格校验拒收。
func singboxHasTransport(protocol string) bool {
	switch protocol {
	case "vless", "vmess", "trojan", "shadowsocks":
		return true
	}
	return false
}

// singboxRequiresCert 判断该协议在 sing-box 中是否强制要求证书。
func singboxRequiresCert(protocol string) bool {
	switch protocol {
	case "anytls", "hysteria2", "tuic":
		return true
	}
	return false
}

// singboxTLSOnly 判断该协议是否只接受标准 TLS（none / reality 都不成立）。
// 与 singboxRequiresCert 同一组协议：QUIC 类协议本身就跑在 TLS 上。
func singboxTLSOnly(protocol string) bool {
	return singboxRequiresCert(protocol)
}
