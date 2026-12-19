# Triune Panel 全量界面自查（2026-12-19）

口径：DPP 1.45.0 间距三档 + UFA 结构判据。全量，不抽查。
被测物：`demo.html`（v2.1.1-demo，由 `internal/webui/{index.html,boot.js,qr.js,app.js}` 构建），`file://...#demo` 直开。
矩阵：10 视图 × 4 皮肤（base / hig / m3 / ant）× 3 档宽（1440×900 / 1024×768 / 390×844，DPR 2）× 明暗 = 240 屏，另加 24 条控制台记录。

## 0 结论

- **P1 两处**：弹层底部按钮条压住表单内容（新增入站，全皮肤全档位可见，base −15px、m3 −210px）；M3 侧栏导航项文字被裁 2px（200 屏）。
- **P2 六处**：`.qhr` 负 margin 抢位；问号按钮 16×16 触控目标；`domain=` 条件无提示截断；390 设置页字段标签丢失；跨皮肤底栏结构不一致；空卡留白 190px。
- **P3 四处**：10px 字号 408 处；`.lnk` 类行内按钮 22–28px 高；390 末行与底栏 0 让位；HIG 顶栏独立成卡。
- **间距不需要"全站重排"**：唯一零间距 272 组里约八成是共用层结构接合（侧栏分组标题贴首项、thead/tbody、aside/main），一次声明即可全站复用；真正要动的是上表 P1/P2。
- 横向溢出 0 处（无滚动祖先口径）。

## 1 假红剔除（先排，再计数）

三处系统性假红，不剔除会把结论带偏：

| 假红 | 现象 | 判据 | 本报告处理 |
|---|---|---|---|
| 隐藏弹层 | 12 个 `.overlay` 默认 `opacity:0; pointer-events:none`，内部 `.frm`/`.foot` 仍有 rect | 元素可见但祖先 `opacity:0` 或 `pointer-events:none` | 不计；改为逐个**真打开**弹层后测（见 P1-1） |
| 移动端侧栏 | ≤960px 时 `.side` 改 `position:fixed; bottom:0` 变成底栏，与 `main` 全叠压 | `aside.side` 在 390 与 `main` 相交属形态而非缺陷 | 不计；改为测"滚到底内容是否被底栏遮" |
| 浮点相等 | M3 `备份管理` 报 sw48/cw48 | 差值 >1px 才算 | 已过滤；剩下的 `sh14/ch12` 是真裁切 |

另：`file://` 直开有 2 个 404（`/icons/icon.svg`、`/icons/icon-192.png`），属 PWA 图标路径依赖服务端根路径，不影响样式（单内联 sheet 1294 条规则，四皮肤全在其中）。

## 2 覆盖矩阵（唯一项计数，4 皮肤合并）

`neg` = 负间距唯一对；`zero` / `near` = 零间距、接近 0 唯一对；`小热区` = 高度或宽度 <32 的可点件次数；`截断` = 差值 >1px 的真裁切。

| 视图 | 档 | neg | zero | near | 小热区 | 截断 | 10px |
|---|---|---|---|---|---|---|---|
| overview | 1440 | 0 | 24 | 29 | 44 | 2 | 0 |
| overview | 1024 | 0 | 24 | 28 | 44 | 18 | 0 |
| overview | 390 | 3 | 13 | 14 | 24 | 0 | 0 |
| inbounds | 1440 | 0 | 30 | 21 | 68 | 2 | 0 |
| inbounds | 1024 | 0 | 27 | 26 | 52 | 18 | 0 |
| inbounds | 390 | 3 | 6 | 13 | 24 | 0 | 0 |
| traffic | 1440 | 0 | 29 | 22 | 18 | 2 | 0 |
| traffic | 1024 | 0 | 27 | 26 | 18 | 18 | 0 |
| traffic | 390 | 1 | 7 | 24 | 0 | 0 | 6 |
| outbounds | 1440 | 0 | 34 | 20 | 22 | 4 | 0 |
| outbounds | 1024 | 0 | 31 | 24 | 22 | 18 | 0 |
| outbounds | 390 | 1 | 25 | 10 | 16 | 2 | 0 |
| gen | 1440 | 2 | 29 | 20 | 68 | 2 | 32 |
| gen | 1024 | 2 | 27 | 24 | 68 | 18 | 32 |
| gen | 390 | 3 | 19 | 11 | 40 | 0 | 32 |
| apply | 1440 | 0 | 31 | 20 | 68 | 2 | 0 |
| apply | 1024 | 0 | 30 | 24 | 68 | 18 | 0 |
| apply | 390 | 1 | 24 | 10 | 64 | 0 | 0 |
| hostopt | 1440 | 0 | 31 | 20 | 28 | 2 | 8 |
| hostopt | 1024 | 0 | 29 | 24 | 28 | 18 | 8 |
| hostopt | 390 | 1 | 23 | 10 | 8 | 0 | 8 |
| ops | 1440 | 1 | 30 | 20 | 64 | 2 | 24 |
| ops | 1024 | 1 | 28 | 24 | 64 | 18 | 24 |
| ops | 390 | 5 | 22 | 21 | 32 | 0 | 24 |
| backups | 1440 | 0 | 29 | 22 | 96 | 2 | 0 |
| backups | 1024 | 0 | 27 | 26 | 96 | 18 | 0 |
| backups | 390 | 1 | 19 | 25 | 96 | 0 | 0 |
| settings | 1440 | 0 | 28 | 23 | 92 | 2 | 72 |
| settings | 1024 | 0 | 26 | 27 | 92 | 18 | 72 |
| settings | 390 | 1 | 17 | 14 | 84 | 0 | 72 |

