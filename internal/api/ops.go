package api

import (
	"crypto/ecdh"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"

	"triune/internal/certmgr"
	"triune/internal/update"
)

// ---- traffic ----

// GET /api/traffic：每用户累计流量（按用量降序排行，含配额百分比与告警标记）。
func (a *Server) handleTraffic(w http.ResponseWriter, r *http.Request) {
	cs, err := a.Store.ListClients()
	if err != nil {
		fail(w, 500, err.Error())
		return
	}
	traffic, err := a.Store.GetTrafficAll()
	if err != nil {
		fail(w, 500, err.Error())
		return
	}
	type row struct {
		ID       int64   `json:"id"`
		Name     string  `json:"name"`
		Up       int64   `json:"up"`
		Down     int64   `json:"down"`
		Total    int64   `json:"total"`
		QuotaGB  float64 `json:"quota_gb"`
		Enabled  bool    `json:"enabled"`
		Exceeded bool    `json:"exceeded"`
		Warn     bool    `json:"warn"`     // 越过告警阈值（未达配额）
		Pct      float64 `json:"pct"`      // 配额使用百分比（无限额为 0）
		Expiring bool    `json:"expiring"` // 3 天内到期
		Expired  bool    `json:"expired"`
	}
	warnPctD := 80
	if v, err := a.Store.GetSetting("quota_warn_pct"); err == nil {
		if n := atoiDefault(strings.TrimSpace(v), 0); n > 0 && n <= 100 {
			warnPctD = n
		}
	}
	out := []row{}
	for _, c := range cs {
		var up, down int64
		if t, ok := traffic[c.ID]; ok {
			up, down = t.UpBytes, t.DownBytes
		}
		total := up + down
		pct := 0.0
		exceeded := false
		if c.QuotaGB > 0 {
			pct = float64(total) / (c.QuotaGB * 1024 * 1024 * 1024) * 100
			exceeded = pct >= 100
		}
		var expiring, expired bool
		if c.ExpiresAt != nil {
			expired = c.ExpiresAt.Before(timeNow())
			expiring = !expired && c.ExpiresAt.Before(timeNow().Add(72*time.Hour))
		}
		out = append(out, row{
			ID: c.ID, Name: c.Name, Up: up, Down: down, Total: total,
			QuotaGB: c.QuotaGB, Enabled: c.Enabled, Exceeded: exceeded,
			Warn: !exceeded && c.QuotaGB > 0 && pct >= float64(warnPctD),
			Pct:  pct, Expiring: expiring, Expired: expired,
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Total > out[j].Total })
	writeJSON(w, 200, out)
}

// GET /api/traffic/daily?days=30&client_id=0：近 N 天按日流量（供图表）。
func (a *Server) handleTrafficDaily(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	days := 30
	if n, err := strconv.Atoi(q.Get("days")); err == nil && n > 0 {
		days = n
	}
	var cid int64
	if n, err := strconv.ParseInt(q.Get("client_id"), 10, 64); err == nil {
		cid = n
	}
	points, err := a.Store.GetTrafficDaily(cid, days)
	if err != nil {
		fail(w, 500, err.Error())
		return
	}
	writeJSON(w, 200, points)
}

// ---- tools ----

// POST /api/tools/reality-keypair
//
//	{"core":"singbox"|"xray"}            生成一对新密钥
//	{"private_key":"..."}                由已有私钥推导公钥（导入配置后核对用）
//
// 密钥用 Go 的 crypto/ecdh 算，不依赖内核二进制：X25519 是标准算法，
// 私钥 32 字节、编码为 base64url（43 字符），与 xray/sing-box 完全一致。
// 这样即使面板还没装内核，也能编辑 Reality 入站——以前的实现会在这里
// 报「未配置二进制路径」，把一个纯数学问题变成运维问题。
func (a *Server) handleRealityKeypair(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Core       string `json:"core"`
		PrivateKey string `json:"private_key"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)

	if pk := strings.TrimSpace(req.PrivateKey); pk != "" {
		pub, err := realityPubFromPriv(pk)
		if err != nil {
			fail(w, 400, err.Error())
			return
		}
		writeJSON(w, 200, map[string]string{"private_key": pk, "public_key": pub})
		return
	}

	priv, pub, err := newRealityKeypair()
	if err != nil {
		fail(w, 500, "生成密钥对失败: "+err.Error())
		return
	}
	writeJSON(w, 200, map[string]string{"private_key": priv, "public_key": pub})
}

// newRealityKeypair 生成 X25519 密钥对（base64url，无填充）。
func newRealityKeypair() (priv, pub string, err error) {
	k, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		return "", "", err
	}
	enc := base64.RawURLEncoding
	return enc.EncodeToString(k.Bytes()), enc.EncodeToString(k.PublicKey().Bytes()), nil
}

// realityPubFromPriv 由私钥推导公钥。私钥格式兼容 base64url（xray/sing-box）
// 与标准 base64（部分面板导出的可能带 +/=）。
func realityPubFromPriv(s string) (string, error) {
	raw, err := decodeRealityKey(s)
	if err != nil {
		return "", err
	}
	k, err := ecdh.X25519().NewPrivateKey(raw)
	if err != nil {
		return "", fmt.Errorf("私钥不合法（%d 字节，应为 32 字节的 base64）：%v", len(raw), err)
	}
	return base64.RawURLEncoding.EncodeToString(k.PublicKey().Bytes()), nil
}

func decodeRealityKey(s string) ([]byte, error) {
	s = strings.TrimSpace(s)
	s = strings.TrimPrefix(s, "private_key=")
	for _, enc := range []*base64.Encoding{
		base64.RawURLEncoding, base64.URLEncoding, base64.RawStdEncoding, base64.StdEncoding,
	} {
		if b, err := enc.DecodeString(s); err == nil && len(b) == 32 {
			return b, nil
		}
	}
	return nil, fmt.Errorf("私钥应是 32 字节的 base64（base64url 43 字符），收到 %q", truncate(s, 20))
}

// GET /api/tools/uuid：生成一个 UUID。
func (a *Server) handleUUID(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]string{"uuid": uuid4()})
}

// ---- version & self-update ----

// Version 由构建时 ldflags 注入：go build -ldflags "-X triune/internal/api.Version=v1.0.0"
var Version = "dev"

// GET /api/certs：ACME 证书状态 + 自签证书清单。
//
// 两类证书的来源不同、生命周期也完全不同（一个会自动续、一个永远不会），
// 但用户面对的是同一件事：我手上到底有几张证书、哪张快到期、路径是什么。
// 所以合成一个列表，用 kind 区分；前端按 kind 决定能不能删、要不要提示续期。
func (a *Server) handleCerts(w http.ResponseWriter, r *http.Request) {
	out := []map[string]any{}
	if a.CertMgr != nil {
		out = append(out, a.CertMgr.Status()...)
	}
	out = append(out, a.selfSignedRows()...)
	writeJSON(w, 200, out)
}

// GET /api/certs/providers：可选的 DNS-01 服务商。
//
// 只包含**编译进二进制**的那几个（见 certmgr/dns.go 的说明）：lego 有近
// 两百个 provider，全量引入会把体积翻一倍，而常见用法集中在这几家。
func (a *Server) handleCertProviders(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]any{"providers": certmgr.DNSProviders()})
}

// POST /api/certs/issue：手动触发一次 ACME 签发/续期检查（异步执行）。
// HTTP-01 验证需域名解析到本机且面板可绑定 :80；完成后 GET /api/certs 可见结果。
func (a *Server) handleCertsIssue(w http.ResponseWriter, r *http.Request) {
	if a.CertMgr == nil {
		fail(w, 400, "证书管理器未初始化")
		return
	}
	go a.CertMgr.CheckNow()
	a.auditOK(r, AuditCert, "", "手动触发证书签发 / 续期检查")
	writeJSON(w, 200, map[string]string{
		"ok":  "1",
		"msg": "已触发签发检查；HTTP-01 通常几秒到一分钟，DNS-01 取决于 DNS 记录传播速度，稍后刷新可查看状态",
	})
}

// GET /api/traffic/live：实时上下行速率（由最近一个采样周期的差值计算，字节/秒）。
func (a *Server) handleTrafficLive(w http.ResponseWriter, r *http.Request) {
	if a.Coll == nil {
		writeJSON(w, 200, map[string]any{"up_bps": 0, "down_bps": 0, "interval": 30})
		return
	}
	writeJSON(w, 200, a.Coll.Live())
}

// diskVerInfo 磁盘二进制自报版本的结论。
//
// 空串只能表示「读不到」，所以「为什么读不到」必须另外带一句：
// 界面上「（读不到）」这三个字指不出是哪一步断的（拿不到自身路径 / 跑不起来 /
// 命令回了空行），而这三种的处置完全不同。
type diskVerInfo struct {
	Version string // 读到时是整行（"triune-panel v1.0.8 (linux/amd64)"）
	Why     string // 读不到时的原因（带探测过程原话）
	Cached  bool   // 本次是缓存命中还是现场读的
}

// From 给界面看的一句话：这次读数是新探的，还是 10 秒缓存里的。
func (d diskVerInfo) From() string {
	if d.Cached {
		return "缓存"
	}
	return "现场读取"
}

// GET /api/version
//
// 除运行中版本外，还回四样用于排障的东西：
//   - binary_version：磁盘上那个二进制自报的版本（读不到就是空串）
//   - binary_version_note：读不到时的原因；读到了是空串
//   - binary_version_from：这次读数是「现场读取」还是「缓存」（10 秒内命中）
//   - restart_failed：上一次自更新「换了文件却没重启成功」的说明
//   - auto_switch：磁盘上的二进制变了会不会自动切过去（见 watch.go）
//
// 为什么需要它们：面板显示的版本号来自**进程**，所以「二进制换了、进程没换」
// 时界面看起来一切正常、只有版本号不动。以前这种情况只能靠用户自己去
// `readlink /proc/<pid>/exe` 看有没有 " (deleted)"。两个值一对比就能一眼看出。
func (a *Server) handleVersion(w http.ResponseWriter, r *http.Request) {
	restartFailed, _ := a.Store.GetSetting(SettingRestartFailed)
	autoSwitch := "0"
	if a.autoSwitchOn() {
		autoSwitch = "1"
	}
	disk := a.diskBinaryStatus()
	writeJSON(w, 200, map[string]string{
		"version":             Version,
		"binary_version":      disk.Version,
		"binary_version_note": disk.Why,
		"binary_version_from": disk.From(),
		"restart_failed":      restartFailed,
		// 界面据此决定「磁盘版本 ≠ 运行版本」时该说什么：
		// 开着就说「几秒内自动切换」，关着才让用户自己重启。
		"auto_switch": autoSwitch,
	})
}

// diskBinaryStatus 读磁盘上那个二进制自报的版本，带上「读不到」的原因。
//
// 要 fork 一个进程去跑 `-version`，所以缓存 10 秒：页面每次加载都会问一次，
// 而磁盘上的文件不会一秒一变。缓存的是整个结论（版本 + 原因），命中时标 From=缓存：
// 界面据此知道「这个数是 10 秒内的旧读数」，排障时不会被一句过期的空值带偏。
//
// 这只是个诊断字段，读不到不能让整个版本接口失败——但也不能安静地给个空串：
// 空串在这里的语义是「读不到」，不是「未配置」，所以必须配一句为什么。
func (a *Server) diskBinaryStatus() diskVerInfo {
	a.diskVerMu.Lock()
	defer a.diskVerMu.Unlock()
	if !a.diskVerAt.IsZero() && time.Since(a.diskVerAt) < 10*time.Second {
		info := a.diskVer
		info.Cached = true
		return info
	}
	a.diskVerAt = time.Now()
	a.diskVer = probeDiskVersion()
	return a.diskVer
}

// probeDiskVersion 现场读一次：路径 → 自报 → 空行，三段各自留一句原因。
func probeDiskVersion() diskVerInfo {
	exe, err := selfExe()
	if err != nil {
		return diskVerInfo{Why: "拿不到自身二进制路径：" + err.Error()}
	}
	v, err := probeVer(exe)
	if err != nil {
		// probeVer 走的是统一取值口径，错误里已经带「试过哪些参数、各自怎么失败」。
		return diskVerInfo{Why: err.Error()}
	}
	if strings.TrimSpace(v) == "" {
		return diskVerInfo{Why: "二进制的 -version 回了空行（" + exe + "）"}
	}
	return diskVerInfo{Version: v}
}

// GET /api/public/info：免认证，仅暴露面板版本号（登录页展示用）。
// 不返回任何用户数据、路径或配置信息。
func (a *Server) handlePublicInfo(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]string{"version": Version})
}

// POST /api/self-update {"url":"https://.../triune-panel","sha256":"可选"}
//
// 流程：下载 → 校验 → 备份旧二进制 → 原子替换 → exec 重启。
// 数据目录（含 SQLite WAL）不受影响 —— schema 迁移向前兼容，
// 这正是"升级不失效"设计在面板自身上的应用。
func (a *Server) handleSelfUpdate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		URL    string `json:"url"`
		Sha256 string `json:"sha256"`
		// Mirror 本次下载用的镜像前缀（指针：区分「没传」与「传空串=强制官方」）
		Mirror *string `json:"mirror"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.URL == "" {
		fail(w, 400, "需要 url 字段")
		return
	}
	mirror, merr := a.resolveMirror(req.Mirror)
	if merr != nil {
		fail(w, 400, merr.Error())
		return
	}
	req.URL = update.ApplyMirror(req.URL, mirror)
	exe, err := selfExe()
	if err != nil {
		fail(w, 500, err.Error())
		return
	}

	// 1. 下载
	resp, err := http.Get(req.URL)
	if err != nil {
		fail(w, 500, "下载失败: "+err.Error())
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		fail(w, 500, fmt.Sprintf("下载失败: HTTP %d", resp.StatusCode))
		return
	}
	newBin := filepath.Join(a.DataDir, ".update.new")
	f, err := os.OpenFile(newBin, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
	if err != nil {
		fail(w, 500, err.Error())
		return
	}
	sum := sha256.New()
	if _, err := io.Copy(io.MultiWriter(f, sum), io.LimitReader(resp.Body, 1<<30)); err != nil {
		f.Close()
		os.Remove(newBin)
		fail(w, 500, "写入失败: "+err.Error())
		return
	}
	f.Close()

	// 2. sha256 校验（可选）+ 可执行验证：跑不通 -version 的二进制一律拒收
	got := hex.EncodeToString(sum.Sum(nil))
	if req.Sha256 != "" && !strings.EqualFold(got, req.Sha256) {
		os.Remove(newBin)
		fail(w, 400, "sha256 不匹配: got "+got)
		return
	}
	_ = os.Chmod(newBin, 0o755)
	newVer, verr := update.BinaryVersion(newBin, []string{"-version"})
	if verr != nil {
		os.Remove(newBin)
		fail(w, 422, "新二进制不可执行（已拒收，现有环境零改动）: "+verr.Error())
		return
	}

	// 3. 备份：exe.bak（快速回滚）+ data/backups/panel/<旧版本>-<时间>.bak（任意版本回滚）
	// 备份内容是"旧版本"二进制，因此用当前运行版本号命名，回滚时一目了然
	versionedDir := filepath.Join(a.DataDir, "backups", "panel")
	_ = os.MkdirAll(versionedDir, 0o755)
	versioned := filepath.Join(versionedDir, fmt.Sprintf("%s-%s.bak", Version, time.Now().Format("20060102-150405")))
	// 流式复制：面板二进制二三十兆，整份读进内存只是白白占一个峰值
	_ = copyFileTo(exe, versioned)
	// 自更新走的是这里的备份，不经过 update.Replace，所以保留口径也要在这里套一遍
	update.PruneBinaryBackups(versionedDir, update.BinaryBackupKeep)

	// 4. 原子替换。新二进制必须先**落到安装目录**再 rename，见 stageReplace。
	if err := stageReplace(newBin, exe); err != nil {
		os.Remove(newBin)
		fail(w, 500, "替换失败: "+err.Error())
		return
	}
	os.Remove(newBin) // 跨设备时源文件还在，清掉

	// 5. 重启（exec 替换进程映像，监听与数据无缝衔接）
	a.auditOK(r, AuditUpdate, "panel", "面板自更新到 "+newVer)
	// 6. 接力凭证：exec 一发生，内存里的会话表就没了，这张票是重启后唯一
	//    还能认回这个账号的东西（见 panelresume.go）。
	//    签不出来不算失败——大不了重新登录一次；不能让「免重登」这个便利
	//    把更新本身搞砸，所以这里忽略错误、只决定响不带上它。
	resumeTok, rerr := a.issueUpdateResume(a.currentUser(r))
	if rerr != nil {
		log.Printf("[update] 签发接力凭证失败（更新照常进行，重启后需重新登录）: %v", rerr)
	}
	out := map[string]string{"ok": "1", "sha256": got, "new_version": newVer, "msg": "更新完成，正在重启..."}
	if resumeTok != "" {
		out["resume_token"] = resumeTok
	}
	writeJSON(w, 200, out)
	go a.restartSelf(exe, "更新到 "+newVer)
}

// execSelf / execSelfWait 抽成变量只为了能在测试里替换：
// 「exec 失败」这条路平时跑不到，但它恰恰是最难查的一类故障。
var (
	execSelf     = syscall.Exec
	execSelfWait = 500 * time.Millisecond
)

// stageReplace 用「同目录暂存 + rename」把 exe 换成 newBin。
//
// 关键在暂存文件的位置：它必须和 exe 在**同一个文件系统**上，rename 才是原子的、
// 才不会 EXDEV。以前是直接把数据目录里下载好的文件 rename 到安装目录——
// 单分区机器上一直是对的，但数据目录经常被指到别处（容器挂载卷、独立的
// /var 分区、tmpfs），那时 rename 返回 "cross-device link"，整个升级原地失败：
// 二进制没换、进程没换，用户只看到一句英文错误，版本号当然还是旧的。
func stageReplace(newBin, exe string) error {
	staged := exe + ".update-new"
	if err := copyFileTo(newBin, staged); err != nil {
		return fmt.Errorf("写入安装目录失败（该目录可写吗？）: %w", err)
	}
	if err := os.Chmod(staged, 0o755); err != nil {
		os.Remove(staged)
		return err
	}
	bak := exe + ".bak"
	os.Remove(bak)
	if err := os.Rename(exe, bak); err != nil {
		os.Remove(staged)
		return fmt.Errorf("备份旧二进制失败（安装目录可写吗？）: %w", err)
	}
	if err := os.Rename(staged, exe); err != nil {
		_ = os.Rename(bak, exe) // 还原
		os.Remove(staged)
		return err
	}
	return nil
}

// selfExe 返回当前进程可执行文件的真实路径。
//
// 不能直接用 os.Executable()：Linux 上它读 /proc/self/exe，而**文件一旦被替换或
// 删除，内核会在路径后面补上 " (deleted)"**。自更新恰恰就是「先换文件、再重启」，
// 所以第一次 exec 失败后进程还活着时，第二次更新拿到的就是
// `/usr/local/bin/triune-panel (deleted)` —— 拿它去 rename、去 exec 全都失败，
// 而且错得莫名其妙（目录里还会多出一个带 " (deleted)" 的垃圾文件）。
// 这里统一剥掉后缀，并确认文件真的还在。
func selfExe() (string, error) {
	p, err := os.Executable()
	if err != nil {
		return "", err
	}
	return selfExeAt(p)
}

// selfExeAt 是 selfExe 去掉平台调用之后的部分，单独拆出来才能测。
func selfExeAt(p string) (string, error) {
	if i := strings.Index(p, " (deleted)"); i > 0 {
		p = p[:i]
	}
	if _, err := os.Stat(p); err != nil {
		return "", fmt.Errorf("%s 不存在（二进制已被替换？）: %w", p, err)
	}
	return p, nil
}

// restartSelf 用 exec 把当前进程映像换成刚替换好的二进制。what 是给人看的动作描述
// （"更新到 v1.0.9" / "回滚到 v1.0.8"），只用于失败时的那句话。
//
// exec 成功时**不会返回**——进程映像已经被换掉了。走到 return 就说明它失败了，
// 而失败后进程会继续以**旧映像**跑下去（新二进制只在磁盘上）。这时面板对外
// 一切正常，只有版本号不变，用户看到的就是「更新完了还是旧版本」。
// 所以这里必须把失败记下来：写日志 + 落一个标记，让 /api/version 和界面能说清楚。
//
// 失败原因现实中主要有两种：安装目录所在分区 noexec、以及容器 / systemd 的
// 安全策略禁掉了 execve（seccomp、SystemCallFilter）。这两种环境下**任何**
// 自重启手段都不可用，只能明确告诉用户去 `systemctl restart`。
func (a *Server) restartSelf(exe, what string) {
	time.Sleep(execSelfWait)
	// 先把内核停掉再 exec。
	//
	// exec 换的只是本进程的映像，**子进程原样留着**；而内核的运行状态只存在
	// proc.Manager 的内存里，新映像里那张表是空的。不停就切，三个内核会变成
	// 没人认领的孤儿：它们继续监听入站端口，面板却认为「内核未运行」，
	// 于是下一次「应用配置」必然死在端口预检上——
	//
	//	端口 24443/TCP 已被其它程序占用（连接成功），hk-01 无法启动
	//
	// 而面板既停不掉它（内存里没有），也起不来新的。用户看到的就是
	// 「升级之后入站端口依然被占用」，从界面上完全无解。
	//
	// 停掉之后由新进程的 RestoreCores 按磁盘上已渲染的配置拉起来，
	// 代价是内核跟着重启一次（一两秒），换的是「升级完还能用」。
	if a.ProcMgr != nil {
		if names := a.ProcMgr.StopAll(); len(names) > 0 {
			log.Printf("[update] 切换前先停内核：%v（新进程会按现有配置拉起来）", names)
		}
	}
	err := execSelf(exe, os.Args, os.Environ())
	if err == nil {
		return
	}
	msg := fmt.Sprintf("二进制已%s，但重启失败（%v）；进程仍在运行 %s", what, err, Version)
	log.Printf("[update] %s", msg)
	_ = a.Store.SetSetting(SettingRestartFailed, msg)
	// 切换没成功，进程还是旧的：把刚才停掉的内核拉回来，
	// 别让一次失败的升级把正在跑的节点停在那儿。
	go a.RestoreCores()
}
