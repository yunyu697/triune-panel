# 设计偏离

没有已批准的偏离（针对**运行界面**而言）。

## 2026-12-01 追加：`design/v2/` 的两套皮肤

新增的不是两份界面，而是叠在**原版运行界面**上的两片皮肤：

| 文件 | 内容 |
|---|---|
| `design/v2/panel.html` | 由 `demo.html` + 皮肤层合成的一份可交互稿；DOM 与原版逐字相同 |
| `design/v2/skins/hig.css` | Apple HIG 皮肤：形状 / 材质 / 字重，零色值 |
| `design/v2/skins/m3.css` | Material 3 皮肤：tonal 表面 / 全圆角控件 / 去阴影 |
| `design/v2/tokens/schemes.json` | 原版 7 套配色 × 亮暗 = 14 组，唯一色值来源 |
| `design/v2/tokens/skins.json` | 皮肤骨架旋钮（圆角、材质、字重） |
| `design/v2/mapping.json` | 皮肤覆盖项 → 选择器 / 属性 / 三套取值 |
| `design/v2/scripts/{build-preview,verify}.mjs` | 合成脚本与 42 组合实测验收（389 条断言） |

边界：导航四组九项、外观菜单原有四项（亮暗 / 色彩方案 7 套 / 密度 / 圆角）、颜色，全部沿用原版，
皮肤只在「主题外观」里多一行「皮肤」。**这不算「已批准」**：`design/parity.config.json` 仍是
`state=pending-baseline`，`style.confirmed` 与 `design.files` 留空。
`internal/webui` 与 `design/source/` 四份旧候选本轮均未改动。

## 为什么是空的

这个项目当前状态是 `pending-baseline`：有界面，但没有**定稿**设计 HTML，因此没有合同，
也就谈不上「偏离合同」。

`design/source/` 下有四份候选设计稿（`hig` / `fluent` / `material3` / `antd`，总览见
`index.html`）。它们是用来挑的，不是定稿：在用户选定某一套之前，`design.files` 保持为空，
四份都不作为基准。

在拿到定稿设计稿之前，项目里任何界面改动都只是**功能维护**，不是「还原设计稿」。
现有的 `internal/webui/*_test.go` 里那些像素值（`height:26px`、列宽 `13%/20%/23%`）
是**防误删的回归护栏**——它们锁住的是「现在长这样」，不是「设计稿要求这样」。
两者不能互相顶替：护栏绿了不代表与设计稿一致，护栏红了也不一定违背设计稿。

设计定稿后按下面顺序处理：

1. 选定的那份写进 `design.files`（每个皮肤一个文件），记 SHA256 与设计视口
2. 抓渲染基线，生成 `design-contract.json`
3. 把上面那些测试拆成两类：功能回归留在原处，设计值改为从合同读
4. 状态改 `pending-adopt`，补齐 `selectors` 映射后再改 `active`

### 落地到运行界面（2026-12-01，同一批改动）

| 文件 | 改动 |
|---|---|
| `internal/webui/index.html` | 外观弹窗新增「皮肤」分段（亮暗之后、色彩方案之前）；样式表末尾新增 `/* SKINS:BEGIN */ … /* SKINS:END */` 生成块 |
| `internal/webui/app.js` | 新增 `SKINS` / `themeSkin` / `paintSkin` / `setSkin`，`?skin=`  > `triune_skin` > 原版；初始化时对齐分段 |
| `internal/webui/boot.js` | 首帧写 `data-skin`，避免皮肤用户刷新闪一帧原版 |
| `deploy/build-skins.py` | 把 `design/v2/skins/*.css` 并入 index.html，`--check` 校验一致性 |
| `internal/webui/skin_contract_test.go` | 钉住上面四处接线与「皮肤块不得出现颜色字面量」 |
| `demo.html` | 由 `deploy/build-demo.py` 重新生成，与 index.html 同步 |

验收：`go test ./...` 全绿；`node design/v2/scripts/verify.mjs` 505 条断言（其中 M3 导航 14 条为已知失败，见下节）；`demo.html` 实测 `data-skin` 生效、卡片圆角 14 / 18 / 20、卡片 `backdrop-filter:none`、侧栏模糊 24 / 30 / none。

不变量：DOM、菜单九项、七套配色、亮暗、密度、圆角全部未动。

## 2026-12-05：按 DPP-1.0 §7.2 对齐 HIG 控件