## 3 缺陷清单

### P1-1 弹层按钮条压住表单内容（新增入站）

- 对象：`#mInbound .modal` 内 `.frm` 与 `.foot`
- 读数（打开 `#mInbound` 后，`.foot` 顶 − `.frm` 底）：
  - base 390：−15px → 「高级：透传 Settings」整行被按钮条覆盖，只剩半截字
  - m3 390：−210px → 「传输」字段标签被切掉一半；`.modal` 滚动内容 1050 > 可视 824，被压部分是表单尾部
  - hig / ant 390：0（贴合），按钮条紧贴最后一行，无留白
  - 1440 / 1024：本轮未测打开态（隐藏态读数无意义，不作结论）
- 出处：`internal/webui/index.html` `.modal{max-height:86dvh;overflow-y:auto}` 与 `.foot{position:sticky;bottom:0}` 叠加，未给 `.frm` 预留按钮条高度
- 证据：`/tmp/tp-audit/out/modal-base-390.png`、`modal-m3-390.png`
- 同类：其余 11 个 overlay（`mClient`/`mSaveCfg`/`mSaveTag`/`mExport`/`mQR`/`mDest`/`mCheck`/`mDrift`/`mApply`…）共用同一 `.frm`+`.foot` 结构，需一次改模板

### P1-2 M3 导航项文字被裁

- 对象：`.side .nav-item span`（M3 皮肤）
- 读数：`scrollHeight 14 / clientHeight 12`，`text-overflow:ellipsis`，差值 2px；1440 与 1024 全 10 视图共 200 处（`备份管理`/`概览`/`入站与用户`…）
- 影响：中文底部笔画被切，视觉上"字少了一截"
- 出处：`html[data-skin="m3"] .nav-item{line-height:…}` 小于中文行盒
- 证据：`/tmp/tp-audit/out/shots/m3-light-1440-settings.png`

### P2-1 `.qhr` 负 margin 抢位

- 对象：`div.qhr`（问号容器）与上一兄弟
- 读数：`gap −2px`，24 屏 × 4 皮肤；命中三处：`div.radio-row`、`div「拉取并导入」`、`div.tbl-wrap`
- 出处：`internal/webui/index.html:1611` `.qhr{display:flex;justify-content:flex-end;margin:-2px 0 10px}`，注释写"行高与原来那行的上间距持平"——依据是手感，不是间距令牌
- 判级：压装饰边 2px，不遮字 → P2（新 K7 第一档：未声明负间距）

### P2-2 问号按钮 16×16

- 对象：`button.qh`
- 读数：16×16，`padding:0`，无热区扩展；348 处（桌面+移动）
- 影响：移动端拇指命中率低；桌面也低于 WCAG 2.2 AA 的 24×24
- 出处：`internal/webui/index.html:1604` `.qh{width:16px;height:16px}`

### P2-3 出站条件无提示截断

- 对象：`span.ob-cond`（outbounds 1440/1024，base/ant）
- 读数：`scrollWidth 322 / clientWidth 149`，`text-overflow:ellipsis`，无 `title`
- 影响：`domain=ads.exa…` 后半段不可读，也无法悬停获知

### P2-4 390 设置页字段标签丢失

- 对象：`#admbody` 管理员账号表、登录设备表（卡片化后）
- 现象：`admin（我） 正常 超级管理员 已开启` 混排，角色与两步验证无法区分；跨皮肤字段顺序也不同（base 第一行含两步验证，m3 第一行是当前账号/角色）
- 出处：窄屏表格转卡片时只渲染 `td` 值，未渲染 `th` 标签
- 对照：`design/v2/spec.md` 未规定窄屏表格丢标签，`design/DEVIATIONS.md` 亦无此条 → 属实现缺陷，不是设计取舍

### P2-5 三皮肤底栏结构不一致

- base：5 tab + 独立圆形搜索按钮
- m3：5 tab + 地球图标
- hig：顶部独立白色卡片 + 底部 5 tab，无圆形按钮
- 判据：DPP「同语义控件只能一种样式」；跨皮肤允许差异，但入口数量与位置必须一致

### P2-6 空卡留白

- 对象：gen 1440「订阅输出」卡
- 读数：卡高 190px，内容仅 1 行
- 判据：CL4 三档——空态不该留常驻整块高度

### P3-1 10px 字号

- 对象：`button.qh`（408 处）
- 判据：DPP K11 字阶最小 11px；10px 仅出现在问号内，属"图标化字符"，需在令牌里单列例外，否则每次门禁都会红

### P3-2 行内 `.lnk` 按钮 22–28px 高

- 对象：`button.lnk`（对比 / 恢复 / 删除）
- 读数：28×22、27×22、26×16、25×20 四种规格并存——同一语义四种尺寸，属"同族不同档"
- 判据：UFA 第三档"同族必须同档"

### P3-3 390 末行与底栏 0 让位

- 读数：滚到底 `docH − (scrollY + vh) = 0`，最后一块内容贴视口底，底栏高 61px 覆盖其上
- 影响：末行与底栏 0 贴合，视觉挤；未见硬遮挡（滚动可看全）
- 建议：`.view-inner` 加 `padding-bottom: calc(var(--nav-h) + 8px)`

### P3-4 HIG 顶栏独立成卡

- 现象：390 HIG 顶栏是一张独立白色圆角卡（含标题与搜索图标），base/m3 是连续顶栏
- 判据：同语义区域跨皮肤形态差异过大，需在 spec 里声明或统一

## 4 逐视图要点（真看结果，非仅计数）

- **overview**：390 顶部 amber 条内「查看修订 / 稍后」两个动作与正文同段混排，正文被动作打断换行（「内核里／跑的仍是」）；图表卡分段组距卡边 17px（未越界，但视觉贴边）；KPI 三列数值均匀（此前提的「左重右轻」经复核为误判，撤回）；内核卡首屏被底栏压住（滚动可解）。1440 HIG 右卡等高后下方约 300px 全空；内容区顶部裸文本「上次登录：…」无容器。
- **inbounds**：390 工具条散成三行（搜索 / 两个下拉 / 导出+新建右对齐），第 2 行右侧留白 200px；amber 提示条圆点悬在文字上方未对齐；列表行复选框与行名基线差 8px。
- **traffic**：390 6 处 10px 字号落在图表轴标注；分段组与卡边距同 overview。
- **outbounds**：`domain=` 条件截断（P2-3）；1024 无其他异常。
- **gen**：三处 `.qhr` 负间距；「订阅输出」空卡 190px（P2-6）；复选框与文字间距偏大；390 工具条同上。
- **apply**：无负间距；修订表行高一致；390 表格卡片化后动作按钮换行。
- **hostopt**：8 处 10px 字号（指标单位）；其余正常。
- **ops**：`.qhr` 两处（组件表、面板自更新卡），且 1440 下三枚问号各自孤悬在卡头最右 / 表体末 / URL 字段右侧，与所解释对象相隔 800–1200px（选择器 `.qhr`，非负 margin 那处）；表格行高不齐（xray 行内路径换行撑到 66，其余 44）；表头下无分隔线、表体末行有虚线；表格底部虚线与「下载源与 GitHub 配额」折叠行叠在一起；面板自更新卡内有整段常驻说明文字（「当前版本 v2.1.1-demo。更新流程：…」，违反 CL4 三档）。
- **backups**：小热区 96 处（对比/恢复/删除行内按钮，P3-2 来源）；其余正常。
- **settings**：390 丢标签（P2-4）；1440 顶部账号卡五字段列宽按内容（36/36/60/60 不等）；「管理员账号」表末行与新建表单之间缺分隔；「登录设备」卡底部常驻说明「你还有 1 台设备在线，可一键退出。」。

## 5 需要一次声明的间距（不需要重排）

唯一零间距 272 组、接近 0 137 组，按归因归并后只有 7 类：

| 类 | 对象 | 实测 | 归因 |
|---|---|---|---|
| 分栏 | `aside.side` ↔ `main.main` | 0 | 结构接合（`data-gap-join`） |
| 侧栏两段 | `#nav` ↔ `.side-foot` | 0 | 结构接合 |
| 分组标题 | `.nav-sec` ↔ 首 `.nav-item` | 0 | 语义接合（标题属于下一组） |
| 表头表体 | `thead` ↔ `tbody` | 0 | 控件内部结构（`data-gap-internal`） |
| 侧栏项间 | `.nav-item` ↔ `.nav-item` | 2 | 紧凑档（`data-gap-tight`） |
| 工具组 | `.side-tools` 内两件 | 2 | 同族紧凑档 |
| 图标文字 | `.mnav-item` `svg` ↔ `span` | 2 | 控件内部结构 |

做法：在源码加四个归因属性（`data-gap-join|internal|tight|cover`），一次性全站覆盖，之后 `gap-scan.mjs` 只报未标项。

## 6 未覆盖边界

- 弹层只真打开了 `#mInbound`（其余 11 个按同一模板推断，未逐个开）；下拉/日期选择器、Toast、二次确认未覆盖。
- 未做键盘 Tab 顺序与焦点环的逐屏实走。
- 未测 768 / 1280 中间档；未测 200% 缩放。
- M3/HIG 未按 kit 值逐项比对（`#53` `#54` 仍待办）。
- 数据态：只测 demo 演示数据，未测超长文本、0 条、上百条。

## 7 修复顺序建议

1. P1-1 弹层 footer：`.frm` 加 `padding-bottom` 或 footer 改 `position:sticky` + 内容 `scroll-padding-bottom`；12 个 overlay 一次改。
2. P1-2 M3 导航行高：`.nav-item` `line-height` 抬到 ≥1.4。
3. P2-1 删 `.qhr` 负 margin，改由上一行 `margin-bottom` 承担。
4. P2-4 窄屏表格补 `th` 标签（`data-label` 方案），三皮肤统一字段顺序。
5. P2-2 / P2-3 / P2-5 / P2-6 与 P3 四项随后。
6. 间距归因属性一次性落地，再跑 `gap-scan.mjs` 复核到 0 未标项。

---

## 8 第二轮扩展（同日，针对「再跑一次还会发现新问题」）

补充覆盖：18 个弹层逐个真打开（原只开 1 个）× 4 皮肤 × 390/768/1440、768/1280 两档补测、深色对比度、满数据态（入站 50 行 / 账号 20 行）、同参数复跑一致性。

### 8.1 新增发现

| 级 | 问题 | 读数 | 覆盖面 |
|---|---|---|---|
| P1 | 弹层首屏压字（mInbound 390） | 未滚动 −14.9px，滚到底 +15.9px | 仅 base 390；hig/ant 为 0 贴合、m3 靠滚动撑开 |
| P2 | base 深色表头对比度不足 | `TH` 11.5px，对比度 **2.1**（要求 4.5） | base 深色 backups 页 × 3 档；其余三皮肤同项为 0 |
| P2 | 满数据操作列溢出 | `td.ta-r.ib-acts` dx **6px**，50 行全中 | base 1440 inbounds；m3 为 `td.mid` dx 4px（48 行） |
| P3 | 弹层普遍多 4px 滚动 | 18 个弹层 × 768/1440 全部 `scrollHeight = clientHeight + 4` | 四皮肤一致，来自 `.foot` 外边距与 `.modal` 内距叠加 |
| P3 | 弹层内问号 16×16 | 8 个弹层各含 1–3 个 `.qh` | 四皮肤一致 |

### 8.2 撤回与修正

- 「overview 390 KPI 左重右轻」：复核为误判，三列等宽，撤回。
- 「390 账号卡片行高 98/114 不齐」：admin 行自带「受保护」替代按钮行，属内容差异，撤回。
- 「视图级低对比 18 屏」：探针三个解析 bug 造成（见 8.3），修正后亮色低对比为 **0**。

### 8.3 探针自身的三个 bug（为什么两次跑结果不同）

这一轮真正的教训不是"又发现了缺陷"，而是**夹具和解析器先错了**：

1. `rgb()` 解析只认 3 个分量，`rgb(27,109,224)` 的 alpha 取到 `undefined`，主按钮被判"白字白底"（1.07），假红 18 屏；
2. 现代浏览器背景返回 `color(srgb 0.96 0.94 0.91)`，按 0–255 解读后接近黑，再假红一批；
3. 把 `setScheme`（配色方案）当成明暗开关，第一次"深色全绿"其实是亮色复跑——**假绿**；改用 `setMode` 后 base 深色表头 2.1 才暴露。

另：inbounds 表体第一次取 `#extbody`（gen 页的），行高全 0，也是夹具错。

### 8.4 复跑一致性

同参数（base / light / 390·768·1280 / 10 视图 = 30 屏）连跑两次，逐屏比较 `overflow / clipN / smallN / tinyN / lowContrastN` 与截断元素清单：

**差异 0 项（30/30 一致）。**

### 8.5 仍未覆盖（NOT-TESTED）

- Windows classic 滚动条（占 17px）下表格列宽——本机 macOS 为 overlay，测不出；
- 200% 缩放、系统字号放大；
- 键盘 Tab 全序列与焦点环；
- 弹层内表单校验错误态、Toast、二次确认；
- 权限只读态。

---

## 9. 修复记录（2026-12-19 收口）

### 9.1 报告内缺陷：全部已修

