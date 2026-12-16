#!/usr/bin/env node
/* 对稿门禁（E 组）：把《界面设计.html》里写死的页型 / 段型 / 列定义变成断言。
 *
 * 为什么单独一个脚本：verify.mjs 只管令牌与皮肤（换肤全绿也会页面结构全错），
 * 上一轮就是这样把「换皮」当成「落地」交出去的。这一组只回答一件事：
 * 页面上到底有没有稿里写的那套结构。
 *
 * 期望值全部来自稿，出处写在每条 note 里（design-baseline/v3/界面设计.html 行号）。
 * 用法：node scripts/verify-copy.mjs [--shots <dir>] [--json <file>]
 * 退出码：有任一断言失败 = 1。
 */
import { spawn } from "node:child_process";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, resolve, extname } from "node:path";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const v2 = resolve(here, "..");
const repo = resolve(v2, "..", "..");
const WEBUI = resolve(repo, "internal/webui");

/* index.html 里引的是绝对路径 /assets/app.js，file:// 直接读不到（脚本根本不跑，
 * 页面停在登录页，上一版就是这么量到一堆空数组的假结果）。所以起一个只读的
 * 本地静态服务，把 /assets/* 映射回 internal/webui/*，量的是真正会发布的那份。 */
const MIME = { ".html": "text/html;charset=utf-8", ".js": "text/javascript;charset=utf-8", ".css": "text/css;charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  const p = decodeURIComponent(req.url.split("?")[0].split("#")[0]);
  const rel = p === "/" || p === "" ? "index.html" : p.replace(/^\/assets\//, "").replace(/^\//, "");
  try {
    const buf = await readFile(resolve(WEBUI, rel));
    res.writeHead(200, { "Content-Type": MIME[extname(rel)] || "application/octet-stream" });
    res.end(buf);
  } catch { res.writeHead(404); res.end("404"); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const APP = `http://127.0.0.1:${server.address().port}/index.html#demo`;
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const args = process.argv.slice(2);
const SHOTS = (args.find(a => a.startsWith("--shots")) || "").split("=")[1] || args[args.indexOf("--shots") + 1];
const JSON_OUT = (args.find(a => a.startsWith("--json")) || "").split("=")[1] || args[args.indexOf("--json") + 1];

/* ---------------- CDP（与 verify.mjs 同款，够用即可） ---------------- */
const port = 9533 + Math.floor(Math.random() * 200);
const profile = resolve(tmpdir(), "tp-copy-" + Date.now());
const chrome = spawn(CHROME, [
  "--headless=new", "--hide-scrollbars", "--force-device-scale-factor=2",
  "--remote-debugging-port=" + port, "--user-data-dir=" + profile,
  "--no-first-run", "--no-default-browser-check", "--allow-file-access-from-files",
  "about:blank",
], { stdio: ["ignore", "ignore", "ignore"] });

async function endpoint() {
  for (let i = 0; i < 150; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) return (await r.json()).webSocketDebuggerUrl;
    } catch {}
    await new Promise(r => setTimeout(r, 120));
  }
  throw new Error("Chrome 没起来");
}
const ws = new WebSocket(await endpoint());
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("WS 失败")); });
let seq = 0;
const pending = new Map();
let onEvent = null;
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const { ok, bad } = pending.get(m.id); pending.delete(m.id); m.error ? bad(new Error(m.error.message)) : ok(m.result); }
  else if (m.method) { if (typeof onEvent === "function") onEvent(m); }
};
const send = (method, params = {}, sessionId) => new Promise((ok, bad) => {
  const id = ++seq; pending.set(id, { ok, bad }); ws.send(JSON.stringify({ id, method, params, sessionId }));
});
// 页面里的 console / 未捕获异常必须能看见：所有断言都在量 DOM，
// 一旦脚本 parse 失败或某段被 catch 吞掉，DOM 只是「空着」，断言报的是
// 「元素缺失」，查起来会往 HTML 上找，实际错在 JS。
const pageLog = [];
function watchPage(sessionId) {
  return m => {
    if (m.method === "Runtime.consoleAPICalled" && m.params.type !== "log") {
      pageLog.push(m.params.type + ": " + m.params.args.map(a => a.value ?? a.description ?? a.type).join(" "));
    }
    if (m.method === "Runtime.exceptionThrown") {
      pageLog.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    }
  };
}
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const S = (m, p) => send(m, p, sessionId);
await S("Page.enable"); await S("Runtime.enable");
onEvent = watchPage(sessionId);
// 稿是按 1600 视口给的页宽（侧栏 240 + 内容 1280 + 页边距），量宽必须同视口，否则断的是视口不是设计
await S("Emulation.setDeviceMetricsOverride", { width: 1600, height: 1000, deviceScaleFactor: 2, mobile: false });
await S("Page.addScriptToEvaluateOnNewDocument", {
  source: `try{localStorage.setItem("triune_token","copy-demo");localStorage.setItem("triune_user","admin");localStorage.setItem("triune_role","owner");localStorage.setItem("triune_mode","light");}catch(e){}`,
});
async function evalJS(expr) {
  const r = await S("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails) + " :: " + expr.slice(0, 70));
  return r.result.value;
}
async function openView(view) {
  // 走真实路径：点侧栏那一条，而不是写 localStorage 猜键名（上一版就是这么量到空数组的）
  await S("Page.navigate", { url: APP });
  await new Promise(r => setTimeout(r, 500));
  await S("Page.reload", {});
  await new Promise(r => setTimeout(r, 800));
  await evalJS(`new Promise(r=>{let n=0;const t=setInterval(()=>{
    const b=document.querySelector('#nav button[data-v="${view}"]');
    if(b){clearInterval(t);b.click();setTimeout(()=>r(1),300)}else if(++n>60){clearInterval(t);r(0)}},60)})`);
  await evalJS(`new Promise(r=>setTimeout(r,600))`);
}
async function shot(name) {
  if (!SHOTS) return;
  const { data } = await S("Page.captureScreenshot", { format: "png" });
  await mkdir(SHOTS, { recursive: true });
  await writeFile(resolve(SHOTS, name + ".png"), Buffer.from(data, "base64"));
}

/* ---------------- 断言工具 ---------------- */
const results = [];
function assert(id, ok, note, detail) {
  results.push({ id, ok: !!ok, note, detail: detail ?? "" });
  console.log(`${ok ? "PASS" : "FAIL"} ${id} ${note}${detail ? " · " + detail : ""}`);
}

/* ---------------- 09 设置：设置型 · 段导航 180 + 列表段吃满（稿 720、724–729、789–795） ---------------- */
await openView("settings");
const s09 = await evalJS(`(()=>{
  const view = document.querySelector("#v-settings");
  const r = e => e ? e.getBoundingClientRect() : null;
  const sub = view.querySelector(".subnav");
  const navs = sub ? [...sub.querySelectorAll("a,button")] : [];
  /* 只看段内「直接子块」：三条策略卡按 24 三等分，它们的左缘本来就不同
     （稿 777–782），拿它们算对齐会把稿的正确做法判成错。 */
  const cards = [...view.querySelectorAll(".set-body > *")].filter(c => r(c).height > 0);
  /* 包裹层（.need-admin/.need-owner）自己没有 data-sect，段归属要按「里面看得见的那张卡」
     判断；用第一个 [data-sect] 会在包裹层跨多段时读错（上一版就是读到 prefs）。 */
  const sectOf = c => {
    if (c.dataset.sect) return c.dataset.sect;
    const inner = [...c.querySelectorAll("[data-sect]")].find(x => r(x).height > 0);
    return inner ? inner.dataset.sect : "";
  };
  const visibleSects = [...new Set(cards.map(sectOf).filter(Boolean))];
  const saves = [...view.querySelectorAll("button")].filter(b => /保存/.test(b.textContent) && r(b).height > 0);
  const kvBar = view.querySelector("[data-accountbar]");
  const admHead = [...view.querySelectorAll("table")].map(t => [...t.querySelectorAll("th")].length);
  const cardXs = cards.map(c => Math.round(r(c).left));
  return {
    hasSubnav: !!sub, subnavW: sub ? Math.round(r(sub).width) : 0,
    navTexts: navs.map(n => n.textContent.trim()),
    visibleSects, cardCount: cards.length,
    saveCount: saves.length,
    hasAccountBar: !!kvBar,
    accountKv: kvBar ? [...kvBar.querySelectorAll("[data-kv]")].map(k => k.dataset.kv) : [],
    tableCols: admHead,
    lefts: [...new Set(cardXs)],
    viewW: Math.round(r(view).width),
  };
})()`);
assert("E9.1", s09.hasSubnav && Math.abs(s09.subnavW - 180) <= 2, "设置页段导航 180", `实测 ${s09.subnavW}px（稿 720/724）`);
assert("E9.2", ["账号与安全", "偏好", "通知", "排障"].every(t => s09.navTexts.includes(t)), "四段齐：账号与安全 / 偏好 / 通知 / 排障", s09.navTexts.join(" / "));
assert("E9.3", s09.visibleSects.length === 1, "当前段独占：同一屏只出现一个段的内容", `可见段 ${JSON.stringify(s09.visibleSects)}`);
assert("E9.4", s09.saveCount === 0, "账号与安全段无保存条（稿 792）", `可见保存按钮 ${s09.saveCount} 个`);
assert("E9.5", s09.hasAccountBar && ["当前账号", "角色", "两步验证", "活跃会话", "上次登录"].every(k => s09.accountKv.includes(k)), "账号条常驻，五个字段齐（稿 735–739）", s09.accountKv.join(","));
assert("E9.6", s09.tableCols.includes(6), "管理员表 6 列（含两步验证，稿 750）", `各表列数 ${JSON.stringify(s09.tableCols)}`);
assert("E9.7", s09.lefts.length === 1, "段内各卡左缘同一套数（稿 794）", `左缘 ${JSON.stringify(s09.lefts)}`);
await shot("09-settings");

/* ---------------- 01 概览：概览型 · 1280 · 只读 + 快捷动作（稿 241、244–253、254–314、318–319） ---------------- */
await openView("overview");
const s01 = await evalJS(`(()=>{
  const r = e => e ? e.getBoundingClientRect() : null;
  const view = document.querySelector("#v-overview");
  const alert = view.querySelector("[data-ov-alert]");
  const acts = [...view.querySelectorAll("[data-ov-act]")].map(b => b.textContent.trim());
  const pair = [...view.querySelectorAll("[data-ov-card]")];
  const rects = pair.map(c => r(c)).filter(Boolean);
  const rings = view.querySelectorAll(".rings").length;
  const content = view.querySelector(".content, main, #main") || view;
  const inner = view.querySelector("[data-ov-inner]") || content;
  const alertVisible = !!alert && !alert.hidden && r(alert).height > 0;
  return {
    hasAlert: alertVisible, alertBeforeCards: alert && pair[0] ? alert.compareDocumentPosition(pair[0]) & 4 ? true : false : false,
    acts, pairCount: rects.length,
    sameW: rects.length === 2 ? Math.abs(rects[0].width - rects[1].width) : -1,
    sameH: rects.length === 2 ? Math.abs(rects[0].height - rects[1].height) : -1,
    rings, innerW: Math.round(r(inner).width),
    hasMore: !!view.querySelector("#wbMore, [data-more]"),
  };
})()`);
assert("E1.1", s01.hasAlert && s01.alertBeforeCards, "修订提示条在首屏最上、真有内容时可见（稿 244–247）", s01.hasAlert ? "在卡之上" : "不可见或缺失");
assert("E1.2", ["应用全部修订", "重启内核", "测速", "新建备份"].every(t => s01.acts.some(a => a.includes(t))), "四个快捷动作一行（稿 248–253）", s01.acts.join(" / "));
assert("E1.3", s01.pairCount === 2 && s01.sameW <= 1 && s01.sameH <= 1, "双卡 1:1 且等高（稿 254–310、319）", `宽差 ${s01.sameW} 高差 ${s01.sameH}`);
assert("E1.4", s01.rings === 0, "不做圆环 KPI 大屏（稿 318）", `圆环组 ${s01.rings}`);
// 内容宽与「更多数据」两条是概览的宽度契约与披露层入口：清临时探针时被误删过一次，
// 少这两条等于概览只验了「有没有卡」、没验「卡多宽、下面还有没有出口」。
assert("E1.5", s01.innerW > 0 && Math.abs(s01.innerW - 1280) <= 1, "内容宽 1280（稿 319）", s01.innerW > 0 ? `实测 ${s01.innerW}px` : "没量到");
assert("E1.6", s01.hasMore, "底部更多数据折叠条（稿 311–314）");
await shot("01-overview");
/* ---------------- 02 入站：列表型 · 1000 · 页签一层（稿 324、326–334、336–358、359–366） ---------------- */
await openView("inbounds");
const s02 = await evalJS(`(()=>{
  const r = e => e ? e.getBoundingClientRect() : null;
  const view = document.querySelector("#v-inbounds");
  const tabs = [...view.querySelectorAll(".tabs a, .tabs button, [role=tab]")];
  const tabCounts = tabs.map(t => (t.querySelector(".c") ? t.querySelector(".c").textContent.trim() : ""));
  const toolbar = view.querySelector("[data-list-toolbar]");
  const tbTexts = toolbar ? [...toolbar.querySelectorAll("input,button,select,a")].map(e => (e.textContent||e.placeholder||"").trim()) : [];
  const table = view.querySelector("table");
  const cols = table ? [...table.querySelectorAll("tr:first-child th")].length : 0;
  const foot = view.querySelector("[data-list-foot]");
  const card = view.querySelector("table") ? view.querySelector("table").closest(".card") : null;
  const inner = view.querySelector("[data-list-inner]") || view;
  const cardRect = r(card), viewRect = r(view.querySelector(".view-inner") || view);
  return {
    tabCount: tabs.length, tabCounts,
    hasToolbar: !!toolbar, toolbarTexts: tbTexts.join(" | "),
    cols, hasFoot: !!foot, footText: foot ? foot.textContent.trim() : "",
    innerW: Math.round(r(inner).width),
    // 稿里页脚在卡片之外：贴底的是页脚，不是卡片
    cardBottomGap: (() => { const last = view.querySelector("[data-list-foot]") || card;
      const lr = r(last); return lr && viewRect ? Math.round(viewRect.bottom - lr.bottom) : -1; })(),
  };
})()`);
assert("E2.1", s02.tabCounts.length >= 2 && s02.tabCounts.every(t => /^\d+$/.test(t)), "两个页签都带数字计数（稿 326–328）", JSON.stringify(s02.tabCounts));
assert("E2.2", s02.hasToolbar && /搜索/.test(s02.toolbarTexts) && /协议/.test(s02.toolbarTexts) && /状态/.test(s02.toolbarTexts) && /导出/.test(s02.toolbarTexts) && /新建/.test(s02.toolbarTexts), "工具条：搜索 + 协议 + 状态 + 导出 + 新建（稿 329–334）", s02.toolbarTexts);
assert("E2.3", s02.cols === 9, "表 9 列（稿 336–355）", `实测 ${s02.cols} 列`);
assert("E2.4", s02.hasFoot && /共\s*\d+\s*条/.test(s02.footText), "页脚共 N 条（稿 356–358）", s02.footText);
assert("E2.5", s02.innerW > 0 && s02.innerW <= 1001, "内容宽 ≤1000（稿 360）", s02.innerW > 0 ? `实测 ${s02.innerW}px` : "没量到");
assert("E2.6", s02.cardBottomGap >= 0 && s02.cardBottomGap <= 24, "内容吃满高度：页脚贴底，余量不落在页面背景（稿 362）", `页脚距页底 ${s02.cardBottomGap}px`);
await shot("02-inbounds");

/* ---------------- 外壳：顶栏两个状态点、侧栏不挂主操作（稿 235–236） ---------------- */
const shell = await evalJS(`(()=>{
  const r = e => e ? e.getBoundingClientRect() : null;
  const top = document.querySelector("#cmdbar, .cmdbar, .topbar, header.top, #topbar");
  // 状态点只算胶囊：版本号是文字，念得出来但不可点，不该并进「几个状态」里数
  const dots = top ? [...top.querySelectorAll(".top-pill, .pill, .status-pill, [data-status]")].filter(e => r(e).height > 0).length : -1;
  const side = document.querySelector("#nav, .sidebar, nav.side");
  // 侧栏的「主操作」= 导航之外、实心强调色那种按钮；导航项本身（button[data-v]）不算
  const sideBtn = side ? [...side.querySelectorAll("button")]
    .filter(b => r(b).height > 0 && !b.closest("#nav, #navMobile") && !b.dataset.v)
    .map(b => b.textContent.trim()).filter(Boolean) : [];
  return { dots, sideBtn };
})()`);
assert("E0.1", shell.dots === 2, "顶栏只有两个状态点（稿 236）", `实测 ${shell.dots} 个`);
assert("E0.2", Array.isArray(shell.sideBtn) && shell.sideBtn.length === 0, "侧栏只回答“你在哪”，不挂主操作（稿 235）", shell.sideBtn.join(" / "));

/* ---------------- 汇总 ---------------- */
const failed = results.filter(r => !r.ok);
if (failed.length && pageLog.length) {
  console.log("页面内错误（断言红时先看这里）：");
  [...new Set(pageLog)].slice(-8).forEach(l => console.log("  · " + l));
}
console.log(`\n${results.length - failed.length}/${results.length} 通过` + (failed.length ? `，未过：${failed.map(f => f.id).join(", ")}` : ""));
if (JSON_OUT) await writeFile(JSON_OUT, JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
ws.close(); chrome.kill(); server.close();
process.exit(failed.length ? 1 : 0);
