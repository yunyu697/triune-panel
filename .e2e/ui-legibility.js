/* 可读性门禁：把「三层皮肤 × 亮暗 × 7 配色」按方法判一遍，而不是抽几个样本。
 *
 * 为什么会有这条：v2.4.1 对账时量器只查了「文字 / 文字底」四行阈值，全绿；
 * 用户当场指出 M3 皮肤「可读性非常差」。真实原因是失效 100% 发生在「面 / 面」——
 * 卡面与页面 1.04、输入框与卡面 1.003，靠 border:1px transparent + box-shadow:none
 * 把两条层级线索一起抽掉。阈值没报错，因为阈值量的不是那件事。
 *
 * 所以这里不判「某个比值过没过」，判四条方法：
 *   A 线索预算：每一对需要区分开的「面」，至少要有两条独立线索
 *     （填色差 / 描边 / 阴影）。一条都没有 = 层级消失；只有一条 = 靠运气。
 *   B 实心面墨色：带 --on-acc 文字的实心按钮，渐变两端都要扛得住；
 *     两端里最差的那个才是用户看到的那个。
 *   C 浮层：弹窗 / 主题浮层的面板 vs 遮罩、面板内的输入框 vs 面板、面板内文字。
 *     浮层是「另一套面」，主页面全绿时它照样能糊成一片。
 *   D 逐条文字：全页每个文本节点用 Range 取真实文本矩形算墨色；阈值只用
 *     WCAG 底线（正文 4.5 / 大字 3.0），这是外部标准，不是自拟目标值。
 * 外加两条断言：环卡文字不得与 /api/status 互否（UI-01）；手机 390 不横向溢出。
 *
 * 样本数一律先断言：量不到就报错，不报绿——零样本和真没问题在输出上长得一样。
 *
 * 用法：node .e2e/ui-legibility.js
 *   E2E_TP_BIN=...     复用已编译二进制
 *   E2E_CHANNEL=bundled  CI 用 Playwright 自带 Chromium
 *   VERBOSE=1           打印每个组合的读数
 *   TEXT_VIEWS=a,b,c    覆盖逐条文字要扫的页面（默认 overview,ops,inbounds,gen,settings）
 *   SKIP_MOBILE=1       跳过手机 390 这一遍
 */
const fs = require("fs");
const os = require("os");
const net = require("net");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const { launch } = require("./browser");

const ROOT = path.resolve(__dirname, "..");
const PASS = "E2e-Passw0rd-2026";
const SKINS = ["base", "hig", "m3", "ant"];
const MODES = ["light", "dark"];
const SCHEMES = ["azure", "indigo", "forest", "rose", "solar", "steel", "ocean"];
const VERBOSE = !!process.env.VERBOSE;
const NO_ANIM = "*,*::before,*::after{transition:none!important;animation:none!important}";
const TEXT_VIEWS = (process.env.TEXT_VIEWS || "overview,ops,inbounds,gen,settings").split(",").filter(Boolean);

