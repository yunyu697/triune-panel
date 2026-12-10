package proc

import (
	"fmt"
	"io"
	"os"
	"strings"
)

const (
	// MaxLogBytes 是单个 core.log 的硬上限：超过就保留尾部再清零。
	//
	// 这里以前完全没有上限——内核 stdout/stderr 直连 core.log，sing-box 在
	// info 级别下每条连接、每次 DNS 都写一行，一台有实际流量的服务器两周
	// 就能写到 14G，把整块盘吃掉（线上真实事故）。上限不是「优化」，
	// 是防止面板自己把宿主写满。
	MaxLogBytes = 20 << 20

	// KeepLogLines 轮转时保留的尾部行数：够看清「最后一次启动为什么失败」。
	KeepLogLines = 2000

	// rotateScanBytes 轮转时最多回扫的字节数。只为了捞最后 2000 行，
	// 没必要把整个 14G 读一遍。
	rotateScanBytes = 2 << 20

	// TailReadBytes 是 Logs 每次最多读的字节数。从前用 os.ReadFile 整文件
	// 读取再逐字符切行，14G 的文件会直接把面板读死（大概率 OOM）。
	TailReadBytes = 256 << 10

	logFileName = "core.log"
	rotatedName = "core.log.1"
)

func logPathOf(workDir string) string { return workDir + string(os.PathSeparator) + logFileName }

// rotateLog 收敛超限的 core.log：保留尾部若干行写进 core.log.1，然后清零原文件。
// 返回轮转前的字节数；没超限返回 0。
//
// 清零而不是删除：内核进程手里的句柄是 O_APPEND 的，清零后下一次写落在
// 新文件尾，不需要重启内核，也不会出现「删了文件但空间没释放」。
func rotateLog(workDir string) (int64, error) {
	path := logPathOf(workDir)
	st, err := os.Stat(path)
	if err != nil {
		if os.IsNotExist(err) {
			return 0, nil
		}
		return 0, err
	}
	if st.Size() <= MaxLogBytes {
		return 0, nil
	}
	tail, err := readTailLines(path, rotateScanBytes, KeepLogLines)
	if err != nil {
		return 0, err
	}
	head := fmt.Sprintf("[triune] 日志超过 %s 上限，已保留尾部 %d 行到 %s，原文件清零\n",
		humanBytes(MaxLogBytes), len(tail), rotatedName)
	body := head + strings.Join(tail, "\n")
	if !strings.HasSuffix(body, "\n") {
		body += "\n"
	}
	if err := os.WriteFile(workDir+string(os.PathSeparator)+rotatedName, []byte(body), 0o600); err != nil {
		return 0, err
	}
	if err := truncateLog(path); err != nil {
		return 0, err
	}
	return st.Size(), nil
}

// ClearLog 清空某个内核的日志，连同上一份轮转快照。
//
// 面板上的「清空日志」要的是真的把空间还回去，所以 core.log.1 一起清。
// 运行中的内核不受影响：句柄是 O_APPEND 的，清零后继续往文件尾写。
func ClearLog(workDir string) error {
	if err := truncateLog(logPathOf(workDir)); err != nil {
		return err
	}
	return truncateLog(workDir + string(os.PathSeparator) + rotatedName)
}

// LogSizes 返回 core.log 与 core.log.1 的字节数，供设置页显示占用。
func LogSizes(workDir string) (cur, rotated int64) {
	if st, err := os.Stat(logPathOf(workDir)); err == nil {
		cur = st.Size()
	}
	if st, err := os.Stat(workDir + string(os.PathSeparator) + rotatedName); err == nil {
		rotated = st.Size()
	}
	return cur, rotated
}

func truncateLog(path string) error {
	f, err := os.OpenFile(path, os.O_WRONLY, 0o600)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	defer f.Close()
	return f.Truncate(0)
}

// readTailLines 只读文件尾部 scanBytes 字节，切行后取最后 maxLines 行。
func readTailLines(path string, scanBytes int64, maxLines int) ([]string, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return nil, err
	}
	size := st.Size()
	var off int64
	if size > scanBytes {
		off = size - scanBytes
	}
	if _, err := f.Seek(off, io.SeekStart); err != nil {
		return nil, err
	}
	buf := make([]byte, int(size-off))
	n, err := io.ReadFull(f, buf)
	if err != nil && err != io.EOF && err != io.ErrUnexpectedEOF {
		return nil, err
	}
	text := string(buf[:n])
	if off > 0 {
		// 从中间切进来必然切掉半行，第一段丢掉。
		i := strings.IndexByte(text, '\n')
		if i < 0 {
			text = ""
		} else {
			text = text[i+1:]
		}
	}
	if text == "" {
		return nil, nil
	}
	lines := strings.Split(strings.TrimRight(text, "\n"), "\n")
	if len(lines) > maxLines {
		lines = lines[len(lines)-maxLines:]
	}
	return lines, nil
}

// humanBytes 给提示文案用，不追求精度。
func humanBytes(n int64) string {
	const unit = 1024
	if n < unit {
		return fmt.Sprintf("%d B", n)
	}
	div, exp := int64(unit), 0
	for x := n / unit; x >= unit; x /= unit {
		div *= unit
		exp++
	}
	return fmt.Sprintf("%.1f %cB", float64(n)/float64(div), "KMGTPE"[exp])
}
