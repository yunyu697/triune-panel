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

规范引用：本稿按 **DPP-1.0** 执行（§7.1 数值分离、§7.2 官方 kit 取值、§7.3 kit 共用缓存）；标准版本以正文头部为准，开工先跑 `kits.py check`，本文件不写版本号（§15.6）。条款正文只在
`design-system` 仓库的 `DESIGN-PARITY-STANDARD.md`（位置按 `~/.dpp/machine.json` 解析），本文件不复制；
皮肤取值登记见 `tokens/skins.json` 的 `kit` 段，kit 缓存状态用 `kits.py verify` 查。

## 一、依据与不变量

| 皮肤 | 规范 | 口径 | 出处 |
|---|---|---|---|
| 原版 | 现状 | 不动 | `internal/webui/index.html` |
| `hig` | Apple HIG（AppKit 27.2.1 运行时） | 控件 24 / 分段 28 / 轨道 32 / 字号 13·11·9 | `design-system/tools/hig-metrics/hig-appkit-27.json` |
| `m3` | Material 3 | 形状与颜色角色已实现；组件尺寸 **pending-baseline**（官方 kit 未取得） | Color roles、Shape、Elevation、Navigation |
| `ant` | Ant Design 5.29.3 | 控件 32 / 菜单 40 / 表格 54 / 圆角 6·8；移动按 Mobile 5.28.0 | antd 5.29.3 `theme.getDesignToken()` + `ant-design-resources.sketch` + Mobile 5.28.0 fig |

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

- 弹窗为宽浮层：宽 640，皮肤四档同排、配色卡四列；`<=560` 时皮肤与配色都退回两列，避免名称被挤断。
- 浮层不是常驻面板：点到浮层外、焦点移出、窗口失焦都会收起；Esc 与再次点「主题外观」仍可关闭。
- 皮肤写 `data-skin="base|hig|m3|ant"`，记忆键 `triune_skin`，也支持 `?skin=hig` 定格。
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
- **B 结构**：导航 9 项且顺序不变；`#skinSeg` 恰好 4 项；必须已进入主界面（不是停在登录页）。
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

## 七、图标与图表：造型按皮肤分家（v2.4.5 已落地）

### 为什么现在才做

前六节只管「骨架」：圆角、材质、密度、字体。图标与图表两处一直躺在共用层，实测：

- `internal/webui/index.html` 33 个内联 svg，`stroke-width` 用了 **7 种值**（1 / 1.5 / 1.9 / 2 / 2.2 / 2.4 / 2.6），皮肤层里跟 `svg / stroke` 相关的规则 **0 条**。
- `internal/webui/app.js` 的 `drawFlowChart / drawSpark / drawDonut / drawBars` 把线宽、端帽、网格透明度、面积 alpha 写死 **11 处**，换皮肤一根线不变。

按 §7.1「共用层只放结构…控件造型属于皮肤可改项」，这是违例；按「四套长得一样就不需要四套皮肤」的口径，这就是用户看到的「图标、图表在不同皮肤下一个样」。

### 交付物

| 文件 | 作用 |
|---|---|
| `appearance.html` | 造型稿：三列同视口并排，可切亮暗 / 7 配色 / 1–3× 放大；图标与图表全部现画 |
| `tokens/appearance.json` | 唯一期望值：图标 7 个令牌 + 图表 12 个令牌，逐皮肤给值、给依据 |
| `tokens/icons-m3.json` | M3 的填充字形（Material Symbols Rounded · fill1 · 24dp），只有路径，无颜色 |
| `scripts/build-appearance.py` | 把上面三份令牌内联进 `appearance.html`（`--check` 校验一致性） |
| `scripts/verify-appearance.mjs` | 同视口实算验收：3 皮 × 7 配色 × 2 模式 = 42 组，四类断言 |

### 数值（摘自 `tokens/appearance.json`，改值只改那里）

| 令牌 | 原版 | Apple HIG | Material 3 | 口径 |
|---|---|---|---|---|
| `--ico-sw` | 2 | 1.6 | 0 | 描边宽度；填充字形不描边，故为 0 |
| `--ico-fill` | 0 | 0 | 1 | 1 = 显示填充组、隐藏描边组 |
| `--ico-nav / btn / head` | 17 / 16 / 20 | 16 / 15 / 20 | 20 / 18 / 24 | 填充字形等重不等大 |
| `--chart-lw` | 2 | 1.8 | 2.4 | 主曲线宽度 |
| `--chart-spark-lw` | 1.6 | 1.5 | 2 | 迷你线 |
| `--chart-grid` | solid | none | ticks | 通栏网格 / 只留基线 / 左侧短刻线 |
| `--chart-grid-op` | .45 | .25 | .5 | 网格或刻线的透明度系数 |
| `--chart-area` | .34 | .26 | .16 | 面积渐变顶端 alpha |
| `--chart-point / -r` | 0 / 0 | 0 / 3 | 1 / 2.5 | 是否常显数据点 |
| `--chart-donut-w / -cap` | 8 / butt | 9 / round | 10 / round | 环宽与端帽 |
| `--chart-glow` | 1 | 0 | 0 | 曲线下方辉光，只有原版有 |

