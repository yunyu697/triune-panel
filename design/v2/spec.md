# Triune Panel · 设计稿 v2：在原版上增加两套皮肤

这一版不做第二份界面。产物只有一份 `panel.html`，它的 DOM 逐字来自 `demo.html`（即 `internal/webui` 的构建产物），
皮肤层是两片 CSS。**导航、菜单、页面结构、外观菜单原有四项、7 套配色、亮暗、密度、圆角，全部是原版的**，
所以「结构没动」不是承诺，而是能拿选择器比出来的。

- `panel.html` —— 可交互稿：原版界面 + 2 套皮肤，右上「主题外观」里多一行「皮肤」
- `skins/hig.css`、`skins/m3.css` —— 皮肤层，只允许改形状 / 材质 / 字重 / 密度偏移
- `tokens/schemes.json` —— 原版 14 个主题组合（7 配色 × 亮暗），从 `demo.html` 的 THEME 块解析，唯一色值来源
- `tokens/skins.json` —— 皮肤的骨架旋钮（圆角、材质、字重），用于评审对照
- `mapping.json` —— 皮肤覆盖项 → 选择器 / 属性 / 三套皮肤各自的取值（实现映射）
- `scripts/build-preview.mjs` —— 从 `demo.html` 合成 `panel.html`
- `scripts/verify.mjs` —— 同视口实测验收：3 皮 × 7 配色 × 2 模式 = 42 组合
- `shots/` —— 验收截图（桌面 1440×900、移动 390×844，均由脚本实测产生）

## 一、依据与不变量

| 皮肤 | 规范 | 口径 | 出处 |
|---|---|---|---|
| 原版 | 现状 | 不动 | `internal/webui/index.html` |
| `hig` | Apple Human Interface Guidelines | macOS 26 / iOS 26 现行 | Materials、Sidebars、Toolbars、Buttons、Lists and Tables |
| `m3` | Material Design 3 | M3 Expressive（2025） | Color roles、Shape、Elevation、Navigation、Buttons、Cards、Dialogs |

不变量（验收脚本逐条盯着）：

1. **导航四组九项**：概览 / 流量与审计 / 出站与路由 / 主机状态 / 入站与用户 / 节点与配置 / 更新与证书 / 备份管理 / 偏好与安全——标签与顺序与原版完全一致。
2. **外观菜单**：亮色·暗色、色彩方案（7 套）、界面密度、圆角风格四项位置和文案不动；皮肤只在亮暗之后插入一行。
3. **颜色零改动**：`--acc` / `--acc-text` / `--bg` 等逐组合与 `tokens/schemes.json` 比对，皮肤层不允许出现任何颜色字面量。
4. **两根轴照旧**：圆角与密度只做 `calc(var(--r*) + n)` / `calc(var(--dens-*) * k)` 这类相对变换，写死 px 即失败。
5. **材质纪律**：`backdrop-filter` 只出现在 `.side`、`.cmdbar`、`.tpop` 这些控制层；`.card` 必须为 `none`。
6. **一屏一处强调色**：实心强调只有侧栏「应用配置」；行内动作走中性色。

## 二、两套皮肤到底差在哪

| 维度 | 原版 | Apple HIG | Material 3 |
|---|---|---|---|
| 侧栏 | 实色 + 1px 边 + 浮起阴影 | 90% 半透明 + blur(30px) saturate(180%)，边框降到 70% 线色 | surface 混 3% 强调色，无边框无阴影 |
| 导航项 | 圆角 `--r`，选中带左侧 3px 竖条 | 32 高、圆角 `--r+1`、选中 = 强调色 14% 淡底 + 强调色文字，去竖条 | 40 高、全圆角、选中 = `secondaryContainer` 胶囊 |
| 主按钮（应用配置） | acc→acc2 渐变 + 光晕 | 扁平实色，圆角 `--r+3` | 扁平实色，全圆角 |
| 命令条 | 实色 + 1px 边 | 88% 半透明 + blur(24px)，0.5px 描边 | bg 混 4% 强调色，无边框无阴影 |
| 内容卡 | 白底 + 边框 + 阴影 + 顶部渐变线 | 哑光、发丝边、圆角 `--r-lg+4`、去掉渐变线 | tonal（混 10% 强调色）、无边框无阴影、圆角 `--r-lg+6` |
| 按钮 | 圆角 `--r` | 圆角 `--r+2` | 全圆角 filled |
| 分段 | hover 底 | 凹槽 + 白色滑块 + 1px 阴影 | 描边 + 选中胶囊 |
| 表单 | 描边 | 描边 + 聚焦光晕 | 填充式 + 聚焦 1px 边 |
| 表格 | 中性表头 | 11px 大写字距表头 | tonal 表头 + 5% 行悬停 |
| 弹窗 | `--r-xl` + 边框 | `--r-xl+2`，更收的投影 | `--r-xl+8`，elevation 靠阴影 |
| 字重 | 650 标题 | 590 导航 / 600 小标题 | 500 为主，靠色调分层 |

两套皮肤都**不换字体栈**：本机没有 Roboto 时，卡片头那几个符号字形会掉进兜底字体渲染成乱码（实测过一次，已修）。

## 三、登录页：两套重画，不沿用原版构图

原版登录页是「左表单 44% + 右品牌玻璃面板」的双栏。用户已明确不要沿用，因此两套皮肤各自重画，DOM 不动（仍用原有 `.login-*` / `.la-*` 类），只换构图与材质；配色、亮暗、密度、圆角四轴照旧由原版变量给。

