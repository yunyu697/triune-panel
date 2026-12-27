package core

// 预检的第三步：**回环握手**（T45）。
//
// 判活（probe.go）只证明一件事：内核把入站端口绑住了。它捆不住另一类失败——
// 端口在听，但协议栈根本不肯转发：mixed / http 入站的 users 写法错了、凭据与
// auth 模式对不上、路由把 127.0.0.1 送去节点出口……这些情况下端口照样绑得
// 稳稳的，判活照样是绿的，用户点「应用」之后才发现浏览器设了代理却谁都不通。
//
// 所以判活之后再走一次真实的连接，三段都必须通：
//
//	我们 → 内核入站（HTTP CONNECT / SOCKS5）→ 内核直连 → 预检自己起的 echo → 原路回来
//
// 任何一段断掉都记 handshake（红），Detail 写明是哪个入站、断在第几步。
// 这是与 alive / timeout / crash 并列的第四种失败，不是它们的兜底：超时仍然
// 是「没判出来」，握手失败是「判出来了，就是不通」。

import (
	"bufio"
	"encoding/base64"
	"fmt"
	"io"
	"net"
	"strconv"
	"strings"
	"time"

	"triune/internal/model"
)

// 握手的超时预算。三段串起来，整体控制在两秒内——预检本来就是「点一下等几秒」
// 的东西，不能再让它等成十秒。
const (
	hsDial      = 700 * time.Millisecond
	hsReply     = 1200 * time.Millisecond
	hsRoundtrip = 800 * time.Millisecond
)

// handshakeEligible 只对**用户态代理入站**做握手：它们有标准协议，可以主动连一次。
// 真实节点协议（vless / trojan / hysteria2 / tuic / reality…）要先有客户端凭据与
// 握手材料，那属于「导出连通矩阵」那套测试的活，不在预检里做。
func handshakeEligible(p string) bool {
	switch p {
	case "mixed", "http", "socks":
		return true
	}
	return false
}

// probeHandshake 对至多两个可握手的入站各走一次真实连接。
// 返回 (Detail, echo 地址, ok)：ok=false 时 Detail 就是给用户看的那句话；
// echo 地址是这次的目标（`127.0.0.1:端口`），probe 拿它去内核日志里找
// 「这条连接到底走了哪个出口」——见 handshakeRouteEvidence。
func probeHandshake(ins []InboundWithClients, picked map[int]int) (string, string, bool) {
	ln, echoPort, stop := startEcho()
	if ln == nil {
		// echo 起不来是预检自己的问题，不该判成配置错：跳过握手，按判活算。
		return "", "", true
	}
	defer stop()
	echoAddr := net.JoinHostPort("127.0.0.1", strconv.Itoa(echoPort))

	tried := 0
	for _, iw := range ins {
		in := iw.Inbound
		if in == nil || !in.Enabled || in.Draft || !handshakeEligible(in.Protocol) {
			continue
		}
		port, ok := picked[in.Port]
		if !ok || port == 0 {
			continue
		}
		user, pass := firstCred(iw.Clients)
		if step, err := handshakeOnce(in.Protocol, port, echoPort, user, pass); err != nil {
			return fmt.Sprintf("入站「%s」（%s，临时口 %d）握手不通：卡在「%s」 —— %v",
				in.Name, in.Protocol, port, step, err), echoAddr, false
		}
		tried++
		if tried >= 2 {
			break
		}
	}
	return "", echoAddr, true
}

// handshakeRouteEvidence 从内核日志里捞出「这次握手连接被路由送到哪儿」。
//
// 为什么非要日志：握手失败本身只说得出「没通」，说不出「为什么没通」。而最常见的
// 两种原因是完全不同的修法——路由把 127.0.0.1 送去了节点出口（该改规则），
// 或者凭据被拒（该改用户）。前者只有内核日志里有证据，所以照抄那几行给用户看，
// 不做二次判断；捞不到就明说捞不到，不许猜。
func handshakeRouteEvidence(logText, echoAddr string) string {
	if echoAddr == "" {
		return ""
	}
	host, port, ok := strings.Cut(echoAddr, ":")
	if !ok {
		return ""
	}
	// 三个内核的日志形态不同，只认「这一行同时出现本机地址与这个端口」：
	//   sing-box  `outbound connection to 127.0.0.1:53421`
	//   mihomo    `[TCP] 127.0.0.1:53421 --> ... match ... using Proxy[...]`
	//   xray      `accepted/tcp: ... -> 127.0.0.1:53421`
	needle := host + ":" + port
	var hits []string
	for _, raw := range strings.Split(logText, "\n") {
		l := strings.TrimSpace(raw)
		if l == "" || !strings.Contains(l, needle) {
			continue
		}
		if len(hits) > 0 && hits[len(hits)-1] == l {
			continue
		}
		hits = append(hits, l)
		if len(hits) >= 2 {
			break
		}
	}
	if len(hits) == 0 {
		return "\n内核日志里没有这次连接的去向（多半是规则直接吞了它，或者 DNS 没把它解析成本机地址）"
	}
	return "\n内核日志里这次连接的去向：\n  " + strings.Join(hits, "\n  ")
}

