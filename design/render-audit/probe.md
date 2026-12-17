# 通用不变量探测

- 覆盖：页面 27/27 · 档位 3/3（1440/1024/390）· 状态 54 · 元素 1719
- 判据维：8/8 条不变量判据有样本 —— T1 截断 / T2 溢出父盒 / T3 触摸 / T4 对比度 / T5 最小字号 / T6 兄弟重叠 / T7 零间距 / T8 固定层遮挡 · 8 条不变量判据全部有样本
- 不在本探针范围（由对稿门禁 design-audit 承担）：几何 x/y/w/h · 底色 · 圆角 · 字号具体值 · 行高 · 内距 · gap · 边框 · 阴影 · 图标尺寸
- 判据门槛：触摸 32px（触屏档）· 对比度 4.5:1（大字 3:1）· 最小字号 11px · 溢出容差 1.5px · 重叠面积 >8px² · 遮挡 >50% 面积
- 主题：不适用（单主题） · 弹层：8/21 层真打开（mClient,mInbound,mExport,mHttps,themePop,cmdOverlay,mApply,moreSheet）· 条件未开 4（mSaveCfg,mSaveTag,mVersions,mDrift）· 真失败 0（无）· 无独立入口 9（mQR,mSwitch,mConfirm,mRollback,mCheck,mDest,mAdminPass,mView,mMustChange）
- 时间：2026-12-17T16:58:07.933Z

| 判据 | 条数 |
| --- | --- |
| touch | 25 |
| fixed | 1 |
| small | 27 |

## 明细

- [touch/T3] 390 overview · button.on«14d» · 38×24 < 32
- [touch/T3] 390 overview · button«7d» · 30×24 < 32
- [touch/T3] 390 overview · button«30d» · 38×24 < 32
- [touch/T3] 390 traffic · button«近 7 天» · 54×26 < 32
- [touch/T3] 390 traffic · button.on«近 30 天» · 62×26 < 32
- [touch/T3] 390 traffic · button«近 90 天» · 62×26 < 32
- [touch/T3] 390 outbounds · select#ob_core.input.ob-sel«xraysing-box mihom» · 112×28 < 32
- [touch/T3] 390 ops · select#ch_singbox.sel-sm«稳定版预发布全部» · 72×30 < 32
- [touch/T3] 390 ops · select#ch_xray.sel-sm«稳定版预发布全部» · 72×30 < 32
- [touch/T3] 390 ops · select#ch_mihomo.sel-sm«稳定版预发布全部» · 72×30 < 32
- [touch/T3] 390 backups · button.on«全部» · 40×24 < 32
- [touch/T3] 390 backups · button«自动» · 40×24 < 32
- [touch/T3] 390 backups · button«手动» · 40×24 < 32
- [fixed/T8] 1440 层:mInbound · input«» · 被 div.foot（sticky）压住
- [small/T5] 1440 层:themePop · span#skinNow.n«默认» · 10.5px
- [small/T5] 1440 层:themePop · span#schemeN.n«7 套» · 10.5px
- [small/T5] 1440 层:themePop · span.hex«#1b6de0 · #0f4fa8» · 9.5px
- [small/T5] 1440 层:themePop · span.hex«#6366f1 · #0891b2» · 9.5px
- [small/T5] 1440 层:themePop · span.hex«#16a34a · #65a30d» · 9.5px
- [small/T5] 1440 层:themePop · span.hex«#e11d48 · #a855f7» · 9.5px
- [small/T5] 1440 层:themePop · span.hex«#e08a2e · #c2410c» · 9.5px
- [small/T5] 1440 层:themePop · span.hex«#5470a8 · #3f7fa0» · 9.5px
- [small/T5] 1440 层:themePop · span.hex«#0f9db8 · #0d9488» · 9.5px
- [small/T5] 1440 层:themePop · span.n«紧凑 · 舒适» · 10.5px
- [small/T5] 1440 层:themePop · span.n«方直 · 默认 · 柔和» · 10.5px
- [touch/T3] 390 层:mInbound · button.on«跟随面板设置» · 88×24 < 32
- [touch/T3] 390 层:mInbound · button«用 IP» · 42×24 < 32
- [touch/T3] 390 层:mInbound · button«用域名» · 52×24 < 32
- [touch/T3] 390 层:themePop · button.on«默认» · 159×30 < 32
- [touch/T3] 390 层:themePop · button«Apple HIG» · 159×30 < 32
- [touch/T3] 390 层:themePop · button«Material 3» · 159×30 < 32
- [touch/T3] 390 层:themePop · button«Ant Design» · 159×30 < 32
- [touch/T3] 390 层:themePop · button«紧凑» · 159×30 < 32
- [touch/T3] 390 层:themePop · button.on«舒适» · 159×30 < 32
- [touch/T3] 390 层:themePop · button«方直» · 104×30 < 32
- [touch/T3] 390 层:themePop · button.on«默认» · 104×30 < 32
- [touch/T3] 390 层:themePop · button«柔和» · 104×30 < 32
- [small/T5] 390 层:themePop · span#skinNow.n«默认» · 10.5px
- [small/T5] 390 层:themePop · span#schemeN.n«7 套» · 10.5px
- [small/T5] 390 层:themePop · span.hex«#1b6de0 · #0f4fa8» · 9.5px
- [small/T5] 390 层:themePop · span.hex«#6366f1 · #0891b2» · 9.5px
- [small/T5] 390 层:themePop · span.hex«#16a34a · #65a30d» · 9.5px
- [small/T5] 390 层:themePop · span.hex«#e11d48 · #a855f7» · 9.5px
- [small/T5] 390 层:themePop · span.hex«#e08a2e · #c2410c» · 9.5px
- [small/T5] 390 层:themePop · span.hex«#5470a8 · #3f7fa0» · 9.5px
- [small/T5] 390 层:themePop · span.hex«#0f9db8 · #0d9488» · 9.5px
- [small/T5] 390 层:themePop · span.n«紧凑 · 舒适» · 10.5px
- [small/T5] 390 层:themePop · span.n«方直 · 默认 · 柔和» · 10.5px
- [small/T5] 390 层:moreSheet · div.more-sec«查看» · 10.5px
- [small/T5] 390 层:moreSheet · div.more-sec«配置» · 10.5px
- [small/T5] 390 层:moreSheet · div.more-sec«维护» · 10.5px
- [small/T5] 390 层:moreSheet · div.more-sec«设置» · 10.5px
- [small/T5] 390 层:moreSheet · div.more-sec«账号» · 10.5px

