package livecheck

import (
	"bytes"
	"fmt"
	"net"
	"os"
	"os/exec"
	"testing"
	"time"

	"triune/internal/core"
	"triune/internal/core/singbox"
	"triune/internal/core/xray"
	"triune/internal/model"
)

// 每个协议一条「最小可启动」用例。
//
// 为什么按协议铺一遍而不是挑几个代表：用户的抱怨正是「生成出来启不了」。
// 渲染器对每个协议走的分支都不一样（users 形状、TLS 段落、transport 有无），
// 挑代表就等于让没被挑中的协议长期无人验证——而 close 掉的分支不会有任何
// 编译期或单测信号。门禁里每条都真起一次内核、并断言端口真的被对应协议族占住。
//
// 断言「端口被占住」而不只是「进程还活着」：sing-box 的某些错误是启动后
// 才在监听阶段报的，进程也可能活着但没 bind（例如监听失败后进重试）。
// 4 秒轮询足够覆盖 bind 完成，又不至于拖慢门禁太多。

type matrixCase struct {
	name    string
	in      *model.Inbound
	clients []*model.Client
	udp     bool // 该协议应该占住的是 UDP 端口
}

func singboxMatrix(t *testing.T) []matrixCase {
	t.Helper()
	ensureTLSCert(t)
	tls := `{"server_name":"example.com","certificate_path":"` + testCert + `","key_path":"` + testKey + `"`
	const uuid = "11111111-2222-3333-4444-555555555555"
	return []matrixCase{
		{"vless-tls", &model.Inbound{Name: "vless", Core: "singbox", Protocol: "vless", Transport: "tcp", TLS: "tls",
			Settings: tls + `}`}, []*model.Client{client("u", uuid)}, false},
		{"vmess-ws-tls", &model.Inbound{Name: "vmess", Core: "singbox", Protocol: "vmess", Transport: "ws", TLS: "tls",
			Settings: tls + `,"path":"/vm"}`}, []*model.Client{client("u", uuid)}, false},
		{"trojan-tls", &model.Inbound{Name: "trojan", Core: "singbox", Protocol: "trojan", Transport: "tcp", TLS: "tls",
			Settings: tls + `}`}, []*model.Client{client("u", "trojan-pass")}, false},
		{"shadowsocks", &model.Inbound{Name: "ss", Core: "singbox", Protocol: "shadowsocks", Transport: "tcp", TLS: "none",
			Settings: `{"method":"aes-256-gcm"}`}, []*model.Client{client("u", "ss-pass")}, false},
		{"hysteria2", &model.Inbound{Name: "hy2", Core: "singbox", Protocol: "hysteria2", Transport: "", TLS: "tls",
			Settings: tls + `}`}, []*model.Client{client("u", "hy2-pass")}, true},
		{"tuic", &model.Inbound{Name: "tuic", Core: "singbox", Protocol: "tuic", Transport: "", TLS: "tls",
			Settings: tls + `}`}, []*model.Client{client("u", uuid)}, true},
		{"anytls", &model.Inbound{Name: "anytls", Core: "singbox", Protocol: "anytls", Transport: "", TLS: "tls",
			Settings: tls + `}`}, []*model.Client{client("u", "anytls-pass")}, false},
		{"socks-password", &model.Inbound{Name: "socks", Core: "singbox", Protocol: "socks", Transport: "tcp", TLS: "none",
			Settings: `{"account_auth":"password"}`}, []*model.Client{client("u", "u:p")}, false},
		{"http-password", &model.Inbound{Name: "http", Core: "singbox", Protocol: "http", Transport: "tcp", TLS: "none",
			Settings: `{"account_auth":"password"}`}, []*model.Client{client("u", "u:p")}, false},
		{"mixed-password", &model.Inbound{Name: "mixed", Core: "singbox", Protocol: "mixed", Transport: "tcp", TLS: "none",
			Settings: `{"account_auth":"password"}`}, []*model.Client{client("u", "u:p")}, false},
		{"direct", &model.Inbound{Name: "direct", Core: "singbox", Protocol: "direct", Transport: "tcp", TLS: "none",
			Settings: `{"dd_address":"127.0.0.1","dd_port":9}`}, nil, false},
	}
}

func xrayMatrix(t *testing.T) []matrixCase {
	t.Helper()
	ensureTLSCert(t)
	tls := `{"server_name":"example.com","certificate_path":"` + testCert + `","key_path":"` + testKey + `"`
	return []matrixCase{
		{"vless-reality", &model.Inbound{Name: "vless", Core: "xray", Protocol: "vless", Transport: "tcp", TLS: "reality",
			Settings: `{"private_key":"` + realityPriv(t) + `","handshake_server":"www.apple.com","handshake_port":443,"server_names":"www.apple.com","short_ids":["ab12",""]}`},
			[]*model.Client{client("u", "11111111-2222-3333-4444-555555555555")}, false},
		{"vmess-ws-tls", &model.Inbound{Name: "vmess", Core: "xray", Protocol: "vmess", Transport: "ws", TLS: "tls",
			Settings: tls + `,"path":"/ray"}`},
			[]*model.Client{client("u", "11111111-2222-3333-4444-555555555555")}, false},
		{"trojan-tls", &model.Inbound{Name: "trojan", Core: "xray", Protocol: "trojan", Transport: "tcp", TLS: "tls",
			Settings: tls + `}`}, []*model.Client{client("u", "trojan-pass")}, false},
		{"shadowsocks", &model.Inbound{Name: "ss", Core: "xray", Protocol: "shadowsocks", Transport: "tcp", TLS: "none",
			Settings: `{"method":"aes-256-gcm"}`}, []*model.Client{client("u", "ss-pass")}, false},
		{"socks-password", &model.Inbound{Name: "socks", Core: "xray", Protocol: "socks", Transport: "tcp", TLS: "none",
			Settings: `{"account_auth":"password","udp":true}`}, []*model.Client{client("u", "u:p")}, false},
		{"http-password", &model.Inbound{Name: "http", Core: "xray", Protocol: "http", Transport: "tcp", TLS: "none",
			Settings: `{"account_auth":"password"}`}, []*model.Client{client("u", "u:p")}, false},
		{"dokodemo-door", &model.Inbound{Name: "dd", Core: "xray", Protocol: "dokodemo-door", Transport: "tcp", TLS: "none",
			Settings: `{"dd_address":"127.0.0.1","dd_port":9,"dd_network":"tcp"}`}, nil, false},
	}
}

