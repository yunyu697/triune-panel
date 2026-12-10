package update

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

// 进程被杀后留下的整包必须能在启动时清干净，包括解压出来的子目录。
func TestCleanDownloads(t *testing.T) {
	dir := t.TempDir()
	dl := filepath.Join(dir, "downloads")
	sub := filepath.Join(dl, "sub")
	if err := os.MkdirAll(sub, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dl, "sing-box.tar.gz"), make([]byte, 1024), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(sub, "new.bin"), make([]byte, 2048), 0o755); err != nil {
		t.Fatal(err)
	}

	files, freed, err := CleanDownloads(dl)
	if err != nil {
		t.Fatalf("CleanDownloads: %v", err)
	}
	if files != 2 {
		t.Fatalf("want 2 entries cleaned, got %d", files)
	}
	if freed < 3072 {
		t.Fatalf("freed = %d, want >= 3072", freed)
	}
	ents, err := os.ReadDir(dl)
	if err != nil {
		t.Fatal(err)
	}
	if len(ents) != 0 {
		t.Fatalf("下载目录应已清空，剩 %d 项", len(ents))
	}
}

// 目录不存在是正常情况（从没更新过），不能当错误。
func TestCleanDownloadsMissingDir(t *testing.T) {
	files, freed, err := CleanDownloads(filepath.Join(t.TempDir(), "nope"))
	if err != nil {
		t.Fatalf("missing dir should not error: %v", err)
	}
	if files != 0 || freed != 0 {
		t.Fatalf("want 0/0, got %d/%d", files, freed)
	}
}

// 目录里两种命名混在一起：按整个文件名排序会把 v2.6.9-… 和 20261210-…
// 当成同一序列比较（v 的字典序大于数字），删掉的就不是最旧的那几份。
func TestPruneBinaryBackupsSortsByTrailingStamp(t *testing.T) {
	dir := t.TempDir()
	names := []string{
		"20261201-090000.bak",        // 内核/CLI 命名
		"20261205-090000.bak",        //
		"v2.6.7-20261206-090000.bak", // 面板自更新命名
		"v2.6.8-20261207-090000.bak", //
		"v2.6.9-20261210-090000.bak", // 最新
	}
	for _, n := range names {
		if err := os.WriteFile(filepath.Join(dir, n), make([]byte, 100), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	// 不是本流程产出的文件不许动
	if err := os.WriteFile(filepath.Join(dir, "用户自己放的.bak"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}

	removed, freed := PruneBinaryBackups(dir, 3)
	if removed != 2 {
		t.Fatalf("want 2 removed, got %d", removed)
	}
	if freed != 200 {
		t.Fatalf("freed = %d, want 200", freed)
	}

	ents, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	left := map[string]bool{}
	for _, e := range ents {
		left[e.Name()] = true
	}
	for _, keep := range []string{"v2.6.7-20261206-090000.bak", "v2.6.8-20261207-090000.bak", "v2.6.9-20261210-090000.bak", "用户自己放的.bak", "notes.txt"} {
		if !left[keep] {
			t.Fatalf("%s 不该被删，实际: %v", keep, left)
		}
	}
	if len(left) != 5 {
		t.Fatalf("应剩 5 个文件，实际: %v", left)
	}
}

func TestPruneBinaryBackupsNoop(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "20261201-090000.bak"), []byte("x"), 0o755); err != nil {
		t.Fatal(err)
	}
	if removed, _ := PruneBinaryBackups(dir, 3); removed != 0 {
		t.Fatalf("want 0 removed, got %d", removed)
	}
	if removed, _ := PruneBinaryBackups(filepath.Join(dir, "missing"), 3); removed != 0 {
		t.Fatalf("missing dir: want 0 removed, got %d", removed)
	}
}

// 启动清理要覆盖 backups/cores/<core> 与 backups/panel，且不能碰数据目录整包归档。
func TestPruneBinaryBackupTree(t *testing.T) {
	dataDir := t.TempDir()
	panel := filepath.Join(dataDir, "backups", "panel")
	singbox := filepath.Join(dataDir, "backups", "cores", "singbox")
	for _, d := range []string{panel, singbox} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for i := 1; i <= 5; i++ {
		n := filepath.Join(panel, fmt.Sprintf("v2.6.%d-2026120%d-090000.bak", i, i))
		if err := os.WriteFile(n, make([]byte, 10), 0o755); err != nil {
			t.Fatal(err)
		}
		n2 := filepath.Join(singbox, fmt.Sprintf("2026120%d-090000.bak", i))
		if err := os.WriteFile(n2, make([]byte, 10), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	archive := filepath.Join(dataDir, "backups", "triune-data-20261210-033000.tar.gz")
	if err := os.WriteFile(archive, []byte("data"), 0o600); err != nil {
		t.Fatal(err)
	}

	removed, freed := PruneBinaryBackupTree(dataDir, 3)
	if removed != 4 {
		t.Fatalf("want 4 removed (2 per dir), got %d", removed)
	}
	if freed != 40 {
		t.Fatalf("freed = %d, want 40", freed)
	}
	if _, err := os.Stat(archive); err != nil {
		t.Fatalf("数据目录整包归档被误删: %v", err)
	}
}