标准：DPP-1.0（版本见正文头部；`kits.py check` 于 2026-12-05 核对为最新，逐条核对把 `git pull --rebase` 后的结果记在这里，不在项目文档里写版本号）。kit 登记写在 `design/v2/tokens/skins.json` 的 `kit` 段。

kit 缓存（§7.3）：`kits.py verify` 在 2026-12-05 为 **4/4 就绪**（`hig-macos`、`fluent2`、`m3`、`ant`）。HIG 的控件值已用 `hig-macos`（macOS 27，Sketch 2026.3.1）的组件母版复核，并与 `design-system/tools/hig-metrics` 的 AppKit 运行时值对照一致。`m3` 的 Material 3 Design Kit（Figma community，55 MB）同日入库，并按 `.fig` 内的组件节点复核（非目测、非文档推算）。

| 皮肤 | kit | 取值（kit 母版 + AppKit 运行时互证） | 状态 |
|---|---|---|---|
| `hig` | `hig-macos` macOS 27（Sketch 2026.3.1） | Text Fields / Rg 24、Segmented Controls / Rg 24 · Lg 28、Forms · Rows - Leading 40、Menu Bar 24、系统字号 13/11/9 | kit 实测，本轮已复核 |
| `m3` | `m3` Material 3 Design Kit（Figma community，2026-12-05 入库，55 MB） | Button 实例 40（68×40）、Filled text field 210×56、Navigation bar item 56×56、Small top app bar 412×64、单行 List item 360×56、Chip 105×32 | kit 实测；输入已由 44 改为 56 |
| `base` | 无（自定义） | 原版数值 | `custom`，不声称任何规范 |

刻意保留、尚未批准的差异（不写进合同，也不宣称已对齐）：

1. **HIG 窄屏触控目标 44**：macOS kit 没有移动档，44 取自 iOS 触控目标（§8 偏离），
   只作用于 ≤960px 的内容区按钮 / 输入框 / 表格行与底部导航，工具栏 28 的图标纽不动。
2. **HIG 徽标 / toast / 筛选 chip 在 kit 里没有对应组件**，暂按 `kit 未覆盖` 处理，等补 §8 条目。

已处理（本轮）：
- HIG 表格行由 55 改为 **40**（`Rows - Leading` 母版），表头 28；两行单元格用 1.25/1.3 行距收进 40，
  不再靠加高行，同时满足 §7.1「可点击行 ≥32」。
- M3 导航恢复 DOM 同构：九项全部留在 `#nav`，「备份 / 偏好」改用 `margin-top:auto` 落在轨道底部，
  不再搬进 `.rail-util`；`verify.mjs` 的 14 条失败随之清零。

本轮未改：颜色、菜单九项、7 套配色、亮暗、密度、圆角。

## 2026-12-05：M3 控件按 kit 母版复核

复核方式：把 `.fig` 按 kiwi 容器解开（`canvas.fig` 内的二进制 schema + message），直接读组件节点尺寸，不靠 Figma 画布目测，也不拿规范文档的文字描述推算（§7.2）。

| 组件 | kit 节点（guid） | 母版尺寸 | 应用落点 |
|---|---|---|---|
| Filled text field | `Style=Filled, State=Enabled…`（`52798:24430`） | 210×**56** | `.input` / `select` / 登录与 2FA 输入框，均为 56 |
| Button | `Button` 实例（`51902:6908`） | 68×**40** | `.btn` 40 |
| Navigation bar item | `Selected=True, State=Pressed…Show label text=True`（`57547:1795`） | **56×56** | `.nav-item` 56 |
| Small top app bar | `Configuration=Small, Elevation=Flat`（`58114:20585`） | 412×**64** | 顶栏 64 |
| List item（单行） | `Condition=1 line…` | 360×**56** | 列表行 56 |
| Chip | `Configuration=Label & avatar…`（`53923:27964`） | 105×**32** | `.cl-chip` 32 |

已处理（本轮）：M3 输入高度 **44 → 56**（含登录卡片 46、2FA 44 两处硬编码，统一改走 `--sh-input-h`）；`shape.json` 的 m3 `inputH` 与 `basis` 同步，`skins.json` 的 `kit` 段补齐。

仍记偏离、待批准：
1. **M3 导航轨容器宽 80**：kit 没有名为 Navigation rail 的组件（只有 `320×940` 的展示 frame 与 `72×709` 的示例实例），80 属布局常量，按 §8 记偏离，不改。
2. **纵向 rail item**：kit 的 `Building Blocks/Navigation rail/Vertical nav item` 母版为 **104×64**（Expressive 带标签变体），应用仍用 **56** 高的基线项。改成 104×64 属于重排导航，先记录不实施。

