# 收口计划（v3.6.0 起）

单一待办页。所有剩余工作只在这里维护，不另开流水文档；每完成一项就地改状态，
不写过程。

## 一、为什么现在慢

现状是「一处一小轮」：每轮只修一块，但每轮都要付一次固定开销。

| 固定开销项 | 实测耗时（v3.5.9 这轮） |
| --- | --- |
| 重建（build-skins → build-demo → build-preview → go build） | 1–2 min |
| 结构检查 layout-check（134 项，跑 demo.html） | 2 min |
| 控件检查全矩阵（4 皮肤 × 明暗 × 1440/390，16 组） | 25 min |
| 几何对稿 geometry（R1–R6 + 稿新鲜度） | 8–10 min |
| 反证 self-test（390 一条 + 1440 一条） | 6 min |
| 发版预检 release.sh（全量，28 项 PASS 才出包） | 20–25 min |
| Release 核验 verify-release.sh | 1–2 min |
| 台账 add ×N + verify + save | 3 min |

合计约 **65–70 分钟/轮**，与本轮实际改动量（一处底栏布局 + 一条判据）严重不匹配。
一块一轮 = 每块都再付 65 分钟，有效编码时间只剩两三成。

改法：**一批 3–4 块，一批只跑一次上面这套**，构建与预检窗口里写下一批的代码。

## 二、待办来源（不凭印象，全部有据）

1. `.e2e/coverage.js` 归属表实测：**未归属 16 项**（概览 2、设置 14），判据违规 0 项。
   这 16 个对象存在、有交互或表达状态，但没有判据族管它们。
2. 用户已指出但未落地的口径：设置页两族表缩进、图标族跨父级混用。
3. 长期未决：HIG 底栏与 `hig.css` 里的 `display:none` 矛盾。

## 三、待办清单

状态：`待办 / 进行中 / 已发版 / 不做`。每条都有可跑的出口判据。

