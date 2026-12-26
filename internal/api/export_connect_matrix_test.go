package api

import (
	"crypto/ecdh"
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"triune/internal/kernels"

	"triune/internal/certmgr"
	"triune/internal/core"
	"triune/internal/core/mihomo"
	"triune/internal/core/singbox"
	"triune/internal/core/xray"
	"triune/internal/link"
	"triune/internal/model"
)

// 导出连通矩阵：把「入站能配出来的组合」枚举成格子，逐格起真服务端 + 真客户端连一次。
//
// 为什么不是「挑几个协议测一下」：上一轮就是这么漏的——hysteria2 修好了，tuic 同一处
// 凭据装配还错着。缺陷不长在协议上，长在**导出函数与渲染器的接头处**；只要格子没被
// 走过，接头错了就没人知道。所以这里的口径是「格子总数可数」：
//
//	通 = 服务端用面板渲染器生成、客户端用面板导出函数生成，经 SOCKS 取到本地 HTTP 200
//	未覆盖 = 写明为什么测不了（不是没测）
//	红 = 真缺陷
//
// 每次跑完打印一张表，表上「未覆盖」的格子就是下次要补的对象，而不是一句「大概没问题」。

type connCell struct {
	core      string // singbox / xray / mihomo：谁当服务端
	proto     string
	transport string
	tls       string // none / tls / reality
	extra     string // 额外的 settings 片段（"k":v 形式，不含大括号）
	cred      string
	udp       bool
	// clientCore 为空表示用面板导出的 sing-box 出站；"xray" 表示用 xray 原生客户端
	// 按同一份导出参数（SNI / pbk / sid）连接——用来区分「导出参数错」和「客户端实现不兼容」。
	clientCore string
	// skip 非空表示这个格子目前测不了，值就是理由。留空才真跑。
	skip string
}