## 2026-12-05：合同改用 self-baseline 建立（原样张 P1 结论保留）

- `design/source/*.html` 是五皮肤时代（2026-11-29）的**风格样张**：一页只陈列一组组件，根容器 `.chrome` 实测 235×44，而应用根 `.shell` 是 1440×900——它不是一个完整应用窗口，不能当 §4 P1 的「定稿设计 HTML」。
- 试测（1440×900，HIG）：设计 `.btn.primary` 28 高 / 圆角 8，应用 24 高 / 圆角 7；设计 `.row` 56.7 高，应用入站行 40；结构也不同（设计 `.nav` 是容器，应用是 `#nav .nav-item`）。
- 按 §11「合同数字全部来自实测、禁止手填」，这些差值不能写进合同；反过来把应用值当设计值同样违规，所以**没有**拿应用值回填这些样张。

处理方式（用户已确认走此路）：把当前三皮肤的可交互稿 `design/v2/panel.html` 冻结成 `design/source/v2/{base,hig,m3}.html`，标 **`self-baseline`**，由实测生成 `design-contract.json`；`parity.config.json` 记 `baseline: "self"`。它只证明「实现没跑偏」，**不证明还原了外部设计稿**；拿到真正的全应用定稿后应整体替换并重跑 P1–P4。

本轮合同范围（写死在合同里，不夸大）：
- 视口：桌面 **1440×900** 与移动 **390×844** 两档，各自独立实测。
- 状态：`overview` 一档；入站 / 设置未纳入几何比对。
- 元素：桌面上壳层 7 项（`.shell/.side/.logo/#nav/#nav .nav-item.on/.cmdbar/.content`）；移动 5 项（`.shell/.cmdbar/.side` 底栏/`.mnav-item.on/.content`）。桌面 `.content`、移动 `.shell` 与 `.content` 只比 x/y/w，高度随数据量跳过。
- 门禁：`node .e2e/design-audit.mjs` → **36/36** 通过（桌面 21 + 移动 15），报告在 `design/render-audit/audit.md`。
- 后续要补的：入站 / 设置两个状态，以及内容层（表格行、卡片、表单）的映射。

样张哈希（SHA256，便于确认后续是否更新）：
`hig.html a90ca132…7a92`、`material3.html a9ff6174…ef1`、`fluent.html 5851fc0e…06bf`、`antd.html 828c1df3…3022`。

## 2026-12-05 重建：HIG / M3 按 kit 数值独立重写

`design/v2/skins/hig.css`、`m3.css` 不再保留旧覆盖链，按 kit 母版重写；数值统一先落
`design/spec/hig.json`、`design/spec/m3.json`（含组件名、frame、guid、圆角来源），皮肤层只引用。
`structure.css` 改为纯结构层，三套皮肤的骨架规则分别回到各自皮肤文件（§7.1）。

| 皮肤 | kit 实测值（重建后） | 出处 |
|---|---|---|
| HIG | 控件 Rg 24、按钮圆角 6、分段 24（内段 22）、侧栏行 32（选中底 8）、表头 28、表格行 40、工具栏图标钮 28、系统字号 13/11/10/9 | `Buttons/…/3 Rg` 94×24 + `MSImmutableStyleCorners.radii=[6]`；`Sidebars/Light/Large/…Selected` 240×40 + `radii=[8]`；字号频次统计见 `design/spec/hig.json` |
| M3 | 按钮 40 全圆、输入 56（r4）、导航项 56 + 指示器 56×32 r16、顶栏 64、列表行 56、chip 32 r8、图标钮 48、FAB 56 r16 | `design/spec/m3.json`：Button `51902:6908` 68×40 r100；Filled text field `52798:24430` 210×56；Navigation bar item `57547:1795` 56×56；Top app bar `58114:20585` 412×64；Chip `53923:27964` 105×32；FAB 56×56 r16 |

仍是 §8 偏离、未写成 kit 对齐的项：

1. **HIG 窄屏触控 44**：macOS kit 无移动档，44 取自 iOS 触控目标；只作用于 ≤960px 的内容区按钮 / 输入框 / 表格行 / 底部导航。
2. **HIG 卡片 12 / 弹窗 16 / 浮层 6**：kit 无同名 content card / modal / in-app popover 母版，沿用应用值并在此登记，不宣称 kit 实测。
3. **M3 导航轨宽 80**：kit 无同名容器组件（只有 320×940 展示 frame 与 72×709 示例实例），80 为应用布局常量。
4. **M3 分段按钮内段 32 / 容器 40**：kit 的 segmented 母版以 40 高按钮为基础；应用把 40 容器 + 32 内段作为控件行高度，保留可点区。

