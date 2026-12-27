package core

// 回环握手（T45）的判据：一个只会「建隧道」不会「转发」的代理必须判红，
// 一个真能转发的代理必须判绿，凭据对不对要分得出来。
//
// 这几条都不起内核：被测的是握手实现本身（协议字节、应答解释、回环核对）。
// 「真内核能不能被握手」由 livecheck 的真内核用例负责，两边各管一段。

import (
	"bufio"
	"encoding/base64"
	"io"
	"net"
	"strconv"
	"strings"
	"testing"
	"time"

	"triune/internal/model"
)

// fakeProxy 是最小代理：mode 决定它怎么坏。
type fakeProxy struct {
	ln   net.Listener
	port int
}

// startHTTPProxy 起一个 HTTP CONNECT 代理。
//
//	mode = "ok"      正确建隧道并转发
//	mode = "noauth"  一律 407
//	mode = "auth"    要求 user:pass，对了才建隧道
//	mode = "blackhole" 回 200，但不连目标（隧道建起来却不通）
//	mode = "garbage" 回一段不是 HTTP 的东西
func startHTTPProxy(t *testing.T, mode, wantUser, wantPass string) *fakeProxy {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("起桩代理失败: %v", err)
	}
	p := &fakeProxy{ln: ln, port: ln.Addr().(*net.TCPAddr).Port}
	go func() {
		for {
			c, aerr := ln.Accept()
			if aerr != nil {
				return
			}
			go func(c net.Conn) {
				defer c.Close()
				r := bufio.NewReader(c)
				line, rerr := r.ReadString('\n')
				if rerr != nil {
					return
				}
				authed := wantUser == ""
				var target string
				for {
					h, herr := r.ReadString('\n')
					if herr != nil {
						return
					}
					h = strings.TrimSpace(h)
					if h == "" {
						break
					}
					if strings.HasPrefix(strings.ToLower(h), "proxy-authorization: basic ") {
						raw := strings.TrimSpace(h[len("proxy-authorization: basic "):])
						if dec, derr := base64.StdEncoding.DecodeString(raw); derr == nil {
							authed = string(dec) == wantUser+":"+wantPass
						}
					}
				}
				switch mode {
				case "garbage":
					_, _ = io.WriteString(c, "not-a-http-response\n")
					return
				case "noauth":
					_, _ = io.WriteString(c, "HTTP/1.1 407 Proxy Authentication Required\r\n\r\n")
					return
				case "auth":
					if !authed {
						_, _ = io.WriteString(c, "HTTP/1.1 407 Proxy Authentication Required\r\n\r\n")
						return
					}
				}
				f := strings.Fields(line)
				if len(f) >= 2 {
					target = f[1]
				}
				_, _ = io.WriteString(c, "HTTP/1.1 200 Connection Established\r\n\r\n")
				if mode == "blackhole" {
					// 建了隧道但不转发：读掉客户端的字节，一个也不回
					_, _ = io.Copy(io.Discard, r)
					return
				}
				up, derr := net.DialTimeout("tcp", target, time.Second)
				if derr != nil {
					return
				}
				defer up.Close()
				go func() { _, _ = io.Copy(up, r) }()
				_, _ = io.Copy(c, up)
			}(c)
		}
	}()
	t.Cleanup(func() { ln.Close() })
	return p
}

func handshakeIns(proto string, port int, creds ...string) []InboundWithClients {
	iw := InboundWithClients{Inbound: &model.Inbound{
		Name: "probe-in", Core: "singbox", Protocol: proto, Port: port, Enabled: true,
	}}
	for i, c := range creds {
		iw.Clients = append(iw.Clients, &model.Client{ID: int64(i + 1), Name: "u" + strconv.Itoa(i+1), Credential: c})
	}
	return []InboundWithClients{iw}
}

// 真能转发 → 绿。
func TestProbeHandshakeOK(t *testing.T) {
	p := startHTTPProxy(t, "ok", "", "")
	detail, _, ok := probeHandshake(handshakeIns("mixed", 1080), map[int]int{1080: p.port})
	if !ok {
		t.Fatalf("能转发的代理被判红: %s", detail)
	}
}

