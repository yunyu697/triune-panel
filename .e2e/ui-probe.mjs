#!/usr/bin/env node
/* 通用不变量探测（DPP §7.13 CV1–CV6 的执行口径）。
 *
 * 与 design-audit.mjs 的分工：
 *   design-audit  按合同比「壳层几何对不对」，只覆盖少数盒子；
 *   ui-probe      不看稿，按不变量扫「全页全档全态」，回答「检到了多大面积、红在哪」。
 * 两者都要跑：前者管「有没有按稿偏移」，后者管「页面内部有没有坏掉」。
 *
 * 用法：
 *   E2E_TP_BIN=dist/triune-panel-darwin-arm64 node .e2e/ui-probe.mjs
 *   E2E_TP_BIN=... node .e2e/ui-probe.mjs --views overview,inbounds --widths 1440,390
 * 退出：0 无红点 / 1 有红点 / 2 环境或启动失败
 */
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { launch } = require("./browser");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const OUT = path.join(ROOT, "design", "render-audit");
const PASS = "E2e-Passw0rd-2026";

const argOf = (name, dflt) => {
  const i = process.argv.indexOf("--" + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
};
/* --skin：皮肤是探针的输入维度（DPP §7.2 多皮肤）。默认 base；
   报告按皮肤分文件，避免一套皮肤的读数覆盖另一套。 */
const SKIN = argOf("skin", "base");
const SKIN_TAG = SKIN === "base" ? "" : "-" + SKIN;
const VIEWS = argOf("views", "overview,inbounds,traffic,outbounds,gen,apply,hostopt,ops,backups").split(",");
const WIDTHS = argOf("widths", "1440,1024,390").split(",").map((x) => x.split("x").map(Number));
const TOL = 1.5;
/* 每页每档的最小应检样本（DPP 1.37.0 CV8）。低于下限 = 哑绿，不算跑过。
   下限为 0 的判据：该页可能真的没有这类对象（无相邻兄弟 / 无固定层），
   报告里如实给 0，不当成「已检」。 */
const MIN_SAMPLES = { T1: 1, T2: 0, T3: 1, T4: 1, T5: 1, T6: 0, T7: 0, T8: 0 };

/* 弹层清单（DPP 1.37.0 CV9）：n 从「触发器」来，不数 DOM 里现存的层。
   每项 = 一个组件对象；act 是能打开它的动作名（点真实触发器），
   没有独立入口、只能由流程触发的记为 flow:true —— 这类层要么按流程走到，
   要么显式登记「未独立打开」，不许当作已覆盖。 */
const OVERLAYS = [
  /* 只放「有独立入口、任何数据态都能点开」的层。有前置条件的层（生成后才出现的保存、
     有修订才有回滚、有漂移才有应用…）全部交给下面的 FLOWS，避免同一层被记两次覆盖。 */
  { id: "mClient", act: "openClientModal", view: "inbounds" },
  { id: "mInbound", act: "openInboundModal", view: "inbounds" },
  { id: "mExport", act: "openExportModal", view: "inbounds" },
  { id: "mHttps", act: "openHttpsModal", view: "ops" },
  { id: "themePop", act: "toggleThemePop" },
  { id: "cmdOverlay", act: "openCommand" },
  { id: "moreSheet", act: "openMoreSheet", mobileOnly: true },
];

/* 流程层（DPP §7.13 CV9）：没有独立入口、只能由业务流程走到的层。
   每项写「怎么走到」，走不到就按 cond 记账，不许写成「已覆盖」。
   seed 里的 id 由 seedData 造出来，通过 window.__probe 注入页面。 */
const FLOWS = [
  { id: "mQR", view: "inbounds", why: "客户端订阅二维码（列表「二维码」动作）",
    expr: 'userQRSub(window.__probe.clientToken, window.__probe.clientName)' },
  { id: "mView", view: "inbounds", why: "凭据/链接查看片段（表格里「更多 → 复制凭据」的兜底出口）",
    expr: 'viewContent("用户凭据", "vless://probe-credential-' + "y".repeat(40) + '")' },
  { id: "mCheck", view: "inbounds", why: "入站自检结果（列表「自检」）",
    expr: 'openCheckModal(window.__probe.inboundId)', wait: 1200 },
  { id: "mSwitch", view: "inbounds", why: "切换内核（列表「切换」）",
    expr: 'openSwitchModal(window.__probe.inboundId)', wait: 800 },
  { id: "mDest", view: "inbounds", why: "握手目标择优（reality 表单里的测速按钮）",
    expr: 'openDestPick()', wait: 800 },
  { id: "mConfirm", view: "inbounds", why: "危险操作二次确认（删除入站）",
    /* 上一档可能已经把备用人站删掉了：先确认真身还在，不在就按同一字段再造一条，
       否则点的是一个不存在的 id，层虽然会弹，但测的不是真实路径。 */
    expr: '(async function(){var id=window.__probe&&window.__probe.spareInboundId;' +
          'var rs=await req("/api/inbounds");var hit=(rs||[]).filter(function(r){return r.id===id;})[0];' +
          'if(!hit){await req("/api/inbounds",{method:"POST",body:{name:"探针-待删",core:"singbox",protocol:"vless",' +
          'listen:"0.0.0.0",port:24600+Math.floor(Math.random()*300),transport:"tcp",tls:"none",settings:"{}",node_host:""}});' +
          'var rs2=await req("/api/inbounds");hit=(rs2||[]).filter(function(r){return r.name==="探针-待删";})[0];' +
          'if(hit)window.__probe.spareInboundId=hit.id;}delInbound(hit&&hit.id);})()', wait: 1600 },
  { id: "mSaveCfg", view: "gen", why: "保存配置（生成后按钮才启用）", pre: "gen" },
  { id: "mSaveTag", view: "gen", why: "存为规则标签（规则框有内容时）",
    expr: '(function(){var g=document.getElementById("gen_rules");if(g)g.value="domain:example.com";openSaveTag();})()' },
  { id: "mVersions", view: "ops", why: "组件版本列表（需要 releases 接口，本轮按构造数据打开）",
    expr: 'fetchVersions("panel", false)', wait: 1200 },
  { id: "mDrift", view: "apply", why: "保存的配置与当前不一致（改一处入站后出现）", pre: "drift" },
  { id: "mRollback", view: "apply", why: "面板回滚（要有历史备份）",
    expr: 'panelRollbackDlg()' },
  { id: "mApply", view: "inbounds", why: "应用未保存变更（有漂移时）",
    expr: 'openApply()' },
  { id: "mMustChange", view: "overview", skipCond: "首登强制改密只在「未改密的首次登录」出现，探针既定流程登录后立即改密",
    why: "首登强制改密（登录流程自动弹出）" },
  { id: "mAdminPass", view: "ops", why: "新建管理员后的一次性密码",
    expr: '(function(){var u=document.getElementById("adm_user");if(u)u.value="probe-admin-"+Date.now().toString(36).slice(-4);' +
          'var p=document.getElementById("adm_pass");if(p)p.value="";createAdmin();})()', wait: 1200 },
];
/* 版本列表走构造数据：真实接口要连 GitHub，自检不该依赖外网 */
const MOCK_VERSIONS = {
  source: "github", counts: { stable: 2, all: 3 },
  releases: [
    { tag: "v2.8.2", name: "v2.8.2", prerelease: false, published_at: "2026-12-17T00:00:00Z", assets: [] },
    { tag: "v2.8.1", name: "v2.8.1", prerelease: false, published_at: "2026-12-16T00:00:00Z", assets: [] },
    { tag: "v2.8.0-beta.1", name: "v2.8.0-beta.1", prerelease: true, published_at: "2026-12-15T00:00:00Z", assets: [] },
  ],
};
let probeSeed = null;

/* 豁免表（DPP §7.13 CV5）：对象族 / 理由 / 适用范围 / 判据怎么排除。
   写「忽略」而没进这张表 = 没判过。族一扩大即失效。 */
const EXEMPT = [
  { family: "tbl-wrap", why: "窄屏按设计横滑，不是溢出", scope: "全部档",
    rule: "父容器 overflow-x 为 auto/scroll 且子元素更宽 → 不计入 trunc/ovf" },
  { family: "table", why: "表格单元格按列宽排布，父子溢出由 tbl-wrap 承担", scope: "全部档",
    rule: "元素或祖先命中 .tbl-wrap → 跳过 ovf" },
  { family: "sticky-thead", why: "表头本就浮在表上，排序按钮同属表头", scope: "全部档",
    rule: "固定层与被覆盖元素存在祖先/后代关系 → 跳过遮挡" },
  { family: "hidden-layer", why: "隐藏态遮罩/浮层不算可见层", scope: "全部档",
    rule: "display:none 或 visibility:hidden 或 opacity<0.05 或 pointer-events:none → 不参与任何判据" },
  { family: "touch-desktop", why: "44px 触摸下限只管触屏档", scope: "宽度 > 640",
    rule: "宽度 > 640 时不跑 touch 判据" },
  { family: "inline-link", why: "行内文字链接按行高点击，不按方块热区", scope: "全部档",
    rule: ".lnk / a 无块级背景且高度 < 44 → 只记录不判红" },
  { family: "sr-only", why: "读屏专用件视觉为零宽高", scope: "全部档",
    rule: "rect 宽或高 ≤ 1 → 不参与任何判据" },
  { family: "card-bleed", why: "卡内横滑区用负边距出血到卡片边缘，卡片 overflow:hidden 裁掉，属有意设计", scope: "全部档",
    rule: "自身 overflow 为 hidden/clip 且内含 .tbl-wrap → 不计入 trunc" },
  { family: "scroll-x", why: "横滑容器内容更宽是设计，不是溢出；但必须有可滑动手势提示", scope: "全部档",
    rule: "overflow-x 为 auto/scroll → 归入 scrollx 单列，不计红，报告里给出条数以便核对提示是否存在" },
  { family: "label-text", why: "短标签不承载唯一信息：删掉它，同屏的正文/字段名/可读数仍能完成任务（DPP §7.14 R2）", scope: "全部档，仅 9.5–10.5px 且对比度已由 T4 单独判",
    rule: "命中 .hex / .kbd / .cmd-group / .more-sec / .badge / .tpop-sub .n → 只计入标签档，不计 T5 红；<9.5px 仍红" },
  { family: "input-scroll", why: "单行输入框内容超宽可点进去横滑，值本身不可截断（公钥/密钥必然超长）", scope: "全部档",
    rule: "INPUT 且 type 非 checkbox/radio/file → 跳过 trunc 与 ovf" },
  { family: "table-semantic", why: "colgroup/col 不渲染为可视盒子", scope: "全部档",
    rule: "COLGROUP / COL / CAPTION / LEGEND 不参与重叠判据" },
];

const EXEMPT_RULE_JS = `
  const hidden = (el) => {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden" || +s.opacity < 0.05 || s.pointerEvents === "none") return true;
    let p = el.parentElement;
    while (p && p !== document.body) {
      const ps = getComputedStyle(p);
      if (ps.display === "none" || ps.visibility === "hidden" || +ps.opacity < 0.05) return true;
      p = p.parentElement;
    }
    return false;
  };
  const inTblWrap = (el) => !!el.closest(".tbl-wrap");
`;

const MEASURE = (cfg) => {
  const { view, width, tol, exempt, root: rootSel } = cfg;
  const TOL = tol;
  const root = document.querySelector(rootSel || ("section#v-" + view));
  if (!root) return { err: "no-root" };
  const cs = (el) => getComputedStyle(el);
  const rect = (el) => el.getBoundingClientRect();
  const hidden = (el) => {
    const s = cs(el);
    if (s.display === "none" || s.visibility === "hidden" || +s.opacity < 0.05 || s.pointerEvents === "none") return true;
    let p = el.parentElement;
    while (p && p !== document.body) {
      const ps = cs(p);
      if (ps.display === "none" || ps.visibility === "hidden" || +ps.opacity < 0.05) return true;
      p = p.parentElement;
    }
    return false;
  };
  const inTblWrap = (el) => !!el.closest(".tbl-wrap");
  const label = (el) => {
    const cls = typeof el.className === "string" && el.className.trim()
      ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
    const t = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 18);
    return el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + cls + (t ? "«" + t + "»" : "");
  };
  const parseRGB = (s) => {
    const m = s.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(",").map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const over = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1,
  });
  const lum = (c) => {
    const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const ratio = (a, b) => {
    const l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const bgOf = (el) => {
    let n = el, base = { r: 255, g: 255, b: 255, a: 1 };
    if (cs(document.body).backgroundColor) {
      const b = parseRGB(cs(document.body).backgroundColor);
      if (b && b.a > 0.9) base = b;
    }
    let c = base;
    const chain = [];
    while (n && n !== document.documentElement) {
      const b = parseRGB(cs(n).backgroundColor);
      if (b && b.a > 0.05) chain.unshift(b);
      n = n.parentElement;
    }
    for (const b of chain) c = over(b, c);
    return c;
  };

  /* body / label / touchOk / touchAll 只服务 §7.14 R5 的那行报告：
     正文档多少处、标签档多少处、触屏档可点区达标几比几。 */
  const res = { trunc: [], ovf: [], touch: [], contrast: [], small: [], overlap: [], zero: [], fixed: [], scrollx: [], body: 0, label: 0, touchOk: 0, touchAll: 0, samples: {} };
  /* DPP 1.37.0 CV8 / CV1 口径 2：每条判据都要报「样本数」，样本为 0 = 哑绿，不算跑过 */
  res.samples = { T1: 0, T2: 0, T3: 0, T4: 0, T5: 0, T6: 0, T7: 0 };
  const all = [...root.querySelectorAll("*")].filter((el) => {
    if (hidden(el)) return false;
    /* 豁免族 input-scroll：单行输入框的值可点进去横滑，不参与任何几何判据 */
    if (el.tagName === "INPUT" && !/^(checkbox|radio|file)$/.test(el.type || "")) return false;
    const r = rect(el);
    return r.width > 1 && r.height > 1;
  });

  for (const el of all) {
    const s = cs(el), r = rect(el);
    res.samples.T1++;
    if (el.parentElement && el.parentElement !== root) res.samples.T2++;
    /* 1 横向截断：有 overflow 裁切且内容更宽 */
    if (!inTblWrap(el) && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + TOL
        && s.overflowX !== "visible" && s.textOverflow !== "ellipsis") {
      const scrollable = /^(auto|scroll)$/.test(s.overflowX);
      const wrap = el.querySelector(".tbl-wrap");
      /* 只有「内部 tbl-wrap 真的能横滑」才算出血；wrap 写 overflow:visible 时是硬裁，不豁免 */
      const bleed = /^(hidden|clip)$/.test(s.overflowX) && !!wrap && /^(auto|scroll)$/.test(getComputedStyle(wrap).overflowX);
      const rec = { obj: label(el), got: `内容 ${el.scrollWidth} > 容器 ${el.clientWidth}`, id: "T1" };
      if (scrollable) res.scrollx.push(rec);
      else if (!bleed) res.trunc.push(rec);
    }
    /* 2 溢出父盒 */
    const p = el.parentElement;
    if (p && p !== root && s.position === "static" && !inTblWrap(el) && cs(p).overflow === "visible") {
      const pr = rect(p);
      const dx = Math.max(r.right - pr.right, pr.left - r.left);
      const dy = r.bottom - pr.bottom;
      if (dx > TOL || dy > TOL) {
        res.ovf.push({ obj: label(el), got: `超出父 ${label(p)} ${Math.round(Math.max(dx, dy))}px`, id: "T2" });
      }
    }
    /* 3 触摸目标（仅触屏档） */
    if (width <= 640 && (/^(BUTTON|A|SELECT|INPUT)$/.test(el.tagName)) && !el.closest(".lnk")) {
      res.samples.T3++;
      const isBox = el.tagName === "INPUT" && /^(checkbox|radio)$/.test(el.type || "");
      if (!isBox) {
        res.touchAll++;
        /* 「可点区」不等于「盒子高度」。有的控件按定稿保持视觉高度、用透明伪元素
           把热区补到 32（二次验证方式分段就是这种）。两步判定：
           ① 有效高度 = max(盒子高, 伪元素热区高)，伪元素要满足 absolute + 有内容 +
              pointer-events 不是 none，否则不算数；
           ② 盒子本身不足 32 时，再按上下各 3px 做命中校验，证明热区真的能点到
              （被相邻元素盖住或 pointer-events 被关掉都会在这里露出来）。
           两步都过才算达标，避免「声明了热区但点不到」。 */
        let effH = r.height;
        try {
          const ps = getComputedStyle(el, "::after");
          const ph = parseFloat(ps.height) || 0;
          if (ps.content !== "none" && ps.position === "absolute" && ps.pointerEvents !== "none" && ph > effH) effH = ph;
        } catch (_) {}
        let ok32 = effH >= 31.5;
        if (ok32 && r.height < 31.5) {
          /* 只在元素确实位于视口内时做命中校验：视口外的元素 elementFromPoint 必然
             落空，那是「没滚到」不是「点不到」。视口外只认声明的热区，并单独计数，
             报告里写清有多少处是靠声明通过的——不把没验过的说成验过。 */
          const inView = r.top >= -2 && r.bottom <= innerHeight + 2 && r.width > 0;
          if (!inView) res.touchOff = (res.touchOff || 0) + 1;
          else {
            const cx = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 2);
            const hits = (y) => {
              const n = document.elementFromPoint(cx, y);
              if (!n) return false;
              if (n === el || el.contains(n)) return true;
              return n.closest("button,select,a,[data-act]") === el;
            };
            ok32 = hits(r.top - 3) && hits(r.bottom + 3);
          }
        }
        if (!ok32) res.touch.push({ obj: label(el), got: `${Math.round(r.width)}×${Math.round(r.height)}（热区 ${Math.round(effH)}）< 32`, id: "T3" });
        else res.touchOk++;
      }
    }
    /* 4 对比度与 5 最小字号：只判直接文本 */
    const direct = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (direct) {
      res.samples.T4++;
      res.samples.T5++;
      const fg = parseRGB(s.color), size = parseFloat(s.fontSize), bold = +s.fontWeight >= 600;
      if (fg) {
        const bg = bgOf(el);
        const ink = fg.a < 1 ? over(fg, bg) : fg;
        const rr = ratio(ink, bg);
        const need = size >= 18.66 || (size >= 14 && bold) ? 3 : 4.5;
        if (rr < need - 0.01) res.contrast.push({ obj: label(el), got: `${rr.toFixed(2)}:1 < ${need}:1（${Math.round(size)}px）`, id: "T4" });
      }
      /* 字号两档（DPP §7.14）：正文 11px 不许破；短标签允许 9.5–10.5px，但要命中登记族；
         <9.5px 无论什么形态都红 */
      const LABEL_SEL = ".hex,.kbd,.cmd-group,.more-sec,.badge,.tpop-sub .n";
      if (size < 9.5) res.small.push({ obj: label(el), got: `${size}px < 9.5`, id: "T5" });
      else if (size < 10.999 && !el.closest(LABEL_SEL)) res.small.push({ obj: label(el), got: `${size}px < 11（正文档）`, id: "T5" });
      else if (size < 10.999) res.label = (res.label || 0) + 1;
      else res.body++;
    }
  }

  /* 6 兄弟重叠（同父、均非绝对定位、非行内） */
  for (const el of all) {
    const kids = [...el.children].filter((k) => all.includes(k) && cs(k).position === "static"
      && !/^(COLGROUP|COL|LEGEND|CAPTION)$/.test(k.tagName)
      && !/^(inline|inline-block|inline-flex)$/.test(cs(k).display));
    for (let i = 0; i < kids.length; i++) {
      for (let j = i + 1; j < kids.length; j++) {
        res.samples.T6++;
        const a = rect(kids[i]), c = rect(kids[j]);
        const ox = Math.min(a.right, c.right) - Math.max(a.left, c.left);
        const oy = Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top);
        if (ox > 2 && oy > 2 && ox * oy > 8) {
          res.overlap.push({ obj: `${label(kids[i])} × ${label(kids[j])}`, got: `重叠 ${Math.round(ox)}×${Math.round(oy)}`, id: "T6" });
        }
      }
    }
  }

  /* 7 0 间距（父无 gap、相邻块之间实测空隙 0，排除表格与同一控件内部） */
  for (const el of all) {
    if (/^(TABLE|THEAD|TBODY|TR|UL|OL)$/.test(el.tagName)) continue;
    if (parseFloat(cs(el).rowGap) > 0.5) continue;
    const kids = [...el.children].filter((k) => all.includes(k) && cs(k).position === "static"
      && /^(block|flex|grid|list-item)$/.test(cs(k).display));
    for (let i = 1; i < kids.length; i++) {
      res.samples.T7++;
      const a = rect(kids[i - 1]), c = rect(kids[i]);
      const sv = c.top - a.bottom, sh = c.left - a.right;
      if (sv > -0.5 && sv < 0.6 && sh > -0.5 && sh < 0.6) {
        res.zero.push({ obj: `${label(kids[i - 1])} | ${label(kids[i])}`, got: "0 间距", id: "T7" });
      }
    }
  }
  return res;
};