func connMatrix() []connCell {
	const uuid = "11111111-2222-3333-4444-555555555555"
	const pass = "matrix-pass-1"
	return []connCell{
		// ---- sing-box 服务端：vless 的五种传输 ----
		{core: "singbox", proto: "vless", transport: "tcp", tls: "tls", cred: uuid},
		{core: "singbox", proto: "vless", transport: "tcp", tls: "none", cred: uuid},
		{core: "singbox", proto: "vless", transport: "ws", tls: "tls", extra: `"path":"/ws"`, cred: uuid},
		{core: "singbox", proto: "vless", transport: "grpc", tls: "tls", extra: `"service_name":"gsvc"`, cred: uuid},
		{core: "singbox", proto: "vless", transport: "httpupgrade", tls: "tls", extra: `"path":"/hu"`, cred: uuid},
		{core: "singbox", proto: "vless", transport: "h2", tls: "tls", extra: `"path":"/h2"`, cred: uuid},
		// ---- sing-box：vmess / trojan ----
		{core: "singbox", proto: "vmess", transport: "tcp", tls: "tls", cred: uuid},
		{core: "singbox", proto: "vmess", transport: "ws", tls: "tls", extra: `"path":"/ray"`, cred: uuid},
		{core: "singbox", proto: "vmess", transport: "grpc", tls: "tls", extra: `"service_name":"gsvc"`, cred: uuid},
		{core: "singbox", proto: "vmess", transport: "httpupgrade", tls: "tls", extra: `"path":"/hu"`, cred: uuid},
		{core: "singbox", proto: "trojan", transport: "tcp", tls: "tls", cred: pass},
		{core: "singbox", proto: "trojan", transport: "ws", tls: "tls", extra: `"path":"/ws"`, cred: pass},
		{core: "singbox", proto: "trojan", transport: "grpc", tls: "tls", extra: `"service_name":"gsvc"`, cred: pass},
		// ---- sing-box：自带传输层的 ----
		{core: "singbox", proto: "shadowsocks", tls: "none", extra: `"method":"aes-256-gcm"`, cred: pass},
		{core: "singbox", proto: "hysteria2", tls: "tls", cred: pass, udp: true},
		{core: "singbox", proto: "tuic", tls: "tls", cred: uuid, udp: true},

		// ---- xray 服务端：同一套导出函数，换渲染器 ----
		{core: "xray", proto: "vless", transport: "tcp", tls: "tls", cred: uuid},
		{core: "xray", proto: "vless", transport: "ws", tls: "tls", extra: `"path":"/ray"`, cred: uuid},
		{core: "xray", proto: "vless", transport: "grpc", tls: "tls", extra: `"service_name":"gsvc"`, cred: uuid},
		{core: "xray", proto: "vless", transport: "httpupgrade", tls: "tls", extra: `"path":"/hu"`, cred: uuid},
		{core: "xray", proto: "vmess", transport: "tcp", tls: "tls", cred: uuid},
		{core: "xray", proto: "vmess", transport: "ws", tls: "tls", extra: `"path":"/ray"`, cred: uuid},
		{core: "xray", proto: "trojan", transport: "tcp", tls: "tls", cred: pass},
		{core: "xray", proto: "trojan", transport: "ws", tls: "tls", extra: `"path":"/ray"`, cred: pass},
		{core: "xray", proto: "shadowsocks", tls: "none", extra: `"method":"aes-256-gcm"`, cred: pass},
		// REALITY：客户端要拿服务端私钥算出的公钥，服务端要一个真实站点去「借证书」。
		// Xray ≥26.9.9 的 REALITY 服务端只认带 X25519MLKEM768 的 ClientHello，
		// sing-box / mihomo 客户端都会带不上，所以同一格分两种客户端测：
		// 一种是 xray 原生客户端（证明导出参数本身对），一种是面板导出的 sing-box 出站。
		{core: "xray", proto: "vless", transport: "tcp", tls: "reality", cred: uuid, clientCore: "xray"},
		{core: "singbox", proto: "vless", transport: "tcp", tls: "reality", cred: uuid},
		{core: "xray", proto: "vless", transport: "tcp", tls: "reality", cred: uuid,
			skip: "Xray ≥26.9.9 的 REALITY 只收带 X25519MLKEM768 的 ClientHello；sing-box 1.14.4 会把它剥掉，mihomo 1.19.34 加 support-x25519mlkem768 也仍被拒（实测）——上游不兼容，不是导出参数的问题（同参数 xray 客户端可连）"},

		// ---- 明确测不了的格子：写理由，不假装覆盖 ----
		{core: "singbox", proto: "anytls", tls: "tls", cred: pass, skip: "面板的可导出协议清单里没有 anytls，界面上没有导出入口；先补导出再谈连通"},
		{core: "xray", proto: "vless", transport: "xhttp", tls: "tls", cred: uuid, skip: "xray 26 的 xhttp 传输在 sing-box 客户端里没有对应实现，我们的出站表达不出来"},
		{core: "xray", proto: "vmess", transport: "kcp", tls: "none", cred: uuid, skip: "kcp 传输 sing-box 客户端不支持"},
		// ---- mihomo 服务端：面板同样能用 mihomo 内核服务入站（无 vless / reality） ----
		{core: "mihomo", proto: "vmess", transport: "tcp", tls: "tls", cred: uuid},
		{core: "mihomo", proto: "trojan", transport: "tcp", tls: "tls", cred: pass},
		{core: "mihomo", proto: "shadowsocks", tls: "none", extra: `"method":"aes-256-gcm"`, cred: pass},
		{core: "mihomo", proto: "hysteria2", tls: "tls", cred: pass, udp: true},
		{core: "mihomo", proto: "tuic", tls: "tls", cred: uuid, udp: true},
	}
}

