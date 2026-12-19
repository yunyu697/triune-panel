#!/usr/bin/env node
/**
 * 弹层几何自查（Triune Panel）
 *
 * 18 个弹层逐个真打开，mConfirm 走真实调用路径 ask()、mView 造 20 段长文本。
 * 判据：标题与正文不相交、正文与操作条不相交、弹层不越出视口、正文不横向溢出。
 * 注意：本产品弹层没有独立关闭按钮（靠遮罩 data-act=closeModal + 操作条取消），别把「没有 .mclose」当缺陷。
 *
 * 用法：
 *   node design/render-audit/probes/modals.cjs --tag modals
 *   node design/render-audit/probes/modals.cjs --tag fast --sizes 390x844 --skins base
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
const TAG = arg("tag", "modals");
const HEADLESS = flag("headless");
const SIZES = arg("sizes", "1024x768,390x844").split(",").map(s => s.split("x").map(Number));
const SKINS = arg("skins", "base,hig,m3,ant").split(",");
const MODALS = arg("modals", "mClient,mSaveCfg,mSaveTag,mInbound,mExport,mQR,mDest,mCheck,mDrift,mApply,mAdminPass,mSwitch,mVersions,mRollback,mMustChange,mHttps,mConfirm,mView").split(",");

function chromePath() {
  const cands = [
    arg("chrome", ""),
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
  ].filter(Boolean);
  const hit = cands.find(p => fs.existsSync(p));
  if (!hit) throw new Error("找不到 Chrome：用 --chrome <path> 指定");
  return hit;
}

const waitStable = page => page.evaluate(async () => {
  const t0 = performance.now();
  while (performance.now() - t0 < 3000) {
    if (!document.getAnimations().filter(a => a.playState === "running").length) break;
    await new Promise(r => setTimeout(r, 40));
  }
  const snap = () => { let s = ""; for (const e of document.querySelectorAll(".overlay.show *")) { const r = e.getBoundingClientRect(); s += r.left.toFixed(1) + "," + r.top.toFixed(1) + "," + r.width.toFixed(1) + "," + r.height.toFixed(1) + "|"; } return s; };
  let a = snap();
  for (let i = 0; i < 10; i++) { await new Promise(r => requestAnimationFrame(r)); const b = snap(); if (a === b) return i + 1; a = b; }
  return -1;
});

const CHECK = () => {
  const issues = [];
  const ov = document.querySelector(".overlay.show");
  if (!ov) return { issues: [["no-overlay"]], head: null, body: null, foot: null };
  const box = ov.querySelector(".modal");
  if (!box) return { issues: [["no-modal"]], head: null, body: null, foot: null };
  const R = e => e && e.getBoundingClientRect();
  const br = R(box);
  const head = box.querySelector(".mhead") || box.querySelector("h3");
  const body = box.querySelector(".mbody");
  const foot = box.querySelector(".foot");
  if (head && body && R(body).top < R(head).bottom - 0.5) issues.push(["body-over-head", Math.round(R(head).bottom - R(body).top)]);
  if (foot && body && R(body).bottom > R(foot).top + 0.5) issues.push(["body-over-foot", Math.round(R(body).bottom - R(foot).top)]);
  if (br.top < -1 || br.bottom > innerHeight + 1) issues.push(["outside-v", Math.round(br.top), Math.round(br.bottom), innerHeight]);
  if (br.left < -1 || br.right > innerWidth + 1) issues.push(["outside-h", Math.round(br.left), Math.round(br.right), innerWidth]);
  if (body && body.scrollWidth > body.clientWidth + 1) issues.push(["body-ovf-x", body.scrollWidth - body.clientWidth]);
  return {
    issues,
    head: head ? { h: Math.round(R(head).height) } : null,
    body: body ? { h: Math.round(R(body).height), sh: body.scrollHeight, ch: body.clientHeight } : null,
    foot: foot ? { h: Math.round(R(foot).height) } : null,
  };
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const file = "file://" + DEMO + "#demo";
  const browser = await chromium.launch({ executablePath: chromePath(), headless: HEADLESS });
  const rows = [], bad = [];
  for (const [W, H] of SIZES) for (const skin of SKINS) for (const id of MODALS) {
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    await page.goto(file);
    await page.waitForTimeout(280);
    await page.evaluate(([s, id]) => {
      setSkin(s); setMode("light"); goto("settings");
      if (id === "mConfirm") { ask("删除入站？", "该操作不可撤销，将同时移除关联用户。"); return; }
      if (id === "mView") { viewContent("修订详情", "---\n[a]\nx = 1\n[b]\ny = 2\n".repeat(20)); return; }
      openModal(id);
    }, [skin, id]);
    await page.waitForTimeout(160);
    const frames = await waitStable(page);
    const r = await page.evaluate(CHECK);
    rows.push({ W, H, skin, id, frames, ...r });
    if (r.issues.length) bad.push(`${W}x${H} ${skin}/${id} frames=${frames} ${JSON.stringify(r.issues)}`);
    await page.close();
  }
  await browser.close();
  const dest = path.join(OUT, `${TAG}.json`);
  fs.writeFileSync(dest, JSON.stringify(rows, null, 1));
  console.log(`MODAL headless=${HEADLESS} TOTAL ${rows.length} BAD ${bad.length}`);
  console.log(bad.join("\n"));
  console.log(`-> ${dest}`);
  process.exit(bad.length ? 1 : 0);
})();