// firstCred 取第一条用户凭据拆成 user / pass。没有用户就返回空串对（此时
// 入站本身应当不要求认证）。
func firstCred(cs []*model.Client) (string, string) {
	for _, c := range cs {
		if c == nil || c.Credential == "" {
			continue
		}
		u, p := SplitUserPass(c.Credential, c.Name)
		return u, p
	}
	return "", ""
}

// startEcho 起一个只会回话的最小 TCP echo：收到什么原样写回，够证明「这条隧道
// 真的通了」就够了，不做协议。
func startEcho() (net.Listener, int, func()) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, 0, func() {}
	}
	go func() {
		for {
			c, aerr := ln.Accept()
			if aerr != nil {
				return
			}
			go func(c net.Conn) {
				defer c.Close()
				_ = c.SetDeadline(time.Now().Add(3 * time.Second))
				buf := make([]byte, 64)
				n, rerr := c.Read(buf)
				if rerr != nil || n == 0 {
					return
				}
				_, _ = c.Write(buf[:n])
			}(c)
		}
	}()
	addr, ok := ln.Addr().(*net.TCPAddr)
	if !ok {
		ln.Close()
		return nil, 0, func() {}
	}
	return ln, addr.Port, func() { _ = ln.Close() }
}

// handshakeOnce 走完一次完整的三段连接，返回断在哪一步。
func handshakeOnce(proto string, proxyPort, echoPort int, user, pass string) (string, error) {
	c, err := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(proxyPort)), hsDial)
	if err != nil {
		return "连接入站端口", err
	}
	defer c.Close()
	r := bufio.NewReader(c)
	if proto == "socks" {
		return hsSocks5(c, r, echoPort, user, pass)
	}
	// mixed / http：sing-box 的 mixed 同时认 HTTP 与 SOCKS5，用 HTTP CONNECT 验
	// ——它能带凭据、能读状态行，出错时给得出具体原因。
	return hsHTTPConnect(c, r, echoPort, user, pass)
}

// hsHTTPConnect 对 http / mixed 入站发一次真实 CONNECT，再从隧道里跑一个来回。
func hsHTTPConnect(c net.Conn, r *bufio.Reader, echoPort int, user, pass string) (string, error) {
	_ = c.SetDeadline(time.Now().Add(hsReply))
	target := net.JoinHostPort("127.0.0.1", strconv.Itoa(echoPort))
	var req strings.Builder
	req.WriteString("CONNECT " + target + " HTTP/1.1\r\nHost: " + target + "\r\n")
	if user != "" || pass != "" {
		req.WriteString("Proxy-Authorization: Basic " +
			base64.StdEncoding.EncodeToString([]byte(user+":"+pass)) + "\r\n")
	}
	req.WriteString("\r\n")
	if _, err := io.WriteString(c, req.String()); err != nil {
		return "发出 CONNECT", err
	}
	line, err := r.ReadString('\n')
	if err != nil {
		return "读 CONNECT 应答", err
	}
	line = strings.TrimSpace(line)
	if !strings.HasPrefix(line, "HTTP/1.") {
		return "解释 CONNECT 应答", fmt.Errorf("回的不是 HTTP：%q", truncateLine(line))
	}
	code := 0
	if f := strings.Fields(line); len(f) >= 2 {
		code, _ = strconv.Atoi(f[1])
	}
	switch {
	case code == 200:
		// 通了，继续做一次字节回环
	case code == 407:
		if user == "" && pass == "" {
			return "通过认证", fmt.Errorf("入站要求凭据（407），而这条入站挂的用户里没有可用的凭据")
		}
		return "通过认证", fmt.Errorf("凭据被拒（407）——面板里这条入站的用户凭据与内核里的 users 对不上")
	default:
		return "建立隧道", fmt.Errorf("%s", truncateLine(line))
	}
	// 把 200 之后可能跟着的头部读干净，避免把响应头当成 echo 的字节
	for {
		h, herr := r.ReadString('\n')
		if herr != nil {
			return "读 CONNECT 头部", herr
		}
		if strings.TrimSpace(h) == "" {
			break
		}
	}
	return hsRoundtripOver(c, r)
}

