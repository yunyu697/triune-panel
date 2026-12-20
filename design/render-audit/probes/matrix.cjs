#!/usr/bin/env node
/**
 * 视图矩阵几何自查（Triune Panel）
 *
 * 默认 headed：滚动条只在 headed 下是 classic 占宽形态（headless 恒 overlay，见 UFA 间距章第 6 节）。
 * 量前等几何稳定：getAnimations 清空 + 连续两帧 rect 快照一致，否则入场动画中途读数会在两次跑之间变化。
 *
 * 用法：
 *   node design/render-audit/probes/matrix.cjs --tag run1
 *   node design/render-audit/probes/matrix.cjs --tag fast --sizes 1024x768 --skins base --views overview,settings
 *   node design/render-audit/probes/matrix.cjs --tag ci --headless      # 只验布局，滚动条项不作数
 *
 * 产物：design/render-audit/out/matrix-<tag>.json
 * 两遍一致性：node design/render-audit/probes/matrix.cjs --tag r1 && ... --tag r2 && node ... --diff r1 r2
 */
const path = require("path");
const fs = require("fs");
const { chromium } = loadPw();

function loadPw() {
  const tries = ["playwright-core", "playwright", path.resolve(__dirname, "../../../.e2e/node_modules/playwright")];
  for (const t of tries) { try { return require(t); } catch (_) {} }
  throw new Error("找不到 playwright：npm i playwright-core，或确认 .e2e/node_modules/playwright 存在");
}

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf("--" + k); return i > -1 ? argv[i + 1] : d; };
const flag = k => argv.includes("--" + k);

const ROOT = path.resolve(__dirname, "../../..");
const DEMO = arg("demo", path.join(ROOT, "demo.html"));
const OUT = arg("out", path.join(ROOT, "design/render-audit/out"));
const TAG = arg("tag", "run1");
const HEADLESS = flag("headless");
const DPR = Number(arg("dpr", "1"));
const SIZES = arg("sizes", "1440x900,1024x768,390x844,720x450").split(",").map(s => s.split("x").map(Number));
const SKINS = arg("skins", "base,hig,m3,ant").split(",");
const VIEWS = arg("views", "overview,inbounds,traffic,outbounds,gen,apply,hostopt,ops,backups,settings").split(",");

function chromePath() {
  const cands = [
    arg("chrome", ""),
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].filter(Boolean);
  const hit = cands.find(p => fs.existsSync(p));
  if (!hit) throw new Error("找不到 Chrome：用 --chrome <path> 指定");
  return hit;
}

const waitStable = page => page.evaluate(async () => {
  const t0 = performance.now();
  while (performance.now() - t0 < 4000) {
    if (!document.getAnimations().filter(a => a.playState === "running").length) break;
    await new Promise(r => setTimeout(r, 40));
  }
  const snap = () => {
    let s = "";
    for (const e of document.querySelectorAll(".view.active *")) {
      const r = e.getBoundingClientRect();
      s += r.left.toFixed(1) + "," + r.top.toFixed(1) + "," + r.width.toFixed(1) + "," + r.height.toFixed(1) + "|";
    }
    return s;
  };
  let a = snap();
  for (let i = 0; i < 10; i++) { await new Promise(r => requestAnimationFrame(r)); const b = snap(); if (a === b) return i + 1; a = b; }
  return -1;
});

