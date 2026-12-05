#!/usr/bin/env node
/* 形状与节奏验收：三套皮肤各自按 tokens/shape.json 出几何，且互不相同。
   1) 逐皮肤实测（导航行/按钮/输入/卡片/弹窗/命令条）与令牌一致；
   2) 用户级圆角是乘数（sharp 0.6 / soft 1.32），密度不碰圆角；
   3) 三皮肤在 7 个维度上至少 4 个不同，否则判「共用骨架换色」；
   4) 皮肤源文件里不许再有 calc(var(--r…) + N) 这种打补丁写法。
*/
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { tmpdir } from "node:os";

const root = resolve(import.meta.dirname, "../../..");
const TOK = JSON.parse(readFileSync(resolve(root, "design/v2/tokens/shape.json"), "utf8"));
const SKINS = ["base", "hig", "m3", "ant"];
const fails = [];

/* ---- 静态检查 1：皮肤源码不许用基准圆角打补丁 ---- */
for (const f of ["base.css", "hig.css", "m3.css", "ant.css"]) {
  const css = readFileSync(resolve(root, "design/v2/skins", f), "utf8");
  const naked = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const hits = naked.split("\n").filter(l => l.includes("calc(var(--r"));
  if (hits.length) fails.push(`${f}: 仍有 ${hits.length} 处 calc(var(--r…)) 补丁`);
}

/* ---- 起一个 headless Chrome 量实算值 ---- */
const port = 9900 + Math.floor(Math.random() * 80);
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ["--headless=new", "--hide-scrollbars", "--remote-debugging-port=" + port,
   "--user-data-dir=" + resolve(tmpdir(), "tp-shape-" + Date.now()), "--no-first-run",
   "--allow-file-access-from-files", "about:blank"], { stdio: "ignore" });