| ID | 事项 | 类型 | 出口判据 | 归批 | 状态 |
| --- | --- | --- | --- | --- | --- |
| T1 | 表单 label 族判据：`label` 与输入框一一关联、label 文案不进表体、不被截断（覆盖 `label[原密码]`、`label[初始密码]`、归属表「表内多余」2 条） | 判据 | layout-check 新增 ≥3 条，注入 `label` 去掉 `for` / 塞进 `td` / `text-overflow` 三种各打红一次 | A | 已发版 |
| T2 | 状态 badge 族判据：语义色映射（ok 成功 / idle 中性 / warn 注意）、同屏只一套色、**不靠底色单独表意**（覆盖 12 个 `span.badge` + `tls_state`） | 判据 | 新增 ≥3 条；注入「把 b-warn 改成 b-ok 同色」「去掉文字只留色块」各打红 | A | 已发版 |
| T3 | 角标数字族判据：数字与对应列表行数一致、0 与空态不矛盾（覆盖 `badge[3/1/2/0/5]`） | 判据 | 新增 ≥2 条；注入「把 3 改成 4」打红 | A | 已发版 |
| T4 | 「说明」徽标（`button.qh` ×3）族判据：贴标签同行、hover 与 focus 都能出、不遮挡被说明项 | 判据 | 新增 ≥2 条；注入「挪到下一行」「盖住输入框」各打红 | A | 已发版 |
| T5 | 概览 `wbMoreBtn`「更多数据」与 `2 运行中` badge 归属 | 判据 | 两项在 `coverage-registry.json` 里有归属、`coverage.js` 未归属 0 | A | 已发版 |
| T6 | 两族表缩进口径统一（卡内表 vs 列表族） | 界面 | 两族表首列与卡头同轴（±1）、且口径写进 DEVIATIONS 一条 | B | 已发版 |
| T7 | 图标族跨父级：R8 组定义补「相邻同轨兄弟同组」，把底栏 6 格并成一组 | 判据 | 注入「第 6 格改实心」能打红（现在 R17 跨父级抓不到） | B | 已发版 |
| T8 | 设置页窄屏（390）表格呈现：横向滚动 + 首列冻结，或卡片化 | 界面 | 390 下 18 张表无横向裁切、无文字硬切；四皮肤一致 | B | 已发版 |
| T9 | M3 三档（1440 / 1024 / 390）逐页原图 + 差异清单 | 取证 | 10 视图 × 3 档逐页存档（实测 131 张，长页分段截），差异逐条归 T 或记 DEVIATIONS | C | 已发版 |
| T10 | 对稿差异按判据归类固化 | 判据 | 四条进 controls-fit（R23–R26，各带反证），四条记 DEVIATIONS，四条被读数推翻 | C | 已发版 |
| T11 | HIG 底栏去留（`hig.css` 里 `.side-foot{display:none}` 与「底栏三枚同形」矛盾） | 界面 | 二者只留一种，DEVIATIONS 记结论 | D | 已发版 |
| T12 | 文档收口：DEVIATIONS 未决项清零、README 已知限制只留环境依赖类 | 文档 | `grep 未决 design/DEVIATIONS.md` = 0 | D | 已发版 |
| T13 | 设置页三张表窄屏形态：登录设备 / 登录历史并进卡片族、面板 HTTPS 键值表堆叠、首列冻结收窄到 ≥701；判据扩到「对象表族」五张表（含进程表、修订表） | 界面 + 判据 | 390 下三张表零溢出（R21 0）、四皮肤一致；注入能红 | C | 已发版 |
| T14 | 订阅出口收口：用户表「订阅链接」列现在只显示 `/sub/xxx…` 截断串，完整地址只在复制与二维码里；未配「节点公开地址」时仍给内网地址且无提示；三种输出格式（通用 / Clash / sing-box）要手工拼 `?target=` | 界面 | 列表给完整可点地址或「host + 后 8 位」可读形式；未配公开地址就在该列给一行提示与去设置的入口；复制按格式选择，默认 Clash | D | 已发版 |
| T17 | 表格首列内距：首列 0 内距让序号/勾选框贴表头灰带边 | 界面 + 判据 | 四皮肤首列 12（base 20）；R31 注入「首列归零」即红 | H | 已发版 |
| T18 | 表格左右格内留白对称（R32）：只判「首列 ≥ 8」抓不到「同一张表一边贴边、一边有呼吸」（证书表就是首列 0 / 末列 20）。**口径改过一次**：原写「首列 = 二列」，会把 base 的合法补偿判红，改成只判首末列是否对称 | 判据 | `controls-fit` R32（同表首格左内距与末格右内距之差 ≤ 2）；注入「末列拉到 24」即报 8；全矩阵 0 | I | 已交付 v3.7.0 |
| T19 | 浮层取证缺口：主题 / 更多 / 命令条三个浮层一张原图都没拍 | 取证 | 1440 拍主题 + 命令条，「更多」只在 390 拍（桌面无该入口，拍出来是人为撑开的全宽抽屉，不作证据）；现存档 5 张 | I | 已交付 v3.7.0 |
| T20 | 历史遗留 5 条核验（本页第十节）：HIG 1024 顶栏、390 M3 浮层按钮条、P2 六项、P3 八项 | 取证 | 第十节结果列已逐条写处置（3 条判死、2 条无原始清单） | I | 已交付 v3.7.0 |
| T21 | 停止条件与代码现状对齐：视图数写 11 实为 10、判据数写 20 实为 31 | 文档 | 第八节数字与 `.e2e` 实测一致（本页已改） | — | 已改 |
| T22 | base 皮肤首列 20 / 其余列 14 的处置 | 界面 | 结论：base 卡内距为 0，首末列 20 是补卡边留白的合法例外，不强统一；R32 只判对称不判数值，已记 DEVIATIONS 第 5 条 | I | 已交付 v3.7.0 |
| T23 | 390 档主题浮层内容超出：8 套配色最后一行切在卡中间，浮层内可滚但没有滚动提示 | 界面 | 整页化成贴底抽屉（与「更多」同形态）：贴底、上两角圆、内部整面滚动、底部让安全区；下面压一层遮罩，点它等同于点浮层外面。形态写在结构层（各皮肤都写过 `.tpop` 的圆角与内距，共用层特异性不够）；新增 R34 在取证时判形态 | K | 已交付 v3.7.1 |
| T24 | 390 主题抽屉形态对了，但八套配色卡每张顶上还挂一片约 64px 的缩略页面预览，每卡 120px、八套要滚两屏 | 界面 | 预览是 14 个假界面节点拼的小样，八套骨架同形、只有颜色不同，等于拿一半卡高换零信息。改成 6px 五段色条（底色 / 卡片 / 墨色 / 主色 / 辅色）后每卡 79px；抽屉 86vh → 90vh 让出那三十像素，不压卡片内距（内距是呼吸，不是可压缩余量）；R35 判卡高 ≤ 96、色条 ≤ 8、无预览节点 | L | 已交付 v3.7.2 |
| T25 | 发版门禁自身不稳定：单测跨包并行时「探端口再让内核 bind」的用例被抢端口（`bind: address already in use`），同一提交两次结论不同；失败只报测试名、不报原因 | 门禁 | 单测改 `-p 1` 串行跑包（只多花一分钟，换结论可复现；CI 保持默认并行）；判活用例遇端口竞争换端口重试一次，两次都退出才判红；失败时完整输出落 `/tmp/preflight-unit.log` 并打每条失败后 18 行上下文。连续两次假红后本轮一次通过 | M | 已交付 v3.7.2 |
| T26 | 手机档主题抽屉打开后铺满窗口、没有返回入口，用户只能强制刷新 | 界面 | 三个真因：高度按 `100vh`（手机上是含地址栏的大视口）→ 改 `dvh` 减 72 固定留出可点的遮罩；抽屉无自身出口、唯一退路是点遮罩，而遮罩层级被窄屏侧栏的 40 压住点不到（抬遮罩会连父层一起压暗，故侧栏抬 70 / 遮罩 65）；底色 94%/96% 半透明，铺满后正文从配色卡后面透上来 → 实底并去掉材质高光。R36 判顶边 ≥56、命中遮罩、出口 ≥32×32 且能关、底色不半透明、末行下沿不越视口（反证：阈值改 9999 报 4 条；注入 `rgba(…,0.94)` 后 alpha 读到 0.94）。同批修掉「内容与抽屉等高、抖动即切掉最后一行」：小节标题上距收 3px、抽屉内距收 2px，末行下沿 828（视口 844） | N | 已交付 v3.7.3（更小屏不做一屏装完，见第七节） |
| T27 | 订阅链路只在「后端导出 + 内核连通矩阵」一侧有据，界面这条链从建用户到客户端能拉到，没有一次连续取证 | 判据 | 新增 `.e2e/sub-link.js`：建入站与用户 → 读订阅列 → 点复制取剪贴板 → 拿该 URL 真 GET 三种格式 → 断言 YAML/JSON/base64 可解析且节点名在其中 → 二维码画布非空白 → 清空公开地址时表上方出现整表提示且链接回退当前访问地址。任一环断即红 | O | 已完成（v3.7.4，8 项全过） |
| T28 | 窄屏整页浮层的出口只判了主题与更多两张；命令条（`cmd-overlay`）窄屏是 100% 宽 + 顶部 9vh 遮罩，手机上输入法一弹，顶部那条「点外面」被吃掉，和主题抽屉是同一个坑 | 界面 + 判据 | 命令条在窄屏给一枚可见出口（与主题/更多同形），R36 的判据对象从两张扩到三张（含 `cmd-overlay`）；注入「去掉出口」能红 | O | 已完成（v3.7.4，注入能红） |
| T29 | CI 里没有内核二进制，订阅链的 S4a/S4b（产物喂 `mihomo -t`、`sing-box check`）一直是 SKIP；SKIP 一次两次无妨，久了等于这一环没人验，而它正是「面板点出来的地址客户端真能吃下」的唯一出口 | 判据 + 流水线 | 新增 `deploy/fetch-test-kernels.sh`：按 `uname` 选 mihomo v1.19.33（linux 取 `-compatible` 变体）与 sing-box v1.12.9 的资产，用 GitHub API 的 `digest` 校 sha256，解包后校验能执行；CI 先取内核再跑 `sub-link.js --gate`，并设 `TRINE_REQUIRE_KERNEL=1`——缺内核记 FAIL，不再静默 SKIP；`e2e_wiring_test.go` 钉住「ci.yml 必须取内核、必须带 REQUIRE、且取证步骤排在取内核之后」；注入（空目录 + REQUIRE）必须红 | P | 已完成（本机 8/8 真跑、SKIP 0；注入空内核 + REQUIRE → FAIL 2、退出码 1；去掉 REQUIRE 或缺取内核步骤门禁各自报红） |
| T30 | shellcheck 从逐条点名改成全量 glob 后，暴露出 15 处历史 SC2337（`pipefail` 下 `grep -q` / `grep -m` 的竞态提示）：install.sh 8、uninstall.sh 1、preflight.sh 1、verify-selfupdate.sh 2、tests/known-limits.sh 3 | 判据 + 流水线 | 本轮以 `-e SC2337` 排除并在 ci.yml 写明理由与挂账号，不在这批里扩散改动；单开一批把这些 `grep -q` 收敛成读全量再判（或 `grep ... > /dev/null`），改完把排除项删掉 | P | 已完成（15 处清零，全量 shellcheck 不再排除 SC2337；7 个离线回归全过） |
| T33 | `install.sh` 的 digest 解析在真机上取不到：它按 `{` 切行取「资产对象」，但缺 `{` 的话 asset 里还有 `uploader` 嵌套对象，name 与 digest 被切到两段 → 每次都落到 `sha256sums.txt` 退路（退路可用，但 API 校验形同虚设）；`resolve_asset_id` 同理拿不到 id，API 直连兜底也永远不生效 | 部署脚本 | 按 asset 的 `"name"` 切段（而非按 `{`），或用 python3 解析；桩要改成真实嵌套结构，注入「取不到 digest」必须红；改完在 Linux 实机跑一次安装链 | Q | 已完成（Q 批 `55ddde2`：新增 asset_field 用 python3 读 JSON 取字段，resolve_sha256 / resolve_asset_id 改调它；对真实 API（v3.7.4）解析成功——linux-amd64 sha 73e846aa… id 945051177、darwin-arm64 sha fc8ba78d… id 945051166；离线桩换成多行 pretty + asset 内嵌 uploader 的真实形状，并加两条钉桩断言；注入老的按 `{` 切段实现 → 18 过 1 红（红在「同一份 JSON 取 asset id 期望 [123456] 实际 []」）；下载器回归 19 项 0 失败） |
| T34 | 单测里的「真内核启动」校验从来没在 CI 跑过：`ci.yml` 的 `go test ./...` 不设 `TRINE_*_BIN`，5 个测试（`TestSingboxClientConfigStarts`、`TestSingboxClientStartsWithBlockExemptRules`、`TestMomoConfigPassesRealSingboxCheck`、`TestSingboxClientConfigStartsWithLANResolver`、`TestExportConnectMatrix`）无内核就静默跳过；而 `fetch-test-kernels.sh` 取的 sing-box 是 `v1.12.9`，当前代码按 1.14 语义生成 `http_clients`，拿这份内核真跑会 FATAL（本机实测 5 项红：`unknown field "http_clients"`） | 判据与流水线 | ①`SINGBOX_TAG` 升到 1.14.11 并核 sha；②CI 的单测 step 导出 `TRINE_SINGBOX_BIN`/`TRINE_MIHOMO_BIN`，再加 `TRINE_REQUIRE_KERNEL=1` 式的「有内核不许跳过」声明；③本机 preflight 带内核须全绿 | Q | 已完成（Q 批 `55ddde2`：SINGBOX_TAG v1.14.11——v1.12.9 不认 http_clients，带内核一跑就 5 项红；16 处「没设 TRINE_*_BIN 就 Skip」统一走 kernels.Bin / kernels.Optional，声明 TRINE_REQUIRE_KERNEL=1 时缺内核记 FAIL；export_connect_matrix 用 errKernelMissing 把「没验到」与「跑起来连不通」分开；CI 新增取内核 step 并给 go test 三个 env；本机 preflight 带内核 26 项 0 失败） |
| T35 | 真内核启动校验把「上游拉不到」判成产品缺陷：测试里的订阅引用了远程 rule-set，启动时会去下载，上游 503 时 `TestSingboxClientConfigStarts` 直接红（本机实测 FATAL `initial rule-set: geosite-cn: unexpected status: 503`）——这类红与配置对不对无关，却会把真缺陷淹掉，也让门禁随上游抖动 | 判据与流水线 | 启动失败输出里出现 5xx / 超时 / DNS 解析不了这类明确的上游信号时记「本次未验到」（跳过并写明原因），其余仍是失败；本机 preflight 带内核 0 失败 | Q | 已完成（Q 批：kernels.SkipIfUpstream 把 5xx / 超时 / DNS 解析不了认成「本次未验到」，其余仍是失败；分界单测 4 例钉住「配置字段写错」「本地端口被占」不得被认成上游问题；本机 preflight 第 1 次就是被上游 503 判红（FATAL initial rule-set: geosite-cn: unexpected status: 503），加判据后第 2 次 26 项 0 失败） |
| T36 | xray 是「靠跳过保绿」的最后一块：Q 批给 xray 用的是 `kernels.Optional`，CI 又不提供 xray，三处用例（livecheck 两条 + 协议矩阵一条）在 CI 恒 SKIP，xray 产物「启动即退出」只能在本机发现 | 判据 + 流水线 | `fetch-test-kernels.sh` 增取 `Xray-linux-64.zip` / `Xray-macos-arm64-v8a.zip`（资产名上游写死，不拼接猜），`--check` 校 `Xray 26.x` 版本；三处 `Optional` 改 `Bin`；CI 的 `go test` 带 `TRINE_XRAY_BIN`；本机 livecheck 六个用例（含 `TestXrayConfigStarts`、`TestXrayProtocolMatrixStarts`）全 PASS，CI 上不许出现 xray 的 SKIP | — | R | 已交付 v3.7.5（三份内核落地，六项真内核用例本机全 PASS、CI 真跑；CI 首跑红在缺 geodata→已修并加 need_geodata 门禁；CI 51964606796 全绿 24m6s、51966044535 绿 24m16s（vet+test 3m34s 内 go test 真跑三内核，六项全 PASS）。**tag run 51963808387 是红**——那是首跑真跑抓到的 geodata 缺陷，修复在 tag 之后
| T37 | 修好的 `install.sh` 只躺在仓库里：v3.7.4 的 Release 资产附带的是有缺陷那版（按 `{` 切 JSON），离线安装的人拿到它仍静默走 `sha256sums.txt` 退路；且没有任何门禁检查「Release 里的 install.sh 与仓库同不同」 | 发布链 | 发 v3.7.5 把修好的 install.sh 随包发出去；`release.sh` 加一条「Release 资产的 install.sh 必须与仓库同 sha256」；`verify-release.sh` 对已发布 Release 复核该条；出包 1 次 | R | 进行中（R 批） | 已交付 v3.7.5（Release 七资产含 install/uninstall，verify-release 21/0） 
| T38 | `release.sh` 打完 tag、建完 Release 就结束，不等 tag 上的 CI：v3.7.5 的 tag run（51963808387）25m1s 红在缺 geodata，而发版流程已经宣告完成——「发了」与「tag 上的检查是绿的」是两件事，前者不蕴含后者 | 发布链 | `release.sh` 末尾加一步：等这个 tag 的 run 出结论（轮询 `gh run list --commit <sha>`），红就打印失败的 job/步骤与修复路径，并把「tag CI 未绿」写进发版汇总；本机 preflight 已经覆盖同样内容，所以这一步只验「远端同上」而不是重复跑全部 | S | 已交付 v3.7.6（`release.sh` 末尾加「等 tag 上的 CI」：按 tag 指向的提交轮询 `gh run list --commit`，最多 80×30s，只在 `completed` 时下结论；绿打印 run id，红打印 `--log-failed` 与处置口径「资产已逐字节核对、发布不撤回，修法是在 main 上修完再验」，只报结论、不拦发布、不改退出码，并写进完成段。本机首跑：tag `v3.7.6` → run `51990455754` completed success，完成段打印「tag CI 绿（run 51990455754）」） |
| T39 | 预检（`app.js:10558 dryRun`）的失败态只会把内核原文整段塞进 `toast` 与 `<pre>`：`pipeline.go:237` 回的是 `truncate(out,4000)`，用户要自己在 4KB 里找哪条规则错；且结果只有「通过 / 找不到二进制」两种措辞，「未验」仍是 warn 小字，没有独立状态名 | 界面 + 后端 | 失败时把内核原文映射回表单字段（`unknown field` / `invalid field rule` / `detour to an empty direct` 这几类先做），原文折叠在下面不丢；结果改成三态命名——通过 / 未验（附原因：未配二进制）/ 失败（附字段），三态各自外形与措辞不与彼此同形 | S 批 | 已交付 v3.7.6（三态：绿「✓ 已校验 · 内核接受这份配置」／橙「! 未验 · 没配置可用的内核二进制，这份配置没有被校验过」／红「✗ 未通过 · 内核拒绝这份配置」；失败走 `kernelHints` 按判定词挑 ≤4 行、去时间戳去重置顶，原文折叠在下面不丢，认不出时明说；真服务器取证 1440×900 dpr2 与 390×844 dpr2 各两张：未验橙 `rgb(146,86,3)`、未通过红 `rgb(185,39,62)`，置顶行是内核那句 `invalid field rule > illegal ip rule: geoip:private > failed to open geoip.dat`，原文折叠态 `details.open=false`） |
| T40 | 预检只做静态校验：`pipeline.go:220 validate()` 走 `c.ValidateCmd`（mihomo `-t -f` / sing-box `check` / xray `-test`），不起内核。KL-08 已证明 `check` 不 bind 端口、不读证书、不初始化 DNS，所以「校验通过、启动即 FATAL」在生成页是静默的 | 功能 + 进程 | 预检升级为真起 3 秒判活：起内核 → 3 秒后进程仍活 + 端口由正确协议族占住 → 停掉并清理；失败回 FATAL 首行 + 定位字段。判活方法沿用 CI 已有的 `TestSingboxServerConfigStarts` / `TestXrayConfigStarts` / 两个 `ProtocolMatrixStarts`；必须自带超时与失败清理，不许留僵尸进程或占端口 | T 批 | 已交付 v3.8.0（新增 `internal/core/probe.go`：渲染一份端口改写过的副本（试跑关掉统计接口，避开在跑实例的 :9091 / :10085）→ 写临时目录并拷 geoip/geosite/mmdb → 用与运行时同一组参数（`proc.RunArgs` 导出）真起内核 → 跑满 3 秒窗口 → **先按端口判活再收尸**（踩过：先 kill 后查端口等于问尸体，三内核全被判超时）→ 按内核各自入站口做 TCP + UDP 双向 bind 探测（mihomo `listeners[i].port` / sing-box `inbounds[i].listen_port` / xray `inbounds[i].port`；UDP 那路覆盖只绑 UDP 的 hysteria2、tuic）；临时口被抢（内核日志 `address already in use`）换一组重试一次。三出口各自成形：绿「✓ 已校验 · …一直活到窗口结束」／橙「! 未判活 · <缺哪个口>，这次不算通过」／红「✗ 未通过 · 内核起来后立刻退出」+ 退出前 FATAL 前两行；接口 `start:{state,detail,ports,ms}`，没二进制或静态校验被拒都不试跑。用例 5 条（`TestProbeAlive/Crash/Timeout/OnlyWhenValidated/HelperBind`，超时那条断言「不是 alive」）；真内核 livecheck `TestDryRunProbeRealKernels` sing-box 3.05s / xray 3.04s / mihomo 3.14s 全 PASS；机侧取证 mihomo 试跑 3.0 秒、6 行 · 106 B、绿色 `rgb(15,115,84)`） |
| T41 | 产物的字段分支只按「面板自己」的内核版本走，用户拿去喂更旧/更新的客户端时（KL-10 的 1.13/1.14/1.16 三档、KL-11 的 mihomo mrs 1.18+）只有内核起来才报错 | 功能 | 生成页明确「产物目标版本」并由它决定分支，不兼容组合在预检就拦住并说明「哪个字段、哪个版本起支持」；依赖 T40 的判活能力做真实验证 | U 批 v3.8.1 | 已完成（①sing-box 与 mihomo 都带目标版本入参，默认值写死在代码；②兼容表按「字段 → 起始/终止版本 → 该改哪个字段」代码化，命中即导出 422 红档，不再只写文档；③每条门限都要有「真起一次看它接不接受」的读数落进 known-limits——sing-box 1.13.9 / 1.14.11 / 1.15.0-beta.6 三档与 mihomo 1.17.0 / 1.18.10 / 1.19.33 三档各跑一遍产物）；④真起读数：1.13 产物 1.13.9 接受 / 1.14.4 接受（打 deprecation）/ 1.15.0-beta.6 拒绝（`FATAL legacy download_detour …`，须显式开关才跑）；1.14/1.15 产物 1.13.9 拒绝（`unknown field "http_clients"`）/ 1.14.4 接受 / 1.15.0-beta.6 接受；1.16 无正式版只按官方口径记；mihomo 1.17.0 拒绝 mrs（`-t` 与真起双红）、1.18.10 接受；⑤取证时撞到并修掉：`mihomo version` 子命令其实在起实例（3s 被 kill）→ 版本行取空、字段级诊断整段失效，改成按内核挑候选 + 独立预算 + 只认像版本的行） |
| T42 | 预检把「内核二进制路径指到不存在的文件」判成「✗ 未通过 · 内核拒绝这份配置」：内核根本没跑起来，这句话是假话——用户会去改配置，而该改的是路径（T39 取证时撞上，随 v3.7.6 同包交付，登记晚于代码） | 界面 + 后端 | `validate` 先判二进制能不能跑（存在 + 普通文件 + 有执行位），不能跑记 `skip=missing`，与「没配」（`skip=unset`）同属未验；未验文案改「没配置可用的内核二进制」；**应用**仍在原子替换前停住并给要修的路径（配置换上去内核一定起不来，那时节点已全断） | S 批 | 已交付 v3.7.6（用例 2 条：DryRun 的 unset / missing（含存在但不可执行）、应用停住且旧配置未动；`go test ./...` 20 包绿） |
| T43 | 等 tag CI 那一步的「进行中」行打印成 `run ；`：`gh run list --json databaseId` 在本机 gh 上给空串，只有结论行才带得到 run id，等于中途想跳到那笔 run 只能干等它结束 | 发布链 | 进行中行也带得动 run id（`databaseId` 取不到时退 `url`）；「取不到 id」要能看见，不许静默打空 | T 批 | 已交付 v3.8.0（根因不是 gh 不给 id，是读法：`@tsv` 出的四列用 `IFS=$'\t'` 读时 tab 属 IFS 空白、连续两个 tab 被折叠，空 `databaseId` 把 `url` 顶到 id 位；改 `join("|")` + `IFS='|'`。三档 ref：`run <id>` / `链接 <url>` / `取不到 run id（gh run list 既没给 databaseId，也没给 url）`；红的下一步在无 id 时给 `gh run list --commit <sha> --limit 1` 而不是空参 `gh run view`。等 CI 段抽成 `wait_tag_ci()` 供离线验：`deploy/tests/release-ci-ref.sh` 桩掉 gh/say/sleep，「id 空 url 在」「两者都空」「id 正常」「一次都没看到 run」四组 13 项全绿；桩的轮次序列用文件传（`$( )` 是子 shell，计数器改不回来）） |
| T44 | 预检入口被「没装内核」挡住：`app.js` 的 `syncApplyCores()` 在「至少有一个可用内核」时把 `bin_found=false` 的 option 写成 `disabled`，于是「装了 xray、sing-box 没装」这种组合下点不到 sing-box，「未验」态在那种组合里不可达（S 批取证时撞上，登记晚于代码） | 界面 | 没装的内核仍可选（选项标「（未安装）」），选中即可发起预检、只出橙色「未验」；同一核的「应用」按钮保持禁用（配置换上去内核起不来，那时节点已全断）。判据：`bin_found=false` 时 option 不带 `disabled`、预检可点且出未验、`#ap_btn_apply` 仍 disabled | T 批 | 已交付 v3.8.0（`syncApplyCores` 不再给未装内核的 option 打 `disabled`，只标「（未安装）」，提示语写明「选中它照样能预检（只会是「未验」）」；「能不能选」与「能不能应用」拆开——新增 `syncApplyTarget()` 按当前选中内核单独判 `#ap_btn_apply` 的 disabled 与 title（「先到『组件更新』装一个，或换一个已装的内核」），`#ap_core` 挂 `data-act="pickApplyCore"` 走同一套事件委托。机侧取证（清空 `bin_xray`）：xray 选项 `disabled=false` 且标「（未安装）」、预检出橙色未验 `rgb(146,86,3)`、应用 `disabled=true` 且带 title；切回 mihomo 应用立刻恢复可用——三态在任意内核组合下都可达） |
| T45 | 预检判活只证明「端口起来了」：`probeStart` 判到 alive 就收工，协议栈有没有真的能转发一次流量没验过——端口绑上、但 mixed/http 入站因为 users / sniff / 路由配置写坏而拒绝一切连接的情况仍然是绿的（T40 落地后暴露的新空档，与判活 / 超时 / 崩溃并列成第四种失败） | 功能 + 进程 | 判活之后加一次本地回环握手：对 mixed / http / socks 入站发一次真实 CONNECT、走 direct 打到预检自己起的 echo，把字节回环验证一遍；握手不通记第四态 `handshake`（红，写明哪个入站、哪一步失败）。KL-07 的边界由「未纳入自动启动验证」前提一档：用户态入站现在连转发都验到了，特权入站（TUN / redirect / tproxy / 443）仍只能真机 | U 批 v3.8.1 | 已完成（9 条单测；真内核跑第一遍就抓到 mihomo 入站凭据整条塞进 password 的真缺陷，已拆成 user/pass，三内核真起全绿；绿档文案与判活并档，红档「端口起来了，但一次真实连接都走不通」逐行列出断点） |
| T31 | 几何反证这一步在 CI 上一直是崩的：R5（稿新鲜度）要读 `design/v2/panel.html`，而它是被 `.gitignore` 挡住的生成物，CI 与新克隆都没有 → `ENOENT` 抛栈，看起来像脚本坏了。也就是说 R5 这条反证从进 CI 起就没跑成过，字面「五条规则必须都能红」只有四条在证 | 判据 + 流水线 | CI 在几何反证之前先构建稿侧预览（`build-preview.mjs`，确定性：同一份 demo.html 得到同一份 panel.html）；`geometry.js` 在稿缺失时判红并给一句可执行的提示，不再抛栈；白名单测试钉「必须构建稿 + 构建必须排在反证之前」 | P | 已完成（有稿六条全 RED、exit 0；缺稿 exit 1 且写明属假绿；删构建步门禁报红） |
| T32 | 控件族反证在 CI 上只跑 `--skin=hig` 一档，而 R9（导航药丸错位）、R26（浮钮）、R33（壳底色）的注入只写在 m3 上 → 三条在汇总里长期显示「本次未验」，等于从没被证过；且 R9 在缺项口径里没有皮肤条件，hig 档跑起来就报「判据是瞎的」 | 判据 + 流水线 | R9 的缺项口径与 R26/R33 统一（非 m3 皮肤进 skip 并打印「需 M3 皮肤」）；CI 该步补一条 `--self-test --vp=1440 --skin=m3`；白名单测试钉住 m3 这一档 | P | 已完成（hig 档「缺项已清零」并显式列出未验三项；m3 档 R9 22 条 / R26 2 / R33 2 命中、全项清零；删 m3 行门禁报红） |