### 结构规范与实现映射

图标**同构双组**，DOM 不因皮肤而变（这是不变量，改了 `verify-appearance.mjs` 会红）：

```html
<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor">
  <g class="i-o">…现有描边路径…</g>
  <g class="i-f" transform="scale(.025) translate(0 960)"><path fill="currentColor" stroke="none" d="…"/></g>
</svg>
```

- 共用层：`.i{stroke-width:var(--ico-sw);stroke-linecap:var(--ico-cap);stroke-linejoin:var(--ico-join)}`；两组用透明度分家——`.i .i-o{opacity:calc(1 - var(--ico-fill))}`、`.i .i-f{opacity:var(--ico-fill)}`。**不用 display 切换**：显示/隐藏要另写皮肤选择器或往每个 svg 上打属性，而透明度是令牌直接驱动的，换皮不改 DOM、不改选择器。
- 皮肤块：只写 `appearance.json` 里那 19 个令牌，**不许出现颜色字面量**（沿用 §五 的静态检查）。
- 图表：`app.js` 把 11 处字面量换成 `cssVar("--chart-*")`，并在 `draw*(...)` 收尾把实际参数挂到 `canvas.__params`，验收读它而不是重算。
- 颜色不动：图标吃 `currentColor`，图表仍取 `--chart-up / --chart-down / --grid / --muted`。

### 验收

```
python3 design/v2/scripts/build-appearance.py --check
node design/v2/scripts/verify-appearance.mjs
```

- A 令牌：5 个图标令牌逐皮肤等于 `appearance.json`。
- B 生效：`svg` 实算 `stroke-width` = `--ico-sw`；描边组与填充组的透明度分别等于 `1 - fill` 与 `fill`。
- C 图表：`__chartSnap` 里线宽 / 面积 / 网格 / spark / 环宽 / 环端帽逐项等于令牌。
- D 反同质化：三皮肤的描边宽度、侧栏尺寸、图表四项（线宽 / 面积 / 环端帽 / 常显点）**不得全同**，且四项里至少三项不同。

现状：42 组全过。反证两次均当场见红——把 HIG 的 `--ico-sw` 改成 2、把 M3 的 `--ico-fill` 改成 0，分别报 20 项未达标；还原后复绿。

### 已拍的板（2026-12-03）

1. **M3 补齐全部填充字形** —— 已落：33 个静态图标 + 15 个导航图标 + 4 个 KPI 图标，全部带 `data-ms` 与填充组。
2. **HIG 去网格可接受** —— 已落：趋势图与实时速率图共用同一套 `--chart-grid` 三态，HIG 为 `none`。
3. **原版跟着改** —— 已落：7 种描边宽度归一为 2px，全部走令牌；原版基线写进 `index.html :root`。

### 实施记录（v2.4.5）

| 项 | 做法 |
| --- | --- |
| 静态图标 33 处 | `index.html` 每个 svg 加 `class="i"`、`data-ms`、`data-sz`，删掉硬编码 `stroke-width` 与固定宽高，内层拆 `g.i-o` / `g.i-f` |
| 导航 15 个 | `app.js` 的 `ICONS` 配 `ICONS_M3`，`svgIcon()` 统一输出双组 |
| KPI 4 个 | 内联 svg 换成 `svgIcon()` 调用，与其他图标同源 |
| 尺寸两档 | `--ico-btn`(16/15/18) 与 `--ico-head`(20/20/24)；品牌盾与等待图标不绑尺寸，按原样 |
| 图表 5 处 | `drawFlowChart`（网格三态/线宽/端帽/面积/辉光/常显点）、`drawLiveChart`（网格三态/线宽）、`drawSpark`（线宽）、`drawDonut`（环厚按半径比例 0.38/0.34/0.42、端帽 butt/round）、`drawRing` 不动 |
| 可选参数 | 每个画布收尾写 `canvas.__params`，验收读实算值，不重算 |
| 防退化 | 稿侧 `verify-appearance.mjs`（42 组）+ 实现侧 `verify-app-icons.mjs`（2 模式 × 3 皮肤，读 `demo.html` 实算值） |

补一条量法教训：`build-skins.py` 会把 276 KB 皮肤 CSS 注入 `index.html`，**任何按行号锚定源码的脚本都会立刻失效**；稿侧生成器已改成按 `data-ms` 取图标。


## 八、形状与节奏：三套皮肤各自成一套刻度（v2.4.6）

### 问题（实测 + 代码证据）

用户的原话是「三套皮肤就只有一点点间距的差别，连圆角都相同」。量下来确实如此：

