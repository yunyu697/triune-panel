/**
 * kit 值核对：机侧 computed 值 vs design/spec/<skin>.json 里登记的官方 kit 值。
 *
 * 为什么单独一个门禁：ui-probe 管「通用不变量」（截断/溢出/触控/对比度/字号/重叠/零间距/遮挡），
 * 不判「这个控件该是 24 还是 28」——那是 kit 的事（DPP §7.2 数值唯一出处）。
 * 皮肤没覆盖到的地方会被共用层默认值接管，读数看着不红，但已经不是 kit 的值了。
 *
 * 用法：
 *   E2E_TP_BIN=dist/... node .e2e/kit-values.mjs            # 默认 hig
 *   E2E_TP_BIN=... node .e2e/kit-values.mjs --skin hig --widths 1440,390
 *   E2E_TP_BIN=... node .e2e/kit-values.mjs --views settings,inbounds
 * 退出码：0 全部对齐 / 1 有不一致 / 2 环境失败（无二进制、无 spec）
 */
import { chromium } from "playwright";
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const OUT = path.join(ROOT, "design", "render-audit");
const PASS = "E2e-Passw0rd-2026";

const argOf = (name, dflt) => {
  const i = process.argv.indexOf("--" + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
};
const SKIN = argOf("skin", "hig");
const WIDTHS = argOf("widths", "1440,1024,390").split(",").map(Number);
const VIEWS = argOf("views", "overview,inbounds,traffic,outbounds,ops,hostupd,settings,backups,logs").split(",");

const specPath = path.join(ROOT, "design", "spec", `${SKIN}.json`);
if (!fs.existsSync(specPath)) {
  console.log(`没有 design/spec/${SKIN}.json：该皮肤还没登记 kit 值，跳过（不算通过）`);
  process.exit(2);
}
const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));

/* 内容区宽度：登记在 spec.spacing.maxWidth（默认形态）与 spec.spacingBaseSkin.maxWidth（base 皮肤）。
   这是 DPP 1.43.0 RL18 的机侧判据——同一皮肤同一档的 N 个页面，computed maxWidth 只能有 1 种取值，
   且必须等于登记值。页型宽度档（body:has(#v-xxx.active) .content{max-width:...}）一加就会红。 */
const specMaxW = SKIN === "base" && spec.spacingBaseSkin ? spec.spacingBaseSkin.maxWidth : spec.spacing?.maxWidth;
const WANT_MAXW = specMaxW === "none" || specMaxW == null ? "none" : `${specMaxW}px`;

/* 触屏档的判据与桌面不同：桌面比 kit 原值，触屏比「可点区下限 32」。
   表格表头与数据行在触屏不是点击目标（表格横向滚动、行本身不可点），
   只比字号，不比高度。 */
const TOUCH_MIN = 32;
const TOUCH_EXEMPT_HEIGHT = new Set(["表头", "表格行"]);
/* 表格行的 kit 值是单行基线（40），列宽不足时单元格内换行会撑高——这是内容行为，
   不是数值不符。判据改为「不低于 40」，被撑高的行单独列出来供人核（不判红）。 */
const LOWER_BOUND_ONLY = new Set(["表格行"]);

/* 测点表有两种来源，优先用 spec 自带的 measure 段：
   —— 皮肤之间的组件名不同（HIG 叫 pushButton，M3 叫 filledButton，Fluent 又会是别的），
   把「选择器 → 读哪个字段」写死在脚本里，等于只有一套皮肤能核（DPP §7.1 每个皮肤一套数值）。
   measure 每项：{label, selector, h?, r?, fs?}，值是 spec 内的点路径，不写具体数字——
   数字仍然只有一处（§7.2 第 6 步：禁止手写尺寸期望值）。
   没有 measure 段时退回内置默认表（HIG 兼容，历史报告可比）。 */