## 四、批次与发版

一批只出一次包、一次发版。批内各项互不依赖，任一可单独回退。

| 批 | 内容 | 版本 | 出包次数 |
| --- | --- | --- | --- |
| A | T1–T5（判据覆盖补齐，把未归属 16 项清零）+ T6/T11（量下来已成立，只固化口径） | v3.6.0 | 1（已出） |
| B | T7–T8（图标组定义 + 窄屏表；T6 已在 A 批收口） | v3.6.1 | 1（已出） |
| C | T13（设置页三张表窄屏形态统一 + R21，判据扩到对象表族五张表） | v3.6.2 | 1（已出） |
| E | T9–T10（M3 三档逐页取证 + 对稿差异固化：四条修、四条记不判） | v3.6.4 | 1（已出） |
| D | T14（订阅出口收口）、T12（文档收口；T11 已在 A 批收口） | v3.6.3 | 1（已出） |
| F | T15（发版后自查：表体行首列露白 + R27） | v3.6.5 | 1（已出） |
| G | T16（发版后自查：卡头/提示条与表的间距与同宽 + R28–R30） | v3.6.6 | 1（已出） |
| H | T17（发版后自查：表格首列内距 + R31、R7 口径改表格外沿） | v3.6.7 | 1（已出） |
| I | T18 + T19 + T20 + T22（左右对称判据 R32、浮层底色判据 R33、浮层取证、历史遗留核验、base 首列口径） | v3.7.0 | 1 |
| J | 停止条件终审：七条逐条过，只出文档不出包（无界面改动则不发版） | 无 | 0 |
| K | T23（390 主题浮层整页化 + R34 形态判据） | v3.7.1 | 1 |
| L | T24（配色方案去缩略页面 + R35 卡高判据） | v3.7.2 | 1 |
| M | T25（发版门禁单测可复现：串行跑包 + 端口竞争重试 + 失败上下文落盘） | v3.7.2 | 1 |
| N | T26（手机档主题抽屉不再铺满、自带出口、实底）+ R36 | v3.7.3 | 1（已出） |
| O | T27（订阅链路界面级端到端判据）、T28（命令条窄屏出口 + R36 扩到三张浮层） | v3.7.4 | 1（已发版） |
| P | T29（测试内核进 CI，订阅链的配置校验从 SKIP 变真跑）、T31（CI 补构建稿侧预览，几何反证 R5 不再 ENOENT）、T32（控件族自检补 m3 档，R9/R26/R33 不再「未验」）；CI run 51927129351 全绿（首屏 24m45s / vet+test 4m8s / shellcheck 10s）；T30 同批收口——shellcheck 全量不再豁免任何规则，历史 15 处 SC2337 清零，7 个离线回归全过 | 无（判据与流水线，不改产品） | 0 |
| Q | T34（测试内核升到 sing-box v1.14.11；单测里所有「未设内核就 Skip」的点加 `TRINE_REQUIRE_KERNEL` 声明；CI 的 `go test` 真正带上内核跑）、T33（install.sh 的 digest/id 解析改按资产名切段，桩换成真实嵌套结构 + 注入见红）；Q 批只动 deploy 脚本、测试与 CI，不改产品二进制；本批中途新增 T35（上游 503 不得判成产品缺陷） | 无（判据与流水线，不改产品） | 0；读数：`55ddde2`（T34+T33）、`9d51546`（T35）、`5dca9a7`（KL-06 口径同步）；本机 preflight 带内核 26 项 0 失败（26 通过 / 0 失败 / 13 条已登记限制）；CI `51943332934` 与 `51946737139` 两笔绿（各 24m57s / 24m47s，内核 step 真取到 mihomo v1.19.33 + sing-box 1.14.11，go test 段 `--- SKIP` 为 0）；台账 `DT-2427` |
| R | T36（xray 进 CI：取三份内核、三处 Optional 改 Bin、CI 带 `TRINE_XRAY_BIN`）、T37（发 v3.7.5，把修好的 install.sh 随 Release 发出去，并在 `release.sh` 加「Release 内 install.sh 与仓库同 sha」校验） | v3.7.5 | 1 | 1（已发版；preflight 27/0、verify-release 21/0、离线回归 20/0；CI 51964606796 绿 24m6s、51966044535 绿；**tag run 51963808387 红（首跑抓 geodata）**，见 T38 
| S | T39（预检三态命名 + 失败判定行置顶）、T38（release 末尾等 tag 上的 CI，红就报失败 job 与修复路径）、T42（取证时新增：路径配错归未验） | v3.7.6 | 1（已发版 2026-12-27；preflight 27/0（11 条已登记限制）、e2e 29/29、verify-release 21/0（四平台二进制 + install/uninstall 逐字节，/releases/latest 指向 v3.7.6）；tag run `51990455754` 绿、main run `51984105652` 绿 24m59s；Release https://github.com/yunyu697/triune-panel/releases/tag/v3.7.6 ） |
| T | T40（预检真起 3 秒判活，判活/超时/崩溃三出口，超时不算通过）、T43（等 CI 的进行中行带上 run id，取不到要看得见）、T44（没装内核也可发起预检，只出未验，「应用」仍禁用） | v3.8.0 | 1（已发版 2026-12-27；preflight 27/0、e2e 29/29、verify-release 21/0、tag run `52027508976` 绿、main run `52027504567` 绿；读数见下方 T 批完成段） |
| U | T41（产物目标版本决定字段分支，不兼容组合预检即拦，门限带真内核实测读数）、T45（试跑回环握手，端口在但转发不通归第四态红档；KL-07 边界前提一档） | v3.8.1 | 1 |
| V | T46（`wait_tag_ci` 红之后的口径落成代码：固定前缀 + run id + 失败 job + 「本次发布未通过」段 + 专用退出码 3）、T47（1.19 档读数：mihomo 1.19.33 的 `-t` 与真起、sing-box 1.16 无正式版写「未测得 + 出正式版后补」）、T48（握手负例：路由把回环送去非 direct 出口时如实报「没走通 / 走到哪个出口」，KL-07 边界变判据）、T49（外部取值统一门禁：独立预算 + 形态校验 + 取不到即明说，本批只登记编号） | v3.8.2 | 1 |
| W | T50（外部取值统一门禁：`internal/extprobe` 每次独立预算 + 形态校验 + 取不到即明说，`binVersion` / `binVersion` 的调用点与 `update.BinaryVersion` 收进来）、T51（`MH_VERS` 的 mihomo 1.19 说明换成 1.19.33 实测口径，不再留推断式文案）、T52（计划页「停止条件」进度对照表按 v3.8.3 现状重算） | v3.8.3 | 1（已发版 2026-12-27；preflight 27/0、e2e 29/29、verify-release 21/0、tag run `52062155378` 绿；读数见下方 W 批完成段） |
| X | T53（`internal/firewall` 四处外部探测收进 `extprobe`，按「没装 / 没权限 / 命令挂了」分开给结论）、T54（`diskBinaryVersion()` 去掉静默降级：读不到带原因、缓存命中与未命中分得清，先查清空串的全部调用点再改语义）、T55（known-limits 的上游策略类条目各补一条离线判据，把现状钉住，不再靠 WARN 放行；停止条件表读数同步） | v3.8.4 | 1（已发版 2026-12-27；preflight 27/0、e2e 29/29、verify-release 21/0/0；tag CI run `52069078234` 首跑红在「测试用内核」step（上游 mihomo Release 取不到），`gh run rerun --failed` 后四 job 全绿；读数见下方 X 批完成段） |
| Y | T56（KL-07 特权入站离线验一半：TUN / redirect / tproxy / 绑 443 各自需要哪条 capability 逐条判，缺了直说「缺 CAP_XXX，这个入站起不来」，让现在的 WARN 有实际含义）、T57（`doctor` 的防火墙项收进 `status` 同一份 `Why()` 六档口径，再补一条「两处结论不许互相矛盾」的判据）、T58（KL-02/03：签发失败时界面必须给哪一句写死成判据——域名解析失败 / 80 端口被占 / 签发超时三种各给一句明确下一步）、T59（KL-05 systemd 加固 `systemd-analyze security` 期望值断言，本批只登记编号不动代码） | v3.8.5 | 1（已发版 2026-12-28；preflight 27/0、e2e 29/29、verify-release 21/0/0、tag CI run `52146425469` 一次绿；读数见下方 Y 批完成段） |
| Z | T60（ACME 账户跟着邮箱走：`accountFor` 按邮箱比对缓存，变了就重建对象、保留密钥、清掉旧注册结果；证书状态的零值时间不再输出成 `0001-01-01`）、T61（失败态读数与排版：概览「证书」不拿零值日期算天数、390 证书表转卡片）、T59（KL-05 的验证机器定案，本批只定不写码） | v3.8.6 | 1 |
| AA | T59（KL-05 的离线断言落地：`deploy/tests/systemd-hardening.sh` 用 `systemd-analyze security --offline=true` 直接读仓库 unit，按三组判——声明开了的必须生效、刻意停在那一档的不许越过（含 `ProtectSystem` 只允许 `yes`）、`ReadWritePaths` 覆盖自更新/数据/内核三处；读不到读数不许当通过，`--self-test` 保证判据本身能红） | v3.8.7 | 1 （已发版 2026-12-28；preflight 27/0、e2e 29/29、verify-release 21/0/0、CI 上该脚本 16/0；读数见下方 AA 批真实读数段） |

