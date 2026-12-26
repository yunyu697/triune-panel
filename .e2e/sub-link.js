/* 订阅链路端到端判据（界面 → 端点 → 客户端真能吃下）。
 *
 * 为什么要有这一条：订阅链两头各自都有测——后端「导出函数」与「内核连通矩阵」
 * 在 Go 里测得很实，界面「显示主机名 + 复制」在 T14 收过——但中间这一段从没有
 * 一次跑完的检查：面板上点出来的那个地址，拿去真拉一次，产物还能被 mihomo /
 * sing-box 吃下。缺的正是这一环：任一头改了另一头不会红，用户看到的是
 * 「订阅拉取失败」，而面板这边一切正常。
 *
 * 断言（与皮肤无关，真实模式跑）：
 *   S1 订阅列写的是 `host/sub/<令牌前 8 位>…`，href 与 title 同源且不带查询参数
 *   S2 「复制」拿到的剪贴板是 clash 格式地址：同主机 + `?target=clash`
 *   S3 三种格式真拉：通用=base64 链接列表、clash=YAML、singbox=JSON，节点名都在
 *   S4 产物喂真内核：mihomo -t 通过、sing-box check 通过。内核缺失默认记 SKIP；
 *      设 TRINE_REQUIRE_KERNEL=1 时改记 FAIL —— 流水线里声明「有内核」就不能再退成跳过。
 *   S5 二维码内容等于订阅地址，画布 264×264，暗点占比落在 0.20–0.75 且弹层已打开
 *   S6 公开地址为空/回环时表上方出现整表提示与出口；填对外地址后提示消失、前缀换掉
 *   S7 390 档同口径：链接文本一致、可点、宽高非 0、不越出视口右边界
 *
 * 用法：AUDIT_BASE=http://127.0.0.1:28097/ AUDIT_PASS='…' node .e2e/sub-link.js [--gate]
 */
const fs = require("fs");
const net = require("net");
const path = require("path");
const os = require("os");
const { spawn, execFileSync } = require("child_process");
const { launch } = require("./browser");

const ROOT = path.resolve(__dirname, "..");
/* BASE 留空 = 自起一个临时后端（CI 就是这么跑的：给它 E2E_TP_BIN，省一次 go build）。
   本地已有服务在跑时传 AUDIT_BASE，脚本不动它。 */
let BASE = process.env.AUDIT_BASE || "";
const PASS = process.env.AUDIT_PASS || "Audit334!x";
const GATE = process.argv.includes("--gate");
const IN_NAME = "sub-link-01";
const IN_PORT = 24561;
const USER = "sublink-u";
const PUB_HOST = "sub-link.example.com";
const MIHOMO = process.env.TRINE_MIHOMO_BIN || path.join(__dirname, "bin", "mihomo");
const SINGBOX = process.env.TRINE_SINGBOX_BIN || path.join(__dirname, "bin", "sing-box");
/* 本机没放内核时这两项只能是 SKIP；但流水线既然专门去取了内核，就不许再默默跳过——
   一份长期 SKIP 的判据等于没有（上一版就是这么放过一整环的）。 */
const REQUIRE_KERNEL = process.env.TRINE_REQUIRE_KERNEL === "1";

const rows = [];
const add = (id, ok, detail, skipped = false) => rows.push({ id, ok, detail, skipped });

/* ---- 临时后端（只在没给 AUDIT_BASE 时起来） -------------------------------
   为什么要能自起：这份判据要进 CI，而 CI 上没人预先开着面板。写在脚本里、
   自己起自己关，和 first-paint-server.js 同一套做法，CI 只要一行 node。
   首次启动的 data 目录是空的，admin/admin 会带 must_change，先改密再登录。 */
let srv = null, dataDir = "", builtBin = "";

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

async function waitReady(url, ms = 25000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(url); if (r.ok) return; } catch (_) {}
    await new Promise(r => setTimeout(r, 120));
  }
  throw new Error("后端 " + ms + "ms 内没起来");
}

