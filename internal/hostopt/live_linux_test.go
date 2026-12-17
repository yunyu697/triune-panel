//go:build linux

package hostopt

import (
	"testing"
	"time"
)

func TestLiveStatsOnLinux(t *testing.T) {
	l := LiveStats(t.TempDir())
	if !l.Available {
		t.Fatalf("Linux 上应可用，理由=%q", l.Reason)
	}
	if l.System.CPUCount <= 0 {
		t.Error("核数应为正")
	}
	if l.UptimeSec <= 0 {
		t.Error("uptime 应为正")
	}
	if l.CPUPercent < 0 || l.CPUPercent > 100 {
		t.Errorf("CPU 百分比越界：%v", l.CPUPercent)
	}
	// 第一次调用用「自启动以来平均」兜底，第二次才有差分；两次都不该是 NaN。
	time.Sleep(600 * time.Millisecond)
	if p := cpuPercent(); p < 0 || p > 100 {
		t.Errorf("差分 CPU 越界：%v", p)
	}
}

func TestClockStateShape(t *testing.T) {
	switch c := clockState(); c {
	case "", "synced", "unsynced":
	default:
		t.Errorf("clockState 只允许三种取值，得到 %q", c)
	}
}