| | 导航行高 | 导航圆角 | 弹窗圆角 |
| --- | --- | --- | --- |
| 原版 | 37px | 10px | 20px |
| HIG | 32px | 11px | 22px |
| M3 | 40px | 999px | 28px |

根因不在数值大小，在结构：HIG 有 22 条、M3 有 17 条 `calc(var(--r…) + N)`——皮肤没有自己的形状，只是在原版基准上加 1～10px。更要命的是「圆角」和「密度」是**用户级绝对像素**（`data-radius="sharp"` 直接把 `--r-xl` 改成 8px），皮肤连自己那套形状都保不住。所以三套皮肤被压成同一个骨架，只差补丁。

### 方案：形状归皮肤，用户轴降为乘数

- **语义令牌七档**：`--shape-nav / btn / input / chip / card / dialog / panel`，三套各给各的数值，不再有「基准 + 偏移」。
- **尺寸与节奏**：`--sh-nav-h / sh-btn-h / sh-input-h / sh-pad-card / sh-gap-card`。
- **用户级圆角**退成乘数 `--shape-f`：sharp 0.6 / default 1 / soft 1.32，只调整体软硬。
- **用户级密度**只做 `--dens-f`：compact 0.82 / comfortable 1.18，作用于留白与字号，**不碰圆角**。

| 维度 | 原版·文件面板 | Apple HIG | Material 3 |
| --- | --- | --- | --- |
| 导航圆角 / 行高 | 10 / 34 | 7 / 32 | 999 / 44 |
| 按钮圆角 / 高 | 10 / 30 | 7 / 28 | 999 / 40 |
| 输入圆角 / 高 | 10 / 34 | 7 / 30 | 4 / 44 |
| 卡片圆角 / 内距 | 14 / 18 | 12 / 16 | 12 / 16 |
| 弹窗圆角 | 20 | 16 | 28 |
| 命令条圆角 | 14 | 12 | 12 |
| 依据 | 自定：控件与卡片同族圆角，靠尺寸分档，为的是同屏塞下更多状态 | 控件收方（6–7）、卡片 12、弹窗 16、行高 32、8pt 网格 | 形状刻度 4/8/12/16/28 + full；控件 40、行 44、留白 16 |

### 三条硬约束

1. 皮肤源文件里禁止 `calc(var(--r…) + N)` 这种在基准上打补丁的写法，`verify-shape.mjs` 静态扫描。
2. 用户级「圆角 / 密度」只能乘，不能换值；验收会检查「圆角轴不改行高」「密度轴不改圆角」。
3. 三皮肤在 7 个维度（行高、导航圆角、按钮高、按钮圆角、输入高、卡片圆角、弹窗圆角）里至少 4 维不同，否则判「共用骨架换色」。

### 实施

| 文件 | 变化 |
| --- | --- |
| `design/v2/tokens/shape.json` | 新增，三套皮肤的语义圆角、尺寸、节奏与用户轴乘数，唯一来源 |
| `design/v2/scripts/build-shape.py` | 新增，把 `shape.json` 写成每套皮肤的 `SHAPE` 块；`--check` 供 CI |
| `design/v2/skins/base.css` | 新增，原版的形状与节奏章节（原文里没有独立一层） |
| `design/v2/skins/{hig,m3}.css` | 删掉全部 `calc(var(--r…) + N)`，各加一节「形状与节奏」，按各自规范给全几何 |
| `internal/webui/index.html` | `:root` 里 `--r-*` 改为语义令牌别名；密度/圆角两块改成 `--dens-f` / `--shape-f` |
| `design/v2/scripts/verify-shape.mjs` | 新增，逐皮肤量实算值、验乘数轴、验三皮肤差异 |
| `deploy/build-skins.py` | 皮肤清单加入 `base.css`，三套同源注入 |

### 验收

```
node design/v2/scripts/verify-shape.mjs      # 形状与节奏，7/7 维不同
node design/v2/scripts/verify-appearance.mjs # 图标与图表 42 组
node design/v2/scripts/verify-app-icons.mjs  # 实现侧 6 组
node .e2e/ui-legibility.js                   # 可读性 1283 项
```

现状：形状 3 皮肤 × 成功、差异 7/7 维；图标 42 组与 6 组全过；可读性 1283 项 0 失败；`go test ./...` 全绿。

### 一处踩坑

`--nav-h` 已被移动端底栏的 JS（量固定导航条高度）占用，形状令牌最初同名，结果 `--nav-h` 被运行期改成 900+px，导航行高整片失真。几何令牌统一加 `sh-` 前缀（`--sh-nav-h`），写进 `project-pitfalls` 的 DT-83。

## 九、骨架重做：三套不再是同一副骨架（v2.4.7）

v2.4.6 把形状令牌分家了，但骨架没动，肉眼仍是「同一套界面换了几像素」。这一节记录骨架层的做法与实测值，验收读同一份 `tokens/shape.json`。