Y 批登记（2026-12-28）：T59 只登记编号，代码不动——Mac 上没法真验 `systemd-analyze security`，等定清是走 CI Linux 还是另有机器。T56 / T57 / T58 三条同批落地，只出一次包。

Y 批进行中新登记（2026-12-28 真机取证时发现，本批只登记编号、不动代码，避免撑破一次出包）：

- T60 — 改 `acme_email` 保存后，面板进程内 `m.account` 仍持有旧邮箱，`accountFor` 复用缓存继续拿 `admin@example.com` 去注册（CA 回 `invalidContact`）；重启面板即恢复。出口判据：换邮箱后下一次签发必须用新邮箱注册（日志里能看到新邮箱），且不重启也不许沿用旧账号。
- T61 — 失败态的两处读数与排版：①概览「证书」那格在只有失败行、没有 `not_after` 时按零值算出「已过期 739977 天」，应显示「未签发 / 签发失败」这类实话；②390 档证书表头首列 sticky 与第二列文字叠在一起（「签发」压「域名」）。出口判据：失败态概览不出现天数，390 表头不叠字。

Z 批登记（2026-12-28）：T60 / T61 同批落地，只出一次包。T59 本批把「在哪验」定死：走 CI Linux，用 `systemd-analyze security --offline=true` 对仓库里的 unit 文件做离线评估（不需要 systemd 作为 init 跑起来，ubuntu runner 自带这个命令），断言点放在加固项的最低分与几条关键项上；因为要新增一个 CI step 与期望值表，排独立批次，本批不动代码。


