/* 控件族的几何不变量：三条与皮肤无关的硬约束。
 *
 * 分工：.e2e/geometry.js 量的是**面**（卡片自容、裁切链、吸附条、间距、稿机、浮层可达）；
 * 这里量的是**控件盒、同行兄弟、浮层首焦点**——那三样它都看不见，所以 v3.4.0 之前
 * 三处返工全漏了：顶栏「应用配置」图标出框、文字掉到框外；出站三卡在 HIG/M3/Ant 下
 * 竖着堆成三屏；弹窗一开帮助气泡糊住正文。居中判据同样看不见——文字在盒内居中，
 * 盒子却装不下它。
 *
 * R1 容器装得下内容：按钮 / 导航项等控件的可见内容（子元素 + 文本 Range 的联合矩形）
 *    必须落在自身 border-box 内，任一方向溢出 > 1px 即红。
 *    （v3.4.0 的根因是 `.need-admin` 这个权限钩子把按钮改成 flex 列 + 14 间距。）
 * R2 同行兄弟等高：同一并排组里顶边相同的子项，高度差 ≤ 1。按行判，不按整组判——
 *    2×2 的网格（390 主机页 .ho-kpi）每行独立等高是正确布局。
 * R3 浮层首焦点不是帮助图标：打开 #mApply，activeElement 不得是 .qh，且 #qh-pop 不得展开。
 * R4 空表不摆表头：tbody 只剩「一行一格且跨列」的说明行时，thead 必须不可见；
 *    搜索筛空不算空表（这时候表头说明的是筛的维度）。
 * R10 浮层与它的入口：不出视口、不压触发器所在的导航栏、展开态与同排兄弟可区分、
 *    同组只留一块强调底。浮层会自己点开再关上，量的是打开后的真实位置与状态。
 * R10e 展开态那块底得是强调底：中性灰不算（「点完鼠标就在钮上」，hover 会盖掉它）。
 * R9 的对象族（v3.5.5 补齐）：轨道的当前项、底部动作排的当前项，**以及窄屏底栏的选中项**；
 *    声明了图标垫的皮肤（--st-ind-r > 0）里，任何当前项都不许拿整项底色顶替垫。
 * R10f 点亮态的底不许被悬停改掉：当前项与已展开的触发器，挪开光标与悬停时必须同色
 *    （v3.5.5 的现症：M3 的 .on 特异性低于本皮肤 :hover，点完偏好蓝底变 8% 中性灰）。
 * R11 入口不带原生 title：浮层触发器与同轨兄弟一律算——那个 tooltip 不受控，
 *    锚点就在浮层旁边，必然压在内容上；与 aria-label 逐字相同的 title 更是纯复读。
 * R12 色彩方案卡的色点：同一网格每卡同数，且两两 sRGB 距离 ≥ 24——缩略到两枚同色，
 *    读到的是「画错了」而不是「这套配色」。7 套方案 × 明暗 = 14 张卡逐张判。
 * R13 同一张浮层里的分段控件等高：四个段控是同一个东西的四次出现，差 > 1px 即红。
 * R14 选中得看得出来，且同一张浮层里只讲一种语言：卡片选中若底色、边框、投影三样
 *    全都没差，就是「点了没反应」；段控用填充时卡片也必须用填充，否则两套语言。
 * R15 圆角档位要真的作用到浮层里的卡片：切「方直 / 柔和」后卡片圆角一模一样，
 *    说明那根轴对这块内容没生效（原来 .scheme 写死 10px）。
 * R16 配色卡要铺满整行：末行张数少于首行时网格右边留空位，读起来像「少了一套」。
 *
 * 用法：
 *   node .e2e/controls-fit.js                   # 自建临时后端，4 皮肤 × 亮暗 × 1440/390
 *   AUDIT_BASE=http://127.0.0.1:28089/ AUDIT_PASS='...' node .e2e/controls-fit.js
 *   node .e2e/controls-fit.js --vp=1440 --skin=m3 --mode=dark
 *   node .e2e/controls-fit.js --gate            # 有违规即退出 1
 *   node .e2e/controls-fit.js --self-test       # 注入三十处破坏，二十条判据都必须红
 */
