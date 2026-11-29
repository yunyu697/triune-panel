/* 浏览器启动口径统一放在这里，本地与 CI 才不会各写一套。
 *
 * 本地：用已经装好的 Google Chrome（Playwright 自带 Chromium 下载经常卡住）。
 * CI：E2E_CHANNEL=bundled → 不传 channel，用 `playwright install chromium`
 *     装下来的那一份。也可以给 E2E_CHANNEL 传别的 channel 名。
 */
const { chromium } = require("playwright");

async function launch(opts = {}) {
  const ch = process.env.E2E_CHANNEL || "chrome";
  const o = Object.assign({}, opts);
  if (ch !== "bundled") o.channel = ch;
  return chromium.launch(o);
}

/* 读页面时等它稳定下来再读。
 *
 * 面板自己会跳转：更新完成换会话、分组变化重载、登录态失效踢回登录页。
 * 脚本在跳转途中 page.evaluate，Playwright 会抛
 *   Execution context was destroyed, most likely because of a navigation
 * 这不是产品缺陷，是「读得太早」——机器一忙，跳转比脚本慢半拍就复现，
 * 单独跑永远是绿的（2026-11-29：section-restore 与 panel-update 各自栽过
 * 一次，都是这条）。
 *
 * 只对「上下文没了」这类错误重试；真有断言失败时错误原样抛出，
 * 不会把失败重试成通过。
 */
const RETRYABLE = /Execution context was destroyed|Cannot find context|navigat|Target closed/i;

async function evalStable(page, fn, arg, tries = 6) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      return await page.evaluate(fn, arg);
    } catch (e) {
      last = e;
      if (!RETRYABLE.test(e.message || "")) throw e;
      await page.waitForLoadState("load").catch(() => {});
      await page.waitForTimeout(120);
    }
  }
  throw last;
}

// 等条件成立再读，避免「读得比页面快」。
async function expectStable(page, fn, arg, timeout = 4000) {
  const deadline = Date.now() + timeout;
  let v;
  while (Date.now() < deadline) {
    v = await evalStable(page, fn, arg);
    if (v) return v;
    await page.waitForTimeout(80);
  }
  return v;
}

module.exports = { launch, evalStable, expectStable };

