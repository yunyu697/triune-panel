package update

import (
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