const at = (obj, p) => p.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
// 惰性求值：HIG 的键名在别的皮肤 spec 里不存在，顶层直接算会当场抛 TypeError。
const DEFAULT_CASES = () => ([
  ["内容区按钮", ".content .btn:not(.sm):not(.xs):not(.icon)", { h: spec.controls?.pushButtonRg?.height, r: spec.controls?.pushButtonRg?.radius }],
  ["分段凹槽", ".content .seg", { h: spec.controls.segmentedRg.height, r: spec.controls.segmentedRg.radius }],
  ["分段内段", ".content .seg button", { h: spec.controls.segmentedRg.innerHeight }],
  ["输入框", ".content input.input, .content .input", { h: spec.controls.textFieldRg.height, r: spec.controls.textFieldRg.radius }],
  ["表头", "thead th", { h: spec.controls.tableHeader.height }],
  ["表格行", "tbody td", { h: spec.controls.tableRow.height }],
  ["卡片", ".content .card", { r: spec.surfaces.card.radius }],
  ["正文", ".content td, .content .card .row .lbl", { fs: spec.type.body.size }],
  ["次要文字", ".content .hint, .content .sub", { fs: spec.type.secondary.size }],
]);
const fromMeasure = (spec.measure || []).map((m) => [
  m.label,
  m.selector,
  {
    h: m.h ? at(spec, m.h) : undefined,
    r: m.r ? at(spec, m.r) : undefined,
    fs: m.fs ? at(spec, m.fs) : undefined,
  },
]);
/* base 皮肤没有 controls 段（它不来自任何官方 kit，登记的是现状值），
   此时只跑「内容区宽度」这一项，不要拿 HIG 的键名去取 base 的 spec —— 会当场抛 TypeError。 */
const CASES = fromMeasure.length ? fromMeasure : spec.controls?.pushButtonRg ? DEFAULT_CASES() : [];
for (const [name, , want] of CASES) {
  // 引用字段写错时要当场红，不能静默变成 undefined 然后整条判据消失。
  for (const k of ["h", "r", "fs"]) {
    if (want[k] === undefined && (fromMeasure.length ? (spec.measure.find((m) => m.label === name) || {})[k] : false)) {
      console.log(`spec.measure「${name}」的 ${k} 字段引用无效：${spec.measure.find((m) => m.label === name)[k]}`);
      process.exit(2);
    }
  }
}

const MEASURE = (cases) => {
  const out = {};
  for (const [name, sel] of cases) {
    const els = [...document.querySelectorAll(sel)].filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden";
    });
    if (!els.length) { out[name] = null; continue; }
    out[name] = els.slice(0, 60).map((e) => {
      const c = getComputedStyle(e), r = e.getBoundingClientRect();
      const cls = e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).slice(0, 3).join(".") : "";
      return {
        h: Math.round(r.height * 10) / 10,
        r: Math.round(parseFloat(c.borderTopLeftRadius) * 10) / 10,
        fs: Math.round(parseFloat(c.fontSize) * 10) / 10,
        fp: e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + cls,
        txt: (e.textContent || "").trim().slice(0, 8),
      };
    });
  }
  return out;
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => {
  const s = net.createServer();
  s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); });
});

const pickBin = () => {
  if (process.env.E2E_TP_BIN) return path.resolve(process.env.E2E_TP_BIN);
  const cands = ["dist/triune-panel-darwin-arm64", "dist/triune-panel-darwin-amd64", "dist/triune-panel-linux-amd64"];
  for (const c of cands) { const p = path.join(ROOT, c); if (fs.existsSync(p)) return p; }
  throw new Error("找不到二进制，先 go build -o dist/... 或设 E2E_TP_BIN");
};

