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

/* 判据实现只有一份，在 DPP 仓库里（tools/parity/render/gap.mjs）。
   本探针不再内联一份：找不到就明说「edge 未校验」，不冒充通过。
   查找顺序：--engine <绝对路径> → $DPP_REPO → ~/.dpp/machine.json 的 repoPath（Windows 用 USERPROFILE）。 */
async function loadEngine() {
  const cands = [];
  const p = arg("engine", null);
  if (p) cands.push(p);
  if (process.env.DPP_REPO) cands.push(path.join(process.env.DPP_REPO, "tools/parity/render/gap.mjs"));
  for (const base of [process.env.HOME, process.env.USERPROFILE]) {
    if (!base) continue;
    try {
      const cfg = JSON.parse(fs.readFileSync(path.join(base, ".dpp", "machine.json"), "utf8").replace(/^\uFEFF/, ""));
      if (cfg.repoPath) cands.push(path.join(cfg.repoPath, "tools/parity/render/gap.mjs"));
    } catch (_) {}
  }
  for (const c of cands) {
    try {
      const m = await import("file://" + c);
      if (typeof m.scanEdges === "function") return { mod: m, from: c };
    } catch (_) {}
  }
  return { mod: null, from: null };
}

async function edgeOf(page, engine) {
  if (!engine.mod) return { edge: null, edgeMin: null, scanned: null, detail: [], skipped: "no-engine" };
  const container = ".view.active .card";
  // 判定只由 DPP 做（默认门槛来自 gap.mjs，本文件不写数字）。
  const judged = await engine.mod.scanEdges(page, { container });
  // 对账用：把门槛抬到不可能达到，让每个文字样本都进 edges，取全局最小余量。
  // 这一份只用来和旧实现比数，不参与判级。
  const all = await engine.mod.scanEdges(page, { container, minEdge: 1e9 });
  const mins = all.edges.map(x => Math.min(x.L, x.R === Infinity ? 1e9 : x.R));
  return {
    edge: judged.edges.length,
    edgeMin: mins.length ? Math.round(Math.min(...mins) * 10) / 10 : null,
    scanned: judged.scanned,
    detail: judged.edges.slice(0, 6).map(x => [x.el, x.text, x.L, x.R]),
  };
}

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
  /* 内容贴壁（content-edge）不在这里量：判据只有一份，实现在 DPP 的
     tools/parity/render/gap.mjs（scanEdges）。本文件在 node 侧调它，见 edgeOf()。
     曾经这里内联过一份同逻辑实现，等于第二份判据、阈值也跟着抄死（m < 6）。 */
  if (document.documentElement.scrollWidth > innerWidth + 1) out.ovf = document.documentElement.scrollWidth - innerWidth;
  return out;
};

(async () => {
  const ENGINE = await loadEngine();
  if (!ENGINE.mod) console.log("NOTE edge 未校验：没找到判据实现（--engine / $DPP_REPO / ~/.dpp/machine.json 都没指对 gap.mjs）");
  if (flag("diff")) {
    const [a, b] = [arg("diff", ""), argv[argv.indexOf("--diff") + 2]];
    const A = JSON.parse(fs.readFileSync(path.join(OUT, `matrix-${a}.json`), "utf8"));
    const B = JSON.parse(fs.readFileSync(path.join(OUT, `matrix-${b}.json`), "utf8"));
    const keys = ["neg", "ovf", "spill", "clip", "edge", "edgeMin", "gapR", "sbDoc", "sbMain"];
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
    const e = await edgeOf(page, ENGINE);
    r.edge = e.edge; r.edgeMin = e.edgeMin; r.edgeScanned = e.scanned; r.edgeDetail = e.detail;
    if (e.skipped) r.edgeSkipped = e.skipped;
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
