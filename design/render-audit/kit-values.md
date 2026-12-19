# kit 值核对 · hig

- kit：Apple Design Resources — macOS UI Kit · macOS 27 (Sketch 2026.3.1) · sha256 `f5aa2f4f319e…`
- 档位：1440 / 1024 / 390 · 页面：overview,inbounds,traffic,outbounds,ops,hostupd,settings,backups,logs
- 判据：桌面档 = 与 spec 等值；≤960 档 = 可点区短边 ≥32（DPP §7.14 R4），表头与数据行不比高度
- 时间：2026-12-19T04:57:45.666Z

| 档位 | 对象 | 结果 |
| --- | --- | --- |
| 1440 | 内容区按钮 | ✗ 高 28（期望 24） |
| 1440 | 分段凹槽 | ✓ 对齐 |
| 1440 | 分段内段 | ✓ 对齐 |
| 1440 | 输入框 | ✓ 对齐 |
| 1440 | 表头 | ✓ 对齐 |
| 1440 | 表格行 | ✓ 对齐 |
| 1440 | 卡片 | ✓ 对齐 |
| 1440 | 正文 | ✓ 对齐 |
| 1440 | 次要文字 | ✓ 对齐 |
| 1024 | 内容区按钮 | ✗ 高 28（期望 24） |
| 1024 | 分段凹槽 | ✓ 对齐 |
| 1024 | 分段内段 | ✓ 对齐 |
| 1024 | 输入框 | ✓ 对齐 |
| 1024 | 表头 | ✓ 对齐 |
| 1024 | 表格行 | ✓ 对齐 |
| 1024 | 卡片 | ✓ 对齐 |
| 1024 | 正文 | ✓ 对齐 |
| 1024 | 次要文字 | ✓ 对齐 |
| 390 | 内容区按钮 | ✓ 对齐 |
| 390 | 分段凹槽 | ✓ 对齐 |
| 390 | 分段内段 | ✓ 对齐 |
| 390 | 输入框 | ✓ 对齐 |
| 390 | 表头 | ✓ 对齐 |
| 390 | 表格行 | ✓ 对齐 |
| 390 | 卡片 | ✓ 对齐 |
| 390 | 正文 | ✓ 对齐 |
| 390 | 次要文字 | ✓ 对齐 |

## 被内容撑高的表格行（不判红，需人核是否有列宽过窄导致的换行）

- ops td h=66
- ops td.muted.mono.upd-bin h=66
- ops td.mono.upd-ver h=66
- ops td#upd_panel.upd-upd h=66
- ops td h=114.8
- ops td.muted.mono.upd-bin h=114.8
- ops td.mono.upd-ver h=114.8
- ops td#upd_panel.upd-upd h=114.8
- ops td h=53
- ops td.muted.mono.upd-bin h=53
- ops td.mono.upd-ver h=53
- ops td#upd_singbox.upd-upd h=53

## 不一致明细

- 1440 内容区按钮 · overview button.btn «应用全部修订» h=28
- 1024 内容区按钮 · overview button.btn «应用全部修订» h=28
