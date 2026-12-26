package kernels

import "testing"

// 这条测试钉「上游拉不到」与「配置写错」的分界本身。
// 分界写错有两种坏法，都得防：把配置错误认成上游抖动 → 真缺陷被跳过；
// 把上游抖动认成配置错误 → 门禁随外网随机红。所以两边各给一个样例。
func TestUpstreamUnavailableClassifies(t *testing.T) {
	cases := []struct {
		name string
		out  string
		want bool
	}{
		{
			name: "上游 503（真实日志原话）",
			out:  "FATAL[0000] start service: start router: initialize rule-set[0]: initial rule-set: geosite-cn: unexpected status: 503 Service Unavailable",
			want: true,
		},
		{
			name: "上游域名解析不了",
			out:  "dial tcp: lookup raw.githubusercontent.com: no such host",
			want: true,
		},
		{
			name: "配置字段写错：不是上游问题",
			out:  "FATAL[0000] decode config at /tmp/client.json: http_clients: json: unknown field \"http_clients\"",
			want: false,
		},
		{
			name: "本地端口被占：不是上游问题",
			out:  "FATAL[0000] start inbound: listen tcp 127.0.0.1:31100: bind: address already in use",
			want: false,
		},
	}
	for _, c := range cases {
		if got := UpstreamUnavailable(c.out); got != c.want {
			t.Errorf("%s：UpstreamUnavailable=%v，期望 %v", c.name, got, c.want)
		}
	}
}
