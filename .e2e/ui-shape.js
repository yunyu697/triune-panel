/* 形状语义门禁：容器不许借用按钮圆角，且必须落在卡片/面板语义上。
 *
 * 为什么会有这条（2026-12-03，v2.5.1 自查漏判）：
 * `.scn-card` / `.tbl-wrap` / `.set-group` / `.set-bar` 写的是 `border-radius:var(--r)`，
 * 而 `--r` 绑定 `--sh-btn`（按钮语义）。M3 皮肤按规范把按钮设成 full=999px，
 * 于是 23 张预设卡、5 个页面的表格框、设置组、吸底条全被渲染成胶囊。
 * 当时 30 组断言只查文本/溢出/控制台/计数/状态，没有一条查形状；肉眼只看了两页，
 * 结果整屏最明显的问题被判成绿的。
 *
 * 判据：
 *   A 胶囊判据：面积 > 15 000 且 radius/height ≥ 1 的元素，只能是
 *     button / .chip / .seg / .nav-item / .more-item / .theme-btn 这类控制件。
 *   B 令牌判据：容器类（卡片、表格框、设置组、吸底条、环卡、小统计块、快捷卡、
 *     入站勾选卡）的圆角必须等于该皮肤的卡片语义（tokens/shape.json 的 card）。
 *   C 悬浮主操作：M3 的「应用配置」FAB 不得压住最后一行内容（滚到底后
 *     最后一行底部要能露在 FAB 顶上方）。
 *
 * 用法：node .e2e/ui-shape.js
 *   E2E_TP_BIN=...   复用已编译二进制
 *   SKINS=base,hig,m3,ant 只跑部分皮肤
 *   VERBOSE=1        打印每一条读数
 */
const fs = require("fs");
const os = require("os");
const net = require("net");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const { launch, evalStable } = require("./browser");

const ROOT = path.resolve(__dirname, "..");
const PASS = "E2e-Passw0rd-2026";
const SKINS = (process.env.SKINS || "base,hig,m3,ant").split(",").filter(Boolean);
const VIEWS = ["overview", "traffic", "outbounds", "hostopt", "inbounds",
  "gen", "ops", "backups", "settings", "apply"];
const VERBOSE = !!process.env.VERBOSE;

let pass = 0, fail = 0;
const fails = [];
function ck(name, ok, detail) {
  if (ok) { pass++; if (VERBOSE) console.log("  ok  ", name); return; }
  fail++; fails.push(`${name} :: ${detail}`); console.log("  FAIL", name, "::", detail);
}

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

let BASE = "", server = null, dataDir = "", builtBin = "";
const api = (p, opts = {}) => fetch(BASE + p, opts).then(async r => ({ status: r.status, json: await r.json().catch(() => ({})) }));

async function getToken() {
  const hdr = { "Content-Type": "application/json" };
  let r = await api("/api/login", { method: "POST", headers: hdr, body: JSON.stringify({ user: "admin", pass: "admin" }) });
  if (r.status !== 200 || !r.json.token) {
    r = await api("/api/login", { method: "POST", headers: hdr, body: JSON.stringify({ user: "admin", pass: PASS }) });
    if (r.status === 200 && r.json.token) return r.json.token;
    throw new Error("拿不到登录 token: " + JSON.stringify(r));
  }
  if (!r.json.must_change) return r.json.token;
  const t = r.json.token;
  await api("/api/me/password", {
    method: "PUT", headers: Object.assign({ Authorization: "Bearer " + t }, hdr),
    body: JSON.stringify({ old: "admin", new: PASS })
  });
  r = await api("/api/login", { method: "POST", headers: hdr, body: JSON.stringify({ user: "admin", pass: PASS }) });
  if (!r.json.token) throw new Error("改密后重新登录失败: " + JSON.stringify(r));
  return r.json.token;
}

