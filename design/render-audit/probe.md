# 通用不变量探测 · base

- 覆盖：页面 54/54（数据态 ×2：空态 / 带数据态，后者含超长名称与展开态）· 档位 3/3（1440/1024/390）· 状态读数 117 · 元素 3771
- 判据维：8/8 条不变量判据有样本 —— T1 截断 / T2 溢出父盒 / T3 触摸 / T4 对比度 / T5 字号（双档） / T6 兄弟重叠 / T7 零间距 / T8 固定层遮挡 · 8 条不变量判据全部有样本
- 不在本探针范围（由对稿门禁 design-audit 承担）：几何 x/y/w/h · 底色 · 圆角 · 字号具体值 · 行高 · 内距 · gap · 边框 · 阴影 · 图标尺寸
- 判据门槛：触摸 32px（触屏档，桌面 24–30 不判红）· 对比度 4.5:1（大字 3:1）· 正文 11px / 标签档 9.5–10.5px 且需命中登记族（DPP §7.14 R1–R3）· 溢出容差 1.5px · 重叠面积 >8px² · 遮挡需先把目标滚到可视区正中再量，>50% 覆盖才算
- 字号：正文 2109 处 ≥11px · 标签 27 处 9.5–10.5px（已入表 1 族：label-text）· 触控 220/220 达标（其中 0 处位于首屏外，按控件自己声明的热区计，命中校验由 .e2e/settings-2fa.js 在滚到可见后做）
- 主题：不适用（单主题） · 弹层：20/21 层真打开（mClient,mInbound,mExport,mHttps,themePop,cmdOverlay,moreSheet,mQR,mView,mCheck,mSwitch,mDest,mConfirm,mSaveCfg,mSaveTag,mVersions,mDrift,mRollback,mApply,mAdminPass）· 其中流程走到 13 · 条件未开 1（mMustChange）· 真失败 0（无）· 无独立入口未走 0（无）
- 流程层：13/14 层走到（mQR,mView,mCheck,mSwitch,mDest,mConfirm,mSaveCfg,mSaveTag,mVersions,mDrift,mRollback,mApply,mAdminPass）· 未走到 1（mMustChange）
  - 1440 mQR · 元素 10 · 红点 0
  - 1440 mView · 元素 5 · 红点 0
  - 1440 mCheck · 元素 23 · 红点 0
  - 1440 mSwitch · 元素 16 · 红点 0
  - 1440 mDest · 元素 21 · 红点 0
  - 1440 mConfirm · 元素 6 · 红点 0
  - 1440 mSaveCfg · 元素 12 · 红点 0
  - 1440 mSaveTag · 元素 11 · 红点 0
  - 1440 mVersions · 元素 31 · 红点 0
  - 1440 mDrift · 元素 10 · 红点 0
  - 1440 mRollback · 元素 9 · 红点 0
  - 1440 mApply · 元素 15 · 红点 0
  - 1440 mAdminPass · 元素 7 · 红点 0
  - 390 mQR · 元素 10 · 红点 0
  - 390 mView · 元素 5 · 红点 0
  - 390 mCheck · 元素 23 · 红点 0
  - 390 mSwitch · 元素 16 · 红点 0
  - 390 mDest · 元素 21 · 红点 0
  - 390 mConfirm · 元素 6 · 红点 0
  - 390 mSaveCfg · 元素 12 · 红点 0
  - 390 mSaveTag · 元素 11 · 红点 0
  - 390 mVersions · 元素 31 · 红点 0
  - 390 mDrift · 元素 10 · 红点 0
  - 390 mRollback · 元素 9 · 红点 0
  - 390 mApply · 元素 15 · 红点 0
  - 390 mAdminPass · 元素 7 · 红点 0
  - 1440 mMustChange · 未开：首登强制改密只在「未改密的首次登录」出现，探针既定流程登录后立即改密
  - 390 mMustChange · 未开：首登强制改密只在「未改密的首次登录」出现，探针既定流程登录后立即改密
- 时间：2026-12-19T05:40:59.364Z

| 判据 | 条数 |
| --- | --- |

## 明细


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
| label-text | 短标签不承载唯一信息：删掉它，同屏的正文/字段名/可读数仍能完成任务（DPP §7.14 R2） | 全部档，仅 9.5–10.5px 且对比度已由 T4 单独判 | 命中 .hex / .kbd / .cmd-group / .more-sec / .badge / .tpop-sub .n → 只计入标签档，不计 T5 红；<9.5px 仍红 |
| input-scroll | 单行输入框内容超宽可点进去横滑，值本身不可截断（公钥/密钥必然超长） | 全部档 | INPUT 且 type 非 checkbox/radio/file → 跳过 trunc 与 ovf |
| table-semantic | colgroup/col 不渲染为可视盒子 | 全部档 | COLGROUP / COL / CAPTION / LEGEND 不参与重叠判据 |
