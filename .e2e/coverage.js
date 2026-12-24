/* 元素—判据归属表（覆盖审计，不是又一条断言）
 *
 * 为什么要有这一层：几何六族（geometry.js）量的是「结构关系成立不成立」，
 * 但它只量自己知道该量的对象。漏掉的不是阈值，是**对象**——
 * 一个控件只要没被任何判据点名，它错了也没人报（v3.3.0 的入站「更多」
 * 压住启用开关、状态列只读胶囊冒充控件，都是这种漏法：六族全绿）。
 *
 * 所以这份脚本不问「这条规则过不过」，只问一件事：
 *   这个页面上每一个**要人去点、要人去看、要被文案指路**的东西，
 *   归属到哪一条判据？为什么是那一条？
 * 归属不上来的，就是覆盖缺口本身——先列出来，再决定补判据还是补实现。
 *
 * 归属表在 coverage-registry.json，一条一项，必带：
 *   rule    判据编号（只允许 RULES 里登记过的，不许临时起名）
 *   where   这条判据在哪里被执行（至少一处可指名的检查，不许写「人工看」）
 * 写不出 where 的，就不是判据，只是愿望——脚本会把它判成未归属。
 *
 * 用法：
 *   node .e2e/coverage.js                 # 三页试点，只报告
 *   node .e2e/coverage.js --gate          # 未归属即失败（进预检用）
 *   node .e2e/coverage.js --view=settings # 只跑一页
 *   node .e2e/coverage.js --list          # 打印全部候选与现状，便于填表
 */
const { launch, evalStable } = require("./browser");
const path = require("path");
const fs = require("fs");

const DEMO = "file://" + path.resolve(__dirname, "..", "demo.html") + "#demo";
const REGISTRY = path.resolve(__dirname, "coverage-registry.json");

/* 判据词表：只允许这些编号。每一条都对应一个真在跑的东西，
 * 新编号必须同时落地实现，否则它就是「乱写」。 */
const RULES = {
  R1: "自容：卡片内容落在自己的内边框内（geometry.js R1）",
  R2: "裁切链：被裁掉的内容必须能滚到（geometry.js R2）",
  R3: "固定件不压字（geometry.js R3）",
  R4: "间距等于容器声明的 gap（geometry.js R4）",
  R5: "稿机同角色同值（geometry.js R5）",
  R6: "浮层整块可见且每个动作用命中测试点得中（geometry.js R6）",
  C1: "可点即改：状态位是对应开关控件，不是只读标签（webui TestInboundStatusIsAControl）",
  C2: "指路可达：文案里写的入口在侧栏真实存在（webui TestNavPathCopyMatchesSidebar）",
  C3: "点下去有结果：动作要么生效要么给出原因（api 动作测试 + e2e action-parity）",
  C6: "窄档触控目标不小于 40×40（e2e mobile-audit）",
  C4: "分段切换：点页签必须真的换内容，选中态与内容一一对应（coverage.js probeSections）",
  C5: "输入控件有可访问名：aria-label / label[for] 指向自己 / 祖先 label 带字（coverage.js probeFormNames）",
  /* L 组：元素族的「形态与语义」判据。由 .e2e/layout-check.js 执行，
     每条都有一条 --self-test 注入证明能红。 */
  L1: "标签关联有效：label[for] 指向真实存在的表单控件（layout-check.js L1）",
  L2: "标签不承载说明：设置页标签文字 ≤16 字（layout-check.js L2）",
  L3: "标签与控件同轴：文字左缘对控件外框 ±1px（layout-check.js L3）",
  L4: "状态徽标语义色唯一映射（layout-check.js L4）",
  L5: "徽标不靠底色单独表意且文字对比 ≥3:1（layout-check.js L5）",
  L6: "身份徽标只用中性面（layout-check.js L6）",
  L7: "数字角标所在列有表头指路（layout-check.js L7）",
  L8: "相邻数字角标之间有分隔 ≥4px（layout-check.js L8）",
  L9: "说明徽标与说明对象同行（layout-check.js L9）",
  L10: "说明徽标悬停与聚焦都能出气泡且不遮挡（layout-check.js L10）",
  L11: "展开器点下去有结果：aria 与内容同时成立（layout-check.js L11）",
};

/* ready：这一页「有数据可看」的判据。
 * 不等它，采到的是骨架屏——候选自然是 8 项而不是几十项，未归属清单也就假了。 */
const VIEWS = [
  { key: "inbounds", name: "入站与用户", ready: "#ibtbody tr" },
  { key: "overview", name: "概览", ready: "#ov_stats" },
  { key: "settings", name: "设置", ready: ".nv" },
];

/* 页面里采集候选。候选口径写死在这里，不靠「看到什么算什么」：
 *  - 控件：所有原生可聚焦/可点元素，外加 role/tabindex 伪造的按钮；
 *  - 状态：状态型元素的容器（徽标、胶囊、aria-live 播报位）；
 *  - 指路：带「→」的叶子文案——它承诺了一个可以走到的入口。 */
