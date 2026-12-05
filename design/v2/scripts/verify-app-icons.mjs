#!/usr/bin/env node
/* 真实界面验收：图标与图表的造型必须由皮肤令牌驱动（DPP-1.0 §7.1）。
 *
 * 与 verify-appearance.mjs 的区别：那边验「稿」，这边验「实现」——
 * 读的是 internal/webui 打包出来的 demo.html，断言的是浏览器里真算出来的值。
 *
 * 断言（每皮肤 × 亮/暗）：
 *   A 描边组 stroke-width 实算 = --ico-sw；填充组/描边组透明度 = fill / 1-fill
 *   B [data-sz=btn] 的宽高 = --ico-btn，[data-sz=head] = --ico-head
 *   C 导航图标（JS 生成）同样带双组，stroke 跟随令牌
 *   D 图表 canvas.__params 等于 appearance.json 的 charts.<skin>
 *   E 反同质化：三皮肤描边宽度、按钮尺寸、图表线宽不得全同
 */
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const v2 = resolve(here, "..");
const root = resolve(v2, "../..");
const PAGE = "file://" + resolve(root, "demo.html");
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const QUIET = process.argv.includes("--quiet");

const app = JSON.parse(await readFile(resolve(v2, "tokens/appearance.json"), "utf8"));
const SKINS = ["base", "hig", "m3", "ant"];
const MODES = ["light", "dark"];

const port = 9600 + Math.floor(Math.random() * 300);
const chrome = spawn(CHROME, [
  "--headless=new", "--hide-scrollbars", "--remote-debugging-port=" + port,
  "--user-data-dir=" + resolve(tmpdir(), "tp-appcheck-" + Date.now()),
  "--no-first-run", "--no-default-browser-check", "--allow-file-access-from-files", "about:blank"
], { stdio: ["ignore", "ignore", "ignore"] });