### 9.1 三套的骨架差异

| 层 | 原版 · 文件面板 | Apple HIG | Material 3 |
| --- | --- | --- | --- |
| 导航形态 | 240px 文字侧栏 + 分组标题 | 220px 源列表（选中实心块） | 80px 导航轨（图标在上、标签在下） |
| 顶栏 | 浮动命令条 52 高、14 圆角、外边距 14/18 | 统一工具栏 52 高、贴顶、下边发丝线、0 圆角 | top app bar 64 高、0 圆角、标题 20/400 |
| 导航项 | 34 高 | 32 高 | 56 高（图标 20 + 标签 10.5） |
| 容器 | 独立卡片：边框 + 阴影 + 14 圆角、两列错落 | inset 分组列表：连续块 + 行间发丝线、无阴影 | 色调面：12 圆角、无边框无阴影、靠色阶 |
| 主操作 | 侧栏底部常驻按钮 | 工具栏 bordered 按钮 | 右下 FAB 52 / 16 |

依据：Apple HIG 的 Sidebars / Toolbars / Lists and Tables（inset grouped）；Material 3 的 Navigation rail / Top app bar / Lists / FAB / Color roles；原版沿用现有面板语言。

### 9.2 实现约束

- 结构层单独成文件 `design/v2/skins/structure.css`，在 base/hig/m3 之后注入，保证能覆盖皮肤的形状值。
- 只改 `@media (min-width:961px)`：手机那套「底部导航 + 单列卡」本身就是第四套骨架，不再叠。
- 结构值全部来自 `shape.json` 的 `structure` 段（sideW / barH / barR / container / apply），由 `build-shape.py` 写成 `--st-*`，CSS 里不许写死数字。
- 圆角一律用乘数后的 `--sh-*`，否则用户切「锐/圆」时骨架不跟随（验收里 `radius=sharp` 会抓到）。
- HIG 的主按钮是搬节点（`placeApply()` 把 `#sideApply` 移进 `.cmdbar`），不复制按钮；窄屏自动搬回侧栏。

### 9.3 验收

`node design/v2/scripts/verify-shape.mjs` 新增三项骨架判据：

1. `sideW` / `barH` / `barR` 与 `structure` 令牌一致（容差 1px）；
2. 容器层级手段与 `container` 一致：base 必须带阴影，grouped / tonal 必须无阴影；
3. 原有 7 维差异与用户轴检查继续跑（三套 7/7 维不同）。

### 9.4 踩坑

- **顶栏被压扁**：`.cmdbar` 是 `.main` 纵向 flex 的直接子项，内容一多就按 flex-shrink 缩，写 `height:52` 实测 32，三套高度差直接消失。补 `flex:0 0 auto`。
- **过渡期读数**：切皮肤触发 `box-shadow` 过渡，验收在切换瞬间读到过渡起点（原版 elev-1），误判「HIG 还有阴影」。量器里先注入 `transition:none` 再读，判据不变。
- **M3 的 999 泛滥**：`border-radius:999px` 铺到指标块、内核环卡、快捷块上，120px 高的块被拉成胶囊，「面」与「控件」分不出来。999 只留 chip / FAB / 按钮。

## 十、解剖层重做：换了规范就得换内部零件（v2.4.8）

v2.4.7 只换了外壳容器，内部零件还是原版那一套：侧栏是一张带 logo 文字和版本号的圆角卡片，顶栏是那条「小标题 + Ctrl K 搜索触发器 + 两个带文字按钮 + 三枚胶囊」的 web 命令条。HIG 和 M3 用了别人的规范，却仍站在原版的框架里，所以看着别扭。这一节记录解剖层的做法。

### 10.1 三套的解剖

