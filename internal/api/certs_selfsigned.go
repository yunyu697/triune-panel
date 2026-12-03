package api

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"triune/internal/certmgr"
)

// POST /api/certs/selfsigned：一键生成自签证书。
//
// 为什么这件事必须做进界面：QUIC 类协议（hysteria2 / tuic / anytls）和
// trojan 都强制要求证书，而「没有域名」的用户占了自建的大多数。以前他们
// 只能自己去搜 openssl 命令、在指定目录里生成一对文件、再把两个绝对路径
// 抄回来——面板明明有能力（ACME 那套就是现成的），却把这一步推给用户。
//
// 生成的目录是 data/certs/selfsigned/<名字>/，与 ACME 的 data/certs/<slug>/
// 分开：自签证书 renewal 逻辑完全不适用，混在一起会让「证书到期」那张表
// 分不清哪些是能自动续的。
type selfSignedReq struct {
	Hosts     []string `json:"hosts"`     // 证书覆盖的名字 / IP；第一个进 CN
	Days      int      `json:"days"`      // 有效期天数；0 → 3650
	Name      string   `json:"name"`      // 目录名，留空按第一个 host 取
	Overwrite bool     `json:"overwrite"` // 覆盖已有文件（换证书会让老客户端全部失效）
}

func (a *Server) handleCertsSelfSigned(w http.ResponseWriter, r *http.Request) {
	var req selfSignedReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		fail(w, 400, err.Error())
		return
	}
	if len(req.Hosts) == 0 {
		fail(w, 400, "至少填一个证书名字：有域名填域名，没有域名可以填一个假名字（例如 hy2.local），客户端 SNI 填同一个即可")
		return
	}
	dir := filepath.Join(a.DataDir, "certs", "selfsigned", selfSignedSlug(req.Name, req.Hosts[0]))
	res, err := certmgr.GenerateSelfSigned(dir, req.Hosts, req.Days, req.Overwrite)
	if err != nil {
		fail(w, 400, err.Error())
		return
	}
	// 生成完立刻按「要拿去填表单」的方式自检一遍：如果这里就不过，用户
	// 填进表单也一样过不了，不如当场说清楚。
	rep := certmgr.InspectCertificate(res.CertPath, res.KeyPath, req.Hosts[0])
	a.auditOK(r, AuditCert, "", "生成自签证书 "+strings.Join(res.Hosts, ","))
	writeJSON(w, 200, map[string]any{
		"cert_path": res.CertPath,
		"key_path":  res.KeyPath,
		"hosts":     res.Hosts,
		"not_after": res.NotAfter.Format(time.RFC3339),
		"subject":   res.Subject,
		"ok":        rep.OK,
		"warnings":  rep.Warnings,
		"problems":  rep.Problems,
		"msg": "已生成。证书是自签的：客户端必须允许不安全证书，SNI 填 " +
			req.Hosts[0] + "（与证书里的一致）",
	})
}

// selfSignedSlug 把用户给的名字收敛成安全的目录名。
// 不允许为空、不允许跳出 data/certs/selfsigned（../ 之类），只留 [a-z0-9.-]。
func selfSignedSlug(name, fallback string) string {
	s := strings.ToLower(strings.TrimSpace(name))
	if s == "" {
		s = strings.ToLower(strings.TrimSpace(fallback))
	}
	var b strings.Builder
	for _, c := range s {
		switch {
		case c >= 'a' && c <= 'z', c >= '0' && c <= '9', c == '.', c == '-':
			b.WriteRune(c)
		default:
			b.WriteByte('-')
		}
	}
	out := strings.Trim(b.String(), "-.")
	if out == "" || out == "." || out == ".." {
		return "selfsigned"
	}
	if len(out) > 64 {
		out = out[:64]
	}
	return out
}

// selfSignedRows 列出自签证书目录下的每一对文件。
//
// 为什么必须列出来：ACME 那套会自己续期、自己出现在 /api/certs 里；自签证书
// 不会（它没有到期提醒，也不会被自动换新）。生成完只弹一句 toast，关掉页面
// 之后就只剩 data/certs/selfsigned/<名字>/ 两个文件——用户下一步恰恰是把
// 这两条路径填进入站的 TLS 设置，看不见就只能靠记忆或者去翻目录。
func (a *Server) selfSignedRows() []map[string]any {
	root := filepath.Join(a.DataDir, "certs", "selfsigned")
	ents, err := os.ReadDir(root)
	if err != nil {
		return nil
	}
	out := []map[string]any{}
	for _, e := range ents {
		if !e.IsDir() {
			continue
		}
		dir := filepath.Join(root, e.Name())
		cp := filepath.Join(dir, "fullchain.pem")
		kp := filepath.Join(dir, "privkey.pem")
		if _, err := os.Stat(cp); err != nil {
			continue
		}
		rep := certmgr.InspectCertificate(cp, kp, "")
		row := map[string]any{
			"kind": "self-signed", "name": e.Name(),
			"not_after": rep.NotAfter.Format(time.RFC3339),
			"cert_path": cp, "key_path": kp,
			"ok": rep.OK, "problems": rep.Problems, "warnings": rep.Warnings,
		}
		if len(rep.DNS) > 0 {
			row["domains"] = rep.DNS
		}
		if !rep.OK && len(rep.Problems) > 0 {
			row["error"] = rep.Problems[0]
		}
		out = append(out, row)
	}
	return out
}

// DELETE /api/certs/selfsigned/{name}：删掉一张自签证书（连同目录）。
// 只删自签区，绝不碰 ACME 目录——那边删了证书会让线上入站直接起不来。
func (a *Server) handleSelfSignedDelete(w http.ResponseWriter, r *http.Request) {
	root := filepath.Join(a.DataDir, "certs", "selfsigned")
	name := selfSignedSlug(r.PathValue("name"), "")
	dir := filepath.Join(root, name)
	// 二次确认没有跳出目录：selfSignedSlug 已经收敛过一次，这里再挡一层。
	if !strings.HasPrefix(dir, root+string(os.PathSeparator)) {
		fail(w, 400, "名字不合法")
		return
	}
	if _, err := os.Stat(dir); err != nil {
		fail(w, 404, "没有这张自签证书："+name)
		return
	}
	if err := os.RemoveAll(dir); err != nil {
		fail(w, 400, "删除失败："+err.Error())
		return
	}
	a.auditOK(r, AuditCert, "", "删除自签证书 "+name)
	writeJSON(w, 200, map[string]any{"ok": 1, "msg": "已删除自签证书 " + name})
}
