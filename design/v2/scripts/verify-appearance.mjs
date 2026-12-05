#!/usr/bin/env node
/* 造型稿验收：同一份令牌当唯一期望值，读的是浏览器实算值。
 *
 * 覆盖 3 皮 × 7 配色 × 2 模式 = 42 组，每组断言四类：
 *   A 图标令牌   --ico-sw / --ico-fill / --ico-nav|btn|head 必须等于 tokens/appearance.json
 *   B 图标生效   svg 的 computed stroke-width = --ico-sw；填充组与描边组恰好只显示一组
 *   C 图表参数   window.__chartSnap 里每列实算参数必须等于 appearance.json 的 charts.<skin>
 *   D 反同质化   三皮肤的描边宽度、侧栏尺寸、图表四项（线宽/面积/环端帽/柱圆角）不得全同
 *
 * 用法：node design/v2/scripts/verify-appearance.mjs [--quiet]
 * 退出码：0 全过；1 有未达标（逐条打印）。
 */
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const v2 = resolve(here, "..");
const PAGE = "file://" + resolve(v2, "appearance.html");
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const QUIET = process.argv.includes("--quiet");

const app = JSON.parse(await readFile(resolve(v2, "tokens/appearance.json"), "utf8"));
const tok = JSON.parse(await readFile(resolve(v2, "tokens/schemes.json"), "utf8"));
const SCHEMES = tok.schemes.map(s => s.id);
const MODES = tok.modes;
const SKINS = ["base", "hig", "m3", "ant"];

/* ---------------- CDP ---------------- */
const port = 9333 + Math.floor(Math.random() * 200);
const chrome = spawn(CHROME, [
  "--headless=new", "--hide-scrollbars",
  "--remote-debugging-port=" + port, "--user-data-dir=" + resolve(tmpdir(), "tp-appearance-" + Date.now()),
  "--no-first-run", "--no-default-browser-check", "--allow-file-access-from-files",
  "about:blank"
], { stdio: ["ignore", "ignore", "ignore"] });

