package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type preflightResp struct {
	OK       bool     `json:"ok"`
	Errors   []string `json:"errors"`
	Warnings []string `json:"warnings"`
	Checks   []struct {
		Name   string `json:"name"`
		Level  string `json:"level"`
		Detail string `json:"detail"`
	} `json:"checks"`
}

func preflight(t *testing.T, a *Server, body string) preflightResp {
	t.Helper()
	h := a.Handler()
	tok := loginForToken(t, a)
	w := apiReq(t, h, tok, "POST", "/api/inbounds/preflight", body)
	if w.Code != http.StatusOK {
		t.Fatalf("体检接口应 200（结论放在 body 里），实际 %d: %s", w.Code, w.Body.String())
	}
	var out preflightResp
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatalf("解析: %v / %s", err, w.Body.String())
	}
	return out
}

func joined(xs []string) string { return strings.Join(xs, " | ") }

// 这条是用户报的那个问题的核心：hysteria2 选了 none，保存能过，应用时内核
// 只回一句 "TLS required"。必须在保存前就拦，并且说清怎么改。
func TestPreflightBlocksHysteria2WithoutTLS(t *testing.T) {
	a := newAuthTestServer(t)
	r := preflight(t, a, `{"name":"hy2","core":"singbox","protocol":"hysteria2","port":36712,
		"transport":"","tls":"none","settings":"{}","enabled":true}`)
	if r.OK {
		t.Fatal("hysteria2 + tls none 必须判失败")
	}
	if !strings.Contains(joined(r.Errors), "标准 TLS") {
		t.Fatalf("应说明必须用标准 TLS，实际: %s", joined(r.Errors))
	}
}

func TestPreflightBlocksUnknownCombo(t *testing.T) {
	a := newAuthTestServer(t)
	r := preflight(t, a, `{"name":"wg","core":"singbox","protocol":"wireguard","port":51820,
		"transport":"","tls":"none","settings":"{}","enabled":false}`)
	if r.OK || !strings.Contains(joined(r.Errors), "不支持") {
		t.Fatalf("singbox + wireguard 应判失败，实际 ok=%v errs=%s", r.OK, joined(r.Errors))
	}
	// 同一组值换个内核就成立：说明判的是组合而不是协议本身
	r = preflight(t, a, `{"name":"wg2","core":"xray","protocol":"wireguard","port":51820,
		"transport":"","tls":"none","settings":"{}","enabled":false}`)
	if !r.OK {
		t.Fatalf("xray + wireguard 应通过，实际: %s", joined(r.Errors))
	}
}

// 端口预检必须真的 bind 一次：用户在别处跑着 nginx，保存时就得知道。
func TestPreflightDetectsBusyPort(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	port := ln.Addr().(*net.TCPAddr).Port

	a := newAuthTestServer(t)
	r := preflight(t, a, fmt.Sprintf(`{"name":"v","core":"singbox","protocol":"vless","port":%d,
		"transport":"tcp","tls":"none","settings":"{}","enabled":true}`, port))
	if r.OK || !strings.Contains(joined(r.Errors), "已被其它程序占用") {
		t.Fatalf("应报端口被占用，实际 ok=%v errs=%s", r.OK, joined(r.Errors))
	}
	// 草稿不参与渲染，也不该被端口拦住：它还没打算启用
	r = preflight(t, a, fmt.Sprintf(`{"name":"v","core":"singbox","protocol":"vless","port":%d,
		"transport":"tcp","tls":"none","settings":"{}","enabled":false,"draft":true}`, port))
	if !r.OK {
		t.Fatalf("草稿不该因端口占用失败，实际: %s", joined(r.Errors))
	}
}

// 自己这条入站已经占着端口是正常状态（编辑后再保存），不能报成别人占的。
func TestPreflightTreatsSelfHeldPortAsWarning(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	port := ln.Addr().(*net.TCPAddr).Port

	a := newAuthTestServer(t)
	h := a.Handler()
	tok := loginForToken(t, a)
	w := apiReq(t, h, tok, "POST", "/api/inbounds", fmt.Sprintf(
		`{"name":"self","core":"singbox","protocol":"vless","port":%d,"transport":"tcp","tls":"none","settings":"{}","enabled":true}`, port))
	if w.Code != http.StatusOK {
		t.Fatalf("建入站: %d %s", w.Code, w.Body.String())
	}
	var created struct {
		ID int64 `json:"id"`
	}
	json.Unmarshal(w.Body.Bytes(), &created)

	r := preflight(t, a, fmt.Sprintf(`{"id":%d,"name":"self","core":"singbox","protocol":"vless","port":%d,
		"transport":"tcp","tls":"none","settings":"{}","enabled":true}`, created.ID, port))
	if !r.OK {
		t.Fatalf("自己的入站占着自己的端口不该判失败: %s", joined(r.Errors))
	}
	if !strings.Contains(joined(r.Warnings), "自己的内核占用") {
		t.Fatalf("应给一条「自己的内核占着」的提示，实际: %s", joined(r.Warnings))
	}
}

