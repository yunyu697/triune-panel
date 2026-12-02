package certmgr

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"math/big"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// 生成出来的证书必须能被自己认成「能启动、能连」：文件在位、配对、未过期、
// SNI 落在 SAN 里。这四条合起来才是「用户点一下按钮就能用」。
func TestSelfSignedRoundTrip(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "hy2")
	res, err := GenerateSelfSigned(dir, []string{"hy2.local", "10.0.0.9"}, 30, false)
	if err != nil {
		t.Fatalf("生成失败: %v", err)
	}
	if res.CertPath != filepath.Join(dir, "fullchain.pem") || res.KeyPath != filepath.Join(dir, "privkey.pem") {
		t.Fatalf("落盘路径不对: %s / %s", res.CertPath, res.KeyPath)
	}
	for _, p := range []string{res.CertPath, res.KeyPath} {
		st, err := os.Stat(p)
		if err != nil {
			t.Fatalf("%s 没写出来: %v", p, err)
		}
		// 私钥必须只有属主可读：同机其它账号读到就等于拿到了证书身份。
		if st.Mode().Perm()&0o077 != 0 {
			t.Errorf("%s 权限过宽: %v", p, st.Mode().Perm())
		}
	}
	rep := InspectCertificate(res.CertPath, res.KeyPath, "hy2.local")
	if len(rep.Problems) > 0 {
		t.Fatalf("自己生成的证书却体检不过: %v", rep.Problems)
	}
	if !rep.OK || !rep.SelfSig {
		t.Errorf("期望 OK 且识别为自签，得到 %+v", rep)
	}
	// SNI 留空时自签要提示「客户端得填同一个名字」，否则用户必然踩一次
	if len(InspectCertificate(res.CertPath, res.KeyPath, "").Warnings) == 0 {
		t.Error("SNI 留空且自签，应给一条提示")
	}
}

// 证书签给 A、表单 SNI 填 B，是自签场景最常见的一次失败：内核起得来，
// 客户端握手一律失败，服务端日志干净。所以必须在保存期就拦。
func TestSelfSignedSNIMismatchIsBlocking(t *testing.T) {
	dir := t.TempDir()
	res, err := GenerateSelfSigned(dir, []string{"hy2.local"}, 30, false)
	if err != nil {
		t.Fatal(err)
	}
	rep := InspectCertificate(res.CertPath, res.KeyPath, "example.com")
	if rep.OK || len(rep.Problems) == 0 {
		t.Fatalf("SNI 不匹配必须阻断，得到 %+v", rep)
	}
	// IP 形态的 SNI 只能由 IP SAN 覆盖
	if rep := InspectCertificate(res.CertPath, res.KeyPath, "10.0.0.9"); rep.OK {
		t.Error("证书没签给这个 IP，却被判通过")
	}
}

func TestSelfSignedPairMismatchIsBlocking(t *testing.T) {
	a, _ := GenerateSelfSigned(filepath.Join(t.TempDir(), "a"), []string{"a.local"}, 30, false)
	b, _ := GenerateSelfSigned(filepath.Join(t.TempDir(), "b"), []string{"b.local"}, 30, false)
	rep := InspectCertificate(a.CertPath, b.KeyPath, "a.local")
	if rep.OK {
		t.Fatal("证书 A + 私钥 B 必须判失败")
	}
	if len(rep.Problems) == 0 || rep.Problems[0] == "" {
		t.Fatal("应给出可读原因")
	}
}

// 不覆盖是默认行为：已经发出去的客户端信任的是旧证书，静默换新会让它们
// 一起报错，所以第二次生成必须失败，除非调用方明确要求覆盖。
func TestSelfSignedRefusesOverwriteUnlessAsked(t *testing.T) {
	dir := t.TempDir()
	if _, err := GenerateSelfSigned(dir, []string{"x.local"}, 30, false); err != nil {
		t.Fatal(err)
	}
	if _, err := GenerateSelfSigned(dir, []string{"x.local"}, 30, false); err == nil {
		t.Fatal("第二次生成应拒绝覆盖")
	}
	if _, err := GenerateSelfSigned(dir, []string{"x.local"}, 30, true); err != nil {
		t.Fatalf("明确要求覆盖时不该失败: %v", err)
	}
}

func TestSelfSignedRejectsBadHosts(t *testing.T) {
	for _, h := range []string{"", "localhost", "a:b", "1.2.3.4/x"} {
		if _, err := GenerateSelfSigned(t.TempDir(), []string{h}, 30, false); err == nil {
			t.Errorf("%q 应被拒", h)
		}
	}
}

// 过期与「尚未生效」都要拦：客户端握手失败而服务端一切正常，最难查。
func TestInspectExpiredAndFuture(t *testing.T) {
	dir := t.TempDir()
	cert, key := writeTestPair(t, dir, time.Now().Add(-48*time.Hour), time.Now().Add(-24*time.Hour), "old.local")
	rep := InspectCertificate(cert, key, "old.local")
	if rep.OK {
		t.Fatal("过期证书必须判失败")
	}
	cert2, key2 := writeTestPair(t, dir, time.Now().Add(24*time.Hour), time.Now().Add(48*time.Hour), "future.local")
	if rep := InspectCertificate(cert2, key2, "future.local"); rep.OK {
		t.Fatal("尚未生效的证书必须判失败")
	}
}

func TestMatchHostWildcard(t *testing.T) {
	cases := []struct {
		pattern, host string
		want          bool
	}{
		{"hy2.local", "hy2.local", true},
		{"HY2.Local", "hy2.local", true},
		{"*.example.com", "a.example.com", true},
		{"*.example.com", "a.b.example.com", false},
		{"*.example.com", "example.com", false},
	}
	for _, c := range cases {
		if got := matchHost(c.pattern, c.host); got != c.want {
			t.Errorf("%s vs %s = %v, 期望 %v", c.pattern, c.host, got, c.want)
		}
	}
}

// writeTestPair 手搓一对自签证书，用来造过期 / 未生效这类「生成器不会产出」的状态。
func writeTestPair(t *testing.T, dir string, notBefore, notAfter time.Time, cn string) (string, string) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(time.Now().UnixNano()),
		Subject:      pkix.Name{CommonName: cn},
		NotBefore:    notBefore, NotAfter: notAfter,
		DNSNames:              []string{cn},
		KeyUsage:              x509.KeyUsageDigitalSignature | x509.KeyUsageCertSign,
		BasicConstraintsValid: true, IsCA: true,
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	kder, _ := x509.MarshalPKCS8PrivateKey(key)
	certPath := filepath.Join(dir, cn+"-c.pem")
	keyPath := filepath.Join(dir, cn+"-k.pem")
	if err := os.WriteFile(certPath, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(keyPath, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: kder}), 0o600); err != nil {
		t.Fatal(err)
	}
	return certPath, keyPath
}
