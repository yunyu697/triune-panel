package core

import "testing"

// 用例里的日志都是真内核的实际输出（sing-box 1.15 / xray 26.x），
// 不是编的：换版本后这些串若变了，测试会红，提醒重新对齐。
func TestKernelHint(t *testing.T) {
	cases := []struct {
		name, log, want string
	}{
		{
			name: "端口被占",
			log:  "FATAL start service: start inbound[0]: listen tcp 0.0.0.0:443: bind: address already in use",
			want: "端口已被占用",
		},
		{
			name: "缺 TLS",
			log:  "FATAL initialize inbound[0]: tls required",
			want: "必须用 TLS",
		},
		{
			name: "证书私钥不配对",
			log:  "FATAL start service: tls: private key does not match public key",
			want: "证书与私钥对不上",
		},
		{
			name: "证书过期",
			log:  "FATAL start service: x509: certificate has expired or is not yet valid: current time 2026-12-02T10:00:00Z is after 2026-11-01T00:00:00Z",
			want: "证书已经过期",
		},
		{
			name: "证书读不出来",
			log:  "FATAL start service: tls: failed to find any PEM data in certificate input",
			want: "证书文件读不出来",
		},
		{
			name: "QUIC 带了 transport",
			log:  "FATAL decode config at /etc/sing-box/config.json: json: unknown field \"transport\"",
			want: "该协议自带传输层",
		},
		{
			name: "低端口权限",
			log:  "FATAL start service: start inbound[0]: listen tcp 0.0.0.0:443: bind: permission denied",
			want: "1024 以下的端口需要特权",
		},
		{
			name: "凭据为空",
			log:  "FATAL initialize inbound[1]: invalid user: empty uuid",
			want: "用户凭据不合法或为空",
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := KernelHint(c.log)
			if got == "" {
				t.Fatalf("没识别出来: %s", c.log)
			}
			if !containsStr(got, c.want) {
				t.Fatalf("建议里应包含 %q，实际: %s", c.want, got)
			}
		})
	}
}

// 认不出来就必须闭嘴：乱猜的建议会把用户引到错误的方向，比没有更糟。
func TestKernelHintSilentOnUnknown(t *testing.T) {
	for _, log := range []string{
		"",
		"INFO sing-box started (0.02s)",
		"FATAL something we have never seen",
	} {
		if got := KernelHint(log); got != "" {
			t.Errorf("不该给建议，得到: %s（日志: %s）", got, log)
		}
	}
}

func containsStr(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