| 编号 | 缺陷 | 改法（selector / 出处） | 复验读数 |
|---|---|---|---|
| P1-1 | 弹层按钮条压住正文（base −15 / m3 −210） | `.modal` 改 `flex column; overflow:hidden`，18 个弹层各插 `.mbody`（标题固定 / 正文滚动 / 操作条常驻）；`.foot` 去 sticky | 18 弹层 × 4 皮肤 `A_overlap=0` |
| P1-2 | M3 导航标签被裁 2px | `#nav .nav-item` 60 高；`.qh` 类标签 72；矮窗档 52 | `clipped=0`（264 屏） |
| P2-1 | `.qhr` 用 −2px 抵行高 | `.qhr` 整条删除，问号并入 `h3`（43 处全并） | `neg=0`（264 屏） |
| P2-2 / P3-1 | `.qh` 热区 16、字号 10 | `::after{inset:-4px}` → 24×24；字号 10→11 | 命中区 24 |
| P2-3 | `.ob-cond` 空 title | `title="${r.summary || "—"}"`，默认行也补 title | `clip=0` |
| P2-4 | 390 管理员表丢字段名 | `labelize()` 抄 thead 成 `data-th`，CSS `::before` 渲染 | 五字段名齐全 |
| P2-5 | HIG 底栏缺主题入口 | 去掉 `.side-foot{display:none}` | 三皮肤均为 5 tab + 1 入口 |
| P2-6 | 空卡 190px | 「订阅输出」两条 `.qhr` 删除，问号并入 `h3` | 卡高回落 |
| P3-2 | `.lnk` 四规格并存 | 统一 `inline-flex; min-height:24px` | — |
| P3-4 | HIG / M3 窄屏顶栏是浮卡 | 两皮肤 `.cmdbar` 窄屏改贴边（去 margin / 圆角 / 阴影） | 四皮肤 `radius:0 margin:0 w:390` |
| 二轮-1 | base 深色表头对比度 2.1 | `var(--bg-2,#f7f8fa)` → `var(--hover)`（`--bg-2` 全站从未定义） | `B_lowC=0` |
| 二轮-2 | 满数据操作列溢出 6px | 入站表 colgroup 末列 120→132 | `ovf=0` |
| 二轮-3 | 18 弹层多 4px 滚动 | `.modal` 改 `overflow:hidden` + `.mbody` 承接滚动 | `A_clip=0` |

### 9.2 本轮新发现并修复（8 项）

1. **`.upd-tbl` 全表无行线**——四行以上读不出归属。补 `thead th` 与 `tbody td` 的 `border-bottom`，末行去掉。
2. **`v-traffic .tr-rank` 字号 10.25px**——`.82em` 在 12.5px 父级下算出来低于 11 字阶下限。改 11px。
3. **M3 导航三档标签裁字**——60/72/52 三档都按「height 直接比内容」算的，漏了 padding 与 border：备份项需 14+32+3+17+4+1=71，给了 66。按内容区重算。
4. **43 处问号孤悬**——`.qhr` 是「右对齐一行只放一个小圆」，卡里出现 1~3 枚孤悬圆点（ops 页同时三枚）。全部并入标题行；`h3` 是 `flex+gap:9`，去掉 `.qh` 多余的 `margin-left:6`。
5. **HIG / Ant 按钮 20 高**——低于 WCAG 2.2 2.5.8 的 24 下限。`.btn{min-height:24px}`，弹层内 `.modal .btn` / `.foot button` 同。
6. **表头排序命中区 19 高**——`.th-sort` 补 `padding:8px 0` → 35 高，表头行 40 不变。
7. **`.drift` 圆点悬在文字上方 16px**——圆点原是独立 flex item，390 换行后独占一行。改正文首行的行内伪元素。
8. **`.drift` 动作钮掉行后贴左**——`.drift>.btn{margin-left:auto}`。

### 9.3 复验（264 屏 + 30 弹层 × 4 皮肤）

- 240 屏主矩阵：`neg=0 / clip=0 / ovf=0 / tiny=0`（`near` 4098 条为已登记紧凑档）
- 54 项弹层 A 阶段：`overlap=0 / overflowX=0 / clip=0 / small=0`
- 30 弹层 B 阶段：`B_ovf=0 / B_clip=0 / B_lowC=0 / B_tiny=0`，`B_small=3` 仅剩表格行内 checkbox（原生 16×16，按 UA 控件例外，已在 UFA 点名）
- 390 全视图滚到底：80 态 `gap≥12px`，无底栏压内容

### 9.4 方法层（UFA）同轮更新

新增「裁切与命中区」一章：裁切三问（overflow visible 不算裁 / 纵向一律判 / 横向 ellipsis+title 算刻意）、命中区三问（读命中区不读可见框 / label 内 checkbox / 同组相邻与 UA 控件例外须点名）、内容区算高（height 要减 padding 与 border）。本轮 184 条截断告警里 176 条是这三条判据缺位的假红。

### 9.5 仍未覆盖

