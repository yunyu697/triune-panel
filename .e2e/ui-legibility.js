/* 可读性门禁：把「三层皮肤 × 亮暗 × 7 配色」按方法判一遍，而不是抽几个样本。
 *
 * 为什么会有这条：v2.4.1 对账时量器只查了「文字 / 文字底」四行阈值，全绿；
 * 用户当场指出 M3 皮肤「可读性非常差」。真实原因是失效 100% 发生在「面 / 面」——
 * 卡面与页面 1.04、输入框与卡面 1.003，靠 border:1px transparent + box-shadow:none
 * 把两条层级线索一起抽掉。阈值没报错，因为阈值量的不是那件事。
 *
 * 所以这里不判「某个比值过没过」，判两条方法：
 *   A 线索预算：每一对需要区分开的「面」，至少要有两条独立线索
 *     （填色差 / 描边 / 阴影）。一条都没有 = 层级消失；只有一条 = 靠运气。
 *   B 实心面墨色：带 --on-acc 文字的实心按钮，渐变两端都要扛得住；
 *     两端里最差的那个才是用户看到的那个。
 * 外加一条一致性断言（UI-01）：环卡文字不得与 /api/status 的字段互否。
 *
 * 不查全页文字对比度——那是审计期的一次性取证，放进发版门禁会让每次发版
 * 多跑两分钟，而它并不能替代「线索预算」这条真正会漏判的判据。
 *
 * 用法：node .e2e/ui-legibility.js
 *   E2E_TP_BIN=...     复用已编译二进制
 *   E2E_CHANNEL=bundled  CI 用 Playwright 自带 Chromium
 *   VERBOSE=1           打印每个组合的读数
 */
const fs = require("fs");
const os = require("os");
const net = require("net");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const { launch } = require("./browser");

const ROOT = path.resolve(__dirname, "..");
const PASS = "E2e-Passw0rd-2026";
const SKINS = ["base", "hig", "m3"];
const MODES = ["light", "dark"];
const SCHEMES = ["azure", "indigo", "forest", "rose", "solar", "steel", "ocean"];
const VERBOSE = !!process.env.VERBOSE;