func TestExportConnectMatrix(t *testing.T) {
	bin := singboxBin(t)
	certPath, keyPath := ensureSelfSigned(t)

	var pass, fail, skip int
	var fails, skips []string
	for _, c := range connMatrix() {
		name := fmt.Sprintf("%s/%s/%s+%s", c.core, c.proto, trOrTCP(c.transport), c.tls)
		if c.clientCore == "xray" {
			name += "(xray客户端)"
		}
		if c.skip != "" {
			skip++
			skips = append(skips, name+"  ← "+c.skip)
			continue
		}
		err := runConnCell(t, bin, c, certPath, keyPath)
		if errors.Is(err, errNoEgress) {
			skip++
			skips = append(skips, name+"  ← 本机无公网直连")
			continue
		}
		if errors.Is(err, errKernelMissing) {
			// 缺内核是「没测到」，不是「测了不通」：前者进未覆盖，后者才是失败。
			skip++
			skips = append(skips, name+"  ← "+err.Error())
			continue
		}
		if err != nil {
			fail++
			fails = append(fails, name+"  ← "+err.Error())
			continue
		}
		pass++
	}
	t.Logf("导出连通矩阵：%d 格通过，%d 格失败，%d 格未覆盖", pass, fail, skip)
	for _, s := range skips {
		t.Logf("  未覆盖 %s", s)
	}
	for _, f := range fails {
		t.Errorf("  失败 %s", f)
	}
}

func runConnCell(t *testing.T, bin string, c connCell, certPath, keyPath string) error {
	t.Helper()
	var port int
	if c.udp {
		port = freeUDPPort(t)
	} else {
		port = connFreeTCPPort(t)
	}
	settings := tlsSettingsFor(t, c, certPath, keyPath)
	in := &model.Inbound{Name: c.proto, Core: c.core, Protocol: c.proto, Transport: c.transport,
		Port: port, TLS: c.tls, Settings: settings, Enabled: true}
	cl := &model.Client{Name: "c1", Enabled: true, Credential: c.cred}

	renderer, err := rendererFor(c.core)
	if err != nil {
		return err
	}
	srvCfg, err := renderer.Render([]core.InboundWithClients{{Inbound: in, Clients: []*model.Client{cl}}}, core.RenderOpts{})
	if err != nil {
		return fmt.Errorf("服务端渲染失败: %w", err)
	}
	n := (&Server{}).inboundToNode(in, cl, "127.0.0.1")
	cliBin := bin
	socksPort := connFreeTCPPort(t)
	var raw []byte
	if c.clientCore == "xray" {
		cliBin = os.Getenv("TRINE_XRAY_BIN")
		if cliBin == "" {
			return fmt.Errorf("%w：缺 TRINE_XRAY_BIN，无法起 xray 客户端", errKernelMissing)
		}
		raw, err = json.Marshal(xrayClientConfig(n, socksPort))
		if err != nil {
			return err
		}
	} else {
		out, err := link.ToSingboxOutbound(n)
		if err != nil {
			return fmt.Errorf("客户端节点导出失败: %w", err)
		}
		raw, err = json.Marshal(map[string]any{
			"log":       map[string]any{"level": "warn"},
			"inbounds":  []any{map[string]any{"type": "socks", "tag": "in", "listen": "127.0.0.1", "listen_port": socksPort}},
			"outbounds": []any{out},
		})
		if err != nil {
			return err
		}
	}
	srvBin := bin
	if c.core == "mihomo" {
		srvBin = os.Getenv("TRINE_MIHOMO_BIN")
		if srvBin == "" {
			return fmt.Errorf("%w：缺 TRINE_MIHOMO_BIN，无法起 mihomo 服务端", errKernelMissing)
		}
	}
	if c.tls == "reality" && !realityEgressReady() {
		return fmt.Errorf("%w", errNoEgress)
	}
	if c.core == "xray" {
		srvBin = os.Getenv("TRINE_XRAY_BIN")
		if srvBin == "" {
			return fmt.Errorf("%w：缺 TRINE_XRAY_BIN，无法起 xray 服务端", errKernelMissing)
		}
	}
	want := dialExpect{}
	if c.core == "xray" {
		// xray 的 freedom 会黑洞私网/保留地址，回环目标必然不通（与导出无关）。
		// 这一族改用公网字面 IP 当目标：服务端日志出现 accepted 就说明整条链通了。
		//
		// 判据不绑这个 IP 的响应——它自己会回 301、回空体或不发响应就关连接，
		// 拿它当判据会让同一份配置一次红一次绿。
		if !tcpReachable(net.JoinHostPort(xrayTargetAddr, "80")) {
			return fmt.Errorf("%w", errNoEgress)
		}
		want = dialExpect{url: "http://" + xrayTargetAddr + "/",
			forwardMarker: "accepted tcp:" + xrayTargetAddr + ":80"}
	}
	return dialThroughExpect(t, srvBin, cliBin, srvCfg, raw, port, c.udp, socksPort, want)
}

