package proc

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// makeLog 写一个指定字节数的 core.log，行内容带序号便于校验尾部。
func makeLog(t *testing.T, dir string, size int64) {
	t.Helper()
	var b strings.Builder
	i := 0
	for int64(b.Len()) < size {
		fmt.Fprintf(&b, "line-%06d %s\n", i, strings.Repeat("x", 40))
		i++
	}
	if err := os.WriteFile(filepath.Join(dir, logFileName), []byte(b.String()), 0o600); err != nil {
		t.Fatal(err)
	}
}

// TestRotateLogCapsSize 回归 14G 事故：core.log 超过上限必须被收敛，
// 且尾部内容不能丢（要看得出最后一次启动为什么失败）。
func TestRotateLogCapsSize(t *testing.T) {
	dir := t.TempDir()
	makeLog(t, dir, MaxLogBytes+3<<20)

	n, err := rotateLog(dir)
	if err != nil {
		t.Fatal(err)
	}
	if n <= MaxLogBytes {
		t.Fatalf("轮转前字节数不对: %d", n)
	}
	st, err := os.Stat(filepath.Join(dir, logFileName))
	if err != nil {
		t.Fatal(err)
	}
	if st.Size() != 0 {
		t.Fatalf("core.log 应被清零，实际 %d 字节", st.Size())
	}
	rotated, err := os.ReadFile(filepath.Join(dir, rotatedName))
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimRight(string(rotated), "\n"), "\n")
	// 首行是说明，其后是保留的尾部行
	if !strings.HasPrefix(lines[0], "[triune]") {
		t.Fatalf("core.log.1 首行应是轮转说明，实际 %q", lines[0])
	}
	if got := len(lines) - 1; got != KeepLogLines {
		t.Fatalf("应保留 %d 行，实际 %d 行", KeepLogLines, got)
	}
	if !strings.Contains(lines[len(lines)-1], "line-") {
		t.Fatalf("最后一行应是真实日志，实际 %q", lines[len(lines)-1])
	}
}

// TestRotateLogNoop 小文件不该被轮转，否则每次重启都清一次历史。
func TestRotateLogNoop(t *testing.T) {
	dir := t.TempDir()
	makeLog(t, dir, 4096)
	n, err := rotateLog(dir)
	if err != nil || n != 0 {
		t.Fatalf("小文件不该轮转: n=%d err=%v", n, err)
	}
	if _, err := os.Stat(filepath.Join(dir, rotatedName)); !os.IsNotExist(err) {
		t.Fatal("不该生成 core.log.1")
	}
}

// TestLogsReadsTailOnly 大文件只读尾部：整文件读取正是面板卡死的根因。
func TestLogsReadsTailOnly(t *testing.T) {
	dir := t.TempDir()
	makeLog(t, dir, 8<<20)
	m := NewManager()
	got := m.Logs("singbox", dir, 20)
	if len(got) != 20 {
		t.Fatalf("应返回 20 行，实际 %d", len(got))
	}
	// 8MB 文件里最后一行必然是最后写入的序号，不是文件开头的内容。
	if !strings.Contains(got[len(got)-1], "line-") {
		t.Fatalf("尾部读取内容异常: %q", got[len(got)-1])
	}
}

// TestLogsEmptyAndMissing 未启动过的内核不该报错，只是没有日志。
func TestLogsEmptyAndMissing(t *testing.T) {
	dir := t.TempDir()
	m := NewManager()
	if got := m.Logs("singbox", dir, 10); len(got) != 0 {
		t.Fatalf("文件不存在时应返回空，实际 %d 行", len(got))
	}
	if err := os.WriteFile(filepath.Join(dir, logFileName), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if got := m.Logs("singbox", dir, 10); len(got) != 0 {
		t.Fatalf("空文件应返回空，实际 %d 行", len(got))
	}
}

// TestClearLogReleasesBoth 清空要连轮转快照一起清，否则空间没还回去。
func TestClearLogReleasesBoth(t *testing.T) {
	dir := t.TempDir()
	makeLog(t, dir, 8192)
	if err := os.WriteFile(filepath.Join(dir, rotatedName), []byte("old\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := ClearLog(dir); err != nil {
		t.Fatal(err)
	}
	cur, rotated := LogSizes(dir)
	if cur != 0 || rotated != 0 {
		t.Fatalf("清空后应都为 0，实际 core.log=%d core.log.1=%d", cur, rotated)
	}
}

// TestReadTailLinesDropsPartialFirstLine 从文件中间切入时第一段是半行，
// 必须丢掉，否则日志页第一条永远是半截乱码。
func TestReadTailLinesDropsPartialFirstLine(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, "tail.txt")
	body := strings.Repeat("a", 100) + "\nsecond\nthird\n"
	if err := os.WriteFile(p, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	lines, err := readTailLines(p, 20, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(lines) != 2 || lines[0] != "second" || lines[1] != "third" {
		t.Fatalf("尾部切行不对: %#v", lines)
	}
}

// TestStartRotatesExistingLog 升级后第一次启动就应把历史大文件收敛掉，
// 不能等它自己涨到上限——线上是 14G 的历史文件摆在那儿。
func TestStartRotatesExistingLog(t *testing.T) {
	dir := t.TempDir()
	bin := writeStub(t, dir, "exec sleep 5")
	makeLog(t, dir, MaxLogBytes+1<<20)
	m := NewManager()
	defer m.StopAll()
	if err := m.Start("singbox", bin, filepath.Join(dir, "config.json"), dir); err != nil {
		t.Fatal(err)
	}
	st, err := os.Stat(filepath.Join(dir, logFileName))
	if err != nil {
		t.Fatal(err)
	}
	if st.Size() > MaxLogBytes {
		t.Fatalf("启动后 core.log 仍超上限: %d", st.Size())
	}
	if _, err := os.Stat(filepath.Join(dir, rotatedName)); err != nil {
		t.Fatalf("应生成 core.log.1: %v", err)
	}
}
