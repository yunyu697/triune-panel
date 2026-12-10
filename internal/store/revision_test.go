package store

import (
	"fmt"
	"testing"

	"triune/internal/model"
)

// 修订表是「每次应用配置一份完整配置」的写入口，四个调用点都会走到
// CreateRevision，所以保留口径必须钉死在这里：超过上限就删旧的。
func TestCreateRevisionPrunesPerCore(t *testing.T) {
	st := newTestStore(t)

	total := RevisionKeepPerCore + 37
	for i := 0; i < total; i++ {
		r := &model.ConfigRevision{
			Core:    "singbox",
			Content: fmt.Sprintf(`{"marker":%d}`, i),
			Hash:    fmt.Sprintf("h%d", i),
			Status:  model.RevApplied,
		}
		if err := st.CreateRevision(r); err != nil {
			t.Fatalf("CreateRevision #%d: %v", i, err)
		}
	}

	rows, err := st.ListRevisions("singbox", MaxRevisionList)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != RevisionKeepPerCore {
		t.Fatalf("want %d rows kept, got %d", RevisionKeepPerCore, len(rows))
	}
	// 留下的必须是最新的那一批：最后一行是刚写入的，最早的一行不应是 #0
	if got := rows[0].Hash; got != fmt.Sprintf("h%d", total-1) {
		t.Fatalf("newest row = %s, want h%d", got, total-1)
	}
	if got := rows[len(rows)-1].Hash; got != fmt.Sprintf("h%d", total-RevisionKeepPerCore) {
		t.Fatalf("oldest kept row = %s, want h%d", got, total-RevisionKeepPerCore)
	}
}

// 裁剪按内核分组：写满 singbox 不该动 mihomo 的历史。
func TestPruneRevisionsIsPerCore(t *testing.T) {
	st := newTestStore(t)

	for i := 0; i < 5; i++ {
		if err := st.CreateRevision(&model.ConfigRevision{Core: "mihomo", Hash: fmt.Sprintf("m%d", i)}); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < RevisionKeepPerCore+10; i++ {
		if err := st.CreateRevision(&model.ConfigRevision{Core: "singbox", Hash: fmt.Sprintf("s%d", i)}); err != nil {
			t.Fatal(err)
		}
	}

	mihomo, err := st.ListRevisions("mihomo", MaxRevisionList)
	if err != nil {
		t.Fatal(err)
	}
	if len(mihomo) != 5 {
		t.Fatalf("mihomo 的历史被误删，剩 %d 行", len(mihomo))
	}
}

// 查询上限：limit 再大也只返回 MaxRevisionList 行，避免整表连内容读进内存。
func TestListRevisionsCapsLimit(t *testing.T) {
	st := newTestStore(t)
	for i := 0; i < 12; i++ {
		if err := st.CreateRevision(&model.ConfigRevision{Core: "xray", Hash: fmt.Sprintf("x%d", i)}); err != nil {
			t.Fatal(err)
		}
	}

	rows, err := st.ListRevisions("xray", 100000)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 12 {
		t.Fatalf("want 12 rows (cap 不截断真实行数), got %d", len(rows))
	}
	if MaxRevisionList < 12 {
		t.Fatal("MaxRevisionList 太小，测试前提不成立")
	}

	rows, err = st.ListRevisions("xray", 5)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 5 {
		t.Fatalf("want 5 rows, got %d", len(rows))
	}
}