let pass = 0, fail = 0;
function ck(name, ok, detail) {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : "  → " + detail}`);
}

/* ---------------- 颜色（Node 侧：判按钮与契约） ---------------- */
function parseColor(s) {
  if (!s) return null;
  s = s.trim();
  let m = /^rgba?\(([^)]+)\)$/.exec(s);
  if (m) {
    const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  // Chrome 对 color-mix()/相对色会算成 color(srgb r g b / a)，分量是 0..1 的浮点。
  // 只认 rgb()/hex 的话，所有经过 color-mix 的面都会解析失败并被当成「无对比差」，
  // 于是整套 M3 皮肤（表面色全是 color-mix 派生）会被判成「零线索」——假红。
  m = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(s);
  if (m) {
    return { r: m[1] * 255, g: m[2] * 255, b: m[3] * 255, a: m[4] == null ? 1 : Number(m[4]) };
  }
  m = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h.split("").map(c => c + c).join("");
    return {
      r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16),
      a: h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
    };
  }
  return null;
}
function over(fg, bg) {
  if (!fg) return bg;
  const a = fg.a == null ? 1 : fg.a;
  if (a >= 1 || !bg) return { r: fg.r, g: fg.g, b: fg.b, a: 1 };
  return {
    r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a), a: 1
  };
}
function lum(c) {
  const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}
function ratio(a, b) {
  if (!a || !b) return 1;
  const l1 = lum(a), l2 = lum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function rgbText(c) {
  return c ? `rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})` : "?";
}

/* ---------------- 后端 ---------------- */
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
function api(p, opts = {}) {
  return fetch(BASE + p, opts).then(async r => ({ status: r.status, json: await r.json().catch(() => ({})) }));
}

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
    builtBin = path.join(__dirname, "tp-ui-legibility");
    execFileSync(go, ["build", "-o", builtBin, "./cmd/server"], { cwd: ROOT, stdio: "inherit" });
    bin = builtBin;
  }
  const port = await freePort();
  BASE = "http://127.0.0.1:" + port;
  dataDir = fs.mkdtempSync(path.join(__dirname, "legib-data-"));
  server = spawn(bin, ["serve", "-addr", "127.0.0.1:" + port, "-data", dataDir],
    { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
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

/* ---------------- 页面侧取数工具 ----------------
 * 颜色解析、祖先链合成、文本矩形都必须在页面里做：只有页面拿得到真实的
 * getComputedStyle 与 Range。addInitScript 注入，每次导航自动重装。 */
function installPageUtil() {
  const P = s => {
    if (!s) return null;
    s = String(s).trim();
    let m = /^rgba?\(([^)]+)\)$/.exec(s);
    if (m) {
      const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    }
    m = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(s);
    if (m) return { r: m[1] * 255, g: m[2] * 255, b: m[3] * 255, a: m[4] == null ? 1 : Number(m[4]) };
    m = /^#([0-9a-f]{3,8})$/i.exec(s);
    if (m) {
      let h = m[1];
      if (h.length === 3) h = h.split("").map(c => c + c).join("");
      return {
        r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16),
        a: h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
      };
    }
    return null;
  };
  /* 标准 source-over。以前只按 fg 的 alpha 混，把半透明的“底”当成纯黑，
     玻璃面 .82 白压在 transparent black 上就成了 rgb(209,209,209)——
     一个页面上根本不存在的颜色，却能把 6.2:1 判成 4.05。 */
  const over = (fg, bg) => {
    if (!fg) return bg;
    const fa = fg.a == null ? 1 : fg.a;
    if (!bg) return { r: fg.r, g: fg.g, b: fg.b, a: fa };
    const ba = bg.a == null ? 1 : bg.a;
    if (fa >= 1) return { r: fg.r, g: fg.g, b: fg.b, a: 1 };
    const oa = fa + ba * (1 - fa);
    if (oa <= 0) return { r: 0, g: 0, b: 0, a: 0 };
    return {
      r: (fg.r * fa + bg.r * ba * (1 - fa)) / oa,
      g: (fg.g * fa + bg.g * ba * (1 - fa)) / oa,
      b: (fg.b * fa + bg.b * ba * (1 - fa)) / oa,
      a: oa
    };
  };
  const lum = c => {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const ratio = (a, b) => {
    if (!a || !b) return 1;
    const l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const cumOpacity = el => {
    let o = 1, n = el;
    while (n && n !== document.documentElement) {
      const v = parseFloat(getComputedStyle(n).opacity);
      if (!isNaN(v)) o *= v;
      n = n.parentElement;
    }
    return o;
  };
  const visible = el => {
    let n = el;
    while (n && n !== document.documentElement) {
      const s = getComputedStyle(n);
      if (s.display === "none" || s.visibility === "hidden" || s.opacity === "0") return false;
      if (n.hasAttribute && (n.hasAttribute("hidden") || n.getAttribute("aria-hidden") === "true")) return false;
      if (n.classList && n.classList.contains("view") && !n.classList.contains("active")) return false;
      if (n.classList && n.classList.contains("overlay") && !n.classList.contains("show")) return false;
      n = n.parentElement;
    }
    return true;
  };
  /* 祖先链逐层合成，**从近到远，遇到第一个真正不透明的层就停**。
     两条都是踩出来的：
       · 父容器经常是 rgba(0,0,0,0)，把它当「页面」会把卡面与页面算成同色；
       · 页面级装饰渐变在卡面之下，卡面不透明之后它根本影响不到文字，
         若还把它当候选底，muted 字会被算成压在深色端上——假红。
     渐变层按每个停靠色各算一份候选（用户看到的是最不利的那一段），
     有渐变时这一层就由渐变取代底色，不再把「忽略渐变」的底色也算一份。 */
  const bgCandidates = el => {
    const chain = [];
    let n = el;
    while (n) { chain.push(n); n = n.parentElement; }
    let cands = [null];
    let opaque = false;
    for (const e of chain) {
      const s = getComputedStyle(e);
      const c = P(s.backgroundColor);
      if (c && c.a > 0.001) {
        /* 近层压在远层上：over(已累积的near, 这层far)。反过来写会让不透明层
           把半透明遮罩整个吃掉——弹窗遮罩 58% 黑就是这么消失的，
           背景一路穿到 body 的花纹高光，判出一堆假红。 */
        cands = cands.map(b => (b ? over(b, c) : c));
        if (c.a >= 0.999) opaque = true;
      }
      const img = s.backgroundImage || "none";
      if (img.indexOf("gradient") >= 0) {
        const cols = (img.match(/rgba?\([^)]*\)|color\(srgb[^)]*\)/g) || []).map(P).filter(Boolean);
        if (cols.length) {
          const next = [];
          for (const cc of cols) for (const b of cands) next.push(b ? over(b, cc) : cc);
          cands = next;
          opaque = cols.every(x => x.a >= 0.999);
        }
      }
      if (opaque) break;
    }
    return cands.map(b => (!b ? { r: 255, g: 255, b: 255, a: 1 }
      : b.a < 1 ? over(b, { r: 255, g: 255, b: 255, a: 1 }) : b));
  };
  const pathOf = el => {
    const parts = [];
    let n = el;
    for (let i = 0; i < 3 && n && n.nodeType === 1; i++) {
      let s = n.tagName.toLowerCase();
      if (n.id) s += "#" + n.id;
      else if (typeof n.className === "string" && n.className.trim()) s += "." + n.className.trim().split(/\s+/).slice(0, 2).join(".");
      parts.unshift(s);
      n = n.parentElement;
    }
    return parts.join(" ");
  };
  /* 一个「面」：自己合成后的颜色、相对身后那层底的填色比、描边与阴影。 */
  const faceOf = el => {
    if (!el) return null;
    const cs = getComputedStyle(el);
    const backdrop = bgCandidates(el.parentElement)[0];
    const self = over(P(cs.backgroundColor), backdrop);
    return {
      fill: ratio(self, backdrop), borderW: cs.borderTopWidth, borderC: cs.borderTopColor,
      shadow: cs.boxShadow, radius: cs.borderTopLeftRadius, self, backdrop
    };
  };
  /* 逐条文字：Range 取真实文本矩形（元素矩形会把背板算进采样框），
     跳过不可见、脚本、原生控件；样本数与最差值一起返回。 */
  const sweep = rootSel => {
    const root = rootSel ? document.querySelector(rootSel) : document.body;
    if (!root) return { n: 0, badCount: 0, bad: [], worst: null };
    const out = [];
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = tw.nextNode())) {
      const text = (node.nodeValue || "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el || el.closest("script,style,noscript,svg,select,option,textarea")) continue;
      /* 置灰的控件不属于「要读的内容」：WCAG 也把 inactive 控件排除在
         正文对比度之外。之前把它算进红项，等于用尺子去责怪一个本来
         就按惯例灰掉的按钮。 */
      if (el.closest("[disabled],[aria-disabled='true']")) continue;
      if (!visible(el)) continue;
      const rng = document.createRange();
      rng.selectNodeContents(node);
      const rects = Array.from(rng.getClientRects()).filter(r => r.width > 0.5 && r.height > 0.5);
      if (!rects.length) continue;
      const cs = getComputedStyle(el);
      const base = P(cs.color);
      if (!base) continue;
      const op = cumOpacity(el);
      const fg = { r: base.r, g: base.g, b: base.b, a: (base.a == null ? 1 : base.a) * op };
      let worst = Infinity, worstBg = null;
      for (const bg of bgCandidates(el)) {
        const v = ratio(over(fg, bg), bg);
        if (v < worst) { worst = v; worstBg = bg; }
      }
      if (!isFinite(worst)) continue;
      const fs = parseFloat(cs.fontSize) || 16;
      const fw = parseInt(cs.fontWeight, 10) || 400;
      /* 只有符号没有字的节点（表格里的「—」「·」占位）按图形元素对待，
         用 3.0 的底线；它承担的是「这里没有」，不是一段要读的话。 */
      const mark = !/[\p{L}\p{N}]/u.test(text);
      const need = mark ? 3 : (fs >= 24 || (fs >= 18.66 && fw >= 700)) ? 3 : 4.5;
      out.push({ t: text.slice(0, 26), sel: pathOf(el), ratio: worst, need, fs, fw, bg: worstBg });
    }
    const bad = out.filter(x => x.ratio < x.need - 0.005).sort((a, b) => a.ratio - b.ratio);
    out.sort((a, b) => a.ratio - b.ratio);
    return { n: out.length, badCount: bad.length, bad: bad.slice(0, 6), worst: out[0] || null };
  };
  window.__L = { parse: P, over, ratio, visible, bgCandidates, faceOf, sweep, pathOf };
}

/* ---------------- 判据 ---------------- */
const NO_SURFACE = "页面上找不到要量的面，量不到就没法判（不是没问题）";

function judgeFace(label, f, need = 2) {
  if (!f) { ck(label, false, NO_SURFACE); return; }
  const borderC = parseColor(f.borderC);
  const bw = parseFloat(f.borderW) || 0;
  const border = bw > 0 && borderC && borderC.a > 0.05 ? ratio(over(borderC, f.self), f.self) : 1;
  const shadow = !!f.shadow && f.shadow !== "none";
  const clues = [];
  if (f.fill >= 1.02) clues.push("填色 " + f.fill.toFixed(3));
  if (border >= 1.15) clues.push("描边 " + border.toFixed(3));
  if (shadow) clues.push("阴影");
  const ok = clues.length >= need;
  if (VERBOSE || !ok) {
    console.log(`  ${label} 填色=${f.fill.toFixed(3)} 描边=${border.toFixed(3)} 阴影=${shadow ? "有" : "无"} 线索=${clues.length}`);
  }
  ck(label, ok, "只有 " + clues.length + " 条线索 [" + clues.join(" / ") + "]（" + rgbText(f.self) + " 叠在 " + rgbText(f.backdrop) + " 上）");
}

function judgeInk(label, ink) {
  if (!ink) { ck(label, false, "没有可量的实心面文字"); return; }
  const fg = parseColor(ink.color);
  let worst = Infinity, worstBg = null;
  for (const st of ink.stops) {
    const bg = parseColor(st);
    const r = ratio(fg, bg);
    if (r < worst) { worst = r; worstBg = st; }
  }
  const ok = worst >= 4.5;
  if (VERBOSE || !ok) console.log(`  ${label} 墨色 ${worst.toFixed(2)}:1（最差端 ${worstBg}）`);
  ck(label, ok, worst.toFixed(2) + ":1 @ " + worstBg);
}

function judgeText(label, r, minNodes) {
  if (!r) { ck(label, false, "没拿到量器结果"); return; }
  ck(label + " 样本数 ≥ " + minNodes + "（零样本不许报绿）", r.n >= minNodes, "只量到 " + r.n + " 个文本节点");
  const worstTxt = r.worst ? `${r.worst.sel}「${r.worst.t}」${r.worst.ratio.toFixed(2)}:1(需${r.worst.need})` : "无";
  if (VERBOSE) console.log(`  ${label} ${r.n} 条文本，最差 ${worstTxt}`);
  const detail = r.bad.slice(0, 3).map(b => `${b.sel}「${b.t}」${b.ratio.toFixed(2)}<${b.need}`).join(" | ");
  ck(`${label} 逐条文字墨色达标（${r.n} 条）`, r.badCount === 0, `${r.badCount} 条不达标：${detail}`);
}

/* ---------------- 页面内取数 ---------------- */
const MEASURE = function () {
  const L = window.__L;
  /* 概览的面是 .wb-card，不是 .card。早先退回全局 .card，会抓到别的
     视图里一张隐藏卡片——量出来的数看着正常，其实量的不是用户眼前的页。 */
  const card = document.querySelector("#v-overview .wb-card")
    || document.querySelector(".view.active .card")
    || document.querySelector(".card");
  const out = {};
  if (card && card.offsetParent !== null) out.surface = L.faceOf(card);
  else out.surfaceMissing = card ? "卡片在但不可见（隐藏视图？）" : "没有卡片";

  const btns = [...document.querySelectorAll(".btn.primary")].filter(b => b.offsetParent !== null);
  const btn = btns[0] || null;
  if (btn) {
    const bc = getComputedStyle(btn);
    const stops = (bc.backgroundImage.match(/rgba?\([^)]*\)|color\(srgb[^)]*\)/g) || []);
    out.btn = {
      text: btn.textContent.trim().slice(0, 12),
      color: bc.color,
      stops: stops.length ? stops : [bc.backgroundColor]
    };
  }
  const sa = document.querySelector(".side-apply");
  if (sa) {
    const sc = getComputedStyle(sa);
    out.sideApply = {
      color: sc.color,
      stops: (sc.backgroundImage.match(/rgba?\([^)]*\)|color\(srgb[^)]*\)/g) || [sc.backgroundColor])
    };
  }
  return out;
};

const MEASURE_OVERLAY = function (id) {
  const L = window.__L;
  const host = document.getElementById(id);
  /* 浮层是 fade-in 的：刚打开时 opacity 还是 0，遮罩等于不存在，
     取到的「底」会一路穿到 body 的花纹高光上——ocean 暗色就是这么假红的。
     先把过渡关掉再打开，读到的就是稳定态。 */
  if (host) { host.style.transition = "none"; host.style.opacity = ""; }
  if (id === "themePop") {
    /* 主题浮层打开时由 openThemePop 同时摘掉 inert/aria-hidden；
       这里只加 .show 的话，sweep 的 visible() 会按 aria-hidden 跳过整块文字。 */
    host.classList.add("show");
    host.inert = false;
    host.setAttribute("aria-hidden", "false");
  } else window.openModal(id);
  if (host) { void host.offsetWidth; if (getComputedStyle(host).opacity !== "1") host.style.opacity = "1"; }
  const sel = id === "themePop" ? "#themePop" : "#" + id + " .modal";
  const panel = document.querySelector(sel);
  let res = null;
  if (panel) {
    const face = L.faceOf(panel);
    const txt = L.sweep(sel);
    const field = panel.querySelector(".input");
    const fface = field ? L.faceOf(field) : null;
    const btn = panel.querySelector(".btn.primary");
    let ink = null;
    if (btn) {
      const bc = getComputedStyle(btn);
      const stops = (bc.backgroundImage.match(/rgba?\([^)]*\)|color\(srgb[^)]*\)/g) || []);
      ink = { color: bc.color, stops: stops.length ? stops : [bc.backgroundColor], text: btn.textContent.trim().slice(0, 12) };
    }
    res = { face, txt, field: fface, ink };
  }
  if (id === "themePop") {
    document.getElementById("themePop").classList.remove("show");
    host.inert = true;
    host.setAttribute("aria-hidden", "true");
  } else window.closeModal(id);
  return res;
};

/* ---------------- 主流程 ---------------- */
(async () => {
  let browser = null;
  const t0 = Date.now();
  try {
    await setup();
    const token = await getToken();
    browser = await launch();

    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(installPageUtil);
    await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await page.evaluate(t => {
      localStorage.setItem("triune_token", t);
      localStorage.setItem("triune_role", "owner");
      localStorage.setItem("triune_user", "admin");
      localStorage.setItem("triune_view", "overview");
      localStorage.setItem("triune_skin", "m3");
      localStorage.setItem("triune_mode", "light");
      localStorage.setItem("triune_scheme", "azure");
    }, token);
    await page.reload({ waitUntil: "domcontentloaded" });
    // 切换皮肤/配色走的是 CSS 过渡：属性一改就立刻读 computedStyle，读到的是
    // 过渡中间帧（半旧半新的颜色），量出来的墨色和填色都不代表稳定态。
    await page.addStyleTag({ content: NO_ANIM });
    await page.waitForTimeout(200);
    const landed = await page.evaluate(() => !!document.querySelector("#app") && getComputedStyle(document.getElementById("app")).display !== "none");
    ck("登录后落在主界面（量的是真界面不是登录页）", landed, "还在登录页，所有组合都会量到同一份样式");

    const mount = (skin, mode, scheme) => page.evaluate(o => {
      const h = document.documentElement;
      h.dataset.skin = o.skin; h.dataset.mode = o.mode; h.dataset.scheme = o.scheme;
    }, { skin, mode, scheme });

    /* PROBE：只查一个元素的读数与它身后每一层底，用来判断「红得对不对」。
       用法：PROBE="#themePop .mode-seg button" PROBE_SKIN=base PROBE_MODE=light \
             PROBE_SCHEME=azure PROBE_OPEN=themePop node .e2e/ui-legibility.js */
    if (process.env.PROBE) {
      const po = {
        skin: process.env.PROBE_SKIN || "base",
        mode: process.env.PROBE_MODE || "light",
        scheme: process.env.PROBE_SCHEME || "azure",
        open: process.env.PROBE_OPEN || ""
      };
      await mount(po.skin, po.mode, po.scheme);
      await page.evaluate(() => { if (window.goto) window.goto("overview"); });
      await page.waitForTimeout(800);
      const dump = await page.evaluate(o => {
        const L = window.__L;
        if (o.open === "themePop") document.getElementById("themePop").classList.add("show");
        const el = document.querySelector(o.sel);
        if (!el) return { error: "找不到 " + o.sel };
        const cs = getComputedStyle(el);
        const bgs = L.bgCandidates(el);
        const fg = L.parse(cs.color);
        return {
          sel: L.pathOf(el), text: (el.textContent || "").trim().slice(0, 20),
          color: cs.color, bg: cs.backgroundColor, bgImage: cs.backgroundImage.slice(0, 120),
          opacity: cs.opacity, fontSize: cs.fontSize, fontWeight: cs.fontWeight,
          candidates: bgs.map(b => ({ rgb: "rgb(" + Math.round(b.r) + "," + Math.round(b.g) + "," + Math.round(b.b) + ")", ratio: L.ratio(L.over(fg, b), b) })),
          ancestors: (() => { const a = []; let n = el; for (let i = 0; i < 8 && n; i++) { const c = getComputedStyle(n); a.push({ sel: L.pathOf(n) + (n.id ? "#" + n.id : ""), bg: c.backgroundColor, img: c.backgroundImage.slice(0, 60), opacity: c.opacity, mode: n.dataset ? n.dataset.mode || "" : "", muted: c.getPropertyValue("--muted").trim(), color: c.color }); n = n.parentElement; } return a; })()
        };
      }, { sel: process.env.PROBE, open: po.open });
      console.log("PROBE " + JSON.stringify(dump, null, 2));
      return;
    }

    console.log("\n→ A/B：42 个组合的 面/面 线索 + 实心面墨色");
    for (const skin of SKINS) {
      for (const mode of MODES) {
        for (const scheme of SCHEMES) {
          const label = `${skin}/${mode}/${scheme}`;
          await mount(skin, mode, scheme);
          const m = await page.evaluate(MEASURE);
          if (process.env.DUMP && label === process.env.DUMP) console.log("DUMP", label, JSON.stringify(m));
          judgeFace(label + " 卡面与页面至少两条线索", m.surface);
          if (!m.btn) { ck(label + " 实心面：找到主按钮", false, "没有可见的 .btn.primary"); }
          else judgeInk(label + " 实心面：白字/墨色压渐变两端都 ≥ 4.5", m.btn);
          if (m.sideApply) {
            const fg2 = parseColor(m.sideApply.color);
            let w2 = Infinity, b2 = null;
            for (const st of m.sideApply.stops) {
              const r = ratio(fg2, parseColor(st));
              if (r < w2) { w2 = r; b2 = st; }
            }
            ck(label + " 侧栏「应用配置」墨色 ≥ 4.5", w2 >= 4.5, w2.toFixed(2) + ":1 @ " + b2);
          }
        }
      }
    }

    console.log("\n→ C：浮层（面板 vs 遮罩 / 输入框 vs 面板 / 面板内文字）");
    const OVERLAYS = [
      { id: "mClient", name: "弹窗「新增用户」" },
      { id: "mInbound", name: "弹窗「新增入站」" },
      { id: "themePop", name: "主题浮层" }
    ];
    for (const skin of SKINS) {
      for (const mode of MODES) {
        for (const scheme of SCHEMES) {
          const label = `${skin}/${mode}/${scheme}`;
          await mount(skin, mode, scheme);
          for (const ov of OVERLAYS) {
            await page.waitForTimeout(60);
            const r = await page.evaluate(MEASURE_OVERLAY, ov.id);
            const tag = `${label} ${ov.name}`;
            if (!r) { ck(tag + " 打开后能找到面板", false, "openModal 之后 DOM 里没有面板"); continue; }
            judgeFace(tag + " 面板 vs 遮罩至少两条线索", r.face);
            judgeText(tag + " 面板内文字", r.txt, 4);
            if (r.field) judgeFace(tag + " 输入框 vs 面板至少两条线索", r.field);
            if (r.ink) judgeInk(tag + " 主按钮墨色 ≥ 4.5", r.ink);
          }
        }
      }
    }

    console.log("\n→ D：逐条文字（" + TEXT_VIEWS.join(" / ") + "）");
    for (const skin of SKINS) {
      for (const mode of MODES) {
        for (const scheme of SCHEMES) {
          const label = `${skin}/${mode}/${scheme}`;
          await mount(skin, mode, scheme);
          for (const v of TEXT_VIEWS) {
            await page.evaluate(k => { if (window.goto) window.goto(k); }, v);
            await page.waitForTimeout(120);
            const r = await page.evaluate(() => window.__L.sweep());
            /* 样本数下限从 30 收到 20：M3 把顶栏文字动作收成图标后，页面可见文本
               本来就少了 4~6 条，拿 30 当门槛等于按原版解剖量皮肤。零样本仍然
               要报错，所以另加一条「内容区非空」把真空白页挡住。 */
            const body = await page.evaluate(() => {
              const c = document.querySelector(".content");
              return {
                kids: c ? c.querySelectorAll("*").length : 0,
                chars: (document.body.innerText || "").replace(/\s+/g, "").length,
              };
            });
            ck(`${label} ${v} 内容区非空（≥40 元素且 ≥200 字）`,
               body.kids >= 40 && body.chars >= 200,
               `元素 ${body.kids} / 文字 ${body.chars}`);
            judgeText(`${label} ${v}`, r, 20);
          }
        }
      }
    }

    console.log("\n→ 环卡状态与 /api/status 不得互否（UI-01）");
    const hdr = { "Content-Type": "application/json", Authorization: "Bearer " + token };
    await api("/api/settings", {
      method: "PUT", headers: hdr,
      body: JSON.stringify({ bin_singbox: "/bin/sh", bin_xray: "/nonexistent/xray-not-here" })
    });
    const st = await api("/api/status", { headers: hdr });
    const byCore = {};
    for (const c of (st.json.cores || [])) byCore[c.core] = c;
    /* 样本数必须先断言：/api/status 少了鉴权会返回 401 + 空 cores，下面的循环
       一条都不跑，整段静默全绿——这正是「量器骗过自己」的原始形态。 */
    ck("状态接口返回 3 个内核（否则下面的环卡断言是零样本）", Object.keys(byCore).length === 3, "拿到 " + Object.keys(byCore).length + " 个：" + JSON.stringify(st.json).slice(0, 200));
    await page.evaluate(t => {
      localStorage.setItem("triune_token", t);
      localStorage.setItem("triune_view", "overview");
      localStorage.setItem("triune_skin", "hig");
    }, token);
    await page.reload({ waitUntil: "domcontentloaded" });
    /* 前面刚用 /bin/sh 当过内核路径，服务端那一刻可能在拉起/探活，reload 偶尔会落到
       一个没有 #app 的空白文档上，于是「环卡 0 张」其实量的是空页面。重新导航一次，
       拿不到 #app 就说明真的不是界面，留给下面的 ck 红。 */
    if (!(await page.evaluate(() => !!document.querySelector("#app")))) {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    }
    await page.addStyleTag({ content: NO_ANIM });
    /* 概览要等 /api/status 回来才画环卡；等它出现（最多 5s），真没画出来照样红。 */
    await page.waitForFunction(
      () => document.querySelectorAll("#ov_rings .ring-card").length > 0,
      null, { timeout: 5000 }
    ).catch(() => {});
    const rings = await page.evaluate(() => {
      const cards = [...document.querySelectorAll("#ov_rings .ring-card")];
      return cards.map(c => ({
        core: (c.querySelector(".nm") || {}).textContent,
        st: (c.querySelector(".st") || {}).textContent
      }));
    });
    const EXPECT = c => {
      if (c.running) return "运行";
      if (!c.bin_set) return "未设置";
      if (!c.bin_found) return "不存在";
      if (!c.config_exists) return "尚未生成配置";
      return "未运行";
    };
    ck("概览渲染出 3 张环卡", rings.length === 3, "实际 " + rings.length + " 张");
    for (const c of Object.values(byCore)) {
      const r = rings.find(x => (x.core || "").trim() === c.core);
      if (!r) { ck(`环卡 ${c.core} 存在`, false, "概览没有这张卡"); continue; }
      const want = EXPECT(c);
      const got = (r.st || "").trim();
      const okText = want === "运行" ? got.includes("正常") || got.includes("运行") : got.includes(want);
      ck(`环卡 ${c.core}：状态文案与字段一致（${JSON.stringify(c)}）`, okText, `文案「${got}」不含「${want}」`);
    }
    const singbox = byCore["singbox"];
    ck("环卡 singbox 已设路径时不得说「未配置路径」", !(singbox && singbox.bin_set) || !(((rings.find(r => r.core === "singbox") || {}).st) || "").includes("未设置"), "文案与路径设置互否");
    const comps = await api("/api/components", { headers: hdr });
    const compSing = (comps.json.cores || []).find(c => c.component === "singbox") || {};
    ck("环卡与「更新与证书」页对同一内核的路径认知一致",
      (!!compSing.bin) === !!(singbox && singbox.bin_set), `组件页 bin=${JSON.stringify(compSing.bin)} / status.bin_set=${singbox && singbox.bin_set}`);

    console.log("\n→ 登录页主按钮（三个皮肤 × 三个配色）");
    await page.evaluate(() => localStorage.removeItem("triune_token"));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.addStyleTag({ content: NO_ANIM });
    await page.waitForTimeout(300);
    for (const skin of SKINS) {
      for (const scheme of ["azure", "solar", "forest"]) {
        const m = await page.evaluate(({ sk, sc }) => {
          const h = document.documentElement;
          h.dataset.skin = sk; h.dataset.mode = "light"; h.dataset.scheme = sc;
          const btn = document.querySelector(".login-card .btn.primary");
          if (!btn) return null;
          const bc = getComputedStyle(btn);
          return { color: bc.color, stops: (bc.backgroundImage.match(/rgba?\([^)]*\)|color\(srgb[^)]*\)/g) || [bc.backgroundColor]) };
        }, { sk: skin, sc: scheme });
        if (!m) { ck(`登录页 ${skin}/${scheme}：找到主按钮`, false); continue; }
        const fg = parseColor(m.color);
        let worst = Infinity;
        for (const st of m.stops) worst = Math.min(worst, ratio(fg, parseColor(st)));
        ck(`登录页 ${skin}/${scheme} 主按钮墨色 ≥ 4.5`, worst >= 4.5, worst.toFixed(2) + ":1");
      }
    }

    if (!process.env.SKIP_MOBILE) {
      console.log("\n→ E：手机 390（面/面 + 实心面 + 逐条文字 + 横向溢出）");
      const mp = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
      await mp.addInitScript(installPageUtil);
      await mp.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await mp.evaluate(t => {
        localStorage.setItem("triune_token", t);
        localStorage.setItem("triune_role", "owner");
        localStorage.setItem("triune_user", "admin");
        localStorage.setItem("triune_view", "overview");
        localStorage.setItem("triune_skin", "m3");
        localStorage.setItem("triune_mode", "light");
        localStorage.setItem("triune_scheme", "azure");
      }, token);
      await mp.reload({ waitUntil: "domcontentloaded" });
      await mp.addStyleTag({ content: NO_ANIM });
      await mp.waitForTimeout(300);
      const mLanded = await mp.evaluate(() => !!document.querySelector("#app") && getComputedStyle(document.getElementById("app")).display !== "none");
      ck("手机 390 落在主界面", mLanded, "还在登录页，下面的窄屏断言全是废数");
      for (const skin of SKINS) {
        for (const mode of MODES) {
          for (const scheme of SCHEMES) {
            const label = `390 ${skin}/${mode}/${scheme}`;
            await mp.evaluate(o => {
              const h = document.documentElement;
              h.dataset.skin = o.skin; h.dataset.mode = o.mode; h.dataset.scheme = o.scheme;
              if (window.goto) window.goto("overview");
            }, { skin, mode, scheme });
            await mp.waitForTimeout(80);
            const m = await mp.evaluate(MEASURE);
            judgeFace(label + " 卡面与页面至少两条线索", m.surface);
            if (m.btn) judgeInk(label + " 主按钮墨色 ≥ 4.5", m.btn);
            const r = await mp.evaluate(() => window.__L.sweep());
            judgeText(label + " 概览", r, 25);
          }
        }
      }
      for (const v of TEXT_VIEWS) {
        await mp.evaluate(k => { if (window.goto) window.goto(k); }, v);
        await mp.waitForTimeout(150);
        const ov = await mp.evaluate(() => {
          const de = document.documentElement;
          const over = de.scrollWidth - window.innerWidth;
          let worst = { sel: "", over: 0 };
          for (const el of document.querySelectorAll(".view.active *")) {
            const r = el.getBoundingClientRect();
            if (r.width === 0) continue;
            const o = Math.round(r.right - window.innerWidth);
            if (o > worst.over) worst = { sel: el.tagName.toLowerCase() + "." + String(el.className || "").split(/\s+/)[0], over: o };
          }
          return { over, worst };
        });
        ck(`390 ${v} 没有页面级横向溢出`, ov.over <= 2, `scrollWidth 超 ${ov.over}px（最右元素 ${ov.worst.sel}）`);
      }
    }
  } catch (e) {
    fail++;
    console.error("FAIL 运行异常：" + (e && e.stack || e));
  } finally {
    if (browser) { try { await browser.close(); } catch (_) {} }
    cleanup();
  }
  console.log(`\n${pass} 项通过，${fail} 项失败（${((Date.now() - t0) / 1000).toFixed(0)}s）`);
  process.exit(fail ? 1 : 0);
})();
