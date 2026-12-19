# kit 值核对 · ant

- kit：Ant Design Resources · Ant Design 5（sketch 2026-12-05 入库；目标版本 5.29.3） · sha256 `744ba4c2bf71…`
- 档位：1672 / 1440 / 1024 / 390 · 页面：overview,inbounds,traffic,outbounds,ops,hostupd,settings,backups,logs
- 测点：11 项（来自 spec.measure，选择器与字段引用都登记在皮肤自己的契约里）
- 判据：桌面档 = 与 spec 等值；≤960 档 = 可点区短边 ≥32（DPP §7.14 R4），表头与数据行不比高度
- 内容区宽度：期望 computed maxWidth = `none`，且 9 个页面只有 1 种取值（DPP §7.15 RL18）
- 时间：2026-12-19T06:41:30.102Z

| 档位 | 对象 | 结果 |
| --- | --- | --- |
| 1672 | 内容区宽度 | ✓ 对齐 |
| 1672 | 内容区按钮 | ✓ 对齐 |
| 1672 | 小按钮 | ✗ 高 20（期望 24） |
| 1672 | 分段凹槽 | ✓ 对齐 |
| 1672 | 输入框 | ✓ 对齐 |
| 1672 | 表头 | ✗ 高 40/41.7（期望 54） |
| 1672 | 表格行 | ✗ 高 44（期望 ≥54） |
| 1672 | 卡片 | ✓ 对齐 |
| 1672 | 正文 | ✓ 对齐 |
| 1672 | 顶栏 | ✓ 对齐 |
| 1672 | 折叠卡头 | ✓ 对齐 |
| 1672 | 侧栏项 | ✓ 对齐 |
| 1440 | 内容区宽度 | ✓ 对齐 |
| 1440 | 内容区按钮 | ✓ 对齐 |
| 1440 | 小按钮 | ✗ 高 20（期望 24） |
| 1440 | 分段凹槽 | ✓ 对齐 |
| 1440 | 输入框 | ✓ 对齐 |
| 1440 | 表头 | ✗ 高 40/41.7（期望 54） |
| 1440 | 表格行 | ✗ 高 44（期望 ≥54） |
| 1440 | 卡片 | ✓ 对齐 |
| 1440 | 正文 | ✓ 对齐 |
| 1440 | 顶栏 | ✓ 对齐 |
| 1440 | 折叠卡头 | ✓ 对齐 |
| 1440 | 侧栏项 | ✓ 对齐 |
| 1024 | 内容区宽度 | ✓ 对齐 |
| 1024 | 内容区按钮 | ✓ 对齐 |
| 1024 | 小按钮 | ✗ 高 20（期望 24） |
| 1024 | 分段凹槽 | ✓ 对齐 |
| 1024 | 输入框 | ✓ 对齐 |
| 1024 | 表头 | ✗ 高 40/41.7（期望 54） |
| 1024 | 表格行 | ✗ 高 44（期望 ≥54） |
| 1024 | 卡片 | ✓ 对齐 |
| 1024 | 正文 | ✓ 对齐 |
| 1024 | 顶栏 | ✓ 对齐 |
| 1024 | 折叠卡头 | ✓ 对齐 |
| 1024 | 侧栏项 | ✓ 对齐 |
| 390 | 内容区宽度 | ✓ 对齐 |
| 390 | 内容区按钮 | ✓ 对齐 |
| 390 | 小按钮 | ✓ 对齐 |
| 390 | 分段凹槽 | ✓ 对齐 |
| 390 | 输入框 | ✓ 对齐 |
| 390 | 表头 | ✓ 对齐 |
| 390 | 表格行 | ✓ 对齐 |
| 390 | 卡片 | ✓ 对齐 |
| 390 | 正文 | ✗ 字号 13.5/14/12.5（期望 14） |
| 390 | 顶栏 | 跳过：该项只核 1672/1440/1024 档（窄档形态不同） |
| 390 | 折叠卡头 | ✓ 对齐 |
| 390 | 侧栏项 | 跳过：该档没有这类对象 |

## 不一致明细

- 1672 小按钮 · inbounds button.btn.sm «导出» h=20
- 1672 小按钮 · inbounds button.btn.primary.sm «新建入站» h=20
- 1672 小按钮 · traffic button.btn.sec.sm «导出 CSV» h=20
- 1672 小按钮 · settings button#fa_totp_start.btn.sm.primary «生成密钥并绑定» h=20
- 1672 小按钮 · backups button.btn.sm.primary «新建备份» h=20
- 1672 表头 · inbounds th.ib-selcol «» h=40
- 1672 表头 · inbounds th «名称» h=40
- 1672 表头 · inbounds th.ta-r «用户» h=40
- 1672 表头 · traffic th «#» h=41.7
- 1672 表头 · traffic th.ta-r «上行» h=41.7
- 1672 表格行 · inbounds td.empty «还没有入站，点右» h=44
- 1440 小按钮 · inbounds button.btn.sm «导出» h=20
- 1440 小按钮 · inbounds button.btn.primary.sm «新建入站» h=20
- 1440 小按钮 · traffic button.btn.sec.sm «导出 CSV» h=20
- 1440 小按钮 · settings button#fa_totp_start.btn.sm.primary «生成密钥并绑定» h=20
- 1440 小按钮 · backups button.btn.sm.primary «新建备份» h=20
- 1440 表头 · inbounds th.ib-selcol «» h=40
- 1440 表头 · inbounds th «名称» h=40
- 1440 表头 · inbounds th.ta-r «用户» h=40
- 1440 表头 · traffic th «#» h=41.7
- 1440 表头 · traffic th.ta-r «上行» h=41.7
- 1440 表格行 · inbounds td.empty «还没有入站，点右» h=44
- 1024 小按钮 · inbounds button.btn.sm «导出» h=20
- 1024 小按钮 · inbounds button.btn.primary.sm «新建入站» h=20
- 1024 小按钮 · traffic button.btn.sec.sm «导出 CSV» h=20
- 1024 小按钮 · settings button#fa_totp_start.btn.sm.primary «生成密钥并绑定» h=20
- 1024 小按钮 · backups button.btn.sm.primary «新建备份» h=20
- 1024 表头 · inbounds th.ib-selcol «» h=40
- 1024 表头 · inbounds th «名称» h=40
- 1024 表头 · inbounds th.ta-r «操作» h=40
- 1024 表头 · traffic th «#» h=41.7
- 1024 表头 · traffic th.ta-r «上行» h=41.7
- 1024 表格行 · inbounds td.empty «还没有入站，点右» h=44
- 390 正文 · settings td «超级管理员» 12.5px
