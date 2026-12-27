// Package api 提供 HTTP API 与订阅服务。
//
// 这个包按领域分文件，本文件只放「装配」——Server 结构、路由表、鉴权中间件
// 以及几个通用小工具（writeJSON / fail / token）。具体处理逻辑在：
//
//	login.go     登录、防爆破（含锁定）、登出
//	status.go    /api/status
//	inbounds.go  入站增删改查、保存期端口冲突校验、防火墙端口同步
//	clients.go   用户（客户端）增删改查、入站授权、限速校验
//	external.go  外部节点（分享链接导入的、不进本机内核的那种）
//	apply.go     配置导入、渲染→校验→切换流水线、回滚、日志
//	settings.go  设置读写（含 mihomo 兼容开关、外部节点进订阅开关）
//
// 其余横切能力各自成文件：security.go（响应头/CSP）、authz.go（角色判定）、
// sessions.go（登录会话）、audit.go（审计）、subscription.go（订阅输出）等。
package api

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"time"

	"triune/internal/authn"
	"triune/internal/core"
	"triune/internal/ops"
	"triune/internal/proc"
	"triune/internal/store"
	"triune/internal/webui"
)

type Server struct {
	Store   *store.Store
	Pipe    *core.PipelineManager
	ProcMgr *proc.Manager
	DataDir string
	CertMgr CertManager    // 可为 nil（未启用 ACME）
	Coll    *ops.Collector // 流量采样器（实时速率查询用），可为 nil
	// TLSActive 表示当前进程**实际**用 TLS 监听。由 cmd/server 在启动时设置：
	// 库里开启了 HTTPS 但证书生成失败会退回明文，界面必须能看出这个差别。
	TLSActive  bool
	sessions   *sessionStore  // 登录会话表（见 sessions.go）
	loginFails sync.Map       // ip -> *loginFail（防爆破）
	totpStaged sync.Map       // uid -> 待绑定的 TOTP 密钥（每账号一份，重启即丢）
	emailCode  emailCodeState // 登录邮箱验证码（2FA）

	// 磁盘上那个二进制自报的版本，10 秒缓存（见 diskBinaryStatus）。
	// 存的是**结论**而不只是版本串：读不到时的那句话也要一起缓存，
	// 否则页面第二次刷新就退回「（读不到）」三个字。
	diskVerMu sync.Mutex
	diskVer   diskVerInfo
	diskVerAt time.Time

	// 自更新接力凭证的读-校验-删要串行，否则并发请求能换出两张会话（见 panelresume.go）
	resumeMu sync.Mutex
}

// session 结构已迁到 sessions.go（带 IP / UA / 活跃时间，供「登录设备」页使用）。

// CertManager ACME 证书管理器接口（internal/certmgr 实现）。
type CertManager interface {
	Status() []map[string]any
	CheckNow() // 手动触发一次签发/续期检查
}

func New(s *store.Store, pipe *core.PipelineManager, pm *proc.Manager, dataDir string) *Server {
	return &Server{
		Store: s, Pipe: pipe, ProcMgr: pm, DataDir: dataDir,
		sessions: newSessionStore(),
	}
}

// RestartEndpoints 是「会让面板进程消失」的接口 —— 它们会替换正在运行的
// 二进制并重启，请求返回时页面已经连不上了。
//
// 为什么单列一张表：这类接口的收尾不能各写各的。挂等待层、拿接力凭证、
// 轮询判活、换票、reload，任何一步照抄一份就会漂移；漏掉等待层的那个入口
// 看起来一样能更新，只是中途把用户甩到登录页（v2.1.9 只接了三个入口里的
// 一个，用户点的是另外两个）。前端因此只允许在 app.js 的 runPanelOp 里
// 出现这些路径，deploy/check-restart-entry.py 在发版前核对这一点。
//
// 新增这类接口时改这里，别只改路由：清单是前端检查器的唯一来源。
//
// 这张表只收「前端点得动」的路径。同一个 restartSelf 还有一个后台调用方
// ——watch 守望者发现磁盘上的二进制变了会自己 exec（见 watch.go），那次
// 换进程没有前端请求可以挂等待层，只能靠页面重载时自己接回（KL-16）。
// 它不在这张表里，不代表它不会踢人。
var RestartEndpoints = []string{
	"/api/self-update",
	"/api/panel/rollback",
}