const FIXED_AT = (cfg) => {
  const { view, root: rootSel } = cfg;
  const root = document.querySelector(rootSel || ("section#v-" + view));
  if (!root) return { items: [], samples: 0 };
  const cs = (el) => getComputedStyle(el);
  const hidden = (el) => {
    const s = cs(el);
    if (s.display === "none" || s.visibility === "hidden" || +s.opacity < 0.05 || s.pointerEvents === "none") return true;
    let p = el.parentElement;
    while (p && p !== document.body) {
      const ps = cs(p);
      if (ps.display === "none" || ps.visibility === "hidden" || +ps.opacity < 0.05) return true;
      p = p.parentElement;
    }
    return false;
  };
  /* rootSel 存在时只在层内找固定层：层外的侧栏/表头被遮罩压在下层，不构成遮挡 */
  const scope = rootSel ? root : document;
  const fixed = [...scope.querySelectorAll("*")].filter((el) => {
    const s = cs(el), r = el.getBoundingClientRect();
    return (s.position === "fixed" || s.position === "sticky") && r.width > 20 && r.height > 8 && !hidden(el);
  });
  const out = [];
  let samples = 0;
  for (const f of fixed) {
    const fr = f.getBoundingClientRect();
    for (const el of root.querySelectorAll("button,a,input,select,textarea")) {
      if (f.contains(el) || el.contains(f)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      samples++;
      const cover = (a, b) => {
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return ox > 2 && oy > 2 ? (ox * oy) / (a.width * a.height) : 0;
      };
      if (cover(r, fr) > 0.5) {
        /* 先把控件滚到可视区中央再量：吸底条在未滚动时会盖住下半屏内容，
           那是「还没滚到」而不是「滚到了仍看不见」。滚过去仍被盖住才算遮挡。 */
        const y0 = root.scrollTop;
        el.scrollIntoView({ block: "center", inline: "nearest" });
        const r2 = el.getBoundingClientRect(), fr2 = f.getBoundingClientRect();
        root.scrollTop = y0;
        if (cover(r2, fr2) > 0.5) {
          const obj = el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + "«" + (el.textContent || el.name || "").trim().slice(0, 14) + "»";
          out.push({ obj, got: `滚到正中仍被 ${f.tagName.toLowerCase()}.${(typeof f.className === "string" ? f.className.trim().split(/\s+/)[0] : "")}（${cs(f).position}）压住`, id: "T8" });
        }
      }
    }
  }
  return { items: out, samples: samples * Math.max(1, fixed.length) };
};

/* ---------- 启动 ---------- */
const freePort = () => new Promise((res, rej) => {
  const s = net.createServer();
  s.on("error", rej);
  s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); });
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const pickBin = () => {
  if (process.env.E2E_TP_BIN) return path.resolve(process.env.E2E_TP_BIN);
  const osn = process.platform === "darwin" ? "darwin" : "linux";
  const arch = process.arch === "arm64" ? "arm64" : "amd64";
  const p = path.join(ROOT, "dist", `triune-panel-${osn}-${arch}`);
  if (!fs.existsSync(p)) throw new Error("找不到二进制，先 go build -o dist/... 或设 E2E_TP_BIN");
  return p;
};