const CHECK = () => {
  const out = { dpr: devicePixelRatio, neg: 0, ovf: 0, spill: 0, clip: 0, gapR: null, sbDoc: 0, sbMain: 0, halfPx: 0, edge: 0, edgeMin: null, items: [] };
  const vis = e => { const c = getComputedStyle(e); return c.display !== "none" && c.visibility !== "hidden" && c.opacity !== "0" && e.getClientRects().length; };
  const SVG = new Set(["svg", "g", "path", "circle", "rect", "line", "polyline", "polygon", "use", "defs", "mask", "symbol", "ellipse", "text", "tspan"]);
  const name = e => e.tagName.toLowerCase() + (e.className && e.className.split ? "." + String(e.className).trim().split(/\s+/).join(".") : "");
  const inScroller = e => { for (let n = e.parentElement; n; n = n.parentElement) { if (/auto|scroll/.test(getComputedStyle(n).overflowX)) return true; } return false; };

  out.sbDoc = Math.round(innerWidth - document.documentElement.clientWidth);
  const main = document.querySelector(".main");
  if (main) {
    out.sbMain = main.offsetWidth - main.clientWidth;
    const mr = main.getBoundingClientRect();
    const contentRight = mr.left + main.clientLeft + main.clientWidth;
    let maxR = 0;
    for (const e of document.querySelectorAll(".view.active > *, .view.active > * > *")) {
      if (!vis(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.width > 40 && r.height > 20) maxR = Math.max(maxR, r.right);
    }
    if (maxR) out.gapR = Math.round(contentRight - maxR);
  }
  for (const e of document.querySelectorAll(".view.active *")) {
    if (!vis(e)) continue;
    const c = getComputedStyle(e);
    if (e.scrollWidth - e.clientWidth > 1 && /hidden|clip/.test(c.overflowX) && !e.children.length) {
      if (!(c.textOverflow === "ellipsis" && (e.getAttribute("title") || "").trim())) {
        out.clip++;
        if (out.items.length < 6) out.items.push(["clip", name(e), e.scrollWidth - e.clientWidth, (e.textContent || "").trim().slice(0, 14)]);
      }
    }
    if (e.tagName === "CANVAS" || e.tagName === "IMG") {
      const p = e.parentElement;
      if (!p || getComputedStyle(p).overflow !== "visible") continue;
      const a = e.getBoundingClientRect(), b = p.getBoundingClientRect();
      const over = Math.max(a.bottom - b.bottom, a.right - b.right);
      if (over > 2) { out.spill++; if (out.items.length < 6) out.items.push(["spill", name(e), Math.round(over)]); }
    }
    if (e.className && String(e.className).includes("card")) {
      const b = e.getBoundingClientRect();
      const frac = Math.abs(b.bottom - Math.round(b.bottom));
      if (b.height > 4 && frac > 0.05 && frac < 0.45) out.halfPx++;
    }
  }
  for (const par of document.querySelectorAll(".view.active *")) {
    if (!vis(par) || SVG.has(par.tagName) || inScroller(par)) continue;
    const cs = getComputedStyle(par);
    if (!/flex|grid/.test(cs.display)) continue;
    const kids = [...par.children].filter(k => vis(k) && getComputedStyle(k).position !== "absolute" && !SVG.has(k.tagName));
    if (kids.length < 2) continue;
    if (!/column/.test(cs.flexDirection)) {
      const rows = new Map();
      for (const k of kids) { const r = k.getBoundingClientRect(); const key = Math.round(r.top / 2); if (!rows.has(key)) rows.set(key, []); rows.get(key).push(k); }
      for (const list of rows.values()) for (let i = 1; i < list.length; i++) {
        const a = list[i - 1].getBoundingClientRect(), b = list[i].getBoundingClientRect();
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (b.left < a.right - 0.5 && oy > 1) { out.neg++; if (out.items.length < 6) out.items.push(["neg", name(par), name(list[i - 1]), name(list[i]), Math.round(a.right - b.left)]); }
      }
    } else {
      for (let i = 1; i < kids.length; i++) {
        const a = kids[i - 1].getBoundingClientRect(), b = kids[i].getBoundingClientRect();
        if (b.top < a.bottom - 0.5) { out.neg++; if (out.items.length < 6) out.items.push(["neg", name(par), name(kids[i - 1]), name(kids[i]), Math.round(a.bottom - b.top)]); }
      }
    }
  }
  /* 内容贴壁（content-edge）：两件东西之间没问题、但内容贴死了包它的卡片内壁。
     兄弟对判据看不到这种（卡片和首列不是兄弟），只有量「文字到容器内沿」才看得见。
     用 Range 取文字矩形：元素盒的 left 常常就等于卡片内容盒左沿，量元素盒永远是 0。 */
  for (const box of document.querySelectorAll(".view.active .card")) {
    if (!vis(box)) continue;
    const bc = getComputedStyle(box), br = box.getBoundingClientRect();
    const innerL = br.left + (parseFloat(bc.borderLeftWidth) || 0);
    const innerR = br.right - (parseFloat(bc.borderRightWidth) || 0);
    const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const node = w.currentNode, text = (node.textContent || "").trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el || !vis(el)) continue;
      const ec = getComputedStyle(el);
      if (ec.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1) continue;
      let sc = el.parentElement, hs = null;
      while (sc && sc !== box && sc !== document.body) {
        const ss = getComputedStyle(sc);
        if (/auto|scroll/.test(ss.overflowX) && sc.scrollWidth > sc.clientWidth + 1) { hs = sc; break; }
        sc = sc.parentElement;
      }
      if (hs && hs.scrollLeft > 1) continue;
      const rg = document.createRange(); rg.selectNodeContents(node);
      const rs = [...rg.getClientRects()].filter(x => x.width > 1 && x.height > 1);
      if (!rs.length) continue;
      const L = Math.min(...rs.map(x => x.left)) - innerL;
      const R = hs ? Infinity : innerR - Math.max(...rs.map(x => x.right));
      const m = Math.min(L, R);
      if (out.edgeMin === null || m < out.edgeMin) out.edgeMin = Math.round(m * 10) / 10;
      if (m < 6) { out.edge++; if (out.items.length < 6) out.items.push(["edge", name(box), name(el), Math.round(m * 10) / 10, text.slice(0, 10)]); }
    }
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) out.ovf = document.documentElement.scrollWidth - innerWidth;
  return out;
};

