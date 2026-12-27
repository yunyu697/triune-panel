//go:build linux

package privcap

import (
	"os"
	"strconv"
	"strings"
)

// readCapEffDefault 读 /proc/self/status 的 CapEff。
//
// 为什么不用 capget 系统调用：走 syscall 要 cgo 或手写 unsafe 结构，
// 而 /proc/self/status 是内核给同一个位图的文本形态，读一次就够，
// 也便于在容器里看出「ambient capabilities 到底有没有落到位」。
func readCapEffDefault() (uint64, error) {
	raw, err := os.ReadFile("/proc/self/status")
	if err != nil {
		return 0, err
	}
	for _, line := range strings.Split(string(raw), "\n") {
		if !strings.HasPrefix(line, "CapEff:") {
			continue
		}
		hexStr := strings.TrimSpace(strings.TrimPrefix(line, "CapEff:"))
		bits, err := strconv.ParseUint(hexStr, 16, 64)
		if err != nil {
			return 0, err
		}
		return bits, nil
	}
	return 0, os.ErrNotExist
}
