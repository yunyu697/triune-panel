// Package kernels 统一「测试里怎么拿真内核」的口径。
//
// 为什么单独成包：面板导出的订阅与配置能不能被真内核吃下，只有拿真二进制跑一次
// 才算数。但这类校验长期靠「没设环境变量就 Skip」保住绿灯——CI 上根本没有内核，
// 于是整类判据永远是 SKIP，看着绿、实际一条没跑（见台账 DT-2385）。
//
// 这里把口径收成两种，不再各写各的：
//   - Bin：本次校验必须跑。设了 TRINE_REQUIRE_KERNEL=1 却又缺内核时判失败，
//     不许用「跳过」糊过去。
//   - Optional：本次校验跑不跑随意。缺内核照旧跳过（比如 CI 不提供 xray）。
package kernels

import (
	"os"
	"strings"
	"testing"
)

// RequireEnv 是「有内核就不许跳过」的开关名。
const RequireEnv = "TRINE_REQUIRE_KERNEL"

// Bin 取必跑内核的路径：缺了且声明了 RequireEnv=1 就是失败，否则跳过。
func Bin(t *testing.T, env string) string {
	t.Helper()
	if v := os.Getenv(env); v != "" {
		return v
	}
	if os.Getenv(RequireEnv) == "1" {
		t.Fatalf("%s 未设置，而 %s=1：这一类真机校验不许用跳过代替通过", env, RequireEnv)
	}
	t.Skipf("未设置 %s，跳过真机校验（%s=1 时改为失败）", env, RequireEnv)
	return ""
}

// Optional 取可选内核的路径：缺了永远跳过，不受 RequireEnv 影响。
func Optional(t *testing.T, env string) string {
	t.Helper()
	v := os.Getenv(env)
	if v == "" {
		t.Skipf("未设置 %s，跳过真机校验", env)
	}
	return v
}

// upstreamSignals 是「本机/上游拿不到东西」的明确信号。
// 为什么要把它们单独认出来：测试里的订阅引用了远程 rule-set，内核启动时会去下载；
// 上游 503 或超时时内核会以 FATAL 退出，看起来跟「配置写错」一模一样。可这两件事
// 的处置完全相反——前者是没验到，后者是产品缺陷。混在一起就会出现两个坏结果：
// 门禁随上游抖动红，或者为了躲抖动把真 FATAL 一起认成环境问题。
var upstreamSignals = []string{
	"unexpected status: 5", // 上游 5xx
	"i/o timeout",
	"no such host",
	"connection refused",
	"TLS handshake timeout",
}

// UpstreamUnavailable 判断内核启动失败是不是上游资源拉不到。
func UpstreamUnavailable(out string) bool {
	for _, sig := range upstreamSignals {
		if strings.Contains(out, sig) {
			return true
		}
	}
	return false
}

// SkipIfUpstream 在上游拉不到时跳过本用例，并在跳过原因里写清是哪一句。
func SkipIfUpstream(t *testing.T, out string) {
	t.Helper()
	if !UpstreamUnavailable(out) {
		return
	}
	for _, sig := range upstreamSignals {
		if strings.Contains(out, sig) {
			t.Skipf("上游资源拉不到（%s），这一条本次没验到；配置对错另说", sig)
		}
	}
}
