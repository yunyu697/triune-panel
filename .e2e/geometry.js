/* 布局不变量审计（六族）
 *
 * 为什么不是再加一条断言：单条断言只证明「这一屏这一处」没坏；同一个错换一页、
 * 换一档、换一个状态就照样漏（v3.2.6 → v3.2.7 就是这么漏的：量了「页面能滚到底」，
 * 而错在「卡片自己没被撑开」）。这里量的是**结构关系**，任何页面、皮肤、档位、状态
 * 下都必须成立，一条规则覆盖全部对象。
 *
 * 五族（每条都写明对象、量法、阈值、为什么是这个阈值）：
 *
 *   R1 自容    卡片是一个面，它的在流内容必须落在自己的内边框以内。
 *              量：scrollHeight-clientHeight、scrollWidth-clientWidth、
 *                  在流子件最大底边/右边 − 内边框底边/右边。
 *              阈：≤1px。理由：1px 是边框与 DPR 取整的亚像素残差；2px 起就是真越界。
 *              为什么单独成族：overflow:visible 时内容越界**既不裁也不报**，直接画到面外，
 *              页面照样能滚到底——「可达」与「装得下」是两件事。
 *
 *   R2 裁切链  被非 visible 祖先裁掉的内容，必须能靠该祖先滚动到达。
 *              量：叶子文本元素底边 − 最近裁切祖先内边框底边；再比祖先 scrollHeight。
 *              阈：越界 >1px 且不可达即红。可滚动到达的不算（那是滚动区，不是缺陷）。
 *              为什么：overflow:hidden/auto 会静默吞掉下半截，截图上根本看不到。
 *
 *   R3 固定件  吸附条（fixed/sticky）不许压住有文字的元素。
 *              量：滚动 0 / 50% / 100% 三个位置，固定件与叶子文本矩形求交面积。
 *              阈：交叠 >2×2px 即红。2px 是圆角与抗锯齿误差；压住一行字一定是几十像素。
 *              为什么：本项目历史高发（CV10 命令条 sticky 压卡头），且只在滚动后出现。
 *
 *   R4 间距    同一 flex/grid 容器内相邻子件的主轴距离必须等于容器自己声明的 gap。
 *              量：next.top − prev.bottom（column）或 next.left − prev.right（row）。
 *              阈：|实测 − gap| ≤1px。理由：间距是声明值，量出别的数说明还有
 *                  margin/padding 在兼职（PO13 的多来源叠加），不是审美差异。
 *
 *   R5 稿机    同一角色在稿侧与机侧的解析值必须相等（gap / flex-grow / flex-basis /
 *              flex-direction / position / padding-bottom）。
 *              量：同一视口同一皮肤，分别读 demo 与 design/v2/panel.html 的 computed。
 *              阈：数值 ≤1px、枚举全等。理由：这两个值都不是我编的，是稿上真实渲染出来的；
 *                  「设计稿要求多少」不许靠记忆，只能从稿读。
 *
 *   R6 浮层可达 点击弹出的菜单/面板，必须整块可见、且每个动作真的点得中。
 *              量：点开每个「更多」后，读面板矩形 + 逐个动作按钮求中心点做命中测试
 *                  （elementFromPoint 必须落回按钮自己），再看面板是否压住本行其他控件。
 *              阈：出视口 >1px、被裁 >1px、动作点不中一条、压住本行控件 >2×2 即红。
 *              为什么：R1–R5 量的全是**在流里的盒子**，浮层不在流里，所以 v3.2.8 的
 *                  「更多」打开后五个动作只有「删除」点得中，五族全绿。这是覆盖缺口，
 *                  不是阈值问题：判据必须包含「看得见≠点得中」这条。
 *
 * 排除清单（EXCLUDES）只放**合理的溢出件**：浮层、图表提示、自绘图标。每条必须带理由，
 * 且只按类名/标签精确排除，不用「大概这类都行」兜。注意排除只作用于 R1/R2/R3/R4 的
 * 几何面：浮层不进「面内排版」的候选集，但它自己不因此免检——R6 专门审它。
 *
 * 反证（--mutate=<R>）：注入一个已知缺陷，对应规则必须变红。任何一条规则注入后仍然全绿，
 * 直接判该规则「假绿」并以失败退出——判据不能红，就等于没有判据。
 *
 * 用法：
 *   node .e2e/geometry.js                  # 全矩阵审计
 *   node .e2e/geometry.js --mutate=R1       # 反证单条
 *   node .e2e/geometry.js --mutate=all      # 反证全部
 *   node .e2e/geometry.js --one=390         # 只跑一档，排查用
 */
