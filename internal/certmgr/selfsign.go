package certmgr

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"fmt"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// 自签证书：给「没有域名」的入站用。
//
// 为什么要有这一段：入站里的 hysteria2 / tuic / anytls 以及所有 TLS 入站都
// 需要一对证书；面板原来的证书管理器只做 ACME，而 ACME 必须有域名。于是
// 没有域名的人只能自己 openssl 造两张 pem，再手填两条绝对路径——填错一格
// 的后果是「保存成功、应用时内核退出」，错误还只在日志里。这里把它变成
// 一次按钮：生成、落盘、路径直接回填。
//
// 边界（必须说清，界面上也要写）：自签只解决加密与「能启动」，不解决身份
// 认证。客户端必须允许不安全证书（或事先信任这一张），否则会报证书错误；
// 中间人拿一张同样自签的证书也能冒充，只是没有私钥解不开流量——这一点与
// 面板自身的 HTTPS 自签完全同源（见 internal/api/paneltls.go）。

// SelfSignedResult 生成结果，直接回填到入站表单的两条路径。
type SelfSignedResult struct {
	CertPath string    `json:"cert_path"`
	KeyPath  string    `json:"key_path"`
	Hosts    []string  `json:"hosts"`
	NotAfter time.Time `json:"not_after"`
	Subject  string    `json:"subject"`
}

// GenerateSelfSigned 在 dir 下写 fullchain.pem / privkey.pem。
//
// hosts 的第一个进 CN，全部进 SAN；域名与 IP 自动分流，写错形态的直接拒
// （把 "1.2.3.4" 当 DNS 写进 SAN，客户端按 IP 校验时会失配）。
// 已有同名文件且 overwrite=false 时返回错误而不是覆盖：覆盖会让已经发出去
// 的客户端配置一起失效。
func GenerateSelfSigned(dir string, hosts []string, days int, overwrite bool) (*SelfSignedResult, error) {
	if len(hosts) == 0 {
		return nil, fmt.Errorf("至少填一个域名或 IP：客户端会用它的 SNI 校验这张证书")
	}
	if days <= 0 {
		days = 3650 // 自签不受公有 CA 的 398 天上限约束，给足十年
	}
	dns, ips, err := splitHosts(hosts)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("创建证书目录失败：%w", err)
	}
	certPath := filepath.Join(dir, "fullchain.pem")
	keyPath := filepath.Join(dir, "privkey.pem")
	if !overwrite {
		for _, p := range []string{certPath, keyPath} {
			if _, err := os.Stat(p); err == nil {
				return nil, fmt.Errorf("%s 已存在；要重新生成请勾选覆盖（旧证书一旦被客户端信任，换新会让它报错）", p)
			}
		}
	}

	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, fmt.Errorf("生成私钥失败：%w", err)
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	if err != nil {
		return nil, fmt.Errorf("生成序列号失败：%w", err)
	}
	now := time.Now()
	cn := hosts[0]
	tmpl := &x509.Certificate{
		SerialNumber:          serial,
		Subject:               pkix.Name{CommonName: cn, Organization: []string{"triune-panel self-signed"}},
		NotBefore:             now.Add(-time.Hour), // 容一手客户端与本机的时钟漂移
		NotAfter:              now.AddDate(0, 0, days),
		KeyUsage:              x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment | x509.KeyUsageCertSign,
		ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		BasicConstraintsValid: true,
		IsCA:                  true, // 自签要能被当成链尾，sing-box / mihomo 都会顺着它验
		DNSNames:              dns,
		IPAddresses:           ips,
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		return nil, fmt.Errorf("签发证书失败：%w", err)
	}
	keyDER, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		return nil, fmt.Errorf("编码私钥失败：%w", err)
	}
	if err := writePEM(certPath, "CERTIFICATE", der); err != nil {
		return nil, err
	}
	if err := writePEM(keyPath, "PRIVATE KEY", keyDER); err != nil {
		return nil, err
	}
	return &SelfSignedResult{
		CertPath: certPath, KeyPath: keyPath, Hosts: hosts,
		NotAfter: tmpl.NotAfter, Subject: cn,
	}, nil
}

// writePEM 先写临时文件再 rename：中途断电不会留下半张证书，
// 而半张证书在启动期的表现是「找不到证书」——比没有更难查。
func writePEM(path, block string, der []byte) error {
	buf := pem.EncodeToMemory(&pem.Block{Type: block, Bytes: der})
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, buf, 0o600); err != nil {
		return fmt.Errorf("写入 %s 失败：%w", path, err)
	}
	if err := os.Rename(tmp, path); err != nil {
		os.Remove(tmp)
		return fmt.Errorf("落盘 %s 失败：%w", path, err)
	}
	return nil
}

func splitHosts(hosts []string) (dns []string, ips []net.IP, err error) {
	seen := map[string]bool{}
	for _, raw := range hosts {
		h := strings.TrimSpace(raw)
		if h == "" {
			continue
		}
		if seen[h] {
			continue
		}
		seen[h] = true
		if ip := net.ParseIP(h); ip != nil {
			ips = append(ips, ip)
			continue
		}
		// 只做形态校验，不查 DNS：没有域名的场景里这条路径根本不该联网。
		if strings.ContainsAny(h, " /:") || !strings.Contains(h, ".") {
			return nil, nil, fmt.Errorf("%q 不是合法域名或 IP：域名要写成 hy2.local 这种形态，IP 直接写地址", h)
		}
		dns = append(dns, h)
	}
	if len(dns) == 0 && len(ips) == 0 {
		return nil, nil, fmt.Errorf("证书至少需要一个域名或 IP")
	}
	return dns, ips, nil
}