## 2026-12-05 骨架重排：HIG 统一工具栏 / M3 medium app bar

- **HIG 源列表 220 → 240**：kit 的 `Sidebars/{Light,Dark}/Large|Medium|Small` 三档都是 240 宽，220 是旧实现常量；本轮按母版改 240，不再是偏离。
- **HIG 统一工具栏横跨整窗**：品牌、居中标题、搜索与主按钮同处一条 52 高栏；源列表从栏下开始。`composeSkin()` 只搬 `.logo` / `.sideApply` / 状态三件的同一节点，不复制。
- **M3 顶栏 64 → 112**：改用 kit 的 `Medium app bar`（`58291:2230`，412×112），标题 24/32 落底边；原 `Small top app bar 412×64`（`58114:20585`）不再使用。导航轨 80 宽的偏离仍保留。

## 2026-12-05 新增 Ant 皮肤

- **kit 与取值**：`ant-design-resources.sketch` 2026-12-05 入库，29,074,721 B，sha256 `744ba4c2bf712542cae020c9756303a2293bb6535e17c3b97aaad506b5ea0e3f`。从 `pages/*.json` 的画板图层读 frame：Button Default 74×32（Small 58×24 / Large 80×40）、Input 160×32、侧边菜单项 248×40（容器 256）、Table 行/表头 260×54（middle 46 / small 38）、Modal Basic 480×182（Confirm 424×160）。逐项组件名 / guid / frame 见 `design/spec/ant.json`。
- **骨架**：侧栏 256、顶栏 56、内容卡片化（每块独立 8 圆角白卡 + 1px hairline + 16 间距）。kit 没有与「应用顶栏 56」同名的组件，56 由控件 32 + 上下 12 组合，登记为推导值，不冒充 kit 母版。
- **圆角（已定，按 Ant 5）**：kit 的组件图层 `style` 为空、形状在子层，但 Ant Design 5.29.3 的 `theme.getDesignToken()` 已实测给出 `borderRadius 6 / borderRadiusLG 8`。据此定为控件 6、卡片/弹窗 8，不再挂 `pending-baseline`；4.15.1 fig 的 2px 是 Ant 4，不采用。
- **门禁**：`go test ./...`、`verify` 669/669、`ui-shape` 229/229、`layout-check` 56/56、`ui-legibility` 1986/1986、`design-audit` 48/48（4 皮肤 × 桌面 7 + 移动 5）。`design/source/v2/ant.html`、`design-contract.json`、`DESIGN-CONTRACT.md` 已按 4 皮肤重冻。

### 2026-12-05 Ant fig 复核（追加）

- 7B18 取回两个 Figma 源文件并解包 `canvas.fig`（kiwi schema + zstd 数据段）核对：`Ant Design Open Source (Community).fig` 31,152,256 B，sha256 `4a1d5078…0e4e`，文件内版本 **4.15.1**（已改名加 `- ant4_superseded` 后缀，防止误用）；`Ant Design Mobile (Community).fig` 2,460,663 B，sha256 `f841ac5c…9792`，文件内版本 **5.28.0**。
- 桌面 fig 是 4.x，Button / Input / Legacy Modal 的圆角均为 **2px**，与目标 Ant 5 的 6/8 冲突。**不采用 2px**，桌面继续按 Ant 5：控件 6、卡片/弹窗 8；桌面 fig 只用于交叉核对 32 / 40 / 256 与 55 行高。
- 移动 fig 是 5.28.0，作为移动端依据：NavBar 45（标题 18/45）、Input 48、Input-Item 44、List Item 66、Button-List-Item 50、Dialog 279×114（按钮 255×49、r4）、Card r8。已落进 `design/v2/skins/ant.css` 的窄屏块。
- **未完全照搬的一处**：Ant Mobile Dialog 279 宽是短确认的尺寸；本应用的入站编辑是长表单，压到 279 会导致输入框只剩 255 宽。处理为「无表单字段的短确认 → 279；含 input/select/textarea 的长表单 → 保持 16 边距全宽」，这是可用性取舍，不冒充 kit 原值。

- 桌面基础弹窗按 kit 480；应用里带内联宽度的复杂表单（入站 640、Reality 820 等）保留原宽，不硬压到 480。短确认在移动端按 v5 用 279，长表单用 16 边距全宽。

