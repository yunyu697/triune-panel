package link

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strconv"
	"strings"
)

// ErrTransport 表示协议本身能导出，只是这个传输在目标内核的客户端里没有
// 对应表示（mihomo 没有 httpupgrade/xhttp，sing-box 没有 xhttp）。
//
// 单独分出来是为了让上层能给出准确的话：说成「协议不支持」会把用户引到
// 换协议上去，实际只要换传输就行。
var ErrTransport = errors.New("传输无法导出为客户端节点")

// GenLink 由节点结构生成分享链接（订阅输出用）。
func GenLink(n *Node) string {
	switch n.Protocol {
	case "vless", "trojan", "tuic":
		q := urlValues(n)
		if n.Protocol == "vless" {
			// encryption 是 vless 链接的标准参数。3x-ui / v2rayN 生成的都是
			// `encryption=none`，缺了它有些客户端直接判链接非法（NekoBox 报
			// "invalid vless link"），而它对我们永远只能是 none。
			if q.Get("encryption") == "" {
				q.Set("encryption", "none")
			}
			if n.Extra["flow"] != nil {
				q.Set("flow", fmt.Sprint(n.Extra["flow"]))
			}
		}
		// REALITY 必须带 uTLS 指纹：服务端按 ClientHello 的指纹判定，
		// 不带 fp 的客户端（尤其 mihomo）发出去的是普通 Go TLS 握手，直接被拒。
		if n.Security == "reality" && q.Get("fp") == "" {
			q.Set("fp", "chrome")
		}
		cred := url.User(n.Cred)
		if n.Protocol == "tuic" {
			// tuic 的 userinfo 是 uuid:password 两段；用 url.User 塞带冒号的字符串
			// 会被转义成 uuid%3Apass，客户端会把整串当成 uuid。
			uuid, pass := TuicCred(n.Cred)
			cred = url.UserPassword(uuid, pass)
		}
		if n.Insecure {
			// 参数名按客户端约定分两套：hysteria2/tuic/anytls 用 insecure，
			// vless/trojan 用 allowInsecure（v2rayN / NekoBox 认这个）。
			if n.Protocol == "tuic" || n.Protocol == "anytls" {
				q.Set("insecure", "1")
			} else {
				q.Set("allowInsecure", "1")
			}
		}
		u := url.URL{
			Scheme:   n.Protocol,
			User:     cred,
			Host:     joinHostPort(n.Host, n.Port),
			RawQuery: q.Encode(),
			Fragment: n.Name,
		}
		return u.String()
	case "hysteria2":
		q := urlValues(n)
		// 自签证书：链接必须带 insecure=1。不带的表现是「客户端导入成功、一连接就失败」，
		// 客户端只说 TLS 失败，用户根本对不上「证书是自签的」这件事。
		if n.Insecure {
			q.Set("insecure", "1")
		}
		u := url.URL{
			Scheme:   "hysteria2",
			User:     url.User(n.Cred),
			Host:     joinHostPort(n.Host, n.Port),
			RawQuery: q.Encode(),
			Fragment: n.Name,
		}
		return u.String()
	case "vmess":
		return genVmess(n)
	case "shadowsocks":
		return genSS(n)
	}
	return ""
}

func urlValues(n *Node) url.Values {
	q := url.Values{}
	if n.Security == "tls" || n.Security == "reality" {
		q.Set("security", n.Security)
	} else if n.Security != "none" && n.Security != "" {
		q.Set("security", n.Security)
	}
	if n.SNI != "" {
		q.Set("sni", n.SNI)
	}
	if n.Network != "" && n.Network != "tcp" {
		q.Set("type", n.Network)
	}
	if n.Path != "" {
		q.Set("path", n.Path)
	}
	for k, v := range n.Extra {
		if s, ok := v.(string); ok && s != "" {
			q.Set(k, s)
		}
	}
	return q
}

func genVmess(n *Node) string {
	payload := map[string]any{
		"v":    "2",
		"ps":   n.Name,
		"add":  n.Host,
		"port": strconv.Itoa(n.Port),
		"id":   n.Cred,
		"net":  n.Network,
		"tls":  n.Security,
	}
	if n.Path != "" {
		payload["path"] = n.Path
	}
	if n.SNI != "" {
		payload["sni"] = n.SNI
		payload["host"] = n.SNI
	}
	data, _ := json.Marshal(payload)
	return "vmess://" + base64.StdEncoding.EncodeToString(data)
}