## 横滑容器（0 处，不计红，需核对是否有滑动手势提示）


## 豁免表

| 对象族 | 理由 | 适用范围 | 判据怎么排除 |
| --- | --- | --- | --- |
| tbl-wrap | 窄屏按设计横滑，不是溢出 | 全部档 | 父容器 overflow-x 为 auto/scroll 且子元素更宽 → 不计入 trunc/ovf |
| table | 表格单元格按列宽排布，父子溢出由 tbl-wrap 承担 | 全部档 | 元素或祖先命中 .tbl-wrap → 跳过 ovf |
| sticky-thead | 表头本就浮在表上，排序按钮同属表头 | 全部档 | 固定层与被覆盖元素存在祖先/后代关系 → 跳过遮挡 |
| hidden-layer | 隐藏态遮罩/浮层不算可见层 | 全部档 | display:none 或 visibility:hidden 或 opacity<0.05 或 pointer-events:none → 不参与任何判据 |
| touch-desktop | 44px 触摸下限只管触屏档 | 宽度 > 640 | 宽度 > 640 时不跑 touch 判据 |
| inline-link | 行内文字链接按行高点击，不按方块热区 | 全部档 | .lnk / a 无块级背景且高度 < 44 → 只记录不判红 |
| sr-only | 读屏专用件视觉为零宽高 | 全部档 | rect 宽或高 ≤ 1 → 不参与任何判据 |
| card-bleed | 卡内横滑区用负边距出血到卡片边缘，卡片 overflow:hidden 裁掉，属有意设计 | 全部档 | 自身 overflow 为 hidden/clip 且内含 .tbl-wrap → 不计入 trunc |
| scroll-x | 横滑容器内容更宽是设计，不是溢出；但必须有可滑动手势提示 | 全部档 | overflow-x 为 auto/scroll → 归入 scrollx 单列，不计红，报告里给出条数以便核对提示是否存在 |
| input-scroll | 单行输入框内容超宽可点进去横滑，值本身不可截断（公钥/密钥必然超长） | 全部档 | INPUT 且 type 非 checkbox/radio/file → 跳过 trunc 与 ovf |
| table-semantic | colgroup/col 不渲染为可视盒子 | 全部档 | COLGROUP / COL / CAPTION / LEGEND 不参与重叠判据 |
