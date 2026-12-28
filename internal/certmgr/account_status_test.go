package certmgr

// 两条现场缺陷的离线判据。
//
// 一、账户缓存跟着邮箱走：面板进程里只建一次 ACME 账户，之后用户改 acme_email
// 保存成功，签发却继续拿旧邮箱去注册（CA 回 invalidContact），重启才恢复。
// 症状是「改了不生效」，但成本落在用户身上——他会在真域名上反复撞同一个错。
//
// 二、零值时间不许当成日期：签发失败的行没有 not_after，Go 的 time.Time 零值
// 序列化成 "0001-01-01T00:00:00Z"，界面照着算天数就得到「已过期 739977 天」。
// 一句谎话比没有读数更糟：用户会去查证书，而那张证书根本不存在。

import (
	"crypto"
	"crypto/ecdsa"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/go-acme/lego/v4/registration"
)

// sameKey 判两把私钥是不是同一把。
// 不能比指针：从磁盘 PEM 解析出来的每次都是新对象，指针不同不代表密钥换了。
func sameKey(a, b crypto.PrivateKey) bool {
	pa, ok1 := a.(*ecdsa.PrivateKey)
	pb, ok2 := b.(*ecdsa.PrivateKey)
	return ok1 && ok2 && pa.D.Cmp(pb.D) == 0
}

type fakeStore map[string]string

func (s fakeStore) Get(k string) (string, error) { return s[k], nil }

// T60：换邮箱后，下一次 accountFor 必须换成新邮箱的新账户对象。
func TestAccountFollowsEmailChange(t *testing.T) {
	dir := t.TempDir()
	m := New(dir, fakeStore{})

	first := m.accountFor("old@example.com")
	if first.GetEmail() != "old@example.com" {
		t.Fatalf("首个账户邮箱不对: %q", first.GetEmail())
	}
	keyPath := filepath.Join(dir, "acme", "account.key")
	if _, err := os.Stat(keyPath); err != nil {
		t.Fatalf("账户密钥没落盘: %v", err)
	}
	first.Registration = &registration.Resource{}

	second := m.accountFor("new@example.com")
	if got := second.GetEmail(); got != "new@example.com" {
		t.Errorf("改了邮箱，账户还挂着旧邮箱 %q——下次签发会拿旧地址去注册", got)
	}
	if second == first {
		t.Error("换邮箱后仍返回同一个账户对象，说明缓存没跟着设置变")
	}
	if second.GetRegistration() != nil {
		t.Error("换邮箱后旧的注册结果还在，会跳过用新邮箱重新注册这一步")
	}
	if !sameKey(second.GetPrivateKey(), first.GetPrivateKey()) {
		t.Error("账户密钥被换掉了：同一把 key 才是同一个账户，换掉等于新开一个账户")
	}
	if _, err := os.Stat(keyPath); err != nil {
		t.Errorf("换邮箱不该重写/弄丢已落盘的账户密钥: %v", err)
	}

	if third := m.accountFor("new@example.com"); third != second {
		t.Error("邮箱没变时又重建了一次账户：每次签发都会新注册一个账户")
	}
}

// 同一把密钥必须从磁盘读回来，不是每次新建。
func TestAccountKeyReloadedFromDisk(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "acme"), 0o700); err != nil {
		t.Fatal(err)
	}
	a := New(dir, fakeStore{}).accountFor("ops@example.com")
	b := New(dir, fakeStore{}).accountFor("ops@example.com")
	if a.GetPrivateKey() == nil || b.GetPrivateKey() == nil {
		t.Fatal("账户密钥为空")
	}
	if !sameKey(a.GetPrivateKey(), b.GetPrivateKey()) {
		t.Error("重启后的账户密钥与磁盘上的不是同一把：证书会挂到一个不存在的账户下")
	}
}

// T61：失败行没有到期时间，输出的 JSON 里不许出现零值日期。
func TestStatusOmitsZeroTime(t *testing.T) {
	m := New(t.TempDir(), fakeStore{})
	m.setStatus(domainState{Domain: "panel.invalid", Challenge: "http-01", Error: "签发失败"})

	rows := m.Status()
	if len(rows) != 1 {
		t.Fatalf("状态行数 %d", len(rows))
	}
	raw, err := json.Marshal(rows[0])
	if err != nil {
		t.Fatal(err)
	}
	s := string(raw)
	if strings.Contains(s, "0001-01-01") {
		t.Errorf("失败行带着零值日期出去了，界面会把它算成「已过期 739977 天」: %s", s)
	}
	if got, ok := rows[0]["not_after"]; !ok || got != "" {
		t.Errorf("没有到期时间时 not_after 应为空串，实际 %#v（存在=%v）", got, ok)
	}

	// 真实时间仍要按 RFC3339 出去，别把有数据的行也清空。
	na := time.Date(2027, 3, 1, 8, 0, 0, 0, time.UTC)
	m.setStatus(domainState{Domain: "ok.example.com", NotAfter: na})
	rows = m.Status()
	var okRow map[string]any
	for _, r := range rows {
		if r["domain"] == "ok.example.com" {
			okRow = r
		}
	}
	if okRow == nil {
		t.Fatal("找不到有到期时间的那行")
	}
	if got := okRow["not_after"]; got != na.Format(time.RFC3339) {
		t.Errorf("有到期时间时应输出 RFC3339，实际 %#v", got)
	}
}
