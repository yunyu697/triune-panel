package link

import (
	"bytes"
	"crypto/x509"
	"encoding/pem"
	"os"
	"strings"
)

// SelfSigned 判断证书文件是不是自签（签发者与主体同名）。
//
// 为什么要判文件而不是看路径：用户可能把自签证书复制到任意目录再填进表单，
// 也可能把 CA 签的证书放进 certs/selfsigned 下面。路径只是线索，证书本身才是事实。
// 读不到、解不开一律返回 false——不猜，猜错会往所有链接里塞一个不该有的参数。
func SelfSigned(certPath string) bool {
	if certPath == "" {
		return false
	}
	raw, err := os.ReadFile(certPath)
	if err != nil {
		return false
	}
	for {
		var blk *pem.Block
		blk, raw = pem.Decode(raw)
		if blk == nil {
			return false
		}
		if blk.Type != "CERTIFICATE" {
			continue
		}
		c, err := x509.ParseCertificate(blk.Bytes)
		if err != nil {
			return false
		}
		return bytes.Equal(c.RawIssuer, c.RawSubject)
	}
}

// TuicCred 拆 tuic 的凭据。
//
// 面板里 tuic 的客户端凭据只存一个 UUID；而 sing-box / mihomo 两边的用户条目
// 同时要 uuid 和 password，服务端渲染时 password 取的就是同一个值。导出侧以前
// 按 "uuid:password" 拆，没有冒号时 password 留空——客户端拿着空密码去认证，
// 服务端一律回 `authentication: token mismatch`。这个失败和「自签证书没带
// insecure」是同一类：配置看着没问题，客户端就是连不上，日志里也没有一句
// 人话。导入 Clash 配置时凭据本来就是 uuid:password 两段，那种原样拆开。
func TuicCred(cred string) (uuid, password string) {
	if i := strings.Index(cred, ":"); i >= 0 {
		return cred[:i], cred[i+1:]
	}
	return cred, cred
}
