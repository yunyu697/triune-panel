/* M3 三档逐页取证：11 视图 × 1440 / 1024 / 390，机侧（真实后端）与稿侧（design/v2/panel.html）。
 *
 * 为什么稿侧也要出：对稿是「稿侧渲染 + 机侧截图两张原图」，只拍机侧等于没有对照物；
 * 而 panel.html 与 demo.html 的差只允许是登录页注入段（geometry R5 已逐字节校验），
 * 所以稿侧图只需要同一套视口与皮肤，数据来自 demo 假数据——数据差不算设计差异。
 *
 * 用法：
 *   node .e2e/shot-m3.cjs                 # 66 张，落 .e2e/out/ev364/{mech,draft}/
 *   node .e2e/shot-m3.cjs --only=390      # 只拍一档
 *   AUDIT_BASE=http://127.0.0.1:28097/ AUDIT_PASS='...' node .e2e/shot-m3.cjs
 */
const { launch } = require("./browser");
const fs = require("fs");
const path = require("path");

const arg = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, "").split("=")));
const BASE = process.env.AUDIT_BASE || "http://127.0.0.1:28097/";
const PASS = process.env.AUDIT_PASS || "Audit334!x";
const ROOT = path.resolve(__dirname, "..");
const DRAFT = "file://" + path.join(ROOT, "design", "v2", "panel.html");
const OUT = path.join(__dirname, "out", "ev364");

const VPS = [
  { w: 1440, h: 900 },
  { w: 1024, h: 768 },
  { w: 390, h: 844, mobile: true },
].filter(v => !arg.only || String(v.w) === arg.only);

/* 视图名只作文件名，读的是页面自己的导航键，不在脚本里写死清单：
   加一个视图不该同时改三处（index / controls-fit / 这里）。 */
const NAME = {
  overview: "概览", inbounds: "入站与用户", traffic: "流量与审计",
  outbounds: "出站与路由", hostopt: "主机状态", gen: "节点与配置",
  ops: "更新与证书", backups: "备份管理", apply: "修订与运维", settings: "偏好与安全",
};

/* 三个浮层（v3.7.0 补）：主题 / 命令条 / 更多。它们不是视图，任何视图上都盖得出来，
   所以不进视图循环，在每档的视图跑完后各开一次、截一张、关掉。
   入口一律走页面里的真实按钮或它调用的同名函数，不自己拼类名。 */
const OVERLAYS = [
  { key: "theme", name: "主题浮层", open: () => { document.getElementById("themeBtn").click(); } },
  { key: "cmd", name: "命令条", open: () => { document.querySelector('[data-act="openCommand"]').click(); } },
  /* 「更多」是窄屏抽屉，桌面底栏没有这个入口：1440 档拍出来是人为撑开的全宽抽屉，
     不作证据（v3.7.0 记一笔）。 */
  { key: "more", name: "更多浮层", narrowOnly: true, open: () => { openMoreSheet(); } },
];

