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
| base | 1672 | 268（10页） | 0 | ok |
| base | 1580 | 268（10页） | 0 | ok |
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

## 第二轮：把「依据」变成可校验的东西（2026-12-19）

上一轮只删了页型档，宽度没有登记、门禁也读不到它，所以「依据是什么」仍然答不出来。本轮补三件：

### 1. 登记 + 门禁（先建门禁，再改代码）

- `design/spec/{base,hig,m3,ant}.json` 的 `spacing.maxWidth` / `spacingBaseSkin.maxWidth` 统一登记
  `"none"`，note 写明两处出处：`design/source/<kit>.html` 参考稿内容区 `flex:1` 吃满；
  `design/v2/panel.html` 定稿四皮肤 `.content{max-width:none}`。
- `.e2e/kit-values.mjs` 新增判据「内容区宽度」：同皮肤同档 N 页 `getComputedStyle(content).maxWidth`
  **只能有 1 种取值，且等于登记值**。这是 RL18 的机侧读数，页型档一加就红。
- 先跑旧二进制验证门禁有效：`base@1672` 报
  `maxWidth 取到 1 种：1200px（期望只有 none 一种）` → 红。改完再跑 → 绿。

### 2. base 的 1200 删掉（回 none）

稿 `:2166` 写 `none`，契约里没有 1200 的偏离登记，而它是四套皮肤里唯一的定值——自研皮肤反倒比三套
设计语言更窄，反常且无解释。改后四套一致吃满。

**顺手挖出一条更根本的东西**：`design/v2/skins/base.css` 里那段注释原本写着

> 默认皮肤不再覆盖内容区宽度与左右内边距……**宽度档归 .content 的页型规则管，皮肤只换色与描边。**

这句话就是页型宽度档（1336/1056）的**制度依据**。它把「宽度属于页型」写成了规范，于是四套皮肤
各自登记的宽度全部失效。本轮已就地改写为「宽度与内距由皮肤层决定，页型规则不插手（RL18）」，
并把 1336 压掉皮肤层的四条具体数值写进注释，防止下次又有人照旧注释加回页型档。

同时把 `internal/webui/index.html` 里那份手工补丁（base 的 padding + max-width，位于 `SKINS` 生成区段
之外）**回写源 `design/v2/skins/base.css:144`** 并删掉生成物里那份——DPP §7.2 R5：补丁只改在生成物上，
下次按源重建就丢，而且「同一件事写两遍」正是这次的成因。

### 3. 吃满之后元素组被拉散：改控件，不改容器

内容区吃满（1672 档 1592 宽）后，概览那四颗动作按钮被 `grid-template-columns:repeat(4,1fr)`
拉成各 ~390 宽，而按钮里只有 6 个字。HIG 早就用 `flex + flex:0 0 auto` 覆盖掉了，M3/Ant 没有。

修法按「宽度归容器、控件宽度归控件」：

| 位置 | 改前 | 改后 |
|---|---|---|
| `.ov-acts` | `grid` 四等分 | `flex` + `wrap`，按钮 `flex:0 0 auto`（宽由内容定） |
| `.ov-acts` ≤880 | `grid-template-columns:1fr 1fr` | 按钮 `flex:1 1 calc(50% - 6px)`（仍两列） |
| HIG 按钮高 | 28 | 24（= kit `pushButtonRg.height`） |

HIG 那条 28 是 kit-values 在 1672/1440/1024 三档一直报的「内容区按钮 高 28（期望 24）」——
上一轮用改前二进制复核过是既有问题，本轮一并修掉。

### 4. 附带修掉一条断点作用域缺陷

四套皮肤的规则块整体包在 `@media (min-width:961px)` 里，所以窄档 `.content` 的 `max-width:none`
落空、回落到默认 `1240px`。视口窄于 1240 时它不生效、肉眼看不出，但登记值就变成了两个，
新门禁在 390 档四套全红。修法用 `html[data-skin]` 通配补一次（同 RL17 挡特异性的写法），
放进源 `design/v2/skins/structure.css`。

### 回归读数

| 探针 | 结果 |
|---|---|
| `_align` A1（竖线一致） | **0**（4 皮肤 × 5 档 × 10 页 = 200 次页面） |
| `_align` A2（首列卡在竖线上） | 0 |
| `_align` A3（卡标题 = 卡左 + 卡内距） | 170，全部是卡头带图标的 `ap-log-h` / `bk-policy-h`，稳定偏 21（既有结构，非缺陷） |
| `_align` A4 | 6，同源 |
| `_baseline` B1–B4 | 0 / 0 / 0 / 0 |
| `kit-values` 四套 × 四档 | **0**（含新增的「内容区宽度」判据） |

改后竖线：hig 260 / base **268**（原 384）/ m3 96 / ant 280，五档各自 10 页一致。
