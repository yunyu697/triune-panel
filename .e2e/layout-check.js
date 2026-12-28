/* 布局回归：矮窗口下侧栏能滚到底 + 手机竖屏无横向溢出、能滚到页面底部 */
const { launch } = require("./browser");
const path = require("path");
const URL = "file://" + path.resolve(__dirname, "..", "demo.html") + "#demo";

let pass = 0, fail = 0;
const ck = (n, want, got) => {
  const ok = String(want) === String(got);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${n}${ok ? "" : `  期望=[${want}] 实际=[${got}]`}`);
};

(async () => {
  /* ---- 自检：L 组每条判据都要能红 ----
     判据能过不算数，能红才算。「把某个值改坏 → 对应违规数组必须非空」，
     改坏的量与阈值同量级，避免「注入太轻打不红、判据其实没在管」。
     用法：node layout-check.js --self-test */
  if (process.argv.includes("--self-test")) {
    const G = ([viewKey, map]) => {
      const root = document.getElementById("v-" + viewKey);
      const vis = (el) => {
        if (!el) return false;
        const s = getComputedStyle(el);
        if (s.display === "none" || s.visibility === "hidden" || +s.opacity === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0.5 && r.height > 0.5;
      };
      const txt = (el) => (el.textContent || "").replace(/\s+/g, " ").trim();
      const flat = (el) => txt(el).replace(/\s+/g, "");
      const isNum = (el) => /^\d+$/.test(txt(el));
      const lum = (c) => {
        const p = (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number).map((v) => {
          v /= 255;
          return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * (p[0] || 0) + 0.7152 * (p[1] || 0) + 0.0722 * (p[2] || 0);
      };
      const ratio = (fg, bg) => {
        const a = lum(fg), b = lum(bg);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      };
      const out = { badLink: [], badLong: [], badAxis: [], badSem: [], badNoText: [], badContrast: [], badRole: [], badTh: [], badGap: [], badQhRow: [] };
      const labs = [...root.querySelectorAll("label[for]")].filter(vis);
      labs.forEach((l) => {
        const t = document.getElementById(l.getAttribute("for"));
        if (!t || !/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) out.badLink.push(l.getAttribute("for"));
      });
      [...root.querySelectorAll("label")].filter(vis).filter((l) => !l.querySelector("input,select,textarea"))
        .forEach((l) => { if (flat(l).length > 16) out.badLong.push(flat(l)); });
      const textLeft = (el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        const b = r.getBoundingClientRect();
        return b.width || b.height ? b.left : el.getBoundingClientRect().left;
      };
      labs.forEach((l) => {
        const c = document.getElementById(l.getAttribute("for"));
        if (!c || !vis(c)) return;
        if (Math.abs(textLeft(l) - c.getBoundingClientRect().left) > 1.01) out.badAxis.push(l.getAttribute("for"));
      });
      const badges = [...root.querySelectorAll(".badge")].filter(vis);
      badges.forEach((el) => {
        const t = flat(el);
        const cls = (el.className || "").split(/\s+/).filter((c) => c && c !== "badge").join(" ");
        if (!isNum(el)) {
          const want = map[t];
          if (want === undefined || cls !== want) out.badSem.push(t);
        }
        if (!t) out.badNoText.push(el.className);
        const st = getComputedStyle(el);
        if (t && st.backgroundColor !== "rgba(0, 0, 0, 0)" && ratio(st.color, st.backgroundColor) < 3) out.badContrast.push(t);
      });
      [...root.querySelectorAll('#me_role_badge, [data-kv="角色"] .badge')].filter(vis).forEach((el) => {
        if (!/(^|\s)b-idle(\s|$)/.test(el.className)) out.badRole.push(flat(el));
      });
      badges.filter(isNum).forEach((el) => {
        const cell = el.closest("td, th");
        if (cell) {
          const tb = cell.closest("table");
          const idx = [...cell.parentElement.children].indexOf(cell);
          const headRow = tb && tb.querySelector("thead tr");
          const th = headRow ? headRow.children[idx] : null;
          if (!th || !txt(th)) out.badTh.push(flat(el));
        }
        const prev = el.previousElementSibling;
        if (prev && prev.classList && prev.classList.contains("badge")) {
          if (el.getBoundingClientRect().left - prev.getBoundingClientRect().right < 4) out.badGap.push(flat(prev) + "/" + flat(el));
        }
      });
      [...root.querySelectorAll("button.qh")].filter(vis).forEach((el) => {
        const host = el.closest("h3") || el.parentElement;
        if (!host) return;
        const hr = host.getBoundingClientRect(), er = el.getBoundingClientRect();
        if (Math.abs(hr.top + hr.height / 2 - (er.top + er.height / 2)) > 4) out.badQhRow.push("dy");
      });
      return out;
    };
    const MAP = { 超级管理员: "b-idle", 管理员: "b-idle", 只读: "b-idle", 已开启: "b-idle", 未开启: "b-warn", 正常: "b-idle", 已禁用: "b-idle", 本机: "b-ok", 演示: "b-idle" };
    const CASES = [
      ["L1", "labels 指到不存在的 id", () => { const l = document.querySelector("#v-settings label[for]"); if (l) l.setAttribute("for", "nope_zzz"); }, (r) => r.badLink.length],
      ["L2", "标签塞入 28 字说明", () => { const l = document.querySelector("#v-settings .frm label"); if (l) l.textContent = "节点公开地址订阅生成与客户端连接都用它请填完整域名"; }, (r) => r.badLong.length],
      ["L3", "标签右移 20px", () => { const l = document.querySelector("#v-settings .frm label"); if (l) l.style.paddingLeft = "20px"; }, (r) => r.badAxis.length],
      ["L4", "已开启 改成警告色", () => { const b = [...document.querySelectorAll("#v-settings .badge")].find((x) => x.textContent.trim() === "已开启"); if (b) b.className = "badge b-warn"; }, (r) => r.badSem.length],
      ["L5a", "徽标清空文字只留色块", () => { const b = [...document.querySelectorAll("#v-settings .badge")].find((x) => x.textContent.trim() === "正常"); if (b) b.textContent = ""; }, (r) => r.badNoText.length],
      ["L5b", "徽标文字与底色同色", () => { const b = document.querySelector("#v-settings .badge"); if (b) b.style.color = getComputedStyle(b).backgroundColor; }, (r) => r.badContrast.length],
      ["L6", "角色徽标改成警告色", () => { const b = document.getElementById("me_role_badge"); if (b) b.className = "badge b-warn"; }, (r) => r.badRole.length],
      ["L7", "数字角标所在列清空表头", () => {
        const b = [...document.querySelectorAll("#v-settings .badge")].find((x) => /^\d+$/.test(x.textContent.trim()));
        if (!b) return;
        const td = b.closest("td");
        const tb = td && td.closest("table");
        const idx = [...td.parentElement.children].indexOf(td);
        const th = tb && tb.querySelector("thead tr") && tb.querySelector("thead tr").children[idx];
        if (th) th.textContent = "";
      }, (r) => r.badTh.length],
      ["L8", "数字角标之间去掉分隔并贴合", () => {
        const bs = [...document.querySelectorAll("#v-settings .badge")].filter((x) => /^\d+$/.test(x.textContent.trim()));
        const b = bs[0], sib = bs[1];
        if (!b || !sib || b.parentElement !== sib.parentElement) return;
        let n = b.nextSibling;
        while (n && n !== sib) { const nx = n.nextSibling; n.remove(); n = nx; }
        sib.style.marginLeft = "-3px";
      }, (r) => r.badGap.length],
      ["L9", "说明徽标下移 20px", () => { const q = [...document.querySelectorAll("#v-settings button.qh")].find((x) => x.getBoundingClientRect().width > 0); if (q) { q.style.position = "relative"; q.style.top = "20px"; } }, (r) => r.badQhRow.length],
      ["L10a", "抽掉气泡层（悬停无处可出）", () => { const p = document.getElementById("qh-pop"); if (p) p.remove(); }, null],
      ["L11b", "展开区被隐藏（点了不出内容）", () => { const b = document.getElementById("wbMoreBody"); if (b) b.style.display = "none"; }, null],
    ];
    const browser = await launch();
    let hit = 0, miss = 0;
    for (const [id, desc, mutate, pick] of CASES) {
      const needOverview = id === "L11b";
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.goto(URL);
      await page.waitForTimeout(900);
      await page.evaluate((k) => window.goto(k), needOverview ? "overview" : "settings");
      await page.waitForTimeout(500);
      await page.evaluate(mutate);
      await page.waitForTimeout(200);
      let n;
      if (id === "L10a") {
        const q = await page.evaluate(() => {
          const el = [...document.querySelectorAll("#v-settings button.qh")].find((x) => x.getBoundingClientRect().width > 0);
          if (!el) return "no-qh";
          el.setAttribute("data-probe-qh", "1");
          el.scrollIntoView({ block: "center" });
          return "ok";
        });
        await page.waitForTimeout(260);
        if (q !== "ok") n = 0;
        else {
          const bb = await page.locator("[data-probe-qh='1']").boundingBox();
          if (bb) await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2, { steps: 6 });
          await page.waitForTimeout(200);
          n = await page.evaluate(() => {
            const p = document.getElementById("qh-pop");
            return p && p.classList.contains("on") ? 0 : 1;
          });
        }
      } else if (id === "L11b") {
        n = await page.evaluate(async () => {
          const btn = document.getElementById("wbMoreBtn");
          const body = document.getElementById("wbMoreBody");
          if (!btn || !body) return 1;
          btn.click();
          await new Promise((r) => setTimeout(r, 300));
          const vis = getComputedStyle(body).display !== "none" && body.getBoundingClientRect().height > 0.5;
          return btn.getAttribute("aria-expanded") === "true" && vis ? 0 : 1;
        });
      } else {
        const r = await page.evaluate(G, [needOverview ? "overview" : "settings", MAP]);
        n = pick(r);
      }
      const ok = n > 0;
      ok ? hit++ : miss++;
      console.log(`${ok ? "命中" : "未命中"} ${id} ${desc}  （${n} 处）`);
      await page.close();
    }
    await browser.close();
    console.log(`\n自检：${hit} 条能红 / ${miss} 条打不红`);
    process.exit(miss ? 1 : 0);
  }

  const browser = await launch();

  // ---- 1. 矮窗口：侧栏导航必须能滚，且滚到底后最后一个入口可见 ----
  for (const h of [900, 420, 320]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: h } });
    await page.goto(URL);
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => {
      const nav = document.getElementById("nav");
      const items = [...nav.querySelectorAll(".nav-item")];
      const last = items[items.length - 1];
      const before = last.getBoundingClientRect().bottom;
      const scrollable = nav.scrollHeight > nav.clientHeight + 1;
      // 常驻「应用」按钮：导航滚到底之后必须还在原位（它在 #nav 外面，只有 #nav 自己滚）
      const btn = document.getElementById("sideApply");
      const b0 = btn.getBoundingClientRect();
      nav.scrollTop = nav.scrollHeight;           // 滚到底
      const after = last.getBoundingClientRect().bottom;
      const b1 = btn.getBoundingClientRect();
      const foot = document.querySelector(".side-foot").getBoundingClientRect();
      return {
        skin: document.documentElement.dataset.skin,
        scrollable,
        beforeOver: Math.round(before - innerHeight),
        afterVisible: after <= innerHeight + 1,
        footVisible: foot.bottom <= innerHeight + 1,
        navTop: Math.round(nav.getBoundingClientRect().top),
        applyShown: getComputedStyle(btn).display !== "none",
        applyPinned: Math.round(b0.top) === Math.round(b1.top),
        applyInView: b1.top >= 0 && b1.bottom <= innerHeight + 1,
        applyWide: Math.round(b1.width) >= 150,
        applyAboveFoot: b1.bottom <= foot.top + 1,
      };
    });
    console.log(`\n-- 1440x${h} --`);
    if (h === 900) {
      ck("正常高度不需要滚动", false, r.scrollable);
      ck("最后一个入口本就在视口内", true, r.beforeOver <= 1);
      // 点常驻按钮开弹窗，不切页。默认皮肤没有这个常驻按钮（稿 235），
      // 入口改由命令面板和概览第一动作承担，弹窗本身还在。
      if (r.skin === "base") {
        ck("默认皮肤的命令面板仍能搜到「应用配置」", true,
          await page.evaluate(() => cmdItems().some(c => c.title === "应用配置")));
        const mv = await page.evaluate(() => {
          const before = document.body.dataset.view || "";
          openApply();
          const shown = document.getElementById("mApply").classList.contains("show");
          const after = document.body.dataset.view || "";
          closeModal("mApply");
          return { before, after, shown };
        });
        ck("应用弹窗仍能打开且不切页", true, mv.shown && mv.before === mv.after);
      } else {
        const mv = await page.evaluate(() => {
          const before = document.body.dataset.view || "";
          document.getElementById("sideApply").click();
          const shown = document.getElementById("mApply").classList.contains("show");
          const after = document.body.dataset.view || "";
          closeModal("mApply");
          return { before, after, shown };
        });
        ck("点「应用配置」开弹窗而不是切页", true, mv.shown && mv.before === mv.after);
      }
    } else {
      ck("窗口不够高时导航可滚动", true, r.scrollable);
      ck("未滚动时最后一个入口在视口外（确实需要滚）", true, r.beforeOver > 1);
      ck("滚到底后最后一个入口可见", true, r.afterVisible);
    }
    ck("底部账号/主题/退出区完整可见", true, r.footVisible);
    if (r.skin === "base") {
      // 默认皮肤把主操作收回概览与命令面板，侧栏只留导航（稿 235）。
      ck("默认皮肤侧栏不再挂「应用配置」主按钮", "false", String(r.applyShown));
    } else {
      ck("「应用」按钮在 PC 上也常驻显示", true, r.applyShown);
      ck("「应用」按钮是侧栏里的一条整宽按钮", true, r.applyWide);
      ck("导航滚动时「应用」按钮不动（只有 #nav 自己滚）", true, r.applyPinned);
      ck("「应用」按钮在视口内、位于账号区上方", true, r.applyInView && r.applyAboveFoot);
    }
    await page.close();
  }

  // ---- 1.5 设置页：左栏段导航 + 内容区必须一套几何 ----
  // 分组条曾经是「左右 padding 为 0 的实色带」，玻璃层一开就成了一条通栏白带，
  // 里面再嵌一个灰底胶囊，看着像另一个系统的顶栏。v2.7.3 起改成左侧段导航：
  // 左栏 180 + 24 间距 + 内容区，卡片只在内容区里排，左右缘一律对齐。
  //
  // 别再拿「稿 789」当依据（v3.5.7 起）：design/v2/panel.html 是 build-preview.mjs
  // 从 demo.html 派生出来的合成稿，行号随重建漂移，而且 demo.html 又是从
  // index.html 生成的——用它的行号当设计依据，等于拿实现给实现作证。曾经这样
  // 把「左栏是裸文字列」锁成约束，四套皮肤里三套就一直是错的。几何的稳定依据是
  // 本文件这些读数与 design/DEVIATIONS.md 里登记的口径，不是合成稿的行号。
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(URL);
    await page.waitForTimeout(800);
    await page.evaluate(() => window.goto("settings"));
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const box = e => {
        if (!e) return null;
        const b = e.getBoundingClientRect(), c = getComputedStyle(e);
        return {
          left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top),
          w: Math.round(b.width), radius: parseFloat(c.borderTopLeftRadius),
          padL: parseFloat(c.paddingLeft), border: parseFloat(c.borderTopWidth) || 0,
          shadow: c.boxShadow, bg: c.backgroundColor,
        };
      };
      const body = document.getElementById("set_body");
      return {
        wrap: box(document.querySelector("#v-settings .set-wrap")),
        rail: box(document.getElementById("set_sect_seg")),
        body: box(body),
        card: box(document.getElementById("set_card_pwd")),
        // 内容区里所有可见卡片的左右缘必须收敛成一组
        cardEdges: [...new Set([...body.querySelectorAll(".card")]
          .filter(c => !c.hidden && c.getBoundingClientRect().width > 0)
          .map(c => { const b = c.getBoundingClientRect(); return Math.round(b.left) + "-" + Math.round(b.right); }))],
        railPad: getComputedStyle(document.getElementById("set_sect_seg")).paddingLeft,
        // 左栏卡头（v3.5.8）：容器有面有圆角还不够——右列每张卡都有卡头，左栏没有，
        // 它就读成一个「贴在内容旁边的盒子」而不是一个分区。卡头走 ::before，不进可访问树。
        // 伪元素没有 rect，只能读声明值：内容、左内距（必须与项文字同一网格）。
        railHd: (() => {
          const t = getComputedStyle(document.getElementById("set_sect_seg"), "::before");
          if (t.display === "none" || t.content === "none" || t.content === "normal") return null;
          return { content: t.content.replace(/"/g, ""), padL: parseFloat(t.paddingLeft) || 0 };
        })(),
        nvPad: parseFloat(getComputedStyle(document.querySelector("#set_sect_seg .nv")).paddingLeft) || 0,
        bodyGap: parseFloat(getComputedStyle(body).gap) || 0,
        /* 对齐判据的对象是「卡头对表格外沿」，不是「卡头对首格文字」（v3.6.7 改）。
           v3.6.6 及以前首列内距是 0，两条量法读数一样，才拿首格文字当口径；
           现在首列有了自己的内距（--cell-pl），首格文字必然比表外沿右 12——
           那是格子里的留白，不是错轴。表格卡的内容起排线就是表格自己这条边。 */
        tableAxis: (() => {
          const card = document.querySelector("#v-settings .card:has(.adm-tbl)");
          if (!card) return null;
          const th = card.querySelector("thead th"), hd = card.querySelector("h3");
          if (!th || !hd) return null;
          const tl = n => { const r = document.createRange(); r.selectNodeContents(n); return +r.getBoundingClientRect().x.toFixed(1); };
          const tw = card.querySelector(".tbl-wrap");
          if (!tw) return null;
          return { head: tl(hd), th: tl(th), thPad: parseFloat(getComputedStyle(th).paddingLeft) || 0,
            tblL: +tw.getBoundingClientRect().left.toFixed(1) };
        })(),
      };
    });
    console.log("\n-- 设置页 1440x900 --");
    ck("左栏宽 180", 180, r.rail.w);
    /* 原断言写死 24（v3.5.7）。列间距和卡间距是两个「分区距」，写死一个值就会出现
       「左栏与右列 24、右列卡与卡 20」这种同层级两个数——所以判等，不判数：
       左栏到内容区的距离必须等于内容区自己卡与卡的间距。 */
    ck(`左栏与内容区间距 = 卡间距（${r.bodyGap}）`, r.bodyGap, r.body.left - r.rail.right);
    ck("左栏与内容区同顶", true, Math.abs(r.rail.top - r.body.top) <= 1);
    ck("内容区吃满剩余宽度（左栏+间距+内容=整块）", true,
      r.rail.w + (r.body.left - r.rail.right) + r.body.w === r.wrap.w);
    ck("首张卡与内容区同左缘同宽", true,
      r.card.left === r.body.left && r.card.right === r.body.right);
    // 一行三列那种内部栅格卡不算：它们本来就该窄。这里只钉「整宽卡」。
    ck(`内容区整宽卡左右缘一致（${r.cardEdges.join(",")}）`, 1,
      r.cardEdges.filter(e => e === r.body.left + "-" + r.body.right).length);
    /* v3.5.7 反转（原断言是「左栏不是胶囊壳」）：左栏从来不是一列裸文字——四个字直接
       铺在页面底上，读起来就是「页面上另开了一张表」，与卡 + 线的语言接不上。判三件
       必须件：面（≥1px 描边，或非全透明底色——M3 只给色调面、不描边）、圆角、内距。
       投影仍然不许有：层级靠面与线表达，不靠阴影（与浮层族的边界口径一致）。 */
    const railFace = r.rail.border >= 1 ||
      !/^rgba\(0,\s*0,\s*0,\s*0\)$/.test(String(r.rail.bg || ""));
    ck("左栏是容器（有面、有圆角、有内距）", true,
      railFace && r.rail.radius > 0 && r.rail.padL > 0);
    ck("左栏容器不投影", true, r.rail.shadow === "none" || r.rail.shadow === "");
    /* v3.5.8：容器三件只是下限。用户对「有容器了还是格格不入」给的判据是「和其它页一致」
       ——其它页每张卡都有卡头，左栏也得有；而卡头的左内距必须与项文字同值，否则卡头
       与四项不落在同一条竖线上，看起来像两套东西。 */
    ck("左栏有卡头（与卡同一层级语言）", true, !!(r.railHd && r.railHd.content));
    ck("左栏卡头与项文字同左缘（同一网格）", r.nvPad, r.railHd ? r.railHd.padL : -1);
    /* 内距不判「>0」，判「= 卡内距」：左栏与右卡同列，两者内距不同就会一边字靠边。 */
    /* 卡内距实测 22.88（22 经一层缩放取整），左栏 22 —— 差 0.88 是像素取整，不是两条网格线。
       判等给 1px 容差；差 1px 以上才算「一边字靠边」。 */
    ck("左栏内距 = 卡内距（±1 像素取整）", true, Math.abs(r.card.padL - r.rail.padL) <= 1);
    /* 表首列与卡头同轴（v3.5.8）：表在卡里，卡头是第一行文字，表首列是第二行——
       两者错开就是「表和卡头各缩各的」。±1 容忍像素取整。 */
    ck("设置页卡头与表格外沿同轴（±1）", true,
      !!(r.tableAxis && Math.abs(r.tableAxis.head - r.tableAxis.tblL) <= 1));
    ck("设置页表首列有自己的内距（≥8）", true, !!(r.tableAxis && r.tableAxis.thPad >= 8));
    await page.close();
  }

  // ---- 2. 手机竖屏：无横向溢出，且能滚到内容底部 ----
  for (const [w, h] of [[390, 844], [360, 640], [320, 568]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
    await page.goto(URL);
    await page.waitForTimeout(800);
    const views = await page.evaluate(() => [...document.querySelectorAll(".nav-item")].map(b => b.dataset.v));
    let worst = 0, worstView = ""; const bottomBad = [];
    for (const v of views) {
      await page.evaluate(v => document.querySelector(`.nav-item[data-v="${v}"]`)?.click(), v);
      await page.waitForTimeout(260);
      const o = await page.evaluate(() => {
        const main = document.querySelector(".main");
        const over = Math.max(document.documentElement.scrollWidth - innerWidth, main.scrollWidth - main.clientWidth);
        // 滚到底：最后一张卡片底边必须在视口内（否则就是「显示不全」）。
        // 窄屏是文档滚动、桌面是 .main 内部滚动，两个都滚——只滚其中一个，
        // 另一种模型下等于没滚，测出来的「看不全」是假红。
        window.scrollTo(0, document.documentElement.scrollHeight);
        main.scrollTop = main.scrollHeight;
        const cards = [...document.querySelector(".view.active").querySelectorAll(".card")];
        const last = cards[cards.length - 1];
        const bottomOver = last ? Math.round(last.getBoundingClientRect().bottom - innerHeight) : 0;
        return { over, bottomOver, n: cards.length };
      });
      if (o.over > worst) { worst = o.over; worstView = v; }
      if (o.bottomOver > 1) { bottomBad.push(`${v}:${o.bottomOver}px`); }
    }
    console.log(`\n-- ${w}x${h} --`);
    ck(`全部页面无横向溢出（最差 ${worst}px @${worstView || "-"}）`, true, worst <= 1);

    ck(`每页滚到底都能看全最后一张卡片${bottomBad.length ? "（" + bottomBad.join(",") + "）" : ""}`, true, bottomBad.length === 0);

    // 顶栏内容不许被裁：每个子元素右边界都在视口内
    const topOver = await page.evaluate(() =>
      Math.max(...[...document.querySelectorAll(".topbar > *")].map(e => e.getBoundingClientRect().right - innerWidth)));
    ck("顶栏无元素超出右边界", true, Math.round(topOver) <= 1);
    await page.close();
  }

  // ---- 2.5 组件更新表：长版本串不许把「操作」列顶出卡片 ----
  // mihomo `-v` 的第一行有 60 多个字符，而 td 默认 nowrap：版本号会把整张表撑宽，
  // 「操作」列被推到卡片右侧外面，看起来就像按钮被版本号遮住了。这里注入真实长度的
  // 版本串再量按钮右缘——只断言「元素存在」抓不到这类溢出。
  const LONG_VER = {
    singbox: "sing-box version 1.12.0-alpha.5 (go1.24.2 linux/amd64 CGO disabled)",
    mihomo: "Mihomo Meta v1.19.1 linux amd64 with go1.24.1 Sat Jun 21 2025",
  };
  for (const w of [1440, 1280, 1080, 390, 320]) {
    const page = await browser.newPage({ viewport: { width: w, height: 900 }, isMobile: w < 500, hasTouch: w < 500 });
    await page.goto(URL);
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      // 组件更新表已移到「更新与证书」页，不再是设置里的运维分组。
      document.querySelector('.nav-item[data-v="ops"]').click();
    });
    await page.waitForTimeout(400);
    const m = await page.evaluate((LONG) => {
      const rows = document.querySelectorAll("#updtbody tr");
      // 版本列是第 3 格（组件 / 路径 / 当前版本 / 可更新 / 状态 / 操作）
      if (rows[1]) rows[1].children[2].textContent = LONG.singbox;
      if (rows[2]) rows[2].children[2].textContent = LONG.mihomo;
      const card = document.getElementById("set_card_update");
      const wrap = card.querySelector(".tbl-wrap");
      const btns = [...card.querySelectorAll("#updtbody .btn")];
      const over = Math.max(...btns.map(b => b.getBoundingClientRect().right)) - card.getBoundingClientRect().right;
      return { over: Math.round(over), hscroll: wrap.scrollWidth - wrap.clientWidth, n: btns.length };
    }, LONG_VER);
    ck(`${w}px：长版本串下操作按钮仍在卡片内（${m.n} 个）`, true, m.over <= 1);
    ck(`${w}px：组件更新表不需要横向滑动`, true, m.hscroll <= 1);
    await page.close();
  }

  // ---- 2.5.2 证书表：窄屏转卡片 + 失败行不给天数 ----
  // 两处现场都是「读数错了但界面看起来正常」：
  //  ①「更新与证书 → 证书」是 fixed 布局的 6 列表，五列定宽合计 572px；
  //    390 上比卡内宽还多 → 首列被压成 0 宽，th 是 nowrap 又不裁字，
  //    「域名」直接压在「签发」上。元素盒子不重叠，只有文字会——所以量文字盒。
  //  ②签发失败的行没有到期时间，零值日期 0001-01-01 能解析成功，
  //    照着算就是「已过期 739977 天」。
  for (const w of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width: w, height: w < 500 ? 844 : 900 }, isMobile: w < 500, hasTouch: w < 500 });
    await page.goto(URL);
    await page.waitForTimeout(800);
    const r = await page.evaluate(async () => {
      window.goto("ops");
      await new Promise(r => setTimeout(r, 320));
      const tab = document.querySelector('#v-ops [data-vsec-go="cert"]');
      if (tab) tab.click();
      await new Promise(r => setTimeout(r, 420));
      const card = document.getElementById("cert_list_card");
      const head = card.querySelector(".cert-tbl thead");
      const headShown = !!head && getComputedStyle(head).display !== "none" && head.getBoundingClientRect().height > 0.5;
      const wrap = card.querySelector(".tbl-wrap");
      return {
        headShown,
        /* 表头文字装不进自己的格子 = 溢出量。用 scrollWidth 而不是重叠：
           文字溢出到下一列是「装不下」的直接读数，而两个文字盒是否相交
           还取决于列间距，容不下时不必然相交（1440 实测 0 处相交但确实溢出过）。 */
        headOverflow: [...card.querySelectorAll(".cert-tbl thead th")]
          .filter(el => el.scrollWidth > el.clientWidth + 1).length,
        dataTh: card.querySelectorAll(".cert-tbl tbody tr:first-child td[data-th]").length,
        hscroll: wrap.scrollWidth - wrap.clientWidth,
      };
    });
    if (w === 1440) {
      ck("1440 证书表仍用表头，表头文字装得进格子（0 处溢出）", true, r.headShown && r.headOverflow === 0);
      ck("1440 证书表每格都挂着字段名", 6, r.dataTh);
    } else {
      ck("390 证书表转卡片（表头不再显示）", false, r.headShown);
      ck("390 证书卡不需要横向滑动", true, r.hscroll <= 1);
      /* 卡片化后字段名只能靠 data-th 补：漏一个就是一行没有名字的数字。
         这条同时守住「渲染有没有真的走卡片那条路」——td 还在表格里时不会有它。 */
      ck("390 证书卡每格都挂着字段名（6 个）", 6, r.dataTh);
    }
    await page.close();
  }
  // 读数口径：失败行 / 零值日期都不许变成天数。
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(URL);
    await page.waitForTimeout(700);
    const rs = await page.evaluate(() => ({
      fail: ovCertSummary([{ domain: "panel.invalid", error: "签发失败", not_after: "" }]),
      zero: ovCertSummary([{ domain: "panel.invalid", not_after: "0001-01-01T00:00:00Z" }]),
      none: ovCertSummary([]),
      live: ovCertSummary([{ not_after: new Date(Date.now() + 30 * 86400000).toISOString() }]),
      daysZero: certDaysLeft("0001-01-01T00:00:00Z"),
      daysEmpty: certDaysLeft(""),
    }));
    ck("失败行（空到期时间）不出现天数", "到期时间未知", rs.fail);
    ck("零值日期 0001-01-01 不出现天数", "到期时间未知", rs.zero);
    ck("零值日期的剩余天数算成「没有」", "null", String(rs.daysZero));
    ck("空到期时间的剩余天数算成「没有」", "null", String(rs.daysEmpty));
    ck("没有证书时说「没有证书」", "没有证书", rs.none);
    ck("正常行仍给剩余天数", true, /最近一张剩余 \d+ 天/.test(rs.live));
    await page.close();
  }

  // ---- 2.5.1 组件更新表的列宽与对齐 ----
  // 三代坑都在这张表上：长版本串把「操作」顶出卡片 → 修好后「组件」列反过来
  // 吃掉全部剩余空间（573px，里面只有「singbox」四个字）→ 「操作」列的下拉比
  // 按钮高 2px，按钮不在一条基线上。这几条断言量的都是「看不见的布局」：
  // 只断言「元素存在」抓不到比例失调。
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(URL);
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      // 组件更新表已移到「更新与证书」页，不再是设置里的运维分组。
      document.querySelector('.nav-item[data-v="ops"]').click();
    });
    await page.waitForTimeout(1400);
    const r = await page.evaluate(() => {
      const tbl = document.querySelector(".upd-tbl");
      const ths = [...tbl.querySelectorAll("thead th")];
      const w = ths.map(t => Math.round(t.getBoundingClientRect().width));
      // 「可更新」列的徽标起点要每行一致
      const badges = [...tbl.querySelectorAll("tbody tr")].map(tr => {
        const cell = tr.children[3];
        if (!cell) return null;
        const b = cell.querySelector(".badge");
        return b ? Math.round(b.getBoundingClientRect().left) : null;
      }).filter(v => v !== null);
      // 操作列：同一行里的按钮必须同一基线、同一高度
      const rows = [...tbl.querySelectorAll("tbody tr")].map(tr => {
        const acts = [...tr.querySelectorAll(".upd-acts > *")];
        if (acts.length < 2) return null;
        const ys = acts.map(a => Math.round(a.getBoundingClientRect().y));
        const hs = acts.map(a => Math.round(a.getBoundingClientRect().height));
        return { sameY: new Set(ys).size === 1, sameH: new Set(hs).size === 1, n: acts.length };
      }).filter(Boolean);
      return {
        cols: w,
        badgeLeft: badges,
        badgeAligned: new Set(badges).size === 1,
        rows,
        allSameY: rows.every(x => x.sameY),
        allSameH: rows.every(x => x.sameH),
      };
    });
    ck("组件更新表是六列（组件/路径/当前版本/可更新/状态/操作）", 6, r.cols.length);
    ck("组件列收窄到 220px 以内（原来会吃掉全部剩余空间）", true, r.cols[0] <= 220);
    ck("「可更新」列有独立宽度", true, r.cols[3] >= 90);
    ck("更新徽标每行起点一致", true, r.badgeAligned);
    ck("操作列按钮同一基线", true, r.allSameY);
    ck("操作列按钮同高（下拉不再比按钮高 2px）", true, r.allSameH);
    await page.close();
  }

  // ---- 2.6 表头形状：上面圆、下面直角 ----
  // 表头曾经四角全圆而下方的数据行是直角，接缝处多出两块缺口，整张表像两种形状
  // 拼起来的。CSS 里写成 shorthand 很难看出圆的是哪两个角，这里直接量 computed。
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(URL);
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      // 组件更新表已移到「更新与证书」页，不再是设置里的运维分组。
      document.querySelector('.nav-item[data-v="ops"]').click();
    });
    await page.waitForTimeout(600);
    const r = await page.evaluate(() => {
      const th = document.querySelector(".upd-tbl thead th");
      if (!th) return null;
      const cs = getComputedStyle(th);
      return { top: cs.borderTopLeftRadius, bottom: cs.borderBottomLeftRadius };
    });
    ck("表头上角是圆的", true, !!r && r.top !== "0px");
    ck("表头下角是直角（与数据行齐平）", "0px", r ? r.bottom : "null");
    await page.close();
  }

  // ---- 2b. 导航轨结构：M3 目的地 7 个 + 底部工具带，短名不裁不折；顶栏无 cmd-quick 死节点 ----
  for (const skin of ["base", "hig", "m3", "ant"]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(s => localStorage.setItem("triune_skin", s), skin);
    await page.goto(URL);
    await page.waitForTimeout(900);
    const r = await page.evaluate(() => {
      const items = [...document.querySelectorAll("#nav .nav-item")];
      // 短名只看分组列表项：底部的偏好钮本身只有短标（一排三钮装不下「偏好与安全」），
      // 它归单独一条断言管，混进来会把「非 m3 皮肤导航不显示短名」这条判据带红。
      const allShort = [...document.querySelectorAll(".side .nav-item .nv-s")];
      const shown = allShort.filter(e => getComputedStyle(e).display !== "none");
      const isBand = e => e.dataset.v === "apply" || e.dataset.v === "backups";
      const dests = items.filter(e => !isBand(e));
      const band = items.filter(isBand);
      const lblOf = e => e.querySelector(".nv-s") || e.querySelector(".nv-l");
      const clipped = items.concat([...document.querySelectorAll('.side-foot .foot-btn[data-v="settings"]')])
        .filter(e => { const l = lblOf(e); return l && l.scrollWidth > l.clientWidth + 1; })
        .map(e => e.dataset.v || e.className);
      // 60 是普通项高、72 是工具带项高；超过说明标签把项撑高了（折行）
      const wrap = items.filter(e => e.getBoundingClientRect().height > 73).map(e => e.dataset.v);
      const t = document.getElementById("pageTitle");
      const tcs = t ? getComputedStyle(t) : null;
      const barH = Math.round(document.querySelector(".cmdbar").getBoundingClientRect().height);
      return {
        title: tcs ? `${tcs.fontSize}/${tcs.fontWeight}` : "none",
        barH,
        quick: document.querySelectorAll(".cmd-quick").length,
        dests: dests.map(e => e.dataset.v).join(","),
        bandOrder: items.slice().sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
          .map(e => e.dataset.v).join(","),
        shortShown: shown.length,
        bandAboveLastDest: band.length ? Math.min(...band.map(e => e.getBoundingClientRect().top))
          >= Math.max(...dests.map(e => e.getBoundingClientRect().bottom)) : false,
        clipped: clipped.join(","),
        /* 底栏是「一组图标动作」：三枚必须同形（同盒、同图标、都不带字），各自有可访问名。
           v3.4.6 及以前这条断言查的是「偏好格短名在位」——那是因为六字标签会撑到 123px
           溢进主区；但只给偏好留字、另两枚光图标，同一列就变成三种形态（见 R8）。
           轨宽 80 放不下一排三枚热区，所以竖排保留、形态统一成圆钮图标，
           名称挪到 title / aria-label。口径换在这里，不是把红改绿。 */
        footFamily: (() => {
          const bs = [...document.querySelectorAll(".side-foot button")].filter(b => b.getClientRects().length && !b.closest(".tpop"));
          if (bs.length !== 3) return "count=" + bs.length;
          const m = bs.map(b => {
            const q = b.getBoundingClientRect(), sv = b.querySelector("svg"), sq = sv && sv.getBoundingClientRect();
            const txt = [...b.querySelectorAll("span")].some(sp => getComputedStyle(sp).display !== "none" && sp.getBoundingClientRect().width > 0);
            return [Math.round(q.width), Math.round(q.height), sq ? Math.round(sq.width) : 0, txt ? 1 : 0,
              b.getAttribute("aria-label") || b.getAttribute("title") ? 1 : 0].join("x");
          });
          return new Set(m).size === 1 && m[0].split("x")[3] === "0" && m[0].split("x")[4] === "1" ? "on" : m.join(" | ");
        })(),
        wrap: wrap.join(","),
      };
    });
    ck(`${skin} 顶栏没有 cmd-quick 残留`, 0, r.quick);
    if (skin === "m3") {
      ck("m3 轨道目的地 7 个", "overview,inbounds,traffic,outbounds,gen,hostopt,ops", r.dests);
      ck("m3 工具带落在目的地之后", true, r.bandAboveLastDest);
      ck("m3 视觉顺序=目的地 7 + 修订/备份", "overview,inbounds,traffic,outbounds,gen,hostopt,ops,apply,backups", r.bandOrder);
      ck("m3 显示两字短名", 9, r.shortShown);
      ck("m3 短名不裁字", "", r.clipped);
      ck("m3 底部三枚图标动作同形且有可访问名", "on", r.footFamily);
      ck("m3 项高不折行", "", r.wrap);
      // 这一条以前漏了：22/400 那条规则被后面同特异性的组选择器压回 14，
      // 只改不量就以为改完了（v3.2.3 宣称的 22/400 实际没生效）。
      ck("m3 顶栏标题 22/400", "22px/400", r.title);
      ck("m3 app bar 64 高", 64, r.barH);
    } else {
      ck(`${skin} 仍显示全名`, 0, r.shortShown);
      ck(`${skin} 全名不裁字`, "", r.clipped);
    }
    await page.close();
  }

  // ---- 2c. 手机端：登录卡垂直居中、问号钮不撑成整行、底栏五个图标互不同形 ----
  // 三条都是 v3.2.6 前在 390 宽上肉眼可见的错：
  //   ① M3 登录卡写死 flex-start + padding-top:40，矮卡片贴在状态栏下、下面空掉半屏；
  //   ② M3 的 #forgot_hint 套了「说明文字」的块底，把一枚问号图标拉成整行浅色长条；
  //   ③ 底栏「更多」和「概览」都是四格，61px 高度里分不出两个入口。
  for (const skin of ["base", "hig", "m3", "ant"]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.addInitScript(s => localStorage.setItem("triune_skin", s), skin);
    await page.goto(URL);
    await page.waitForTimeout(900);
    const r = await page.evaluate(() => {
      // demo 默认直接进应用态（#login 带着 .hide），这里强行倒回登录态量卡片；
      // 只改 data-boot 不够，.hide 和 !important 都还在，元素仍是 0×0。
      document.documentElement.dataset.boot = "login";
      const lg = document.getElementById("login");
      const app = document.getElementById("app");
      lg.classList.remove("hide");
      lg.style.setProperty("display", "flex", "important");
      app.style.setProperty("display", "none", "important");
      const card = document.querySelector(".login-card");
      const fh = document.getElementById("forgot_hint");
      // demo 里没有 reset-password 命令可演示，问号钮带 .hide；量样式前先放出来
      fh.classList.remove("hide");
      const qh = document.querySelector("#forgot_hint .qh");
      const c = card.getBoundingClientRect(), f = fh.getBoundingClientRect(), q = qh.getBoundingClientRect();
      // 回应用态量底栏
      document.documentElement.dataset.boot = "app";
      lg.classList.add("hide");
      lg.style.removeProperty("display");
      app.style.removeProperty("display");
      const items = [...document.querySelectorAll("#navMobile .mnav-item")];
      const sig = el => el.querySelector("svg").innerHTML.replace(/\s+/g, " ").trim();
      const sigs = items.map(sig);
      return {
        padTop: Math.round(c.top),
        padBottom: Math.round(innerHeight - c.bottom),
        fhH: Math.round(f.height),
        fhW: Math.round(f.width),
        fhBg: getComputedStyle(fh).backgroundColor,
        qh: Math.round(q.width),
        navN: items.length,
        navUniq: new Set(sigs).size,
        navLabels: items.map(e => e.textContent.trim()).join(","),
        hOver: document.scrollingElement.scrollWidth > innerWidth + 1,
      };
    });
    ck(`${skin} 登录卡上下留白相等（居中）`, true, Math.abs(r.padTop - r.padBottom) <= 2);
    ck(`${skin} 手机端无横向溢出`, false, r.hOver);
    if (skin === "m3") {
      // 判据是「容器自己不许带底色」：容器宽度本来就是卡片内宽（flex 居中），
      // 之前出问题的是它套了 6% 蓝底的说明文字样式，把 40px 圆钮裹成整条色块。
      ck("m3 问号钮容器不带底色（不是整行长条）", "rgba(0, 0, 0, 0)", r.fhBg);
      ck("m3 问号钮高不过 56", true, r.fhH <= 56);
      ck("m3 问号钮直径 40", 40, r.qh);
    }
    ck(`${skin} 底栏五个入口齐全`, "概览,入站,应用,设置,更多", r.navLabels);
    ck(`${skin} 底栏五个图标互不同形`, r.navN, r.navUniq);
    await page.close();
  }

  // ---- 2d. 手机端概览双卡：内容不许跑到卡外 ----
  // 判据对象是「卡片自己」，不是「页面能不能滚到」。v3.2.6 之前只量了后者：页面可滚、
  // 滚到底底栏不压最后一张卡，全绿；但竖排后卡片被三处 flex 钉在 min-height:220 上
  // （父级 .ov-pair 的 flex:1 1 0、子卡 flex:1 1 0 的 basis:0、空态 pair-empty 的
  // flex:1 1 0），6 行 KV 与页脚画在 220 高的卡外面，末端被底栏切成半行。
  for (const [w, h] of [[390, 844], [360, 780], [320, 700]]) {
    for (const skin of ["base", "hig", "m3", "ant"]) {
      const page = await browser.newPage({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
      await page.addInitScript(s => localStorage.setItem("triune_skin", s), skin);
      await page.goto(URL);
      await page.waitForTimeout(900);
      const r = await page.evaluate(async () => {
        const pair = document.querySelector("#v-overview .ov-pair");
        const cards = [...document.querySelectorAll("#v-overview .ov-card")];
        // 溢出量取两种口径的最大值：滚动高度差 + 末个子元素是否越过卡片底边
        const spillOf = () => cards.map(c => {
          const box = c.getBoundingClientRect();
          const kids = [...c.querySelectorAll("*")].map(k => k.getBoundingClientRect().bottom);
          const kidMax = kids.length ? Math.max(...kids) : box.bottom;
          return Math.max(c.scrollHeight - c.clientHeight, Math.round(kidMax - box.bottom));
        });
        // 两种现场都要量：demo 自带数据时 pair 不是 pair-empty，卡按内容撑开本来就对；
        // 三内核没装二进制时走 pair-empty，`.ov-pair.pair-empty>.ov-card{flex:1 1 0}`
        // 是 0,3,0，比媒体块里 0,2,0 的子卡规则高一级，卡被钉回 min-height:220——
        // 只在空态出现，只量数据现场就是假绿（v3.2.6 全绿但实机 220/311）。
        const owned = Math.max(...spillOf());
        const hadEmpty = pair.classList.contains("pair-empty");
        pair.classList.add("pair-empty");
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const empty = Math.max(...spillOf());
        const emptyH = Math.round(cards[cards.length - 1].getBoundingClientRect().height);
        if (!hadEmpty) pair.classList.remove("pair-empty");
        window.scrollTo(0, 99999);
        await new Promise(r => setTimeout(r, 250));
        const nav = document.querySelector("#navMobile") || document.querySelector(".side");
        const navTop = nav.getBoundingClientRect().top;
        const last = cards[cards.length - 1].getBoundingClientRect();
        return { n: cards.length, spill: Math.max(owned, empty), emptySpill: empty, emptyH, underNav: Math.round(last.bottom - navTop) };
      });
      ck(`${w} ${skin} 概览卡数 2`, 2, r.n);
      ck(`${w} ${skin} 概览卡内容不外溢·数据现场（≤2px）`, true, r.spill <= 2);
      ck(`${w} ${skin} 概览卡内容不外溢·空态现场（≤2px）`, true, r.emptySpill <= 2);
      if (w === 390) ck(`${skin} 390 滚到底末卡不被底栏压`, true, r.underNav <= 0);
      await page.close();
    }
  }

  // ---- 2e. 元素族判据 L1–L10：表单标签、状态徽标、数字角标、说明徽标 ----
  // 这一组不量几何阈值，量的是「这个对象有没有被任何判据点名」。归属表
  // （coverage.js）把设置页 14 项、概览 2 项判成未归属，原因就是这些族没有判据：
  // 对象错了没人报（v3.3.0 的状态列只读胶囊、v3.5.9 的角色徽标用警告色，六族全绿）。
  // 判据口径：
  //   L1 关联有效：label[for] 指向真实存在的表单控件
  //   L2 名称不承载说明：设置页标签文字 ≤16 字（说明走 .qh 或 placeholder）
  //   L3 标签与控件同轴：左缘 ±1
  //   L4 语义色唯一映射：同一文案只能对应一种语义色，且实际类与表一致
  //   L5 不靠底色单独表意：徽标必须有文字，文字与底色对比 ≥3:1
  //   L6 身份不用语义色：角色徽标只允许中性面
  //   L7 数字必有指路：纯数字徽标所在列的表头不能为空
  //   L8 相邻数字有分隔：同一格内两枚徽标之间 ≥4px 或夹着可见文字
  //   L9 说明徽标同行：? 与其说明对象垂直中心差 ≤4
  //   L10 说明可出：悬停与键盘聚焦都能让气泡出现，且气泡不盖住被说明控件
  const BADGE_MAP = {
    超级管理员: "b-idle", 管理员: "b-idle", 只读: "b-idle",
    已开启: "b-idle", 未开启: "b-warn", 正常: "b-idle", 已禁用: "b-idle",
    本机: "b-ok", 演示: "b-idle",
  };
  const gather = ([viewKey, map]) => {
    const root = document.getElementById("v-" + viewKey);
    const vis = (el) => {
      if (!el) return false;
      const s = getComputedStyle(el);
      if (s.display === "none" || s.visibility === "hidden" || +s.opacity === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0.5 && r.height > 0.5;
    };
    const txt = (el) => (el.textContent || "").replace(/\s+/g, " ").trim();
    const flat = (el) => txt(el).replace(/\s+/g, "");
    const isNum = (el) => /^\d+$/.test(txt(el));
    const lum = (c) => {
      const p = (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number).map((v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * (p[0] || 0) + 0.7152 * (p[1] || 0) + 0.0722 * (p[2] || 0);
    };
    const ratio = (fg, bg) => {
      const a = lum(fg), b = lum(bg);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const out = {};

    const labs = [...root.querySelectorAll("label[for]")].filter(vis);
    out.labN = labs.length;
    out.badLink = labs
      .filter((l) => {
        const t = document.getElementById(l.getAttribute("for"));
        return !t || !/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName);
      })
      .map((l) => l.getAttribute("for"));
    out.badLong = [...root.querySelectorAll("label")]
      .filter(vis)
      .filter((l) => !l.querySelector("input,select,textarea"))
      .map(flat)
      .filter((t) => t.length > 16);
    out.badAxis = [];
    // 量文字左缘，不量元素框：label 加 padding 时元素框不动，框口径永远量不出错轴。
    const textLeft = (el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      const b = r.getBoundingClientRect();
      return b.width || b.height ? b.left : el.getBoundingClientRect().left;
    };
    labs.forEach((l) => {
      const c = document.getElementById(l.getAttribute("for"));
      if (!c || !vis(c)) return;
      const d = Math.abs(textLeft(l) - c.getBoundingClientRect().left);
      if (d > 1.01) out.badAxis.push(l.getAttribute("for") + ":" + d.toFixed(1));
    });

    const badges = [...root.querySelectorAll(".badge")].filter(vis);
    out.badgeN = badges.length;
    out.badSem = []; out.badNoText = []; out.badContrast = []; out.badRole = []; out.badTh = []; out.badGap = [];
    badges.forEach((el) => {
      const t = flat(el);
      const cls = (el.className || "").split(/\s+/).filter((c) => c && c !== "badge").join(" ");
      if (!isNum(el)) {
        const want = map[t];
        if (want === undefined) out.badSem.push(t + "→未登记");
        else if (cls !== want) out.badSem.push(t + "→" + cls + "（应 " + want + "）");
      }
      if (!t) out.badNoText.push(el.id || el.className);
      const st = getComputedStyle(el);
      const bg = st.backgroundColor;
      if (t && bg && bg !== "rgba(0, 0, 0, 0)") {
        const rr = ratio(st.color, bg);
        if (rr < 3) out.badContrast.push(t + ":" + rr.toFixed(2));
      }
    });
    [...root.querySelectorAll('#me_role_badge, [data-kv="角色"] .badge')].filter(vis).forEach((el) => {
      if (!/(^|\s)b-idle(\s|$)/.test(el.className)) out.badRole.push(flat(el) + ":" + el.className);
    });
    badges.filter(isNum).forEach((el) => {
      const cell = el.closest("td, th");
      if (cell) {
        const tb = cell.closest("table");
        const idx = [...cell.parentElement.children].indexOf(cell);
        const headRow = tb && tb.querySelector("thead tr");
        const th = headRow ? headRow.children[idx] : null;
        if (!th || !txt(th)) out.badTh.push(flat(el) + " @col" + idx);
      }
      const prev = el.previousElementSibling;
      if (prev && prev.classList && prev.classList.contains("badge")) {
        const gap = el.getBoundingClientRect().left - prev.getBoundingClientRect().right;
        if (gap < 4) out.badGap.push(flat(prev) + "/" + flat(el) + ":" + gap.toFixed(1));
      }
    });

    const qhs = [...root.querySelectorAll("button.qh")].filter(vis);
    out.qhN = qhs.length;
    out.badQhRow = [];
    qhs.forEach((el) => {
      const host = el.closest("h3") || el.parentElement;
      if (!host) return;
      const hr = host.getBoundingClientRect(), er = el.getBoundingClientRect();
      const dy = Math.abs(hr.top + hr.height / 2 - (er.top + er.height / 2));
      if (dy > 4) out.badQhRow.push((el.getAttribute("data-qh") || "").slice(0, 8) + ":dy" + dy.toFixed(1));
    });
    return out;
  };

  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(URL);
    await page.waitForTimeout(900);
    await page.evaluate(() => window.goto("settings"));
    await page.waitForSelector("#v-settings .nv", { state: "attached", timeout: 5000 });
    await page.waitForTimeout(300);
    const r = await page.evaluate(gather, ["settings", BADGE_MAP]);
    ck("L1 设置页 label[for] 全部指向真实表单控件", 0, r.badLink.length);
    ck("L2 设置页标签不承载说明（≤16 字）", 0, r.badLong.length);
    if (r.badLong.length) console.log("     超长标签：" + r.badLong.join(" | "));
    ck("L3 标签与其控件左缘同轴（±1px）", 0, r.badAxis.length);
    if (r.badAxis.length) console.log("     错轴：" + r.badAxis.join(" | "));
    ck("L4 状态徽标语义色映射唯一且与表一致", 0, r.badSem.length);
    if (r.badSem.length) console.log("     语义不符：" + r.badSem.join(" | "));
    ck("L5a 徽标都有文字（不靠底色单独表意）", 0, r.badNoText.length);
    ck("L5b 徽标文字与底色对比 ≥3:1", 0, r.badContrast.length);
    if (r.badContrast.length) console.log("     对比不足：" + r.badContrast.join(" | "));
    ck("L6 角色徽标只用中性面（身份不是健康度）", 0, r.badRole.length);
    if (r.badRole.length) console.log("     角色用语义色：" + r.badRole.join(" | "));
    ck("L7 数字角标所在列有表头指路", 0, r.badTh.length);
    if (r.badTh.length) console.log("     无指路：" + r.badTh.join(" | "));
    ck("L8 相邻数字角标之间有分隔（≥4px）", 0, r.badGap.length);
    if (r.badGap.length) console.log("     贴太近：" + r.badGap.join(" | "));
    ck("L9 说明徽标与说明对象同行（中心差 ≤4px）", 0, r.badQhRow.length);
    if (r.badQhRow.length) console.log("     不同行：" + r.badQhRow.join(" | "));

    // L10 说明能出：悬停一次、键盘聚焦一次，气泡都得出现且不压住被说明控件
    const qhSel = "#v-settings button.qh";
    const firstQh = await page.evaluate((sel) => {
      const els = [...document.querySelectorAll(sel)].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0.5 && r.height > 0.5;
      });
      if (!els.length) return null;
      els[0].setAttribute("data-probe-qh", "1");
      return els[0].getAttribute("data-qh").slice(0, 6);
    }, qhSel);
    let hoverOk = "no-qh", focusOk = "no-qh", coverOk = "no-qh";
    if (firstQh) {
      // 悬停要按真人顺序来：先把 ? 滚进视口并等滚动停（滚动会收起气泡，这是设计），
      // 再让鼠标真的落在按钮上。直接 page.hover 会先 scrollIntoView 再移动，
      // 两步挤在一起时 pointerover 与 scroll 谁先谁后不定，采到的是假红。
      await page.evaluate(() => {
        const el = document.querySelector("[data-probe-qh='1']");
        if (el) el.scrollIntoView({ block: "center" });
      });
      await page.waitForTimeout(260);
      const bb = await page.locator("[data-probe-qh='1']").boundingBox();
      if (bb) {
        await page.mouse.move(bb.x + bb.width / 2, bb.y - 12);
        await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2, { steps: 6 });
      }
      await page.waitForTimeout(220);
      hoverOk = await page.evaluate(() => {
        const p = document.getElementById("qh-pop");
        return p && p.classList.contains("on") && p.textContent.trim().length > 0 ? "ok" : "不显示";
      });
      await page.evaluate(() => {
        const el = document.querySelector("[data-probe-qh='1']");
        if (el) el.blur();
        document.body.focus();
      });
      await page.waitForTimeout(80);
      await page.evaluate(() => {
        const el = document.querySelector("[data-probe-qh='1']");
        if (el) el.focus();
      });
      await page.waitForTimeout(150);
      focusOk = await page.evaluate(() => {
        const p = document.getElementById("qh-pop");
        return p && p.classList.contains("on") && p.textContent.trim().length > 0 ? "ok" : "不显示";
      });
      // 覆盖判据：气泡矩形不得盖住被说明控件的矩形（气泡是 fixed 层，会压在任何内容上）
      coverOk = await page.evaluate(() => {
        const el = document.querySelector("[data-probe-qh='1']");
        const p = document.getElementById("qh-pop");
        if (!el || !p) return "缺元素";
        const a = el.getBoundingClientRect(), b = p.getBoundingClientRect();
        const ov = !(b.right <= a.left || b.left >= a.right || b.bottom <= a.top || b.top >= a.bottom);
        return ov ? "盖住了按钮" : "ok";
      });
    }
    ck("L10a 说明徽标悬停即出气泡", "ok", hoverOk);
    ck("L10b 说明徽标键盘聚焦也出气泡", "ok", focusOk);
    ck("L10c 气泡不覆盖被说明的按钮", "ok", coverOk);

    // 概览页：同一套徽标判据 + 展开器「点下去有结果」
    await page.evaluate(() => window.goto("overview"));
    await page.waitForSelector("#ov_stats", { state: "attached", timeout: 5000 });
    await page.waitForTimeout(300);
    const o = await page.evaluate(gather, ["overview", { "2运行中": "b-ok" }]);
    ck("L4 概览徽标语义色与表一致", 0, o.badSem.length);
    if (o.badSem.length) console.log("     语义不符：" + o.badSem.join(" | "));
    ck("L5 概览徽标都有文字与足够对比", 0, o.badNoText.length + o.badContrast.length);
    const fold = await page.evaluate(async () => {
      const btn = document.getElementById("wbMoreBtn");
      const body = document.getElementById("wbMoreBody");
      if (!btn || !body) return { err: "缺元素" };
      const vis = (el) => {
        const s = getComputedStyle(el);
        return s.display !== "none" && s.visibility !== "hidden" && el.getBoundingClientRect().height > 0.5;
      };
      const before = { aria: btn.getAttribute("aria-expanded"), shown: vis(body) };
      btn.click();
      await new Promise((r) => setTimeout(r, 320));
      const opened = { aria: btn.getAttribute("aria-expanded"), shown: vis(body), h: Math.round(body.getBoundingClientRect().height) };
      btn.click();
      await new Promise((r) => setTimeout(r, 320));
      const closed = { aria: btn.getAttribute("aria-expanded"), shown: vis(body) };
      return { before, opened, closed };
    });
    ck("L11a「更多数据」默认收起（aria-expanded=false）", "false", fold.before && fold.before.aria);
    ck("L11b 点开后 aria 与内容同时成立", "true/true", fold.opened ? fold.opened.aria + "/" + fold.opened.shown : "缺元素");
    ck("L11c 再点一次能收回", "false/false", fold.closed ? fold.closed.aria + "/" + fold.closed.shown : "缺元素");
    await page.close();
  }

  // ---- 3. 截图留档 ----
  for (const [w, h, name] of [[1440, 400, "short"], [390, 844, "390x844"], [320, 568, "320x568"]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: w < 500 });
    await page.goto(URL);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `../screenshots/layout-fixed-${name}.png` });
    await page.close();
  }

  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
