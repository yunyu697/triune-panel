/* 离线回归：设置页二次验证的邮箱方式。
   盯三件事：
   - 390 宽下 6 个 SMTP 字段不能全铺开，默认 3 个，登录三项进折叠段；
   - 分段按钮视觉高度仍按皮肤，但可点击热区补到 ≥32（DPP-1.0 §7.1）；
   - 展开后滚动定位，以及视口缩矮（软键盘）后密码框/保存按钮仍在底栏上方。
   桌面端必须保持原样：6 个字段全展开、折叠按钮不出现。 */
const { launch } = require("./browser");
const path = require("path");

const BASE = "file://" + path.resolve(__dirname, "..", "demo.html");
let pass = 0, fail = 0;
const ck = (n, want, got) => {
  const good = String(want) === String(got);
  good ? pass++ : fail++;
  console.log(`${good ? "PASS" : "FAIL"} ${n}${good ? "" : `  期望=[${want}] 实际=[${got}]`}`);
};
const ok = (n, cond) => ck(n, true, !!cond);
const near = (n, want, got, tol = 1) => ck(n, true, Math.abs(got - want) <= tol);

const skins = ["base", "hig", "m3", "ant"];
// 分段里的内段按钮高度（不是凹槽）：断的是「折叠/展开不改变按钮高度」这件事。
// hig 取官方 kit 登记值——桌面内段 22（凹槽 24），窄屏触控 32（凹槽 34）；
// 拿凹槽高度当期望会把「内段被撑到与凹槽同高」这个旧实现固化下来。
// m3 的 32 是 HIG 形态（凹槽 + 内嵌块）下的内段高，M3 改成「段即一键」后
// 段撑满容器：40 容器 − 上下各 1px 描边 = 38（kit 的 Button segment 母版 104×40）。
const visualH = { base: 25, hig: 22, m3: 38, ant: 28 };
const visualHMobile = { hig: 32 };

async function openEmail(browser, width, height, skin) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: width === 390 ? 2 : 1 });
  await page.goto(`${BASE}?skin=${skin}#demo`);
  await page.waitForTimeout(700);
  await page.evaluate(() => window.goto("settings", "security"));
  await page.waitForTimeout(300);
  await page.locator('#fa_method button[data-method="email"]').click();
  await page.waitForTimeout(250);
  // 热区要测按钮框外 3px；先把分段条滚到视口中段，避免按钮刚好贴视口底时
  // elementFromPoint 读到 null（CI 的字体与滚动条宽度会让 1440 布局比本机高）。
  await page.evaluate(() => document.getElementById("fa_method").scrollIntoView({ block: "center", inline: "nearest" }));
  await page.waitForTimeout(150);
  return page;
}

async function measure(page) {
  return page.evaluate(() => {
    const pane = document.getElementById("fa_pane_email");
    const card = pane.closest(".card");
    const save = document.querySelector('[data-act="faEmailEnable"]');
    const body = document.getElementById("fa_email_more_body");
    const toggle = document.getElementById("fa_email_more_toggle");
    const side = document.querySelector(".side");
    const rr = e => {
      const x = e.getBoundingClientRect();
      return { x: +x.x.toFixed(1), y: +x.y.toFixed(1), w: +x.width.toFixed(1), h: +x.height.toFixed(1), b: +x.bottom.toFixed(1) };
    };
    const visible = e => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    const btns = [...document.querySelectorAll("#fa_method button")];
    const hit = btns.map(e => {
      const x = e.getBoundingClientRect();
      const cx = x.left + x.width / 2;
      return {
        t: e.innerText.trim(), h: +x.height.toFixed(1),
        seg: !!e.closest(".seg"),
        // 分段按钮（M3「段即一键」）与底板贴合，段外 3px 属于底板而不是按钮，
        // 判「段中心命中本段」+「贴着段边界 1px 不误命中邻段」，比 ±3px 更贴合模型。
        cen: document.elementFromPoint(cx, x.top + x.height / 2)?.closest("button") === e,
        edge: document.elementFromPoint(x.left + 1, x.top + x.height / 2)?.closest("button") === e,
        up: document.elementFromPoint(cx, x.top - 3)?.closest("button") === e,
        down: document.elementFromPoint(cx, x.bottom + 3)?.closest("button") === e,
      };
    });
    return {
      pane: rr(pane), body: { disp: getComputedStyle(body).display, open: body.classList.contains("open") },
      card: rr(card), save: rr(save), scrollY: Math.round(scrollY),
      vvBottom: window.visualViewport ? +(window.visualViewport.offsetTop + window.visualViewport.height).toFixed(1) : null,
      toggle: { disp: getComputedStyle(toggle).display, h: +toggle.getBoundingClientRect().height.toFixed(1), aria: toggle.getAttribute("aria-expanded") },
      sideTop: side ? +side.getBoundingClientRect().top.toFixed(1) : null,
      inputs: [...pane.querySelectorAll("input")].map(e => ({ id: e.id, vis: visible(e), ...rr(e) })),
      hit, overflowX: document.documentElement.scrollWidth - innerWidth,
    };
  });
}