async function endpoint() {
  for (let i = 0; i < 150; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) return (await r.json()).webSocketDebuggerUrl; } catch {}
    await new Promise(r => setTimeout(r, 120));
  }
  throw new Error("chrome 起不来");
}
const ws = new WebSocket(await endpoint());
await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
let seq = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.bad(new Error(m.error.message)) : p.ok(m.result); } };
const send = (method, params = {}, sessionId) => new Promise((ok, bad) => { const id = ++seq; pend.set(id, { ok, bad }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const S = (m, p) => send(m, p, sessionId);
await S("Page.enable"); await S("Runtime.enable");
await S("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
await S("Page.navigate", { url: "file://" + resolve(root, "demo.html") });
await new Promise(r => setTimeout(r, 1800));
const ev = async expr => (await S("Runtime.evaluate", { expression: expr, returnByValue: true })).result.value;

const probe = (skin, radius = "default", density = "comfortable") => ev(`(() => {
  /* 皮肤切换会触发 box-shadow 的过渡：不改判据，但必须先把过渡关掉，
     否则读到的是过渡起点（原版的 elev-1），会误判成「HIG 还带阴影」。 */
  if (!document.getElementById("__notrans")) {
    const st = document.createElement("style");
    st.id = "__notrans";
    st.textContent = "*,*::before,*::after{transition:none!important;animation:none!important}";
    document.head.appendChild(st);
  }
  const h = document.documentElement;
  h.dataset.skin = "${skin}"; h.dataset.radius = "${radius}"; h.dataset.density = "${density}";
  const px = v => parseFloat(v) || 0;
  const cs = el => getComputedStyle(el);
  const nav = [...document.querySelectorAll(".nav-item")].find(e => e.getBoundingClientRect().width > 0);
  // KPI 卡已收进「更多数据」折叠区，默认 hidden、宽度为 0；
  // 这里量的是卡片形状令牌，不是可见性，所以直接取节点，不按宽度过滤。
  const kpi = document.querySelector(".kpi");
  const cmd = document.querySelector(".cmdbar");
  const host = document.querySelector("#v-overview") || document.body;
  // 探针元素：不进视线，只用来读按钮/输入/弹窗几何
  const stage = document.createElement("div");
  stage.style.cssText = "position:absolute;left:-9999px;top:0";
  stage.innerHTML = '<button class="btn primary">x</button><input class="input"><div class="modal"></div>';
  host.appendChild(stage);
  const btn = stage.querySelector(".btn"), input = stage.querySelector(".input"), modal = stage.querySelector(".modal");
  const out = {
    navH: Math.round(nav.getBoundingClientRect().height),
    navR: px(cs(nav).borderTopLeftRadius),
    // 导航指示器（M3 轨道：项自身无圆角，选中是图标后面那枚胶囊）
    navIndR: px(getComputedStyle(nav, "::after").borderTopLeftRadius),
    btnH: Math.round(btn.getBoundingClientRect().height),
    btnR: px(cs(btn).borderTopLeftRadius),
    inputH: Math.round(input.getBoundingClientRect().height),
    inputR: px(cs(input).borderTopLeftRadius),
    cardR: px(cs(kpi).borderTopLeftRadius),
    cardPad: Math.round(px(cs(kpi).paddingTop)),
    dialogR: px(cs(modal).borderTopLeftRadius),
    cmdR: px(cs(cmd).borderTopLeftRadius),
    cmdH: Math.round(cmd.getBoundingClientRect().height),
    sideW: Math.round(document.querySelector("#app .side").getBoundingClientRect().width),
    cardShadow: cs(document.querySelector("#workbench > .wb-card")).boxShadow, dbg:(()=>{const e=document.querySelector("#workbench > .wb-card");return [document.documentElement.dataset.skin,e&&e.className,cs(e).borderRadius];})()
  };
  stage.remove();
  return out;
})()`);

const got = {};
for (const skin of SKINS) {
  const spec = TOK.shapes[skin];
  const m = got[skin] = await probe(skin);
  const want = { navH: spec.navH, navR: spec.structure.navR ?? spec.nav, navIndR: spec.structure.indR ?? 0,
                 btnH: spec.btnH, btnR: spec.btn, inputH: spec.inputH,
                 inputR: spec.input, cardR: spec.card, cardPad: Math.round(spec.padCard * TOK.userAxes.density.comfortable), dialogR: spec.dialog,
                 cmdR: spec.structure.barR, cmdH: spec.structure.barH, sideW: spec.structure.sideW };
  for (const k of Object.keys(want)) {
    if (Math.abs(m[k] - want[k]) > 1) fails.push(`${skin}.${k}: 实测 ${m[k]} ≠ 令牌 ${want[k]}`);
  }
}

/* 骨架形态：三套的层级手段不同，不能都靠阴影 */
for (const skin of SKINS) {
  const c = TOK.shapes[skin].structure.container;
  const has = got[skin].cardShadow !== "none";
  if (c === "cards" && !has) fails.push(`${skin}: 文件面板应靠边框+阴影分层，实测无阴影`);
  if (c !== "cards" && has) fails.push(`${skin}: ${c} 容器不应带阴影（实测 ${got[skin].cardShadow}）`);
}

/* 圆角是乘数：sharp 0.6、soft 1.32（全圆角元素按比例仍然是胶囊，单独放行 999） */
for (const skin of SKINS) {
  const base = TOK.shapes[skin];
  for (const [r, f] of [["sharp", TOK.userAxes.radius.sharp], ["soft", TOK.userAxes.radius.soft]]) {
    const m = await probe(skin, r);
    const baseNavR = base.structure.navR ?? base.nav;
    if (baseNavR !== 999) {
      const want = Math.round(baseNavR * f);
      if (Math.abs(m.navR - want) > 2) fails.push(`${skin} radius=${r}: 导航圆角 ${m.navR} ≠ ${want}`);
    }
    if (m.navH !== base.navH) fails.push(`${skin} radius=${r}: 圆角轴不应改行高（${m.navH} vs ${base.navH}）`);
  }
  const c = await probe(skin, "default", "compact");
  if (c.navR !== (base.structure.navR ?? base.nav)) fails.push(`${skin} density=compact: 密度轴不应改圆角（${c.navR} vs ${base.structure.navR ?? base.nav}）`);
  if (c.cardPad >= Math.round(TOK.shapes[skin].padCard * TOK.userAxes.density.comfortable)) fails.push(`${skin} density=compact: 卡片内距没有收紧`);
}

/* 三皮肤必须真的不同：7 维里至少 4 维有差异 */
const dims = ["navH", "navR", "btnH", "btnR", "inputH", "cardR", "dialogR"];
const differing = dims.filter(d => new Set(SKINS.map(s => got[s][d])).size > 1);
if (differing.length < 4) fails.push(`三皮肤只差 ${differing.length} 维（${differing.join(",")}），判共用骨架`);

chrome.kill();
console.log(JSON.stringify(got, null, 2));
console.log(`\n差异维度 ${differing.length}/${dims.length}: ${differing.join(", ")}`);
if (fails.length) { console.log("\n✗ 失败 " + fails.length); fails.forEach(f => console.log("  - " + f)); process.exit(1); }
console.log("\n✓ 形状验收全过");
