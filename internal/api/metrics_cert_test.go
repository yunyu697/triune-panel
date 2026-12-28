package api

// 证书指标只能来自「真有到期时间」的行。
//
// 签发失败的行没有到期时间，历史形状给的是零值日期 0001-01-01 —— 一个能解析
// 成功、却完全不该进指标的日期。指标一旦收下它，告警面板会显示这台机器有张
// 证书过期两千多年，用户去找那张证书永远找不到。

import (
	"testing"
	"time"
)

func TestCertExpiryRejectsPlaceholderDates(t *testing.T) {
	cases := []struct {
		name string
		in   any
		want bool // 是否应被当成「有到期时间」
	}{
		{"空串（签发失败）", "", false},
		{"零值日期当字符串（旧形状）", "0001-01-01T00:00:00Z", false},
		{"零值 time.Time", time.Time{}, false},
		{"格式坏掉", "not-a-date", false},
		{"真实到期时间", "2027-03-01T08:00:00Z", true},
		{"真实 time.Time", time.Date(2027, 3, 1, 8, 0, 0, 0, time.UTC), true},
	}
	for _, c := range cases {
		got := certExpiry(c.in)
		if got.IsZero() == c.want {
			t.Errorf("%s：拿到了 %v（want 有效=%v）", c.name, got, c.want)
		}
	}
}
