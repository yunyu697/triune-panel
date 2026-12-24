/* 配色卡「各画各的」回归（离线 demo）。
 *
 * 用户报：换一个配色方案，七张预览卡的颜色全跟着一起变。
 * 根因：schemeVars() 用一个带 data-mode/data-scheme 的探针 div 去读变量，
 * 但令牌规则的选择器是 `html[data-mode="…"][data-scheme="…"]`——只对根元素
 * 生效，探针一条规则都匹配不到，读回来的是继承自 <html> 的当前方案。
 * 于是七张卡画的是同一套颜色。
 *
 * 判据（不与被测代码共用读取路径）：
 *   1. 期望值从样式表 CSSOM 里按选择器取出 --acc，而不是再读一遍 DOM 变量；
 *   2. 七张卡的主色必须两两不同，且逐张等于它自己方案的值；
 *   3. 切换配色后，其余六张卡的 hex 一个字都不许变（这正是用户看到的症状）；
 *   4. 亮 / 暗两套各自成立。
 */
const { launch, evalStable } = require("./browser");
const path = require("path");

const URL = "file://" + path.resolve(__dirname, "..", "demo.html") + "#demo";
// 配色套数不写死：页面起来后从样式表里读（生成器按配色表顺序输出，最后一支是
// 当前「最新加的那套」）。加一套配色不该让这个脚本红。
let SCHEMES = [];

let pass = 0, fail = 0;
const ck = (n, want, got) => {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${n}${ok ? "" : `  期望=[${JSON.stringify(want)}] 实际=[${JSON.stringify(got)}]`}`);
};

/* 从样式表里取出指定模式 / 方案的 --acc。这是与页面渲染无关的第二条读取路径：
   只要卡上的颜色不是按「它自己那张表的方案」画的，这里就对不上。 */
const readTokens = mode => evalStable(page, m => {
  const want = new RegExp(`html\\[data-mode="${m}"\\]\\[data-scheme="([a-z]+)"\\]`);
  const out = {};
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch (e) { continue; } // 跨域表读不到就跳过
    for (const r of rules || []) {
      const sel = r.selectorText || "";
      const hit = sel.match(want);
      if (hit) out[hit[1]] = (r.style.getPropertyValue("--acc") || "").trim();
    }
  }
  return out;
}, mode);

const cardHex = () => evalStable(page, () =>
  Object.fromEntries([...document.querySelectorAll("#schemes .scheme")]
    .map(c => [c.dataset.s, c.querySelector(".hex").textContent.trim()])));

const openPopover = () => evalStable(page, () => {
  const pop = document.querySelector(".tpop");
  const vis = pop && pop.getBoundingClientRect().height > 0;
  if (!vis) document.querySelector(".theme-btn, #themeBtn").click();
  return true;
});

let page;

(async () => {
  const browser = await launch();
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(URL);
  await page.waitForTimeout(300);
  await openPopover();
  await page.waitForTimeout(120);

  SCHEMES = Object.keys(await readTokens("light"));
  ck("浮层里张数 = 样式表里的方案套数", SCHEMES.length,
     await evalStable(page, () => document.querySelectorAll("#schemes .scheme").length));

  for (const mode of ["light", "dark"]) {
    console.log(`\n[${mode}]`);
    await evalStable(page, m => {
      document.querySelector(`#modeSeg button[data-mode="${m}"]`).click();
    }, mode);
    await page.waitForTimeout(100);
    await openPopover();
    await page.waitForTimeout(80);

    const tokens = await readTokens(mode);
    ck(`${mode} 每套 --acc 都读得到`, SCHEMES.length,
       SCHEMES.filter(s => tokens[s]).length);

    const hex = await cardHex();
    ck(`${mode} 全部卡两两不同`, SCHEMES.length, new Set(Object.values(hex)).size);
    const mismatched = SCHEMES.filter(s => !String(hex[s] || "").startsWith(tokens[s] || "\u0000"));
    ck(`${mode} 每张卡等于它自己方案的 --acc`, [], mismatched);

    // 逐个点一遍：其余卡的颜色不许动（用户报的就是这个）
    let before = hex;
    const drift = [];
    for (const s of SCHEMES) {
      await openPopover();
      await evalStable(page, id => document.querySelector(`#schemes .scheme[data-s="${id}"]`).click(), s);
      await page.waitForTimeout(60);
      await openPopover();
      const now = await cardHex();
      for (const other of SCHEMES) {
        if (other !== s && now[other] !== before[other]) drift.push(`${s}→${other}: ${before[other]} 变 ${now[other]}`);
      }
      before = now;
    }
    ck(`${mode} 逐张切一遍，其他卡颜色不变`, [], drift);

    const active = await evalStable(page, () => {
      const c = document.querySelector("#schemes .scheme.on");
      return c ? c.dataset.s : "none";
    });
    ck(`${mode} 有且只有一张选中且是最后点的`, SCHEMES[SCHEMES.length - 1], active);
  }

  ck("无脚本错误", [], errors);
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });