#!/usr/bin/env node
/* 把「原版运行界面」+ 皮肤层合成一份可交互设计稿。
 *
 * 为什么是合成而不是另写一份：上一版 design/v2 是从零重画的，菜单结构、
 * 配色方案、亮暗入口全都跟着重做了一遍，等于把原版的外观菜单换掉了。
 * 现在这份的 DOM 100% 来自 ../../demo.html（= internal/webui 的构建产物，
 * 9 个视图、四组导航、主题外观弹窗都是原装），本脚本只做三件事：
 *   1. 往 <head> 注入 skins/*.css
 *   2. 往「主题外观」弹窗里追加一行「皮肤」（其余菜单项一个不动）
 *   3. 往 </body> 前注入皮肤选择脚本
 * 所以「菜单结构没变」是可以拿 DOM 比出来的，不靠口头保证。
 *
 * 用法：node scripts/build-preview.mjs
 *   输出 design/v2/panel.html
 *   同时把原版 14 个主题组合解析成 tokens/schemes.json（验收的唯一色值来源）
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const v2 = resolve(here, "..");
const repo = resolve(v2, "../..");

const DEMO = resolve(repo, "demo.html");
const OUT = resolve(v2, "panel.html");

const SKIN_ROW = `          <div class="tpop-sub">皮肤<span class="n" id="skinNow">原版</span></div>
          <div class="mode-seg axis-seg skin-seg" id="skinSeg">
            <button data-v="base" data-skin-id="base" aria-pressed="true">原版</button>
            <button data-v="hig" data-skin-id="hig" aria-pressed="false">Apple HIG</button>
            <button data-v="m3" data-skin-id="m3" aria-pressed="false">Material 3</button>
            <button data-v="ant" data-skin-id="ant" aria-pressed="false">Ant Design</button>
          </div>
`;

const SKIN_BOOT = `
<script>
/* 皮肤选择：?skin= > 本机记忆 > 原版。只碰 data-skin 一个属性，
   配色仍由原版 initTheme() 按 triune_mode / triune_scheme 写入。 */