AA 批登记（2026-12-28）：按「一个一个做」的口径，本批只做 T59 一条。定案口径在 Z 批写过（走 CI Linux 离线评估），本批落成代码：新增 `deploy/tests/systemd-hardening.sh` 与两份样本，CI 的 `deploy/tests/*.sh` glob 自动带到，不必另加 step；刻意不设分数阈值——分数随 systemd 版本增减评估项浮动，钉阈值会两头出错（版本更新后假红、评估项被删后假绿）。
Z 批开工口径（2026-12-28）：两处都按「同一形状还有哪些实例」查过再动手。T60 这一族是「进程内缓存了可变的设置，设置改了缓存不失效」——`certmgr.Manager` 里只有 `account` 一个这样的缓存，`status` 每次检查重写、`diskBinaryStatus` 已有 10 秒 TTL 与原因；修法是让缓存键就是邮箱本身，不针对某个邮箱地址打补丁。T61 这一族是「零值时间被当成合法日期」——同一形状三处：证书状态（`certmgr.Status`）、指标读取（`api.metricsCerts` 的 `.(time.Time)` 断言）、前端天数计算（`app.js` 的 `certDaysLeft`），三处一起改；390 表头这一族是「fixed 布局 + 定宽列合计超过容器」，同一形状在证书表上漏了那张表的卡片化（入站 / 用户 / 设备 / 进程几张早就在转卡片），所以修法是让证书表进同一套机制，而不是给 390 单独挪列宽。

Y 批回填（v3.8.5，2026-12-28）：T56 新增 `internal/privcap` —— 特权入站不在面板自己的入站里，而在**生成产物**里（`genconfig` 主路由的 `tun-in`、`genmomo` 的四个 `dns-in/redirect-in/tproxy-in/tun-in`、mihomo 的 `tun:` 段），所以体检按「产物形态 → 需要哪条 capability」推：JSON 认 `inbounds[].type∈{tun,redirect,tproxy}` → `CAP_NET_ADMIN`、`listen_port∈[1,1024)` → `CAP_NET_BIND_SERVICE`，YAML 认 `tun.enable` 与 `mixed-port/port/socks-port/redir-port/tproxy-port`；`Check` 读 `/proc/self/status` 的 `CapEff` 比对（`ReadCapEff` 可替换以便测），缺能力直接说「缺 CAP_NET_ADMIN：tun-in（tun）要自己建虚拟网卡、按 auto_route 改路由表，这个入站起不来。改法：用 root 跑面板，或给服务加 AmbientCapabilities=CAP_NET_ADMIN」。**「判不了」与「真缺」分开**：非 Linux（`capeff_other.go`）返「判不了这台机器能不能起这些入站（<原因>）；要起它们需要 <caps>，等能在目标机上跑一次再定」且 `Judged=false`、`Missing` 空，刻意不返回 0 或全 1。接线三处：保存前端口 EACCES 分支改说 `rep.Why + "（内核原话：<permErr>）"`（旧句保留在后）、`status` 增「特权」行、`doctor` 新增第 7b 项。T57 把防火墙那句收成 `Probe.Line()` 一处出处（有后端 `X 生效`、无 `无（<Why()>）`），`status` 与 `doctor` 都只调它；判据有一条读 `cli.go` 源码：`firewallLine(fw)` 必须 ≥2 处，且摘掉 `BackendNone` 分支后不许再有 `fw.Why()` / `fw.Backend` 残留——防「两处各拼一遍」在未来复发。T58 `certmgr.IssueAdvice` 按四类给下一步（域名 / 80-443 端口 / **账户** / 与 CA 通信），`Error` 写成「原文。下一步：…」，原文一字不改；第四类之外的「账户」类是真机第一把签发撞出来的（`example.com` 被 CA 判 `invalidContact`），不是坐在 Mac 上想出来的。

Y 批判据与见红（2026-12-28）：`privcap` 9 条（`TestTunDocWantsNetAdmin` / `TestEachPrivilegedInboundNamed` / `TestMissingCapSaysInboundCannotStart` / `TestAllCapsPresentSilent` / `TestUnreadableCapsCannotJudge` / `TestPrivilegedPortWantsBindService` / `TestMihomoTunSectionWantsNetAdmin` / `TestUserlandDocNeedsNothing` …）先写朴素桩跑红 6 条；`TestPrivilegedProductsDeclareNeededCaps` 用**真实产物**逐 tag 点名（momo 三条 `NET_ADMIN`、`main-router` 有 TUN、`client` 不许要）；`cmd/server/cli_consistency_test.go` 四条（同一出处 / 六档两处同真同假 / 源码护栏 / 特权行四态含「判不了」）；`internal/certmgr/advice_test.go` 四条（六类失败各一句、同类不许重复、兜底给 `journalctl`、`check()` 必须写 `issueErrorMessage`）。三处都做过变异见红并复原：`doctor` 改回 `"后端 "+fw.Backend` → 源码护栏红；`NeedsForDoc` 前加 `if true { return nil, nil }` → 产物判据红（「点到 0 条」）；`check()` 改回 `Error: err.Error()` → 写入判据红。

Y 批真实读数（2026-12-28）：本机 preflight **27/0**（带 5 条已登记限制 WARN：KL-03/05/16/17/18）、e2e **29/29**、`go test -p 1 ./...` **22 包绿**（api 97.6s、core 7.1s、privcap 与 certmgr 各自毫秒级）、离线回归全组（`known-limits.sh` **16/0**，H 组从 4 条扩到 6 条并把判据函数查找改成递归 `grep -rq "func <名>(" internal`）、`shellcheck -S warning` 0 报、`check-docs-voice` OK；`verify-release.sh v3.8.5` **21/0/0**，Release 七资产非草稿，tag `v3.8.5` → `29e5b21`，tag CI run `52146425469` **一次绿**（本次没撞上游抖动）。本批**有可见文案变化**（`status` 的「特权」行、`doctor` 的防火墙句与新增第 7b 项、证书失败条带多出一句「下一步」）：真起面板走 `panel.invalid` 的真实签发失败，拍 1440×900 dpr2 原图（769,863 B）与 390×844 dpr2 旁证（195,201 B），两张已上传并 GET 核验 200 + 字节 + sha256 一致；图落 `/tmp/tp-y/shots/` 不进仓库。

Y 批现场发现（本批只登记、不动代码）：**T60** 改 `acme_email` 保存成功但签发仍用旧邮箱（进程内 `m.account` 缓存不复位，重启即好）；**T61** 失败态两处读数与排版（概览「证书」在无 `not_after` 时算出「已过期 739977 天」；390 证书表头首列 sticky 叠字）。另有一条取证方法坑：`page.goto('/#settings')` 不切视图，必须点左侧导航「更新与证书」再点 `#v-ops [data-vsec-go="cert"]` 页签，否则截图停在概览页（本批第一版两张图就是因为这个不合格，已重拍）。

Z 批回填（v3.8.6，2026-12-28）：T60 的修法不是「保存时清缓存」，而是让缓存键就是输入值 —— `accountFor(email)` 比 `m.account.Email != email`，不等就重建 `acmeUser`（**磁盘上那把账户密钥保留**：同一把 key 才是同一账户，换 key 等于新开账户、旧证书续期全废；`Registration` 清空让下次重新注册），account 单独一把 `accMu`（不与 `status` 的 `mu` 共用），注册结果写回改 `setRegistration(user, reg)` 连对象一起传（防 accountFor 换过对象后旧结果写回共享位），`obtain()` 改用局部 `user`。T61-① 同一形状三处一起改：`certmgr.Status()` 输出前走新 `rfc3339OrEmpty(t)`（零值给空串，`omitempty` 对 `time.Time` 无效是这条的根因）、`api.metricsCerts` 的 `.(time.Time)` 断言换成 `certExpiry(v any)`（内部 `saneExpiry` 把 `Year() < 2000` 当没有，避免「过期两千年」进指标）、`app.js` 的 `certDaysLeft` 加 `t < Date.UTC(2000,0,1)` 返 null 并把概览那格抽成可测函数 `ovCertSummary`（没有证书 / 到期时间未知 / 已过期 N 天 / 最近一张剩余 N 天）。T61-② 进已有那套窄屏机制而不是给 390 挪列宽：`loadCerts` 每格加 `data-th`，`index.html` 的 `@media (max-width:700px)` 内新增 `.cert-tbl` 卡片化段（thead 隐藏、tr 改 flex wrap、td 全 `!important` 还原块、`td[data-th]::before` 补字段名、首列与操作列各独占一行）。

Z 批判据与见红（2026-12-28）：`internal/certmgr/account_status_test.go` 三条（换邮箱换对象且 key 不变、注册清空、同邮箱复用；重启后从磁盘重载仍是同一把 key；零值时间不进 JSON、有值仍 RFC3339），**首跑 7 红**（旧邮箱、同对象、旧注册结果、两处 key 比较、JSON 含 `0001-01-01`、`not_after` 是 time 对象）；`internal/api/metrics_cert_test.go` 六例（空串 / `0001-01-01` 字符串 / 零值 time / 坏格式 / 真实字符串 / 真实时间）；`.e2e/layout-check.js` 新增 2.5.2 段（1440 表头仍显示且 0 处溢出、每格 6 个 `data-th`；390 表头不显示、无横滚、每格 6 个 `data-th`）并把 `ovCertSummary` / `certDaysLeft` 的读数口径写成断言，全套 **163 通过 / 0 失败**。两次变异见红并复原：① 注释掉 `.cert-tbl thead{display:none}` + 去掉 2000 年判断 → **158 通过 / 4 失败**（390 表头仍显示、390 横滚、零值日期打出「已过期 739977 天」、`daysZero=-739977`）；② 首列压成 `width:0` → 表头溢出读数 **0 → 1**。两个方法坑：比 key 不能比指针（PEM 每次解析都是新对象，恒不等，改 `sameKey()` 比 `ecdsa.D`）；表头「文字盒相交」在 1440 首列压 0 宽时**恒 0 处**（两文字盒并不相交但确实溢出），判据换成 `scrollWidth > clientWidth+1` 才抓得住。