// realityDest 是 REALITY 借证书的目标：必须是真站点（证书由公共 CA 签发、TLS1.3 + h2）。
//
// 一开始用本机自建 TLS 服务当目标，客户端（sing-box 的 reality 走 Go x509 校验）会
// 报 `certificate is not standards compliant`——自签证书本来就过不了公共信任链，
// 那是测试目标的毛病，不是导出的毛病。真实现场里 dest 一定是真站点，测试就按真实现场来。
var realityDest = struct {
	host string
	port int
	sni  string
}{host: "1.1.1.1", port: 443, sni: "one.one.one.one"}

func tlsSettingsFor(t *testing.T, c connCell, certPath, keyPath string) string {
	var parts []string
	switch c.tls {
	case "tls":
		parts = append(parts,
			fmt.Sprintf(`"server_name":%q`, "hy2.local"),
			fmt.Sprintf(`"certificate_path":%q`, certPath),
			fmt.Sprintf(`"key_path":%q`, keyPath))
	case "reality":
		parts = append(parts,
			fmt.Sprintf(`"private_key":%q`, realityPrivateKeyFor(t)),
			fmt.Sprintf(`"handshake_server":%q`, realityDest.host),
			fmt.Sprintf(`"handshake_port":%d`, realityDest.port),
			fmt.Sprintf(`"server_names":["%s"]`, realityDest.sni),
			`"short_ids":["ab12",""]`)
	}
	if c.extra != "" {
		parts = append(parts, c.extra)
	}
	return "{" + strings.Join(parts, ",") + "}"
}

func trOrTCP(s string) string {
	if s == "" {
		return "tcp"
	}
	return s
}

type renderer interface {
	Render([]core.InboundWithClients, core.RenderOpts) ([]byte, error)
}

func rendererFor(coreName string) (renderer, error) {
	switch coreName {
	case "singbox":
		return &singbox.SingBox{}, nil
	case "xray":
		return &xray.Xray{}, nil
	case "mihomo":
		return &mihomo.Mihomo{}, nil
	}
	return nil, fmt.Errorf("未知内核 %q", coreName)
}

// realityPrivateKeyFor 现生成一对真 X25519 私钥。以前这里写死一串随机字符，
// xray 读到非法私钥直接退出，表现成「端口一直没人监听」，看起来像导出坏了。
func realityPrivateKeyFor(t *testing.T) string {
	t.Helper()
	key, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("生成 X25519 私钥失败: %v", err)
	}
	return base64.RawURLEncoding.EncodeToString(key.Bytes())
}

func singboxBin(t *testing.T) string {
	t.Helper()
	return kernels.Bin(t, "TRINE_SINGBOX_BIN")
}

func ensureSelfSigned(t *testing.T) (certPath, keyPath string) {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "certs")
	if _, err := certmgr.GenerateSelfSigned(dir, []string{"hy2.local"}, 3650, false); err != nil {
		t.Fatalf("生成自签证书失败: %v", err)
	}
	return filepath.Join(dir, "fullchain.pem"), filepath.Join(dir, "privkey.pem")
}

