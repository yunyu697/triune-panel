//go:build !linux

package hostopt

// 非 Linux 上不采集主机指标：/proc 不存在，硬凑只会给出假 CPU 与假进程表。
// 05 页在 macOS 开发机上显示空态说明（稿里的四个 KPI 只在 Linux 主机上有意义）。
func LiveStats(dataDir string) Live {
	return Live{
		Available: false,
		Reason:    "主机指标只在 Linux 主机上采集；当前运行平台不是 Linux",
	}
}
