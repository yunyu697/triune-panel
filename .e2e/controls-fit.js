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
 *
 * 用法：
 *   node .e2e/controls-fit.js                   # 自建临时后端，4 皮肤 × 亮暗 × 1440/390
 *   AUDIT_BASE=http://127.0.0.1:28089/ AUDIT_PASS='...' node .e2e/controls-fit.js
 *   node .e2e/controls-fit.js --vp=1440 --skin=m3 --mode=dark
 *   node .e2e/controls-fit.js --gate            # 有违规即退出 1
 *   node .e2e/controls-fit.js --self-test       # 注入六处破坏，六条判据都必须红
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

const measure = (spec) => {
  const { groups, exempt } = spec;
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

  const out = { fit: [], peer: [], focus: null, empty: [], axis: [], family: [] };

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
    const isTbl = body.classList.contains("tbl-wrap");
    const target = isTbl ? body.querySelector("th") : body;
    if (!target || !vis(target)) continue;
    const bl = isTbl ? (() => {
      const w = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) {
        if (!n.nodeValue || !n.nodeValue.trim()) continue;
        const rg = document.createRange();
        rg.selectNodeContents(n);
        const q = rg.getClientRects()[0];
        if (q) return q.left;
      }
      return target.getBoundingClientRect().left;
    })() : target.getBoundingClientRect().left;
    const d = Math.round((bl - hl) * 10) / 10;
    if (Math.abs(d) > TOL) out.axis.push({ head: label(head), d, hl: Math.round(hl), bl: Math.round(bl) });
  }

  /* R8 —— 同一组入口必须同形态。
     侧栏底部那一簇（偏好 / 主题 / 退出）与导航轨里的一列，肉眼判断的不是「装不装得下」，
     而是「它们看起来是不是一类东西」：一个带字、两个只有图标；一个 76×56、两个 40 圆；
     一个贴上一格 12、另两个 4。这三种差在 R1–R7 里全都不算问题——R1 只问盒装不装内容、
     R2 只问并排等高、几何族只管裁切与间距——没有一条问「同组的形态是不是一致」。
     口径：同组内「有没有可见文字标签」「图标盒尺寸」取组内多数，少数派报红；
     竖排组量水平中心、横排组量垂直中心，偏离组中心 >1px 报红。
     只在真入口上判：弹层、抽屉、浮层里的按钮不属于这一簇。 */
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
      for (const i of info) {
        if (i.hasLabel !== labMode) out.family.push({ group: sel, cls: i.cls, v: i.v, kind: "标签", got: i.hasLabel ? "有「" + i.label + "」" : "无标签", want: labMode ? "有标签" : "无标签" });
        else if (i.iw !== iwMode) out.family.push({ group: sel, cls: i.cls, v: i.v, kind: "图标", got: i.iw + "px", want: iwMode + "px" });
        else if ((column ? Math.abs(i.cx - clCx) : Math.abs(i.cy - clCy)) > TOL) out.family.push({ group: sel, cls: i.cls, v: i.v, kind: "轴", got: Math.round(column ? i.cx : i.cy), want: Math.round(column ? clCx : clCy) });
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
  if (server) { try { server.kill("SIGTERM"); } catch (_) {} }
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
  let badFit = 0, badPeer = 0, badFocus = 0, badEmpty = 0, badSeg = 0, badToast = 0, badAxis = 0, badFamily = 0;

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
            ".side-foot .theme-btn span,.side-foot .side-tools .btn span{display:block !important}" });
        }

        const views = await page.evaluate(() => [...document.querySelectorAll(".side [data-v]")].map(e => e.dataset.v));
        let fit = [], peer = [], empty = [], toastHits = [], axis = [], family = [];
        for (const v of views) {
          await page.evaluate(x => { try { goto(x, null, false); } catch (e) {} }, v);
          await page.waitForTimeout(420);
          const r = await page.evaluate(measure, { groups: GROUPS, exempt: EXEMPT });
          fit.push(...r.fit.map(x => ({ view: v, ...x })));
          peer.push(...r.peer.map(x => ({ view: v, ...x })));
          empty.push(...r.empty.map(x => ({ view: v, ...x })));
          axis.push(...r.axis.map(x => ({ view: v, ...x })));
          family.push(...r.family.map(x => ({ view: v, ...x })));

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

        badFit += fit.length; badPeer += peer.length; badEmpty += empty.length; badSeg += segStale.length; badToast += toastHits.length; badAxis += axis.length; badFamily += family.length;
        report.push({ vp: vp.w, skin, mode, fit, peer, empty, focus, segStale, toastHits, axis });
        console.log(`\n== ${vp.w} ${skin}/${mode}  装不下 ${fit.length} 组不齐 ${peer.length} 空表表头 ${empty.length} 分段残留 ${segStale.length} 压常驻层 ${toastHits.length} 卡头错轴 ${axis.length} 组内形态 ${family.length} 首焦点 ${focus.onQh || focus.popOn ? "红" : "ok"}`);
        for (const f of fit.slice(0, 8)) console.log(`   ✗ R1 ${f.view} ${f.cls}「${f.text}」 box=${f.box} over=${JSON.stringify(f.over)}`);
        for (const p of peer.slice(0, 4)) console.log(`   ✗ R2 ${p.view} ${p.group} row@${p.top} heights=${JSON.stringify(p.heights)}`);
        for (const e of empty.slice(0, 4)) console.log(`   ✗ R4 ${e.view} ${e.table}「${e.text}」还摆着表头`);
        for (const s of segStale.slice(0, 4)) console.log(`   ✗ R5 ${s.view} 切到「${s.sec}」后仍残留 ${JSON.stringify(s.stale)}`);
        for (const t of toastHits.slice(0, 4)) console.log(`   ✗ R6 ${t.view} toast 压住 ${JSON.stringify(t.hit)}`);
        for (const a of axis.slice(0, 4)) console.log(`   ✗ R7 ${a.view} 卡头「${a.head}」比内容偏 ${a.d}px（头 ${a.hl} / 内容 ${a.bl}）`);
        for (const f of family.slice(0, 6)) console.log(`   ✗ R8 ${f.view} ${f.group} ${f.cls}${f.v ? "#" + f.v : ""} ${f.kind}：${f.got}，同组是 ${f.want}`);
        if (focus.onQh || focus.popOn) console.log(`   ✗ R3 首焦点 ${focus.ae} pop=${focus.popOn}`);
        await page.close();
      }
    }
  }

  console.log(`\n合计 R1 ${badFit} / R2 ${badPeer} / R3 ${badFocus} / R4 ${badEmpty} / R5 ${badSeg} / R6 ${badToast} / R7 ${badAxis} / R8 ${badFamily}`);
  fs.writeFileSync("/tmp/controls-fit.json", JSON.stringify(report, null, 1));
  await b.close();
  cleanupServer();
  const total = badFit + badPeer + badFocus + badEmpty + badSeg + badToast + badAxis + badFamily;
  if (SELFTEST) {
    /* 每条必须**各自**有命中：只红一条的自证等于另外几条是瞎的（这个坑本项目踩过）。 */
    const miss = [];
    if (!badFit) miss.push("R1");
    if (!badPeer) miss.push("R2");
    if (!badFocus) miss.push("R3");
    if (!badEmpty) miss.push("R4");
    if (!badSeg) miss.push("R5");
    if (!badToast) miss.push("R6");
    if (!badAxis) miss.push("R7");
    if (!badFamily) miss.push("R8");
    if (miss.length) {
      console.log(`反证失败：注入后 ${miss.join("/")} 仍然全绿 —— 那几条判据是瞎的`);
      process.exit(2);
    }
    console.log(`反证通过：注入后判出 R1 ${badFit} / R2 ${badPeer} / R3 ${badFocus} / R4 ${badEmpty} / R5 ${badSeg} / R6 ${badToast} / R7 ${badAxis} / R8 ${badFamily}，七条都能红`);
    return;
  }
  if (arg.gate && total) process.exit(1);
})();
