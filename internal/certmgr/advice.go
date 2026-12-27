package certmgr

// 签发失败时的「下一步」口径（KL-02）。
//
// ACME 的报错是给协议实现者看的英文：`urn:ietf:params:acme:error:dns`、
// `Cannot issue for "x": Domain name does not end with a valid public suffix`、
// `listen tcp :80: bind: address already in use`。界面上原来只原样贴一遍，
// 用户看完仍然不知道要去改什么——这一句就是补上的那一半。
//
// 三种构造成因分开给（而不是一句「签发失败，请检查配置」）：
//   - 域名这一环没通：解析不到本机、名字本身签不了公共证书
//   - 80 端口这一环没通：被别的程序占着，或面板没权限绑
//   - 与 CA 那一环没通：等响应超时、出不去、被速率限制
//
// 每一句都要能照着做：带一条可复制的命令或一个明确的动作。

import (
	"strings"
)

// IssueAdvice 把一次签发失败归到能动手的那一类上，返回「下一步：…」。
//
// 判不准时宁可给兜底那句（看原文 + 看日志），也不硬猜：猜错比不说更浪费时间。
func IssueAdvice(challenge string, err error) string {
	if err == nil {
		return ""
	}
	low := strings.ToLower(err.Error())
	switch {
	case hasAny(low,
		"no such host", "server misbehaving", "could not resolve", "nxdomain",
		"valid public suffix", "domain name does not", "urn:ietf:params:acme:error:dns",
		"lookup ", "not a public suffix", "rejectedidentifier",
	):
		return "下一步：先确认域名这一环——`dig +short <域名>` 要等于本机公网 IP，" +
			"域名本身也必须是能签公共证书的名字（内网名、.local、.invalid 都签不了），" +
			"改完 A 记录等 1–5 分钟再点「续期」"
	case hasAny(low,
		"address already in use", "bind: ", "listen tcp :80", "listen tcp :443",
		"permission denied", "cannot listen",
	):
		return "下一步：80（或 443）端口这一环没通——`ss -ltnp | grep ':80'` 看是谁占着，" +
			"腾出来（或给面板绑 80 的权限）再点「续期」；不想动 80 端口就改走 DNS-01"
	case hasAny(low,
		"invalidcontact", "contact email", "forbidden domain", "urn:ietf:params:acme:error:invalidcontact",
		"invalid email",
	):
		return "下一步：账户这一环没通——ACME 不收这个联系邮箱（`example.com` 这类保留域名会被直接拒绝），" +
			"换一个真实、你自己收得到的邮箱再点「续期」"
	case hasAny(low,
		"timeout", "timed out", "deadline exceeded", "i/o timeout", "temporarily unavailable",
		"connection refused", "no route to host", "rate limited", "too many",
	):
		return "下一步：与 CA 这一环没通（等响应超时 / 出不去被拦）——先确认这台机器出得去：" +
			"`curl -sI https://acme-v02.api.letsencrypt.org/directory`；" +
			"能通就过几分钟再点「续期」，不要连点（撞速率限制会等更久）"
	}
	if challenge == "dns-01" {
		return "下一步：看上面那句原文，再核对 DNS 服务商这一环——" +
			"`journalctl -u triune-panel -n 50` 里有完整握手过程；" +
			"凭据要对这个域名有写权限，TXT 记录通常 1–5 分钟生效"
	}
	return "下一步：看上面那句原文——`journalctl -u triune-panel -n 50` 里有完整握手过程；" +
		"HTTP-01 还要域名此刻解析到本机、80 端口可用"
}

// issueErrorMessage 拼出界面要显示的那一整句：原文 + 下一步。
//
// 原文必须留着：它是唯一能拿去搜索的证据；「下一步」是我们能替他判断的那一半。
func issueErrorMessage(err error, challenge string) string {
	if err == nil {
		return ""
	}
	adv := IssueAdvice(challenge, err)
	if adv == "" {
		return err.Error()
	}
	return err.Error() + "。" + adv
}

func hasAny(low string, needles ...string) bool {
	for _, n := range needles {
		if strings.Contains(low, n) {
			return true
		}
	}
	return false
}