// 建了隧道但不转发 → 红，且 Detail 要把「隧道建起来了但远端没回话」说出来。
func TestProbeHandshakeBlackhole(t *testing.T) {
	p := startHTTPProxy(t, "blackhole", "", "")
	detail, _, ok := probeHandshake(handshakeIns("http", 1080), map[int]int{1080: p.port})
	if ok {
		t.Fatal("隧道不通却判成了绿——这正是 T45 要堵的那一档")
	}
	if !strings.Contains(detail, "读回字节") {
		t.Errorf("Detail 没说清断在哪一步: %s", detail)
	}
}

// 要求凭据、面板里没有凭据 → 红，并指出是凭据的问题。
func TestProbeHandshakeNeedsCredButNone(t *testing.T) {
	p := startHTTPProxy(t, "auth", "alice", "s3cret")
	detail, _, ok := probeHandshake(handshakeIns("mixed", 1080), map[int]int{1080: p.port})
	if ok {
		t.Fatal("要凭据的入站、没有凭据，却判成了绿")
	}
	if !strings.Contains(detail, "407") || !strings.Contains(detail, "凭据") {
		t.Errorf("Detail 没把 407 与凭据说清: %s", detail)
	}
}

// 有凭据且对得上 → 绿（凭据要真的被带上）。
func TestProbeHandshakeWithCred(t *testing.T) {
	p := startHTTPProxy(t, "auth", "alice", "s3cret")
	detail, _, ok := probeHandshake(handshakeIns("mixed", 1080, "alice:s3cret"), map[int]int{1080: p.port})
	if !ok {
		t.Fatalf("正确的凭据被判红: %s", detail)
	}
}

// 凭据不对 → 红，且指出是凭据被拒（不是网络问题）。
func TestProbeHandshakeWrongCred(t *testing.T) {
	p := startHTTPProxy(t, "auth", "alice", "s3cret")
	detail, _, ok := probeHandshake(handshakeIns("mixed", 1080, "alice:wrong"), map[int]int{1080: p.port})
	if ok {
		t.Fatal("错误凭据被判成了绿")
	}
	if !strings.Contains(detail, "凭据被拒") {
		t.Errorf("Detail 该说凭据被拒: %s", detail)
	}
}

// 回的不是 HTTP → 红且把那句话带出来（不许把垃圾音当成通过）。
func TestProbeHandshakeGarbage(t *testing.T) {
	p := startHTTPProxy(t, "garbage", "", "")
	detail, _, ok := probeHandshake(handshakeIns("http", 1080), map[int]int{1080: p.port})
	if ok {
		t.Fatal("非 HTTP 应答被判成了绿")
	}
	if !strings.Contains(detail, "回的不是 HTTP") {
		t.Errorf("Detail 没说清应答不是 HTTP: %s", detail)
	}
}

// 端口通、但连的是个只会闭连接的东西（模拟「端口在、协议栈坏」最朴素的一种）。
func TestProbeHandshakeConnClosed(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	go func() {
		for {
			c, aerr := ln.Accept()
			if aerr != nil {
				return
			}
			c.Close() // 连上就关
		}
	}()
	port := ln.Addr().(*net.TCPAddr).Port
	detail, _, ok := probeHandshake(handshakeIns("mixed", 1080), map[int]int{1080: port})
	if ok {
		t.Fatal("连上就断的端口被判成了绿")
	}
	if detail == "" {
		t.Error("Detail 不该为空")
	}
}

// 没有可握手的入站（都是真实节点协议）→ 不做判定，按判活算，不许误红。
func TestProbeHandshakeNotEligible(t *testing.T) {
	detail, _, ok := probeHandshake(handshakeIns("vless", 8443), map[int]int{8443: 65534})
	if !ok || detail != "" {
		t.Fatalf("vless 入站不该被握手判定: ok=%v detail=%s", ok, detail)
	}
}

// 握手失败绝不能只有「红」而没有去处：Detail 必须带出是哪个入站。
func TestProbeHandshakeDetailNamesInbound(t *testing.T) {
	p := startHTTPProxy(t, "noauth", "", "")
	detail, _, ok := probeHandshake(handshakeIns("mixed", 1080), map[int]int{1080: p.port})
	if ok {
		t.Fatal("407 却判成绿")
	}
	if !strings.Contains(detail, "probe-in") {
		t.Errorf("Detail 该点名出问题的入站: %s", detail)
	}
}