(function () {
  var KEY = "triune_skin", IDS = ["base", "hig", "m3", "ant"];
  var NAME = { base: "原版", hig: "Apple HIG", m3: "Material 3", ant: "Ant Design" };
  var q = new URLSearchParams(location.search).get("skin");
  var cur = IDS.indexOf(q) >= 0 ? q : null;
  if (!cur) { try { cur = localStorage.getItem(KEY); } catch (e) {} }
  if (IDS.indexOf(cur) < 0) cur = "base";
  function apply(s, save) {
    cur = s;
    document.documentElement.setAttribute("data-skin", s);
    var seg = document.getElementById("skinSeg");
    if (seg) Array.prototype.forEach.call(seg.querySelectorAll("button"), function (b) {
      var on = b.getAttribute("data-skin-id") === s;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    var now = document.getElementById("skinNow");
    if (now) now.textContent = NAME[s];
    if (save) { try { localStorage.setItem(KEY, s); } catch (e) {} }
  }
  apply(cur, false);
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest ? e.target.closest("#skinSeg button") : null;
    if (!b) return;
    e.preventDefault();
    apply(b.getAttribute("data-skin-id"), true);
  });
  window.setSkin = apply;
})();
</script>
`;

const LOGIN_BOOT = `
<script>
(function () {
  /* 设计稿要能停在登录页：原版演示模式（#demo）会直接 showApp()，
     登录页永远不出现。?login=1 时在 app.js 启动之后把两屏换回来，
     只在预览链接上生效，不改原版逻辑。 */
  var wantLogin = new URLSearchParams(location.search).get("login");
  function showLoginView() {
    var l = document.getElementById("login"), a = document.getElementById("app");
    if (!l || !a) return false;
    a.classList.add("hide");
    l.classList.remove("hide");
    document.documentElement.removeAttribute("data-boot");
    var fh = document.getElementById("forgot_hint");
    if (fh) fh.classList.remove("hide");
    return true;
  }
  window.showLoginView = showLoginView;
  /* ?login=2fa 展开二次验证行；?login=err 保留一条错误提示。
     两者都只为看设计，不改原版登录逻辑。 */
  function showStates() {
    if (wantLogin === "2fa") {
      var row = document.getElementById("l2fa_row");
      var lb = document.getElementById("l2fa_label"), hint = document.getElementById("l2fa_hint");
      var code = document.getElementById("lcode");
      if (row) row.classList.remove("hide");
      if (lb) lb.textContent = "动态口令（验证器 App）";
      if (hint) hint.textContent = "演示模式：输入 123456";
      if (code && !code.value) code.value = "123456";
    }
    if (wantLogin === "err") {
      var box = document.getElementById("toasts");
      if (box && !box.querySelector(".toast.err")) {
        var el = document.createElement("div");
        el.className = "toast err";
        el.setAttribute("data-preview", "1");
        el.innerHTML = '<b style="color:var(--err)">\u2715</b><span>&#29992;&#25143;&#21517;&#25110;&#23494;&#30721;&#38169;&#35823;</span>';
        box.appendChild(el);
      }
    }
  }
  if (wantLogin) [0, 60, 240, 700].forEach(function (t) { setTimeout(function () { showLoginView(); showStates(); }, t); });
})();
</script>
`;

function fail(msg) {
  console.error("✗ " + msg);
  process.exit(1);
}

/* ---------- 1. 解析原版主题令牌 ---------- */
const demo = await readFile(DEMO, "utf8");
const bi = demo.indexOf("/* THEME:BEGIN");
const bj = demo.indexOf("/* THEME:END */");
if (bi < 0 || bj < 0) fail("demo.html 里找不到 THEME:BEGIN/END，原版主题块被动了");

const block = demo.slice(bi, bj);
const combos = {};
const comboRe = /\[data-mode="(\w+)"\]\[data-scheme="(\w+)"\]\{([^}]*)\}/g;
for (const m of block.matchAll(comboRe)) {
  const vars = {};
  for (const d of m[3].matchAll(/(--[\w-]+):([^;]+);/g)) vars[d[1]] = d[2].trim();
  combos[`${m[1]}/${m[2]}`] = vars;
}
const schemeIds = [...new Set(Object.keys(combos).map(k => k.split("/")[1]))].sort();
/* v3.5.3 把配色补到 8 套（新增紫罗兰）后，这里的期望值一直停在 7，
   稿从此重建不了——`panel.html` 冻结在 7 套那一版，任何「按稿 789 对齐」的说法
   读到的都是过期产物。数量与名字表一起跟上，别再让稿掉队。 */
if (schemeIds.length !== 8) fail(`期望 8 套配色，解析到 ${schemeIds.length}：${schemeIds}`);
if (Object.keys(combos).length !== 16) fail(`期望 16 个亮暗组合，解析到 ${Object.keys(combos).length}`);

const NAMES = { azure: "蔚蓝", indigo: "靛夜", forest: "森野", rose: "玫瑰", solar: "暖阳", steel: "雾蓝", ocean: "海盐", violet: "紫罗兰" };
await writeFile(resolve(v2, "tokens/schemes.json"), JSON.stringify({
  "$comment": "从 demo.html 的 THEME 块解析而来，是验收比对的唯一色值来源；不要手改，改原版主题请跑 deploy/build-theme.py 后重新生成。",
  generatedFrom: "demo.html#THEME",
  modes: ["light", "dark"],
  schemes: schemeIds.map(id => ({ id, name: NAMES[id] || id })),
  combos
}, null, 2) + "\n", "utf8");

/* ---------- 2. 注入皮肤 ---------- */
const hig = await readFile(resolve(v2, "skins/hig.css"), "utf8");
const m3 = await readFile(resolve(v2, "skins/m3.css"), "utf8");

/* 插在「亮色/暗色」之后、「色彩方案」之前：皮肤是骨架层，比配色更靠前；
   同时保证一屏之内看得见，不用滚弹窗。 */
const anchorRow = /(\s*<div class="tpop-sub">色彩方案)/;
if (!anchorRow.test(demo)) fail("主题外观弹窗里找不到「色彩方案」，原版外观菜单结构变了，注入点失效");

/* demo.html 已经不只是一个壳：皮肤分段、皮肤样式块、triune_skin 接线
   都已经落在运行界面里了。这里只在它还没接的时候补，接了就直接沿用，
   否则 #skinSeg 会出现两份（实测症状：皮肤行 6 个按钮、断言判红）。 */
const runtimeSkins = demo.includes('id="skinSeg"');
let html = runtimeSkins
  ? demo
  : demo.replace(anchorRow, (all) => "\n" + SKIN_ROW + all.trimStart().replace(/^/, " "));
if (!runtimeSkins) {
  html = html.replace("</head>", `<style id="skin-css" data-skins="hig,m3,ant">\n${hig}\n${m3}\n${ant}</style>\n</head>`);
  html = html.replace("</body>", SKIN_BOOT + LOGIN_BOOT + "</body>");
}
if (runtimeSkins) html = html.replace("</body>", LOGIN_BOOT + "</body>");
if (runtimeSkins) console.log("· 运行界面已自带皮肤层，panel.html 直接沿用（只补登录页预览开关）");

if (!html.includes('id="skinSeg"')) fail("皮肤行没注入成功");
await writeFile(OUT, html, "utf8");

console.log(`✓ panel.html  ${(html.length / 1024).toFixed(0)} KB  ← demo.html + skins`);
console.log(`✓ tokens/schemes.json  ${schemeIds.length} 套配色 × 2 模式 = ${Object.keys(combos).length} 组`);
