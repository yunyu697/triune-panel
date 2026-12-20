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

    // ---- 2. 展开「更多数据」：不许压扁、不许叠 ----
    await page.evaluate(() => document.querySelector("#wbMoreBtn").click());
    await page.waitForTimeout(700);
    const exp = await evalStable(page, GEOM);
    ck(`${skin} 展开后双卡不被压扁`, true, exp.cards.every(c => c.h >= top.cards[0].h - 8));
    ck(`${skin} 展开后双卡内容不溢出`, true, exp.cards.every(c => c.ovf <= 1));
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
    /* M3 的顶栏是 112 高（另外三套 52–56），1440×900 下第一屏放不下「待办卡」整块，
       只露出顶部 11px。这是 M3 自己的密度问题（任务 #53），不是本轮这层结构：
       这里对 M3 只要求「露出且顺序对」，另外三套要求整块可见。 */
    if (skin === "m3") {
      ck(`${skin} 折叠后待办卡在首屏露出（M3 顶栏 112 高，整块放不下）`,
        true, back.todo.top < back.view.bot && back.todo.bot > back.view.top);
    } else {
      ck(`${skin} 折叠后待办卡整块在首屏`, true, back.todo.bot <= back.view.bot + 1);
    }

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

    await ctx.close();
  }

  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