func genSS(n *Node) string {
	method, _ := n.Extra["method"].(string)
	if method == "" {
		method = "aes-256-gcm"
	}
	userInfo := base64.RawURLEncoding.EncodeToString([]byte(method + ":" + n.Cred))
	return fmt.Sprintf("ss://%s@%s#%s", userInfo, joinHostPort(n.Host, n.Port), url.PathEscape(n.Name))
}

// ToClash 把节点转换为 clash/mihomo 代理配置对象。
func ToClash(n *Node) (map[string]any, error) {
	name := n.Name
	if name == "" {
		name = n.Host + ":" + strconv.Itoa(n.Port)
	}
	switch n.Protocol {
	case "vless":
		p := map[string]any{
			"name": name, "type": "vless", "server": n.Host, "port": n.Port,
			"uuid": n.Cred, "udp": true,
		}
		applyTLS(p, n)
		if err := applyNet(p, n); err != nil {
			return nil, err
		}
		if f, ok := n.Extra["flow"].(string); ok && f != "" {
			p["flow"] = f
		}
		return p, nil
	case "vmess":
		p := map[string]any{
			"name": name, "type": "vmess", "server": n.Host, "port": n.Port,
			"uuid": n.Cred, "alterId": 0, "cipher": "auto", "udp": true,
		}
		applyTLS(p, n)
		if err := applyNet(p, n); err != nil {
			return nil, err
		}
		return p, nil
	case "trojan":
		p := map[string]any{
			"name": name, "type": "trojan", "server": n.Host, "port": n.Port,
			"password": n.Cred, "udp": true,
		}
		if n.SNI != "" {
			p["sni"] = n.SNI
		}
		// Reality 的 Trojan 出站和 VLESS 一样需要公钥 / 短 ID / uTLS 指纹。
		// 不能复用 applyTLS：它写的是 servername（VLESS/VMess 的字段），
		// 而 Clash 的 Trojan 用 sni，上面已经单独写了。这里只补 Reality 段。
		// 少了这三样，mihomo 用普通 ClientHello 去握 Reality 服务端，握手被拒，
		// 表现是节点能加载、一连就超时/502，而同机 VLESS+Reality 节点却正常。
		if n.Security == "reality" {
			p["reality-opts"] = map[string]any{
				"public-key": str(n.Extra["pbk"]),
				"short-id":   str(n.Extra["sid"]),
			}
			fp := str(n.Extra["fp"])
			if fp == "" {
				fp = "chrome"
			}
			p["client-fingerprint"] = fp
		}
		if err := applyNet(p, n); err != nil {
			return nil, err
		}
		return p, nil
	case "shadowsocks":
		method := str(n.Extra["method"])
		if method == "" {
			method = "aes-256-gcm"
		}
		return map[string]any{
			"name": name, "type": "ss", "server": n.Host, "port": n.Port,
			"cipher": method, "password": n.Cred, "udp": true,
		}, nil
	case "hysteria2":
		p := map[string]any{
			"name": name, "type": "hysteria2", "server": n.Host, "port": n.Port,
			"password": n.Cred,
		}
		if n.SNI != "" {
			p["sni"] = n.SNI
		}
		if n.Insecure {
			p["skip-cert-verify"] = true
		}
		return p, nil
	case "tuic":
		uuid, pass := TuicCred(n.Cred)
		p := map[string]any{
			"name": name, "type": "tuic", "server": n.Host, "port": n.Port,
			"uuid": uuid, "password": pass, "udp": true,
		}
		if n.SNI != "" {
			p["sni"] = n.SNI
		}
		if n.Insecure {
			p["skip-cert-verify"] = true
		}
		return p, nil
	}
	return nil, fmt.Errorf("unsupported protocol %q for clash export", n.Protocol)
}

