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

kit 缓存（§7.3）：`kits.py verify` 在 2026-12-05 结果为 `hig-macos` / `fluent2` / `m3` / `ant` 四套全部 `pending`（0 套就绪）。HIG 数值取自 `design-system/tools/hig-metrics` 的 AppKit 运行时基线（上游说明：macOS 27 起 Apple 只发 Figma kit、无法解析），二进制 kit 就绪前不宣称「kit 实测」。

| 皮肤 | kit | 取值 | 状态 |
|---|---|---|---|
| `hig` | AppKit 27.2.1（`design-system/tools/hig-metrics/hig-appkit-27.json`） | push_button 24、text_field 24、segmented_large 28、sourceList_medium 32、系统字号 13/11/9 | 已按 kit 改控件高度与字号 |
| `m3` | 未取得 Material 3 Design Kit | 组件尺寸无法追溯 | `pending-baseline`，不宣称对齐 |
| `base` | 无（自定义） | 原版数值 | `custom`，不声称任何规范 |

刻意保留、尚未批准的差异（不写进合同，也不宣称已对齐）：

1. **HIG 表格行高仍是 55**，AppKit `tableRow_singleLine` 24、双行 30。按 §7.1 可点击行不低于 32，
   再叠加两行内容（名称 + 协议），没有直接压到 30；下一步需要单独定「行高 32/40/55」哪一档，并补 §8 批准。
2. **HIG 徽标 / toast / 筛选 chip 在 kit 里没有对应组件**，暂按 `kit 未覆盖` 处理，等补 §8 条目。
3. **M3 导航把「备份管理 / 偏好与安全」搬进 `.rail-util`**。M3 Navigation rail 限 3–7 个顶级目的地，
   但 §7.1 原则一要求各皮肤 DOM 层级一致；两者冲突。`verify.mjs` 的「导航 9 项」因此在 M3 下
   14 条失败（7 配色 × 亮暗），HEAD 上已复现，非本轮引入。需用户裁决：保 M3 规范还是保跨皮肤同构。

本轮未改：颜色、菜单九项、7 套配色、亮暗、密度、圆角。
