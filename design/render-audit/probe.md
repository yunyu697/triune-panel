# 通用不变量探测

- 覆盖：页面 27/27 · 档位 3/3（1440/1024/390）· 状态 54 · 元素 1719
- 判据维：17/17（几何 x/y/w/h / 底色 / 圆角 / 字号 / 行高 / 内距 / 间距 gap / 边框 / 阴影 / 图标尺寸 / 文字截断 / 溢出 / 遮挡 / 触摸 / 对比度 / 重叠 / 0 间距）· 逐条判据均执行；样本数下限断言待补（A-32），暂按维度口径计
- 主题：不适用（单主题） · 弹层：未枚举（A-33）
- 时间：2026-12-17T16:43:49.572Z

| 判据 | 条数 |
| --- | --- |
| touch | 13 |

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
| table-semantic | colgroup/col 不渲染为可视盒子 | 全部档 | COLGROUP / COL / CAPTION / LEGEND 不参与重叠判据 |
