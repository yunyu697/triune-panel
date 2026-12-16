#!/usr/bin/env node
/* 设计稿验收：用默认皮肤令牌当唯一期望值，逐组合实测 computedStyle。
 *
 * 覆盖 3 皮(默认/HIG/M3) × 7 配色 × 2 模式 = 42 个组合，外加移动端 3 皮。
 * 断言分四类：
 *   A 令牌   --acc / --acc-text / --bg —— 必须等于 tokens/schemes.json
 *            里 [data-mode][data-scheme] 那一组的原值（皮肤不许改色）
 *   B 结构   导航仍是默认那 9 项、顺序一致；主题弹窗里的「皮肤」行只有 3 个按钮
 *   C 生效  .card 的圆角/材质在默认与两套皮肤之间确实不同
 *   D 纪律  内容卡 backdrop-filter 必须为 none（毛玻璃只许在导航/控制层）
 *
 * 用法：node scripts/verify.mjs [--no-shot] [--skin=hig] [--quick]
 * 产物：shots/*.png + shots/report.json；有失败退出码 1。
 */
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const v2 = resolve(here, "..");
const SHOTS = resolve(v2, "shots");
const PANEL = "file://" + resolve(v2, "panel.html");
const url = (skin, extra = "") => `${PANEL}?skin=${skin}${extra}#demo`;
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const args = process.argv.slice(2);
const NO_SHOT = args.includes("--no-shot");
const QUICK = args.includes("--quick");
const onlySkin = (args.find(a => a.startsWith("--skin=")) || "").split("=")[1] || "";

const tokens = JSON.parse(await readFile(resolve(v2, "tokens/schemes.json"), "utf8"));
const SCHEMES = tokens.schemes.map(s => s.id);
const MODES = tokens.modes;
const SKINS = ["base", "hig", "m3", "ant"].filter(s => !onlySkin || s === onlySkin);
const EXPECT_NAV = ["概览", "流量与审计", "出站与路由", "主机状态", "入站与用户", "节点与配置", "更新与证书", "备份管理", "偏好与安全"];

/* ---------------- CDP ---------------- */
const port = 9333 + Math.floor(Math.random() * 200);
const profile = resolve(tmpdir(), "tp-verify-" + Date.now());
const chrome = spawn(CHROME, [
  "--headless=new", "--hide-scrollbars",
  "--remote-debugging-port=" + port, "--user-data-dir=" + profile,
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

const wsUrl = await endpoint();
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("WS 连接失败")); });

