package livecheck

// 预检「真起一下」的真内核用例。
//
// 单元用例（internal/core/probe_test.go）用假内核钉状态机与清理，但它证明不了
// 「三个内核真的能被这样起起来」：端口替换有没有漏掉某家的字段、`-d home`
// 有没有带上、日志尾巴捞不捞到 FATAL，只有真二进制跑一次才算数。

import (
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
