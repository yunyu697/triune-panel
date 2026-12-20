/* 离线回归：B 方案「命令工作台」在 demo 里是否真的能操作。
   重点不是元素存在，而是「键盘 / 点击 → 状态变化 → 落库 → 刷新恢复」这条链；
   还有 14 组主题、窄屏无溢出、DOM 顺序与视觉顺序一致。 */
const { launch, evalStable } = require("./browser");
const path = require("path");
const URL = "file://" + path.resolve(__dirname, "..", "demo.html") + "#demo";

let pass = 0, fail = 0;
const ck = (n, want, got) => {
  const ok = String(want) === String(got);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${n}${ok ? "" : `  期望=[${want}] 实际=[${got}]`}`);
};

(async () => {
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(URL);
  await page.waitForTimeout(950);

  // ---- 1. 命令条与三段导航 ----
  const shell = await evalStable(page, () => ({
    cmdbar: !!document.getElementById("cmdbar"),
    acts: [...document.querySelectorAll(".cmd-quick .btn")].map(b => b.dataset.act),
    secs: [...document.querySelectorAll(".nav-sec")].map(e => e.textContent.trim()),
    labels: [...document.querySelectorAll(".nav-item span")].map(e => e.textContent),
    moreSecs: [...document.querySelectorAll(".more-sec")].map(e => e.textContent.trim())
  }));
  ck("命令条常驻", true, shell.cmdbar);
  // 「应用配置」不在命令条：它在侧栏底部常驻（手机占导航条最左格）。
  // 跨页快捷动作也已撤出命令条，创建入口留在各自页面里。
  ck("命令条不再放跨页快捷动作", "", shell.acts.join(","));
  ck("命令条不再出现第二枚应用配置", false, shell.acts.includes("openApply"));
  // 分组名照 v3 定稿壳层：状态 / 用户与流量 / 网络与配置 / 系统
  ck("导航四段分组（设置独立成组）", "状态,用户与流量,网络与配置,系统", shell.secs.join(","));
  ck("导航标签不含斜杠", false, shell.labels.concat(shell.moreSecs).some(s => s.includes("/")));
  ck("更多抽屉同样按四段分组（账号独立成组）", "查看,配置,维护,设置,账号", shell.moreSecs.join(","));

  // ---- 2. Ctrl+K 搜索并执行 ----
  await page.keyboard.press("Control+k");
  await page.waitForTimeout(250);
  ck("Ctrl K 打开命令面板", true,
    await evalStable(page, () => document.getElementById("cmdOverlay").classList.contains("show")));
  await page.fill("#cmdInput", "备份管理");
  await page.waitForTimeout(200);
  const found = await evalStable(page, () => [...document.querySelectorAll("#cmdList .cmd-item .ct")].map(e => e.textContent));
  ck("搜索能命中目标页面", true, found.some(s => s.includes("备份管理")));
  await page.keyboard.press("Enter");
  await page.waitForTimeout(350);
  ck("回车执行后切到目标页", "backups",
    await evalStable(page, () => document.body.dataset.view));
  ck("执行后面板关闭", false,
    await evalStable(page, () => document.getElementById("cmdOverlay").classList.contains("show")));
  // 「审计」并进流量页后不再是视图名，只是页内一段：必须覆盖 c.sect 分支。
  // 只测动作项、或只测 c.view 时，把 goto 的第二参数删掉也不会红。
  await page.keyboard.press("Control+k");
  await page.waitForTimeout(180);
  await page.fill("#cmdInput", "审计");
  await page.waitForTimeout(180);
  // 段标题跟着稿走（页签写「审计日志」），搜「审计」应命中它而不是整页。
  ck("命令面板首项优先命中以「审计」开头的段", "审计日志",
    await evalStable(page, () => document.querySelector("#cmdList .cmd-item.on .ct").textContent.trim()));
  await page.keyboard.press("Enter");
  await page.waitForTimeout(320);
  ck("命令面板直达审计段", "traffic|audit",
    await evalStable(page, () => document.body.dataset.view + "|" +
      [...document.querySelectorAll("#v-traffic button[data-vsec-go].on")].map(b => b.dataset.vsecGo).join(",")));

  await page.keyboard.press("Control+k");
  await page.waitForTimeout(180);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  ck("Esc 关闭命令面板", false,
    await evalStable(page, () => document.getElementById("cmdOverlay").classList.contains("show")));

  // ---- 3. 回到概览：待办 → 四动作 → 双卡 → 更多数据 ----
  // v2.7.3 起概览不是可折叠/可置顶的卡片墙（稿 241–319）：进来先看「要处理什么」，
  // 四个动作把事推进一步，两张卡吸收剩余高度，数字全部沉到「更多数据」里。
  await evalStable(page, () => goto("overview"));
  await page.waitForTimeout(700);
  const ov = await evalStable(page, () => {
    const h = e => e ? Math.round(e.getBoundingClientRect().height) : 0;
    const pair = [...document.querySelectorAll(".ov-pair > .ov-card")];
    const blocks = [...document.querySelectorAll("#v-overview .view-inner > *")]
      .filter(e => !e.hidden && e.getBoundingClientRect().height > 0)
      .map(e => e.id || e.className.split(" ")[0]);
    return {
      blocks,
      alertShown: !document.getElementById("ov_alert").hidden,
      alertText: (document.getElementById("ov_alert_text").textContent || "").trim(),
      acts: [...document.querySelectorAll(".ov-acts [data-ov-act]")].map(b => b.dataset.act),
      pairH: pair.map(h),
      canvasH: h(document.getElementById("ov_chart")),
      kv: [...document.querySelectorAll("#kvlist .kv")].map(r => (r.textContent || "").trim().slice(0, 6)),
      moreCards: [...document.querySelectorAll("#wbMoreBody .card")].map(c => c.dataset.wb),
      moreHidden: document.getElementById("wbMoreBody").hidden,
      moreExpanded: document.getElementById("wbMoreBtn").getAttribute("aria-expanded")
    };
  });
  // 区块顺序 = 稿 241：提示条 → 动作 → 双卡 → 更多数据。
  // 「上次登录」那行稿里没有，已从区块序列里去掉（登录信息仍在顶栏账号区）。
  ck("概览区块顺序（提示→动作→双卡→待办→更多）", "ov_alert,ov-acts,ov-pair,ov_todo_card,wbMore",
    ov.blocks.join(","));
  ck("有修订时提示条出现且有文案", true, ov.alertShown && ov.alertText.length > 0);
  ck("四个动作一行且顺序固定", "ovApplyAll,ovRestartCore,ovSpeedTest,ovNewBackup", ov.acts.join(","));
  ck("两张主卡等高（一起把剩余高度吃掉）", 1, new Set(ov.pairH).size);
  ck("流量图在双卡里画出了实际高度", true, ov.canvasH > 120);
  ck("内核卡至少六行（运行/配置/入站/用户/备份/证书）", true, ov.kv.length >= 6);
  ck("更多数据含四组（待办已提到首屏）", "kpis,users,live,rank", ov.moreCards.join(","));
  ck("更多数据默认收起", true, ov.moreHidden);
  ck("更多数据默认 aria-expanded=false", "false", ov.moreExpanded);

  // ---- 4. DOM 顺序 = 视觉顺序（Tab 顺序的前提） ----
  const orderOK = await evalStable(page, () => {
    const cs = [...document.querySelectorAll("#v-overview .view-inner > *")].filter(e => !e.hidden);
    const tops = cs.map(c => c.getBoundingClientRect().top);
    for (let i = 1; i < tops.length; i++) if (tops[i] < tops[i - 1] - 2) return false;
    return true;
  });
  ck("视觉顺序没有倒挂", true, orderOK);

  // ---- 4b. 更多数据：展开后五张卡可见，占比环按可见宽度重画 ----
  await page.click("#wbMoreBtn");
  await page.waitForTimeout(300);
  const moreOpen = await evalStable(page, () => ({
    hidden: document.getElementById("wbMoreBody").hidden,
    expanded: document.getElementById("wbMoreBtn").getAttribute("aria-expanded"),
    ls: localStorage.getItem("triune_wb_more"),
    donut: document.getElementById("ov_donut").getBoundingClientRect().width
  }));
  ck("展开后更多数据可见", false, moreOpen.hidden);
  ck("展开后 aria-expanded=true", "true", moreOpen.expanded);
  ck("展开状态写入本机缓存", "1", moreOpen.ls);
  ck("占比环在可见宽度下重画", true, moreOpen.donut > 100);
  await page.click("#wbMoreBtn");
  await page.waitForTimeout(200);
  ck("再次点击收起", true,
    await evalStable(page, () => document.getElementById("wbMoreBody").hidden));
  ck("收起状态写入本机缓存", "0",
    await evalStable(page, () => localStorage.getItem("triune_wb_more")));

  // ---- 5. 四动作是真入口：每个动作都能点到（不切页、不在首屏塞弹窗） ----
  const actOK = await evalStable(page, () => {
    const btns = [...document.querySelectorAll(".ov-acts [data-ov-act]")];
    return btns.every(b => typeof b.dataset.act === "string" && b.getBoundingClientRect().width > 40);
  });
  ck("四个动作都是可点实体（宽度>40）", true, actOK);
  // 「新建备份」必须真的打后端路由，缺路由时真机 404；这里只钉「按钮绑的是 ovNewBackup」。
  ck("新建备份动作绑在 ovNewBackup", true,
    await evalStable(page, () => !!document.querySelector('[data-ov-act][data-act="ovNewBackup"]')));

  // ---- 6. 刷新后更多数据保持收起 ----
  await page.reload();
  await page.waitForTimeout(900);
  const restored = await evalStable(page, () => ({
    moreHidden: document.getElementById("wbMoreBody").hidden,
    moreExpanded: document.getElementById("wbMoreBtn").getAttribute("aria-expanded")
  }));
  ck("刷新后更多数据保持收起", true, restored.moreHidden);
  ck("刷新后 aria-expanded 仍为 false", "false", restored.moreExpanded);

  // ---- 7. 14 组主题：每组的四层令牌都齐全且真的跟着配色变 ----
  const themes = await evalStable(page, () => {
    const r = document.documentElement;
    const keys = ["--bg", "--card", "--text", "--muted", "--acc", "--acc-btn",
      "--ok-soft", "--err-soft", "--chart-down", "--shadow", "--elev-2", "--code-bg"];
    const schemes = ["azure", "indigo", "forest", "rose", "solar", "steel", "ocean"];
    const out = [];
    for (const mode of ["light", "dark"]) {
      for (const s of schemes) {
        r.dataset.mode = mode; r.dataset.scheme = s;
        const cs = getComputedStyle(r);
        out.push({mode, s, vals: keys.map(k => (cs.getPropertyValue(k) || "").trim())});
      }
    }
    return out;
  });
  ck("主题组合数", 14, themes.length);
  ck("每组四层令牌都非空", true, themes.every(t => t.vals.every(v => v.length > 0)));
  const okSofts = new Set(themes.filter(t => t.mode === "light").map(t => t.vals[6]));
  ck("浅色下成功底色随方案变化", true, okSofts.size >= 6);
  const charts = new Set(themes.filter(t => t.mode === "dark").map(t => t.vals[8]));
  ck("深色下图表色随方案变化", true, charts.size >= 5);

  // ---- 8. 密度与圆角两根独立轴 ----
  const axes = await evalStable(page, () => {
    setDensity("compact"); setRadius("soft");
    const r = document.documentElement;
    const a = {d: r.dataset.density, rad: r.dataset.radius,
      pad: getComputedStyle(r).getPropertyValue("--dens-pad").trim(),
      ls: localStorage.getItem("triune_density")};
    setDensity("comfortable"); setRadius("normal");
    const b = {d: r.dataset.density, rad: r.getAttribute("data-radius"),
      pad: getComputedStyle(r).getPropertyValue("--dens-pad").trim()};
    return {a, b};
  });
  ck("紧凑档生效", "compact", axes.a.d);
  ck("柔和圆角档生效", "soft", axes.a.rad);
  ck("密度偏好写入本机", "compact", axes.a.ls);
  ck("默认档撤掉 data-radius", null, axes.b.rad);
  ck("密度令牌真的变了", true, axes.a.pad !== axes.b.pad);

  // ---- 9. 手机端：五个入口 + 更多抽屉 + 单列无溢出 ----
  for (const [w, h] of [[390, 844], [360, 640], [320, 568]]) {
    const p = await browser.newPage({ viewport: {width: w, height: h}, isMobile: true, hasTouch: true });
    await p.goto(URL);
    await p.waitForTimeout(850);
    const m = await p.evaluate(() => {
      const nav = [...document.querySelectorAll("#navMobile .mnav-item")].map(b => b.textContent.trim());
      const cards = [...document.querySelectorAll(".view.active .card")];
      window.scrollTo(0, document.documentElement.scrollHeight);
      const last = cards[cards.length - 1].getBoundingClientRect();
      return {
        nav, navShown: getComputedStyle(document.getElementById("navMobile")).display !== "none",
        deskNavHidden: getComputedStyle(document.getElementById("nav")).display === "none",
        spans: document.querySelectorAll('.view.active [style*="grid-row-end"]').length,
        over: document.documentElement.scrollWidth - innerWidth,
        lastBottom: Math.round(last.bottom - innerHeight)
      };
    });
    ck(`${w}px 底部五个入口`, "概览,入站,应用,设置,更多", m.nav.join(","));
    ck(`${w}px 底部条可见且桌面导航隐藏`, true, m.navShown && m.deskNavHidden);
    // 概览已经没有瀑布流卡片墙，跨行内联样式应当一个都不剩（手机端更不能有）
    ck(`${w}px 内容区没有瀑布流跨行`, 0, m.spans);
    ck(`${w}px 无横向溢出`, true, m.over <= 1);
    ck(`${w}px 能滚到最后一张卡片`, true, m.lastBottom <= 1);
    await p.evaluate(() => openMoreSheet());
    await p.waitForTimeout(180);
    const sheet = await p.evaluate(() => ({
      shown: document.getElementById("moreSheet").classList.contains("show"),
      items: document.querySelectorAll("#moreBody .more-item").length
    }));
    ck(`${w}px 更多抽屉列出全部页面`, true, sheet.shown && sheet.items >= 9);
    await p.close();
  }

  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