func (a *Server) Handler() http.Handler {
	mux := http.NewServeMux()

	// ---- 免认证 ----
	mux.HandleFunc("POST /api/login", a.handleLogin)
	mux.HandleFunc("GET /healthz", a.handleHealthz)            // 免认证探活，供 systemd / 监控使用
	mux.HandleFunc("GET /metrics", a.handleMetrics)            // Prometheus 指标，凭 metrics_token 访问（默认关闭）
	mux.HandleFunc("GET /api/public/info", a.handlePublicInfo) // 免认证，仅版本号
	// 自更新后的会话接力：重启清空了内存会话表，这张一次性凭证是唯一还能
	// 认人的东西（见 panelresume.go 的安全边界说明）。
	mux.HandleFunc("POST /api/session/resume", a.handleSessionResume)
	mux.HandleFunc("GET /sub/{token}", a.handleSub) // 订阅，凭 sub_token

	// ---- PWA 静态资源（免认证，必须挂在站点根上）----
	// 作用域规则见 pwa.go 顶部说明：sw.js / manifest 一旦放进子目录就失效。
	mux.HandleFunc("GET /manifest.webmanifest", a.handlePWA("manifest.webmanifest"))
	mux.HandleFunc("GET /sw.js", a.handlePWA("sw.js"))
	mux.HandleFunc("GET /icons/{file}", a.handlePWA(""))

	// ---- 任意登录账号（含只读 viewer）：只看不改，且响应不吐凭据 ----
	mux.HandleFunc("POST /api/logout", a.auth(a.handleLogout))
	mux.HandleFunc("GET /api/me", a.auth(a.handleMe))
	mux.HandleFunc("PUT /api/me/password", a.auth(a.handleChangeOwnPassword))
	// 登录设备：服务端按角色过滤（viewer 只看到自己的会话）
	mux.HandleFunc("GET /api/sessions", a.auth(a.handleSessionsList))
	mux.HandleFunc("DELETE /api/sessions", a.auth(a.handleSessionsRevokeOthers))
	mux.HandleFunc("DELETE /api/sessions/{id}", a.auth(a.handleSessionRevoke))
	// 登录历史：从审计的 login 记录按人聚合（viewer 只看到自己）
	mux.HandleFunc("GET /api/login-history", a.auth(a.handleLoginHistory))
	mux.HandleFunc("GET /api/auth2fa", a.auth(a.handleAuth2FAStatus))
	mux.HandleFunc("GET /api/status", a.auth(a.handleStatus))
	mux.HandleFunc("GET /api/inbounds", a.auth(a.listInbounds))
	// 新建入站的「节点地址」选择器要的候选：本机 IP + 已知域名。
	// 只读角色也能看（地址本来就在导出的链接里），不涉及凭据。
	mux.HandleFunc("GET /api/server/addr", a.auth(a.handleServerAddr))
	// 出站 / 路由 / DNS 的只读视图：渲染当前入站后抽三段出来，不落盘不重启。
	// 只读角色也能看——里面不含任何凭据，而它本来就是给排障用的。
	mux.HandleFunc("GET /api/outbounds", a.auth(a.handleOutbounds))
	// 「这个域名会走哪」：按产物顺序跑一遍域名规则，结论带上「哪些规则没参与
	// 判断」。与出站页同为只读、同为零副作用（只渲染不落盘），给排障用。
	mux.HandleFunc("GET /api/route/explain", a.auth(a.handleRouteExplain))
	// 「分流回归」：拿已知会坏的域名跑一遍**导出的那份配置**，看那几次踩过的坑
	// 还在不在原位。请求体与 /api/export/config 相同（验的必须是用户真要下载的
	// 那份产物）；只读——内部生成完就丢，不落盘、不重启。
	mux.HandleFunc("POST /api/route/regress", a.auth(a.handleRouteRegress))
	// 「这条连接实际走了哪条规则」：读内核 clash 兼容接口的 /connections。
	// 与上面一条是同一件事的两半——一个是按规则算的预测，一个是内核记下的事实。
	// 只读、零副作用；xray 没有该接口，如实报不支持。
	mux.HandleFunc("GET /api/connections", a.auth(a.handleConnections))
	mux.HandleFunc("GET /api/inbounds/{id}/check", a.auth(a.checkInbound))
	mux.HandleFunc("GET /api/external-nodes", a.auth(a.listExternal))
	mux.HandleFunc("GET /api/revisions", a.auth(a.listRevisions))
	mux.HandleFunc("GET /api/logs", a.auth(a.handleLogs))
	// 清空内核日志：真正把磁盘还回去（含 core.log.1），按 write 档
	mux.HandleFunc("POST /api/logs/clear", a.write(a.handleClearLogs))
	mux.HandleFunc("GET /api/traffic", a.auth(a.handleTraffic))
	mux.HandleFunc("GET /api/traffic/daily", a.auth(a.handleTrafficDaily))
	mux.HandleFunc("GET /api/traffic/live", a.auth(a.handleTrafficLive))
	mux.HandleFunc("GET /api/version", a.auth(a.handleVersion))
	mux.HandleFunc("GET /api/components", a.auth(a.handleComponents))
	mux.HandleFunc("GET /api/updates/versions", a.auth(a.handleUpdateVersions))
	mux.HandleFunc("GET /api/certs", a.auth(a.handleCerts))
	// DNS-01 的服务商清单（名字、需要哪些变量、去哪申请）。
	// 放成独立端点而不是让前端硬编码：可选服务商是**编译进来**的，
	// 硬编码两份必然漂移，而漂移的后果是用户照着填了一个不存在的键。
	mux.HandleFunc("GET /api/certs/providers", a.auth(a.handleCertProviders))
	mux.HandleFunc("GET /api/tools/uuid", a.auth(a.handleUUID))

	// ---- 管理员（owner + admin）：会改状态，或响应里带凭据 ----
	mux.HandleFunc("POST /api/auth2fa/totp/setup", a.write(a.handleAuth2FATotpSetup))
	mux.HandleFunc("POST /api/auth2fa/totp/enable", a.write(a.handleAuth2FATotpEnable))
	mux.HandleFunc("POST /api/auth2fa/email/enable", a.write(a.handleAuth2FAEmailEnable))
	mux.HandleFunc("POST /api/auth2fa/email/test", a.write(a.handleAuth2FAEmailTest))
	mux.HandleFunc("POST /api/auth2fa/disable", a.write(a.handleAuth2FADisable))
	mux.HandleFunc("POST /api/inbounds", a.write(a.createInbound))
	// JSON 配置导入（3x-ui / xray 的入站定义）：dry_run=true 时只预览不写库
	// 保存前体检：端口是否真被占、证书是否真能用、这组内核×协议是否成立
	mux.HandleFunc("POST /api/inbounds/preflight", a.write(a.inboundPreflight))
	mux.HandleFunc("POST /api/inbounds/import-json", a.write(a.handleImportJSON))
	// JSON → 入站表单：只解析单条入站，返回逐字段的回填数据（不写库）。
	// 与上面那个批量导入的分工见 parsejson.go 顶部注释。
	mux.HandleFunc("POST /api/inbounds/parse-json", a.write(a.handleParseJSON))
	mux.HandleFunc("PUT /api/inbounds/{id}", a.write(a.updateInbound))
	mux.HandleFunc("DELETE /api/inbounds/{id}", a.write(a.deleteInbound))
	// 导出接口会把节点凭据（UUID / 密码 / 私钥）整段吐出来，只读角色不能碰
	mux.HandleFunc("GET /api/inbounds/{id}/export", a.write(a.handleInboundExport))
	mux.HandleFunc("GET /api/export/catalog", a.write(a.handleExportCatalog))
	mux.HandleFunc("POST /api/export/config", a.write(a.handleExportConfig))
	// 下载源自检会让面板主动发一次外网请求，与自检同一档（write）：
	// 只读角色不需要它，而它确实消耗面板的出口。
	mux.HandleFunc("POST /api/export/check-mirror", a.write(a.handleCheckMirror))
	// 自检会调用本机内核二进制，属于「能让服务器跑东西」的接口，按 write 档
	mux.HandleFunc("POST /api/export/verify", a.write(a.handleExportVerify))
	// 规则体检脚本：纯文本，不含任何本机信息（探针清单是编译期常量），
	// 但仍然只给能看生成页的角色——它会把面板的规则策略暴露出去。
	mux.HandleFunc("GET /api/export/healthcheck", a.write(a.handleHealthCheckScript))
	// 诊断摘要含路径与版本，报障用；只读账号够了
	mux.HandleFunc("GET /api/diagnose/summary", a.auth(a.handleDiagnoseSummary))

	// 保存的客户端配置：内容含节点凭据，整组按 write 档
	mux.HandleFunc("GET /api/configs", a.write(a.handleConfigsList))
	mux.HandleFunc("POST /api/configs", a.write(a.handleConfigSave))
	mux.HandleFunc("GET /api/configs/{id}", a.write(a.handleConfigGet))
	mux.HandleFunc("PUT /api/configs/{id}", a.write(a.handleConfigUpdate))
	mux.HandleFunc("DELETE /api/configs/{id}", a.write(a.handleConfigDelete))
	mux.HandleFunc("GET /api/configs/{id}/download", a.write(a.handleConfigDownload))
	// 规则漂移明细：这份配置生成之后，内置规则又变了几条
	mux.HandleFunc("GET /api/configs/{id}/drift", a.write(a.handleConfigDrift))
	// 批量：选中一批一次删掉 / 一次打包带走。路径比 {id} 更具体，
	// Go 1.22 的 mux 按具体度优先，不会把 batch-delete 当成一个 id。
	mux.HandleFunc("POST /api/configs/batch-delete", a.write(a.handleConfigBatchDelete))
	mux.HandleFunc("POST /api/configs/batch-download", a.write(a.handleConfigBatchDownload))

	// 自定义规则标签：共享的运维经验，同样只在写档以上可见
	mux.HandleFunc("GET /api/rule-tags", a.write(a.handleTagsList))
	mux.HandleFunc("POST /api/rule-tags", a.write(a.handleTagCreate))
	mux.HandleFunc("PUT /api/rule-tags/{id}", a.write(a.handleTagUpdate))
	mux.HandleFunc("DELETE /api/rule-tags/{id}", a.write(a.handleTagDelete))
	// 客户端列表：只读账号也放行，但响应是**脱敏副本**（凭据与订阅令牌置空）。
	// 之前整条挡在 write 档外，代价是只读账号连「谁用了多少流量」都看不到；
	// 真正敏感的只有那两列，把整页关掉属于用大炮打蚊子。
	mux.HandleFunc("GET /api/clients", a.auth(a.listClients))
	mux.HandleFunc("POST /api/clients", a.write(a.createClient))
	mux.HandleFunc("PUT /api/clients/{id}", a.write(a.updateClient))
	mux.HandleFunc("DELETE /api/clients/{id}", a.write(a.deleteClient))
	mux.HandleFunc("PUT /api/clients/{id}/inbounds", a.write(a.setClientInbounds))
	mux.HandleFunc("POST /api/clients/{id}/reset-token", a.write(a.resetSubToken))
	mux.HandleFunc("POST /api/config/diff", a.write(a.handleConfigDiff))
	mux.HandleFunc("POST /api/external-nodes/import-url", a.write(a.importSubURL))
	mux.HandleFunc("POST /api/external-nodes", a.write(a.addExternal))
	mux.HandleFunc("PUT /api/external-nodes/{id}", a.write(a.updateExternal))
	mux.HandleFunc("DELETE /api/external-nodes/{id}", a.write(a.deleteExternal))
	mux.HandleFunc("POST /api/import", a.write(a.handleImport))
	mux.HandleFunc("POST /api/apply", a.write(a.handleApply))
	mux.HandleFunc("POST /api/apply/dry-run", a.write(a.handleDryRun))
	// 入站页的「有改动尚未应用」提示：拿当前渲染结果和上次成功应用的修订比 hash。
	// 只读也要看得到，所以放 auth 档。
	mux.HandleFunc("GET /api/drift", a.auth(a.handleDrift))
	mux.HandleFunc("POST /api/rollback", a.write(a.handleRollback))
	mux.HandleFunc("POST /api/switch-core", a.write(a.handleSwitchCore))
	// 设置里含 stats_secret / metrics_token / SMTP 账号，不给只读角色看
	mux.HandleFunc("GET /api/settings", a.write(a.getSettings))
	mux.HandleFunc("PUT /api/settings", a.write(a.putSettings))
	mux.HandleFunc("GET /api/audit", a.write(a.handleAuditList))
	mux.HandleFunc("POST /api/tools/reality-keypair", a.write(a.handleRealityKeypair))
	// REALITY 握手目标实测：从这台服务器真握手几次，给出延迟 / TLS 版本 /
	// 证书结论，供用户挑 dest（见 reality.go）。会替用户连外网，按 write 档。
	mux.HandleFunc("POST /api/tools/reality-dest", a.write(a.handleRealityDestProbe))
	// 同站 SNI 收集：读 dest 的证书，把里面每个域名逐个真握手验证，
	// 只返回能填进 serverNames 的那些（见 reality.go）。同样会连外网。
	mux.HandleFunc("POST /api/tools/reality-sni", a.write(a.handleRealitySNICollect))
	mux.HandleFunc("POST /api/self-update", a.write(a.handleSelfUpdate))
	// 变更通知：发一条测试事件，把错误原样返回（配错了要能立刻发现）
	mux.HandleFunc("POST /api/notify/test", a.write(a.handleNotifyTest))
	mux.HandleFunc("POST /api/cores/{name}/update", a.write(a.handleCoreUpdate))
	mux.HandleFunc("POST /api/cores/{name}/rollback", a.write(a.handleCoreRollback))
	// 下载镜像：候选列表 + 测速（装/更新内核时选，默认官方地址）
	mux.HandleFunc("GET /api/mirrors", a.write(a.handleMirrors))
	mux.HandleFunc("POST /api/mirrors/test", a.write(a.handleMirrorTest))
	mux.HandleFunc("GET /api/panel/backups", a.write(a.handlePanelBackups))
	// 备份容量治理：盘点只读，预览/删除按 write 档（见 backups.go）。
	// 四个 .bak 目录 + 两处数据归档统一成一个视图，删除只认重新扫出的白名单。
	mux.HandleFunc("GET /api/backups/inventory", a.auth(a.handleBackupInventory))
	mux.HandleFunc("POST /api/backups/create", a.write(a.handleBackupCreate))
	mux.HandleFunc("POST /api/backups/prune", a.write(a.handleBackupPrune))
	// 主机网络优化体检（BBR）：报告只读，管理员可见；应用/撤销见下面 ownerOnly。
	mux.HandleFunc("GET /api/host-opt", a.write(a.handleHostOpt))
	// 05 主机状态的实时快照：纯只读、无副作用，管理员与只读账号都可看。
	mux.HandleFunc("GET /api/host/stats", a.write(a.handleHostStats))
	// 面板自身 HTTPS：没有域名时用自签证书（见 paneltls.go 的诚实边界）
	mux.HandleFunc("GET /api/panel/tls", a.write(a.handlePanelTLS))
	mux.HandleFunc("GET /api/panel/tls/cert", a.write(a.handlePanelCertDownload))
	mux.HandleFunc("POST /api/certs/issue", a.write(a.handleCertsIssue))
	// 没有域名的用户占多数：自签证书必须能一键生成，否则 QUIC 类协议无从下手
	mux.HandleFunc("POST /api/certs/selfsigned", a.write(a.handleCertsSelfSigned))
	mux.HandleFunc("DELETE /api/certs/selfsigned/{name}", a.write(a.handleSelfSignedDelete))

	// ---- 仅超级管理员：账号管理、销毁审计、整面板回滚 ----
	mux.HandleFunc("GET /api/admins", a.ownerOnly(a.handleAdminsList))
	mux.HandleFunc("POST /api/admins", a.ownerOnly(a.handleAdminCreate))
	mux.HandleFunc("PUT /api/admins/{id}", a.ownerOnly(a.handleAdminUpdate))
	mux.HandleFunc("DELETE /api/admins/{id}", a.ownerOnly(a.handleAdminDelete))
	mux.HandleFunc("DELETE /api/audit", a.ownerOnly(a.handleAuditClear))
	mux.HandleFunc("POST /api/panel/rollback", a.ownerOnly(a.handlePanelRollback))
	// 写 /etc/sysctl.d 属于系统级改动：只有超级管理员、且带回传的确认字面量才会执行
	mux.HandleFunc("POST /api/host-opt/apply", a.ownerOnly(a.handleHostOptApply))
	mux.HandleFunc("POST /api/host-opt/revert", a.ownerOnly(a.handleHostOptRevert))
	// 体检项的单项修复（时钟对时 / fd 上限 / conntrack 上限）同样会改系统状态，
	// 权限与确认字面量要求一致，只有粒度更细。
	mux.HandleFunc("POST /api/host-opt/fix", a.ownerOnly(a.handleHostOptFix))
	mux.HandleFunc("POST /api/host-opt/fix/revert", a.ownerOnly(a.handleHostOptFixRevert))

	// 前端脚本从内嵌副本走（见 webui.AssetFile）：内容与二进制严格对应，
	// 且 CSP 收紧到 script-src 'self' 之后必须能同源加载。
	mux.HandleFunc("GET /assets/app.js", a.handleAsset("app.js"))
	mux.HandleFunc("GET /assets/qr.js", a.handleAsset("qr.js"))
	mux.HandleFunc("GET /assets/boot.js", a.handleAsset("boot.js"))

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		// 只服务页面本身。未知路径必须 404：`/` 是 mux 的兜底，若在这里
		// 返回页面，/assets/写错名字.js 会拿到 200 + text/html，浏览器按
		// text/javascript 解析时静默报语法错，比明确的 404 难查得多。
		if r.URL.Path != "/" && r.URL.Path != "/index.html" {
			http.NotFound(w, r)
			return
		}
		// 禁止中间层/浏览器长期缓存页面：升级面板后旧 UI 常驻缓存会导致
		// "明明升级了，界面还是旧的"。API 走 JSON 不受影响。
		//
		// 页面来源只有一个判定（webui.ServedPage）：二进制内嵌页，或显式
		// 声明 custom 的磁盘页面。旧版是「磁盘优先」，于是「data/web 里躺着
		// 上一版文件」能长期压住新界面；现在这个变量根本不存在——换了二进制
		// 就是换了界面，没有中间状态。
		data, customUI := webui.ServedPage(a.DataDir)
		w.Header().Set("Cache-Control", "no-cache")
		// 页面 URL 永远不变，给一个内容 ETag：浏览器与合规反代据此判断
		// 「这次升级要不要换页面」，而不是靠缓存时间猜。内容变了摘要必变。
		sum := sha256.Sum256(data)
		etag := `"` + hex.EncodeToString(sum[:8]) + `"`
		w.Header().Set("ETag", etag)
		if r.Header.Get("If-None-Match") == etag {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		// 自定义 UI（显式声明 custom 的磁盘页面）可能仍在用内联脚本或内联
		// 事件属性，对这类页面放宽 CSP，否则收紧的那一下会把人家整套界面打死；
		// 内置 UI 不带这些形态，始终走严格策略。
		if customUI || htmlNeedsInlineScript(data) {
			w.Header().Set("Content-Security-Policy", cspPolicyLegacyInline)
		}
		http.ServeContent(w, r, "index.html", time.Time{}, bytes.NewReader(data))
	})
	// 安全响应头包在最外层：连 401/404 这类错误响应也要带上，
	// 否则错误页仍可能被浏览器按 HTML 嗅探执行。请求体上限再往外套一层：
	// 它管的是入站数据，与响应头无关，但要覆盖所有路由（含免认证的登录）。
	return a.bodyLimit(a.securityHeaders(mux))
}

// ---- helpers ----

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]any{"error": msg})
}

func token() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func (a *Server) auth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		t := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if t == "" {
			fail(w, 401, "unauthorized")
			return
		}
		s, ok := a.sessions.Get(t)
		if !ok {
			fail(w, 401, "unauthorized")
			return
		}
		if s.Exp.Before(time.Now()) {
			a.sessions.Delete(t)
			fail(w, 401, "session expired")
			return
		}
		// 每次请求都回库取账号：账号被删、被停用、密码被改都必须立刻生效。
		// 只信内存里的会话副本会让「停用一个管理员」变成空操作——他还坐在
		// 已经登录的浏览器里继续操作。
		u, err := a.Store.GetAdmin(s.UID)
		if err != nil || !u.Enabled || authn.Fingerprint(u.PassHash) != s.FP {
			a.sessions.Delete(t)
			fail(w, 401, "session expired")
			return
		}
		// 记「最后活跃」：列表里能区分「还在用」与「登录后就没动过」
		a.sessions.Touch(t, time.Now())
		next(w, withUser(r, u))
	}
}