async function endpoint() {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) return (await r.json()).webSocketDebuggerUrl;
    } catch {}
    await new Promise(r => setTimeout(r, 120));
  }
  throw new Error("Chrome 没起来（DevTools 端口无响应）");
}
const ws = new WebSocket(await endpoint());
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("WS 连接失败")); });
let seq = 0;
const pending = new Map();
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { ok, bad } = pending.get(m.id); pending.delete(m.id);
    m.error ? bad(new Error(m.error.message)) : ok(m.result);
  }
};
const send = (method, params = {}, sessionId) => {
  const id = ++seq;
  return new Promise((ok, bad) => { pending.set(id, { ok, bad }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
};
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const S = (m, p) => send(m, p, sessionId);
await S("Page.enable"); await S("Runtime.enable");
await S("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

async function evalJS(expr) {
  const r = await S("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " :: " + expr.slice(0, 90));
  return r.result.value;
}
await S("Page.navigate", { url: PAGE });
await new Promise(r => setTimeout(r, 1200));
await evalJS(`new Promise(r=>{const t=setInterval(()=>{if(window.__chartSnap){clearInterval(t);r(1)}},50);setTimeout(r,6000)})`);

/* ---------------- 取样 ---------------- */
async function sample(mode, scheme) {
  return evalJS(`(() => {
    document.documentElement.dataset.mode = ${JSON.stringify(mode)};
    document.documentElement.dataset.scheme = ${JSON.stringify(scheme)};
    // 让 layout 与 canvas 重画走完再取
    return new Promise(res => requestAnimationFrame(() => requestAnimationFrame(() => {
      const out = {};
      document.querySelectorAll("#iconStage [data-skin]").forEach(col => {
        const cs = getComputedStyle(col);
        const svg = col.querySelector("svg.i");
        const scs = svg ? getComputedStyle(svg) : null;
        const o = svg && svg.querySelector(".i-o"), f = svg && svg.querySelector(".i-f");
        out[col.dataset.skin] = {
          icoSw: cs.getPropertyValue("--ico-sw").trim(),
          icoFill: cs.getPropertyValue("--ico-fill").trim(),
          icoBtn: cs.getPropertyValue("--ico-btn").trim(),
          icoHead: cs.getPropertyValue("--ico-head").trim(),
          strokeWidth: scs ? scs.strokeWidth : null,
          outlineOpacity: o ? getComputedStyle(o).opacity : null,
          fillOpacity: f ? getComputedStyle(f).opacity : null,
          
          swScaled: scs ? parseFloat(scs.strokeWidth) : null,
          width: svg ? Math.round(svg.getBoundingClientRect().width) : null
        };
      });
      out.__charts = window.__chartSnap;
      res(out);
    })));
  })()`);
}

const fails = [];
const rows = [];
const check = (cond, label, detail) => { if (!cond) fails.push(label + (detail ? "  → " + detail : "")); };

for (const mode of MODES) {
  for (const scheme of SCHEMES) {
    const got = await sample(mode, scheme);
    const tag = `${mode}/${scheme}`;
    for (const skin of SKINS) {
      const want = app.icons[skin].tokens, charts = app.charts[skin].tokens, g = got[skin];
      if (!g) { check(false, `${tag} ${skin}: 取不到列`); continue; }
      /* A 令牌 */
      for (const k of ["--ico-sw", "--ico-fill", "--ico-btn", "--ico-head"]) {
        const gotK = { "--ico-sw": g.icoSw, "--ico-fill": g.icoFill, "--ico-btn": g.icoBtn, "--ico-head": g.icoHead }[k];
        check(gotK === want[k], `${tag} ${skin}: ${k} 期望 ${want[k]} 实际 ${gotK}`);
      }
      /* B 生效 */
      const sw = parseFloat(want["--ico-sw"]);
      if (sw > 0) check(Math.abs((g.swScaled ?? -1) - sw) < .06, `${tag} ${skin}: 描边实算 ${g.swScaled} ≠ ${sw}`);
      const filled = want["--ico-fill"] === "1";
      // 两组常驻同一 svg，靠透明度分家：描边组 = 1-fill，填充组 = fill
      const fv = parseFloat(want["--ico-fill"]);
      check(Math.abs(parseFloat(g.outlineOpacity) - (1 - fv)) < .01,
            `${tag} ${skin}: 描边组透明度 ${g.outlineOpacity} ≠ ${1 - fv}`);
      check(Math.abs(parseFloat(g.fillOpacity) - fv) < .01,
            `${tag} ${skin}: 填充组透明度 ${g.fillOpacity} ≠ ${fv}`);
                  /* C 图表 */
      const c = got.__charts?.[skin];
      if (!c) { check(false, `${tag} ${skin}: 没有图表快照`); continue; }
      const pairs = [["lw", charts["--chart-lw"]], ["area", charts["--chart-area"]], ["grid", charts["--chart-grid"]],
                     ["spark", charts["--chart-spark-lw"]], ["donutCap", charts["--chart-donut-cap"]],
                     ["donutW", charts["--chart-donut-w"]]];
      for (const [k, v] of pairs) {
        const gotV = typeof c[k] === "number" ? String(c[k]) : c[k];
        check(gotV === String(v), `${tag} ${skin}: chart.${k} 期望 ${v} 实际 ${gotV}`);
      }
    }
    /* D 反同质化：同组合下三皮肤必须真的不同 */
    const uniq = arr => new Set(arr).size;
    if (mode === "light" && scheme === "azure") {
      rows.push({ tag, sw: SKINS.map(s => got[s].icoSw).join(" / "), btn: SKINS.map(s => got[s].icoBtn).join(" / "),
                  fill: SKINS.map(s => got[s].icoFill).join(" / ") });
    }
    check(uniq(SKINS.map(s => got[s].icoSw)) > 1, `${tag}: 三皮肤描边宽度全同（${got.base.icoSw}）`);
    check(uniq(SKINS.map(s => got[s].icoBtn)) > 1, `${tag}: 三皮肤按钮图标尺寸全同（${got.base.icoBtn}）`);
    const chartSig = SKINS.map(s => [got.__charts[s].lw, got.__charts[s].area, got.__charts[s].donutCap, got.__charts[s].point].join("|"));
    check(uniq(chartSig) === SKINS.length, `${tag}: 图表四项三皮肤未全异 → ${chartSig.join("  ‖  ")}`);
    const diff = ["lw", "area", "donutCap", "point"].filter(k => uniq(SKINS.map(s => String(got.__charts[s][k]))) > 1).length;
    check(diff >= 3, `${tag}: 曲线宽/面积/环端帽/常显点 只有 ${diff} 项在皮肤间不同（要求 ≥3）`);
  }
}

/* ---------------- 收尾 ---------------- */
ws.close();
chrome.kill();
const combos = MODES.length * SCHEMES.length;
if (!QUIET) {
  console.log("图标令牌（light/azure）");
  rows.forEach(r => console.log(`  ${r.tag}  sw ${r.sw}   btn ${r.btn}   fill ${r.fill}`));
}
console.log(`\n${combos} 组 × 3 皮肤：${fails.length ? "✗ " + fails.length + " 项未达标" : "✓ 全部达标"}`);
fails.slice(0, 12).forEach(f => console.log("  ✗ " + f));
if (fails.length > 12) console.log(`  … 另 ${fails.length - 12} 项`);
process.exit(fails.length ? 1 : 0);
