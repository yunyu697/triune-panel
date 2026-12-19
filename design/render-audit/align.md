# 竖线核对（只读探针 `_align.mjs` v2）

**结论**：同一套皮肤里，10 个页面的内容区左边界不是一条线。根因是一条页型宽度档
`body:has(#v-overview.active) .content{max-width:1336px}`（`:438`）与 `#v-settings`（`:443`），
它的特异性高于皮肤层 `html[data-skin="x"] .content`（`:2532` / `:3208` / `:3877` / `:4271`），
把四套皮肤各自登记的内容宽度全部压掉或抬宽。窗口越宽越明显，1440 及以下不露头。

口径：竖线 = `content.left + padding-left`（内容区左内边界），容差 1px。
A1 同皮肤同档 10 页竖线一致；A2 每页最左一列卡片左沿在竖线上（设置页为「段导航 + 内容」两栏，不参与此判）；
A3 卡片标题文字 = 卡片左 + 卡内距；A4 卡内首个结构元素文字 = 卡片左 + 卡内距。
已排除假缺陷：多列网格的第二/三列、非标题胶囊、设置页两栏。

范围：4 皮肤 × 5 档（1672 / 1580 / 1440 / 1024 / 390）× 10 页 = 200 次页面。

## A1 跨页竖线（同一皮肤同一档，10 页应当只有一条）

| 皮肤 | 档 | 竖线取值（页数） | 极差 | 判定 |
|---|---|---|---|---|
| hig | 1672 | 260（8页） / 308（2页） | 48 | **FAIL** |
| hig | 1580 | 260（8页） / 262（2页） | 2 | **FAIL** |
| hig | 1440 | 260（10页） | 0 | ok |
| hig | 1024 | 260（10页） | 0 | ok |
| hig | 390 | 16（10页） | 0 | ok |
| base | 1672 | 316（2页） / 384（8页） | 68 | **FAIL** |
| base | 1580 | 270（2页） / 338（8页） | 68 | **FAIL** |
| base | 1440 | 268（10页） | 0 | ok |
| base | 1024 | 268（10页） | 0 | ok |
| base | 390 | 16（10页） | 0 | ok |
| m3 | 1672 | 96（8页） / 224（2页） | 128 | **FAIL** |
| m3 | 1580 | 96（8页） / 178（2页） | 82 | **FAIL** |
| m3 | 1440 | 96（8页） / 108（2页） | 12 | **FAIL** |
| m3 | 1024 | 96（10页） | 0 | ok |
| m3 | 390 | 16（10页） | 0 | ok |
| ant | 1672 | 280（8页） / 320（2页） | 40 | **FAIL** |
| ant | 1580 | 280（10页） | 0 | ok |
| ant | 1440 | 280（10页） | 0 | ok |
| ant | 1024 | 280（10页） | 0 | ok |
| ant | 390 | 16（10页） | 0 | ok |

## A2–A4 命中

| 判据 | 命中 | 含义 |
|---|---|---|
| A1 跨页竖线不一致 | 8 组 | 同一皮肤同一档，不同页面内容区左边界不同 |
| A2 首列卡片不在竖线上 | 0 | 卡片左沿偏离内容区左内边界 |
| A3 卡片标题不在竖线上 | 170 | 标题文字起点偏离竖线 |
| A4 卡内首元素不在竖线上 | 6 | 表格/表单/段落首个文字起点偏离竖线 |

## 明细（判据 × 皮肤@档 × 对象）

