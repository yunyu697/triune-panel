package livecheck

// 预检「真起一下」的真内核用例。
//
// 单元用例（internal/core/probe_test.go）用假内核钉状态机与清理，但它证明不了
// 「三个内核真的能被这样起起来」：端口替换有没有漏掉某家的字段、`-d home`
// 有没有带上、日志尾巴捞不捞到 FATAL，只有真二进制跑一次才算数。

import (
	"strings"
	"testing"
	"time"

	"triune/internal/core"
	_ "triune/internal/core/mihomo" // 注册 mihomo 适配器：core.Get 只认注册过的
	_ "triune/internal/core/singbox"
	_ "triune/internal/core/xray"
	"triune/internal/kernels"
	"triune/internal/model"
)

// probeSettings 给流水线提供设置项（只需要内核路径与日志级别这类）。
type probeSettings map[string]string

func (s probeSettings) Get(k string) (string, error) { return s[k], nil }

// TestDryRunProbeRealKernels 三份内核各起一次：检回来必须是 alive，
// 而且用的是临时端口（不是配置里的 1080）。
func TestDryRunProbeRealKernels(t *testing.T) {
	socks := func(coreName string) []core.InboundWithClients {
		return []core.InboundWithClients{{
			Inbound: &model.Inbound{
				Name: "probe-socks", Core: coreName, Protocol: "socks", Port: 1080,
				Transport: "tcp", TLS: "none", Settings: `{"account_auth":"password","udp":true}`,
				Enabled: true,
			},
			Clients: []*model.Client{client("u1", "u1:p1")},
		}}
	}

	cases := []struct {
		name string
		env  string
		ins  []core.InboundWithClients
	}{
		{"singbox", "TRINE_SINGBOX_BIN", socks(model.CoreSingBox)},
		{"xray", "TRINE_XRAY_BIN", socks(model.CoreXray)},
		{"mihomo", "TRINE_MIHOMO_BIN", socks(model.CoreMihomo)},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			bin := kernels.Bin(t, c.env)
			m := &core.PipelineManager{
				DataDir:     t.TempDir(),
				Settings:    probeSettings{"bin_" + c.name: bin},
				ProbeWindow: 3 * time.Second,
			}
			res, _, err := m.DryRun(c.name, c.ins)
			if err != nil {
				// 上游拉不到（远程 rule-set / GeoIP）不是配置问题，也不是判活的锅。
				kernels.SkipIfUpstream(t, err.Error())
				t.Fatalf("预检失败：%v", err)
			}
			if res.Start == nil {
				t.Fatal("静态校验过了却没试跑：Start 为空")
			}
			if res.Start.State != core.ProbeAlive {
				t.Fatalf("期望判活，实际 %s：%s", res.Start.State, res.Start.Detail)
			}
			if len(res.Start.Ports) == 0 || res.Start.Ports[0] == 1080 {
				t.Fatalf("试跑端口没换：%v", res.Start.Ports)
			}
		})
	}
}

// TestProbeHandshakeRouteNotDirect 路由**没把回环送去 direct**：端口照样绑住、
// 判活照样绿，但一次真实连接走不通。T45 只证明了「协议栈 + 回环 → direct 这一段」，
// 这一条把 KL-07 的边界前提变成判据：路由把 127.0.0.1 送去别的出口时，预检必须
// 报 handshake，而且 Detail 要说清这次连接去了哪个出口（只红不说去哪儿，用户
// 还是得自己翻日志）。
//
// 用 block 当「非 direct 出口」：它是生成器能给出的真实出口之一（导入配置里
// `outbound: block` 就是拒掉），且不依赖任何外部节点——拿一个连不上的节点来测，
// 红的可能是网络，判据就废了。
func TestProbeHandshakeRouteNotDirect(t *testing.T) {
	bin := kernels.Bin(t, "TRINE_SINGBOX_BIN")
	m := &core.PipelineManager{
		DataDir: t.TempDir(),
		Settings: probeSettings{
			"bin_singbox":        bin,
			"singbox_route_json": `{"rules":[{"ip_cidr":["127.0.0.1/32"],"outbound":"block"}],"final":"direct"}`,
		},
		ProbeWindow: 3 * time.Second,
	}
	ins := []core.InboundWithClients{{
		Inbound: &model.Inbound{
			Name: "probe-mixed", Core: model.CoreSingBox, Protocol: "mixed", Port: 1080,
			Transport: "tcp", TLS: "none", Settings: `{"account_auth":"password","udp":true}`,
			Enabled: true,
		},
		Clients: []*model.Client{client("u1", "u1:p1")},
	}}
	res, content, err := m.DryRun(model.CoreSingBox, ins)
	if err != nil {
		kernels.SkipIfUpstream(t, err.Error())
		t.Fatalf("预检失败：%v", err)
	}
	// 先确认这份配置确实带上了那条规则：不带就等于这条用例在测别的东西。
	if !strings.Contains(content, `"outbound": "block"`) {
		t.Fatalf("路由规则没进产物，这条用例失去意义：\n%s", content)
	}
	if res.Start == nil {
		t.Fatal("静态校验过了却没试跑：Start 为空")
	}
	if res.Start.State != core.ProbeHandshake {
		t.Fatalf("回环被送去 block 却没判成 handshake：%s / %s", res.Start.State, res.Start.Detail)
	}
	t.Logf("handshake Detail：%s", res.Start.Detail)
	if !strings.Contains(res.Start.Detail, "去向") {
		t.Errorf("Detail 没说这次连接去了哪儿：%s", res.Start.Detail)
	}
	if !strings.Contains(res.Start.Detail, "block") {
		t.Errorf("Detail 里没有出口名 block：%s", res.Start.Detail)
	}
}