同 §8.5 五项（Windows classic 滚动条 / 200% 缩放 / Tab 全序列 / 弹层错误态与 Toast / 权限只读态）。

### 9.6 收尾肉眼复核又抓一处：画布画到卡外（1440 也有，只是不明显）

**现象**：M3 1024×768 概览首屏，「更多数据 关键指标·用户占比·流量排行」整条压在入站流量曲线上，y 轴刻度被推出视口。

**根因三层**，不是一条 CSS：

1. `drawFlowChart` 的回退值是硬编码 268。`.ov-cb` 自己是被画布撑开的，`cb.clientHeight` 量出来永远是上一帧的画布高，于是「量容器」这个意图在卡被压矮时完全失效，直接回 268。
2. `.ov-pair{flex:1;min-height:0}` 让两卡等高吃满视口；1024×768 下卡只有 166 高，而卡内「头部 84 + stats 60 + 画布 268」需要 412。
3. `.chart-wrap[data-fill]` 没有 `overflow:hidden`，画布超出的部分不受任何约束，直接盖到下一行。

**修**：

- 回退时改从**卡片可用高度**倒推：`card.clientHeight − padding − 头部 − stats − 24`，>60 就用这个值；兜底值从 268 降到 120。
- `.chart-wrap[data-fill]{overflow:hidden}` 兜底裁住。
- 新增 `@media (min-width:881px) and (max-height:840px)`：矮窗下 `.ov-pair{flex:0 0 auto}` + 卡 `flex:0 0 auto;min-height:0`，两卡按各自内容高、页面自己滚。

修后读数（`probe-ov.mjs`）：1024×768 卡 166→316、画布 174、画布底 559 < 卡底 631；「更多数据」条 663，与画布净空 103px。1440×900 画布 186（此前 268 溢出 41）。390 不变。

**为什么 240 屏矩阵没抓到**：`neg/clip/ovf` 判的是**兄弟元素之间的间距**与**自身上下文裁切**，而「画布超出父卡、盖住后面的兄弟行」是**后绘制元素覆盖**——它不改兄弟间距（间距仍是 24），也不触发父级 `scrollWidth/Height`（父级 overflow 默认 visible）。这条已作为判据缺口补进 UFA 的「裁切与命中区」：**父级 overflow 为 visible 时，必须单独比一次「子元素矩形是否越出父矩形」**，不能只靠滚动量。

复验：264 屏 `neg=0 / clip=0 / ovf=0 / tiny=0`，与 9.3 一致，无回归。

### 9.7 判据补一条并自证抓得住

`audit.mjs` 新增第 3.5 段「子矩形越出父矩形」：遍历 `canvas / img / svg / video / iframe`，父级 `overflow` 三向都是 `visible` 时比矩形，越出 >2px 记 `spill`。

**反证**：取 `02cd879` 的 `demo.html`（修复前）同参数跑——

| 屏 | 修复前 | 修复后 |
| --- | --- | --- |
| m3 / light / 1440 / overview | `spill=1`（越界 41px） | `spill=0` |
| m3 / light / 1024 / overview | `spill=1`（越界 173px） | `spill=0` |
| m3 / light / 390 / overview | `spill=0` | `spill=0` |

判据不是「改了代码所以变绿」，而是同一判据在旧产物上先报红、在新产物上报绿。

264 屏终版读数（`results-all.json`）：`neg=0 / clip=0 / ovf=0 / spill=0`；`smallTargets` 计入既有豁免表（表格行内 checkbox 等 UA 控件、分段控件同组）。

## 10 第五轮：把 §8.5 / §9.5 的五项 NOT-TESTED 逐项补掉

这一轮不是"再跑一次找新问题"，而是把之前明确标了"没查过"的五项真查一遍。结果：两项本来就是绿（判据错了），三项里有 12 处真缺陷。

### 10.1 Tab 全序列（1440 / 390，各 26 步）

序列：导航 10 项 → 设置 → 主题 → 命令面板 → 页内链接与问号 → 动作按钮 → 图表分段 → 更多数据 → 输入框。无焦点进入隐藏元素、无越出弹层、焦点环 26/26 都有。

**上一轮报的「1 个 input 无焦点环」是判据假红**：`.input:focus` 用 `border-color` + `box-shadow` 过渡，脚本在 `focus()` 之后立刻读计算样式，读到的是过渡起始值。等 140ms 后，`:focus-visible{outline:2px solid var(--focus)}` 与 `.input:focus` 都生效。

### 10.2 200% 缩放（720×450，4 皮肤 × 10 视图 = 40 屏，另跑 1440×900 对照 40 屏）

终态 80 屏 `neg=0 / ovf=0 / spill=0 / clip=0`。

**但这一项前后报了四轮红，全部是判据自己错**，四层依次是：