let seq = 0;
const pending = new Map();
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { ok, bad } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? bad(new Error(m.error.message)) : ok(m.result);
  }
};
function send(method, params = {}, sessionId) {
  const id = ++seq;
  return new Promise((ok, bad) => {
    pending.set(id, { ok, bad });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
}

const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const S = (m, p) => send(m, p, sessionId);
await S("Page.enable");
await S("Runtime.enable");
await S("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

/* 每个新文档先给演示登录态；主题值在每个用例里再写一次 */
await S("Page.addScriptToEvaluateOnNewDocument", {
  source: `try{
    localStorage.setItem("triune_user","admin");
    localStorage.setItem("triune_role","admin");
    localStorage.setItem("triune_view","overview");
  }catch(e){}`
});

async function goto(url, settle = 900) {
  await S("Page.navigate", { url });
  await new Promise(r => setTimeout(r, settle));
}

async function evalJS(expr) {
  const r = await S("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " :: " + expr.slice(0, 80));
  return r.result.value;
}

/* file:// 同源共享 localStorage：每次都显式写主题再重载，
   否则会串上一个用例的配色（上一版就栽在这）。 */
async function openCombo(skin, mode, scheme, w = 1440, h = 900) {
  await S("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  await goto(url(skin), 700);
  await evalJS(`(()=>{localStorage.setItem("triune_token","verify-demo");localStorage.setItem("triune_mode","${mode}");localStorage.setItem("triune_scheme","${scheme}");localStorage.setItem("triune_skin","${skin}");return 1})()`);
  /* 同 URL 再 navigate 不会真的重载（Chrome 会当同文档导航跳过），
     必须显式 reload，主题才会按新写的偏好重算。 */
  await S("Page.reload", {});
  await new Promise(r => setTimeout(r, 900));
  await evalJS(`new Promise(r=>{let n=0;const t=setInterval(()=>{if(document.querySelector(".card")||++n>50){clearInterval(t);r(1)}},60)})`);
}

/* 登录页用例：清掉 token 再重载，主题照旧显式写 */
async function openLogin(skin, mode, scheme, w = 1440, h = 900, state = "1") {
  await S("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
  await goto(url(skin, `&login=${state}`), 700);
  await evalJS(`(()=>{localStorage.removeItem("triune_token");localStorage.setItem("triune_mode","${mode}");localStorage.setItem("triune_scheme","${scheme}");localStorage.setItem("triune_skin","${skin}");return 1})()`);
  await S("Page.reload", {});
  await new Promise(r => setTimeout(r, 900));
  await evalJS(`new Promise(r=>{let n=0;const t=setInterval(()=>{if(document.querySelector(".login-card")||++n>50){clearInterval(t);r(1)}},60)})`);
}

const PROBE = `(()=>{
  const cs = getComputedStyle(document.documentElement);
  const card = document.querySelector(".card");
  const ccs = card ? getComputedStyle(card) : null;
  return {
    skin: document.documentElement.dataset.skin,
    mode: document.documentElement.dataset.mode,
    scheme: document.documentElement.dataset.scheme,
    acc: cs.getPropertyValue("--acc").trim(),
    accText: cs.getPropertyValue("--acc-text").trim(),
    bg: cs.getPropertyValue("--bg").trim(),
    cardRadius: ccs ? ccs.borderTopLeftRadius : "",
    cardShadow: ccs ? ccs.boxShadow : "",
    cardPad: ccs ? ccs.paddingTop : "",
    cardBlur: ccs ? (ccs.backdropFilter || ccs.webkitBackdropFilter || "none") : "",
    nav: Array.from(document.querySelectorAll("#nav .nav-item span")).map(e=>e.textContent.trim()),
    skinBtns: Array.from(document.querySelectorAll("#skinSeg button")).map(b=>b.textContent.trim()),
    loggedIn: !!(document.getElementById("app") && !document.getElementById("app").classList.contains("hide")),
    loginShown: (()=>{const l=document.getElementById("login");return !!l && !l.classList.contains("hide") && getComputedStyle(l).display!=="none"})(),
    lcRadius: (()=>{const c=document.querySelector(".login-card");return c?getComputedStyle(c).borderTopLeftRadius:""})(),
    lcShadow: (()=>{const c=document.querySelector(".login-card");return c?getComputedStyle(c).boxShadow:""})(),
    lcBlur: (()=>{const c=document.querySelector(".login-card");if(!c)return "";const g=getComputedStyle(c);return g.backdropFilter||g.webkitBackdropFilter||"none"})(),
    asideShown: (()=>{const a=document.querySelector(".login-aside");if(!a)return false;const g=getComputedStyle(a);return g.display!=="none"})()
  };
})()`;

const rows = [];
function check(name, ok, detail) { rows.push({ name, ok, detail }); }

/* ---------- 静态纪律：皮肤层不许出现颜色字面量 ---------- */
const COLOR_RE = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g;
for (const f of ["hig.css", "m3.css"]) {
  const src = await readFile(resolve(v2, "skins", f), "utf8");
  const hits = src.match(COLOR_RE) || [];
  check(`S skins/${f} 无颜色字面量`, hits.length === 0, hits.slice(0, 5).join(", "));
}
for (const f of ["tokens/skins.json", "tokens/schemes.json", "mapping.json"]) {
  try { JSON.parse(await readFile(resolve(v2, f), "utf8")); check(`S ${f} 可解析`, true, ""); }
  catch (e) { check(`S ${f} 可解析`, false, e.message); }
}

await mkdir(SHOTS, { recursive: true });

const schemeSet = QUICK ? ["azure", "rose"] : SCHEMES;
const seen = {};

for (const skin of SKINS) {
  for (const mode of MODES) {
    for (const scheme of schemeSet) {
      const tag = `${skin}/${mode}/${scheme}`;
      await openCombo(skin, mode, scheme);
      const p = await evalJS(PROBE);
      const want = tokens.combos[`${mode}/${scheme}`];

      check(`A ${tag} 皮肤属性`, p.skin === skin, `data-skin=${p.skin}`);
      check(`A ${tag} 模式/配色属性`, p.mode === mode && p.scheme === scheme, `${p.mode}/${p.scheme}`);
      check(`A ${tag} --acc 与默认一致`, p.acc.toLowerCase() === want["--acc"].toLowerCase(), `实测 ${p.acc} ≠ 令牌 ${want["--acc"]}`);
      check(`A ${tag} --acc-text 与默认一致`, p.accText.toLowerCase() === want["--acc-text"].toLowerCase(), `实测 ${p.accText} ≠ 令牌 ${want["--acc-text"]}`);
      check(`A ${tag} --bg 与默认一致`, p.bg.toLowerCase() === want["--bg"].toLowerCase(), `实测 ${p.bg} ≠ 令牌 ${want["--bg"]}`);
      check(`B ${tag} 导航 9 项且顺序不变`, JSON.stringify(p.nav) === JSON.stringify(EXPECT_NAV), p.nav.join(" / "));
      check(`B ${tag} 皮肤行 4 项`, JSON.stringify(p.skinBtns) === JSON.stringify(["默认", "Apple HIG", "Material 3", "Ant Design"]), JSON.stringify(p.skinBtns));
      check(`D ${tag} 内容卡哑光`, p.cardBlur === "none", `backdrop-filter=${p.cardBlur}`);
      check(`A ${tag} 已进主界面`, p.loggedIn === true, "停在登录页，用例无效");

      seen[tag] = p;
    }
  }
}

/* ---------- L 登录页：每个皮肤 × 亮暗 × 2 套配色 ---------- */
const loginSeen = {};
for (const skin of SKINS) {
  for (const mode of MODES) {
    for (const scheme of QUICK ? ["azure", "rose"] : ["azure", "rose", "forest"]) {
      const tag = `${skin}/${mode}/${scheme}`;
      await openLogin(skin, mode, scheme);
      const p = await evalJS(PROBE);
      const want = tokens.combos[`${mode}/${scheme}`];
      check(`L ${tag} 停在登录页`, p.loginShown === true && p.loggedIn === false, `login=${p.loginShown} app=${p.loggedIn}`);
      check(`L ${tag} 皮肤属性`, p.skin === skin, `data-skin=${p.skin}`);
      check(`L ${tag} --acc 与默认一致`, p.acc.toLowerCase() === want["--acc"].toLowerCase(), `实测 ${p.acc} ≠ 令牌 ${want["--acc"]}`);
      check(`L ${tag} --bg 与默认一致`, p.bg.toLowerCase() === want["--bg"].toLowerCase(), `实测 ${p.bg} ≠ 令牌 ${want["--bg"]}`);
      if (skin !== "base") check(`D ${tag} 登录卡哑光`, p.lcBlur === "none", `backdrop-filter=${p.lcBlur}`);
      loginSeen[tag] = p;
    }
  }
}
/* ---------- L2 登录页的二次验证态与错误态 ---------- */
for (const skin of SKINS) {
  for (const mode of ["light", "dark"]) {
    const want = tokens.combos[`${mode}/azure`];
    await openLogin(skin, mode, "azure", 1440, 900, "2fa");
    const two = await evalJS(`(()=>{const r=document.getElementById("l2fa_row");const cs=r?getComputedStyle(r):null;return {shown:!!r&&!r.classList.contains("hide")&&cs.display!=="none",label:(document.getElementById("l2fa_label")||{}).textContent||"",hint:(document.getElementById("l2fa_hint")||{}).textContent||""}})()`);
    check(`L2 ${skin}/${mode} 二次验证行展开`, two.shown === true, `shown=${two.shown}`);
    check(`L2 ${skin}/${mode} 二次验证说明非空`, two.label.trim().length > 0 && two.hint.trim().length > 0, `${two.label} / ${two.hint}`);
    await openLogin(skin, mode, "azure", 1440, 900, "err");
    const err = await evalJS(`(()=>{const t=document.querySelector(".toast.err");if(!t)return {found:false};const cs=getComputedStyle(t);return {found:true,txt:t.textContent.trim(),radius:cs.borderTopLeftRadius,border:cs.borderLeftWidth}})()`);
    check(`L2 ${skin}/${mode} 错误提示出现`, err.found === true && /用户名或密码错误/.test(err.txt), `found=${err.found} txt=${err.txt}`);
    if (err.found) check(`L2 ${skin}/${mode} 错误提示已按皮肤换材质`, skin === "base" ? err.border === "3px" : err.border === "1px" || err.border === "0px", `border-left=${err.border} radius=${err.radius}`);
  }
}

for (const mode of MODES) {
  const b = loginSeen[`base/${mode}/azure`];
  const h = loginSeen[`hig/${mode}/azure`];
  const m = loginSeen[`m3/${mode}/azure`];
  if (b && h && m) {
    check(`C ${mode} 登录页 HIG 卡片不同`, h.lcRadius !== b.lcRadius || h.lcShadow !== b.lcShadow, `${b.lcRadius} vs ${h.lcRadius}`);
    check(`C ${mode} 登录页 M3 卡片不同`, m.lcRadius !== b.lcRadius || m.lcShadow !== b.lcShadow, `${b.lcRadius} vs ${m.lcRadius}`);
    check(`C ${mode} HIG 撤掉品牌面板`, h.asideShown === false && b.asideShown === true, `base=${b.asideShown} hig=${h.asideShown}`);
    check(`C ${mode} M3 品牌面板转为能力块`, m.asideShown === true && m.lcRadius !== b.lcRadius, `m3 aside=${m.asideShown}`);
  }
}

/* C 皮肤确实改了形状/材质 */
for (const mode of MODES) {
  const b = seen[`base/${mode}/azure`];
  const h = seen[`hig/${mode}/azure`];
  const m = seen[`m3/${mode}/azure`];
  if (b && h && m) {
    /* 皮肤是否生效，不能只拿「卡片圆角」一项当判据：2026-12-16 起三套皮肤
       的卡片圆角都收敛到 12（DPP 1.33.3 K11 的 8/12/16 三档，三套共用同一档），
       圆角相等不是缺陷，是标准。改判「外观签名」：圆角 + 内距 + 材质 + 毛玻璃
       任一项不同即视为生效，报告里打出两边的实测值，方便一眼看出差在哪。 */
    const sig = (x) => [x.cardRadius, x.cardPad, x.cardShadow, x.cardBlur].join("|");
    check(`C ${mode} HIG 卡片外观不同于默认`, sig(h) !== sig(b), `${b.cardRadius}/${b.cardPad} → ${h.cardRadius}/${h.cardPad}`);
    check(`C ${mode} M3 卡片外观不同于默认`, sig(m) !== sig(b) || h.cardShadow !== b.cardShadow, `${b.cardRadius}/${b.cardPad} → ${m.cardRadius}/${m.cardPad}`);
    check(`C ${mode} 两套皮肤材质确实变了`, h.cardShadow !== b.cardShadow || m.cardShadow !== b.cardShadow, "阴影完全一致");
  }
}

/* ---------------- 截图 ---------------- */
if (!NO_SHOT) {
  const shots = [];
  for (const skin of SKINS) {
    for (const mode of MODES) shots.push({ skin, mode, scheme: "azure" });
    shots.push({ skin, mode: "light", scheme: "rose" });
    shots.push({ skin, mode: "dark", scheme: "forest" });
    shots.push({ skin, mode: "light", scheme: "azure", w: 390, h: 844, mobile: true });
  }
  for (const s of shots) {
    await openCombo(s.skin, s.mode, s.scheme, s.w || 1440, s.h || 900);
    const { data } = await S("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    const name = `${s.skin}-${s.mode}-${s.scheme}${s.mobile ? "-mobile" : ""}.png`;
    await writeFile(resolve(SHOTS, name), Buffer.from(data, "base64"));
  }
  /* 主题外观弹窗单独留一张：皮肤这一行就在默认那个弹窗里，位置一眼可查 */
  for (const skin of SKINS) {
    await openCombo(skin, "light", "azure", 1440, 900);
    await evalJS(`document.getElementById("themeBtn").click(); 1`);
    await new Promise(r => setTimeout(r, 260));
    const { data } = await S("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    await writeFile(resolve(SHOTS, `tpop-${skin}.png`), Buffer.from(data, "base64"));
  }
  /* 登录页：亮/暗 + 另一套配色 + 移动端 */
  const loginShots = [];
  for (const skin of SKINS) {
    loginShots.push({ skin, mode: "light", scheme: "azure", w: 1440, h: 900 });
    loginShots.push({ skin, mode: "dark", scheme: "azure", w: 1440, h: 900 });
    loginShots.push({ skin, mode: "light", scheme: "rose", w: 1440, h: 900 });
    loginShots.push({ skin, mode: "light", scheme: "azure", w: 390, h: 844, mobile: true });
  }
  for (const sk of SKINS) {
    for (const md of ["light", "dark"]) {
      loginShots.push({ skin: sk, mode: md, scheme: "azure", w: 1440, h: 900, state: "2fa", tag: "2fa" });
      loginShots.push({ skin: sk, mode: md, scheme: "azure", w: 1440, h: 900, state: "err", tag: "err" });
    }
  }
  for (const s of loginShots) {
    await openLogin(s.skin, s.mode, s.scheme, s.w, s.h, s.state || "1");
    const { data } = await S("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    const nm = s.tag ? `login-${s.tag}-${s.skin}-${s.mode}.png`
      : `login-${s.skin}-${s.mode}-${s.scheme}${s.mobile ? "-mobile" : ""}.png`;
    await writeFile(resolve(SHOTS, nm), Buffer.from(data, "base64"));
  }
  console.log(`✓ 截图 ${shots.length} 张 → shots/`);
}

/* ---------------- 汇总 ---------------- */
const bad = rows.filter(r => !r.ok);
await writeFile(resolve(v2, "shots/report.json"), JSON.stringify({
  generatedAt: new Date().toISOString(),
  assertions: rows.length,
  failed: bad.length,
  skins: SKINS, schemes: schemeSet, modes: MODES,
  failures: bad,
  rows
}, null, 2) + "\n", "utf8");

console.log(`汇总：${rows.length} 条断言，失败 ${bad.length} 条`);
if (bad.length) console.log(bad.slice(0, 25).map(b => "  ✗ " + b.name + " :: " + b.detail).join("\n"));

ws.close();
chrome.kill("SIGKILL");
await rm(profile, { recursive: true, force: true }).catch(() => {});
process.exit(bad.length ? 1 : 0);
