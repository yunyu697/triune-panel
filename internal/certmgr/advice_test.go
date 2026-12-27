package certmgr

// KL-02 的离线判据：签发失败时界面必须给一句明确的下一步。
//
// 真签发只能在真域名上跑（这部分仍留在「未验证」的那一半），但「失败时说什么」
// 是能离线钉死的：构造三类典型失败，断言每一句都（a）点出是哪一环、
// （b）给一个能照着做的动作、（c）三者不是同一句套话。
// 判据红了有明确含义：要么归因表退化成一句「签发失败」，要么某类失败被归错类。

import (
	"errors"
	"os"
	"strings"
	"testing"
)

func TestACMEIssueFailuresCarryNextStep(t *testing.T) {
	cases := []struct {
		name string
		ch   string
		err  error
		// must 是「这句下一步里必须出现的东西」：一条能复制的命令 / 一个明确动作
		must []string
	}{
		{
			name: "域名解析失败",
			ch:   "http-01",
			err: errors.New(`acme: error: 400 :: POST :: https://acme-v02.api.letsencrypt.org/acme/new-order ` +
				`:: urn:ietf:params:acme:error:rejectedIdentifier :: Error creating new order ` +
				`:: Cannot issue for "panel.invalid": Domain name does not end with a valid public suffix (TLD)`),
			must: []string{"dig +short", "公共证书"},
		},
		{
			name: "域名还没解析到本机",
			ch:   "http-01",
			err:  errors.New(`Get "http://panel.example.com/.well-known/acme-challenge/x": dial tcp: lookup panel.example.com: no such host`),
			must: []string{"dig +short", "A 记录"},
		},
		{
			name: "80 端口被占",
			ch:   "http-01",
			err:  errors.New(`listen tcp :80: bind: address already in use`),
			must: []string{"ss -ltnp", ":80"},
		},
		{
			name: "80 端口没权限",
			ch:   "http-01",
			err:  errors.New(`listen tcp :80: bind: permission denied`),
			must: []string{"ss -ltnp", "权限"},
		},
		{
			name: "联系邮箱被 CA 拒绝",
			ch:   "http-01",
			err: errors.New(`acme: error: 400 :: POST :: https://acme-v02.api.letsencrypt.org/acme/new-acct ` +
				`:: urn:ietf:params:acme:error:invalidContact :: Error validating contact(s) ` +
				`:: contact email has forbidden domain "example.com"`),
			must: []string{"邮箱", "保留域名"},
		},
		{
			name: "签发超时",
			ch:   "http-01",
			err: errors.New(`Post "https://acme-v02.api.letsencrypt.org/acme/authz": ` +
				`context deadline exceeded (Client.Timeout exceeded while awaiting headers)`),
			must: []string{"acme-v02.api.letsencrypt.org", "超时"},
		},
	}

	seen := map[string]string{}
	for _, c := range cases {
		adv := IssueAdvice(c.ch, c.err)
		if !strings.HasPrefix(adv, "下一步：") {
			t.Fatalf("[%s] 没给「下一步」口径：%q", c.name, adv)
		}
		for _, want := range c.must {
			if !strings.Contains(adv, want) {
				t.Fatalf("[%s] 下一步缺了「%s」（照着做缺东西）：%s", c.name, want, adv)
			}
		}
		// 三类必须不是同一句套话：否则「分三种给」这件事又退回成一句话。
		for prevName, prevAdv := range seen {
			if prevAdv == adv && !sameCategory(prevName, c.name) {
				t.Fatalf("[%s] 与 [%s] 给了同一句下一步，等于没分：%s", c.name, prevName, adv)
			}
		}
		seen[c.name] = adv
	}
}

// 归得再准也要留兜底：不认识的报错不许「只说失败」。
func TestACMEIssueAdviceAlwaysHasNextStep(t *testing.T) {
	for _, ch := range []string{"http-01", "dns-01"} {
		adv := IssueAdvice(ch, errors.New("something unexpected happened"))
		if !strings.HasPrefix(adv, "下一步：") {
			t.Fatalf("[%s] 兜底没给下一步：%q", ch, adv)
		}
		if !strings.Contains(adv, "journalctl") {
			t.Fatalf("[%s] 兜底没给看日志的路：%s", ch, adv)
		}
	}
	if IssueAdvice("http-01", nil) != "" {
		t.Fatal("没有失败就不该有下一步")
	}
}

// 界面拿到的必须是「原文 + 下一步」：原文是唯一能拿去搜索的证据，不能丢。
func TestACMEIssueMessageKeepsRawError(t *testing.T) {
	raw := `listen tcp :80: bind: address already in use`
	msg := issueErrorMessage(errors.New(raw), "http-01")
	if !strings.Contains(msg, raw) {
		t.Fatalf("拼出来的那句话丢了原文：%s", msg)
	}
	if !strings.Contains(msg, "下一步：") {
		t.Fatalf("拼出来的那句话没有下一步：%s", msg)
	}
	if strings.Count(msg, "下一步：") != 1 {
		t.Fatalf("下一步重复拼接：%s", msg)
	}
}

// sameCategory 只用来放行「同一类失败给了同一句」——那是设计如此，
// 不同类给了同一句才是退化。
func sameCategory(a, b string) bool {
	cat := func(s string) string {
		switch {
		case strings.Contains(s, "域名"), strings.Contains(s, "解析"):
			return "domain"
		case strings.Contains(s, "端口"):
			return "port"
		case strings.Contains(s, "超时"):
			return "timeout"
		case strings.Contains(s, "邮箱"):
			return "account"
		}
		return s
	}
	return cat(a) == cat(b)
}

// 上一组判据只证明「归因表本身对」，证明不了「check() 真的用了它」。
// 这条源码级护栏补上这一段：状态里必须写 issueErrorMessage 的组合结果，
// 不能再退回只贴原文——退回之后三句下一步就永远到不了界面。
func TestCheckWritesAdviceIntoStatus(t *testing.T) {
	src, err := os.ReadFile("certmgr.go")
	if err != nil {
		t.Fatalf("读不到 certmgr.go：%v", err)
	}
	text := string(src)
	if !strings.Contains(text, "Error: issueErrorMessage(err, challenge)") {
		t.Fatal("签发失败的状态没走 issueErrorMessage：下一步到不了界面")
	}
	if strings.Contains(text, "Error: err.Error()") {
		t.Fatal("还有只贴原文的写法：那句原文用户看不懂，等于只说失败")
	}
}