### 2026-12-17 默认皮肤按 v3 定稿落地：08 备份管理（四卡合一）

稿 08（`design-baseline/v3/界面设计.html` 676–718）是「工具条 + 一张表 + 一条策略 + 一行页脚」，
落地时五处与稿不同，逐条说明理由：

| # | 稿 | 实现 | 理由 |
|---|---|---|---|
| D-08-1 | 工具条有「导入」 | 未做 | 导入要上传 tar.gz、校验条目、防路径穿越后再落盘，是后端能力，不是排版。本轮不放假按钮；卡片里的 `createBackup` 已补真接口，导入下一轮做 |
| D-08-2 | 行内动作「恢复」（就地） | 点开说明层，给出停服 + `triune-panel restore` 命令 | 面板运行中持着 `triune.db` 句柄，`backup.Restore` 的注释写明调用方必须先停服，就地恢复会写回被移走的旧 inode（数据分裂） |
| D-08-3 | 操作列 96 宽、只有一个「恢复」 | 120 宽，「恢复 · 删除」 | 删除是既有能力，稿没画不等于可以丢；列宽让出 24 给第二个动作 |
| D-08-4 | 「来源」自动/手动、「包含」配置+证书 | 后端按目录事实与分类推导（`Entry.origin` / `Entry.contents`） | 定时备份落 `<install>/backups`、面板与升级落 `<data>/backups`，两个目录本身就是来源证据；不按文件名猜 |
| D-08-5 | 表卡吃满窗口高度、表内滚动 | 表随行数长高，页面滚动 | 12 行在 900 高下必然超出稿的样机高度；表内再套一层滚动条会出现「页滚 + 表滚」双重滚动，触控板操作时互相抢 |

同一批补的后端：`POST /api/backups/create`（此前概览的「新建备份」打的是不存在的接口，一直 404），
审计动作 `backup.create`。

### 2026-12-17 默认皮肤按 v3 定稿落地：10 修订与日志（双页签）

稿 10（`design-baseline/v3/界面设计.html` 798–840）是「页签带计数 → 工具条 → 五列表 → 日志卡」。
落地时六处与稿不同：

| # | 稿 | 实现 | 理由 |
|---|---|---|---|
| D-10-1 | 「来源」列是操作者（tzhang / ops-bot / viewer），筛选写「全部来源」 | 改示「内核」（singbox/xray/mihomo），筛选写「全部内核」 | `config_revisions` 表没有 actor 字段，硬造用户名就是造假。要按人追溯得先给修订表加 actor 并全链路写入（后端 + 审计），是本轮之外的事 |
| D-10-2 | 修订表与日志卡画在同一屏，页签却写「第二页签」 | 按页签切换，两态各自对稿 | 两个区块同屏时页签点下去没有任何变化，页签会退化成装饰；稿的说明文字（「日志是同页的第二页签」）与画法冲突时按说明 |
| D-10-3 | 日志区只有 seg（全部/warn/error）与清空 | 另加「内核 / 刷新 / 记录级别」三个控件在外层工具条 | 日志接口按 core 取尾部；记录级别要落 `core_log_level` 并「应用配置」后生效。这些是能力，不是装饰。seg 已按稿归位到卡片页头，避免两处筛选语义混排 |
| D-10-4 | 日志区无占用信息 | 卡片页头右侧「当前 3.00 MB · 上限 20.00 MB（· 上一份 x）」 | 出过 14 GB 日志把盘写满的事故，这个数字要一眼看到；接口本来就返回 `size/rotated/max_bytes` |
| D-10-5 | 「已应用」画成中性灰（`.bd.mt`），说明文字写「已应用（绿）」 | 取说明：绿 | 同一份稿里画法与说明冲突时以说明为准；颜色永远与文字同时出现，不单独承载语义 |
| D-10-6 | 「对比」未定义比较对象 | 与**同内核上一版**做行级差异（按行集合求增减，不做 LCS） | 跨内核比两份无关配置没有意义；逐字符 diff 对 JSON 只添噪音。行级增减已足够回答「这次改了什么」 |

页签计数口径：两个接口都不给总量（`/api/revisions` 有 `limit`、`/api/logs` 只回尾部 N 行），
所以计数显示「本次载入条数」，取不到写 `—` 不写 0，与稿 p11 三态同一口径。

### 2026-12-17 默认皮肤按 v3 定稿落地：04 出站与路由（三卡横排）