func TestSingboxProtocolMatrixStarts(t *testing.T) {
	bin := os.Getenv("TRINE_SINGBOX_BIN")
	if bin == "" {
		t.Skip("未设置 TRINE_SINGBOX_BIN，跳过真机启动校验")
	}
	runMatrix(t, bin, &singbox.SingBox{}, singboxMatrix(t))
}

func TestXrayProtocolMatrixStarts(t *testing.T) {
	bin := os.Getenv("TRINE_XRAY_BIN")
	if bin == "" {
		t.Skip("未设置 TRINE_XRAY_BIN，跳过真机启动校验")
	}
	runMatrix(t, bin, &xray.Xray{}, xrayMatrix(t))
}

type renderer interface {
	Render([]core.InboundWithClients, core.RenderOpts) ([]byte, error)
}

func runMatrix(t *testing.T, bin string, r renderer, cases []matrixCase) {
	t.Helper()
	for _, c := range cases {
		c := c
		t.Run(c.name, func(t *testing.T) {
			c.in.Port = freePortFamily(t, c.udp)
			out, err := r.Render([]core.InboundWithClients{{Inbound: c.in, Clients: c.clients}}, core.RenderOpts{})
			if err != nil {
				t.Fatalf("渲染失败（该协议在面板里生成不出来）: %v", err)
			}
			cfg := writeCfg(t, "matrix-"+c.name, out)
			runMatrixAlive(t, bin, c.in.Port, c.udp, "run", "-c", cfg)
		})
	}
}

// runMatrixAlive：启动内核，等端口在正确的协议族上真的可连，再确认进程没退。
func runMatrixAlive(t *testing.T, bin string, port int, udp bool, args ...string) {
	t.Helper()
	var buf bytes.Buffer
	cmd := exec.Command(bin, args...)
	cmd.Stdout = &buf
	cmd.Stderr = &buf
	if err := cmd.Start(); err != nil {
		t.Fatalf("启动失败: %v", err)
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	defer func() {
		_ = cmd.Process.Kill()
		<-done
	}()

	deadline := time.Now().Add(4 * time.Second)
	bound := false
	for time.Now().Before(deadline) {
		select {
		case err := <-done:
			t.Fatalf("启动即退出（%v）：\n%s", err, buf.String())
		default:
		}
		if portBound(port, udp) {
			bound = true
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if !bound {
		t.Fatalf("进程活着但 %d/%s 没有监听：配置能解析、实际没起来\n%s",
			port, map[bool]string{true: "udp", false: "tcp"}[udp], buf.String())
	}
	// QUIC 协议如果被写成 TCP，用户会以为「端口通了」——这里顺手钉住，
	// 避免以后有人给 hysteria2 / tuic 加回 transport。
	if udp {
		// 用 connect 而不是 bind：bind 成功恰恰说明 TCP 是空闲的。
		if c, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 300*time.Millisecond); err == nil {
			c.Close()
			t.Errorf("端口 %d 只应监听 UDP，却还监听了 TCP", port)
		}
	}
}

// portBound：TCP 看能否连上；UDP 看能否再 bind 一次（bind 失败 = 已被占）。
func portBound(port int, udp bool) bool {
	if udp {
		pc, err := net.ListenPacket("udp", fmt.Sprintf("0.0.0.0:%d", port))
		if err != nil {
			return true
		}
		pc.Close()
		return false
	}
	c, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 300*time.Millisecond)
	if err != nil {
		return false
	}
	c.Close()
	return true
}

// freePortFamily 按协议族找空闲端口：UDP 协议不能只探 TCP，否则会挑到一个
// 「TCP 空闲但 UDP 已被占用」的端口，把用例判成假失败。
func freePortFamily(t *testing.T, udp bool) int {
	t.Helper()
	for p := 31100; p < 32100; p++ {
		// 两个协议族都必须空闲：UDP 用例要靠「TCP 也空闲」才能断言
		// 「它没有偷偷监听 TCP」，否则机器上别的进程占了 TCP 就会假红。
		pc, err := net.ListenPacket("udp", fmt.Sprintf("0.0.0.0:%d", p))
		if err != nil {
			continue
		}
		pc.Close()
		l, err := net.Listen("tcp", fmt.Sprintf("0.0.0.0:%d", p))
		if err != nil {
			continue
		}
		l.Close()
		_ = udp
		return p
	}
	t.Fatal("31100–32099 段内没有可用端口")
	return 0
}
