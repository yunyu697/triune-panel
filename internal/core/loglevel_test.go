package core

import "testing"

func TestNormalizeLogLevel(t *testing.T) {
	cases := map[string]string{
		"":        "warn",
		"warn":    "warn",
		"WARN":    "warn",
		" info ":  "info",
		"debug":   "debug",
		"error":   "error",
		"trace":   "warn", // 未开放档位一律回落，避免误放大日志
		"verbose": "warn",
	}
	for in, want := range cases {
		if got := NormalizeLogLevel(in); got != want {
			t.Errorf("NormalizeLogLevel(%q)=%q, want %q", in, got, want)
		}
	}
}

// TestLogLevelForDialect 三家对 warn 的拼法不同，写错内核会拒绝配置。
func TestLogLevelForDialect(t *testing.T) {
	cases := []struct{ core, level, want string }{
		{"singbox", "warn", "warn"},
		{"singbox", "", "warn"},
		{"mihomo", "warn", "warning"},
		{"mihomo", "", "warning"},
		{"xray", "warn", "warning"},
		{"xray", "info", "info"},
		{"mihomo", "debug", "debug"},
	}
	for _, c := range cases {
		if got := LogLevelFor(c.core, c.level); got != c.want {
			t.Errorf("LogLevelFor(%q,%q)=%q, want %q", c.core, c.level, got, c.want)
		}
	}
}
