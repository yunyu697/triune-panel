# 设计合同（自动生成）

- 基准：`design/source/v2/*.html`（**self-baseline**：由当前实现冻结，不是外部设计稿，原因见 `DEVIATIONS.md`）
- 视口：desktop 1440×900 / mobile 390×844；状态：`overview`，deviceScaleFactor=1
- 生成：`node design/v2/scripts/build-contract.mjs`（2026-12-05T01:50:53.584Z）
- 覆盖：壳层（导航区/底栏、顶栏、内容容器）。内容块随数据量变化，不纳入本轮几何比对。

## desktop（1440×900）

| 皮肤 | 元素 | x | y | w | h | 底色 | 圆角 |
|---|---|---|---|---|---|---|---|
| base | `shell` | 0 | 0 | 1440 | 900 | `rgba(0, 0, 0, 0)` | 0px |
| base | `side` | 14 | 14 | 240 | 872 | `rgba(255, 255, 255, 0.82)` | 20px |
| base | `logo` | 25 | 29 | 218 | 52 | `rgba(0, 0, 0, 0)` | 0px |
| base | `nav` | 25 | 81 | 218 | 621.4 | `rgba(0, 0, 0, 0)` | 0px |
| base | `navItem` | 25 | 120.6 | 218 | 34 | `rgb(224, 233, 250)` | 10px |
| base | `cmdbar` | 272 | 14 | 1150 | 52 | `rgba(255, 255, 255, 0.82)` | 14px |
| base | `content` | 254 | 66 | 1186 | 1243.4 | `rgba(0, 0, 0, 0)` | 0px |
| hig | `shell` | 0 | 0 | 1440 | 900 | `rgba(0, 0, 0, 0)` | 0px |
| hig | `side` | 0 | 0 | 240 | 900 | `color(srgb 1 1 1 / 0.9)` | 0px |
| hig | `logo` | 16 | 0 | 113.2 | 51 | `rgba(0, 0, 0, 0)` | 0px |
| hig | `nav` | 8 | 52 | 223 | 747.8 | `rgba(0, 0, 0, 0)` | 0px |
| hig | `navItem` | 8 | 85.6 | 223 | 32 | `color(srgb 0.231373 0.509804 0.964706 / 0.16)` | 8px |
| hig | `cmdbar` | 0 | 0 | 1440 | 52 | `color(srgb 1 1 1 / 0.94)` | 0px |
| hig | `content` | 240 | 52 | 1200 | 1760.3 | `rgba(0, 0, 0, 0)` | 0px |
| m3 | `shell` | 0 | 0 | 1440 | 900 | `rgba(0, 0, 0, 0)` | 0px |
| m3 | `side` | 0 | 0 | 80 | 900 | `rgb(255, 255, 255)` | 0px |
| m3 | `logo` | 0 | 8 | 80 | 42 | `rgba(0, 0, 0, 0)` | 0px |
| m3 | `nav` | 0 | 50 | 80 | 744 | `rgba(0, 0, 0, 0)` | 0px |
| m3 | `navItem` | 4 | 50 | 72 | 56 | `rgba(0, 0, 0, 0)` | 0px |
| m3 | `cmdbar` | 80 | 0 | 1360 | 112 | `rgb(255, 255, 255)` | 0px |
| m3 | `content` | 80 | 154 | 1360 | 2016.2 | `rgba(0, 0, 0, 0)` | 0px |
| ant | `shell` | 0 | 0 | 1440 | 900 | `rgba(0, 0, 0, 0)` | 0px |
| ant | `side` | 0 | 0 | 256 | 900 | `rgb(255, 255, 255)` | 0px |
| ant | `logo` | 8 | 12 | 239 | 34.4 | `rgba(0, 0, 0, 0)` | 0px |
| ant | `nav` | 8 | 46.4 | 239 | 697.4 | `rgba(0, 0, 0, 0)` | 0px |
| ant | `navItem` | 8 | 87.6 | 239 | 40 | `rgb(224, 233, 250)` | 6px |
| ant | `cmdbar` | 256 | 0 | 1184 | 56 | `color(srgb 1 1 1 / 0.94)` | 0px |
| ant | `content` | 256 | 56 | 1184 | 2342.4 | `rgba(0, 0, 0, 0)` | 0px |