func dialThroughJSON(t *testing.T, bin string, srvCfg []byte, cliCfg map[string]any, port int, udp bool, socksPort int) error {
	t.Helper()
	raw, err := json.Marshal(cliCfg)
	if err != nil {
		return err
	}
	return dialThrough(t, bin, srvCfg, raw, port, udp, socksPort)
}

// xrayTargetAddr 是 xray 族用的公网目标字面 IP（freedom 不允许私网/回环）。
const xrayTargetAddr = "1.1.1.1"

// errKernelMissing 表示这一格缺内核、根本没跑起来。它与「跑起来但连不通」必须分开：
// 前者算未覆盖，后者才算失败，否则缺一个 xray 会把整张矩阵判红、把真缺陷一起淹掉。
var errKernelMissing = errors.New("缺内核，未覆盖")

var errNoEgress = errors.New("本机没有公网直连，这一格测不了（不是产品缺陷）")

func tcpReachable(addr string) bool {
	conn, err := net.DialTimeout("tcp", addr, 3*time.Second)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

// realityEgressReady 判断本机此刻能不能把 REALITY 的目标站点当成「真站点」用。
//
// 只测 TCP 不够：REALITY 要跟目标完成一次真 TLS 握手（借它的证书与 ALPN），
// 目标被限速时握手会卡上数秒，服务端随后走「伪装」分支，客户端就报
// reality verification failed —— 看起来像导出参数错，其实是到目标的链路不行。
// 所以这里要求握手在 5 秒内完成，超时就把这些格子记成「未覆盖」。
func realityEgressReady() bool {
	d := net.Dialer{Timeout: 5 * time.Second}
	conn, err := tls.DialWithDialer(&d, "tcp", net.JoinHostPort(realityDest.host, fmt.Sprint(realityDest.port)),
		&tls.Config{ServerName: realityDest.sni, InsecureSkipVerify: true})
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

// publicHTTPReady 已删：它用一次 HTTP 请求判断目标可用，而那个 IP 会不发响应就关连接，
// 于是整族被悄悄记成「未覆盖」——看着像本机没网，其实是判据绑了别人的响应。
// xray 族现在只要求 TCP 可达（tcpReachable），节点是否转发成立由服务端日志 accepted 判。

func envBin(key string) string {
	return os.Getenv(key)
}

// xrayClientConfig 用面板导出出来的节点参数拼一份 xray 原生客户端配置。
//
// 它只用来**区分**两种失败：导出参数本身错（xray 客户端也连不上），还是某个
// 客户端实现不认（xray 客户端能连）。真实用户链路仍是面板导出的 sing-box / Clash。
func xrayClientConfig(n *link.Node, socksPort int) map[string]any {
	pbk, _ := n.Extra["pbk"].(string)
	sid, _ := n.Extra["sid"].(string)
	return map[string]any{
		"log":      map[string]any{"loglevel": "warning"},
		"inbounds": []any{map[string]any{"listen": "127.0.0.1", "port": socksPort, "protocol": "socks", "settings": map[string]any{"udp": false}}},
		"outbounds": []any{map[string]any{
			"protocol": "vless",
			// Xray 26.12 起 outbound settings 由 `vnext` + `users` 数组改为扁平字段：
			// 旧写法在新内核上直接报 "settings.vnext has been removed"，加载即失败。
			"settings": map[string]any{
				"address": n.Host, "port": n.Port,
				"id": n.Cred, "encryption": "none",
			},
			"streamSettings": map[string]any{
				"network": "tcp", "security": "reality",
				"realitySettings": map[string]any{
					"serverName": n.SNI, "fingerprint": "chrome", "publicKey": pbk, "shortId": sid,
				},
			},
		}},
	}
}