(async () => {
  if (flag("diff")) {
    const [a, b] = [arg("diff", ""), argv[argv.indexOf("--diff") + 2]];
    const A = JSON.parse(fs.readFileSync(path.join(OUT, `matrix-${a}.json`), "utf8"));
    const B = JSON.parse(fs.readFileSync(path.join(OUT, `matrix-${b}.json`), "utf8"));
    const keys = ["neg", "ovf", "spill", "clip", "edge", "gapR", "sbDoc", "sbMain"];
    let n = 0;
    A.forEach((x, i) => keys.forEach(k => { if (x[k] !== B[i][k]) { n++; console.log(`DIFF ${x.line} ${k} ${x[k]} -> ${B[i][k]}`); } }));
    console.log(`TOTAL-DIFF ${n}`);
    process.exit(n ? 1 : 0);
  }

  fs.mkdirSync(OUT, { recursive: true });
  const file = "file://" + DEMO + "#demo";
  const browser = await chromium.launch({ executablePath: chromePath(), headless: HEADLESS });
  const rows = [], bad = [];
  for (const [W, H] of SIZES) for (const skin of SKINS) for (const view of VIEWS) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
    const page = await ctx.newPage();
    await page.goto(file);
    await page.waitForTimeout(300);
    await page.evaluate(([s, v]) => { setSkin(s); setMode("light"); goto(v); }, [skin, view]);
    await page.waitForTimeout(180);
    const frames = await waitStable(page);
    const r = await page.evaluate(CHECK);
    const line = `${W}x${H} ${skin}/${view}`;
    rows.push({ line, frames, ...r });
    if (r.neg || r.ovf || r.spill || r.clip || r.edge || (r.gapR !== null && r.gapR < 0)) {
      bad.push(`${line}: frames=${frames} neg=${r.neg} ovf=${r.ovf} spill=${r.spill} clip=${r.clip} edge=${r.edge}(min ${r.edgeMin}) gapR=${r.gapR} sb=${r.sbMain} ${JSON.stringify(r.items.slice(0, 3))}`);
    }
    await ctx.close();
  }
  await browser.close();
  const dest = path.join(OUT, `matrix-${TAG}.json`);
  fs.writeFileSync(dest, JSON.stringify(rows, null, 1));
  console.log(`TAG ${TAG} headless=${HEADLESS} dpr=${DPR} TOTAL ${rows.length} BAD ${bad.length}`);
  console.log(bad.join("\n"));
  console.log(`-> ${dest}`);
  process.exit(bad.length ? 1 : 0);
})();
