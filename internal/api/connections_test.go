package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"triune/internal/model"
)

// 下面两份样例是 2026-12-20 用真二进制抓的原始响应（真内核 + 真连接，只删了无关字段）。
// 字段名与取值形态都按当时实况保留——尤其是 mihomo 的 host/sniffHost 与 sing-box 的
// 整句 rule，这两处正是归一逻辑最容易想当然的地方。

const mihomoConnSample = `{
  "connections": [
    {
      "id": "abcd8c18-d22d-40c2-8718-2c9f901b069a",
      "metadata": {
        "network": "tcp", "type": "Socks5",
        "sourceIP": "127.0.0.1", "destinationIP": "127.0.0.1",
        "sourcePort": "56669", "destinationPort": "18081",
        "inboundName": "DEFAULT-MIXED", "inboundUser": "",
        "host": "localhost", "dnsMode": "hosts", "sniffHost": ""
      },
      "upload": 83, "download": 60,
      "start": "2026-12-20T20:24:44.509338+08:00",
      "chains": ["DIRECT"],
      "rule": "Domain", "rulePayload": "localhost"
    }
  ],
  "downloadTotal": 179, "uploadTotal": 167
}`

const singboxConnSample = `{
  "connections": [
    {
      "id": "8d0d0b53-8ee0-4576-8895-db67a4f8bfae",
      "metadata": {
        "network": "tcp", "type": "socks/in-1",
        "sourceIP": "127.0.0.1", "sourcePort": "56685",
        "destinationIP": "", "destinationPort": "18081",
        "host": "localhost", "dnsMode": "normal"
      },
      "upload": 81, "download": 60,
      "start": "2026-12-20T20:24:56.719455+08:00",
      "chains": ["direct"],
      "rule": "domain=localhost => route(direct)", "rulePayload": ""
    }
  ],
  "downloadTotal": 60, "uploadTotal": 81
}`

func TestNormalizeConnectionsMihomo(t *testing.T) {
	now := mustParse(t, "2026-12-20T20:25:00+08:00")
	v := normalizeConnections(model.CoreMihomo, []byte(mihomoConnSample), now)

	if !v.Supported || v.Total != 1 || len(v.Items) != 1 {
		t.Fatalf("应有 1 条受支持的连接，实际 supported=%v total=%d items=%d", v.Supported, v.Total, len(v.Items))
	}
	it := v.Items[0]
	if it.Host != "localhost" {
		t.Errorf("host 应取 metadata.host，实际 %q", it.Host)
	}
	// 这条是 socks5-hostname 带域名请求，host 来自请求本身而不是嗅探
	if it.HostSrc != "request" {
		t.Errorf("host_src 应为 request（客户端给了域名），实际 %q", it.HostSrc)
	}
	if it.Rule != "Domain · localhost" {
		t.Errorf("规则应拼成「名 · 参数」，实际 %q", it.Rule)
	}
	if it.Chain != "DIRECT" {
		t.Errorf("出站链应是 DIRECT，实际 %q", it.Chain)
	}
	if it.Target != "127.0.0.1:18081" {
		t.Errorf("目的地址应带端口，实际 %q", it.Target)
	}
	if it.Inbound != "DEFAULT-MIXED" {
		t.Errorf("入站名应取 inboundName，实际 %q", it.Inbound)
	}
	if it.AgeSec < 15 || it.AgeSec > 16 {
		t.Errorf("存活时长应按 start 算（约 15s），实际 %d", it.AgeSec)
	}
}

func TestNormalizeConnectionsSingBox(t *testing.T) {
	now := mustParse(t, "2026-12-20T20:25:00+08:00")
	v := normalizeConnections(model.CoreSingBox, []byte(singboxConnSample), now)

	if !v.Supported || len(v.Items) != 1 {
		t.Fatalf("应有 1 条，实际 %+v", v)
	}
	it := v.Items[0]
	// sing-box 的 rule 是整句，不能拆也不能改写——拆了就丢掉了「哪个出站」这半句
	if it.Rule != "domain=localhost => route(direct)" {
		t.Errorf("sing-box 的规则应原样保留整句，实际 %q", it.Rule)
	}
	// destinationIP 为空串时不能拼出 ":18081" 这种只有冒号的地址
	if it.Target != ":18081" {
		t.Errorf("目的 IP 缺失时应只给端口，实际 %q", it.Target)
	}
	if it.Inbound != "in-1" {
		t.Errorf("入站应从 type 的末段反查，实际 %q", it.Inbound)
	}
}