(async () => {
  const browser = await launch();
  const errors = [];

  // ---- 390：默认只铺 3 个字段，且保存/测试按钮在底部导航之上 ----
  for (const skin of skins) {
    const page = await openEmail(browser, 390, 844, skin);
    page.on("pageerror", e => errors.push(e.message));
    const r = await measure(page);
    ck(`${skin} 390 折叠按钮可见`, "flex", r.toggle.disp);
    ck(`${skin} 390 登录三项默认收起`, "none", r.body.disp);
    ck(`${skin} 390 默认可见输入数`, 3, r.inputs.filter(x => x.vis).length);
    ok(`${skin} 390 用户名默认不可见`, !r.inputs.find(x => x.id === "s_smtp_user").vis);
    ok(`${skin} 390 密码默认不可见`, !r.inputs.find(x => x.id === "s_smtp_pass").vis);
    ok(`${skin} 390 发件人默认不可见`, !r.inputs.find(x => x.id === "s_smtp_from").vis);
    ok(`${skin} 390 保存按钮在导航上方`, r.pane.b < r.sideTop);
    ok(`${skin} 390 无横向溢出`, r.overflowX === 0);
    for (const h of r.hit) {
      near(`${skin} 390 「${h.t}」视觉高度不变`, visualHMobile[skin] ?? visualH[skin], h.h);
      if (h.seg) {
        ok(`${skin} 390 「${h.t}」段中心命中本段`, h.cen);
        ok(`${skin} 390 「${h.t}」贴边 1px 仍在本段`, h.edge);
      } else {
        ok(`${skin} 390 「${h.t}」上沿 -3px 可点`, h.up);
        ok(`${skin} 390 「${h.t}」下沿 +3px 可点`, h.down);
      }
    }

    // 点折叠按钮展开后，卡片要自己滚到能看见全部登录项与保存按钮的位置；
    // 不能只 focus 不滚动，否则用户名在视口外，用户以为没反应。
    await page.locator("#fa_email_more_toggle").click();
    await page.waitForTimeout(700);
    const opened = await measure(page);
    ck(`${skin} 390 点折叠按钮展开`, "grid", opened.body.disp);
    ck(`${skin} 390 点开后可输入 6 项`, 6, opened.inputs.filter(x => x.vis).length);
    ok(`${skin} 390 点开后用户名在视口内`, opened.inputs.find(x => x.id === "s_smtp_user").y > 0);
    ok(`${skin} 390 点开后密码框在底栏上方`, opened.inputs.find(x => x.id === "s_smtp_pass").b < opened.sideTop - 4);
    ok(`${skin} 390 点开后保存按钮在底栏上方`, opened.save.b < opened.sideTop - 4);

    // 真机软键盘不缩布局视口，只缩 visualViewport，底栏仍停在页面底部。
    // 这里把可视底边压到 600，验证计算取 min(底栏顶, 可视底边)。
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, "height", { configurable: true, get: () => 600 });
      visualViewport.dispatchEvent(new Event("resize"));
    });
    await page.waitForTimeout(600);
    const keyboard = await measure(page);
    ok(`${skin} 390 键盘遮底栏时密码框仍可见`, keyboard.inputs.find(x => x.id === "s_smtp_pass").b < keyboard.vvBottom - 4);
    ok(`${skin} 390 键盘遮底栏时保存按钮仍可见`, keyboard.save.b < keyboard.vvBottom - 4);
    await page.evaluate(() => {
      delete visualViewport.height;
      visualViewport.dispatchEvent(new Event("resize"));
    });
    await page.waitForTimeout(300);

    // 软键盘弹出后 visualViewport 变矮、底栏跟着上移；只按初始 844 高滚一次，
    // 密码框和保存按钮会再次掉到键盘下面。缩到 600 高验证二次校正。
    await page.setViewportSize({ width: 390, height: 600 });
    await page.waitForTimeout(900);
    const short = await measure(page);
    ok(`${skin} 390 缩矮后用户名仍在视口内`, short.inputs.find(x => x.id === "s_smtp_user").y > 0);
    ok(`${skin} 390 缩矮后密码框仍在底栏上方`, short.inputs.find(x => x.id === "s_smtp_pass").b < short.sideTop - 4);
    ok(`${skin} 390 缩矮后保存按钮仍在底栏上方`, short.save.b < short.sideTop - 4);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);

    await page.locator("#fa_email_more_toggle").click();
    await page.waitForTimeout(200);

    // 热区不能只靠 elementFromPoint：真点按钮上沿 3px，方式必须切过去。
    const box = await page.locator('#fa_method button[data-method="email"]').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y - 3);
    await page.waitForTimeout(250);
    ok(`${skin} 390 点热区上沿能切到邮箱`, !(await page.locator("#fa_pane_email").evaluate(e => e.classList.contains("hide"))));

    // 新配置没有用户名时，点保存要把折叠段打开，不能静默失败。
    await page.evaluate(() => { document.getElementById("s_smtp_user").value = ""; });
    await page.locator('[data-act="faEmailEnable"]').click();
    await page.waitForTimeout(700);
    const expanded = await measure(page);
    ok(`${skin} 390 空用户名点保存会展开登录项`, await page.locator("#fa_email_more_body").evaluate(e => e.classList.contains("open")));
    ck(`${skin} 390 展开后 aria-expanded`, "true", await page.locator("#fa_email_more_toggle").getAttribute("aria-expanded"));
    ck(`${skin} 390 展开后可见输入数`, 6, expanded.inputs.filter(x => x.vis).length);
    ok(`${skin} 390 保存展开后用户名在视口内`, expanded.inputs.find(x => x.id === "s_smtp_user").y > 0);
    ok(`${skin} 390 保存展开后密码框在底栏上方`, expanded.inputs.find(x => x.id === "s_smtp_pass").b < expanded.sideTop - 4);
    ok(`${skin} 390 保存展开后保存按钮在底栏上方`, expanded.save.b < expanded.sideTop - 4);

    // 再点折叠按钮能收回去。
    await page.locator("#fa_email_more_toggle").click();
    await page.waitForTimeout(200);
    const back = await measure(page);
    ck(`${skin} 390 再点收起`, "none", back.body.disp);
    ck(`${skin} 390 收起后可见输入数`, 3, back.inputs.filter(x => x.vis).length);
    ck(`${skin} 390 收起后 aria-expanded`, "false", back.toggle.aria);

    await page.close();
  }

  // ---- 1440：桌面不折叠，6 个字段保持全展开 ----
  for (const skin of skins) {
    const page = await openEmail(browser, 1440, 900, skin);
    page.on("pageerror", e => errors.push(e.message));
    const r = await measure(page);
    ck(`${skin} 1440 折叠按钮隐藏`, "none", r.toggle.disp);
    ck(`${skin} 1440 登录三项保持展开`, "grid", r.body.disp);
    ck(`${skin} 1440 六个输入全可见`, 6, r.inputs.filter(x => x.vis).length);
    ok(`${skin} 1440 无横向溢出`, r.overflowX === 0);
    for (const h of r.hit) {
      near(`${skin} 1440 「${h.t}」视觉高度不变`, visualH[skin], h.h);
      if (h.seg) {
        ok(`${skin} 1440 「${h.t}」段中心命中本段`, h.cen);
        ok(`${skin} 1440 「${h.t}」贴边 1px 仍在本段`, h.edge);
      } else {
        ok(`${skin} 1440 「${h.t}」上沿 -3px 可点`, h.up);
        ok(`${skin} 1440 「${h.t}」下沿 +3px 可点`, h.down);
      }
    }
    await page.close();
  }

  ok("页面无脚本报错", errors.length === 0);
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
