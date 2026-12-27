package api

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"triune/internal/certmgr"
	"triune/internal/core"
	"triune/internal/firewall"
	"triune/internal/model"
	"triune/internal/privcap"
)

// 入站「能不能真的启用」的体检。
//
// 存在的理由：保存期原来只查端口越界 / 同库端口冲突 / tag 重名，剩下的
// 全部留到「应用」那一刻由内核报——而内核的话是英文、且只说现象不说改法：
//
//	initialize inbound[0]: TLS required
//	listen tcp 0.0.0.0:443: bind: address already in use
//	tls: private key does not match public key
//
// 三种都不是「配置语法错」，而是「这台机器上这件事做不成」。用户看到的
// 是一句日志和一句「启动失败」，不知道该改哪一格。这里在保存前把它们逐
// 条算出来，并且每条都给一句能照做的建议。
//
// 与渲染器的关系：本文件里的协议表必须与 internal/core/singbox 的能力表
// 一致（TestInboundPreflightMatchesRenderers 会拿真实渲染器交叉验证）。

type preflightCheck struct {
	Name   string `json:"name"`
	Level  string `json:"level"` // ok / warn / error
	Detail string `json:"detail"`
}

type preflightResult struct {
	OK       bool             `json:"ok"`
	Errors   []string         `json:"errors"`
	Warnings []string         `json:"warnings"`
	Checks   []preflightCheck `json:"checks"`
}

// 各内核支持的协议 / 传输 / TLS，与 internal/webui/app.js 的 IB_SPECS 同步。
// 两边都写是刻意的：界面要立刻过滤掉不可选项，后端要拦「绕过界面提交」的值。
// 一旦不同步，TestInboundPreflightMatchesRenderers 与 IB_SPECS 契约测试都会红。
var ibSpecs = map[string]struct {
	Protocols  []string
	Transports []string
	TLS        []string
}{
	"singbox": {
		Protocols:  []string{"vless", "vmess", "trojan", "shadowsocks", "hysteria2", "tuic", "anytls", "mixed", "socks", "http", "direct"},
		Transports: []string{"tcp", "ws", "grpc", "h2", "httpupgrade", "quic"},
		TLS:        []string{"none", "tls", "reality"},
	},
	"xray": {
		Protocols:  []string{"vless", "vmess", "trojan", "shadowsocks", "socks", "http", "dokodemo-door", "wireguard"},
		Transports: []string{"tcp", "ws", "grpc", "httpupgrade", "xhttp", "kcp"},
		TLS:        []string{"none", "tls", "reality"},
	},
	"mihomo": {
		Protocols:  []string{"mixed", "socks", "http", "shadowsocks", "vmess", "trojan", "tuic", "hysteria2"},
		Transports: []string{"tcp"},
		TLS:        []string{"none", "tls"},
	},
}

// QUIC 类协议：sing-box 里强制标准 TLS，且不能带 transport。
// 与 core/singbox 的 singboxRequiresCert / singboxHasTransport 同一组，
// 但这里不能直接 import 未导出函数，所以由测试用真实渲染器交叉钉住。
func protoNeedsCert(proto string) bool {
	switch proto {
	case "hysteria2", "tuic", "anytls":
		return true
	}
	return false
}

func protoHasTransport(proto string) bool {
	switch proto {
	case "vless", "vmess", "trojan", "shadowsocks":
		return true
	}
	return false
}