const bin = pickBin();
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-kitval-"));
const child = spawn(bin, ["serve", "-addr", `127.0.0.1:${port}`, "-data", dataDir], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
child.stdout.on("data", (d) => { log += d; });
child.stderr.on("data", (d) => { log += d; });

let browser;
const rows = [];
const stretched = [];
let red = 0;
try {
  const t0 = Date.now();
  while (Date.now() - t0 < 20000) {
    try { const r = await fetch(base + "/"); if (r.status < 500) break; } catch (_) {}
    await wait(120);
  }
  const hdr = { "Content-Type": "application/json" };
  let r = await fetch(base + "/api/login", { method: "POST", headers: hdr, body: JSON.stringify({ user: "admin", pass: "admin" }) }).then((x) => x.json());
  let token = r.token;
  if (r.must_change) {
    await fetch(base + "/api/me/password", { method: "PUT", headers: { ...hdr, Authorization: "Bearer " + token }, body: JSON.stringify({ old: "admin", new: PASS }) });
    r = await fetch(base + "/api/login", { method: "POST", headers: hdr, body: JSON.stringify({ user: "admin", pass: PASS }) }).then((x) => x.json());
    token = r.token;
  }

  browser = await chromium.launch();
  for (const width of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width, height: width <= 640 ? 844 : 900 }, deviceScaleFactor: 2 });
    await ctx.addInitScript(([t, sk]) => {
      try { localStorage.setItem("triune_token", t); localStorage.setItem("triune_skin", sk); } catch (_) {}
    }, [token, SKIN]);
    const page = await ctx.newPage();
    const contentW = [];
    const agg = {};
    for (const v of VIEWS) {
      await page.goto(base + "/", { waitUntil: "domcontentloaded" });
      await page.evaluate((vv) => localStorage.setItem("triune_view", vv), v);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForSelector("#app:not(.hide)", { timeout: 20000 });
      await page.waitForTimeout(320);
      const cw = await page.evaluate(() => {
        const c = document.querySelector(".content");
        if (!c) return null;
        const cs = getComputedStyle(c);
        return { maxW: cs.maxWidth, w: Math.round(c.getBoundingClientRect().width), l: Math.round(c.getBoundingClientRect().left) };
      });
      if (cw) contentW.push({ view: v, ...cw });
      const got = await page.evaluate(MEASURE, CASES);
      for (const [name] of CASES) {
        if (!got[name]) continue;
        agg[name] = agg[name] || [];
        for (const x of got[name]) agg[name].push({ ...x, view: v });
      }
    }
    const narrow = width <= 960;
    {
      const seen = [...new Set(contentW.map((x) => x.maxW))];
      if (seen.length === 1 && seen[0] === WANT_MAXW) rows.push({ width, name: "内容区宽度", ok: true });
      else {
        red++;
        rows.push({
          width,
          name: "内容区宽度",
          jumps: `maxWidth 取到 ${seen.length || 0} 种：${seen.join(" / ") || "（没取到 .content）"}（期望只有 ${WANT_MAXW} 一种）`,
          why: contentW.map((x) => `maxWidth=${x.maxW} 宽=${x.w} 左=${x.l}`),
        });
      }
    }
    for (const [name, , want] of CASES) {
      const vals = agg[name] || [];
      if (!vals.length) { rows.push({ width, name, skip: "该档没有这类对象" }); continue; }
      const jumps = [];
      const lowerOnly = LOWER_BOUND_ONLY.has(name) && !narrow;
      if (want.h !== undefined && !(narrow && TOUCH_EXEMPT_HEIGHT.has(name))) {
        const hs = [...new Set(vals.map((x) => x.h))];
        const bad = narrow || lowerOnly ? hs.filter((h) => h < want.h - 0.6 || (narrow && h < TOUCH_MIN)) : hs.filter((h) => Math.abs(h - want.h) > 0.6);
        if (bad.length) jumps.push(`高 ${bad.join("/")}（期望 ${narrow ? "≥" + TOUCH_MIN : lowerOnly ? "≥" + want.h : want.h}）`);
      }
      if (lowerOnly && want.h !== undefined) {
        const tall = [...new Set(vals.filter((x) => x.h > want.h + 0.6).map((x) => `${x.view} ${x.fp} h=${x.h}`))];
        if (tall.length) stretched.push(...tall.slice(0, 8));
      }
      if (want.r !== undefined) {
        const rs = [...new Set(vals.map((x) => x.r))];
        // kit 里写 "full" 的组件（M3 的 filled / segmented / FAB 一类）没有固定数值，
        // 判据是「圆角不小于半高」——写死 999 会把「浏览器算出 20」的合法全圆判红。
        if (want.r === "full") {
          const floor = want.h !== undefined ? want.h / 2 - 1 : 20;
          if (!rs.every((v) => v >= floor)) jumps.push(`圆角 ${rs.join("/")}（期望 ≥${floor}，kit 记 full）`);
        } else if (!(rs.length === 1 && Math.abs(rs[0] - want.r) <= 0.6)) {
          jumps.push(`圆角 ${rs.join("/")}（期望 ${want.r}）`);
        }
      }
      if (want.fs !== undefined) {
        const fsz = [...new Set(vals.map((x) => x.fs))];
        if (!(fsz.length === 1 && Math.abs(fsz[0] - want.fs) <= 0.6)) jumps.push(`字号 ${fsz.join("/")}（期望 ${want.fs}）`);
      }
      if (!jumps.length) { rows.push({ width, name, ok: true }); continue; }
      red++;
      const why = [];
      const seen = new Set();
      for (const x of vals) {
        const k = x.fp + "|" + x.h + "|" + x.fs;
        if (seen.has(k)) continue;
        seen.add(k);
        if (want.h !== undefined && !(narrow && TOUCH_EXEMPT_HEIGHT.has(name)) && (narrow ? x.h < TOUCH_MIN : Math.abs(x.h - want.h) > 0.6)) why.push(`${x.view} ${x.fp} «${x.txt}» h=${x.h}`);
        else if (want.fs !== undefined && Math.abs(x.fs - want.fs) > 0.6) why.push(`${x.view} ${x.fp} «${x.txt}» ${x.fs}px`);
      }
      rows.push({ width, name, jumps: jumps.join("；"), why: why.slice(0, 6) });
    }
    await ctx.close();
  }
} catch (e) {
  console.log("环境失败：" + e.message + "\n" + log.slice(-600));
  process.exit(2);
} finally {
  try { await browser?.close(); } catch (_) {}
  try { child.kill("SIGTERM"); } catch (_) {}
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (_) {}
}

