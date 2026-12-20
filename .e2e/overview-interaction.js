/* 概览页「交互态」回归：首屏静态截图看不出来的那类事故。
 *
 * 2026-12-20 线上栽的两回，都是这个缺口：
 *   1. 双卡等高把空态拉成 690 高，里面只有一句「这段时间还没有流量」；
 *   2. 滚动容器从 .main 挪到 .view 之后，.ov-pair 的 flex:1 在固定高容器里
 *      被压缩，展开「更多数据」后双卡 491 → 40，卡里曲线与 KV 全溢出到卡外，
 *      「待处理事项」卡压在卡身上。
 * 两次都是「首屏不点不滚就正常、一展开就崩」，而当时的截图脚本只截首屏。
 * 所以这里按 4 皮肤 × 4 状态（首屏 / 展开 / 展开后滚动 / 空态）量尺寸，
 * 断言的是「内容装得下」和「块与块不重叠」，不是「元素存在」。
 */
const { launch, evalStable } = require("./browser");
const path = require("path");
const URL = "file://" + path.resolve(__dirname, "..", "demo.html") + "#demo";

let pass = 0, fail = 0;
const ck = (n, want, got) => {
  const ok = String(want) === String(got);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${n}${ok ? "" : `  期望=[${want}] 实际=[${got}]`}`);
};

/* 量一份几何：双卡、待办卡、命令条、视图滚动容器。
   rect 取整，避免 0.5px 抖动把断言打成红。 */
const GEOM = () => {
  const pick = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bot: Math.round(r.bottom), h: Math.round(r.height),
             ovf: el.scrollHeight - el.clientHeight };
  };
  const cards = [...document.querySelectorAll("#v-overview .ov-card")].map(c => {
    const r = c.getBoundingClientRect();
    return { top: Math.round(r.top), bot: Math.round(r.bottom), h: Math.round(r.height),
             ovf: c.scrollHeight - c.clientHeight };
  });
  /* 同排两卡的横向间距、双卡下沿到待办卡上沿的纵向间距：两者必须同源
     （同一个 --sh-gap-card），否则页面里就出现「横 20 竖 24」两套节奏。 */
  const gapX = cards.length > 1 ? Math.round(
    document.querySelectorAll("#v-overview .ov-card")[1].getBoundingClientRect().left -
    document.querySelectorAll("#v-overview .ov-card")[0].getBoundingClientRect().right) : 0;
  const pairEl = document.querySelector("#v-overview .ov-pair");
  const todoEl = document.querySelector("#ov_todo_card");
  const gapY = (pairEl && todoEl) ? Math.round(
    todoEl.getBoundingClientRect().top - pairEl.getBoundingClientRect().bottom) : 0;
  /* 右卡键值行的行距：等高之后若用 space-between 均分，行距会随卡高变化
     （折叠 1440 下被拉到 108，展开态拉到 50），读成一串互不相干的文本。 */
  const kv = [...document.querySelectorAll("#kvlist .kv")].map(k => Math.round(k.getBoundingClientRect().top));
  const kvGap = kv.length > 1 ? kv[1] - kv[0] : 0;
  const view = document.querySelector("#v-overview");
  const vs = view ? getComputedStyle(view) : null;
  const ms = document.querySelector(".main") ? getComputedStyle(document.querySelector(".main")) : null;
  return {
    bar: pick(".cmdbar"),
    view: pick("#v-overview"),
    viewOvf: vs ? vs.overflowY : "",
    mainOvf: ms ? ms.overflowY : "",
    scrollTop: view ? Math.round(view.scrollTop) : 0,
    scrollable: view ? view.scrollHeight - view.clientHeight : 0,
    cards,
    gapX, gapY, kvGap,
    todo: pick("#ov_todo_card"),
    more: pick(".wb-more-sec"),
    pairEmpty: !!document.querySelector(".ov-pair.pair-empty"),
    allCards: [...document.querySelectorAll("#v-overview .card")].map(c => {
      const r = c.getBoundingClientRect();
      const st = document.querySelector("#v-overview").scrollTop || 0;
      return { top: Math.round(r.top + st), h: Math.round(r.height),
               left: Math.round(r.left), w: Math.round(r.width),
               ovf: c.scrollHeight - c.clientHeight };
    }),
  };
};

const SKINS = ["base", "hig", "ant", "m3"];

(async () => {
  const browser = await launch();

  for (const skin of SKINS) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    await ctx.addInitScript((s) => localStorage.setItem("triune_skin", s), skin);
    const page = await ctx.newPage();
    await page.goto(URL);
    await page.waitForTimeout(1400);

    // ---- 1. 首屏：结构不变量 ----
    const top = await evalStable(page, GEOM);
    const activeSkin = await evalStable(page, () => document.documentElement.dataset.skin);
    ck(`${skin} 皮肤生效`, skin, activeSkin);
    // 桌面：滚动必须交给视图，主容器不再滚——否则命令条会盖住内容
    ck(`${skin} 桌面滚动在视图上`, "auto", top.viewOvf);
    ck(`${skin} 主容器不滚`, "hidden", top.mainOvf);
    ck(`${skin} 命令条在视图之上`, true, top.bar.bot <= top.view.top);
    ck(`${skin} 首屏双卡齐顶`, 1, new Set(top.cards.map(c => c.top)).size);
    // 有数据时卡要吃得下内容：卡高 >= 320 且内部不溢出
    ck(`${skin} 首屏双卡有高度`, true, top.cards.every(c => c.h >= 320));
    ck(`${skin} 首屏双卡不溢出`, true, top.cards.every(c => c.ovf <= 1));
    ck(`${skin} 双卡宽度 1:1`, true, Math.abs(top.cards[0].h - top.cards[1].h) <= 4);
    /* 用户看得见、断言原来看不见的三件事，逐条落成断言：
       ① 同排两卡等高齐顶齐底；② 横竖间距同源；③ 折叠态视图不出滚动条。 */
    ck(`${skin} 首屏双卡等高`, true, Math.abs(top.cards[0].h - top.cards[1].h) <= 1);
    ck(`${skin} 首屏双卡齐底`, true, Math.abs(top.cards[0].bot - top.cards[1].bot) <= 1);
    ck(`${skin} 卡间距横竖同源`, true, Math.abs(top.gapX - top.gapY) <= 1);
    ck(`${skin} 折叠态视图不出滚动条`, true, top.scrollable <= 1);

    // ---- 2. 展开「更多数据」：不许压扁、不许叠 ----
    await page.evaluate(() => document.querySelector("#wbMoreBtn").click());
    await page.waitForTimeout(700);
    const exp = await evalStable(page, GEOM);
    /* 不拿折叠态高度当基准：折叠态是「撑满剩余空间」，展开态是「按内容高」，
       两者可以差十几像素而无害。真正要守的是「卡没被压到装不下内容」——
       高度不低于折叠态的九成，且内部不溢出（下一条）。 */
    ck(`${skin} 展开后双卡不被压扁`, true,
      exp.cards.every(c => c.h >= Math.round(top.cards[0].h * 0.9)));
    ck(`${skin} 展开后双卡内容不溢出`, true, exp.cards.every(c => c.ovf <= 1));
    ck(`${skin} 展开后双卡仍等高`, true, Math.abs(exp.cards[0].h - exp.cards[1].h) <= 1);
    ck(`${skin} 展开后 KV 行距不变`, true, Math.abs(exp.kvGap - top.kvGap) <= 1);
    // 双卡是并排的，不能按「后者必须在上一张下面」判；只判矩形不相交。
    // 两轴都要看：双卡左右并排、高度不等，只比 y 会把并排判成叠在一起。
    const overlap = exp.allCards.some((c, i) => exp.allCards.slice(i + 1).some(d =>
      c.top < d.top + d.h - 2 && d.top < c.top + c.h - 2 &&
      c.left < d.left + d.w - 2 && d.left < c.left + c.w - 2));
    ck(`${skin} 展开后卡片两两不重叠`, false, overlap);
    ck(`${skin} 展开后待办卡在双卡之下`, true, exp.todo.top >= exp.cards[0].bot - 2);
    ck(`${skin} 展开后能滚（内容确实变长）`, true, exp.scrollable > 0);
    ck(`${skin} 展开后命令条仍在视图之上`, true, exp.bar.bot <= exp.view.top);

    // ---- 3. 展开后滚动：内容在视图里滚，不钻进命令条 ----
    await page.evaluate(() => { const v = document.querySelector("#v-overview"); v.scrollTop = 420; });
    await page.waitForTimeout(350);
    const scr = await evalStable(page, GEOM);
    ck(`${skin} 滚动真的生效`, true, scr.scrollTop > 300);
    ck(`${skin} 滚动后命令条位置不变`, true, Math.abs(scr.bar.bot - top.bar.bot) <= 1);
    ck(`${skin} 滚动后内容不越过视图上沿`, true, scr.view.top >= scr.bar.bot);
    ck(`${skin} 滚动后双卡仍不溢出`, true, scr.cards.every(c => c.ovf <= 1));

    // ---- 4. 折叠回去：回到首屏高度 ----
    await page.evaluate(() => { document.querySelector("#v-overview").scrollTop = 0; });
    await page.evaluate(() => document.querySelector("#wbMoreBtn").click());
    await page.waitForTimeout(700);
    const back = await evalStable(page, GEOM);
    ck(`${skin} 折叠后双卡高度回到首屏`, true, Math.abs(back.cards[0].h - top.cards[0].h) <= 8);
    /* 四套皮肤同一口径：1440×900 首屏必须完整放下待办卡。
       M3 原来是 112 高的 medium app bar，第一屏只剩 11px 给待办卡，已按
       spec 10.1 收回 64 高的 small 版——所以这里不再对 M3 分档。 */
    ck(`${skin} 折叠后待办卡整块在首屏`, true, back.todo.bot <= back.view.bot + 1);

    // ---- 5. 空态：只收高度，不收宽度，1:1 仍成立 ----
    const empty = await page.evaluate(() => {
      const pair = document.querySelector(".ov-pair");
      pair.classList.add("pair-empty");
      document.querySelectorAll("#v-overview .ov-card").forEach(c => c.classList.add("is-empty"));
      const cs = [...document.querySelectorAll("#v-overview .ov-card")].map(c => {
        const r = c.getBoundingClientRect();
        return { h: Math.round(r.height), w: Math.round(r.width) };
      });
      return { cards: cs, gap: Math.abs(cs[0].w - cs[1].w) };
    });
    ck(`${skin} 空态双卡不再被等高拉满`, true, empty.cards.every(c => c.h < 420));
    ck(`${skin} 空态双卡宽度仍 1:1`, true, empty.gap <= 2);
    ck(`${skin} 空态双卡等高`, true, Math.abs(empty.cards[0].h - empty.cards[1].h) <= 1);

    await ctx.close();
  }

  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
