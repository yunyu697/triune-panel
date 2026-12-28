# Triune Panel

[![CI](https://github.com/yunyu697/triune-panel/actions/workflows/ci.yml/badge.svg)](https://github.com/yunyu697/triune-panel/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/yunyu697/triune-panel)](https://github.com/yunyu697/triune-panel/releases)

三内核（**mihomo / sing-box / xray**）统一管理面板 —— Go 单二进制 + 内置 Web UI。
一条命令装完，不需要另配数据库、反向代理或前端构建。

> mihomo 是**兼容内核**：它的协议是 sing-box 的子集，且缺 vless / reality，所以新建入站时
> 默认只提供 sing-box / xray（可在「设置 → 常用」里打开）。已存在的 mihomo 入站照常运行。

> **下载** [Releases](https://github.com/yunyu697/triune-panel/releases) ·
> **离线演示** [`demo.html`](demo.html)（浏览器直接打开，内置模拟数据，所有功能可点） ·
> **更新日志** [CHANGELOG.md](CHANGELOG.md) ·
> **已知限制** [见文末](#已知限制与未验证项)

## 快速开始

**装到服务器**——自动识别架构、下载二进制、配 systemd、放行防火墙、部署每日备份：

```bash
curl -fsSL https://raw.githubusercontent.com/yunyu697/triune-panel/main/deploy/install.sh | sudo bash
```

装完访问 `http://<服务器IP>:10010`。**随机管理密码只在安装结束时打印一次**，请立即保存。
重复执行即原地升级，`/opt/triune-panel/data` 数据原样保留。
（完整选项：指定架构 / 指定版本 / 仅本机监听 / 自定义目录 → [部署到 VPS](#部署到-vps)）

**只想先看看界面**——不用装任何东西，直接打开 [`demo.html`](demo.html)。

**本机编译试用**：

```bash
go build -o triune-panel ./cmd/server            # 需 Go 1.23+；国内加速 export GOPROXY=https://goproxy.cn,direct
./triune-panel -addr :10010 -data ./data         # 默认账号 admin/admin，首次登录强制改密

GOOS=linux GOARCH=amd64 go build -o triune-panel-linux ./cmd/server   # 交叉编译到服务器
```

**上手四步**：

1. **设置** → 填三个内核的二进制路径（没装就点「一键安装」，见下）
2. **入站** → 创建（默认「停用」，确认无误后启用）
3. **用户** → 建号并勾选入站，拿到订阅链接 `/sub/<token>`
4. **应用/修订** → 先「预检」（渲染 + 校验但不生效），再「应用」（校验 → 原子替换 → 重启内核）

内核不用自己装：设置里 **一键安装** 会把 sing-box / xray / mihomo 下载到面板专用目录
`data/bin/<内核>/`，**与系统里现有代理服务的二进制完全隔离**，互不影响。

## 能力一览

| 领域 | 能做什么 |
|---|---|
| **入站** | 三内核随时互切 · 协议按内核联动 · 保存前体检（端口 / 证书 / 协议组合）· 一键自签证书 · 端口自动放行防火墙 · 连通性自检 · 3x-ui / xray JSON 导入 |
| **用户** | 配额/到期自动停用 · 三种订阅格式 · 二维码 · 令牌重置 · 批量导出 |
| **生成** | mihomo / sing-box · sing-box 版本矩阵 · 规则标签 · 本机内核实校 · 设备端[规则体检脚本](#自己验证分流对不对体检脚本) · 类别覆盖提示 |
| **保存** | 命名保存（存参数不只存文件）· 随时下载 · 重新生成先比差异 · [落后提醒](#落后提醒升级后内置规则变了) · 多选批量删除/打包 |
| **排障** | [诊断摘要](#诊断摘要报障时贴这一段)一段文本 · 规则体检 · 入站连通性自检 · 内核日志 |
| **安全** | bcrypt · 2FA · 防爆破 · 三角色 RBAC · 会话管理 · 90 天审计 |
| **观测** | 流量统计与图表 · 实时速率 · Prometheus · 变更通知 · `/healthz` |
| **运维** | 一键装卸 · 短命令 `tp`（状态/启停/升级/入站/用户/审计，[文档](docs/cli.md)） · `doctor` 自检 · 备份加密与异地 · [备份容量治理](#备份容量治理) · [网络体检与参数](#主机优化网络体检与参数) |
| **更新** | 面板与三内核任意版本升降 · 14 个镜像可选可测速 · 失败自动回滚 |
| **界面** | [命令工作台](#命令工作台与主题) · 亮暗 × 8 套成套配色 × 密度 × 圆角 · `Ctrl K` 全局搜索 · 窄屏可用 · 加到主屏（PWA，需 HTTPS） |

## 命令工作台与主题

界面按「要做什么」组织，而不是按对象堆一张长列表：

- **命令条**：每页顶部常驻。`Ctrl K`（macOS `⌘ K`）打开搜索，输入页面名或
  操作名即可直达，支持上下键与回车；旁边三个按钮直接新建入站、生成配置、
  应用配置。找不到某个功能时，先按 `Ctrl K` 搜一下，比翻导航快。
- **三段导航**：**查看**（概览、流量、审计）、**配置**（入站、出站、用户、
  外部节点、配置生成、配置管理）、**维护**（设置、备份管理、主机优化）。
  手机底部固定五个高频入口（概览、入站、应用、设置、更多），其余在「更多」
  抽屉里，仍按三段排列。
- **首页工作台**：「今天要处理」把入站缺失、备份超限、BBR 可优化汇总成可点
  待办；七张卡片可折叠、置顶、排序。拖拽之外每个卡片还有上移下移按钮，
  键盘和触摸都能调整顺序。布局保存在服务端设置 `wb_layout`（后端按卡片
  白名单校验），换设备也一致；只读账号或接口不可用时退回本机缓存。
- **瀑布流**：桌面卡片按内容高度错落排列，但 DOM 顺序始终等于视觉顺序与
  Tab 顺序；手机上退回单列，卡片悬停位移也只在桌面生效，避免触摸时抖动。

主题是四根独立的轴，**明暗与配色互不影响**：

| 轴 | 取值 | 存哪里 |
|---|---|---|
| 明暗 | 亮色、暗色 | 本机 + 首帧恢复 |
| 配色方案 | 蔚蓝、靛夜、森野、玫瑰、暖阳、雾蓝、紫罗兰、海盐（8 套） | 本机 + 首帧恢复 |
| 界面密度 | 紧凑、舒适 | 本机 + 首帧恢复 |
| 圆角风格 | 方直、默认、柔和 | 本机 + 首帧恢复 |

每套配色不是「改几个按钮颜色」：它由 `deploy/build-theme.py` 展开成
**同一组四层令牌**——表面（背景/侧栏/卡片/文字/描边）、品牌（主色/辅色/
按钮专用色）、语义（成功/错误/警告及其底色）、图表与景深（五条图表色、
代码底色、斑马纹、焦点环、三层阴影）。所以换配色时状态灯、图表、代码块、
卡片悬浮层次一起变。生成器还会自动把浅色方案的小字与主按钮白字推到
WCAG AA 4.5:1 以上；`theme_contract_test.go` 逐项检查 14 个组合的令牌齐全
与对比度。系统开启「减少动态效果」时，位移和淡入全部关闭。

## 核心设计：升级 / 变更永不导致配置失效

这是整个面板的第一原则——改配置、升级面板，都不该把正在跑的服务弄挂。

| 防线 | 机制 |
|---|---|
| ① 意图/产物分离 | 数据库只存"用户意图"（入站、用户、透传字段），运行时配置文件是每次从 DB 渲染的**产物**，面板升级不碰产物 |
| ② 应用前强制校验 | 渲染结果先写临时文件，调用内核自带校验（`sing-box check` / `xray run -test` / `mihomo -t`），**失败即终止，运行中配置零改动** |
| ③ 原子替换 | 校验通过后 `os.Rename` 原子替换，不存在半写状态 |
| ④ 自动备份 + 回滚 | 每次替换前自动备份到 `data/revisions/<core>/`，一键回滚 |
| ⑤ 修订审计 | 每次渲染的完整配置作为 `ConfigRevision` 存 DB，任何变更可追溯 |
| ⑥ 迁移只增不删 | schema 版本化、前向兼容；未知字段以 JSON 原样保留，升级不丢数据 |
| ⑦ 保存期拦矛盾输入 | 端口越界、同内核 tag 重名、**同端口同协议族冲突**在保存时就 400。内核的 `check` / `-test` 只校验语法、不 bind socket，这类问题原本要等内核起不来才暴露——而那时配置已被替换，该内核下所有节点一起断。同端口一 TCP 一 UDP（如 vless 443 + hysteria2 443）仍允许共存 |

## 适用边界（先看这几条）

不想让人装完才发现，所以放在前面。完整列表见 [已知限制与未验证项](#已知限制与未验证项)。

- **ACME 真实签发未做端到端验证**：代码路径完整（lego + Let's Encrypt，HTTP-01 与 DNS-01 都有），但开发环境没有公网域名、80 端口和 DNS 服务商账号，**DNS-01 的「写记录 → 签下证书」一次都没跑过**。首次启用 HTTPS 前请按[已知限制与未验证项](#已知限制与未验证项)里「ACME 真实签发未验证」那一条自查。
- **每用户限速做不到**：三个内核都没有这个能力。用量控制请用 `quota_gb`（真会被执行）；要限速只能在内核之外做（`tc` / 上游交换机 / 云厂商带宽上限）。
- **云厂商安全组不归面板管**：面板只能改本机防火墙（firewalld / ufw / iptables），控制台要自己放行；iptables 规则重启不保留。
- **不管建站和反代**：面板只做代理入站与内核，**不会**代管 nginx / Caddy 的站点、上游或缓存——要建站自己装，工具链已经很多了。原因是硬约束：一个系统端口同一时刻只能被一个入站占用，而且**跨内核也抢**，托管反代就得把「内核实际监听端口」和「链接里写的端口」拆开，那是架构级改动，收益对不上成本。所以 `443` 要么给入站，要么给网站，选一个。面板自己可以挂在反代后面（见[挂在反向代理后面](#挂在反向代理后面nginx--caddy--traefik)），但这只是访问面板的方式，不是功能。
- **会话只存在内存**：面板重启后所有设备要重新登录。这是刻意的——换来「旧 token 不可能残留」。
- **订阅与导出依赖 `public_host`**：没填就回退成请求的 Host，所以用内网 IP / localhost 访问面板时，生成的节点地址不可用。
- **样式仍靠 `'unsafe-inline'` 放行**：脚本已经全部外置、`script-src` 收到 `'self'`，但界面有 300 多处 `style="..."`，`style-src` 还留着 `'unsafe-inline'`。样式注入的危害远低于脚本执行。
- **xray ≥ 26.7.11 的 REALITY 不接受 mihomo / 旧客户端**：这是上游的版本策略（mihomo 把客户端版本硬编码成 1.8.2），不是节点配错。面板自检会明确提示；两条出路见[组件更新](#xray--26711-的-reality-不接受老客户端)。
- **下载镜像与主题列表都会过期**：镜像还可能返回被替换过的文件，要求强保证就填 `sha256` 或干脆走官方地址。

## 目录

**上手**

- [部署到 VPS](#部署到-vps) — 一键部署、镜像自动择优、防「装到旧版本」、权限排错、卸载、手动部署、健康检查
- [命令行工具](#命令行工具) — 短命令 `tp`：状态 / 启停 / 升级 / 入站 / 用户 / 审计，完整参考见 [docs/cli.md](docs/cli.md)，含 [备份加密](#备份加密) 与 [异地备份](#异地备份可选)
- [命令工作台与主题](#命令工作台与主题) — 全局搜索、可定制首页、成套配色与明暗独立设置
- [备份容量治理](#备份容量治理) · [主机优化（网络体检与参数）](#主机优化网络体检与参数) — 11 项只读体检（BBR、时钟同步、fd、conntrack、sysctl 覆盖）＋六个可调网络参数（差异预览 / 写后复检 / 整体回滚），默认不改系统
- [忘记密码](#忘记密码) — 离线重置，不用登面板

**网络与访问**

- [ACME 的两种验证方式](#acme-的两种验证方式) — HTTP-01 占 `:80`；DNS-01 不占端口、能签泛域名、CDN 后面也能用；六家服务商，凭据不回显
- [挂在反向代理后面](#挂在反向代理后面nginx--caddy--traefik) — nginx / Caddy / Traefik 下的真实 IP 与防爆破计数
- [安全响应头](#安全响应头) — CSP、HSTS、点击劫持防护，以及 `script-src 'self'` 是怎么收回来的

**日常使用**

- [导入入站配置](#导入配置3x-ui--xray-的入站定义) · [外部节点](#分享链接--外部节点默认不进订阅) · [订阅输出](#订阅输出) · [OpenWrt-momo 配置](#openwrt-momo第四个目标)
- [出站与路由](#出站与路由只读) · [配置生成](#配置生成客户端) · [配置管理](#配置管理保存下载调整参数) · [规则标签](#规则标签快捷套用)
- [界面主题](#界面主题亮暗--色彩方案) · [加到主屏](#加到主屏pwa) · [组件更新与下载镜像](#组件更新与下载镜像)

**协作与可观测**

- [管理员与角色](#管理员与角色) · [登录设备](#登录设备会话管理) · [登出与会话](#登出与会话)
- [审计日志](#审计日志) · [变更通知](#变更通知邮件--webhook) · [监控指标](#监控指标prometheus)

**参考**

- [已知限制与未验证项](#已知限制与未验证项) · [架构](#架构) · [目录约定](#目录约定) · [发布门禁](#发布门禁维护者) · [版本历史](#版本历史)

## 部署到 VPS

### 一键部署（推荐）

在 VPS 上执行一条命令（自动识别架构，下载二进制，配置 systemd 并启动）：

```bash
curl -fsSL https://raw.githubusercontent.com/yunyu697/triune-panel/main/deploy/install.sh | sudo bash
```

GitHub 直连慢时脚本会**自动择优**：脚本内置「GitHub 原始地址 + 多个加速镜像」（ghfast.top / gh-proxy.com / gh-proxy.org / ghproxy.cn / gh-proxy.net / ghproxy.net / gh.ddlc.top / ghproxy.link）统一候选池，运行时对**真实 Release 资产**做 Range 探测（剔除返回 200 + HTML 挑战页的假镜像），自动选择实测最快的源下载，失败自动切换次优，无需手动配置；也可指定镜像跳过探测：`| sudo GH_PROXY=https://ghfast.top bash`。官方地址被边缘节点判 504、镜像又都不可用时，脚本最后还会走一次 GitHub API 的 asset 直连（不套镜像前缀），仍过 sha256 与 `-version` 终检；面板自更新与内核组件更新也有同样的兜底。

指定架构：`| sudo bash -s -- arm64`；指定版本：`| sudo bash -s -- amd64 v0.8.0`。重复执行即**原地升级**（只替换面板二进制，`/opt/triune-panel/data` 数据原样保留；已安装版本更高时**拒绝降级**）。

#### 防「装到旧版本」（镜像缓存问题）

加速镜像/CDN 会缓存 `releases/latest` 这条 302 重定向——仓库发了新 Release 后，缓存期内镜像仍会把请求导向旧 tag，于是「装到的还是旧版本」。脚本用三道闸保证版本正确：

1. **先解析真实 tag 再下载**：通过 GitHub API（退路：latest 302 的 Location）解析出最新 tag，按 `releases/download/<tag>/<file>` 不可变 URL 下载，**不使用 `releases/latest/download`**；
2. **sha256 完整性校验**：从 Release 资产 digest（退路：随 Release 附带的 `sha256sums.txt`）取得期望值，下载后不符即换下一个源——实测有镜像会返回 HTTP 200 但内容是截断文件或 HTML 挑战页，仅凭状态码无法识别；
3. **版本号终检 + 拒绝降级**：安装前运行 `-version`，必须等于目标 tag；且不得低于已安装版本。

安装成功提示会直接显示**已安装版本**与**运行中版本**，两者应当一致。

#### 更新完打开还是旧版本？

先分清是哪种「旧」——**页面上的版本号来自正在运行的进程**（`/api/version` 返回二进制自报的 `Version`），不是磁盘上的文件。所以版本号还是旧的，基本就是**新二进制已经落盘、但跑着的还是老进程**。

**不用管，面板自己会切过去。** 从 1.1.1 起有个守望者盯着自己的二进制：每 3 秒 `stat` 一次，只有 size/mtime 变了才探一次版本（平时不 fork），确认文件稳定地变成另一个版本后，几秒内自己 `exec` 过去，监听与数据无缝衔接。所以「一键脚本 `cp` / 手工 `mv` / `docker cp` / systemd 只换了文件没重启」这些情况都不再需要你手动重启。换进程会清空内存里的登录会话，所以这条路径会回到登录页——那是重启的信号，不是出错。

**但「设置里点更新」不一样：不用重新登录。** 你主动点「下载并更新重启」时，面板会在重启前签一张一次性凭证，起来后自己换回会话，刷新后还停在原来那一页。点下去那一刻整个页面会被一层等待层盖住（不可关闭），挡住那几秒里的误操作；它不是数秒数，而是轮询免认证的 `/api/public/info`，新进程的版本号真出现才算完。换不到会话会说清是哪种原因；90 秒还没回来会区分「二进制换了但重启失败」和「只是还没回来」，两种都给 `tp update --rollback`。

不想让它自己动（容器编排、supervisor 下由外部决定重启时机）：设置 → 运维 →「二进制换了新版本时自动切换」取消勾选，或 `PUT /api/settings {"auto_switch_panel":"0"}`。关掉后 `/api/version` 的 `auto_switch` 为 `"0"`。

**它也会说清楚。** 设置 → 运维 →「面板自更新」里，磁盘二进制与运行进程对不上就亮一条黄框：*「磁盘上的二进制已经是 v1.1.1，但进程仍在运行 v1.1.0」*。开着自动切换时它写「面板正在自动切换…」并每 2 秒查一次（用免认证的 `/api/public/info`，因为换进程会让鉴权接口恰好 401），版本一变就刷新页面；只有关掉开关、或 30 秒还没切成功，才把 `systemctl restart` 亮出来。`/api/version` 同时返回 `binary_version`（磁盘）、`restart_failed`（上次重启失败的说明）、`auto_switch`（开关），脚本里可以直接比。

手动确认：

```bash
# 磁盘上那个文件是什么版本
sudo /opt/triune-panel/triune-panel version

# 进程自报版本（= 页面上显示的那个）
curl -s --noproxy '*' http://127.0.0.1:10010/api/public/info

# 进程跑的是哪个文件：带 " (deleted)" = 文件已被替换，但进程没重启
sudo readlink /proc/$(systemctl show -p MainPID --value triune-panel)/exe
```

| 磁盘 | 进程 | 原因 | 处理 |
|---|---|---|---|
| 新 | 旧 | 进程还没切过去 | 等几秒；仍不动就看黄框里的说明（多半是 exec 被禁，见下） |
| 旧 | 旧 | 压根没装上新 | 看下面两条 |
| 新 | 新 | 只是浏览器/反代缓存 | `Ctrl+Shift+R`；仍不行删 `data/web/index.html` 再重启 |

自更新（面板里点「下载并更新重启」）报错时，这两类原因最常见：

- **`替换失败: … cross-device link`**：数据目录与安装目录不在同一个文件系统（容器把 data 挂成卷、`/var` 是独立分区、data 在 tmpfs）。新二进制会先落到安装目录再原子 rename，所以 1.0.9 之后这个错误不该再出现；更早的版本请用一键脚本升级。
- **`二进制已换成 vX，但重启失败`**：安装目录所在分区 `noexec`，或容器 / systemd 的安全策略禁掉了 `execve`（seccomp、`SystemCallFilter`）。这两种环境下**任何**自重启手段都不可用，`systemctl restart` 即可（systemd 用的是新文件）。守望者同样切不过去，试满 2 次就停手并留说明——不会变成重启风暴。

脚本现在会在装完后回读 `/api/public/info` 核对，对不上**直接报错并给出上面这几条诊断**，不再打印「安装并启动成功」。它同时堵掉了两个容易静默发生的坑：

- **离线模式不再由「当前目录里有同名文件」触发**。`curl … | bash` 时脚本目录会解析成**执行命令时的当前目录**，以前只要那个目录里躺着一个旧的 `triune-panel-linux-amd64`，就会静默装回旧版本（离线模式不联网核对最新 tag，版本比对被跳过）。现在管道执行一律走在线；要离线必须显式 `TRIUNE_OFFLINE=1`，或把二进制和 `install.sh` 放同一目录后直接 `bash install.sh`。
- **替换二进制前确认旧进程真的退出了**，装完用 `systemctl restart` 而不是 `enable --now`——后者对已经在运行的单元是空操作，这正是「二进制换了、进程没换」的来源。
- **停旧进程的依据是「谁在监听端口」，不是「有没有 systemd 单元」**。以前只要单元不存在（手动 `nohup`、docker、openrc、单元名被改过、装了 systemd 但没以它启动），脚本一个进程都不停，紧接着的端口检查必然失败——面板自己占着端口，用户看到的是「端口仍被占用，新版本不会生效」，而脚本从没说过该杀谁。现在先 `systemctl stop` 并**轮询到端口真正释放**（进程收尾期间套接字还在，单次采样必然误判）；仍有占用就按 PID 判断是不是面板自己，是就结束它（无 systemd 时按原参数自动拉起；脚本自己就在容器里则只换文件、提示 `docker restart`），不是才带着可执行文件路径与命令行**中止**，绝不替用户杀无关进程。枚举不到占用者时（非 root、或系统没装 `ss`/`lsof`）会再做一次**不需要权限**的 TCP 探测：端口有人在应答就中止并说明「看不到是哪个进程」，不会误以为端口是空的、把二进制换给一个跑着的旧进程。
- **不跨容器边界动手**：占用端口的进程跑在容器里、而脚本在宿主机上时，脚本**不会**去杀它——那等于停掉整个容器，配了 `restart` 策略的还会被立刻拉起来（端口重新被占），而宿主机上既改不了容器内的二进制，也不该替容器做主。此时会打印可执行路径、命令行、所属单元，并指出做法：容器内升级后重建容器（`docker compose pull && docker compose up -d`），或 `docker exec` 进容器再跑脚本。判据是 `/proc/<pid>/cgroup` 里的 `docker` / `kubepods` / `containerd` / `libpod` / `lxc`；`lxc`、`systemd-nspawn` 这类「整机容器」只认作**占用者**在容器里，脚本自己跑在里面时照常「杀 + 拉起」（那种环境里结束面板不会带走整机）。

安装完成后：

- 访问 `http://<服务器IP>:10010`。**全新安装会自动生成随机管理密码并在安装完成时打印一次**（不再使用默认 admin/admin），请立即保存；首次用默认密码登录时会强制要求修改
- 端口：面板默认监听 **10010**（安装时可用 `TRIUNE_PANEL_PORT=端口` 覆盖）；
  安装脚本会自动检测并放行本机防火墙（ufw / firewalld / iptables），
  **云服务器还需在厂商控制台安全组放行同一端口**（机器内无法代改）
- 仅本机监听：`TRIUNE_LISTEN=local` 安装后面板只绑定 `127.0.0.1`，不暴露公网，
  本机 `ssh -L 10010:127.0.0.1:10010 user@server` 后访问 `http://127.0.0.1:10010`
- 自动备份：安装时自动部署 systemd timer，**每日 03:30 打包数据目录到
  `backups/`（保留最近 7 份）**；手动备份 `sudo bash /opt/triune-panel/backup.sh`
- 公网 IP：安装完成时自动探测显示（全部 `--noproxy` 直连探测，绝不会被
  系统代理污染显示成代理 IP）；探测失败时会给出自查指引
- 日志：`journalctl -u triune-panel -f`
- 下一步：**设置 → 组件更新与版本管理 → 一键安装内核**（sing-box / xray / mihomo 自动下载到面板专用目录，不碰系统现有二进制）；
  有域名时建议 **设置 → ACME 证书 → 一键启用 HTTPS**（首次签发前先看[已知限制与未验证项](#已知限制与未验证项)里「ACME 真实签发未验证」那一条）

> 注意：在线安装依赖匿名访问 GitHub，要求仓库为 **Public**；私有仓库所有源（含镜像）都会返回 404，请将仓库设为 Public，或改用「手动部署」离线安装。

#### 权限说明（避免 `Permission denied`）

安装需要写入 `/opt/triune-panel` 与 `/etc/systemd/system`，这两个位置需要 root。脚本已做健壮化处理，**忘记加 `sudo` 也能装**——特权步骤会逐条交给 `sudo` 执行：

```bash
# 忘记 sudo 也没问题：脚本内部会对写目录/写 systemd/启服务这些动作自动提权
curl -fsSL https://raw.githubusercontent.com/yunyu697/triune-panel/main/deploy/install.sh | bash
```

常见报错与对应处理：

| 现象 | 原因 | 处理 |
|---|---|---|
| `install: cannot create regular file '/opt/triune-panel/triune-panel': Permission denied` | 目录已存在（此前用 root 装过）但当前用户无写权限 | 加 `sudo` 重跑，或让脚本自动提权 |
| 提示当前用户无写权限、且系统无 `sudo` | rootless 容器 | 用 `TRIUNE_INSTALL_DIR` 装到用户目录 |
| 提示二进制无法执行 | 架构不匹配 | 显式指定架构：`... \| bash -s -- amd64` |

安装目录可自定义（无需 root，适合 rootless 环境）：

```bash
curl -fsSL https://raw.githubusercontent.com/yunyu697/triune-panel/main/deploy/install.sh \
  | TRIUNE_INSTALL_DIR=~/triune-panel bash
```

自定义目录时 systemd 单元的 `ExecStart` 会自动跟随实际路径；卸载脚本同样支持 `TRIUNE_INSTALL_DIR`。

### 一键卸载

```bash
# 首选：安装时卸载脚本已落地在服务器本地，直接执行（无需联网，不受仓库可见性影响）
sudo bash /opt/triune-panel/uninstall.sh            # 默认卸载，保留数据目录（可随时重装恢复全部数据）
sudo bash /opt/triune-panel/uninstall.sh --purge    # 连数据一起彻底删除（不可恢复）

# 直通：用安装脚本一行卸载（本地有卸载脚本用本地的，没有则自动在线拉取）
curl -fsSL https://raw.githubusercontent.com/yunyu697/triune-panel/main/deploy/install.sh | sudo bash -s -- --uninstall

# 备用：本地脚本已丢时在线拉取（原始地址+镜像写在同一条命令里，逐个尝试自动择优）
for u in \
  https://raw.githubusercontent.com/yunyu697/triune-panel/main/deploy/uninstall.sh \
  https://ghfast.top/https://raw.githubusercontent.com/yunyu697/triune-panel/main/deploy/uninstall.sh \
  https://gh-proxy.com/https://raw.githubusercontent.com/yunyu697/triune-panel/main/deploy/uninstall.sh \
  https://gh-proxy.org/https://raw.githubusercontent.com/yunyu697/triune-panel/main/deploy/uninstall.sh \
  https://ghproxy.cn/https://raw.githubusercontent.com/yunyu697/triune-panel/main/deploy/uninstall.sh; do
  curl -fsSL "$u" | sudo bash && break
done
```

卸载会自动停止面板及其托管的内核进程、删除 systemd 服务单元与二进制；交互终端下会二次确认是否删除数据，管道执行默认保留。

### 手动部署

```bash
# 1. 下载二进制（或上传本地 deploy/ 目录）
curl -LO https://github.com/yunyu697/triune-panel/releases/latest/download/triune-panel-linux-amd64
chmod +x triune-panel-linux-amd64 && sudo mv triune-panel-linux-amd64 /usr/local/bin/triune-panel

# 2. 运行（也可自行编写 systemd unit，参考 deploy/triune-panel.service）
sudo triune-panel -addr :10010 -data /opt/triune-panel/data
```

### 健康检查

`GET /healthz` 免认证、极轻量（一次 `SELECT 1`），供 systemd、uptime 监控、
负载均衡或云厂商健康探针使用：

```bash
$ curl -s http://127.0.0.1:10010/healthz
{"db":"ok","status":"ok","time":"2026-10-31T21:20:00+08:00","uptime_sec":3600,"version":"v0.8.8"}
```

- **200 + `status:ok`**：进程与数据库都正常。
- **503 + `status:degraded`**：进程活着但数据库打不开（盘满、库被删、权限不对），
  此时面板的每个接口都会报错，探针应当报警而不是显示健康。
- 只暴露「是否可用 / 版本号 / 运行时长」，不含任何配置或用户数据；
  版本号本来就在 `/api/public/info` 公开。

systemd 部署时可在启动后自检一次（可选，`deploy/triune-panel.service` 默认不启用）：

```ini
[Service]
ExecStartPost=/bin/sh -c 'for i in 1 2 3 4 5; do curl -fsS --noproxy "*" http://127.0.0.1:10010/healthz >/dev/null && exit 0; sleep 1; done; exit 1'
```

外部监控（Uptime Kuma / 云监控 / Prometheus blackbox）直接探 `/healthz`，
按 HTTP 状态码判活即可，不用带 token。注意 `--noproxy '*'`：本机配了
`http_proxy` 时 curl 会绕道代理，探活结果会骗人。

## 命令行工具

装完之后有个短命令 `tp`（`/usr/local/bin/tp`，指向面板二进制本身）：

```bash
tp                       # 概览（= tp status），绝不启动任何东西
sudo tp restart          # 重启并等 /healthz 就绪才返回
tp in ls                 # 入站列表
tp user link alice       # 直接给出三种客户端的订阅地址
tp audit --since 7d      # 审计日志
tp update --check        # 只看有没有新版

# 写操作：交给面板执行（自动应用配置）
sudo tp user add alice --quota 50 --expires 2026-12-31 --inbounds 1
sudo tp in off 2
sudo tp apply
```

**完整命令参考见 [docs/cli.md](docs/cli.md)。** 里面逐条写了参数、输出样例、退出码，
以及"面板打不开时先看什么"这类场景。

几个要点：

- **只读命令全部直连 SQLite，不经过 daemon**。面板起不来的时候正是最需要查数据的时候，
  这类命令必须还能用。所以 `tp status` / `tp in ls` / `tp user ls` / `tp audit` / `tp doctor`
  在服务全挂的情况下照跑。
- **`tp` 不带参数只会打印状态**。同一个二进制以 `triune-panel` 名字调用时不带参数才是启动服务
  （systemd 的 `ExecStart` 依赖它），两者靠 `argv[0]` 区分。
- **命令名支持唯一前缀**（`tp au` = `tp audit`），但**有歧义时报错不猜**：`tp st` 同时是
  `status` 和 `start`，猜错的代价是"本想看状态，结果把服务启动了"。
- **`tp update` 失败会自动回滚**，回滚也失败会打印备份文件路径。校验不止 sha256——
  还会跑一遍 `-version` 确认拿到的真是面板二进制且版本对得上。
- **面板启动时会自动恢复内核**。内核是面板的子进程，systemd 默认 `KillMode=control-group`
  会把它们一起杀掉，所以重启面板 / 重启服务器之后，面板启动时会按"有启用且非草稿的入站"
  这个口径把该跑的内核拉起来（用上次渲染好的配置，不重新渲染）。
- **写操作交给 daemon 执行，CLI 不碰运行状态**。`in on/off/rm`、`user add/set/rm/token`、
  `apply`、`rollback` 这些会动内核的命令，经 unix 套接字 `/run/triune-panel/control.sock`
  把请求交给面板，由面板改库、渲染配置、重启内核、写审计——和你在面板上点按钮走的是
  同一段代码。原因很简单：内核是面板的子进程，端口和进程句柄都在 daemon 内存里，
  CLI 直接改库会和 daemon 抢端口。
- **控制套接字有三层门**：目录 `0700` + 文件 `0600`（只有 root 与面板用户进得去）；
  连上之后用 `SO_PEERCRED` 读内核记录的对端 uid，只接受 `root` 和面板自己的 uid
  ——这个 uid 是 `connect()` 时内核记的，对端伪造不了、也换不掉；最后是一张**白名单**，
  只挂 9 个写接口，不挂整套 API（否则 peer 校验出一次岔子，后果就从「改错一个入站」
  变成「整个面板被接管」）。取不到对端凭据的平台一律拒绝，不是「取不到就放行」。
- **审计里认得出是谁**：CLI 发来的写操作记成 `cli@root` / `cli:uid1000`，不借用真实
  账号名——否则事后翻日志分不清「面板上点的」和「服务器上敲的」。

旧的完整命令名一个都没删，`triune-panel status` / `doctor` / `backup` / `restore` /
`reset-password` 全部照旧可用（`install.sh` 内部就在用 `reset-password`）。

- **数据目录自动探测**：`--data` > 环境变量 `TRIUNE_DATA` > `./data` > `/opt/triune-panel/data`，
  所以 `sudo tp status` 在任意目录下都能找到 systemd 安装的实例。
- **`--json`** 便于脚本/监控取值；退出码 `0` 成功、`1` 执行失败、`2` 用法错误
  （`doctor` 有 `fail` 项时返回 1，可直接接告警）。
- **CI**（`.github/workflows/ci.yml`）：每次推送跑 `go vet` + `go test` + 三平台交叉编译
  + 二进制 `-version` 格式校验（install.sh 靠 `awk '{print $2}'` 取版本做终检，
  格式一变安装脚本就会误判"装到旧版本"）+ shellcheck 扫 `deploy/` 脚本。

### 备份与恢复

`backup` 与 `restore` 是一对，建议在动配置前先手动备份一次：

```bash
sudo triune-panel backup                       # → data/backups/triune-data-<时间>.tar.gz
sudo systemctl stop triune-panel               # 恢复前必须停服务
sudo triune-panel restore data/backups/triune-data-20261031-205341.tar.gz
sudo systemctl start triune-panel
```

`restore` 有四道保险：

| 保险 | 说明 |
|---|---|
| 拒绝运行中恢复 | 检测 10010 端口是否仍在监听——daemon 持有旧 db 句柄，替换后它会继续写被移走的旧 inode，造成"数据分裂"；确认无误可 `--force` 跳过 |
| 恢复前自动备份 | 先把当前数据打一份到 `backups/`，恢复错了还能回去（`--no-backup` 可关） |
| schema 版本校验 | 只读解析归档里的 `triune.db`（连同 `-wal`/`-shm`——WAL 模式库停服后最后一个事务常还在 WAL 里，只解主库会误判成空库）；归档比当前二进制**新**就拒绝（旧二进制打开新库会缺列）；更旧则允许，启动时自动迁移 |
| 路径穿越防护 | 归档里的绝对路径与 `..` 条目直接拒绝；`backups/` 不参与替换，历史备份不会被恢复清掉 |

失败会自动回滚到恢复前状态（旧数据先移到 `.pre-restore-<时间>`，成功后才删除）。

### 备份加密

归档里有 `triune.db`——密码哈希、TOTP 密钥、全部用户凭据、订阅令牌都在里面。
一旦落到对象存储、网盘、另一台机器，等于把面板钥匙一起交出去。加密是可选的：

```bash
sudo triune-panel backup --gen-passphrase     # 随机生成口令，只打印一次
sudo triune-panel backup --encrypt            # 手动输入两次（无回显）
```

输出 `triune-data-<时间>.tar.gz.age`，是**标准 age 格式**（scrypt 口令模式），
不依赖本面板也能解：

```bash
age -d triune-data-20261031-220347.tar.gz.age > 还原.tar.gz
tar -xzf 还原.tar.gz -C /tmp/restore
```

`restore` 按文件头魔数（`age-encryption.org/v1`）自动识别，**不看扩展名**——
改名的加密包不会当成明文去解，反过来也一样：

```bash
sudo triune-panel restore triune-data-20261031-220347.tar.gz.age --passphrase-file /etc/triune-panel/backup.pass
```

口令的四种给法（优先级从高到低）：

| 方式 | 场景 |
|---|---|
| `--passphrase-file FILE` | systemd timer / cron 无人值守（文件建议 `chmod 600`） |
| `--passphrase-stdin` | `pass show x \| triune-panel backup --passphrase-stdin` |
| `TRIUNE_BACKUP_PASSPHRASE` | 容器环境变量注入 |
| 交互式无回显 | 手动运维 |

几点硬约定：

- **口令不接受命令行明文参数**（`--passphrase xxx` 会留在 shell 历史与
  `/proc/<pid>/cmdline` 里），只认上面四种。
- 口令至少 12 个字符；太短直接拒绝，且**不会留下半个密文文件**。
- **口令丢失 = 归档永久打不开**。age 没有后门，面板也没有恢复通道，
  请把口令存进密码管理器，别和归档放同一台机器。
- 恢复加密归档时，`restore` 的"恢复前自动备份"会沿用同一口令，
  不会悄悄降级成明文备份。
- 明文与加密归档可以混存，`--keep` 轮转按时间戳排序，一视同仁。

WAL 模式的一个提醒：面板运行中 `triune.db-wal` 里可能还有未合并的事务，
`backup` 会把它们一起打包（恢复时 SQLite 自动重放），但直接拷运行中的库
理论上可能拿到不一致快照。`backup` 检测到未合并 WAL 会打印提示——
要严格一致就先停服再备份。

### 异地备份（可选）

加密解决的是「备份被人看到」，异地解决的是「备份跟着磁盘一起没」。
两者独立，建议都开——备份和数据库躺在同一块盘上，磁盘坏、VPS 被回收、
误删整机，加密再强也救不回来。

走 [rclone](https://rclone.org)，它已经处理好 S3 / R2 / B2 / WebDAV / SFTP /
各类网盘的签名与分片差异，不用为每家对象存储写一套客户端：

```bash
# 一次性：装 rclone 并配好远端（以 root 身份，systemd 也用它）
curl https://rclone.org/install.sh | sudo bash
sudo rclone config

# 之后每次备份加 --upload
sudo triune-panel backup --upload r2:triune-backups
```

远端写法就是 rclone 的 `remote:path`：

| 远端 | 写法 |
|---|---|
| Cloudflare R2 | `r2:triune-backups` |
| Backblaze B2 | `b2:my-bucket/triune` |
| S3 / MinIO / 阿里云 OSS | `s3:my-bucket/backups` |
| 任意 SSH 机器 | `myserver:/srv/backups/triune` |
| WebDAV / 坚果云 | `webdav:triune` |
| Google Drive / OneDrive | `gdrive:triune` |

**上传后会回读校验**：传完再用 `rclone lsjson` 读回远端对象的字节数，
与本地归档比对，不一致直接报错。备份最怕"看起来传上去了"——
网络抖动导致的截断在 rclone 退出码里不一定体现。

远端轮转要显式开：

```bash
sudo triune-panel backup --upload r2:triune-backups --upload-keep 7
```

`--upload-keep` 为 0（默认）时**不动远端任何文件**。设了之后只删
`triune-data-*.tar.gz[.age]` 这类本包命名的归档，远端目录里别的文件一律不碰——
你很可能把备份传进一个共用目录，误删别人的东西是不可接受的。

上传失败时退出码为 1（systemd timer 会报红），但会明确告诉你
**本地归档仍然可用**——不要把"没传上去"当成"已备份"。

每日自动备份开启异地只需一步：在安装目录写一个 `backup.env`

```bash
# /opt/triune-panel/backup.env
TRIUNE_BACKUP_REMOTE=r2:triune-backups
TRIUNE_BACKUP_REMOTE_KEEP=7
```

`backup.sh` 会自动读取（配合 `backup.pass` 就是「加密 + 异地」全套）。

从远端恢复：先拉回来再按普通流程恢复，`restore` 不需要知道远端的存在。

```bash
rclone copy r2:triune-backups/triune-data-20261101-030000.tar.gz.age ./
sudo triune-panel restore ./triune-data-20261101-030000.tar.gz.age --passphrase-file /etc/triune-panel/backup.pass
```

## 备份容量治理

命令行那套 `backup` / `restore` 只管**生成**归档并按份数轮转 `data/backups`。
但面板自己还会留下三类旧版本文件：面板版本 `.bak`（`data/backups/panel/`）、
内核二进制 `.bak`（`data/backups/cores/<内核>/`）、配置修订 `.bak`
（`data/revisions/<内核>/`），它们以前各写各的、从不清理。加上安装脚本的定时
备份落在 `<install>/backups` 而不是 `data/backups`，「硬盘一直涨」时很难看清
到底涨在哪。

「系统 → 备份管理」把五处目录统一成一个视图：总占用、四类小计、磁盘可用、
每份文件的时间与天数。三个可设上限（每类保留份数 / 总占用 MB / 保留天数）
取「或」，任一命中即可清理；**每个分类与分组至少保留最新一份**，不会把回滚
能力清空。策略默认是全 0 + 自动清理关闭——不点就一个文件都不会删。

点「预览将清理的条目」先看到清单与预计释放空间，再点删除会走二次确认。
后端只接受预览时列出的 key，删除前**重新扫描一遍**并按文件名白名单复核：
只认 `triune-data-*.tar.gz[.age]` 和带时间戳的 `.bak`，目录里的其它文件、
子目录、符号链接一律不动，也不拿前端传来的字符串拼文件系统路径。

两点边界要看清：

- 数据归档会把 `cores/` 下的内核二进制一起打包，7 份就是 7 份内核；页面提示里
  会点明这个体积来源。**本版本没有改变打包内容**——去掉内核二进制会让恢复后
  必须重新下载内核，语义变化太大。
- 每日 03:30 的定时备份仍由安装脚本部署的 systemd timer + `backup.sh` 按
  `KEEP=7` 自行轮转，面板里的策略**不修改**那个脚本。面板的自动清理只在面板
  进程运行时生效（启动 10 分钟后首次检查、之后每 6 小时一次）；面板没运行，
  `backup.sh` 仍照旧按 7 份轮转。

盘点对只读账号可见，删除需要管理员；手动与自动清理都会写审计。

## 主机优化（网络体检与参数）

VPS 上常被建议「开 BBR」，但节点不通的原因往往不在 BBR：时钟没同步、文件描述符
被打满、conntrack 满表丢包，都比没开 BBR 更容易让人查半天。这一页把两类事分开：

**只读体检（11 项，检测本身永远不写系统）**

- BBR 相关 7 项：内核 ≥ 4.9、`tcp_bbr` 可用、当前拥塞控制、默认 qdisc、`tc` 实测、
  是否容器 / OpenVZ、是否 root；
- **时钟同步**：`timedatectl` / `chronyc` 查 NTP 是否同步、时区是什么。REALITY 握手
  与证书校验都吃系统时间，漂移的典型症状就是「服务端全绿、客户端连不上」；
- **文件描述符水位**：`/proc/self/limits` 的 soft/hard、`fs.file-max`、`fs.file-nr`
  已分配数。soft 低于 65535 直接判不达标——高并发下会 `too many open files`；
- **conntrack 水位**：`nf_conntrack_max` 与当前计数，超 80% 判不达标；模块未加载时
  记 Warn（没有 NAT 转发时属正常）；
- **sysctl 覆盖检查**：扫描 `/etc/sysctl.conf` 与 `/etc/sysctl.d/*.conf`，找出会在
  面板配置之后覆盖同名键的文件。云厂商镜像常干这事，症状是「面板说应用了、值没变」。

**体检项的一键修复与回退（v1.8.0）**：只报状态、不给做法，等于把排查工作又丢回给用户。
失败项里能由面板安全代劳的会带一个修复按钮，目前三项：

| 修复项 | 触发条件 | 做什么 | 回退 |
|---|---|---|---|
| 时钟同步 | `NTPSynchronized=no` 且对时开关是关的 | `timedatectl set-ntp true` | 把开关拨回原值 |
| 文件描述符上限 | 面板进程 soft < 65535 且 hard 够 | 进程内把 `RLIMIT_NOFILE` soft 提到 65535（面板 fork 的内核进程会继承） | 恢复原 soft |
| conntrack 上限 | 水位超 80% | `nf_conntrack_max` 翻倍（上限 262144），写 `/etc/sysctl.d/98-triune-conntrack.conf` 并立即生效 | 恢复原值 + 删除该文件（原本有则逐字还原） |

约束与应用参数同一套：**超级管理员 + 精确确认串 `APPLY FIX` / `REVERT FIX`**、先记原值
到 `data/hostopt-fixes.json`、写完**回读复检**、不符即恢复原状；记录写不进磁盘时宁可
撤销这次修复，也不留「改过但说不清改了什么」的状态。做不到的项不藏按钮，而是**禁用并
写明原因**（例如「对时开关已开但未完成同步，先查上游 NTP 可达性」「hard 上限不够，
请给 systemd 单元加 `LimitNOFILE`」）。修复成功后该项转绿、行内按钮消失，改动与时间
留在「面板已修复」区，随时可回退——回退入口不挂在体检行上，否则修完就找不到了。

**系统概览**：负载、CPU 核数、内存、数据盘占用、IPv6 状态、默认网卡 MTU，并可
一键把整份报告导出成 JSON（纯前端序列化，不发请求）。

**可调参数（六个键，不多不少）**：拥塞控制、队列规则、TCP 接收/发送缓冲、
`somaxconn`、本地端口范围。应用前先在页面上给出「现值 → 目标值」的差异表，
改动行高亮；**默认绝不修改系统**，只有超级管理员点了「应用网络参数」并回传
精确确认串（`APPLY NET`）才会：

1. 把六个键的当前值、以及 `/etc/sysctl.d/99-triune-bbr.conf` 是否原本存在，
   存进 `data/hostopt-bbr.orig.json`（0600）；
2. 用临时文件 + 原子替换写入配置；
3. `sysctl -p` 生效（5 秒超时）；
4. **回读复检**：逐个读 `/proc/sys` 与目标值比对。内核拒绝某个值（例如 `cake`
   模块没加载）时 `sysctl` 可能只报一行警告，不回读就发现不了「配置写了却没生效」。
   任一键不符即**整体回滚**，错误里写明「期望 vs 实测」。

复检结果还会落成一条常驻体检项「面板写入的参数已生效」：以后被别的配置文件改回去，
这一项会直接转红，不用等下次应用才发现。

「撤销」恢复六个键的原值、删掉面板写入的配置，但**保留** `orig.json` 以便审计；
原本就有同名配置文件时，撤销会还原它的内容而不是删掉用户的文件。容器内、非 root、
非 Linux 或 BBR 模块缺失时按钮直接不可用并写明原因。

## 忘记密码

面板不提供网页端"找回密码"（那等于把账号入口暴露到公网，而且 SMTP 配置本身就在面板里）。
忘记密码时在服务器上直接重置——**需要 SSH 权限，这本来就是面板的最高权限**：

```bash
# 方式一：已安装的面板（systemd）
sudo tp passwd                       # 等价于下面那条，tp 是安装脚本建的软链

# 方式一之完整路径（没装 tp 软链时）
sudo /opt/triune-panel/triune-panel reset-password

# 方式二：不用记路径，走安装脚本直通
curl -fsSL https://raw.githubusercontent.com/yunyu697/triune-panel/main/deploy/install.sh \
  | sudo bash -s -- --reset-password

# 方式三：自定义密码（避免命令行留下历史，走标准输入）
echo 'MyNewPassw0rd' | sudo tp passwd --password-stdin
```

默认行为：

| 行为 | 说明 |
|---|---|
| 生成 16 位随机密码并打印一次 | 字符集去掉 `0O1lI` 等易混淆字符；`--password-stdin` 可自定义 |
| **同时关闭登录二次验证** | 丢手机和忘密码常是同一场事故，否则改完密码仍进不去；要保留加 `--keep-2fa` |
| 只影响**超级管理员**账号 | 改的是 `admin_users` 里那条 `owner`；`--user` 可顺带把 owner 改名 |
| 该账号的会话立即失效 | 密码哈希变化 → 指纹不匹配，旧 token 立刻 401，无需重启；其他管理员不受影响 |
| 密码以 bcrypt 哈希入库 | v0.8.7 起不再明文存储；旧版遗留的明文密码在下次登录时自动升级 |

> 重置命令直接改 SQLite，**面板可以继续运行**（WAL + busy_timeout），不用停服务。

## 面板 HTTPS（没有域名也能加密）

面板可以自己签一张证书直接以 TLS 监听，**不需要域名、不需要公网 80/443、不需要反代**：

**设置 → 安全 → 面板 HTTPS → 勾选「启用 HTTPS」→ 保存 → 重启面板**，
之后用 `https://<服务器IP>:<端口>` 访问。

首次启用时会在 `data/tls/` 下生成 `panel.crt` / `panel.key`（ECDSA P-256，
有效期 825 天，到期前 30 天自动续签）。证书的 SAN 包含本机全部网卡 IP、
`127.0.0.1`、`::1`、`localhost` 与主机名，用 IP 或主机名访问都对得上。

### 它解决什么、不解决什么

| | 自签 HTTPS | 明文 HTTP |
|---|---|---|
| 链路上抓包能拿到密码 / Bearer token | 不能 | 能 |
| 中间人能用另一张自签证书冒充（DNS 劫持等） | **可能** | 本来就没有身份概念 |
| 浏览器是否警告 | **会**（需手动信任） | 不会（但不安全） |

自签只保证「路上没人看得懂」，不保证「对面就是这台机器」。所以界面里把证书的
**SHA-256 指纹**直接摊开——在手机 / 电脑上安装并信任证书之前，先对照这串指纹，
这是自签唯一能落地的人工认证步骤。不做这一步，自签就只是「习惯性点继续」。

### 想彻底没有警告

两条路，都比自签严格：

1. **有域名** → 面板自带 ACME（Let's Encrypt），用域名签发真证书。验证方式两种，见下；
2. **只有 IP** → 买能签 IP 的证书（商业 CA 的 IP 证书，或 Let's Encrypt 2025 年起的
   短周期 IP 证书），把公钥 / 私钥覆盖到 `data/tls/panel.crt` 与 `data/tls/panel.key`。

第 2 种情况面板会识别出「这不是我自己签的」（靠 `data/tls/panel.crt.selfsigned` 标记），
**永不覆盖、永不重签**，升级和重启都原样使用。

## ACME 的两种验证方式

**设置 → ACME 证书 → 验证方式**：

| | HTTP-01（默认） | DNS-01 |
|---|---|---|
| 需要什么 | 域名此刻解析到本机，`:80` 能被面板临时占用 | 一个能改这个区域 DNS 的 API 凭据 |
| 占端口 | 签发期间临时占 `:80` | **不占任何端口** |
| 泛域名 `*.example.com` | ❌ 协议层面不行 | ✅ 只能这样签 |
| 域名挂 CDN（小黄云）后 | ❌ 多半打不通 | ✅ |
| 证书落盘 | `data/certs/<域名>/` | 同左，泛域名是 `data/certs/wildcard.<域名>/` |

- **域名支持写多个**：`example.com, *.example.com`（逗号 / 分号 / 空格分隔，最多 10 个）。
  泛域名场景建议连裸域名一起签——只签 `*.example.com` 的话，用户访问不带前缀的域名会
  报证书错误。
- **服务商**收录 6 家：Cloudflare、阿里云 DNS、DNSPod / 腾讯云、GoDaddy、NameSilo、
  DuckDNS。只为这几家引入 SDK（实测 +2.59 MB，大头是阿里云那套），lego 的近两百个
  provider 不会全量编进来。
- **凭据只接受该服务商前缀的变量名**（如 `CLOUDFLARE_DNS_API_TOKEN`）。界面会写明该填什么、
  去哪申请、给什么权限——**不要给主账号 Key**，云厂商都能建只授 DNS 权限的子账号。
- **凭据不回显**：设置接口只返回 `********`。要改就整段重填，留原样提交等于「没改」。
  这一条是有意的：一个 Cloudflare token 能把整个域名的解析指向别处，再给别处签一张
  证书冒充这个站，它不该出现在浏览器 DOM、截图和录屏里。
- **三种配不拢的组合在保存时就拒**：泛域名 + HTTP-01、选了服务商却没凭据、有凭据却没选
  服务商。签发是异步的，等结果那一端只剩一句英文报错。
- 证书卡片会显示这次用的哪种方式、覆盖了哪些名字，并直接给出 `fullchain.pem` 与
  `privkey.pem` 的**完整路径**——复制进「入站 → TLS」即可，不用自己拼目录。

### 注意事项

- **改完必须重启才生效**，当前页面不会自动切协议；重启后旧页面的请求会 401，重新打开即可。
- 启用后 `curl http://127.0.0.1:<端口>` 会返回 400（Go 的「HTTP 请求打到了 HTTPS 端口」提示），
  自检请用 `curl -k https://127.0.0.1:<端口>/healthz`。
- `tp start` / `tp restart` 的健康检查与一键脚本的版本核对都已兼容两种协议（先 https 后 http），
  开了 HTTPS 不会把「已就绪」误判成「起不来」。
- 证书生成失败时面板**拒绝以明文启动**（`systemd` 起不来 + 日志给出恢复命令），
  不做「静默降级」——那会让人以为在加密、实际在明文传密码。
- 前面已经有 nginx / Caddy 做 TLS 时，不要重复开这个开关。

## 挂在反向代理后面（nginx / Caddy / Traefik）

面板前面套一层反向代理时，TCP 直连对端永远是代理自己（本机 nginx 就是 `127.0.0.1`），
于是「最近登录 IP」和登录防爆破的计数键都会退化成同一个地址 ——
**一个人输错五次密码，所有访客一起被锁 10 分钟**。

在 **设置 → 基础设置 → 可信反向代理网段** 填入代理地址即可（也可直接写设置
`trusted_proxies`）：

| 场景 | 填什么 |
|---|---|
| 代理与面板同机（nginx / Caddy） | `127.0.0.1` |
| 代理在 Docker / 内网另一台机 | 代理所在网段，如 `172.17.0.0/16` 或 `10.0.0.0/8` |
| 多级代理（CDN → nginx → 面板） | 各层代理网段全填，逗号分隔 |

支持 CIDR 与裸 IP（裸 IP 等价于 `/32`），逗号/空格/分号/换行分隔，**任一项写错直接报错**，
不会静默忽略。

取值规则：

- 直连对端**不在**可信网段内 → 一律用直连对端，完全不看转发头。
  所以公网攻击者直接打面板时伪造 `X-Forwarded-For` 无效。
- 直连对端可信 → 把 `X-Forwarded-For` 当作「客户端, 代理1, 代理2…」，
  **从右往左**跳过可信代理，取第一个不可信的地址（右侧由最近一跳代理追加、不可伪造；
  左侧可被客户端随意伪造，所以不能取最左）。没有 XFF 时再看 `X-Real-IP`。

对应的 nginx 配置（关键是 `proxy_set_header`，缺了它们转发头根本不会出现）：

```nginx
location / {
    proxy_pass http://127.0.0.1:10010;
    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

Caddy 默认就会带 `X-Forwarded-For`，同样把 `127.0.0.1` 填进可信网段即可。

## 安全响应头

面板对所有响应统一下发一组浏览器侧防护头（`internal/api/security.go`），
不依赖你在 nginx 上另配：

| 响应头 | 值 | 作用 |
|---|---|---|
| `Content-Security-Policy` | 见下 | 禁止加载外部资源、禁止跨源外发数据、禁止被 iframe 套用 |
| `X-Frame-Options` | `DENY` | 防点击劫持（老浏览器兜底） |
| `X-Content-Type-Options` | `nosniff` | 禁止 MIME 嗅探，避免回显内容被当 HTML 执行 |
| `Referrer-Policy` | `no-referrer` | 不把面板地址通过 Referer 泄漏给外部站点 |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` | 面板不需要任何设备能力 |
| `Cross-Origin-Opener-Policy` | `same-origin` | 跨源打开时不给 `window.opener` |
| `Strict-Transport-Security` | `max-age=15552000` | **仅在确实走 HTTPS 时下发**（见下） |

CSP 的实际内容：

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self';
worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self';
frame-ancestors 'none'
```

`manifest-src` / `worker-src` 本来会分别回落到 `default-src` 与 `script-src`
（都是 `'self'`，PWA 能正常工作），显式写出来是为了将来收紧 `default-src` 时
不会连带把「加到主屏」弄哑——那种故障的表现只是手机上装不了，很难归因。

**`script-src` 是 `'self'`，没有 `'unsafe-inline'`。** 这件事不是一开始就能做到：
早先界面是单个 HTML，脚本内嵌、交互全靠 `onclick="fn(...)"` 这类内联属性，只能靠
`'unsafe-inline'` 放行——而那一项同时放行了**注入的** `<script>`，等于最后一道
执行型防线是空的。后来分两步收回来的：

1. 脚本从 HTML 里搬出去，成为 `internal/webui/qr.js` 与 `app.js`，经
   `/assets/qr.js`、`/assets/app.js` 同源下发（`embed` 进二进制，带 ETag）；
2. 全部内联事件属性换成 **document 级事件委托**：按钮上只留
   `data-act="fn"` / `data-args='[...]'` / `data-enter` / `data-el`，由 `app.js`
   里一个 `click` / `change` / `input` / `keydown` 监听器统一分派。动态参数走
   `escJson()` 生成，属性值里不会因为用户名带引号而炸掉。

现在内置 UI 里既没有内联 `<script>`，也没有内联事件属性——`security_test.go`
的 `TestCSPNoInlineScriptForBuiltinUI` 直接扫 `index.html` 字节来守这条，
谁再塞一个 `onclick` 进去就会红。

**没有用 nonce，也不用**。脚本全部同源外置之后 nonce 没有意义：它唯一的作用是
放行内联 `<script>`，而一旦出现，注入者只要能把 nonce 读出来（同源页面上就有）
就又能执行；同时按 CSP3，`script-src` 里有 nonce 时浏览器会**忽略**同一列表里的
`'unsafe-inline'`，行为变得难以推理。所以用例里有一条反过来断言「不许出现
`nonce-` / `sha256-`」。

`style-src` 仍保留 `'unsafe-inline'`：界面有 300 多处 `style="..."` 和一个内联
`<style>` 块，拆出去的收益远小于风险（样式注入也读不到 token）。

除此之外，仍然保留「把 XSS 变现路径掐死」那几条：`connect-src 'self'` 让注入脚本
连 `fetch`/`XHR`/`WebSocket` 都发不到外部域名（token 偷出去也没地方送），
`form-action 'self'` 堵表单外发，`base-uri 'none'` 防 `<base>` 改写相对 URL，
`frame-ancestors 'none'` 防点击劫持。

**自定义 UI 会自动放宽。** `data/web/index.html` 允许被换成用户自己的构建产物
（这是有意的功能）。服务端下发 HTML 前会扫一遍：只要发现「没有 `src` 的
`<script>`」或内联事件属性，这一份响应就改用带 `'unsafe-inline'` 的旧策略，
否则一收紧就把别人的界面打成白屏。内置 UI 永远走严格版。

**HSTS 的下发条件**：直连看 `r.TLS`；反代后看 `X-Forwarded-Proto`，但**只采信
可信代理发来的值**——否则攻击者随手加一个 `X-Forwarded-Proto: https` 就能让面板
给纯 HTTP 连接下发 HSTS，把用户后续访问顶到 https 而彻底打不开。

刻意**不下发** `Cross-Origin-Resource-Policy`：`/sub/<token>` 会被各种订阅客户端
拉取，其中一些是浏览器里的 Web 面板，CORP 会把它们挡掉，收益小于风险。

## 导入配置（3x-ui / xray 的入站定义）

建入站只有一条路：**入站 → + 新增入站**，在弹窗顶部展开「从 JSON 填入」，粘贴 JSON
（或选文件）后点「解析并填入」，面板把这条入站**逐项回填**到下面每个表单项——
名称、端口、协议、传输、TLS / Reality、路径与 Host、KCP seed……都填好，你核对或改完再保存。

为什么做成「填表」而不是「直接入库」：JSON 是别人家的服务端定义，端口是否和本机冲突、
Reality 私钥有没有带过来、证书路径在本机存不存在，这些只有你看得出来。把值摊在表单里，
每个字段的来源和后果都是可见的；直接写库则会得到一批「看着导入成功、一启用就报错」的入站。

支持三种输入形态：

- **3x-ui / x-ui 的入站导出**：数组，`settings` / `streamSettings` 是**字符串**形式的 JSON；
- **xray 原生配置**：`{"inbounds":[...]}` 对象，字段本身就是 JSON；
- **单个入站对象**（`{"protocol":"vless",...}`）也可以。

JSON 里有多条入站时，弹窗会给出下拉框让你挑一条填入（一次填一条，避免把端口冲突的
一堆入站一股脑塞进表单）。保存出来的入站是 `enabled=false`：不点启用就绝不会进内核配置。

**用户是一起处理的**：JSON 里带 `clients`（`id` / `password` / `accounts`）就原样带出，
连 UUID、密码、配额、到期时间一起填进「用户」预览块；如果 JSON 里**没有用户**，
面板按协议自动生成一个（vless/vmess/tuic 用 UUID，trojan/ss/hysteria2/anytls 用随机密码，
socks/http 开了密码认证才生成 `用户名:密码`，端口转发这类不需要用户的协议则不生成）。
保存时用户和入站**同一个请求**提交——分两步会出现「入站建好了、用户没建上」，
面板上看着和成功一模一样，只是没人能连上。

**直接从表单新增入站也一样**（不用从 JSON 填）：保存时会顺手建一个用户，名字是
**8 位随机字符串**（字母表去掉了 `l` `1` `o` `0`，因为它要被人抄进客户端），
保存成功的提示里会写出这个名字。为什么要建：入站建好、打开开关、应用成功，
界面上一片绿，但没有任何用户的入站导不出链接、订阅是空的——用户完全看不出缺了什么。
名字随机而不是 `<入站名>-user1`：导入的配置里 `u1` / `user1` 满地都是，撞名之后
内核把它们当同一个人（xray 的 email、sing-box 的 name 都要求唯一）。

**想自己控制用户就不传**：接口层面 `clients` 字段**缺省**才自动建，显式传空数组
（`"clients":[]`）表示「这条入站不要用户」，导入时取消勾选「一并创建用户」走的
就是这条。导入带了用户的，一律按导入的信息建，不会被随机值顶掉。

编辑已有入站时不会自动建用户（避免重复），要加人请到「用户」页。

### 字段映射

支持的协议：`vless` / `vmess` / `trojan` / `shadowsocks` / `socks` / `http` /
`dokodemo-door`（sing-box 下自动改叫 `direct`）/ `wireguard`（原始参数透传，仅 xray）。
传输：`tcp` / `ws` / `grpc` / `h2` / `httpupgrade` / `xhttp` / `kcp` / `quic`，
按目标内核的矩阵落地：

| 传输 | xray | sing-box | 说明 |
|---|---|---|---|
| tcp / ws / grpc | ✅ | ✅ | |
| h2 | ➡️ xhttp | ✅（`type: http`） | Xray 26 已移除独立 h2，导入时转成 xhttp `stream-one` 并提示 |
| httpupgrade | ✅ | ✅ | |
| xhttp | ✅ | ❌ 降级 tcp | sing-box 没有 xhttp |
| kcp | ✅ | ❌ 降级 tcp | |
| quic | ➡️ xhttp | ✅（必须配 TLS） | Xray 26 同样移除了裸 QUIC |

映射规则（服务端视角，字段落在面板的 `settings` 里）：

| 3x-ui / xray | 面板 |
|---|---|
| `streamSettings.network` | `tcp` / `ws`（`path`、`host`→`ws_host`）/ `grpc`（`serviceName`）/ `h2`、`httpupgrade`、`xhttp`（`path`+`host`+`xhttp_mode`）/ `kcp`（`kcp_seed`、`kcp_header`）/ `quic`（`quic_security`、`quic_key`） |
| `security: tls` | `server_name`、`alpn`、`certificate_path`、`key_path`；**内联 PEM** 会被写成 `data/certs/imported/…` 下的文件（私钥 0600） |
| `security: reality` | `handshake_server` + `handshake_port`、`server_names`、`private_key`、`short_ids`（**数组，含空串**）、`spider_x`、`max_time_diff`、`pbk`（公钥，仅供分享） |
| `settings.clients` | 面板用户：`email`→名称、`id`/`password`→凭据、`totalGB`（字节）→`quota_gb`、`expiryTime`（毫秒）→到期时间、`enable`→启用 |
| `settings.accounts`（socks/http） | 面板用户，凭据存成 `用户名:密码` |
| `settings.auth` / `udp` | `account_auth`（`noauth`/`password`）、`udp` |
| `dokodemo-door` 的 `address`/`port`/`network`/`followRedirect` | `dd_address`、`dd_port`、`dd_network`、`dd_follow_redirect` |
| `settings.fallbacks` | 原样保留（vless） |
| `sniffing` / `allocate` | 原样透传（仅 xray 目标内核） |
| `flow`（客户端级） | 提到入站级 `flow`（面板按入站渲染；多值不同时取第一个并提示） |

这个流程**只解析入站本身**。整份 xray 配置里的 `dns` 与 `routing` 不会跟着填表走
（单条入站没有全局段，混进来只会让「填表」变成「猜你要哪一半」）；需要搬全局段时
用批量接口 `POST /api/inbounds/import-json`（`dry_run=true` 先预览），它按内核各存一份：

- xray 目标：原样注入，DNS 照搬、路由规则追加在统计 API 规则之后；
- sing-box 目标：转成 `dns` / `route` 结构，只搬能一一对应的部分
  （`geosite:`/`geoip:` 集合需要 rule-set，会逐条提示未导入）；
- 指向代理出站的路由规则一律**不搬**——面板只有 `direct` 与 `block` 出站，
  照搬会把流量绕进不存在的出站，规则会直接失效甚至断网。

Reality 私钥在 3x-ui 的导出里是**有**的（`privateKey`），所以这类导入是完整的；
只有分享链接才没有私钥——这也是链接不再支持「生成入站」的原因。

**仍然不覆盖的**（提示里逐条说明）：`tunnel` 之外的其它 xray 扩展协议、
mihomo 内核的 DNS/路由（结构完全不同，请手工配）、
`tlsSettings` 里的 `ech`/`ocspStapling` 等冷门开关。

### 分享链接 → 外部节点（默认不进订阅）

**外部节点** 页把分享链接、远端订阅聚合成外部节点：粘贴 `vless://` `vmess://`
`trojan://` `ss://` `hysteria2://` `tuic://`（可多条，也支持整段 base64 订阅），
**只存进订阅聚合**，不生成本地配置。

链接是客户端视角的快照：没有 Reality 私钥（只有公钥 `pbk`）、没有证书、没有多用户。
反推出来的服务端必然缺东西，表现为「导入成功、一启用就报错」，所以这条路径已移除。

**外部节点默认不混进订阅**，页面上有一个显式开关。原因是它是**全局**的：打开后
每个用户的订阅里都会带上这些节点，而它们既不受本机配额约束、也不经过本机内核
（是别人的服务器）。自建自用保持关闭即可；只有做「多订阅合并」（把自己的服务器
和外部订阅并成一个订阅发出去）时才需要打开。开关只影响订阅输出，改动立即生效，
不需要「应用配置」——外部节点从来不会被渲染进服务端配置。

## 订阅输出

`GET /sub/<token>`，格式按 `?target=` 参数或 **User-Agent** 自动判断：

| 客户端 | 拿到的东西 |
|---|---|
| Clash Verge / mihomo / FlClash / Stash | Clash/mihomo YAML（含 proxy-groups） |
| sing-box | sing-box outbounds JSON |
| 其它（v2rayN、Shadowrocket、NekoBox、浏览器） | base64 节点列表 |

也可以强制：`?target=clash` / `?target=singbox`，显式参数优先于 UA。

**同一个地址对所有客户端都可用**——面板界面上给的订阅地址不带参数，靠 UA 分流。
只给 base64 列表时，Clash 系客户端会「拉取失败」，而用户看到的现象是「节点不通」。

**REALITY 节点的导出会补齐四件套**：`sni`（取 `server_names` 第一个）、
`sid`（取 `short_ids` 里第一个非空的）、`fp=chrome`（uTLS 指纹，mihomo 的
`client-fingerprint`）、`pbk`（没填公钥时由 `private_key` 现算）。
缺任何一个都握不上手，而且失败现象完全一样（超时 / 连接重置 / `REALITY
authentication failed`），在客户端侧看不出是哪一项。

订阅内容的构成：**只有本机已启用的入站**（按用户绑定的入站逐个生成）。
外部节点仅在「外部节点」页的开关打开时才追加，见上一节。

节点公开地址在 **设置 → 节点公开地址** 配置（如 `vps.example.com`）。它是**默认值**：
每条入站都可以在「节点地址」里单独指定 IP 或域名，留空即跟随它——原因见下一节。

### 节点地址：连 IP 还是连域名

一句话：**域名解析到 CDN 的机器上，REALITY 必须连源站 IP；走 CDN 回源的入站必须连域名。**
一台机器上这两类入站同时存在是常态，所以地址只能按入站定，不能只有一个全局值：

| 入站 | 客户端应该连 | 连错的后果 |
|---|---|---|
| REALITY / 直连 TLS，域名挂在 CDN（小黄云） | 源站 **IP** | 连域名等于连到 CDN，握手进不来；服务端日志安静 |
| ws + tls 走 CDN、或客户端要按域名校验证书 | **域名** | 连 IP 绕过 CDN，证书对不上 |

「新建入站 → 节点地址」三个选项：

- **跟随面板设置**（默认）：用上面那个全局地址。老入站升级后就是这个状态，导出的链接一个字不变。
- **用 IP**：预填本机公网 IP。来源优先级是 **设置 → 服务器公网 IP** > 默认路由探测 >
  本次访问面板用的地址。弹性 IP / NAT 的机器探测到的是内网地址，这时请到设置里手填一次。
- **用域名**：候选来自 **ACME 证书域名 → 节点公开地址 → 打开面板用的域名**（去重、按可信度排），
  也可以直接手填。

粘 `https://node.example.com:443/` 这种网址进来也照收，协议、端口、路径会自动剥掉——客户端连哪个
端口由入站决定。保存时会校验：`0.0.0.0` / `::`（监听写法）、带空格、域名里有非法字符或连字符打头
这类值当场拒绝，并指名错在哪；`0.0.0.0` 存进库不会让内核报错，只会让每一条导出的链接都连不上。

入站列表里，指定过地址的那条会在名字下面多一行 `→ 1.2.3.4`，不用打开表单就能看出它连的是什么。

## 出站与路由（只读）

面板是**服务端**：入站给客户端连，进来的流量只能从本机网卡出去，所以出站是固定的
`direct`（xray 的 `freedom` / sing-box 的 `direct` / mihomo 不写 `proxies` 时的隐式
`DIRECT`），**没有**「选出口」这个语义，界面上也就不提供出站管理。

只有一种情况会出现第二条出站：导入的路由里有 `block` 规则时，面板补一条
`blackhole/tag=block`——否则那条规则会因为找不到出站而让整份配置校验失败。

**出站** 页把当前内核渲染出来的三段摊开给人看（只读，不写盘、不重启）：

| 区块 | 内容 |
|---|---|
| 出站 | 每条出站的 `tag` / 类型 / 来源（内置 or 导入） |
| 路由规则 | 按生效顺序列出，标注来源：面板统计规则在前，导入的追加在后 |
| DNS | 导入的 `dns` 段，没有导入时显示内核默认 |

它的价值在排障：判断「导入的路由规则到底生效了没」「统计规则的顺序对不对」。
页面上不能改任何东西——改配置请走导入或入站表单。

**中转 / 链式代理不支持**：那需要给入站流量指定一个上游出站，三个内核的写法
（xray 的 `outbounds` + 路由 `outboundTag`、sing-box 的 `detour`、mihomo 的
`proxies` + `proxy-groups`）各不相同，而且会和面板的统计规则抢优先级，
不是加个列表就能解决的。

## 配置生成（客户端）

**配置生成** 页把所选入站 × 有效用户展开成节点，按目标（客户端 / 主路由 / 旁路由 /
OpenWrt-momo）生成 mihomo YAML 或 sing-box JSON。

### OpenWrt-momo（第四个目标）

[OpenWrt-momo](https://github.com/nikkinikki-org/OpenWrt-momo)（`momo` + `luci-app-momo`）
是 OpenWrt 上基于 sing-box 的透明代理，要求 OpenWrt ≥ 24.10、内核 ≥ 5.13、firewall4、
sing-box ≥ 1.12。它的 profile 就是一份完整的 `config.json`，但**按固定 tag 找入站**：
momo 启动时用 `jsonfilter` 检查 `dns-in`（type `direct` + `listen_port`）、
`redirect-in` / `tproxy-in`（type + `listen_port`）、`tun-in`（`interface_name`），
少一个就在日志里留一句 `Check failed` 直接退出；`fake-ip-dns-server` 的
`inet6_range` 决定要不要建 IPv6 的 dummy 路由。这些 tag 来自 `/etc/config/momo` 的
`config core` 段，**改过默认值就要同步改配置**。

所以不能把「主路由」目标的配置贴给 momo：那份 `tun-in` 是 `auto_route:true`，会和
momo 自己铺的 `ip rule` / 路由表抢路由，而且没有上面那几个入站。选「OpenWrt-momo」
目标时会：

- 强制切到 sing-box 内核（mihomo 的 YAML momo 不认），版本低于 1.12 自动抬到 1.12；
- 生成 `dns-in:1053` / `redirect-in:7890` / `tproxy-in:7891` / `tun-in`（`auto_route:false`）
  / `mixed-in:7892`，都监听 `::` 以覆盖默认开启的 IPv6 劫持；
- DNS 加 `fake-ip-dns-server`，A/AAAA 走 fakeip、HTTPS RR 拒绝，节点服务器域名与国内域名
  仍走真实 DNS；路由第一条 `sniff`，否则 TUN 里只有 IP 包、域名规则全部失效。

导入方式：LuCI → Momo → 配置 → 新建文件，把生成的 JSON 贴进去并设为当前 profile；
也可以把面板的订阅地址配成订阅源。启动后先看日志里的 `Profile Check`：它会按 UCI 的
`tcp_mode` / `udp_mode`（默认 `redirect` + `tun`）核对对应入站。momo 自己会 mixin
`log` / `dns` 顶层开关 / `experimental.cache_file` / `clash_api`，**不会**替你补 inbounds
或 DNS servers，所以这几块必须由 profile 自带。

> **验证到什么程度**：产物能用官方 `sing-box check`（1.14.4）通过加载校验，字段结构、
> 入站 tag、DNS 规则都合法。但 **momo 自己的 `Profile Check` 与真机启动尚未在 OpenWrt
> 设备上验证**——它还会检查 UCI 里的 tag 与 `tcp_mode` 是否对得上，这是面板看不到的部分。
> 如果你在 OpenWrt 上跑通了（或报错），欢迎反馈，这条会按实测结果更新。
>
> 注意 `check` 只证明「能加载」，不证明「能启动」：部分校验发生在 `start service` 阶段。
> v2.0.9 的产物就曾因 DNS 段写了 `detour: "direct"`（指向一个没有任何选项的 direct 出站），
> 在 sing-box 1.12+ 上启动即 `FATAL ... detour to an empty direct outbound makes no sense`，
> 而同一份文件 `check` 是绿的。v2.1.0 已修，并补了「真内核 run 判活」的测试。

### 两个内核的写法不能混

同一件事两边拼写不同，混用会让内核在启动时直接拒绝配置：

| | mihomo | sing-box |
|---|---|---|
| 自动测速组 | `type: url-test`（连字符） | `type: urltest`（连写） |
| 规则集格式 | `.mrs` | `.srs` |
| 规则集引用 | `RULE-SET,geosite-cn,DIRECT` | `{"rule_set":["geosite-cn"]}` |

两条路径各有模板，拼写由测试钉住（`TestUrlTestSpelling`）。

### 规则集勾选有推荐策略

规则集目录（`/api/export/catalog`）里每条都带一个 `policy`，勾选时按它起手：
**国内站点与私有网络 DIRECT，广告 / 追踪 / 遥测 / IP 归属探测 REJECT，其余 PROXY**。
108 条里 31 条 DIRECT、8 条 REJECT、69 条 PROXY。

这样勾「中国大陆域名」「拼多多」不会再把国内流量塞进代理，勾「广告域名」也真的是
拦截而不是转发。推荐值只放在后端目录一处，是唯一事实源，前端不自己编。

它只是**起手值**：勾上之后下拉框可以改，改过就以你为准。生成时请求里没带 `policy`
（升级后残留的旧页面缓存、直接调 `/api/export/config` 的脚本）也按目录推荐值走，
不会退回一律 PROXY。

> **升级提示**：保存过的配置里记的是当时的策略，**重新生成不会自动套用新的推荐值**。
> 想让老配置用上新策略，回配置生成页把规则集重新勾一遍再保存。

### 规则集的排序语义（容易踩的坑）

同一台设备可以勾选多条规则集，它们的域名必然会有重叠（比如「Microsoft」和「OneDrive」、
「中国大陆域名」和「国内影音」）。**命中顺序不是按你勾选的先后，而是按策略固定排序**：

`REJECT` → `PROXY` → `DIRECT`

也就是说：某个域名同时被一条 REJECT 规则集和一条 PROXY 规则集覆盖时，走 REJECT；
同时被 PROXY 和 DIRECT 覆盖时，**走 PROXY**。这是刻意的（拦截与代理优先于直连，
避免「勾了拦截却被直连规则放过去」），但它意味着：

> 你把 `geosite-microsoft` 设成 DIRECT、`geosite-onedrive` 设成 PROXY 时，
> 重叠部分走的是 **PROXY**。想让某个域名直连，得把所有覆盖它的规则集都改成 DIRECT，
> 或者用自定义规则显式覆盖（自定义规则排在最前，优先级最高）。

生成页的区块顺序与生效顺序一致：**自定义规则在规则集之上**，写一条就能盖掉下面任何勾选。
（中间还夹着内置的系统直连 / 强制代理清单，它们不受界面控制，见下一节。）

### 系统关键服务强制直连（不受策略影响）

有一类域名**走代理就会功能失效**，与你想让哪些流量走代理无关。它们被写成
**无条件 DIRECT**，排在所有规则集之前——即便你把 `geosite-microsoft` / `geosite-onedrive`
设成 PROXY，登录域名也先命中直连。

按类别组织（每一类都有单测守着，见下）：

| 类别 | 代表域名 | 走代理的后果 |
|---|---|---|
| Apple 系统更新 / 恢复 | `mesu` `swscan` `swdist` `swcdn` `swdownload` `oscdn` `gdmf` `gsra` `*.cdn-apple.com` 等（`apple-update` 全量 21 条） | 检查更新转圈、更新下到一半校验失败、软恢复不可用 |
| Apple 证书校验（OCSP） | `ocsp.apple.com` `ocsp2.apple.com` | 装 App / 跑更新时卡在「正在验证」或报「无法验证」——节点一抖，系统就把证书当不可信 |
| Apple 定位 / 区域判定 | `gs-loc.apple.com` `*.ls.apple.com` `*.ls-apple.com` | 「查找我的」定位漂到节点所在国、时区自动设置错乱、App Store 与 Apple ID 的区域判定跟着变 |
| Apple ID 登录 / 激活 | `appleid.apple.com` `idmsa.apple.com` `amp-api.apps.apple.com` | 判异地 → 二次验证 / 锁账号；页面做了证书固定 |
| Apple 推送（APNs） | `*.push.apple.com`（真实主机形如 `7-courier2.push.apple.com:5223`） | 推送是**常连**的长连接，走代理后每次交互都要多绕一个海外 RTT、链路一抖就断线重连；iPhone / iPad 待机耗电明显加快。安卓不走这条通道，所以只有苹果设备有感觉 |
| Microsoft 账号登录 | `login.microsoftonline.com` `login.live.com` `login.windows.net` `*.msftauth.net` `*.msauth.net` `*.msftauthimages.net` | 出口 IP 触发风控 → OneDrive / Office / Teams 登录不上 |
| Windows 更新 / 激活 / 授权 | `*.windowsupdate.com` `*.update.microsoft.com` `activation.sls.microsoft.com` `licensing.mp.microsoft.com` | 更新由 CDN 按地域就近下发，绕道代理即龟速或 `0x8024402c` 一类报错；激活判「异常环境」 |
| 系统连通性检测 | `*.msftconnecttest.com` `*.msftncsi.com` `captive.apple.com` | 系统误判「无网络」→ 反复重连、弹网络异常、Wi-Fi 标记「无法访问 Internet」 |
| 用户指定直连 | `*.mediafire.com` | 见 [MediaFire 全站直连](#mediafire-全站直连) |

> **APNs 是这张表里唯一「不报错、只是变差」的一条。** 更新、登录、OCSP 走错会当场
> 失败，用户看得见；推送走错只是让设备一直醒着耗电，没有报错、没有日志，只有电池
> 曲线。收它是因为推送属于基础通道（不是内容服务），而耗电是用户能直接感知的伤害。
>
> 它有两个边界，写在这里免得被当成 bug 追：
>
> - **只按域名放行。** 设备若直接拿 IP 连（没有 SNI），仍会落进 `MATCH,PROXY`。
>   要彻底覆盖得加 Apple 的 `17.0.0.0/8`，但那会把 iCloud 等海外服务一起拉成直连，
>   所以默认不开——需要的话自己往自定义规则里加。
> - **它靠嗅探补回域名，所以嗅探必须是全端口。** 这个域名被排除在 fake-ip 之外
>   （DNS 给真实 IP），连接进来时目标就是裸 IP，只剩 SNI 能补回域名。而 mihomo 的
>   嗅探有端口门槛：端口不在列表里就直接不嗅。所以生成器把 TLS 嗅探写成
>   `1-65535` 而不是端口清单——端口由对方决定，我们无权假设。生成器里有单测和
>   真内核用例一起钉住这件事（见下）。

除域名外还有两类**拿不到域名**的流量，同样按类兜底：

- **NTP（UDP 123）**：客户端通常直接向 IP 发包，没有 SNI，域名规则永远匹配不到，
  会落进 `MATCH,PROXY`；而代理节点基本不转发 UDP 123 → 系统时间漂移 →
  **TLS 证书校验开始随机失败**（浏览器时不时报证书错误，没人会想到是代理）。
  现在两套渲染器都按端口强制直连。
- **局域网 / 特殊用途网段**：除 RFC1918 外还收了 `100.64.0.0/10`（CGNAT，
  Tailscale / ZeroTier 打洞）、`224.0.0.0/4` 与 `ff00::/8`（组播，mDNS / SSDP /
  投屏 / 打印机 / 智能家居发现）、`255.255.255.255/32`（DHCP 广播）。
  漏掉组播的典型症状就是「设备发现时好时坏」。

> **准入判据（往清单里加东西之前先看这三条）**
>
> 1. 走代理后服务**功能失效或必然失败**，而不是「只是慢一点」；
>    （唯一的例外是 APNs：它不会失败，只是让设备持续耗电——见上表。）
> 2. 失效原因是出口 IP 地域判定、TLS 证书固定、QUIC，或该服务只认本地网络；
> 3. 只收「系统 / 更新 / 激活 / 认证」这类基础服务，**不收内容服务**——
>    App Store 下载、Apple Music、Office 内容、OneDrive 文件同步、Store 应用内容
>    都不属于「走代理必坏」，它们走不走代理是你的选择，强制直连属于越权。
>
> 因此 OneDrive **只强制直连登录/认证**，文件同步按你勾选的规则集走（勾了
> `geosite-onedrive = PROXY` 就是代理，不勾则走兜底）。这是刻意的分寸。

这些域名同时进了 mihomo 的 `fake-ip-filter`、sing-box 的 `dns.rules → local`，
避免 TUN 模式下拿到假 IP，或「DNS 靠代理、流量直连」的死锁——三处都是从**同一份清单派生**的。

> **维护方式（重要）**：`internal/api/genconfig_invariants_test.go` 里有一组**按类别**写的
> 不变量测试，不针对具体域名：
>
> - 清单里每条规则必须能被两套渲染器都表达（只允许 `DOMAIN` / `DOMAIN-SUFFIX`，
>   其它类型会在 sing-box 侧静默失效）；
> - 每条直连规则必须同时出现在 mihomo 路由、mihomo `fake-ip-filter`、sing-box 路由与 DNS；
> - 直连与代理清单不得有域名或后缀交集；
> - `privateCIDRs` 必须覆盖 RFC1918 + CGNAT + 组播；`systemProxyCIDRs` 单条不得宽于 `/20`；
> - 每个关键类别至少在 `systemClasses` 里登记一条，且登记的**探针域名必须真的能命中对应清单**
>   （整类被删、或改了规则忘了改探针，都会立刻红）。
>
> 所以给清单加域名时，**只需在该类的 `Rules` 里加一行**——位置、DNS、fake-ip、momo 继承、
> 体检探针的归属都由生成器统一处理，漏改任何一处测试都会拦住。规则清单本身就是从
> `systemClasses` 派生出来的（`systemDirectRules` / `systemProxyDomains` 没有独立定义），
> 所以「加了规则忘了归类」在结构上不可能发生；方向也由类的 `expect` 决定，写反了测试会红。
> 这套机制就是为避免「发现一个补一个」。
>
> **一条通用约束：这些规则全靠「SNI 补回域名」生效。** 直连清单里的域名会被排除出
> fake-ip，DNS 因此返回真实 IP，连接进到内核时只剩一个裸 IP。所以生成器把 TLS 嗅探
> 端口写成 `1-65535`，而不是 443 / 8443 这样的清单——端口由对方决定，枚举必然漏，
> 而漏了不报错：配置合法、内核正常，只是这条规则悄悄失效。APNs 的 5223 就是这么被
> 漏掉过一次。明文 HTTP 与 QUIC 仍按端口收窄（QUIC 的 UDP 嗅探要跨包缓存，全端口
> 会把游戏和语音一起卷进来），取舍与剩余边界见 [已知限制](docs/known-limits.md) KL-12。

> **`systemClasses` 是「类」的唯一来源**（`internal/api/systemrules.go`）：这一类的规则行、
> 代表探针、能覆盖它的规则集、失效后的用户可见症状，都写在这一张表里。四处从它派生——
> 生成器用的直连 / 代理清单、设备上跑的体检脚本、生成页的「关键服务保障」提示、
> 以及上面的类别不变量测试。新增一类只改这一处，四处同时跟上。
>
> 之所以把**规则本身**也收进类里：以前清单是一份平铺的数组、类别是另一份表，两边靠
> 「记得一起改」维持一致。加一条域名忘了归类，规则照样生效，只是体检与覆盖提示悄悄
> 漏掉这一类——不报错、不显眼，正是这个仓库最怕的形状。

### 广告拦截不会顺手拦死 App

「广告域名（通用全量）」`geosite-category-ads-all` 是上游的大杂烩分类：除了真广告，
它还收了国内 App 的**日志上报**域名。这些埋点被 `REJECT`（直接 RST）之后，不少 App
的埋点 SDK 会在冷启动阶段同步等首屏事件落盘，失败就退避重试——**首屏一直转圈**，
而 API、图片、SSO 全都正常，顺着分流查永远查不出问题。

现在生成器会把这几条**插在所有规则集之前**强制直连：

| 规则 | 覆盖谁 | 为什么 |
|---|---|---|
| `DOMAIN-KEYWORD,applog` | `log5-applog.fqnovel.com`、`rtlog3-applog.fqnovel.com` 等 | 字节系应用日志。注意 `log5-applog` 是**一个 DNS 标签**，连字符不是点，所以 `DOMAIN-SUFFIX,applog.fqnovel.com` 永远匹配不到它——只能按关键字 |
| `DOMAIN-SUFFIX,zijieapi.com` | `log.zijieapi.com` 等同域上报接口 | 字节自有 API 域，不含第三方广告联盟 |

三条约束写在代码里（`blockExemptRules` 与 `blockExemptDecision` 的注释）：

- **只在「会连带拦掉应用日志」的集合被设为 `REJECT` 时插入**。没开拦截就没有误杀可言，
  多插规则只会让漂移对比失去意义。哪些集合算「会连带拦」，登记在规则集目录的
  `AppLog` 字段里，不在这里列举集合 ID——「广告域名（精简）」上游同样带着
  `log.zijieapi.com`，按 ID 列举时它被漏在外面，选了它照样 RST。
- **插在自定义规则之后、所有规则集之前**。放规则集之后等于没插：`REJECT` 先命中就断了。
- **你显式勾了「遥测 / 数据上报」并设为 `REJECT` 时一条都不插**。「隐私优先」「纯净拦截」
  预设就是这种意图，那边放行埋点等于替你做决定——此时连埋点一起拦是你的选择，我不越权。
  **但会明确告诉你后果**：那种配置下 App 首屏真的会卡，提示里写清「这是你勾的、想恢复怎么改」。
  不插豁免是对的，静默不说是错的——不然你只会看到 App 卡住，然后去怀疑节点。

生成页会常驻显示这条说明，不弹三秒就消失。遇到**别的** App 也卡首屏、而网络看起来全通，
通常是同一个原因：把它上报用的日志域名加进自定义规则，用 `DOMAIN-KEYWORD` 匹配
（用 `DOMAIN-SUFFIX` 匹配带连字符的主机名会落空）。

### 自己验证分流对不对（体检脚本）

「用本机内核校验」跑的是内核 `-t`：它只证明配置**能被加载**，不回答「苹果更新到底走没走直连」。
要回答后者，得在**跑这份配置的那台设备上**看 DNS 结果：

配置生成页（或设置 → 排障卡片）点「下载体检脚本」，把 `tp-check.sh` 传到设备上执行：

```sh
sh tp-check.sh              # 用 /etc/resolv.conf 里的 DNS
sh tp-check.sh 10.1.1.1     # 指定旁路由地址（更准）
```

判定依据是 fake-ip：返回 `198.18.x.x` / `198.19.x.x` 说明流量进了代理（面板生成的配置用
`198.18.0.1/16`，momo 目标用 `198.18.0.0/15`），返回真实 IP 说明命中了强制直连——
强制直连的域名必须被排除在 fake-ip 之外，否则既拿不到真实地址也连不上。

这套判定背后的完整方法——六层顺序为什么这样排、域名归属怎么取证、故障怎么从症状倒查到规则、新增一条规则前该问什么——写在 [docs/split-routing-playbook.md](docs/split-routing-playbook.md)，可直接拿去给别的分流项目当参考。

输出按类别给结论，异常项附带「会坏在哪」，有异常时退出码为 1。OpenWrt 上缺 `dig` 会提示
`opkg install bind-dig`；有 `nslookup` / `wget` 也能跑，两个都没有就明说测不了，不给假结论。

> 刚换完配置如果某项仍不通过，先清一次 DNS 缓存再跑：设备会把旧结果缓存到 TTL 结束
> （macOS 约 59 分钟），看起来像「改了没生效」。

### 诊断摘要（报障时贴这一段）

设置页 → 「排障：诊断摘要与规则体检」→ **复制诊断摘要**。输出是一段纯文本，
内容包括：面板版本与平台、数据库 schema 版本、数据目录、各内核的路径 / 版本 / 运行状态、
**内核配置文件的字节数与内容 sha 前 8 位**、内置规则条数、保存的配置份数与其中落后的数量。

带 sha 是有意的：你说「改了配置但没生效」时，拿这个值和本地那份一比，立刻能分清是
没落盘、没重载，还是看错了文件。明文 HTTP 下面板拿不到剪贴板权限，文本会直接展开在
页面上，手动复制即可（`GET /api/diagnose/summary`）。

用户自定义规则仍排在这些直连规则之前，保留显式覆盖的能力。

> xray 内核的客户端配置不经过本生成器（走分享链接 / 订阅），不受此影响。

### 境外关键服务强制代理（GitHub 等，不受策略影响）

与上一节正好相反：有一类境外服务**走直连必然不稳**，同样与你的策略选择无关。

- **GitHub**：`github.com`（含 gist / api / codeload / `ssh.github.com`）、
  `githubusercontent.com`（`raw.` / `objects.` / `avatars.` / `camo.` / `user-images.`）、
  `githubassets.com`（页面 CSS/JS）、`github.io`、`github.dev`、`ghcr.io`、`githubapp.com`。
- **IP 段**：取自官方 <https://api.github.com/meta> 的 `git` 列表，只保留 GitHub 自有或
  独占的段（`192.30.252.0/22`、`185.199.108.0/22`、`140.82.112.0/20`、`143.55.64.0/20`），
  外加三个实测命中的端点段（`20.6.7.16/28`、`20.205.243.160/28`、`57.155.223.240/28`）。
  不取大块 Azure 段——那会误伤同机房里的其它服务。

实测依据（广州联通，2026-11-17）：直连 `https://github.com` 握手阶段 5 秒无任何响应，
而同一时刻 `raw.githubusercontent.com` 可达；`github.com` 已解析到 `20.6.7.17`，不在
上面那四个传统段里。可达性按端点、按时间抖动，靠兜底规则碰运气不行。

**域名部分排在所有规则集之前**，所以即使你把 `geosite-github` 改成 DIRECT，连接也不会被
留在大陆网络上。**IP 段排在规则集之后、私有网段之前**：有域名的连接早已按域名命中，这里
只接没有 SNI 的裸 TCP——主要是 `git@github.com` 的 SSH。

> **`git push` 还是连不上？** 多半是 SSH 走 22 端口被干扰。改用 HTTPS 远端，或把 SSH 指到
> 443 端口：`~/.ssh/config` 里写 `Host github.com` / `HostName ssh.github.com` /
> `Port 443` / `User git`。这两条路都在上面的规则覆盖范围内。

### MediaFire 全站直连

`DOMAIN-SUFFIX,mediafire.com,DIRECT` 一条后缀规则覆盖站点与所有下载节点
（`download####.mediafire.com`），排在规则集之前，所以勾了「海外 CDN = PROXY」也照样直连。
DNS 侧自动跟随（`fake-ip-filter` 与 `dns.rules → local` 同源派生），不会出现「DNS 走代理、
流量直连」的 IP 不匹配。

**为什么不加 IP 规则**：实测 `download.mediafire.com` 解析到 `104.18.213.225` /
`104.18.214.225`，这是 **Cloudflare 的共享段**，同一批 IP 上还托管着成千上万个其它站点。
按 IP 放行等于把所有那些站点（包括本来需要代理的）一起拉成直连。客户端总是按域名连接，
域名后缀规则已经覆盖全部访问路径，效果与「所有 MediaFire 都直连」等价。

### TUN 的 MTU（大传输卡顿的头号原因）

mihomo / sing-box 的 TUN 默认 MTU 是 **9000**，而真实链路是 1500。内核按 9000 算出的 MSS
远超路径 MTU，大包被丢弃、又收不到 ICMP「需要分片」通知（PMTU 黑洞）。症状非常特征化：
**网页能开、`git push` / `git clone` / 大文件下载转圈后超时**。

生成的配置里现在显式写死：客户端目标 `mtu: 1500`，openwrt-momo 目标 `mtu: 1420`
（路由器上 PPPoE 的 1492 更常见，留出封装余量）。如果你的线路是 PPPoE 且仍偶发大包卡顿，
把客户端目标的 `mtu` 再降到 `1420` 即可。

### 规则集下载源（国内网络的关键一环）

规则集是**客户端**去下载的，不是面板替它下。而 `raw.githubusercontent.com` 在很多
网络下不可达——此时内核日志只会说一句 `initial rule provider geosite-cn error`，
用户看到的现象却是「节点连上了但不能上网」，很难想到问题在规则集。

配置生成页的 **下载源** 下拉就是为此准备的，默认仍是官方直连（老配置行为不变）：

| 源 | 做法 | 实测（2026-11） |
|---|---|---|
| 官方 | 原样 | 200，内容正确 |
| gh-proxy.com | 前缀拼接 | 200，与官方**字节一致** |
| gh-proxy.org | 前缀拼接 | 同上 |
| ghproxy.net | 前缀拼接 | 同上 |
| jsDelivr | `raw.githubusercontent.com/{o}/{r}/{b}/{p}` → `cdn.jsdelivr.net/gh/{o}/{r}@{b}/{p}` | 200，可拉；`@branch` 形式最多缓存 12 小时，规则集更新会滞后一版（不影响使用，规则集本来就按天更新） |
| 自定义前缀 | 自己填 `https://…`，拼在原地址前 | 建议先点「测试」 |

**这几个源是筛过的，不是随手列的一堆。** 同期实测被排除的：`ghfast.top` 对 raw 文件
回 403；`ghproxy.cn` / `gh-proxy.net` / `ghproxy.link` 回 **200 但内容是 HTML 挑战页**；
`gh.ddlc.top` 回 429。后一类最坑——状态码漂亮，浏览器点开也「正常」，内核拿到只会
报格式错误。所以镜像旁边有个 **测试** 按钮：它真的去拉一次规则集，读前 64 KiB 判断
首字节是不是 `<`，把「200 + 网页」这种情况直接指出来。

自定义前缀只接受 `https://`（明文 http 等于让别人改你的分流结果），且**拒绝指向内网**
——否则这个「帮我去拉一下」的按钮就成了内网探针，跳转链也逐跳校验。

**规则集一律直连下载。** 生成的 `rule-providers` 都带 `proxy: DIRECT`，sing-box 侧对应的
`download_detour: "direct"` 一直都在。不写这一项时 mihomo 会按 rules 匹配出站，而最后
一条规则是 `MATCH,PROXY`——于是「下载规则集」要经过节点，首启时节点还没就绪就先失败
一轮。选镜像的动机本来就是「不依赖节点也能拿到规则集」，走节点会把这个前提抵消掉。

### sing-box 要选版本

sing-box 对未知字段是**严格校验**的：多一个字段就是 `FATAL` 起不来，少一个字段
则行为不对（比如 DNS 不回落到代理侧）。所以生成前必须知道目标版本。

实测（真实二进制跑 `sing-box check -c`，2026-11）：

| 版本 | 当前模板 | 说明 |
|---|---|---|
| 1.10.7 | ✗ | `route.rules[0].action: unknown field "action"` |
| 1.11.15 | ✗ | `dns.servers[0].server: unknown field "server"` |
| 1.12.25 | ✓ | |
| 1.13.21 | ✓ | |
| 1.14.4 | ✓ | |
| 1.15.0-alpha.13 | ✓ | `tun.stack` 已废弃，生成时不写 |

结论：**断点只有 1.11 → 1.12 一处**，1.12 / 1.13 / 1.14 的配置逐字节等价。
不要按「每个版本都不一样」去理解——那会写出没人维护得动的分支。

实际差异只有三处：

| | 1.11 | 1.12+ |
|---|---|---|
| DNS 服务器 | `{"tag":"remote","address":"https://8.8.8.8/dns-query"}` | `{"type":"https","tag":"remote","server":"8.8.8.8"}` |
| 域名解析器 | 无，走内核默认 | `route.default_domain_resolver: {"server":"local"}` |
| `tun.stack` | 写 `mixed` | 写到 1.14；1.15 起不写（1.17 移除） |

代码里不按版本号铺 `if-else`，而是把「这份配置用到哪些能力」抽成门限
（`internal/api/sbversion.go` 的 `capsFor`）：将来出现新断点只加一行，生成器不动。

1.10 及以前直接拒绝——没有路由 action，要退回 `block` / `dns` 出站加
`inet4_address`，那是另一套模板，收益不足。1.16 尚未发布，按 1.15 的规则生成，
界面会明说这一点。

### 用本机内核校验

生成结果下方有 **用本机内核校验**：`POST /api/export/verify` 用设置里配置的内核
二进制跑一次官方命令（`sing-box check -c` / `mihomo -t -f` / `xray -test -config`），
把「应该没问题」变成「校验通过」。

三条边界写在返回里，不装作比实际更强：

- 用的是**本机装的那个版本**，未必等于你为客户端选的版本（返回带实际版本号）；
- 只做语法与初始化校验，**不联网**；
- 通过只说明「内核愿意加载它」，不说明节点连得上。

没配内核时如实返回 `skipped: true` 加原因，不假装通过。

## 配置管理（保存、下载、调整参数）

生成一次配置往往要用好几次：手机装一次、路由器装一次、换台电脑再装一次。
每次都回生成器重选一遍入站、规则集、场景，既慢又容易漏选。

**配置生成** 页底部有 **保存配置**：起个名字存进面板，之后到 **配置管理** 页
随时下载。

### 存的是参数，不只是文件

保存时同时存两份东西：

| 存什么 | 干什么用 |
|---|---|
| `content` | 生成的完整配置文本，下载就是它，一个字节都不重算 |
| `params` | 当时的全部选择（入站、用户、规则集、场景、目标、版本……） |

只存 `content` 的话，一周后想加个用户就得从头再选一遍——「当时勾了哪些规则集」
这件事在生成的文本里是拼不回来的。存了 `params`，点 **调整参数** 就能把这份配置
用过的内核、目标、入站、场景、规则集逐项填回生成页。

### 调整参数：在旧配置上改，而不是原样重跑

列表每行的 **调整参数** 会把参数带回 **配置生成** 页，其中规则集是逐条勾选还原的
（不是只还原一个场景名），所以可以单独换某一条的策略、再加两条自定义规则、换内核
或换目标。生成页顶部这时会写明「正在调整已保存的《名字》：生成后保存会覆盖它」，
旁边有 **改为另存**：不清掉这行就覆盖原条目，清掉就新建一份。

覆盖时内容和参数一起更新，内核 / 目标 / 场景也跟着改——只换内容不改标签的话，
列表上挂着的还是旧内核，用户会以为自己白改了一遍。

### 多选与批量操作

配置攒到几十份之后，逐条点「删除」纯粹是体力活。表格最左侧有复选框，
勾中任意一条后，表格上方出现操作条：

| 操作 | 说明 |
|---|---|
| 打包下载 | 后端打一个 zip 一次带走；同名条目自动补 `(2)` 后缀——同一份配置存好几版是正常用法，同名条目在 zip 里会互相覆盖，用户会以为都下来了 |
| 删除选中 | 一次确认、一条汇总审计；确认框列出前五个名字，删的是什么都看得见 |
| 取消选择 | 清空当前选择集 |

**全选只作用于当前筛选结果**：搜「家宽」再点全选，勾的是这 2 份，不是被过滤掉的
那 30 份。选择集存在内存里而不是复选框上，所以在搜索框里打字、表格重绘之后
已选状态不会丢；已经被删掉的条目会自动移出选择集，不会出现「已选 5 份、
其中 2 份其实不存在」。

接口层对应 `POST /api/configs/batch-delete` 与 `POST /api/configs/batch-download`，
一次最多 200 份（与总份数上限一致），漏掉的 id 会作为 `failed` 原样回给前端。

### 落后提醒（升级后内置规则变了）

面板内置的强制直连 / 强制代理清单会随版本增加。你三个月前存的那份配置**不会自动获得**
新规则，而它很可能正跑在旁路由上——这是「修了但没用上」最典型的形态。

保存配置时会一并记下面板版本与当时的规则快照（数据库 v7）。列表里对落后的条目显示
「落后 N 条」，点开能看到**当前版本新增 / 移除了哪几条规则的原文**：

- 新增：这一版补的规则，你的配置里没有 → 正是「某类服务仍然不通」的原因；
- 移除：面板已经判定不该再强制的条目，你的配置里还留着；
- 旧记录（加字段之前保存的）没有快照可比，标成「旧版本生成」，不假装它是最新的。

点一次「重新生成」并覆盖，漂移立即清零。接口是 `GET /api/configs/{id}/drift`，
列表接口 `GET /api/configs` 里也带一份摘要（`stale` / `added_count` / `removed_count`），
省得前端为每一行再发一次请求。

### 重新生成会先比差异

点 **重新生成** 会拿当前面板状态（新加的入站、刚改的密码）重算一份，
然后和新旧内容做比对：

- **完全一样** → 直接提示「配置没有变化」，不打扰你；
- **不一样** → 先给你看差异，让你选「覆盖原记录」还是「另存为新记录」。

不悄悄改掉几个月前存的东西。改过密码之后旧配置会失效，这个决定应该由人来做。

### 列表不带正文

`GET /api/configs` 只返回元信息（名称 / 内核 / 目标 / 大小 / 保存人 / 更新时间 /
`sha256` 前 16 位），**不返回 `content`**。配置动辄几十 KB，一页 200 份就是几 MB，
每次打开列表都拉一遍没有意义。要看正文走 `GET /api/configs/{id}`。

### 中文名下载不乱码

`Content-Disposition` 同时给两套名字：ASCII 回退（`filename="-.json"`）加
RFC 5987 的 `filename*=UTF-8''%E5%AE%B6...`。老浏览器用前者，现代浏览器用后者，
「家宽-主路由.json」在 Safari / Chrome / curl 里都是中文。

### 上限与权限

- 最多 **200 份**，超了返回 400 并提示先删旧的（没有静默淘汰）；
- 单份正文上限 **4 MiB**，`params` 上限 **256 KiB**；
- 整组接口按 **写权限** 档：`viewer` 看不到也下不了（配置里有节点凭据，
  让人下载等于把凭据给出去了）；
- 增删改记审计（`config`），但不进变更通知——存一份配置不是基础设施变更。

## 规则标签（快捷套用）

自定义规则框下面有一排标签。把常用的几行规则存成标签，下次点一下就回来。

### 单选 = 替换，多选 = 追加

| 模式 | 点一个标签的效果 |
|---|---|
| 单选 | **替换**输入框内容（一个标签就是一套完整规则） |
| 多选 | **追加**到现有内容后面（几个标签拼起来用） |

多选模式下再点一次已选中的标签会取消它，并且**只移除这个标签独有的行**——
如果某行别的已选标签也有，那行留着。手写的行如果和标签里的行字面相同，会被
一并移除（去重后分不出来源，这一点在标签的 `title` 里写明了）。

### 重复行自动去掉

无论手输、粘贴、套用标签，还是多个标签叠加，落库和落进配置前都会去重：
去空行、去首尾空白、**保留首次出现的顺序**、丢掉后面的重复行。

服务端也做一遍（`cleanRuleLines`）——接口是公开的，不能让重复行进到内核里
白跑一遍。实测两行 `DOMAIN-SUFFIX,corp.example.com,DIRECT` 存进去只剩一行。

> 顺带修掉一个真 bug：前端去重函数收到**数组**时被 `String()` 转成了逗号连接的
> 一行，多选两个标签后所有规则挤成
> `DOMAIN-SUFFIX,corp.example.com,DIRECT,IP-CIDR,...`。内核解析不了，而且不报错。

### 标签也归写权限

标签里存的就是规则文本，跟配置一样按 `write` 档：只读账号看不到、改不了。

## 界面主题（亮暗 × 色彩方案）

侧栏底部「主题外观」拆成两层：**亮暗**（浅色 / 暗色）与**色彩方案**（8 套）。
两者独立，换亮暗不换风格、换风格不换亮暗。

| 色彩方案 | 浅色主色 | 暗色主色 |
|---|---|---|
| 蔚蓝 | `#3b82f6` | `#5b9cf8` |
| 靛夜 | `#6366f1` | `#818cf8` |
| 森野 | `#16a34a` | `#34d399` |
| 玫瑰 | `#e11d48` | `#fb7185` |
| 暖阳 | `#e08a2e` | `#e8a04a` |
| 雾蓝 | `#5470a8` | `#7f9bd1` |
| 海盐 | `#0f9db8` | `#22b8d4` |

### 为什么以前「显示的颜色和实际不符」

旧版是 8 个一维主题，每个色块上只画了**一个**主色：浅色和曜石都是蓝、雾蓝和
海盐都是青，点下去一个是白底一个是黑底。色块既不代表背景也不代表对比度，
只能靠名字猜。

现在每张方案卡片画的是**真实配色组合**：一张迷你界面（左侧栏条 + 卡片块 +
两行文字 + 强调色按钮），下面列出用到的 6 个颜色（背景 / 侧栏 / 卡片 / 文字 /
主色 / 辅色）小圆点，悬停看色值，再下面是主色与辅色的十六进制。

关键是这些颜色**不是另抄一份常量**——`schemeVars()` 会临时挂一个带
`data-mode`/`data-scheme` 的探针元素，用 `getComputedStyle` 把 CSS 变量读回来
再画。预览和真实主题共用同一份定义，改一处两边一起变，不会再对不上。

### CSS 也按两层写

```
[data-mode="light"]{ 背景/卡片/文字/线/阴影/语义色 }   ← 中性色
[data-mode="dark"]{ … }
[data-mode="light"][data-scheme="solar"]{ 主色/辅色/图表色 + 米黄中性色 }
```

模式层给中性色，方案层给强调色；个别方案会额外微调中性色（暖阳偏米黄、
森野偏墨绿）。方案选择器权重更高，不用关心先后顺序。

### 老用户不会掉回默认配色

旧版把两层揉成一个 `triune_theme`（`light` / `midnight` / `forest` …）。
升级后先读新键，读不到再按 `LEGACY_THEME` 把旧 id 翻译成「模式 + 方案」，
然后清掉旧键。选过午夜的打开还是午夜。

## 自定义界面

页面的唯一来源是**二进制内嵌的 `index.html`**。`data/web/index.html` 默认不参与
渲染——这样「升级后界面还是旧的」在结构上不可能发生：换了二进制就是换了界面，
写盘失败、只读挂载、目录被删都影响不到它。

要用自己的界面，把文件放到 `data/web/index.html` 并在里面写一行:

```html
<!-- triune-panel-web/custom -->
```

面板检测到这个标记后原样服务该文件，并放宽 CSP（`unsafe-inline`），允许内联
脚本与内联事件属性。没有这个标记的页面一律被视为旧版残留、不参与渲染，`tp ui`
会把它标成「未参与渲染」。

```bash
tp ui          # 二进制版本 / 内嵌页版本 / 磁盘页面状态 / 页面来源
tp ui reset    # 移走磁盘页面（先留 .bak），回到内嵌界面，无需重启
```

升级不会删你的自定义文件：它只是不再被使用。哪天想放弃自定义，跑 `tp ui reset`
即可；想恢复，把文件放回去并补上那行标记。

## 加到主屏（PWA）

手机浏览器里打开面板，「添加到主屏幕」后是个没有地址栏的全屏 App。清单、
service worker 与图标都由二进制内嵌（`internal/webui/pwa/`），`/manifest.webmanifest`、
`/sw.js`、`/icons/*` 三条路由免认证直出——不落盘到 `data/web`，所以升级时不会
在数据目录里留残件。

**前提是 HTTPS**：service worker 只在安全上下文里可用。面板挂在
`http://<公网 IP>` 上时能正常用，但不会出现安装入口——代码里对这种情况是静默
跳过的（注册前先判协议），控制台不会报错，所以「找不到入口」时先看地址栏。

**它不提供离线使用**，这是刻意的。service worker 里没有 `caches`，除页面导航
外一律不接管请求：

- 面板每一屏都是登录后才拿得到的实时数据（流量、在线设备、节点状态），
  缓存下来第二天就是错的；
- 缓存 `index.html` 更糟——升级面板后会出现「旧界面调新接口」，字段对不上、
  接口 404，而用户完全不知道自己拿到的是旧页面。

它只做两件事：让浏览器认可「可安装」，以及断网时给一页「连不上面板」的说明。
图标这类真·静态资源交给浏览器 HTTP 缓存（服务端下发 `ETag` + `no-cache`，
没变就 304），比 SW 里再套一层缓存更好查。

`theme-color` 会跟着主题走：`manifest` 里的值只能是静态的浅色，深色主题下
会露出浅色顶栏，所以 `applyTheme()` 每次切换都把 `<meta name="theme-color">`
改成当前的 `--bg`。

## 组件更新与下载镜像

### 面板的版本列表不再需要先配东西

以前点「面板 → 版本列表」会直接 400：必须先在设置里填 `panel_update_index`
或 `panel_repo`。问题是你得先知道该填什么才能用——而这本该是开箱即用的。

现在没配就落到内置的官方仓库（`defaultPanelRepo`），响应里 `source: "default"`
标明「这是内置默认值，不是你配的」。fork 或自建分发在设置里改成自己的仓库即可，
改了就 `source: "github"`。

另外面板自更新只认 URL（不像内核那样能按版本号拼地址），而一个 release 里躺着
四个平台的资产。所以服务端按当前 `GOOS/GOARCH` 挑出对应资产，把直链填进
`url` 返回——前端不用猜资产名。

### 「最新版本」按 semver 排，不按字符串

版本列表的第一条就是弹窗里默认选中的那条，所以排序错了等于「默认推荐了一个旧版本」。
以前预发布段是直接比字符串的：

- 字典序里 `alpha.9` > `alpha.13`（`'9' > '1'`），于是「预发布」分支默认选中的是
  10 月 3 日的 `v1.15.0-alpha.9`，而官方最新是 10 月 24 日的 `v1.15.0-alpha.13`；
- 同一个比较函数还用于 CLI 的升级判断（`update.Newer`），`alpha.13 → alpha.9`
  会被判成"升级"。

现在按 semver 2.0 逐段比较：数字段按数值比、纯数字段低于字母段、前缀全等时段数
少的更低。滚动 tag（mihomo 的 `Prerelease-Alpha`）没有版本号，兜底时间取
`updated_at` 与 `published_at` 的较晚者——它的 `published_at` 永远停在 2024-08，
只有资产刷新时间会跟着新构建前进。

面板不锁定内核版本：版本列表、下载地址、升级判断全部来自官方仓库的实时查询，
装了哪个版本就用哪个版本渲染配置。本文的验证基线（2026-11-02，真实二进制）：

| 组件 | 验证过的版本 |
|---|---|
| sing-box | `1.15.0-alpha.13`（最新预发布）、`1.14.4`（最新稳定） |
| Xray | `26.10.31`（最新稳定） |
| mihomo | `alpha-69c1631`（最新预发布）、`v1.19.33`（最新稳定） |

这三套内核上跑了 27 项「内核 × 协议」矩阵与 3 个切换场景（含端口被占时明确报错），
全部通过。

### 镜像：默认官方，一键测速

装/更新弹窗里多了一行「下载镜像」：

- **默认「官方地址」**，不用镜像。每次打开弹窗都回到官方——上一次选的镜像
  不该悄悄延续到另一次安装。
- 下拉里是 **14 个预设加速站**（`internal/update/mirror.go` 的 `Mirrors`），
  前端不写死任何地址：加速站换域名是常态，改一处比改两处可靠。
- **「自动选择最快」**：并发探测全部候选（含官方地址本身），6 秒超时，
  按「可用 + 延迟」排序，自动选中第一名，并把延迟写在下拉里（`ghfast.top · 186ms`）。
  测完把不可用的从列表里隐藏，只在小字里说「N 个不可用已隐藏」——
  一排「不可用」摆在选项里除了让人犹豫没别的作用。

### 探针必须打真实下载地址

第一版拿 `https://github.com/robots.txt` 当探针，结果 ghfast.top、gh-proxy.com
全部报 403/404——它们其实好好的，只是**只转发 release / raw / archive 这几类
路径**，别的一律拒。用这种探针会得出「所有镜像都挂了」的相反结论。

所以测速目标由调用方给：就是「你接下来真要下的那个文件」
（`{component, version}` 由服务端按官方规则拼地址，或直接给 `url`）。
只取首字节（`Range: bytes=0-0`），10MB 的包也只花一个 RTT。

实测（同一台机器，sing-box v1.14.4）：

| 镜像 | 结果 |
|---|---|
| slink.ltd | ✓ 981ms |
| gh-proxy.com | ✓ 1246ms |
| ghfast.top | ✓ 1369ms |
| 官方地址 | ✓ 2676ms |
| 其余 11 个 | ✗（403 / 429 / 证书过期 / 超时） |

也就是说**镜像确实有用**（快 2.7 倍），但「哪个快」完全取决于你所在地区到它的
链路——所以不写死推荐，让人自己测。

### 镜像不降低任何校验标准

走镜像只改变下载来源，装上去的二进制照样要过：可执行验证 → 用新二进制校验
当前配置 → 备份 → 原子替换 → 重启 + 健康检查。加速站返回一个被替换过的文件
也过不了第一关。确认框里会写明这次走的是哪个镜像，出问题时一眼看得出走的哪条路。

### 接口

| 接口 | 说明 |
|---|---|
| `GET /api/mirrors` | 候选镜像（官方排第一）+ 默认值 + 测速超时 |
| `POST /api/mirrors/test` | `{url}` 或 `{component, version}`，并发测速 |
| `POST /api/cores/{name}/update` | 新增 `mirror` 字段（`""` = 强制官方） |
| `POST /api/self-update` | 同上 |

`mirror` 用**指针**接收：`null`/缺省 = 沿用设置里的 `gh_mirror`，
`""` = 本次强制走官方，`"https://..."` = 用这个。三者语义不同，不能用空串兼职。
测速接口只接受 `https://github.com/` 开头的地址——它会把 URL 交给十几个第三方
站点去请求，放开任意地址等于把面板变成公开的探活器。

### xray ≥ 26.7.11 的 REALITY 不接受老客户端

**症状**：面板上建好 vless + REALITY 入站，用 mihomo / Clash Verge 连不上，
日志里是 `REALITY authentication failed`；同一台 VPS 上 3x-ui 的节点却是通的；
换成 xray 内核的客户端（v2rayN / Shadowrocket）也连不上，但面板自检、
端口监听、TLS 握手全都正常。

**原因不在节点参数上**，在版本线上：

- xray 从 **26.7.11** 起，`realitySettings` 不写 `minClientVer` 时**默认按 26.3.27 判定**；
- 而 mihomo 的 REALITY 实现把客户端版本**硬编码成 1.8.2**（MetaCubeX/mihomo#3039）；
- 服务端于是直接判握手失败，日志只有一句
  `REALITY: processed invalid connection ...: authentication failed or validation criteria not met`。

实测矩阵（同一份订阅配置、同一台机器、同一组 uuid/pbk/sid/sni，2026-11）：

| 服务端 | mihomo 1.19.33 | xray 1.8 客户端 | xray 26 客户端 |
|---|---|---|---|
| xray 1.8.24 | ✅ 362ms | — | — |
| xray 26.3.27 | ✅ 352ms | — | — |
| xray 26.10.31 | ❌ auth failed | ❌ | ✅ |
| xray 26.10.31 + `minClientVer: 1.8.2` | ❌（26.7.11 上加这条能救） | — | ✅ |

**两条出路**（任选其一）：

1. **把 xray 降到 26.3.27 或 1.8.x**：「组件更新 → 版本列表」里选具体版本安装，
   面板会照常做备份与校验；降级后 mihomo 与 xray 客户端都能连。
2. **客户端换 xray 内核**：v2rayN、Shadowrocket、NekoBox 都行——它们上报的版本是真的。
   mihomo 侧目前无解，只能等上游改。

面板的「入站自检」新增了**客户端兼容性**一项：当入站是 xray + REALITY、且磁盘上的
xray ≥ 26.7.11 时会明确提示，并给出上面两条出路——这一类问题最容易把人带进
「反复比对链接参数」的死胡同。

**版本列表里也标出来了**（v1.9.2 起）：xray 的每个版本后面，26.7.11 及以上带
`· ⚠ 与 mihomo 不兼容`，选中时下方展开一段说明（为什么会失败、不用 REALITY 就不受影响、
两条出路）；组件表「可更新」列的徽标也带 ⚠ 并把它写进 title。判断用的是与自检**同一条
版本线**，两处一起改，不会出现「这边说别升、那边还推荐升」。

## 管理员与角色

v0.9.6 起面板支持多管理员账号。在这之前只有一个账号（凭据存在 `settings` 里），
审计日志的「操作人」永远是同一个名字——多人运维只能共享密码，
出了问题无法追溯到底是谁改的。

| 角色 | 能做什么 |
|---|---|
| 超级管理员 `owner` | 全部权限，外加管理管理员账号、清空审计、整面板回滚。**唯一**，不能删除 / 降级 / 停用 |
| 管理员 `admin` | 入站、用户、应用与回滚、设置、证书、版本更新、导出、审计查看 |
| 只读 `viewer` | 概览、入站列表、**用户列表（脱敏：无凭据 / 无订阅令牌）**、流量、日志、组件状态、自己的登录设备与登录历史；任何写操作返回 403 |

几个刻意的设计：

- **唯一超级管理员**：`owner` 由数据库迁移播种，接口层不允许新建第二个，也不允许
  删除 / 降级 / 停用。把最后一个 owner 弄掉，面板就永久失去「管理账号」的能力，
  只能靠命令行救回来。
- **账号级密码**：每个账号独立 bcrypt 哈希。改密只让**自己**的会话失效
  （v0.9.5 及以前是全局 `session_epoch`，A 改密码会把 B 一起踢下线）。
- **即时生效**：会话每次请求都回库校验「账号还在、还启用、密码哈希没变」。
  停用或删除一个管理员，他正在用的浏览器下一个请求就 401——不必等 token 过期。
- **越权留痕**：只读账号调写接口返回 403，并记一条 `rbac.deny` 审计。
  反复试探权限边界通常不是手滑，不记的话面板上完全看不出来。
- **脱敏而不是关门**（v0.9.8）：`GET /api/clients` 对 `viewer` 不再 403，而是返回
  把 `credential` / `sub_token` 置空的副本，并带 `masked: true`。只读账号本来就要
  盯用量和配额，把整页关掉只会逼人去求管理员截图；真正敏感的只有那两列。
- **管理员能让面板替你发请求**：导入订阅、检查规则集镜像、通知 Webhook 都是
  面板按你填的地址出站。规则集镜像会拒绝私网地址（防止面板被当成内网探针），
  订阅与 Webhook 不拒绝——自建在内网的订阅服务是常见用法。所以别把管理员给
  不信任的人：他不需要服务器的 shell，就能借面板访问服务器能访问的地址。
- **初始密码**：新建账号时密码留空由服务端生成 16 位随机密码，只在创建响应里
  出现一次；列表接口永远不返回密码哈希与 TOTP 密钥。
- **2FA 按人**：TOTP 密钥存在账号上，没绑验证器的人登录时**跳过**这一步，
  不会因为同事绑了 TOTP 就把自己锁在外面；邮箱验证码仍是面板级单收件人。

审计日志因此多了「操作人」列。登录失败时记的是**被尝试的用户名**——
「有人在猜 alice 的密码」和「有人在猜 root 的密码」是两条不同的线索。

升级兼容：v0.9.5 及以前库里的 `admin_user` / `admin_pass_hash` 由迁移 v4 原样
搬进 `admin_users` 作为 `owner`，用户名和密码都不变，升级后直接用原账号登录。

```bash
# 忘记 owner 密码（无需登录，直接改库里的 owner 账号）
sudo triune-panel reset-password             # 生成随机密码并打印
sudo triune-panel reset-password --user me   # 顺带把 owner 改名
```

## 登录设备（会话管理）

v0.9.7 起「设置 → 登录设备」能看到当前在线的全部会话，并**挑一台踢掉**。
在此之前，发现陌生登录只有一条路：改密码——那是霰弹枪，把这个人的所有设备
连同自己一起打下来，而且看不出到底有几台设备在线。

```
GET    /api/sessions            列出在线会话
DELETE /api/sessions/{id}       吊销指定会话
DELETE /api/sessions            吊销「我」除当前之外的全部会话（退出其他设备）
```

列表字段：设备（UA 压缩成「Chrome · macOS」「脚本 · Python」这类可读形式，原文放
`title`）、账号、角色、IP、登录时间、最后活跃、是否当前会话、是否可吊销。
当前会话置顶，其余按最后活跃倒序——最该被注意的（还在动的）排前面。

几个刻意的设计：

- **凭据永不外发**。对外只有 `id`，它是 `sha256("triune-sid-v1|"+token)` 的前 16 位，
  吊销时服务端自己算哈希比对。把 token 发给前端，等于给任何能看一眼面板的人
  一把万能钥匙。
- **不能踢比自己高的**。`owner` 可踢所有人；`admin` 可踢 `admin` / `viewer`，
  但**不能踢 `owner`**——否则一个被钓鱼的管理员就能把超级管理员锁在门外，
  面板直接失去管理能力。自己的会话永远可以踢（「我在外面登录过，全退掉」）。
- **只读账号只看自己**。`viewer` 调列表只返回自己的会话：别人的登录 IP 和
  设备本身是情报，不该顺手给出去。但「退出其他设备」对他开放——管自己的登录
  不是改配置。
- **改密 / 停用 / 删除账号会顺手清内存**。指纹校验本来就是兜底（旧 token 下一个
  请求就 401），但内存里留着僵尸会话会让列表撒谎，所以同时清掉，并把
  「吊销 N 个会话」写进审计详情。
- **审计留痕**：每次吊销记 `session.revoke`，详情带被踢会话的 sid 前缀、IP 与设备名；
  越权吊销记 `fail`。审计页的动作筛选里有「登录设备」一档。

```bash
# 只看不发请求也能核对：会话存在内存，重启面板即清空
curl -H "Authorization: Bearer $TOKEN" https://panel.example.com/api/sessions
```

### 登录历史（谁在什么时候从哪来过）

会话表只回答「现在谁还连着」。「上周三凌晨谁从哪个 IP 登录过」得看审计。
v0.9.8 起同一张设置页里有一张**按人聚合**的表，不用再去审计页翻几百条：

```
GET /api/login-history?days=7&user=<可选>
```

每个人一行：成功 / 失败次数、来源 IP、最近一次成功与失败，点「时间线」看逐条记录
（时间 + 结果 + IP + 说明）。`days` 默认 7，上限 90（审计保留期）。

两条统计口径值得说清楚：

- **来源 IP 只算成功的登录**。失败尝试多半来自扫描器，混进「这个人用过的 IP」里
  会让人误以为自己的账号被人用过——那是最容易引起恐慌的假信号。
- **一次最多扫 500 条**审计。超出时返回 `truncated: true`，界面会明说「更早的没统计
  进来」，而不是假装这就是全部。

`viewer` 只能看到自己的记录，带 `?user=` 也越不了权。

## 登出与会话

`POST /api/logout` 会**在服务端销毁会话**（前端登出按钮会先调它再清 localStorage）。
只清本地存储是假登出——token 在剩余有效期（24 小时）内仍可被任何拿到它的人使用。

会话存在内存里，面板重启即全部失效。改密会让该账号的**密码指纹**变化，
于是**这个账号**的旧会话立刻失效，其他管理员不受影响
（这也是密码泄漏后踢掉攻击者会话的手段，代价是这个账号要重新登录）。
登出只销毁当前这一个会话，同一账号在其他设备上的会话不受影响。登出会记一条审计。

## 审计日志

面板里 **审计** 页记录关键操作，用于事后追查「谁在什么时候动了什么」：

| 类别 | 记录内容 |
|---|---|
| 登录 | 成功 / 失败 / 锁定期拒绝 / 账号停用，含**真实来源 IP**（反代下按 `trusted_proxies` 解析） |
| 账号安全 | 改密（含 CLI `reset-password`）、启用/关闭 2FA、管理员增删改（`admin`） |
| 会话 | 吊销登录会话（`session.revoke`，含被踢会话的 IP 与设备名，越权吊销记 `fail`） |
| 权限 | 越权访问被拒（`rbac.deny`，含角色与目标端点） |
| 配置变更 | 设置项改动（**只记键名不记值**）、入站与用户的增删改、订阅令牌重置 |
| 发布动作 | 应用配置（成功/失败）、回滚、内核切换、版本更新、数据恢复 |

设计取舍：

- **只记动作，不记值**。`smtp_pass` / `stats_secret` / 密码一旦进日志就等于明文落盘，
  比不记更糟。审计里的设置条目长这样：`target: public_host,smtp_pass`，
  只说明改了哪几个键。
- **按人追溯**。v0.9.6 起 `actor` 是真实登录账号；登录失败记被尝试的用户名，
  匿名场景记 `anonymous`——不会再出现「所有人都是 admin」这种无法追查的记录。
- **旁路**。写审计失败只打日志，不会让主操作失败——审计用于追查，不用于拦截。
- **清空也留痕**。点「清空审计」后列表里会剩一条 `audit.clear`，说明是谁在什么时候清的
  （该操作仅超级管理员可执行）。
- **保留 90 天**，面板启动后每 12 小时清理一次过期记录，避免长期运行把库撑大。

接口：`GET /api/audit?prefix=login&result=fail&limit=100&offset=0`、`DELETE /api/audit`（仅 owner）。

## 变更通知（邮件 / Webhook）

审计只解决「事后能查」，前提是有人想起来去查。半夜有人把入站端口改成 22、
给陌生账号加了 100GB 配额，等下次登录才看到就太晚了。v0.9.8 起关键写操作之后
会推一条摘要出去：**谁、什么时候、改了什么**，设置项还带字段级 diff。

在「设置 → 变更通知」配置：

| 设置项 | 说明 |
|---|---|
| `notify_email` | 收件邮箱，留空 = 不发邮件（复用 2FA 里配置的 SMTP 通道） |
| `notify_webhook` | Webhook 地址，留空 = 不推。POST 一个 JSON，`X-Triune-Event: change` |
| `notify_events` | 订阅哪些事件，逗号分隔；留空 = 默认集合 |

默认集合是 `settings,inbound,client,admin,apply,session`——**刻意不含 `login`**：
登录本来就频繁，失败尝试又有防爆破兜底，把它也推出去收件箱很快就没人看了。

Webhook 报文长这样：

```json
{
  "panel": "panel.example.com",
  "version": "v0.9.8",
  "time": "2026-11-01 03:55:48",
  "event": {
    "actor": "admin",
    "action": "settings.update",
    "target": "public_host,smtp_pass",
    "detail": "修改设置",
    "diff": [
      "public_host: (空) → panel.example.com",
      "smtp_pass: 已变更（不显示值）"
    ]
  }
}
```

三条设计约束：

- **绝不阻塞主操作**。通知走 goroutine，8 秒超时，失败只打日志——推送服务挂了
  不该让人连「改个设置」都失败。
- **敏感值打码**。判定是「键名包含 `pass` / `secret` / `token` / `key`」而不是白名单：
  将来加个 `smtp_xxx_pass` 之类的新键，忘了登记白名单就会把密钥发到邮箱里。
  凭据与订阅令牌同理，只报「已更换」。
- **diff 只比关键字段**。入站比名称/内核/协议/端口/传输/TLS/启用/草稿，用户比
  名称/配额/到期/启用；`settings` 全文太长且含凭据，整段塞进邮件没人看。

「发送测试」会**同步**投递一条并把错误原样返回（`{"ok":false,"errors":[...]}`）：
配了 Webhook 却因为地址写错一直静默失败，比没有这个功能更糟。

## 监控指标（Prometheus）

面板内置 `/metrics`，输出 Prometheus 文本格式。**默认关闭**——没配令牌就返回 403，
升级不会凭空多出一个「知道地址就能看用户列表和流量」的接口。

在「设置 → 基础设置 → 指标访问令牌」点「生成」（24 字节随机数 → 48 位十六进制），
保存后即生效：

```bash
curl -H "Authorization: Bearer <令牌>" http://127.0.0.1:10010/metrics
```

Prometheus 侧：

```yaml
scrape_configs:
  - job_name: triune-panel
    scrape_interval: 30s
    static_configs:
      - targets: ["panel.example.com:10010"]
    authorization:
      type: Bearer
      credentials_file: /etc/prometheus/triune-metrics.token   # 内容就是那个令牌
```

也接受 `?token=<令牌>`（有些采集器不方便加 header），但 query 更容易出现在
访问日志里，优先用 header。

### 指标一览

| 指标 | 类型 | 说明 |
|---|---|---|
| `triune_up` | gauge | 进程存活，恒为 1 |
| `triune_build_info{version,go_version}` | gauge | 构建信息 |
| `triune_uptime_seconds` | gauge | 运行时长 |
| `triune_db_up` | gauge | 数据库可查询（1=正常） |
| `triune_go_goroutines` / `triune_go_heap_alloc_bytes` | gauge | 排查 goroutine 泄漏与内存增长 |
| `triune_clients_total{enabled}` | gauge | 用户数 |
| `triune_inbounds_total{core,enabled}` | gauge | 入站数（草稿计入 `enabled="false"`） |
| `triune_core_running{core}` | gauge | 内核进程是否在跑 |
| `triune_client_enabled{client}` | gauge | 单用户是否启用 |
| `triune_client_traffic_bytes{client,direction}` | counter | 单用户累计上下行 |
| `triune_client_quota_bytes{client}` | gauge | 单用户配额（0=不限量） |
| `triune_client_expires_timestamp_seconds{client}` | gauge | 到期时间（仅设置了到期的用户） |
| `triune_cert_expiry_timestamp_seconds{domain}` / `triune_cert_valid{domain}` | gauge | 证书到期与是否有效 |
| `triune_traffic_up_bytes_per_second` / `triune_traffic_down_bytes_per_second` | gauge | 最近一个采样周期的总速率 |

几条常用告警：

```yaml
- alert: TriunePanelDown
  expr: triune_up == 0
  for: 2m
- alert: TriuneCertExpiringSoon
  expr: (triune_cert_expiry_timestamp_seconds - time()) < 14 * 86400
- alert: TriuneClientQuotaAlmostFull
  expr: triune_client_traffic_bytes{job="triune-panel"} / on(client) triune_client_quota_bytes > 0.9
```

### 两个注意点

- **标签值会转义**。用户名字由你输入，`"` `\` 换行都会被正确转义——否则一个叫
  `x"} 1\ntriune_fake 999` 的用户就能往指标里塞任意行，伪造出不存在的序列。
- **单用户指标是逐用户展开的**，标签基数等于用户数。几百人以内没问题；
  上千人时建议在 Prometheus 侧用 `metric_relabel_configs` 丢掉
  `triune_client_*`，只保留聚合指标。
- 指标里**不含**任何凭据、订阅令牌或设置里的密钥（有测试守着）。

## 已知限制与未验证项

以下内容**代码已实现但未在真实环境完成端到端验证**，或属于**设计上的边界**。
上线前请按自己的环境确认一遍，出问题时优先看面板日志（`journalctl -u triune-panel -f`）。

按原因分三类，读的时候先看自己在哪一类：**环境依赖**（1、2、3、7）——开发环境没有
对应条件，你的机器具备就能验；**上游限制**（4、5）——内核没有这个能力，不是面板的
选择；**设计边界与尚未实现**（6、8、9、10）。

1. **ACME 真实签发未验证**（最需要你自测的一项）
   - 代码路径完整：lego + Let's Encrypt，支持 HTTP-01 与 **DNS-01**、自动签发与到期前
     续期，证书落盘 `data/certs/<slug>/fullchain.pem + privkey.pem`。
   - 但开发环境没有公网域名、80 端口，也没有 DNS 服务商账号，**尚未对真实 Let's Encrypt
     完成一次签发 → 续期 → 生效的全流程**；DNS-01 尤其如此——「真的把记录写进服务商
     并签下证书」这一步完全没跑过。已通过的只是：服务商表自洽、凭据解析与打码、
     域名与通配符校验、状态查询、设置读写、触发逻辑。
   - HTTP-01 自测前提：域名 A/AAAA 记录指向本机公网 IP；**80 端口可被面板临时占用**
     （签发期间若 80 被 nginx/caddy 等占用会失败，需先停用或改用其代理转发
     `/.well-known/acme-challenge/`）；云安全组放行 80。
   - DNS-01 自测前提：域名的 NS **就在**你填的那个服务商（在别处解析的域名要先改 NS，
     或者用支持 CNAME 委托的方式）；凭据权限只需「改这个区域的 DNS 记录」；泛域名
     必须用这一种。不占任何端口，所以 CDN 后面、只开了 443 的机器也能签。
   - 失败时设置页「ACME 证书」卡片会显示 lego 返回的错误详情，可据此排查
     （常见：DNS 未生效、80 不可达、凭据权限不足、Let's Encrypt 速率限制）。
2. **云厂商安全组不在面板管辖范围内**：面板只能改本机防火墙
   （firewalld / ufw / iptables），阿里云/腾讯云/Vultr 等控制台的安全组需自行放行。
3. **iptables 规则重启不保留**：面板写入的是运行时规则，重启后需重新放行
   （面板启动会对账补放行，前提是面板随系统自启）；ufw / firewalld 规则持久化。
4. **每用户带宽限速做不到**：sing-box / xray / mihomo 三个内核都没有这个能力
   （xray 的 `policy.levels` 只有超时、统计开关与 `bufferSize`；sing-box 与
   mihomo 的 `users` 只有名字和凭据）。面板曾有一个 `rate_limit_mbps` 字段，
   能写能读但内核完全不消费——填了「100」以为限速了，其实没有，这比没有这个
   功能更糟，所以已经移除：API 收到非零值会返回 400 并说明原因，响应里也不再
   出现该字段（数据库里的历史列保留但不再读写）。
   真要限速只能在内核之外做：`tc`/HTB 按出口整形、上游交换机限速、或云厂商的
   带宽上限。**用量控制请用 `quota_gb`**，那是真的会被执行的（超限自动停用）。
5. **sing-box / mihomo 的每用户流量是「按入站归属 + 存活连接采样」，并非内核级精确计数**：
   官方 sing-box 的 clash 兼容 API 在 `/connections` 里**不输出任何用户标识**
   （实测 1.14/1.15：序列化只给 `type:"socks/in-1"` 这类入站 tag），mihomo 才有
   `inboundUser`。因此：
   - **归属口径**：面板用入站 tag 反查用户，**只有当入站恰好关联一个用户时才准确**；
     多个用户共用一个入站时无法区分是谁的流量，那段流量不计入任何个人（仍计入全局速率）。
   - **短连接漏计**：clash API 只返回**当前存活**的连接，面板每 5 秒采样一次；存活不足
     一个采样周期的极短连接（如单次小 HTTP 请求）可能整个漏掉。把间隔从 30 秒缩到 5 秒
     能挽回绝大多数，但**无法做到 100%**。这是内核接口的结构性限制，不是面板 bug。
   - **实时速率**取自内核全局累计 `uploadTotal`/`downloadTotal` 的差值，不受短连接影响，
     仍是准确的。
   - xray 内核走 `StatsService` 累计计数（保留每用户计数、连接关闭不丢），**没有上述限制**；
     对流量精确性敏感的场景建议用 xray。
   - 若要用 sing-box 也拿到精确每用户计数，需要带 `-tags with_v2ray_api` 自编译内核——
     但那样就无法通过面板「组件更新」继续升级（更新源硬编码官方仓库），故未采用。
   mihomo 侧仍需 `inboundUser` 字段出现在连接统计里；若某版本恒为 0，先升级 mihomo 再排查。
6. **订阅与导出依赖 `public_host`**：未设置时回退为「当前请求的 Host（剥掉面板端口）」，
   所以用内网 IP 或 localhost 访问面板时，生成的节点地址会不可用。
   请在设置页填域名或公网 IP（安装脚本会把探测到的公网 IP 打印在安装结果里，可直接填进去）。
   用户表的订阅链接就是按这个地址拼的：没填、或填的是回环地址时，表格上方会直接
   提示「订阅地址只有本机能用」并给「填面板对外地址」入口，不用等到对方拉不到才发现。
7. **systemd 加固项由 CI 断言「写对了」，但没在真实 systemd 上跑过**：`NoNewPrivileges` /
   `ProtectSystem` 等是沙箱化手段，开发环境是 macOS 无法实测。CI 每次用
   `systemd-analyze security --offline=true` 读仓库里的 unit，逐项断言「声明开了的必须生效、
   刻意停在那一档的不许越过（`ProtectSystem` 只允许 `yes`）、`ReadWritePaths` 覆盖自更新/数据/内核三处」，写错会红；但
   这些策略下「跑起来不失败」仍未实测。若升级后出现「能启动但写配置失败」
   「防火墙不放行」「自更新失败」这类症状，先按 `deploy/triune-panel.service`
   里的注释逐条放开（最可能是 `ReadWritePaths` 少了你的安装目录）。
8. **运行中备份不是严格一致快照**：`backup` 直接拷数据目录里的文件，面板正在跑时
   SQLite 可能在两次读取之间写入新事务。归档里 `-wal` 是完整的，恢复时能重放，
   但理论上存在拿到"半新半旧"状态的窗口。要严格一致就停服后再备份
   （`backup` 检测到未合并 WAL 会打印提示）。真正的在线快照要用
   `VACUUM INTO` 或 SQLite Backup API，目前没做。
9. **备份口令丢失无法找回**：age 是端到端加密，没有后门也没有恢复密钥。
   `--gen-passphrase` 生成的口令只打印一次，务必当场存进密码管理器。
   面板不会把口令写进任何配置或日志。
10. **`style-src` 仍靠 `'unsafe-inline'`**：脚本那条已经收干净了（见
    [安全响应头](#安全响应头)），但界面有 300 多处 `style="..."`，`style-src`
    还留着 `'unsafe-inline'`。这意味着注入的 `<style>` 或行内样式会生效——能做
    视觉欺骗，但读不到 token、也发不出数据。要彻底收掉得把样式全改成 class，
    目前收益不抵工作量。
11. **会话只存在内存**：面板重启即全部失效（所有设备都要重新登录），也无法跨实例
    共享。这是刻意的——会话落库就要处理清理、并发与「重启后旧 token 还能用」的
    风险，收益不足以抵消。v0.9.7 起可在「设置 → 登录设备」里看在线会话并精准踢掉，
    v0.9.8 起同一页还有「登录历史」（来自审计，按人聚合，最多回溯 90 天）。
    仍然缺的：**按设备维度的历史**——历史里只有 IP 与 UA 摘要，认不出「这是不是
    上次那台机器」；会话本身也仍是内存态，重启后 ID 全变。
12. **邮箱验证码 2FA 是面板级单收件人**：多管理员共用一个收件邮箱（适合小团队
    共用运维邮箱的场景）。要按人收信得给每个账号配邮箱，目前没做——TOTP 是
    按账号的，需要严格隔离的账号建议用 TOTP 而不是邮箱验证码。
13. **异地备份依赖外部 rclone**：没有内置 S3 客户端，`--upload` 要求系统里装了
    rclone。这是刻意的取舍——各家对象存储的签名/分片差异太多，自己实现一遍
    等于重造 rclone 且更难验证。没装 rclone 时 `--upload` 会明确报错并给出安装提示，
    本地备份不受影响。
14. **上传校验只比对字节数**：`--upload` 传完会读回远端对象大小与本地比对，
    但不比对内容哈希（那要再拉一遍全量数据，成本翻倍）。要更强的一致性保证，
    可以在 `backup.sh` 里追加 `rclone check`。
15. **变更通知没有重试队列**：Webhook / SMTP 失败只记一行日志，不重试也不入队。
    一次变更就是一个事件，补发两小时前的通知价值不大，反而容易在上游故障时
    堆出成百上千条积压；要保证不丢就在接收侧做持久化。另外通知是**异步**的：
    接口返回 200 只代表变更已落库，「发没发出去」要看「发送测试」或日志。
16. **配置生成的版本矩阵只覆盖实测过的范围**：sing-box 是 1.11–1.15（1.15 为
    alpha，1.16 尚未发布，按 1.15 规则生成）。**mihomo 没有做版本矩阵**——
    `url-test` / `rule-providers` / `format: mrs` 是当前 mihomo 的写法，
    更老的 Clash 内核（以及不支持 `.mrs` 的 mihomo < 1.18）会认不出规则集格式；
    面板的 mihomo 生成器不区分版本，也不提供版本选择。1.16 正式发布后，
    需要按官方迁移文档复核 `capsFor` 的门限，别默认「和 1.15 一样」。
17. **保存的配置与标签存在面板自己的库里，没有版本历史**：
    - **含明文凭据**：配置正文里有节点密码 / UUID / Reality 公钥，所以整组接口
      按 `write` 档（只读账号看不到、下不了）。但这也意味着**备份面板数据目录
      等于备份了全部节点凭据**，异地备份请用 `--gen-passphrase` 加密。
    - **没有版本历史**：一份配置只有「当前内容」一个版本，重新生成时要么覆盖
      要么另存为新记录。想留痕就自己另存一份（名字里带日期），面板不帮你管
      diff 链。真正的版本管理要引入快照表 + 差异存储，收益不足。
    - **上限 200 份、单份 4 MiB**：超了直接 400 并提示先删旧的，不静默淘汰。
      小团队够用；要长期归档请把文件下载走。
    - **标签是全局共享的**：不区分账号，谁都能改（同样按 `write` 档）。
      小团队共用一套规则集是常态，但如果多人各自维护完全不同的规则，
      目前没有「我的标签 / 公共标签」的区分。
    - **重新生成读的是当前面板状态**：删掉的入站、停用的用户、改过的密码都会
      反映到新结果里。这正是想要的行为（旧配置本来就该失效），但要知道
      「重新生成」不等于「还原到保存那天」。
18. **主题与分支选择的两个边界**：
    - **主题只存在浏览器本地**（`localStorage`），不跟账号走、不跨设备同步。
      换台电脑或清了缓存会回到默认的「浅色 · 蔚蓝」。要跨设备一致得存进设置表，
      但那是把「个人偏好」写进「系统配置」，多管理员场景下会互相覆盖，目前不做。
    - **分支判定依赖 GitHub 的 Release 元数据**：`prerelease` 字段 + tag 后缀
      双重判定，`nightly-20260101` 这类非语义化 tag 认不出预发布标记，会归到
      「稳定版」里。内核三家的 tag 都是 `vX.Y.Z[-pre]` 格式，实测没问题；
      换成日期型 tag 的组件要重新看这段逻辑。另外分支只对 GitHub 源生效，
      面板走 `panel_update_index` 索引清单时按清单原样列出（清单里没有预发布
      标记，作者应自己别把 alpha 写进去）。
19. **下载镜像是第三方服务，随时会变**：
    - **列表会过期**：14 个预设里总有几个已经挂了或换域名。面板不联网更新这份
      列表，靠「自动选择最快」现场把不可用的筛掉。发现长期可用的新站，改
      `internal/update/mirror.go` 里的 `Mirrors` 即可（一处定义，前端不写死）。
    - **测速只测「能不能通、多快连上」**：取首字节算延迟，不测实际吞吐。
      一个 100ms 但限速 50KB/s 的镜像会比 300ms 不限速的更慢——真要准得下
      10MB 试，那就不叫「一键测速」了。大文件下载慢时手动换一个试试。
    - **测速结果有随机性**：同一批镜像两次测可能第一名不同（尤其差几十毫秒时），
      这是网络本身的性质，不是 bug。
20. **PWA（加到主屏）只在 HTTPS 下可用**：
    - service worker 要求安全上下文，`http://<公网 IP>` 上面板能正常用，但
      **不会**出现「安装到主屏」的入口。想要装到主屏，先用 ACME 证书把面板
      切到 HTTPS（或在本机用 `localhost` / `127.0.0.1` 访问）。
    - 代码里对这种情况是**静默跳过**（注册前判断协议），不会报错也不会提示。
      如果找不到安装入口，先看地址栏是不是 `https://`。
    - **不提供离线使用**：service worker 刻意不做缓存（面板每屏都是登录后的
      实时数据，缓存下来只会显示过期数字），断网时只会得到一页「连不上面板」。
      想离线查数据请用导出/备份，不要指望主屏图标。
    - **iOS 的安装入口在分享菜单里**：Safari 没有 `beforeinstallprompt`，
      要手动「分享 → 添加到主屏幕」；面板没有做安装引导按钮。
    - **镜像可能返回被替换过的文件**：这是第三方服务的固有风险。面板的防线是
      「可执行验证 + 用新二进制校验当前配置 + 健康检查」，能挡住坏的/错的文件，
      但挡不住「能跑但被植入后门」的二进制。要求强保证就填 `sha256`
      （Release 页的 `sha256sums.txt` 里有），或者干脆走官方地址。
21. **REALITY 的客户端兼容性取决于内核，不是链接**：
    - 同一份参数（`pbk` / `sid` / `sni` / `fp` 全部核对一致）在不同客户端上表现
      可能相反。实测 **xray 26.10.31 的 REALITY 服务端**：xray 客户端
      （v2rayN / v2rayNG / xray 本体）返回 204，而 mihomo（Clash Verge / FlClash）
      或 sing-box 1.15 客户端失败——服务端日志写
      `REALITY: processed invalid connection … authentication failed or validation
      criteria not met`，客户端写 `REALITY Authentication: false` /
      `reality verification failed`。**两边都不指向真正的原因**（配置是对的）。
    - 这个差异是**单向**的：**sing-box 的 REALITY 服务端两边都认**——同一条入站
      切到 sing-box 内核后，xray 客户端与 mihomo 客户端都返回 204
      （`deploy/verify-reality-link.py` 里 sing-box 那节两条都 PASS）。所以
      「Clash Verge 连不上、v2rayN 能连」时，先看是不是这条：xray 的 REALITY
      服务端当前不认 sing-box 家族的客户端，**按客户端选内核**比逐项排查参数快。
    - 面板能做的只是把两边参数对齐（`pbk` 由私钥推导、`sid` 取 `short_ids` 第一个
      非空、`sni` 取 `server_names` 第一个、clash 侧补 `client-fingerprint`）。
      对齐之后仍然连不上，就是内核实现层面的问题，改面板配置不会有帮助。
    - **根因已定位到版本**：xray ≥ 26.9.9 的 REALITY 服务端要求 ClientHello 里带
      X25519MLKEM768 这个 key share，否则连接被当成陌生人转给伪装目标。sing-box
      1.14.4 会把它剥掉；mihomo 1.19.34 即使打开 `support-x25519mlkem768` 实测
      仍被拒。这一项服务端没有开关可以关掉。所以「xray 内核的 REALITY + sing-box /
      mihomo 客户端」目前无解，只有 xray 内核客户端（v2rayN / v2rayNG / Shadowrocket）
      能连；客户端必须是 sing-box 时，把这个入站的内核改成 sing-box。
    - `deploy/verify-reality-link.py` 覆盖的是「xray 服务端 + xray 客户端」与
      「sing-box 服务端 + xray/sing-box 客户端」，**没有**「xray 服务端 + sing-box
      客户端」这一格。这一格现在由下面的[导出连通矩阵](#导出连通矩阵哪些组合真跑过)
      承接，登记为「已核实不通」并写明理由，不再靠人工记。
22. **OpenWrt-momo 目标只做过内核侧校验，没上过真机**：
    - 生成的 `config.json` 用 **sing-box 1.12.25** 跑过 `check` 与 `format -w` 后复检
      （momo 启动时就是这两步），本机 1.15.0-alpha 也通过；但**没有**在
      OpenWrt 24.10 + firewall4 + LuCI 的 `momo.init` 启动检查、nftables 劫持与
      透明代理链路上实机跑过。本机没有 OpenWrt 设备，所以「能加载」不等于
      「在路由器上能翻墙」。
    - 入站 tag 按 `/etc/config/momo` 的 `core` 段**默认值**写死。改过
      `dns_inbound_tag` / `redirect_inbound_tag` / `tproxy_inbound_tag` /
      `tun_inbound_tag` / `fake_ip_dns_server_tag` 的用户，要把配置里的 tag 一起改，
      否则 momo 的 Profile Check 会直接退出。
    - 端口（1053 / 7890 / 7891 / 7892）是生成文件里的默认值；同机已有别的服务占用
      时按需改，momo 会从 profile 里读       `listen_port`，不要求固定值。
23. **sing-box 1.16 会移除 `download_detour`，届时旧产物会直接起不来**：
    - 1.14 起官方把 remote rule-set 的 `download_detour` 标为 deprecated（内核日志里
      会打一条 WARN），并注明 1.16 移除。当前生成的配置仍然可用，但 **1.16 正式版
      发布后，用旧产物会因 `unknown field` 启动失败**——这是确定性失败，不是偶发。
    - 届时请在面板里重新生成客户端配置，不要继续用旧文件。面板会按官方迁移文档改走
      `http_client` / `route.default_http_client`，登记见
      [docs/known-limits.md](docs/known-limits.md) 的 KL-10。
24. **系统直连清单是白名单，新增的系统服务域名不会自动跟进**：Apple 更新 / 激活 / 定位 /
    APNs、Microsoft 登录、Windows 更新、NCSI 这些都是内置的强制直连类。上游新开一个
    更新 CDN 或激活端点时，它不在清单里，于是落进 `MATCH,PROXY`——表现仍是「检查更新
    转圈 / 登录被判异地 / 推送延迟」，而配置与日志都干净。准入判据「只收系统·更新·
    激活·认证，不收内容服务」必须人工判断，无法从域名数据派生；整类放开（例如
    `apple.com` 全直连）会把 iCloud 与内容服务一起拉成直连。遇到时先跑体检脚本，再看
    「连接」里该域名命中哪条规则。登记见 [docs/known-limits.md](docs/known-limits.md)
    的 KL-14。
25. **「局域网 DNS」只管那四类后缀，不当全局默认上游**：`.lan` / `.local` / `home.arpa` /
    `localdomain` 会按你填的地址解析（生成页那一项，留空则不问局域网）。公司内网的
    `.corp`、`.internal`、自家域名不在这四类里——它们仍然问公网，回 NXDOMAIN。这种场景
    的做法是：内网域名加一条 `DOMAIN-SUFFIX,corp.example.com,DIRECT` 自定义规则让路由走对，
    再把能回答它的服务器填进「局域网 DNS」；sing-box 目标勾上「局域网 / 私有域名」规则集
    会多覆盖一批私有后缀，mihomo 侧没有这一条。「让所有查询都走局域网 DNS」这一版没做：
    那等于把公网解析全压到一台家用路由器上，慢，而且多一个单点。登记见
    [docs/known-limits.md](docs/known-limits.md) 的 KL-15。
26. **「更新面板后不用重新登录」只覆盖设置里点更新这一条路**：你主动点「下载并更新重启」时，
    面板会在重启前签一张一次性凭证，起来后自己换回会话，刷新后还停在原来那一页。但**磁盘上的
    二进制被外部换掉**（一键脚本 `cp`、`docker cp`、手工 `mv`——此时守望者会自己切过去）不在
    这条里：那条路事先不知道要切，没时机签凭证，页面会回到登录页。数据与配置不受影响，重新
    登录即可。登记见 [docs/known-limits.md](docs/known-limits.md) 的 KL-16。
27. **配额耗尽时改读的订阅没有校验值**：`releases.atom` 只给 tag 与时间，没有资产清单。面板的
    下载直链能按固定命名拼出来（照样过可执行验证与版本号比对），但**没有 sha256 可比**；内核的
    资产名由第三方项目定，拼不出来，那条通道只保证「列表能看、点得动」。而且这条兜底只对提供
    atom 订阅的站点有效（`github.com` 有，多数 API 镜像没有），订阅本身也只保留最近 20 条。
    想彻底不受配额影响，就填一个 Token 或改用版本索引清单。登记见 KL-17。

28. **导出连通矩阵只覆盖它列出来的那些格**：面板能导出的协议比矩阵里的格多，
    没列进去的组合不是「已验证」，而是「没测」（见下一节）。
### 导出连通矩阵（哪些组合真跑过）

「面板支持某个协议」这句话只有在**真起服务端、真起客户端、真连上**之后才算数。
`internal/api/export_connect_matrix_test.go` 就是这张表的执行者：每一格都按面板的
配置渲染器起服务端、按面板导出的链接起客户端，经客户端的 SOCKS 打到目标取 HTTP
响应；跑完打印「X 格通过 / Y 格失败 / Z 格未覆盖」，未覆盖的必须写明理由。

| 服务端内核 | 协议 | 传输 | TLS | 客户端内核 | 结果 |
|---|---|---|---|---|---|
| sing-box | vless | tcp | tls / 无 | sing-box | 通过 |
| sing-box | vless | ws / grpc / httpupgrade / h2 | tls | sing-box | 通过 |
| sing-box | vless | tcp | reality | sing-box | 通过 |
| sing-box | vmess | tcp / ws / grpc / httpupgrade | tls | sing-box | 通过 |
| sing-box | trojan | tcp / ws / grpc | tls | sing-box | 通过 |
| sing-box | shadowsocks | tcp | 无 | sing-box | 通过 |
| sing-box | hysteria2 / tuic | udp | tls | sing-box | 通过 |
| xray | vless | tcp / ws / grpc / httpupgrade | tls | sing-box | 通过 |
| xray | vless | tcp | reality | xray | 通过 |
| xray | vmess | tcp / ws | tls | sing-box | 通过 |
| xray | trojan | tcp / ws | tls | sing-box | 通过 |
| xray | shadowsocks | tcp | 无 | sing-box | 通过 |
| mihomo | vmess / trojan / shadowsocks | tcp | tls | sing-box | 通过 |
| mihomo | hysteria2 / tuic | udp | tls | sing-box | 通过 |
| xray | vless | tcp | reality | sing-box / mihomo | **已核实不通**：xray ≥26.9.9 要 MLKEM（见限制 21） |
| sing-box / xray | anytls | — | — | — | 未覆盖：不在可导出协议里，界面没有导出入口 |
| xray | vless | xhttp | tls | sing-box | 未覆盖：sing-box 客户端没有 xhttp 实现 |
| xray | vmess | kcp | 无 | sing-box | 未覆盖：sing-box 客户端不支持 kcp |

有两族格子必须借公网：REALITY 要借真站点的证书，xray 的 freedom 不允许打私网地址。
所以这两族先做一次「本机此刻连得上目标吗」的探测（REALITY 要求 5 秒内完成 TLS 握手），
探测不过就记「未覆盖」并写明原因——环境给不出稳定目标，不等于导出写错了，也不许记成通过。

这张矩阵不是文档，是测试：改坏了任何一格都会红。它建起来的第一轮就当场揪出四处
「配置能存、界面能点、客户端连不上」的缺陷（vmess 出站写 `security: auto` 被 xray
服务端拒、mihomo 的 vmess 监听不写 TLS、mihomo 的 tuic token 拼错、tuic / hysteria2
缺 ALPN `h3`），全部已修。


## 架构

```
cmd/server          入口（flag: -addr -data）
internal/model      数据模型（Inbound/Client/ExternalNode/ConfigRevision）
internal/store      SQLite（modernc 纯 Go 驱动）+ 版本化迁移
internal/core       内核抽象 Core 接口 + 渲染流水线（校验→原子替换→备份）
  ├─ singbox        sing-box renderer
  ├─ xray           xray renderer
  └─ mihomo         mihomo renderer（listeners 模式，vless 入站不支持会明确报错）
internal/link       分享链接反向解析 + 订阅导出（vless/vmess/trojan/ss/hy2/tuic）
internal/proc       内核进程 supervisor（启停/重启/日志）
internal/api        HTTP API + 订阅服务
internal/webui      go:embed 内置单页 UI（data/web/index.html 可覆盖）
  └─ pwa            清单 / service worker / 图标，只从内嵌副本出（不落盘）
```

## 目录约定

```
data/
  triune.db                 真相源（用户意图）
  cores/<core>/config.*      渲染产物 + 内核日志
  revisions/<core>/*.bak     每次应用前的自动备份
  web/index.html             可自定义的前端（覆盖嵌入版）
```

## 发布门禁（维护者）

自己发版才用得到。一条命令：`deploy/preflight.sh vX.Y.Z`，`deploy/release.sh` 会在
构建前自动调用它，不通过就停（远端零改动）。没有跳过开关——正是为了不给自己留
「这次先跳过」的余地。

七项检查：版本号合规、build 标记与 demo 同步、CHANGELOG 有小节、`go vet` + 全量单测、
e2e（脚本清单从 `ci.yml` 解析，不抄第二份）、真内核**启动判活**、已知限制登记册。

第五项是 v2.1.0 的教训：`sing-box check` 只证明「配置能被解析」，不证明「服务能起来」。
DNS detour 指向空出站、端口被占、启动即退出这些错误只在 `start service` 阶段报，
check 全是绿的。所以门禁调的是 `run` 判活（`TestSingboxClientConfigStarts` /
`TestMihomoClientConfigStarts` / `TestXrayConfigStarts`），不是 `check`。

**允许带已登记的已知限制发布，不允许带未登记的缺陷发布。** 限制登记在
[docs/known-limits.md](docs/known-limits.md)，每条必须写清影响与验证方式；写不出来的
状态只能是「未决」，而「未决」直接阻断发布。缺内核二进制时，只有登记册里有对应条目
才放行（打印 WARN），三个内核全缺则直接失败——那等于产物一次都没真跑过。

## 版本历史

完整更新日志见 [CHANGELOG.md](CHANGELOG.md)——每个条目都是「代码已实现 + 实测通过」，
不是计划清单。发布说明与安装包在 [Releases](https://github.com/yunyu697/triune-panel/releases)。

| 版本 | 主题 |
|---|---|
| v3.8.7 | systemd 单元里的加固项改由 CI 逐项断言（`systemd-analyze security --offline=true` 直接读仓库里的 unit，不需要 systemd 当 init）：声明开了的加固项必须生效、刻意不开的三项必须保持关闭、`ReadWritePaths` 必须覆盖自更新/数据/内核三处；本机读不到读数不再当通过。 |
| v3.8.6 | 改完 ACME 邮箱后下一次签发就用新邮箱（原来进程里留着旧账户，改完保存也没用，得重启）；证书没签出来时概览不再算「已过期 739977 天」，改说「到期时间未知」，证书清单与 `/metrics` 同口径；手机端证书清单改成一条证书一张卡，不再把「域名」压到「签发」上。 |
| v3.8.5 | 特权入站（TUN / redirect / tproxy / 绑 1024 以下端口）按产物形态算出需要哪条 capability，缺了就点名并说「这个入站起不来」、改法给到 `AmbientCapabilities`，读不到位图时明说「判不了」；`status` 与自检的防火墙结论收进同一句，补「同一现场两处不许互相矛盾」的判据；证书签发失败时状态里写「原文 + 下一步」，域名 / 端口 / 联系邮箱 / 与 CA 四类构造成因各给一句能照着做的下一步。 |
| v3.8.4 | 本机防火墙探测按原因分开给结论（生效 / 已安装未启用 / 未安装 / 没权限 / 跑不起来 / 命令异常六种，判据先排权再排「命令异常」），`status` 与自检报告写出原因；磁盘上那个二进制的版本读不到时带出「哪一步没拿到」，缓存命中与现场读分开标，界面不再只写「（读不到）」；已知限制里四条上游策略条目补离线判据、状态改「已缓解」，不再靠每版一行 WARN 放行。 |
| v3.8.3 | 「跑外部命令取一个值」收成一处：每个候选参数各自计时、只认形态对得上的行、取不到时带出逐个候选的结论（超时 / 退出码 / 跑不起来 / 没输出 / 不像值）；内核版本与二进制自检都改走它，预检里取不到内核版本时明说并给出确认内核路径的出口；生成配置页的 mihomo 1.19 说明换成 1.19.33 实测口径（`-t` 通过、真起 3.01s）；停止条件按现状重算。 |
| v3.8.2 | 发出去的版本检查没通过时，收尾汇总以 `发布未通过` 开头，带 run id、失败 job 与「本次发布未通过」一段，并用专用退出码 3 与「没发出去」的 1 分开；预检握手的失败详情附上内核原话，说清这次连接去了哪个出口（新增真内核负例：回环被送去 block）；已知限制表补 mihomo 1.19.33 的真起读数，sing-box 1.16 无正式版照实写「未测得」，两条都有判据盯着。 |
| v3.8.1 | 预检判活之后再握一次手：对 mixed/http/socks 发真实 CONNECT 打到本地 echo，握手不通单列第四种失败；产物目标版本代码化（mihomo 也认版本，mrs 要 1.18+），不兼容组合导出即 422 并点名该改哪个字段，门限读数全部来自真起内核（sing-box 1.13.9/1.14.4/1.15.0-beta.6、mihomo 1.17.0/1.18.10）；顺带修掉 mihomo socks/mixed/http 入站把整条凭据当密码的缺陷。 |
| v3.8.0 | 预检真起内核跑 3 秒：判活按入站端口 TCP+UDP 双向探，超时单列一档不算通过；没装的内核也能预检（只出「未验」，应用仍禁用）；发版等 CI 那一步的 run id 取不到时退链接、并明写取不到。界面 + 后端 + 发布链。 |
| v3.7.6 | 预检三态各自不同形（已校验 / 未验 / 未通过），「路径配错」归未验而非未通过，失败时把内核判定行置顶、原文折叠在下面；发版流程打完 tag 等它那笔 CI 出结论再收尾。仅界面与发布链。 |
| v3.7.0 | M3 命令面板恢复实底（只关模糊、背景仍半透明会把页面正文透到菜单上）；证书表首末列格内留白对称；新增结构检查 R32（同表左右留白对称）与 R33（浮层底色不透明），取证补三处浮层原图。仅界面与检查。 |
| v3.7.1 | 手机档「主题外观」改成贴底抽屉（与「更多」同形态、底部让安全区、下面压遮罩），桌面档不变；新增形态检查 R34。仅界面与检查。 |
| v3.7.3 | 手机档主题抽屉不再铺满且自带「关闭」出口（高度按 `dvh` 留 72px、侧栏抬到 70 / 遮罩 65、标题行加关闭按钮），底色改实底不再透出正文；新增结构检查 R36。仅界面与检查。 |
| v3.7.5 | 安装脚本随 Release 一起发（含 `install.sh` / `uninstall.sh` 与同一份校验和），按版本取脚本不再依赖 main 分支；xray 纳入 CI 真跑。仅发布链与检查。 |
| v3.7.4 | 订阅链路补端到端检查（建用户 → 复制地址 → 三格式真拉 → 喂 mihomo/sing-box 校验 → 二维码与回环提示）；窄屏命令条加可见「关闭」出口、顶部遮罩回到 56px；R36 判据对象扩到三张整页浮层。仅界面与检查。 |
| v3.7.2 | 手机档配色方案去掉缩略页面预览（每卡 120px → 79px，顶上换成 6px 五段色样条：底色 / 卡片 / 墨色 / 主色 / 辅色），抽屉高度让到 90% 后 390 一屏装完；新增结构检查 R35。仅界面与检查。 |
| v3.6.7 | 表格首列给自己的内距（四皮肤 12、base 保持 20）：序号与勾选框不再贴表头灰带左边线；卡标题与表格外沿同一条起排线；新增结构检查 R31，R7 的对齐口径改为表格外沿。仅界面与检查。 |
| v3.6.6 | 卡内纵向节奏收进 `--lcard-gap`：卡头与表之间、提示条/批量条与表之间统一留白；卡内子块回到卡内容盒，提示条不再比表窄 32；新增结构检查 R28–R30。仅界面与检查。 |
| v3.6.5 | 行首列不再露白：首列底色收进 `--row-bg`、M3 指向自身卡面，表体第一格与同一行其余格同色；新增结构检查 R27（各附注入反证）。仅界面与检查。 |
| v3.6.4 | 对稿四条结构问题：表头第一格不再露白（首列底色跟随表头变量）、卡外脚注回到卡内文字基准线、脚注紧跟自己统计的那张表（流量与备份两处）、M3 桌面档视图底部留 96 让开右下浮钮；新增结构检查 R23–R26（各附注入反证）。仅界面与检查。 |
| v3.6.3 | 订阅链接能拿出去了：显示「主机名 + /sub/ + 令牌前缀」，悬停给完整地址；主机名取自节点公开地址，没填或填回环时表格上方给一次提示与去向；复制默认 Clash，「更多」里补通用与 sing-box 两种格式；订阅二维码同源；新增结构检查 R22（只有本机能用必须提示，反之不许提示）。仅界面与检查。 |
| v3.5.8 | 设置页左栏补卡头「设置」、内距抄本皮肤 `.card`、列间距并到卡间距，四套皮肤与窄屏一致；表格首列判据改为「与卡头同轴」，撤回会给表首列加缩进的做法（会撞 R7）。仅界面。 |
| v3.5.9 | 手机底栏改六格等分：主题入口不再锁 64/62/68 宽，与五格导航同形态（24 图标 + 「主题」标签、去掉圆底）；M3 底栏图标在窄屏也收描边。仅界面。 |
| v3.6.2 | 设置页三张表窄屏统一：登录设备 / 登录历史并入「一条对象一张卡」，面板 HTTPS 键值表单列堆叠，390 不再横向滚动；首列冻结收窄到 ≥701；新增结构检查 R21（窄屏表不许横滚，附注入反证）。仅界面与检查。 |
| v3.6.1 | 横向滚动的表冻结首列（含行头表）：窄屏滑到右侧不再丢「设备」「账号」这列主语，列底取卡片面色、行悬浮同步换色、右缘一条线分隔；图标风格族判据补「同一视觉行」分组，390 底栏第 6 格不再落在判据视野外。仅界面与检查。 |
| v3.6.0 | 角色徽标不再用语义色（超管显示成警告色、管理员显示成成功色，现已统一中性面）；登录历史成功/失败之间补分隔符、0 次成功改中性色；设置页 6 个字段名称去掉括号说明（说明进「?」与输入框提示）；结构检查 134 → 152 项、归属表未归属清零。仅界面与检查。 |
| v3.3.4 | **配置管理「重新生成」改为「调整参数」**：点它会把这分配置用过的内核、目标、入站、场景、规则集逐条填回生成页（规则集按条还原，不是只填场景名），可以换策略、加规则、换内核后再生成；生成页顶部标明「生成后保存会覆盖它」并给「改为另存」出口；覆盖时内容、参数、内核 / 目标 / 场景一起更新。顺带修掉行内四个按钮被挤成两行（「删除」单独掉下去） |
| v3.3.3 | 导出连通矩阵：内核×协议×传输×TLS×客户端逐格真连，32 通过 / 4 未覆盖（写明理由）；矩阵揪出并修掉 vmess `security: auto`、mihomo vmess 丢 TLS、mihomo tuic token、tuic/hy2 缺 ALPN 四处连接缺陷 |
| v3.3.2 | 自签证书的入站导出会带上「允许不安全证书」，tuic 凭据补齐密码；新增导出节点的端到端连通测试与元素—判据归属表 |
| v3.3.1 | 提示里的「下一步去哪」改由侧栏分组算出，不再指向已经搬走的旧位置 |
| v3.3.0 | 入站状态列可直接启用/停用；按钮标签默认居中 |
| v3.2.9 | 行内「更多」搬出会被裁的表格格（固定浮层 + 手机就地展开），修掉「点开被遮挡、启用按不动」；几何判据补第六族「浮层可达」（不被裁、逐动作命中、不压本行、可收可回）并全部反证。仅界面。 |
| v3.2.8 | 几何判据族（自容/裁切链/固定件/间距/稿机角色）上闸并全部反证；卡片间距收成单一出处（去掉等 34–40px 叠加）；320 档三处横向越界。仅界面。 |
| v3.2.7 | 手机窄屏概览双卡按内容定高：修复「内核」卡内容画在卡外（末行被底栏切半）、空态被钉在 220 高。布局回归补至 127 条，含空态现场。仅界面。 |
| v3.2.6 | 手机端三处收口：底栏「更多」换成水平三点（原与「概览」同为四格）、M3 登录页问号钮恢复 40 圆钮、M3 登录卡垂直居中。布局回归补至 87 条。仅界面。 |
| v3.2.5 | M3 导航轨收口：目的地 7 个 + 底部工具带 3 项，两字短名不再折行；清掉顶栏 19 条无节点承载的 `.cmd-quick` 样式，布局回归补 16 条。仅界面。 |
| v3.2.4 | 概览双卡收口：空态两卡等高、横竖间距同源、折叠态不再多出 9px 滚动条、键值行距两态一致；交互态回归补到 116 条。仅界面。 |
| v3.2.3 | M3 皮肤按稿收回密度：顶栏 112 → 64 高（small app bar）、桌面重复的底部留白去掉一处，1440×900 首屏完整放下待办卡。仅界面。 |
| v3.2.2 | 修概览页空态与展开态：双卡不再被等高拉满、待办提到首屏、空态类名与内联 flex 修正、y 轴刻度、累计流量 `—`、滚动容器与快照一致性；新增四皮肤交互态离线回归。 |
| v3.2.1 | 修回归卡：卡片少挂类名导致一段样式未生效；窄屏 500 宽结论被切，改成固定三列、域名单行。仅界面。 |
| v3.2.0 | **出站页新增「活跃连接」——预测与现场对照**。新增 `GET /api/connections?core=`，读内核自己的连接表：域名、命中规则、去向、已连多久。域名来源分「客户端给的 / 嗅探补回的 / 只剩 IP」三态，最后一种是 KL-12 的症状。xray 没有逐连接接口，报「内核不提供」而不拿累计值拼行；读不到不报 500，按原因给「内核不提供 / 没开流量统计 / 读不到明细」三种状态词。窄屏下域名不拆字、横滚提示按数据重算。同时导出页新增「分流回归」：点「生成配置」后用同一份产物跑 16 条真实故障域名，结论分通过 / 走错 / 待实测 / 不适用四态，选项一改旧结论即收起。**含后端改动，升级后重启面板生效。** |
| v3.1.0 | **图标换三条太极鱼 + 分流域名可查**。三圆环改成尾尖朝中心的三条太极鱼（外沿 332 / 1024 共 65%），15 个产物与页面内三处标记（侧栏、登录页、登录背景水印）同步换形。新增 `GET /api/route/explain`，在「出站与路由」页输入域名即得命中第几条规则、什么策略；结论分「确定 / 前面有没参与判断的规则 / 没有规则命中」三态，并逐条列出产物里那些没参与判断的 IP、端口、规则集规则。只读账号可用。**含后端改动，升级后重启面板生效。** |
| v3.0.0 | **分流可解释 + 上游 @cn 巡检**。新增 `ExplainRoute`：给定域名可算出命中第几条规则、最终走哪个出站；回归用例直接取自六类真实故障（红果首屏、微软商店、Siri/iMessage、米哈游国服/国际服等）。新增 `deploy/check-cn-drift.py` 对比上游 `@cn` 条目与系统直连清单，首跑 288 条里找出 11 条真缺口并补齐（苹果 DNS `.com.cn`、更新链路三个 akadns 别名、`init.gc` 入口、微软登录 4 个变体），现报 0 条待判。**重新生成并应用配置后生效。** |
| v3.0.1 | **界面：base 皮肤卡内壁归零**。表格首列原来 `padding-left: 0`（末列是 20），base 卡片内距又是 0，序号与「#」表头压在卡片边框上；三张表格式卡片统一首末各 20，卡内图例/图表/提示行与 `.ap-foot` 一并补齐，手机卡片视图序号不再贴边；备份表 1024 档改可横滚（原来「操作」列被裁且滚不动）。矩阵探针新增「内容贴壁」项，160 组合全 0。 |
| v3.0.2 | **界面：更新页「回滚」按钮按最宽文案定宽**。「回滚」与「回滚(1)」原随内容自适应，同一列左沿参差 14–18px；改为逐皮肤按「回滚(1)」实测宽定 `min-width`（62.2 / 54 / 80.1 / 57）并居中。四皮肤 × 1440/1024 复测左右沿 0 差。 |
| v2.9.9 | **微软商店与更新直连（更正 v2.9.8）**。开代理时商店不是慢而是加载不出来，balanced / streaming 恢复 `geosite-microsoft` 直连；`win-update` 扩成「Windows 更新 / 应用商店」，补 `mp.microsoft.com`、`storeedge.microsoft.com`、商店分发回源三条系统直连，优先级高于规则集并进 fake-ip-filter。**重新生成并应用配置后生效。** |
| v2.9.8 | **分流规则修错配 + 苹果微软中国区变体补直连**。米哈游拆国服（DIRECT）/国际服（PROXY），不再把国服绕去代理；流媒体预设补 Prime Video 与 Apple TV+；balanced / streaming 不再强制直连 Office、Store 内容。补 `@cn` 专属域名：Siri、iMessage 注册、更新目录、天气与私有 DNS、世纪互联 `microsoftonline.cn` 登录、Windows 交付优化——这些走代理是功能不可用，不是慢。新增域名同样进 fake-ip-filter。**重新生成并应用配置后生效。** |
| v2.9.7 | **全量自查 240 屏 + 144 弹层屏，缺陷一次修完**。深色表头对比度 2.10 修到 4.5 以上（`--bg-2` 全站未定义）；18 个弹层改「标题固定 / 正文滚动 / 操作条常驻」；浮层打开时 toast 落底不再压标题；只读账号 11 处写操作补停权；概览画布不再越出卡片压「更多数据」；M3 导航三档重算不裁字；窄屏管理员表改卡片式。自查探针入库，可复跑并 diff。**纯前端，刷新即可；内嵌界面标记已升级。** |
| v2.8.0 | **默认皮肤把剩下九页按定稿重排**。流量与审计、出站、主机状态、节点流程（编辑改页内三步）、更新与证书（证书六列清单 + 将到期条）、备份、修订与日志、偏好与安全逐页重排；新增 `GET /api/host/stats` 实时主机快照；入站列宽按真实内容重配、断点按内容区宽反推（五档无横滚）。顺带修掉管理员卡与 HTTPS 卡因 `.need-owner` 空块判定而从不显示的问题。**含后端改动，升级后重启面板生效。** |
| v2.7.3 | **默认皮肤按定稿重排结构**。主题名从「原版」改为「默认」：概览改为提示条 / 四动作 / 双卡（入站流量 + 内核七行）/ 更多数据；入站与用户改九列表 + 卡外页脚并吃满高度；偏好与安全改左侧段导航 + 常驻账号条，保存条只在有改动时出现；块间距统一由容器 `gap` 给（九视图实测全 20）。顺带修掉「隐藏的工具栏仍占 44px」「勾选列错位把名称挤成 34px」「手机端整行空白」三个实测缺陷。**纯前端，刷新即可；结构有变，必要时硬刷新。** |
| v2.7.2 | **配色预览各画各的**。主题浮层里七张配色卡的预览色改为按各自方案取值（临时把 `data-mode`/`data-scheme` 挂到 `<html>` 再读，读完还原），切换方案不再让所有卡一起变色；新增 `scheme-preview` 回归脚本（样式表取值为独立判据）。**纯前端，刷新即可。** |
| v2.7.1 | **二进制更新备份只留 3 份**。`data/backups/cores/<core>/` 与 `data/backups/panel/` 每个目录保留时间戳最新的 3 份 `.bak`，替换成功后裁剪、启动时再收一次；按文件名尾部时间戳排序（兼容 `<时间>.bak` 与 `<版本>-<时间>.bak` 两种命名）。**升级后即生效。** |
| v2.7.0 | **修订表与修订备份设上限**。`config_revisions` 每内核保留最近 200 行（写入即裁剪），`GET /api/revisions?limit=` 上限 200；`data/revisions/<core>/*.bak` 保留最近 50 份；启动时清空 `data/downloads` 残留；面板自更新备份改流式复制。**升级后即生效。** |
| v2.6.9 | **内核日志加硬上限，级别可配**。core.log 超 20 MB 自动保留最近 2000 行到 core.log.1 再清零，运行中每 5 分钟检查；日志页只读尾部 256 KB，不再整文件读；新增 `core_log_level`（默认 warn），日志卡显示占用并可一键清空。**升级后下次「应用配置」生效。** |
| v2.6.8 | **base 行内动作对齐 30，B 组拍板**。版本列表「版本/回滚」从 26 抬到 base 主按钮 token 30，下拉同高；HIG/M3/Ant 保持各自 kit，不统一 32。M3 112 独立顶栏保留不动。**纯界面，升级后刷新即可。** |
| v2.6.7 | **出站页把动态注记也移到表后**。v2.6.6 只搬了静态段落，接口返回的三条排障注记仍在表前；本版把 `#ob_notes` 移到出站表之后，390 四皮肤表顶降到 200–228px，表直接跟在“direct / blackhole”一句约束后，注记内容不删。**纯界面，升级后刷新即可。** |
| v2.6.6 | **出站页先给结论，备份总览去重**。出站页默认面只留“direct / blackhole”一句约束，原理收进“为什么出站只读”，390 首个出站表 y 从 423–444 提前到 345–370；备份总览删掉与卡头重复的“共 9 份、232.2 MB / 数据归档 3 份 139.5 MB”，保留分类与磁盘信息。**纯界面，升级后刷新即可。** |
| v2.6.5 | **界面自查收口**。主机状态把网络栈并入概览、检测对象留在体检卡，1440 左栏空带从 331–451px 收到 19–61px；手机流量表 ≤760 改每用户卡片，合计 / 状态默认可见，≤360 再降为四行，320 长用户名与 38.74 GB 不折行；主题浮层关闭态 `inert`，Tab 不再进入；2FA 回到“我的账号”之后，排障卡只留“偏好”；生成页窄屏“使用目标”改 2×2；base 手机顶栏回到 58 / 70；状态接口失败时 KPI 与内核环卡同口径。**纯界面，升级后刷新即可。** |
| v2.6.4 | **手机端邮箱验证收口**。390 宽 6 个 SMTP 字段收成 3 个主字段 + 登录三项折叠；展开后自动滚到用户名、密码框与保存/测试按钮，软键盘弹出后再校正一次；分段按钮热区补到上下各 4px，视觉高度不变。四皮肤 390 展开态与键盘遮挡态实测，桌面 6 字段布局不变。**纯界面，刷新即可。** |
| v2.6.3 | **偏好页与用户列表收口**。基础设置 12 个输入收到 5 个，内核路径 / 指标 / 兼容内核进两个高级折叠组；变更通知说明收成一句，保存通知降为次级；用户「更多」加「复制凭据」；表格浮层收起不再占位。四皮肤 1440 / 390 实测 5/12 可见输入、单主按钮、无横向溢出。**纯界面，刷新即可。** |
| v2.6.2 | **全量审计 A01–A10 修复**。删两条全宽常驻保存条，保存只留卡内；手机「已保存配置」空态换行；hostopt 左卡不再拉伸；macOS BBR/fq 只读；入站拆「配置 / 运行」并只留一条内核未装总说明；备份危险按钮禁用；手机入站卡头两行；流量空态 201→158；命中区 32/44。256 组矩阵 0 横向溢出、常驻条 0。**纯界面，刷新即可。** |
| v2.6.1 | **四皮肤首屏细节收口**。首屏收成四张主卡，KPI / 占比 / 排行进「更多数据」；品牌三环与 KPI 裸字形分层，HIG 24 / M3 26 / Ant 22 标记；空态趋势卡原版 316→195、实时 120→64；占比环去紫；顶栏 `0/3` 改琥珀静态点；主题外观 302→640、皮肤四项并排，点外 / 失焦自动收起。形状 229/229、可读性 1986/1986、设计审计 48/48。**纯界面，刷新即可。** |
| v2.6.0 | **第四套 Ant Design 皮肤 + HIG / M3 骨架重排**。HIG 工具栏改为横跨整窗的 macOS 统一工具栏、源列表 240；M3 顶栏改 medium top app bar（112）；新增 Ant 5 皮肤：控件 32、菜单项 40、表格行 54、圆角 6/8，侧栏 256 + 56 顶栏 + 卡片化内容，移动按 Ant Mobile 5.28（顶栏 45、输入 48、Dialog 279）。四皮肤共用同一份 DOM；形状 229/229、可读性 1986/1986、设计审计 48/48。 |
| v2.5.3 | **全量自查修完 15 项**。规则名被五列夹到 41px（列宽下限 232→272、名字两行 + 手机独占首行）；HIG 手机主题浮层掉出视口，根因是侧栏 `backdrop-filter` 生成 containing block 劫持了 `position:fixed`（浮层打开时撤滤镜，手机顶 70/底 832）；补 Esc 层级与 Tab 焦点圈（30 次 Tab 逃逸 0）；勾选框被 `width:auto` 压成 13×16；`labelize()` 两段式补齐表单名（未标注 112→0）；自签证书进列表并可删（新增 `DELETE /api/certs/selfsigned/{name}`）；内核状态改 15 秒轮询 + `unknown` 灰态；只读账号首屏 403 清零。形状 172/0、可读性 1493/0。 |
| v2.5.2 | **容器圆角改回卡片语义**。`--r` 绑的是按钮圆角，M3 按钮是 full=999px，于是 23 张预设卡、5 个页面的表格框、设置组与吸底条全渲染成胶囊；容器改用 `--r-lg`/`--r-xl`，`--r` 只留给控制件。M3 主区补 104px 底部安全区，FAB 不再压最后一行 |
| v2.5.1 | **自更新等待层四态接回**。中间图标 SVG 类名写成 `i`、CSS 认的是 `upwait-ico`，导致等待期一直显示静止沙漏、完成变不出对勾、失败变不出叉（四态坏三态）；第三步「等待面板回来」只在成功后才点亮，90 秒轮询期看着像卡在第二步；文案「这几秒」与实际 90 秒预算不符，改为「已等 N 秒」并加超 15 秒提示；顶部扫光被卡片圆角裁成直角断线（左右内缩 14px）；完成态绿点加对勾、补 `aria-live`。三套皮肤两态实测。**纯前端，刷新即可。** |
| v2.5.0 | **修 v2.4.9 的两处回归**。P0：M3 轨道底部工具位每次 `renderNav()` 都多出两份、从不清理，切 10 页后 22 个图标把轨道撑到 1424 高（视口 960）；改为搬之前先清空 `.rail-util` 旧节点、切回时只删旧副本。P1：状态行从 M3 切回 HIG/原版时 `bar.querySelector` 取不到已搬到 `.main` 的节点，搬移静默跳过、状态行留在右侧；改为从 `.main` 往下找。6 次皮肤往返 + 20 次切页实测 nav 恒 9 项、util 恒 2 项、无溢出。**纯 JS，刷新即可。** |
| v2.4.9 | **组件级对账：HIG 与 M3 的零件逐个对回官方文档**。HIG 侧栏图标改回 accent 色（Sidebars 页「默认用 accent」）、搜索字段从 iOS 搜索栏改成 24 高 NSSearchField（1px 描边白底）、分区标题 600；M3 chip 标签 12→14、FAB 52→56、图标按钮收到 40×40 容器（48 触控槽）、导航轨目的地 9→7（规范上限 3–7，备份/偏好搬进轨道底部工具位）。三档口径分「官方明写 / 平台惯例 / 刻意偏差」，偏差连同理由写进 `design/v2/spec.md` 第十一节。**纯样式，刷新即可。** |
| v2.4.8 | **解剖层重做：HIG 与 M3 的侧栏和顶栏不再沿用原版框架**。HIG 侧栏贴边满高、无圆角无阴影，工具栏改为「13/600 标题 + 11px 状态副标题 + 28px 搜索字段（⌘K）+ 纯图标动作 + 唯一的 bordered 主按钮」；M3 改成 80 导航轨（项 72×56 自身无圆角，选中靠 56×32 / 16 圆指示器）+ 64 顶栏「22/400 标题 + 三枚 48 圆形动作」，状态三件搬出顶栏成内容顶部 chip 排。原版不动。新增 `structure.navR / indR` 令牌，验收同源。**纯样式，刷新即可。** |
| v2.4.7 | **三套皮肤的骨架重做**。不再共用一套骨架换数值：侧栏 240/220/80（原版/HIG/M3）、顶栏 52/52/64、导航项 34/32/56；容器分别是独立卡片 / inset 分组列表 / 色调面；主操作分别落侧栏底部 / 工具栏 / 右下 FAB。结构值并入形状令牌，验收同源。**纯样式，刷新即可。** |
| v2.4.6 | **形状与节奏按三套规范各自重做**。圆角、控件高度、留白不再从原版 `+N` 偏移：导航行 34/32/44、按钮 30/28/40、弹窗 20/16/28（原版/HIG/M3），M3 按钮与导航用全圆、输入 4dp。用户级「圆角/密度」降为乘数（0.6–1.32 / 0.82–1.18），不再抹平皮肤形状。新增形状令牌、原版形状章节与独立验收（7/7 维度不同）。**纯样式，刷新即可。** |
| v2.4.5 | **图标与图表按皮肤各长各的样子**。52 个图标全部带描边与填充两套画法（原版/HIG 描边、M3 填充），同一份 DOM 换皮只改令牌；原先 7 种描边宽度归一为原版 2px、HIG 1.6px，尺寸收成按钮与页头两档。图表把网格、线宽、端帽、面积、辉光、常显点、环厚全部交给皮肤：HIG 去网格留基线、M3 短刻线加粗圆头环。设计稿 42 组、实现侧 6 组、可读性 1283 项全过。**纯样式，刷新即可。** |
| v2.4.4 | **可读性检查补上浮层、逐条文字与手机，并修掉它们抓到的六处缺陷**。输入框从「白底白框」改成填色 + 可辨认描边两条线索；主题浮层的配色格子取到浏览器默认黑字（暗色 2.60）、浮层又被两层玻璃高光抬亮到 2.6；分组标题与 HIG 表头压着小字底线；亮暗切换按钮把整块暗色令牌漏进子树（2.03）。检查器自身也修了三处读错底色的地方，并补上「置灰控件不计入正文」「纯符号按图形守 3.0」两条边界。42 组 × 5 页 + 3 浮层 + 390 宽手机，共 1283 项。**纯样式，刷新即可。** |
| v2.4.3 | **环卡状态与字段互否、浅色强调色上的反白文字修掉**。环卡的文案与圆环各自判定且都漏了 `bin_set/bin_found`，「装了二进制但还没生成配置」被写成「未配置二进制路径」，与「更新与证书」页显示的路径当场矛盾；现在四个字段一处判定、两个渲染点共用。实心面（主按钮 / 应用配置 / 登录标识）此前直接用 `--acc`，绕过了按 `--on-acc` 反推的 `--acc-btn`，默认蔚蓝 3.68 压线、日光 2.68、森野 3.30；现在统一走安全色。新增可读性自动检查：判「每对需要区分的面至少两条线索」与「实心面渐变最差端的墨色」，覆盖 42 个组合，并做过注入验证。**纯样式与状态文案，刷新即可。** |
| v2.4.2 | **M3 皮肤亮色「糊成一片」修掉**。字没问题、面有问题：M3 把边框和阴影都设成 none，卡面又是强调色 10% 铺白，卡与页面只剩 4% 亮度差，输入框落在蓝卡上只有 1.003（框等于消失）。本版让强调色退回只做指示：卡面改中性面 + 恢复一条 `outlineVariant` 描边，输入框抬高底色并加描边，表头带改中性色且覆盖到所有表格，选中段控补 1px 指示环，侧栏撤销蓝调改描边分界。实测卡面/页面 1.055 + 描边 1.277、输入框/卡面 1.172 + 描边 1.508、表头 1.143 + 下边线 1.511、段控 1.167、侧栏 1.082 + 描边 1.278；深色档不回退，HIG 与原版逐项不变，四套配色同向。**纯样式改动，刷新即可；不选 M3 就没有变化。** |
| v2.4.1 | **入站「生成得出来、启用不了」前移到保存期**。新增保存前体检：协议组合 / TLS 要求 / 证书（配对、有效期、SNI 覆盖）/ 端口（真 bind，区分被占用、自己占着、没权限）/ 用户凭据五项逐条给结论与改法，有问题当场拦下。TLS 段新增**一键自签证书**：没有域名也能生成并自动回填证书、私钥与 SNI，落 `data/certs/selfsigned/<名字>/`，默认不覆盖。自动用例补**每协议一条真内核启动用例**（sing-box 11 条、xray 7 条），断言端口在正确协议族上被占住，QUIC 协议额外断言没偷听 TCP。应用失败时日志尾巴后补一句「建议：…」。体检边界（云安全组 / ISP 封 UDP / 时间窗）见 KL-18。**纯增量，刷新即可。** |
| v2.4.0 | **外观弹窗多一根「皮肤」轴：原版 / Apple HIG / Material 3**。配色不是短板，骨架才是——原来所有形状只有一种答案。现在亮暗之后、色彩方案之前多一行皮肤三选一：HIG 卡片圆角 18、侧栏与命令条是模糊 30px 的玻璃；M3 卡片圆角 20、表面带色、控件全圆角胶囊、控制层去毛玻璃（实测 `backdrop-filter:none`，M3 的层级靠色阶不靠模糊）。皮肤只改形状与材质，**零颜色字面量**：七套配色、亮暗、密度、圆角照旧叠加生效。登录页按两套皮肤各重画一遍：HIG 是一屏一张 396 宽哑光卡居中、撤掉右侧品牌面板；M3 是 460 宽大卡 + 卡下三列能力块、字段 filled、按钮胶囊。`?skin=` 生效并写回本机，首帧 `boot.js` 写 `data-skin` 不闪。**纯界面改动，升级后刷新即可；不切皮肤就跟以前完全一样。** |
| v2.3.1 | **一屏只留一个主操作，手机顶栏的图标有字了，入站表单与预检先说要点**。「应用配置」在侧栏底部已经常驻，命令条里又有一枚，两个按钮长得都像主操作；现在命令条只留「新增入站」和「生成配置」。390px 下原来只剩加号、条形图、对勾三个图标，加号和对勾都像"提交"；改成图标在上、文字在下的两行按钮，实测无横向溢出。Reality 的 shortIds / spiderX / maxTimeDiff 收进「高级参数」，改过的入站自动展开并标「已自定义」，shortIds 改整行不再截断；预检先给结论（校验是否通过、行数、大小、sha256 前 12），配置正文折叠，「对比变更」仍默认展开。**纯界面改动，升级后刷新页面即可，不用动设置。** |
| v2.3.0 | **首跑不再靠猜：没装内核会明说，订阅拉空会讲清是哪一步没做**。这一版来自一次「把自己当全新用户」的实测：从空数据目录起、只看界面与命令行的反馈，卡住的地方全是该说的话没说——装上内核之前，建入站、应用配置、拉订阅都能一路点下去，每步都"成功"，直到客户端一个节点都没有。现在工作台会直接给「还没有安装内核」（只有一个都没装时）/「入站还没有启用」；入站列表把「内核未安装」和「未启用」分开标；建入站时当场提示、保存后再追一条；应用弹窗把未装内核标「（未安装）」并置灰，全未装时把「应用」按钮也置灰。订阅在导不出任何节点时不再把原因写成"协议不支持"并留一对空括号，而是按「没关联入站 / 入站停用」返回 409 和能照做的一句话。顺带修六处说了做不到的：改密按钮写「保存并进入面板」却退回登录页、设置页「前往下方」实为另一页、零流量图表打印假刻度、备份空态承诺页面上没有的按钮、`-h` 只列服务参数、命令行时间戳是 UTC 而界面是本地时。**升级后刷新页面即可，不用动设置；订阅空态的返回码由 200 改 409。** |
| v2.2.9 | **页内标签去掉玻璃外壳，五个页统一成一行**。上一个版本收完侧栏之后，页内标签没跟上：流量与审计、更新与证书的标签直接贴在页面上，入站与用户、节点与配置、设置却包在一条带描边圆角阴影的玻璃横条里，还会吸在顶栏下面，像凭空多出一个系统的顶栏。现在五个页都是同一行标签，与卡片同左缘、同间距，没有描边底色阴影。**标签不再吸顶**：要让它停在半空就得给它一层底，那又会变回那条玻璃横条，两样只能要一样。**顺带修**更新与证书页的证书段保存条一直不出来——原来要等卡片滚过一条固定判定线，而证书段只有一张卡，一进页就在线下面十几像素。**升级后刷新页面即可，不用动设置。** |
| v2.2.8 | **修 Trojan+Reality 节点导出到 Clash/mihomo 后连不上**。同一个 VPS 上 VLESS+Reality 能连、Trojan+Reality 能加载却一连就超时——问题在导出：VLESS 会把 Reality 的公钥、短 ID、uTLS 指纹一起写进配置，Trojan 只写了伪装域名，另外三样全丢了，mihomo 于是发普通 TLS 握手被 Reality 服务端当外人转走。现在 Trojan 导出和 VLESS 一样带齐这几样。**升级后重新导出一次 Clash 订阅即可，服务端不用动；用分享链接或 sing-box 格式导出的节点本来就不受影响。** |
| v2.2.7 | **侧栏十二项收成九项，按「查看 / 配置 / 维护 / 设置」四组重排**。原来的「常用」其实不常用，日常操作散在各处；现在要查看的在一组、要改配置的一组、要动手维护的一组。流量和审计合并成一页，页内两个标签切；「更新与证书」也拆成两个标签，更新标签第一张卡就是组件更新。旧书签与链接自动转到合并后的页签，不用重新收藏；界面记住上次停在哪一页和哪个页签，只读账号只看得到自己有权看的页签。**不用动任何设置，升级后刷新即是新导航。** |
| v2.2.6 | **修工作台那条「主机网络可以优化」误报**。它看的是「面板应用过网络参数没有」，不是「BBR 有没有在跑」——一台早就手工调好 BBR 的机器面板没碰过，这条待办就永远挂着，点进去网络参数页只有一句「与当前生效值一致，应用不会改动系统」，体检页却勾着「当前拥塞控制已是 bbr」。现在要「内核支持 + 当前拥塞控制是 bbr + 默认队列规则是 fq/fq_codel」三条全中才不提示，文案也按「面板能不能代劳」分开：不能代劳时指到手动命令，不给点了没反应的按钮。**只影响工作台那行提示，不动系统设置。** |
| v2.2.5 | **修「时钟同步」那一项永远报红**。体检问 `timedatectl` 两个问题（时区是什么、同步了没有），回答按下标的先后取，而它的输出顺序由自己的属性表决定——于是时区被当成同步状态，这一项永久判「未同步」，点「启用时间同步」只会告诉你开关已经是开的。现在按属性名取值，顺序无关；老 systemd 不报同步状态时写「无法确认」而不是报红。同一根因还有一处：「自动对时开关开没开」也依赖过输出形状，老 systemd 上会把自己刚打开的开关读成没打开、再回滚。两处一起改。**只影响体检里那一行结论，不动任何系统设置。** |
| v2.2.4 | **建议升级：sing-box 升到 1.16 时，旧配置会直接起不来**。远程规则集下载要指定走直连，这个字段在 sing-box 1.14 改了写法、1.16 移除旧的——届时上一版生成的配置就是未知字段，启动即失败；而 1.13 及更早又不认识新写法，所以两种不能同时写。这一版按你填的内核版本二选一。**升级后重新导出一次配置并导入**，手上那份不会自己变。另修两处安全面：`data/` 与库文件原来是 0755 / 644，同机任何账号都能读走密码哈希、两步验证密钥与订阅令牌，现在 0700 / 0600（从备份恢复也按这个权限落盘）；所有接口加了 12 MB 请求体上限。边界 KL-10。 |
| v2.2.3 | **建议升级：清掉 31 个标准库漏洞**。`net/http` 的 `MaxBytesReader` 有一处竞态能让服务端 panic，`crypto/x509` 还有若干——都在 Go 标准库，不在面板代码里。修复散在 go1.26.1–go1.26.11，而编译版本从 v0.6.1 起一直是 1.26.0，发版在本机交叉编译，所以每份二进制都带着它们。这一版抬到 1.26.11，可达 0 条、连不可达也是 0。**面板只要面对不可信来源的请求就该升**（公网、或者局域网里不止你一个人用）。另修 `tp ui` 的「内嵌页面」体积量成了磁盘页（自建界面时 217.1 KB 显示成 49 B），`tp ui` 也补进了命令行文档——「升级完还是旧界面」正是它唯一有用的场景。另修弹窗滚动条：内容长的弹窗里那根条原来会从上下两个圆角上穿过去，看着像长到了窗外。 |
| v2.2.2 | **更新时挡住页面的那层换成高斯模糊遮罩**。以前是不透明实底，面板被盖成一块白板，看不出它还在不在；现在底下的侧栏和卡片轮廓都在、内容读不了。更关键的是**键盘也进不去**——遮罩拦得住鼠标，拦不住 Tab，遮盖期间登录页与主界面都设为 `inert`。四个状态各有样子：进行中转圈 + 顶边扫光，完成绿勾（稍停自动回面板），失败红叉（给「刷新 / 再等」），回退琥珀色箭头且文案写「回滚完成」。失败不会自己跳走，只有成功才自动刷新。**从 2.2.1 升上来看到的是旧界面**——跑的是 2.2.1 的前端，更新完刷新一次即新遮罩。 |
| v2.2.1 | **更新面板的等待界面，三条路都接上了**。会换掉面板进程的入口有三处：「面板自更新」卡片、**版本列表弹窗里的「更新」**、面板回滚。上一版只接了第一处，平时点得更多的是第二处——它发完请求等 5 秒就刷新，撞上重启间隙里的 401，掉回登录，等待界面也不出现。回滚那条连凭证都没签发。这一版把这件事收成一条路，三个入口都只调一个函数，并留了在途标记：更新中途页面被刷新或标签页被回收，重新载入时等待层自己接回去。顺带修掉演示页五条永不命中的假路由分支，并加静态检查盯着。**注意：从 2.2.0 升到这一版仍会掉一次登录**，因为跑在你机器上的是 2.2.0 那份前端；想这次就不掉，用「面板自更新」卡片填 release 直链。边界 KL-16。 |
| v2.2.0 | **版本列表不再被一次 403 打死**。那句「获取版本列表失败: HTTP 403」不是面板坏了，是 GitHub 对匿名请求限 60 次/小时、按**出口 IP** 算——一个 NAT 后面的所有设备共用这一份。原来的实现让它必然发生：只走 API、只匿名、**还不缓存**，面板每次加载并发确认四个组件的最新版，一次刷新 4 次请求，60 次约十几次刷新。用完后面板与三个内核一起拿不到列表，界面上只有一句状态码。这一版：①成功结果缓存 5 分钟（改仓库/镜像/Token 立刻作废）；②配额耗尽自动改读 `releases.atom`（不计配额），面板直链按命名规律拼出来，并明说这次没有 sha256；③「组件更新」里可填 GitHub Token（5000 次/小时、按账号，只读权限够），只回 `********`、原样提交占位符=没改；④403 说人话：配额用完写清几点恢复和三条出路，没有配额头的 403 不会被误判成限流。**只有撞过这个错的人才需要动手。** 边界 KL-17。 |
| v2.1.9 | **更新完面板不用再重新登录**。以前点完「下载并更新重启」只能等 5 秒——那 5 秒是猜的，而且页面还停在旧界面，点什么都会失败。重启是 `syscall.Exec`，内存里的会话表整个清空，所以刷新回来必被踢到登录页（这是刻意的安全边界，不是 bug）。这一版不动边界，只给「点更新」这一条路开窄口子：重启前签一张一次性凭证，起来后换回会话，刷新后仍在原来那一页。同时加了一层不可关闭的等待层，用免认证的 `/api/public/info` 轮询新进程版本号（不再数秒数），失败时分开说「二进制换了但重启失败」和「只是还没回来」，两种都给 `tp update --rollback`。凭证 5 分钟过期、一次性、绑当前密码指纹，且只有换票成功才删除（免认证端点不能被垃圾请求打掉真票）。边界：磁盘二进制被外部换掉、守望者自动切换那条路仍会回登录页，已登记 KL-16。 |
| v2.1.8 | **局域网主机名真的能解析了**。上一版说 sing-box 补上 `dns.rules → local` 就修好了局域网主机名，其实只对了一半：那个 tag 叫 `local` 的服务器是 `223.5.5.5` 公网 DNS，公网对 `.lan` 一律 NXDOMAIN。mihomo 侧同理——`fake-ip-filter` 排掉 `*.lan` 只保证名字拿到真实 IP，**问谁解析**从来没管，上游是两个公网 DoH（我向内核 :1053 查 `foo.lan`，Authority 回 `a.root-servers.net`）。这一版在生成页加了「局域网 DNS」：填上路由器地址（如 `10.0.0.1`）重新导出，`nas.lan` 这类名字才解析得出来；留空则产物一个字节都不变。保存时就拒掉域名 / 通配地址 / `127.0.0.1:53`（最后那个是这份配置自己的监听，填了就是 DNS 环）。mihomo 写 `nameserver-policy`，sing-box 加 `tag: lan` 服务器并让四条规则指向它（1.11 走 `address` + `detour: direct`，1.12+ 走 `type: udp` + `server_port`）。**只用 IP 或公网域名、不碰 `.lan` 的人不用动。** |
| v2.1.7 | **同一把尺子回头量旧账**。上一版立的判据是「凡把某类东西写成清单的地方，新增同类实例还要不要改代码」，这一版拿它量**以前修过的问题**，不只量眼前那处。查出一处真缺陷：sing-box 产物解析不了局域网主机名——「`nas.lan` 必须由本地 DNS 回答」这件事，mihomo 靠 fake-ip-filter 排掉 `*.lan`/`*.local` 只做到「不给假 IP」，问谁解析仍丢给公网 DoH（v2.1.8 补上）；sing-box 没有 fake-ip、要显式写 `dns.rules → local`，而那条一直没写，查询落到 `final: remote` 经代理问 DoH，局域网名字必然 NXDOMAIN；配置合法、日志干净，用 IP 又一切正常。现在把「只能本地解析的后缀」（`.local` / `home.arpa` / `.lan` / `.localdomain`）提成一份共享清单，两套产物各按自己的机制派生。另一处盲区：配置漂移只比规则行，嗅探端口 / TUN MTU / 规则顺序都不在内——v2.1.5 真正让 APNs 生效的是嗅探放开全端口，那一版之所以还报漂移只因同时加了一行规则；改为对「固定输入生成的产物」取指纹，任何影响产物的改动都会触发。另把系统直连白名单必然滞后（KL-14）、豁免内容只覆盖实测命名（KL-13）、HTTP/QUIC 仍按端口收窄（KL-12）写清。**用 sing-box 且被局域网主机名困扰过的，重新生成一次配置**；其他人不用动。 |
| v2.1.6 | **同一把尺子又量出三处枚举**。上一版把「端口清单」改成规则之后，我按同一判据把仓库过了一遍——凡是把某类东西写成清单的地方，新增同类实例还要不要改代码。三处还在枚举，其中一处让上一版对部分人无效。①拦截豁免原来按集合 ID 列举，只认「广告域名（通用全量）」；上游「精简」集通过 `include:bytedance @ads` 同样带着 `log.zijieapi.com`，选了它豁免一条不插，App 首屏照样卡——同样的坑，换个勾选框。判据改为读目录里的 `AppLog` 字段，以后新增广告类集合只需填一行。②「隐私优先」「纯净拦截」预设显式拦遥测时不插豁免（这是对的），但原来一声不吭（这是错的）；现在写清「是你勾的、会卡首屏、怎么恢复」。③规则清单与类别表原是两份、靠「记得一起改」维持一致，加规则忘了归类不会报错、只会让体检悄悄漏掉一类；现在规则挂在类上、清单由各类派生、方向由 `expect` 决定，结构上无处可漏。顺带补上演示页漏掉的 APNs 类别并加测试钉住、修掉「依赖嗅探 5223」的过期注释。QUIC / 明文 HTTP 仍按端口收窄，自定义规则集不触发豁免——两条都登记为已知限制。 |
| v2.1.5 | **直连规则不再因为「端口不对」而静默失效**。查苹果设备开着代理待机耗电时，挖出来的不是一个孤立的域名，而是一个通用形状：直连清单里的域名被排除出 fake-ip，DNS 给真实 IP，连接进内核时只剩裸 IP，域名只能靠 SNI 嗅探补回——而 mihomo 的嗅探有**端口门槛**，端口不在名单里就完全不嗅。原来写的是 `443, 8443`，APNs 走 `5223`，那条 `push.apple.com` 的直连规则就一次没生效过：配置合法、内核不报错、日志干净，只有推送长连接一直挂在海外节点上，表现成苹果设备待机耗电加快。端口是对方定的，枚举必然漏，所以这一版把 TLS 嗅探改成 `1-65535`，**对所有被排除出 fake-ip 的域名生效**——内置清单和你在自定义规则里写的直连域名都在内。顺手把 `push.apple.com` 收进内置清单（它是表里唯一「不报错、只是变差」的条目）。明文 HTTP 与 QUIC 仍按端口收窄，理由与剩余边界见 [KL-12](docs/known-limits.md)。验证：真内核 + 真 TLS 服务跑在随机高位端口，走 socks5 用裸 IP 连接，断言 `sniffHost` 等于客户端发的 SNI；把端口改回枚举清单，该用例与 `sniffHost` 一起转红。 |
| v2.1.4 | **广告拦截不再顺手拦死 App：红果那次的修复内置进生成器**。上一版堵完「自定义规则不生效」，我回头问了一句更该问的：用户为什么要自己写那条规则？因为默认预设把 App 的日志上报拦了，而没人会知道「首屏卡住」是广告拦截造成的。所以勾上「广告域名（通用全量）」后，生成器自动把 `DOMAIN-KEYWORD,applog,DIRECT` 与 `DOMAIN-SUFFIX,zijieapi.com,DIRECT` 插在**所有规则集之前**——上游的 `ads-all` 分类把国内 App 埋点和真广告混在一起，埋点被 RST 后 SDK 冷启动同步等首屏事件、退避重试，表现就是首屏一直转圈而 API 全通。三条边界写死在代码里：只在勾了广告拦截时插；插在自定义规则之后、规则集之前（放规则集之后等于没插）；你勾了「遥测 / 数据上报」并 `REJECT` 时一条都不插——那里放行埋点等于替你做决定。两个内核同一份清单、同一位置，`domain_keyword` 过真内核启动验证。生成页常驻显示说明；老配置会显示「落后 2 条」，重新生成即可。验证：11 条断言 + 三组变异全红（禁用插入、挪到规则集之后、去掉遥测判据）。详见[广告拦截不会顺手拦死 App](#广告拦截不会顺手拦死-app)。 |
| v2.1.3 | **自定义规则里四条「写对了但不生效」的路全堵了**。起因是我给红果放行 `DOMAIN-SUFFIX,applog.fqnovel.com`，规则保存了、生成了、应用了，一次没生效——实际域名是 `log5-applog.fqnovel.com`，`log5-applog` 是一个 DNS 标签，连字符不是点，而 `DOMAIN-SUFFIX` 按点边界匹配。顺这条线查出同类四处：① 标准四段写法 `IP-CIDR,…,DIRECT,no-resolve` 被当成策略名整条丢弃；② 前置 `*.` / `.`、`DOMAIN` 带通配符、`DOMAIN-KEYWORD` 带 `*` 都是字面量，永远不命中；③ `IP-CIDR,1.2.3.4` 缺掩码时 sing-box 补 `/32`、mihomo 不补，同一行一边能用一边起不来；④ 这些都只弹三秒 toast，用户下载完根本不知道规则被纠正过。现在能确定意图的直接纠正并说明，纠不了的拒收并说明原因，提示常驻生成结果区，mihomo 产物头部写明规则集格式需要 1.18+（KL-11）。**重新生成一次配置，被纠正的规则会逐条告诉你。** |
| v2.1.2 | **补上两个嗅探盲区，第三条兜底我实测后撤了**。起因：红果短剧/漫剧在 mihomo 旁路由上首开卡第一屏，关代理即正常，而配置、日志、界面全干净。三个缺口都指向「连接的域名信息丢了，只剩 IP 归属可判」：① mihomo 的 `sniffer` 加 **QUIC 嗅探**（此前只嗅 HTTP/TLS，HTTP/3 走 UDP:443 拿不到 SNI）；② sing-box 客户端补 route action **`sniff`**（此前一条嗅探规则都没有），且必须早于任何域名规则。③ `geoip-cn` 的静默失效我原想用内建 `GEOIP,CN` 兜住，加上后先测了失败路径：MMDB 不可用时该规则是 `Parse config error` 直接 fatal，「变慢」会变成「起不来」，于是撤掉，改为反向保护测试。实测 mihomo 1.19.34 与 sing-box 1.11.15 / 1.14.4 均接受新配置并启动，四条变异全红。**升级后要重新生成并导入配置。** |
| v2.1.1 | **把「验不了」和「坏了」分开**。① `verify-release.sh` 先探 `/rate_limit`（自身不耗配额）再判定：真限流记 SKIP + 退出码 2（稍后重跑即可），非限流故障照旧 5 项 FAIL + 退出码 1——限流不再被误当成发布事故，真故障也不会被降级放过（限流时坚持不改用认证通道补查匿名索引，否则会掩盖「匿名列表整条漏掉」那类真实故障）。② sing-box **服务端**产物补真内核 `run` 判活：覆盖 socks / vless-tls / reality / 注入 DNS 四类，变异（证书缺失、detour 指向空 direct）0.06s 报 FATAL，KL-08 转「已验证」。③ 发布门禁第一次在真实发布里跑通，14 项通过 / 0 失败，顺带修掉 label 含空格导致 kernel gate 恒失败的 `ambiguous redirect`。 |
| v2.1.0 | **修复 sing-box 1.12+ 客户端与 momo 产物启动即 FATAL**（`detour to an empty direct outbound makes no sense`）。根因是 DNS 段给本地服务器写了 `detour: "direct"`，而出站表里的 `direct` 是个没有任何选项的空出站；1.12 起 DNS server 自己就是 dialer，不写 detour 即直连，重复声明反而被启动校验拒绝。新格式删掉该字段、旧格式（1.11）保持显式直连（1.11 不写会走 `route.final` 绕进代理，且 1.11 无此校验，已用 1.11.15 实测）。同一个 DNS 段也供 momo 使用，所以 momo profile 一并修好。**这类问题 `sing-box check` 抓不到**（校验在 `start service` 阶段），v2.0.9 用 check 验 momo 因此漏过；本版补两条防线：结构不变量（1.11–1.15 × 四个目标全组合）与真内核 `run` 启动判活。 |
| v2.0.9 | **从「改规则」补到「验证规则」**。① 规则体检脚本 `tp-check.sh`：在跑配置的设备上逐类解析域名，按 fake-ip 归属判定「该直连的进了代理」，再验连通性，异常项附带会坏在哪——「用本机内核校验」只证明配置能加载，不回答分流对不对；兼容 busybox（无 `dig` 退回 `nslookup`、无 `curl` 退回 `wget`），NTP 按端口直连无法用域名判断，改为比对时间偏差。② 规则漂移提醒：保存配置时记面板版本与规则快照（DB v7），列表标「落后 N 条」，点开列出新增/移除的规则原文，重新生成后清零。③ 诊断摘要：一段纯文本含版本、内核路径与配置 sha、规则条数、落后份数，报障直接贴。④ 生成页「关键服务保障」：勾完规则集显示每类被谁覆盖 / 仅内置兜底。⑤ 把「类别」抽成 `systemClasses` 一张表，体检脚本、界面提示、不变量测试全从它派生。顺带修掉体检脚本自身的 bash 3.2 坑（`"$ip（"` 会把中文读进变量名导致展开为空），并加测试钉住。 |
| v2.0.8 | **补真机实测发现的两类漏项；配置管理支持多选批量**。在真机旁路由（OpenWrt + mihomo）上实测 2.0.7 产物：`softwareupdate -l` 查到更新、`git ls-remote` 5/5 成功、18MB Release 3.2MB/s 且字节数一致，主链路都对；测出两条该收未收的规则——① `ocsp.apple.com` / `ocsp2.apple.com` 走代理，装 App / 跑更新会卡「正在验证」或报「无法验证」；② 定位（`gs-loc.apple.com` / `*.ls.apple.com` / `*.ls-apple.com`）走代理会让「查找我的」漂到节点所在国、时区与区域判定跟着错。两类都补进强制直连并按类进不变量测试。配置管理新增复选框与批量操作条：打包下载（zip，同名补序号）、批量删除（一次确认、一条汇总审计、列出前五个名字）、取消选择；全选只作用于当前筛选结果，选择集存内存所以搜索重绘不丢。生成页把「自定义规则」挪到「规则集」之前，与产物顺序一致。验证：全量 `go test ./... -p 1` 绿、新增 `.e2e/configs-batch.js` 17 项零失败、真机 mihomo 1.19.34 `-t` 通过。 |
| v2.0.7 | **规则体系整体排查：按类修，不再逐个补域名**。① 消除单侧静默丢弃：sing-box 的规则注入原先只认 `DOMAIN` / `DOMAIN-SUFFIX`，加别的类型时 mihomo 生效、sing-box 静默不生效；现在自定义规则与两份内置清单共用同一转换函数，无法表达会明确告警。顺带修掉自定义 `GEOIP` 在 sing-box 里拼成 `geosite-<val>` 的真 Bug（provider tag 实为 `geoip-<val>`，有同名 geosite 时静默用错集合、没有时启动 FATAL）。② 直连清单按类补齐：Apple 更新按 `apple-update` 全量 21 条（补上此前漏的 `swcdn` / `gg` / `gsra` / `ig` / `skl` / `gdmf-ados` / `wkms-public`）、新增 Windows 更新/激活/授权（`*.windowsupdate.com` / `activation.sls.microsoft.com` / `licensing.mp.microsoft.com`）、连通性检测改后缀；同时**收窄 OneDrive**——数据面走代理只是慢不是坏，强制直连属越权，现在只强制直连登录/认证。③ 补两类拿不到域名的流量：NTP（UDP 123，没有 SNI，走代理会让系统时间漂移 → TLS 证书随机报错）按端口直连；私有网段补 CGNAT `100.64.0.0/10`（Tailscale 打洞）与组播 `224.0.0.0/4` / `ff00::/8`（mDNS / SSDP / 投屏 / 智能家居发现）。④ 用 `genconfig_invariants_test.go` 把机制钉住：每条直连规则必须同时落到四个位置、直连与代理无交集、`systemProxyCIDRs` 单条不得宽于 `/20`、每个关键类别至少一条（整类被删会红）——以后加域名只需加一行。详见[系统关键服务强制直连](#系统关键服务强制直连不受策略影响)与[规则集的排序语义](#规则集的排序语义容易踩的坑)。 |
| v2.0.6 | **修复 GitHub 偶发打不开 / `git push` 连不上；MediaFire 改直连**。三层原因：① mihomo / sing-box 的 TUN 段没写 `mtu`，取默认 9000，真实链路 1500 下大包被丢且收不到 ICMP 分片通知（PMTU 黑洞），症状正是「网页能开、`git push` / 大文件下载卡死」——现在显式设 1500，momo 取 1420；② `git@github.com` 走 SSH 22 端口、没有 SNI，域名规则对它无效，原先也没有任何 GitHub IP 段，现在补上官方 `meta` 的 git 段（只取 GitHub 自有/独占段，外加实测的 `20.6.7.16/28` 等），放在规则集之后只兜无域名流量；③ GitHub 域名原先只靠勾选 `geosite-github` 或落 `MATCH,PROXY`，用户改成 DIRECT 就直连被墙——新增「境外关键服务强制代理」清单前置在所有规则集之前，覆盖 `github.com` / `githubusercontent.com` / `githubassets.com` / `github.io` / `ghcr.io` 等。MediaFire 加 `DOMAIN-SUFFIX,mediafire.com,DIRECT` 一条后缀全站直连（含 `download####` 下载节点），**不加 IP**：实测它全站在 Cloudflare 共享段 `104.18.213.225` / `104.18.214.225` 上，按 IP 放行会连带把大量 CF 站点直连。实测背景：直连 `github.com` 握手 5 s 无响应，而同时刻 `raw.githubusercontent.com` 可达。 |
| v2.0.5 | **修复配置生成：苹果更新 / Microsoft / OneDrive 登录等系统关键服务走代理失效**。苹果更新域名原先没有任何直连规则（`ruleCatalog` 无 `geosite-apple`），落到兜底 PROXY 后因出口地域判定、QUIC、证书固定而更新失败；OneDrive / 微软登录域名则被办公场景里的 `geosite-onedrive` / `geosite-microsoft` PROXY 规则抢先命中（PROXY 排在 DIRECT 前），经代理出口 IP 触发风控登录不上；fake-ip 又让这些域名拿到假 IP，证书固定客户端直接握手失败。现在内置一份精确域名「系统关键服务强制直连」清单（取自 v2fly `apple-update` / `microsoft` / `onedrive` 分类），在 mihomo / sing-box 两套渲染器里排在所有规则集之前、自定义规则之后，刻意不含 App Store / Apple Music / 游戏等内容服务；mihomo 的 `fake-ip-filter` 与 sing-box 的 `dns.rules → local` 从同一份清单派生（momo 自动继承），避免假 IP 与「DNS 靠代理、流量直连」死锁。规则目录补可选的「Apple 服务」（默认 DIRECT）。详见[系统关键服务强制直连](#系统关键服务强制直连不受策略影响)。 |
| v2.0.4 | **修复流量统计：sing-box 每用户计数恒为 0**。官方 sing-box 的 clash API `/connections` 不输出用户字段，采样器取到空就跳过，导致每个人流量永远是 0；短连接又因 30 秒采样间隔整个丢失。现在按入站 tag 反查归属（仅单用户入站准确，多用户不臆造）、采样缩到 5 秒、实时速率改取内核全局累计差值；UI 与[已知限制](#已知限制与未验证项)里「每用户流量按入站归属采样」那一条如实写明精确到什么程度。xray 内核不受影响。不换内核、不影响组件更新。 |
| v2.0.3 | **配置生成新增 OpenWrt-momo 目标**。产出可直接贴进 LuCI → Momo 的完整 sing-box `config.json`：自带 `dns-in` / `redirect-in` / `tproxy-in` / `tun-in`（`auto_route:false`）与 `fake-ip-dns-server`，DNS 的 A/AAAA 走 fakeip、首条路由 `sniff`；选中该目标时强制 sing-box 且版本 ≥ 1.12。用 sing-box 1.12.25 跑过 `check` 与 `format -w`，真机 OpenWrt 链路未验证（见已知限制）。 |
| v2.0.2 | **修 DNS-01 凭据校验的自相矛盾**。面板一边说接受 `CLOUDFLARE_` / `CF_` 前缀，一边又要求必须出现 `CLOUDFLARE_DNS_API_TOKEN`：填 `CF_DNS_API_TOKEN=…` 得到「缺少 CLOUDFLARE_DNS_API_TOKEN」；全小写的键被判成「不是以 CLOUDFLARE_ 开头」；而 `CLOUDFLARE_API_TOKEN`（Cloudflare 文档最常见、lego 不读）却因前缀对而放行，只在签发时炸。现在改成「名字白名单 + 分组」：组内任写一个、组间都要有（Cloudflare 认 DNS / ZONE token 与「邮箱 + Global Key」共 8 个名字），键统一归一大写，拼错直接说该写哪个名字；值两端的引号与 `Bearer ` 前缀自动剥掉（从 curl 示例复制时最常见）。题外：`cfut_` 开头的令牌是 Cloudflare 新的用户级 API Token 格式，正常 |。DNS-01 的验证方式与凭据在「运维」分组的证书卡里，而唯一能提交它们的「保存设置」在「常用」分组，底部常驻保存条停在证书卡时整条收起、改这些字段也不点亮「未保存」——切成 DNS-01、贴完凭据，眼前没有任何按钮可按，用户以为存上了，实际库里仍是 HTTP-01，直到签发报「泛域名只能用 DNS-01」。现在证书卡自带「保存证书设置」并登记进常驻条与脏点表，保存后凭据框回显 `********`；「一键启用 HTTPS」补上验证方式与凭据（原来只提交三个键，界面切了也写不进库）；「立即签发 / 续期检查」在有未保存改动时先提示它读的是库里的值。e2e `acme-dns.js` 23 → 35 项，变异把证书卡从两张表摘掉会转红 5 条 |
| v2.0.1 | **修 v2.0.0 的一个入口缺失：证书卡片没有自己的保存按钮**。DNS-01 的验证方式与凭据在「运维」分组的证书卡里，而唯一能提交它们的「保存设置」在「常用」分组，底部常驻保存条停在证书卡时整条收起、改这些字段也不点亮「未保存」——切成 DNS-01、贴完凭据，眼前没有任何按钮可按，用户以为存上了，实际库里仍是 HTTP-01，直到签发报「泛域名只能用 DNS-01」。现在证书卡自带「保存证书设置」并登记进常驻条与脏点表，保存后凭据框回显 `********`；「一键启用 HTTPS」补上验证方式与凭据（原来只提交三个键，界面切了也写不进库）；「立即签发 / 续期检查」在有未保存改动时先提示它读的是库里的值。e2e `acme-dns.js` 23 → 35 项，变异把证书卡从两张表摘掉会转红 5 条 |
| v2.0.0 | **ACME 支持 DNS-01：泛域名、以及域名挂在 CDN 后面的机器**。以前只有 HTTP-01，两条硬伤——泛域名 `*.example.com` 在协议层就只能走 DNS-01；域名挂在小黄云后面时 CA 打不到本机 `:80`。现在「验证方式」二选一：HTTP-01（默认，签发时临时占 80）或 DNS-01（**不占任何端口**，可签泛域名，CDN 后面也能用）。服务商收录 6 家（Cloudflare / 阿里云 / DNSPod / GoDaddy / NameSilo / DuckDNS），清单由后端下发，只编进这几家（lego 近两百个 provider 全量引入会把二进制撑大，实测这 6 家 +2.59 MB）；域名支持一条证书多个名字（`example.com, *.example.com`），这才是泛域名的常态——只签 `*.` 时裸域名反而没证书。凭据存库但**接口只回 `********`**，原样提交等于没改：一个 Cloudflare token 能改整个域名的解析再冒充这个站，它不该出现在 DOM、截图和录屏里（变更通知与审计的 diff 同样打码）；凭据框只收该服务商前缀的变量，因为最终会进 `os.Setenv`，放开任意键等于让人写 `PATH=`。泛域名 + HTTP-01、选了服务商没凭据、有凭据没选服务商——这三种组合在保存期就拒，不用等异步签发回一句英文报错。证书目录名做了安全化（`*.example.com` → `certs/wildcard.example.com/`），单域名老路径不变；证书卡片直接给出两个 pem 的完整路径。验证：certmgr 7 条 + api 4 条用例、两处变异各转红，e2e `acme-dns.js` 23 项已进 CI。**DNS-01 未做端到端验证**（本机无公网域名与服务商账号） |
| v1.9.3 | **新建入站可选「节点地址连 IP 还是连域名」**。域名解析到 CDN（小黄云）的机器上，REALITY / 直连 TLS 必须连源站 IP（连域名等于连到 CDN，握手进不来），而走 CDN 回源的 ws+tls 反过来必须连域名（连 IP 绕过 CDN、证书对不上）——一台机器两类入站同时存在，一个全局地址必然写错一半，而且错得安静：链接看着完整、只是连不上。地址因此下沉到入站级（`inbounds.node_host`，迁移 v6，默认空串 = 跟随全局，**老库升级后导出的链接一个字不变**）：三个选项 跟随面板设置 / 用 IP / 用域名；用 IP 预填公网 IP（设置里手填的 `server_ip` > 默认路由探测 > 访问面板用的地址，NAT 机器探测到内网地址时宁可留空）；用域名给出候选（ACME 证书域名 → 节点公开地址 → 打开面板的域名，去重按可信度排）。新增 `GET /api/server/addr` 与设置项「服务器公网 IP」。保存期校验 `0.0.0.0` / `::`、带空格、域名段非法等，粘 `https://node.example.com:443/` 会自动剥掉协议端口路径。入站列表在名字下多一行 `→ 1.2.3.4`；「地址是回环」的提示改为按实际生成的节点判断，不再误报。导出链接 / 订阅 / 配置生成共用 `inboundToNode`，一处生效三处一致。验证：6 条 API 用例 + 2 条 store 用例（含 v5 老库升级），e2e `inbound-addr.js` 24 项已接进 CI |
| v1.9.2 | **xray 版本列表标出与 mihomo 不兼容的版本** + **新增入站自动建用户**。前者：xray ≥ 26.7.11 的 REALITY 默认只接受 26.3.27 以上的客户端，而 mihomo 把客户端版本写死在 1.8.2，升完这家就报 `REALITY authentication failed`，可当时的版本列表只写「↑ v26.x」，看不出会付什么代价。现在每条 release 带 `mihomo_incompatible`，选项后追加 `⚠ 与 mihomo 不兼容`（26.7.11 起标、26.7.10 不标），选中时展开说明（不用 REALITY 就不受影响 + 两条出路），组件表「可更新」徽标也带 ⚠ 并写进 title；判据与「入站自检 → 客户端兼容性」共用同一条版本线，不会一处说别升、另一处还推荐升。后者：新增入站没有任何用户时——入站建好、应用成功、界面一片绿，却导不出链接、订阅是空的——保存时自动建一个用户，名字是 **8 位随机串**（去掉 `l/1/o/0`，因为要被人抄进客户端），保存提示写出这个名字；随机而不是 `<入站名>-user1`，因为导入的配置里 `u1/user1` 满地都是，撞名后内核把它们当同一个人。导入带了用户一律按导入信息建；`clients` 显式传空数组 = 这条入站不要用户（取消勾选「一并创建用户」走这条）；direct / wireguard / 免认证 socks·http·mixed 不建。验证：7 条新用例（含版本线边界、四种无用户协议），两处变异各让 4 条转红；`backups-hostopt.js` 54 → 69 项 |
| v1.9.1 | **修「新建 hysteria2 入站后应用失败、内核停了却不回滚」**——用户报的现象是「无法应用、不报错、内核直接停了」，实际是三层原因叠在一条流水线上，只补任何一层都还会复现。**一是回滚只覆盖校验失败**：`sing-box check` 只校验语法、不 bind socket，所以端口被占、证书读不了、启动即退出这类问题全在 `run` 阶段才暴露，而旧流程此时配置已 `Rename` 就位、旧内核已停，`Restart` 一失败就只剩死局，且没人把旧配置写回去。现在新增启动判活窗口（默认 1.5s，40ms 轮询），窗口内退出即用上一份配置回写并重启，错误文案区分「已自动回滚、服务保持可用」「此前没有可回滚的配置」「回滚写入旧配置失败」三种，前端据此给不同提示——不再一律谎报「运行中的配置未被修改」。**二是端口预检顺序错了**：预检原来放在替换配置之后，等于先断后路再发现问题，现前移到 `Rename` 之前，占用即停、旧内核照常跑。**三是 `RunningCores()` 死锁**：它持着 `m.mu` 又调 `Status()` 重复加同一个不可重入的锁，一旦有内核在跑就永久卡住，这也是「不报错」的来源——请求挂在锁上而不是返回错误；抽出 `statusLocked` 供两者共用，并修掉「僵尸进程被判存活」（进程已退出未回收时 `Signal(0)` 仍返回 nil，新增 `exited` 标记由 `Wait` 置位）。另外两处收口：应用与回滚串行化（`applyMu`），避免并发应用互相覆盖回滚目标；sing-box 渲染前检，hysteria2/tuic/anytls 必须 TLS 且证书、私钥缺一即报出具体字段名，不再等内核启动才吐一句 `initialize inbound`。验证：新增 `TestApplyStartFailureRollsBack`、`TestApplyPortBusyKeepsRunningConfig`、`TestRunningCoresDoesNotDeadlock`（3s 超时防死锁）、`TestStatusFalseAfterExit`、`TestHysteria2PreflightTLS`，并用真实 sing-box 1.14.4 跑通两条链路——正常建 hysteria2 入站应用成功、UDP 端口有监听；人为构造「check 通过、run 立即退出」后应用返回 422、磁盘配置已回退、旧内核仍在跑且端口仍监听。**同版扩 REALITY 握手目标候选**：从 11 个常见大站扩到 30 个，按流媒体 / 游戏 / SaaS / 电商 / 汽车 / 出行 / 新闻航天创意分组，探测上限 16 → 32、并发 6 → 10、总预算 20s，前端候选表与后端解析上限同步 |
| v1.9.0 | **组件更新表重排 + 可更新提示**：组件列不再吃掉全部剩余空间（实测 573px，里面只有「singbox」四个字，「操作」列只剩 175px、下拉 + 一键安装塞不下、按钮被迫换行只露出「一键」）。列宽改成百分比（`table-layout:fixed`），卡片宽度跟着侧栏变（701～1116px）也稳；**二进制路径独立成列**，组件列真正收窄，表格不再在「状态」与「操作」之间留一大块空洞；**新增「可更新」列**，有新版时在「当前版本」后显示 `↑ v1.10.0` 徽标（起点每行一致），已是最新显示「最新」，没法比较显示「—」，只取稳定版。结果存 localStorage、6 小时内不重复问 GitHub（匿名 API 每 IP 每小时只有 60 次请求，没有缓存必然被限流，而限流表现为「可更新」列永远为空）。**操作列**改用 flex：按钮统一 26px 高、同一基线、间距 6px（下拉原来比按钮高 2px）。窄卡片（≤760px）改两行式。顺带修隐患：`/api/components` 的 `a.Pipe`/`a.ProcMgr` 判空（没判空时 panic 会打断整个请求、设置页整块空白） |
| v1.8.1 | **修「切换主题后可读性变差」**——两处都是令牌用错，配色表本身没问题，所以契约测试一直全绿。一是暗色下「今天要处理」的待办标题成了**黑字压深底**（1.31:1，等于看不见）：`.todo-row` 是 `<button>`，只写了 `font:inherit` 没写 `color`，而 UA 样式表给 button 钉了 `color:buttontext`（黑），它不吃 body 的 `--text`；浅色主题下黑字压白底正好没事，一切暗色就露馅。二是实心品牌面写死 `color:#fff`：亮色方案 `--on-acc` 本来就是白，暗色方案 `--on-acc` 却是深色（强调色变浅了），白字压浅绿/青/粉渐变只剩 1.7～2.1:1，主按钮、榜首序号、KPI 图标、登录页两处品牌图标全中，六处统一改 `var(--on-acc)`。顺带把小字真正坐着的面补进配色表：以前只对 `--bg`/`--card`/`--side` 校正 `--muted`，悬停底、斑马纹、代码块、玻璃面板（含 `--glass-hi` 高光）、品牌浅底、语义浅底上的小字实际只有 4.0～4.4:1，现在一起按 4.65:1 收（留 0.15 余量吸收底纹叠加）。验证：新增 `.e2e/theme-contrast.js` 在真浏览器里按「14 组合 × 4 视图」合成实际底色量 WCAG 并单独钉住这两个坑，61 项全绿（修复前 248 处不达标，最差 1.26:1）；Go 侧新增 `TestMutedSurvivesGlassPanels` / `TestBrandFillsUseOnAccInk`，配对从 9 组扩到 21 组，三处变异分别让浏览器与 Go 转红 |
| v1.8.0 | **体检项可一键修复并回退**，顺带收掉两处「形状/对齐不协调」。主机网络体检以前只回答「有没有问题」，修复得自己 SSH 敲命令；现在时钟未同步、文件描述符 soft 过低、conntrack 将满这三项挂上修复按钮——`internal/hostopt/fix.go` 是动作注册表，`APPLY FIX` / `REVERT FIX` 精确确认串（与 `APPLY NET` 互不通用），先记原值到 `data/hostopt-fixes.json`、写完**回读复检**、不符即恢复，记录写不进磁盘宁可撤销这次修复；`RLIMIT_NOFILE` 只动 Cur 不动 Max（Max 降下去非 root 提不回来），`nf_conntrack_max` 翻倍上限 262144 且前缀 `98-` 排在面板 `99-` 之前。界面两条讲究：做不到的项**禁用按钮并写明原因**而不是藏起来（如 fd 被吃到系统级 80% 要调 `fs.file-max`），**回退入口驻留「面板已修复」区而不挂在体检行上**（修完行转绿、行内按钮就该消失，否则还原时找不到入口）。新增 `POST /api/host-opt/fix` 与 `/fix/revert`，`ownerOnly` + 审计 `fix`/`unfix`。**组件更新表**：`td` 默认 nowrap 导致长版本串把「操作」列顶出卡片，改为版本列 `white-space:normal` + `overflow-wrap:anywhere`、操作列 `width:1%`、≤360px 改 `display:grid` 两行式（横向滑动藏按钮不算修好）。**表头形状**：`th:first-child` 由四角全圆改为只圆上面两角（`8px 0 0 0` / `0 8px 0 0`），四张表的接缝缺口一并消失。验证：`fix_test.go` 9 例、`TestComponentTableKeepsActionsVisible` + `TestTableHeaderRoundsOnlyTop`，`backups-hostopt.js` 35 → 54、`layout-check.js` 36 → 49，六项变异全红（其中确认串一次假绿已查明修正），8 个离线 e2e + 真后端首屏 57/0 + 主题生成器 + `deploy/tests` 全绿 |
| v1.7.1 | **修设置页分组条与顶栏的长度/风格不一致**。v1.7.0 的悬浮玻璃漏掉了设置页「常用 / 安全 / 运维」那条：它的左右内边距是 0，玻璃层一开就成了一条通栏白带，里面还嵌着一个灰底胶囊，看着像另一个系统的顶栏。现在分组条与内容卡片共用同一套外壳（等宽、圆角 `--r-lg`、1px 描边、`--float-shadow`、左右 16px 内边距），标签组去掉灰底壳、选中项直接用主色浅底胶囊（与侧栏导航同一套语言）；命令条按内容区口径改成严格等宽（`100% - 56px` / 上限 1184px，窄屏 `100% - 32px`），顶栏、分组条、卡片三者左右边缘落在同一条线上；顺带解决等宽后 961–1180 这一档命令条会被挤成两行的问题——搜索框改为 `flex:1 1 150px` 吃余量、文字单行省略，1080 反而从两行回到一行。参数钉进 `TestSettingsTabsShareCardShell`（三项变异全红），`layout-check.js` 增 4 条按真实坐标的断言 |
| v1.7.0 | **界面改为悬浮玻璃**，并把登录页纳入同一套语言。侧栏与命令条从贴边实色墙改成四边离屏 14px 的独立磨砂卡片（`--float-gap` / `--float-shadow` / `--glass-edge` / `--glass-hi`），body 铺品牌光晕 + 22px 点阵让玻璃真的「有东西可糊」；`--glass` 亮色 .82 白、暗色 .10 白层（暗色面板必须比背景亮一档，否则磨砂等于没做）；命令面板、主题弹窗、设置分组条同材质；悬浮 sticky 命令条吸顶 `top:0`，避免顶上 14px 露出上一张卡片的边角。**登录页**：居中实色小卡改成两栏——左栏 44% 放登录卡片（双向居中），右栏是一整块同材质品牌玻璃面板，填品牌标识、主标题、三条真实能力（意图存库 / 应用前自检 / 每次变更留痕）、三位一体几何图与版本及安全提示，几何图 `flex:1` 吃掉剩余高度，1440×900 到 1440×620 都不空；表单所有 id / `data-act` 与 `#login` 的 `display:flex` 保持不变，窄屏改单列（页头上移、图形收起、不上磨砂），矮窗口 ≤760px 收紧排版。**顺带修掉一个真实缺陷**：登录页原有的 `pop` 入场动画 + 两团 `filter:blur` 无限动画大圆会在 2x DPR 下与 `backdrop-filter` 抢合成层，暗色主题里登录卡片下半截的表单整体不绘制，也是低端 Android 登录页闪白的老来源；现改为静态 CSS 渐变底纹、去掉入场动画。兼容性不放宽：基础规则仍是不透明 `--side` / `--bg` / `--card`，磨砂只在宽屏且内核支持 `backdrop-filter` 时叠加，X5 等老内核自动回落实底；字号、原名与对比度一律不动。验证：参数钉进 `TestFrostedChromeIsGuarded` 与新增 `TestLoginSplitLayoutIsGuarded`（三项变异均报红），`view-restore.js` 增加 16 条浏览器断言量坐标与 computedStyle；`go test ./...`、8 个离线 e2e、真后端首屏 57/0、主题生成器一致性全绿 |
| v1.6.0 | 两件事：**界面按方案 B 真正落地** + **主机优化从「只有 BBR」扩成体检面与参数表**。界面：线框稿只当结构用，尺寸按可读性重定——侧栏 216px、导航 14px、图标 18px、行高 37px，分组恢复「查看 / 配置 / 维护」原名（不再用看/配/维这类简写），品牌区与底部四行（应用配置 / 账号+角色 / 主题外观 / 退出登录）全部带文字；顶栏并进命令条成一行，删掉占小半屏的 Hero，「今天要处理」改回横向胶囊，工作台默认顺序改为 待办 → 流量趋势 → 内核状态 → 快捷操作 → 关键指标 → 用户占比 → 流量排行。规则：导航与分组文字只准用 `VIEWS` 原值，宽度不够就加宽侧栏，不缩字号、不造简称。主机优化：新增 4 项只读体检（时钟同步 NTP、文件描述符 soft/hard 与 file-nr 水位、conntrack 满表、sysctl 覆盖检查——扫 `/etc/sysctl.conf` 与 `sysctl.d/*.conf` 里排在面板之后覆盖同名键的文件）；六个可调参数（cc / qdisc / rmem_max / wmem_max / somaxconn / ip_local_port_range）配「现值 → 目标值」差异预览，写入后**回读 `/proc/sys` 复检**，任一不符整体回滚并写明期望 vs 实测，复检结果落成常驻体检项「面板写入的参数已生效」；确认串改 `APPLY NET` / `REVERT NET`（旧 `APPLY BBR` 仍接受），备份格式扩成参数映射并兼容旧备份；新增系统概览（负载 / CPU / 内存 / 数据盘 / IPv6 / MTU）与纯前端报告导出。实测 1440×900 下 12 条导航不滚动、无裁切；`internal/hostopt` 新增 14 用例（含复检失败回滚、写前拦截、覆盖检查三类文件），`go test ./...` 与四平台编译全绿 |
| v1.5.0 | 从架构上消灭「升级后界面还是旧的」。前三版都在打补丁：页面落盘、标记比对、启动覆盖、响应层回退，四层判断互相兜底，任意一层失效就复现。这一版**去掉产生问题的变量**——页面唯一来源改为二进制内嵌，`data/web/index.html` 不再参与渲染，落盘与回退逻辑整体移除，写盘失败、只读挂载、目录被删都影响不到界面。自定义界面改为显式声明，`tp ui` 改为回答「谁在服务页面」。 |
| v1.4.2 | 把「升级后还是旧界面」剩下的两条漏网路堵死，并给出一条能自证的命令。v1.4.1 的响应层兜底只认「页面带 build 标记且版本不一致」，实测还有两处会漏：**一是无标记的旧内置页**——更早版本落地的 `data/web/index.html` 没有 build 标记，若启动时又写盘失败（只读挂载 / 属主不对 / 目录被删），两道防线同时失效，界面永久停在旧版；现在 `ResolvePage` 会识别「没有标记但明显是内置页」的页面（引用 `/assets/app.js`、含 `cmdbar` / `workbench` 骨架）并同样回退到内嵌页，**无标记且不像内置页的仍原样返回**，自定义 UI 不会被顶掉、CSP 也不变。**二是磁盘页面读不到时 `/` 直接 404**——用户看到的是空白错误页，比旧界面更难判断；现在改为服务内嵌页，它和当前二进制严格对应，是这一层唯一正确的退路。顺带把 `/` 兜底收窄到只服务 `/` 与 `/index.html`：未知路径必须 404，否则 `/assets/写错名字.js` 会拿到 200 + `text/html`，浏览器按 `text/javascript` 解析时静默报语法错。**新增 `tp ui`**：打印运行版本、内嵌页面版本与字节数、磁盘页面标记与修改时间，并直接给出「实际服务的是哪一份」和结论（服务端问题还是缓存问题）；`--json` 供脚本用，`tp ui reset` 显式覆盖磁盘页面为当前版本、先留 `.bak`、并说明无需重启。验证：新增 `internal/webui/resolve_test.go` 五例（无标记内置页回退、自定义 UI 保留、同版本保留、空页面回退、`EmbeddedPage` 返回副本）与 `TestMissingDiskPageServesEmbedded`；变异「删掉无标记回退分支」使 `TestResolvePageFallsBackForUnmarkedBuiltinPage` 转红且报错正文对得上，逐字节还原后 `go test ./...` 与四平台编译全绿；`tp ui` / `tp ui reset` 用临时数据目录实测通过；CI run `42495916939` success |
| v1.4.1 | 修「升级了、界面还是旧的」。根因不止一个：`EmbedIfNeeded` 启动时把 `data/web/index.html` 覆盖成二进制内嵌页面，这步可能失败（目录只读、属主不是面板运行用户、只读挂载），而启动流程只记一行日志就继续服务磁盘旧文件；同时 `/` 只有 `no-cache` 没有内容摘要，反代与浏览器容易继续用旧副本。现在加**两道防线**：`webui.ResolvePage` 在响应层判断磁盘页面带 build 标记且版本与当前二进制不一致时，直接服务内嵌页面，不依赖能否写盘；**无标记的自定义 UI 原样保留**，不会被内置页顶掉、CSP 也不变。`/` 增加内容 ETag（配合原有 `no-cache`），页面变了摘要必变，浏览器与合规反代据此换页；启动日志点名「目录属主/权限或只读挂载」而不是默默失败。验证：新增 `TestStaleDiskUIPageFallsBackToEmbedded`、`TestPageETagChangesWithContent`（旧标记回退、ETag 与 304、内容变摘要变、自定义 UI 不被误伤），变异「撤掉 ResolvePage 回退」后两条断言转红、逐字节还原后 `go test ./...` 全绿；四平台编译通过，CI run `42493817467` success |
| v1.4.0 | 界面按「方案 B：命令工作台」整体重做，把高频动作从十几页里收回来，并让配色真正成套。**命令中枢**：所有页面常驻一条命令条，`Ctrl K`（macOS `⌘ K`）索引全部视图与高频动作，上下键选择、回车执行、Esc 关闭；右侧三个按钮直达新增入站、生成配置、应用配置，动作仍走 `data-act` 事件委托协议、不引入 `eval`，CSP 保持 `script-src 'self'`。**工作台首页**：概览改成七张可折叠、置顶、排序的卡片；「今天要处理」把入站缺失、备份超限、BBR 可优化汇总成可点待办，来源是**注册表式 provider**（任一接口失败不影响其它条目，以后加主机体检项只挂一个 provider，不用改骨架）。布局存 `store.settings` 的 `wb_layout`，后端按卡片 key 白名单校验，另留一份 localStorage 供只读账号与接口失败降级；拖拽之外还有上移下移按钮，键盘与触摸都有等价路径。**瀑布流与悬浮**：桌面用 Grid `grid-row span` 做不等高错落，DOM 顺序 = 视觉顺序 = Tab 顺序，不用 `column-count` 或 `grid-auto-flow:dense`（都会打乱顺序）；960px 以下退回单列，卡片 hover 位移只在桌面生效、触摸只留按下态与焦点环，三层景深 `--elev-0/1/2` 随配色变，系统开启「减少动态效果」时动效全关。**导航降学习成本**：三段分组改为 查看、配置、维护，标签一律不带斜杠；手机底部固定五个高频入口（概览、入站、应用、设置、更多），其余进「更多」抽屉且抽屉内仍按三段排列，备份管理与主机优化保持独立入口。**主题真正成套**：新增 `deploy/build-theme.py`，一张配色表派生 7 套 × 明暗 **14 个组合**的同一组四层令牌（表面 / 品牌 / 语义 / 图表与景深），语义 soft 底色、代码底色、表格斑马纹、焦点环与三层景深都随配色一起变；生成器**自动校正对比度**，浅色方案原先 13 处低于 WCAG AA 4.5:1 的 `muted` 小字与主按钮白字按本色相推到达标，并拆出 `--acc-btn` 专用色，不用为了按钮压暗品牌主色。`theme_contract_test.go` 逐项钉住 14 组合、变量名集合一致、对比度达标与方案之间确有差异，`deploy/tests/theme-generator.sh` 保证 CSS 与生成器同步。**主题弹窗**：7 个小色块换成真实页面缩略图（侧栏、顶栏、卡片、状态点、图表条、八个色值点），新增界面密度（紧凑 / 舒适）与圆角风格（方直 / 默认 / 柔和）两根独立轴；明暗、配色、密度、圆角都由 `boot.js` 在首帧恢复，刷新不跳。验证：`go vet` + `go test ./...` + 四平台编译全绿；新增 `.e2e/workbench-command.js` 51 项（命令中枢键盘链路含视图项跳转、布局落库与刷新恢复、DOM 顺序、14 组主题、密度圆角、320/360/390 三档窄屏与更多抽屉），原有 7 个浏览器脚本全绿（布局 33/0）；五个 `deploy/tests` 桩测全绿；三组变异均转红并逐字节还原，其中「删掉命令面板的视图跳转」一度没转红，查出回归只覆盖动作项路径，补一条只命中视图项（搜索「审计」）的用例后才转红；CI run `42488276591` success |
| v1.3.3 | 把「硬盘莫名变满」和「VPS 要不要开 BBR」一次收进面板，同时把发版链被 CDN 504 坑出来的假失败修干净。**备份管理**：以前只有 `Rotate(keep=7)` 按份数清数据归档，面板版本 `.bak`、内核二进制 `.bak`、配置修订 `.bak` 各写各的目录、从不清理；`<install>/backups` 那条定时备份链路还一直没被统计到。新页统一盘点五处目录，给出总占用、分类小计、磁盘可用，并点明「归档把 `cores/` 下的内核二进制也打包了」这个体积大头；策略按份数 / 总容量 MB / 天数取「或」，全 0 = 不限制，**每个分类 + 分组至少保留最新一份**是硬底线。`GET /api/backups/inventory` 只读盘点并附预演，`POST /api/backups/prune` 在 `dry_run` 或缺 `confirm` 时只预览；前端只传 key，后端重新扫描后按文件名白名单复核，绝不拿 key 拼路径，其它文件 / 子目录 / 符号链接一律不碰。自动清理**默认关闭**，显式开启后启动 10 分钟首查、每 6 小时一次，手动与自动都留审计。诚实边界：systemd timer + `backup.sh` 仍按 `KEEP=7` 自行轮转，面板不改那个脚本，也没改归档打包语义。**主机优化**：`internal/hostopt/` 纯只读体检 7 项（内核 ≥4.9、当前/可用拥塞控制、qdisc、tcp_bbr、容器特征、root），`tc` 用 `LookPath` + 3 秒超时、缺失记 Warn，非 Linux 走 build tag 明确降级，始终给出可复制的手动命令；**默认绝不改系统**，应用/撤销仅超级管理员 + 精确确认串，先备份原值、原子写 `/etc/sysctl.d/99-triune-bbr.conf`、`sysctl -p` 5 秒超时、失败整体回滚，回滚自身失败会明确报「回滚不完整」而不是谎称已复原；容器内 / 非 root / 无 BBR 模块时按钮直接不可用。**发版链**：`verify-release.sh` 公开下载 504 时回退 API asset 通道仍逐字节比对、元数据走 `gh` 认证额度而匿名版本索引强制匿名、403 报「限流」不掐断校验、tag 改比远端与本地一致、新增本地基准自洽；`install.sh` 与面板/内核自更新在所有常规候选挂掉时都走 API asset 直连（仍过 sha256 与 `-version`）；`release.sh --resume` 用 `assets[].digest` 逐份核对，不一致才 `--clobber`；`deploy/tests/` 四个纯离线桩测接进 CI。验证：`go vet` + `go test ./...` + 四平台编译全绿；三组变异（放宽 `.bak` 白名单 7 例红、撤掉越界防线红、去掉 `confirm` 守卫真删 4 份文件）均转红并逐字节还原；新增 `.e2e/backups-hostopt.js` 29 项，原有 6 脚本全绿（期间抓到 320px 下横向溢出 88px，改可换行排版后 `layout-check` 33/0）；`deploy/tests` 23/15/7/13，CI run `42477223958` success |
| v1.3.2 | 收掉刷新最后两处跳变，并把首屏回归搬进 CI。**一是停在「运维」刷新先画一帧「常用」**：`boot.js` 在 `<head>` 同步读 `triune_settings_sect` 打 `data-boot-sect`（白名单 + 非法值回落），CSS 首帧只留目标组并高亮对应按钮；`app.js` 侧 `goto()` 必须同步恢复分组、`setSect()` 在量 `offsetParent` 之前撤掉带 `!important` 的标记，否则会把「被首屏藏住」误判成「当前角色没权限」。**二是切主题整页渐变换色**：`applyTheme()` 先挂 `data-theme-switch` 把全页过渡压成 none（两帧后撤、连点用序号挡旧定时器），主题预览卡首次建 DOM 后只增量改 style/class/textNode.nodeValue。**CI**：`.e2e/` 改逐项白名单，`ci.yml` 新增 `first-paint` job（Playwright 自带 Chromium + 中文字体，先验 demo 一致性，再跑 6 个离线脚本，最后用真后端覆盖 `/api/status` 延迟 / 401 / 网络错误）；`e2e_wiring_test.go` 双向钉住白名单与 workflow 点名，`no_flicker_test.go` 钉住 boot.js / app.js / CSS 三处链路。**发版链**：`release.sh --resume` 先查远端真实状态（草稿 / 缺哪些资产 / tag 指向）再只补缺的步骤，依赖预检前移、根路径取物理路径；新增 `deploy/verify-release.sh` 核元数据、匿名版本索引、tag 一致性与 5 个资产逐字节比对。验证：`go test ./...` 全绿，离线 159 项 + 真后端 57 项浏览器断言全过，四处变异 Go 与浏览器双双转红、恢复后 0 问题，`bash -n` / shellcheck / 中文标点紧跟变量扫描通过 |
| v1.3.1 | 收掉 v1.3.0 首屏剩下的两下闪动：用户反馈「刷新还是会闪，而且颜色主题会先显示默认再跳回正确的主题」。用 `.e2e/first-paint-flicker.js` 把探针插在 `app.js` 内联脚本**之前**读真实 computedStyle 才量出来（等 load 完再看，`initTheme()` 与 `clearBootFlag()` 早把中间帧抹掉了，手工点复现不出来），修复前 13 红 / 13 绿。**一是主题**：`index.html` 第 3 行写死 `data-mode="light" data-scheme="azure"`，`initTheme()` 在 body 末尾才改成用户偏好，而 body 带 background/color transition，深色 / 非默认配色用户每次刷新都看着整页从浅色渐变过去。现在 `boot.js` 在 `<head>` 同步读 `triune_mode` / `triune_scheme`（含旧版 `triune_theme` 迁移表 + 白名单）写到 `<html>`，首帧直接用正确 CSS 变量，app.js 接手后写同一个值不触发过渡；主题与登录态无关，登录页也用同一套配色。非法值回落 light/azure，`__proto__` 这类原型链键用 `legacy && legacy.length === 2` 挡掉，否则写进一个不存在的 scheme 会画出没有样式的一页。**二是动画**：`.view.active` 自带 fadeUp 且 HTML 里概览页写死 `.active`，刷新首帧从 `opacity:0` 淡入；v1.3.0 的 `html[data-boot-view] .view{animation:none}` 只在停在**非概览页**时命中，`triune_view = overview` 这一格正好漏掉。改成「`.view.active` 只负责显示、`.view.active.enter` 才播 fadeUp」，`goto(v, sect, animate=true)` 给主动切页加 `.enter`、`restoreView()` 传 false，`html[data-boot] .view{animation:none!important}` 兜底首屏。**顺序与补播**：`showApp()` 必须先 `restoreView()` 再 `clearBootFlag()`；撤标记后误传 `animate=true` 会补加 `.enter` 再淡入一次，探针在 app.js 之前看不见它，所以脚本额外查接手后的 `animationName` / `.enter`，并保留「主动点导航仍有 fadeUp」正向场景。`theme-color` meta 不参与绘制，由 `applyTheme()` 按 `--bg` 补设。新增 `first_paint_test.go` 钉住两侧白名单 / 迁移表逐项一致与 CSS/JS 链路，`layout_test.go` / `embed_test.go` 断言同步改到 `.enter` / 三参 `goto`。验证：`go test ./...` 全绿；浏览器 `first-paint-flicker.js` 40 项（暗色概览、浅色设置页、旧版主题迁移、非法值兜底、无偏好默认、主动切页正向）+ `view-restore.js` 33 + `bypass-server.js` 14 + `layout-check.js` 33 共 120 项全过；三项变异（恢复旧 CSS 8 红、`goto(v, undefined, false)` 改回 `goto(v)` 10 红、删 boot.js 两行 `setAttribute` 9 红）报错正文都对得上，重建后 40/0 |
| v1.3.0 | 三件「每次用都会碰到」的事。**一是刷新闪两下**：HTML 默认画登录页、等 `/api/status` 往返才切回主界面，紧接着写死带 `.active` 的概览页又盖掉上次停留的页面。现在 `boot.js` 在 `<head>` 同步读本地 token 与 `triune_view`，打上 `data-boot` / `data-boot-view`，CSS 在首次绘制前就藏掉登录页、显示主界面和上次那一页（`goto()` 保存页面、`restoreView()` 恢复、白名单挡非法值、`showApp()` 里顺序必须是先恢复再撤 `!important`）。脚本外置是因为 CSP 是 `script-src 'self'`，内联 `<script>` 会被忽略；配套补 `//go:embed`、`/assets/boot.js` 路由和 demo 生成链。启动时立即显示主界面、后台复核，只有明确 401 才清会话回登录页（网络错误不踢人），401 / 退出都清本地身份，避免过期 token 每次刷新重复闪。伪造 localStorage 只能看到没有数据的空壳，权限仍由服务端判。**二是 TOTP 绑定支持扫码**：生成密钥后直接用项目自带 `qr.js` 在浏览器本地 canvas 画出二维码——`otpauth://` URI 含密钥，不能发给第三方二维码服务；保留复制 URI / 手输密钥两条路，启用成功或关闭 2FA 后清掉二维码与暂存密钥。**三是生成配置新增「绕过节点服务器」（默认勾选）**：主路由 / 旁路由 / TUN 接管全机流量后，客户端连节点服务器本身的那条连接也会被送进隧道形成回环，配置能加载、节点永远连不上且日志无异常。现在自动把节点地址（由「设置 → 公网地址」带出）写成最高优先级 DIRECT 规则：mihomo 在规则表开头插 `DOMAIN,...,DIRECT` / `IP-CIDR,...,DIRECT,no-resolve`，TUN/fake-ip 下把域名加进 `fake-ip-filter`（复制切片不污染全局）；sing-box 在 `hijack-dns` 后紧跟 `domain` / `ip_cidr` 的 `outbound: direct`，并让节点域名在 `dns.rules` 里走 `local` 解析，避免「先连上代理才能解析代理地址」。地址归一化处理端口/IPv6 方括号/尾点/大小写并去重，IPv4 补 `/32`、IPv6 补 `/128`，结果页回显实际生效地址，无可用地址给 warning。开关默认勾但 `genReq.bypass_server` 默认 false，老脚本不带字段时行为不变；参数进保存的 `params`，重新生成不丢规则。验证：`genconfig_bypass_test.go` 8 项 + `genconfig_ui_test.go` + `TestFirstPaintBootGuard` / `TestViewRestoreOnReload`，三处变异（去掉 `restoreView()`、删首屏 CSS、`if q.BypassServer` 改 `if true`）分别转红；`.e2e/view-restore.js` 33 项、`.e2e/bypass-server.js` 14 项浏览器实测，`go test ./...` 全绿 |
| v1.2.9 | 把「应用配置」从页面改成弹窗，「应用 / 修订」退出导航。它是每次改完配置都要走的动作，却做成一个页面：从别的页面点「应用配置」当前页就被换走，回来还得重新找位置——v1.2.8 只把入口做成常驻按钮，`goto("apply")` 这个错误没改。现在点常驻按钮开 `#mApply` 弹窗，在哪个页面点就在哪个页面开，关掉仍在原处；`VIEWS` 里那一项标 `hidden`，「配置」分组只剩外部节点 / 配置生成 / 配置管理。原页面改名「修订与日志」，只留修订历史与内核日志（事后查看才需要页面），从弹窗底部「修订历史 →」进入且自动把内核切到刚操作的那个。预检 / 对比结果就地展开在同一层，不再叠第二层遮罩（手机上两层弹窗互相压住、手势容易串），`mDiff` 弹窗删除；应用成功后关闭弹窗，当前页面不受影响。概览页两个入口同样改为开弹窗；只读账号的三处入口都带 `.need-admin`，由 `body[data-role="viewer"]` 统一藏掉。顺带修演示缺陷：`/api/apply/dry-run` 的 mock 被 `api === "apply"` 先命中（`api` 只取到 `apply`），离线点「预检」一直显示 `undefined`，现在预检分支排在前面。验证：`TestApplyOpensAsModal` 6 条约束 + 5 个变异全红，`TestPinnedApplyButton` 补「必须是 openApply」；`android-scroll.js` 改为断言打开弹窗 + 当前页不变 + 导航无 apply，`layout-check.js` 32 → 33 项，`go test ./...` 全绿；三视口实测弹窗 600/370/300 宽、底部按钮均在视口内、无横向溢出 |
| v1.2.8 | 把「应用配置」的常驻入口补到 PC 上，两端体验对齐。v1.2.7 只做了窄屏：桌面仍是 `.side-apply{display:none}`，「应用 / 修订」埋在「配置」分组第三项，改完配置每次都要翻导航。现在两端共用同一个按钮、同一份 DOM，位置在 `#nav` 之后、`.side-foot`（账号 / 主题 / 退出）之前——侧栏固定高度、只有导航列表自己滚，所以不管导航滚到哪儿、窗口多矮它都在原位，是「常驻」而不是「放在列表里靠翻」。桌面是整宽 38px 渐变按钮、文案「应用配置」（实测 215px 宽）；窄屏 `order:-1` 挪到导航条最左侧、宽度自适应、文案收成「应用」，两个文案用 `.sa-l` / `.sa-s` 按断点切换不靠 JS。已在应用页时降级成浅色「当前」样式，规则从 @media 提到全局，桌面也生效。按钮留在侧栏内不浮在内容上，不挡图表也不用多留空白（右下角 FAB 第一版试过，滚动时正好压在「流量趋势」上，否掉）。验证：`TestPinnedApplyButton` 重写（桌面必须显示且整宽、DOM 夹在 `#nav` 与 `.side-foot` 之间、窄屏必须 `order:-1`），4 个变异全红且同步灌进端到端确认不是只在单测里红；`layout-check.js` 每个桌面视口加 4 条（20 → 32 项），`android-scroll.js` 150 项、`go test ./...` 全绿。另记一笔：`.e2e/` 在 `.gitignore` 里，端到端脚本不进仓库 |
| v1.2.7 | 手机端三处体验修正，桌面布局不变。**一是图表被裁**：「流量趋势」「内核状态」在手机上右侧显示不全，根因不在 CSS 而在 `chartSetup()`——它把画布宽度钉成内联像素值（`style.width = W + "px"`，W 取 `clientWidth || 父宽 || 600`）。容器还没布局时量到 0 就回落到 600，而卡片内宽只有 314px，右边直接被裁掉；再叠加网格子项默认的 `min-width:auto`，整列还会被撑宽。现在宽度交给 CSS（`.chart-wrap canvas{width:100%}`），JS 只按量到的宽度设位图尺寸，量不到就放弃这一轮等切页/缩放的 redraw；`.grid-2`/`.grid-3`/`.kpis` 的子项补 `min-width:0`。**二是导航移到底部**：单手握机时拇指在下方，底部导航 `position:fixed` 贴住屏幕底边，内容区按 JS 量出的 `--nav-h` 让出高度，设置页的常驻保存条跟着抬到导航条上方；顶栏不再 sticky，顶部安全区改由顶栏让开、底部安全区由导航条自己让开。**三是「应用」常驻**：导航一行塞不下 11 个入口，最常用的「应用 / 修订」得横滑去找；把导航条左侧在手机上只剩装饰的盾牌图标让出来，换成常驻的「✓ 应用」按钮——放在导航条内而不是浮在内容上，不挡图表、也不用为它多留底部空白，已经在应用页时降级成「当前」的浅色样式。验证：`.e2e/android-scroll.js` 扩到 390×844 / 360×640 / 320×568 三个视口共 150 项断言（新增图表宽度跟着容器走、导航条贴底、内容让出 `--nav-h`、末张卡片完整露在导航条上方、应用按钮不随导航横滑）；`layout-check.js` 20/20；`go test ./...` 全绿；`layout_test.go` 新增 4 条约束并逐条变异验证（改回顶部导航、内容不留 `--nav-h`、保存条不抬升、图表宽度又钉成像素、窄屏藏起应用按钮，全部变红） |
| v1.2.6 | 修 Android 上「界面闪烁、整页变白、显示不全」。v1.2.5 按「老内核不认新语法」去修，方向错了——出问题的是 Android 17 上的 Edge 和系统浏览器，都是现代 Chromium。真正的成因是**窄屏的滚动模型**：原来窄屏是「`.shell` 固定 `100dvh` + `.main` 内部滚动」，Android 上地址栏伸缩会让 `.shell` 反复改高度，而滚动发生在 `.main` 内部，合成器在重排中途会丢掉一部分栅格 tile——表现就是整页从某一行开始变白、后面的内容不再绘制、底部怎么滑都到不了；桌面没有地址栏伸缩，所以完全看不出来。现在窄屏交还给文档滚动：外壳高度由内容决定、`.main` 不再裁剪，地址栏伸缩不触发任何重排；导航条自己 `sticky` 在顶部，顶栏改 `static`（两条都钉会叠在一起，它只是标题和实时速率）。同时只在窄屏去掉三类容易画不出来的重效果：`.view` 的整页入场动画（整页合成层，切页后一片白）、遮罩的全屏 `backdrop-filter`（弹窗打开瞬间的整屏白闪）、登录页装饰圆的 `filter:blur()`（820px 模糊层，低端机持续重绘）。配套三处：切页把滚动位置归零（文档与 `.main` 两种模型都清，否则从长页切到短页会停在半空）、弹窗打开时锁住页面滚动且关闭时按 DOM 现状重算解除（不用计数，计数漏减会把页面永久锁死）、设置页分组条 `top` 改用 JS 量出的 `--nav-h`。验证：新增 `.e2e/android-scroll.js`，390×844 / 360×640 共 84 项断言（外壳不裁剪、`.main` 不是滚动容器、文档可滚动、滚到底末张卡片完整可见、导航条滚动后仍贴顶、8 个页面都渲染且切页回顶、分组条位置、弹窗滚动锁）；`layout-check.js` 20/20；`go test ./...` 全绿；`layout_test.go` 新增 4 条约束并逐条变异验证（改回内部滚动、顶栏改回 sticky、恢复入场动画、去掉滚动锁，全部变红）。本机没有 Android 真机，结论来自结构性修正与桌面模拟验证 |
| v1.2.5 | 修 Android 上「界面闪烁、显示不全」。目标下限是 Android 微信内置浏览器（X5，Chromium 86）这类老内核——下面每一条在桌面和现代手机上都是完全正常的。**一是不认 `dvh`**：`.shell` 回落到 `100vh`，而 `100vh` 是地址栏收起时的高度，底部一截永远被地址栏盖着；`.main` 又是内部滚动、页面本身不滚，滑也滑不到，表现就是「显示不全」——现在老内核改用 app.js 量出的 `--app-h`，且只在方向变化时重量，不跟着地址栏伸缩实时改高度（那本身就是整页闪烁的成因）。**二是不认 `inset` 简写**（Chrome 87+）：`position:fixed/absolute` 的元素直接没有尺寸，弹窗遮罩铺不满、开关轨道消失，5 处全部改成四边写法。**三是 `backdrop-filter` 缺失时顶栏仍是半透明**：滚动内容从顶栏下面透出来，看着像闪烁、重影；加了不透明底色兜底，移动端干脆关掉毛玻璃（顶栏下面一直在滚，部分 Android GPU 上要整块重绘）。**四是 Android 的 Text Autosizing** 会按内容宽度放大正文字号，卡片被撑破、换行变乱，显式 `text-size-adjust:100%` 关掉。顺带停掉登录页那两个 820/640px 模糊圆的无限动画（低端 Android 上持续重绘）。验证：新增 `.e2e/android-compat.js` 12 项——覆盖 `CSS.supports` 模拟「不支持 dvh」的内核，确认 `--app-h` 写对；再注入等价于 `@supports not` 命中的规则，确认 `.shell` 真的取这个变量、内容区跟着收缩；`layout_test.go` 新增 2 条约束并做变异验证（删兜底块、把四边改回 `inset` 都会红）；`layout-check.js` 20 项仍全绿 |
| v1.2.4 | 手机端按真视口巡检重做可用性，不再只检查「有没有横向溢出」。基线回归 20 项本来就全绿，于是换 390×844 / 320×568 量真实使用：**一是 iOS 输入框自动缩放**——Safari 遇到 font-size <16px 的 input/select/textarea 会放大整页且不缩回，而搜索框、规则集策略下拉、2FA 地址框都带内联字号，窄屏规则必须 `!important` 才盖得住，改完 <16px 归零。**二是小屏弹窗的保存按钮在视口外**——320×568 的「新增入站」操作条超屏 239px，得把整屏表单滚完才找得到；弹窗改用 `dvh` / 满可用高度，底部操作条 sticky 常驻（`box-shadow:0 18px 0 var(--card)` 补住 padding-bottom，滚动时不会从按钮下方露出半截内容）。**三是窄屏导航不跟随**——导航条在 960px 以下是一行横向可滑的入口，切到靠后的页面时选中项整个在视口外，标题变了、导航条还停在左边；现在切页 / 数据加载完 / 缩放时都把当前项滚回可视区。**四是表格被截断却没有任何提示**——列多的表格横向滚动，界面上看不出还能往右滑；只在真能滑时插入「← 左右滑动查看全部列 →」，且必须插在滚动容器**外面**（放里面会被内容一起带走）。**五是没适配安全区**——加 `viewport-fit=cover` + 四边 `env(safe-area-inset-*)`，主屏模式下状态栏不压导航条、Home Indicator 不压保存条和弹窗。另外主要按钮与导航项的触控高度从 27–34px 抬到 34–42px（桌面排版不变），配置生成器的「客户端模式」说明补上端口提示（与导出文件头一致：Clash Verge 默认 7897 会覆盖 7890）。验证：`layout-check.js` 20 项全绿（390 / 360 / 320 无横向溢出、能滚到底），真视口巡检确认表单字号全部 ≥16px、四个弹窗底栏全部可见、当前导航项可见；`layout_test.go` 新增 4 条约束并逐条变异验证（删 `viewport-fit` / 去掉 `!important` / 取消 sticky / 漏掉 goto 里的调用，四条全部变红）。过程中修掉一个自造坑：窄屏媒体查询原本写在 `.overlay/.modal` 定义之前，被后面的同名规则静默盖掉，巡检显示「内距仍是 24px」才发现 |
| v1.2.3 | 五件「配置看着都对、客户端就是连不上」的事，全按真内核 + 真客户端复验。**一是 3x-ui 导入的入站切不到 sing-box**：导入把 xray 的入站顶层字段 `sniffing` / `allocate` 原样存进 settings（这是对的，xray 渲染器要透传），而 sing-box 对未知字段严格校验，`FATAL decode config: inbounds[0].sniffing: json: unknown field "sniffing"` 让「导入 → 想换内核」这条最常见的路径必然 422，报错却看不出是哪个字段、更看不出它是 xray 专属的——现在 sing-box / mihomo 渲染时先摘掉这两个键（`core.StripXrayOnlyKeys`），xray 侧照旧透传。**二是「目标择优」顺带回答 serverNames 该填什么**：REALITY 只接受名单里的 SNI，名单外直接拒握手且两边日志都看不出所以然，而该填哪些取决于 dest 那张证书覆盖了谁——新增 `POST /api/tools/reality-sni` 先按目标自己的名字握一次读证书，把证书里的具体域名与通配符展开逐个**真握手验一遍**（TLS 1.3 + 证书对得上），只返回验过的、被拒的附原因；逐个验不是多余，有些站点按 SNI 分流、不存在的子域会拿到另一张证书。弹窗里可单个加入或全部并入 serverNames。顺带修掉一个会让节点直接连不上的问题：导出链接取 `server_names` **首位**当 SNI，而旧的 `useDest` 在 serverNames 非空时只弹警告，于是「先取 SNI 再使用」会把旧目标的域名留在首位，客户端拿一个当前 dest 证书覆盖不到的名字去握手——现在换目标时摘掉旧 dest 主机名那一项、确保新 SNI 在名单里，首位没被验过就明确提示。**三是新建 REALITY 入站自动生成随机 spiderX**：以前是 4 个固定值的下拉框、默认 `/`，而 `/` 恰好是最好认的指纹；改成可输入 + 「随机」按钮，新建给 `/` + 12 位随机串，保存期仍要求以 `/` 开头。**四是导出的配置会自己说明「服务端没在监听」**：导出的是「客户端该怎么连」，不是「服务端在监听」——入站停用或还是草稿时端口根本没监听，可链接和 Clash 配置看起来完全正常（`security`/`sni`/`sid`/`pbk`/`fp` 一个不少），于是排查一路跑到客户端、防火墙、REALITY 参数上去。现在停用/草稿时把原因写在产物首行（注释行，客户端会跳过）、导出弹窗给醒目警告、入站列表加「未启用」角标。**五是导不出来的节点不再静默消失**：转换失败以前被 `if err == nil` 吞掉，入站用了 mihomo 客户端节点里没有对应表示的传输（`xhttp` / `httpupgrade` / `kcp` / `quic`，3x-ui 里都很常见）时，导出的 YAML 里 `proxies` 是空数组、PROXY 组也是空的，而 mihomo 对空组是硬拒绝（`PROXY: use or proxies missing`）——用户拿到的是一个连加载都加载不了的文件、文件里一个字的原因都没有、界面上只说「已下载」。现在失败节点与原因写进文件头，零节点时 PROXY 组放 `DIRECT` 占位（否则连打开都打不开）并明说「等于直连」，新增 `?format=summary` 让弹窗在**下载之前**就摊开，没有有效用户时也明说。验证：`verify-inbounds.py` 22 场景 + 双内核并存 9 条全过，`verify-reality-link.py` 30 项全过，`verify-mihomo.py` 5 组 28 项全过（`vless+ws` / `vmess+ws` / `ss` / `vless+grpc` 四组真跑 mihomo 经 socks 出网 204；`vless+REALITY` 因为服务端只收 26.3.27+ 客户端而记 SKIP），真机对 `www.amd.com` 的 SNI 收集 12/12 通过、1.3 秒；新增单测 9 条，其中「DIRECT 占位」那条用解析后的 YAML 断言组里的列表而不是文件头文字（变异验证：去掉占位 → 红在「PROXY 组里应是 [DIRECT] 占位，实际 []」）。另记一条**已知限制**：xray ≥ 26.7.11 的 REALITY 服务端不认 sing-box / mihomo 客户端（后者把客户端版本写死成 1.8.2），同一份参数用 xray 客户端 204、换 mihomo 就 `REALITY Authentication: false`——这个差异是单向的（sing-box 服务端两侧都收），所以「Clash Verge 连不上、v2rayN 能连」很多时候要按客户端选内核，而不是继续查参数 |
| v1.2.2 | 修「切换内核时迁一条、断一整个内核」。面板本来就是三个内核同时运行（三个独立进程、三份配置，`RestoreCores` 按「哪些内核有启用入站」逐个拉起），但切换一条入站的实现先 `ProcMgr.Stop(旧内核)`——迁 1 条，旧内核上另外 4 条跟着断；随后的收缩失败又只记 `warnings`、HTTP 照样 200，那 4 条就一直是断的而界面全绿。改成「先收缩、再启动」：旧内核按新状态收缩（迁走那条从配置里消失、端口随之释放），收缩后立刻做健康检查，不通过就中止；旧内核被搬空才 `Stop`；启动目标内核并检查；任何一步失败还原 DB 并把两个内核都恢复成切换前的配置。失败点因此前移——以前是「旧内核已经停了才发现新内核起不来」，现在收缩失败就中止、目标内核一个字节没动。代价说清楚：旧内核仍会重启一次（三个内核都不支持热重载），1~2 秒中断还在，但范围从「全断且可能不恢复」缩到「重启一次、失败必回滚」。文案同步去掉「二选一」的错觉（弹窗写明只迁移选中这条、首页注明各内核独立并存）。验证：单测 2 条 + 变异验证（改回 `Stop` 后分别红在「收缩失败应 422，实际 200」与「旧内核还有其它入站，不该被停掉」）；`verify-inbounds.py` 加「双内核并存」9 条断言，同一变异下只有「未被选中的入站被牵连」一条红；真机 22 + 9 全过。另修 `serve -data ./data`（相对路径）时导入证书的入站起不来——证书路径由 `filepath.Join(dataDir,…)` 拼出来存进 DB，而内核 `cmd.Dir` 被切到 `cores/<内核>`，相对路径就指向了不存在的地方，报 `open …/fullchain.pem: no such file`；现在启动时统一 `filepath.Abs` 一次 |
| v1.2.1 | 两件「升级之后才发现不对」的事。**一是补上 REALITY 握手层的回归**：v1.2.0 那个 bug 能一路绿灯发出去，是因为三层回归全都不覆盖「客户端到底握不握得上手」——单测验「JSON 长这样」、`verify-inbounds.py` 验「内核起得来」、`verify-reality-link.py` 只跑 xray 内核，而 xray 的 REALITY 用 `serverNames` 列表、根本没有 `tls.server_name`，照着 xray 的字段写永远不出错，缝正好开在 sing-box 那一侧。现在该脚本两个内核都跑完整链路（建入站 → 应用 → 读内核实际渲染出的配置做结构断言 → 导出 `vless://` → 按 v2rayN 的方式解析 → 拼真客户端 → 经 socks 出网），断言从 8 项涨到每内核 14/15 项；`xray` 客户端两个内核都测（那是 v2rayN/v2rayNG 的形态），`sing-box` 客户端只测 sing-box 内核（xray ≥26.7.11 的 REALITY 拒老客户端版本，拿它测只会假红）；变异验证：摘掉 `tls.server_name` 重建 → 结构断言、链接 SNI 一致性、两个客户端出网同时红，报的正是用户看到的那两句，还原后 30 项全绿。**二是升级后自动重做渲染产物**：内核是拿磁盘上的渲染产物启动的，而启动时恢复内核这条路刻意不重新渲染，于是面板升到新版、`tp version` 也是新版，行为却还是旧的——v1.2.0 修 sing-box REALITY 时用户升级完节点照样连不上，唯一解法是有人记得去点一次「应用配置」，而界面上所有指标都是绿的。现在每次落盘在旁边记一笔 `cores/<内核>/.rendered.json`（版本 + 内容短哈希 + 时间），启动时比对：版本不同就用当前渲染器重做一遍（走完整应用流水线，配置历史留 `auto: 面板版本变化后重新渲染`、审计以 `system` 身份记录），版本相同一个字不动，渲染结果与磁盘一致则只更新戳、**不重启内核**（小版本升级零中断），任何一步失败只记日志、旧配置继续跑。只比版本不比内容，是因为内容不一致有三种来源——渲染器变了（该重做）、保存了但还没应用（不该在启动时生效）、回滚过（更不该被覆盖），只有版本号能把第一种单独摘出来；回滚因此主动把戳标成当前版本。真内核 A/B：建 sing-box vless+REALITY 入站 → 把产物改回 1.1.9 形态并改戳 → 杀掉面板重启 → `server_name` 自己回来、两个客户端都 204、审计看得到是 system 干的；反向对照（戳保持当前版本再破坏一次）配置原样不动。单测 6 条 + 变异验证，`go test ./...` 全绿 |
| v1.2.0 | 修「sing-box 内核的 REALITY 入站任何客户端都连不上」。症状是内核正常运行、端口正常监听、`sing-box check` 判定合法、面板显示「已启用」，客户端却报 `REALITY: received real certificate`（sing-box 客户端报 `reality verification failed`）——所有能看的指标都是绿的，人只会去反复比对链接里的公钥和短 ID。根因是渲染器少写了一个字段：sing-box 的 REALITY 服务端**必须**有 `tls.server_name`，而面板只写了 `tls.reality{enabled, handshake, private_key, short_id}`；缺了它内核照常起、端口照常听，但**每个客户端都在握手阶段被拒**，服务端日志只有一句 `TLS handshake: REALITY: processed invalid connection`。这个字段只在 sing-box 上存在——xray 的 REALITY 用 `serverNames` 列表，根本没有 `tls.server_name`，照着 xray 的字段写就会漏。取值顺序与导出链接取 SNI 的顺序对齐（`server_names` 第一个 → `server_name` → 握手目标主机名），绝不写空串。实测（sing-box 1.14.4，同一对密钥 / 同一 short_id / 同一握手目标，只改这一项）：不写握手失败、写上 204 通。新增回归 `TestRenderRealityWritesServerName`（三个子场景）并做变异验证。另记一笔测试缺口：`verify-inbounds.py` 对 sing-box REALITY 只验证「内核起得来」，不验证「客户端握得上手」，所以这个 bug 一路绿灯 |
| v1.1.9 | 修「升级之后入站端口依然被占用」。面板换进程有两条路：systemd `restart` 默认 `KillMode=control-group`，内核跟着一起死；但**自更新、二进制守望者、一键脚本换文件走的都是 `syscall.Exec`——只换自己的进程映像，子进程原样留着**。而内核状态只存在内存里，新进程那张表是空的，于是那些内核成了孤儿：继续监听入站端口，面板却认为「内核未运行」，之后每次「应用配置」都死在端口预检（`端口 X/TCP 已被其它程序占用（连接成功）`），面板既停不掉也起不来新的，界面上无解。三层修复：exec 前先 `StopAll`（切过去后由 `RestoreCores` 按磁盘上已渲染的配置拉起来，exec 失败再拉回来）；启动时认出孤儿并清掉（崩溃 / SIGKILL 走这条）；应用配置端口预检失败后先认一遍再重试。判据收紧到「内核二进制路径 **且** 配置路径同时对上」，避免误杀用户手工起的同款内核；Linux 走 `/proc`、macOS 走 `sysctl kern.procargs2`，不依赖 `ps`/`lsof`。另修 `deploy/verify-mihomo.py` 的假绿：出网断言带着 `curl --noproxy '*'`，它会把命令行上显式给的 `--socks5-hostname` 一起废掉，测的其实是本机能不能上网——去掉后才发现 vless+REALITY 那条从来没通过过（xray ≥ 26.7.11 拒 mihomo 的客户端版本，节点参数是对的），现在记 SKIP 并写明原因。新增 `deploy/verify-orphan-ports.py` 真机回归（14 项断言） |
| v1.1.8 | 收掉 REALITY「客户端收到真证书」剩下的两条路。这句报错的真实含义是**服务端没认出客户端**——认不出就原样转发给 `dest`，客户端真收到 dest 的证书，而服务端日志一切正常（`received request … accepted … email: u1`），两边都看不出问题。能让服务端认不出的只有公钥、短 ID、SNI，v1.1.7 已保证导出时公钥由私钥现算，这次补另外两条：保存入站时把 `pbk` 归一化成私钥推导值（表单里那一栏是给人复制去手填客户端的，私钥解不开不动它、已经正确时逐字节不改写）；列表接口也归一化，存量入站不用手动再存一次（只改返回的副本、不落库，`GET` 不该有副作用）；短 ID 以 `short_ids` 为准（残留的单数 `sid` 会顶掉它，导出一个服务端不认的短 ID，症状与公钥不配对一模一样）。新增 `deploy/verify-reality-link.py` 真内核端到端：建入站 → 应用 → 导出 `vless://` → 按 v2rayN 的方式解析 → 只用链接参数拼 xray 客户端 → 经它出网，8 项断言；并做负向对照（公钥改中间一位 → 复现原报错、断言转红），确保它不是「怎么都能过」 |
| v1.1.7 | 两类「看着没问题、实际用不了」一起收。**通知连弹三次**：`select`/`checkbox` 会连发 `click → input → change`，三个委托监听器都派发，动作执行三次、写库三次——改成按事件源控件只认一种事件。**导出的 mihomo 配置连不通**，三个独立成因：REALITY 公钥采信了 settings 里的旧 `pbk`（换过密钥没同步就导出错公钥，客户端报 `REALITY authentication failed` 而服务端日志一切正常，现在一律由私钥现算）；gRPC 服务名丢失（settings 存 `service_name`、转换读 `serviceName`，导出的节点没有 `grpc-opts`）；h2/httpupgrade/xhttp 传输被静默降级成 tcp（客户端映射只认 ws/grpc，不写 `network` 等于 tcp，服务端却在用 xhttp）——现在 h2 落到 `h2-opts`，sing-box 侧补 httpupgrade/h2/quic，表示不出来的明确报「这个传输在客户端里没有对应类型」并区分「协议不支持」与「传输不支持」。另加导出提示：节点地址是回环（`public_host` 没填而用 `127.0.0.1` 打开面板）时说明只有同机能用。新增 `deploy/verify-mihomo.py` 真内核端到端回归：建入站 → 应用 → 导出 → `mihomo -t` → 真跑 mihomo → 经 socks 出网，5 种组合 35 项断言 |
| v1.1.6 | 两处「窗口小就有一部分用不了」：矮窗口下左侧导航滚不动（`.shell` 是 `overflow:hidden` 而导航列没有自己的滚动容器，`#nav` 补 `overflow-y:auto` + `min-height:0`，否则 flex 子项不收缩、只会撑破侧栏）；手机竖屏显示不全的三个独立成因——`100vh` 在手机上比可视区高（底部内容落到地址栏后，改用 `100vh`+`100dvh`）、配置生成页用内联 `grid-template-columns` 写死两列（媒体查询盖不掉，窄屏顶出横向滚动，改 `.frm-2` 类）、顶栏副标题把胶囊与版本号挤成断字（640px 以下收副标题、380px 以下让出版本号） |
| v1.1.5 | 修「所有对话框都无法编辑，敲第一个字就关」：`data-self` 守卫原先只写在 click 里，change/input 各写了一份不带判断的版本，输入事件冒泡到遮罩被当成点了空白区——现在三个事件统一走 `actFrom()`，并加了两条回归测试（派发 `data-act` 的委托必须经过守卫、静态 HTML 不许出现 `${…}`）；顺带修「配置变更对比 → 确认无误，应用」点了没反应。外部节点页不再由前端 `new URL()` 猜协议/地址（vmess/ss 是 base64，猜出来是错的），改由后端实时解析并给失败原因；导入按「同一链接」「同一节点（忽略备注名）」两级去重；节点可改名/换链接，换到已存在的节点 409 |
| v1.1.4 | Reality 两处「填错了不报错、只是连不上」：新建入站自动给 3 个 shortId（16/16/8 位十六进制，可轮换）与 `spiderX: /`，不再默认 `[""]` 放行无短 ID 客户端，且只有新建时生成、编辑不动既有配置；shortIds 非十六进制/奇数长度/超 16 字符、spiderX 不以 `/` 开头改在保存期 400 并点名第几个；握手目标 dest 新增「目标择优」——从本机对每个候选真握手 3 次取中位数，查延迟/TLS 版本/ALPN/证书剩余天数，只谈成 TLS 1.2 判不可用、证书与 SNI 不符给警告且不推荐，点「使用」回填 dest/端口/SNI |
| v1.1.3 | 三件「环境不对却怪配置」的事：规则集可换下载源并可先测再选（镜像按内容 sha256 筛，不看状态码）；本机内核校验显式给 `-d` 并钉住 HOME，只读 rootfs 不再被误报成「内核拒绝配置」；没有域名也能启用面板 HTTPS（自签 ECDSA、SAN 覆盖全部网卡 IP、摊开指纹、自备证书永不覆盖，证书不可用时拒绝明文启动） |
| v1.1.2 | 两类「能存进去但连不上」一起收：保存入站时就拦同端口同协议族冲突（TCP+UDP 共用端口仍放行）；订阅导出的 REALITY 节点补上 `sni` / `sid` / `fp`，只填私钥也能导出（公钥现算），订阅按 UA 给 Clash YAML / sing-box JSON；脚本外置 + 事件委托后 `script-src` 收到 `'self'`；自检新增「客户端兼容性」（xray ≥26.7.11 的 REALITY 拒 mihomo） |
| v1.1.1 | 「升级完成后立刻切换成最新版本」：守望者盯着自己的二进制，换了就自己 exec 过去（一键脚本 / `docker cp` / systemd 没重启都算），同版本最多试 2 次；修 `/proc/self/exe` 的 ` (deleted)` 后缀让第二次更新失败 |
| v1.1.0 | 修掉「更新完还是运行旧版本」：自更新不再跨文件系统 rename 直搬（容器/独立分区必失败），重启失败不再静默，`/api/version` 与设置页直接给出「磁盘版本 vs 运行版本」 |
| v1.0.9 | 修掉「点生成、内核回一句看不懂的话」：本地代理协议（mixed/socks/http）不再被静默跳过、订阅的 proxy-group 名单与 proxies 同源、节点重名自动补序号；生成失败的原因留在页面上 |
| v1.0.8 | 新增只读「出站」页（出站 / 路由 / DNS 三段带来源标注）；外部节点默认不进订阅；mihomo 降为兼容内核、默认不出现在新建入口；修 direct 规则丢 `outboundTag`、Reality 握手检查误报、UDP 入站判定等一批「能存进去但起不来」的问题 |
| v1.0.7 | JSON 只解析入站并逐项回填「新增入站」表单，缺用户自动生成；同批补齐 socks/http/dokodemo-door/wireguard、h2/httpupgrade/xhttp/kcp/quic、内联 PEM、DNS 与路由导入 |
| v1.0.5 | 导入改成 JSON（3x-ui / xray 入站定义）；移除「链接反推入站」；入站表单每项可改，Reality 密钥对可编辑 |
| v1.0.4 | 「最新版本」按 semver 排序（预发布段曾按字符串比，默认选中了旧 alpha）；滚动 tag 用 `updated_at` 兜底 |
| v1.0.3 | 修掉启用/切换内核的各类报错：三内核 9 处渲染错误、3 处静默失败、Reality 密钥自动生成 |
| v1.0.2 | 命令行 `tp` 全套（只读 + 写操作，走 unix socket）；支持加到主屏（PWA）；设置页分组的五个缺口 |
| v1.0.1 | 规则集按推荐策略起手（国内 DIRECT / 广告 REJECT）；设置页分三组 + 常驻吸顶大标签 |
| v1.0.0 | 修掉「更新完打开还是旧版本」；版本号改为次版本/修订号单位数进位 |
| v0.12.0 | 面板版本列表开箱可用；下载镜像可选可测速 |
| v0.11.0 | 内核安装可选分支（稳定/预发布/全部）；主题拆成「亮暗 × 色彩方案」 |
| v0.10.0 | 配置命名保存 + 配置管理页 + 规则标签 |
| v0.9.x | 多管理员与 RBAC、在线会话与登录历史、变更通知、审计日志、Prometheus 指标 |
| v0.8.x | 2FA、忘记密码、CLI、备份加密、防火墙自动放行、连通性自检、二维码 |
| v0.7 – v0.5 | 配置生成器、内核随时互切、全新 Web UI、全组件更新与回滚 |
| MVP – v0.3 | 登录鉴权、入站/用户 CRUD、双模式导入、预检应用、订阅、流量统计 |

### 版本号规则

**次版本、修订号**只用 **0–9**，满 9 进位；**主版本不受限**，可以是两位数：

```
v1.0.8 → v1.0.9 → v1.1.0 → … → v1.9.9 → v2.0.0 → … → v9.9.9 → v10.0.0
```

这样「大版本跳了一级」一眼可见，不用心算 0.12 和 0.9 谁大。主版本不设上限，
是留给真正的里程碑用的——到 `v9.9.9` 之后还能往上走，不用为了凑格式另起炉灶。

进位规则只写在一处——[`deploy/check-version.sh`](deploy/check-version.sh)，
CI 在推 tag 时调用的就是它，避免两边各抄一份正则慢慢长歪。

已发布的历史版本不改号（`v0.12.0` 就留在那儿），规则从下一个发布号开始生效。
`v1.0.0` 就是这么来的：`v0.12.0` 之后按新规则第一个合规号就是它。

```bash
./deploy/check-version.sh v1.0.0          # 校验，不合规会告诉你下一个合规号
./deploy/check-version.sh --next v1.0.9   # → v1.1.0
./deploy/check-version.sh --next v9.9.9   # → v10.0.0
```

发版走 [`deploy/release.sh`](deploy/release.sh)：校验版本号 → 四平台构建 → 生成
`sha256sums.txt` → 打 tag → 推送 → 建 Release，一步到底；`--dry-run` 只构建不动远端。