const { launch } = require("./browser");
const fs = require("fs");
const os = require("os");
const net = require("net");
const path = require("path");
const { spawn, execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const PASS = process.env.AUDIT_PASS || "Tp334!test";
const SKINS = ["base", "hig", "m3", "ant"];
const MODES = ["light", "dark"];
const VPS = [{ w: 1440, h: 900 }, { w: 390, h: 844, mobile: true }];

/* 并排组：同一行的兄弟卡片必须同高。加组要写清为什么它们是「一组」。 */
const GROUPS = [".ob-row", ".ov-pair", ".ho-kpi", ".mini-stats"];

/* 控件里允许突出边界的装饰（绝对定位的角标、热区伪元素），不算溢出。 */
const EXEMPT = ["[data-ov-act]", ".dot", ".cnt", ".pip", ".badge-abs"];

const measure = async (spec) => {
  const { groups, exempt, selftest } = spec;
  /* R30 的自证块必须与判据同一帧插入：跨两次 evaluate 之间页面会重渲染入站卡，
     插进去的假提示条会被冲掉，判据就永远读不到破坏态（自证恒为 0）。 */
  if (selftest) {
    const src0 = document.getElementById("ibDrift");
    const card0 = src0 && src0.closest(".card");
    if (card0 && src0 && !card0.querySelector(".x-st364")) {
      const fake0 = src0.cloneNode(true);
      fake0.removeAttribute("hidden"); fake0.id = ""; fake0.classList.add("x-st364");
      fake0.style.display = "flex"; fake0.style.height = "40px";
      card0.insertBefore(fake0, src0);
    }
  }
  const TOL = 1;
  const vis = el => {
    if (!el || el.getClientRects().length === 0) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none") return false;
    if (typeof el.checkVisibility === "function" && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const sig = el => el.tagName.toLowerCase() + "." + (typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2).join(".") : "");
  const label = el => (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 16);

  /* 内容矩形 = 所有可见子元素的矩形 ∪ 所有非空文本节点的 Range 矩形。
     只看子元素会漏掉纯文字按钮（文字是文本节点，溢出时子元素数量为 0）。 */
  const contentRect = el => {
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    const acc = (x1, y1, x2, y2) => {
      if (x2 - x1 < 0.5 && y2 - y1 < 0.5) return;
      l = Math.min(l, x1); t = Math.min(t, y1); r = Math.max(r, x2); b = Math.max(b, y2);
    };
    for (const c of el.children) {
      if (!vis(c)) continue;
      if (exempt.some(s => c.matches(s))) continue;
      const q = c.getBoundingClientRect();
      acc(q.left, q.top, q.right, q.bottom);
    }
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (!n.nodeValue || !n.nodeValue.trim()) continue;
      const rg = document.createRange();
      rg.selectNodeContents(n);
      for (const q of rg.getClientRects()) acc(q.left, q.top, q.right, q.bottom);
    }
    return { l, t, r, b, empty: l === Infinity };
  };

  const out = { fit: [], peer: [], focus: null, empty: [], axis: [], family: [], iconFamily: [], rhythm: [], indicator: [], pop: [], tip: [], dot: [], segH: [], rad: [], sect: [], rail: [], narrow: [], subaddr: [], theadbg: [], footalign: [], footorder: [], fabpad: [], rowbg: [], cardaxis: [], headgap: [], cardblk: [], cellpad: [], sympad: [], shellbg: [] };

  /* R7 —— 卡头与卡内容同轴，只判 .ap-log-h 这一族（「标题条 + 下面一叠内容」的卡）。
     标题条的文本左边缘，必须与卡内第一块内容的文本左边缘落在同一条竖轴上。三套骨架
     的 .card 自带左右内距，标题条若再叠一层，标题就比下面每一行右缩 20px：用户一眼
     看出「标题没对齐」，而 R1 只管控件装不装得下、R2 只管同高、几何族只管裁切与间距
     ——没有一条问「这两行是不是从同一处起排」。
     不收 h3 卡头：那里首块内容常常自带内距、或是绝对定位的搜索框与居中提示，量出来
     的「偏 200px」是内容自己的排法，不是标题错轴。表格卡按首个 th 的文字量（表贴卡边）。 */
  /* base 不判：base 的卡内距由 .ap-card 系列规则统一给（20），chart-wrap 这类
     width:100% + padding 的块盒左沿虽然贴在卡边，内容却已经起排在同一条轴上，
     盒左沿量法会给假红。这一族改由 base 段那两条规则自己保证。 */
  const SKIN_NOW = document.documentElement.dataset.skin;
  for (const card of SKIN_NOW === "base" ? [] : document.querySelectorAll(".ap-card, .card")) {
    if (!vis(card)) continue;
    const head = card.querySelector(":scope > .ap-log-h > b");
    if (!head || !vis(head)) continue;
    const hl = head.getBoundingClientRect().left;
    let body = null;
    for (const ch of card.children) {
      if (ch.contains(head) || !vis(ch)) continue;
      body = ch; break;
    }
    if (!body) continue;
    /* 非表格量盒左沿：首块可能是居中的搜索框或右置的开关，文字位置是它自己的排法，
       块级容器的左沿才代表「这一叠从哪起排」。表格改量首个 th 的**文字**左沿——
       base 把表格内距交给 th:first-child（20），量盒左沿会把它算成「内容贴卡边」。 */
    /* 表格卡量表格外沿（v3.6.7 起）。v3.6.6 及以前量的是首格 th 里文字的左沿，
       因为那时首列内距是 0，表外沿与首格文字同一条线，两种量法读数一样。
       现在首列自己有了一格内距（R31），首格文字必然比表外沿右 12——再量文字就会
       把「格子内距」当成「标题错轴」。表格卡的内容起排线是表格自己这条边：
       标题、表格外沿同线，格子里的字各自内缩，这是 R28 与 R31 一起给出的形态。
       非表格卡仍量首块的块左沿（搜索框、开关簇的左沿才是起排线）。 */
    const target = body;
    if (!target || !vis(target)) continue;
    const bl = target.getBoundingClientRect().left;
    const d = Math.round((bl - hl) * 10) / 10;
    if (Math.abs(d) > TOL) out.axis.push({ head: label(head), d, hl: Math.round(hl), bl: Math.round(bl) });
  }

  /* R8 —— 同一组入口必须同形态。
     侧栏底部那一簇（偏好 / 主题 / 退出）与导航轨里的一列，肉眼判断的不是「装不装得下」，
     而是「它们看起来是不是一类东西」：一个带字、两个只有图标；一个 76×56、两个 40 圆；
     一个贴上一格 12、另两个 4。这三种差在 R1–R7 里全都不算问题——R1 只问盒装不装内容、
     R2 只问并排等高、几何族只管裁切与间距——没有一条问「同组的形态是不是一致」。
     口径：同组内「有没有可见文字标签」「图标盒尺寸」「项盒高度」取组内多数，少数派报红；
     竖排组量水平中心、横排组量垂直中心，偏离组中心 >1px 报红。
     再判「相邻两枚之间的间距」：只收 DOM 直接相邻的一对（中间夹了隔线的对不算，
     那段空白是分组的呼吸，由隔线自己吸收），一组内极差 >1px 报红。
     只管真入口：弹层、抽屉、浮层里的按钮不属于这一簇。 */
  const labelOf = x => {
    const w = document.createTreeWalker(x, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      if (!n.nodeValue || !n.nodeValue.trim()) continue;
      if (n.parentElement && n.parentElement.closest("svg")) continue;
      const rg = document.createRange();
      rg.selectNodeContents(n);
      if ([...rg.getClientRects()].some(q => q.width > 0 && q.height > 0)) return n.nodeValue.trim();
    }
    return null;
  };
  const modeOf = a => {
    const m = new Map();
    for (const v of a) m.set(v, (m.get(v) || 0) + 1);
    let best = null, n = -1;
    for (const [k, c] of m) if (c > n) { best = k; n = c; }
    return best;
  };
  /* 图标风格：只认两件事——填充组（.i-f）此刻是否真的画出来，以及描边组是否画出来。
     手写 svg（底栏那三枚）没有 i-f/i-o 双套，只有 stroke，按描边算。
     皮肤令牌把 --ico-sw 设 0 时描边不可见，所以必须看计算值而不是看 DOM 里有没有这个节点。 */
  const styleOf = x => {
    const svg = x.querySelector("svg");
    if (!svg || !vis(svg)) return null;
    const op = e => (e ? parseFloat(getComputedStyle(e).opacity || "1") : 0);
    const f = op(svg.querySelector(".i-f")), o = op(svg.querySelector(".i-o"));
    if (f > 0.5 && f >= o) return "filled";
    if (o > 0.5) return "outlined";
    const sw = parseFloat(getComputedStyle(svg).strokeWidth || "0");
    return !svg.querySelector(".i-f") && sw > 0 ? "outlined" : null;
  };
  for (const sel of ["#nav", ".side-foot"]) {
    for (const cl of document.querySelectorAll(sel)) {
      if (!vis(cl)) continue;
      const btns = [...cl.querySelectorAll("button, a")].filter(x =>
        vis(x) && !x.closest(".tpop,.modal,[role=dialog],[inert],.more-grid,#themePop") && !x.closest(".side-tools .tpop"));
      if (btns.length < 2) continue;
      const info = btns.map(x => {
        const q = x.getBoundingClientRect();
        const svg = x.querySelector("svg");
        const s = svg && vis(svg) ? svg.getBoundingClientRect() : null;
        return {
          cls: sig(x), v: x.dataset.v || x.dataset.act || null, label: labelOf(x),
          hasLabel: !!labelOf(x), cx: (q.left + q.right) / 2, cy: (q.top + q.bottom) / 2,
          iw: s ? Math.round(s.width) : 0, ih: s ? Math.round(s.height) : 0,
          bh: Math.round(q.height), top: q.top, bottom: q.bottom,
          el: x, style: styleOf(x),
          on: x.classList.contains("on") || x.getAttribute("aria-current") === "page",
        };
      });
      const cxSpread = Math.max(...info.map(i => i.cx)) - Math.min(...info.map(i => i.cx));
      const column = cxSpread <= 2;
      /* 基线取「同组按钮自己的中位轴」，不取容器盒中心：容器盒子还含 padding、
         绝对定位的弹层、以及不属于这一簇的兄弟，拿盒中心当基准会整组一起假红。 */
      const med = a => { const v = [...a].sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
      const clCx = med(info.map(i => i.cx)), clCy = med(info.map(i => i.cy));
      const labMode = modeOf(info.map(i => i.hasLabel));
      const iwMode = modeOf(info.map(i => i.iw));
      const bhMode = modeOf(info.map(i => i.bh));
      for (const i of info) {
        if (i.hasLabel !== labMode) out.family.push({ group: sel, cls: i.cls, v: i.v, kind: "标签", got: i.hasLabel ? "有「" + i.label + "」" : "无标签", want: labMode ? "有标签" : "无标签" });
        else if (i.iw !== iwMode) out.family.push({ group: sel, cls: i.cls, v: i.v, kind: "图标", got: i.iw + "px", want: iwMode + "px" });
        else if (i.bh !== bhMode) out.family.push({ group: sel, cls: i.cls, v: i.v, kind: "项高", got: i.bh + "px", want: bhMode + "px" });
        else if ((column ? Math.abs(i.cx - clCx) : Math.abs(i.cy - clCy)) > TOL) out.family.push({ group: sel, cls: i.cls, v: i.v, kind: "轴", got: Math.round(column ? i.cx : i.cy), want: Math.round(column ? clCx : clCy) });
      }
      /* 等距：按视觉位置（top）排，量相邻两枚之间的空隙。中间夹着隔线或分组标题的对
         不量——那段空白是分组的呼吸，由隔线自己吸收，本就不该与项距同值。
         不能拿 DOM 相邻当视觉相邻：M3 用 order 把「修订/备份」挪到轨道底部，
         DOM 里它们还夹在目的地区中间。 */
      /* 隔线只有 1px 高，过不了 vis() 的 >1 门槛——这里按 display/visibility 自己判。 */
      const seps = [...cl.querySelectorAll(".rail-sep, .nav-sec")]
        .filter(e => { const cs = getComputedStyle(e); return e.getClientRects().length && cs.display !== "none" && cs.visibility !== "hidden"; })
        .map(e => e.getBoundingClientRect());
      const seq = info.slice().sort((x, y) => x.top - y.top);
      const pairs = [];
      for (let k = 0; k < seq.length - 1; k++) {
        const a = seq[k], b = seq[k + 1];
        if (seps.some(q => q.height > 0 && q.top >= a.bottom - 1 && q.bottom <= b.top + 1)) continue;
        pairs.push({ gap: +(b.top - a.bottom).toFixed(1), el: b });
      }
      if (pairs.length >= 2) {
        const gs = pairs.map(p => p.gap);
        const gMode = modeOf(gs);
        const gMin = Math.min(...gs), gMax = Math.max(...gs);
        if (gMax - gMin > TOL) {
          const bad = pairs.find(p => p.gap === gMax).el;
          out.family.push({ group: sel, cls: bad.cls, v: bad.v, kind: "间距", got: "不等（" + gMin + "–" + gMax + "px）", want: gMode + "px 等距" });
        }
      }
    }
  }

  /* R8b —— 同一条侧栏轨里图标风格只能有一种语法。
     M3 竖排轨上，目的地是 24 字形的填充图标，底栏三枚（齿轮/地球/退出）是手写描边 svg：
     同一列里两种笔画语法，眼睛先看出「这三枚是另一种东西」，再去看它们是什么。
     R8 按组判，量不到跨组的混用；这里把 #nav 与 .side-foot 合成一条轨来判。
    口径（不绑皮肤）：整轨只有一种风格 → 过；有两种 → 必须「填充 当且仅当 是当前页」，
    这样「当前页实心、其余描边」的 M3 语法与「全套描边、靠底色标当前页」的三套老语法都过，
    只有「一半实心一半描边、且与当前页无关」才是混用。
    这条对 base/hig/ant 是空判（它们全描边），不制造假红。 */
  const rail = [...document.querySelectorAll("#nav .nav-item, .side-foot button, .side-foot a")]
    .filter(x => vis(x) && !x.closest(".tpop,.modal,[role=dialog],[inert],.more-grid,#themePop") && !x.closest(".side-tools .tpop"))
    .map(x => ({ v: x.dataset.v || x.dataset.act || sig(x), cls: sig(x), style: styleOf(x), on: x.classList.contains("on") || x.getAttribute("aria-current") === "page" }))
    .filter(x => x.style);
  if (rail.length >= 2) {
    const styles = new Set(rail.map(x => x.style));
    if (styles.size === 2) {
      for (const x of rail) {
        const wantFilled = !!x.on;
        if ((x.style === "filled") !== wantFilled) {
          out.family.push({ group: "rail", cls: x.cls, v: x.v, kind: "图标风格", got: x.style, want: wantFilled ? "filled（当前页）" : "outlined" });
        }
      }
    }
  }


  /* R17 —— 图标风格族：同一个容器里的图标动作只有一种笔画语法。
     R8b 只判侧栏那一条轨（#nav + .side-foot）。用户的原话是「同一列里图标风格也是
     混的」——问题出在「同列」，但同样会出在卡片头、工具栏、表格行：一个容器里几枚
     图标动作，只要有一枚是实心、其余是描边，读起来就是「这一枚比较重要」或「这一枚
     点过了」，而实际上什么都没表示。口径与 R8b 一致，只是把对象族从一条轨扩到全站
     任意容器：组内出现两种风格时，必须「实心 当且仅当 是当前项/已展开」，否则算混用。
     三套全描边皮肤是空判，不制造假红。 */
  {
    const acts = [...document.querySelectorAll("button, a[href], [role=button]")]
      .filter(x => vis(x))
      .filter(x => !x.closest(".tpop,#themePop,.modal,[role=dialog],.more-grid"))
      .filter(x => { const svg = x.querySelector("svg.i"); return svg && vis(svg); });
    const byParent = new Map();
    for (const a of acts) {
      const par = a.parentElement;
      if (!par || par === document.body) continue;
      if (!byParent.has(par)) byParent.set(par, []);
      byParent.get(par).push(a);
    }
    /* 分组必须有两种：容器组（同一 parentElement）与行簇组（同一水平行，跨容器）。
       只有容器组时，390 底栏的六格有三格在 #navMobile 里、第 6 格「主题」挂在
       div.foot-theme 下（.side-foot > .side-tools > .foot-theme > button），
       它在 DOM 上从来不是那五格的兄弟——单独成组、长度 1、直接跳过，
       于是六格里有一格从来没被这条判据看过一眼（六族全绿，肉眼才看得出混）。
       行簇把「视觉上同一行」当组，与容器组并列判；同一元素两侧都报只记一次。 */
    const rows = [];
    for (const a of acts) {
      const r = a.getBoundingClientRect();
      const cy = r.top + r.height / 2;
      /* 同一行的判据是「中心对齐且竖向基本重叠」，不是「高度相等」：
         390 底栏里五个导航格是 44 高、第 6 格主题钮是 48 高（它跟浮层触发器的
         工具条高度走），拿高度相等去分桶会让它们各成一桶，等于没分组。 */
      let hit = rows.find(g => Math.abs(g.cy - cy) <= 3 &&
        Math.min(g.bottom, r.bottom) - Math.max(g.top, r.top) >= 0.8 * Math.min(g.h, r.height));
      if (!hit) { hit = { cy, top: r.top, bottom: r.bottom, h: r.height, items: [] }; rows.push(hit); }
      hit.items.push(a);
    }
    const groups = [];
    for (const [par, arr] of byParent) {
      groups.push({ name: "container:" + (par.className.split(" ").filter(Boolean)[0] || par.tagName.toLowerCase()), arr });
    }
    for (const g of rows) groups.push({ name: "row:" + Math.round(g.cy), arr: g.items });

    const seen = new Set();
    for (const g of groups) {
      const arr = g.arr;
      if (arr.length < 2) continue;
      const rec = arr.map(a => ({
        el: a,
        style: styleOf(a),
        on: a.classList.contains("on") || a.getAttribute("aria-current") === "page" || a.getAttribute("aria-expanded") === "true",
      })).filter(r => r.style);
      /* 两种合规形态：整组全描边（这套皮肤不靠填充标当前），或者填充当且仅当当前项。
         整组全实心不算合规——当前页只有一页，其余都是「点了没反应」的实心图标。
         三套老皮肤是前一种（当前页靠底色与指示器），只有 M3 的导航轨是后一种。 */
      const kinds = new Set(rec.map(r => r.style));
      if (kinds.size === 1 && kinds.has("outlined")) continue;
      for (const r of rec) {
        const wantFilled = r.on;
        if ((r.style === "filled") !== wantFilled && !seen.has(r.el)) {
          seen.add(r.el);
          out.iconFamily.push({
            group: g.name,
            cls: sig(r.el), v: r.el.dataset.v || null,
            kind: "图标风格", got: r.style + (r.on ? "（当前项）" : ""), want: wantFilled ? "filled" : "outlined",
          });
        }
      }
    }
  }

  /* R18 —— 轨道节奏单源：同一组里同类项的声明间距必须同值。
     实测相邻项的矩形差会被 sub-pixel 取整吃掉 1px（41 与 42 交替出现），拿差去判
     等距必然要么假红要么假绿；这里读的是声明的 margin-bottom / row-gap，一个组里
     只许有一个值。分组标题（.nav-sec）同皮肤同高：标题高度就是组间呼吸，两段标题
     差 1px，读者看到的是「第二段被压了一点」。 */
  {
    const groups = [
      { name: "rail", sel: "#nav .nav-item" },
      { name: "foot", sel: ".side-foot .foot-btn" },
      { name: "navsec", sel: "#nav .nav-sec", prop: "height" },
    ];
    for (const g of groups) {
      const els = [...document.querySelectorAll(g.sel)].filter(vis);
      if (els.length < 2) continue;
      const vals = els.map(e => {
        const cs = getComputedStyle(e);
        return g.prop === "height" ? String(Math.round(e.getBoundingClientRect().height)) : (cs.marginBottom || "0px");
      });
      const uniq = [...new Set(vals)];
      if (uniq.length > 1) {
        const count = {};
        vals.forEach(v => { count[v] = (count[v] || 0) + 1; });
        out.rhythm.push({
          group: "rhythm:" + g.name, cls: g.sel, v: null, kind: "节奏一致",
          got: Object.entries(count).map(([k, n]) => `${n} 项 ${k}`).join("、"),
          want: "同组同值（" + (g.prop === "height" ? "高度" : "间距") + "）",
        });
      }
    }
  }

  /* R9 —— 选中态指示器必须落在它标记的那个图标上。
     M3 的导航轨用一块 56×32 的药丸垫在图标后面表示当前位置。这块药丸是 ::after，
     不在任何盒子里、不参与布局，所以 R1（装不装得下）、R2（并排等高）、R8（同组同形态）
     全都看不见它——v3.4.7 及以前工具带的「修订」「备份」两项把图标往下推了 10px
     （padding-top:14 给 border-top 让位），药丸却仍然钉在 top:4，选中这两项时
     高亮框比图标高 10–11px、下沿切在图标腰上。交付截图里一眼就看得见，判据一条都没红。
     量法：读伪元素自己的 left/top/width/height（transform 里的平移要算进去），
     比它与图标盒的中心；再要求药丸整块落在项盒内、且不压住标签。 */
  /* 对象族（v3.5.5 补齐）：轨道的当前项、底部动作排的当前项，**以及窄屏底栏的选中项**。
     前一版只取 #nav 与 .side-foot，390 的 .mnav-item.on 不在族里——底栏把 --acc-soft
     刷在整项上（垫子从图标盖到标签），R9 一条都没看见。 */
  const indR = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--st-ind-r")) || 0;
  for (const it of document.querySelectorAll("#nav .nav-item.on, .side-foot button.on, .side-foot a.on, #navMobile .mnav-item.on")) {
    if (!vis(it)) continue;
    const pill = (() => {
      for (const pe of ["::after", "::before"]) {
        const st = getComputedStyle(it, pe);
        if (st.content === "none" || st.display === "none") continue;
        const w = parseFloat(st.width), h = parseFloat(st.height);
        if (!isFinite(w) || !isFinite(h) || w < 4 || h < 4) continue;
        let tx = 0, ty = 0;
        if (st.transform && st.transform !== "none") {
          try { const m = new DOMMatrixReadOnly(st.transform); tx = m.m41; ty = m.m42; } catch (e) {}
        }
        const q = it.getBoundingClientRect();
        const l = q.left + parseFloat(st.left || 0) + tx, t = q.top + parseFloat(st.top || 0) + ty;
        return { pe, l, t, w, h, cx: l + w / 2, cy: t + h / 2, bottom: t + h };
      }
      return null;
    })();
    const tag = { group: "indicator", cls: sig(it), v: it.dataset.v || null };
    if (!pill) {
      /* 这套皮肤在轨道上用了图标垫（--st-ind-r > 0），当前项就必须一律用垫表达。
         390 的底栏原先走整项底色：垫子从图标一直盖到「入站」两个字，同一套皮肤里
         两套「被选中」的写法。整项着色在别的皮肤里是对的（它们没有垫），所以只在
         声明了垫的皮肤里判，避免把 base/hig/ant 的整行选中判成缺陷。

         只判「带文字的项」。底部动作排那三枚是无标签的图标钮，它们自己就是 40×40 的
         圆底——底色本身就是指示器，没有「盖到标签」这回事（全矩阵第一次跑就报了 4 处
         `.foot-btn#settings`，全是灯蛾：判据比缺陷宽）。 */
      const hasLabel = [...it.querySelectorAll("span")].some(sp => vis(sp) && sp.textContent.trim());
      const bg = getComputedStyle(it).backgroundColor;
      const lit = bg && bg !== "transparent" && !/,\s*0\)$/.test(bg);
      if (indR > 0 && lit && hasLabel) {
        out.indicator.push({ ...tag, kind: "载体", got: "整项底色 " + bg, want: "图标垫（这套皮肤 --st-ind-r=" + indR + "px）" });
      }
      continue;
    }
    const svg = it.querySelector("svg");
    if (!svg || !vis(svg)) continue;
    const s = svg.getBoundingClientRect(), q = it.getBoundingClientRect();
    const dx = pill.cx - (s.left + s.right) / 2, dy = pill.cy - (s.top + s.bottom) / 2;
    const label = [...it.querySelectorAll("span")].find(sp => vis(sp) && sp.textContent.trim());
    if (Math.abs(dx) > TOL || Math.abs(dy) > TOL) {
      out.indicator.push({ ...tag, kind: "同轴", got: "偏 x" + Math.round(dx) + "/y" + Math.round(dy) + "px", want: "与图标同心" });
    } else if (pill.t < q.top - TOL || pill.bottom > q.bottom + TOL) {
      out.indicator.push({ ...tag, kind: "越界", got: "顶 " + Math.round(pill.t - q.top) + " / 底 " + Math.round(pill.bottom - q.bottom) + "px（相对项盒）", want: "整块在项盒内" });
    } else if (label && pill.bottom > label.getBoundingClientRect().top + TOL) {
      out.indicator.push({ ...tag, kind: "压标签", got: Math.round(pill.bottom - label.getBoundingClientRect().top) + "px", want: "不压标签上沿" });
    }
  }

  /* R10 —— 浮层与它的入口，四条一起判。浮层是全站唯一「触发器与内容分离」的控件族，
     R1 只问盒子里装不装得下、R9 只问选中指示器落没落在图标上，没有一条问「点了它之后
     它自己变了没有」「弹出来的东西压没压住它所在的那一栏」。v3.4.8 及以前 #themeBtn
     展开后自身没有任何视觉，而底栏「偏好」那枚因为 CURRENT=settings 还亮着——用户点完
     主题看到高亮停在齿轮上，以为没点中；M3 的浮层又从 40px 圆钮右边 6px 弹出，
     整块压住 80px 的轨道右缘 14px。四条都量不到。

     R10a 出视口：浮层矩形必须落在视口内（留 4px 呼吸），滚动容器不算越界。
     R10b 压住所在栏：桌面（>960）浮层的矩形不得与触发器的导航容器相交——
          手机档浮层是居中层，本来就该盖住底栏，豁免。
     R10c 展开态可辨识：aria-expanded=true 时，触发器的底色 / 字色 / 图标笔画语法
          必须与同组常态兄弟至少有一项不同，否则「点完看不出来点中了什么」。
     R10d 同组只留一块强调底：展开时同一排里有底色的按钮不得超过 1 块，
          否则「当前页」和「已展开」两块底并存，读不出焦点在哪。
     R11 —— 浮层入口不许带原生 title：原生 tooltip 不受控，锚点就在浮层旁边，
     必然压在浮层内容上（v3.4.8 的「主题外观」黑框正压在圆角段控上）。 */
  const POP_TOL = 1;
  const isFloat = el => {
    const p = getComputedStyle(el).position;
    return p === "fixed" || p === "absolute";
  };
  const hasFill = el => {
    const c = getComputedStyle(el).backgroundColor;
    return !!c && c !== "transparent" && !/,\s*0\)$/.test(c);
  };
  const nameOf = el => (el.getAttribute("aria-label") || el.textContent || el.id || "?").trim().slice(0, 8);
  /* R11b —— 同一条轨道里，凡 title 与 aria-label / 可见文本逐字相同的入口：纯复读，
     唯一效果是一块黑框压在旁边（v3.4.9 只清了 #themeBtn，偏好与退出还留着原生的）。
     信息型的 title（文本比可见字更长，补的是「为什么」）不算。 */
  for (const rail of document.querySelectorAll(".side, nav, .cmdbar, footer")) {
    for (const el of rail.querySelectorAll("button, a[href], [role='button']")) {
      if (!vis(el) || !el.hasAttribute("title")) continue;
      const t = (el.getAttribute("title") || "").trim();
      const a = (el.getAttribute("aria-label") || "").trim();
      const x = (el.textContent || "").trim();
      if (t && (t === a || t === x)) {
        out.tip.push({ group: "rail", kind: "重复原生提示", cls: sig(el), v: el.id || t,
          got: 'title="' + t + '"', want: "删掉，aria-label 已经说了同一句" });
      }
    }
  }
  for (const trig of document.querySelectorAll("[aria-controls]")) {
    if (!vis(trig)) continue;
    const popID = trig.getAttribute("aria-controls");
    const pop = document.getElementById(popID);
    if (!pop) continue;
    /* R11 静态即可判，不用打开浮层。 */
    if (trig.hasAttribute("title")) {
      out.tip.push({ group: "pop", kind: "原生提示", cls: sig(trig), v: trig.id || popID,
        got: 'title="' + trig.getAttribute("title") + '"', want: "只用 aria-label" });
    }
    const wasOpen = trig.getAttribute("aria-expanded") === "true" || pop.classList.contains("show");
    if (!wasOpen) { trig.click(); await new Promise(r => setTimeout(r, 180)); }
    /* 折叠块（aria-controls 指向的普通 div）不是浮层：position 还在文档流里就跳过。 */
    if (!vis(pop) || !isFloat(pop)) { if (!wasOpen) trig.click(); continue; }
    const r = pop.getBoundingClientRect();
    const tag = { group: "pop", cls: sig(trig), v: trig.id || popID };

    /* a) 出视口 */
    const vw = window.innerWidth, vh = window.innerHeight;
    if (r.width && r.height) {
      /* 贴底抽屉（v3.7.1）的形态语言就是「贴边」：底边贴屏、左右铺满。4px 呼吸是给
         悬空浮层防「贴着边被裁一刀」的，对抽屉不成立——照旧判会把贴底当成越界。
         抽屉只判「不越界」，其余浮层仍要求整块在视口内留呼吸。 */
      const sheet = Math.abs(vh - r.bottom) <= POP_TOL && r.left <= 1 && r.right >= vw - 1;
      const pad = sheet ? 0 : 4;
      if (r.left < pad - POP_TOL || r.top < pad - POP_TOL || r.right > vw - pad + POP_TOL || r.bottom > vh - pad + POP_TOL) {
        out.pop.push({ ...tag, kind: "出视口", got: "x" + Math.round(r.left) + "–" + Math.round(r.right) + " / y" + Math.round(r.top) + "–" + Math.round(r.bottom) + "（视口 " + vw + "×" + vh + "）", want: "整块在视口内" });
      }
    }

    /* b) 压住触发器所在的导航栏（只桌面） */
    if (vw > 960) {
      const host = trig.closest("aside, nav, .side");
      if (host) {
        const h = host.getBoundingClientRect();
        const ox = Math.min(r.right, h.right) - Math.max(r.left, h.left);
        const oy = Math.min(r.bottom, h.bottom) - Math.max(r.top, h.top);
        if (ox > POP_TOL && oy > POP_TOL) {
          out.pop.push({ ...tag, kind: "压导航栏", got: "重叠 " + Math.round(ox) + "px", want: "与 " + Math.round(h.width) + "px 栏不相交" });
        }
      }
    }

    /* c) 展开态可辨识：与同一排里的常态兄弟逐项比。
       对象取「整排」而不是 parentElement：主题钮被 .foot-theme 包了一层，
       按父级取兄弟会取到零个（这一层包装是给弹窗做定位锚点的，不是控件分组）。 */
    const row = trig.closest(".side-tools, .side-foot, nav, header, .cmdbar") || trig.parentElement;
    const sibs = row ? [...row.querySelectorAll("button, a")]
      .filter(x => x !== trig && vis(x) && !pop.contains(x) && x !== pop) : [];
    if (sibs.length) {
      const myBg = getComputedStyle(trig).backgroundColor, myCol = getComputedStyle(trig).color, myStyle = styleOf(trig);
      const same = sibs.every(x => getComputedStyle(x).backgroundColor === myBg &&
        getComputedStyle(x).color === myCol && styleOf(x) === myStyle);
      if (same) {
        out.pop.push({ ...tag, kind: "展开态", got: "与同组常态完全一致", want: "底色/字色/字形至少一项不同" });
      }
    }

    /* d) 同组只留一块强调底：浮层内部的按钮先剔掉。
       底色是带过渡的（展开态由 --acc-soft 进场、当前页降级到 transparent），
       打开后立刻量会读到过渡中间值，把已经降级的当前页判成「还有底」——
       base/dark 偶发过一次两块。判红前静置 260ms 复量，取稳定值。 */
    const grp = row;
    if (grp) {
      const litOf = () => [...grp.querySelectorAll("button, a")]
        .filter(x => vis(x) && !pop.contains(x) && x !== pop && hasFill(x));
      let lit = litOf();
      if (lit.length > 1) {
        await new Promise(r => setTimeout(r, 260));
        lit = litOf();
      }
      if (lit.length > 1) {
        out.pop.push({ ...tag, kind: "强调底", got: lit.map(nameOf).join(" + ") + "（" + lit.length + " 块）", want: "展开时同组 1 块" });
      }
    }
    /* e) 展开态那块底必须是强调底，不能是中性灰。
       「点完，鼠标就停在钮上」才是常态：M3 的 .foot-btn:hover 带 html[data-skin] 前缀，
       特异性与展开态那条持平又排在后面，于是把 --acc-soft 盖成 8% 中性灰。底色还在、
       色相没了，d) 只数「有几块底」、c) 只判「与常态不同」，两条都照样绿。 */
    const probeBg = v => {
      const d = document.createElement("div");
      d.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;background:" + v;
      document.body.appendChild(d);
      const c = getComputedStyle(d).backgroundColor; d.remove(); return c;
    };
    const accSoft = probeBg("var(--acc-soft)");
    const numv = x => (String(x).match(/[\d.]+/g) || []).map(Number);
    const a0 = numv(accSoft), e0 = numv(getComputedStyle(trig).backgroundColor);
    if (a0.length >= 3 && e0.length >= 3 && !(a0[3] === 0)) {
      const near = a0.slice(0, 3).every((v, i) => Math.abs(v - e0[i]) <= 9);
      if (!near) {
        out.pop.push({ ...tag, kind: "展开底色", got: getComputedStyle(trig).backgroundColor,
          want: "= --acc-soft " + accSoft + "（中性灰读不出「展开了主题」）" });
      }
    }
    /* R12 —— 色彩方案卡的色点：同网格数量一致，且两两可辨。
       这排点是「这套配色」的缩略：越省越好读，但省到两枚同色就变成「画错了」。
       v3.5.0 的实测：蔚蓝深色 ok 与 chart-down 同为 #2fca7f、森野浅色 acc2 与
       chart-down 同为 #65a30d、森野深色 acc 与 ok 同为 #34d399 且 acc2 与
       chart-down 同为 #a3e635 —— 那三张卡的 5 枚点实际只有 2–3 种颜色。
       口径取 sRGB 欧氏距离 ≥ 24：11px 圆点上再近就只剩「两团一样的色」。 */
    const dotRows = [...pop.querySelectorAll(".dots")]
      .map(d => [...d.querySelectorAll("i")].filter(vis)).filter(a => a.length >= 2);
    if (dotRows.length >= 2) {
      const counts = [...new Set(dotRows.map(a => a.length))];
      if (counts.length > 1) {
        out.dot.push({ ...tag, kind: "色点数", got: dotRows.map(a => a.length).join("/"), want: "同一网格每卡同数" });
      }
      const chan = x => (String(x).match(/[\d.]+/g) || []).slice(0, 3).map(Number);
      for (const dots of dotRows) {
        const cols = dots.map(d => chan(getComputedStyle(d).backgroundColor));
        let worst = null;
        for (let i = 0; i < cols.length; i++) {
          for (let j = i + 1; j < cols.length; j++) {
            const [A, B] = [cols[i], cols[j]];
            if (A.length < 3 || B.length < 3) continue;
            const dist = Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
            if (dist < 24 && (!worst || dist < worst.dist)) {
              worst = { dist: Math.round(dist), i: i + 1, j: j + 1, pair: (dots[i].title || "") + " / " + (dots[j].title || "") };
            }
          }
        }
        if (worst) {
          out.dot.push({ ...tag, kind: "色点撞色", got: "第 " + worst.i + "/" + worst.j + " 枚 Δ=" + worst.dist + "（" + worst.pair + "）", want: "两两 sRGB 距离 ≥ 24" });
        }
      }
    }
    /* R13 —— 同一张浮层里的分段控件等高。
       同一张卡里四个段控是「同一个东西的四次出现」：亮暗 / 皮肤 / 密度 / 圆角。
       base 皮肤只给 padding 不给高度，11.5px 那排比 12.5px 的亮暗段矮 3.6px，
       一列看下去像阶梯；另三套皮肤各自写了 height，反而都对。 */
    /* 只比「一行装得下」的段：390 档把皮肤的四个选项折成 2×2（4 列挤不进 350px），
       折行的段天生比单行段高一行文字，那不是等高问题，是窄屏的既定布局。 */
    const rowSpan = x => new Set([...x.querySelectorAll("button")].filter(vis)
      .map(b => Math.round(b.getBoundingClientRect().top))).size;
    const segBoxes = [...pop.querySelectorAll(".mode-seg")].filter(vis).filter(x => rowSpan(x) <= 1);
    if (segBoxes.length > 1) {
      const hs = segBoxes.map(x => +x.getBoundingClientRect().height.toFixed(1));
      if (Math.max(...hs) - Math.min(...hs) > 1) {
        out.segH.push({ ...tag, kind: "段控等高", got: hs.join("/"), want: "同一浮层内等高（±1）" });
      }
    }
    /* R14 —— 选中要看得到，且同一张浮层只讲一种语言。
       两件事分两步判：
       (a) 卡片选中与未选中之间，底色 / 边框 / 投影三样全都没差 → 用户点完看不出选了哪张；
       (b) 段控的选中是强调色打底（填充），卡片却只画细边框 → 同一浮层两套「选中」说法。
       底色要穿过 color-mix() 的 color(srgb …) 形式，透明算没有填充。 */
    const rgb255 = s => {
      const t = String(s || "");
      if (!t || /^transparent$/.test(t)) return null;
      const n = t.match(/-?[\d.]+/g);
      if (!n || n.length < 3) return null;
      if (/rgba?\(/.test(t) && n.length >= 4 && Number(n[3]) === 0) return null;
      let v = n.slice(0, 3).map(Number);
      if (v.every(x => x <= 1) && !/rgba?\(/.test(t)) v = v.map(x => x * 255);
      return v;
    };
    const dist = (a, b) => (a && b) ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : 0;
    const cards = [...pop.querySelectorAll(".scheme")].filter(vis);
    const onCard = cards.find(c => c.classList.contains("on"));
    const offCard = cards.find(c => !c.classList.contains("on"));
    if (onCard && offCard) {
      const co = getComputedStyle(onCard), cf = getComputedStyle(offCard);
      const bgD = dist(rgb255(co.backgroundColor), rgb255(cf.backgroundColor));
      const bcD = dist(rgb255(co.borderTopColor), rgb255(cf.borderTopColor));
      const shD = (co.boxShadow !== cf.boxShadow) ? 1 : 0;
      if (bgD < 6 && bcD < 20 && !shD) {
        out.rad.push({ ...tag, kind: "卡片选中可辨", got: `底 ${bgD.toFixed(0)} 框 ${bcD.toFixed(0)} 投 同`, want: "底色差 ≥6 / 边框差 ≥20 / 投影不同，至少一样" });
      }
      const segOn = [...pop.querySelectorAll(".mode-seg button.on")].filter(vis)[0];
      const segOff = [...pop.querySelectorAll(".mode-seg button:not(.on)")].filter(vis)[0];
      if (segOn && segOff) {
        const so = getComputedStyle(segOn), sf = getComputedStyle(segOff);
        const segD = dist(rgb255(so.backgroundColor), rgb255(sf.backgroundColor));
        const segFill = rgb255(so.backgroundColor) !== null && segD >= 10;
        if (segFill && bgD < 6) {
          out.rad.push({ ...tag, kind: "选中语言同族", got: `段控填 ${segD.toFixed(0)} / 卡片填 ${bgD.toFixed(0)}`, want: "段控用填充时卡片也用填充" });
        }
      }
    }
    /* R15 —— 圆角档位要真的作用到卡片上。
       临时把 data-radius 切到另一档再量同一张卡：一模一样即红，说明这块内容是死值。
       量完立刻恢复，不影响后面的判据。 */
    if (cards.length) {
      const root = document.documentElement;
      const before = cards.map(c => getComputedStyle(c).borderTopLeftRadius);
      const prevRad = root.getAttribute("data-radius");
      root.setAttribute("data-radius", prevRad === "sharp" ? "soft" : "sharp");
      const after = cards.map(c => getComputedStyle(c).borderTopLeftRadius);
      if (prevRad === null) root.removeAttribute("data-radius"); else root.setAttribute("data-radius", prevRad);
      if (before.every((v, i) => v === after[i])) {
        out.rad.push({ ...tag, kind: "圆角跟轴", got: `${before[0]} 两档一样`, want: "切圆角档位后卡片圆角必须变" });
      }
    }
    /* R16 —— 配色卡要铺满整行。
       4 列网格里放 7 张，最后一行只剩 3 张、右边空一格，读起来像「第 8 套没加载
       出来」。判法：按 offsetTop 分行，最后一行的张数必须与首行相等——网格不满行
       本身就是缺陷，跟「有几套配色」无关，加套数时要连着列数一起想。 */
    if (cards.length >= 2) {
      const rowTop = c => Math.round(c.getBoundingClientRect().top);
      const tops = [...new Set(cards.map(rowTop))].sort((a, b) => a - b);
      const countAt = t => cards.filter(c => rowTop(c) === t).length;
      const last = countAt(tops[tops.length - 1]);
      if (tops.length > 1 && last < countAt(tops[0])) {
        out.rad.push({ ...tag, kind: "方案卡铺满", got: `${cards.length} 张 ${tops.length} 行，末行 ${last} 张`, want: "末行张数 = 首行张数（网格不留空位）" });
      }
    }
    if (!wasOpen) { trig.click(); await new Promise(r => setTimeout(r, 60)); }
  }

  /* R19 —— 页面内的段导航必须是一块「面」，不是一列裸文字。
     设置页左侧那条段导航（#set_sect_seg）以前没有容器：四个文字按钮直接铺在页面底上，
     选中项只有一块裸的强调圆角。四套皮肤读下来都像「另开了一张表」，与主壳的语言接不上
     ——R1 只管装不装得下、R2 只管同高、R8 只管组内形态，没有一条问「它自己有没有面」。
     判三件，分开报，改的时候知道是哪个没做：
       (a) 面：容器有可见填充，或者有 ≥1px 的可见描边。两样都没有＝裸文字列。
       (b) 项高：同组各项等高（±1），且不低到 28px 以下——13px 文字加点击热区装不进去。
       (c) 选中态：选中项与未选中项在底色 / 字重 / 字色上至少差一项。
     底色要穿过 color-mix() 的 color(srgb … / a) 形式，透明算没有填充。 */
  {
    const SN = document.querySelector("#set_sect_seg");
    if (SN && vis(SN)) {
      const cs = getComputedStyle(SN);
      const alphaOf = v => {
        const t = String(v || "");
        if (!t || /^transparent$/.test(t)) return 0;
        const n = t.match(/-?[\d.]+/g);
        if (!n) return 0;
        const slashed = /\/\s*([\d.]+)\s*\)/.test(t);
        if (slashed) return Number(t.match(/\/\s*([\d.]+)\s*\)/)[1]);
        if (/rgba?\(/.test(t) && n.length >= 4) return Number(n[3]);
        return 1;
      };
      const fillA = alphaOf(cs.backgroundColor);
      const bw = parseFloat(cs.borderTopWidth) || 0;
      const lineA = alphaOf(cs.borderTopColor);
      const hasFace = fillA >= 0.5 || (bw >= 1 && lineA >= 0.05);
      /* v3.5.7 起四套皮肤都要面，不再有皮肤开关。v3.5.6 曾按「稿 789 把左栏定成裸列」
         只对 M3 判 —— 等于把稿的一处错决定锁进判据，还让另外三套继续裸列；用户当场
         指出「设置项左侧导航本来就应该有容器」。稿与 layout-check 已同步反转。 */
      const radC = parseFloat(cs.borderTopLeftRadius) || 0;
      const padL = parseFloat(cs.paddingLeft) || 0;
      if (!hasFace) {
        out.sect.push({ group: "sect", cls: "#set_sect_seg", kind: "面",
          got: "底 " + cs.backgroundColor + " / 边 " + bw + "px " + cs.borderTopColor,
          want: "容器要有可见填充（alpha ≥ .5），或 ≥1px 可见描边" });
      }
      if (radC <= 0) {
        out.sect.push({ group: "sect", cls: "#set_sect_seg", kind: "圆角",
          got: radC + "px", want: "> 0（跟各自皮肤的形状轴）" });
      }
      if (padL <= 0) {
        out.sect.push({ group: "sect", cls: "#set_sect_seg", kind: "内距",
          got: padL + "px", want: "> 0（项不能贴着容器边）" });
      }
      /* v3.5.8 追加三条：容器有面只是下限。用户对「加了容器还是格格不入」给的判据是
         「和其它页一致」+「导航常驻」，落成两条可判的读数：
         (d) 卡头：右列每张卡都有卡头，左栏没有就只是一个贴边的盒子。窄屏横排芯片组不判
             （那时它本来就不是一块侧栏）。
         (e) 卡头与项文字同左缘（±1）：两者各写一个左内距，M3 把项改 16 时卡头还是 12，
             卡头比四项左 4px——用户看不出 4px，但看得出「卡头不跟项对齐」。
         (f) 容器内距 = 内容卡内距（±1）：左栏与右卡同列，内距不同就一边字靠边。 */
      const rowDir = cs.flexDirection === "row";
      if (!rowDir) {
        const hd = getComputedStyle(SN, "::before");
        const hdOn = hd.display !== "none" && hd.content && hd.content !== "none" && hd.content !== "normal";
        if (!hdOn) {
          out.sect.push({ group: "sect", cls: "#set_sect_seg::before", kind: "卡头",
            got: "无（content=" + hd.content + " display=" + hd.display + "）",
            want: "有卡头：右列卡都有卡头，左栏也得有" });
        } else {
          const hdPad = parseFloat(hd.paddingLeft) || 0;
          const nv0 = SN.querySelector(".nv");
          const nvPadL = nv0 ? (parseFloat(getComputedStyle(nv0).paddingLeft) || 0) : 0;
          const nvBw = nv0 ? (parseFloat(getComputedStyle(nv0).borderLeftWidth) || 0) : 0;
          if (Math.abs(hdPad - (nvPadL + nvBw)) > 1) {
            out.sect.push({ group: "sect", cls: "#set_sect_seg::before", kind: "卡头对齐",
              got: "卡头左距 " + hdPad + " / 项左距 " + (nvPadL + nvBw),
              want: "卡头文字与项文字同左缘（±1）" });
          }
        }
        const card = SN.closest(".set-wrap") && SN.closest(".set-wrap").querySelector(".set-body .card");
        if (card && vis(card)) {
          const cPadL = parseFloat(getComputedStyle(card).paddingLeft) || 0;
          if (Math.abs(cPadL - padL) > 1) {
            out.sect.push({ group: "sect", cls: "#set_sect_seg", kind: "内距对卡",
              got: "左栏 " + padL + " / 卡 " + cPadL,
              want: "左栏内距 = 内容卡内距（±1）" });
          }
        }
      }
      const nvs = [...SN.querySelectorAll(".nv")].filter(vis);
      if (nvs.length >= 2) {
        const hs = nvs.map(n => n.getBoundingClientRect().height);
        const hMin = Math.min(...hs), hMax = Math.max(...hs);
        if (hMax - hMin > 1) {
          out.sect.push({ group: "sect", cls: "#set_sect_seg .nv", kind: "项高",
            got: hs.map(h => Math.round(h)).join("/"), want: "同组各项等高（±1）" });
        }
        if (hMin < 28) {
          out.sect.push({ group: "sect", cls: "#set_sect_seg .nv", kind: "项高下限",
            got: Math.round(hMin) + "px", want: "≥ 28px" });
        }
        const onN = nvs.find(n => n.classList.contains("on"));
        const offN = nvs.find(n => !n.classList.contains("on"));
        if (onN && offN) {
          const a = getComputedStyle(onN), b = getComputedStyle(offN);
          if (a.backgroundColor === b.backgroundColor && a.fontWeight === b.fontWeight && a.color === b.color) {
            out.sect.push({ group: "sect", cls: "#set_sect_seg .nv.on", kind: "选中态",
              got: "与未选中项底/字重/字色全同", want: "底色 / 字重 / 字色至少差一项" });
          }
        }
      }
    }
  }

  /* R20 —— 底栏是一条等分轨，不是「n 格 + 一个不一样的尾巴」。
     用户在 390 截图里指出「5 格 + 第 6 枚圆形主题钮不等分」：底栏左侧五个导航项各分到
     (W-64)/5，右侧主题入口锁死 64/62/68 宽——第六格的宽度与其它五格不同，读起来像
     尾巴上挂了一个圆。R2 只判同组同高、R8 只管盒形态，没有一条量「跨组的格宽是否等分」。
     判三条，分开报：
       (a) 每一格的宽与其它格的宽一致（±2，含 gap 分摊）；
       (b) 相邻格中心距一致（±2）；
       (c) 格数 = 导航项数 + 尾部格数（尾部有 1 枚可见控件时算 1 格）。
     只在底栏横排（窄屏）时判：桌面是竖列侧栏，不适用。 */
  {
    const NM = document.getElementById("navMobile");
    if (NM && vis(NM) && NM.getBoundingClientRect().width > 0) {
      const cells = [];
      for (const it of NM.children) {
        if (vis(it)) cells.push({ el: it, name: "nav:" + (it.dataset.v || it.textContent.trim().slice(0, 4)) });
      }
      const foot = NM.parentElement && NM.parentElement.querySelector(".side-foot");
      if (foot && vis(foot)) {
        const inner = [...foot.querySelectorAll("button")].filter(vis);
        cells.push({ el: foot, name: "foot:" + (inner[0] ? (inner[0].dataset.act || inner[0].getAttribute("aria-label") || "?").slice(0, 6) : "?") });
      }
      if (cells.length >= 3) {
        const rects = cells.map(c => c.el.getBoundingClientRect());
        const ws = rects.map(r => r.width);
        const wMin = Math.min(...ws), wMax = Math.max(...ws);
        if (wMax - wMin > 2) {
          out.rail.push({ group: "bar", cls: "#navMobile/.side-foot", kind: "格宽",
            got: cells.map((c, i) => c.name + " " + Math.round(ws[i])).join(" / "),
            want: "每一格等宽（±2）" });
        }
        const gaps = [];
        for (let i = 1; i < rects.length; i++) {
          gaps.push((rects[i].left + rects[i].width / 2) - (rects[i - 1].left + rects[i - 1].width / 2));
        }
        const gMin = Math.min(...gaps), gMax = Math.max(...gaps);
        if (gMax - gMin > 2) {
          out.rail.push({ group: "bar", cls: "#navMobile/.side-foot", kind: "中心距",
            got: gaps.map(g => Math.round(g)).join(" / "), want: "相邻格中心距一致（±2）" });
        }
      }
    }
  }

  /* R21 —— 窄屏的表不许横滚（v3.6.2）。
     390 只有 320 可用宽，六列 778 宽的表横滚到最右只剩「设备 / 时间尾巴 / 踢下线」，
     中间四列留在滚动条里，而同一页的「管理员账号」早就转成了「一条对象一张卡」——
     同一页同类对象两种读法，用户读到的不是两种布局，是两个产品。
     sticky 首列救不回这个尺度（它只保证不丢主语，不保证看得见内容）。
     口径：<=700 时对象表族（`.adm-tbl` / `.obj-tbl` / `.kv-tbl`）的 `.tbl-wrap` 不得
     scrollWidth 超出 clientWidth 1px 以上。族外不判：九列以上的宽表（活跃连接、分流回归、
     流量趋势）横滚是有意的——那几张表要同时看「域名、命中规则、去向」，卡片化只会把
     一条连接摊成五行，比滑一下难读得多；它们各自的窄屏列集另有专门口径。
     ≥701 不判：那里容器够宽，横滚 + 首列冻结是正确做法（1024 登录设备只余 20px）。 */
  if (innerWidth <= 700) {
    for (const w of document.querySelectorAll(".tbl-wrap")) {
      if (!vis(w)) continue;
      const t0 = w.querySelector("table");
      if (!t0 || !(t0.classList.contains("adm-tbl") || t0.classList.contains("obj-tbl")
        || t0.classList.contains("kv-tbl"))) continue;
      const over = w.scrollWidth - w.clientWidth;
      if (over <= 1) continue;
      const card = w.closest(".card");
      const tbl = w.querySelector("table");
      const nm = card && card.querySelector("h3") ? card.querySelector("h3").innerText.trim().split("\n")[0] : "?";
      out.narrow.push({ group: "wrap", cls: "table." + ((tbl && tbl.className) || "?") + " @ " + nm,
        kind: "窄屏横滚", got: "溢出 " + over + "px", want: "一条对象一张卡，不横滚" });
    }
  }

  /* R22 —— 订阅链接得能给别人用（v3.6.3）。
     订阅链接是要发出去的：发给别人、贴进 Clash、扫码。此前那一格只写 `/sub/xxxx…`，
     既没有主机名、也不是完整地址，看起来像内部标识而不像链接；用 127.0.0.1 打开面板时
     拼出来的地址只有本机能用，而界面一个字都不说——用户把链接发出去，对方拉不到。
     口径：用户行里那个订阅链接，显示的主机名只有本机能用（空 / localhost / 127.x /
     0.0.0.0 / ::1）时，同一格必须出现 `.sub-hint` 提示；主机名是对外地址时，反而不许有
     提示（配好了还劝你配，等于永远在报警）。读显示文本而不是 href：demo 页的 href 是
     占位，用户看的是文本。 */
  {
    /* 不能只按 data-vsect="user" 取：工具条与页脚也挂这个属性，querySelector 拿到的是
       第一个（工具条），里面没有一行用户，判据永远读不到对象。
       实测过一次：判据、注入都「成功」，R22 始终 0。 */
    const card = document.querySelector('#v-inbounds .list-card[data-vsect="user"]');
    const hintEl = document.getElementById("clSubHint");
    /* 判据不看可见性：用户段与概览只差一个 display，注入与判读都可能落在别的视图上。 */
    const cells = card ? [...card.querySelectorAll(".cl-sub")].filter(td => td.querySelector("a")) : [];
    if (cells.length) {
      const txt = (cells[0].querySelector("a").textContent || "").trim();
      const m = txt.match(/^(.+?)\/sub\//);
      const host = m ? m[1].replace(/:\d+$/, "").replace(/^\[|\]$/g, "") : "";
      const local = !host || /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|::1|::)$/i.test(host);
      const shown = !!hintEl && !hintEl.hidden;
      if (local && !shown) {
        out.subaddr.push({ group: "sub", cls: "#clSubHint", kind: "本机地址没提示",
          got: txt.slice(0, 32), want: "链接只有本机能用时，表上给一次提示与去设置的出口" });
      } else if (!local && shown) {
        out.subaddr.push({ group: "sub", cls: "#clSubHint", kind: "对外地址还报警",
          got: host, want: "主机名是对外地址时不出现提示" });
      }
    }
  }

  /* R23 —— 表头是一整条，不是「第一格白、其余灰」（v3.6.4）。
     首列为了横滚时钉住，底色写死了卡底色；表头底色由皮肤给（M3/Ant 是 tonal 灰），
     两条规则一叠，桌面档每张表的第一格都露出一块白：同一行表头两种底色，读起来像
     那一格没被选中。口径：同一 thead 里第一格与第二格的底色必须一致。
     只判 >=701：窄档三张表都转成「一条对象一张卡」，没有 sticky 首列，这条恒成立。 */
  if (innerWidth > 700) {
    for (const table of document.querySelectorAll("table")) {
      if (!vis(table)) continue;
      const tr = table.tHead && table.tHead.rows[0];
      if (!tr || tr.cells.length < 2) continue;
      const a = getComputedStyle(tr.cells[0]).backgroundColor;
      const b = getComputedStyle(tr.cells[1]).backgroundColor;
      if (a === b) continue;
      const card = table.closest(".card");
      const nm = card && card.querySelector("h3") ? card.querySelector("h3").innerText.trim().split("\n")[0] : "?";
      out.theadbg.push({ group: "thead", cls: nm + " / 首格 " + a,
        kind: "表头首格另色", got: a + " vs " + b, want: "同一行表头同色" });
    }
  }

  /* R24 —— 卡外脚注与卡内文字同一条左基准线（v3.6.4）。
     卡有 16/22 的内距 + 1px 边框，脚注挂在卡外、左对齐卡边，于是「共 N 条」比卡内
     文字左缩一整格内距——看着像从卡片里掉出来。口径：脚注首字的 x 等于它上面那张卡
     内容区的左缘（卡 x + 左内距 + 左边框），误差 1px。
     找不到同列卡时不判：概览那种脚注挂在卡内，不适用这条。 */
  /* R31 —— 表格首列有自己的左内距（v3.6.7）。首列曾被清成 0（为了让表头首列与卡标题
     同轴），序号、勾选框从此贴着表头灰带的左边线，一列「#」看着像被裁掉半格。
     口径：>=701 的重表档，首列单元格的左内距 >= 8。表与卡内容盒同轴由 R28 管，
     格子里的文字离那条线多远由这条管，两件事不互相抵销。 */
  if (innerWidth > 700) {
    for (const t of document.querySelectorAll(".card table")) {
      /* 只判当前视图里的表：隐藏视图里的表 computed display 仍是 table，
         不加这道过滤会把别的页一起算进来，读数指向看不见的地方。 */
      if (t.closest(".view") && !t.closest(".view.active")) continue;
      if (getComputedStyle(t).display !== "table") continue;
      if (t.querySelectorAll("thead th").length < 2) continue;
      const c = t.querySelector("thead th:first-child") || t.querySelector("tbody tr > td:first-child, tbody tr > th:first-child");
      if (!c) continue;
      const pl = parseFloat(getComputedStyle(c).paddingLeft) || 0;
      if (pl < 8) {
        out.cellpad.push({ group: "row", cls: "表首列 " + (c.textContent || "").trim().slice(0, 6),
          kind: "首列无内距", got: pl.toFixed(1) + "px", want: ">= 8px" });
      }
    }
  }

  /* R32 —— 表格左右格内留白对称（v3.7.0）。首列补了、末列没补（或反过来），表里
     的字就会一边贴边、一边有呼吸；base 历史上就出过「只补末列、首列 0」的半修。
     口径：>=701 的重表档，同一张表首格的左内距与末格的右内距之差 <= 2。卡内距、
     --cell-pl 各皮肤可以不同（base 卡内距为 0，首末列各 20 是补卡边留白），
     这条只判这一张表自己左右是否对称，不判数值。 */
  if (innerWidth > 700) {
    for (const t of document.querySelectorAll(".card table")) {
      if (t.closest(".view") && !t.closest(".view.active")) continue;
      if (getComputedStyle(t).display !== "table") continue;
      if (t.querySelectorAll("thead th").length < 2) continue;
      const row = t.querySelector("thead tr") || t.querySelector("tbody tr");
      const cells = row ? [...row.children].filter(c => c.tagName === "TH" || c.tagName === "TD") : [];
      if (cells.length < 2) continue;
      const pl = parseFloat(getComputedStyle(cells[0]).paddingLeft) || 0;
      const pr = parseFloat(getComputedStyle(cells[cells.length - 1]).paddingRight) || 0;
      if (Math.abs(pl - pr) > 2) {
        out.sympad.push({ group: "row", cls: "表首列 " + (cells[0].textContent || "").trim().slice(0, 6),
          kind: "左右留白不对称", got: "左 " + pl.toFixed(1) + " / 右 " + pr.toFixed(1), want: "差 <= 2" });
      }
    }
  }

  /* R33 —— 浮层面不透底（v3.7.0）。命令面板、主题浮层、更多抽屉都是盖在内容上的
     独立面，底子必须实。玻璃层给的是 .82 白 + 24px 模糊；某个皮肤只把模糊关掉、忘了
     把背景改回实底，页面正文就会直接透上来压在菜单项上（v3.7.0 机侧取证抓到「还没有
     修订记录」透过命令面板）。口径：>=701 档，这三处外壳的底色 alpha >= 0.98，
     或该元素自己还带着 blur（那就仍然是合法的毛玻璃）。 */
  if (innerWidth > 700) {
    const alphaOf = s => {
      if (!s || s === "transparent") return 0;
      let m = s.match(/rgba?\(([^)]+)\)/);
      if (m) {
        const p = m[1].split(/[\s,\/]+/).filter(Boolean);
        return p.length >= 4 ? parseFloat(p[3]) : 1;
      }
      m = s.match(/\/\s*([\d.]+%?)\s*\)/);
      if (m) return m[1].endsWith("%") ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
      return 1;
    };
    const shells = [["#cmdOverlay .cmd-panel", "命令面板"], ["#themePop", "主题浮层"],
      ["#moreSheet .more-panel", "更多抽屉"]];
    for (const [sel, nm] of shells) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cs = getComputedStyle(el);
      const a = alphaOf(cs.backgroundColor);
      const bf = (cs.backdropFilter || cs.getPropertyValue("-webkit-backdrop-filter") || "none").trim();
      if (a < 0.98 && bf === "none") {
        out.shellbg.push({ group: "pop", cls: nm, kind: "面透底",
          got: "alpha " + a.toFixed(2) + " 且无模糊", want: ">= 0.98 或自带模糊" });
      }
    }
  }

  /* R28–R30 —— 卡内块与表格同轴、卡头与表之间留白、卡内块与表同宽（v3.6.6）。
     这三条是同一件事的三面：卡内距从「卡 padding 承担」改成「落在子块与单元格上」之后，
     卡里每加一块都得自己知道该缩多少，漏一块就对不齐。 */
  {
    /* 这三条是纯几何判据：判的是布局盒对不对齐，与「在不在视口里」无关。
       通用的 vis() 带 checkVisibility，视口外的表会被判不可见而整卡漏判（入站表就在
       首屏之下），所以这里用只认 display/visibility/尺寸 的本地判断。 */
    const visBox = el => {
      if (!el) return false;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };
    const boxOf = el => {
      const b = el.getBoundingClientRect(), cs = getComputedStyle(el);
      return { l: b.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth || 0),
               r: b.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth || 0), b: b.bottom, t: b.top };
    };
    for (const card of document.querySelectorAll(".card.list-card, .card.ap-card")) {
      if (!visBox(card)) continue;
      const tbw = card.querySelector(":scope > .tbl-wrap");
      if (!tbw) continue;
      const cb = boxOf(card), tb = tbw.getBoundingClientRect();
      /* 表按 rect 判可见：切视图的淡入期 checkVisibility 会短暂为假，按它会把整张卡漏掉。 */
      if (tb.width < 2 || tb.height < 2) continue;
      if (Math.abs(tb.left - cb.l) > 2 || Math.abs(tb.right - cb.r) > 2) {
        out.cardaxis.push({ group: "card", cls: "表格与卡内容盒",
          kind: "不同轴", got: `表 ${tb.left.toFixed(1)}~${tb.right.toFixed(1)} / 盒 ${cb.l.toFixed(1)}~${cb.r.toFixed(1)}`,
          want: "左右同轴（容差 2）" });
      }
      /* 卡头与表之间要有留白：卡头的内距只管文字到自己边界，表从边界直接开始就是贴着。 */
      const head = card.querySelector(":scope > .ap-log-h, :scope > .list-head");
      if (head && head.nextElementSibling === tbw) {
        const gap = tb.top - head.getBoundingClientRect().bottom;
        if (gap < 8) {
          out.headgap.push({ group: "card", cls: "卡头与表", kind: "间距不足",
            got: gap.toFixed(1) + "px", want: ">= 8px" });
        }
      }
    }
    /* 卡内块（提示条 / 批量条）与表同左同宽。对象按「块」取，不按「卡」筛：
       同一视图里可能有多张 list-card（入站表 / 用户表），卡级筛选会挑错对象。 */
    for (const blk of document.querySelectorAll(".card.list-card > .drift, .card.list-card > .ib-batch, .card.ap-card > .drift, .card.ap-card > .ib-batch")) {
      if (!visBox(blk)) continue;
      /* 基准取卡的内容盒，不取表：表与内容盒同轴已由 R28 保证，块对齐同一条线就与表同宽，
         少一个「表在不在、量没量到」的变量（表在视口外时曾经把整条判据漏掉）。 */
      const cb2 = boxOf(blk.parentElement), bb = blk.getBoundingClientRect();
      if (Math.abs(bb.left - cb2.l) > 2 || Math.abs(bb.right - cb2.r) > 2) {
        out.cardblk.push({ group: "card", cls: "卡内块 " + (blk.className.split(" ")[0]),
          kind: "与表不同宽", got: `${bb.left.toFixed(1)}~${bb.right.toFixed(1)}（宽 ${bb.width.toFixed(1)}） vs 盒 ${cb2.l.toFixed(1)}~${cb2.r.toFixed(1)}`,
          want: "同左同宽（容差 2）" });
      }
    }
  }

  /* R27 —— 行首列与同一行其它格同色（v3.6.5）。
     表头修完还剩表体：行首列为了横滚钉住写死了卡底色，M3 的卡面是浅灰，于是每一行
     第一格浮出一块带圆角的白。口径：同一行里第一格与第二格底色必须一致。只判 >=701。 */
  if (innerWidth > 700) {
    /* 单元格本身多半是透明的，真正的底色来自祖先卡面；所以两边都取合成后的有效底色，
       否则「同色」永远比不成立（透明 vs 卡面）。 */
    const eff = el => {
      for (let n = el; n; n = n.parentElement) {
        const c = getComputedStyle(n).backgroundColor;
        if (c && c !== "rgba(0, 0, 0, 0)" && c !== "transparent") return c;
      }
      return "rgba(0, 0, 0, 0)";
    };
    for (const tr of document.querySelectorAll("table tbody tr")) {
      if (!vis(tr) || tr.cells.length < 2) continue;
      const a = eff(tr.cells[0]), b = eff(tr.cells[1]);
      if (a === b) continue;
      out.rowbg.push({ group: "row", cls: "第 1 格 " + a,
        kind: "行首格另色", got: a + " vs " + b, want: "同一行同色" });
    }
  }

  /* R24 的口径：脚注首字必须落在它上方那张卡的内容起点上。
     不用「量卡内第一个字的 x」——卡里第一个文本可能是隐藏工具栏、也可能要先走完
     一层空节点，量到的是哪一段全看渲染时机（第一版这样写，hig 上抓到一个远右的读
     数）。改用算式：卡左缘 + 左边框 + 卡内距 + 首列单元格内距，四个值都是确定量。
     列表卡的首列内距在单元格上（14），普通卡就在卡内距本身上；
     base 的普通卡把内距给在子块里（卡 padding 0），这一族在 base 上不判。 */
  for (const f of document.querySelectorAll(".list-foot, .ap-foot, .bk-foot")) {
    if (!vis(f)) continue;
    if (f.closest(".card")) continue;
    const card = f.previousElementSibling;
    const cardish = card && card.classList && (card.classList.contains("card") || card.classList.contains("ho-split"));
    if (!cardish) continue;
    const cc = getComputedStyle(card);
    const cardPad = parseFloat(cc.paddingLeft) || 0;
    const borderL = parseFloat(cc.borderLeftWidth) || 0;
    let want;
    if (f.classList.contains("list-foot")) {
      const th = card.querySelector("thead th");
      want = card.getBoundingClientRect().x + borderL + cardPad + (th ? (parseFloat(getComputedStyle(th).paddingLeft) || 0) : 0);
    } else {
      if (cardPad === 0) continue;
      want = card.getBoundingClientRect().x + borderL + cardPad;
    }
    const got = f.getBoundingClientRect().x + (parseFloat(getComputedStyle(f).paddingLeft) || 0);
    if (Math.abs(got - want) <= 1) continue;
    out.footalign.push({ group: "foot", cls: (f.id || f.className).toString().slice(0, 24),
      kind: "脚注与卡内文字不同轴", got: (Math.round(got * 10) / 10) + " / 卡内 " + (Math.round(want * 10) / 10),
      want: "脚注首字与卡内文字同一条基准线" });
  }

  /* R25 —— 脚注必须紧跟它统计的那张表（v3.6.4）。
     脚注是列表的一部分：「共 N 条」离表越远、中间再插一张卡，读者就不知道这个数在数谁。
     口径：视图级脚注的前一个兄弟必须是 `.card`；中间隔着别的卡、或前面不是卡，都算错。
     实测两处：流量的「共 1 个用户」排在趋势图卡之后，备份的「共 0 份」排在保留策略卡之后。 */
  for (const f of document.querySelectorAll(".list-foot, .ap-foot, .bk-foot")) {
    if (!vis(f)) continue;
    /* 挂在卡内的脚注不适用这条（它本来就是卡的内容）。 */
    if (f.closest(".card")) continue;
    const prev = f.previousElementSibling;
    /* 前项是卡、或「整块由卡组成」的分栏容器（主机状态页的 .ho-split 左右两张卡），
       都算紧邻——分栏容器不是「插在中间的别的块」。 */
    const cardish = prev && prev.classList && (prev.classList.contains("card") ||
      prev.classList.contains("ho-split") ||
      (prev.children.length > 0 && [...prev.children].every(c => c.classList && c.classList.contains("card"))));
    if (cardish) continue;
    out.footorder.push({ group: "foot", cls: (f.id || f.className).toString().slice(0, 24),
      kind: "脚注被别的块隔开", got: (prev && (prev.className || prev.tagName) || "无前项").toString().slice(0, 28),
      want: "脚注紧跟在它统计的那张列表卡后面" });
  }

  /* R26 —— M3 桌面档：右下 FAB 不许压住滚到底的最后一行（v3.6.4）。
     桌面档 M3 的「应用配置」是 fixed 的 56 高 FAB（右 24 / 底 24）。视图不留底部让位时，
     滚到底的最后一行（更新页的 sha256 输入框、按钮）正好在它下面，点不到也读不全。
     口径：这档视图的 padding-bottom ≥ FAB 高 + 24 底距 + 16 空隙。窄档没有这颗 FAB，不判。 */
  /* 概览不判：它是首屏双卡按视口高算的版式、整页不滚，浮钮压不到它；
     给它留 96 反而把双卡各挤掉 96、内容溢出（v3.6.4 预检就是这么红的）。 */
  if (document.documentElement.dataset.skin === "m3" && innerWidth > 960 &&
      document.querySelector(".view.active") && document.querySelector(".view.active").id !== "v-overview") {
    const fab = document.querySelector(".side-apply");
    const v = document.querySelector(".view.active");
    if (fab && v && getComputedStyle(fab).position === "fixed") {
      const need = fab.getBoundingClientRect().height + 24 + 16;
      const got = parseFloat(getComputedStyle(v).paddingBottom) || 0;
      if (got + 1 < need) {
        out.fabpad.push({ group: "fab", cls: ".view.active", kind: "FAB 压最后一行",
          got: "底部让位 " + Math.round(got) + "px", want: "≥ " + Math.round(need) + "px" });
      }
    }
  }

  /* R4 —— 空表不摆表头。判法机械：tbody 只有一行、这一行只有一个 td 且 colspan ≥ 2，
     就说明「没有数据行」。这时 thead 若还可见，它指向的是一片空白——用户读到的
     是「这里本该有东西但坏了」。口径来自 v3.3.8 的出站页活跃连接表，同族必须一致；
     「加载中…」这种瞬时行不算空态。 */
  for (const tbl of document.querySelectorAll("table")) {
    if (!vis(tbl)) continue;
    const body = tbl.tBodies[0];
    const head = tbl.tHead;
    if (!body || !head) continue;
    const rows = [...body.rows].filter(vis);
    if (rows.length !== 1) continue;
    const tds = [...rows[0].cells];
    if (tds.length !== 1) continue;
    if ((tds[0].colSpan || 1) < 2) continue;
    if (/加载中/.test(tds[0].textContent || "")) continue;
    if (!vis(head)) continue;                          /* 已经收掉了 */
    out.empty.push({ table: sig(tbl), text: (tds[0].textContent || "").trim().slice(0, 40) });
  }

  /* R1 —— 控件装得下自己的内容 */
  const CTL = "button, .btn, .side-apply, .nav-item, .mnav-item, summary";
  for (const el of document.querySelectorAll(CTL)) {
    if (!vis(el)) continue;
    const c = contentRect(el);
    if (c.empty) continue;
    const q = el.getBoundingClientRect();
    /* 被祖先裁切的控件（表格单元格里的动作条）不在这里判：overlay-reach 管裁切。 */
    const over = {
      t: q.top - c.t, b: c.b - q.bottom, l: q.left - c.l, r: c.r - q.right,
    };
    const worst = Math.max(over.t, over.b, over.l, over.r);
    if (worst > TOL) {
      out.fit.push({
        cls: sig(el), text: label(el),
        over: Object.fromEntries(Object.entries(over).map(([k, v]) => [k, Math.round(v * 10) / 10])),
        box: [Math.round(q.width), Math.round(q.height)],
      });
    }
  }

  /* R2 —— 并排组同高。slice 按网格列数切，不按整组比、也不按「顶边相同」分组：
     整组比会把 2×2 网格（主机页 .ho-kpi 在 390 是两行两列）判成上下不齐；
     而按顶边分组会漏掉真正的缺陷 —— 兄弟被顶到下一行后各占一行，每组只剩一项，
     判据静默跳过（v3.4.0 的 hig 出站页就是这样漏的：三卡竖堆却全绿）。
     所以列数从 grid-template-columns 读：n 列就把兄弟按 top 排序后每 n 个切一块，
     同一块必须顶边相同、高度差 ≤ 1。非 grid 容器 n = 1，跳过。 */
  for (const sel of groups) {
    for (const g of document.querySelectorAll(sel)) {
      if (!vis(g)) continue;
      const cs = getComputedStyle(g);
      if (cs.display !== "grid" && cs.display !== "inline-grid") continue;
      const cols = (cs.gridTemplateColumns || "").split(/\s+/).filter(Boolean).length;
      if (cols < 2) continue;                        /* 窄档单列：本来就是堆叠 */
      const kids = [...g.children].filter(vis);
      if (kids.length < 2) continue;
      const items = kids.map(k => { const r = k.getBoundingClientRect(); return { k, top: Math.round(r.top), h: Math.round(r.height) }; })
        .sort((a, b) => a.top - b.top || a.k.getBoundingClientRect().left - b.k.getBoundingClientRect().left);
      for (let i = 0; i < items.length; i += cols) {
        const row = items.slice(i, i + cols);
        if (row.length < 2) continue;
        const tops = row.map(x => x.top), hs = row.map(x => x.h);
        const topSpan = Math.max(...tops) - Math.min(...tops);
        const hSpan = Math.max(...hs) - Math.min(...hs);
        if (topSpan > TOL || hSpan > TOL) {
          out.peer.push({ group: sel, top: tops[0], tops, heights: hs, cols, topSpan, span: hSpan });
        }
      }
    }
  }
  return out;
};

