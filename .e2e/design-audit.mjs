#!/usr/bin/env node
/* P6：设计合同门禁（桌面 + 移动两档）。
 *
 * 读 design/design-contract.json（由设计基准实测生成），启动本机二进制，
 * 在同一视口下量应用壳层，逐元素比对几何 / 底色 / 圆角。
 *
 * 用法：node .e2e/design-audit.mjs
 *   E2E_TP_BIN=...   复用已编译二进制
 * 退出：0 全过 / 1 有未达标 / 2 配置或读取失败
 */
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { launch, evalStable } = require("./browser");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const CONTRACT = path.join(ROOT, "design", "design-contract.json");
const OUT = path.join(ROOT, "design", "render-audit");
const TOL = 2;
const PASS = "E2e-Passw0rd-2026";

const SELECTORS = {
  desktop: {
    shell: ".shell", side: ".side", logo: ".logo", nav: "#nav",
    navItem: "#nav .nav-item.on", cmdbar: ".cmdbar", content: ".content",
  },
  mobile: {
    shell: ".shell", cmdbar: ".cmdbar", bottomBar: ".side",
    mnavItem: ".mnav-item.on", content: ".content",
  },
};
/* 高度不参与比对：这些元素的高度是「剩余空间分配」的结果，不是设计常量。
   - 桌面 `.content`：随数据量变化。
   - 桌面 `#nav`：`flex:1 1 auto`，高度 = 窗口高 − 品牌区 − 侧栏底部区块。侧栏底部
     放几件东西（账号行、主题/退出、是否有常驻主按钮）各家皮肤不同，同一份稿在
     1440×900 与 1440×1000 下也不一样；比它等于比「窗口多高、底部放了几件」，
     而不是比稿。宽度与起点仍然照比。
   - 移动 `.shell` / `.content`：随内容长度。 */
const SKIP_H = { desktop: new Set(["content", "nav"]), mobile: new Set(["shell", "content"]) };

if (!fs.existsSync(CONTRACT)) {
  console.error("✗ 缺少 design/design-contract.json，先跑 node design/v2/scripts/build-contract.mjs");
  process.exit(2);
}
const contract = JSON.parse(fs.readFileSync(CONTRACT, "utf8"));
const VIEWPORTS = contract.viewports || [{ key: "desktop", size: contract.viewport }];
const SKINS = Object.keys(contract.render);

const freePort = () => new Promise((res, rej) => {
  const s = net.createServer();
  s.on("error", rej);
  s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); });
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitReady(url, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(url); if (r.ok) return; } catch (_) {}
    await wait(100);
  }
  throw new Error("后端没起来");
}

function parseColor(c) {
  const m = String(c).match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  if (p.length < 3) return null;
  const a = p.length > 3 ? p[3] : 1;
  return p.slice(0, 3).map((v) => Math.round(v * a + 255 * (1 - a)));
}

let server, dataDir, binPath;
async function setup() {
  let bin = process.env.E2E_TP_BIN || "";
  if (!bin) {
    const localGo = path.join(os.homedir(), "sdk", "go", "bin", "go");
    const go = process.env.E2E_GO || (fs.existsSync(localGo) ? localGo : "go");
    binPath = path.join(HERE, "tp-design-audit");
    execFileSync(go, ["build", "-o", binPath, "./cmd/server"], { cwd: ROOT, stdio: "inherit" });
    bin = binPath;
  }
  const port = await freePort();
  const base = "http://127.0.0.1:" + port;
  dataDir = fs.mkdtempSync(path.join(HERE, "audit-data-"));
  server = spawn(bin, ["serve", "-addr", "127.0.0.1:" + port, "-data", dataDir], { cwd: ROOT, stdio: "ignore" });
  await waitReady(base + "/");
  return base;
}

