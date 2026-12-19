# 界面自查探针

两个脚本，覆盖「视图矩阵」与「弹层」两块几何自查。产物落 `design/render-audit/out/`，可直接接在报告里当读数。

## 依赖

`playwright-core`（不下载浏览器，用系统 Chrome）。仓库根已有 `.e2e/node_modules/playwright` 时脚本会回退到它。

```
npm i playwright-core
```

## 跑法

```bash
# 全矩阵：4 档尺寸 × 4 皮肤 × 10 视图 = 160 屏（默认 headed）
node design/render-audit/probes/matrix.cjs --tag r1

# 只有布局项、不要滚动条项
node design/render-audit/probes/matrix.cjs --tag r2 --headless

# 缩小范围
node design/render-audit/probes/matrix.cjs --tag fast --sizes 1024x768 --skins base --views overview,settings

# 高 DPI（真 DPR 2，不是视口缩放）
node design/render-audit/probes/matrix.cjs --tag dpr2 --dpr 2 --sizes 1024x768

# 复跑一致性：两遍逐屏 diff，必须 0
node design/render-audit/probes/matrix.cjs --tag r1
node design/render-audit/probes/matrix.cjs --tag r2
node design/render-audit/probes/matrix.cjs --diff r1 r2

# 弹层：18 个 × 4 皮肤 × 2 档 = 144 屏
node design/render-audit/probes/modals.cjs --tag modals
```

`--chrome <path>` 可指定浏览器；不给就按 Windows / macOS / Linux 的常见安装位置探测。

## 判据

`matrix.cjs` 输出每屏 `neg / ovf / spill / clip / gapR / sbDoc / sbMain / halfPx`：

- `neg` 负间距（只在 `display:flex|grid` 主轴判、`wrap` 先按 top 分行、跳过 SVG 与 absolute、跳过滚动容器内部）
- `ovf` 文档级横向溢出；`spill` 子矩形越出 `overflow:visible` 父矩形（画布、图片）
- `clip` 被 `overflow:hidden` 裁掉的文本（`ellipsis` 且带 `title` 不算）
- `gapR` 容器内容右界 − 最右内容块右沿，< 0 才算被压
- `sbDoc` / `sbMain` 文档与内容容器各自的滚动条占宽

`modals.cjs` 判：标题与正文不相交、正文与操作条不相交、弹层不越出视口、正文不横向溢出。**本产品弹层没有独立关闭按钮**（遮罩 `data-act=closeModal` + 操作条取消），别把「没有 `.mclose`」当缺陷。

## 两个必须遵守的前置条件

1. **滚动条只在 headed 下量得准**：headless Chrome 恒为 overlay（`sbw=0`），`--disable-features=OverlayScrollbar` / `FluentOverlayScrollbar` 都无效；headed 在 Windows 上是 classic 15px，面板型布局还要看 `.main` 自己（实测 9px）。
2. **量前等几何稳定**：脚本里 `waitStable()` 先等 `getAnimations()` 清空、再等连续两帧矩形快照一致；去掉它，入场动画中途的读数会让同一屏两次跑出两个结论。

这两条连同另外三条（滚动容器内不算溢出、探针结构假设先枚举 DOM、复跑 diff 必须 0）写在 UFA「间距三档…」章第 6 节。