const { launch } = require("./browser");
const path = require("path");
const fs = require("fs");

const DEMO = "file://" + path.resolve(__dirname, "..", "demo.html") + "#demo";
const DRAFT = "file://" + path.resolve(__dirname, "..", "design", "v2", "panel.html");

// 合理溢出件：类名 → 理由。只允许精确类名，不许通配。
const EXCLUDES = {
  "chart-tip": "图表悬停提示，绝对定位，本来就在面外",
  "ov-tip": "同上，概览曲线提示层",
  "toast": "全局临时浮层，不参与面内排版",
  "pop": "弹出层容器",
  "menu": "下拉菜单",
  "sk-pop": "皮肤切换浮层",
  "modal": "模态层",
  "overlay": "遮罩层",
  "dotline": "分隔装饰，允许贴边",
};
const FREE_SEL = Object.keys(EXCLUDES).map(c => "." + c).join(",") + ",svg,canvas";

const SKINS = ["base", "hig", "m3", "ant"];
const VIEWPORTS = [
  { w: 390, h: 844, mobile: true },
  { w: 360, h: 780, mobile: true },
  { w: 320, h: 568, mobile: true },
  { w: 768, h: 1024, mobile: true },
  { w: 1024, h: 768, mobile: false },
  { w: 1440, h: 900, mobile: false },
];