// 证书 SNI 不匹配：内核能起来、客户端全连不上，是最难自查的一种。必须拦。
func TestPreflightBlocksCertSNIMismatch(t *testing.T) {
	a := newAuthTestServer(t)
	h := a.Handler()
	tok := loginForToken(t, a)
	w := apiReq(t, h, tok, "POST", "/api/certs/selfsigned",
		`{"hosts":["hy2.local"],"days":30}`)
	if w.Code != http.StatusOK {
		t.Fatalf("生成自签: %d %s", w.Code, w.Body.String())
	}
	var gen struct {
		CertPath string `json:"cert_path"`
		KeyPath  string `json:"key_path"`
		OK       bool   `json:"ok"`
	}
	json.Unmarshal(w.Body.Bytes(), &gen)
	if !gen.OK || gen.CertPath == "" || gen.KeyPath == "" {
		t.Fatalf("生成结果不可用: %+v", gen)
	}
	for _, p := range []string{gen.CertPath, gen.KeyPath} {
		if !filepath.IsAbs(p) {
			t.Errorf("路径必须是绝对路径（内核直接读）: %s", p)
		}
		if _, err := os.Stat(p); err != nil {
			t.Errorf("文件没落盘: %v", err)
		}
	}

	settings := fmt.Sprintf(`{"certificate_path":%q,"key_path":%q,"server_name":"wrong.example.com"}`,
		gen.CertPath, gen.KeyPath)
	r := preflight(t, a, fmt.Sprintf(`{"name":"hy2","core":"singbox","protocol":"hysteria2","port":36713,
		"transport":"","tls":"tls","settings":%q,"enabled":true}`, settings))
	if r.OK || !strings.Contains(joined(r.Errors), "证书") {
		t.Fatalf("SNI 不匹配应判失败，实际 ok=%v errs=%s", r.OK, joined(r.Errors))
	}

	// 把 SNI 改成证书里的名字就应该通过（端口必须是空闲的）
	settings = fmt.Sprintf(`{"certificate_path":%q,"key_path":%q,"server_name":"hy2.local"}`,
		gen.CertPath, gen.KeyPath)
	r = preflight(t, a, fmt.Sprintf(`{"name":"hy2","core":"singbox","protocol":"hysteria2","port":36714,
		"transport":"","tls":"tls","settings":%q,"enabled":true}`, settings))
	if !r.OK {
		t.Fatalf("名字对上了却判失败: %s", joined(r.Errors))
	}
}

// 空密码用户：hysteria2 的认证是「用户名→密码」，密码空的账号连不上，
// 而保存链路是不拦的（导入场景需要保留原样），所以只能在体检里提示。
func TestPreflightWarnsEmptyCredentials(t *testing.T) {
	a := newAuthTestServer(t)
	r := preflight(t, a, `{"name":"hy2","core":"singbox","protocol":"hysteria2","port":36715,
		"transport":"","tls":"none","settings":"{}","enabled":false,
		"clients":[{"name":"u1","credential":""},{"name":"u2","credential":""}]}`)
	if !strings.Contains(joined(r.Errors), "空密码") {
		t.Fatalf("全空密码应判失败，实际: %s / %s", joined(r.Errors), joined(r.Warnings))
	}
}

// 目录名不能被 hosts / name 带出 selfsigned 目录（../ 之类）。
func TestSelfSignedSlugStaysInside(t *testing.T) {
	for _, name := range []string{"../../evil", "..", "/etc/passwd", "a/b"} {
		got := selfSignedSlug(name, "x.local")
		if strings.Contains(got, "/") || strings.Contains(got, "..") || got == "" {
			t.Errorf("name=%q → %q，越界了", name, got)
		}
	}
	if got := selfSignedSlug("", "10.0.0.9"); got != "10.0.0.9" {
		t.Errorf("空名字应退回第一个 host，得到 %q", got)
	}
}

// 绑 443 失败时要分清「没权限」和「被占用」：前者让用户提权或换端口，
// 后者才让他去找占用进程。搞反了就会去杀一个不存在的 nginx。
func TestIsPermissionErr(t *testing.T) {
	if !isPermissionErr(errors.New("listen tcp 0.0.0.0:443: bind: permission denied")) {
		t.Error("permission denied 应判为权限问题")
	}
	if isPermissionErr(errors.New("listen tcp 0.0.0.0:443: bind: address already in use")) {
		t.Error("address already in use 不是权限问题")
	}
	if isPermissionErr(nil) {
		t.Error("nil 不是权限问题")
	}
}
