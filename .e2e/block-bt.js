/* 离线回归：屏蔽 BT 流量。
   盯四件事（只读断言，不依赖外网）：
   ① 设置页勾选保存后，库里是 "1"；
   ② 「出站与路由」只读页能看到 sniff 在前、bittorrent reject 紧随其后；
   ③ 应用后落盘的 config.json 带这两条规则，且真内核 check 通过；
   ④ 关掉再应用，规则整段消失（默认什么都不做）。

   为什么必须走真服务器：demo 页没有后端，勾选只改一个 mock 值，
   渲染侧（internal/core/singbox）根本不会被调用——那种「绿」毫无意义。 */
const { launch } = require("./browser");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const PASS = "E2e-Passw0rd-2026";
let pass = 0, fail = 0;
const ck = (n, want, got) => {
  const good = String(want) === String(got);
  good ? pass++ : fail++;
  console.log(`${good ? "PASS" : "FAIL"} ${n}${good ? "" : `  期望=[${want}] 实际=[${got}]`}`);
};
const ok = (n, cond) => ck(n, true, !!cond);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function pickBin() {
  if (process.env.E2E_TP_BIN) return process.env.E2E_TP_BIN;
  return path.join(ROOT, "triune-panel");
}

async function freePort() {
  const { createServer } = require("node:net");
  return await new Promise((res) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); });
  });
}

async function main() {
  const bin = pickBin();
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-bt-"));
  const child = spawn(bin, ["serve", "-addr", `127.0.0.1:${port}`, "-data", dataDir],
    { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => { log += d; });
  child.stderr.on("data", (d) => { log += d; });
  const stop = () => {
    try { child.kill("SIGTERM"); } catch (_) {}
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (_) {}
  };

  let browser;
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
    const auth = { ...hdr, Authorization: "Bearer " + token };
    const api = (p, opt = {}) => fetch(base + p, { headers: auth, ...opt }).then((x) => x.json());

    // 真内核路径：有它才做 check（CI 没装内核时只做结构断言，不假装验过）
    const kernel = process.env.TP_SINGBOX_BIN || path.join(os.homedir(), ".cache/tp-kernels/sing-box");
    const hasKernel = fs.existsSync(kernel);
    await fetch(base + "/api/settings", { method: "PUT", headers: auth,
      body: JSON.stringify({ bin_singbox: hasKernel ? kernel : "" }) });

    browser = await launch({ headless: true });
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    await ctx.addInitScript(([t]) => { try { localStorage.setItem("triune_token", t); } catch (_) {} }, [token]);
    const page = await ctx.newPage();
    await page.goto(base + "/", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#app:not(.hide)", { timeout: 20000 });
    await page.evaluate(() => window.goto("settings", "prefs"));
    await page.waitForSelector("#s_btblock", { timeout: 10000 });

    ok("默认不勾选（默认什么都不做）", !(await page.locator("#s_btblock").isChecked()));
    await page.locator("#s_btblock").check();
    await page.locator('[data-act="saveSettings"]').click();
    await wait(900);
    let j = await api("/api/settings");
    ck("库里存的是 1", "1", j.block_bittorrent);

    // 只读页要能看见规则顺序：sniff 必须在前，否则 protocol 恒空
    j = await api("/api/outbounds?core=singbox");
    const rules = (j.route_rules || []).map((x) => x.raw || {});
    const sniffIdx = rules.findIndex((x) => x.action === "sniff");
    const btIdx = rules.findIndex((x) => x.action === "reject" && [].concat(x.protocol || []).includes("bittorrent"));
    ok("出站页能看到 sniff 动作", sniffIdx >= 0);
    ok("能看到 bittorrent → reject", btIdx >= 0);
    ok("BT 规则排在 sniff 之后、其它规则之前", btIdx === sniffIdx + 1);

    // 应用到 sing-box：落盘配置 + 真内核 check
    const ap = await api("/api/apply", { method: "POST", body: JSON.stringify({ core: "singbox", note: "e2e block-bt" }) });
    ok("应用成功", !ap.error);
    const cfgPath = path.join(dataDir, "cores", "singbox", "config.json");
    ok("config.json 已落盘", fs.existsSync(cfgPath));
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      const rs = (cfg.route && cfg.route.rules) || [];
      ok("配置首条是 sniff", rs[0] && rs[0].action === "sniff");
      ok("配置第二条是 bittorrent reject", rs[1] && rs[1].action === "reject" &&
        [].concat(rs[1].protocol || []).includes("bittorrent"));
      if (hasKernel) {
        const { execFileSync } = require("node:child_process");
        let checkOk = true, msg = "";
        try { execFileSync(kernel, ["check", "-c", cfgPath], { stdio: "pipe" }); }
        catch (e) { checkOk = false; msg = String(e.stderr || e.message).slice(0, 200); }
        ok("真内核 check 通过" + (checkOk ? "" : " " + msg), checkOk);
      } else {
        console.log("SKIP 本机没有 sing-box 二进制，未做 check（不当作已验）");
      }
    }

    // 关掉再应用：规则整段消失
    await page.evaluate(() => window.goto("settings", "prefs"));
    await page.waitForSelector("#s_btblock", { timeout: 10000 });
    await page.locator("#s_btblock").uncheck();
    await page.locator('[data-act="saveSettings"]').click();
    await wait(900);
    await api("/api/apply", { method: "POST", body: JSON.stringify({ core: "singbox", note: "e2e unblock" }) });
    const cfg2 = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    const rs2 = (cfg2.route && cfg2.route.rules) || [];
    ok("关掉后不再有 bittorrent 规则",
      !rs2.some((x) => x.action === "reject" && [].concat(x.protocol || []).includes("bittorrent")));
  } catch (e) {
    fail++;
    console.log("FAIL 运行异常：" + e.message);
    if (log) console.log("--- server log ---\n" + log.slice(-1500));
  } finally {
    try { if (browser) await browser.close(); } catch (_) {}
    stop();
  }
  console.log(`\n${pass} passed / ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main();