| 零件 | 原版 · 文件面板 | Apple HIG | Material 3 |
| --- | --- | --- | --- |
| 侧栏本体 | 浮动卡片：14 圆角 + 阴影 + 外边距 | 贴边满高，0 圆角 0 阴影，右侧一条发丝线 | 贴边满高 80 宽导航轨 |
| 侧栏头部 | 32 标记 + 15px 名 + 版本号 | 24px 标记 + 13px 名，版本号不上侧栏 | 只留 26px 标记居中 |
| 分区标题 | 有（三段） | 有，11px / 600（macOS 侧栏分组标题惯例） | 全撤（M3 导航轨不带标题） |
| 导航项 | 34 高 / 10 圆角 / 左侧渐变竖标 | 32 高 / 7 圆角 / 选中 16% accent 淡块 + accent 图标，无竖标 | 72×56（工具带 72）、自身 0 圆角，选中靠 56×32 的 16 圆指示器；**轨道 7 个目的地 + 底部工具带 3 项**（修订与日志、备份、偏好；上限 3–7 只约束目的地，工具带不在其内）；80 宽放不下多词页名，标签用两字短名 |
| 顶栏 | 浮动命令条 46 高 | 工具栏 52 高：13/600 标题 + 11px 状态副标题 | app bar 64 高：22/400 标题 + 右侧一枚 48 圆搜索钮（48 触控槽）；全局快捷动作已于 v2.6.1 删除，顶栏不再放页面级动作 |
| 搜索 | 输入框 + `Ctrl K` 徽标 | 24 高描边搜索字段（白底 + 1px 发丝线 + 6 圆角，NSSearchField 造型），⌘K 靠右 | 40 圆形图标按钮，无文字无快捷键 |
| 文字动作 | 「新增入站」「生成配置」两个带文字按钮 | 两个 28px 纯图标（accent 着色） | 两个 40 高 pill button（`--sh-btn-h:40`、圆角 999、label 14），留在各自页内；不收成纯图标——`+`/`✓` 单独出现认不出是什么，v2.6.1 已否决 |
| 状态三件 | 顶栏右侧三枚胶囊 | 标题下 11px 副标题行，胶囊去壳、`·` 分隔 | 搬出顶栏，内容顶部 32 高 assist chip 排 |
| 主操作 | 侧栏底部常驻 | 工具栏唯一 bordered 按钮 | 右下 FAB |
| 卡内数据块 | 卡里再套三枚小卡 | 一条分组带 + 竖直发丝线 | 无边框浅色块；外层卡是 **outlined card**：白底 + 1px 描边、无阴影（v2.4.9 更正：此前误写「tonal」） |