// hsSocks5 对 socks 入站走一次 SOCKS5 握手（必要时带用户名密码认证）+ CONNECT。
func hsSocks5(c net.Conn, r *bufio.Reader, echoPort int, user, pass string) (string, error) {
	_ = c.SetDeadline(time.Now().Add(hsReply))
	methods := []byte{0x00}
	if user != "" || pass != "" {
		methods = append(methods, 0x02)
	}
	greet := append([]byte{0x05, byte(len(methods))}, methods...)
	if _, err := c.Write(greet); err != nil {
		return "发出 SOCKS5 问候", err
	}
	head := make([]byte, 2)
	if _, err := io.ReadFull(r, head); err != nil {
		return "读 SOCKS5 问候应答", err
	}
	if head[0] != 0x05 {
		return "解释 SOCKS5 应答", fmt.Errorf("版本字节是 0x%02x，不是 SOCKS5", head[0])
	}
	switch head[1] {
	case 0x00: // 免认证
	case 0x02: // 用户名密码
		if user == "" && pass == "" {
			return "通过认证", fmt.Errorf("入站要求用户名密码，而这条入站挂的用户里没有可用的凭据")
		}
		buf := []byte{0x01, byte(len(user))}
		buf = append(buf, user...)
		buf = append(buf, byte(len(pass)))
		buf = append(buf, pass...)
		if _, err := c.Write(buf); err != nil {
			return "发出 SOCKS5 凭据", err
		}
		ar := make([]byte, 2)
		if _, err := io.ReadFull(r, ar); err != nil {
			return "读 SOCKS5 认证应答", err
		}
		if ar[1] != 0x00 {
			return "通过认证", fmt.Errorf("凭据被拒（SOCKS5 子协商状态 0x%02x）", ar[1])
		}
	case 0xff:
		return "选择认证方式", fmt.Errorf("入站不接受任何认证方式（0xff）")
	default:
		return "选择认证方式", fmt.Errorf("入站选的认证方式 0x%02x 预检不支持", head[1])
	}
	// CONNECT 127.0.0.1:echoPort（IPv4 形态）
	req := []byte{0x05, 0x01, 0x00, 0x01, 127, 0, 0, 1, byte(echoPort >> 8), byte(echoPort)}
	if _, err := c.Write(req); err != nil {
		return "发出 SOCKS5 CONNECT", err
	}
	rep := make([]byte, 4)
	if _, err := io.ReadFull(r, rep); err != nil {
		return "读 SOCKS5 CONNECT 应答", err
	}
	if rep[1] != 0x00 {
		return "建立隧道", fmt.Errorf("SOCKS5 应答码 0x%02x（%s）", rep[1], socks5Reason(rep[1]))
	}
	// 吃掉 BND.ADDR + BND.PORT
	var skip int
	switch rep[3] {
	case 0x01:
		skip = 4 + 2
	case 0x03:
		l, err := r.ReadByte()
		if err != nil {
			return "读 SOCKS5 绑定地址", err
		}
		skip = int(l) + 2
	case 0x04:
		skip = 16 + 2
	default:
		skip = 0
	}
	if skip > 0 {
		if _, err := io.ReadFull(r, make([]byte, skip)); err != nil {
			return "读 SOCKS5 绑定地址", err
		}
	}
	return hsRoundtripOver(c, r)
}

// hsRoundtripOver 隧道建好之后跑一个字节来回：写一段带端口号的标记，读回同样的字节。
// 只建了隧道不算数——路由把 127.0.0.1 送去节点出口时，CONNECT 应答是 200，
// 但 echo 永远等不到，这一档才是「端口在、链路不通」。
func hsRoundtripOver(c net.Conn, r *bufio.Reader) (string, error) {
	_ = c.SetDeadline(time.Now().Add(hsRoundtrip))
	mark := []byte(fmt.Sprintf("PING-%d\n", time.Now().UnixNano()%100000))
	if _, err := c.Write(mark); err != nil {
		return "隧道里写字节", err
	}
	got := make([]byte, len(mark))
	if _, err := io.ReadFull(r, got); err != nil {
		return "隧道里读回字节", fmt.Errorf("%v（隧道建起来了但远端没回话：先看路由有没有把 127.0.0.1 送去节点出口）", err)
	}
	if string(got) != string(mark) {
		return "核对回环字节", fmt.Errorf("回来的不是发出去的：%q", truncateLine(string(got)))
	}
	return "", nil
}

func truncateLine(s string) string {
	s = strings.TrimSpace(s)
	if len(s) > 120 {
		return s[:120] + "…"
	}
	return s
}

func socks5Reason(b byte) string {
	switch b {
	case 0x01:
		return "一般性失败"
	case 0x02:
		return "规则不允许"
	case 0x03:
		return "网络不可达"
	case 0x04:
		return "主机不可达"
	case 0x05:
		return "连接被拒"
	case 0x06:
		return "TTL 过期"
	case 0x07:
		return "不支持的命令"
	case 0x08:
		return "不支持的地址类型"
	}
	return "未知"
}