稿 04（`design-baseline/v3/界面设计.html` 412–493）是「提示条 →（入口→路由 / 出站 / DNS 与命中）
三卡横排 → 最近命中表」。这一页稿里出现了五个本产品**没有数据源**的字段，按「无数据源不造数」处理：

| # | 稿 | 实现 | 理由 |
|---|---|---|---|
| D-04-1 | 「入口 → 路由」按入站 tag 逐条列（jp-tokyo-01 → rule-set/cn_direct …） | 按**规则顺序**列（`#1…#n` + 默认行），标题仍写「入口 → 路由 · 按匹配顺序」 | 路由是全局有序表，规则只认 `inboundTag` 条件，不存在「一条规则属于某个入站」的事实；照稿画会把全局规则摊成假的入站归属 |
| D-04-2 | 出站表四列：名称 / 类型 / **延迟** / 状态（在线·直连·阻断） | 三列：名称 / 类型 / 来源（内置·导入） | 面板没有出站探测，也没有运行态回读；延迟与「在线」都是会骗人的假数字。来源是能从 `outbounds[].source` 直接读出的事实 |
| D-04-3 | DNS 卡五项：查询 / 命中缓存 / 被拦截 / 上游 / FakeIP 池 | 上游、上游条数，另起一行写「命中统计：当前内核不提供」 | 只有 `dns` 段可读；查询数、命中率、拦截数、FakeIP 池都要内核侧统计接口，暂时没有。空着比编数字诚实 |
| D-04-4 | 最近命中表 5 行样例（时间/域名/命中规则/去向/耗时） | 表壳按稿保留，表体写清「当前内核不提供命中明细」并指路 | 内核按规则匹配但不落逐条命中日志。要么加采集（后端工作量另算），要么如实说清；不摆假行 |
| D-04-5 | 无内核选择器 | 第一张卡页头放 112 宽内核下拉，出站卡页头放刷新 | 出站/规则接口按 core 取，切内核必须能切；稿默认只看一个内核，这一条是能力差异，不占版面 |

结构数值：三卡 `repeat(3,minmax(0,1fr))` + `gap:24px`（=稿 inline `gap:24px`），1440 下每卡 360；
1100px 以下改单列——三列在窄屏各压到 350 以内会把规则条件截成省略号，不如叠起来。

## 03 流量与审计（`16d4920`）

稿 03（368–411）是「页签带计数 → 工具条 → 逐连接流水表 → 共 n 条 · 保留 30 天 + 上一页/下一页」。
产品的流量数据只有三层聚合（按用户累计 / 按天 / 审计），**没有连接级流水**，按「无数据源不造数」处理：

| # | 稿 | 实现 | 理由 |
|---|---|---|---|
| D-03-1 | 主视图是逐连接流水：时间 / 用户 / 入站 / 上行 / 下行 / 目标 / 结果 | 主视图是**按用户用量**（# / 用户 / 上行 / 下行 / 合计 / 用量 / 配额 / 状态） | `/api/traffic` 只返回 per-user 累计，连接明细要内核侧 SQLite + 查询接口，不在本轮范围。页签、工具条、页脚骨架按稿，表体用真实字段 |
| D-03-2 | 时间范围是「近 24 小时 / 近 7 天 / 近 30 天」 | 近 7 / 30 / 90 天，作用在趋势卡（`/api/traffic/daily?days=`） | 后端按天聚合，只支持 1–90 的整数天；24 小时要小时级采样表，没有 |
| D-03-3 | 搜索框 236 宽 + 「全部入站」筛选 120 + 导出 CSV | 搜索框 220（起筛用户名）+ 导出 CSV；**没有入站筛选** | 入站维度不在 `/api/traffic` 返回里；宽度 220 是为了让「近 7/30/90」段选 + 搜索 + 导出在 1128 内留出均匀间隔，236 会把导出挤到换行 |
| D-03-4 | 页脚「共 1842 条 · 保留 30 天」+ 上一页/下一页 | 「共 n 个用户 · 合计 x · m 个需处理」 | 没有分页对象（按用户是全量返回）；「保留 30 天」对审计成立、对流量不成立（流量是累计值，不清零），写在一起会误导 |

计数：页签上的数字取真实条数（用户数 / 已载入审计数），拿不到时写 `—`，不做假计数。
宽度：02/03 原来被单独压到 `max-width:1056`，比稿（1440−240−28−44=1128）窄 72，
同屏表头左右各缩一圈，本轮删掉该特例，全站只留 1240/1336 两档。