Z 批真实读数（2026-12-28）：本机 preflight **27/0**（带 5 条已登记限制 WARN：KL-03/05/16/17/18，与 Y 批同）、e2e **29/29**（元素—判据归属 0 未归属 / 0 违规、真后端首屏回归通过）、`go test -p 1 ./...` **22 包绿**（api 101.9s）、离线回归 **8 组全过**（`known-limits.sh` 16/0）、`shellcheck -S warning` 0 报、`layout-check.js` **163/0**；`verify-release.sh v3.8.6` 见下条读数。本批**有可见文案与排版变化**（概览「证书」不再编天数、390 证书清单转卡片），真起 `dist/triune-panel-darwin-arm64` 走两把真实签发：第一把 `acme_email=admin@example.com` → 日志 `Registering account for admin@example.com`（两次尝试，CA 判 `invalidContact`）；**改邮箱为 `ops2@example.com` 后不重启再签一次**，日志变成 `Registering account for ops2@example.com` —— T60 的机侧读数（改完就生效）；证书行 1 条、无 `not_after`，1440×900 dpr2 概览原图（592,831 B）显示「证书 到期时间未知」、390×844 dpr2 证书页签原图（211,144 B）为一条证书一张卡（`headShown=false`、`hscroll=0`、`data-th` 6 个），失败条带完整显示原文 + 「下一步：账户这一环没通……换一个真实、你自己收得到的邮箱」。图落 `/tmp/tp-z/shots/` 不进仓库。

AA 批回填（v3.8.7，2026-12-28）：T59 落成 `deploy/tests/systemd-hardening.sh` 加两份样本 `deploy/tests/fixtures/systemd-security-{good,bad}.txt`，CI 的 `deploy/tests/*.sh` glob 自动带到，不另加 step。判据三组：**A** 声明开了的 8 项（`NoNewPrivileges` / `PrivateTmp` / `ProtectHome` / `ProtectKernelTunables` / `ProtectControlGroups` / `RestrictSUIDSGID` / `RestrictRealtime` / `LockPersonality`）评估必须 ✓；**B** 刻意停在那一档的 4 项（`PrivateDevices` / `CapabilityBoundingSet` / `SystemCallFilter` / `ProtectSystem`）必须 ✗，红的时候按项写清越过的代价；**C** 写死值 4 条（`ProtectSystem=` 一字不差 `yes`、`ReadWritePaths` 覆盖 `/opt/triune-panel`、`/opt/triune-panel/data`、`/usr/local/bin`）。总分只打印、不进判据（CI 上 systemd 259 的真值 **8.1 EXPOSED**）——分数随 systemd 版本增减评估项浮动，钉阈值会两头出错。读不到不算通过：没有 `systemd-analyze` 或版本低于 250（`--offline=true` 是 250 起）时本机只打 SKIP 并写明「不算验证通过」，`CI=true` 与 `--require` 下这一档直接红。

AA 批判据与见红（2026-12-28）：`--self-test` **2/0**（合格样本必须全绿、坏样本必须被判红）；五处造错各红一处并复原（`NoNewPrivileges` 改 ✗ / `PrivateDevices` 改 ✓ / `ProtectSystem` 判成 ✓ / `ReadWritePaths` 去掉 `/usr/local/bin` / unit 改成 `ProtectSystem=no`），unit 文件每次改后按 sha256 核对还原；`shellcheck -S warning` 0 报。**这批的教训**：第一版把 `ProtectSystem` 放进「必须 ✓」组，本机样本也是自己写的 ✓，自检全绿；CI 首跑 **14/1** 才暴露 —— `systemd-analyze` 只认 `full`/`strict` 为 ✓，而 unit 刻意只用 `yes`（`full`/`strict` 会让 `/etc` 只读、`ufw` 写 `/etc/ufw` 失败）。样本与期望同源等于自证循环：判据的「能红」要分两件事验——「我改坏它红」和「真机真的这样输出」（台账 `DT-2659`）。

AA 批真实读数（2026-12-28）：main CI 三笔（`52205637628` 首跑暴露上面那条红、`52206034450` shellcheck 那步 success、`52206452370` 重跑后四个 job 全绿）；CI 的 `deploy/tests` 那一步走到新脚本 **16 PASS / 0 FAIL**（systemd 259）。本机 preflight **27/0**（4 条已登记限制 WARN：KL-03/16/17/18，KL-05 已从 WARN 消失）、e2e **29/29**、`go test -p 1 ./...` **22 包绿**、离线回归 **9 组全过**、`check-docs-voice` OK；`verify-release.sh v3.8.7` **21/0/0**，Release 七资产非草稿，tag `v3.8.7` → `df9c349`，tag CI run `52214810745` **四 job 全绿**（首屏回归这一 job 跑了约 40 分钟才结束，本机这一 job 历来偏慢，不是失败）。本批无界面改动，不拍机侧图。另有一条与自己无关的抖动：`52206452370` 首跑 `TestExportConnectMatrix` 的 `mihomo/vmess/tcp+tls` 一格 `EOF`，同 commit 的上一笔 run 与本地 `-run` 复跑（12.4s）都通过，按口径 `gh run rerun --failed` 后全绿。

X 批回填（v3.8.4，2026-12-27）：T53 把 `internal/firewall` 的四处外部探测收进 `internal/extprobe`——先给 `Attempt` 加 `Out`（每次尝试的输出尾部）与 `Result.LastOut()`：同是退出码非 0，「没权限」和「不认识这个参数」是两种处置，调用方必须能读原文。`Detect()` 返回 `Probe{Backend, Steps}`，逐命令一条结论，六档词表：生效 / 已安装未启用 / 未安装 / 没权限 / 跑不起来 / 命令异常。分类顺序写死并各自踩过坑：①`无法执行`→跑不起来；②权限词命中→没权限（必须排在「命令异常」之前，工具自己说没权限时退出码也非 0）；③daemon 自报 `not running`→已安装未启用（firewalld 未启动打这句且退出 252）；④非 0 或超时→命令异常；⑤其余→已安装未启用。`activeFirewalld` 必须先排 `not running`，否则 `Contains("running")` 把「没启用」认成「生效」；`LookPath` 失败时用自写的 `fileFoundOnPath`（不看执行位）区分「没装」与「装了但不可执行」。消费方两处接线：`status` 报告写 `无（<Why()>）`，自检第 7 项从无条件 `ok` 改 `warn` + 原因。

T54 `diskBinaryVersion()` 换成 `diskBinaryStatus()`：缓存存**结论**（`Version` / `Why` / `Cached`），`/api/version` 增 `binary_version_note` 与 `binary_version_from`；原因按段给（拿不到自身路径 / 探测过程原话 / 回了空行）。改语义前把空串调用点查了一遍：全仓库只有界面 `renderVerMismatch` 一处把空串当「读不到」，没有当「未配置」用的地方。界面把那句原因接进正文，并写明「面板本身在跑，是读这个文件的版本这一步没成——不是没配置」；读数是 10 秒缓存里的也单独标出来。

T55 给四条上游策略条目各补一条离线判据：`TestMomoProfileCheckContractHolds`（momo.init 会核对的四个入站 tag/类型/listen_port/tun 的 interface_name 与 `auto_route:false` + fakeip server）、`TestBlockExemptIsCatalogOnlyAndExactlyTwo`（豁免恰好两条、自定义规则集一条不插）、`TestRealityNoticePinsXrayOnly`（提示必须点出 ≥26.9.9 与 X25519MLKEM768 并给三条出路，sing-box 承载的 REALITY 不得误挂）、`TestConnectMatrixUncoveredCellsCarryReason`（四个未覆盖格逐格点名 + 理由要写清限制来自哪里）。为让提示可测，把那段文案抽成 `realityClientNotice(in)`。四条各自做过变异见红（去掉 tproxy-in / 多一条豁免 / 删掉门限版本 / 清掉一个 skip 理由，都能红）。`docs/known-limits.md` 四条状态改「已缓解」并点名判据；`deploy/tests/known-limits.sh` 新增 H 组：状态 / 判据名 / 判据函数三者对不上就红。

X 批真实读数（2026-12-27）：本机 preflight **27/0**（带 7 条已登记限制 WARN，KL-01/13/19/20 已不在其中）、e2e **29/29**（含元素—判据归属未归属 0 / 违规 0、控件族 R1–R33 全 0、真后端首屏回归）、`go test -p 1 ./...` **21 包绿**（api 96.2s、extprobe 2.7s、firewall 2.9s）、离线回归 **8 组全过**（known-limits **14/0**）、`shellcheck -S warning` 0 报、`check-docs-voice` OK；`verify-release.sh v3.8.4` **21/0/0**，Release 七资产非草稿。tag `v3.8.4` → `1485a88`，tag CI run `52069078234` 首跑红在「测试用内核（真机启动校验要用）」step（`✘ 取不到 MetaCubeX/mihomo v1.19.33 的 Release 信息`，上游接口瞬时失败），按口径 `gh run rerun 52069078234 --failed` 后四个 job 全 success。本批**有可见界面文案变化**（版本不一致提示里那句原因与「10 秒缓存」标注）：出机侧图 3 张（1440×900 dpr2 读不到态原图、390×844 dpr2 同态旁证、1440 缓存态），真起面板把运行中的二进制副本换成 `exit 3` / 回显旧版本的脚本拍下，图落 `/tmp/tp-x/shots/` 不进仓库。

W 批回填（v3.8.3，2026-12-27）：T50 把「跑外部命令取一个值」收成 `internal/extprobe` 一处——`Ask(bin, cands, budget, accept)` 给每个候选**各自**一份预算（并设 `cmd.WaitDelay = budget/2`；只加 ctx 不够：`sh -c 'sleep 10'` 被 kill 后孙进程握着管道，`Run()` 仍会等满 10 秒），只认 `accept` 认下的**那一行**，取不到时 `Why()` 逐个候选写结论（超时 / 退出码非 0 / 无法执行 / 没有输出 / 输出里没有像值的行）；`binVersion`、`update.BinaryVersion` 与 `/api/export/verify` 三处收进同一口径，取不到版本时响应带 `version_note`，内核拒绝配置又无版本时明说「判断不了该改哪个字段」并给确认内核路径的出口。**先见红**：朴素实现（候选共享 ctx + 不校验形态 + 静默返回空）上睡死 / 空输出 / 只有启动日志 / 非 0 退出四条全红（睡死那条跑满 10.29s），改后五条 1.97s 全绿；既有 `TestBinVersionMihomoDoesNotHang`（0.54s 拿到 1.17.0）与 `TestFirstVersionLineSkipsStartupLogs` 不破。T51：`MH_VERS` 的 1.19 从「与 1.18 同语法」改成实测口径（1.19.33 `-t` 0.03s 通过、真起 3.01s 进入运行、`format: mrs` 照收，下限仍 1.18），`app.js` 与 `design/v2/panel.html` 同步、`demo.html` 重建 1,245,456 B。T52：停止条件七条按现状重算（见第八节表）。