const md = [];
md.push(`# kit 值核对 · ${SKIN}`, "");
md.push(`- kit：${spec.kit?.name || "?"} · ${spec.kit?.version || "?"} · sha256 \`${(spec.kit?.sha256 || "").slice(0, 12)}…\``);
md.push(`- 档位：${WIDTHS.join(" / ")} · 页面：${VIEWS.join(",")}`);
md.push(`- 判据：桌面档 = 与 spec 等值；≤960 档 = 可点区短边 ≥${TOUCH_MIN}（DPP §7.14 R4），表头与数据行不比高度`);
md.push(`- 内容区宽度：期望 computed maxWidth = \`${WANT_MAXW}\`，且 ${VIEWS.length} 个页面只有 1 种取值（DPP §7.15 RL18）`);
md.push(`- 时间：${new Date().toISOString()}`, "");
md.push("| 档位 | 对象 | 结果 |", "| --- | --- | --- |");
for (const x of rows) {
  const cell = x.skip ? `跳过：${x.skip}` : x.ok ? "✓ 对齐" : `✗ ${x.jumps}`;
  md.push(`| ${x.width} | ${x.name} | ${cell} |`);
}
const bad = rows.filter((x) => x.jumps);
if (stretched.length) {
  md.push("", "## 被内容撑高的表格行（不判红，需人核是否有列宽过窄导致的换行）", "");
  for (const s2 of [...new Set(stretched)]) md.push(`- ${s2}`);
}
if (bad.length) {
  md.push("", "## 不一致明细", "");
  for (const x of bad) for (const w of x.why) md.push(`- ${x.width} ${x.name} · ${w}`);
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, `kit-values${SKIN === "hig" ? "" : "-" + SKIN}.md`), md.join("\n") + "\n");

console.log(`kit ${spec.kit?.version || "?"} · 档位 ${WIDTHS.join("/")} · 对象 ${CASES.length} + 内容区宽度 · 不一致 ${red}`);
for (const x of bad) console.log(`  ✗ ${x.width} ${x.name}: ${x.jumps}`);
console.log(`报告 design/render-audit/kit-values${SKIN === "hig" ? "" : "-" + SKIN}.md`);
process.exit(red ? 1 : 0);