/* 三个判据都要真后端（登录、皮肤、弹窗都在 JS 里），所以脚本自己起一台：
   AUDIT_BASE 给定时用它（本地对着验收实例跑），否则临时端口 + 临时数据目录。
   首次启动是 admin/admin + must_change，得先改密成 PASS，登录表单才走得通。 */
let BASE = process.env.AUDIT_BASE || "";
let server = null, dataDir = "", builtBin = "";

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}
async function waitReady(url, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(url); if (r.ok) return; } catch (_) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error("后端 " + ms + "ms 内没起来");
}
async function setupServer() {
  if (BASE) return;
  let bin = process.env.E2E_TP_BIN || "";
  if (!bin) {
    const localGo = path.join(os.homedir(), "sdk", "go", "bin", "go");
    const go = process.env.E2E_GO || (fs.existsSync(localGo) ? localGo : "go");
    builtBin = path.join(__dirname, "tp-controls-fit");
    execFileSync(go, ["build", "-trimpath", "-o", builtBin, "./cmd/server"], { cwd: ROOT, stdio: "inherit" });
    bin = builtBin;
  }
  const port = await freePort();
  BASE = "http://127.0.0.1:" + port + "/";
  dataDir = fs.mkdtempSync(path.join(__dirname, "cf-data-"));
  server = spawn(bin, ["serve", "-addr", "127.0.0.1:" + port, "-data", dataDir], { cwd: ROOT, stdio: "ignore" });
  await waitReady(BASE);
  const hdr = { "Content-Type": "application/json" };
  let r = await fetch(BASE + "api/login", { method: "POST", headers: hdr, body: JSON.stringify({ user: "admin", pass: "admin" }) });
  let j = await r.json().catch(() => ({}));
  if (j.must_change && j.token) {
    await fetch(BASE + "api/me/password", {
      method: "PUT", headers: Object.assign({ Authorization: "Bearer " + j.token }, hdr),
      body: JSON.stringify({ old: "admin", new: PASS }),
    });
  }
}
function cleanupServer() {
  /* SIGTERM 交给 Go 服务做优雅退出，可能几秒才断；脚本这边不等待它，
     子进程句柄又会把 node 的事件循环撑住——gate 跑完了却不退，preflight
     就被吊在这一步（v3.4.9 预检实际卡了 25 分钟没结论）。这里直接 SIGKILL
     并 unref，让退出不再依赖子进程。 */
  if (server) {
    try { server.kill("SIGKILL"); } catch (_) {}
    try { server.unref(); } catch (_) {}
    server = null;
  }
  if (dataDir) { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (_) {} }
  if (builtBin) { try { fs.rmSync(builtBin, { force: true }); } catch (_) {} }
}