依据：Apple HIG — [Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars)（图标默认 accent、行高随尺寸档、不建议把关键动作放侧栏底部）/ [Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars)（标题可带第二行、控件圆角与栏同心）/ [Search fields](https://developer.apple.com/design/human-interface-guidelines/search-fields)（放大镜 + 清除 + 占位、NSSearchField 为描边输入框）；Material 3 — Navigation rail（80 宽、指示器胶囊、选中填充变色、标签一词、**3–7 个目的地**、FAB 与菜单顶部对齐）/ Top app bar / Chips（assist chip 32 高、label large 14）/ FAB / Cards（outlined / filled 两式）/ Color roles。

### 10.2 实现约束

- 仍然不改 HTML 结构：重排全在 `skins/structure.css` 的 HIG / M3 段，节点搬移由 `app.js` 的 `composeSkin()` 负责。
- 状态三件与主按钮都是**搬同一个节点**，不复制：HIG 把 `.cmd-status` 搬进 `.cmd-page`（标题下方），M3 搬到 `.cmdbar` 之后；`#sideApply` 只在 HIG 桌面进工具栏。复制会出双 id、双事件、aria 指向错乱。
- 顶栏内核状态点按运行数着色：绿=全部内核运行且呼吸，琥珀=部分或零运行且静止，灰=无内核记录或状态读取失败；`0/3` 不得沿用绿色。
- 新增 `structure.navR`（导航项圆角 10 / 7 / 0）与 `structure.indR`（指示器圆角 0 / 0 / 16）。M3 的导航项自身必须为 0，圆角属于指示器；HIG 的 navR 要乘 `--shape-f`，否则用户切「锐」时骨架不跟随。
- 窄屏不套这套解剖：961px 以下回到底部导航 + 单列卡。

### 10.3 验收

`verify-shape.mjs` 的 probe 增加 `navIndR`（读选中项 `::after` 的圆角），期望值读 `structure.navR / indR`，圆角轴 / 密度轴判据改用 `baseNavR`；原有 7 维差异继续跑。现状：形状 7/7 维、外观 14 组 × 3 皮肤、图标 6 组、可读性 1493 项 0 失败、`go test ./...` 全绿。

### 10.4 踩坑

- **内核环被拉成椭圆**：`.ring-card canvas` 没有 CSS 尺寸，改宽容器后按属性 300×92 铺开，环变成 200×100 椭圆（HIG 最明显）。补 `width:92px;height:92px;margin:0 auto`。
- **可读性量器的样本下限变成了新解剖的敌人**：M3 把顶栏文字动作收成图标后，可见文本少了 4~6 条，`≥30 节点`的门槛开始误报。改法是同时既不放过空白页也不按原版解剖量皮肤——门槛收到 20，另加「内容区 ≥40 元素且 ≥200 字」挡住真空白。
- **截图 dsf 双写会出空白**：命令行 `--force-device-scale-factor=2` 与 `Emulation.setDeviceMetricsOverride{deviceScaleFactor:2}` 同时传，截出整片白；canvas 图表在 dsf=2 下会错位成大图。截图统一 dsf=1（1440×960），切皮肤后 `dispatchEvent(new Event('resize'))` 再等约 0.9s。

## 十一、组件级对账：只登记能追溯到 kit 的值（v2.4.9 / 2026-12-05 按 DPP-1.0 §7.2 修订）

v2.4.8 换了解剖，但零件的具体数值多半凭印象。这一版把 HIG 与 M3 的每个控件都对到官方文档原文，用 CDP 读真实渲染值，不符的改掉。§7.2 起只认两档：**kit 实测**（能从官方 kit / 运行时读到组件状态值）与**刻意偏差**（§8 记录）。
原先「按官方文档文字推算」的条目不再算对齐依据，统一降级为 `pending-baseline`，等取得 kit 取值再回填。

### 11.1 官方明写且已对上

| 零件 | 官方要求 | 改建后实测 | 出处 |
| --- | --- | --- | --- |
| HIG 侧栏图标色 | 默认用 app 的 accent 色，只有分区标题等次要元素才降级 | 未选中图标 `rgb(59,130,246)`，行标签回主文字色 | HIG · Sidebars |
| HIG 搜索字段 | 搜索字段是带描边/浅底的输入框，含放大镜、清除与占位文字（不是 iOS 那种无框搜索栏） | `190×24`、`1px` 发丝线、白底、6 圆角 | HIG · Search fields |
| M3 assist chip | 高 32dp、标签 label large 14dp | 高 32、字号 14、8 圆角、前导点 8 | M3 · Chips |
| M3 FAB | 标准 FAB 56dp | 56 高、16 圆角 | M3 · FAB |
| M3 图标按钮 | 图标 24 落在 40×40 容器，最小触控 48 | 容器 `40×40` + `margin 4` 撑出 48 触控槽 | M3 · Icon buttons |
| M3 导航轨目的地数 | 3–7 个顶级目的地 | `#nav` 目的地 7 项（概览 / 入站 / 流量 / 出站 / 节点 / 主机 / 更新）+ 底部工具带 3 项（修订、备份、偏好） | M3 · Navigation rail |

### 11.2 未取得 kit 取值（pending-baseline，不作对齐依据）

- HIG 侧栏行高 32 / 圆角 7 / 字号 13、分区标题 11px / 600、工具栏 52、标题 13 / 600、图标动作 28 与配色 28×28：Sidebars 页只给「行高随 small/medium/large 变化」，数字取 macOS Finder / Mail 的通行档。
- M3 轨道项 72×56、指示器 56×32 / 16 圆、app bar 64、标题 22 / 400：Navigation rail 只说「指示器为胶囊、项内容居中」，尺寸取 M3 动效与度量文档的默认档。
- HIG 工具头条「标题 + 第二行状态」：Toolbars 页只说标题可带副标题，Notes 的「Notes / 103 notes」作范例。

### 11.3 刻意偏差（保留，写清理由）

1. **HIG 选中态是 16% accent 淡块，不是 macOS 的实心 accent 高亮**。实心 accent 上的白字在 azure / emerald 这类亮色系下对照率跌破 4.5（可读性判据），所以保留淡块 + accent 图标 + accent 文字三线索，整行可辨。
2. **HIG 侧栏底部仍有「主题外观 / 退出登录」两个动作**。Sidebars 页明确建议不要把关键信息或动作放在侧栏底部；但这两项在窄屏和 M3 皮肤下本来就落在底部工具位，挪进工具栏会让工具栏在同屏挤 6 个控件。当前做成次要小按钮、与主操作分离，属已知偏差。
3. **M3 外层卡用 outlined 而非 filled/tonal**。outlined card 是 M3 Cards 规范里正式的一式（`outlineVariant` 1px + surface 底），与导航轨的 `surfaceContainer` 底只差一个色阶，视觉上足够分层，且不需要为 12 个容器各配一档色。

### 11.4 验收

改完重跑：形状 7/7 维、外观 14 组 × 3 皮肤、图标 6 组、可读性 1493 项 0 失败、`go test ./...` 全绿、文档口吻检查通过。截图按三套皮肤 × 亮暗实拍（1440×960 @1x）。

### 11.5 踩坑

- **搬出 `#nav` 的节点收不到点击**：M3 把备份/偏好搬进 `.rail-util` 后，导航点击委托还挂 `#nav`，两项直接失效。委托改挂 `#app .side`，并在 `renderNav()` 之后补一次 `composeSkin()`，否则换角色重渲会把搬家结果冲掉。
- **只改 `dataset.skin` 不调 `setSkin()`**：`composeSkin()` 读的是内存里的 skin 变量，外部脚本直接改 dataset 会得到「轨宽变了但节点没搬」的半成品。截图脚本一律走 `window.setSkin()`。

## 十二、v2.4.9 两处回归的修复（v2.5.0）

组件对账那一版给 M3 加了「把备份/偏好搬进轨道底部」的搬移，给 HIG/M3 状态行加了跨父级搬移。界面自查（3 皮肤 × 10 视图）查出这两条搬移各有一处漏洞，共同点是**搬移只做了一半**：搬出去不管怎么清，搬回来不管能不能找得到。

### 12.1 判据

| 判据 | 期望 | 测法 |
| --- | --- | --- |
| 导航唯一性 | `#app .side .nav-item` 按 `data-v` 去重后 = 总数 | 6 次皮肤往返（base→hig→m3→hig→base→m3）各切 10 页 |
| 轨道工具位 | M3 下 `.rail-util .nav-item` 恰 2；其它皮肤 0 | 同上，外加 20 次连续切页 |
| 侧栏不溢出 | `.side` 的 `scrollHeight <= clientHeight` | 同上 |
| 状态行归属 | M3 → `.main`；HIG → `.cmd-page`；原版 → `#cmdbar` | 每次切换后读父节点与左缘 x |

### 12.2 两处根因

- **累积副本**：`renderNav()` 用 `innerHTML` 重建 `#nav`，每次都带一份新的备份/偏好；搬进 `.rail-util` 的旧节点离开了 `#nav`，于是躲过重建、也躲过任何「重建即清理」的假设。只 append 不删 = 每切一页多两个。修法：搬之前清空 `.rail-util`，只搬当前 `#nav` 的那一份；切回时 `#nav` 已有同名项就删轨道旧副本，没有才搬回，最后清残留。
- **查找范围错**：状态行的查找写的是 `bar.querySelector(".cmd-status")`，而 M3 下它已搬到 `.main`。切回 HIG/原版时返回 null，整段 `if (status)` 静默跳过——不报错、不报警，表现是「配置项还在，只是不动了」。修法：从 `main` 这一级往下找，三种父级都可命中。

### 12.3 规则固化

1. **搬节点的代码必须同时写「搬出去」和「搬回来」两条路径，并在两条路径上都做去重**，不能依赖「源容器重建会清掉」。
2. **跨父级搬移的查找入口取公共祖先**（这里是 `.main`），不要取原父级；否则搬走后第二次调用就找不到。
3. **静默跳过是最坏的失败模式**：`if (!node) return` 这类保护会让回归无声通过。验收判据按「父节点身份」而不是「节点存在」来写。

### 12.4 实测（修复后）

| 皮肤序列 | nav / 去重 | util | side 高度 | 状态行父级 / 左缘 |
| --- | --- | --- | --- | --- |
| base | 9 / 9 | 0 | 930 / 930 | `#cmdbar` / 1154 |
| hig | 9 / 9 | 0 | 960 / 960 | `.cmd-page` / 236 |
| m3 | 9 / 9 | 2 | 960 / 960 | `.main` / 80 |
| hig（回切） | 9 / 9 | 0 | 960 / 960 | `.cmd-page` / 236 |
| base（回切） | 9 / 9 | 0 | 930 / 930 | `#cmdbar` / 1154 |
| m3（再切 + 20 页） | 9 / 9 | 2 | 960 / 960 | `.main` / 80 |

## 十三、自更新等待层的状态契约（v2.5.1）

等待层（`#upwait`）写着「四态」，但 v2.5.1 之前只有一态真正可用。这一节把它的契约写死，后续改文案或样式都按这张表验收。

### 13.1 四态与判据

| 态 | 类名 | 圆环 | 图标 | 步骤点 | 进度条 |
| --- | --- | --- | --- | --- | --- |
| 进行中 | 无 | 蓝色转环旋转 | **不可见**（`opacity:0`） | 当前步实心 + 脉冲 | 顶部扫光 |
| 完成 | `.done` | 转环停、底环转绿 | 对勾 26px 描边动画 | 全部绿底白勾 | 淡出 |
| 失败 | `.fail` | 底环转红 | 叉 + 抖动 | 停在失败前一步 | 淡出 |
| 回滚 | `.rollback` | 转环转黄 | 回退箭头 | 同进行中 | 黄色扫光 |

判据一律读 computed style：`.upwait-ico` 的 `opacity`、`.i-ok` / `.i-fail` / `.i-back` 的 `opacity`、`#upwait_steps li` 的 `className`（`ok` / `on` / 空）。不要用「元素存在」当判据——类名写错时元素照样存在，只是永远不显示。

### 13.2 三个已修的断点

1. **图标类名断链**：SVG 只写 `class="i"`，而状态规则全挂在 `.upwait-ico` 上。后果不是「图标难看」，而是四态里三态失效：等待期显示静止沙漏，完成没有对勾，失败没有叉，回滚没有箭头。修法：`class="i upwait-ico"`。
2. **第三步永不点亮**：`updStep(3)` 只在 `updBackOnline()`（成功回调）里调用，轮询期界面停在第二步。修法：轮询每拍先 `updStep(3, "等待面板回来")`，成功时 `updStep(4)`。
3. **文案与预算不符**：`updBudget()` 是 90 000ms，副标题却写「这几秒」。修法：`updWaitSub(t0)` 按实际耗时生成「已等 N 秒」，≥15 秒追加「比平时慢，仍在等」。

### 13.3 视觉规则

- 顶部扫光左右内缩 14px、`top:1px`、2 圆角：卡片是大圆角 + `overflow:hidden`，贴边扫光会被裁成直角断线，静帧看像坏边框。
- 完成态的对勾画在绿点内部（`li.ok::after`，3×6 白描边旋转 45°）：只靠绿/蓝区分「完成 / 进行中」，色弱用户分不出来。
- 副标题与步骤列表挂 `aria-live="polite"`，状态变化可被读屏播报。

## 十四、第四套皮肤：Ant Design（2026-12-05）

### 14.1 定位与边界

Ant 是叠在**同一份运行界面 DOM** 上的第四套皮肤，不新增页面、不改操作路径、不复制节点。它和 base / HIG / M3 共用导航九项、外观四轴（亮暗 / 7 套配色 / 密度 / 圆角）与全部门禁；差异只在 `design/v2/skins/ant.css`。

### 14.2 数值出处（kit 实测）

kit：`/Users/tyler/DesignKits/ant/ant-design-resources.sketch`，29,074,721 B，sha256 `744ba4c2bf712542cae020c9756303a2293bb6535e17c3b97aaad506b5ea0e3f`。Sketch 无 symbolMaster，尺寸从画板内图层名 + frame 读取，逐项 guid 记在 `design/spec/ant.json`。

| 组件 | kit 图层 | frame | 应用落点 |
| --- | --- | --- | --- |
| Button Default | `General/Button/Primary/Light/Default/Default` | 74×32 | 内容区按钮 32 |
| Button Small / Large | 同族 `Small/Default` / `Large/Default` | 58×24 / 80×40 | 紧凑 / 大按钮档 |
| Input Medium | `DataEntry/Input/Light/Medium-Input` | 160×32 | 输入框 32 |
| Menu 一级项 | `导航/Menu导航菜单/亮色/侧边导航-一级菜单/选中` | 248×40（容器 256） | 侧栏 256、导航项 40 |
| Table 表头 / 行 | `4.数据展示/4.Table表格/亮色/表头` / `数据展示/Table表格/浅色/列` | 260×54 | 表头与行 54（middle 46 / small 38） |
| Modal Basic / Confirm | `Feedback/Modal/Light/Basic` / `Confirm` | 480×182 / 424×160 | 基础弹窗 480 宽；复杂表单沿用内联 640/820 |

Figma 复核（2026-12-05）：`Ant Design Open Source (Community).fig` 内版本为 **4.15.1**，Button 126×32 r2、Input 400×32 r2、Menu 256×40、Table cell 232×55、Legacy Modal 572×188 r2。4.x 的 2px 圆角不采用，桌面仍以 Ant 5 的 6/8 为准；只拿它交叉核对 32 / 40 / 256 这些几何。`Ant Design Mobile (Community).fig` 内版本 **5.28.0**：NavBar 375×45（标题 18/45）、Input 375×48、Input-Item 375×44、List Item 375×66、Button-List-Item 375×50、Dialog 279×114（按钮 255×49 r4）、Card r8。移动端按这套 v5 实测修正。

### 14.3 骨架与形状

- 骨架：侧栏 256、顶栏 56、卡片化内容（每块独立 8 圆角白卡 + 1px hairline + 16 间距）；主按钮落侧栏底部，宽 256、高 32。
- 品牌标记 22：56 顶栏内的光学配重，非 Ant 组件库尺寸，不按控件 32 套用。
- 形状令牌：`nav 6 / btn 6 / input 6 / chip 6 / card 8 / dialog 8 / panel 8`；`navH 40 / btnH 32 / inputH 32 / padCard 24 / gapCard 16`。
- 顶栏 56：kit 无同名应用顶栏，由控件 32 + 上下 12 推导，已在 `DEVIATIONS.md` 标明，不冒充母版。
- 圆角：统一按 **Ant Design 5.29.3** 官方 token `borderRadius 6 / borderRadiusLG 8`，已用 `theme.getDesignToken()` 实测确认，不再挂 `pending-baseline`；4.15.1 fig 的 2px 属 Ant 4，不采用。

### 14.4 验收

- `go test ./...` 全绿；`verify` 669/669、`ui-shape` 229/229、`layout-check` 56/56、`ui-legibility` 1986/1986、`design-audit` 48/48。
- 4 皮肤基线冻结：`design/source/v2/{base,hig,m3,ant}.html`；合同由实测生成，桌面 4×7 + 移动 4×5 = 48 项。
- 移动端按 Mobile 5.28.0：NavBar 45、标题 18/45、表单输入 48、列表输入 44、短确认 Dialog 279（长表单仍占满 16 边距，见偏离记录）、Card 8 圆角、底栏 44 触控。Ant 的输入框在弹窗内额外加 1px 内阴影，保证「描边 + 阴影」两条层级线索，不靠单一边框。