1. 同排元素纵向天然重叠 —— 横排容器里两个元素 `top` 也在同一带，按矩形相交判必报负间距；
2. `<g>` 里 `circle` 与 `path` 是 SVG 内部图形，不是布局子元素；
3. `flex-wrap:wrap` 之后，第二行的元素 x 起点又靠左，与第一行末元素比 x 必然"重叠"；
4. `display:block / table` 的容器里相邻子元素（`<td>`、`<span>`）也天然同排。

四层过滤后的判据是：**只在 `display:flex|grid` 的容器里判、只判主轴、`wrap` 先按 `top` 分行、跳过 SVG 内部与 `position:absolute`**。这条写进了 UFA。

### 10.3 只读态（viewer）：真缺陷 11 处，全修

做法：`document.body.dataset.role="viewer"` 后逐页统计仍可见的写操作按钮。四皮肤一致，泄漏如下（修前）：

| 页面 | 停权后仍可见 | 处理 |
| --- | --- | --- |
| 概览 | 应用全部修订、重启内核 | 加 `need-admin` |
| 入站 | 批量删除（选中后出现） | 加 `need-admin` |
| 生成 | 删除外部节点 | 加 `need-admin` |
| 运维 | 面板回滚、组件回滚 | 加 `need-admin` |
| 运维 | 下载并更新重启 | 加 `need-admin` |
| 设置 | 管理员删除 | 加 `need-admin` |
| 备份 | 单条删除 | 加 `need-admin` |

修后四皮肤仅剩「导出 / 导出 CSV / 导出报告 / 新建备份」——读操作，保留是刻意的。

**注意**：真正的会话里 viewer 进不了 gen / ops / backups（`VIEWER_VIEWS` 只放 overview / inbounds / outbounds / traffic / settings），所以其中几处是"纵深防御"，不是当下可达的泄漏。但概览的「应用全部修订 / 重启内核」在可达页上，是实打实的泄漏。

### 10.4 弹层 + Toast 同屏：真缺陷 1 处，已修

390 实测：toast 在 `top:18`，弹层标题与右上关闭区也在顶部，toast 整条压住标题，用户看不到自己在哪个弹层、也点不到关。

修：`syncBodyLock()` 里按浮层现状给 `body` 打 `data-overlay`，`.toasts` 在浮层打开时落到底部 `bottom:124px`（先试 96px，m3 下压到操作条，改 124）。复测 390/1440 × base/m3：不盖标题、不盖操作条。

### 10.5 唯一仍未测：Windows classic 滚动条

macOS 是 overlay 滚动条，不占宽度，测不出经典滚动条 15–17px 占宽后的换行与截断。需要在 MS-7B18 上开一次实测。**已在下一轮（§11）补测：Windows headed 下 `sbw=15`，面板内容容器 `.main` 自身占 9px，内容净空 44px 未被压。**

### 10.6 这一轮的结论

五项里：2 项原本就是绿的（Tab、200% 缩放），错的是判据；2 项各有真缺陷（只读态 11 处、toast 1 处），已修；1 项受平台限制测不了，如实留着。

264 屏主矩阵回归：`neg=0 / clip=0 / ovf=0 / spill=0`。

## 11 第六轮：Windows 7B18 实机验证（关掉 §10.5 的唯一未覆盖项）

前五轮全在 macOS 上跑，`sbw` 恒 0 —— 那是 overlay 滚动条，经典 15–17px 占宽的场景根本没进过判据。这一轮把仓库 clone 到 Windows（`C:\Users\Tyler Zhang\tp-win-audit`，`git clone --depth 1`，`demo.html` 由 CRLF 检出后 1,155,781 字节，与仓库内 1,134,432 字节 LF 版内容一致），用系统 Chrome（`C:\Program Files\Google\Chrome\Application\chrome.exe`）+ `playwright-core` 跑。

### 11.1 先确认渲染模式，再谈读数

| 场景 | `innerWidth − clientW` | 结论 |
| --- | --- | --- |
| headless，纯长页面 | 0 | overlay，不占宽 |
| headless，面板 | 0（`.main` 也 0） | overlay |
| **headed，纯长页面** | **15** | classic，占宽 |
| headed，面板 `.main` | `offsetWidth 784 − clientWidth 775` = **9** | 滚动条落在内容容器内部 |

`--disable-features=OverlayScrollbar` 与 `FluentOverlayScrollbar` 在 headless 与 headed 下全部无效（`sbw` 仍 0/15 不变），说明 headless 的 overlay 是编译期行为，不能靠 flag 打开 classic 形态。**结论：滚动条类判据只能在 headed 结案，之前 mac 上的一切「滚动条预留」结论都不作数。**

遮挡复核（1024×600，base/settings，headed）：`.main` 内容右界 = 240 + 775 = 1015，最右卡片右沿 971，**净空 44px**；`.main` 纵向 `scrollHeight 2217 / clientHeight 600`，滚动条 9px 未压到任何文字或可点区。四皮肤 × 10 视图无一例外。