async function ensureServer() {
  if (BASE) return;
  let bin = process.env.E2E_TP_BIN || "";
  if (!bin) {
    const localGo = path.join(os.homedir(), "sdk", "go", "bin", "go");
    const go = process.env.E2E_GO || (fs.existsSync(localGo) ? localGo : "go");
    builtBin = path.join(__dirname, "tp-sub-link");
    execFileSync(go, ["build", "-o", builtBin, "./cmd/server"], { cwd: ROOT, stdio: "inherit" });
    bin = builtBin;
  }
  const port = await freePort();
  BASE = "http://127.0.0.1:" + port + "/";
  dataDir = fs.mkdtempSync(path.join(__dirname, "sub-link-data-"));
  srv = spawn(bin, ["serve", "-addr", "127.0.0.1:" + port, "-data", dataDir],
    { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  srv.stdout.on("data", d => { log += d.toString(); });
  srv.stderr.on("data", d => { log += d.toString(); });
  try { await waitReady(BASE); } catch (e) { throw new Error(String(e) + "\n--- 后端日志 ---\n" + log.slice(-2000)); }
  // 空 data 目录首次登录：admin/admin → 强制改密到 PASS
  const post = (p, body, tok) => fetch(BASE + p.slice(1), {
    method: "POST",
    headers: Object.assign({ "Content-Type": "application/json" }, tok ? { Authorization: "Bearer " + tok } : {}),
    body: JSON.stringify(body),
  }).then(async r => ({ status: r.status, json: await r.json().catch(() => ({})) }));
  const first = await post("/api/login", { user: "admin", pass: "admin" });
  if (first.status === 200 && first.json.must_change) {
    await fetch(BASE + "api/me/password", {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + first.json.token },
      body: JSON.stringify({ old: "admin", new: PASS }),
    });
  }
}

function cleanup() {
  if (srv) { try { srv.kill("SIGTERM"); } catch (_) {} }
  if (dataDir) { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (_) {} }
  if (builtBin) { try { fs.rmSync(builtBin, { force: true }); } catch (_) {} }
}

/* 用户表里第一行不是我们要看的那个用户（库里本来就有别的用户），
   所以每次取订阅列都先按名字定位到它那一行，再在行内取。
   —— 页面内函数，按参数传 sel，不在外面拼字符串 eval。 */
const pickInRow = (arg) => {
  const [user, sel] = arg;
  /* 同一个用户名会出现在两种行里：用户表那行（有 td.cl-sub）与用量汇总那行
     （tr-usage，名字列也是同一个用户名）。只认带订阅列的那一行。 */
  const row = [...document.querySelectorAll("tr, .cl-card")].find(el => {
    if (!el.querySelector(".cl-sub, .sub-token")) return false;
    const nm = el.querySelector(".cl-name b") || el.querySelector("b");
    return nm && nm.textContent.trim() === user;
  });
  if (!row) return { err: "没找到用户行 " + user };
  const a = row.querySelector(sel);
  if (!a) return { err: "行内没有 " + sel };
  const r = a.getBoundingClientRect();
  return {
    text: (a.textContent || "").replace(/\s+/g, ""), href: a.getAttribute("href") || "",
    title: a.getAttribute("title") || "", w: Math.round(r.width), h: Math.round(r.height),
    right: Math.round(r.right),
  };
};

(async () => {
  await ensureServer();
  const b = await launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  await page.goto(BASE); await page.waitForTimeout(600);
  if (await page.$("#lu")) {
    await page.fill("#lu", "admin"); await page.fill("#lp", PASS);
    await page.click('[data-act="login"]'); await page.waitForTimeout(1600);
  }
  /* 写操作都在页面里发：面板用 Bearer（localStorage），不是 cookie；
     node 侧另起一套认证只会把「登录态」这件事测两遍。 */
  const api = (m, p, body) => page.evaluate(async ([m, p, body]) => {
    const t = localStorage.getItem("triune_token") || "";
    const r = await fetch(p, { method: m, headers: { "Content-Type": "application/json", Authorization: "Bearer " + t },
      body: body ? JSON.stringify(body) : undefined });
    const txt = await r.text();
    let j = null; try { j = JSON.parse(txt); } catch (e) {}
    return { st: r.status, j, txt: txt.slice(0, 300) };
  }, [m, p, body]);

  // ---- 0 准备：入站 + 用户（重跑复用，不再堆新用户）
  await api("PUT", "/api/settings", { public_host: "" });
  const ins = await api("GET", "/api/inbounds");
  const list = Array.isArray(ins.j) ? ins.j : (ins.j && ins.j.inbounds) || [];
  let inb = list.find(x => x.name === IN_NAME);
  if (!inb) {
    const mk = await api("POST", "/api/inbounds", {
      name: IN_NAME, core: "singbox", protocol: "vless", listen: "127.0.0.1", port: IN_PORT, tag: IN_NAME,
      transport: "tcp", tls: "none", settings: "{}", enabled: true, draft: false, clients: [{ name: USER }],
    });
    if (mk.st !== 200) add("S0", false, `建入站失败 ${mk.st} ${mk.txt}`);
    inb = mk.j;
  }
  const cls = await api("GET", "/api/clients");
  const allUsers = (Array.isArray(cls.j) ? cls.j : []).map(x => x.client || x);
  const c = allUsers.find(x => x.name === USER);
  if (!c) add("S0", false, `没找到用户 ${USER}`);
  if (!c) { console.log(JSON.stringify({ rows }, null, 1)); await b.close(); cleanup(); process.exit(1); }
  const tokenShort = c.sub_token.slice(0, 8);

  await page.reload(); await page.waitForTimeout(1900);
  /* 登录后停在哪个视图不由订阅链决定；不显式进去时，#v-inbounds 是 display:none，
     整张表宽 0——DOM 里有字、屏幕上什么都没有，断言会「全绿但等于没验」。
     这也是本轮踩到的第一件事：判据先要证明它看的那个东西真的在屏幕上。 */
  await page.evaluate(() => { try { goto("inbounds", null, false); setVSect("inbounds", "user", true); } catch (e) {} });
  await page.waitForTimeout(1100);

  // S1 订阅列
  const cell = await page.evaluate(pickInRow, [USER, ".sub-token a"]).catch(e => ({ err: String(e) }));
  add("S1", !cell.err && cell.text.includes("/sub/" + tokenShort) && cell.href === cell.title &&
    !cell.href.includes("?") && cell.w >= 80 && cell.h >= 14,
    cell.err || `列=${cell.text} ${cell.w}×${cell.h} href=${cell.href}`);

  // S2 复制（默认 clash）
  const clip = await page.evaluate(async (user) => {
    const row = [...document.querySelectorAll("tr, .cl-card")].find(el => {
      if (!el.querySelector(".cl-sub, .sub-token")) return false;
      const nm = el.querySelector(".cl-name b") || el.querySelector("b");
      return nm && nm.textContent.trim() === user;
    });
    const btn = row && row.querySelector('.sub-token [data-act="copySub"]');
    if (!btn) return { err: "行内没有复制按钮" };
    btn.click(); await new Promise(r => setTimeout(r, 450));
    try { return { text: await navigator.clipboard.readText() }; } catch (e) { return { err: String(e) }; }
  }, USER);
  add("S2", !!clip.text && clip.text.includes("/sub/" + tokenShort) && clip.text.includes("?target=clash"), clip.text || clip.err);

  // S3 三格式真拉
  const subURL = BASE.replace(/\/$/, "") + "/sub/" + c.sub_token;
  const get = async q => {
    const r = await page.request.get(subURL + q, { headers: { "User-Agent": "sub-link-check/1.0" } });
    return { st: r.status(), body: await r.text() };
  };
  const gG = await get(""), gC = await get("?target=clash"), gS = await get("?target=singbox");
  let b64ok = false, b64n = 0;
  try {
    const dec = Buffer.from(gG.body.trim(), "base64").toString("utf8");
    b64n = dec.split("\n").filter(l => l.includes("://")).length;
    b64ok = b64n > 0 && dec.includes(IN_NAME);
  } catch (e) {}
  const clashOK = gC.st === 200 && /^proxies:/m.test(gC.body) && gC.body.includes(IN_NAME);
  let sbOK = false;
  try { const j = JSON.parse(gS.body); sbOK = Array.isArray(j.outbounds) && j.outbounds.some(o => o.tag === IN_NAME); } catch (e) {}
  add("S3", b64ok && clashOK && sbOK, `通用 ${gG.st}/${b64n} 条、clash ${gC.st}、singbox ${gS.st}`);

  // S4 喂真内核
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sub-link-"));
  const tryCore = (bin, args) => {
    if (!fs.existsSync(bin)) {
      return { skipped: !REQUIRE_KERNEL, detail: `缺内核 ${bin}` + (REQUIRE_KERNEL ? "（声明要求内核，不许跳过）" : "") };
    }
    try { execFileSync(bin, args, { stdio: "pipe", timeout: 60000 }); return { ok: true, detail: "通过" }; }
    catch (e) { return { ok: false, detail: String(e.stderr || e.message).slice(0, 300) }; }
  };
  fs.writeFileSync(path.join(tmp, "clash.yaml"), gC.body);
  const mh = tryCore(MIHOMO, ["-t", "-d", tmp, "-f", path.join(tmp, "clash.yaml")]);
  if (mh.ok) add("S4a", true, "mihomo -t 通过");
  else if (mh.skipped) add("S4a", false, mh.detail, !REQUIRE_KERNEL);
  else add("S4a", false, "mihomo -t 失败：" + mh.detail);
  try {
    const o = JSON.parse(gS.body);
    const full = { log: { level: "warn" }, inbounds: [{ type: "mixed", tag: "in", listen: "127.0.0.1", listen_port: 7893 }], outbounds: o.outbounds };
    fs.writeFileSync(path.join(tmp, "sb.json"), JSON.stringify(full, null, 2));
    const sb = tryCore(SINGBOX, ["check", "-c", path.join(tmp, "sb.json")]);
    if (sb.ok) add("S4b", true, "sing-box check 通过");
    else if (sb.skipped) add("S4b", false, sb.detail, !REQUIRE_KERNEL);
    else add("S4b", false, "sing-box check 失败：" + sb.detail);
  } catch (e) { add("S4b", false, "sing-box 产物不是合法 JSON"); }

  // S5 二维码
  /* 二维码入口按 data-args 里的令牌认对象，不靠行结构：同一枚按钮在「更多」里，
     行内取法会随渲染批次变化；按钮自带 [令牌, 名字]，认它就不会点到别人。 */
  const qr = await page.evaluate(async (tok) => {
    const btn = [...document.querySelectorAll('[data-act="userQRSub"]')]
      .find(b => (b.dataset.args || "").includes(tok));
    if (!btn) return { err: "没有对应该用户的二维码入口（共 " + document.querySelectorAll('[data-act="userQRSub"]').length + " 枚）" };
    const det = btn.closest("details");
    if (det) det.open = true;
    await new Promise(r => setTimeout(r, 160));
    btn.click(); await new Promise(r => setTimeout(r, 800));
    const cv = document.getElementById("qr_canvas");
    if (!cv) return { err: "没有画布" };
    const g = cv.getContext("2d");
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    let dark = 0, tot = 0;
    for (let i = 0; i < d.length; i += 4) { tot++; if (d[i] < 128) dark++; }
    const box = document.getElementById("mQR");
    return { w: cv.width, h: cv.height, ratio: dark / Math.max(1, tot),
      hint: (document.getElementById("qr_hint") || {}).textContent || "",
      open: !!box && !box.classList.contains("hide") && box.getBoundingClientRect().height > 100 };
  }, c.sub_token);
  const qrOK = !qr.err && qr.w === 264 && qr.h === 264 && qr.ratio > 0.20 && qr.ratio < 0.75 &&
    (qr.hint || "").includes("/sub/" + tokenShort) && qr.open;
  add("S5", !!qrOK, qr.err || `画布 ${qr.w}×${qr.h} 暗点 ${(qr.ratio * 100).toFixed(1)}% 内容=${qr.hint} 打开=${qr.open}`);
  await page.evaluate(() => { try { closeModal("mQR"); } catch (e) {} });

  // S6 提示与回退
  const hintEmpty = await page.evaluate(() => {
    const h = document.getElementById("clSubHint");
    return h ? { hidden: h.hidden, text: (h.textContent || "").trim(), hasAct: !!h.querySelector("[data-act]") } : null;
  });
  await api("PUT", "/api/settings", { public_host: PUB_HOST });
  await page.reload(); await page.waitForTimeout(1900);
  await page.evaluate(() => { try { goto("inbounds", null, false); setVSect("inbounds", "user", true); } catch (e) {} });
  await page.waitForTimeout(1100);
  const after = await page.evaluate(pickInRow, [USER, ".sub-token a"]).catch(e => ({ err: String(e) }));
  const afterHint = await page.evaluate(() => {
    const h = document.getElementById("clSubHint");
    return { hidden: h ? h.hidden : null };
  });
  await api("PUT", "/api/settings", { public_host: "" });
  add("S6", !!hintEmpty && hintEmpty.hidden === false && /只有本机能用/.test(hintEmpty.text) && hintEmpty.hasAct &&
    !after.err && after.href.includes(PUB_HOST) && afterHint.hidden === true,
    `回环时${hintEmpty && hintEmpty.hidden === false ? "有提示" : "无提示"}｜对外地址后 href=${after.href || after.err}`);

  // S7 390 档同口径
  const p2 = await ctx.newPage();
  await p2.setViewportSize({ width: 390, height: 844 });
  await p2.goto(BASE); await p2.waitForTimeout(1900);
  /* 390 首屏不是「入站与用户」：不切过去时行虽然渲染过，所在 .view 是 display:none，
     量出来全是 0 宽高，会被误判成「链接不可点」。 */
  await p2.evaluate(() => { try { goto("inbounds", null, false); setVSect("inbounds", "user", true); } catch (e) {} });
  await p2.waitForTimeout(1300);
  const card = await p2.evaluate(pickInRow, [USER, ".sub-token a"]).catch(e => ({ err: String(e) }));
  add("S7", !card.err && card.text.includes("/sub/" + tokenShort) && card.w > 60 && card.h >= 16 && card.right <= 390,
    card.err || `${card.text}（${card.w}×${card.h}，右沿 ${card.right}）`);

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  await b.close();
  cleanup();

  const hard = rows.filter(r => !r.ok && !r.skipped);
  console.log("\n订阅链路端到端：");
  for (const r of rows) console.log(`  ${r.ok ? "PASS" : r.skipped ? "SKIP" : "FAIL"}  ${r.id}  ${r.detail}`);
  console.log(`\n共 ${rows.length} 项：PASS ${rows.filter(r => r.ok).length}、FAIL ${hard.length}、SKIP ${rows.filter(r => r.skipped).length}`);
  process.exit(hard.length && GATE ? 1 : 0);
})();
