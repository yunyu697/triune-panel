#!/usr/bin/env node
/* P3：从设计基准实测生成合同（桌面 + 移动两档）。
 *
 * 输入：design/source/v2/<skin>.html（self-baseline，见 freeze-baseline.mjs）
 * 输出：design/design-contract.json + design/DESIGN-CONTRACT.md
 *
 * 合同里每个数字都来自本次实测；脚本不读 CSS、不手填。
 * 覆盖：壳层（导航区/底栏、顶栏、内容容器），不含依赖数据量的内容块。
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(path.join(process.cwd(), ".e2e", "x.js"));
const { chromium } = require("playwright");

const V2 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = path.resolve(V2, "..", "..");
const OUT = path.join(ROOT, "design");
const SKINS = ["base", "hig", "m3", "ant"];
const STATE = "overview";

const VIEWPORTS = [
  {
    key: "desktop",
    size: [1440, 900],
    selectors: {
      shell: ".shell", side: ".side", logo: ".logo", nav: "#nav",
      navItem: "#nav .nav-item.on", cmdbar: ".cmdbar", content: ".content",
    },
  },
  {
    key: "mobile",
    size: [390, 844],
    selectors: {
      shell: ".shell", cmdbar: ".cmdbar", bottomBar: ".side",
      mnavItem: ".mnav-item.on", content: ".content",
    },
  },
];

const shape = JSON.parse(fs.readFileSync(path.join(V2, "tokens", "shape.json"), "utf8")).shapes;
const skinsJson = JSON.parse(fs.readFileSync(path.join(V2, "tokens", "skins.json"), "utf8")).skins;

const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || "chrome" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const render = {};
const navCount = {};

for (const vp of VIEWPORTS) {
  await page.setViewportSize({ width: vp.size[0], height: vp.size[1] });
  for (const skin of SKINS) {
    const file = path.join(ROOT, "design", "source", "v2", `${skin}.html`);
    if (!fs.existsSync(file)) throw new Error(`缺少设计基准 ${file}，先跑 freeze-baseline.mjs`);
    await page.goto("file://" + file + "#demo", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".shell", { timeout: 15000 });
    await page.waitForTimeout(700);

    const measured = await page.evaluate((sels) => {
      const root = document.querySelector(".shell").getBoundingClientRect();
      const out = {};
      for (const [key, sel] of Object.entries(sels)) {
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
    }, vp.selectors);

    render[skin] = render[skin] || {};
    render[skin][vp.key] = measured;
    navCount[skin] = await page.evaluate(() => document.querySelectorAll("#nav .nav-item").length);
    const missing = Object.entries(measured).filter(([, v]) => !v).map(([k]) => k);
    if (missing.length) throw new Error(`${skin}@${vp.key} 读不到：${missing.join(", ")}`);
    console.log(`✓ ${skin}@${vp.key}: ${Object.keys(measured).length} 个元素`);
  }
}

await browser.close();

const contract = {
  schemaVersion: 1,
  project: "triune-panel",
  baseline: "self",
  generatedAt: new Date().toISOString(),
  state: STATE,
  viewport: VIEWPORTS[0].size,
  viewports: VIEWPORTS.map((v) => ({ key: v.key, size: v.size, selectors: Object.keys(v.selectors) })),
  themes: Object.fromEntries(SKINS.map((s) => [s, {
    light: {
      sideW: shape[s].structure.sideW,
      barH: shape[s].structure.barH,
      navH: shape[s].navH,
      btnH: shape[s].btnH,
      inputH: shape[s].inputH,
      radius: { nav: shape[s].nav, btn: shape[s].btn, input: shape[s].input, card: shape[s].card },
    },
    meta: { label: shape[s].label, basis: shape[s].basis, kitState: skinsJson[s].kitState || "custom" },
  }])),
  structure: Object.fromEntries(SKINS.map((s) => [s, {
    navItems: navCount[s],
    container: shape[s].structure.container,
    apply: shape[s].structure.apply,
    railWidth: shape[s].structure.sideW,
  }])),
  render,
};

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "design-contract.json"), JSON.stringify(contract, null, 2) + "\n");

const md = [];
md.push("# 设计合同（自动生成）", "");
md.push("- 基准：`design/source/v2/*.html`（**self-baseline**：由当前实现冻结，不是外部设计稿，原因见 `DEVIATIONS.md`）");
md.push(`- 视口：${VIEWPORTS.map((v) => `${v.key} ${v.size[0]}×${v.size[1]}`).join(" / ")}；状态：\`${STATE}\`，deviceScaleFactor=1`);
md.push(`- 生成：\`node design/v2/scripts/build-contract.mjs\`（${contract.generatedAt}）`);
md.push("- 覆盖：壳层（导航区/底栏、顶栏、内容容器）。内容块随数据量变化，不纳入本轮几何比对。", "");
for (const vp of VIEWPORTS) {
  md.push(`## ${vp.key}（${vp.size[0]}×${vp.size[1]}）`, "");
  md.push("| 皮肤 | 元素 | x | y | w | h | 底色 | 圆角 |");
  md.push("|---|---|---|---|---|---|---|---|");
  for (const s of SKINS) {
    for (const [k, v] of Object.entries(render[s][vp.key])) {
      md.push(`| ${s} | \`${k}\` | ${v.x} | ${v.y} | ${v.w} | ${v.h} | \`${v.bg}\` | ${v.radius} |`);
    }
  }
  md.push("");
}
md.push("## 尺寸令牌", "");
md.push("| 皮肤 | 侧栏 | 顶栏 | 导航项 | 按钮 | 输入 | 导航圆角 | 卡片圆角 |");
md.push("|---|---|---|---|---|---|---|---|");
for (const s of SKINS) {
  const t = contract.themes[s].light;
  md.push(`| ${s} | ${t.sideW} | ${t.barH} | ${t.navH} | ${t.btnH} | ${t.inputH} | ${t.radius.nav} | ${t.radius.card} |`);
}
md.push("", "## 结构", "");
md.push("| 皮肤 | 导航项数 | 容器形态 | 主操作落点 |");
md.push("|---|---|---|---|");
for (const s of SKINS) {
  const st = contract.structure[s];
  md.push(`| ${s} | ${st.navItems} | ${st.container} | ${st.apply} |`);
}
md.push("", "## 验收口径", "",
  "- 几何：相对 `.shell` 的局部坐标，容差 2px。",
  "- 桌面 `.content`、移动 `.shell` / `.content` 的高度随内容变化，列入 `skipHeight`，只比 x/y/w。",
  "- 颜色：按白底合成后比较；圆角允许 0.5px 取整误差。",
  "- 门禁：`node .e2e/design-audit.mjs`，输出 `design/render-audit/audit.{json,md}`，未达标非零退出。", "");
fs.writeFileSync(path.join(OUT, "DESIGN-CONTRACT.md"), md.join("\n"));
console.log("✓ design-contract.json / DESIGN-CONTRACT.md（桌面 + 移动）");
