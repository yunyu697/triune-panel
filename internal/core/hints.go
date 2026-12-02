package core

import "strings"

// KernelHint 把内核日志翻成「该改哪一格」。
//
// 内核的报错只描述现象，而且常常埋在启动日志中间：用户拿到的是
//
//	FATAL start service: start inbound[0]: listen tcp 0.0.0.0:443:
//	      bind: address already in use
//
// ——他知道「443 有问题」，但不知道是「装了 nginx」「上一条入站还开着」
// 还是「面板自己占着」。这层映射不改变任何判断，只把同一句日志补一句
// 能照做的结论；认不出来就返回空串，绝不猜（错误建议比没有建议更贵）。
func KernelHint(log string) string {
	l := strings.ToLower(log)
	has := func(subs ...string) bool {
		for _, s := range subs {
			if strings.Contains(l, s) {
				return true
			}
		}
		return false
	}

	switch {
	case has("private key does not match", "key does not match", "no such file or directory") && has("cert", "key", "pem"):
		return "证书与私钥对不上，或者其中一个文件不存在：重新在「入站 → TLS」里选一次证书，或点「生成自签证书」重新生成一对"
	case has("certificate has expired", "certificate expired", "x509: certificate has expired"):
		return "证书已经过期：换一张有效证书（自签的话重新生成），客户端也要同步更新"
	case has("failed to load certificate", "x509:", "tls: failed to find any pem data"):
		return "证书文件读不出来：确认路径指向的是 PEM 文件，且面板进程有读权限"
	case has("tls required", "tls is required"):
		return "这个协议必须用 TLS：把「TLS」改成 tls 并填证书（没有域名就用「生成自签证书」）"
	case has("unknown field \"transport\"", "unknown field `transport`", "unknown field transport"):
		return "该协议自带传输层，不能填 transport：把「传输」留空或选 tcp"
	case has("address already in use"):
		return "端口已被占用：面板自己的另一条入站、系统服务（nginx / apache）或别的程序都可能占着。换一个端口，或先停掉占用它的进程"
	case has("permission denied") && has(":443", ":80", "bind"):
		return "1024 以下的端口需要特权：用 root / CAP_NET_BIND_SERVICE 跑面板，或把端口换成 1024 以上"
	case has("operation not permitted", "permission denied"):
		return "权限不足：面板进程读不到证书/配置，或没有绑定该端口、放行防火墙的权限"
	case has("unknown field"):
		return "配置里出现了该内核不认识的字段：多半是「协议 × 传输 × TLS」组合不被支持，回到入站表单换一组"
	case has("invalid uuid", "invalid user", "invalid password", "no users"):
		return "用户凭据不合法或为空：检查这个入站的用户列表，UUID / 密码不能为空"
	case has("initialize inbound", "start inbound"):
		return "该入站初始化失败：原因通常是它前面那几行日志（证书、端口、字段不被支持）"
	}
	return ""
}
