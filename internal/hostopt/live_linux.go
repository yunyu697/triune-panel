//go:build linux

package hostopt

import (
	"net"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	procStat    = "/proc/stat"
	procUptime  = "/proc/uptime"
	etcOSRel    = "/etc/os-release"
	clkTck      = 100.0 // Linux 用户态默认 HZ；读 getconf 要 fork，值稳定在 100
	procTableLn = 12    // 进程表最多 12 行：一屏内看完，不滚动
)

// LiveStats 读一次快照。永远返回结构体，不返回 error——前端宁可看到零值，
// 也不该因为「读不到 /proc」整页空掉。
func LiveStats(dataDir string) Live {
	l := Live{Available: true, System: systemOverview(dataDir)}
	l.Kernel, _ = readKernel()

	if b, err := readFile(procUptime); err == nil {
		if f := strings.Fields(string(b)); len(f) > 0 {
			if v, err := strconv.ParseFloat(f[0], 64); err == nil {
				l.UptimeSec = int64(v)
			}
		}
	}

	if b, err := readFile(etcOSRel); err == nil {
		for _, line := range strings.Split(string(b), "\n") {
			if strings.HasPrefix(line, "PRETTY_NAME=") {
				l.Distro = strings.Trim(strings.TrimPrefix(line, "PRETTY_NAME="), `"`)
			}
		}
	}

	l.IPv6OK = l.System.IPv6
	l.Clock = clockState()
	l.CPUPercent = cpuPercent()
	l.IPv4 = ifaceIPv4(defaultIface())
	l.Procs = topProcs(l.UptimeSec)
	return l
}

// cpuPercent 用两次 /proc/stat 做差分；调用间隔太短（前端连点刷新）时回上次的值。
// 首次调用没有基线，退化成「自启动以来的平均」——宁可给个真值也不给 0。
var (
	cpuMu   sync.Mutex
	cpuPrev struct {
		at          time.Time
		total, idle uint64
	}
	cpuLast   float64
	cpuLastAt time.Time
)

func cpuPercent() float64 {
	b, err := readFile(procStat)
	if err != nil {
		return 0
	}
	line := strings.SplitN(string(b), "\n", 2)[0]
	f := strings.Fields(line)
	if len(f) < 5 || f[0] != "cpu" {
		return 0
	}
	var total, idle uint64
	for i, v := range f[1:] {
		n, err := strconv.ParseUint(v, 10, 64)
		if err != nil {
			continue
		}
		total += n
		if i == 3 || i == 4 { // idle + iowait：等 IO 的时候 CPU 没在干活
			idle += n
		}
	}
	if total == 0 {
		return 0
	}

	now := time.Now()
	cpuMu.Lock()
	defer cpuMu.Unlock()

	if cpuPrev.at.IsZero() {
		cpuPrev = struct {
			at          time.Time
			total, idle uint64
		}{now, total, idle}
		cpuLast, cpuLastAt = float64(total-idle)/float64(total)*100, now
		return cpuLast
	}
	if now.Sub(cpuPrev.at) < 500*time.Millisecond {
		return cpuLast
	}
	dt, di := total-cpuPrev.total, idle-cpuPrev.idle
	cpuPrev = struct {
		at          time.Time
		total, idle uint64
	}{now, total, idle}
	if dt > 0 {
		cpuLast = float64(dt-di) / float64(dt) * 100
		cpuLastAt = now
	}
	_ = cpuLastAt
	return cpuLast
}

// ifaceIPv4 取默认网卡上的第一个全局 IPv4。
// 不发外部请求问「我的公网 IP 是多少」：那会把面板的出口暴露给第三方，
// 而且拿到的也可能是出口 NAT 的地址，与这台机器无关。
func ifaceIPv4(name string) string {
	if name == "" {
		return ""
	}
	ifi, err := net.InterfaceByName(name)
	if err != nil {
		return ""
	}
	addrs, err := ifi.Addrs()
	if err != nil {
		return ""
	}
	for _, a := range addrs {
		if ipn, ok := a.(*net.IPNet); ok {
			if v4 := ipn.IP.To4(); v4 != nil && !v4.IsLoopback() && !v4.IsLinkLocalUnicast() {
				return v4.String()
			}
		}
	}
	return ""
}

// clockState 只看「本机有没有说同步上了」，不自己做校时：
// systemd-timesyncd 成功同步后会写 /run/systemd/timesync/synchronized=yes，
// chrony 会维护 /var/lib/chrony/tracking。两者都不在时返回空串（没装客户端），
// 前端据此显示「未检测」而不是武断地写「不同步」。
func clockState() string {
	if b, err := readFile("/run/systemd/timesync/synchronized"); err == nil {
		if strings.TrimSpace(string(b)) == "yes" {
			return "synced"
		}
		return "unsynced"
	}
	if _, err := stat("/var/lib/chrony/tracking"); err == nil {
		return "synced"
	}
	return ""
}

// topProcs 按 RSS 降序取前 12 个进程。
// 只列有实际内存占用的：内核线程 RSS 为 0，列出来会把表塞满。
func topProcs(uptime int64) []Proc {
	ents, err := os.ReadDir("/proc")
	if err != nil {
		return nil
	}
	page := uint64(os.Getpagesize())
	var out []Proc
	for _, e := range ents {
		if _, err := strconv.Atoi(e.Name()); err != nil {
			continue // /proc 下还有 self、stat 等非数字目录
		}
		base := filepath.Join("/proc", e.Name())
		statB, err := readFile(filepath.Join(base, "stat"))
		if err != nil {
			continue
		}
		stat := string(statB)
		// comm 可能带空格与括号：状态字段从最后一个 ')' 之后开始
		rp := strings.LastIndex(stat, ")")
		if rp < 0 {
			continue
		}
		name := strings.TrimSpace(stat[strings.Index(stat, "(")+1 : rp])
		f := strings.Fields(stat[rp+1:])
		// 相对 stat 第 3 字段起算：utime=11, stime=12, starttime=19, rss=21
		if len(f) < 22 {
			continue
		}
		utime, _ := strconv.ParseUint(f[11], 10, 64)
		stime, _ := strconv.ParseUint(f[12], 10, 64)
		start, _ := strconv.ParseUint(f[19], 10, 64)
		rss, _ := strconv.ParseInt(f[21], 10, 64)
		if rss <= 0 {
			continue
		}
		p := Proc{Name: name, RSS: uint64(rss) * page}
		if uptime > 0 {
			p.UptimeSec = uptime - int64(start/clkTck)
			if p.UptimeSec < 0 {
				p.UptimeSec = 0
			}
			// 生命周期平均：单核百分比，和 top 的「累计」列同口径
			p.CPUPct = float64(utime+stime) / clkTck / float64(uptime) * 100
		}
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].RSS != out[j].RSS {
			return out[i].RSS > out[j].RSS
		}
		return out[i].Name < out[j].Name
	})
	if len(out) > procTableLn {
		out = out[:procTableLn]
	}
	return out
}
