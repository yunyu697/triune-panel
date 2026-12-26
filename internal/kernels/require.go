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
