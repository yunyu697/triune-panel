package api

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"triune/internal/certmgr"
	"triune/internal/core"
	"triune/internal/core/singbox"
	"triune/internal/link"
	"triune/internal/model"
)

// 导出链路的最后一公里：客户端拿着我们导出的节点，**真的能不能连上**。
//
// 现场表现：入站建好、启用、应用、自检全绿（端口有监听、内核在跑、TLS 也握得上，
// 因为本机自检跳过证书校验），客户端一导入就断——只有一句 TLS 失败。
// 原因是服务端用的是自签证书，而导出的节点里没有任何一处说「允许不安全证书」。
// 这类缺陷不在配置里、不在几何里、也不在启动矩阵里：内核确实起来了，
// 只有「客户端视角」能看见。所以这条门禁不读断言字符串，而是起一个真客户端连一次。
//
// 覆盖范围是「面板能导出的全部协议」，不是只覆盖出过事的那一个：
// 同一个导出函数、同一条凭据装配路径，任何一个分支漏字段都长成同一个样子——
// 配置看着齐全，客户端连不上，日志里没有一句人话。
func TestExportedNodesConnect(t *testing.T) {
	bin := os.Getenv("TRINE_SINGBOX_BIN")
	if bin == "" {
		t.Skip("未设置 TRINE_SINGBOX_BIN，跳过真连接校验")
	}
	certDir := filepath.Join(t.TempDir(), "certs")
	if _, err := certmgr.GenerateSelfSigned(certDir, []string{"hy2.local"}, 3650, false); err != nil {
		t.Fatalf("生成自签证书失败: %v", err)
	}
	certPath := filepath.Join(certDir, "fullchain.pem")
	keyPath := filepath.Join(certDir, "privkey.pem")
	if !link.SelfSigned(certPath) {
		t.Fatal("自签证书判定失手：新生成的自签证书没有被认出来")
	}
	tlsSettings := fmt.Sprintf(`{"server_name":"hy2.local","certificate_path":%q,"key_path":%q}`, certPath, keyPath)
	withTLS := func(extra string) string {
		if extra == "" {
			return tlsSettings
		}
		return strings.TrimSuffix(tlsSettings, "}") + "," + extra + "}"
	}
	const uuid = "11111111-2222-3333-4444-555555555555"
	pass := "conn-pass-123"

	cases := []struct {
		name  string
		proto string
		udp   bool
		tls   bool
		set   string
		cred  string
	}{
		{name: "hysteria2", proto: "hysteria2", udp: true, tls: true, set: tlsSettings, cred: pass},
		{name: "tuic", proto: "tuic", udp: true, tls: true, set: tlsSettings, cred: uuid},
		{name: "vless-tls", proto: "vless", tls: true, set: tlsSettings, cred: uuid},
		{name: "trojan-tls", proto: "trojan", tls: true, set: tlsSettings, cred: pass},
		{name: "vmess-ws-tls", proto: "vmess", tls: true, set: withTLS(`"path":"/ray"`), cred: uuid},
		{name: "shadowsocks", proto: "shadowsocks", set: `{"method":"aes-256-gcm"}`, cred: pass},
	}
	for _, c := range cases {
		c := c
		t.Run(c.name, func(t *testing.T) {
			var port int
			if c.udp {
				port = freeUDPPort(t)
			} else {
				port = connFreeTCPPort(t)
			}
			tls := "none"
			if c.tls {
				tls = "tls"
			}
			in := &model.Inbound{Name: c.name, Core: "singbox", Protocol: c.proto,
				Port: port, TLS: tls, Settings: c.set}
			cl := &model.Client{Name: "c1", Enabled: true, Credential: c.cred}

			srvCfg, err := (&singbox.SingBox{}).Render([]core.InboundWithClients{{Inbound: in, Clients: []*model.Client{cl}}}, core.RenderOpts{})
			if err != nil {
				t.Fatalf("服务端渲染失败: %v", err)
			}
			n := (&Server{}).inboundToNode(in, cl, "127.0.0.1")
			if c.tls && !n.Insecure {
				t.Fatal("自签证书的入站没有标记 Insecure：导出的客户端节点不会允许不安全证书")
			}
			if !c.tls && n.Insecure {
				t.Fatal("没有 TLS 的入站被标成 Insecure")
			}
			// 链接参数按协议各自的写法核对：vmess 的分享链接是 base64 JSON，
			// 格式里没有「允许不安全」这一项，它靠的是导出页头那句说明 + 客户端手勾。
			if c.tls && c.proto != "vmess" {
				got := link.GenLink(n)
				if !strings.Contains(got, "insecure") && !strings.Contains(got, "allowInsecure") {
					t.Fatalf("导出的链接没带「允许不安全证书」，客户端会断在证书校验上：%s", got)
				}
			}
			// 我们自己的 sing-box 导出必须带上，与链接参数无关。
			if c.tls {
				out0, err := link.ToSingboxOutbound(n)
				if err != nil {
					t.Fatalf("客户端节点导出失败: %v", err)
				}
				if in0, ok := out0["tls"].(map[string]any); ok {
					if v, _ := in0["insecure"].(bool); !v {
						t.Fatalf("sing-box 导出没带 tls.insecure：%v", out0)
					}
				} else if v, _ := out0["tls"].(bool); !v {
					t.Fatalf("sing-box 导出没开 TLS：%v", out0)
				} else if v, _ := out0["insecure"].(bool); !v {
					// vless/trojan 的 TLS 在顶层
					t.Fatalf("sing-box 导出的顶层没有 insecure：%v", out0)
				}
			}

			out, err := link.ToSingboxOutbound(n)
			if err != nil {
				t.Fatalf("客户端节点导出失败: %v", err)
			}
			socksPort := connFreeTCPPort(t)
			cliCfg := map[string]any{
				"log":       map[string]any{"level": "warn"},
				"inbounds":  []any{map[string]any{"type": "socks", "tag": "in", "listen": "127.0.0.1", "listen_port": socksPort}},
				"outbounds": []any{out},
			}
			rawCli, _ := json.Marshal(cliCfg)

			// 客户端日志要一起拿：连不上的时候，内核日志是唯一能说明原因的现场。
			err = dialThrough(t, bin, srvCfg, rawCli, port, c.udp, socksPort)
			if err != nil {
				t.Fatalf("%v", err)
			}
		})
	}
}

