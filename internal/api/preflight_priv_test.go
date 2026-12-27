package api

// 保存前体检与能力体检的接线护栏。
//
// privcap 自己的判据证明「算得出缺哪条」，证明不了体检真会用它。
// 端口体检里那条 EACCES 分支原来写死一句「1024 以下需要 root 或 CAP_NET_BIND_SERVICE」，
// 与特权入站那行是两个口径；这里守住它必须走同一份结论，
// 否则同一件事（绑不了端口）在面板里会有两种说法。

import (
	"os"
	"strings"
	"testing"
)

func TestInboundPreflightPortUsesCapabilityVerdict(t *testing.T) {
	src, err := os.ReadFile("inbound_preflight.go")
	if err != nil {
		t.Fatalf("读不到 inbound_preflight.go：%v", err)
	}
	text := string(src)
	if !strings.Contains(text, "privcap.NeedsForPort(") {
		t.Fatal("端口体检没接 privcap：绑不了端口时还是那句笼统的说法")
	}
	if !strings.Contains(text, "rep.Why") {
		t.Fatal("端口体检没把体检结论用进句子：接了等于没接")
	}
}