// ToSingboxOutbound 把节点转换为 sing-box outbound 对象。
func ToSingboxOutbound(n *Node) (map[string]any, error) {
	name := n.Name
	if name == "" {
		name = n.Host + ":" + strconv.Itoa(n.Port)
	}
	switch n.Protocol {
	case "vless":
		o := map[string]any{
			"type": "vless", "tag": name, "server": n.Host, "server_port": n.Port,
			"uuid": n.Cred,
		}
		applyTLSOut(o, n)
		if err := applyNetOut(o, n); err != nil {
			return nil, err
		}
		if f, ok := n.Extra["flow"].(string); ok && f != "" {
			o["flow"] = f
		}
		return o, nil
	case "vmess":
		// 加密方式写死 aes-128-gcm，不写 auto。
		// sing-box 的 auto 与 xray 的 auto 不是一回事：xray 服务端收到 sing-box 发来的
		// auto 会直接按 `unknown security type: UNKNOWN` 拒掉（见真连接矩阵里的
		// xray/vmess 格子），面板自己的 sing-box 服务端却能收——只测单内核永远发现不了。
		o := map[string]any{
			"type": "vmess", "tag": name, "server": n.Host, "server_port": n.Port,
			"uuid": n.Cred, "security": "aes-128-gcm",
		}
		applyTLSOut(o, n)
		if err := applyNetOut(o, n); err != nil {
			return nil, err
		}
		return o, nil
	case "trojan":
		o := map[string]any{
			"type": "trojan", "tag": name, "server": n.Host, "server_port": n.Port,
			"password": n.Cred,
		}
		applyTLSOut(o, n)
		if err := applyNetOut(o, n); err != nil {
			return nil, err
		}
		return o, nil
	case "shadowsocks":
		method := str(n.Extra["method"])
		if method == "" {
			method = "aes-256-gcm"
		}
		return map[string]any{
			"type": "shadowsocks", "tag": name, "server": n.Host, "server_port": n.Port,
			"method": method, "password": n.Cred,
		}, nil
	case "hysteria2":
		o := map[string]any{
			"type": "hysteria2", "tag": name, "server": n.Host, "server_port": n.Port,
			"password": n.Cred,
		}
		applyTLSOut(o, n)
		return o, nil
	case "tuic":
		uuid, pass := TuicCred(n.Cred)
		o := map[string]any{
			"type": "tuic", "tag": name, "server": n.Host, "server_port": n.Port,
			"uuid": uuid, "password": pass,
		}
		applyTLSOut(o, n)
		return o, nil
	}
	return nil, fmt.Errorf("unsupported protocol %q for sing-box export", n.Protocol)
}

func applyTLS(p map[string]any, n *Node) {
	if n.Security == "tls" || n.Security == "reality" {
		p["tls"] = true
		if n.SNI != "" {
			p["servername"] = n.SNI
		}
		// 自签证书：mihomo 认 skip-cert-verify，不认 insecure。
		if n.Insecure && n.Security != "reality" {
			p["skip-cert-verify"] = true
		}
		if n.Security == "reality" {
			p["reality-opts"] = map[string]any{
				"public-key": str(n.Extra["pbk"]),
				"short-id":   str(n.Extra["sid"]),
			}
			// REALITY 必须走 uTLS：服务端按 ClientHello 的指纹判定客户端
			// 是不是"真的浏览器"。mihomo 不写这一项时用的是普通 Go TLS，
			// 握手会直接被服务端丢掉——表现就是节点能加载、一连就超时/重置，
			// 而同一条链接用 v2rayN（默认 fp=chrome）却是通的。
			// 这是「mihomo 不通、3x-ui 的节点通」最典型的成因：3x-ui 生成的
			// 客户端配置里永远带着 client-fingerprint。
			fp := str(n.Extra["fp"])
			if fp == "" {
				fp = "chrome"
			}
			p["client-fingerprint"] = fp
		}
	}
}