// dialThrough 起服务端与客户端两个内核，经客户端节点的 SOCKS 取一个本地 HTTP，
// 连得上才算这条导出的节点成立。失败时把两边内核日志一起带出来。
func dialThrough(t *testing.T, bin string, srvCfg, cliCfg []byte, port int, udp bool, socksPort int) error {
	t.Helper()
	return dialThrough2(t, bin, bin, srvCfg, cliCfg, port, udp, socksPort)
}

// dialExpect 描述「怎么算连通」。
//
// 不能一律打本机回环目标：xray 26 的 freedom 会把私网/保留地址当成回环风险直接
// 黑洞（日志 `target blocked by a finalrule`），用 127.0.0.1 当目标会让 xray 服务端
// 的格子全红，看起来像导出坏了，其实是测试目标选错了。
type dialExpect struct {
	url  string
	code int // 0 表示只要是 HTTP 响应（非 0）就算通
	body string

	// forwardMarker 把判据从「拿到 HTTP 响应」降到「这一跳确实把连接转发到了目标」。
	//
	// 只在目标行为不受我们控制的格子用：xray 的 freedom 黑洞私网，目标只能是公网
	// 字面 IP（1.1.1.1:80），而这个 IP 会自己决定回 301、回空体还是不发响应就关连接。
	// 拿它的响应当判据，等于把「导出能不能连」绑在别人的服务器上——实测同一份配置
	// 一次过、一次报 `Get "http://1.1.1.1/": EOF`，而服务端日志里 accepted 已经在。
	//
	// 判据强度没有放松：导出参数错时 TLS/ws 或认证就断了，服务端根本走不到 accepted，
	// 这一格照样红。兑现的是「节点转发成立」，不是「目标心情好不好」。
	forwardMarker string
}

// dialThrough2 允许服务端与客户端用不同内核：服务端可能是 xray 渲染的配置，
// 用 sing-box 去解析只会得到「unknown inbound type」，看起来像连不通。
func dialThrough2(t *testing.T, srvBin, cliBin string, srvCfg, cliCfg []byte, port int, udp bool, socksPort int) error {
	t.Helper()
	return dialThroughExpect(t, srvBin, cliBin, srvCfg, cliCfg, port, udp, socksPort, dialExpect{})
}

