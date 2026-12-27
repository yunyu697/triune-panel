//go:build !linux

package privcap

import (
	"fmt"
	"runtime"
)

// readCapEffDefault 在非 Linux 上直接说「没有这一层」。
//
// 不能返回全 0：那会被读成「一个能力都没有，全都起不来」；
// 也不能返回全 1：那会被读成「都具备」。两种都是编出来的结论。
func readCapEffDefault() (uint64, error) {
	return 0, fmt.Errorf("%s 上没有 capability 这一层，只有 Linux 有", runtime.GOOS)
}