### 11.2 160 屏 × 2 遍，逐屏 diff = 0

矩阵：4 档尺寸（1440×900 / 1024×768 / 390×844 / 720×450）× 4 皮肤（base/hig/m3/ant）× 10 视图，headed，判据含负间距、横向溢出、越出父矩形、文本裁切、滚动条占宽、内容右净空。

```
run1  TOTAL 160  BAD 0
run2  TOTAL 160  BAD 0
逐屏 diff（neg/ovf/spill/clip/gapR/sbInMain 六项）  TOTAL-DIFF 0
```

这是「复跑一致」第一次在真 classic 滚动条环境下成立。

### 11.3 144 个弹层屏（18 弹层 × 4 皮肤 × 1024/390）

`mConfirm`（二次确认）与 `mView`（长文本修订详情，20 段）按真实调用路径造：`ask("删除入站？", …)`、`viewContent(title, 长串)`，不是只 `openModal`。

量：标题与正文是否相交、正文与操作条是否相交、弹层是否越出视口、正文横向是否溢出、关闭命中区尺寸。**144 屏 0 处异常**（`mInbound` 正文 `scrollHeight 529 / clientHeight 494` 是设计内的正文滚动，不是裁切）。

**一笔假红**：我在断言里写了「弹层应有独立关闭按钮 `.mclose`」，实测 18 个弹层都没有——关闭靠遮罩点击（`.overlay[data-act=closeModal]`）+ 操作条「取消」，144 屏因此全报 `no-close-btn`。这是探针假设错，不是产品缺件；操作条有明确出口，不判缺陷。

### 11.4 390 底栏不遮内容（40 屏）

用户提供的截图里，设置页「管理员账号」最后一行 `noc-watch` 正压在底部导航下沿。实测是**未滚到底**的正常状态：滚到底后，最后一个内容块底边与底栏顶边净空 ≥ 8px，4 皮肤 × 10 视图 40 屏 `BAD 0`。

### 11.5 DPR 2（高 DPI）不重排，半像素底边不判缺陷

用 `deviceScaleFactor: 2` 跑 1024×768 × 4 皮肤 × 10 视图 40 屏：`devicePixelRatio 2`、`viewW 703`、`.main` 滚动条 9px，与 DPR 1 逐屏一致，**diff 0**。

34 屏出现卡片/表格行底边落在 0.44～0.9 的小数上（`229.44`、`738.19`），成因是文字行高累加，不是布局错位；DPR 2 下该边界落在设备像素整数上，渲染清晰。**判定：不修，记边界。**

### 11.6 零间距的合法举证（用户的截图现场）

390 设置页 `#v-settings .adm-tbl tbody tr` 三行矩形间距实测 **0**，但每行 `padding: 12px`（上下），视觉净空 = 12 + 12 = **24px**，正好落在 24 令牌档。归因 `data-gap-internal`（行本身是表格行的结构），**不加 margin**——加了就是给「看起来有间距」凭空造一个出处，等于把块间距账做脏。

### 11.7 这一轮的三笔假红与它们的方法代价

| 假红 | 表层现象 | 真因 | 落进 UFA 的判据 |
| --- | --- | --- | --- |
| 1 屏 `neg=3`（390 base/settings，重叠 140～167px） | 只在 headless 复现，headed 不复现 | 入场动画/过渡未结束时量矩形 | 量前等 `getAnimations()` 清空 + 两帧 rect 一致 |
| 34 屏「内容右溢出 40～486px」 | 卡片右沿越出 `.main` 内容区 | 表格在 `.tbl-wrap{overflow-x:auto}` 里横滑，属既有设计 | 向上查祖先 `overflow-x`，`auto|scroll` 即跳过 |
| 144 屏 `no-close-btn` | 说弹层没有关闭按钮 | 探针假设 DOM 有 `.mclose`，实际靠遮罩 + 取消 | 探针的每个结构假设先枚举 DOM 再断言 |

加上 §10 的四层负间距假红，这个项目累计有 **7 种「判据自己错」**。它们的共同点不是算错，是**假设了页面结构或采集时机**。

### 11.8 结论

- §10.5 的唯一未覆盖项（Windows classic 滚动条）**已关闭**：headed 15px / 容器内 9px，内容净空 44px，四皮肤十视图无遮挡。
- 本轮**没有发现新产品缺陷**。这不是「运气好」，而是判据前置条件（渲染模式 + 几何稳定 + 滚动容器排除 + 结构假设先证）补齐后的结果：同一产物两遍 diff 为 0。
- 仍未覆盖：真浏览器页面缩放（Ctrl+= 到 200%）在自动化里无法触发，只能用 CSS 视口减半等价近似（§10.2 的 80 屏）+ DPR 2 的本轮 40 屏双证；iOS Safari / Android Chrome 真机未测。