const collect = (viewKey) => {
  const root = document.getElementById("v-" + viewKey);
  if (!root) return { error: "找不到 #v-" + viewKey };
  const cs = (el) => getComputedStyle(el);
  const vis = (el) => {
    const s = cs(el);
    if (s.display === "none" || s.visibility === "hidden" || parseFloat(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };
  const norm = (t) => (t || "").trim().replace(/\s+/g, " ").slice(0, 14);
  const keyOf = (el) => {
    const act = el.getAttribute("data-act");
    if (act) return "act:" + act;
    const del = el.getAttribute("data-el");
    if (del) return "el:" + del;
    const ds = el.getAttribute("data-vsec-go") || el.getAttribute("data-sect");
    if (ds) return "sect:" + ds;
    const dv = el.getAttribute("data-v");
    if (dv) return "v:" + dv;
    if (el.id) return "id:" + el.id;
    const cls = (typeof el.className === "string" ? el.className : "")
      .trim().split(/\s+/).filter(Boolean).slice(0, 2).sort().join(".");
    return el.tagName.toLowerCase() + (cls ? "." + cls : "") + "[" + norm(el.innerText || el.value || "") + "]";
  };
  const out = [];
  const seen = new Map();
  const add = (kind, el) => {
    if (!vis(el)) return;
    const k = keyOf(el);
    const row = seen.get(k);
    if (row) { row.n++; return; }
    const r = { kind, key: k, text: norm(el.innerText || el.value || el.getAttribute("aria-label") || ""), n: 1 };
    seen.set(k, r);
    out.push(r);
  };

  // 1) 控件
  root.querySelectorAll('button, a[href], input, select, textarea, summary, [role="button"], [tabindex]:not([tabindex="-1"]), label[for]')
    .forEach((el) => add("control", el));
  // 2) 状态位
  root.querySelectorAll('.badge, .chip, .pill, [role="status"], [aria-live]')
    .forEach((el) => {
      // 状态位里已经装成开关的，按控件算过了，不重复登记
      if (el.querySelector("input,button,[role=button]")) return;
      if (el.closest("button,label.sw")) return;
      add("status", el);
    });
  // 3) 指路文案
  root.querySelectorAll("*").forEach((el) => {
    if (el.children.length) return;
    const t = el.textContent || "";
    if (t.indexOf("→") < 0) return;
    add("pathcopy", el);
  });
  return { rows: out };
};


/* 分段一致（C4）：页签是「承诺切内容」的控件。
 * 只断言「点完有没有 on 类」不够——v3.3.0 的「更多」就是这么漏的：类加上了，
 * 面板却压在别的东西下面。所以这里同时读三件事：
 *   1) 点完这个页签自己 aria-selected=true，同组其他为 false；
 *   2) 与它 data-vsect/data-sect 对应的卡片可见，同页其他分段的卡片不可见；
 *   3) 段的容器至少有一个可见卡片（否则就是「点出一片空白」）。
 * 全组点一遍后回到第一个页签，避免把页面留在中间态影响后面的采集。 */
const probeSections = (viewKey) => {
  const root = document.getElementById("v-" + viewKey);
  const out = [];
  const vis = (el) => {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };
  const groups = [...root.querySelectorAll('[role="tablist"]')];
  for (const g of groups) {
    const tabs = [...g.querySelectorAll("button")];
    if (!tabs.length) continue;
    // 只认「卡片」：设置页的侧栏页签按钮自己也带 data-sect，按属性一网打尽会把页签按钮
    // 当成被切换的卡片（第一版就是这么误报的）。
    const sectAttr = root.querySelector(".card[data-vsect]") ? "data-vsect"
      : root.querySelector(".card[data-sect]") ? "data-sect" : null;
    for (const b of tabs) {
      const want = b.dataset.vsecGo || b.dataset.sect;
      b.click();
      const onCount = tabs.filter((x) => x.classList.contains("on") || x.getAttribute("aria-selected") === "true").length;
      if (onCount !== 1) out.push(`页签「${(b.textContent || "").trim()}」点完有 ${onCount} 个选中态`);
      if (want && sectAttr) {
        const cards = [...root.querySelectorAll(`.card[${sectAttr}]`)];
        const shown = cards.filter(vis);
        const wrong = shown.filter((c) => c.getAttribute(sectAttr) !== want);
        if (wrong.length) out.push(`页签「${(b.textContent || "").trim()}」点完还留着别的分段：${wrong.map((c) => c.id || c.className).join(",")}`);
        if (!shown.some((c) => c.getAttribute(sectAttr) === want)) out.push(`页签「${(b.textContent || "").trim()}」点完对应分段没有内容`);
      }
    }
    tabs[0].click();
  }
  return out;
};

/* 输入控件可访问名（C5）：看不见名字的输入框，等于让人猜这一格要填什么。
 * 「有名字」的三种合法来源：aria-label、label[for=本控件 id]、祖先 <label> 带字。
 * 另外查一遍悬空 label[for]：指向不存在的 id，屏幕阅读器和点标签都不知所措。 */
const probeFormNames = (viewKey) => {
  const root = document.getElementById("v-" + viewKey);
  const out = [];
  const vis = (el) => {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0.5 && r.height > 0.5;
  };
  const named = (el) => {
    if ((el.getAttribute("aria-label") || "").trim()) return true;
    if ((el.getAttribute("aria-labelledby") || "").trim()) return true;
    if (el.id && root.querySelector(`label[for="${el.id}"]`)) {
      const l = root.querySelector(`label[for="${el.id}"]`);
      if ((l.textContent || "").trim()) return true;
    }
    const up = el.closest("label");
    if (up && (up.textContent || "").trim()) return true;
    return false;
  };
  root.querySelectorAll("input:not([type=hidden]), select, textarea").forEach((el) => {
    if (!vis(el)) return;
    if (!named(el)) {
      const id = el.id || el.name || el.type;
      out.push(`输入控件 #${id} 没有可访问名`);
    }
  });
  root.querySelectorAll("label[for]").forEach((l) => {
    const id = l.getAttribute("for");
    if (!document.getElementById(id)) out.push(`label 指向了不存在的 #${id}（「${(l.textContent || "").trim()}」）`);
  });
  return out;
};

(async () => {
  const argv = process.argv.slice(2);
  const gate = argv.includes("--gate");
  const listAll = argv.includes("--list");
  const only = (argv.find((a) => a.startsWith("--view=")) || "").split("=")[1];
  const registry = fs.existsSync(REGISTRY) ? JSON.parse(fs.readFileSync(REGISTRY, "utf8")) : {};

  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(DEMO, { waitUntil: "load" });
  await evalStable(page, () => {
    // demo 数据是同步注入的，等它把第一屏画完
    if (typeof window.goto !== "function") throw new Error("demo 没加载出来（window.goto 不存在）");
  });

  const views = only ? VIEWS.filter((v) => v.key === only) : VIEWS;
  const report = [];
  let unassigned = 0;
  for (const v of views) {
    await evalStable(page, (k) => window.goto(k), v.key);
    if (v.ready) {
      try {
        await page.waitForSelector(v.ready, { state: "attached", timeout: 4000 });
      } catch (e) {
        report.push({ view: v, error: `等待就绪选择器 ${v.ready} 超时：这一页没画出内容` });
        continue;
      }
    }
    await page.waitForTimeout(150);
    const got = await evalStable(page, collect, v.key);
    if (got.error) {
      report.push({ view: v, error: got.error });
      continue;
    }
    const violations = [];
    for (const [rule, fn] of [["C4", probeSections], ["C5", probeFormNames]]) {
      const bad = await evalStable(page, fn, v.key);
      for (const b of bad) violations.push({ rule, msg: b });
    }
    const reg = Object.fromEntries(Object.entries(registry[v.key] || {}).filter(([k]) => !k.startsWith("_")));
    const rows = got.rows.map((r) => {
      const e = reg[r.key];
      const ok = !!(e && RULES[e.rule] && e.where);
      if (!ok) unassigned++;
      return Object.assign({}, r, { rule: e && e.rule, where: e && e.where, ok });
    });
    // 表里登记了、页面上没出现：说明这条判据点在别处，也不是问题，
    // 但打出来能防止「表格腐化成许愿池」。
    const stray = Object.keys(reg).filter((k) => !got.rows.some((r) => r.key === k));
    report.push({ view: v, rows, stray, violations });
  }
  await browser.close();

  const KIND = { control: "控件", status: "状态", pathcopy: "指路" };
  for (const r of report) {
    if (r.error) { console.log(`\n== ${r.view.name} ==  ${r.error}`); continue; }
    const total = r.rows.length;
    const bad = r.rows.filter((x) => !x.ok);
    console.log(`\n== ${r.view.name} ==  候选 ${total} 项，已归属 ${total - bad.length}，未归属 ${bad.length}`);
    for (const x of r.violations) console.log(`  [违规 ${x.rule}] ${x.msg}`);
    for (const x of bad) console.log(`  [未归属] ${KIND[x.kind]} ${x.key}${x.text ? "  「" + x.text + "」" : ""}${x.n > 1 ? " ×" + x.n : ""}`);
    if (listAll) for (const x of r.rows.filter((y) => y.ok)) console.log(`  [${x.rule}] ${KIND[x.kind]} ${x.key}`);
    if (r.stray.length) console.log(`  [表内多余] ${r.stray.join(" / ")}`);
  }
  const viol = report.reduce((n, r) => n + ((r.violations || []).length), 0);
  console.log(`\n合计未归属 ${unassigned} 项，判据违规 ${viol} 项`);
  if (gate && (unassigned > 0 || viol > 0)) process.exit(1);
})().catch((e) => { console.error(e); process.exit(2); });