func dialThroughExpect(t *testing.T, srvBin, cliBin string, srvCfg, cliCfg []byte, port int, udp bool, socksPort int, want dialExpect) error {
	t.Helper()
	srvProc := startKernel(t, srvBin, srvCfg)
	defer srvProc.stop()
	cliProc := startKernel(t, cliBin, cliCfg)
	defer cliProc.stop()
	if udp {
		if !waitUDPBusy(port) {
			return fmt.Errorf("UDP :%d 一直没人监听\n服务端日志:\n%s", port, srvProc.log())
		}
	} else if !waitTCPBusy(port) {
		return fmt.Errorf("TCP :%d 一直没人监听\n服务端日志:\n%s", port, srvProc.log())
	}
	if !waitSocksUp(socksPort) {
		return fmt.Errorf("客户端 SOCKS :%d 没起来\n客户端日志:\n%s", socksPort, cliProc.log())
	}

	targetURL := want.url
	if targetURL == "" {
		target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte("ok"))
		}))
		defer target.Close()
		targetURL = target.URL
	}

	code, body, err := getViaSocks(fmt.Sprintf("socks5://127.0.0.1:%d", socksPort), targetURL)
	if err != nil {
		// 目标在我们控制之外时（公网字面 IP），它不发响应就关连接不算失败——
		// 只要服务端日志证明这一跳已经把连接转发出去了。
		if want.forwardMarker != "" && strings.Contains(srvProc.log(), want.forwardMarker) {
			t.Logf("%s 没回响应（%v），服务端日志已出现 %q，按「节点转发成立」计入", targetURL, err, want.forwardMarker)
			return nil
		}
		return fmt.Errorf("按导出的节点连不上：%w\n客户端日志:\n%s\n服务端日志:\n%s", err, cliProc.log(), srvProc.log())
	}
	if want.code == 0 {
		if code == 0 {
			return fmt.Errorf("连上了但没有任何 HTTP 响应: %q\n客户端日志:\n%s", body, cliProc.log())
		}
	} else if code != want.code || (want.body != "" && strings.TrimSpace(body) != want.body) {
		return fmt.Errorf("连上了但响应不对: %d %q\n客户端日志:\n%s", code, body, cliProc.log())
	}
	return nil
}

// 反向断言：受信任证书不该带 insecure——多带一次就等于把证书校验永久关掉。
func TestTrustedCertLinkHasNoInsecure(t *testing.T) {
	dir := t.TempDir()
	// 自己当 CA：签一张「签发者≠主体」的证书，模拟 ACME 或用户自有 CA。
	ca, leaf, key := filepath.Join(dir, "ca.pem"), filepath.Join(dir, "fullchain.pem"), filepath.Join(dir, "privkey.pem")
	if err := writeCAAndLeaf(ca, leaf, key); err != nil {
		t.Fatalf("造 CA 证书失败: %v", err)
	}
	if link.SelfSigned(leaf) {
		t.Fatal("CA 签发的证书被判成了自签：会给所有链接塞上不该有的 insecure")
	}
	in := &model.Inbound{Name: "hy2", Core: "singbox", Protocol: "hysteria2", Port: 36712, TLS: "tls",
		Settings: fmt.Sprintf(`{"server_name":"hy2.local","certificate_path":%q,"key_path":%q}`, leaf, key)}
	n := (&Server{}).inboundToNode(in, &model.Client{Name: "c1", Credential: "p"}, "127.0.0.1")
	if n.Insecure {
		t.Fatal("受信任证书被标成 Insecure")
	}
	if got := link.GenLink(n); strings.Contains(got, "insecure") {
		t.Fatalf("受信任证书的链接不该带 insecure：%s", got)
	}
}

type kernelProc struct {
	cmd *exec.Cmd
	buf *bytes.Buffer
}

func startKernel(t *testing.T, bin string, cfg []byte) *kernelProc {
	t.Helper()
	path := filepath.Join(t.TempDir(), "cfg.json")
	if err := os.WriteFile(path, cfg, 0o600); err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	// 三种内核的命令行不一样：sing-box / xray 是 `run -c <file>`，mihomo 是 `-f <file>`。
	// 用同一条命令起 mihomo 会立刻退出，表现成「端口一直没人监听」——看着像内核没监听，
	// 其实是根本没跑起来。
	args := []string{"run", "-c", path}
	if strings.Contains(filepath.Base(bin), "mihomo") {
		args = []string{"-f", path}
	}
	cmd := exec.Command(bin, args...)
	cmd.Stdout = &buf
	cmd.Stderr = &buf
	if err := cmd.Start(); err != nil {
		t.Fatalf("内核启动失败: %v", err)
	}
	return &kernelProc{cmd: cmd, buf: &buf}
}