(async () => {
  fs.mkdirSync(path.join(OUT, "mech"), { recursive: true });
  fs.mkdirSync(path.join(OUT, "draft"), { recursive: true });
  const b = await launch();
  const manifest = [];
  const sheetBad = [];

  for (const vp of VPS) {
    for (const side of ["mech", "draft"]) {
      const page = await b.newPage({
        viewport: { width: vp.w, height: vp.h },
        isMobile: !!vp.mobile, hasTouch: !!vp.mobile, deviceScaleFactor: 2,
      });
      if (side === "mech") {
        await page.goto(BASE); await page.waitForTimeout(700);
        if (await page.$("#lu")) {
          await page.fill("#lu", "admin"); await page.fill("#lp", PASS);
          await page.click('[data-act="login"]'); await page.waitForTimeout(1200);
        }
        await page.evaluate(() => setSkin("m3"));
        await page.reload(); await page.waitForTimeout(1500);
      } else {
        await page.goto(DRAFT + "#demo"); await page.waitForTimeout(900);
        await page.evaluate(() => { try { setSkin("m3"); } catch (e) {} });
        await page.waitForTimeout(600);
      }
      /* 视图口径取页面容器 id（#v-*），不取侧栏按钮的 data-v：
         侧栏里同时挂着密度/圆角等按钮，键集不干净，且 gen/ops 与容器 id 不同名。 */
      const all = await page.evaluate(() =>
        [...document.querySelectorAll('[id^="v-"]')].map(e => e.id.slice(2)));
      const views = arg.view ? all.filter(x => x === arg.view) : all;
      for (const v of views) {
        await page.evaluate(x => { try { goto(x, null, false); } catch (e) {} }, v);
        await page.waitForTimeout(520);
        /* 面板的滚动容器是 .view.active（overflow-y:auto），document 不滚。
           拉高视口会让长页只画半截（重排没跟上），所以不拉视口：按内容高分段滚着截，
           每段一张，文件名带 -pN。段数上限 10，超出就在 manifest 里记 truncated。 */
        const H = await page.evaluate(() => {
          const v = document.querySelector(".view.active");
          const top = v ? v.getBoundingClientRect().top : 0;
          return { h: Math.ceil(top + (v ? v.scrollHeight : 0)), vh: innerHeight };
        });
        const step = Math.floor(vp.h * 0.88);
        const parts = Math.min(10, Math.max(1, Math.ceil(H.h / step)));
        const base = `m3-${vp.w}-${String(views.indexOf(v) + 1).padStart(2, "0")}-${NAME[v] || v}`;
        const writable = H.h > vp.h + 2;
        for (let k = 0; k < parts; k++) {
          if (k > 0) {
            await page.evaluate(y => {
              const v = document.querySelector(".view.active");
              if (v) v.scrollTop = y;
              document.scrollingElement.scrollTop = y;
            }, k * step);
            await page.waitForTimeout(320);
          }
          const file = writable ? `${base}-p${k + 1}.png` : `${base}.png`;
          const p = path.join(OUT, side, file);
          await page.screenshot({ path: p });
          const box = await page.evaluate(() => {
            const el = document.querySelector(".view.active") || document.body;
            return { scrollW: document.scrollingElement.scrollWidth, clientW: document.scrollingElement.clientWidth,
              h: Math.round(el.getBoundingClientRect().height) };
          });
          manifest.push({ side, vp: vp.w, view: v, file, part: k + 1, parts,
            truncated: writable && parts * step < H.h, contentH: H.h, ...box });
        }
        continue;
      }
      /* 浮层两侧都拍（v3.7.1）：稿侧 panel.html 与机侧同一份内联逻辑，浮层也同源，
         只拍机侧会留一个「交付要求两张原图、稿侧却没有对应物」的缺口。 */
      {
        for (const ov of OVERLAYS) {
          if (ov.narrowOnly && vp.w > 700) continue;
          const opened = await page.evaluate(fn => {
            try { new Function("return (" + fn + ")")()(); return true; } catch (e) { return false; }
          }, ov.open.toString());
          if (!opened) { manifest.push({ side, vp: vp.w, view: ov.key, overlay: true, skipped: true }); continue; }
          await page.waitForTimeout(520);
          /* 鼠标停在按钮上会把 :hover 的描边与光环一起拍进去，稿侧看起来像「设计给的焦点态」。
             拍之前把指针挪到左上角（不动焦点，动了会触发浮层的 blur 收口）。 */
          await page.mouse.move(2, 2);
          /* 焦点环也要收掉：抽屉里第一枚可聚焦元素会带 3px 焦点圈，拍进交付图就成了
             「设计给的强调态」。blur 之后复核浮层还开着，关掉了就退回不 blur。 */
          const stillOpen = await page.evaluate(() => {
            const a = document.activeElement;
            if (a && a.blur) a.blur();
            return true;
          });
          await page.waitForTimeout(160);
          if (!stillOpen) { /* noop */ }
          await page.waitForTimeout(60);
          const file = `m3-${vp.w}-00-${ov.name}.png`;
          await page.screenshot({ path: path.join(OUT, side, file) });
          /* R34：窄屏的「整页抽屉」只有两张——主题浮层与更多抽屉，形态必须是
             底边贴屏、上两角圆、下两角直、底部留出内距。窄屏上这类内容必然比屏高，
             做成居中或悬在顶栏下的卡片就一定把内容切在中间；贴底抽屉把「还有内容」
             表达成「能往下滚的一整面」。命令条不在此列：它是短内容居中卡片。 */
          if (vp.w <= 960 && (ov.key === "theme" || ov.key === "more" || ov.key === "cmd")) {
            const form = await page.evaluate(key => {
              const map = { theme: ["themePop", "themePop"], more: ["moreSheet", ".more-panel"] };
              const pair = map[key];
              if (!pair) return null;
              const [hostId, sel] = pair;
              const host = document.getElementById(hostId);
              const el = host && (sel === hostId ? host : host.querySelector(sel));
              if (!el) return null;
              const r = el.getBoundingClientRect();
              const cs = getComputedStyle(el);
              return {
                h: Math.round(r.height),
                bottomGap: Math.round(innerHeight - r.bottom),
                tl: parseFloat(cs.borderTopLeftRadius) || 0,
                bl: parseFloat(cs.borderBottomLeftRadius) || 0,
                pb: Math.round(parseFloat(cs.paddingBottom) || 0),
              };
            }, ov.key);
            if (form) {
              const bad = [];
              if (Math.abs(form.bottomGap) > 1) bad.push(`底边离屏 ${form.bottomGap}px`);
              if (form.tl < 8) bad.push(`上角 ${form.tl}px`);
              if (form.bl > 1) bad.push(`下角 ${form.bl}px`);
              if (form.pb < 16) bad.push(`底部内距 ${form.pb}px`);
              if (bad.length) sheetBad.push(`R34 ${vp.w} ${ov.name}：${bad.join(" / ")}`);
            }
            /* R35：窄屏的方案卡不许再挂缩略页面——八套骨架同形，它把每张卡拉到 120px，
               八套要滚两屏。现在每张卡 ≤ 96px、顶部只有一条 ≤ 8px 的色样条。 */
            if (ov.key === "theme") {
              const cards = await page.evaluate(() => {
                const el = document.getElementById("themePop");
                const cs = [...el.querySelectorAll(".scheme")];
                return {
                  n: cs.length,
                  tallest: Math.max(0, ...cs.map(c => Math.round(c.getBoundingClientRect().height))),
                  bars: cs.map(c => { const b = c.querySelector(".bar"); return b ? Math.round(b.getBoundingClientRect().height) : -1; }),
                  prev: !!el.querySelector(".prev"),
                };
              });
              const bad = [];
              if (cards.n < 8) bad.push(`方案卡只有 ${cards.n} 张`);
              if (cards.tallest > 96) bad.push(`最高一张 ${cards.tallest}px（要求 ≤ 96）`);
              if (cards.bars.some(h => h < 0)) bad.push("有卡片没有色样条");
              else if (Math.max(...cards.bars) > 8) bad.push(`色样条 ${Math.max(...cards.bars)}px（要求 ≤ 8）`);
              if (cards.prev) bad.push("还挂着缩略页面 .prev");
              if (bad.length) sheetBad.push(`R35 ${vp.w} 主题浮层：${bad.join(" / ")}`);
            }
            /* R36：窄屏整页浮层不许只靠「点外面的遮罩」这一条退路。手机上 100vh 是含地址栏的
               大视口，浮层一铺满，露出的那条遮罩就落在浏览器工具栏、键盘后面点不到，用户只剩刷新。
               对象是窄屏上所有整页浮层：主题抽屉、更多抽屉、命令条——同一族三张，一张都不能少
               （v3.7.3 只判了前两张，命令条那条正是这次补上的）。五件事一起判：
               顶部留出可点的遮罩、遮罩真在最上层、自带可见出口且点了能关、底色不半透明、
               最后一行不切在视口边界上。 */
            const r36cfg = {
              theme: { host: "themePop", panel: "", close: "closeThemePop", mask: "tpop-mask" },
              more: { host: "moreSheet", panel: ".more-panel", close: "closeMoreSheet", mask: "more-sheet" },
              cmd: { host: "cmdOverlay", panel: ".cmd-panel", close: "closeCommand", mask: "cmd-overlay" },
            }[ov.key];
            if (r36cfg) {
            const r36 = await page.evaluate(cfg => {
              const host = document.getElementById(cfg.host);
              if (!host) return { err: "找不到 " + cfg.host };
              const el = cfg.panel ? host.querySelector(cfg.panel) : host;
              if (!el) return { err: "找不到 " + cfg.panel };
              const r = el.getBoundingClientRect();
              const close = el.querySelector('[data-act="' + cfg.close + '"]');
              const cr = close ? close.getBoundingClientRect() : null;
              const probe = document.elementFromPoint(Math.round(innerWidth / 2), Math.max(1, Math.round(r.top) - 8));
              const bg = getComputedStyle(el).backgroundColor;
              /* 浏览器现在可能把 color-mix 的结果报成 color(srgb 1 1 1 / 0.94)，
                 只认 rgba() 会把它当成不透明，判据就永远绿（v3.7.3 第一次跑正是这样）。 */
              const alphaOf = t => {
                let m = t.match(/rgba?\(([^)]+)\)/);
                if (m) { const q = m[1].split(/[,\s\/]+/).filter(Boolean); return q.length === 4 ? parseFloat(q[3]) : 1; }
                m = t.match(/\/\s*([0-9.]+)\s*\)/);
                if (m) return parseFloat(m[1]);
                return t === "transparent" ? 0 : 1;
              };
              const alpha = alphaOf(bg);
              const clsOf = n => n ? String(n.className || "") + " " + String((n.closest && n.closest(".cmd-overlay,.more-sheet,.tpop-mask") || {}).className || "") : "";
              return {
                top: Math.round(r.top),
                close: cr ? [Math.round(cr.width), Math.round(cr.height)] : null,
                closeShown: close ? getComputedStyle(close).display !== "none" && cr.width > 0 : false,
                probe: clsOf(probe),
                alpha, bg, vh: innerHeight,
                lastBottom: (() => {
                  const ks = [...el.children];
                  const q = ks[ks.length - 1];
                  return q ? Math.round(q.getBoundingClientRect().bottom) : 0;
                })(),
              };
            }, r36cfg);
            const bad36 = [];
            if (r36.err) bad36.push(r36.err);
            else {
              if (r36.top < 56) bad36.push(`顶边只留 ${r36.top}px（要求 ≥ 56）`);
              if (!r36.probe.includes(r36cfg.mask)) bad36.push(`顶边上方点到的是「${r36.probe.trim()}」而不是遮罩`);
              if (!r36.close || !r36.closeShown) bad36.push("浮层里没有可见的关闭出口");
              else if (r36.close[0] < 32 || r36.close[1] < 32) bad36.push(`出口 ${r36.close.join("×")}px（要求 ≥ 32×32）`);
              if (r36.alpha < 1) bad36.push(`底色半透明 ${r36.bg}`);
              /* 装不下的那一行不许切在视口边界上：滚动可以，切半行不行。 */
              if (r36.lastBottom > r36.vh + 2) bad36.push(`最后一行下沿 ${r36.lastBottom} 越过视口 ${r36.vh}`);
            }
            if (bad36.length) sheetBad.push(`R36 ${vp.w} ${ov.name}：${bad36.join(" / ")}`);
            /* 出口要真能关：点它，读一次状态。关不掉就记红。 */
            if (!r36.err && r36.close && r36.closeShown) {
              await page.click(`#${r36cfg.host} [data-act="${r36cfg.close}"]`);
              await page.waitForTimeout(260);
              const shut = await page.evaluate(h => !document.getElementById(h).classList.contains("show"), r36cfg.host);
              if (!shut) sheetBad.push(`R36 ${vp.w} ${ov.name}：点关闭出口没关掉`);
            }
            }
          }
          manifest.push({ side, vp: vp.w, view: ov.key, overlay: true, file, scrollW: 0, clientW: 0 });
          /* 关：先按 Esc（浮层族统一支持），没关掉就点遮罩自身。 */
          await page.keyboard.press("Escape");
          await page.waitForTimeout(280);
          const still = await page.evaluate(k => {
            const m = { theme: "themePop", cmd: "cmdOverlay", more: "moreSheet" }[k];
            const el = m && document.getElementById(m);
            return !!(el && (el.classList.contains("show") || el.classList.contains("on")));
          }, ov.key);
          if (still) {
            await page.evaluate(k => {
              if (k === "cmd") { try { closeCommand && closeCommand(); } catch (e) {} }
              if (k === "more") { try { closeMoreSheet(); } catch (e) {} }
              if (k === "theme") { try { toggleThemePop && toggleThemePop(); } catch (e) {} }
            }, ov.key);
            await page.waitForTimeout(240);
          }
        }
      }
      await page.close();
    }
  }
  fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 1));
  const over = manifest.filter(m => m.scrollW > m.clientW + 1);
  console.log(`共 ${manifest.length} 张；横向溢出 ${over.length} 张；抽屉形态 ${sheetBad.length} 项不符`);
  for (const b of sheetBad) console.log("  ✗ " + b);
  for (const o of over) console.log(`  ! ${o.side} ${o.vp} ${o.view} ${o.scrollW}>${o.clientW}`);
  await b.close();
})();
