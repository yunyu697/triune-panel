package api

import (
	"testing"
)

// 屏蔽 BT 是个「会改变流量」的开关，两个边界必须守住：
// ① 存了 "1" 要能原样回显，前端勾选状态才跟库里一致；
// ② 只认 "1"/"0"——别的写法渲染侧按 == "1" 判会当关，
// 界面上开关是开的、实际一条规则都没加，事后无从归因。
func TestBlockBitTorrentSettingRoundTrip(t *testing.T) {
	a, _, _ := newBackupTestServer(t)

	if w := authedReq(t, a, "PUT", "/api/settings", map[string]string{
		SettingBlockBitTorrent: "1"}); w.Code != 200 {
		t.Fatalf("保存失败：%d %s", w.Code, w.Body.String())
	}
	m := decodeMap(t, authedReq(t, a, "GET", "/api/settings", nil))
	if m[SettingBlockBitTorrent] != "1" {
		t.Errorf("回显应为 1，实际 %#v", m[SettingBlockBitTorrent])
	}

	// 未设置时不回显任何值 = 前端按关处理（默认必须是「什么都不做」）
	a2, _, _ := newBackupTestServer(t)
	m2 := decodeMap(t, authedReq(t, a2, "GET", "/api/settings", nil))
	if v, ok := m2[SettingBlockBitTorrent]; ok && v != "" {
		t.Errorf("新面板不应带默认值，实际 %#v", v)
	}

	for _, bad := range []string{"true", "on", "2"} {
		if w := authedReq(t, a, "PUT", "/api/settings", map[string]string{
			SettingBlockBitTorrent: bad}); w.Code != 400 {
			t.Errorf("%q 应被拒，实际 %d", bad, w.Code)
		}
	}
}