| 判据 | 皮肤@档 | 对象 | 次数 | 偏离 | 页面 |
|---|---|---|---|---|---|
| A3 | hig@1672 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | hig@1672 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | hig@1672 | card.ap-card[ap-log-h] | 2 | 21.0 | traffic |
| A3 | hig@1672 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | hig@1672 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | hig@1580 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | hig@1580 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | hig@1580 | card.ap-card[ap-log-h] | 2 | 21.0 | traffic |
| A3 | hig@1580 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | hig@1580 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | hig@1440 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | hig@1440 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | hig@1440 | card.ap-card[ap-log-h] | 2 | 21.0 | traffic |
| A3 | hig@1440 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | hig@1440 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | hig@1024 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | hig@1024 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | hig@1024 | card.ap-card[ap-log-h] | 4 | 21.0 | traffic,hostopt |
| A3 | hig@1024 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | hig@1024 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | hig@390 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | hig@390 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | hig@390 | card.ap-card[ap-log-h] | 4 | 21.0 | traffic,hostopt |
| A3 | hig@390 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | hig@390 | card.bk-policy[bk-policy-h] | 1 | 15.0 | backups |
| A3 | base@1672 | card[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | base@1672 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | base@1672 | card.ap-card[ap-log-h] | 2 | 21.0 | traffic |
| A3 | base@1672 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | base@1672 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | base@1580 | card[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | base@1580 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | base@1580 | card.ap-card[ap-log-h] | 2 | 21.0 | traffic |
| A3 | base@1580 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | base@1580 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | base@1440 | card[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | base@1440 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | base@1440 | card.ap-card[ap-log-h] | 2 | 21.0 | traffic |
| A3 | base@1440 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | base@1440 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | base@1024 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A4 | base@1024 | card[DIV.kv] | 1 | 21.0 | outbounds |
| A3 | base@1024 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | base@1024 | card.ap-card[ap-log-h] | 4 | 21.0 | traffic,hostopt |
| A3 | base@1024 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A4 | base@1024 | card.ap-card[DIV.kv] | 2 | 21.0 | hostopt |
| A3 | base@1024 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | base@390 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A4 | base@390 | card[DIV.kv] | 1 | 21.0 | outbounds |
| A3 | base@390 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | base@390 | card.ap-card[ap-log-h] | 4 | 21.0 | traffic,hostopt |
| A3 | base@390 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A4 | base@390 | card.ap-card[DIV.kv] | 2 | 21.0 | hostopt |
| A3 | base@390 | card.bk-policy[bk-policy-h] | 1 | 15.0 | backups |
| A3 | m3@1672 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | m3@1672 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | m3@1672 | card.ap-card[ap-log-h] | 2 | 21.0 | traffic |
| A3 | m3@1672 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | m3@1672 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | m3@1580 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | m3@1580 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | m3@1580 | card.ap-card[ap-log-h] | 2 | 21.0 | traffic |
| A3 | m3@1580 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | m3@1580 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | m3@1440 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | m3@1440 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | m3@1440 | card.ap-card[ap-log-h] | 2 | 21.0 | traffic |
| A3 | m3@1440 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | m3@1440 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | m3@1024 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | m3@1024 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | m3@1024 | card.ap-card[ap-log-h] | 4 | 21.0 | traffic,hostopt |
| A3 | m3@1024 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | m3@1024 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | m3@390 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | m3@390 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | m3@390 | card.ap-card[ap-log-h] | 4 | 21.0 | traffic,hostopt |
| A3 | m3@390 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | m3@390 | card.bk-policy[bk-policy-h] | 1 | 15.0 | backups |
| A3 | ant@1672 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | ant@1672 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | ant@1672 | card.ap-card[ap-log-h] | 2 | 21.0 | traffic |
| A3 | ant@1672 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | ant@1672 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | ant@1580 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | ant@1580 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | ant@1580 | card.ap-card[ap-log-h] | 2 | 21.0 | traffic |
| A3 | ant@1580 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | ant@1580 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | ant@1440 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | ant@1440 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | ant@1440 | card.ap-card[ap-log-h] | 2 | 21.0 | traffic |
| A3 | ant@1440 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | ant@1440 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | ant@1024 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | ant@1024 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | ant@1024 | card.ap-card[ap-log-h] | 4 | 21.0 | traffic,hostopt |
| A3 | ant@1024 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | ant@1024 | card.bk-policy[bk-policy-h] | 1 | 21.0 | backups |
| A3 | ant@390 | card[ap-log-h] | 3 | 21.0 | outbounds |
| A3 | ant@390 | card.ap-card.ob-hits[ap-log-h] | 1 | 21.0 | outbounds |
| A3 | ant@390 | card.ap-card[ap-log-h] | 4 | 21.0 | traffic,hostopt |
| A3 | ant@390 | card.ap-card.ho-proc[ap-log-h] | 1 | 21.0 | hostopt |
| A3 | ant@390 | card.bk-policy[bk-policy-h] | 1 | 15.0 | backups |


## 成因：谁在决定竖线

四套皮肤各自登记了内容宽度，但「概览」「设置」两页被页型宽度档改成 1336px，皮肤的值失效：

| 皮肤 | 皮肤层 `.content` 声明 | 行号 | 皮肤自己的宽度 | 页型档对它做了什么 |
|---|---|---|---|---|
| HIG | `max-width:none;padding:16px 20px 24px` | `:2532` | 吃满（不限宽） | 概览/设置被压成 1336 居中 → 左右各多出 48 |
| base | `padding:24px 44px 28px 28px;max-width:1200px` | `:4271` | 1200 | 概览/设置被**拉宽**到 1336 → 左右各少 68 |
| M3 | `max-width:none;padding:8px 16px 96px` | `:3208` | 吃满 | 压成 1336 居中 → 左右各多出 128 |
| Ant | `max-width:none;padding:24px` | `:3877` | 吃满 | 压成 1336 居中 → 左右各多出 40 |

覆盖方（共用层，特异性高于皮肤层）：

| 对象 | 选择器 | 行号 |
|---|---|---|
| 内容区默认宽度 | `.content{…max-width:1240px…}` | `:432` |
| 概览页宽度档 | `body:has(#v-overview.active) .content{max-width:1336px}` | `:438` |
| 设置页宽度档 | `body:has(#v-settings.active) .content{max-width:1336px}` | `:443` |

被覆盖方：`html[data-skin="hig"] .content{max-width:none…}` 等四条（见上表）。`:has()` 里的 ID 让覆盖方
特异性到 (1,2,2)，皮肤层是 (0,2,1)，皮肤写多少都压不过。

**露头条件**：可用宽 > 1336，即窗口宽 > 侧栏宽 + 1336。实测临界：HIG/base/ant 侧栏 240 → 1576px；
M3 侧栏 80 → 1416px。所以 1440 及以下看不见，1672 一开就出来，base 在 1580 已经差到 68。

## 依据缺口：注释与代码对不上

`:434-437` 的注释写的是三个数：

> 概览 **1280** 放双卡，列表页 **≤1000** 让表行不散，设置页吃满留给段导航 + 内容。

代码里是另外三个数：默认 **1240**（`:432`）、概览 **1336**（`:438`）、设置 **1336**（`:443`），
且没有任何「列表页 ≤1000」的规则。`:441-442` 又称「设置型与概览型同为 1280」，实际 1336。

三个数字没有一个与注释一致，这就是「设计没有依据」的直接来源：读注释得到一套，读渲染得到另一套。
真正生效的 1336 也没有任何记录说明它为什么是 1336（既非 1240，也非注释里的 1280）。

## A3 的 21px 不是缺陷

`ap-log-h` / `bk-policy-h` 一族卡头在四皮肤五档上稳定偏 21（390 档 `bk-policy` 为 15），对应卡头左侧
固定的图标位；`.card-h`、`h3` 一族恰好等于卡内距，A3 判 0。属既有结构，不入缺陷清单，但需要在规范里
写死「卡头带图标时标题的固定起始位」，否则下一个卡头会自己拍一个数。

## 建议（未执行，等拍板）

- **方案 A（推荐）**：把宽度档从「页」挪回「皮肤」。删掉 `:438`/`:443` 两条页型覆盖，四套皮肤在各自
  `.content` 里写自己的内容宽度（HIG 吃满或写定值、base 保持 1200、M3/Ant 吃满）。理由：README 与
  DPP 都要求「每套皮肤一套数值」，宽度本来就属于皮肤规范；概览要更宽应写进 HIG 的皮肤层并附出处，
  而不是四条皮肤共用一条页型规则。
- **方案 B**：保留页型档，但每条前面加 `html[data-skin="x"]`，为四套皮肤各写一份自己的宽度，
  并同步改注释。代价是同一件事在四个地方各写一遍，仍会分叉。