## mobile（390×844）

| 皮肤 | 元素 | x | y | w | h | 底色 | 圆角 |
|---|---|---|---|---|---|---|---|
| base | `shell` | 0 | 0 | 390 | 3704.6 | `rgba(0, 0, 0, 0)` | 0px |
| base | `cmdbar` | 16 | 12 | 358 | 58 | `rgb(244, 246, 250)` | 14px |
| base | `bottomBar` | 0 | 793 | 390 | 51 | `rgb(255, 255, 255)` | 20px |
| base | `mnavItem` | 8 | 802 | 61.2 | 34 | `rgba(0, 0, 0, 0)` | 10px |
| base | `content` | 0 | 70 | 390 | 3634.6 | `rgba(0, 0, 0, 0)` | 0px |
| hig | `shell` | 0 | 0 | 390 | 3610.2 | `rgba(0, 0, 0, 0)` | 0px |
| hig | `cmdbar` | 16 | 12 | 358 | 54 | `color(srgb 1 1 1 / 0.94)` | 12px |
| hig | `bottomBar` | 0 | 783 | 390 | 61 | `color(srgb 1 1 1 / 0.82)` | 14px |
| hig | `mnavItem` | 8 | 792 | 61.6 | 44 | `rgba(0, 0, 0, 0)` | 8px |
| hig | `content` | 0 | 66 | 390 | 3544.2 | `rgba(0, 0, 0, 0)` | 0px |
| m3 | `shell` | 0 | 0 | 390 | 3620.7 | `rgba(0, 0, 0, 0)` | 0px |
| m3 | `cmdbar` | 16 | 12 | 358 | 58 | `rgb(255, 255, 255)` | 12px |
| m3 | `bottomBar` | 0 | 782.8 | 390 | 61.2 | `color(srgb 0.969255 0.980392 0.998588)` | 16px |
| m3 | `mnavItem` | 9 | 791.8 | 58.4 | 44.2 | `rgb(224, 233, 250)` | 999px |
| m3 | `content` | 0 | 70 | 390 | 3550.7 | `rgba(0, 0, 0, 0)` | 0px |
| ant | `shell` | 0 | 0 | 390 | 3925.7 | `rgba(0, 0, 0, 0)` | 0px |
| ant | `cmdbar` | 16 | 12 | 358 | 54 | `color(srgb 1 1 1 / 0.94)` | 8px |
| ant | `bottomBar` | 0 | 783 | 390 | 61 | `color(srgb 1 1 1 / 0.82)` | 8px |
| ant | `mnavItem` | 8 | 792 | 61.2 | 44 | `rgba(0, 0, 0, 0)` | 6px |
| ant | `content` | 0 | 66 | 390 | 3859.7 | `rgba(0, 0, 0, 0)` | 0px |

## 尺寸令牌

| 皮肤 | 侧栏 | 顶栏 | 导航项 | 按钮 | 输入 | 导航圆角 | 卡片圆角 |
|---|---|---|---|---|---|---|---|
| base | 240 | 52 | 34 | 30 | 34 | 10 | 14 |
| hig | 240 | 52 | 32 | 24 | 24 | 8 | 12 |
| m3 | 80 | 112 | 56 | 40 | 56 | 999 | 12 |
| ant | 256 | 56 | 40 | 32 | 32 | 6 | 8 |

## 结构

| 皮肤 | 导航项数 | 容器形态 | 主操作落点 |
|---|---|---|---|
| base | 9 | cards | sidebar |
| hig | 9 | grouped | toolbar |
| m3 | 9 | tonal | fab |
| ant | 9 | cards | sidebar |

## 验收口径

- 几何：相对 `.shell` 的局部坐标，容差 2px。
- 桌面 `.content`、移动 `.shell` / `.content` 的高度随内容变化，列入 `skipHeight`，只比 x/y/w。
- 颜色：按白底合成后比较；圆角允许 0.5px 取整误差。
- 门禁：`node .e2e/design-audit.mjs`，输出 `design/render-audit/audit.{json,md}`，未达标非零退出。
