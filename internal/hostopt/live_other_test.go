//go:build !linux

package hostopt

import "testing"

// 非 Linux 上必须明确报「不可用」并给出理由，05 页据此显示空态。
// 不能返回 Available:true + 零值：那会显示成「CPU 0%、内存 0/0 GB」，
// 用户以为机器闲得发慌，实际是根本没采集。
func TestLiveStatsUnavailableOffLinux(t *testing.T) {
	l := LiveStats(t.TempDir())
	if l.Available {
		t.Fatal("非 Linux 平台 LiveStats 不应报可用")
	}
	if l.Reason == "" {
		t.Error("不可用时必须给出理由，否则页面只能显示一个破折号")
	}
}