| 维度 | 原版（参照） | Apple HIG | Material 3 |
|---|---|---|---|
| 构图 | 左 44% 表单 + 右品牌面板 | 一屏一张卡居中，品牌面板整块撤掉 | 全幅舞台 + 中央大卡，品牌面板拆成卡下三枚能力块 |
| 背景 | 点阵 + 两团柔光 | bg + 两团强调色柔光（10% / 6% 径向） | bg + 两团强调色柔光（14% / 10% 径向） |
| 卡片 | 382 宽、`--r-xl`、玻璃 + 浮起阴影 | 396 宽、`--r-xl+4`、发丝边 + 极浅双层阴影、哑光 | 460 宽、`--r-xl+8`、`color-mix(acc 7%, card)`、elevation 阴影、哑光 |
| 标识 | acc→acc2 渐变方块 | 居中、扁平 `var(--acc)`、圆角 11 | 左对齐、46 实心方块、圆角 14 |
| 字段 | 描边，高度原版 | 38 高、文字色 4% 混底、发丝边，聚焦 3.5px 软光晕 | 46 高 filled（文字色 8% 混底、无边框），聚焦 1px 强调色底边 |
| 主按钮 | 渐变 + 光晕 | 全宽 38 高扁平，`--r+3` | 全宽 48 高 filled 胶囊 |
| 忘记密码 | 卡片内提示 | 降到脚注：上发丝边 + 11.5px | 转 tonal 提示块 |
| 能力说明 | 右侧三条 feature | 随面板撤掉 | 卡下 3 列 tonal 小块（图标 28 圆角 9） |
| ≤760px | 单栏 | 卡片内距收紧到 30/22 | 顶部对齐、卡 24/20、能力块 3 列、说明文字隐藏 |

取值纪律：登录页同样零新增色值，全部走 `--acc` / `--card` / `--text` / `--muted` 与 `color-mix()`；卡片 `backdrop-filter` 显式置 `none`（原版 `.login-card` 在「允许透明」媒体查询里带 24px 模糊，皮肤必须显式覆盖，否则哑光不成立）。

预览方式：原版演示模式（`#demo`）会直接 `showApp()`，登录页永远不出现；设计稿用 `?login=1` 把两屏换回来（`panel.html?skin=hig&login=1#demo`），只作用于预览链接，不改原版逻辑。

二次验证态与错误态也已覆盖：`?login=2fa` 展开验证码行，`?login=err` 保留一条错误提示；两者对每个皮肤 × 亮暗出图并断言（验证码行可见、标签与说明非空、错误提示出现且文案正确、提示条按皮肤换了材质——原版左侧 3px 色条，HIG 改为发丝边浮层，M3 改为整块 tonal 容器）。

## 四、外观菜单与取值优先级

`主题外观` 弹窗现在的顺序：亮色·暗色 → **皮肤** → 色彩方案（7 套）→ 界面密度 → 圆角风格。

- 皮肤写 `data-skin="base|hig|m3"`，记忆键 `triune_skin`，也支持 `?skin=hig` 定格。
- 亮暗 / 配色 / 密度 / 圆角仍是原版那四组键：`triune_mode`、`triune_scheme`、`triune_density`、`triune_radius`。
- 皮肤不参与颜色计算，只影响形状与材质，所以「换皮肤」不会让某套配色失真。

## 五、怎么验收

```bash
cd design/v2
node scripts/build-preview.mjs      # demo.html + skins → panel.html
node scripts/verify.mjs             # 42 组合 × 9 条断言 + 皮肤生效断言 + 静态纪律检查
node scripts/verify.mjs --quick     # 只跑 2 套配色
node scripts/verify.mjs --skin=hig  # 只验一套皮肤
```

脚本用 Chrome DevTools 协议（Node 22 自带 WebSocket，不装 Playwright），headless 跑、不弹窗口。产物：`shots/*.png` + `shots/report.json`。

断言分四类：

- **A 令牌**：`--acc` / `--acc-text` / `--bg` 必须等于 `tokens/schemes.json` 里对应组合的原值。
- **B 结构**：导航 9 项且顺序不变；`#skinSeg` 恰好 3 项；必须已进入主界面（不是停在登录页）。
- **C 生效**：`.card` 的圆角与材质在原版与两套皮肤之间确实不同。
- **D 纪律**：`.card` 的 `backdrop-filter` 必须为 `none`（原版作为参照不要求）。
- **L / L2 登录页**：停在登录页、皮肤属性、`--acc`/`--bg` 与令牌逐值相等；HIG 撤掉品牌面板、M3 转能力块；二次验证行与错误提示按皮肤生效。

另外有静态检查：`skins/*.css` 里出现颜色字面量直接判失败。

## 六、已知取舍

- 皮肤是 CSS 层，所以只改「形状 / 材质 / 字重 / 密度偏移」。M3 的 FAB、rail 这类**需要增删 DOM** 的特征不做——那会动菜单结构，正是上一版的问题。
- headless 截图里 `backdrop-filter` 不渲染，HIG 的半透明在图上会比真机「实」一些；材质是否生效由 `computedStyle` 断言，而不是看图。
- 数据仍是演示数据（2 个入站、3 个用户、14 天流量）。
- 落地到运行界面已完成，不再需要手工并样式：`deploy/build-skins.py` 把 `skins/*.css` 写进 `index.html` 的 `/* SKINS:BEGIN */ … /* SKINS:END */` 块（`--check` 可校验一致性）；`#themePop` 里那一行皮肤分段、`app.js` 的 `triune_skin`/`setSkin`、`boot.js` 的首帧 `data-skin` 都已接上，DOM 与菜单结构未动。
- 编排顺序：改皮肤先改 `design/v2/skins/*.css` → `python3 deploy/build-skins.py` → `python3 deploy/build-demo.py` → `go test ./...`；直接改 `index.html` 的皮肤块会被 `TestSkinAxisWiring` 与 `--check` 拦下。