// CertReport 证书体检结果。Problems 阻断（保存期就该拦），Warnings 提示。
type CertReport struct {
	OK       bool      `json:"ok"`
	NotAfter time.Time `json:"not_after"`
	DNS      []string  `json:"dns"`
	SelfSig  bool      `json:"self_signed"`
	Problems []string  `json:"problems"`
	Warnings []string  `json:"warnings"`
}

// InspectCertificate 检查一对证书路径是否「能让内核起来且客户端连得上」。
//
// 四件事，每一件都对应一类真实故障：
//  1. 文件不存在 / 不可读——内核启动即退出，日志只有一句 openssl 风格的话；
//  2. 私钥与证书不配对——sing-box / mihomo 都在启动时才炸；
//  3. 已过期 / 尚未生效——客户端握手失败，服务端看起来一切正常；
//  4. SNI 不在证书 SAN 里——客户端按 SNI 校验必失败，这在使用自签证书时最常犯：
//     证书签给了 hy2.local，表单里 SNI 却留空或写了别的域名。
func InspectCertificate(certPath, keyPath, sni string) *CertReport {
	rep := &CertReport{}
	problem := func(f string, a ...any) { rep.Problems = append(rep.Problems, fmt.Sprintf(f, a...)) }
	warn := func(f string, a ...any) { rep.Warnings = append(rep.Warnings, fmt.Sprintf(f, a...)) }

	if strings.TrimSpace(certPath) == "" {
		problem("证书路径为空")
	}
	if strings.TrimSpace(keyPath) == "" {
		problem("私钥路径为空")
	}
	if len(rep.Problems) > 0 {
		return rep
	}
	pair, err := tls.LoadX509KeyPair(certPath, keyPath)
	if err != nil {
		if os.IsNotExist(err) || strings.Contains(err.Error(), "no such file") {
			problem("证书或私钥文件不存在（%s / %s）", certPath, keyPath)
			return rep
		}
		if strings.Contains(err.Error(), "private key does not match") {
			problem("私钥与证书不配对：这两条路径不是同一次签发出来的")
			return rep
		}
		problem("证书无法加载：%v", err)
		return rep
	}
	leaf, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil {
		problem("证书解析失败：%v", err)
		return rep
	}
	rep.NotAfter = leaf.NotAfter
	rep.DNS = leaf.DNSNames
	rep.SelfSig = leaf.Issuer.String() == leaf.Subject.String()
	now := time.Now()
	if now.After(leaf.NotAfter) {
		problem("证书已于 %s 过期", leaf.NotAfter.Format("2006-01-02"))
	} else if now.Before(leaf.NotBefore) {
		problem("证书要到 %s 才生效（检查服务端时钟）", leaf.NotBefore.Format("2006-01-02"))
	} else if leaf.NotAfter.Sub(now) < 14*24*time.Hour {
		warn("证书 %s 到期，记得换新并同步客户端", leaf.NotAfter.Format("2006-01-02"))
	}
	if rep.SelfSig {
		warn("这是自签证书：客户端需要允许不安全证书，或事先把这张证书加入信任")
	}
	if s := strings.TrimSpace(sni); s != "" {
		if !certCovers(leaf, s) {
			problem("SNI %q 不在证书的域名列表里（证书签给 %s）：客户端会按 SNI 校验证书并失败",
				s, strings.Join(append(append([]string{}, leaf.DNSNames...), ipStrings(leaf)...), "、"))
		}
	} else if rep.SelfSig {
		warn("SNI 留空：内核会用证书的 CN / 第一个域名，客户端也要填同一个名字")
	}
	rep.OK = len(rep.Problems) == 0
	return rep
}

func certCovers(c *x509.Certificate, host string) bool {
	if ip := net.ParseIP(host); ip != nil {
		for _, got := range c.IPAddresses {
			if got.Equal(ip) {
				return true
			}
		}
		return false
	}
	for _, name := range c.DNSNames {
		if matchHost(name, host) {
			return true
		}
	}
	return matchHost(c.Subject.CommonName, host)
}

// matchHost 支持一级通配（*.example.com），与 TLS 校验规则一致：
// 通配只能顶掉最左一段，且不能匹配裸域。
func matchHost(pattern, host string) bool {
	pattern = strings.ToLower(strings.TrimSuffix(pattern, "."))
	host = strings.ToLower(strings.TrimSuffix(host, "."))
	if pattern == host {
		return true
	}
	if strings.HasPrefix(pattern, "*.") {
		suffix := pattern[1:] // ".example.com"
		if !strings.HasSuffix(host, suffix) {
			return false
		}
		left := strings.TrimSuffix(host, suffix)
		return left != "" && !strings.Contains(left, ".")
	}
	return false
}

func ipStrings(c *x509.Certificate) []string {
	out := make([]string, 0, len(c.IPAddresses))
	for _, ip := range c.IPAddresses {
		out = append(out, ip.String())
	}
	return out
}