(async () => {
  const pairs = process.argv.slice(2).map(a => a.replace(/^--/, "").split("="));
  const arg = Object.fromEntries(pairs);
  const SELFTEST = pairs.some(p => p[0] === "self-test");
  const skins = arg.skin ? [arg.skin] : SKINS;
  const modes = arg.mode ? [arg.mode] : MODES;
  const vps = arg.vp ? VPS.filter(v => String(v.w) === arg.vp) : VPS;
  await setupServer();
  const b = await launch();
  const report = [];
  let badFit = 0, badPeer = 0, badFocus = 0, badEmpty = 0, badSeg = 0, badToast = 0, badAxis = 0, badFamily = 0, badIconFam = 0, badRhythm = 0, badInd = 0, badPop = 0, badTip = 0, badDot = 0, badSegH = 0, badRad = 0, badSect = 0, badRail = 0, badNarrow = 0, badSub = 0;
  let badSymPad = 0, badCellPad = 0, badTheadBg = 0, badFootAlign = 0, badFootOrder = 0, badFabPad = 0, badRowBg = 0, badCardAxis = 0, badHeadGap = 0, badCardBlk = 0, badShellBg = 0;

  for (const vp of vps) {
    for (const skin of skins) {
      for (const mode of modes) {
        const page = await b.newPage({ viewport: { width: vp.w, height: vp.h }, isMobile: !!vp.mobile, hasTouch: !!vp.mobile, deviceScaleFactor: 2 });
        await page.goto(BASE); await page.waitForTimeout(600);
        if (await page.$("#lu")) {
          await page.fill("#lu", "admin"); await page.fill("#lp", PASS);
          await page.click('[data-act="login"]'); await page.waitForTimeout(900);
        }
        await page.evaluate(([s, m]) => { setSkin(s); setMode(m); }, [skin, mode]);
        await page.waitForTimeout(300);
        await page.reload(); await page.waitForTimeout(1200);
        await page.mouse.move(2, 2);

        if (SELFTEST) {
          /* 三处样式破坏：按钮盒子压到 6 高（内容 13）、并排组第二张卡顶下去、空表表头强行摊开。 */
          await page.addStyleTag({ content:
            ".cmdbar .side-apply{height:6px !important}" +
            ".ob-row > .card:nth-child(2){margin-top:20px !important}" +
            "table.is-empty tfoot,table.is-empty thead{display:table-header-group !important}" +
            /* 第四处：把 [hidden] 重新让回给作者 display —— 这正是主机页「调优」失效的成因。 */
            "[hidden]{display:block !important}" +
            /* 第五处：把 toast 压回顶栏（18px），R6 的注入点。 */
            ".toasts{top:18px !important;bottom:auto !important}" +
            /* 第六处：把卡头那层 20 加回来（R7 的注入点）——正是 v3.4.4 及以前三套骨架的样子。 */
            ".ap-log-h{padding-left:20px !important;padding-right:20px !important}" +
            /* 第七处：给同组的两枚图标动作补上文字（R8 的注入点）——正是 v3.4.6 及以前
               M3 底栏「偏好带字、主题/退出不带字」的那种不成一类。 */
            ".side-foot .theme-btn span,.side-foot .side-tools .btn span{display:block !important}" +
            /* 第八处：把轨道的项距改成不等（R8 等距的注入点）——一列里 4px/11px 混排。 */
            '#nav .nav-item[data-v="traffic"]{margin-top:9px !important}' +
            /* 第九处：让导航项一律填充（R8b 的注入点）——正是 v3.4.7 及以前
               「导航全实心 + 底栏三枚全描边」的同列两种笔画语法。 */
            'html[data-skin="m3"] #nav .nav-item{--ico-fill:1 !important;--ico-sw:0 !important}' +
            /* 第十处：把选中指示器往下推 8px（R9 的注入点）——正是 v3.4.7 及以前
               工具带「修订/备份」被 padding-top:14 顶下去、药丸仍钉在 top:4 的错位。 */
            'html[data-skin="m3"] #nav .nav-item.on::after{top:12px !important}' +
            /* 第十一处：浮层改回从圆钮右边 6px 弹出（R10b 的注入点）——正是 v3.4.8 及以前
               M3 浮层压住 80px 轨道右缘 14px 的样子。 */
            'html[data-skin="m3"] .tpop{left:calc(100% + 6px) !important}' +
            /* 第十二处：展开态不给自己任何视觉（R10c 的注入点）——点完看不出点中了什么。 */
            'html[data-tpop] .side-tools .foot-btn[aria-expanded="true"]{background:transparent !important;color:var(--muted) !important;--ico-fill:0 !important}' +
            /* 第十三处：同排补第二块强调底（R10d 的注入点）——「当前页」与「已展开」两块底并存。 */
            '.side-tools .foot-btn{background:rgba(0,0,0,.08) !important}' +
            /* 第十四处：浮层顶出视口右侧（R10a 的注入点）。 */
            '.tpop{width:2000px !important}' +
            /* 第十七处：让 M3 的展开态落回 8% 中性灰（R10e 的注入点）——底色还在、色相没了。 */
            'html[data-skin="m3"] .side-foot .foot-btn[aria-expanded="true"],html[data-skin="m3"] .side-foot .foot-btn[aria-expanded="true"]:hover{background:color-mix(in srgb,var(--text) 8%,transparent) !important}' +
            /* 第十八处：让蔚蓝浅色方案的图表色等于成功色（R12 的注入点）——
               正是 v3.5.0 蔚蓝深色 ok 与 chart-down 同为 #2fca7f 的那张卡。 */
            /* 第十九处：把三个轴的段控容器压矮（R13 的注入点）——正是 base 皮肤
               「亮暗段 42、皮肤/密度/圆角 38.4」那一列阶梯。压容器而不是按钮：
               三套皮肤给 .mode-seg 写了固定 height，压按钮改不动容器。 */
            '.axis-seg{height:34px !important}' +
            /* 第二十处：让方案卡的选中只剩「换了个边框色」以外什么都没有（R14 的注入点）——
               底色、边框、投影三样全无差，正是 v3.5.1 及以前 M3 里选完看不出哪张的样子。 */
            '.scheme.on{background:var(--card) !important;border-color:var(--line) !important;box-shadow:none !important}' +
            /* 第二十一处：把方案卡圆角写死（R15 的注入点）——圆角档位对这块内容不生效，
               正是 v3.5.1 及以前 .scheme 固定 10px 的样子。 */
            '.scheme{border-radius:10px !important}' +
            /* 第二十二处：藏掉最后一张配色卡（R16 的注入点）——正是 v3.5.2 及以前 7 套
               放在 4 列网格里、末行只有 3 张的样子。 */
            '.scheme:last-child{display:none !important}' +
            /* 第三十二处：把卡头标题文字往右推 12（R7 的注入点）——正是标题与内容
               不再同线的样子，非表格卡与表格卡各报一条。 */
            '.card>.ap-log-h>b{padding-left:12px !important}' +
            /* 第二十三处：把一列里第 2 枚导航项的图标改成实心（R17 的注入点）——
               正是用户看到的「同一列里图标风格混着来」。 */
            '#nav .nav-item[data-v="traffic"]{--ico-fill:1!important;--ico-sw:0!important}' +
            /* 第二十三处之二：把窄屏底栏第 6 格（.side-foot > .side-tools > .foot-theme 里的
               主题钮）改成实心（R17 行簇分组的注入点）。这一格与 #navMobile 的五格在 DOM
               上不是兄弟，只有容器分组时它单独成组、直接跳过——六格里有一格没人看。
               按行簇分组后，它与同行的五格混在一起，必须红。 */
            '.side-foot .foot-theme .foot-btn{--ico-fill:1!important;--ico-sw:0!important}' +
            /* 第二十四处：给一列里某一项换个间距（R18 的注入点）——节奏不齐。 */
            '#nav .nav-item[data-v="inbounds"]{margin-bottom:9px!important}' +
            /* 第二十五处：让窄屏底栏的选中项回落到「整项底色」（R9 载体的注入点）——
               正是 v3.5.4 及以前 M3 断栏的样子：垫子从图标一直盖到标签。 */
            '#navMobile .mnav-item.on{background:var(--acc-soft) !important}' +
            '#navMobile .mnav-item.on::after{content:none !important}' +
            /* 第二十六处：点亮态一悬停就掉色（R10f 的注入点）——正是 M3 `.on` 特异性
               低于本皮肤 :hover、点完蓝底变 8% 中性灰的样子。 */
            '#nav .nav-item.on:hover,#navMobile .mnav-item.on:hover,.side-foot .foot-btn.on:hover{background:rgb(136,136,136) !important}' +
            /* 第二十七处：把设置页段导航打回裸文字列（R19 的注入点）——三件分别打掉，
               对应 R19 的三条：容器没有面 / 没有圆角 / 没有内距。v3.5.5 及以前就是这样。 */
            '#set_sect_seg{background:transparent !important;border-color:transparent !important;' +
            'border-radius:0 !important;padding:0 !important}' +
            /* 第二十八处：把左栏卡头与内距一起打回 v3.5.7 的样子（R19 的 (d)(e)(f) 注入点）——
               卡头没有、卡头与项不同左缘、左栏内距不等于卡内距，三条各报一条。 */
            '#set_sect_seg::before{display:none !important}' +
            '#set_sect_seg{padding:2px !important}' +
            /* 第二十九处：把窄屏底栏第 6 格打回锁宽 64（R20 的注入点）——正是 v3.5.8
               及以前「5 格等分 + 尾巴挂一个 64 宽的圆」的样子：格宽与中心距各报一条。 */
            '.side-foot{width:120px !important;flex:0 0 120px !important}' +
            /* 第三十处：把「一行一对象」的两张表打回横滚表（R21 的注入点）——
               正是 v3.6.1 及以前 390 的样子：六列 778 宽，一屏只能看见两列。 */
            '.obj-tbl thead{display:table-header-group !important}' +
            '.obj-tbl tbody tr{display:table-row !important;padding:0 !important}' +
            '.obj-tbl tbody td{display:table-cell !important;padding:8px !important;'
            + 'border-bottom:1px solid var(--line) !important;white-space:nowrap !important}' });
          /* 第十五处：浮层入口带原生 title（R11 的注入点）——那个黑框必然压在浮层内容上。 */
          await page.evaluate(() => { const t = document.getElementById("themeBtn"); if (t) t.setAttribute("title", "主题外观"); });
          /* 第十六处：同轨兄弟留着与 aria-label 逐字相同的 title（R11b 的注入点）——
             正是 v3.4.9「只清了主题钮、偏好与退出还留着」的半修。 */
          await page.evaluate(() => { const b = document.querySelector('.side-tools .foot-btn[data-v="settings"]'); if (b) b.setAttribute("title", b.getAttribute("aria-label") || "偏好与安全"); });
          /* 第十八处：让每张方案卡的第 4 枚点变成第 3 枚的颜色（R12 的注入点）——
             正是 v3.5.0 蔚蓝深色 ok 与 chart-down 同为 #2fca7f 的那张卡。
             色点是 paintScheme 一次写死的内联色值，改 CSS 变量不会重绘，必须直接改 DOM。 */
          await page.evaluate(() => {
            for (const c of document.querySelectorAll("#schemes > *")) {
              const d = c.querySelectorAll(".dots i");
              if (d.length >= 4) d[3].style.background = getComputedStyle(d[2]).backgroundColor;
            }
          });
          /* 第三十一处：订阅链接打回「只有本机能用、且一个字不说」（R22 的注入点）——
             正是 v3.6.2 及以前的样子：那一格只写 /sub/xxxx…，用 127.0.0.1 打开时
             发出去的地址对方拉不到，界面不提示。两半各注入一处：回环无提示要红，
             对外地址还挂着提示也要红（否则这条判据只会单向报警）。 */
        }

        const views = await page.evaluate(() => [...document.querySelectorAll(".side [data-v]")].map(e => e.dataset.v));
        let fit = [], peer = [], empty = [], toastHits = [], axis = [], family = [], iconFamily = [], rhythm = [], ind = [], pop = [], tip = [], dot = [], segH = [], rad = [], sect = [], rail = [], narrow = [], subaddr = [], theadbg = [], footalign = [], footorder = [], fabpad = [], rowbg = [], cardaxis = [], headgap = [], cardblk = [], cellpad = [], sympad = [], shellbg = [];
        /* 浮层判据跟页面无关，11 个视图各跑一遍会重复报同一条：按 kind+对象+读数去重。 */
        const popSeen = new Set(), tipSeen = new Set();
        for (const v of views) {
          await page.evaluate(x => { try { goto(x, null, false); } catch (e) {} }, v);
          await page.waitForTimeout(420);
        /* 第三十二处起：R23–R26 的注入点（v3.6.4）。一条判据一幅破坏态，
           分别落在不同视图上——同一视图叠四刀会让读数互相污染。
           R23 / R26 只判桌面档，要跑 `--vp=1440 --skin=m3 --self-test` 才验得到。 */
        if (SELFTEST) await page.evaluate(vv => {
          let st = document.getElementById("__st364");
          if (!st) { st = document.createElement("style"); st.id = "__st364"; document.head.appendChild(st); }
          st.textContent = "";
          if (vv === "inbounds") {
            /* R23 与 R30 各自一刀，落在同一视图：R23 把表头首格打回卡底色（v3.6.3 及以前
               桌面档每张表第一格露白），R30 把提示条打回左右各缩 16（v3.6.5 及以前窄 32）。
               两刀互不覆盖：一条只碰表头首格，一条只碰卡内提示条。 */
            /* 提示条平时是隐藏的（没有未应用改动就不出现），自证不能依赖真实状态；
               假块由 measure 在同一帧插（跨 evaluate 会被重渲染冲掉）。 */
            st.textContent = ".tbl-wrap table thead th:first-child{background:#fff !important}" +
              ".card table th:first-child,.card table td:first-child{padding-left:0 !important}" +
              /* 第三十三处：把末列右内距拉开到 24（R32 的注入点）——正是「只补首列、
                 末列各给一个数」的半修。注意不能打 0：这个视图同时注入了 R31 的
                 首列 0，两边都归零就仍然对称，R32 反而读不出来。 */
              ".card table th:last-child,.card table td:last-child{padding-right:24px !important}" +
              ".card.list-card>.drift{margin-left:16px !important;margin-right:16px !important}";
          } else if (vv === "backups") {
            /* R24：脚注左内距清零——正是脚注贴卡边、比卡内文字左缩一整格内距的样子 */
            st.textContent = ".list-foot,.ap-foot,.bk-foot{padding-left:0 !important}";
          } else if (vv === "traffic") {
            /* R25：在脚注前面塞一个非卡片块——模拟「脚注被别的块隔开」 */
            const f = document.getElementById("tr_foot");
            if (f && f.previousElementSibling && f.previousElementSibling.classList.contains("card")) {
              const d = document.createElement("div");
              d.className = "x-st364"; d.textContent = "";
              f.parentNode.insertBefore(d, f);
            }
          } else if (vv === "outbounds") {
            /* R27 + R28 同视图各一刀：R27 打白行首列，R28 抹掉卡内距让表贴卡边 */
            st.textContent = "tbody td:first-child{background:#fff !important}" +
              ".card.ap-card>.tbl-wrap{margin-left:16px !important;margin-right:16px !important}";
          } else if (vv === "hostopt") {
            /* R29：抹掉卡头与表之间的留白——正是 v3.6.5 及以前表贴在标题上的样子 */
            st.textContent = ".card.ap-card>.tbl-wrap{margin-top:0 !important}";
          } else if (vv === "ops") {
            /* R26：抹掉视图底部让位——正是滚到底时最后一行压在 FAB 下面的样子。
               R33 同视图再一刀：只关模糊、背景留在玻璃层的 .82 白，正是页面透字的成因。 */
            st.textContent = ".view.active{padding-bottom:0 !important}" +
              "html[data-skin=\"m3\"] .cmd-panel{background:rgba(255,255,255,.82) !important;" +
              "backdrop-filter:none !important;-webkit-backdrop-filter:none !important}";
          }
        }, v);

          /* R22 的注入必须在切视图之后：goto 会重渲染用户表，把提示按真实状态写回去，
             先在循环外注入的话，一 goto 就被冲掉——判据从没吃到过破坏状态（自检全绿）。
             两半分给不同视图各破坏一次：一条判据只被单向验证，等于没验证。 */
          if (SELFTEST) await page.evaluate(vv => {
            const card = document.querySelector('#v-inbounds .list-card[data-vsect="user"]');
            if (!card) return;
            if (!card.querySelector(".cl-sub")) {
              const body = document.getElementById("cltbody");
              if (!body) return;
              body.innerHTML = '<tr><td class="cl-name"><b>u1</b></td><td class="cl-cred">-</td>' +
                '<td class="cl-sub"><span class="sub-token"><a href="#" class="mono">127.0.0.1:28097/sub/c49e71cb…</a></span></td>' +
                '<td class="cl-quota">不限</td><td class="cl-exp">永久</td><td class="cl-sw">-</td><td class="cl-acts">-</td></tr>';
            }
            const a = card.querySelector(".cl-sub a");
            if (!a) return;
            let hint = document.getElementById("clSubHint");
            if (vv === "inbounds") {
              a.textContent = "127.0.0.1:28097/sub/c49e71cb…";
              /* 直接摘掉提示元素：只把 hidden 置真会被下一次 renderClients 写回来，
                 而重渲染不重建这个静态标记，摘掉就是真的没有。 */
              if (hint) hint.remove();
            } else {
              a.textContent = "panel.example.com/sub/c49e71cb…";
              if (!hint) {
                card.insertAdjacentHTML("afterbegin", '<div class="sub-hint" id="clSubHint"></div>');
                hint = document.getElementById("clSubHint");
              }
              hint.hidden = false;
            }
          }, v);
          const r = await page.evaluate(measure, { groups: GROUPS, exempt: EXEMPT, selftest: SELFTEST && v === "inbounds" });
          fit.push(...r.fit.map(x => ({ view: v, ...x })));
          peer.push(...r.peer.map(x => ({ view: v, ...x })));
          empty.push(...r.empty.map(x => ({ view: v, ...x })));
          axis.push(...r.axis.map(x => ({ view: v, ...x })));
          family.push(...r.family.map(x => ({ view: v, ...x })));
          iconFamily.push(...(r.iconFamily || []).map(x => ({ view: v, ...x })));
          rhythm.push(...(r.rhythm || []).map(x => ({ view: v, ...x })));
          ind.push(...r.indicator.map(x => ({ view: v, ...x })));
          for (const x of r.pop) {
            const k = x.kind + "|" + x.v + "|" + x.got;
            if (!popSeen.has(k)) { popSeen.add(k); pop.push({ view: v, ...x }); }
          }
          for (const x of r.tip) {
            const k = x.v + "|" + x.got;
            if (!tipSeen.has(k)) { tipSeen.add(k); tip.push({ view: v, ...x }); }
          }
          for (const x of r.dot) {
            const k = x.kind + "|" + x.v + "|" + x.got;
            if (!popSeen.has(k)) { popSeen.add(k); dot.push({ view: v, ...x }); }
          }
          for (const x of r.segH) {
            const k = x.kind + "|" + x.v + "|" + x.got;
            if (!popSeen.has(k)) { popSeen.add(k); segH.push({ view: v, ...x }); }
          }
          for (const x of r.rad) {
            const k = x.kind + "|" + x.v + "|" + x.got;
            if (!popSeen.has(k)) { popSeen.add(k); rad.push({ view: v, ...x }); }
          }
          sect.push(...(r.sect || []).map(x => ({ view: v, ...x })));
          theadbg.push(...(r.theadbg || []).map(x => ({ view: v, ...x })));
          rowbg.push(...(r.rowbg || []).map(x => ({ view: v, ...x })));
          cellpad.push(...(r.cellpad || []).map(x => ({ view: v, ...x })));
          sympad.push(...(r.sympad || []).map(x => ({ view: v, ...x })));
          shellbg.push(...(r.shellbg || []).map(x => ({ view: v, ...x })));
          cardaxis.push(...(r.cardaxis || []).map(x => ({ view: v, ...x })));
          headgap.push(...(r.headgap || []).map(x => ({ view: v, ...x })));
          cardblk.push(...(r.cardblk || []).map(x => ({ view: v, ...x })));
          footalign.push(...(r.footalign || []).map(x => ({ view: v, ...x })));
          footorder.push(...(r.footorder || []).map(x => ({ view: v, ...x })));
          fabpad.push(...(r.fabpad || []).map(x => ({ view: v, ...x })));
          rail.push(...(r.rail || []).map(x => ({ view: v, ...x })));
          narrow.push(...(r.narrow || []).map(x => ({ view: v, ...x })));
          subaddr.push(...(r.subaddr || []).map(x => ({ view: v, ...x })));

          /* R6 —— 临时层不压常驻控件。
             toast 是 position:fixed，不参与布局：压在顶栏上既不改任何盒子尺寸，也不让任何
             元素越界，R1–R5 一条都看不见（v3.4.3 之前就是 18px 顶距压住搜索框与内核计数）。
             量法：造一条真 toast，取它与顶栏 / 侧栏 / 页签的相交面积，>1px 就算压住。 */
          const hit = await page.evaluate(() => {
            try { if (typeof toast === "function") toast("判据自检：临时层不压常驻控件", "ok"); } catch (e) {}
            const t = document.querySelector(".toast");
            if (!t) return [];
            t.style.transition = "none";
            const a = t.getBoundingClientRect();
            const out = [];
            if (a.width && a.height) {
              /* .side-apply 单列：M3 把它做成右下 FAB（56 高、底 24），toast 的右下角落
                 正好落在它上面——它不在 .side 里，按前三样量不到。 */
              for (const sel of [".cmdbar", ".side", "#nav", ".side-apply"]) {
                const e = document.querySelector(sel);
                if (!e) continue;
                const b = e.getBoundingClientRect();
                const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                if (ox > 1 && oy > 1) out.push({ sel, ox: Math.round(ox), oy: Math.round(oy) });
              }
            }
            document.querySelectorAll(".toast").forEach(e => e.remove());
            return out;
          });
          if (hit.length) toastHits.push({ view: v, hit });
        }

        /* R10f —— 悬停不许把已经点亮的底色顶成中性灰。
           对象族（v3.5.5 补齐）：「当前项」与「已展开的触发器」——这两族都是**已经亮着**的
           控件，而用户点完，光标就停在它上面，所以「亮着 + 悬停」才是它们最常见的样子。
           判法：光标挪到中性点读一次底色，悬停再读一次，两次必须同色。
           v3.5.5 的现症：M3 的 `.side-tools .foot-btn.on` 特异性 (0,3,1) 低于本皮肤自己的
           `:hover` (0,4,1)，点完「偏好」蓝底当场变 8% 中性灰——底色还在、色相没了；
           另三套皮肤两次同色。R10c 只判「与常态兄弟不同」、R10d 只数「有几块底」、
           R10e 只判 aria-expanded 那个触发器，三条都照样绿。 */
        {
          const litSel = '#nav .nav-item.on, #navMobile .mnav-item.on, .side-foot .foot-btn.on';
          const neutral = [Math.round(vp.w / 2), Math.round(vp.h / 2)];
          /* 必须真进那两个视图再量：视图循环结束时停在最后一个视图（.side 里 data-v 的
             末项），那个视图在轨道的当前项与底栏的当前项里都可能不存在——此时两族都取不到
             对象，这条判据就成了空判。当前位置 = 目的地（概览）+ 底部动作（偏好）两态。 */
          for (const lv of ["overview", "settings"]) {
            await page.evaluate(x => { try { goto(x, null, false); } catch (e) {} }, lv);
            await page.waitForTimeout(420);
            const n = await page.locator(litSel).count();
            for (let i = 0; i < n; i++) {
              const loc = page.locator(litSel).nth(i);
              if (!(await loc.isVisible())) continue;
              const name = await loc.evaluate(e => (e.dataset.v || e.id || e.getAttribute("aria-label") || "当前项").toString().slice(0, 16));
              await page.mouse.move(neutral[0], neutral[1]);
              await page.waitForTimeout(200);
              const rest = await loc.evaluate(e => getComputedStyle(e).backgroundColor);
              await loc.hover();
              await page.waitForTimeout(280);
              const hov = await loc.evaluate(e => getComputedStyle(e).backgroundColor);
              if (rest !== hov) {
                pop.push({ view: lv + "/hover", group: "lit", cls: name, v: name, kind: "悬停改底色", got: rest + " → " + hov, want: "点亮态的底色不随悬停改变" });
              }
            }
            await page.mouse.move(neutral[0], neutral[1]);
          }
        }

        /* R3 —— 浮层首焦点 */
        let focus = null;
        await page.evaluate(() => { const el = document.getElementById("sideApply"); if (el) el.click(); });
        await page.waitForTimeout(600);
        if (SELFTEST) {
          /* 第三处破坏必须在弹窗打开之后打：openModal 自己会在 setTimeout(0) 里挪焦点，
             在打开前 focus 会被它覆盖，注入就白做了。 */
          await page.evaluate(() => { const q = document.querySelector("#mApply .qh"); if (q) q.focus(); });
          await page.waitForTimeout(200);
        }
        focus = await page.evaluate(() => {
          const ae = document.activeElement;
          const pop = document.getElementById("qh-pop");
          return {
            ae: ae ? ae.tagName + "." + (typeof ae.className === "string" ? ae.className : "") : "none",
            onQh: !!(ae && ae.classList && ae.classList.contains("qh")),
            popOn: !!(pop && pop.classList.contains("on")),
          };
        });
        if (focus.onQh || focus.popOn) badFocus++;

        /* R5 —— 分段页签真的换内容。判据只认一件事：标了 hidden 的段不能还画在屏上。
           主机页「调优」点了像没反应，就是 .ho-kpi/.ho-split 的作者 display 盖住了 [hidden]，
           两段内容叠在同一屏——页签高亮变了、画面没换，用户只会说「点了没反应」。 */
        const segStale = [];
        for (const v of views) {
          /* 必须先真的进这个视图：非当前视图 display:none，里面的页签矩形为 0，
             按可见过滤会把它们全滤掉，R5 就永远没有对象（假绿）。 */
          await page.evaluate(x => { try { goto(x, null, false); } catch (e) {} }, v);
          await page.waitForTimeout(420);
          const tabs = await page.evaluate(x => {
            const el = document.getElementById("v-" + x);
            if (!el) return [];
            return [...el.querySelectorAll("button[data-vsec-go]")].filter(b => b.getClientRects().length).map(b => b.dataset.vsecGo);
          }, v);
          if (tabs.length < 2) continue;                 /* 单段页没有切换，不判 */
          for (const sec of tabs) {
            await page.evaluate(x => { const el = document.getElementById("v-" + x[0]); const b = el && el.querySelector(`button[data-vsec-go="${x[1]}"]`); if (b) b.click(); }, [v, sec]);
            await page.waitForTimeout(260);
            const r = await page.evaluate(([vid, want]) => {
              const el = document.getElementById("v-" + vid);
              const mem = [...el.querySelectorAll("[data-vsect]")];
              const stale = mem.filter(m => m.hidden && m.getClientRects().length > 0)
                .map(m => (m.className || m.tagName) + "@" + m.dataset.vsect);
              const curVis = mem.filter(m => !m.hidden && m.dataset.vsect === want && m.getClientRects().length > 0).length;
              const curAll = mem.filter(m => m.dataset.vsect === want).length;
              return { stale, curVis, curAll };
            }, [v, sec]);
            if (r.stale.length) segStale.push({ view: v, sec, stale: r.stale });
            if (r.curAll > 0 && r.curVis === 0) segStale.push({ view: v, sec, stale: ["切到「" + sec + "」后本段没有任何可见内容"] });
          }
        }

        badFit += fit.length; badPeer += peer.length; badEmpty += empty.length; badSeg += segStale.length; badToast += toastHits.length; badAxis += axis.length; badFamily += family.length; badIconFam += iconFamily.length; badRhythm += rhythm.length; badInd += ind.length;
        badPop += pop.length; badTip += tip.length; badDot += dot.length; badSegH += segH.length; badRad += rad.length; badSect += sect.length; badRail += rail.length; badNarrow += narrow.length; badSub += subaddr.length;
        badTheadBg += theadbg.length; badRowBg += rowbg.length; badCellPad += cellpad.length; badSymPad += sympad.length; badShellBg += shellbg.length; badCardAxis += cardaxis.length; badHeadGap += headgap.length; badCardBlk += cardblk.length; badFootAlign += footalign.length; badFootOrder += footorder.length; badFabPad += fabpad.length;
        report.push({ vp: vp.w, skin, mode, fit, peer, empty, focus, segStale, toastHits, axis, family, iconFamily, rhythm, ind, pop, tip, dot, segH, rad, sect });
        console.log(`\n== ${vp.w} ${skin}/${mode}  装不下 ${fit.length} 组不齐 ${peer.length} 空表表头 ${empty.length} 分段残留 ${segStale.length} 压常驻层 ${toastHits.length} 卡头错轴 ${axis.length} 组内形态 ${family.length} 图标族 ${iconFamily.length} 节奏 ${rhythm.length} 指示器 ${ind.length} 浮层 ${pop.length} 原生提示 ${tip.length} 色点 ${dot.length} 段控 ${segH.length} 选中 ${rad.length} 段导航 ${sect.length} 窄屏表 ${narrow.length} 订阅地址 ${subaddr.length} 表头首格 ${theadbg.length} 行首格 ${rowbg.length} 脚注对齐 ${footalign.length} 脚注位置 ${footorder.length} FAB 让位 ${fabpad.length} 首列内距 ${cellpad.length} 左右对称 ${sympad.length} 面板透底 ${shellbg.length} 首焦点 ${focus.onQh || focus.popOn ? "红" : "ok"}`);
        for (const f of fit.slice(0, 8)) console.log(`   ✗ R1 ${f.view} ${f.cls}「${f.text}」 box=${f.box} over=${JSON.stringify(f.over)}`);
        for (const p of peer.slice(0, 4)) console.log(`   ✗ R2 ${p.view} ${p.group} row@${p.top} heights=${JSON.stringify(p.heights)}`);
        for (const e of empty.slice(0, 4)) console.log(`   ✗ R4 ${e.view} ${e.table}「${e.text}」还摆着表头`);
        for (const s of segStale.slice(0, 4)) console.log(`   ✗ R5 ${s.view} 切到「${s.sec}」后仍残留 ${JSON.stringify(s.stale)}`);
        for (const t of toastHits.slice(0, 4)) console.log(`   ✗ R6 ${t.view} toast 压住 ${JSON.stringify(t.hit)}`);
        for (const a of axis.slice(0, 4)) console.log(`   ✗ R7 ${a.view} 卡头「${a.head}」比内容偏 ${a.d}px（头 ${a.hl} / 内容 ${a.bl}）`);
        for (const f of family.slice(0, 40)) console.log(`   ✗ R8 ${f.view} ${f.group} ${f.cls}${f.v ? "#" + f.v : ""} ${f.kind}：${f.got}，同组是 ${f.want}`);
        for (const f of iconFamily.slice(0, 10)) console.log(`   ✗ R17 ${f.view} ${f.group} ${f.cls}${f.v ? "#" + f.v : ""} ${f.kind}：${f.got}，要求 ${f.want}`);
        for (const r of rhythm.slice(0, 10)) console.log(`   ✗ R18 ${r.view} ${r.group} ${r.kind}：${r.got}，要求 ${r.want}`);
        for (const i of ind.slice(0, 6)) console.log(`   ✗ R9 ${i.view} ${i.cls}${i.v ? "#" + i.v : ""} ${i.kind}：${i.got}，要求 ${i.want}`);
        for (const p of pop.slice(0, 6)) console.log(`   ✗ R10 ${p.view} ${p.cls}${p.v ? "#" + p.v : ""} ${p.kind}：${p.got}，要求 ${p.want}`);
        for (const t of tip.slice(0, 4)) console.log(`   ✗ R11 ${t.view} ${t.cls}${t.v ? "#" + t.v : ""} ${t.kind}：${t.got}，要求 ${t.want}`);
        for (const d of dot.slice(0, 5)) console.log(`   ✗ R12 ${d.view} ${d.cls}${d.v ? "#" + d.v : ""} ${d.kind}：${d.got}，要求 ${d.want}`);
        for (const g of segH.slice(0, 3)) console.log(`   ✗ R13 ${g.view} ${g.cls}${g.v ? "#" + g.v : ""} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of rad.slice(0, 3)) console.log(`   ✗ R14/R15 ${g.view} ${g.cls}${g.v ? "#" + g.v : ""} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of sect.slice(0, 4)) console.log(`   ✗ R19 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of rail.slice(0, 3)) console.log(`   ✗ R20 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of narrow.slice(0, 4)) console.log(`   ✗ R21 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of subaddr.slice(0, 4)) console.log(`   ✗ R22 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of theadbg.slice(0, 4)) console.log(`   ✗ R23 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of cardaxis.slice(0, 4)) console.log(`   ✗ R28 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of headgap.slice(0, 4)) console.log(`   ✗ R29 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of cardblk.slice(0, 4)) console.log(`   ✗ R30 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of rowbg.slice(0, 4)) console.log(`   ✗ R27 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of cellpad.slice(0, 4)) console.log(`   ✗ R31 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of sympad.slice(0, 4)) console.log(`   ✗ R32 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of shellbg.slice(0, 3)) console.log(`   ✗ R33 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of footalign.slice(0, 4)) console.log(`   ✗ R24 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of footorder.slice(0, 4)) console.log(`   ✗ R25 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        for (const g of fabpad.slice(0, 4)) console.log(`   ✗ R26 ${g.view} ${g.cls} ${g.kind}：${g.got}，要求 ${g.want}`);
        if (focus.onQh || focus.popOn) console.log(`   ✗ R3 首焦点 ${focus.ae} pop=${focus.popOn}`);
        await page.close();
      }
    }
  }

  console.log(`\n合计 R1 ${badFit} / R2 ${badPeer} / R3 ${badFocus} / R4 ${badEmpty} / R5 ${badSeg} / R6 ${badToast} / R7 ${badAxis} / R8 ${badFamily} / R9 ${badInd} / R10 ${badPop} / R11 ${badTip} / R12 ${badDot} / R13 ${badSegH} / R14+R15+R16 ${badRad} / R17 ${badIconFam} / R18 ${badRhythm} / R19 ${badSect} / R20 ${badRail} / R21 ${badNarrow} / R22 ${badSub} / R23 ${badTheadBg} / R24 ${badFootAlign} / R25 ${badFootOrder} / R26 ${badFabPad} / R27 ${badRowBg} / R28 ${badCardAxis} / R29 ${badHeadGap} / R30 ${badCardBlk} / R31 ${badCellPad} / R32 ${badSymPad} / R33 ${badShellBg}`);
  fs.writeFileSync("/tmp/controls-fit.json", JSON.stringify(report, null, 1));
  await b.close();
  cleanupServer();
  const total = badFit + badPeer + badFocus + badEmpty + badSeg + badToast + badAxis + badFamily + badIconFam + badRhythm + badInd + badPop + badTip + badDot + badSegH + badRad + badSect + badRail + badNarrow + badSub
    + badTheadBg + badFootAlign + badFootOrder + badFabPad + badRowBg + badCardAxis + badHeadGap + badCardBlk + badCellPad + badSymPad + badShellBg;
  if (SELFTEST) {
    /* 每条必须**各自**有命中：只红一条的自证等于另外几条是瞎的（这个坑本项目踩过）。 */
    const miss = [];
    /* 这五条的对象只在桌面窄栏/卡片区里（390 档没有可注入的那批控件）：
       窄屏视口跑反证时它们天然空判，不算缺项。 */
    const desk = vps.some(v => v.w > 880);
    if (!badFit && desk) miss.push("R1");
    if (!badPeer && desk) miss.push("R2");
    if (!badFocus) miss.push("R3");
    if (!badEmpty) miss.push("R4");
    if (!badSeg) miss.push("R5");
    if (!badToast) miss.push("R6");
    if (!badAxis) miss.push("R7");
    if (!badFamily && desk) miss.push("R8");
    if (!badPop) miss.push("R10");
    if (!badTip) miss.push("R11");
    if (!badDot) miss.push("R12");
    if (!badSegH) miss.push("R13");
    if (!badRad) miss.push("R14/R15/R16");
    if (!badIconFam && desk) miss.push("R17");
    if (!badRhythm && desk) miss.push("R18");
    if (!badSect) miss.push("R19");
    /* R20 只判窄屏底栏（桌面是竖列侧栏，不适用）：本次没有跑窄屏视口时不算缺项，
       反证要 `--self-test --vp=390` 才要求它红。 */
    if (!badRail && vps.some(v => v.w <= 880)) miss.push("R20");
    if (!badNarrow && vps.some(v => v.w <= 880)) miss.push("R21");
    /* R22 与视口无关（桌面也有那一格）：self-test 下必须两条都红过。 */
    if (!badSub) miss.push("R22");
    /* R23 只判 >=701、R26 只判 M3 桌面档：本次没有桌面视口时不算缺项，但要记下来，
       否则「这条判据从没红过」会被当成通过。 */
    /* R23 只判桌面表头、R26 只判 M3 桌面浮钮：单档跑天然空判，进 skip 不进缺项，
       但要打出来——不打印就等于默认它过了。 */
    const skip = [];
    if (!badTheadBg) { if (vps.some(v => v.w > 700)) miss.push("R23"); else skip.push("R23（需桌面视口）"); }
    if (!badRowBg) { if (vps.some(v => v.w > 700)) miss.push("R27"); else skip.push("R27（需桌面视口）"); }
    if (!badCellPad) { if (vps.some(v => v.w > 700)) miss.push("R31"); else skip.push("R31（需桌面视口）"); }
    if (!badSymPad) { if (vps.some(v => v.w > 700)) miss.push("R32"); else skip.push("R32（需桌面视口）"); }
    /* R33 的注入写在 M3 皮肤上：只有跑 m3 的档才要求它红。 */
    if (!badShellBg) { if (skins.includes("m3") && vps.some(v => v.w > 700)) miss.push("R33"); else skip.push("R33（需 M3 桌面视口）"); }
    /* R9 的注入（第十处，把导航药丸往下推 8px）只写在 m3 上：药丸是 m3 的
       导航指示器，base/hig/ant 的当前项不走那块假元素。别的皮肤下没有载体，
       注入落不到东西上——与 R26/R33 同一套口径，别当「判据是瞎的」。 */
    if (!badInd) { if (skins.includes("m3")) miss.push("R9"); else skip.push("R9（需 M3 皮肤）"); }
    if (!badCardAxis) miss.push("R28");
    /* R29 的对象是「卡头紧贴其下的表」：窄屏把表换成卡片视图，没有表就没有对象，
       注入也落不到东西上——单跑 390 时进 skip，不当作「判据是瞎的」。 */
    if (!badHeadGap) { if (vps.some(v => v.w > 700)) miss.push("R29"); else skip.push("R29（需桌面重表档）"); }
    if (!badCardBlk) skip.push("R30（需可见的卡内提示条/批量条）");
    if (!badFootAlign) miss.push("R24");
    if (!badFootOrder) miss.push("R25");
    if (!badFabPad) { if (skins.includes("m3") && vps.some(v => v.w > 960)) miss.push("R26"); else skip.push("R26（需 M3 桌面视口）"); }
    if (miss.length) {
      console.log(`反证失败：注入后 ${miss.join("/")} 仍然全绿 —— 那几条判据是瞎的`);
      process.exit(2);
    }
    console.log(`反证通过：注入后判出 R23 ${badTheadBg} / R24 ${badFootAlign} / R25 ${badFootOrder} / R26 ${badFabPad} / R1 ${badFit} / R2 ${badPeer} / R3 ${badFocus} / R4 ${badEmpty} / R5 ${badSeg} / R6 ${badToast} / R7 ${badAxis} / R8 ${badFamily} / R9 ${badInd} / R10 ${badPop} / R11 ${badTip} / R12 ${badDot} / R13 ${badSegH} / R14+R15+R16 ${badRad} / R17 ${badIconFam} / R18 ${badRhythm} / R19 ${badSect} / R20 ${badRail} / R21 ${badNarrow} / R22 ${badSub} / R27 ${badRowBg} / R28 ${badCardAxis} / R29 ${badHeadGap} / R30 ${badCardBlk} / R31 ${badCellPad} / R32 ${badSymPad} / R33 ${badShellBg}，缺项已清零`);
    if (skip.length) console.log("本次未验：" + skip.join(" / ") + " —— 全矩阵里判，单档不作数");
    process.exit(0);
  }
  /* 绿了也要显式退出：留下的 Playwright / 服务句柄会让 node 一直挂着。 */
  if (arg.gate) process.exit(total ? 1 : 0);
})();