// applyNet 写入 clash/mihomo 侧的传输字段。
//
// 返回 error 表示这个传输在 mihomo 的客户端里没有对应表示。**不要**在那种
// 情况下静默地什么都不写——不写 network 等于 tcp，而服务端明明在用 xhttp /
// httpupgrade，客户端按 tcp 连过去必然握手失败，表现是「节点能加载、一连就不通」，
// 且客户端和服务端日志都不指向真正的原因。宁可让调用方跳过这个节点并告诉用户。
func applyNet(p map[string]any, n *Node) error {
	switch n.Network {
	case "", "tcp", "raw":
		return nil
	case "ws":
		p["network"] = "ws"
		ws := map[string]any{}
		if n.Path != "" {
			ws["path"] = n.Path
		}
		// 前置 CDN 时服务端按 Host 头分流（入站的 ws_host）。丢了它，
		// 客户端握手带的是 IP，CDN 直接回 404，看起来像"节点不通"。
		if h := str(n.Extra["host"]); h != "" {
			ws["headers"] = map[string]any{"Host": h}
		}
		p["ws-opts"] = ws
		return nil
	case "grpc":
		p["network"] = "grpc"
		if sn := str(n.Extra["serviceName"]); sn != "" {
			p["grpc-opts"] = map[string]any{"grpc-service-name": sn}
		}
		return nil
	case "h2", "http":
		// mihomo 的 h2 是「HTTP/2 承载」，host 必须是数组
		p["network"] = "h2"
		h2 := map[string]any{}
		if n.Path != "" {
			h2["path"] = n.Path
		}
		if h := str(n.Extra["host"]); h != "" {
			h2["host"] = []any{h}
		}
		p["h2-opts"] = h2
		return nil
	}
	return fmt.Errorf("%w: mihomo 不支持 %s 传输的客户端节点", ErrTransport, n.Network)
}

func applyTLSOut(o map[string]any, n *Node) {
	// 自签证书必须显式允许：sing-box 客户端不给 insecure 时一律按系统根证书校验。
	if n.Security == "tls" || n.Security == "reality" {
		tls := map[string]any{"enabled": true}
		if n.SNI != "" {
			tls["server_name"] = n.SNI
		}
		if n.Insecure {
			// 只对 TLS 生效；reality 用的是公钥自证，不该带这个。
			if n.Security != "reality" {
				tls["insecure"] = true
			}
		}
		if n.Security == "reality" {
			tls["reality"] = map[string]any{
				"enabled":    true,
				"public_key": str(n.Extra["pbk"]),
				"short_id":   str(n.Extra["sid"]),
			}
			// sing-box 的 reality 客户端要求 uTLS
			tls["utls"] = map[string]any{"enabled": true, "fingerprint": "chrome"}
		}
		// tuic / hysteria2 走 QUIC，ALPN 必须是 h3。
		// 不写的话：sing-box 服务端不校验，mihomo 服务端直接 remote alert
		// `tls: no application protocol`——同一份导出在两种服务端上表现不同。
		if n.Protocol == "tuic" || n.Protocol == "hysteria2" {
			tls["alpn"] = []any{"h3"}
		}
		o["tls"] = tls
	}
}

// applyNetOut 写入 sing-box 侧的 transport 字段，约定同 applyNet：
// 表示不出来的传输必须报错，不能退化成 tcp。
func applyNetOut(o map[string]any, n *Node) error {
	switch n.Network {
	case "", "tcp", "raw":
		return nil
	case "ws":
		tr := map[string]any{"type": "ws"}
		if n.Path != "" {
			tr["path"] = n.Path
		}
		if h := str(n.Extra["host"]); h != "" {
			tr["headers"] = map[string]any{"Host": h}
		}
		o["transport"] = tr
		return nil
	case "grpc":
		tr := map[string]any{"type": "grpc"}
		if sn := str(n.Extra["serviceName"]); sn != "" {
			tr["service_name"] = sn
		}
		o["transport"] = tr
		return nil
	case "httpupgrade":
		tr := map[string]any{"type": "httpupgrade"}
		if n.Path != "" {
			tr["path"] = n.Path
		}
		if h := str(n.Extra["host"]); h != "" {
			tr["host"] = h
		}
		o["transport"] = tr
		return nil
	case "h2", "http":
		// sing-box 的 http 传输在配了 TLS 时就是 h2
		tr := map[string]any{"type": "http"}
		if n.Path != "" {
			tr["path"] = n.Path
		}
		if h := str(n.Extra["host"]); h != "" {
			tr["host"] = []any{h}
		}
		o["transport"] = tr
		return nil
	case "quic":
		o["transport"] = map[string]any{"type": "quic"}
		return nil
	}
	return fmt.Errorf("%w: sing-box 不支持 %s 传输的客户端节点", ErrTransport, n.Network)
}

func str(v any) string {
	if s, ok := v.(string); ok {
		return s
	}
	return ""
}

func joinHostPort(host string, port int) string {
	if strings.Contains(host, ":") && !strings.HasPrefix(host, "[") {
		return "[" + host + "]:" + strconv.Itoa(port)
	}
	return host + ":" + strconv.Itoa(port)
}