async function endpoint() {
  for (let i = 0; i < 150; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) return (await r.json()).webSocketDebuggerUrl; } catch {}
    await new Promise(r => setTimeout(r, 120));
  }
  throw new Error("Chrome 没起来");
}
const ws = new WebSocket(await endpoint());
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("WS 失败")); });
let seq = 0; const pending = new Map();
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const { ok, bad } = pending.get(m.id); pending.delete(m.id); m.error ? bad(new Error(m.error.message)) : ok(m.result); }
};
const send = (method, params = {}, sessionId) => new Promise((ok, bad) => { const id = ++seq; pending.set(id, { ok, bad }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const S = (m, p) => send(m, p, sessionId);
await S("Page.enable"); await S("Runtime.enable");
await S("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
async function evalJS(expr) {
  const r = await S("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " :: " + expr.slice(0, 80));
  return r.result.value;
}
await S("Page.navigate", { url: PAGE });
await new Promise(r => setTimeout(r, 1800));

async function sample(mode, skin) {
  return evalJS(`(() => {
    document.documentElement.dataset.mode = ${JSON.stringify(mode)};
    document.documentElement.dataset.skin = ${JSON.stringify(skin)};
    return new Promise(res => requestAnimationFrame(() => requestAnimationFrame(() => {
      const col = getComputedStyle(document.documentElement);
      // 换皮后必须重画，否则拿到的是上一皮留在 canvas 里的旧参数
      try { if (typeof drawOverviewChart === "function") drawOverviewChart(); } catch (e) {}
      try { if (typeof renderDonut === "function") renderDonut(); } catch (e) {}
      const pick = sel => [...document.querySelectorAll(sel)].find(e => e.getBoundingClientRect().width > 0) || null;
      const one = (el) => {
        if (!el) return null;
        const cs = getComputedStyle(el);
        const o = el.querySelector(".i-o"), f = el.querySelector(".i-f");
        const r = el.getBoundingClientRect();
        return { sw: parseFloat(cs.strokeWidth), w: Math.round(r.width), h: Math.round(r.height),
                 oOp: o ? parseFloat(getComputedStyle(o).opacity) : null,
                 fOp: f ? parseFloat(getComputedStyle(f).opacity) : null,
                 hasFill: !!(f && f.querySelector("path")) };
      };
      // 尺寸档用探针量：真正用到 head 档的图标都在隐藏视图里，量不到 rect
      const probe = (sz) => {
        const el = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        el.setAttribute("class", "i"); el.setAttribute("viewBox", "0 0 24 24");
        if (sz) el.setAttribute("data-sz", sz);
        document.body.appendChild(el);
        const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
        const out = { w: Math.round(r.width), h: Math.round(r.height), sw: parseFloat(cs.strokeWidth) };
        el.remove(); return out;
      };
      const charts = {};
      document.querySelectorAll("canvas").forEach(cv => { if (cv.__params) charts[cv.id || "canvas"] = cv.__params; });
      res({ tok: { sw: col.getPropertyValue("--ico-sw").trim(), btn: col.getPropertyValue("--ico-btn").trim(),
                   head: col.getPropertyValue("--ico-head").trim(), fill: col.getPropertyValue("--ico-fill").trim(),
                   lw: col.getPropertyValue("--chart-lw").trim() },
            btn: probe("btn"), head: probe("head"),
            btnEl: one(pick('.i[data-sz="btn"]')),
            nav: one(pick('.nav-item .i') || pick('.i[data-ms]')),
            charts });
    })));
  })()`);
}

const fails = [];
const check = (c, l, d) => { if (!c) fails.push(l + (d ? "  → " + d : "")); };
const sig = {};

for (const mode of MODES) for (const skin of SKINS) {
  const g = await sample(mode, skin);
  const tag = `${mode}/${skin}`;
  const want = app.icons[skin].tokens, wantC = app.charts[skin].tokens;
  check(g.tok.sw === String(want["--ico-sw"]), `${tag}: --ico-sw ${g.tok.sw} ≠ ${want["--ico-sw"]}`);
  check(g.tok.fill === String(want["--ico-fill"]), `${tag}: --ico-fill ${g.tok.fill} ≠ ${want["--ico-fill"]}`);

  const sw = parseFloat(want["--ico-sw"]), fv = parseFloat(want["--ico-fill"]);
  for (const [name, el] of [["按钮图标", g.btnEl], ["导航图标", g.nav]]) {
    if (!el) { check(false, `${tag}: 没找到${name}`); continue; }
    if (sw > 0) check(Math.abs(el.sw - sw) < .06, `${tag} ${name}: 描边 ${el.sw} ≠ ${sw}`);
    check(Math.abs(el.oOp - (1 - fv)) < .02, `${tag} ${name}: 描边组透明度 ${el.oOp} ≠ ${1 - fv}`);
    check(Math.abs(el.fOp - fv) < .02, `${tag} ${name}: 填充组透明度 ${el.fOp} ≠ ${fv}`);
    check(el.hasFill, `${tag} ${name}: 没有填充字形`);
  }
  check(Math.abs(g.btn.w - parseFloat(want["--ico-btn"])) <= 1, `${tag}: 按钮图标宽 ${g.btn.w} ≠ --ico-btn ${want["--ico-btn"]}`);
  check(Math.abs(g.head.w - parseFloat(want["--ico-head"])) <= 1, `${tag}: 页头图标宽 ${g.head.w} ≠ --ico-head ${want["--ico-head"]}`);

  // D 图表：有几个 canvas 就核几个（趋势/spark/环），字段名按各画布自己的快照
  const cs = Object.entries(g.charts);
  check(cs.length > 0, `${tag}: 没拿到任何图表快照`);
  let sawFlow = false;
  for (const [id, p] of cs) {
    if ("lw" in p) { sawFlow = true;
      check(Math.abs(p.lw - parseFloat(wantC["--chart-lw"])) < .01, `${tag} ${id}: 线宽 ${p.lw} ≠ ${wantC["--chart-lw"]}`);
      check(p.grid === wantC["--chart-grid"], `${tag} ${id}: 网格 ${p.grid} ≠ ${wantC["--chart-grid"]}`);
      check(Math.abs(p.area - parseFloat(wantC["--chart-area"])) < .01, `${tag} ${id}: 面积 ${p.area} ≠ ${wantC["--chart-area"]}`);
    }
    if ("cap" in p && p.w) check(String(p.cap) === wantC["--chart-donut-cap"], `${tag} ${id}: 环端帽 ${p.cap} ≠ ${wantC["--chart-donut-cap"]}`);
  }
  check(sawFlow, `${tag}: 没找到趋势图快照（__params 未写）`);

  if (mode === "light") sig[skin] = { sw: g.tok.sw, btn: g.btn.w, lw: g.tok.lw, grid: cs.map(([, p]) => p.grid || "").join(",") };
}

/* E 反同质化 */
const uniq = a => new Set(a).size;
check(uniq(SKINS.map(s => sig[s]?.sw)) > 1, "三皮肤描边宽度全同");
check(uniq(SKINS.map(s => sig[s]?.btn)) > 1, "三皮肤按钮图标尺寸全同");
check(uniq(SKINS.map(s => sig[s]?.lw)) > 1, "三皮肤图表线宽全同");

chrome.kill();
if (fails.length) {
  console.log(`✗ ${fails.length} 项未达标：`);
  fails.forEach(f => console.log("  " + f));
  process.exit(1);
}
if (!QUIET) {
  console.log("实现侧取样（亮色）：");
  SKINS.forEach(s => console.log(`  ${s.padEnd(4)} sw ${sig[s].sw}  按钮 ${sig[s].btn}px  线宽 ${sig[s].lw}  网格 ${sig[s].grid}`));
}
console.log(`✓ ${MODES.length * SKINS.length} 组：真实界面图标与图表全部跟随皮肤令牌`);