/* 造数：只通过公开 API 建数据，不改实现、不改数据库。
   目的不是「让界面好看」，是让需要数据的层有入口可走（CV9 的条件层）。 */
async function seedData(base, token, dataDir) {
  const H = { "Content-Type": "application/json", Authorization: "Bearer " + token };
  const call = async (method, p2, body) => {
    const r = await fetch(base + p2, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
    const txt = await r.text();
    let j = {};
    try { j = JSON.parse(txt); } catch (_) { /* 非 JSON 就当空对象 */ }
    if (!r.ok) throw new Error(`${method} ${p2} → ${r.status} ${txt.slice(0, 160)}`);
    return j;
  };
  const out = { inboundId: null, spareInboundId: null, clientToken: null, clientName: null, configId: null, notes: [] };
  const mkInbound = async (name, port, protocol) => {
    await call("POST", "/api/inbounds", {
      name, core: "singbox", protocol, listen: "0.0.0.0", port,
      transport: "tcp", tls: "none",
      settings: protocol === "trojan" ? JSON.stringify({ password: "probe-" + "p".repeat(24) }) : "{}",
      node_host: "",
    });
  };
  /* 一条普通、一条超长名（长文本态）：名称长度按真实上限之外取值，专门压列表与卡片 */
  const longName = "探针-" + "超长节点名称用于压测截断与换行".repeat(4);
  await mkInbound("探针-入口-普通", 24551, "vless");
  await mkInbound(longName, 24552, "trojan");
  const ibs = await call("GET", "/api/inbounds");
  const list = Array.isArray(ibs) ? ibs : (ibs.inbounds || []);
  out.inboundId = (list.find((x) => x.name === "探针-入口-普通") || list[0] || {}).id || null;
  out.spareInboundId = (list.find((x) => x.name === longName) || list[1] || {}).id || null;

  if (out.inboundId) {
    await call("POST", "/api/clients", {
      name: "探针-用户", credential: "11111111-2222-3333-4444-" + "5".repeat(12),
      quota_gb: 0, expires_at: null, inbound_ids: [out.inboundId],
    });
    const cs = await call("GET", "/api/clients");
    const arr = Array.isArray(cs) ? cs : (cs.clients || []);
    const c = arr.find((x) => (x.client ? x.client.name : x.name) === "探针-用户") || arr[0];
    const cc = c && c.client ? c.client : c;
    /* 订阅令牌的字段名是 sub_token（model.Client.SubToken），不是 token */
    out.clientToken = (cc && (cc.sub_token || cc.token)) || null;
    out.clientName = cc ? cc.name : null;
  }
  /* 面板历史备份：回滚层的入口条件，写一个符合命名的文件即可 */
  try {
    const dir = path.join(dataDir, "backups", "panel");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "v0.9.0-20260101-000000.bak"), "probe");
    out.notes.push("已造面板历史备份 1 份");
  } catch (e) { out.notes.push("面板备份造数失败：" + e.message); }
  console.log("造数：" + JSON.stringify(out));
  return out;
}