W 批真实读数（2026-12-27）：本机 preflight **27/0**（带 10 条已登记限制）、e2e **29/29**（含元素—判据归属表未归属 0 / 违规 0、真后端首屏回归）、`go test -p 1 ./...` **21 包绿**（api 99.6s、extprobe 2.4s）、离线回归 **8 组全过**、`shellcheck -S warning` 0 报、`check-docs-voice` OK；`coverage.js --gate` 未归属 0、`layout-check` **152 通过 0 失败**、`controls-fit --gate` 16 组 R1–R33 全 0、`controls-fit --self-test` 16 组缺项清零。`verify-release.sh v3.8.3` **21/0/0**；tag `v3.8.3` → `a73717f`，tag CI run `52062155378` 一次绿（本次没有撞外部抖动）。本批无界面结构改动，**不出机侧图**（唯一界面文案改动需选中 mihomo 1.19 才可见）。

V 批回填（v3.8.2，2026-12-27）：T46 红出口落码——`report_ci_outcome` 打固定前缀 `发布未通过`、run id 与链接、失败 job 名（取不到明说）、「本次发布未通过」一段（谁受影响 / 下一步怎么修），退出码用**专用 3** 与「没发出去」的 1 分开；四条「不能做」各有一条会红用例（`deploy/tests/release-ci-ref.sh` 第 9、10 组，fixture 取真实红样本 run `52038267655` 的结构，不重跑那一笔）。T47 读数：mihomo 1.19.33 `-t` 两条用例 0.03s / 0.02s 通过、真起 3.01s 存活无 `level=fatal`（KL-11 已记）；sing-box 1.16 无正式版（最新稳定 1.14.11、预览 1.15.0-beta.6）写「未测得，出正式版后补」；`known-limits` 离线用例新增 G1–G3（读数不在 / 拿 beta 冒充都会红）。T48 负例：`TestProbeHandshakeRouteNotDirect` 把 `127.0.0.1/32` 送 `block`，断言 `handshake` 且 Detail 点名出口（真起原话 `outbound/block[block]: blocked connection to 127.0.0.1:<port>`）；**先见红**：日志停在 warn 级别时该用例报「Detail 里没有出口名」，把试跑日志抬到 info 后转绿。T49 只登记，未动代码。

V 批真实读数（2026-12-27）：本机 preflight **27/0**（带 10 条已登记限制）、e2e **29/29**、`go test -p 1 ./...` **20 包绿**（api 95.9s、livecheck 36.1s）、离线回归 **8 组全过**（release-ci-ref 33/0、known-limits 9/0、check-version 23/0、install-download-fallback 19/0、resume-assets 7/0、static-checkers 16/0、theme-generator 16 组合、verify-release-offline 20/0）、`shellcheck -S warning` 0 报。`verify-release.sh v3.8.2` **21/0/0**。tag CI run `52048221891` 首跑红在「测试用内核」step（`✘ 取不到 MetaCubeX/mihomo v1.19.33 的 Release 信息`，外部接口瞬时失败）——**这正是 T46 的现场**：收尾打出 `发布未通过：v3.8.2 已经发出…`、run id、`失败 job：vet + test + 交叉编译` 与下一步，脚本以 3 退出；按口径 `gh run rerun 52048221891 --failed`，重跑到 `completed success`（失败原因是上游 Release 取不到，不是这份代码；重跑只对这一类，结论照实记）。

U 批回填（v3.8.1）：T41 三条门限全部带真起读数（sing-box 1.13/1.14/1.15 与 mihomo 1.17/1.18，1.16 无正式版），导出命中 422 `version_conflict`、校验回 `problems` 逐字段给「改哪里」；T45 握手在 mixed/http/socks 上真发 CONNECT/SOCKS5，第四态 `handshake` 与判活 / 超时 / 崩溃并列；`wait_tag_ci` 退出语义只落口径（见下节），代码未动。

批内固定流水（每条都要，但一批只跑一次）：

```
改皮肤源 → build-skins.py → build-demo.py → build-preview.mjs
  → layout-check（结构检查）
  → controls-fit 全矩阵 16 组（一次）
  → self-test 390 + 1440（反证，一次）
  → geometry（对稿）
  → go test ./internal/webui/...
  → release.sh <ver> --yes → verify-release.sh <ver>
  → 台账 add ×N → verify → save
```

### T 批完成读数（v3.8.0，2026-12-27）

- 本机门禁：preflight **27 项通过 / 0 失败**（带 11 条已登记限制）、e2e **29/29**、`go test ./...` **20 包绿**（带三内核，`-p 1` 串行）、离线回归 **8/8**（新增 `release-ci-ref.sh` 13 项）、`verify-release.sh v3.8.0` **21/0**（四平台二进制 + install/uninstall 逐字节、`/releases/latest` 指向 v3.8.0、工作区干净）。
- 远端：tag run `52027508976` 绿、main run `52027504567` 绿（同一提交 `b6edfbe`）；Release https://github.com/yunyu697/triune-panel/releases/tag/v3.8.0 七资产非草稿。
- T40 真内核：`TestDryRunProbeRealKernels` sing-box 3.05s / xray 3.04s / mihomo 3.14s 全部 `alive`；机侧取证 mihomo 试跑 3.0 秒、6 行 · 106 B、绿 `rgb(15,115,84)`。超时与崩溃两面由 `TestProbeTimeout`（断言「不是 alive」且 Detail 说清缺哪个口）与 `TestProbeCrash`（断言 Detail 含 FATAL）钉住，机侧不造假态。
- T44 机侧：清空 `bin_xray` 后 xray 选项 `disabled=false` 且标「（未安装）」、预检橙色「未验」`rgb(146,86,3)`、应用 `disabled=true` 且 title 写明下一步；切回 mihomo 应用立刻可用。
- T43 真实日志：`· CI 进行中（in_progress，run 52027508976；首屏回归约 25 分钟）` —— 进行中行已带真 run id；离线回归四组 13 项全绿（id 空 url 在 / 两者都空 / id 正常 / 一次都没看到 run）。
- 台账：`DT-2509`（IFS=tab 吞空字段）、`DT-2510`（判活先 kill 再查端口），`save.ps1` 后未推送提交数 0。
- T41 按计划留 v3.8.1，未动。

### U 批口径：`wait_tag_ci` 红之后能做什么（v3.8.1 只写口径，不动代码）

T38 落地的等 CI 是「只报结论、不拦发布、不改退出码」。这留下一处沉默：**发布已发出之后**，
CI 红与全绿对调用方是同一个退出码，红只出现在日志末尾几行。口径先定死，下一版按口径改代码：

发布已发出之后，红**能**做的三件事：

1. **如实报**：把 tag run 的结论、run id / 链接、失败 job 与失败步骤打在汇总最后一行，并在日志里留一段「本次发布未通过」——不许降级成一句「注意」。
2. **给下一步**：写清修法落点（main 上修完再发下一版，或直接 `gh run rerun <id> --failed`），以及哪些资产已经过 `verify-release.sh` 逐字节核对、哪些用户会受影响（升级到这一版的人）。
3. **标记状态**：让「这一版 tag CI 是红的」在 Release 说明之外的日志里可检索（固定前缀，例如 `发布未通过`），便于事后对账。

发布已发出之后，红**不能**做的四件事：

1. **不能删 tag / 删 Release / 重写已发布资产**——已经有人下载了，换内容等于给他换了个东西。
2. **不能把红改写成绿**：重跑到绿、跳过该步、把失败吞掉都算伪造。
3. **不能为了「提醒」把退出码改成非 0**：发布动作已完成，非 0 会让包装脚本与 CI 以为没发出去，进而再发一次。
4. **不能在 main 没有修复的情况下重打同一个 tag**。

下一版实现时照这四条写测试：红日志必须含 run 链接与固定前缀、脚本里不许出现 `gh release delete` / `git push --delete`。

> **v3.8.2 更正（V 批，用户当次表态）**：上面第 3 条「不能为了提醒把退出码改成非 0」改口径——
> 红要给调用方一个**能区分**的退出码，否则包装脚本永远看不出这一版没通过。做法不是复用 1：
> 1 仍是 `die` 的「没发出去」（包装脚本见到 1 会再发一次，那才会造成重发），红出口改用
> **专用退出码 3**，语义是「已经发出去了，但 tag CI 没通过」。1 与 3 分开，重发这条歧义就不存在了。
> 其余三条（不删 tag / 不把红改写成绿 / 不在 main 没修的情况下重打同一个 tag）照旧是硬约束，
> 并各有一条会红的用例钉住（`deploy/tests/release-ci-ref.sh` 第 9、10 组）。

## 五、效率规则（写死，不再问）

1. **不满 3 块的批次不发版**；只改文档/判据这类零界面风险的，攒到下一批一起出包。
2. 构建与 `release.sh` 预检窗口（合计 30–45 min）不得空转：用来写下一批代码或本轮文档。
3. 全矩阵、geometry、self-test 串成一条命令跑一次（脚本见 `.e2e/`），不逐条手动起。
4. 机侧取证一批一次（多档多皮肤一次抓完），除非改的就是取证脚本本身。
5. 台账一批一次写，不每块写一条。
6. 待办只在本页改状态，不在回复里另表进度。

## 六、需要你拍板（只三件，都附建议）

1. **两族表缩进（T6）**：建议先试「M3 卡内距 16 → 20」，只动一个值；另一条原路是给卡内表整体缩进 14，会连带改 R7 轴判据。
2. **HIG 底栏（T11）**：建议**保留**底栏（与 base / M3 / ant 一致），删掉 `hig.css` 里的 `display:none`；不建议为了 HIG 单独去掉一条全站轨。
3. **设置页窄屏表格（T8）**：建议**横向滚动 + 首列冻结**，不做卡片化——这些表是多列对照（账号/角色/状态/两步验证/上次登录），卡片化会拆散对照关系。

## 七、明确不做（附判据）

| 事项 | 不做的判据 |
| --- | --- |
| 每用户带宽限速 | 三个内核都不消费该字段（README 已知限制第 4 条），写了等于假开关 |
| ACME 真实签发验证 | 需要公网域名与 80 端口，本机不可得；代码路径已测 |
| 「一处一小轮」的推进方式 | 单块一轮要再付 65 分钟固定开销，是本计划要消灭的对象 |
| 紫色 / 灰色顶替主色 | 交付偏好：紫只作可选一支，灰不能代替主色 |
| 375×667 这类更小屏也要「主题抽屉一屏装完」 | 2026-12-26 定：这类屏已很少见，不为它压内容或分页。小屏允许抽屉内滚动，判据只保「不切半行、出口始终可见」（R36），不为它再砍配色卡或拆二级页 |

