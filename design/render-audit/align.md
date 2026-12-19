# 竖线核对（只读探针 _align.mjs v2）

口径：竖线 = `content.left + padding-left`（内容区左内边界），容差 1px。
A1 同皮肤同档 10 页竖线一致；A2 每页最左一列卡片左沿在竖线上；A3 该列卡片标题文字在竖线上；A4 该列卡内首个结构元素文字在竖线上。
已排除假缺陷：多列网格的第二/三列（不在第一条竖线是布局本意）、非标题胶囊（如区间合计标签）。

范围：4 皮肤 × 5 档 × 10 页 = 200 次页面。

## A1 跨页竖线（同一皮肤同一档，10 页应当只有一条）

| 皮肤 | 档 | 竖线取值（页数） | 极差 | 判定 |
|---|---|---|---|---|
| hig | 1672 | 260（10页） | 0 | ok |
| hig | 1580 | 260（10页） | 0 | ok |
| hig | 1440 | 260（10页） | 0 | ok |
| hig | 1024 | 260（10页） | 0 | ok |
| hig | 390 | 16（10页） | 0 | ok |
| base | 1672 | 384（10页） | 0 | ok |
| base | 1580 | 338（10页） | 0 | ok |
| base | 1440 | 268（10页） | 0 | ok |
| base | 1024 | 268（10页） | 0 | ok |
| base | 390 | 16（10页） | 0 | ok |
| m3 | 1672 | 96（10页） | 0 | ok |
| m3 | 1580 | 96（10页） | 0 | ok |
| m3 | 1440 | 96（10页） | 0 | ok |
| m3 | 1024 | 96（10页） | 0 | ok |
| m3 | 390 | 16（10页） | 0 | ok |
| ant | 1672 | 280（10页） | 0 | ok |
| ant | 1580 | 280（10页） | 0 | ok |
| ant | 1440 | 280（10页） | 0 | ok |
| ant | 1024 | 280（10页） | 0 | ok |
| ant | 390 | 16（10页） | 0 | ok |

## A2–A4 命中

| 判据 | 命中 | 含义 |
|---|---|---|
| A1 跨页竖线不一致 | 0 组 | 同一皮肤同一档，不同页面内容区左边界不同 |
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

## 执行结果（2026-12-19 方案 A）

已删掉 `:438` `:443` 两条页型宽度档，宽度回到「默认形态 1240 / 各皮肤自己的 `.content`」。
base 的 `max-width:1200px`（合同值，`design-contract.json` 三处 `w:1200`）保留不动。

改后 A1（4 皮肤 × 5 档 × 10 页 = 200 次页面）：**20 组全部只有一条竖线，极差 0**。

| 皮肤 | 档 | 改前 | 改后 |
|---|---|---|---|
| HIG | 1672 | 260(8页) / 308(2页) 差 48 | 260(10页) |
| base | 1672 | 316(2页) / 384(8页) 差 68 | 384(10页) |
| M3 | 1672 | 96(8页) / 224(2页) 差 128 | 96(10页) |
| Ant | 1672 | 280(8页) / 320(2页) 差 40 | 280(10页) |
| M3 | 1440 | 96(8页) / 108(2页) 差 12 | 96(10页) |
| 其余 12 组 | — | 本来就一致 | 不变 |

回归：B1–B4 全 0；ui-probe 54 页 / 3771 元素 / 8 判据 / 117 状态 / 红点 0；拆字 TOTAL 2（已知 URL 断行）；
kit-values 报 2 处「内容区按钮 高 28 期望 24」，**已用改前二进制复核，改前同样是这 2 处**，属既有问题，非本轮引入。

### 稿侧依据

`design/v2/panel.html`（定稿）里没有 1336，也没有 `body:has(#v-overview.active)` 这类页型档；
四套皮肤一律 `max-width:none`（base `:2166`、hig `:2312`、m3 `:2805`、ant `:3216`），默认形态 1240（`:572`）。
`design/DEVIATIONS.md` 原有的一句「全站只留 1240/1336 两档」是散文附注、不是偏离条目，
且「全站」与代码不符，已就地标注作废并补记「压掉皮肤层」这条未登记的后果。

### 仍存在的两处冲突（本轮未动，等拍板）

1. **base 的 1200 与稿不一致**：稿写 `max-width:none`，合同写 `w:1200`，无偏离登记。本轮按合同保留；
   要按稿执行就把它改成 `none`，base 十页会一起变宽到吃满。
2. **M3/Ant/HIG 现在是吃满**：契约与稿都写 `none`，所以 1672 下 M3 概览的四颗按钮会拉成 1592 宽。
   这是稿的定义，实现之前被 1336 盖住了没显出来。若认为稿这里不对，应先改稿再改实现，不要在代码里私加限宽。