// 嗅探补回来的域名：host 是 IP、sniffHost 才是名字。
// 这一条是本接口存在的理由——KL-12 的症状在这里看得见。
func TestConnHostPrefersSniffWhenHostIsIP(t *testing.T) {
	host, src := connHost("203.0.113.7", "www.apple.com")
	if host != "www.apple.com" || src != "sniff" {
		t.Errorf("host 是 IP 时应改用 sniffHost，实际 %q / %q", host, src)
	}

	// 两个都没有：只剩 IP，域名规则匹配不到
	host, src = connHost("", "")
	if host != "" || src != "none" {
		t.Errorf("都没有时应为 none，实际 %q / %q", host, src)
	}

	// host 本身就是 IP（客户端直连 IP 时 mihomo 会这么填）：这不是域名，不能当域名用
	host, src = connHost("203.0.113.7", "")
	if host != "" || src != "none" {
		t.Errorf("host 只有 IP 时应判 none，实际 %q / %q", host, src)
	}
}

func TestNormalizeConnectionsBadPayload(t *testing.T) {
	v := normalizeConnections(model.CoreMihomo, []byte("<html>not json</html>"), time.Now())
	if v.Supported {
		t.Error("解析失败时 supported 必须为 false，否则界面会把空列表当成「没有连接」")
	}
	if v.Note == "" {
		t.Error("解析失败必须给 note，说明为什么读不到")
	}
	// reason 让界面自己选状态词，而不是去猜 note 里的字
	if v.Reason != "read-fail" {
		t.Errorf("解析失败应报 reason=read-fail，实际 %q", v.Reason)
	}
}

// xray 没有逐连接接口：这条断言把「如实报不支持」钉住，
// 免得日后有人为了让表格好看，拿累计统计拼出假行。
func TestConnectionsXrayUnsupported(t *testing.T) {
	a := newAuthTestServer(t)
	h := a.Handler()
	tok := loginForToken(t, a)

	w := apiReq(t, h, tok, "GET", "/api/connections?core=xray", "")
	if w.Code != http.StatusOK {
		t.Fatalf("应 200（把原因写在正文里），实际 %d: %s", w.Code, w.Body.String())
	}
	var v connView
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatalf("解析响应: %v", err)
	}
	if v.Supported {
		t.Error("xray 必须报 supported=false")
	}
	if !strings.Contains(v.Note, "xray") {
		t.Errorf("note 应说清是 xray 不提供，实际 %q", v.Note)
	}
	if v.Reason != "core" {
		t.Errorf("xray 应报 reason=core，实际 %q", v.Reason)
	}
	if v.Items == nil {
		t.Error("items 应是空数组而不是 null——前端直接遍历，null 会炸")
	}
}

// 没开统计时内核不启管理接口，面板要说清去哪开，而不是报 500。
func TestConnectionsWithoutStats(t *testing.T) {
	a := newAuthTestServer(t)
	h := a.Handler()
	tok := loginForToken(t, a)

	w := apiReq(t, h, tok, "GET", "/api/connections?core=mihomo", "")
	if w.Code != http.StatusOK {
		t.Fatalf("应 200，实际 %d: %s", w.Code, w.Body.String())
	}
	var v connView
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatalf("解析响应: %v", err)
	}
	if v.Supported {
		t.Error("没开统计时不能报 supported=true")
	}
	if !strings.Contains(v.Note, "统计") {
		t.Errorf("note 应指向统计开关，实际 %q", v.Note)
	}
	if v.Reason != "stats-off" {
		t.Errorf("没开统计应报 reason=stats-off，实际 %q", v.Reason)
	}
}

func mustParse(t *testing.T, s string) time.Time {
	t.Helper()
	tm, err := time.Parse(time.RFC3339Nano, s)
	if err != nil {
		t.Fatalf("样例时间解析失败: %v", err)
	}
	return tm
}