// 在页面里跑的一次完整审计。参数化是为了能复用到稿侧。
const audit = (opts) => {
  const TOL = 1;          // 亚像素：边框 + DPR 取整
  const TOL_TEXT = 2;     // 文本交叠：圆角与抗锯齿
  const out = [];
  const push = (rule, where, detail) => out.push(Object.assign({ rule, where }, detail));

  const cs = el => getComputedStyle(el);
  const px = (v) => parseFloat(v) || 0;
  const vis = el => {
    const s = cs(el);
    if (s.display === "none" || s.visibility === "hidden" || px(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };
  const sig = el => {
    const cls = (typeof el.className === "string" ? el.className : "").trim().split(/\s+/).filter(Boolean).slice(0, 2).join(".");
    return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (cls ? "." + cls : "");
  };
  const innerBottom = el => el.getBoundingClientRect().bottom - px(cs(el).borderBottomWidth);
  const innerRight = el => el.getBoundingClientRect().right - px(cs(el).borderRightWidth);
  const isFree = el => !!(el.closest(opts.freeSel));
  /* 元素是否整块落在某个裁切祖先之外（那种情况它根本不显示，量遮挡没意义） */
  const clippedOut = el => {
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const s = cs(a);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const ar = a.getBoundingClientRect(), r = el.getBoundingClientRect();
      const b = ar.bottom - px(s.borderBottomWidth), rt = ar.right - px(s.borderRightWidth);
      if (r.top >= ar.top - TOL && r.left >= ar.left - TOL && r.bottom <= b + TOL && r.right <= rt + TOL) continue;
      return true;
    }
    return false;
  };
  const inFlow = el => {
    const p = cs(el).position;
    return p !== "absolute" && p !== "fixed";
  };

  /* ---- R1 自容 ---- */
  /* 只看「这张卡负责的内容」：后代若在卡内还有自己的滚动/裁切容器（.tbl-wrap 这类），
     它越出的部分是那个容器的事，不是卡的。否则表格横滑会一律报成卡溢出（第一版的假红）。 */
  const clippedInside = (ch, root) => {
    for (let a = ch.parentElement; a && a !== root; a = a.parentElement) {
      const s = cs(a);
      if (s.overflowX !== "visible" || s.overflowY !== "visible") return a;
    }
    return null;
  };
  for (const el of document.querySelectorAll(opts.cardSel)) {
    if (!vis(el) || isFree(el)) continue;
    const s = cs(el);
    if (s.overflowX !== "visible" || s.overflowY !== "visible") continue; // 滚动容器另算（R2）
    const vOver = el.scrollHeight - el.clientHeight;
    const hOver = el.scrollWidth - el.clientWidth;
    const bBottom = innerBottom(el), bRight = innerRight(el);
    let childOver = 0, childName = "";
    for (const ch of el.querySelectorAll("*")) {
      if (!inFlow(ch) || !vis(ch) || isFree(ch)) continue;
      if (clippedInside(ch, el)) continue;
      const r = ch.getBoundingClientRect();
      const o = Math.max(r.bottom - bBottom, r.right - bRight);
      if (o > TOL && o > childOver) { childOver = o; childName = sig(ch); }
    }
    if (vOver > TOL || hOver > TOL || childOver > TOL) {
      push("R1", sig(el), {
        vOver: Math.round(vOver), hOver: Math.round(hOver),
        childOver: Math.round(childOver), child: childName,
      });
    }
  }

  /* ---- R2 裁切链 ---- */
  for (const el of document.querySelectorAll(opts.textSel)) {
    if (!vis(el) || isFree(el)) continue;
    // 只取叶子文本（自身有直接文本节点、且没有块级子元素）
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    let clip = null;
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const s = cs(a);
      if (s.overflowX !== "visible" || s.overflowY !== "visible") { clip = a; break; }
    }
    if (!clip) continue;
    const cS = cs(clip);
    const over = el.getBoundingClientRect().bottom - innerBottom(clip);
    if (over <= TOL) continue;
    // 只有真的能滚的裁切祖先才「滚得到」；overflow:hidden 的裁切是吞掉，不是滚动区
    const canScroll = cS.overflowY === "auto" || cS.overflowY === "scroll";
    if (canScroll) {
      const reach = el.getBoundingClientRect().bottom - clip.getBoundingClientRect().top;
      if (reach <= clip.scrollHeight + TOL) continue;
    }
    push("R2", sig(el), { clip: sig(clip), over: Math.round(over), scrollable: canScroll });
  }

  /* ---- R3 固定件压字 ----
   * 判「无处可躲」而不判「当前位置被压」：栏本来就是内容从它下面滑过去。
   * 顶栏只在滚动 0 处判——那是内容能到的**最低**位置，此时仍被压住就再也压不下去；
   * 底栏只在滚动最大值判——那是内容能到的**最高**位置，此时仍在栏下就永远露不出来。
   * （两个极值取交集是不行的：一条文字在两端的遮挡对象不同，交集恒空，会把真缺陷漏成绿。） */
  const leafText = [...document.querySelectorAll(opts.textSel)].filter(el =>
    vis(el) && !isFree(el) && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
  const vh = innerHeight;
  for (const f of document.querySelectorAll(opts.furnSel)) {
    if (!vis(f)) continue;
    const fr = f.getBoundingClientRect();
    const atTop = fr.top <= 1, atBottom = fr.bottom >= vh - 1;
    if (opts.edge === "top" ? !atTop : !atBottom) continue;
    for (const el of leafText) {
      if (f.contains(el) || el.contains(f)) continue;
      if (clippedOut(el)) continue;   // 已被祖先裁掉 = 本来就不显示，归 R2
      const r = el.getBoundingClientRect();
      const ix = Math.min(fr.right, r.right) - Math.max(fr.left, r.left);
      if (ix <= TOL_TEXT) continue;
      const cover = opts.edge === "top" ? fr.bottom - r.top : r.bottom - fr.top;
      if (cover <= TOL_TEXT) continue;
      push("R3", sig(f), { el: sig(el), text: (el.textContent || "").trim().slice(0, 16), cover: Math.round(cover), edge: opts.edge });
    }
  }

  /* ---- R4 间距 ----
   * 只在「间距由容器声明」的容器上量：flex、不换行、主轴从头排、且子件没有 auto 外边距。
   * space-between / margin:auto 本身就是「按剩余空间摊开」，量出来的数不等于 gap 是设计意图，
   * 纳入只会造一批假红（第一版 153 条里绝大多数是这类）。表格内部结构（tr/td）不是卡片排版，
   * 也不参与。 */
  const TABLE_TAGS = { TR: 1, TD: 1, TH: 1, THEAD: 1, TBODY: 1, TFOOT: 1, TABLE: 1 };
  /* 「子件用 auto 外边距把两端顶开」是设计意图（.kv 的右对齐值、工具栏右端按钮），
     但它算出来的 used 值是像素，getComputedStyle 读不出 auto。所以去样式表里查
     **作者声明**：命中的规则里主轴 margin 写的是 auto，就说明这段距离不是 gap 该负责的。 */
  const sheetRules = [];
  for (const sh of document.styleSheets) {
    let rules; try { rules = sh.cssRules; } catch (e) { continue; }
    /* 注意：Chrome 里 CSSStyleRule 也带一个空的 cssRules（嵌套规则支持），
       先判 cssRules 会把所有平铺规则整批跳过，「auto 外边距」一个都认不出来。
       顺序必须是：有选择器就收下，有子规则再往下走。 */
    const walk = list => {
      for (const r of list) {
        if (r.selectorText && r.style) sheetRules.push(r);
        if (r.cssRules && r.cssRules.length) walk(r.cssRules);
      }
    };
    walk(rules);
  }
  const declaredAuto = (el, col) => {
    const props = col ? ["marginTop", "marginBottom"] : ["marginLeft", "marginRight"];
    for (const r of sheetRules) {
      if (!props.some(p => r.style[p] === "auto")) continue;
      try { if (el.matches(r.selectorText)) return true; } catch (e) {}
    }
    return false;
  };
  for (const c of document.querySelectorAll(opts.boxSel)) {
    if (!vis(c) || isFree(c) || TABLE_TAGS[c.tagName]) continue;
    const s = cs(c);
    if (s.display.indexOf("flex") < 0) continue;
    if (s.flexWrap !== "nowrap") continue;
    if (!/^(normal|start|flex-start)$/.test(s.justifyContent)) continue;
    const col = s.flexDirection.indexOf("column") >= 0;
    const gap = px(col ? s.rowGap : s.columnGap);
    if (!(gap > 0)) continue;
    const kids = [...c.children].filter(k => vis(k) && inFlow(k) && !isFree(k));
    if (kids.length < 2) continue;
    if (kids.some(k => declaredAuto(k, col))) continue;   // 顶开是声明出来的，不是 gap 的事
    const dists = [], extra = [];
    for (let i = 1; i < kids.length; i++) {
      const a = kids[i - 1], b = kids[i];
      const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
      if (!col && Math.abs(br.top - ar.top) > 1) continue;   // 换行了，行距不归 gap 管
      const d = Math.round(col ? br.top - ar.bottom : br.left - ar.right);
      dists.push(d);
      const aS = cs(a), bS = cs(b);
      if (declaredAuto(a, col) || declaredAuto(b, col)) { extra.push("auto"); continue; }
      const m = col ? px(aS.marginBottom) + px(bS.marginTop) : px(aS.marginRight) + px(bS.marginLeft);
      if (m) extra.push(m);
    }
    const bad = dists.filter(d => Math.abs(d - gap) > TOL);
    if (bad.length) push("R4", sig(c), { gap: Math.round(gap), got: dists, margin: extra.length ? extra : undefined });
  }

  return out;
};

/* R6 浮层可达：点开每个「更多」，面板必须整块可见、每个动作都点得中。
 *
 * 这条判据专治「看得见但点不中」：面板被祖先裁掉一半、被固定条压住、z-index 被
 * 别的层盖住，截图上看不出差别——只有命中测试能证明用户能不能点到。
 * 同一个按钮连开带关两次，顺带验证收起后节点回到了原处（否则下次再开就没有面板）。
 */
const menuAudit = async () => {
  const TOL = 1, TOL_A = 2;
  const out = [];
  /* 开了几个菜单、逐个查了几个动作：0 个菜单的「0 违规」是假绿，
     报告里必须能看出这条判据到底审到了东西。 */
  const stat = { opened: 0, items: 0 };
  const push = (where, detail) => out.push(Object.assign({ rule: "R6", where }, detail));
  const cs = el => getComputedStyle(el);
  const vis = el => {
    if (!el) return false;
    const s = cs(el);
    if (s.display === "none" || s.visibility === "hidden" || parseFloat(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };
  const sig = el => {
    const cls = (typeof el.className === "string" ? el.className : "").trim().split(/\s+/).filter(Boolean).slice(0, 2).join(".");
    return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (cls ? "." + cls : "");
  };
  const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const triggers = [...document.querySelectorAll("#app details.ib-more, #app details.cl-more")]
    .filter(d => vis(d.querySelector("summary")));

  for (const d of triggers) {
    const sum = d.querySelector("summary");
    if (d.open) { d.open = false; await frame(); }
    sum.click();
    await frame();
    const layer = document.querySelector("#pop-menu");
    const panel = layer && layer.classList.contains("on") ? layer : d.querySelector(".ib-more-list, .cl-more-list");
    if (!vis(panel)) { push(sig(d), { why: "打开后没有可见面板" }); continue; }
    stat.opened++;
    const pr = panel.getBoundingClientRect();

    const outV = Math.max(-pr.left, -pr.top, pr.right - innerWidth, pr.bottom - innerHeight);
    if (outV > TOL) push(sig(d), { why: "面板出视口", out: Math.round(outV) });

    for (let a = panel.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const s = cs(a);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const ar = a.getBoundingClientRect();
      const over = Math.max(ar.left - pr.left, ar.top - pr.top, pr.right - ar.right, pr.bottom - ar.bottom);
      if (over > TOL) push(sig(d), { why: "面板被祖先裁切", clip: sig(a), over: Math.round(over) });
    }

    for (const btn of panel.querySelectorAll("button, a, input")) {
      if (!vis(btn)) continue;
      stat.items++;
      const r = btn.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) continue;
      const hit = document.elementFromPoint(cx, cy);
      if (!hit || !(hit === btn || btn.contains(hit))) {
        push(sig(d), { why: "动作点不中", item: (btn.textContent || "").trim().slice(0, 8), hit: hit ? sig(hit) : "无" });
      }
    }

    const row = d.closest("tr") || d.closest("[data-col='acts']");
    if (row) {
      for (const el of row.querySelectorAll("button, input, a, label.sw")) {
        if (panel.contains(el) || d.contains(el) || !vis(el)) continue;
        const r = el.getBoundingClientRect();
        const ix = Math.min(pr.right, r.right) - Math.max(pr.left, r.left);
        const iy = Math.min(pr.bottom, r.bottom) - Math.max(pr.top, r.top);
        if (ix > TOL_A && iy > TOL_A) push(sig(d), { why: "面板压住本行控件", el: sig(el) });
      }
    }

    sum.click();
    await frame();
    const l2 = document.querySelector("#pop-menu");
    if (l2 && l2.classList.contains("on")) push(sig(d), { why: "再点触发件后没收起" });
    if (!d.querySelector(".ib-more-list, .cl-more-list")) push(sig(d), { why: "收起后面板没回到原处" });
  }
  window.__r6 = stat;
  return out;
};

/* R5 稿机角色一致：同一视口同一皮肤，稿与机的解析值逐项比。数值全部来自渲染，不手写。 */
const ROLES = [
  { name: "双卡容器 .ov-pair", sel: ".ov-pair", props: ["flexDirection", "flexGrow", "flexBasis", "rowGap", "columnGap"] },
  { name: "双卡子卡 .ov-card", sel: ".ov-pair > .ov-card", props: ["flexGrow", "flexBasis", "minHeight"] },
  { name: "内容区 .content", sel: ".content", props: ["paddingBottom"] },
  { name: "底栏 .side", sel: ".side", props: ["position", "height"] },
];
const roleSnapshot = (roles) => {
  const out = [];
  for (const r of roles) {
    const el = document.querySelector(r.sel);
    if (!el) { out.push({ name: r.name, missing: true }); continue; }
    const s = getComputedStyle(el);
    const vals = {};
    for (const p of r.props) vals[p] = s[p];
    out.push({ name: r.name, vals });
  }
  return out;
};

const scroller = () => {
  const v = document.querySelector(".view.active") || document.body;
  for (let a = v; a; a = a.parentElement) {
    const s = getComputedStyle(a);
    if ((s.overflowY === "auto" || s.overflowY === "scroll") && a.scrollHeight > a.clientHeight + 1) return a;
  }
  return document.scrollingElement;
};

(async () => {
  const arg = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, "").split("=")));
  const only = arg.one ? Number(arg.one) : null;
  const mutate = arg.mutate || null;
  const browser = await launch();

  const violations = [];
  const r6 = { opened: 0, items: 0 };
  let runs = 0, audited = 0;

  const scanAt = async (page, frac) => {
    await page.evaluate(f => {
      const sc = (() => {
        const view = document.querySelector(".view.active") || document.body;
        for (let x = view; x; x = x.parentElement) {
          const s = getComputedStyle(x);
          if ((s.overflowY === "auto" || s.overflowY === "scroll") && x.scrollHeight > x.clientHeight + 1) return x;
        }
        return document.scrollingElement;
      })();
      sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) * f);
      window.scrollTo(0, Math.round((document.scrollingElement.scrollHeight - innerHeight) * f));
    }, frac);
    // 滚一次可能因为图片/字体/内容回流让文档变高，再滚一次才真正到底（否则量到的是中途位置）
    await page.waitForTimeout(90);
    await page.evaluate(f => {
      const sc = document.scrollingElement;
      sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) * f);
      window.scrollTo(0, Math.round((sc.scrollHeight - innerHeight) * f));
    }, frac);
    await page.waitForTimeout(90);
    audited++;
    return page.evaluate(audit, {
      cardSel: "#app .card, #app .ov-card, .login-card",
      textSel: "#app *, .side *, .cmdbar *",
      furnSel: ".side, .cmdbar, .mnav, #navMobile",
      boxSel: "#app *",
      freeSel: FREE_SEL,
      edge: frac === 0 ? "top" : "bottom",
    });
  };

  /* 一屏的最终结论：R1/R2/R4 与滚动位置无关（取 0）；R3 顶边取 0、底边取最大值，
     两处都是「内容能到的极限位置」，各自独立成立即红。 */
  const reduceView = (per) => {
    const out = per[0].filter(x => x.rule !== "R3");
    out.push(...per[0].filter(x => x.rule === "R3"), ...per[1].filter(x => x.rule === "R3"));
    return out;
  };

  const vps = VIEWPORTS.filter(v => !only || v.w === only);
  const roleDiffs = [];
  /* 反证模式不跑全矩阵：反证要证明的是「这条规则能红」，
     跑 480 次审计只会让一次反证等上一刻钟，还会把内存耗在前面的页面上。 */
  if (!mutate) {
  for (const skin of SKINS) {
    for (const vp of vps) {
      const page = await browser.newPage({ viewport: { width: vp.w, height: vp.h }, isMobile: vp.mobile, hasTouch: vp.mobile });
      await page.addInitScript(s => localStorage.setItem("triune_skin", s), skin);
      await page.goto(DEMO);
      await page.waitForTimeout(900);
      runs++;
      const views = await page.evaluate(() => [...document.querySelectorAll(".view")].map(v => v.id.replace(/^v-/, "")));
      for (const v of views) {
        await page.evaluate(x => { try { goto(x, null, false); } catch (e) {} }, v);
        await page.waitForTimeout(260);
        const per = {};
        for (const frac of [0, 1]) per[frac] = await scanAt(page, frac);
        for (const x of reduceView(per)) violations.push(Object.assign({ skin, vp: vp.w + "x" + vp.h, view: v }, x));
        /* 浮层只跟「点开以后」有关，与滚动位置无关：每页开一次就够。
           页内分段（入站 / 用户）各审一次：后一段的表格在 DOM 里但在 hidden 里，
           不切过去就永远审不到——「用户」表的「更多」正是这条缺陷的另一个现场。 */
        const sects = await page.evaluate(() =>
          [...document.querySelectorAll(".view.active [data-vsec-go]")].map(b => b.dataset.vsecGo));
        const passes = (sects.length ? sects : [null]);
        for (const sect of passes) {
          if (sect) {
            await page.evaluate(v => {
              const b = document.querySelector(`.view.active [data-vsec-go="${v}"]`);
              if (b) b.click();
            }, sect);
            await page.waitForTimeout(240);
          }
          const menus = await page.evaluate(menuAudit);
          const st = await page.evaluate(() => window.__r6 || { opened: 0, items: 0 });
          r6.opened += st.opened; r6.items += st.items;
          for (const x of menus) violations.push(Object.assign({ skin, vp: vp.w + "x" + vp.h, view: sect ? v + "/" + sect : v }, x));
        }
      }
      await page.close();
    }
  }

  /* R5：稿机同角色解析值。稿目录不入库（design/v2 在 .gitignore 里），
     CI 上没有稿可比——这时必须显式 SKIP 并写清原因，不许静默当成通过；
     发布前本地必须跑出 0 差异。 */
  const draftOnDisk = fs.existsSync(path.resolve(__dirname, "..", "design", "v2", "panel.html"));
  if (!draftOnDisk) console.log("SKIP R5 稿机角色：design/v2/panel.html 不在工作区（不入库），本机发布前必须跑出 0 差异");
  for (const skin of (draftOnDisk ? SKINS : [])) {
    for (const vp of vps) {
      const ctxs = [{ tag: "机", url: DEMO, boot: true }, { tag: "稿", url: DRAFT, boot: false }];
      const snaps = {};
      for (const c of ctxs) {
        const page = await browser.newPage({ viewport: { width: vp.w, height: vp.h }, isMobile: vp.mobile, hasTouch: vp.mobile });
        await page.addInitScript(s => localStorage.setItem("triune_skin", s), skin);
        await page.goto(c.url);
        await page.waitForTimeout(700);
        if (!c.boot) await page.evaluate(() => { try { showApp(); } catch (e) {} }).catch(() => {});
        await page.waitForTimeout(400);
        snaps[c.tag] = await page.evaluate(roleSnapshot, ROLES);
        await page.close();
      }
      for (let i = 0; i < ROLES.length; i++) {
        const a = snaps["机"][i], b = snaps["稿"][i];
        // 角色缺失也算差异：稿里没有这个角色 = 无判据可对，不许静默跳过
        if (!a || a.missing) { roleDiffs.push({ skin, vp: vp.w, role: ROLES[i].name, prop: "(机侧缺角色)", mine: "-", draft: "-" }); continue; }
        if (!b || b.missing) { roleDiffs.push({ skin, vp: vp.w, role: ROLES[i].name, prop: "(稿侧缺角色)", mine: "-", draft: "-" }); continue; }
        for (const p of ROLES[i].props) {
          const va = a.vals[p], vb = b.vals[p];
          const na = parseFloat(va), nb = parseFloat(vb);
          const numeric = !isNaN(na) && !isNaN(nb) && /px$/.test(va) && /px$/.test(vb);
          const same = numeric ? Math.abs(na - nb) <= 1 : String(va) === String(vb);
          if (!same) roleDiffs.push({ skin, vp: vp.w, role: ROLES[i].name, prop: p, mine: va, draft: vb });
        }
      }
    }
  }

  }

  /* ---- 反证：注入已知缺陷，规则必须红 ---- */
  const MUTATIONS = {
    R1: { why: "双卡容器与子卡都改回 flex:1 1 0（v3.2.6 的原状）", css: "@media (max-width:880px){.ov-pair{flex:1 1 0 !important}.ov-pair>.ov-card,.ov-pair.pair-empty>.ov-card{flex:1 1 0 !important;min-height:220px !important}}", rule: "R1" },
    R2: { why: "概览卡改成 overflow:hidden 且限高 180，内容超出即被吞掉", css: "#v-overview .ov-card{overflow:hidden !important;max-height:180px !important}", rule: "R2" },
    R3: { why: "内容区不再给底栏让出下距（v3.2.6 前的状态），末行滚到底也压在栏下", css: "@media (max-width:880px){.content{padding-bottom:0 !important}}", rule: "R3" },
    R4: { why: "给双卡容器加 gap，再给第二张卡加 margin-top，制造双来源间距", css: ".ov-pair{gap:20px !important}.ov-pair>.ov-card+.ov-card{margin-top:12px !important}", rule: "R4" },
  };

  if (mutate) {
    const ids = mutate === "all" ? Object.keys(MUTATIONS).concat(["R5", "R6"]) : [mutate];
    let bad = 0;
    for (const id of ids) {
      if (id === "R5") {
        /* 稿机角色判据的反证：把机侧双卡 gap 改成 44，稿仍是 20。
           数值必须能分出差异，否则「对稿一致」只是没在比。 */
        const mp = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        await mp.goto(DEMO); await mp.waitForTimeout(700);
        await mp.addStyleTag({ content: ".ov-pair{gap:44px !important}" });
        await mp.evaluate(() => { try { goto("overview", null, false); } catch (e) {} });
        await mp.waitForTimeout(300);
        const mine = await mp.evaluate(roleSnapshot, ROLES);
        const dp = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        await dp.goto(DRAFT); await dp.waitForTimeout(700);
        await dp.evaluate(() => { try { showApp(); } catch (e) {} });
        await dp.waitForTimeout(300);
        const draft = await dp.evaluate(roleSnapshot, ROLES);
        let diffs = 0;
        for (let i = 0; i < ROLES.length; i++) {
          if (!mine[i] || !draft[i] || mine[i].missing || draft[i].missing) continue;
          for (const pr of ROLES[i].props) if (String(mine[i].vals[pr]) !== String(draft[i].vals[pr])) diffs++;
        }
        const ok5 = diffs > 0;
        if (!ok5) bad++;
        console.log(`${ok5 ? "RED " : "GREEN"} 反证 R5（机侧双卡 gap 改 44、稿仍是 20）→ ${diffs} 项差异${ok5 ? "" : "  ⚠ 判据抓不住，属假绿"}`);
        await mp.close(); await dp.close();
        continue;
      }
      if (id === "R6") {
        /* 两条子场景，各自都必须红：
           ① 面板被塞回 td（v3.2.8 的真实结构）——祖先裁切；
           ② 面板加 pointer-events:none——看得见点不中。 */
        const cases = [
          { why: "面板塞回操作格（v3.2.8 的结构）", css: null, reparent: true, want: "面板被祖先裁切" },
          { why: "面板 pointer-events:none（看得见点不中）", css: "#pop-menu{pointer-events:none !important}", reparent: false, want: "动作点不中" },
        ];
        for (const c of cases) {
          const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
          await page.goto(DEMO); await page.waitForTimeout(800);
          await page.evaluate(() => { try { goto("inbounds", null, false); } catch (e) {} });
          await page.waitForTimeout(400);
          if (c.css) await page.addStyleTag({ content: c.css });
          if (c.reparent) {
            await page.evaluate(() => {
              const mo = new MutationObserver(() => {
                const l = document.querySelector("#pop-menu");
                const td = document.querySelector("#ibtbody td.ib-acts");
                if (l && td && l.classList.contains("on") && l.parentElement !== td) td.appendChild(l);
              });
              mo.observe(document.body, { subtree: true, attributes: true, childList: true });
            });
          }
          const hits = (await page.evaluate(menuAudit)).filter(v => v.why === c.want);
          const ok = hits.length > 0;
          if (!ok) bad++;
          console.log(`${ok ? "RED " : "GREEN"} 反证 R6（${c.why}）→ ${hits.length} 条「${c.want}」${ok ? "" : "  ⚠ 判据抓不住，属假绿"}`);
          await page.close();
        }
        continue;
      }
      const m = MUTATIONS[id];
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await page.goto(DEMO);
      await page.waitForTimeout(800);
      await page.addStyleTag({ content: m.css });
      await page.evaluate(() => { try { goto("overview", null, false); } catch (e) {} });
      await page.waitForTimeout(400);
      const per = { 0: await scanAt(page, 0), 1: await scanAt(page, 1) };
      const hit = reduceView(per).filter(v => v.rule === m.rule);
      const ok = hit.length > 0;
      if (!ok) bad++;
      console.log(`${ok ? "RED " : "GREEN"} 反证 ${m.rule}（${m.why}）→ ${hit.length} 条命中${ok ? "" : "  ⚠ 判据抓不住，属假绿"}`);
      await page.close();
    }
    await browser.close();
    process.exit(bad ? 1 : 0);
  }

  /* ---- 报告 ---- */
  const byRule = {};
  for (const v of violations) (byRule[v.rule] = byRule[v.rule] || []).push(v);
  console.log(`\n扫描：${runs} 个上下文 × 全部页面 × 2 个滚动位置 = ${audited} 次审计（浮层另计）`);
  for (const rule of ["R1", "R2", "R3", "R4", "R6"]) {
    const list = byRule[rule] || [];
    console.log(`\n${rule}  违规 ${list.length}`);
    const seen = new Set();
    for (const v of list) {
      const key = rule + "|" + v.view + "|" + v.where;
      if (seen.has(key)) continue;
      seen.add(key);
      console.log(`  ✗ ${v.view} ${v.skin} ${v.vp}  ${v.where}  ${JSON.stringify(Object.assign({}, v, { rule: undefined, where: undefined, view: undefined, skin: undefined, vp: undefined }))}`);
      if (seen.size >= 12) { console.log(`  …另有 ${list.length - seen.size} 条`); break; }
    }
  }
  console.log(`\nR6 打开菜单 ${r6.opened} 次 / 命中测试 ${r6.items} 个动作`);
  console.log(`\nR5  稿机角色差异 ${roleDiffs.length}`);
  for (const d of roleDiffs.slice(0, 12)) console.log(`  ✗ ${d.role} ${d.prop} 机=${d.mine} 稿=${d.draft}  ${d.skin} ${d.vp}`);

  const report = { runs, audited, violations, roleDiffs };
  const outDir = path.resolve(__dirname, "out");
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir);
  fs.writeFileSync(path.join(outDir, "geometry.json"), JSON.stringify(report, null, 1));
  console.log(`\n报告：${path.join(outDir, "geometry.json")}`);
  const total = violations.length + roleDiffs.length;
  console.log(`合计 ${total} 处`);
  await browser.close();
  process.exit(total ? 1 : 0);
})();
