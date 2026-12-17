package hostopt

// 主机实时状态（05 主机状态页）。
//
// 与 Detect 的区别：Detect 是「体检」，会跑一堆命令、算结论；LiveStats 只做
// 一次快照读——/proc 里已有的数字照抄，不推断、不补值。读不到的字段留零，
// 前端按零值降级（稿里那四个 KPI 与进程表都靠这份数据）。
//
// 刻意不做「外部探测」：公网地址取默认网卡上的全局地址，不发请求问 whoami 服务；
// 进程 CPU 是生命周期均值（utime+stime / uptime），不是瞬时值——瞬时值要两次
// 采样，前端每 5 秒刷一次时拿到的会是 0。
type Proc struct {
	Name      string  `json:"name"`
	CPUPct    float64 `json:"cpu_pct"`
	RSS       uint64  `json:"rss"`
	UptimeSec int64   `json:"uptime_sec"`
}

type Live struct {
	Available  bool           `json:"available"`
	Reason     string         `json:"reason,omitempty"`
	System     SystemOverview `json:"system"`
	CPUPercent float64        `json:"cpu_percent"`
	UptimeSec  int64          `json:"uptime_sec"`
	Distro     string         `json:"distro"`
	Kernel     string         `json:"kernel"`
	IPv4       string         `json:"ipv4"`
	IPv6OK     bool           `json:"ipv6_ok"`
	Clock      string         `json:"clock"` // synced / unsynced / 空=没装时间同步客户端
	Procs      []Proc         `json:"procs"`
}