async function setup() {
  let bin = process.env.E2E_TP_BIN || "";
  if (!bin) {
    const localGo = path.join(os.homedir(), "sdk", "go", "bin", "go");
    const go = process.env.E2E_GO || (fs.existsSync(localGo) ? localGo : "go");
    builtBin = path.join(__dirname, "tp-ui-shape");
    execFileSync(go, ["build", "-o", builtBin, "./cmd/server"], { cwd: ROOT, stdio: "inherit" });
    bin = builtBin;
  }
  const port = await freePort();
  BASE = "http://127.0.0.1:" + port;
  dataDir = fs.mkdtempSync(path.join(__dirname, "shape-data-"));
  server = spawn(bin, ["serve", "-addr", "127.0.0.1:" + port, "-data", dataDir], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  server.stdout.on("data", d => { log += d.toString(); });
  server.stderr.on("data", d => { log += d.toString(); });
  try { await waitReady(BASE + "/"); } catch (e) { throw new Error(String(e) + "\n--- 后端日志 ---\n" + log.slice(-2000)); }
}

function cleanup() {
  if (server) { try { server.kill("SIGTERM"); } catch (_) {} }
  if (dataDir) { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (_) {} }
  if (builtBin) { try { fs.rmSync(builtBin, { force: true }); } catch (_) {} }
}

(async () => {
  await setup();
  const token = await getToken();
  const browser = await launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript((t) => {
    try { localStorage.setItem("triune_token", t); } catch (e) {}
  }, token);
  const page = await ctx.newPage();
  // 不用 networkidle：清单一进页就会去上游查四个组件的版本列表，上游慢时那几个
  // 请求能挂 30 秒，networkidle 永远等不到，整条门禁会被判超时（不是被测界面慢）。
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#app:not(.hide)", { timeout: 15000 });
  await page.waitForTimeout(400);

  for (const skin of SKINS) {
    await page.evaluate((s) => localStorage.setItem("triune_skin", s), skin);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#app:not(.hide)", { timeout: 15000 });
    await page.waitForTimeout(400);
    const applied = await evalStable(page, () => document.documentElement.dataset.skin);
    ck(`${skin} 皮肤已生效`, applied === skin, `页面皮肤=${applied}`);

    for (const v of VIEWS) {
      await page.evaluate((x) => document.querySelector(`.nav-item[data-v="${x}"]`)?.click(), v);
      await page.waitForTimeout(450);

      const r = await evalStable(page, (v) => {
        const controls = /^(BUTTON|A|INPUT|SELECT|TEXTAREA)$/;
        const pill = [], sampled = [];
        for (const e of document.querySelectorAll(`#v-${v} *`)) {
          const b = e.getBoundingClientRect();
          if (b.width * b.height < 15000) continue;
          const cs = getComputedStyle(e);
          const rad = parseFloat(cs.borderTopLeftRadius) || 0;
          const cls = e.className && typeof e.className === "string"
            ? e.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
          const key = e.tagName.toLowerCase() + (cls ? "." + cls : "");
          if (rad >= 60 && b.height > 0 && rad / b.height >= 1 && !controls.test(e.tagName) &&
              !/chip|seg|nav-item|more-item|theme-btn|avatar|dot/.test(cls)) {
            pill.push({ sel: key, w: Math.round(b.width), h: Math.round(b.height), r: Math.round(rad) });
          }
          const sem = ["scn-card", "tbl-wrap", "set-group", "set-bar", "ring-card", "quick"];
          const hit = sem.find((s) => e.classList && e.classList.contains(s));
          if (hit) sampled.push({ sel: key, sem: hit, r: Math.round(rad * 10) / 10 });
        }
        const btnTok = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sh-btn")) || 0;
        return { pill, sampled, btnTok };
      }, v);

      ck(`${skin}/${v} 无胶囊容器`, r.pill.length === 0, JSON.stringify(r.pill.slice(0, 4)));
      // 容器圆角只许落在卡片/面板区间（8–28），且不得等于按钮令牌
      for (const s of r.sampled) {
        const okRange = s.r >= 8 && s.r <= 28;
        const notBtn = !(r.btnTok >= 60 && Math.abs(s.r - r.btnTok) < 1.5);
        ck(`${skin}/${v} ${s.sem} 用容器语义`, okRange && notBtn,
          `${s.sel} radius=${s.r}（按钮令牌 ${r.btnTok}，允许 8–28 且不得等于按钮）`);
      }
    }

    if (skin === "m3") {
      await page.evaluate(() => document.querySelector('.nav-item[data-v="gen"]')?.click());
      await page.waitForTimeout(500);
      const f = await evalStable(page, async () => {
        const main = document.querySelector("main");
        main.scrollTop = main.scrollHeight;
        await new Promise((r) => setTimeout(r, 400));
        const cards = [...document.querySelectorAll("#gen_scenarios .scn-card")];
        const last = cards[cards.length - 1].getBoundingClientRect();
        const fab = document.querySelector(".side-apply").getBoundingClientRect();
        const res = { lastBottom: +last.bottom.toFixed(1), fabTop: +fab.top.toFixed(1), pad: getComputedStyle(main).paddingBottom };
        main.scrollTop = 0;
        return res;
      });
      ck("m3 滚到底最后一行在 FAB 之上", f.lastBottom <= f.fabTop - 8,
        `卡片底 ${f.lastBottom} vs FAB 顶 ${f.fabTop}（padding-bottom ${f.pad}）`);
    }
  }

  await browser.close();
  cleanup();
  console.log(`\n形状语义：${pass} 通过 / ${fail} 失败`);
  if (fail) { console.log(fails.slice(0, 20).join("\n")); process.exit(1); }
})().catch((e) => { console.error(e); cleanup(); process.exit(1); });