func (k *kernelProc) stop() { _ = k.cmd.Process.Kill() }
func (k *kernelProc) log() string {
	return k.buf.String()
}

func connFreeTCPPort(t *testing.T) int {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port
}

func freeUDPPort(t *testing.T) int {
	t.Helper()
	c, err := net.ListenUDP("udp", &net.UDPAddr{IP: net.IPv4zero})
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	return c.LocalAddr().(*net.UDPAddr).Port
}

// waitUDPBusy 等内核把 UDP 端口占住：再点一次独占绑定，绑不上说明已经在监听。
func waitUDPBusy(port int) bool {
	deadline := time.Now().Add(6 * time.Second)
	for time.Now().Before(deadline) {
		c, err := net.ListenUDP("udp", &net.UDPAddr{IP: net.IPv4zero, Port: port})
		if err != nil {
			return true
		}
		_ = c.Close()
		time.Sleep(150 * time.Millisecond)
	}
	return false
}

// writeCAAndLeaf 造一对「CA 签 leaf」的证书，用来验证「不是自签就别塞 insecure」。
func writeCAAndLeaf(caPath, leafPath, keyPath string) error {
	caKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	caTpl := &x509.Certificate{
		SerialNumber:          big.NewInt(1),
		Subject:               pkix.Name{CommonName: "Triune Test CA"},
		NotBefore:             time.Now().Add(-time.Hour),
		NotAfter:              time.Now().Add(24 * time.Hour),
		IsCA:                  true,
		BasicConstraintsValid: true,
		KeyUsage:              x509.KeyUsageCertSign,
	}
	caDER, err := x509.CreateCertificate(rand.Reader, caTpl, caTpl, &caKey.PublicKey, caKey)
	if err != nil {
		return err
	}
	leafKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	leafTpl := &x509.Certificate{
		SerialNumber: big.NewInt(2),
		Subject:      pkix.Name{CommonName: "hy2.local"},
		DNSNames:     []string{"hy2.local"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(24 * time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	caCert, err := x509.ParseCertificate(caDER)
	if err != nil {
		return err
	}
	leafDER, err := x509.CreateCertificate(rand.Reader, leafTpl, caCert, &leafKey.PublicKey, caKey)
	if err != nil {
		return err
	}
	keyDER, err := x509.MarshalECPrivateKey(leafKey)
	if err != nil {
		return err
	}
	if err := os.WriteFile(caPath, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: caDER}), 0o600); err != nil {
		return err
	}
	if err := os.WriteFile(leafPath, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: leafDER}), 0o600); err != nil {
		return err
	}
	return os.WriteFile(keyPath, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER}), 0o600)
}

// waitTCPBusy 等内核把 TCP 端口占住。
//
// 用「连得上」而不是「绑不上」判断：sing-box 监听的是通配地址，macOS 上在通配
// 地址已被占用时，再绑 127.0.0.1 仍可能成功，于是绑定法会把已经起来的端口判成没起来。
func waitTCPBusy(port int) bool {
	deadline := time.Now().Add(6 * time.Second)
	for time.Now().Before(deadline) {
		c, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 300*time.Millisecond)
		if err == nil {
			_ = c.Close()
			return true
		}
		time.Sleep(100 * time.Millisecond)
	}
	return false
}

// waitSocksUp 等客户端内核的 SOCKS 入口就绪（它要先加载完配置才监听）。
func waitSocksUp(port int) bool {
	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) {
		c, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 300*time.Millisecond)
		if err == nil {
			_ = c.Close()
			return true
		}
		time.Sleep(100 * time.Millisecond)
	}
	return false
}

func getViaSocks(proxyURL, target string) (int, string, error) {
	px, err := url.Parse(proxyURL)
	if err != nil {
		return 0, "", err
	}
	tr := &http.Transport{Proxy: http.ProxyURL(px)}
	// 不跟随跳转：这里要的是「代理那一跳拿到了什么响应」。跟随跳转会去访问
	// 重定向后的主机（1.1.1.1 → https://one.one.one.one/），把跳转当成连不通。
	client := &http.Client{Transport: tr, Timeout: 30 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	defer tr.CloseIdleConnections()
	resp, err := client.Get(target)
	if err != nil {
		return 0, "", err
	}
	defer resp.Body.Close()
	var sb strings.Builder
	buf := make([]byte, 512)
	for {
		n, err := resp.Body.Read(buf)
		sb.Write(buf[:n])
		if err != nil {
			break
		}
	}
	return resp.StatusCode, sb.String(), nil
}