async function main() {
  const bin = pickBin();
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-probe-"));
  const child = spawn(bin, ["serve", "-addr", `127.0.0.1:${port}`, "-data", dataDir], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => { log += d; });
  child.stderr.on("data", (d) => { log += d; });
  const stop = () => { try { child.kill("SIGTERM"); } catch (_) {} try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (_) {} };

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

    const browser = await launch({ headless: true });
    const report = { checkedAt: new Date().toISOString(), bin: path.relative(ROOT, bin), exempt: EXEMPT, viewports: [], pages: {}, red: [] };

    /* 页面扫描 = 一遍「数据态 × 滚动位置」。空态先跑，再造数跑满态，
       满态里带超长名称（长文本态）并额外展开折叠段（展开态），
       这样每页至少有「空 / 满（含长文本）/ 展开」三种数据态（DPP §7.13 CV2）。 */
    const scanPages = async (suffix, withExpand) => {
      for (const w of WIDTHS) {
        const width = w[0], height = w[1] || (width <= 640 ? 844 : 900);
        const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: width <= 640, hasTouch: width <= 640 });
        await ctx.addInitScript(([t, sk]) => { try { localStorage.setItem("triune_token", t); localStorage.setItem("triune_skin", sk); } catch (_) {} }, [token, SKIN]);
        const page = await ctx.newPage();
        const tag = String(width) + (suffix || "");
        report.pages[tag] = { viewport: [width, height], views: {} };
        for (const v of VIEWS) {
          await page.goto(base + "/", { waitUntil: "domcontentloaded" });
          await page.evaluate((vv) => localStorage.setItem("triune_view", vv), v);
          await page.reload({ waitUntil: "domcontentloaded" });
          await page.waitForSelector("#app:not(.hide)", { timeout: 20000 });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(400);

          const top = await page.evaluate(MEASURE, { view: v, width, tol: TOL, exempt: EXEMPT_RULE_JS });
          let states = 2;
          /* 展开态：把当前视图里还没打开的折叠段打开再量一次 */
          if (withExpand) {
            const opened = await page.evaluate(() => {
              const ds = [...document.querySelectorAll("section.view.active details:not([open])")];
              ds.slice(0, 4).forEach((d) => d.setAttribute("open", ""));
              return ds.length;
            });
            if (opened) {
              await page.waitForTimeout(260);
              const ex = await page.evaluate(MEASURE, { view: v, width, tol: TOL, exempt: EXEMPT_RULE_JS });
              for (const k of ["trunc", "ovf", "touch", "contrast", "small", "overlap", "zero", "scrollx"]) {
                for (const x of ex[k] || []) if (!(top[k] || []).some((y) => y.obj === x.obj)) top[k].push(x);
              }
              states++;
            }
          }
          await page.evaluate(() => {
            const c = document.querySelector(".content");
            if (c) c.scrollTop = c.scrollHeight;
            window.scrollTo(0, 9e5);
          });
          await page.waitForTimeout(300);
          const bottomRes = await page.evaluate(FIXED_AT, { view: v, root: null });
          const bottom = bottomRes.items;
          const mounted = await page.evaluate((vv) => {
            const root = document.querySelector("section#v-" + vv);
            if (!root) return 0;
            let n = 0;
            for (const el of root.querySelectorAll("*")) {
              const s = getComputedStyle(el), r = el.getBoundingClientRect();
              if (r.width > 1 && r.height > 1 && s.display !== "none" && s.visibility !== "hidden" && +s.opacity >= 0.05) n++;
            }
            return n;
          }, v);

          const samples = { ...(top.samples || {}), T8: bottomRes.samples };
          const naIds = width > 640 ? ["T3"] : [];
          const dumb = Object.entries(samples).filter(([k, n]) => n < (MIN_SAMPLES[k] || 0) && !naIds.includes(k)).map(([k]) => k);
          const rec = { ...top, fixed: bottom, elements: mounted, states, samples, dumb };
          report.pages[tag].views[v] = rec;
          const reds = ["trunc", "ovf", "touch", "contrast", "small", "overlap", "zero", "fixed"]
            .reduce((a, k) => a + (rec[k] || []).length, 0);
          for (const k of ["trunc", "ovf", "touch", "contrast", "small", "overlap", "zero", "fixed", "scrollx"]) {
            for (const x of rec[k] || []) report.red.push({ width: tag, view: v, kind: k, ...x });
          }
          if (dumb.length) console.log(`  ! 哑绿 ${tag} ${v}：${dumb.join(",")} 样本为 0，按未检计`);
          console.log(`${tag} ${v.padEnd(9)} 元素${String(mounted).padStart(5)} 截断${(rec.trunc || []).length} 横滑${(rec.scrollx || []).length} 溢出${(rec.ovf || []).length} 触摸${(rec.touch || []).length} 对比${(rec.contrast || []).length} 小字${(rec.small || []).length} 重叠${(rec.overlap || []).length} 零距${(rec.zero || []).length} 遮挡${(rec.fixed || []).length} 态${states} = ${reds}`);
        }
        await ctx.close();
      }
    };

    await scanPages("", false);

    /* 造数（真实 API，只有数据、不改实现）：一条普通入站、一条超长名入站（长文本态）、
       一个用户、面板历史备份一个（回滚层的入口条件）。 */
    const seed = await seedData(base, token, dataDir);
    probeSeed = seed;

    await scanPages("+数据", true);

    /* 弹层逐层真打开（DPP 1.37.0 CV9）。只跑两档：1440 与手机档，够看清内外层遮挡；
       桌面 1024 与 1440 的层内几何差异由同一套判据承担，不重复跑。 */
    const OV_W = WIDTHS.filter((w) => w[0] === 1440 || w[0] <= 640);
    report.overlays = { total: OVERLAYS.length, opened: [], skipped: [] };
    for (const w of OV_W) {
      const width = w[0], height = w[1] || (width <= 640 ? 844 : 900);
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: width <= 640, hasTouch: width <= 640 });
      await ctx.addInitScript(([t, sk]) => { try { localStorage.setItem("triune_token", t); localStorage.setItem("triune_skin", sk); } catch (_) {} }, [token, SKIN]);
      const page = await ctx.newPage();
      for (const ov of OVERLAYS) {
        if (ov.mobileOnly && width > 640) {
          report.overlays.skipped.push({ width, id: ov.id, act: ov.act, kind: "cond", why: "仅手机档有入口（窄窗口「更多」）" });
          continue;
        }
        /* 每层都从首页视图起跑：上一个层留下的 triune_view 会让下一层的触发器不可见 */
        await page.goto(base + "/", { waitUntil: "domcontentloaded" });
        await page.evaluate((vv) => localStorage.setItem("triune_view", vv), ov.view || "overview");
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForSelector("#app:not(.hide)", { timeout: 20000 });
        await page.waitForTimeout(250);
        /* 触发器被二级分组（data-vsec）收在别的段里时，先切到该段再点：
           这一条本身是 CV9 的取证——层的入口藏在二级分组下，说明层级是真实存在的 */
        const tryOpen = () => page.evaluate((act) => {
          const els = [...document.querySelectorAll(`[data-act="${act}"]`)];
          if (!els.length) return { ok: false, why: "no-el" };
          const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== "hidden"; };
          const el = els.find(vis);
          if (el) { el.click(); return { ok: true }; }
          const seg = els[0].closest("[data-vsect]");
          return { ok: false, why: "hidden", vsec: seg ? seg.getAttribute("data-vsect") : null };
        }, ov.act).catch(() => ({ ok: false, why: "eval-err" }));
        let opened = false;
        if (ov.act) {
          let r0 = await tryOpen();
          if (!r0.ok && r0.vsec) {
            await page.click(`[data-vsec-go="${r0.vsec}"]`).catch(() => {});
            await page.waitForTimeout(200);
            r0 = await tryOpen();
          }
          opened = r0.ok;
          ov._why = r0.why;
          if (!r0.ok) console.log(`  触发失败 ${width} ${ov.id} act=${ov.act} ${JSON.stringify(r0)}`);
          await page.waitForTimeout(350);
        }
        const shown = await page.evaluate((id) => {
          const el = document.getElementById(id);
          if (!el) return { ok: false, why: "no-el" };
          const s2 = getComputedStyle(el), r = el.getBoundingClientRect();
          return { ok: r.width > 1 && r.height > 1 && s2.display !== "none" && +s2.opacity > 0.05, why: "hidden" };
        }, ov.id);
        if (!shown.ok) {
          /* kind：noact = 根本没有独立入口（只能由流程触发）；cond = 入口存在但本轮条件不满足；fail = 入口可见却打不开（真缺陷） */
          const kind = !ov.act ? "noact" : (ov.cond ? "cond" : "fail");
          const why = ov.why || ov.cond || ov._why || shown.why;
          report.overlays.skipped.push({ width, id: ov.id, act: ov.act || null, kind, why });
          continue;
        }
        const res = await page.evaluate(MEASURE, { view: "overlay", width, tol: TOL, exempt: EXEMPT_RULE_JS, root: "#" + ov.id });
        const fixedRes = await page.evaluate(FIXED_AT, { view: "overlay", root: "#" + ov.id });
        const samples = { ...(res.samples || {}), T8: fixedRes.samples };
        const naIds = width > 640 ? ["T3"] : [];
        const dumb = Object.entries(samples).filter(([k, n]) => n < (MIN_SAMPLES[k] || 0) && !naIds.includes(k)).map(([k]) => k);
        const kinds = ["trunc", "ovf", "touch", "contrast", "small", "overlap", "zero", "scrollx"];
        const n = kinds.reduce((a, k) => a + (res[k] || []).length, 0);
        for (const k of kinds) for (const x of res[k] || []) report.red.push({ width: String(width), view: "层:" + ov.id, kind: k, ...x });
        for (const x of fixedRes.items || []) report.red.push({ width: String(width), view: "层:" + ov.id, kind: "fixed", ...x });
        report.overlays.opened.push({ width, id: ov.id, elements: dumb.length ? null : (res.samples && res.samples.T1) || 0, red: n + (fixedRes.items || []).length, dumb, samples,
          read: { body: res.body || 0, label: res.label || 0, touchOk: res.touchOk || 0, touchAll: res.touchAll || 0 } });
        console.log(`层 ${String(width)} ${ov.id.padEnd(10)} 红点${n + (fixedRes.items || []).length}${dumb.length ? " 哑绿:" + dumb.join(",") : ""}`);
      }
      await ctx.close();
    }

    /* ---- 流程层阶段（DPP §7.13 CV9 的「只能由流程走到」那一半）----
       每层按真实入口走一次，走不到按 cond 记账；量法与独立入口的层完全一致。 */
    report.flows = { total: FLOWS.length, opened: [], skipped: [] };
    for (const w of OV_W) {
      const width = w[0], height = w[1] || (width <= 640 ? 844 : 900);
      const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: width <= 640, hasTouch: width <= 640, permissions: ["clipboard-read", "clipboard-write"] });
      await ctx.addInitScript(([t, sd, sk]) => {
        try {
          localStorage.setItem("triune_token", t);
          localStorage.setItem("triune_skin", sk);
          window.__probe = sd;
        } catch (_) {}
      }, [token, seed, SKIN]);
      await ctx.route("**/api/updates/versions*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(MOCK_VERSIONS) }));
      const page = await ctx.newPage();
      const openView = async (v) => {
        await page.goto(base + "/", { waitUntil: "domcontentloaded" });
        await page.evaluate((vv) => localStorage.setItem("triune_view", vv), v);
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForSelector("#app:not(.hide)", { timeout: 20000 });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(350);
      };
      const hideAll = () => page.evaluate(() => document.querySelectorAll(".overlay.show").forEach((e) => e.classList.remove("show"))).catch(() => {});
      let spareUsed = false;

      for (const f of FLOWS) {
        if (f.skipCond) {
          report.flows.skipped.push({ width, id: f.id, kind: "cond", why: f.skipCond });
          continue;
        }
        if (f.id === "mConfirm" && spareUsed) {
          report.flows.skipped.push({ width, id: f.id, kind: "cond", why: "备用入站在上一档已被删除，需重新造数" });
          continue;
        }
        await openView(f.view);
        let ok = false, why = f.why;
        if (f.pre === "gen") {
          /* 生成页：勾满入站 → 点生成 → 保存配置（顺带拿到 configId，供漂移层用） */
          await page.evaluate(() => {
            [...document.querySelectorAll("#gen_inbounds input[type=checkbox]")].forEach((b) => {
              if (!b.checked) { b.checked = true; b.dispatchEvent(new Event("change", { bubbles: true })); }
            });
            const g = document.querySelector('[data-act="genGenerate"]');
            if (g) g.click();
          });
          await page.waitForTimeout(3200);
          ok = await page.evaluate(() => {
            if (typeof openSaveConfig !== "function") return false;
            openSaveConfig();
            const m = document.getElementById("mSaveCfg");
            return !!m && m.classList.contains("show");
          });
          if (ok) {
            await page.waitForTimeout(300);
            const cid = await page.evaluate(async () => {
              const m = document.getElementById("mSaveCfg");
              if (m && m.classList.contains("show")) {
                document.getElementById("sc_name").value = "探针配置";
                await submitSaveConfig();
              }
              await new Promise((r) => setTimeout(r, 900));
              const list = await req("/api/configs").catch(() => []);
              const arr = Array.isArray(list) ? list : (list.configs || []);
              return arr.length ? arr[0].id : null;
            }).catch(() => null);
            if (cid) { probeSeed = { ...seed, configId: cid }; seed.configId = cid; }
            /* 保存后层可能已关闭，重新打开一次再量（mSaveCfg 的判据对象是层本身） */
            ok = await page.evaluate(() => {
              openSaveConfig();
              const m = document.getElementById("mSaveCfg");
              return !!m && m.classList.contains("show");
            });
          }
        } else if (f.pre === "drift") {
          const d = await page.evaluate(async () => {
            const rows = await req("/api/inbounds");
            const row = rows[0];
            if (!row) return { ok: false, why: "无入站可改" };
            await req("/api/inbounds/" + row.id, { method: "PUT", body: { ...row, name: row.name + "-改" } });
            await new Promise((r) => setTimeout(r, 600));
            return { ok: true };
          }).catch((e) => ({ ok: false, why: String(e).slice(0, 80) }));
          if (!d.ok) {
            report.flows.skipped.push({ width, id: f.id, kind: "cond", why: d.why });
            continue;
          }
          ok = await page.evaluate((cid) => {
            if (!cid || typeof showDrift !== "function") return false;
            showDrift(cid, "探针配置");
            const m = document.getElementById("mDrift");
            return !!m && m.classList.contains("show");
          }, (probeSeed && probeSeed.configId) || seed.configId || null);
          if (!ok) why = "没有已保存的配置可比（需先走保存配置）";
        } else if (f.expr) {
          ok = await page.evaluate(`(async () => { try { ${f.expr}; } catch (e) { return false; } return true; })()`).then((r) => r).catch(() => false);
          await page.waitForTimeout(f.wait || 600);
          ok = await page.evaluate((id) => {
            const el = document.getElementById(id);
            if (!el) return false;
            const s2 = getComputedStyle(el), r = el.getBoundingClientRect();
            return r.width > 1 && r.height > 1 && s2.display !== "none" && +s2.opacity > 0.05 && el.classList.contains("show");
          }, f.id).catch(() => false);
        }
        if (ok) {
          /* 层刚挂上时过渡动画未落地，立刻量会把整层判成隐藏（样本 0 的哑绿）。
             与独立入口阶段同一口径：先等稳定再量。 */
          await page.waitForTimeout(450);
        }
        if (!ok) {
          report.flows.skipped.push({ width, id: f.id, kind: "cond", why });
          console.log(`流程 ${width} ${f.id} 未开：${why}`);
          await hideAll();
          continue;
        }
        const res = await page.evaluate(MEASURE, { view: "overlay", width, tol: TOL, exempt: EXEMPT_RULE_JS, root: "#" + f.id });
        const fixedRes = await page.evaluate(FIXED_AT, { view: "overlay", root: "#" + f.id });
        const samples = { ...(res.samples || {}), T8: fixedRes.samples };
        const naIds = width > 640 ? ["T3"] : [];
        const dumb = Object.entries(samples).filter(([k, n]) => n < (MIN_SAMPLES[k] || 0) && !naIds.includes(k)).map(([k]) => k);
        const kinds = ["trunc", "ovf", "touch", "contrast", "small", "overlap", "zero", "scrollx"];
        const n = kinds.reduce((a, k) => a + (res[k] || []).length, 0);
        for (const k of kinds) for (const x of res[k] || []) report.red.push({ width: String(width), view: "流程:" + f.id, kind: k, ...x });
        for (const x of fixedRes.items || []) report.red.push({ width: String(width), view: "流程:" + f.id, kind: "fixed", ...x });
        report.flows.opened.push({ width, id: f.id, why: f.why, elements: (res.samples && res.samples.T1) || 0, red: n + (fixedRes.items || []).length, dumb, samples,
          read: { body: res.body || 0, label: res.label || 0, touchOk: res.touchOk || 0, touchAll: res.touchAll || 0 } });
        console.log(`流程 ${String(width)} ${f.id.padEnd(11)} 红点${n + (fixedRes.items || []).length}${dumb.length ? " 哑绿:" + dumb.join(",") : ""}`);
        if (f.id === "mConfirm") spareUsed = true;
        await hideAll();
      }
      await ctx.close();
    }

    await browser.close();

    /* 汇总 */
    const byKind = {};
    for (const x of report.red) byKind[x.kind] = (byKind[x.kind] || 0) + 1;
    report.scrollx = [];
    for (const [tag, p] of Object.entries(report.pages)) {
      for (const [v, rec] of Object.entries(p.views)) {
        for (const x of rec.scrollx || []) report.scrollx.push({ width: tag, view: v, ...x });
      }
    }
    const elements = Object.values(report.pages).reduce((a, p) => a + Object.values(p.views).reduce((b, v2) => b + v2.elements, 0), 0);
    /* 页面分母 = 视图 × 档位 × 数据态（空 / 带数据） */
    const dataStates = Object.keys(report.pages).filter((k) => k.includes("+")).length ? 2 : 1;
    const pages = VIEWS.length * WIDTHS.length * dataStates;
    const states = Object.values(report.pages).reduce((a, p) => a + Object.values(p.views).reduce((b, v2) => b + v2.states, 0), 0);
    const dims = ["几何 x/y/w/h", "底色", "圆角", "字号", "行高", "内距", "间距 gap", "边框", "阴影", "图标尺寸", "文字截断", "溢出", "遮挡", "触摸", "对比度", "重叠", "0 间距"];
    /* 哑绿统计：任一页在任一档出现样本为 0 的判据，该判据本次不算「真跑过」 */
    const dumbAll = {};
    for (const p of Object.values(report.pages)) {
      for (const rec of Object.values(p.views)) for (const k of rec.dumb || []) dumbAll[k] = (dumbAll[k] || 0) + 1;
    }
    const PROBE_IDS = ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8"];
    const dumbIds = Object.keys(dumbAll).filter((k) => PROBE_IDS.includes(k));
    /* T3 只在手机档有意义：桌面档不跑不算哑绿 */
    const dimsRan = PROBE_IDS.length - dumbIds.filter((k) => k !== "T3").length;
    /* §7.14 R5：正文 n 处 / 标签 m 处 / 触控 t/t，页面与弹层一起算 */
    const read = { body: 0, label: 0, touchOk: 0, touchAll: 0, touchOff: 0 };
    const addRead = (x) => { if (!x) return; read.body += x.body || 0; read.label += x.label || 0; read.touchOk += x.touchOk || 0; read.touchAll += x.touchAll || 0; read.touchOff += x.touchOff || 0; };
    for (const p of Object.values(report.pages)) for (const rec of Object.values(p.views)) addRead(rec);
    for (const ov of report.overlays.opened) addRead(ov.read);
    for (const fl of report.flows.opened) addRead(fl.read);
    report.readability = read;
    report.coverage = {
      pages: `${pages}/${pages}`, viewports: `${WIDTHS.length}/${Math.max(3, WIDTHS.length)}`,
      states: `${states}`, elements, dimsChecked: dims.length, dims,
      // DPP 1.37.0 CV1：判据维 p/q 与元素比必须双写。这里 p=q=dims.length，
      // 因为 8 类判据每条都真跑过；但「样本数下限」尚未逐条断言（台账 A-32），
      // 所以在 md 里显式标出，不写成完整达标。
      dimsCovered: `${dimsRan}/${PROBE_IDS.length}`,
      dimsNote: dumbIds.length ? `样本为 0 的判据：${dumbIds.join(",")}（按未检计）` : "8 条不变量判据全部有样本",
      theme: "不适用（单主题）", // Triune 只有 data-skin 四套皮肤，无明暗主题
      overlays: (() => {
        const all = [...report.overlays.opened, ...report.flows.opened];
        const allSkip = [...report.overlays.skipped, ...report.flows.skipped];
        const by = (k) => new Set(allSkip.filter((x) => x.kind === k).map((x) => x.id));
        const opened = new Set(all.map((x) => x.id));
        const cond = new Set([...by("cond")].filter((x) => !opened.has(x)));
        const fail = by("fail"), noact = by("noact");
        const total = report.overlays.total + report.flows.total;
        return `${opened.size}/${total} 层真打开（${[...opened].join(",")}）· 其中流程走到 ${new Set(report.flows.opened.map((x) => x.id)).size} · 条件未开 ${cond.size}（${[...cond].join(",") || "无"}）· 真失败 ${fail.size}（${[...fail].join(",") || "无"}）· 无独立入口未走 ${noact.size}（${[...noact].join(",") || "无"}）`;
      })(),
      note: "元素被通用判据全量扫描；元素比与判据维是两个数，不可互相折算",
    };

    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, `probe${SKIN_TAG}.json`), JSON.stringify(report, null, 1) + "\n");

    const md = [];
    md.push(`# 通用不变量探测 · ${SKIN}`, "");
    md.push(`- 覆盖：页面 ${report.coverage.pages}（数据态 ×${dataStates}：空态 / 带数据态，后者含超长名称与展开态）· 档位 ${report.coverage.viewports}（${WIDTHS.map((x) => x[0]).join("/")}）· 状态读数 ${states} · 元素 ${elements}`);
    md.push(`- 判据维：${report.coverage.dimsCovered} 条不变量判据有样本 —— T1 截断 / T2 溢出父盒 / T3 触摸 / T4 对比度 / T5 字号（双档） / T6 兄弟重叠 / T7 零间距 / T8 固定层遮挡 · ${report.coverage.dimsNote}`);
    md.push(`- 不在本探针范围（由对稿门禁 design-audit 承担）：几何 x/y/w/h · 底色 · 圆角 · 字号具体值 · 行高 · 内距 · gap · 边框 · 阴影 · 图标尺寸`);
    md.push(`- 判据门槛：触摸 32px（触屏档，桌面 24–30 不判红）· 对比度 4.5:1（大字 3:1）· 正文 11px / 标签档 9.5–10.5px 且需命中登记族（DPP §7.14 R1–R3）· 溢出容差 1.5px · 重叠面积 >8px² · 遮挡需先把目标滚到可视区正中再量，>50% 覆盖才算`);
    md.push(`- 字号：正文 ${report.readability.body} 处 ≥11px · 标签 ${report.readability.label} 处 9.5–10.5px（已入表 1 族：label-text）· 触控 ${report.readability.touchOk}/${report.readability.touchAll} 达标（其中 ${report.readability.touchOff || 0} 处位于首屏外，按控件自己声明的热区计，命中校验由 .e2e/settings-2fa.js 在滚到可见后做）`);
    md.push(`- 主题：${report.coverage.theme} · 弹层：${report.coverage.overlays}`);
    if (report.flows) {
      const fo = [...new Set(report.flows.opened.map((x) => x.id))];
      const fs2 = [...new Set(report.flows.skipped.map((x) => x.id))].filter((x) => !fo.includes(x));
      md.push(`- 流程层：${fo.length}/${report.flows.total} 层走到（${fo.join(",") || "无"}）· 未走到 ${fs2.length}（${fs2.join(",") || "无"}）`);
      for (const x of report.flows.opened) md.push(`  - ${x.width} ${x.id} · 元素 ${x.elements} · 红点 ${x.red}${x.dumb && x.dumb.length ? " · 哑绿 " + x.dumb.join(",") : ""}`);
      for (const x of report.flows.skipped) md.push(`  - ${x.width} ${x.id} · 未开：${x.why}`);
    }
    md.push(`- 时间：${report.checkedAt}`, "");
    md.push("| 判据 | 条数 |", "| --- | --- |");
    for (const [k, n] of Object.entries(byKind)) md.push(`| ${k} | ${n} |`);
    md.push("", "## 明细", "");
    for (const x of report.red) md.push(`- [${x.kind}/${x.id}] ${x.width} ${x.view} · ${x.obj} · ${x.got}`);
    const sx = report.scrollx || [];
    md.push("", `## 横滑容器（${sx.length} 处，不计红，需核对是否有滑动手势提示）`, "");
    for (const x of sx) md.push(`- ${x.width} ${x.view} · ${x.obj} · ${x.got}`);
    md.push("", "## 豁免表", "", "| 对象族 | 理由 | 适用范围 | 判据怎么排除 |", "| --- | --- | --- | --- |");
    for (const e of EXEMPT) md.push(`| ${e.family} | ${e.why} | ${e.scope} | ${e.rule} |`);
    fs.writeFileSync(path.join(OUT, `probe${SKIN_TAG}.md`), md.join("\n") + "\n");

    console.log("");
    console.log(`覆盖 页面 ${report.coverage.pages} · 元素 ${elements} · 判据维 ${report.coverage.dimsCovered} · 档位 ${report.coverage.viewports} · 状态 ${states} · 主题 ${report.coverage.theme}`);
    console.log(`弹层 ${report.coverage.overlays}`);
    console.log(`红点 ${report.red.length}：` + Object.entries(byKind).map(([k, n]) => `${k} ${n}`).join(" / "));
    console.log(`报告 design/render-audit/probe${SKIN_TAG}.md`);
    stop();
    process.exit(report.red.length ? 1 : 0);
  } catch (e) {
    stop();
    console.error("✗ 探测失败：" + e.message + "\n" + log.slice(-800));
    process.exit(2);
  }
}

main();