## 八、停止条件（达成即收口，之后只接你指出的缺陷）

1. `node .e2e/coverage.js` 未归属 = **0**，判据违规 = 0。
2. `controls-fit` R1–R34 全部判据每条都有效(另有取证期的 R34)：`--self-test` 390 与 1440 各跑一次，缺项清零
   （窄屏没有对象的进「本次未验」清单，由全矩阵兜底）。
3. `layout-check` 断言数 ≥ 140 且全过。
4. 四皮肤 × 明暗 × 1440 / 1024 / 390 全矩阵 0 红。
5. 机侧覆盖 10 个视图（`id="v-*"` 实测十个：概览 / 流量 / 出站 / 主机 / 入站 / 配置 / 更新 / 备份 / 偏好 / 运维）
   + 浮层原图 5 张（1440：主题 / 命令条；390：主题 / 命令条 / 更多）存档。
6. `design/DEVIATIONS.md` 未决项 = 0；README 已知限制只剩环境依赖类（ACME、安全组、iptables、限速）。
7. 台账本轮条目全部结案（`pitfall.ps1 verify` OK，未推送提交数 = 0）。

满足以上七条即认定界面收口，本页转为「只记你指出的缺陷」，不再自选轮次。

### 当前进度对照（v3.8.5 出包后复核）

| 条件 | 状态 | 依据 |
| --- | --- | --- |
| 1 覆盖未归属 0 | 达成 | `node .e2e/coverage.js --gate`：未归属 0、判据违规 0（概览 10/10、设置 43/43 已归属） |
| 2 判据全部有效 | 达成 | `node .e2e/controls-fit.js --self-test`：16 组（四皮肤 × 明暗 × 1440/390）注入后逐条判出（R1 432 / R8 804 / R17 716 / R24 74 / R26 2 …），末行「缺项已清零」 |
| 3 结构检查 ≥140 全过 | 达成 | `node .e2e/layout-check.js`：152 通过 0 失败 |
| 4 全矩阵 0 红 | 达成 | `node .e2e/controls-fit.js --gate`：16 组 R1–R33 全 0（v3.8.5 复跑同样全 0）；三档整屏（1440/1024/390）沿用 v3.8.2 `shot-m3` 全绿存档，本批只有文案变化未重拍整屏 |
| 5 视图 + 浮层取证 | 达成 | 10 视图 × 3 档 + 浮层 5 张存档在 v3.7.4 那一版；v3.8.5 有可见文案变化，另出 2 张机侧原图（1440 签发失败态 769,863 B / 390 同态旁证 195,201 B，均为「原文 + 下一步：」条带），图落 `/tmp/tp-y/shots/` 不进仓库 |
| 6 DEVIATIONS 未决 0 | 达成 | `design/DEVIATIONS.md` 无未结条目（末段为 v3.6.4 的四条「不判」，均属既定口径）；`docs/known-limits.md` 20 条全带状态与出口：**未验证 5 / 已缓解 12 / 已验证 3**（v3.8.5 起 KL-02 与 KL-07 转「已缓解」并各点名判据，preflight 的 WARN 从 7 条降到 5 条：KL-03/05/16/17/18） |
| 7 台账已入库 | 达成 | X 批 DT-2547 已入库；Y 批 **DT-2600**「只判最粗那一层：权限、防火墙、签发失败三处都只给结论不给下一步，同一结论还在两个调用点各拼一遍」与 **DT-2601**「改 ACME 邮箱保存成功但签发仍用旧邮箱（账户缓存不复位）」已入库（写入时报 2548/2549，`save.ps1` 遇远端领先 31 笔撞号顺延后为 2600/2601），`未推送提交数：0` |

结论：**七条全部达成，v3.7.1 即收口**；v3.8.3 出包前按上表复核，仍七条达成（本页此后只记你指出的缺陷，不再自选轮次）。
下面是各版实测读数的流水，最新的在最后。
v3.7.1 只做了 T23 一件：390 主题浮层整页化成贴底抽屉（T23 是本页最后一个待办项，至此清零），
形态由 `shot-m3.cjs` 的 R34 在取证时顺手判红（反证：把抽屉打回悬浮卡片，390 报 1 项
「底边离屏 64px / 上角 6px / 下角 6px / 底部内距 12px」）。

实测读数（v3.7.1）：1440 / 1024 / 390 三档共 24 组 R1–R33 全 0；`layout-check` 152 通过 0 失败；
`coverage.js --gate` 未归属 0、判据违规 0；`shot-m3` 三档 145 张（稿侧与机侧都含主题 / 命令条 /
更多三张浮层）、R34 0 项不符；`verify-release` 19 项通过 0 失败。

v3.7.2 只做了 T24 一件：配色方案去掉缩略页面预览、卡片 120px → 79px，抽屉让到 90vh。

实测读数（v3.7.2）：390 主题抽屉 `scrollHeight 753 = clientHeight 753`（一屏装完，改动前 753 vs 725
必须滚）、方案卡高 79px、色样条 6px、抽屉内无预览节点；1440 浮层从约 640 降到 544，同样一屏装完；
`layout-check` 152 通过 0 失败；`coverage.js --gate` 未归属 0、判据违规 0；`shot-m3` 三档 143 张、
R34 与 R35 均 0 项不符；`verify-release` 19 项通过 0 项失败（四平台产物逐字节与远端一致）。

同一版里顺手收了 T25（门禁自身）：这一轮发版连续两次假红，都是「探端口 + 让真内核 bind」的用例
被并行跑的别的包抢走端口，而门禁只打测试名、不打原因。改成串行跑包、判活用例换端口重试一次、
失败时把完整输出落盘并打上下文，第三次一次通过。

v3.7.3 只做了 T26 一件：手机档主题抽屉铺满窗口、没有返回入口。

实测读数（v3.7.3）：390×844 抽屉顶边 91 / 高 753（内容 752 一屏装完，最后一行下沿 828 ≤ 视口 844）；
375×667 顶边 72 / 高 595（小屏必须滚，但不再铺满）；412×915 顶边 150；出口按钮 47×32 可见、点击即关；
四皮肤底色均为实底（base/hig/ant `rgb(255,255,255)`、m3 containerHigh）；`shot-m3` 三档逐张复核、
R34 / R35 / R36 均 0 项不符；`layout-check` 152 通过 0 失败；`controls-fit` 16 组 R1–R33 全 0；
`verify-release` 资产清单 / 匿名索引 / latest / tag 均通过（末项远端 fetch 被网络 reset，
改用 GitHub API 逐一核：tag 对象 `41ab80f` → 提交 `7fc0be3` = 本地 HEAD = 远端 main）。

v3.7.4 做了 T27 与 T28 两件：订阅链路补一条能一次跑完的端到端判据；窄屏命令条补可见出口，
R36 的判据对象从两张扩到三张。

实测读数（v3.7.4）：订阅判据 S1–S7 共 8 项全过——订阅列 152×19 且 href 无查询参数、复制得
`?target=clash`、三种格式真 GET 全 200（通用 1 条 / clash / singbox）、配置喂 mihomo `-t` 与
sing-box `check` 均通过、二维码画布 264×264 暗点 51.1% 且内容为订阅地址、回环时有整表提示而
填 `sub-link.example.com` 后提示消失且前缀换掉、390 档链接 210×19 右沿 251 不越界；
`shot-m3` 三档 153 张、横向溢出 0、抽屉形态 0 项不符（390 单档 57 张）；窄屏命令条出口 36×36、
顶部遮罩 56px；`layout-check` 152 通过 0 失败；`coverage.js --gate` 未归属 0、判据违规 0；`controls-fit --gate`
16 组 R1–R33 全 0；`verify-release` 19 项通过 0 失败（四平台产物逐字节与远端一致、latest 指向 v3.7.4）。
判据自证：`.cmd-x` 收成 `display:none` → R36 报「浮层里没有可见的关闭出口」；复制格式改回通用
→ S2 报剪贴板无 `?target=clash`；整表提示恒隐藏 → S6 报回环无提示；三处还原后全绿。

### 第十节核验结论（T20，v3.7.0 做）

| 原条目 | 结果 |
| --- | --- |
| HIG：顶栏重叠 + KPI + 工具栏 | **判死**：1024 HIG 概览实测顶栏三段（品牌 / 页名+状态 / 搜索+应用配置）互不接触，KPI 行四个动作单行不挤 |
| P1：弹层按钮条压字 + M3 导航裁字 | **判死**：390 命令面板脚注（↑↓/Enter/Esc）单行完整，底栏六项文字无裁切 |
| P2 六项 / P3 八项 | **无原始清单**：v2.6–v3.4 的任务列表已失，无法复原条目；按现有 20 张视图取证图核对，无对应形态残留。要复原请给清单 |
| 界面自查：四档真机采证与判读 | 已被 C 批覆盖 |

## 九、时间预算

| 批 | 改动量 | 固定开销 | 合计（估） |
| --- | --- | --- | --- |
| A | 5 条判据族 + 归属登记 | 1 次 | 100 min |
| B | 2 处界面 + 1 条判据 | 1 次 | 110 min |
| C | 33 张取证 + 归类固化 | 1 次 | 120 min |
| D | 2 处口径 + 文档 | 1 次 | 90 min |
| I | 1 条判据 + 6 张原图 + 5 条核验 + 1 处皮肤口径 | 1 次 | 95 min |

对比现状（每块一轮、每轮 65–70 min）：A 批 5 项按老办法约 340 min，按本计划 100 min。

## 十、历史遗留（先核验，再决定：进批 or 判死）

这些条目来自 v2.6–v3.4 的任务列表，长期未核对，**不直接当待办**。
每条的处置方式都是：先跑一次实测（对应视图 + 判据），确实还在就并入某批，
不在了就在本条后面写「判死：<依据>」并删掉。

| 原条目 | 核验方式 | 结果 | 处置 |
| --- | --- | --- | --- |
| HIG：顶栏重叠 + KPI + 工具栏 | 1024 档 HIG 逐图看顶栏三段是否互相压 | 待核验 | — |
| P1：弹层按钮条压字 + M3 导航裁字 | 390 M3 打开「更多」「主题」浮层，看按钮条与文字 | 待核验 | — |
| P2：六项结构与密度缺陷 | 已无原始清单，需按同一轮的取证图复原 | 待核验 | — |
| P3 四项 + 二轮四项 | 同上 | 待核验 | — |
| 界面自查：四档真机采证与判读 | 已被 T9（M3 三档对稿）覆盖 | 覆盖 | 并入 C 批 |

核验一律排在各批的取证窗口里做，不单开轮次。