// POST /api/inbounds/preflight
//
// 请求体与新建入站相同（model.Inbound + clients），但只做体检、不落库。
// 永远返回 200：体检结论是给界面显示的，不是 HTTP 层的错误。
func (a *Server) inboundPreflight(w http.ResponseWriter, r *http.Request) {
	var req struct {
		model.Inbound
		Clients *[]inboundClientSpec `json:"clients"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		fail(w, 400, err.Error())
		return
	}
	in := req.Inbound
	if in.Settings == "" {
		in.Settings = "{}"
	}
	res := a.preflightInbound(&in, req.Clients)
	writeJSON(w, 200, res)
}

func (a *Server) preflightInbound(in *model.Inbound, clients *[]inboundClientSpec) *preflightResult {
	res := &preflightResult{Checks: []preflightCheck{}}
	errf := func(name, format string, args ...any) {
		msg := fmt.Sprintf(format, args...)
		res.Errors = append(res.Errors, msg)
		res.Checks = append(res.Checks, preflightCheck{name, "error", msg})
	}
	warnf := func(name, format string, args ...any) {
		msg := fmt.Sprintf(format, args...)
		res.Warnings = append(res.Warnings, msg)
		res.Checks = append(res.Checks, preflightCheck{name, "warn", msg})
	}
	okf := func(name, format string, args ...any) {
		res.Checks = append(res.Checks, preflightCheck{name, "ok", fmt.Sprintf(format, args...)})
	}

	// 1. 内核 × 协议 × 传输 × TLS 的组合本身是否成立
	spec, hasCore := ibSpecs[in.Core]
	if !hasCore {
		errf("协议组合", "未知内核 %q：可选 singbox / xray / mihomo", in.Core)
	} else {
		if !contains(spec.Protocols, in.Protocol) {
			errf("协议组合", "%s 不支持 %s：可用的有 %s", in.Core, in.Protocol, strings.Join(spec.Protocols, " / "))
		}
		if in.Transport != "" && !contains(spec.Transports, in.Transport) {
			errf("协议组合", "%s 不支持传输 %q：可选 %s", in.Core, in.Transport, strings.Join(spec.Transports, " / "))
		}
		if in.TLS != "" && !contains(spec.TLS, in.TLS) {
			errf("协议组合", "%s 不支持 TLS 模式 %q：可选 %s", in.Core, in.TLS, strings.Join(spec.TLS, " / "))
		}
	}

	// 2. QUIC 类协议的三条硬约束（渲染器会拒，但报错只有一句英文）
	if protoNeedsCert(in.Protocol) {
		if in.TLS != "tls" {
			errf("TLS 要求", "%s 跑在 QUIC 上，必须用标准 TLS：把「TLS」改成 tls 并填证书（没有域名就用下方的「生成自签证书」）", in.Protocol)
		}
		if in.Transport != "" && in.Transport != "tcp" {
			errf("传输", "%s 自带传输层，不能再选传输 %q：留空或 tcp", in.Protocol, in.Transport)
		}
	}

	// 3. 证书：路径、配对、有效期、SNI 覆盖
	if in.TLS == "tls" {
		certPath := strings.TrimSpace(core.Field(in.Settings, "certificate_path"))
		keyPath := strings.TrimSpace(core.Field(in.Settings, "key_path"))
		sni := strings.TrimSpace(core.Field(in.Settings, "server_name"))
		switch {
		case certPath == "" && keyPath == "":
			if protoNeedsCert(in.Protocol) {
				errf("证书", "%s 必须有证书：点「生成自签证书」即可，不用域名", in.Protocol)
			} else {
				warnf("证书", "证书路径留空：只有面板 ACME 已经为该域名签过证书时才成立；没有域名请生成自签证书")
			}
		case certPath == "" || keyPath == "":
			errf("证书", "证书与私钥必须成对填写（现在只填了%s）", map[bool]string{true: "私钥路径", false: "证书路径"}[certPath == ""])
		default:
			rep := certmgr.InspectCertificate(certPath, keyPath, sni)
			for _, p := range rep.Problems {
				errf("证书", "%s", p)
			}
			for _, w := range rep.Warnings {
				warnf("证书", "%s", w)
			}
			if rep.OK {
				okf("证书", "可用：%s 到期，覆盖 %s", rep.NotAfter.Format("2006-01-02"), strings.Join(rep.DNS, "、"))
			}
		}
		// 证书文件名里带路径分隔符之类只可能在手填时出现，挡一下免得渲染出奇怪的值
		for _, p := range []string{certPath, keyPath} {
			if p != "" && filepath.Base(p) == "." {
				errf("证书", "证书路径 %q 不像一个文件路径", p)
			}
		}
	}

	// 4. 端口：范围、库内冲突、操作系统层面是否已被占用
	if in.Port < 1 || in.Port > 65535 {
		errf("端口", "端口 %d 不合法：必须是 1-65535", in.Port)
	} else if msg := a.validatePortConflict(in, in.ID); msg != "" {
		errf("端口", "%s", msg)
	} else if in.Enabled && !in.Draft {
		protos := firewall.ProtoList(in.Protocol, in.Transport)
		probes := probePorts(in.Listen, in.Port, protos)
		if len(probes) == 0 {
			okf("端口", "空闲：%d/%s", in.Port, strings.Join(protos, "+"))
		} else {
			// 权限失败和占用失败必须分开说：非 root 跑面板时绑 443 会 EACCES，
			// 报成「被别的程序占用」会让用户去杀一个根本不存在的进程。
			var busy []string
			permErr := ""
			for _, pr := range probes {
				if isPermissionErr(pr.Err) {
					permErr = pr.Err.Error()
					continue
				}
				busy = append(busy, pr.Proto)
			}
			switch {
			case permErr != "":
				// 说「无权绑定」还不够：同一句 EACCES 背后是「缺哪条能力」这件事，
				// 而缺的那条在 Linux 上是可查的。查得到就点名（并给出 AmbientCapabilities
				// 这条改法）；查不到（非 Linux / 读不到位图）保留原来的通用说法，不编结论。
				msg := fmt.Sprintf("当前进程无权绑定端口 %d（%s）：1024 以下需要 root 或 CAP_NET_BIND_SERVICE；不想提权就换 1024 以上", in.Port, permErr)
				if rep := privcap.Check(privcap.NeedsForPort(in.Name+"（"+in.Protocol+"）", in.Port)); rep.Judged && len(rep.Missing) > 0 {
					msg = rep.Why + "（内核原话：" + permErr + "）"
				}
				errf("端口", "%s", msg)
			case a.selfHoldsPort(in, busy):
				// 自己这条入站已经应用过：端口被自己的内核占着是正常状态，
				// 编辑保存后会重启并重新绑定，不能报成「别人的程序占了」。
				warnf("端口", "端口 %d 当前由这条入站自己的内核占用（%s），保存并应用后会重新绑定", in.Port, strings.Join(busy, "+"))
			default:
				errf("端口", "端口 %d 已被其它程序占用（%s）：%s。换一个端口，或先停掉占用它的进程", in.Port, strings.Join(busy, "+"), probes[0].Err.Error())
			}
		}
	}

	// 5. 用户凭据：QUIC / 密码类协议没有密码就起不来，而界面上「加一行空密码」
	//    是不会被拦的（保存也允许），最后表现成「客户端 401 / 握手即断」。
	if clients != nil {
		if needsPassword(in.Protocol) {
			empty := 0
			for _, c := range *clients {
				if strings.TrimSpace(c.Credential) == "" {
					empty++
				}
			}
			if empty > 0 && len(*clients) == empty {
				errf("用户", "%s 至少要有一个带密码的用户：%d 个用户全是空密码", in.Protocol, empty)
			} else if empty > 0 {
				warnf("用户", "有 %d 个用户没填密码：这些账号会连不上（其余 %d 个不受影响）", empty, len(*clients)-empty)
			}
		}
	}

	res.OK = len(res.Errors) == 0
	return res
}

func needsPassword(proto string) bool {
	switch proto {
	case "trojan", "hysteria2", "tuic", "anytls", "shadowsocks", "socks", "http", "mixed":
		return true
	}
	return false
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

// portProbe 是一次失败的 bind：哪个协议族、原始错误。
type portProbe struct {
	Proto string
	Err   error
}

// isPermissionErr 判断失败原因是「没权限」而不是「被占用」。
// 各平台的措辞不同（EACCES / "permission denied" / "access is denied"），
// 所以既看 errno 也看文本。
func isPermissionErr(err error) bool {
	if err == nil {
		return false
	}
	if os.IsPermission(err) {
		return true
	}
	l := strings.ToLower(err.Error())
	return strings.Contains(l, "permission denied") || strings.Contains(l, "access is denied")
}

// probePorts 试着真的 bind 一次，返回失败的协议族与原因。
//
// 为什么不用 `lsof` / `ss`：这两个命令在精简系统上不一定有（见 WT-03 那类坑），
// 而 bind 是内核自己的判断，跨平台、不受工具缺失影响。
func probePorts(listen string, port int, protos []string) (failed []portProbe) {
	host := strings.TrimSpace(listen)
	if host == "" || host == "0.0.0.0" || host == "::" {
		host = ""
	}
	wildcard := host == ""
	for _, proto := range protos {
		switch proto {
		case "udp":
			pc, err := net.ListenPacket("udp", net.JoinHostPort(host, fmt.Sprint(port)))
			if err != nil {
				failed = append(failed, portProbe{"udp", err})
				continue
			}
			pc.Close()
			// 通配地址能绑上不代表没事：BSD 系允许「0.0.0.0:P」与
			// 「127.0.0.1:P」同时存在，而内核真去绑 0.0.0.0 时在 Linux 上会
			// 失败。再探一次回环，让两个平台的判断一致。
			if wildcard {
				if pc, err := net.ListenPacket("udp", net.JoinHostPort("127.0.0.1", fmt.Sprint(port))); err != nil {
					failed = append(failed, portProbe{"udp", err})
				} else {
					pc.Close()
				}
			}
		default:
			ln, err := net.Listen("tcp", net.JoinHostPort(host, fmt.Sprint(port)))
			if err != nil {
				failed = append(failed, portProbe{"tcp", err})
				continue
			}
			ln.Close()
			if wildcard {
				if ln, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", fmt.Sprint(port))); err != nil {
					failed = append(failed, portProbe{"tcp", err})
				} else {
					ln.Close()
				}
			}
		}
	}
	return failed
}

// selfHoldsPort 判断这些被占的协议族是否正由「这条入站自己」的内核持有。
func (a *Server) selfHoldsPort(in *model.Inbound, busy []string) bool {
	if in.ID == 0 {
		return false
	}
	all, err := a.Store.ListInbounds("")
	if err != nil {
		return false
	}
	for _, o := range all {
		if o.ID != in.ID || !o.Enabled || o.Draft {
			continue
		}
		protos := firewall.ProtoList(o.Protocol, o.Transport)
		for _, b := range busy {
			if contains(protos, b) {
				return true
			}
		}
	}
	return false
}