let pass = 0, fail = 0;
function ck(name, ok, detail) {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : "  → " + detail}`);
}

/* ---------------- 颜色 ---------------- */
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

/* ---------------- 页面内取数 ---------------- */
/* 在页面里按属性切皮肤/明暗/配色，不走导航：令牌全挂在 documentElement 的
   data-* 上，改属性 CSS 立刻重算。42 个组合因此在一次加载内量完，且量的就是
   浏览器真实计算后的值，不是 JS 里再算一遍的期望值。 */
const MEASURE = function (opt) {
  const { skin, mode, scheme } = opt;
  const h = document.documentElement;
  h.dataset.skin = skin; h.dataset.mode = mode; h.dataset.scheme = scheme;
  const g = s => document.querySelector(s);
  const cs = e => e ? getComputedStyle(e) : null;
  const out = {};

  const card = document.querySelector("#v-overview .card") || document.querySelector(".card");
  /* 卡片的父容器往往自己不带底色（rgba(0,0,0,0)），直接拿它当「页面」会把
     卡面与页面算成同一个颜色。必须沿祖先链找第一个真正不透明的面。 */
  const hostBgOf = el => {
    let n = el.parentElement;
    while (n) {
      const c = getComputedStyle(n).backgroundColor;
      const p = /rgba?\(([^)]+)\)/.exec(c);
      const a = p ? (p[1].split(",")[3] == null ? 1 : Number(p[1].split(",")[3])) : 1;
      if (a > 0.9) return c;
      n = n.parentElement;
    }
    return getComputedStyle(document.body).backgroundColor;
  };
  if (card) {
    const cc = cs(card);
    out.surface = {
      cardBg: cc.backgroundColor, hostBg: hostBgOf(card),
      borderW: cc.borderTopWidth, borderC: cc.borderTopColor,
      shadow: cc.boxShadow, radius: cc.borderTopLeftRadius
    };
  }

  const pickBtn = () => {
    const list = [...document.querySelectorAll(".btn.primary")].filter(b => b.offsetParent !== null);
    return list[0] || null;
  };
  const btn = pickBtn();
  if (btn) {
    const bc = cs(btn);
    const stops = (bc.backgroundImage.match(/rgba?\([^)]*\)/g) || []);
    out.btn = {
      text: btn.textContent.trim().slice(0, 12),
      color: bc.color,
      stops: stops.length ? stops : [bc.backgroundColor],
      gradient: /gradient/.test(bc.backgroundImage)
    };
  }
  const sa = document.querySelector(".side-apply");
  if (sa) {
    const sc = cs(sa);
    out.sideApply = {
      color: sc.color,
      stops: (sc.backgroundImage.match(/rgba?\([^)]*\)/g) || [sc.backgroundColor])
    };
  }
  return out;
};

function judgeSurfaces(label, m) {
  const s = m.surface;
  if (!s) { ck(label + " 面/面：找到 .card", false, "页面上没有卡片，量不到就没法判"); return; }
  const cardBg = parseColor(s.cardBg), hostBg = parseColor(s.hostBg);
  const blended = over(cardBg, hostBg);
  const fill = ratio(blended, hostBg);
  const borderC = parseColor(s.borderC);
  const bw = parseFloat(s.borderW) || 0;
  const border = bw > 0 && borderC && borderC.a > 0.05 ? ratio(over(borderC, blended), blended) : 1;
  const shadow = !!s.shadow && s.shadow !== "none";
  const clues = [];
  if (fill >= 1.02) clues.push("填色 " + fill.toFixed(3));
  if (border >= 1.15) clues.push("描边 " + border.toFixed(3));
  if (shadow) clues.push("阴影");
  const ok = clues.length >= 2;
  if (VERBOSE || !ok) {
    console.log(`  ${label} 面/面 填色=${fill.toFixed(3)} 描边=${border.toFixed(3)} 阴影=${shadow ? "有" : "无"} 线索=${clues.length}`);
  }
  ck(label + " 面/面：卡面与页面至少两条线索", ok, "当前只有 " + clues.length + " 条 [" + clues.join(" / ") + "]");
}

function judgeInk(label, m) {
  if (!m.btn) { ck(label + " 实心面：找到主按钮", false, "没有可见的 .btn.primary"); return; }
  const fg = parseColor(m.btn.color);
  let worst = Infinity, worstBg = null;
  for (const st of m.btn.stops) {
    const bg = parseColor(st);
    const r = ratio(fg, bg);
    if (r < worst) { worst = r; worstBg = st; }
  }
  const ok = worst >= 4.5;
  if (VERBOSE || !ok) console.log(`  ${label} 主按钮「${m.btn.text}」墨色 ${worst.toFixed(2)}:1（最差端 ${worstBg}）`);
  ck(label + " 实心面：白字/墨色压渐变两端都 ≥ 4.5", ok, worst.toFixed(2) + ":1 @ " + worstBg);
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

(async () => {
  let browser = null;
  try {
    await setup();
    const token = await getToken();
    browser = await launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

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
    await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important;animation:none!important}" });
    await page.waitForTimeout(200);
    const landed = await page.evaluate(() => !!document.querySelector("#app") && getComputedStyle(document.getElementById("app")).display !== "none");
    ck("登录后落在主界面（量的是真界面不是登录页）", landed, "还在登录页，42 个组合都会量到同一份样式");

    console.log("\n→ 42 个组合：面/面线索 + 实心面墨色");
    for (const skin of SKINS) {
      for (const mode of MODES) {
        for (const scheme of SCHEMES) {
          const label = `${skin}/${mode}/${scheme}`;
          const m = await page.evaluate(MEASURE, { skin, mode, scheme });
          if (process.env.DUMP && label === process.env.DUMP) console.log("DUMP", label, JSON.stringify(m));
          judgeSurfaces(label, m);
          judgeInk(label, m);
        }
      }
    }

    console.log("\n→ 登录页主按钮（三个皮肤）");
    await page.evaluate(() => localStorage.removeItem("triune_token"));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(300);
    for (const skin of SKINS) {
      for (const scheme of ["azure", "solar", "forest"]) {
        const m = await page.evaluate(({ sk, sc }) => {
          const h = document.documentElement;
          h.dataset.skin = sk; h.dataset.mode = "light"; h.dataset.scheme = sc;
          const btn = document.querySelector(".login-card .btn.primary");
          if (!btn) return null;
          const bc = getComputedStyle(btn);
          return { color: bc.color, stops: (bc.backgroundImage.match(/rgba?\([^)]*\)/g) || [bc.backgroundColor]) };
        }, { skin, sc: scheme });
        if (!m) { ck(`登录页 ${skin}/${scheme}：找到主按钮`, false); continue; }
        const fg = parseColor(m.color);
        let worst = Infinity;
        for (const st of m.stops) worst = Math.min(worst, ratio(fg, parseColor(st)));
        ck(`登录页 ${skin}/${scheme} 主按钮墨色 ≥ 4.5`, worst >= 4.5, worst.toFixed(2) + ":1");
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
    await page.waitForTimeout(500);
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
    ck("环卡 singbox 已设路径时不得说「未配置路径」", !(singbox && singbox.bin_set) || !(rings.find(r => r.core === "singbox") || {}).st.includes("未设置"), "文案与路径设置互否");
    const comps = await api("/api/components", { headers: hdr });
    const compSing = (comps.json.cores || []).find(c => c.component === "singbox") || {};
    ck("环卡与「更新与证书」页对同一内核的路径认知一致",
      (!!compSing.bin) === !!(singbox && singbox.bin_set), `组件页 bin=${JSON.stringify(compSing.bin)} / status.bin_set=${singbox && singbox.bin_set}`);
  } catch (e) {
    fail++;
    console.error("FAIL 运行异常：" + (e && e.stack || e));
  } finally {
    if (browser) { try { await browser.close(); } catch (_) {} }
    cleanup();
  }
  console.log(`\n${pass} 项通过，${fail} 项失败`);
  process.exit(fail ? 1 : 0);
})();