async function token(base) {
  const hdr = { "Content-Type": "application/json" };
  const post = (p, body, t) => fetch(base + p, { method: "POST", headers: t ? Object.assign({ Authorization: "Bearer " + t }, hdr) : hdr, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
  let r = await post("/api/login", { user: "admin", pass: "admin" });
  if (r.status !== 200 || !r.json.token) throw new Error("登录失败");
  if (!r.json.must_change) return r.json.token;
  const t = r.json.token;
  await fetch(base + "/api/me/password", { method: "PUT", headers: { Authorization: "Bearer " + t, ...hdr }, body: JSON.stringify({ old: "admin", new: PASS }) });
  r = await post("/api/login", { user: "admin", pass: PASS });
  if (!r.json.token) throw new Error("改密后登录失败");
  return r.json.token;
}

(async () => {
  const base = await setup();
  const t = await token(base);
  const browser = await launch({ headless: true });
  const rows = [];
  const raw = { app: {}, design: contract.render, contract: path.relative(ROOT, CONTRACT) };
  let bad = 0;

  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({ viewport: { width: vp.size[0], height: vp.size[1] }, deviceScaleFactor: 1 });
    await ctx.addInitScript((tk) => { try { localStorage.setItem("triune_token", tk); } catch (_) {} }, t);
    const page = await ctx.newPage();
    const sels = SELECTORS[vp.key];

    for (const skin of SKINS) {
      await page.goto(base + "/", { waitUntil: "domcontentloaded" });
      await page.evaluate((s) => localStorage.setItem("triune_skin", s), skin);
      await page.setViewportSize({ width: vp.size[0], height: vp.size[1] });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector("#app:not(.hide)", { timeout: 20000 });
      await page.waitForTimeout(500);

      const measured = await evalStable(page, (s) => {
        const rootEl = document.querySelector(".shell");
        const root = rootEl.getBoundingClientRect();
        const out = {};
        for (const [key, sel] of Object.entries(s)) {
          const el = document.querySelector(sel);
          if (!el || getComputedStyle(el).display === "none") { out[key] = null; continue; }
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          out[key] = {
            x: +(r.x - root.x).toFixed(1),
            y: +(r.y - root.y).toFixed(1),
            w: +r.width.toFixed(1),
            h: +r.height.toFixed(1),
            bg: cs.backgroundColor,
            radius: cs.borderTopLeftRadius,
          };
        }
        return out;
      }, sels);
      raw.app[skin] = raw.app[skin] || {};
      raw.app[skin][vp.key] = measured;

      for (const key of Object.keys(sels)) {
        const a = measured[key], d = contract.render[skin][vp.key][key];
        const notes = [];
        if (!a || !d) { notes.push("元素缺失"); }
        else {
          for (const k of ["x", "y", "w"]) {
            if (Math.abs(a[k] - d[k]) > TOL) notes.push(`${k} ${a[k]}≠${d[k]}`);
          }
          if (!SKIP_H[vp.key].has(key) && Math.abs(a.h - d.h) > TOL) notes.push(`h ${a.h}≠${d.h}`);
          const ca = parseColor(a.bg), cd = parseColor(d.bg);
          if (ca && cd && ca.some((v, i) => Math.abs(v - cd[i]) > 2)) notes.push(`bg ${a.bg}≠${d.bg}`);
          const ra = parseFloat(a.radius) || 0, rd = parseFloat(d.radius) || 0;
          if (Math.abs(ra - rd) > 0.5) notes.push(`r ${a.radius}≠${d.radius}`);
        }
        const ok = notes.length === 0;
        if (!ok) bad++;
        rows.push({ viewport: vp.key, skin, key, app: a, design: d, diff: notes.join("；"), ok });
        console.log(`${ok ? "ok  " : "FAIL"} ${vp.key} ${skin} ${key}${ok ? "" : " :: " + notes.join("；")}`);
      }
    }
    await ctx.close();
  }

  await browser.close();
  fs.mkdirSync(OUT, { recursive: true });
  const result = { pass: bad === 0, bad, checkedAt: new Date().toISOString(), state: contract.state, viewports: VIEWPORTS.map((v) => ({ key: v.key, size: v.size })), rows, raw };
  fs.writeFileSync(path.join(OUT, "audit.json"), JSON.stringify(result, null, 2) + "\n");

  const md = [];
  md.push("# 设计对照审计", "", `- 结果：**${bad === 0 ? "通过" : "未通过"}**（${rows.length - bad}/${rows.length}）`);
  md.push(`- 基准：design-contract.json（${contract.baseline === "self" ? "self-baseline" : contract.baseline}），状态 ${contract.state}`);
  md.push(`- 视口：${VIEWPORTS.map((v) => `${v.key} ${v.size[0]}×${v.size[1]}`).join(" / ")}`);
  md.push(`- 时间：${result.checkedAt}`, "");
  md.push("| 视口 | 皮肤 | 元素 | 应用 x/y/w/h | 设计 x/y/w/h | 差值 | 结论 |");
  md.push("|---|---|---|---|---|---|---|");
  for (const r of rows) {
    const f = (v) => v ? `${v.x}/${v.y}/${v.w}/${v.h}` : "—";
    md.push(`| ${r.viewport} | ${r.skin} | \`${r.key}\` | ${f(r.app)} | ${f(r.design)} | ${r.diff || "—"} | ${r.ok ? "通过" : "未达标"} |`);
  }
  md.push("", "## 未达标项", "", bad ? rows.filter((r) => !r.ok).map((r) => `- ${r.viewport} ${r.skin} \`${r.key}\`：${r.diff}`).join("\n") : "无。", "");
  md.push("## 允许例外", "", "- 桌面 `.content` 与 `#nav`、移动 `.shell` 与 `.content` 的高度是剩余空间/内容长度分配的结果，按合同只比 x/y/w。", "");
  fs.writeFileSync(path.join(OUT, "audit.md"), md.join("\n"));

  server.kill("SIGTERM");
  fs.rmSync(dataDir, { recursive: true, force: true });
  if (binPath) fs.rmSync(binPath, { force: true });
  console.log(`\n${bad === 0 ? "PASS" : "FAIL"} 设计审计：${rows.length - bad}/${rows.length} 通过`);
  process.exit(bad === 0 ? 0 : 1);
})().catch((e) => {
  console.error("审计失败：", e.message);
  if (server) server.kill("SIGTERM");
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
  if (binPath) fs.rmSync(binPath, { force: true });
  process.exit(2);
});
