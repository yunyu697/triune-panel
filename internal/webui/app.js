"use strict";
/* ================= 基础设施 ================= */
// 演示模式：URL 带 #demo，或文件名本身是 demo.html（离线演示双保险）
const DEMO = location.hash.includes("demo") || /demo\.html?$/i.test(location.pathname);
const $ = id => document.getElementById(id);

/* ================= 视口高度兜底 =================
   微信 X5 这类 Chromium 86 的内核不认 dvh，.shell 会落到 CSS 里的 100vh——
   那是「地址栏收起时」的高度，底部一截永远被地址栏盖着；而 .main 是内部滚动、
   页面本身不滚，滑也滑不到，表现就是「显示不全」。
   这里量一次实际可视高度写进 --app-h，CSS 侧用 @supports 只在老内核上取它。
   只在方向变化时重量：跟着地址栏伸缩实时改高度，本身就是「整页在闪」的成因。 */
(function syncAppHeight() {
  if (window.CSS && CSS.supports && CSS.supports("height", "100dvh")) return;  // 现代内核走 dvh
  const apply = () => {
    const vv = window.visualViewport;
    const h = Math.round((vv && vv.height) || window.innerHeight || 0);
    if (h > 0) document.documentElement.style.setProperty("--app-h", h + "px");
  };
  apply();
  addEventListener("orientationchange", () => setTimeout(apply, 300));
})();

/* ================= 事件委托 =================
   以前界面到处是 onclick="fn(...)" 这类内联事件属性。内联属性只能靠 CSP 的
   'unsafe-inline' 放行，而那一条同时也放行了注入的 <script>——等于把 XSS 的
   执行环节白送出去。现在改成：
     - HTML 只写 data-act="fn"（参数放 data-args，JSON 数组）
     - 键盘回车写 data-enter="fn"
     - 需要「元素本身」时写 data-el（1 / checked / value / num）
   这里在 document 上一次性委托 click/change/input/keydown，动作按名字从
   window 取——**不用 eval**，所以收紧 CSP 之后照样能跑。
   动态参数必须用 escJson() 生成：名字/令牌里带引号时，直接拼进属性会把
   HTML 结构写坏（这也是以前 onclick 里带用户名会失效的原因）。 */
function escJson(v) {
  return JSON.stringify(v)
    .replace(/&/g, "&amp;").replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function runAction(el, name, ev) {
  const fn = window[name];
  if (typeof fn !== "function") { console.error("[ui] 未知动作:", name); return; }
  let args = [];
  if (el.dataset.args) {
    try { args = JSON.parse(el.dataset.args); }
    catch (e) { console.error("[ui] 参数不是合法 JSON:", name, el.dataset.args); }
  }
  switch (el.dataset.el) {
    case "1": args.push(el); break;
    case "checked": args.push(!!el.checked); break;
    case "value": args.push(el.value); break;
    case "num": args.push(+el.value); break;
  }
  fn.apply(el, args);
}

function closestAct(t) {
  return (t && t.closest) ? t.closest("[data-act]") : null;
}

/* 事件 → 动作元素。data-self 的含义：遮罩类元素只有事件发生在**它自己身上**
   （点在空白区）才算，内部控件冒泡上来的一律忽略。

   这条判断必须 click/change/input 三个事件共用。以前只写在 click 里，于是
   input 事件从输入框冒泡到遮罩（遮罩挂着 data-act="closeModal"），在弹窗里
   每敲一个字就 closeModal 一次——所有对话框都「一编辑就退出」，而且控制台
   一声不响。change 同理（下拉框一选就关）。

   【回归测试】internal/webui/ui_delegation_test.go 盯着这三个注册都走这里。 */
function actFrom(e) {
  const el = closestAct(e.target);
  if (!el) return null;
  if (el.dataset.self === "1" && e.target !== el) return null;
  return el;
}
/* 同一个控件会连发多个事件：select 与 checkbox 是 click → input → change，
   text 输入框是 input →（失焦时）change。三个监听器都派发，动作就会执行三次
   ——「通知连弹三次」，写库也写三次。所以按事件源控件只认一种事件：

     select / checkbox / radio / file / range / color → change
     其它 input、textarea                            → input（边打边算，搜索框要这个）
     其余（按钮、div、svg 之类）                      → click

   判据用 e.target 而不是取到的动作元素：data-act 可能挂在包着控件的容器上，
   那种情况也要按里面控件的事件来派发，否则一次都不会触发。 */
const CHANGE_TYPES = ["checkbox", "radio", "file", "range", "color"];
function eventOf(target) {
  const tag = target.tagName;
  if (tag === "SELECT") return "change";
  if (tag === "TEXTAREA") return "input";
  if (tag === "INPUT") {
    const t = (target.type || "text").toLowerCase();
    return CHANGE_TYPES.includes(t) ? "change" : "input";
  }
  return "click";
}

/* 三个事件都必须走 actFrom()，不能各写一份 closestAct ——漏一个就是
   「一编辑就退出」。新增委托事件时照抄下面三行即可。 */
function onDelegated(e) {
  const el = actFrom(e);
  if (!el) return;
  if (e.type !== eventOf(e.target)) return;   // 同一控件只认一个事件，避免重复派发
  runAction(el, el.dataset.act, e);
}
document.addEventListener("click", onDelegated);
document.addEventListener("change", onDelegated);
document.addEventListener("input", onDelegated);
document.addEventListener("keydown", e => {
  if (e.key !== "Enter") return;
  const el = e.target && e.target.closest ? e.target.closest("[data-enter]") : null;
  if (!el) return;
  e.preventDefault();
  runAction(el, el.dataset.enter, e);
});

/* 两个只有「内联表达式」才能表达的动作，收成具名函数 */
function __dirty(el) { el.dataset.dirty = "1"; }
function genPolicySet(id, v) { genPolicies[id] = v; }
function reloadPage() { location.reload(); }
function removeSelf(el) { if (el && el.parentNode) el.parentNode.remove(); }

/* 「查看历史备份」：列 data/backups/panel 下的版本备份。
   这个按钮以前指向一个从未定义过的函数（点了没反应），顺手补上。 */
async function loadPanelBackups() {
  openModal("mView");
  $("vw_title").textContent = "面板历史备份";
  $("vw_body").textContent = "读取中…";
  try {
    const j = await req("/api/panel/backups");
    const lines = [
      "当前版本：" + (j.current_version || "—"),
      "可执行文件：" + (j.executable || "—"),
      "回滚备份 .bak：" + (j.bak_exists ? "有" : "无"),
      ""
    ];
    const bs = j.backups || [];
    lines.push(bs.length ? "版本备份（新 → 旧）：" : "版本备份：暂无");
    bs.forEach(n => lines.push("  " + n));
    lines.push("", "回滚入口：更新与证书 → 面板自更新（或在命令行跑 tp update --rollback）");
    $("vw_body").textContent = lines.join("\n");
  } catch (e) {
    $("vw_body").textContent = "读取失败：" + e.message;
  }
}

let TOKEN = localStorage.getItem("triune_token") || "";
/* 当前账号身份。只用于「体验层」显隐与提前拦截——
   真正的权限判定全在服务端，改前端改不掉 403。 */
let ROLE = localStorage.getItem("triune_role") || "";
let ME = { user: localStorage.getItem("triune_user") || "", role: ROLE };
const isOwner = () => ROLE === "owner";
const isViewer = () => ROLE === "viewer";
const ROLE_LABEL = { owner:"超级管理员", admin:"管理员", viewer:"只读" };
// 仪表盘数据状态（需在演示 mock 初始化之前声明）
const OV = { daily: [], hist: [], traffic: [], cores: [] };
let INB_N = 0;

const ICONS = {
  gen:'<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  overview:'<path d="M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z"/>',
  inbounds:'<rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><path d="M6 6h.01M6 18h.01"/>',
  // 出站：门框 + 向外的箭头。别用「托盘+上箭头」——那和「配置管理」的
  // 下载图标只差箭头方向，侧栏里一眼看过去会认错。
  outbounds:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
  clients:'<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  traffic:'<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  import:'<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  /* 重心校准：apply 原 bbox 中心 x=12.5，整体左移 0.5 回到网格中心 */
  apply:'<g transform="translate(-.5 0)"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></g>',
  configs:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  audit:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M9 13h6M9 17h4"/>',
  // 备份管理：叠放的磁盘 + 时钟，和「配置管理」的下载托盘区分开
  /* 重心校准：backups 原 bbox 中心 y=11，整体下移 1 回到网格中心 */
  backups:'<g transform="translate(0 1)"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v6c0 1.7 4 3 9 3s9-1.3 9-3V5"/><path d="M3 11v6c0 1.7 4 3 9 3s9-1.3 9-3v-6"/><path d="M12 12v4l2.5 1.5"/></g>',
  // 主机状态：主板 + 体检折线（不叫「优化」——这一页主要是来看结果的）
  hostopt:'<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/><path d="M6 12l3-4 3 3 4-5"/>',
  // 更新与证书：环形箭头（升级）。与「备份管理」的磁盘叠层区分开。
  ops:'<path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10"/><path d="M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  // 更多：水平三点。原来是等大九宫格，和 overview 的「大小四格」在 61px 底栏里
  // 只差块的大小，用户分不出两个图标（v3.2.5 手机底栏「更多」和「概览」同形）。
  more:'<circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/>'
};
/* 导航的判据是「进来干什么」，不是「属于哪个模块」：查看=只看结果、
   配置=改配置、维护=动系统、设置=面板自己的偏好与账号。
   出站虽然叫「出站」，但面板里它只读——放进「配置」会让「配置=可写」
   这个含义失效，用户点进去才发现改不了。
   分组名一律是完整双字词，不用斜杠拼名字——手机上换行时斜杠会被误读成
   分隔符。顺序必须与 index.html 的 section、boot.js 的 BOOT_VIEWS 完全
   一致，TestViewRestoreOnReload 会逐项比。 */
const VIEWS = [
  ["overview","概览","查看","一屏掌握入站、用户、流量与内核运行状态"],
  // 流量与审计是同一类「查记录」任务：先看用量，再查是谁改的。原来分成
  // 两个侧栏项，等于同一个查证动作跳两次页；合成一页两段。
  ["traffic","流量与审计","查看","每日趋势、用量明细与登录、配置变更留痕"],
  ["outbounds","出站与路由","查看","数据从哪来、走哪条路、落到哪"],
  // 主机体检以「看」为主：多数时候是来确认自己是不是 bbr，只有少数时候
  // 才顺手点修复。所以它在查看组，不叫「优化」——「优化」暗示这是一组操作。
  ["hostopt","主机状态","查看","这台机器还撑得住吗"],
  ["inbounds","入站与用户","配置","监听端口、协议、传输与 TLS；对应的账号、配额与到期"],
  // 一条链的三步：外部节点进来 → 生成配置 → 存下来随时下载。
  // 拆成三个侧栏项时，同一个任务的每一步都要跳一次页。
  ["gen","节点与配置","配置","外部节点进来，生成配置，保存下来随时下载"],
  ["ops","更新与证书","维护","ACME 证书、面板自更新与内核版本管理"],
  ["backups","备份管理","维护","配置能回滚到哪一天"],
  ["settings","偏好与安全","设置","内核路径、通知、账号密码、二次验证与管理员"],
  // 第 5 位 true = 不占导航位。应用是动作，入口是常驻命令条与弹窗（#mApply）；
  // 这一页只剩修订历史与内核日志。
  ["apply","修订与日志","配置","谁改了什么，出了什么错", true],
];
/* 导航轨只有 80 宽，多词页名会被折行或裁字（Material 3 的 rail 标签就规定"一个词"）。
   这里给每个目的地一个两字名，只在 M3 的 .nv-s 里显示；其它皮肤仍用 VIEWS 全名。
   DOM 同构：两个 span 都在，切皮肤只换显示，不搬节点（DPP 7.1）。 */
const NAV_SHORT = {
  overview: "概览", inbounds: "入站", traffic: "流量", outbounds: "出站",
  gen: "节点", hostopt: "主机", ops: "更新", backups: "备份",
  apply: "修订", settings: "偏好",
};
const TITLES = Object.fromEntries(VIEWS.map(v => [v[0], v[1]]));
const SUBS = Object.fromEntries(VIEWS.map(v => [v[0], v[3]]));

/* 合并后不再占导航位的旧页面名 → 合并后的页 + 那一段。旧书签、通知里的
   链接、升级前存下的页面偏好都会带着它们，在 goto 入口统一改写，调用方
   不必知道页面合并过。boot.js 有一份同样的表（首帧用），由 embed_test.go
   钉住两边一致。 */
const VIEW_ALIAS = {
  clients: ["inbounds", "user"],
  import: ["gen", "nodes"],
  configs: ["gen", "saved"],
  audit: ["traffic", "audit"],
};

/* 合并页的页内分段：每段是一组卡片（.card[data-vsect]），切段只动 hidden，
   不动数据，也不发请求。与设置页的 SET_SECTS 分开——两套偏好各记各的，
   改一个不该把另一个冲掉。
   def 是没存过偏好时的默认段，必须与 boot.js 的 BOOT_VIEW_SECTS.def 一致，
   否则首帧会先画一段、app.js 接手再跳另一段。
   gen 的默认是「生成」而不是排第一的「外部节点」：进来就是要生成配置。 */
/* 「更新与证书」里更新是高频操作（看版本、装/降级），证书偶尔才动一次；
   默认落更新段，组件更新表排在最上面，进页第一屏就能看到。 */
const VSECTS = {
  traffic: { order: ["traffic", "audit"], def: "traffic" },
  inbounds: { order: ["inbound", "user"], def: "inbound" },
  gen: { order: ["nodes", "generate", "saved"], def: "nodes" },
  ops: { order: ["update", "cert"], def: "update" },
  hostopt: { order: ["status", "tune"], def: "status" },
};

/* 有些段有独立接口，切到它要单独拉一次；不写进 goto 的 if 链，否则
   每并一页就多一个分支、漏一个就「切过去一片空」。函数名走 window 取，
   和 data-act 同一套协议；新增段只在这里加一行表项。 */
const VSECT_LOAD = {
  traffic: { traffic: "loadDaily", audit: "loadAudit" },
  hostopt: { status: "loadHostStats" },
};
function loadVSect(view, sec) {
  const fn = (VSECT_LOAD[view] || {})[sec];
  if (fn && typeof window[fn] === "function") window[fn]();
}

/* 切合并页里的段。persist 只在用户自己点时为真；按存储恢复不写回。
   必须在 goto() 的同一个 JS 任务里调用：data-boot-vsec 一撤，被它压住的
   卡片就全展开了，若拖到定时器里再收，浏览器会先画一帧「几段全开」。 */
function setVSect(view, name, persist = false) {
  const conf = VSECTS[view];
  const el = conf && $("v-" + view);
  if (!el) return;
  // 只读账号能进合并页，但页内某些段依赖 403 的接口；按段再滤一次。
  const allowed = isViewer() && VIEWER_VSECTS[view] ? VIEWER_VSECTS[view] : conf.order;
  const pick = allowed.includes(name) ? name : conf.def;
  // 段成员不只有卡片：工具条也带 data-vsect（列表型的筛选条属于那一段）。
  // 只收 .card 时，入站段的工具条会跟着用户段一起露出来，页面上并排两条筛选条。
  el.querySelectorAll("[data-vsect]").forEach(c => { c.hidden = c.dataset.vsect !== pick; });
  el.querySelectorAll("button[data-vsec-go]").forEach(b => {
    const can = allowed.includes(b.dataset.vsecGo);
    b.hidden = !can;
    const on = can && b.dataset.vsecGo === pick;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  if (persist) {
    try { localStorage.setItem("triune_vsect_" + view, pick); } catch (_) { /* 隐私模式 */ }
  }
  // 段自己的数据：刷新恢复也要拉（loadAll 不拉审计），不能只在点击时拉。
  loadVSect(view, pick);
}
function applyVSectSaved(view) {
  let want = "";
  try { want = localStorage.getItem("triune_vsect_" + view) || ""; } catch (_) { /* 隐私模式 */ }
  setVSect(view, want, false);
}

/* 合并页的分段按钮：走事件委托，和 data-act 同一条 click 链路分开。
   按钮只有 data-vsec-go 没有 data-act，漏了这一条时界面看着能点、实际
   什么都不发生——首次浏览器实测才暴露。view 从按钮所在页面反推，不写死
   进 data-args：同一套按钮加到第三张合并页时无需再改这里。 */
document.addEventListener("click", e => {
  const b = e.target.closest("button[data-vsec-go]");
  if (!b) return;
  const el = b.closest(".view[id^=v-]");
  if (!el) return;
  setVSect(el.id.slice(2), b.dataset.vsecGo, true);
});

/* 只读账号的可见页面：其余页面依赖的接口（导出、应用、审计、设置）
   都会 403，与其让人点进去看一堆红字，不如不给入口。
   「入站与用户」保留：用户列表对只读账号是脱敏副本（凭据与订阅令牌为空），
   能看到用量与配额、改不了；同一页里的编辑入口由 body[data-role] 统一藏。
   「偏好与安全」保留，里面只显示「我的账号」「登录设备」两张卡。 */
const VIEWER_VIEWS = ["overview", "inbounds", "outbounds", "traffic", "settings"];
/* 原来「审计」是独立页，不在 VIEWER_VIEWS 里。并进流量页后权限必须落到
   **段**上，否则只读账号跟着 traffic 一起进来了，点审计段只会看到 403。 */
const VIEWER_VSECTS = { traffic: ["traffic"] };
function visibleViews() {
  return VIEWS.filter(([k, , , , hidden]) =>
    !hidden && (!isViewer() || VIEWER_VIEWS.includes(k)));
}

let CURRENT = "overview";
/* 手机端底部只放五个高频入口，其余收进「更多」抽屉，抽屉里仍按查看、
   配置、维护三段排列。抽屉里的标签和桌面一样不带斜杠。 */
const MOBILE_NAV = [
  ["overview", "概览"], ["inbounds", "入站"], ["apply", "应用"],
  ["settings", "设置"], ["more", "更多"]
];
const ICONS_M3 = {
  gen: "M451.5-131.5Q440-143 440-160v-160q0-17 11.5-28.5T480-360q17 0 28.5 11.5T520-320v40h280q17 0 28.5 11.5T840-240q0 17-11.5 28.5T800-200H520v40q0 17-11.5 28.5T480-120q-17 0-28.5-11.5ZM160-200q-17 0-28.5-11.5T120-240q0-17 11.5-28.5T160-280h160q17 0 28.5 11.5T360-240q0 17-11.5 28.5T320-200H160Zm131.5-171.5Q280-383 280-400v-40H160q-17 0-28.5-11.5T120-480q0-17 11.5-28.5T160-520h120v-40q0-17 11.5-28.5T320-600q17 0 28.5 11.5T360-560v160q0 17-11.5 28.5T320-360q-17 0-28.5-11.5ZM480-440q-17 0-28.5-11.5T440-480q0-17 11.5-28.5T480-520h320q17 0 28.5 11.5T840-480q0 17-11.5 28.5T800-440H480Zm131.5-171.5Q600-623 600-640v-160q0-17 11.5-28.5T640-840q17 0 28.5 11.5T680-800v40h120q17 0 28.5 11.5T840-720q0 17-11.5 28.5T800-680H680v40q0 17-11.5 28.5T640-600q-17 0-28.5-11.5ZM160-680q-17 0-28.5-11.5T120-720q0-17 11.5-28.5T160-760h320q17 0 28.5 11.5T520-720q0 17-11.5 28.5T480-680H160Z",
  overview: "M200-520q-33 0-56.5-23.5T120-600v-160q0-33 23.5-56.5T200-840h160q33 0 56.5 23.5T440-760v160q0 33-23.5 56.5T360-520H200Zm0 400q-33 0-56.5-23.5T120-200v-160q0-33 23.5-56.5T200-440h160q33 0 56.5 23.5T440-360v160q0 33-23.5 56.5T360-120H200Zm400-400q-33 0-56.5-23.5T520-600v-160q0-33 23.5-56.5T600-840h160q33 0 56.5 23.5T840-760v160q0 33-23.5 56.5T760-520H600Zm0 400q-33 0-56.5-23.5T520-200v-160q0-33 23.5-56.5T600-440h160q33 0 56.5 23.5T840-360v160q0 33-23.5 56.5T760-120H600Z",
  inbounds: "M300-720q-25 0-42.5 17.5T240-660q0 25 17.5 42.5T300-600q25 0 42.5-17.5T360-660q0-25-17.5-42.5T300-720Zm0 400q-25 0-42.5 17.5T240-260q0 25 17.5 42.5T300-200q25 0 42.5-17.5T360-260q0-25-17.5-42.5T300-320ZM160-840h640q17 0 28.5 11.5T840-800v280q0 17-11.5 28.5T800-480H160q-17 0-28.5-11.5T120-520v-280q0-17 11.5-28.5T160-840Zm0 400h640q17 0 28.5 11.5T840-400v280q0 17-11.5 28.5T800-80H160q-17 0-28.5-11.5T120-120v-280q0-17 11.5-28.5T160-440Z",
  outbounds: "M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v40q0 17-11.5 28.5T800-680q-17 0-28.5-11.5T760-720v-40H200v560h560v-40q0-17 11.5-28.5T800-280q17 0 28.5 11.5T840-240v40q0 33-23.5 56.5T760-120H200Zm527-320H400q-17 0-28.5-11.5T360-480q0-17 11.5-28.5T400-520h327l-75-76q-11-11-11.5-27.5T652-652q11-11 28-11t28 11l144 144q6 6 8.5 13t2.5 15q0 8-2.5 15t-8.5 13L708-308q-11 11-27.5 11.5T652-308q-11-11-11-28t11-28l75-76Z",
  clients: "M40-272q0-34 17.5-62.5T104-378q62-31 126-46.5T360-440q66 0 130 15.5T616-378q29 15 46.5 43.5T680-272v32q0 33-23.5 56.5T600-160H120q-33 0-56.5-23.5T40-240v-32Zm698 112q11-18 16.5-38.5T760-240v-40q0-44-24.5-84.5T666-434q51 6 96 20.5t84 35.5q36 20 55 44.5t19 53.5v40q0 33-23.5 56.5T840-160H738ZM247-527q-47-47-47-113t47-113q47-47 113-47t113 47q47 47 47 113t-47 113q-47 47-113 47t-113-47Zm466 0q-47 47-113 47-11 0-28-2.5t-28-5.5q27-32 41.5-71t14.5-81q0-42-14.5-81T544-792q14-5 28-6.5t28-1.5q66 0 113 47t47 113q0 66-47 113Z",
  traffic: "M131.5-131.5Q120-143 120-160v-40q0-17 11.5-28.5T160-240q17 0 28.5 11.5T200-200v40q0 17-11.5 28.5T160-120q-17 0-28.5-11.5Zm160 0Q280-143 280-160v-220q0-17 11.5-28.5T320-420q17 0 28.5 11.5T360-380v220q0 17-11.5 28.5T320-120q-17 0-28.5-11.5Zm160 0Q440-143 440-160v-140q0-17 11.5-28.5T480-340q17 0 28.5 11.5T520-300v140q0 17-11.5 28.5T480-120q-17 0-28.5-11.5Zm160 0Q600-143 600-160v-200q0-17 11.5-28.5T640-400q17 0 28.5 11.5T680-360v200q0 17-11.5 28.5T640-120q-17 0-28.5-11.5Zm160 0Q760-143 760-160v-360q0-17 11.5-28.5T800-560q17 0 28.5 11.5T840-520v360q0 17-11.5 28.5T800-120q-17 0-28.5-11.5ZM560-481q-16 0-30.5-6T503-504L400-607 188-395q-12 12-28.5 11.5T131-396q-11-12-10.5-28.5T132-452l211-211q12-12 26.5-17.5T400-686q16 0 31 5.5t26 17.5l103 103 212-212q12-12 28.5-11.5T829-771q11 12 10.5 28.5T828-715L617-504q-11 11-26 17t-31 6Z",
  import: "M280-280q-83 0-141.5-58.5T80-480q0-83 58.5-141.5T280-680h120q17 0 28.5 11.5T440-640q0 17-11.5 28.5T400-600H280q-50 0-85 35t-35 85q0 50 35 85t85 35h120q17 0 28.5 11.5T440-320q0 17-11.5 28.5T400-280H280Zm80-160q-17 0-28.5-11.5T320-480q0-17 11.5-28.5T360-520h240q17 0 28.5 11.5T640-480q0 17-11.5 28.5T600-440H360Zm200 160q-17 0-28.5-11.5T520-320q0-17 11.5-28.5T560-360h120q50 0 85-35t35-85q0-50-35-85t-85-35H560q-17 0-28.5-11.5T520-640q0-17 11.5-28.5T560-680h120q83 0 141.5 58.5T880-480q0 83-58.5 141.5T680-280H560Z",
  apply: "M480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q48 0 93.5 11t87.5 32q15 8 19.5 24t-5.5 30q-10 14-26.5 18t-32.5-4q-32-15-66.5-23t-69.5-8q-133 0-226.5 93.5T160-480q0 133 93.5 226.5T480-160q133 0 226.5-93.5T800-480q0-8-.5-15.5T798-511q-2-17 6.5-32.5T830-564q16-5 30 3t16 24q2 14 3 28t1 29q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm-56-328 372-373q11-11 27.5-11.5T852-781q11 11 11 28t-11 28L452-324q-12 12-28 12t-28-12L282-438q-11-11-11-28t11-28q11-11 28-11t28 11l86 86Z",
  configs: "M465-339.5q-7-2.5-13-8.5L308-492q-12-12-11.5-28t11.5-28q12-12 28.5-12.5T365-549l75 75v-286q0-17 11.5-28.5T480-800q17 0 28.5 11.5T520-760v286l75-75q12-12 28.5-11.5T652-548q11 12 11.5 28T652-492L508-348q-6 6-13 8.5t-15 2.5q-8 0-15-2.5ZM240-160q-33 0-56.5-23.5T160-240v-80q0-17 11.5-28.5T200-360q17 0 28.5 11.5T240-320v80h480v-80q0-17 11.5-28.5T760-360q17 0 28.5 11.5T800-320v80q0 33-23.5 56.5T720-160H240Z",
  settings: "M433-80q-27 0-46.5-18T363-142l-9-66q-13-5-24.5-12T307-235l-62 26q-25 11-50 2t-39-32l-47-82q-14-23-8-49t27-43l53-40q-1-7-1-13.5v-27q0-6.5 1-13.5l-53-40q-21-17-27-43t8-49l47-82q14-23 39-32t50 2l62 26q11-8 23-15t24-12l9-66q4-26 23.5-44t46.5-18h94q27 0 46.5 18t23.5 44l9 66q13 5 24.5 12t22.5 15l62-26q25-11 50-2t39 32l47 82q14 23 8 49t-27 43l-53 40q1 7 1 13.5v27q0 6.5-2 13.5l53 40q21 17 27 43t-8 49l-48 82q-14 23-39 32t-50-2l-60-26q-11 8-23 15t-24 12l-9 66q-4 26-23.5 44T527-80h-94Zm49-260q58 0 99-41t41-99q0-58-41-99t-99-41q-59 0-99.5 41T342-480q0 58 40.5 99t99.5 41Z",
  audit: "M360-240h240q17 0 28.5-11.5T640-280q0-17-11.5-28.5T600-320H360q-17 0-28.5 11.5T320-280q0 17 11.5 28.5T360-240Zm0-160h240q17 0 28.5-11.5T640-440q0-17-11.5-28.5T600-480H360q-17 0-28.5 11.5T320-440q0 17 11.5 28.5T360-400ZM240-80q-33 0-56.5-23.5T160-160v-640q0-33 23.5-56.5T240-880h287q16 0 30.5 6t25.5 17l194 194q11 11 17 25.5t6 30.5v447q0 33-23.5 56.5T720-80H240Zm280-560q0 17 11.5 28.5T560-600h160L520-800v160Z",
  backups: "M200-160q-33 0-56.5-23.5T120-240q0-33 23.5-56.5T200-320h560q33 0 56.5 23.5T840-240q0 33-23.5 56.5T760-160H200Zm0-480q-33 0-56.5-23.5T120-720q0-33 23.5-56.5T200-800h560q33 0 56.5 23.5T840-720q0 33-23.5 56.5T760-640H200Zm0 240q-33 0-56.5-23.5T120-480q0-33 23.5-56.5T200-560h560q33 0 56.5 23.5T840-480q0 33-23.5 56.5T760-400H200Zm68.5-291.5Q280-703 280-720t-11.5-28.5Q257-760 240-760t-28.5 11.5Q200-737 200-720t11.5 28.5Q223-680 240-680t28.5-11.5Zm0 240Q280-463 280-480t-11.5-28.5Q257-520 240-520t-28.5 11.5Q200-497 200-480t11.5 28.5Q223-440 240-440t28.5-11.5Zm0 240Q280-223 280-240t-11.5-28.5Q257-280 240-280t-28.5 11.5Q200-257 200-240t11.5 28.5Q223-200 240-200t28.5-11.5Z",
  hostopt: "M360-400v-160q0-17 11.5-28.5T400-600h160q17 0 28.5 11.5T600-560v160q0 17-11.5 28.5T560-360H400q-17 0-28.5-11.5T360-400Zm0 240v-40h-80q-33 0-56.5-23.5T200-280v-80h-40q-17 0-28.5-11.5T120-400q0-17 11.5-28.5T160-440h40v-80h-40q-17 0-28.5-11.5T120-560q0-17 11.5-28.5T160-600h40v-80q0-33 23.5-56.5T280-760h80v-40q0-17 11.5-28.5T400-840q17 0 28.5 11.5T440-800v40h80v-40q0-17 11.5-28.5T560-840q17 0 28.5 11.5T600-800v40h80q33 0 56.5 23.5T760-680v80h40q17 0 28.5 11.5T840-560q0 17-11.5 28.5T800-520h-40v80h40q17 0 28.5 11.5T840-400q0 17-11.5 28.5T800-360h-40v80q0 33-23.5 56.5T680-200h-80v40q0 17-11.5 28.5T560-120q-17 0-28.5-11.5T520-160v-40h-80v40q0 17-11.5 28.5T400-120q-17 0-28.5-11.5T360-160Zm320-120v-400H280v400h400Z",
  ops: "M560-600q-17 0-28.5-11.5T520-640v-160q0-17 11.5-28.5T560-840h240q17 0 28.5 11.5T840-800v160q0 17-11.5 28.5T800-600H560ZM160-440q-17 0-28.5-11.5T120-480v-320q0-17 11.5-28.5T160-840h240q17 0 28.5 11.5T440-800v320q0 17-11.5 28.5T400-440H160Zm400 320q-17 0-28.5-11.5T520-160v-320q0-17 11.5-28.5T560-520h240q17 0 28.5 11.5T840-480v320q0 17-11.5 28.5T800-120H560Zm-400 0q-17 0-28.5-11.5T120-160v-160q0-17 11.5-28.5T160-360h240q17 0 28.5 11.5T440-320v160q0 17-11.5 28.5T400-120H160Z",
  more: "M240-400q-33 0-56.5-23.5T160-480q0-33 23.5-56.5T240-560q33 0 56.5 23.5T320-480q0 33-23.5 56.5T240-400Zm240 0q-33 0-56.5-23.5T400-480q0-33 23.5-56.5T480-560q33 0 56.5 23.5T560-480q0 33-23.5 56.5T480-400Zm240 0q-33 0-56.5-23.5T640-480q0-33 23.5-56.5T720-560q33 0 56.5 23.5T800-480q0 33-23.5 56.5T720-400Z",
  cores: "m438-452-56-56q-12-12-28-12t-28 12q-12 12-12 28.5t12 28.5l84 85q12 12 28 12t28-12l170-170q12-12 12-28.5T636-593q-12-12-28.5-12T579-593L438-452Zm29 367q-6-1-12-3-135-45-215-166.5T160-516v-189q0-25 14.5-45t37.5-29l240-90q14-5 28-5t28 5l240 90q23 9 37.5 29t14.5 45v189q0 140-80 261.5T505-88q-6 2-12 3t-13 1q-7 0-13-1Z"
};

function svgIcon(k, size) {
  const sz = size || 18;
  return `<svg class="i" data-ms="${k}" width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">`
    + `<g class="i-o">${ICONS[k] || ICONS.more}</g>`
    + `<g class="i-f" transform="scale(.025) translate(0 960)"><path fill="currentColor" stroke="none" d="${ICONS_M3[k] || ICONS_M3.more}"/></g></svg>`;
}

/* 侧栏分组与顺序照设计稿（界面设计.html 906–911 行的 NAV）：状态 / 用户与流量 /
   网络与配置 / 系统，四组九项；修订与日志在「网络与配置」里（稿 p10 侧栏可点）。
   这里另给一张表而不是改 VIEWS 的顺序：VIEWS 的顺序与 index.html 的 section、
   boot.js 的 BOOT_VIEWS 一起被 TestViewRestoreOnReload 逐项比对，动它等于动三条链。 */
const NAV_GROUPS = [
  ["状态", ["overview"]],
  ["用户与流量", ["inbounds", "traffic"]],
  ["网络与配置", ["outbounds", "gen", "apply"]],
  ["系统", ["hostopt", "ops", "backups"]],
];
/* 「下一步去哪」的文案一律由这张表算出来，不写死。
   页的分组改过一次（更新与证书从「维护」挪到「系统」），写死的路径当场变成谎话，
   用户照着侧栏找不到入口——文案与导航同源才不会走散。 */
function navPath(id) {
  for (const [sec, ids] of NAV_GROUPS) {
    if (!ids.includes(id)) continue;
    const v = VIEWS.find(x => x[0] === id);
    return v ? `${sec} → ${v[1]}` : "";
  }
  return "";
}

/* 分组标题与导航项都用 VIEWS 里的原名，不造简写。 */
function renderNav() {
  const list = visibleViews();
  // 用 VIEWS 判断而不是 list：「修订与日志」不占导航位（hidden），
  // 但停在那页时不该被当成「页面不存在」踢回概览。
  if (!VIEWS.some(([k]) => k === CURRENT)) CURRENT = "overview";
  const byId = Object.fromEntries(VIEWS.map(v => [v[0], v]));
  const canSee = new Set(list.map(v => v[0]));
  let html = "";
  /* 工具带隔线：M3 竖排轨里把「目的地」和「修订/备份」分开的那条线。
     单独成元素而不是写成 apply 的 border，是为了让两段项的盒高与项距全轨一致
     （写成 padding-top 会把工具项撑到 72，一列两种项高，选中指示器还会穿过去）。
     其它皮肤 display:none，不占位；order 交给 CSS，只有 M3 会把它挪到工具带前。 */
  html += `<div class="rail-sep" aria-hidden="true"></div>`;
  NAV_GROUPS.forEach(([sec, ids]) => {
    const rows = ids.filter(id => byId[id] && (canSee.has(id) || id === "apply"));
    if (!rows.length) return;
    html += `<div class="nav-sec">${escHtml(sec)}</div>`;
    rows.forEach(id => {
      const label = byId[id][1];
      const short = NAV_SHORT[id] || label;
      html += `<button class="nav-item${id===CURRENT?" on":""}" data-v="${id}" title="${escHtml(label)}">
      ${svgIcon(id, 18)}<span class="nv-l">${escHtml(label)}</span><span class="nv-s">${escHtml(short)}</span></button>`;
    });
  });
  $("nav").innerHTML = html;

  // 三条是切页，两条是动作（应用开弹窗、更多开抽屉），动作直接走事件委托。
  $("navMobile").innerHTML = MOBILE_NAV.map(([k, label]) => {
    const attr = k === "apply" ? 'data-act="openApply"'
      : k === "more" ? 'data-act="openMoreSheet"' : `data-v="${k}"`;
    const on = k !== "apply" && k !== "more" && k === CURRENT ? " on" : "";
    return `<button class="mnav-item${on}" ${attr} aria-label="${label}">
      ${svgIcon(k, 18)}<span>${label}</span></button>`;
  }).join("");

  let mh = "", mlast = null;
  list.forEach(([v, label, sec]) => {
    if (sec !== mlast) {
      if (mlast !== null) mh += "</div>";
      mh += `<div class="more-sec">${sec}</div><div class="more-grid">`;
      mlast = sec;
    }
    mh += `<button class="more-item${v===CURRENT?" on":""}" data-v="${v}">
      ${svgIcon(v, 15)}<span>${label}</span></button>`;
  });
  if (mlast !== null) mh += "</div>";
  /* 手机底栏把位置让给 44/48 的主题入口，退出登录收到「更多」末尾；
     桌面仍保留侧栏底部的退出按钮。 */
  mh += `<div class="more-sec">账号</div><div class="more-grid">`
    + `<button class="more-item" data-act="logout">${svgIcon("logout", 15)}<span>退出登录</span></button>`
    + `</div>`;
  $("moreBody").innerHTML = mh;
}
renderNav();
$("navMobile").addEventListener("click", e => {
  const b = e.target.closest("[data-v]");
  if (b) goto(b.dataset.v);
});
$("moreBody").addEventListener("click", e => {
  const b = e.target.closest("[data-v]");
  if (b) { closeMoreSheet(); goto(b.dataset.v); }
});
function openMoreSheet() {
  if (!lastOpenOverlay()) FOCUS_BACK = document.activeElement;
  $("moreSheet").classList.add("show");
  syncBodyLock();
  const first = focusables($("moreSheet"))[0];
  if (first) setTimeout(() => first.focus({preventScroll:true}), 0);
}
function closeMoreSheet() { $("moreSheet").classList.remove("show"); syncBodyLock(); restoreFocus(); }

/* ---- 窄屏可用性 ---- */
/* 导航条在 960px 以下变成横向可滑的一行。切到靠后的页面时，选中的入口可能
   整个在视口外：用户既看不到「我在哪一页」，也找不到回去的路。
   只动导航条自己的 scrollLeft，不用 scrollIntoView——那会连 .main 一起滚，
   页面会莫名跳一下。 */
function scrollNavToActive() {
  const nav = $("nav");
  if (!nav || nav.scrollWidth <= nav.clientWidth + 1) return;
  const on = nav.querySelector(".nav-item.on");
  if (!on) return;
  const nb = nav.getBoundingClientRect(), ob = on.getBoundingClientRect();
  const left = ob.left - nb.left + nav.scrollLeft;
  nav.scrollLeft = Math.max(0, left - (nb.width - ob.width) / 2);
}
/* 表格列多时 .tbl-wrap 会横向截断，但界面上没有任何「还能往右滑」的迹象，
   手机上常以为缺的那一列根本不存在。提示必须放在滚动容器**外面**（兄弟节点），
   放里面会被横向滚动一起带走。只处理当前可见的表格：display:none 的 view
   量不出 scrollWidth，会被误判成「不用滑」。 */
function markScrollableTables() {
  document.querySelectorAll(".view.active .tbl-wrap, .overlay.show .tbl-wrap").forEach(w => {
    const can = w.scrollWidth > w.clientWidth + 2;
    let hint = w.previousElementSibling;
    if (hint && !hint.classList.contains("tbl-hint")) hint = null;
    if (can && !hint) {
      const el = document.createElement("div");
      el.className = "tbl-hint";
      el.textContent = "← 左右滑动查看全部列 →";
      w.parentNode.insertBefore(el, w);
    } else if (!can && hint) hint.remove();
  });
}
let __navResizeTimer;
addEventListener("resize", () => {
  clearTimeout(__navResizeTimer);
  __navResizeTimer = setTimeout(() => { markScrollableTables(); scrollNavToActive(); }, 120);
});
requestAnimationFrame(scrollNavToActive);

/* 委托挂在整条侧栏而不是 #nav：M3 会把「备份 / 偏好」两项搬进轨道底部，
   挂在 #nav 上它们就点不动了（搬节点不改事件，改的是委托范围）。 */
document.querySelector("#app .side").addEventListener("click", e => {
  // 底栏的「偏好」钮不在 #nav 里、也不再是 .nav-item（v3.4.3 起它跟主题/退出同排），
  // 委托必须把它一起接住，否则那颗钮点了没反应。
  const b = e.target.closest(".nav-item,.foot-btn[data-v]");
  if (b) goto(b.dataset.v);
});
/* sect 可选：设置页分了三组，从别处「去改某一项」跳过来时要直接落到那一组，
   否则用户按提示进去只看到「常用」，找不到「组件更新」。 */
/* animate=false 只给刷新恢复用（restoreView）：首屏不播入场动画，
   见 index.html 的 .view.active.enter 与 html[data-boot] 规则。 */
function goto(v, sect, animate = true) {
  // 旧页名先展开。必须在权限检查之前：clients 已不在 VIEWER_VIEWS 里，
  // 但它合并后的 inbounds 在，顺序反了会把只读账号踢回概览。
  const alias = VIEW_ALIAS[v];
  if (alias) {
    v = alias[0];
    if (!sect) sect = alias[1];
  }
  // 只读账号直接跳走隐藏页时，退回概览——避免「页面空白 + 一串 403」。
  // 但退回去要说话：以前是静默弹回，用户以为点了没反应/面板坏了。
  if (isViewer() && !VIEWER_VIEWS.includes(v)) {
    if (animate !== false) toast("当前账号是只读角色，看不到「" + (TITLES[v] || v) + "」，已留在概览", "warn");
    v = "overview";
  }
  // 首帧分段标记由下面的 setVSect 按需重建；先撤掉，否则它的 !important
  // 会压住 JS 刚设的 hidden。设置页那套由 setSect() 自己撤，这里管分段。
  document.documentElement.removeAttribute("data-boot-vsec");
  CURRENT = v;
  // 记住当前页：刷新后 boot.js 会在首帧直接画这一页，不用先过一遍概览。
  // 存的是**纠正后**的 v——只读账号点进无权页面时 goto 会退回概览，不能把
  // 那个页面写进偏好，否则下次刷新又白闪一次再被踢回来。
  // 这是界面偏好而非会话身份，所以登出时不清：换账号回来仍停在熟悉的页面。
  try { localStorage.setItem("triune_view", v); } catch (_) {}
  // 给 CSS 一个「现在是哪一页」的钩子：手机端常驻的「应用」按钮在设置页（有自己的
  // 常驻保存条）和应用页（本来就在那儿）要藏起来，否则两套按钮叠在一起。
  document.body.dataset.view = v;
  document.querySelectorAll(".nav-item,.foot-btn[data-v],.more-item,.mnav-item[data-v]").forEach(b =>
    b.classList.toggle("on", b.dataset.v === v));
  // 入场动画只给真正切页：刷新恢复（restoreView 传 animate=false）不播，
  // 否则首帧从 opacity:0 淡入，又是那下整页闪。
  VIEWS.forEach(([k]) => {
    const el = $("v-" + k), on = k === v;
    el.classList.toggle("active", on);
    el.classList.toggle("enter", !!animate && on);
  });
  // 切页回到顶部：窄屏是文档滚动、桌面是 .main 内部滚动，两个都归零。
  // 不归零的话从长页切到短页会停在半空，看着像「上面缺了一块」。
  window.scrollTo(0, 0);
  // 桌面把滚动交给了视图自己（.view.active 是滚动容器），这里一并归零。
  const mn = document.querySelector(".main");
  if (mn) mn.scrollTop = 0;
  document.querySelectorAll(".view").forEach(v => { v.scrollTop = 0; });
  scrollNavToActive();
  markScrollableTables();
  labelize();
  $("pageTitle").textContent = TITLES[v];
  $("pageSub").textContent = SUBS[v] || "";
  loadAll();
  if (v === "overview") {
    setTimeout(loadOverview, 30);
    wbEnsure();                 // 幂等：只加载一次布局并建好卡片头
    setTimeout(loadTodos, 60);  // 待办各来源独立请求，失败互不影响
  }
  if (v === "outbounds") loadOutbounds();
  if (v === "backups") loadBackupInventory();
  if (v === "hostopt") loadHostOpt();
  if (v === "gen") loadSavedConfigs();
  if (v === "settings") {
    /* 分组必须在**当前这个 JS 任务**里恢复。原来 setSectSaved() 排在下面的
       30ms 定时器里，浏览器有充足时间先画一帧 HTML 默认的「常用」再跳回
       「运维」——用户看到的就是「刷新先跳常用」。boot.js 的 data-boot-sect
       只兜住 app.js 执行之前的那段首帧，这里接手时 setSect() 会撤掉标记，
       两边必须得出同一个结果，否则仍会跳一下。
       同步调用是安全的：setSect() 只依赖已在 DOM 里的卡片与角色，
       .active 上面已经摆好，offsetParent 量得到东西。 */
    if (sect && SET_SECTS[sect]) setSect(sect, true);   // 深链接：用户点的，记住它
    else setSectSaved();
    setTimeout(() => {
      loadPanelTLS();
    }, 30);
  }
  /* 合并页的分段：与设置页同理，必须在这个 JS 任务里定下来。sect 有值
     说明是从旧页名或深链接来的，记进偏好——用户点的位置值得记住。 */
  if (VSECTS[v]) {
    if (sect && VSECTS[v].order.includes(sect)) setVSect(v, sect, true);
    else applyVSectSaved(v);
  }
}

/* ================= 命令中枢 =================
   把「找页面」变成一步：全部视图 + 高频动作进同一个索引，Ctrl K 直达。
   动作项只存名字和参数，执行时按名字从 window 取——和事件委托同一套协议，
   不用 eval，CSP 仍是 script-src 'self'。只读账号看不到无权页面（visibleViews
   与侧栏共用一份过滤），隐藏的「修订与日志」也不会凭空冒出来。 */
const CMD_ACTIONS = [
  {act:"openInboundModal", title:"新增入站", group:"常用操作", hint:"入站 端口 协议", icon:"inbounds"},
  {act:"openClientModal", title:"新增用户", group:"常用操作", hint:"用户 账号 配额", icon:"clients"},
  {act:"openApply", title:"应用配置", group:"常用操作", hint:"应用 渲染 生效", icon:"apply"},
  {act:"goto", args:["gen"], title:"生成配置", group:"常用操作", hint:"生成 订阅 客户端", icon:"gen"},
  {act:"loadStatus", title:"刷新状态", group:"常用操作", hint:"刷新 内核 速率", icon:"overview"},
  {act:"goto", args:["backups"], title:"备份管理", group:"常用操作", hint:"备份 容量 清理", icon:"backups"},
  {act:"goto", args:["hostopt"], title:"主机状态", group:"常用操作", hint:"BBR 拥塞控制 体检", icon:"hostopt"}
];
function cmdItems() {
  const shown = visibleViews();
  const views = shown.map(([k, label, sec, sub]) =>
    ({view:k, title:label, group:sec, hint:sub || "", icon:k}));
  /* 合并页里的段也要能直达。「审计」已经不是独立页名，只索引 VIEWS 就搜不到；
     从分段表 + 真实按钮派生，新增页/段自动跟上。只读账号按段表滤掉无权段，
     不靠 DOM 的 hidden——别的页没被 setVSect 走过，那个属性还是初始值。 */
  const sects = [];
  for (const v of shown) {
    const conf = VSECTS[v[0]];
    if (!conf) continue;
    const allowed = isViewer() && VIEWER_VSECTS[v[0]] ? VIEWER_VSECTS[v[0]] : conf.order;
    for (const sec of conf.order) {
      if (!allowed.includes(sec)) continue;
      const btn = document.querySelector('#v-' + v[0] + ' button[data-vsec-go="' + sec + '"]');
      if (!btn) continue;
      const t = btn.cloneNode(true); t.querySelector(".c")?.remove();
      sects.push({view:v[0], sect:sec, title:t.textContent.trim(),
                  group:v[2] + ' · 分段', hint:'', icon:v[0]});
    }
  }
  return CMD_ACTIONS.concat(views, sects);
}
let CMD_FILTERED = [], CMD_SEL = 0;
const cmdRank = (t, s) => { const x = String(t).toLowerCase(); return x === s ? 2 : x.startsWith(s) ? 1 : 0; };
function cmdPaint(q) {
  const s = (q || "").trim().toLowerCase();
  CMD_FILTERED = cmdItems().filter(c =>
    !s || (c.title + " " + c.group + " " + (c.hint || "")).toLowerCase().includes(s))
    // 标题「等于」最优先，「以它开头」次之，只是包含的排后面：搜「审计」要落到
    // 段「审计日志」，而不是名字里也带这两个字的整页「流量与审计」。
    // 只认精确相等时，段标题一旦带了后缀（页签上的「审计日志」）就会被页面项挤掉。
    .sort((a, b) => cmdRank(b.title, s) - cmdRank(a.title, s))
    .slice(0, 16);
  CMD_SEL = 0;
  const host = $("cmdList");
  if (!CMD_FILTERED.length) {
    host.innerHTML = '<div class="cmd-empty">没有匹配的页面或操作</div>';
    return;
  }
  host.innerHTML = CMD_FILTERED.map((c, i) =>
    `<button class="cmd-item${i === 0 ? " on" : ""}" data-act="cmdRun" data-args='${escJson([i])}'>
      <span class="ci">${svgIcon(c.icon, 18)}</span>
      <span class="ct">${escHtml(c.title)}</span>
      <span class="cs">${escHtml(c.group)}</span></button>`).join("");
}
function cmdMove(d) {
  if (!CMD_FILTERED.length) return;
  CMD_SEL = (CMD_SEL + d + CMD_FILTERED.length) % CMD_FILTERED.length;
  document.querySelectorAll("#cmdList .cmd-item").forEach((b, i) =>
    b.classList.toggle("on", i === CMD_SEL));
  const on = document.querySelector("#cmdList .cmd-item.on");
  if (on && on.scrollIntoView) on.scrollIntoView({block:"nearest"});
}
function cmdExec(i) {
  const c = CMD_FILTERED[i];
  if (!c) return;
  closeCommand();
  if (c.view) { goto(c.view, c.sect); return; }
  const fn = window[c.act];
  if (typeof fn === "function") fn.call(document.body, ...(c.args || []));
}
function cmdRun(i) { cmdExec(+i); }
function cmdQuery(v) { cmdPaint(v); }
function openCommand() {
  $("cmdOverlay").classList.add("show");
  $("cmdInput").value = "";
  cmdPaint("");
  syncBodyLock();
  // 下一任务再聚焦：面板刚 show 时部分 Android WebView 还量不到输入框。
  setTimeout(() => $("cmdInput").focus(), 0);
}
function closeCommand() {
  $("cmdOverlay").classList.remove("show");
  syncBodyLock();
}
document.addEventListener("keydown", e => {
  const k = (e.key || "").toLowerCase();
  if ((e.ctrlKey || e.metaKey) && (k === "k" || k === "p")) {
    e.preventDefault();
    $("cmdOverlay").classList.contains("show") ? closeCommand() : openCommand();
    return;
  }
  // Esc 的层级：命令面板 → 抽屉/弹窗 → 主题浮层。以前只有命令面板接管 Escape，
  // 于是「按 Esc 关不掉」成了全站最常见的一处不合预期。弹窗与浮层都按最上层先关。
  if (e.key === "Escape" && !$("cmdOverlay").classList.contains("show")) {
    const ov = lastOpenOverlay();
    if (ov) { e.preventDefault(); closeOverlay(ov); return; }
    if ($("themePop") && $("themePop").classList.contains("show")) {
      e.preventDefault(); closeThemePop(true); return;
    }
  }
  if (!$("cmdOverlay").classList.contains("show")) return;
  if (e.key === "Escape") { e.preventDefault(); closeCommand(); }
  else if (e.key === "ArrowDown") { e.preventDefault(); cmdMove(1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); cmdMove(-1); }
  else if (e.key === "Enter") { e.preventDefault(); cmdExec(CMD_SEL); }
});

/* ================= 命令工作台 =================
   布局存服务端（跨设备一致），localStorage 只作只读账号 / 接口失败时的本机
   降级。卡片可折叠、置顶、排序；拖拽有上移下移按钮作为键盘与触摸的等价
   替代路径——不能只有一种操作方式。 */
/* 首屏只留四张主卡：待办、趋势、内核、快捷动作。
   KPI 大数字与占比/排行收进下面的「更多数据」折叠区，不参与排序与瀑布流；
   旧布局里这三张卡的顺序/折叠/置顶记录会在 wbNormalize 里被过滤掉。 */
const WB_KEYS = ["todo", "trend", "cores", "quick"];
const WB_SETTING = "wb_layout";
let WB = {order: WB_KEYS.slice(), collapsed: [], pinned: []};
let WB_READY = false, WB_RO = null, WB_DRAG = "";

function wbNormalize(raw) {
  const base = {order: WB_KEYS.slice(), collapsed: [], pinned: []};
  try {
    const o = typeof raw === "string" ? JSON.parse(raw) : (raw || {});
    const order = [];
    (Array.isArray(o.order) ? o.order : []).forEach(k => {
      if (WB_KEYS.includes(k) && !order.includes(k)) order.push(k);
    });
    // 新增卡片在旧布局里不存在时补到末尾，不能让它凭空消失。
    WB_KEYS.forEach(k => { if (!order.includes(k)) order.push(k); });
    base.order = order;
    ["collapsed", "pinned"].forEach(f => {
      base[f] = (Array.isArray(o[f]) ? o[f] : []).filter(k => WB_KEYS.includes(k));
    });
  } catch (_) { /* 脏值一律回落默认布局 */ }
  return base;
}
function wbOrder() {
  const p = WB.pinned.filter(k => WB.order.includes(k));
  return p.concat(WB.order.filter(k => !p.includes(k)));
}
/* 卡片头只建一次。之后只改按钮状态与文字，不重建 DOM——否则键盘用户按一次
   「上移」焦点就掉了，等于没有键盘可访问性。 */
function wbInitHeads() {
  document.querySelectorAll("#workbench .wb-card").forEach(card => {
    const k = card.dataset.wb;
    const head = card.querySelector(".wb-head");
    if (!head) return;
    const tools = [
      ["wbToggle", "▾", "折叠或展开"],
      ["wbPin", "★", "置顶"],
      ["wbUp", "↑", "上移"],
      ["wbDown", "↓", "下移"]
    ];
    // 默认只露一个「⋯」与拖拽柄：首屏四张卡各摊五枚图标，会多出 20 个
    // 同权重符号，信息没多，噪声翻倍。折叠/置顶/上移/下移收进同一组，
    // 按钮本身全部保留（键盘与 e2e 仍按原顺序读得到）。
    head.innerHTML = `<h3>${escHtml(card.dataset.title)}<span class="hint">${escHtml(card.dataset.hint || "")}</span></h3>
      <div class="wb-acts">
        <button class="wb-more" data-wb-menu="1" aria-haspopup="menu" aria-expanded="false"
          aria-label="卡片操作「${escHtml(card.dataset.title)}」" title="卡片操作">⋯</button>
        <div class="wb-tools" role="menu">${tools.map(([act, label, tip]) =>
          `<button class="wb-tool" data-act="${act}" data-args='${escJson([k])}' role="menuitem"
             aria-label="${tip}「${escHtml(card.dataset.title)}」" title="${tip}">${label}</button>`).join("")}
        </div>
        <button class="wb-tool wb-grip" data-drag="1" data-key="${k}" draggable="true"
           aria-label="拖动排序「${escHtml(card.dataset.title)}」" title="拖动排序">⠿</button>
      </div>`;
  });
}
function wbCloseMenus(except) {
  document.querySelectorAll(".wb-acts.open").forEach(acts => {
    if (acts === except) return;
    acts.classList.remove("open");
    const b = acts.querySelector("[data-wb-menu]");
    if (b) b.setAttribute("aria-expanded", "false");
  });
}
document.addEventListener("click", e => {
  const trigger = e.target.closest("[data-wb-menu]");
  if (trigger) {
    const acts = trigger.closest(".wb-acts");
    const open = acts.classList.toggle("open");
    trigger.setAttribute("aria-expanded", open ? "true" : "false");
    wbCloseMenus(acts);
    if (open) {
      const first = acts.querySelector(".wb-tools .wb-tool");
      if (first) first.focus({ preventScroll: true });
    }
    return;
  }
  if (e.target.closest(".wb-tools .wb-tool")) { wbCloseMenus(); return; }
  if (!e.target.closest(".wb-acts")) wbCloseMenus();
});
document.addEventListener("keydown", e => { if (e.key === "Escape") wbCloseMenus(); });
function wbPaintHeads() {
  document.querySelectorAll("#workbench .wb-card").forEach(card => {
    const k = card.dataset.wb;
    const folded = WB.collapsed.includes(k), pinned = WB.pinned.includes(k);
    card.classList.toggle("collapsed", folded);
    card.classList.toggle("pinned", pinned);
    const t = card.querySelector('[data-act="wbToggle"]');
    if (t) { t.setAttribute("aria-pressed", folded ? "true" : "false"); t.firstChild.nodeValue = folded ? "▸" : "▾"; }
    const p = card.querySelector('[data-act="wbPin"]');
    if (p) { p.setAttribute("aria-pressed", pinned ? "true" : "false"); }
  });
}
function wbApply() {
  const host = $("workbench");
  if (!host) return;
  wbOrder().forEach(k => {
    const c = host.querySelector(`[data-wb="${k}"]`);
    if (c) host.appendChild(c);
  });
  wbPaintHeads();
  wbMasonry();
}
function wbSave() {
  const val = JSON.stringify(WB);
  try { localStorage.setItem("triune_wb_layout", val); } catch (_) {}
  // 只读账号 / 演示模式写不进服务端也不该报错：本机布局照样可用。
  req("/api/settings", {method:"PUT", body:{[WB_SETTING]: val}}).catch(() => {});
}
async function wbEnsure() {
  if (WB_READY) return;
  WB_READY = true;
  wbMoreInit();
  wbInitHeads();
  wbInitDrag();
  wbInitMasonry();
  let raw = "";
  await loadMe();   // 先等角色：只读账号读 /api/settings 会 403，读不到就直接用本机布局
  if (!isViewer()) {
    try { raw = (await req("/api/settings"))[WB_SETTING] || ""; } catch (_) {}
  }
  if (!raw) { try { raw = localStorage.getItem("triune_wb_layout") || ""; } catch (_) {} }
  WB = wbNormalize(raw);
  wbApply();
}
/* 「更多数据」是披露层，不是卡片：默认收起，不写服务端布局，只记本机偏好。
   展开后再画占比环——canvas 在 hidden 容器里宽度为 0，首帧画会得到空白。 */
const WB_MORE_KEY = "triune_wb_more";
function wbMoreSet(open, save) {
  const body = $("wbMoreBody"), btn = $("wbMoreBtn");
  if (!body || !btn) return;
  body.hidden = !open;
  btn.setAttribute("aria-expanded", open ? "true" : "false");
  /* 双卡的 flex 基准跟着状态走：折叠按可用空间（basis 0），展开按内容（basis auto）。
     只在折叠态用 basis 0，展开后卡片才不会被压扁。 */
  const pair = document.querySelector("#v-overview .ov-pair");
  if (pair) pair.classList.toggle("is-expanded", open);
  if (open) requestAnimationFrame(() => { renderKpis(); renderDonut(); renderRank(); });
  if (save) { try { localStorage.setItem(WB_MORE_KEY, open ? "1" : "0"); } catch (_) {} }
}
function wbMoreInit() {
  const btn = $("wbMoreBtn");
  if (!btn) return;
  let open = false;
  try { open = localStorage.getItem(WB_MORE_KEY) === "1"; } catch (_) {}
  wbMoreSet(open, false);
  btn.addEventListener("click", () => wbMoreSet(btn.getAttribute("aria-expanded") !== "true", true));
}
function wbToggle(k) {
  const i = WB.collapsed.indexOf(k);
  if (i >= 0) WB.collapsed.splice(i, 1); else WB.collapsed.push(k);
  wbPaintHeads(); wbMasonry(); wbSave();
}
function wbPin(k) {
  const i = WB.pinned.indexOf(k);
  if (i >= 0) WB.pinned.splice(i, 1); else WB.pinned.push(k);
  wbApply(); wbSave();
}
function wbStep(k, d) {
  // 置顶段固定，只在非置顶卡片之间排序；否则「置顶」会被悄悄绕过。
  if (WB.pinned.includes(k)) { toast("取消置顶后才能调整顺序", "info"); return; }
  const i = WB.order.indexOf(k), j = i + d;
  if (i < 0 || j < 0 || j >= WB.order.length || WB.pinned.includes(WB.order[j])) return;
  [WB.order[i], WB.order[j]] = [WB.order[j], WB.order[i]];
  wbApply(); wbSave();
}
function wbUp(k) { wbStep(k, -1); }
function wbDown(k) { wbStep(k, 1); }
function wbMoveBefore(from, to) {
  if (from === to || WB.pinned.includes(from) || WB.pinned.includes(to)) return;
  const arr = WB.order.filter(k => k !== from);
  const i = arr.indexOf(to);
  arr.splice(i < 0 ? arr.length : i, 0, from);
  WB.order = arr;
}
function wbInitDrag() {
  const host = $("workbench");
  if (!host) return;
  host.addEventListener("dragstart", e => {
    const h = e.target.closest("[data-drag]");
    if (!h) return;
    WB_DRAG = h.dataset.key;
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", WB_DRAG);
    }
    const c = host.querySelector(`[data-wb="${WB_DRAG}"]`);
    if (c) c.classList.add("dragging");
  });
  host.addEventListener("dragend", () => {
    WB_DRAG = "";
    host.querySelectorAll(".dragging").forEach(c => c.classList.remove("dragging"));
  });
  host.addEventListener("dragover", e => {
    if (!WB_DRAG || !e.target.closest(".wb-card")) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
  });
  host.addEventListener("drop", e => {
    const c = e.target.closest(".wb-card");
    if (!c || !WB_DRAG) return;
    e.preventDefault();
    wbMoveBefore(WB_DRAG, c.dataset.wb);
    WB_DRAG = "";
    host.querySelectorAll(".dragging").forEach(x => x.classList.remove("dragging"));
    wbApply(); wbSave();
  });
}
/* 瀑布流：用 grid-row span 做不等高错落，DOM 顺序 = 视觉顺序 = Tab 顺序。
   不用 column-count（顺序会被按列拆开），也不用 dense（会打乱顺序）。
   手机上 CSS 直接退回单列，这里把 inline span 清干净。 */
function wbMasonry() {
  const host = $("workbench");
  if (!host) return;
  const cards = host.querySelectorAll(".wb-card");
  if (window.matchMedia("(max-width:960px)").matches) {
    cards.forEach(c => { c.style.gridRowEnd = ""; });
    return;
  }
  const cs = getComputedStyle(host);
  const row = parseFloat(cs.gridAutoRows) || 8;
  const gap = parseFloat(cs.rowGap) || 18;
  cards.forEach(c => {
    c.style.gridRowEnd = "";                 // 先回到 CSS 的占位 span，再量真实高度
    const h = c.getBoundingClientRect().height;
    if (h > 0) c.style.gridRowEnd = "span " + Math.max(2, Math.ceil((h + gap) / (row + gap)));
  });
}
function wbInitMasonry() {
  const host = $("workbench");
  if (!host) return;
  if (window.ResizeObserver) {
    WB_RO = new ResizeObserver(() => wbMasonry());
    host.querySelectorAll(".wb-card").forEach(c => WB_RO.observe(c));
  }
  addEventListener("resize", () => setTimeout(wbMasonry, 120));
}

/* 「今天要处理」是注册表：每个 provider 独立请求、独立失败，一个接口挂了
   不影响其它待办。以后要给主机优化加时钟 / 文件描述符 / conntrack 体检，
   在这里挂一个 provider 就行，工作台骨架不用改。 */
const TODO_PROVIDERS = [
  {key:"cores", async run() {
    // 全新机器上最该说的一句话：面板自己不转发流量，没内核什么都不会生效。
    // 以前这条不出现在待办里，新用户只看到「还没有入站」，建完入站又卡在应用。
    // 以前这里只在 OV.cores 为空时才拉一次，首屏很可能拿到「字段还没填」的
    // 占位对象，于是在「3 个已装二进制」的同一屏上写「还没有安装内核」。
    // 判据必须以刚拿到的这份 status 为准。
    if (!STATUS_KNOWN) await loadStatus({quiet:true});
    const cs = (OV.cores || []).filter(c => STATUS_KNOWN);
    if (!cs.length) return null;
    const noPath = cs.filter(c => !c.bin_set);
    const broken = cs.filter(c => c.bin_set && !c.bin_found);
    const noCfg = cs.filter(c => c.bin_found && !c.config_exists);
    const idle = cs.filter(c => c.config_exists && !c.running);
    if (broken.length) return {level:"err", title:"内核路径指向的文件不存在：" + broken.map(c=>c.core).join(" / "),
      text:"在运维页重新指定二进制路径，或重新安装", view:"ops"};
    if (noPath.length === cs.length) return {level:"err", title:"还没有安装内核",
      text:`装一个 sing-box 就能跑起来（${navPath("ops")} → 组件更新，一键安装约半分钟）`, view:"ops"};
    if (noCfg.length) return {level:"warn", title:"还没有生成服务端配置：" + noCfg.map(c=>c.core).join(" / "),
      text:"到「应用配置」生成并应用，内核才能启动", view:"apply"};
    if (idle.length) return {level:"warn", title:"有配置但内核没启动：" + idle.map(c=>c.core).join(" / "),
      text:"到「应用配置」应用一次，或直接重启内核", view:"apply"};
    return null;
  }},
  {key:"inbounds", async run() {
    const j = await req("/api/inbounds");
    const n = Array.isArray(j) ? j.length : (j.items || []).length;
    if (!n) return {level:"warn", title:"还没有入站", text:"先新增一个入站，才能生成客户端配置", view:"inbounds"};
    // 有入站但一条都没启用，等于「建好了但没开门」：订阅拉下来是空的。
    const live = (j || []).filter(i => i.enabled && !i.draft).length;
    if (!live) return {level:"warn", title:"入站还没有启用",
      text:"入站默认是停用的，打开开关并「应用配置」后端口才真正监听", view:"inbounds"};
    return null;
  }},
  {key:"backups", async run() {
    const j = await req("/api/backups/inventory");
    const s = j.summary || {}, p = j.policy || {};
    const total = s.total_bytes || 0;
    const limitMB = +(p.max_mb || 0);
    if (total > 200 * 1048576 || (limitMB > 0 && total > limitMB * 1048576)) {
      return {level:"warn", title:"备份占用 " + fmtBytes(total),
        text:"旧归档里含内核二进制，建议到备份管理设上限并清理", view:"backups"};
    }
    return null;
  }},
  {key:"hostopt", async run() {
    if (isViewer()) return null;   // 只读账号无权读主机优化，别让概览先打一发 403
    const j = await req("/api/host-opt");
    // 判定的是「BBR 此刻有没有在跑」，不是「面板应用过没有」。
    // applied 只说面板动过手；一台早就手工调好 BBR 的主机 applied=false、
    // bbr_active=true，拿 applied 判断就会对它永远挂着这条待办，点进去却
    // 只有一句「与当前生效值一致，应用不会改动系统」。
    if (j.bbr_module && !j.bbr_active) {
      return {level:"info", title:"主机网络可以优化",
        text: j.apply_enabled
          ? "检测到 BBR 可用但当前未生效，面板可以代为应用（会先备份原值）"
          : "检测到 BBR 可用但当前未生效，面板无法代劳，页面里有手动命令",
        view:"hostopt"};
    }
    return null;
  }}
];
async function loadTodos() {
  const host = $("wbTodo");
  if (!host) return;
  const marks = {warn:"!", err:"✕", info:"i", ok:"✓"};
  const out = await Promise.all(TODO_PROVIDERS.map(async p => {
    try { return await p.run(); } catch (_) { return null; }
  }));
  let items = out.filter(Boolean);
  if (!items.length) items = [{level:"ok", title:"一切正常",
    text:"入站、备份占用与主机状态都没有待处理项", view:"overview"}];
  host.innerHTML = items.map(it =>
    `<button class="todo-row" data-act="todoGo" data-args='${escJson([it.view || "overview"])}' title="${escHtml(it.text || it.title)}">
      <span class="todo-ic ${escHtml(it.level || "info")}">${marks[it.level] || "i"}</span>
      <span class="todo-tx"><b>${escHtml(it.title)}</b><span>${escHtml(it.text || "")}</span></span>
      <span class="todo-go">→</span></button>`).join("");
  wbMasonry();
}
function todoGo(view) { goto(view); }

/* ================= Toast / Modal / Confirm ================= */
/* action：可选的行内动作（{label, run}），用来把「下一步」放在报结果的地方。
   有动作的 toast 多停 6 秒；点一下先收掉自己再执行，避免动作弹窗被压在 toast 下面。 */
function toast(msg, type = "ok", action = null) {
  const icons = {ok:"✓", err:"✕", warn:"!", info:"i"};
  const el = document.createElement("div");
  el.className = "toast " + type + (action ? " has-act" : "");
  // 有动作时把图标和文案包成一组：窄屏上换行只发生在「这组」与按钮之间，
  // 否则图标会被单独留在一行。
  const icon = `<b style="color:var(--${type==="info"?"acc-text":type})">${icons[type]||"i"}</b>`;
  el.innerHTML = action
    ? `<span class="toast-msg">${icon}<span>${msg}</span></span>`
    : `${icon}<span>${msg}</span>`;
  const kill = () => { el.classList.add("out"); setTimeout(() => el.remove(), 320); };
  if (action) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "toast-act"; b.textContent = action.label;
    b.addEventListener("click", ev => { ev.stopPropagation(); b.disabled = true; kill(); action.run(); });
    el.appendChild(b);
  }
  $("toasts").appendChild(el);
  setTimeout(kill, action ? 9000 : 3000);
}
let FOCUS_BACK = null;   // 打开浮层前的焦点，关掉后还回去
/* 表单的「看得见的标签」要变成「程序能读的标签」。
   这套界面里绝大多数字段写的是 <div><label>名称</label><input></div>——视觉上
   对齐得很好，但 label 既没有 for、也没包住控件，读屏过去只报「编辑框」。
   这里一次性把它们接上：有 id 就补 for（点标签也能聚焦，顺带把靶子变大），
   没 id 就补 aria-label。包裹型的（<label><input>文字</label>）本来就有隐式标签，
   直接跳过，绝不重复标注。 */
function labelize(root){
  const scope = root || document;
  const clean = t => (t || "").replace(/\s+/g, " ").trim().replace(/[:：]$/, "");
  // 1) 标题式 label：<label>名称</label><input>，把 for 补上（点标签也能聚焦）
  scope.querySelectorAll("#app label, .overlay label").forEach(l => {
    if (l.hasAttribute("for")) return;
    if (l.querySelector("input,select,textarea")) return;      // 包裹型：已有关联
    let n = l.nextElementSibling, ctl = null;
    while (n && !ctl) {
      ctl = n.matches && n.matches("input:not([type=hidden]),select,textarea")
        ? n : (n.querySelector && n.querySelector("input:not([type=hidden]),select,textarea"));
      if (!ctl) n = n.nextElementSibling;
    }
    if (!ctl || ctl.closest("label")) return;
    if (ctl.id) { l.setAttribute("for", ctl.id); return; }
    if (!ctl.getAttribute("aria-label")) {
      const t = clean(l.textContent);
      if (t) ctl.setAttribute("aria-label", t);
    }
  });
  // 2) 没有标题 label 的控件：按「所在行/所在条的说明文字」兜底，最后才用 placeholder
  scope.querySelectorAll("#app input:not([type=hidden]):not([type=button]):not([type=submit]), #app select, #app textarea, .overlay input:not([type=hidden]):not([type=button]):not([type=submit]), .overlay select, .overlay textarea")
    .forEach(ctl => {
      if (ctl.getAttribute("aria-label") || ctl.getAttribute("aria-labelledby")) return;
      if (ctl.closest("label")) return;
      if (ctl.id && document.querySelector('label[for="' + ctl.id + '"]')) return;
      // 规则行里的策略下拉：行名 + 「策略」
      const row = ctl.closest(".set-row");
      if (row && ctl.tagName === "SELECT") {
        const sp = row.querySelector("label span");
        const t = clean(sp && sp.textContent);
        if (t) { ctl.setAttribute("aria-label", t + " 的策略"); return; }
      }
      // 同一小容器里、紧挨在前面的短说明（「下载源」「规则标签」「搜索规则集…」）
      let pv = ctl.previousElementSibling;
      while (pv) {
        const t = clean(pv.textContent);
        if (t && t.length <= 24 && !pv.querySelector("input,select,textarea") && !pv.closest("button,a")) {
          ctl.setAttribute("aria-label", t); return;
        }
        pv = pv.previousElementSibling;
      }
      const ph = clean(ctl.getAttribute("placeholder"));
      if (ph) { ctl.setAttribute("aria-label", ph.replace(/[.。…]+/g, "")); return; }
      const cell = ctl.closest("td");
      if (cell) {
        const t = cell.closest("table");
        const th = t && t.querySelectorAll("thead th")[cell.cellIndex];
        const tt = clean(th && th.textContent);
        if (tt) { ctl.setAttribute("aria-label", tt + " 列"); return; }
      }
      // 最后一道：用 id 当名字，至少读屏不会只报「编辑框」
      if (ctl.id) ctl.setAttribute("aria-label", ctl.id.replace(/_/g, " "));
    });
  // 3) 窄屏卡片化的表格（adm-tbl / obj-tbl / ho-tbl / rev-tbl）：表头在 700 以下被隐藏，值里又没有字段名，
  //    「admin（我） 正常 超级管理员 已开启」四个短词混排，看不出谁是谁。
  //    把表头文字写到每个 td 的 data-th，供 CSS 的 td::before 显示。
  scope.querySelectorAll("table.adm-tbl,table.obj-tbl,table.ho-tbl,table.rev-tbl").forEach(t => {
    const ths = Array.prototype.map.call(t.querySelectorAll("thead th"), th => clean(th.textContent));
    t.querySelectorAll("tbody tr").forEach(tr => {
      Array.prototype.forEach.call(tr.children, (td, i) => {
        /* 合并单元格的整行（空态、加载中）不是一条对象的字段表：给它挂上「时间 / 名称」
           这类前缀，读起来像「这一格属于那一列」，而它其实横跨整张表。 */
        if (td.hasAttribute("colspan")) return;
        if (ths[i] && !td.hasAttribute("data-th")) td.setAttribute("data-th", ths[i]);
      });
    });
  });
}
function openModal(id){
  const ov = $(id);
  if (!lastOpenOverlay()) FOCUS_BACK = document.activeElement;
  ov.classList.add("show");
  // 上次关掉时停在中段的弹窗，再打开应该从头看；顺带重算表格横滑提示
  const m = ov.querySelector(".modal>.mbody") || ov.querySelector(".modal"); if (m) m.scrollTop = 0;
  markScrollableTables();
  syncBodyLock();
  labelize(ov);
  // 焦点进门：不挪焦点的话，键盘用户按 Tab 会从背景页面继续走，
  // 视觉上弹窗开着、焦点却在后面（UI-06 的另一半）。
  // 标题里的「?」不是进门落点：它是 help 按钮，focus 就会展开解释气泡，
  // 弹窗一开气泡就糊在正文上（#mApply 首版如此）。跳过它取后面第一个。
  const first = focusables(ov.querySelector(".modal") || ov).filter(x => !x.classList.contains("qh"))[0];
  if (first) setTimeout(() => first.focus({preventScroll:true}), 0);
}
function closeModal(id){ $(id).classList.remove("show"); syncBodyLock(); restoreFocus(); }
/* 最上层的浮层：弹窗与抽屉都铺满视口，按 DOM 里最后一个显示的算。
   弹窗都写在 body 末尾且互不嵌套，所以「最后一个」就是「最上层」。 */
function lastOpenOverlay(){
  const list = document.querySelectorAll(".overlay.show,.more-sheet.show");
  return list.length ? list[list.length - 1] : null;
}
function closeOverlay(el){
  if (!el) return;
  if (el.classList.contains("more-sheet")) closeMoreSheet();
  else closeModal(el.id);
}
function restoreFocus(){
  if (lastOpenOverlay()) return;   // 还压着别的层，不要抢焦点
  if (FOCUS_BACK && FOCUS_BACK.isConnected && typeof FOCUS_BACK.focus === "function") {
    FOCUS_BACK.focus({preventScroll:true});
  }
  FOCUS_BACK = null;
}
function focusables(box){
  if (!box) return [];
  return [...box.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
    .filter(x => x.offsetParent !== null || x === document.activeElement);
}
/* Tab 圈在弹窗里。以前没有这一条：Tab 第 28 次起焦点跑到背景页面，
   键盘用户会在「看不见的控件」上打转。 */
function trapTab(e){
  if (e.key !== "Tab") return false;
  const ov = lastOpenOverlay();
  if (!ov) return false;
  const box = ov.querySelector(".modal") || ov;
  const f = focusables(box);
  if (!f.length) return false;
  const first = f[0], last = f[f.length - 1];
  if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); return true; }
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); return true; }
  if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); return true; }
  return true;   // 在圈内，放行
}
document.addEventListener("keydown", e => { trapTab(e); }, true);
/* 顶栏那两枚常驻快捷动作（新增入站 / 生成配置）已在 v3.4.4「去掉与页内重复的入口」
   时从 DOM 里删掉，跟着走的 dedupeCmdbar() 从那一刻起每次都 `querySelector` 取到 null
   直接早退——留着它只会让后来的人以为「顶栏还做着一层去重」。v3.5.5 一并删掉。 */
/* 弹窗开着时锁住页面滚动。窄屏是文档滚动，不锁的话手指在遮罩上一拖，
   背后的页面跟着滑，看着像整页在抖。按 DOM 现状重算而不做计数——
   计数一旦漏减就会把页面永久锁死，那是比不锁严重得多的故障。 */
function syncBodyLock(){
  // 按 DOM 现状重算，绝不计数：计数漏减会把页面永久锁死。
  const modal = document.querySelector(".overlay.show") ? "hidden" : "";
  // 命令面板与「更多」抽屉不是 .overlay（定位方式不同），但同样是铺满视口的
  // 浮层，漏掉任一个窄屏上手指一拖背后的文档就跟着滚。
  const layer = document.querySelector(".cmd-overlay.show,.more-sheet.show") ? "hidden" : "";
  document.body.style.overflow = modal || layer;
  // 浮层开着时把 toast 挪到下方：顶部 toast 会盖住弹层标题和右上关闭按钮，
  // 提示还没看完，用户先找不到自己开的是哪个弹层、也点不到关。
  const anyOverlay = !!document.querySelector(".overlay.show,.cmd-overlay.show,.more-sheet.show");
  document.body.toggleAttribute("data-overlay", anyOverlay);
}
function ask(title, text) {
  return new Promise(resolve => {
    $("cf_title").textContent = title; $("cf_text").textContent = text;
    openModal("mConfirm");
    $("cf_ok").onclick = () => { closeModal("mConfirm"); resolve(true); };
    $("mConfirm").onclick = e => { if (e.target === $("mConfirm")) resolve(false); };
  });
}
function viewContent(title, body) { $("vw_title").textContent = title; $("vw_body").textContent = body; openModal("mView"); }

/* ================= 主题：亮暗 × 色彩方案 =================
   以前 8 个主题是一维列表，色块上只画了一个主色：浅色和曜石看着都是蓝，
   点下去一个是白底一个是黑底。现在拆成两层，色块画的是**真实配色组合**。 */
const SCHEMES = [
  ["azure", "蔚蓝"], ["indigo", "靛夜"], ["forest", "森野"], ["rose", "玫瑰"],
  ["solar", "暖阳"], ["steel", "雾蓝"], ["ocean", "海盐"], ["violet", "紫罗兰"]
];
const MODE_NAME = { light: "浅色", dark: "暗色" };
// 旧版把亮暗和配色揉进一个 theme id。升级后要把 localStorage 里的旧值
// 翻译成「模式 + 方案」，否则老用户打开面板会掉回默认配色。
const LEGACY_THEME = {
  light: ["light", "azure"], dark: ["dark", "azure"], midnight: ["dark", "indigo"],
  forest: ["dark", "forest"], rose: ["dark", "rose"],
  solar: ["light", "solar"], steel: ["light", "steel"], ocean: ["light", "ocean"]
};
let themeMode = "light", themeScheme = "azure";

/* 预览色直接从 CSS 变量读：预览和真实主题共用同一份定义，
   不会出现「色块是这种蓝、应用后是那种蓝」。读不到（老浏览器）时给个兜底。
 *
 * 必须临时把 data-mode / data-scheme 挂到 <html> 上再读：令牌规则的选择器是
 * `html[data-mode="…"][data-scheme="…"]`，只对根元素生效，不是「任意带这个
 * 属性的元素」。之前的写法是插一个带这两个属性的探针 div，它一条规则都匹配
 * 不到，getComputedStyle 读回来的全是继承自 <html> 的当前方案——于是七张卡
 * 画的是同一套颜色，一换配色所有预览跟着变。
 * 读完整份还原，同一任务内不产生绘制，肉眼看不到这次切换。
 * 结果按「模式|方案」缓存：令牌是静态的，打开浮层不该反复逼样式重算。 */
const schemeVarCache = new Map();
function schemeVars(mode, scheme) {
  const key = mode + "|" + scheme;
  const cached = schemeVarCache.get(key);
  if (cached) return cached;
  const root = document.documentElement;
  const prevMode = root.getAttribute("data-mode");
  const prevScheme = root.getAttribute("data-scheme");
  let out;
  try {
    root.setAttribute("data-mode", mode);
    root.setAttribute("data-scheme", scheme);
    const cs = getComputedStyle(root);
    const g = k => (cs.getPropertyValue(k) || "").trim();
    out = {
      bg: g("--bg") || "#ffffff", side: g("--side") || "#ffffff", card: g("--card") || "#ffffff",
      text: g("--text") || "#111111", line: g("--line") || "#dddddd",
      acc: g("--acc") || "#3b82f6", acc2: g("--acc2") || "#8b5cf6",
      muted: g("--muted") || "#888888", ok: g("--ok") || "#16a34a",
      err: g("--err") || "#dc2626", chart: g("--chart-down") || "#22c55e",
      code: g("--code-bg") || "#f1f4f9"
    };
  } finally {
    if (prevMode === null) root.removeAttribute("data-mode"); else root.setAttribute("data-mode", prevMode);
    if (prevScheme === null) root.removeAttribute("data-scheme"); else root.setAttribute("data-scheme", prevScheme);
  }
  schemeVarCache.set(key, out);
  return out;
}
/* 预览卡上每个色块对应哪个 CSS 变量、悬停时显示什么名字。
   数量比旧版多一倍：颜色方案现在同时决定语义色、图表色与代码块底色，
   缩略图必须把这些层都画出来，用户才能一眼看出「这是一整套配色」。
   renderSchemes() 第一次建 DOM，之后只改已有节点的 style/title/class。 */
/* 一张卡下面只摆 5 枚：主色、辅色、成功、图表、正文。
   原来的 8 枚里四项是「底色」（bg/side/card/text），浅色方案下几乎同色，
   一排看过去像一串空心点；底色本来就由卡上的缩略页面表达，不必再列一遍。
   第 5 枚取 text 而不是 bg：浅色方案里 bg 是近白，白点落在白卡上仍读作空位，
   而 text 是正文墨色，明暗两套会翻转，既是实心点也带信息。 */
const SCHEME_DOTS = [
  ["acc", "主色"], ["acc2", "辅色"], ["ok", "成功"], ["chart", "图表"], ["text", "正文"]
];
/* 方案卡顶部只有一条色样条（v3.7.2）：底色 / 卡片色 / 主色 / 辅色四段。
   以前这里是一张 11 个节点的缩略页面，八套骨架同形、只有颜色不同——手机档
   每张卡一半以上高度花在重复同一张图上，八套要滚两屏。 */
function schemeMarkup([id, name]) {
  return `<button class="scheme" data-s="${id}">
      <span class="bar"></span>
      <span class="nm"><b>${name}</b><span class="chk">✓</span></span>
      <span class="dots">${SCHEME_DOTS.map(() => "<i></i>").join("")}</span>
      <span class="hex">—</span>
    </button>`;
}
/* 增量刷新一张预览卡。原来每次切主题都用 innerHTML 重建 7 张（每张 12 个
   节点），弹窗里的网格会整块闪一下。这里一个节点都不换：文字用
   textNode.nodeValue 改（characterData，不是 childList），颜色只写 style，
   选中态只切 class——MutationObserver 盯 childList 应当一条都记不到。 */
function paintScheme(btn, id, name) {
  const c = schemeVars(themeMode, id);
  btn.classList.toggle("on", id === themeScheme);
  btn.title = MODE_NAME[themeMode] + " · " + name;
  const bar = btn.querySelector(".bar");
  /* 五段：底色 / 卡片色 / 正文墨色 / 主色 / 辅色。中间那段墨色是必要的——亮色方案下
     底色与卡片色都近白，只有两段的条看起来像没画完；墨色一进来，明暗两套都能读。 */
  bar.style.background =
    `linear-gradient(90deg,${c.bg} 0 22%,${c.card} 22% 42%,${c.text} 42% 56%,${c.acc} 56% 80%,${c.acc2} 80% 100%)`;
  bar.style.borderColor = c.line;
  const dots = btn.querySelectorAll(".dots i");
  SCHEME_DOTS.forEach(([k, label], i) => {
    dots[i].style.background = c[k];
    dots[i].title = `${label} ${c[k]}`;
  });
  btn.querySelector(".hex").firstChild.nodeValue = `${c.acc} · ${c.acc2}`;
}
/* 弹窗头部一行把三根轴都说全：亮暗 · 配色 · 皮肤。
   原版皮肤不加尾巴——多数人从不切皮肤，头部不该多挂一个「原版」。 */
function themeLabel() {
  const cur = SCHEMES.find(s => s[0] === themeScheme);
  const base = MODE_NAME[themeMode] + " · " + (cur ? cur[1] : "蔚蓝");
  return themeSkin === "base" ? base : base + " · " + (SKIN_NAME[themeSkin] || "");
}
function paintThemeHead() {
  const now = $("themeNow");
  if (now) now.textContent = themeLabel();
}
function renderSchemes() {
  const cur = SCHEMES.find(s => s[0] === themeScheme);
  paintThemeHead();
  $("schemeN").textContent = SCHEMES.length + " 套";
  document.querySelectorAll("#modeSeg button").forEach(b => b.classList.toggle("on", b.dataset.mode === themeMode));
  const host = $("schemes");
  if (!host.children.length) host.innerHTML = SCHEMES.map(schemeMarkup).join("");
  [...host.querySelectorAll(".scheme")].forEach(btn => {
    const s = SCHEMES.find(x => x[0] === btn.dataset.s);
    if (s) paintScheme(btn, s[0], s[1]);
  });
}
let themeSwitchSeq = 0;
/* 切换瞬间给 <html> 挂 data-theme-switch：index.html 用它把整页的
   transition/animation 压成 none，CSS 变量一次换到位，不再插值出一串
   中间色。两帧后撤——一帧让浏览器按「无过渡」算出新样式，第二帧兜住
   样式重算与合成。序号挡住连点：前一次的定时器不能撤掉后一次的标记。 */
function markThemeSwitch() {
  const r = document.documentElement;
  const seq = ++themeSwitchSeq;
  r.setAttribute("data-theme-switch", "");
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (seq === themeSwitchSeq) r.removeAttribute("data-theme-switch");
  }));
}
function applyTheme() {
  markThemeSwitch();   // 必须排在改 data-mode/scheme 之前，同一个 JS 任务里
  const r = document.documentElement;
  r.dataset.mode = themeMode;
  r.dataset.scheme = themeScheme;
  localStorage.setItem("triune_mode", themeMode);
  localStorage.setItem("triune_scheme", themeScheme);
  localStorage.removeItem("triune_theme");
  // 主屏图标启动后的状态栏 / 任务切换器顶色跟着主题走。
  // manifest 里的 theme_color 是静态的（只能是浅色），深色主题下会露出
  // 一条浅色顶栏；这里按当前 --bg 覆盖一次，装到主屏后才不会突兀。
  const tc = document.querySelector('meta[name="theme-color"]');
  if (tc) {
    const bg = getComputedStyle(r).getPropertyValue("--bg").trim();
    if (bg) tc.setAttribute("content", bg);
  }
  setTimeout(() => { if (typeof redrawCharts === "function") redrawCharts(); }, 60);
}
/* 密度与圆角是独立于明暗、配色的两根轴：外观偏好只存本机，和服务端配置无关。
   改它们同样要压掉一帧过渡（圆角/内距都在 transition 里），所以复用
   markThemeSwitch()。boot.js 会在首帧就恢复属性，避免刷新后先画默认档。 */
const DENSITIES = ["compact", "comfortable"];
const RADII = ["sharp", "normal", "soft"];
let themeDensity = "comfortable", themeRadius = "normal";
function paintAxes() {
  markThemeSwitch();
  const r = document.documentElement;
  r.dataset.density = themeDensity;
  if (themeRadius === "normal") r.removeAttribute("data-radius");
  else r.dataset.radius = themeRadius;
  localStorage.setItem("triune_density", themeDensity);
  localStorage.setItem("triune_radius", themeRadius);
  document.querySelectorAll("#densitySeg button").forEach(b =>
    b.classList.toggle("on", b.dataset.v === themeDensity));
  document.querySelectorAll("#radiusSeg button").forEach(b =>
    b.classList.toggle("on", b.dataset.v === themeRadius));
  setTimeout(() => { if (typeof redrawCharts === "function") redrawCharts(); }, 60);
}
function setDensity(v) {
  if (!DENSITIES.includes(v) || v === themeDensity) return;
  themeDensity = v; paintAxes();
}
function setRadius(v) {
  if (!RADII.includes(v) || v === themeRadius) return;
  themeRadius = v; paintAxes();
}
/* 皮肤是第三根轴：只改形状与材质，配色仍由 mode/scheme 决定。
   与密度/圆角一样只存本机，且首帧已由 boot.js 写过 data-skin。 */
const SKINS = ["base", "hig", "m3", "ant"];
const SKIN_NAME = { base: "默认", hig: "Apple HIG", m3: "Material 3", ant: "Ant Design" };
let themeSkin = "base";
function paintSkin(persist = true) {
  markThemeSwitch();
  document.documentElement.dataset.skin = themeSkin;
  if (persist) localStorage.setItem("triune_skin", themeSkin);
  document.querySelectorAll("#skinSeg button").forEach(b => {
    const on = b.dataset.skinId === themeSkin;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  paintThemeHead();   // 切换皮肤后头部那行也要跟着变
  composeSkin();      // 三套骨架的节点归属不同，见 composeSkin
  setTimeout(() => { if (typeof redrawCharts === "function") redrawCharts(); }, 60);
}
/* 三套骨架不是同一份 DOM 换样式：
   · 主操作「应用配置」是同一个节点——原版/M3 留在侧栏（M3 由 CSS 固定成 FAB），
     HIG 挪进统一工具栏当默认按钮。复制节点会让同 id 的两枚按钮抢事件与 aria。
   · 状态三件（内核 / 实时 / 版本）也不该待在同一个位置：HIG 是工具栏的
     「标题 + 副标题」，M3 的 app bar 只放标题和动作，状态降为内容顶部的一排
     chip。窄屏（<=960）一律回到命令条里，手机那套有自己的底栏。
   只搬节点，不重建，节点上挂的事件与 aria 都跟着走。 */
function composeSkin() {
  const bar = $("cmdbar"), side = document.querySelector("#app .side"),
        main = document.querySelector("#app .main");
  if (!bar || !side || !main) return;
  const wide = window.innerWidth > 960;
  /* 状态三件在 M3 下被搬到 .main（命令条的兄弟），只在 bar 子树里找会漏：
     从 M3 切回 HIG/原版时取到 null，后面整段搬移静默跳过，状态行就留在
     内容区顶部、版本串顶着窗口右缘。所以从 .main 这一级往下找。 */
  const btn = $("sideApply"), status = main.querySelector(".cmd-status"),
        page = bar.querySelector(".cmd-page"), logo = side.querySelector(".logo");

  /* 品牌是同一节点：HIG 宽屏进统一工具栏左段，其余位置留在源列表顶部。
     复制会得到两个 .logo，切皮肤时旧的不会消失。 */
  if (logo) {
    const wantBar = wide && themeSkin === "hig";
    if (wantBar && logo.parentElement !== bar) bar.insertBefore(logo, bar.firstChild);
    else if (!wantBar && logo.parentElement !== side) side.insertBefore(logo, side.firstChild);
  }

  if (status) {
    if (wide && themeSkin === "hig" && page) {
      if (status.parentElement !== page) page.appendChild(status);
    } else if (wide && themeSkin === "m3") {
      if (status.previousElementSibling !== bar) bar.after(status);
    } else if (status.parentElement !== bar) {
      bar.appendChild(status);
    }
  }

  if (btn) {
    const wantBar = wide && themeSkin === "hig";
    const host = wantBar ? bar : side;
    if (btn.parentElement !== host) {
      if (wantBar) {
        // 插在「页面名」与动作之间：工具栏最右是主按钮
        bar.appendChild(btn);
      } else {
        const foot = side.querySelector(".side-foot");
        side.insertBefore(btn, foot || null);
      }
    }
  }

  /* 九项入口始终留在 #nav：跨皮肤 DOM 同构（DPP §7.1），M3 只在 CSS 里
     用 margin-top:auto 把「备份 / 偏好」压到轨道底部，不再搬节点。 */

  // 搜索触发器的快捷键提示按平台写：Apple 用 ⌘，其余用 Ctrl
  const kbd = bar.querySelector(".cmd-trigger .kbd");
  if (kbd) {
    const want = wide && themeSkin === "hig" ? "⌘K" : "Ctrl K";
    if (kbd.textContent !== want) kbd.textContent = want;
  }
}
window.addEventListener("resize", () => { if (typeof composeSkin === "function") composeSkin(); });

function setSkin(v) {
  if (!SKINS.includes(v) || v === themeSkin) return;
  themeSkin = v; paintSkin();
}
function setMode(m) { if (!MODE_NAME[m] || m === themeMode) return; themeMode = m; applyTheme(); renderSchemes(); }
function setScheme(s) { if (s === themeScheme) return; themeScheme = s; applyTheme(); renderSchemes(); }
$("schemes").addEventListener("click", e => {
  const b = e.target.closest(".scheme");
  if (b) setScheme(b.dataset.s);
});
function openThemePop() {
  FOCUS_BACK = document.activeElement;
  const el = $("themePop"); if (!el) return;
  el.inert = false;
  el.setAttribute("aria-hidden", "false");
  el.classList.add("show");
  // 关闭态用 visibility:hidden 退出 Tab 序列；打开后先强制一次样式落盘，
  // 否则紧接着的 focus() 还会打在「不可见」状态上（移动端复现）。
  void el.offsetWidth;
  // 窄屏上必须让 HIG 的侧栏暂时不是 containing block，见 index.html 的媒体查询
  document.documentElement.dataset.tpop = "1";
  const btn = $("themeBtn"); if (btn) btn.setAttribute("aria-expanded", "true");
  const first = focusables(el)[0];
  // visibility 从 hidden 切到 visible 的同一帧里 focus() 会被浏览器拒绝，
  // 等一个短任务再落焦点；50ms 远小于浮层 160ms 的淡入，用户感知不到。
  if (first) setTimeout(() => first.focus({preventScroll:true}), 50);
}
function closeThemePop(restore = false) {
  const el = $("themePop"); if (!el) return;
  el.classList.remove("show");
  el.inert = true;
  el.setAttribute("aria-hidden", "true");
  delete document.documentElement.dataset.tpop;
  const btn = $("themeBtn"); if (btn) btn.setAttribute("aria-expanded", "false");
  if (restore && btn) btn.focus({preventScroll:true});
  else restoreFocus();
}
function toggleThemePop() {
  const el = $("themePop");
  if (el && el.classList.contains("show")) closeThemePop(true); else openThemePop();
}
/* 主题浮层是轻量控制层：点到外面、焦点离开、窗口失焦都立即收起。
   以前只有 Esc 和再次点按钮能关，用户点页面其它地方时它会一直挂着。 */
function themePopOpen() {
  const el = $("themePop");
  return !!(el && el.classList.contains("show"));
}
function closeThemePopIfOutside(target) {
  if (!themePopOpen()) return;
  const el = $("themePop"), btn = $("themeBtn");
  if (el.contains(target) || (btn && btn.contains(target))) return;
  closeThemePop();
}
document.addEventListener("pointerdown", e => closeThemePopIfOutside(e.target), true);
document.addEventListener("focusin", e => closeThemePopIfOutside(e.target));
window.addEventListener("blur", () => { if (themePopOpen()) closeThemePop(); });
(function initTheme() {
  let mode = localStorage.getItem("triune_mode");
  let scheme = localStorage.getItem("triune_scheme");
  if (!mode && !scheme) {
    const legacy = LEGACY_THEME[localStorage.getItem("triune_theme") || ""];
    if (legacy) { mode = legacy[0]; scheme = legacy[1]; }
  }
  if (!MODE_NAME[mode]) mode = "light";
  if (!SCHEMES.some(s => s[0] === scheme)) scheme = "azure";
  themeMode = mode; themeScheme = scheme;
  // 首帧属性已由 boot.js 写过，这里只把 JS 状态与分段按钮对齐，不再挂
  // data-theme-switch（刷新时 CSS 本来就没有过渡可压）。
  let d = localStorage.getItem("triune_density");
  let rad = localStorage.getItem("triune_radius");
  if (!DENSITIES.includes(d)) d = "comfortable";
  if (!RADII.includes(rad)) rad = "normal";
  themeDensity = d; themeRadius = rad;
  /* 皮肤：地址栏 ?skin= 优先（便于对稿截图），其次本机记忆，非法回落原版。
     带参数的这一次选择要写回本机：从预览链接点进来的人，关掉链接再开面板
     不该被退回原版。 */
  const qSkin = new URLSearchParams(location.search).get("skin");
  let sk = localStorage.getItem("triune_skin");
  if (SKINS.includes(qSkin)) {
    sk = qSkin;
    try { localStorage.setItem("triune_skin", sk); } catch (e) { /* 隐私模式 */ }
  }
  if (!SKINS.includes(sk)) sk = "base";
  themeSkin = sk;
  const r0 = document.documentElement;
  r0.dataset.density = d;
  if (rad === "normal") r0.removeAttribute("data-radius");
  else r0.dataset.radius = rad;
  paintSkin(false);
  applyTheme();
  renderSchemes();
  document.querySelectorAll("#densitySeg button").forEach(b =>
    b.classList.toggle("on", b.dataset.v === d));
  document.querySelectorAll("#radiusSeg button").forEach(b =>
    b.classList.toggle("on", b.dataset.v === rad));
})();

/* 401 的统一出口。
   单独抽成函数是为了让「更新期间不能踢人」这条规则可以被直接验证：
   自更新重启时一批后台请求会同时 401，这时 dropSession 会清掉本地 token，
   把「接力凭证还能换回会话」的前提毁掉，还会在等待层底下闪一下登录页。
   返回 true 表示确实把人踢回了登录页。 */
function authLost() {
  if (UPD.on) return false;
  /* 另一个标签页可能刚换过 token（自更新后恢复的会话就写在这里）。这时把
     localStorage 一起清掉，等于顺手废掉那张能用的会话——用户在那边刷一下
     又得重登。所以只清「确实是我这张」：库里的不是我，就只清内存身份。
     这条没法做自动化覆盖：需要两个标签页共享 localStorage 且各自持有不同
     token，而演示模式的 TOKEN 恒为空，构造不出来。 */
  let stored = "";
  try { stored = localStorage.getItem("triune_token") || ""; } catch (_) {}
  if (stored && stored !== TOKEN) {
    TOKEN = ""; ROLE = ""; ME = { user: "", role: "" };
  } else {
    dropSession();
  }
  showLogin();
  return true;
}

/* ================= API（含演示 mock） ================= */
async function req(path, opts = {}) {
  const m = opts.method || "GET";
  // 只读账号的写请求在本地就拦掉：服务端会回 403，但等一个往返再弹错误
  // 不如直接说清楚「你是只读账号」。绕过前端也没用——服务端照样 403。
  // 例外：会话吊销属于「管自己的登录」，不是改配置，服务端对每条会话单独判权
  //（只能踢自己或权限更低的），只读账号也该能把自己的设备退掉。
  if (isViewer() && m !== "GET" && !path.startsWith("/api/sessions")) throw new Error("当前账号为只读角色，无权执行此操作");
  if (DEMO) return mockRoute(path, opts);
  const r = await fetch(path, {
    method: m,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + TOKEN },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) {
    throw new Error(authLost() ? (j.error || "unauthorized") : "面板正在更新，请稍候");
  }
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}

/* 取纯文本接口（体检脚本、诊断摘要）。req() 一律按 JSON 解析，
   这两处返回的是给人看的文本，走同一条路会解析失败。 */
async function fetchText(path) {
  if (DEMO) return demoText(path);
  const r = await fetch(path, { headers: { Authorization: "Bearer " + TOKEN } });
  if (r.status === 401) {
    throw new Error(authLost() ? "登录已过期" : "面板正在更新，请稍候");
  }
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || ("HTTP " + r.status));
  }
  return await r.text();
}

/* 演示模式下的两段样例文本：让离线 demo 也能点通这两个按钮，
   而不是弹「演示模式不支持」。真实内容由面板按当前规则生成。 */
function demoText(path) {
  if (path.startsWith("/api/diagnose")) {
    return [
      "triune-panel 诊断摘要",
      "生成时间   2026-11-17 18:20:31 +0800",
      "面板版本   v2.1.1-demo",
      "运行平台   linux/amd64（go1.26.0）",
      "数据目录   /opt/triune-panel/data",
      "",
      "本次请求",
      "  访问地址   demo.local:8080",
      "  客户端 IP  10.1.1.23",
      "  登录角色   owner",
      "",
      "内核",
      "  mihomo   运行中  v1.19.34  /usr/local/bin/mihomo",
      "           配置 21876 字节 sha 9f3c1a02  /opt/triune-panel/config/mihomo/config.yaml",
      "",
      "内置系统规则",
      "  强制直连       62 条",
      "  强制代理域名   7 条",
      "  强制代理 IP 段 7 条",
      "  直连端口       123",
      "  私网/特殊段    11 条",
      "",
      "保存的配置 3 份（其中 1 份落后于当前版本，建议调整参数后重新生成）",
      "",
      "如果某个服务不通，把这段连同体检脚本的输出一起发出来。"
    ].join("\n") + "\n";
  }
  return [
    "#!/bin/sh",
    "# 演示模式：这是样例脚本，真实脚本由面板按你的规则清单生成",
    "# 在跑配置的设备上执行：sh tp-check.sh 10.1.1.1",
    "echo 演示模式：真实体检请部署面板后下载",
    ""
  ].join("\n");
}

/* -------- 演示模式 mock 数据 -------- */
let MDB, REV_N = 3;
if (DEMO) {
  const seedDaily = n => Array.from({length:n},(_,i)=>{
    const d = new Date(Date.now()-(n-1-i)*864e5).toISOString().slice(0,10);
    // 双周期叠加 + 周末低谷，曲线更接近真实用量
    const week = 1 + 0.22*Math.sin(i/2.6) + 0.12*Math.sin(i/1.3 + 0.7);
    const dow = [0.82,0.86,0.9,0.95,1.12,1.28,1.18][new Date(d).getDay()];
    const base = 0.55 + 0.45*Math.abs(Math.sin(i/5.1 + 0.4));
    return {day:d, up:Math.round(2.4e9*base*week*dow*(0.92+0.16*Math.cos(i/2))),
                 down:Math.round(9.2e9*base*week*dow*(0.9+0.22*Math.sin(i/3.1)))};
  });
  // 演示数据：预置一段实时速率采样历史，首屏即可看到实时速率曲线
  OV.hist = Array.from({length: 30}, (_, i) => ({
    up: Math.round(1.6e5 + 9e4 * Math.sin(i / 3.1) + Math.random() * 5e4),
    down: Math.round(1.7e6 + 8e5 * Math.sin(i / 4.7 + 1) + Math.random() * 4e5)
  }));
  MDB = {
    // 演示页的顶栏版本号。跟着发布号走，免得预览页显示的版本比真实版本落后一大截。
    version:"v2.1.1-demo",
    // 演示用的规则标签与已保存配置：让「点标签套用」「保存后下载」这条链路
    // 在离线演示页里也能完整走一遍
    ruleTags:[
      {id:1,name:"公司内网",count:3,created_at:"2026-10-28 14:12:00",
       rules:"DOMAIN-SUFFIX,corp.example.com,DIRECT\nIP-CIDR,10.0.0.0/8,DIRECT\nIP-CIDR,172.16.0.0/12,DIRECT"},
      {id:2,name:"广告拦截",count:3,created_at:"2026-10-28 14:20:00",
       rules:"DOMAIN-KEYWORD,doubleclick,REJECT\nDOMAIN-SUFFIX,googlesyndication.com,REJECT\nDOMAIN-SUFFIX,adservice.google.com,REJECT"},
      {id:3,name:"国内直连",count:2,created_at:"2026-10-29 09:05:00",
       rules:"DOMAIN-SUFFIX,cn,DIRECT\nGEOSITE,bilibili,DIRECT"}
    ],
    savedConfigs:[
      {id:2,name:"主路由-singbox1.14",note:"改端口前的备份",core:"singbox",core_version:"1.14",
       target:"main-router",scenario:"balanced",size:3184,hash:"d3m0b2",created_by:"admin",
       panel_version:"v2.0.7",
       drift:{stale:true,unknown:false,panel_version:"v2.0.7",current_version:"v2.0.9",
              added_count:2,removed_count:0},
       params:'{"core":"singbox","core_version":"1.14","target":"main-router","inbound_ids":[1,2],"scenario":"balanced"}',
       created_at:"2026-10-30 21:40:00",updated_at:"2026-10-30 21:40:00"},
      {id:1,name:"家里电视-mihomo",note:"",core:"mihomo",core_version:"",
       target:"side-router",scenario:"media",size:2015,hash:"d3m0b1",created_by:"admin",
       params:'{"core":"mihomo","target":"side-router","inbound_ids":[1],"scenario":"media"}',
       created_at:"2026-10-27 18:02:00",updated_at:"2026-10-27 18:02:00"}
    ],
    inbounds:[
      {id:1,name:"hk-01-reality",core:"singbox",protocol:"vless",port:443,transport:"tcp",tls:"reality",listen:"",node_host:"203.0.113.10",enabled:true,draft:false,settings:"{}"},
      {id:2,name:"jp-01-ws",core:"xray",protocol:"vless",port:8443,transport:"ws",tls:"tls",listen:"",node_host:"cdn.example.com",enabled:true,draft:false,settings:"{}"},
      {id:3,name:"sg-01-hy2",core:"singbox",protocol:"hysteria2",port:36712,transport:"udp",tls:"tls",listen:"",node_host:"",enabled:false,draft:false,settings:"{}"}
    ],
    clients:[
      {client:{id:1,name:"alice",credential:"8f2b1c3d-9e4a-4f5b-8c6d-7e8f9a0b1c2d",sub_token:"demo1234abcd",quota_gb:50,expires_at:null,enabled:true},inbound_ids:[1,2]},
      {client:{id:2,name:"bob",credential:"p@ssw0rd-bob",sub_token:"demo5678efgh",quota_gb:0,expires_at:"2026-12-31T00:00:00Z",enabled:true},inbound_ids:[1]},
      {client:{id:3,name:"carol",credential:"2a7c-41dd-9b0e",sub_token:"demo9012ijkl",quota_gb:100,expires_at:"2026-10-15T00:00:00Z",enabled:false},inbound_ids:[2]}
    ],
    counters:{1:{up:3.6e9,down:41.6e9},2:{up:0.9e9,down:6.2e9},3:{up:0,down:0}},
    daily:seedDaily(30),
    external:[
      {id:1,name:"香港 IEPL-01",raw_link:"vless://8f2b1c3d-4c5e-4a7b-9d10-2e3f4a5b6c7d@hk-iepl.example.net:443?security=tls#香港 IEPL-01",created_at:"2026-10-28T09:12:44",
       parsed:{ok:true,protocol:"vless",host:"hk-iepl.example.net",port:443,network:"tcp",security:"tls"}},
      {id:2,name:"日本 BGP-02",raw_link:"vmess://eyJhZGQiOiJqcC0wMi5leGFtcGxlLmNvbSIsInBvcnQiOjQ0MywiaWQiOiJkZGVhZGVhZCJ9",created_at:"2026-10-29T21:03:17",
       parsed:{ok:true,protocol:"vmess",host:"jp-02.example.com",port:443,network:"ws",security:"tls",sni:"jp-02.example.com"}},
      {id:3,name:"美国 中转-01",raw_link:"trojan://p@ss@us-relay.example.org:8443#美国 中转-01",created_at:"2026-10-30T13:45:02",
       parsed:{ok:true,protocol:"trojan",host:"us-relay.example.org",port:8443,network:"tcp",security:"tls"}},
      {id:4,name:"旧订阅-ss-01",raw_link:"ss://旧格式链接#旧订阅-ss-01",created_at:"2026-10-31T02:08:51",
       parsed:{ok:false,error:"ss: base64 解码失败"}}
    ],
    // 演示用的修订流水：状态、内核、说明都按真实接口的取值造，
    // content 要给两份不同内容，「对比」才演示得出差异。
    revisions:[
      {id:8,core:"singbox",status:"applied",note:"入站 jp-tokyo-01 端口 443 → 8443",created_at:"2026-12-16T09:02:00+08:00",
       content:"{\n  \"inbounds\": [\n    { \"tag\": \"jp-tokyo-01\", \"listen_port\": 8443 }\n  ]\n}"},
      {id:7,core:"singbox",status:"pending",note:"新增规则集 geosite/ads",created_at:"2026-12-15T22:10:00+08:00",
       content:"{\n  \"inbounds\": [\n    { \"tag\": \"jp-tokyo-01\", \"listen_port\": 443 }\n  ]\n}"},
      {id:6,core:"mihomo",status:"applied",note:"出站 proxy-hk 延迟超时策略改 3s",created_at:"2026-12-15T21:58:00+08:00",
       content:"proxies:\n  - name: proxy-hk\n    type: hysteria2\n    ports: 443"},
      {id:5,core:"singbox",status:"rolled_back",note:"内核 1.11.2 → 1.11.4 并回滚",created_at:"2026-12-14T21:40:00+08:00",
       content:"{\n  \"inbounds\": [\n    { \"tag\": \"jp-tokyo-01\", \"listen_port\": 443 }\n  ]\n}"},
      {id:4,core:"xray",status:"applied",note:"用户 alice 流量上限 80 GB → 120 GB",created_at:"2026-12-14T16:03:00+08:00",
       content:"{ \"clients\": [ { \"email\": \"alice\", \"limit_gb\": 120 } ] }"},
      {id:3,core:"mihomo",status:"failed_validation",note:"导入预检",created_at:"2026-12-13T22:47:00+08:00",
       detail:"校验失败示例: inbound/sg-01: port 36712 already in use"},
      {id:2,core:"singbox",status:"applied",note:"auto: 用户停用后重新应用",created_at:"2026-12-13T10:15:00+08:00",
       content:"{\n  \"inbounds\": [\n    { \"tag\": \"jp-tokyo-01\", \"listen_port\": 443 }\n  ]\n}"},
      {id:1,core:"singbox",status:"applied",note:"auto: 定时巡检",created_at:"2026-12-12T03:00:00+08:00",
       content:"{\n  \"inbounds\": [\n    { \"tag\": \"jp-tokyo-01\", \"listen_port\": 443 }\n  ]\n}"}
    ],
    settings:{bin_singbox:"/usr/local/bin/sing-box",bin_xray:"/usr/local/bin/xray",bin_mihomo:"",public_host:"vps.example.com",server_ip:"203.0.113.10",stats_enabled:"1",stats_secret:"",metrics_token:"demo-metrics-token-0123456789abcdef",quota_warn_pct:"80",acme_enabled:"1",acme_domain:"example.com,*.example.com",acme_email:"admin@example.com",acme_dns_provider:"cloudflare",acme_dns_env:"********",auth_email:"admin@example.com",smtp_host:"smtp.example.com",smtp_port:"465",smtp_user:"demo",smtp_from:"panel@example.com",notify_email:"ops@example.com",notify_webhook:"https://hooks.example.com/triune",notify_events:"settings,inbound,client",external_in_sub:"0",show_compat_core:"0",
      backup_keep_count:"0",backup_max_mb:"0",backup_max_days:"0",backup_auto_prune:"0",
      // 演示里留空：填了会显示 ********，容易被当成「已经配好了」
      gh_token:""},
    // 备份容量治理与主机体检的演示数据：让离线 demo 也能完整走一遍预览→清理、
    // 检测→应用→撤销，而不是点进去一片空白。
    backupInventory:{
      entries:[
        {key:"data/data/triune-data-20261216-030000.tar.gz",name:"triune-data-20261216-030000.tar.gz",category:"data",group:"data",size:1887436,mod_time:"2026-12-16T03:00:00+08:00",age_days:1,origin:"auto",contents:["配置","证书","二进制"]},
        {key:"data/data/triune-data-20261215-030000.tar.gz",name:"triune-data-20261215-030000.tar.gz",category:"data",group:"data",size:1887436,mod_time:"2026-12-15T03:00:00+08:00",age_days:2,origin:"auto",contents:["配置","证书","二进制"]},
        {key:"data/data/before-upgrade-1.11.4-20261214-214000.tar.gz",name:"before-upgrade-1.11.4-20261214-214000.tar.gz",category:"data",group:"data",size:1992294,mod_time:"2026-12-14T21:40:00+08:00",age_days:3,origin:"manual",contents:["配置","证书","二进制"]},
        {key:"data/data/triune-data-20261214-030000.tar.gz",name:"triune-data-20261214-030000.tar.gz",category:"data",group:"data",size:1887436,mod_time:"2026-12-14T03:00:00+08:00",age_days:3,origin:"auto",contents:["配置","证书","二进制"]},
        {key:"panel/panel/v1.11.3-20261214-213800.bak",name:"v1.11.3-20261214-213800.bak",category:"panel",group:"panel",size:15708160,mod_time:"2026-12-14T21:38:00+08:00",age_days:3,origin:"auto",contents:["二进制"]},
        {key:"core/xray/20261214-213800.bak",name:"20261214-213800.bak",category:"core",group:"xray",size:32833408,mod_time:"2026-12-14T21:38:00+08:00",age_days:3,origin:"auto",contents:["二进制"]},
        {key:"data/data/triune-data-20261213-030000.tar.gz",name:"triune-data-20261213-030000.tar.gz",category:"data",group:"data",size:1782579,mod_time:"2026-12-13T03:00:00+08:00",age_days:4,origin:"auto",contents:["配置","证书","二进制"]},
        {key:"revision/xray/20261212-101500.json.bak",name:"20261212-101500.json.bak",category:"revision",group:"xray",size:8448,mod_time:"2026-12-12T10:15:00+08:00",age_days:5,origin:"auto",contents:["配置"]},
        {key:"data/data/triune-data-20261212-030000.tar.gz",name:"triune-data-20261212-030000.tar.gz",category:"data",group:"data",size:1782579,mod_time:"2026-12-12T03:00:00+08:00",age_days:5,origin:"auto",contents:["配置","证书","二进制"]},
        {key:"core/mihomo/20261210-090000.bak",name:"20261210-090000.bak",category:"core",group:"mihomo",size:24157184,mod_time:"2026-12-10T09:00:00+08:00",age_days:7,origin:"auto",contents:["二进制"]},
        {key:"data/data/pre-migrate-20261209-221000.tar.gz",name:"pre-migrate-20261209-221000.tar.gz",category:"data",group:"data",size:1677722,mod_time:"2026-12-09T22:10:00+08:00",age_days:8,origin:"manual",contents:["配置","证书","二进制"]},
        {key:"revision/mihomo/20261208-180000.json.bak",name:"20261208-180000.json.bak",category:"revision",group:"mihomo",size:8192,mod_time:"2026-12-08T18:00:00+08:00",age_days:9,origin:"auto",contents:["配置"]}
      ],
      summary:{total_bytes:144253986,count:12,
        by_category:{data:11010048,panel:15708160,core:56990592,revision:16640},
        disk_free:12884901888,disk_total:21474836480,
        hint:"归档会把 cores/ 下的内核二进制一起打包，份数越多越占空间。每个分类至少保留最新一份，清理不会把回滚能力清空。",
        roots:["/opt/triune-panel/data/backups","/opt/triune-panel/backups"]},
      policy:{keep_count:0,max_mb:0,max_days:0,auto_prune:false},planned:[]
    },
    hostOpt:{
      platform:"linux",kernel:"6.8.0-45-generic",current_cc:"cubic",
      available_cc:["reno","cubic","bbr"],bbr_module:true,default_qdisc:"pfifo_fast",
      qdisc_detail:"qdisc pfifo_fast 0: dev eth0 root refcnt 2 bands 3 priomap 1 2 2 2 1 2 0 0 1 1 1 1 1 1 1 1",
      in_container:false,is_root:true,
      // 演示场景是「确实没生效」（cubic + pfifo_fast），首页那条待办应当出现。
      bbr_active:false,
      checks:[
        {name:"内核版本 ≥ 4.9",ok:true,warn:false,detail:"内核 6.8.0-45-generic，支持 BBR"},
        {name:"BBR 可用",ok:true,warn:false,detail:"tcp_bbr 模块已加载，available_congestion_control 含 bbr"},
        {name:"当前拥塞控制已是 bbr",ok:false,warn:false,detail:"当前 tcp_congestion_control = cubic"},
        {name:"默认 qdisc 为 fq/fq_codel",ok:false,warn:false,detail:"net.core.default_qdisc = pfifo_fast"},
        {name:"tc 实测 qdisc",ok:false,warn:false,detail:"eth0 当前为 pfifo_fast"},
        {name:"当前不在容器里",ok:true,warn:false,detail:"未检测到 docker / k8s / lxc / OpenVZ 特征"},
        {name:"面板具备 root 权限",ok:true,warn:false,detail:"当前以 root 运行，可写 /etc/sysctl.d"},
        {name:"时钟同步（NTP）",ok:false,warn:false,fix:"clock",detail:"时区 Asia/Shanghai，NTPSynchronized=no；未同步会让 REALITY 握手与证书校验随缘失败，建议启用 systemd-timesyncd 或 chrony"},
        {name:"文件描述符上限",ok:false,warn:false,fix:"fd",detail:"面板进程 soft=1024 hard=1048576，系统 fs.file-max=9223372036854775807，已分配 1280 个；soft 上限低于建议值 65535，高并发时会拒新连接（可直接点「修复」，或给 systemd 服务设 LimitNOFILE=65535）"},
        {name:"conntrack 连接跟踪水位",ok:false,warn:true,detail:"未启用 nf_conntrack（没有 NAT / 端口转发时属正常；若做转发请确认模块已加载）"},
        {name:"sysctl 配置覆盖检查",ok:true,warn:false,detail:"没有更靠后的配置文件覆盖面板管理的 sysctl 键"}
      ],
      // 三项修复动作：只给「面板能安全代劳」的体检项。演示里 fd 真的失败，
      // 另外两项是健康状态（点了会说「无需调整」），正好覆盖 ready/blocked 两种渲染。
      fixes:[
        {key:"clock",check:"时钟同步（NTP）",label:"启用时间同步",revert_label:"关回自动对时",
         note:"用 timedatectl 打开 NTP 自动对时。对时完成需要几十秒，之后再点「重新检测」即可看到结果。",
         ready:false,blocked:"自动对时开关已是启用状态（NTP=yes）；未完成对时请检查上游 NTP 是否可达，面板不重复启用",
         applied:false},
        {key:"fd",check:"文件描述符上限",label:"提高到 65535",revert_label:"恢复原上限",
         note:"把面板进程的 RLIMIT_NOFILE soft 上限提到 65535（不超过 hard）；面板 fork 的内核进程会继承它。",
         ready:true,applied:false},
        {key:"conntrack",check:"conntrack 连接跟踪水位",label:"调大连接跟踪上限",revert_label:"恢复原上限",
         note:"把 nf_conntrack_max 翻倍（最多到 262144），写入 /etc/sysctl.d/98-triune-conntrack.conf 并立即生效。",
         ready:false,blocked:"本机未启用 nf_conntrack（没有 NAT / 端口转发时无需调整）",applied:false}
      ],
      suggested:[
        "# 手动应用（等价面板的「应用」）",
        "sudo tee /etc/sysctl.d/99-triune-bbr.conf >/dev/null <<'EOF'",
        "net.ipv4.tcp_congestion_control=bbr",
        "net.core.default_qdisc=fq",
        "net.core.rmem_max=16777216",
        "net.core.wmem_max=16777216",
        "net.core.somaxconn=8192",
        "net.ipv4.ip_local_port_range=10240 60999",
        "EOF",
        "sudo sysctl -p /etc/sysctl.d/99-triune-bbr.conf",
        "# 验证",
        "sysctl net.ipv4.tcp_congestion_control net.core.default_qdisc net.core.somaxconn",
        "sudo tc qdisc show dev eth0"
      ],
      apply_enabled:true,reason:"",applied:false,config_path:"/etc/sysctl.d/99-triune-bbr.conf",
      tune:{cc:"cubic",qdisc:"pfifo_fast",rmem_max:212992,wmem_max:212992,somaxconn:4096,port_start:32768,port_end:60999},
      options:{cc:["reno","cubic","bbr"],qdisc:["fq","fq_codel","cake"]},
      system:{load:[0.42,0.31,0.28],cpu_count:4,mem_total:8589934592,mem_avail:5368709120,
        disk_total:21474836480,disk_free:12884901888,ipv6:true,mtu:1500,mtu_if:"eth0",warnings:[]},
      expected:null
    },
    admins:[
      {id:1,username:"admin",role:"owner",enabled:true,has_totp:true,last_ip:"203.0.113.7",last_login:"2026-10-31 09:24:17",created_at:"2026-09-01 10:00:00"},
      {id:2,username:"ops-lin",role:"admin",enabled:true,has_totp:false,last_ip:"198.51.100.23",last_login:"2026-10-30 22:41:05",created_at:"2026-10-12 14:20:00"},
      {id:3,username:"noc-watch",role:"viewer",enabled:false,has_totp:false,last_ip:"",last_login:"",created_at:"2026-10-20 09:00:00"}
    ],
    // 登录设备：三条会话，其中一条是「本机」，一条是同事，一条是可疑 IP
    sessions:[
      {id:"9f3c1a7b2d4e5f60",user:"admin",role:"owner",ip:"203.0.113.7",
       device:"Chrome · macOS",ua:"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/141.0 Safari/537.36",
       created:"2026-10-31 09:24:17",last_seen:"2026-10-31 09:41:52",expires:"2026-11-01 09:24:17",current:true,revocable:true},
      {id:"4b8e2c9d1f7a3e05",user:"admin",role:"owner",ip:"198.51.100.77",
       device:"Safari · iOS",ua:"Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
       created:"2026-10-30 21:02:44",last_seen:"2026-10-30 23:18:09",expires:"2026-10-31 21:02:44",current:false,revocable:true},
      {id:"c1d4a6e8b03f5927",user:"ops-lin",role:"admin",ip:"45.9.9.9",
       device:"脚本 · Python",ua:"python-requests/2.32.3",
       created:"2026-10-31 04:07:11",last_seen:"2026-10-31 04:07:11",expires:"2026-11-01 04:07:11",current:false,revocable:true}
    ]
  };
}
// demoAutoUserName 演示模式下的自动用户名：与后端同一套字母表（去掉 l/1/o/0），
// 否则离线演示看到的名字和真机差别很大，截图对不上。
function demoAutoUserName() {
  const A = "abcdefghijkmnpqrstuvwxyz23456789";
  let s = "";
  for (let i = 0; i < 8; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}
async function mockRoute(path, opts) {
  await new Promise(r => setTimeout(r, 220));
  const m = opts.method || "GET";
  // 注意 (.*)? 在没匹配到内容时给的是 null 而不是 ""：
  // 旧写法 `const [,api,rest] = ...` 会让 /api/inbounds 这类无子路径的请求
  // 拿到 rest === null，接着 rest.includes(...) 抛 TypeError。
  // 因为调用方几乎都 `catch(e){}`，症状是「演示页某块永远空白」，很难查。
  const mt = path.match(/\/api\/([^/?]*)(.*)?/) || [];
  const api = mt[1] || "", rest = mt[2] || "";
  // api 只到**第一个**斜杠为止：/api/panel/rollback -> api="panel"、rest="/rollback"。
  // 所以子路径一律判断 rest；写成 api === "panel/rollback" 会永远不命中，而
  // mock 走不到分支只是 return {}，症状是「演示页那块一直空着」，很难查。
  // 这类死分支曾真实存在五条，现由 .e2e/panel-update.js 与
  // deploy/check-mock-routes.py 一起盯着。
  const q = Object.fromEntries(new URLSearchParams(path.split("?")[1] || ""));
  if (api === "host" && rest.startsWith("/stats")) {
    // 演示用的主机快照：数值固定，避免每次刷新 KPI 乱跳导致对稿时几何不稳。
    return {
      available: true, cpu_percent: 18, uptime_sec: 31 * 86400 + 4 * 3600,
      distro: "Debian GNU/Linux 12 (bookworm)", kernel: "6.1.0-28-amd64",
      ipv4: "203.0.113.24", ipv6_ok: false, clock: "synced",
      system: { load: [0.82, 0.71, 0.66], cpu_count: 4,
        mem_total: 8589934592, mem_avail: 4939212390,
        disk_total: 107374182400, disk_free: 41875931136, ipv6: false, mtu: 1500, mtu_if: "eth0" },
      procs: [
        { name: "sing-box", cpu_pct: 12.4, rss: 192937984, uptime_sec: 532800 },
        { name: "triune-panel", cpu_pct: 1.8, rss: 65011712, uptime_sec: 532800 },
        { name: "caddy", cpu_pct: 0.4, rss: 39845888, uptime_sec: 1047600 },
        { name: "systemd-journald", cpu_pct: 0.1, rss: 25165824, uptime_sec: 2678400 },
        { name: "sshd", cpu_pct: 0.0, rss: 12582912, uptime_sec: 2678400 }
      ]
    };
  }
  if (api === "login") {
    // 演示 TOTP 两步登录：任意账密 → 返回 need_2fa，输入 123456 放行
    if (!opts.body?.code) return { need_2fa: "totp" };
    if (opts.body.code !== "123456") throw new Error("动态口令不正确（演示模式请输入 123456）");
    return { token: "demo", user:"admin", role:"owner", last_ip: "203.0.113.7", last_time: "2026-10-31 09:24:17" };
  }
  if (api === "me") {
    if (rest.includes("/password")) {
      if (!opts.body?.new || opts.body.new.length < 8) throw new Error("密码至少 8 位");
      return { ok: 1, relogin: true };
    }
    return { user:"admin", role:"owner", last_ip:"203.0.113.7", last_login:"2026-10-31 09:24:17", must_change:false, has_totp:true };
  }
  if (api === "admins") {
    if (m === "GET") return MDB.admins;
    if (m === "POST") {
      const b = opts.body || {};
      if (!b.username) throw new Error("用户名不能为空");
      if (MDB.admins.some(a => a.username === b.username)) throw new Error("用户名已存在");
      const a = { id: Math.max(0, ...MDB.admins.map(x => x.id)) + 1, username: b.username,
        role: b.role || "admin", enabled: true, has_totp: false, last_ip: "", last_login: "",
        created_at: new Date().toISOString().slice(0, 19).replace("T", " ") };
      MDB.admins.push(a);
      return { ok: 1, admin: a, password: b.password || "DemoGen3ratedPass" };
    }
    const id = +rest.split("/")[1];
    const a = MDB.admins.find(x => x.id === id);
    if (m === "PUT") {
      if (!a) throw new Error("管理员不存在");
      if (a.role === "owner" && (opts.body.role || opts.body.enabled === false)) throw new Error("超级管理员不能降级或停用");
      Object.assign(a, opts.body || {});
      return { ok: 1, admin: a };
    }
    if (m === "DELETE") {
      if (!a) throw new Error("管理员不存在");
      if (a.role === "owner") throw new Error("超级管理员不能删除");
      MDB.admins = MDB.admins.filter(x => x.id !== id);
      return { ok: 1 };
    }
  }
  if (api === "auth2fa") {
    /* admin 这个演示账号在管理员表里 has_totp:true，这里必须一致——
       否则账号条写「未开启」、下面管理员表写「已开启」，同一屏两个答案。 */
    if (m === "GET") return { mode:"totp", totp_ready:true, email:"admin@example.com", smtp_ready:true };
    if (rest.includes("totp/setup")) return { secret:"JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", uri:"otpauth://totp/TriunePanel:admin?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=TriunePanel&algorithm=SHA1&digits=6&period=30" };
    if (rest.includes("totp/enable")) { if (opts.body?.code !== "123456") throw new Error("动态口令不正确（演示模式请输入 123456）"); return { ok:"1" }; }
    if (rest.includes("email/test")) return { ok:"1" };
    if (rest.includes("email/enable")) { if (!opts.body?.email?.includes("@")) throw new Error("收件邮箱格式无效"); return { ok:"1" }; }
    if (rest.includes("disable")) return { ok:"1" };
    return {};
  }
  if (api === "login-history") {
    const t = n => new Date(Date.now() - n * 60000).toISOString().slice(0, 19).replace("T", " ");
    return { days: +q.days || 7, scanned: 11, truncated: false, items: [
      { user:"admin", total:4, ok:3, fail:1, ips:["203.0.113.7","198.51.100.77"],
        last_ok:t(12), last_fail:t(320), events:[
        {time:t(12), ip:"203.0.113.7", result:"ok", detail:"登录成功（已通过 totp 二次验证）"},
        {time:t(95), ip:"198.51.100.77", result:"ok", detail:"登录成功（已通过 totp 二次验证）"},
        {time:t(320), ip:"45.9.9.9", result:"fail", detail:"用户名或密码错误"},
        {time:t(1440), ip:"203.0.113.7", result:"ok", detail:"登录成功"}] },
      { user:"ops-lin", total:2, ok:2, fail:0, ips:["198.51.100.23"],
        last_ok:t(600), last_fail:"", events:[
        {time:t(600), ip:"198.51.100.23", result:"ok", detail:"登录成功"},
        {time:t(1500), ip:"198.51.100.23", result:"ok", detail:"登录成功"}] },
      { user:"root", total:5, ok:0, fail:5, ips:[],
        last_ok:"", last_fail:t(3), events:[
        {time:t(3), ip:"45.9.9.9", result:"fail", detail:"用户名或密码错误"},
        {time:t(4), ip:"45.9.9.9", result:"fail", detail:"用户名或密码错误"},
        {time:t(5), ip:"45.9.9.9", result:"fail", detail:"来源处于锁定期，拒绝登录（剩余约 10 分钟）"}] }
    ]};
  }
  if (api === "sessions") {
    if (m === "GET") return MDB.sessions;
    const sid = (rest || "").split("/")[1];
    if (m === "DELETE" && sid) {
      const s = MDB.sessions.find(x => x.id === sid);
      if (!s) throw new Error("会话不存在或已失效");
      if (s.current) throw new Error("演示模式不踢自己（会直接掉线）");
      MDB.sessions = MDB.sessions.filter(x => x.id !== sid);
      return { ok: 1 };
    }
    if (m === "DELETE") {
      const before = MDB.sessions.length;
      MDB.sessions = MDB.sessions.filter(x => x.current || x.user !== "admin");
      return { ok: 1, revoked: before - MDB.sessions.length };
    }
  }
  if (api === "version") return { version: MDB.version, binary_version: MDB.version,
    binary_version_note: "", binary_version_from: "现场读取", restart_failed: "" };
  if (api === "status") return { cores: ["singbox","xray","mihomo"].map(c => ({
    core:c, running:c!=="mihomo", config_exists:c!=="mihomo", bin_set:!!MDB.settings["bin_"+c], bin_found:!!MDB.settings["bin_"+c] })) };
  if (api === "inbounds" && rest.includes("/check")) {
    const i = MDB.inbounds.find(x => x.id === +rest.split("/")[1]);
    const checks = [
      { name:"配置状态", ok: i.enabled && !i.draft, detail: i.draft ? "仍是导入草稿，未参与配置渲染" : i.enabled ? "已启用并参与配置渲染" : "入站已停用" },
      { name:"内核进程", ok: i.core !== "mihomo", detail: i.core === "mihomo" ? "mihomo 未运行 —— 请先应用配置或安装内核" : i.core + " 正在运行" },
      { name:"端口监听", ok: i.enabled, detail: (i.transport === "udp" ? "UDP :" : "TCP 127.0.0.1:") + i.port + (i.enabled ? " 可连接" : " 无监听 —— 内核未运行或未启用") },
      { name:"公网可达", ok: i.enabled && i.core !== "mihomo", detail: i.enabled ? "demo.example.com:" + i.port + " 可达（演示）" : "请检查防火墙/安全组是否放行 " + i.port }
    ];
    return { inbound: i, checks, all_ok: checks.every(c => c.ok) };
  }
  // 演示模式：JSON → 表单解析（真机由后端 /api/inbounds/parse-json 完成）
  if (api === "inbounds" && rest === "/parse-json") return demoFillInbound(String(opts.body?.text || ""), opts.body?.core || "xray");
  // 演示模式：出站 / 路由 / DNS 的只读视图（真机由后端渲染当前配置得到）
  if (api === "outbounds" && m === "GET") return demoOutbounds(q.core || "xray");
  // 演示模式：域名分流查询。数据与 demoOutbounds 的同名内核共用一套，
  // 否则「规则列表」与「查一句的结果」会当着用户的面互相打脸。
  if (api === "route" && rest.startsWith("/explain")) return demoExplain(q.domain || "", q.core || "xray");
  // 演示模式：活跃连接。内核设定与 demoOutbounds / demoExplain 共用一套，
  // 否则「规则说 reject」「连接却显示 DIRECT」会当着用户的面互相打脸。
  if (api === "connections") return demoConnections(q.core || "xray");
  // 演示模式：分流回归。三内核各给一份，四种结论（通过 / 待实测 / 走错 /
  // 不适用）都能在演示页上看到——只展示全绿的话，红的样子永远没人验过。
  if (api === "route" && rest.startsWith("/regress")) return demoRegress((opts.body && opts.body.core) || "mihomo");
  // 演示模式：新建入站的「节点地址」候选（真机探测出口 IP + 读 ACME / 公开地址）
  if (api === "server" && rest === "/addr") return {
    ip: "203.0.113.10", ip_source: "setting",
    domains: ["vps.example.com", "cdn.example.com"], public_host: "vps.example.com"
  };
  // 演示模式：保存前体检（真机由后端真 bind 端口、真读证书、真比对协议能力）
  if (api === "inbounds" && rest === "/preflight") return demoPreflight(opts.body || {});
  if (api === "inbounds" && m === "GET") return MDB.inbounds;
  if (api === "inbounds" && m === "POST") {
    const b = Object.assign({}, opts.body);
    b.id = Math.max(0,...MDB.inbounds.map(x=>x.id))+1; b.enabled=false; b.draft=false;
    // 与后端一致（见 api/autouser.go）：没带 clients 字段就自动建一个 8 位随机名
    // 的用户；显式传空数组 = 这条入站不要用户（导入时取消勾选）。
    let auto = "";
    if (b.clients === undefined) {
      auto = demoAutoUserName();
      MDB.clients.push({client:{id:Math.max(0,...MDB.clients.map(x=>x.client.id))+1,
        name:auto, credential:crypto.randomUUID(), sub_token:Math.random().toString(16).slice(2,14),
        quota_gb:0, expires_at:null, enabled:true}, inbound_ids:[b.id]});
    }
    delete b.clients;
    MDB.inbounds.push(b);
    return Object.assign({}, b, auto ? {auto_client:auto, users:1} : {users:0});
  }
  if (api === "inbounds" && m === "PUT") { const id=+rest.split("/")[1]; const i=MDB.inbounds.findIndex(x=>x.id===id); MDB.inbounds[i]=Object.assign({},MDB.inbounds[i],opts.body,{id}); return MDB.inbounds[i]; }
  if (api === "inbounds" && m === "DELETE") { MDB.inbounds = MDB.inbounds.filter(x=>x.id!==+rest.split("/")[1]); return {ok:1}; }
  if (api === "clients" && m === "GET") return MDB.clients;
  if (api === "clients" && m === "POST" && rest.includes("/reset-token")) {
    const e = MDB.clients.find(x => x.client.id === +rest.split("/")[1]);
    e.client.sub_token = "demo" + Math.random().toString(16).slice(2, 10);
    return { ok: 1, sub_token: e.client.sub_token, msg: "订阅令牌已重置（演示）" };
  }
  if (api === "clients" && m === "POST") { const b=opts.body; const c={id:Math.max(0,...MDB.clients.map(x=>x.client.id))+1,name:b.name,credential:b.credential||crypto.randomUUID(),sub_token:Math.random().toString(16).slice(2,14),quota_gb:b.quota_gb||0,expires_at:b.expires_at||null,enabled:true}; MDB.clients.push({client:c,inbound_ids:b.inbound_ids||[]}); return c; }
  if (api === "clients" && m === "PUT") { const id=+rest.split("/")[1]; const e=MDB.clients.find(x=>x.client.id===id); if(rest.includes("/inbounds")){e.inbound_ids=opts.body.inbound_ids;return{ok:1}} e.client=Object.assign({},e.client,opts.body,{id}); return e.client; }
  if (api === "clients" && m === "DELETE") { MDB.clients=MDB.clients.filter(x=>x.client.id!==+rest.split("/")[1]); return {ok:1}; }
  if (api === "traffic") return MDB.clients.map(({client:c}) => { const t=MDB.counters[c.id]||{up:0,down:0};
    const total=t.up+t.down, quota=c.quota_gb*1073741824, pct=quota>0?total/quota*100:0;
    return {id:c.id,name:c.name,up:t.up,down:t.down,total,quota_gb:c.quota_gb,enabled:c.enabled,
      exceeded:quota>0&&total>=quota, warn:quota>0&&total<quota&&pct>=80, pct}; });
  if (api === "traffic" && rest.startsWith("/daily")) { const n=+q.days||30; return MDB.daily.slice(-n); }
  if (api === "traffic" && rest.startsWith("/live")) return {up_bps:Math.round(2.1e5+Math.random()*9e4), down_bps:Math.round(1.9e6+Math.random()*8e5), interval:30, updated_at:new Date().toISOString().slice(0,19)};
  // 演示也要按内核过滤：真实接口是服务端筛，这里不筛就会「点了筛选没反应」，
  // 门禁也就永远测不出这条链路断没断。
  if (api === "revisions") { const core = q.core || ""; const n = +q.limit || 50;
    return MDB.revisions.filter(r => !core || r.core === core).slice(0, n); }
  // 概览的提示条读 /api/drift：演示里给一个「有改动未应用」的内核，
  // 否则离线 demo 上这条件永远不出现，等于演示不到这条最该被看见的提示。
  if (api === "drift") return { cores: [{ core: "singbox", dirty: true, reason: "dirty" }] };
  if (api === "backups" && rest === "/create") {
    // 演示不写盘：只回一份看得懂的结果，让「新建备份」这条路能走通
    return { path: "backups/triune-data-" + new Date().toISOString().slice(0, 10).replace(/-/g, "") + ".tar.gz",
      size: 48234496, removed: [], wal_bytes: 0, demo: true };
  }
  if (api === "logs" && rest === "/clear") return {ok:true, freed: 21495808, size:0, size_human:"0 B"};
  if (api === "logs") return {logs:[
      "2026-12-16 09:02:14 WARN inbound jp-tokyo-01 reload, 1 connection dropped",
      "2026-12-16 08:41:07 WARN outbound proxy-hk handshake timeout after 3000ms",
      "2026-12-16 03:00:00 INFO backup triune-data-20261216-030000 written (1.8 MB)",
      "2026-12-16 03:00:00 INFO retention pruned 1 backup (triune-data-20261209)",
      "2026-12-16 02:11:38 ERROR cert renew panel.example.com failed: HTTP-01 timeout",
      "2026-12-15 22:10:05 INFO config reload ok (2 inbounds, 3 outbounds)"
    ],
    size: 3145728, size_human:"3.0 MB", rotated:0, max_bytes:20971520, keep_lines:2000};
  if (api === "notify" && rest.includes("/test")) {
    const ch = [];
    if ((MDB.settings.notify_email || "").trim()) ch.push("邮件 → " + MDB.settings.notify_email);
    if ((MDB.settings.notify_webhook || "").trim()) ch.push("Webhook → " + MDB.settings.notify_webhook);
    if (!ch.length) return { ok: false, errors: ["还没配置任何通道：填收件邮箱或 Webhook 地址后先保存"] };
    return { ok: true, channels: ch };
  }
  if (api === "settings" && m === "GET") return MDB.settings;
  if (api === "settings" && m === "PUT") {
    // 与服务端同一条规矩：提交 ******** 表示「没改过」，别拿占位符覆盖真值。
    // 演示页少了这一条就会演示出「保存一次就把凭据弄丢了」。
    const patch = {};
    Object.keys(opts.body || {}).forEach(k => {
      if (opts.body[k] !== "********") patch[k] = opts.body[k];
    });
    Object.assign(MDB.settings, patch);
    return {ok:1};
  }
  if (api === "backups" && rest === "/inventory") {
    const inv = MDB.backupInventory, st = MDB.settings;
    inv.policy = { keep_count:+st.backup_keep_count || 0, max_mb:+st.backup_max_mb || 0,
      max_days:+st.backup_max_days || 0, auto_prune:st.backup_auto_prune === "1" };
    // 演示版按天数预演，并守住「每组最新一份」这条硬底线
    const newest = {};
    inv.entries.forEach(e => {
      const g = e.category + "/" + e.group;
      if (!newest[g] || e.mod_time > newest[g].mod_time) newest[g] = e;
    });
    const p = inv.policy;
    inv.planned = inv.entries.filter(e => newest[e.category + "/" + e.group] !== e &&
      ((p.max_days > 0 && e.age_days > p.max_days) || p.keep_count > 0 || p.max_mb > 0));
    return inv;
  }
  if (api === "backups" && rest === "/create") {
    /* 演示里也要真的能新建：不然后端有、demo 一片红。来源记手动，落在 data/backups。 */
    const inv = MDB.backupInventory, now = new Date(), p2 = n => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}-` +
      `${p2(now.getHours())}${p2(now.getMinutes())}${p2(now.getSeconds())}`;
    const name = `triune-data-${stamp}.tar.gz`;
    const size = 1887436;
    inv.entries.unshift({ key:`data/data/${name}`, name, category:"data", group:"data", size,
      mod_time: now.toISOString(), age_days:0, origin:"manual", contents:["配置","证书","二进制"] });
    inv.summary.count = inv.entries.length;
    inv.summary.total_bytes = inv.entries.reduce((s, e) => s + e.size, 0);
    return { size, encrypted:false, removed:[], wal_bytes:0 };
  }
  if (api === "backups" && rest === "/prune") {
    const inv = MDB.backupInventory, b = opts.body || {}, keys = b.keys || [];
    const planned = keys.length ? inv.entries.filter(e => keys.includes(e.key)) : (inv.planned || []);
    if (b.dry_run || !b.confirm) return { dry_run:true, planned, failed:[] };
    const gone = new Set(planned.map(e => e.key));
    const removed = inv.entries.filter(e => gone.has(e.key));
    inv.entries = inv.entries.filter(e => !gone.has(e.key));
    inv.summary.count = inv.entries.length;
    inv.summary.total_bytes = inv.entries.reduce((s, e) => s + e.size, 0);
    inv.planned = [];
    return { dry_run:false, removed, failed:[],
      freed:removed.reduce((s, e) => s + e.size, 0),
      summary:inv.summary, planned:[], policy:inv.policy };
  }
  if (api === "host-opt" && m === "GET") return MDB.hostOpt;
  if (api === "host-opt" && rest === "/apply") {
    if (opts.body?.confirm !== "APPLY NET") throw new Error("需要显式确认");
    const t = opts.body?.tune || MDB.hostOpt.tune;
    const h = MDB.hostOpt;
    h.applied = true;
    h.tune = { ...h.tune, ...t };
    h.current_cc = t.cc;
    h.default_qdisc = t.qdisc;
    h.expected = { ...t };
    h.checks = h.checks.filter(c => c.name !== "面板写入的参数已生效").concat(
      [{ name:"面板写入的参数已生效", ok:true, warn:false, detail:"六个参数的实测值与面板写入的一致" }]);
    return h;
  }
  if (api === "host-opt" && rest === "/fix") {
    if (opts.body?.confirm !== "APPLY FIX") throw new Error("需要显式确认");
    const h = MDB.hostOpt, key = opts.body?.key;
    const a = (h.fixes || []).find(x => x.key === key);
    if (!a) throw new Error("未知的修复项");
    if (!a.ready) throw new Error(a.blocked || "该项当前不可修复");
    a.applied = true;
    a.at = "2026-11-10 02:30:00";
    a.changes = "面板进程 soft 上限 1024 → 65535";
    h.checks = h.checks.map(c => c.fix === key
      ? { name:c.name, ok:true, warn:false,
          detail:"面板进程 soft=65535 hard=1048576，系统 fs.file-max=9223372036854775807，已分配 1280 个" }
      : c);
    return h;
  }
  if (api === "host-opt" && rest === "/fix/revert") {
    if (opts.body?.confirm !== "REVERT FIX") throw new Error("需要显式确认");
    const h = MDB.hostOpt, key = opts.body?.key;
    const a = (h.fixes || []).find(x => x.key === key);
    if (!a || !a.applied) throw new Error("没有找到该项的修复记录，拒绝回退");
    a.applied = false; a.at = ""; a.changes = "";
    h.checks = h.checks.map(c => c.name === "文件描述符上限"
      ? { name:c.name, ok:false, warn:false, fix:"fd",
          detail:"面板进程 soft=1024 hard=1048576，系统 fs.file-max=9223372036854775807，已分配 1280 个；soft 上限低于建议值 65535，高并发时会拒新连接（可直接点「修复」，或给 systemd 服务设 LimitNOFILE=65535）" }
      : c);
    return h;
  }
  if (api === "host-opt" && rest === "/revert") {
    if (opts.body?.confirm !== "REVERT NET") throw new Error("需要显式确认");
    const h = MDB.hostOpt;
    h.applied = false;
    h.expected = null;
    h.tune = { cc:"cubic", qdisc:"pfifo_fast", rmem_max:212992, wmem_max:212992, somaxconn:4096, port_start:32768, port_end:60999 };
    h.current_cc = "cubic";
    h.default_qdisc = "pfifo_fast";
    h.checks = h.checks.filter(c => c.name !== "面板写入的参数已生效");
    return h;
  }
  // 预检必须排在 apply 前面：api 只取到 "apply"，rest 才是 "/dry-run"，
  // 先命中下面那条就会返回「应用成功」的结构，弹窗里显示 undefined。
  if (api === "apply" && rest === "/dry-run") return {content:'{\n  "log": { "level": "info", "timestamp": true },\n  "inbounds": [\n    { "type": "vless", "tag": "hk-01-reality", "listen": "::", "listen_port": 443, "users": [ ... ] }\n  ],\n  "outbounds": [ { "type": "direct", "tag": "direct" } ],\n  "experimental": { "clash_api": { "external_controller": "127.0.0.1:9090" } }\n}',result:{validated:true}};
  if (api === "apply") { MDB.revisions.unshift({id:++REV_N,core:opts.body.core,status:"applied",note:opts.body.note||"demo apply",created_at:new Date().toISOString().slice(0,19),content:"(修订内容示例)"}); return {revision_id:REV_N,core:opts.body.core,validated:true,restarted:true}; }
  if (api === "rollback") return {restored_from:"revisions/singbox/config.r3.bak"};
  if (api === "switch-core") {
    const b = opts.body;
    if (b.dry_run) return {to:b.to, validated:true, hash:"d3m0abcd", content:'{\n  "log": { "level": "info", "timestamp": true },\n  "inbounds": [\n    { "type": "vless", "tag": "hk-01-reality", "listen": "::", "listen_port": 443, "users": [ ... ] }\n  ],\n  "outbounds": [ { "type": "direct", "tag": "direct" } ]\n}'};
    const moved = [];
    (b.inbound_ids||[]).forEach(id => { const i = MDB.inbounds.find(x=>x.id===id); if (i) { moved.push(i.name); i.core = b.to; } });
    MDB.revisions.unshift({id:++REV_N,core:b.to,status:"applied",note:"switch → "+b.to,created_at:new Date().toISOString().slice(0,19),content:"(修订内容示例)"});
    return {ok:1, to:b.to, from:["(原内核)"], inbounds:moved, validated:true, hash:"d3m0abcd", revision_id:REV_N, warnings:[]};
  }
  if (api === "tools" && rest === "/reality-keypair") return {private_key:"demo-priv-"+Math.random().toString(16).slice(2,10),public_key:"demo-pub-"+Math.random().toString(16).slice(2,10)};
  if (api === "tools" && rest === "/reality-dest") {
    // 演示数据里特意留一个「证书不符」和一个「连不上」，好让人看见三种结论的样子
    await new Promise(r => setTimeout(r, 600));
    const cs = (opts.body && opts.body.candidates) || [];
    const results = cs.map((c, i) => i === 3
      ? { host:c.host, port:c.port, sni:c.host, ok:false, ms:0, tls:"", alpn:"", h2:false,
          cert_ok:false, issuer:"", not_after:"", days_left:0,
          detail:"连接超时（演示数据）", warning:"换一个目标试试" }
      : { host:c.host, port:c.port, sni:c.host, ok:true, ms:38 + i*27, tls:"1.3", alpn:"h2",
          h2:true, cert_ok:i !== 2, issuer:"R11", not_after:"2027-02-01", days_left:88,
          detail:"TLS 1.3 握手成功（演示数据）",
          warning: i === 2 ? "证书与 SNI 对不上（演示数据）" : "" });
    results.sort((a,b) => (b.ok-a.ok) || (b.cert_ok-a.cert_ok) || (a.ms-b.ms));
    const best = results.find(r => r.ok && r.cert_ok);
    if (best) best.best = true;
    return {results, best: best ? best.host + ":" + best.port : "", timeout: 14000};
  }
  if (api === "tools" && rest === "/uuid") return {uuid:crypto.randomUUID()};
  if (api === "import") {
    if ((opts.body.mode||"external") === "external") {
      MDB.external.push({id:Math.max(0,...MDB.external.map(x=>x.id))+1, name:"新导入节点", raw_link:"vless://demo@node"+Math.ceil(Math.random()*99)+".example.com:443#新导入节点", created_at:new Date().toISOString().slice(0,19)});
      return {created:["新导入节点 → 外部节点（仅订阅聚合）"],failed:[],parse_errors:[]};
    }
    return {created:["新导入节点 → 入站草稿 id=99（未生效，需 apply）"],failed:[],parse_errors:[]};
  }
  if (api === "config" && rest === "/diff") {
    const d = (opts.body || {}).core || "singbox";
    return { core: d, old_missing: false, changed: 6, new_hash: "d3m0abcd", diff: [
      { op: " ", text: '{ "log": { "level": "info", "timestamp": true },' },
      { op: " ", text: '  "inbounds": [' },
      { op: "-", text: '    { "type": "vless", "tag": "hk-01-reality", "listen_port": 443, "users": [ { "name": "alice" } ] }' },
      { op: "+", text: '    { "type": "vless", "tag": "hk-01-reality", "listen_port": 443, "users": [ { "name": "alice" }, { "name": "bob" } ] }' },
      { op: "+", text: '    { "type": "hysteria2", "tag": "sg-01-hy2", "listen_port": 36712, "users": [ { "name": "carol" } ] }' },
      { op: " ", text: '  ],' },
      { op: "-", text: '  "outbounds": [ { "type": "direct", "tag": "direct" } ]' },
      { op: "+", text: '  "outbounds": [ { "type": "direct", "tag": "direct" }, { "type": "block", "tag": "block" } ]' }
    ] };
  }
  if (api === "external-nodes" && rest === "/import-url") {
    const p = opts.body?.prefix ? opts.body.prefix + "-" : "";
    const now = new Date().toISOString().slice(0, 19);
    const raw = "vless://demo@node01.example.org:443#" + p + "远端订阅节点-01";
    MDB.external.push({ id: Math.max(0, ...MDB.external.map(x => x.id)) + 1, name: p + "远端订阅节点-01", raw_link: raw, created_at: now, parsed: demoExtParsed(raw) });
    return { created: [p + "远端订阅节点-01（vless）"], skipped: [p + "远端订阅节点-01（这条链接已存在）"], failed: [], parse_errors: [] };
  }
  if (api === "external-nodes" && m === "GET") return MDB.external;
  // 演示模式：改名 / 换链接（真机由后端解析并要求链接合法、不与别的节点重复）
  if (api === "external-nodes" && m === "PUT") {
    const id = +rest.split("/")[1];
    const it = MDB.external.find(x => x.id === id);
    if (!it) throw new Error("外部节点不存在");
    if (opts.body?.name !== undefined) {
      if (!String(opts.body.name).trim()) throw new Error("名称不能为空");
      it.name = String(opts.body.name).trim();
    }
    if (opts.body?.raw_link !== undefined) {
      const raw = String(opts.body.raw_link).trim();
      const p = demoExtParsed(raw);
      if (!p.ok) throw new Error("链接无法解析: " + p.error);
      it.raw_link = raw; it.parsed = p;
    }
    return it;
  }
  if (api === "external-nodes" && m === "DELETE") { MDB.external = MDB.external.filter(x=>x.id!==+rest.split("/")[1]); return {ok:1}; }
  // 演示：DNS-01 的服务商清单（真机同样来自 GET /api/certs/providers）。
  // 必须放在 api === "certs" 之前，否则会被那条前缀匹配吃掉。
  // 演示模式：一键自签（真机由后端生成 ECDSA P-256 证书并写 data/certs/selfsigned/）
  if (api === "certs" && rest === "/selfsigned") {
    const hosts = (opts.body?.hosts || []).filter(Boolean);
    if (!hosts.length) throw new Error("至少填一个证书名字");
    const slug = String(opts.body?.name || hosts[0]).toLowerCase().replace(/[^a-z0-9.-]/g, "-");
    return { cert_path: "/opt/triune-panel/data/certs/selfsigned/" + slug + "/fullchain.pem",
      key_path: "/opt/triune-panel/data/certs/selfsigned/" + slug + "/privkey.pem",
      hosts, ok: true, problems: [],
      warnings: ["这是自签证书：客户端要允许不安全证书，SNI 必须填 " + hosts[0]],
      msg: "已生成。客户端必须允许不安全证书，SNI 填 " + hosts[0] };
  }
  if (api === "certs" && rest === "/providers") return { providers: [
    { id:"cloudflare", label:"Cloudflare（小黄云）", env:["CLOUDFLARE_DNS_API_TOKEN"],
      hint:"Cloudflare 控制台 → API 令牌 → 用「编辑区域 DNS」模板，区域只选这一个域名。" +
        "变量名写 CLOUDFLARE_DNS_API_TOKEN，等价的 CF_DNS_API_TOKEN 也认，大小写不限。",
      example:"CLOUDFLARE_DNS_API_TOKEN=你的令牌" },
    { id:"alidns", label:"阿里云 DNS", env:["ALICLOUD_ACCESS_KEY","ALICLOUD_SECRET_KEY"],
      hint:"RAM 子账号 + 只授云解析 DNS 的 AccessKey。",
      example:"ALICLOUD_ACCESS_KEY=LTAI...\nALICLOUD_SECRET_KEY=..." },
    { id:"dnspod", label:"DNSPod / 腾讯云", env:["DNSPOD_API_KEY"],
      hint:"密钥管理里创建，值是「ID,Token」，逗号一起填。",
      example:"DNSPOD_API_KEY=123456,xxxxxxxx" }
  ]};
  if (api === "certs") {
    // 演示两条：一条泛域名（DNS-01）健康、一条 http-01 仅剩 9 天，便于看到到期标红
    const day = n => new Date(Date.now() + n * 86400000).toISOString();
    const paths = d => ({ file:"data/certs/"+d,
      cert_path:"data/certs/"+d+"/fullchain.pem", key_path:"data/certs/"+d+"/privkey.pem" });
    return [
      Object.assign({ domain:"example.com", domains:["example.com","*.example.com"],
        challenge:"dns-01", provider:"cloudflare",
        issuer:"R11", not_before:day(-30), not_after:day(62) }, paths("example.com")),
      Object.assign({ domain:"node.example.com", domains:["node.example.com"],
        challenge:"http-01", issuer:"R11", not_before:day(-81), not_after:day(9) },
        paths("node.example.com"))
    ];
  }
  if (api === "certs" && rest.startsWith("/issue")) return {ok:1, msg:"已触发签发检查（演示）"};
  if (api === "audit" && m === "DELETE") return {ok:1};
  if (api === "audit") {
    const t = n => new Date(Date.now() - n * 60000).toISOString().slice(0, 19).replace("T", " ");
    const ip = "203.0.113.24";
    return [
      { id:9, time:t(1),   actor:"admin", ip, action:"login",             target:"admin",           result:"ok",   detail:"登录成功（已通过 totp 二次验证）" },
      { id:8, time:t(8),   actor:"admin", ip, action:"apply",             target:"singbox",         result:"ok",   detail:"应用成功，修订 #37" },
      { id:7, time:t(26),  actor:"admin", ip, action:"inbound.update",    target:"香港-01 · VLESS", result:"ok",   detail:"vless/reality 端口 443" },
      { id:6, time:t(41),  actor:"admin", ip, action:"client.create",     target:"张三",            result:"ok",   detail:"新建用户 #5，绑定 2 个入站" },
      { id:5, time:t(95),  actor:"admin", ip, action:"settings.update",   target:"quota_warn_pct,stats_enabled", result:"ok", detail:"修改设置" },
      { id:4, time:t(140), actor:"admin", ip, action:"client.reset-token",target:"李四",            result:"ok",   detail:"重置用户 #4 的订阅令牌（旧链接失效）" },
      { id:3, time:t(210), actor:"admin", ip, action:"rollback",          target:"xray",            result:"ok",   detail:"回滚到备份 20261031-101500.bak" },
      { id:2, time:t(320), actor:"admin", ip:"45.9.9.9", action:"login",  target:"admin",           result:"fail", detail:"用户名或密码错误" },
      { id:1, time:t(325), actor:"admin", ip:"45.9.9.9", action:"login",  target:"",                result:"fail", detail:"来源处于锁定期，拒绝登录（剩余约 10 分钟）" }
    ];
  }
  if (api === "components") return {
    panel:{component:"panel",version:"v0.5.0-demo",bin:"/opt/triune-panel/triune-panel"},
    cores:[
      {component:"singbox",bin:"/usr/local/bin/sing-box",bin_set:true,version:"sing-box version 1.9.7",running:true,config_exists:true,backups:["1.9.5-20261001-120000.bak"]},
      {component:"xray",bin:"/usr/local/bin/xray",bin_set:true,version:"Xray 24.12.18 (Xray, Penetrates Everything.)",running:false,config_exists:true,backups:[]},
      {component:"mihomo",bin:"",bin_set:false,running:false,backups:[]}
    ]};
  if (api === "mirrors") {
    const ms = [
      {id:"official",name:"官方地址",base:"",note:"github.com 直连，默认选项"},
      {id:"ghfast",name:"ghfast.top",base:"https://ghfast.top",note:"老牌，速度稳定"},
      {id:"ghproxy-net",name:"ghproxy.net",base:"https://ghproxy.net"},
      {id:"gh-proxy",name:"gh-proxy.com",base:"https://gh-proxy.com"},
      {id:"llkk",name:"gh.llkk.cc",base:"https://gh.llkk.cc"},
      {id:"moeyy",name:"github.moeyy.xyz",base:"https://github.moeyy.xyz"}
    ];
    if (rest.startsWith("/test")) {
      await new Promise(r=>setTimeout(r,700)); // 演示里也模拟一下测速耗时
      const lat = {"":1280,"https://ghfast.top":186,"https://ghproxy.net":412,
                   "https://gh-proxy.com":0,"https://gh.llkk.cc":523,"https://github.moeyy.xyz":0};
      const results = ms.map(m => lat[m.base]
        ? {...m, ok:true, ms:lat[m.base]}
        : {...m, ok:false, ms:0, error:"timeout"}).sort((a,b)=>(b.ok-a.ok)||(a.ms-b.ms));
      return {results, best:results[0].base, ok_count:results.filter(r=>r.ok).length};
    }
    return {mirrors:ms, default:"", timeout_ms:6000};
  }
  if (api === "updates" && rest.startsWith("/versions")) {
    const comp = q.component || "singbox";
    // 每个组件一份版本列表：面板与 sing-box 有新版本，xray 已是最新，mihomo 没装
    // （没法比）——「可更新」列的三种状态一眼能比出来。
    // sing-box 这份特意放一条预发布，好让人看见「稳定版 / 预发布」是怎么分的
    const rich = [
      {tag:"v1.11.0-alpha.2",prerelease:true,notes:"## 预发布\n- 实验性 **Hysteria3** 支持\n- 接口可能有变动，不建议生产使用"},
      {tag:"v1.10.0",notes:"## 新功能\n- 支持 **Hysteria2** 混淆参数 `obfs`\n- 修复高并发下的内存占用\n\n### 修复\n- WS 路径含查询串时握手失败"},
      {tag:"v1.9.7",notes:"稳定性修复版本。\n\n- 修复 TLS 证书热加载\n- 提升日志可读性"},
      {tag:"v1.9.5"},{tag:"v1.8.9"}];
    const lists = {
      panel: [{tag:"v0.6.0",notes:"## 新版本\n- 演示数据：面板自身也有新版可升"},{tag:"v0.5.0"}],
      singbox: rich,
      xray: [
        // 26.7.11 起 REALITY 默认拒 mihomo 客户端（它把版本写死在 1.8.2）：
        // 两条带标记，26.7.10 与 26.3.27 不带——边界在界面上一眼可见
        {tag:"v26.10.31",mihomo_incompatible:true,notes:"## 常规更新\n- 传输层与 REALITY 若干修复"},
        {tag:"v26.7.11",mihomo_incompatible:true,notes:"## 注意\n- REALITY 默认只接受 26.3.27 以上的客户端"},
        {tag:"v26.7.10"},{tag:"v26.3.27"}],
      mihomo: [{tag:"v1.19.1"},{tag:"v1.19.0"}],
    };
    const releases = lists[comp] || rich;
    const ch = q.channel || "all";
    const counts = {all:releases.length,stable:releases.filter(r=>!r.prerelease).length,
                    prerelease:releases.filter(r=>r.prerelease).length};
    const shown = ch === "all" ? releases
      : releases.filter(r => (ch === "prerelease") === !!r.prerelease);
    // __demoVerSource="atom" 可以演示「接口配额用完、改读订阅」时的提示
    return {component:comp,source:window.__demoVerSource || "github",channel:ch,counts,releases:shown};
  }
  if (api.startsWith("cores/") && api.endsWith("/update")) { await new Promise(r=>setTimeout(r,900)); const c=api.split("/")[1];
    const installed = !MDB.settings["bin_"+c];
    if (installed) MDB.settings["bin_"+c] = "/opt/triune-panel/data/bin/"+c+"/"+(c==="singbox"?"sing-box":c);
    return {ok:1,component:c,version:c+" version 9.9.9 (demo)",sha256:"demo",backup:"20261031-053500.bak",target:MDB.settings["bin_"+c],installed,restarted:!installed,was_running:!installed}; }
  if (api.startsWith("cores/") && api.endsWith("/rollback")) { const c=api.split("/")[1]; return {ok:1,restored:"1.9.5-20261001-120000.bak",component:c}; }
  if (api === "panel" && rest.startsWith("/backups")) return {current_version:"v0.5.0-demo",executable:"/opt/triune-panel/triune-panel",backups:["v0.4.0-20261015-090000.bak","v0.3.0-20261002-180000.bak"],bak_exists:true};
  if (api === "panel" && rest.startsWith("/rollback")) {
    await new Promise(r=>setTimeout(r,600));
    // 与真后端同形：回滚也返回目标版本与接力凭证，否则演示页会演成
    // 「回滚完必然掉登录」——那正是这次要修掉的毛病
    return { ok:1, msg:"回滚完成，正在重启...", new_version:"v2.0.0-demo",
             resume_token: (window.__demoUpdate === "no-ticket") ? "" : "demo-ticket" };
  }
  /* 自更新与接力换票：演示页没有真进程可 exec，但状态机要走真的。
     分支用 window.__demoUpdate 指定（ok / no-ticket / resume-fail /
     restart-fail / timeout），e2e 靠它把四种结局都跑一遍。 */
  if (api === "self-update") {
    await new Promise(r => setTimeout(r, 400));   // 模拟下载校验耗时
    const mode = window.__demoUpdate || "ok";
    if (mode === "download-fail") throw new Error("下载失败: HTTP 404");
    return { ok:"1", sha256:"demo", new_version:"v9.9.9-demo",
             resume_token: mode === "no-ticket" ? "" : "demo-ticket" };
  }
  if (api === "session" && rest.startsWith("/resume")) {
    if (window.__demoUpdate === "resume-fail")
      throw new Error("接力凭证已过期（有效期 5 分钟），请重新登录");
    return { token:"demo-resumed-token", user:"admin", role:"owner" };
  }
  return {};
}

/* 演示模式下的出站视图数据（仅 DEMO 生效）。
   真机上这些字段来自后端把当前入站渲染成配置后抽出来的结果
   （internal/api/outbounds.go），演示页没有后端，就用一份结构一致的样例。 */
function demoOutbounds(core) {
  const common = "服务端出站固定为 direct（freedom）：入站流量只能从本机出去，面板不提供上游代理 / 链式代理。";
  if (core === "mihomo") return {
    core, inbound_count: 3,
    outbounds: [{ tag: "DIRECT", type: "direct（隐式）", source: "builtin",
      note: "服务端模式不写 proxies，未匹配规则的流量直接走本机网络" }],
    route_rules: [], dns: null, dns_imported: false, route_imported: false,
    notes: ["mihomo 用 listeners 做服务端，不写 proxies：所有入站流量直接走本机网络出口。",
      "没有任何路由规则：全部流量直接出网。",
      "没有导入 DNS 段，域名解析走内核默认（系统 DNS）。"],
  };
  if (core === "singbox") return {
    core, inbound_count: 3,
    outbounds: [{ tag: "direct", type: "direct", source: "builtin" }],
    route_rules: [{ index: 1, source: "imported", outbound: "action=reject",
      summary: "domain_suffix=ads.example.com → action=reject",
      raw: { domain_suffix: ["ads.example.com"], action: "reject" } }],
    dns: { servers: [{ tag: "dns-remote", address: "https://1.1.1.1/dns-query" }] },
    dns_imported: true, route_imported: true,
    notes: [common,
      "路由规则来自导入的 3x-ui / xray 配置，追加在面板统计规则之后——统计规则必须最前，否则读不到流量计数。"],
  };
  return {
    core, inbound_count: 3,
    outbounds: [
      { tag: "direct", type: "freedom", source: "builtin" },
      { tag: "block", type: "blackhole", source: "builtin" },
    ],
    route_rules: [
      { index: 1, source: "panel", outbound: "api", summary: "inboundTag=api → api",
        raw: { type: "field", inboundTag: ["api"], outboundTag: "api" } },
      { index: 2, source: "imported", outbound: "block",
        summary: "domain=ads.example.com,tracker.example.net → block",
        raw: { type: "field", domain: ["ads.example.com", "tracker.example.net"], outboundTag: "block" } },
    ],
    dns: { servers: ["1.1.1.1", "8.8.8.8"] },
    dns_imported: true, route_imported: true,
    notes: [common,
      "路由规则来自导入的 3x-ui / xray 配置，追加在面板统计规则之后——统计规则必须最前，否则读不到流量计数。",
      "出站多于一条，说明导入的路由里有 block 规则，面板为此补了 blackhole 出站。"],
  };
}

/* 演示模式的域名分流查询。口径必须与后端 explainDoc 一致：
   命中位置之前的「没参与判断的规则」要如实列出来——同一句「走代理」，
   在「前面什么都没有」和「前面压着一条只服务 API 入站的规则」两种情况下
   含义不同。这里的数据也从 demoOutbounds 来，两边不许各写一套。 */
const DEMO_RQ_NEVER = "没有一条域名规则接住它，产物里也没有兜底的 MATCH。这类流量按内核默认出口处理，不受上面这些规则约束——所以「查不到」本身也是个结论。";
const DEMO_RQ_SNIFF = "不含嗅探补回域名：客户端直连 IP 时没有域名可匹配。";

function demoExplain(domain, core) {
  const d = String(domain || "").toLowerCase().replace(/^https?:\/\//, "")
    .replace(/[\/?#].*$/, "").replace(/^\.?\*\./, "").replace(/\.$/, "").trim();
  const notes = [DEMO_RQ_SNIFF];
  const isAd = (base) => d === base || d.endsWith("." + base);

  if (core === "mihomo") {
    // 演示里服务端 mihomo 没有任何规则，查谁都查不到——这本身就是结论
    return { domain: d, core, verdict: "never", rules_total: 0, skipped: [],
      notes: [DEMO_RQ_NEVER, ...notes] };
  }
  if (core === "singbox") {
    if (!isAd("ads.example.com")) {
      return { domain: d, core, verdict: "never", rules_total: 1, skipped: [],
        notes: [DEMO_RQ_NEVER, ...notes] };
    }
    return { domain: d, core, verdict: "certain", rules_total: 1, skipped: [],
      hit: { policy: "REJECT", index: 1, rule: "DOMAIN-SUFFIX,ads.example.com,REJECT", kind: "suffix" },
      notes };
  }
  // xray：第 1 条只服务 API 入站（域名查不到它），第 2 条才是域名规则
  const skipped = [{ index: 1, kind: "other", rule: "inboundTag=api → api" }];
  const base = isAd("ads.example.com") ? "ads.example.com" : (isAd("tracker.example.net") ? "tracker.example.net" : "");
  if (!base) {
    return { domain: d, core, verdict: "never", rules_total: 2, skipped,
      notes: [DEMO_RQ_NEVER, ...notes] };
  }
  return { domain: d, core, verdict: "after-skipped", rules_total: 2, skipped,
    hit: { policy: "REJECT", index: 2, rule: "DOMAIN-SUFFIX," + base + ",block", kind: "suffix" },
    notes: ["命中的规则之前有 1 条入站类规则没参与判断：它只对特定入站的连接成立。", ...notes] };
}

/* 演示模式的活跃连接。三态与真接口一致：xray 不支持、sing-box 一条被拦、
   mihomo 两条走兜底——其中一条故意不给域名，把「嗅探没补回来」这个
   最常见的排障现场摆在界面上，而不是只写在文档里。 */
function demoConnections(core) {
  const now = Date.now();
  const at = (sec) => new Date(now - sec * 1000).toISOString();
  if (core === "xray") {
    return { core, supported: false, reason: "core", total: 0, items: [],
      note: "xray 不提供逐连接明细：它的管理接口只有累计统计与入出站管理。要看逐条命中请切到 mihomo 或 sing-box 内核。" };
  }
  if (core === "singbox") {
    return { core, supported: true, total: 1, items: [{
      start: at(12), age_sec: 12, host: "ads.example.com", host_src: "request",
      target: "203.0.113.9:443", network: "tcp", proto: "socks/in-1", inbound: "in-1",
      rule: "domain_suffix=ads.example.com => route(block)", chain: "block", up: 1024, down: 0 }] };
  }
  return { core, supported: true, total: 2, items: [
    { start: at(6), age_sec: 6, host: "www.apple.com", host_src: "sniff",
      target: "17.253.144.10:443", network: "tcp", proto: "Tun", inbound: "DEFAULT-TUN",
      rule: "Match", chain: "DIRECT", up: 4096, down: 18234 },
    { start: at(41), age_sec: 41, host: "", host_src: "none",
      target: "104.18.32.7:443", network: "tcp", proto: "Tun", inbound: "DEFAULT-TUN",
      rule: "Match", chain: "DIRECT", up: 812, down: 2048 }] };
}

/* 演示模式的分流回归。样本与后端 regressCases 同源同序（系统规则类 12 条 +
   拦截豁免 2 条 + 规则集 2 条）。演示页没有真产物可跑，这里是布景，但四种结论
   都要出现——只展示全绿的话，红的样子永远没人验过：
   mihomo 演「待实测」、sing-box 演「走错」，两条规则集与两条拦截豁免演「不适用」。 */
const DEMO_REG_CASES = [
  ["苹果更新", "mesu.apple.com", "DIRECT"],
  ["苹果证书状态", "ocsp.apple.com", "DIRECT"],
  ["定位与区域", "gs-loc.apple.com", "DIRECT"],
  ["Apple ID 登录", "appleid.apple.com", "DIRECT"],
  ["苹果推送", "courier.push.apple.com", "DIRECT"],
  ["iMessage / FaceTime", "init.ess.apple.com", "DIRECT"],
  ["Siri 与听写", "guzzoni.apple.com", "DIRECT"],
  ["微软账号登录", "login.live.com", "DIRECT"],
  ["Windows 更新", "download.windowsupdate.com", "DIRECT"],
  ["连通性检测", "www.msftconnecttest.com", "DIRECT"],
  ["MediaFire", "mediafire.com", "DIRECT"],
  ["GitHub", "api.github.com", "PROXY"],
  ["拦截豁免", "log5-applog.fqnovel.com", "DIRECT"],
  ["拦截豁免", "log.zijieapi.com", "DIRECT"],
  ["米哈游国服", "mihoyo.com", "DIRECT", "geosite-mihoyo-cn"],
  ["米哈游国际服", "genshinimpact.com", "PROXY", "geosite-hoyoverse"],
];

function demoRegress(core) {
  const items = DEMO_REG_CASES.map(([cls, dom, want, set]) => {
    const it = {
      class: cls, domain: dom, want, status: "pass", actual: want,
      basis: set ? "ruleset" : "rule", index: 3,
      rule: set ? ("RULE-SET," + set + "," + want) : ("DOMAIN," + dom + "," + want),
    };
    if (set) {
      it.status = "skip"; it.actual = ""; it.index = 0;
      it.hint = "当前配置没有引用 " + set + "：这条回归不适用，不是失败。";
    }
    // 演示的这份配置没勾广告拦截：豁免规则本来就不该出现，判不适用。
    if (cls === "拦截豁免") {
      it.status = "skip"; it.actual = ""; it.index = 0;
      it.hint = "这份配置没有开广告拦截：拦截豁免规则不需要，这条回归不适用。";
    }
    return it;
  });
  const fix = (dom, status, actual, hint) => {
    const it = items.find(x => x.domain === dom);
    if (it) { it.status = status; it.actual = actual; it.hint = hint; }
  };
  const notes = [];
  if (core === "singbox") {
    fix("www.msftconnecttest.com", "fail", "PROXY",
      "连通性探测点落进兜底代理：系统会判定「已连接但无法访问」，反复重连。");
    fix("api.github.com", "fail", "DIRECT",
      "GitHub 该走代理，这份配置里没有对应规则：拉代码与 Release 下载会超时。");
    notes.push("红的那几条代表「改了配置之后，当初出过事的情形又回来了」。点开对应规则看它在第几条、被谁抢先。");
  } else {
    fix("courier.push.apple.com", "warn", "DIRECT",
      "前面有 1 条拒绝类规则集没参与判断：集合内容在内核那边，面板不读它。按规则它走对了，实测才准。");
    notes.push("黄的那几条按域名规则判是通的，但前面排着拒绝类规则集——集合内容面板读不到，只有实连一次才算数。");
  }
  const n = (k) => items.filter(x => x.status === k).length;
  return {
    core, total: items.length, pass: n("pass"), warn: n("warn"),
    fail: n("fail"), skip: n("skip"), items, notes,
    source: "config-client-custom-" + core + (core === "mihomo" ? ".yaml" : ".json"),
    fetched_at: new Date().toISOString(),
  };
}

/* 演示模式下的「JSON → 入站表单」解析（仅 DEMO 生效）。
   实际部署时这一步由后端 /api/inbounds/parse-json 完成（internal/importer）；
   演示页没有后端，这里放一份精简实现，保证 demo.html 里「粘贴 → 填入」
   这条路也能走通。两边字段名保持一致，别单独改其中一边。 */
// 演示模式的入站体检：判据与后端同形（协议能力、TLS 强制、证书成对、端口冲突），
// 只是不做真 bind / 真读证书——演示页没有内核，也没有用户的证书文件。
function demoPreflight(b) {
  const specs = IB_SPECS[b.core] || { protocols: [], transports: [], tls: [] };
  const checks = [], errors = [], warnings = [];
  const add = (name, level, detail) => {
    checks.push({ name, level, detail });
    if (level === "error") errors.push(detail);
    else if (level === "warn") warnings.push(detail);
  };

  if (!IB_SPECS[b.core]) add("协议组合", "error", "未知内核 " + b.core + "：可选 singbox / xray / mihomo");
  else if (!specs.protocols.includes(b.protocol)) add("协议组合", "error", b.core + " 不支持 " + b.protocol);
  else add("协议组合", "ok", b.core + " × " + b.protocol + " 可以生成");

  const needsTLS = ["hysteria2", "tuic", "anytls"].includes(b.protocol);
  if (needsTLS && b.tls !== "tls") add("TLS 要求", "error", b.protocol + " 跑在 QUIC 上，必须用标准 TLS");
  if (needsTLS && b.transport && b.transport !== "tcp") add("传输", "error", b.protocol + " 自带传输层，不能再选传输 " + b.transport);

  if (b.tls === "tls") {
    let st = {};
    try { st = JSON.parse(b.settings || "{}"); } catch (e) { /* 演示里 JSON 坏了就不细判 */ }
    if (st.certificate_path && st.key_path) add("证书", "ok", "证书与私钥路径都已填（演示不做真实校验）");
    else if (needsTLS) add("证书", "error", b.protocol + " 必须有证书：点「生成自签证书」即可，不用域名");
    else add("证书", "warn", "证书路径留空：只有面板 ACME 已为该域名签过证书时才成立");
  }

  if (!(b.port >= 1 && b.port <= 65535)) add("端口", "error", "端口必须是 1-65535");
  else {
    const other = MDB.inbounds.find(i => i.id !== b.id && i.port === b.port && i.enabled && !i.draft);
    if (other) add("端口", "error", "端口 " + b.port + " 已被入站「" + other.name + "」占用");
    else add("端口", "ok", "端口 " + b.port + " 空闲（演示模式不做系统级端口探测）");
  }
  return { ok: errors.length === 0, errors, warnings, checks };
}

function demoFillInbound(text, core) {
  const asObj = v => {
    if (!v) return {};
    if (typeof v === "object") return v;
    try { return JSON.parse(v) || {}; } catch(e) { return {}; }
  };
  const pick = (...vs) => { for (const v of vs) { const o = asObj(v); if (Object.keys(o).length) return o; } return {}; };
  const rnd = n => Array.from({length:n}, () => Math.floor(Math.random()*16).toString(16)).join("");
  const uuid = () => (crypto && crypto.randomUUID ? crypto.randomUUID() : "demo-" + rnd(8) + "-" + rnd(12));

  let root;
  try { root = JSON.parse(text); } catch(e) { throw new Error("不是合法 JSON：" + e.message); }
  const arr = Array.isArray(root) ? root
    : (root && Array.isArray(root.inbounds)) ? root.inbounds
    : (root && Array.isArray(root.data)) ? root.data
    : (root && root.protocol) ? [root] : null;
  if (!arr || !arr.length) throw new Error("没有解析到入站（根节点既不是数组，也没有 inbounds 字段）");

  let globalIgnored = "";
  if (root && (root.dns || root.routing)) {
    const dn = root.dns && Array.isArray(root.dns.servers) ? root.dns.servers.length : 0;
    const rt = root.routing && Array.isArray(root.routing.rules) ? root.routing.rules.length : 0;
    const bits = [];
    if (dn) bits.push(dn + " 个 DNS 服务器");
    if (rt) bits.push(rt + " 条路由规则");
    if (bits.length) globalIgnored = "JSON 里还含 " + bits.join("、") + "，这里只填单条入站，全局段未导入（需要的话用批量导入接口）";
  }

  const KNOWN = ["vless","vmess","trojan","shadowsocks","socks","http","dokodemo-door","tunnel","wireguard"];
  const items = arr.map(m => {
    const st = asObj(m.streamSettings), se = asObj(m.settings);
    const warns = [];
    const proto0 = String(m.protocol || "").toLowerCase();
    const proto = proto0 === "tunnel" ? "dokodemo-door" : proto0;
    if (proto0 === "tunnel") warns.push("tunnel 协议已按 dokodemo-door（端口转发）填入");
    const name = String(m.remark || m.tag || (proto0 + "-" + m.port));
    const base = { name, protocol: proto, listen: String(m.listen || ""), port: +m.port || 0,
      transport: "tcp", tls: "none", settings: {}, clients: [], warnings: warns, skip: false };
    if (!KNOWN.includes(proto0)) { base.skip = true; warns.push("协议 " + proto0 + " 面板不支持"); return base; }

    const trMap = {tcp:"tcp", raw:"tcp", ws:"ws", grpc:"grpc", h2:"h2", http:"h2",
      httpupgrade:"httpupgrade", xhttp:"xhttp", splithttp:"xhttp", kcp:"kcp", mkcp:"kcp", quic:"quic"};
    let transport = trMap[String(st.network || "tcp").toLowerCase()] || "tcp";
    const sec = String(st.security || "none").toLowerCase();
    const tls = sec === "reality" ? "reality" : (sec === "tls" || sec === "xtls") ? "tls" : "none";
    const settings = {};

    if (["ws","h2","httpupgrade","xhttp"].includes(transport)) {
      const blk = transport === "ws" ? asObj(st.wsSettings)
        : transport === "httpupgrade" ? asObj(st.httpupgradeSettings)
        : transport === "xhttp" ? pick(st.xhttpSettings, st.splithttpSettings)
        : pick(st.httpSettings, st.h2Settings);
      if (blk.path) settings.path = blk.path;
      const host = Array.isArray(blk.host) ? blk.host[0] : blk.host;
      if (host) settings.ws_host = host;
      if (transport === "xhttp" && blk.mode) settings.xhttp_mode = blk.mode;
    }
    if (transport === "grpc") { const g = asObj(st.grpcSettings); if (g.serviceName) settings.service_name = g.serviceName; }
    if (transport === "kcp") {
      const k = asObj(st.kcpSettings);
      if (k.seed) settings.kcp_seed = k.seed;
      const ht = asObj(k.header).type; if (ht) settings.kcp_header = ht;
    }
    if (transport === "quic") {
      const q = asObj(st.quicSettings);
      if (q.security) settings.quic_security = q.security;
      if (q.key) settings.quic_key = q.key;
      const ht = asObj(q.header).type; if (ht) settings.quic_header = ht;
    }
    // 目标内核适配（与后端 adaptToCore 同规则）
    if (core === "xray" && (transport === "h2" || transport === "quic")) {
      warns.push(transport === "h2"
        ? "Xray 26 起移除了 h2 传输，已转成 xhttp（mode=stream-one）；客户端需同步改，否则连不上"
        : "Xray 26 起移除了裸 QUIC 传输，已转成 xhttp（mode=stream-one）；要走 H3 请把 ALPN 设为 h3 并配好证书");
      transport = "xhttp"; settings.xhttp_mode = "stream-one";
    }
    if (core === "singbox" && (transport === "kcp" || transport === "xhttp")) {
      warns.push("sing-box 不支持 " + transport + " 传输，已按 tcp 填入；客户端需同步改传输");
      transport = "tcp";
    }

    if (tls === "tls") {
      const t = asObj(st.tlsSettings);
      if (t.serverName) settings.server_name = t.serverName;
      if (Array.isArray(t.alpn) && t.alpn.length) settings.alpn = t.alpn.join(",");
      const c0 = Array.isArray(t.certificates) ? t.certificates[0] : null;
      if (c0) { if (c0.certificateFile) settings.certificate_path = c0.certificateFile; if (c0.keyFile) settings.key_path = c0.keyFile; }
    }
    if (tls === "reality") {
      const r = asObj(st.realitySettings);
      const dest = String(r.dest || r.target || "");
      if (dest) {
        const p = dest.lastIndexOf(":");
        if (p > 0 && !dest.slice(p).includes("]")) {
          settings.handshake_server = dest.slice(0, p);
          const hp = +dest.slice(p+1); if (hp && hp !== 443) settings.handshake_port = hp;
        } else settings.handshake_server = dest;
      }
      const names = Array.isArray(r.serverNames) ? r.serverNames : (r.serverName ? [r.serverName] : []);
      if (names.length) settings.server_names = names.join(",");
      if (r.privateKey) settings.private_key = r.privateKey;
      if (Array.isArray(r.shortIds) && r.shortIds.length) settings.short_ids = r.shortIds.slice();
      if (r.spiderX) settings.spider_x = r.spiderX;
      if (+r.maxTimeDiff > 0) settings.max_time_diff = +r.maxTimeDiff;
      const pub = asObj(r.settings).publicKey; if (pub) settings.pbk = pub;
    }

    if (proto === "shadowsocks") {
      settings.method = se.method || "aes-256-gcm";
      if (se.network) settings.ss_network = se.network;
    }
    if (proto === "vless") {
      if (Array.isArray(se.fallbacks) && se.fallbacks.length) settings.fallbacks = se.fallbacks;
      const flows = Array.from(new Set((Array.isArray(se.clients) ? se.clients : []).map(c => c.flow).filter(Boolean)));
      if (flows.length === 1) settings.flow = flows[0];
    }
    if (proto === "socks" || proto === "http") {
      const a = String(se.auth || "").toLowerCase();
      if (a) settings.account_auth = (a === "none" || a === "noauth") ? "noauth" : "password";
      if (se.udp) settings.udp = true;
    }
    if (proto === "dokodemo-door") {
      if (se.address) settings.dd_address = se.address;
      if (+se.port > 0) settings.dd_port = +se.port;
      if (se.network) settings.dd_network = se.network;
      if (se.followRedirect) settings.dd_follow_redirect = true;
    }
    if (proto === "wireguard") {
      const raw = {}; Object.keys(se).forEach(k => { if (k !== "clients" && k !== "accounts") raw[k] = se[k]; });
      if (Object.keys(raw).length) settings.xray_raw_settings = raw;
    }

    // 用户：JSON 里有就照搬，没有就现生成一个
    let clients = [];
    const acc = (proto === "socks" || proto === "http") && Array.isArray(se.accounts) ? se.accounts : [];
    if (acc.length) {
      clients = acc.filter(a => a.user || a.pass).map(a => ({ name: a.user || "user", credential: (a.user || "") + ":" + (a.pass || ""), kind: "用户名:密码" }));
    } else if (Array.isArray(se.clients) && se.clients.some(c => c.id || c.password || c.user)) {
      clients = se.clients.filter(c => c.id || c.password || c.user).map((c, i) => ({
        name: c.email || c.name || (proto + "-user" + (i + 1)),
        credential: c.id || c.password || ((c.user || "") + ":" + (c.pass || "")),
        kind: c.id ? "UUID" : "密码",
        quota_gb: +c.totalGB > 0 ? +(+c.totalGB / 1073741824).toFixed(2) : 0
      }));
    } else if (se.password) {
      clients = [{ name: "imported", credential: se.password, kind: "密码", quota_gb: 0 }];
    }
    if (!clients.length) {
      if (proto === "vless" || proto === "vmess" || proto === "tuic")
        clients = [{ name: name + "-user1", credential: uuid(), kind: "UUID", auto: true, quota_gb: 0 }];
      else if (["trojan","shadowsocks","hysteria2","anytls"].includes(proto))
        clients = [{ name: name + "-user1", credential: rnd(24), kind: "密码", auto: true, quota_gb: 0 }];
      else if (settings.account_auth === "password")
        clients = [{ name: name + "-user1", credential: "u" + rnd(6) + ":" + rnd(24), kind: "用户名:密码", auto: true, quota_gb: 0 }];
    }

    return Object.assign(base, { transport, tls, settings, clients });
  });

  return { core, source: "3x-ui", items, global_ignored: globalIgnored };
}

/* ================= 登录 ================= */
if (DEMO) $("demoTag").classList.remove("hide");
/* boot.js 在 <head> 里按本地 token 决定了首屏画谁（见 index.html 的
   html[data-boot] 规则）。这里一旦真正接手显隐，就撤掉那个标记：否则 CSS 的
   !important 会一直压着 .hide——会话过期想回登录页都回不去。 */
function clearBootFlag() {
  const h = document.documentElement;
  h.removeAttribute("data-boot");
  h.removeAttribute("data-boot-view");
  // 首屏分组规则是 !important 的，留着会一直压住用户之后切组。
  h.removeAttribute("data-boot-sect");
}
function showLogin(){ clearBootFlag(); $("login").classList.remove("hide"); $("app").classList.add("hide"); }
/* 恢复上次停留的页面。boot.js 已在首帧用 data-boot-view 把目标页画出来了，
   这里补齐标题、导航高亮和该页的数据加载，最后才撤标记。
   顺序很关键：先 clearBootFlag() 就会露出一帧 HTML 默认激活的概览页，
   「刷新后跳回主页」等于没修。goto() 内部已经 loadAll()，showApp() 不再
   单独调一次，避免同一批接口拉两遍。 */
function restoreView() {
  let v = "";
  try { v = localStorage.getItem("triune_view") || ""; } catch (_) {}
  // 旧版本残留 / 手改的非法值退回概览，别让 TITLES[v] 变成 undefined
  if (!VIEWS.some(([k]) => k === v)) v = "overview";
  // 先把 .active 摆到与首屏一致的位置：撤掉 data-boot-view 时不会露出
  // HTML 默认激活的概览页。animate=false 让 goto() 不加 .enter，首屏与
  // 撤标记之后都不会播 fadeUp（那会让整页从 opacity:0 淡入一下）。
  VIEWS.forEach(([k]) => $("v-" + k).classList.toggle("active", k === v));
  goto(v, undefined, false);
}
function showApp(){
  $("login").classList.add("hide");
  $("app").classList.remove("hide");
  restoreView();
  clearBootFlag();
}
/* 会话作废：清干净本地身份，否则每次刷新都会「先按 token 画主界面，再被 401
   打回登录页」，把一次性的过期变成每天都能看见的闪屏。 */
function dropSession() {
  TOKEN = "";
  try {
    localStorage.removeItem("triune_token");
    localStorage.removeItem("triune_role");
    localStorage.removeItem("triune_user");
  } catch (_) {}
  ROLE = ""; ME = { user: "", role: "" };
}

/* 二次验证：第一步提交账密，服务端返回 need_2fa 后展示验证码输入行 */
let LOGIN_2FA = ""; // "totp" | "email" | ""
function resetLoginUI() {
  LOGIN_2FA = "";
  $("l2fa_row").classList.add("hide");
  $("l2fa_resend").classList.add("hide");
  $("lcode").value = "";
  $("l2fa_hint").textContent = "";
}
async function login() {
  try {
    const body = { user:$("lu").value, pass:$("lp").value };
    if (LOGIN_2FA) body.code = $("lcode").value.trim();
    const j = await req("/api/login", { method:"POST", body });
    if (j.need_2fa) {
      LOGIN_2FA = j.need_2fa;
      $("l2fa_row").classList.remove("hide");
      $("l2fa_resend").classList.toggle("hide", j.need_2fa !== "email");
      $("l2fa_label").textContent = j.need_2fa === "email" ? "邮箱验证码" : "动态口令（验证器 App）";
      $("l2fa_hint").textContent = j.need_2fa === "email"
        ? (j.email ? `验证码已发送至 ${j.email}，5 分钟内有效` : "验证码已发送")
        : (DEMO ? "演示模式：输入 123456" : "请输入验证器 App 中的 6 位动态口令");
      $("lcode").focus();
      return;
    }
    TOKEN = j.token; localStorage.setItem("triune_token", TOKEN); resetLoginUI();
    // 记住身份：后续所有显隐与按钮可用性都靠它（真正的权限判定在服务端）
    ME = { user: j.user || "", role: j.role || "" };
    ROLE = ME.role;
    localStorage.setItem("triune_user", ME.user);
    localStorage.setItem("triune_role", ROLE);
    applyRole();
    // 上次登录来源提示（本次之前的那次），便于发现异常访问
    if (j.last_ip) {
      toast(`上次登录：${j.last_ip}${j.last_time ? " · " + j.last_time : ""}`);
      $("login_last").classList.remove("hide");
      $("login_last").textContent = ` · 上次登录 ${j.last_ip}`;
    }
    // 默认密码未改：强制改密后才能使用
    if (j.must_change) { $("mMustChange").classList.add("show"); syncBodyLock(); $("mc_pass").focus(); return; }
    showApp();
  } catch (e) {
    toast(String(e.message).includes("fetch")
      ? "无法连接面板服务：请确认面板已启动；离线演示请打开 demo.html"
      : e.message, "err");
  }
}
/* 首次登录强制改密 */
async function submitMustChange() {
  const p1 = $("mc_pass").value, p2 = $("mc_pass2").value;
  if (p1.length < 8) { toast("新密码至少 8 位", "err"); return; }
  if (p1 !== p2) { toast("两次输入的密码不一致", "err"); return; }
  try {
    // 首次设密码时原密码为空（服务端对「从未设过密码」的账号跳过原密码校验）
    const r = await req("/api/me/password", { method:"PUT", body:{ old:"", new:p1 } });
    $("mc_pass").value = ""; $("mc_pass2").value = "";
    closeModal("mMustChange");
    // 改密会让所有会话失效（含当前这个），必须回登录页重新登录
    if (r && r.relogin) { toast("密码已更新，请用新密码重新登录"); logout(); return; }
    toast("密码已更新，欢迎使用 Triune Panel");
    showApp();
  } catch (e) { toast("修改失败：" + e.message, "err"); }
}
/* 登录页版本号（/api/public/info 免认证，仅返回版本字符串） */
(async function loadLoginVer() {
  const el = $("login_ver");
  if (DEMO) { el.textContent = "Triune Panel · 演示版"; return; }
  try {
    const j = await req("/api/public/info");
    if (j.version) el.textContent = `Triune Panel ${j.version}`;
  } catch (e) {}
})();
/* 重发邮箱验证码：重新提交账密即可触发服务端重发 */
async function loginResend() {
  $("lcode").value = "";
  await login();
}
function logout(){
  // 先让服务端销毁会话，再清本地——否则 token 在剩余 24h 内仍然有效。
  // 演示模式没有后端，跳过。
  const t = TOKEN;
  if (t && !DEMO) fetch("api/logout", { method: "POST", headers: { Authorization: "Bearer " + t } }).catch(() => {});
  dropSession();
  resetLoginUI(); showLogin();
}

/* ================= 数据加载 ================= */
async function loadAll() {
  // 按角色决定拉什么：只读账号拉设置 / 配置生成会被 403，
  // 与其刷一串错误提示，不如根本不请求。用户列表例外——服务端会给脱敏副本。
  // 角色先用本机缓存（登录成功时写过）定下来，所有请求一起发：等 /api/me 回来再发
  // 第二批会白白多一跳，首屏的配置生成、设置页会慢半拍。缓存与真实角色不一致
  // （被别人改了权限）时，/api/me 一回来就补一次——多一次请求，好过首屏白等。
  const roleWas = ROLE;
  // 只有「角色已知」才敢按角色先发：本机没有缓存（直接塞 token、或换了浏览器）时
  // 先发就等于按管理员去拉，只读账号会吃 403。这种情况等 /api/me 回来再补，宁可慢半拍。
  const roleKnown = !!roleWas || DEMO;
  // 筛选词存在本地，登录页回来时输入框是空的，这里补一次；只在首次进入、框还空着时写，
  // 不参与后续渲染，免得把正在输入的光标顶掉。
  const clq = $("clQ");
  if (clq && !clq.value && CL_Q) clq.value = CL_Q;
  const ibq = $("ibQ");
  if (ibq && !ibq.value && INB_Q) ibq.value = INB_Q;
  const jobs = [loadStatus(), loadInbounds(), loadClients(), loadTraffic(), loadRevisions(),
                loadVersion(), loadCerts(), loadComponents(), loadLive(), loadExternal(),
                loadOverview(), loadSessions(), loadLoginHistory(), loadMe(), loadLogs()];
  if (roleKnown) {
    if (!isViewer()) jobs.push(loadSettings(), loadGen(), loadAuth2FA(), loadLogLevel());
    if (isOwner()) jobs.push(loadAdmins());
  }
  await Promise.allSettled(jobs);
  if (!roleKnown || ROLE !== roleWas) {   // 角色未知或缓存过期：按真实角色补齐
    const fix = [];
    if (!isViewer()) fix.push(loadSettings(), loadGen(), loadAuth2FA());
    if (isOwner()) fix.push(loadAdmins());
    await Promise.allSettled(fix);
  }
  markScrollableTables();
  labelize();   // 动态生成的表单（规则行、场景字段）也要接上标签   // 表格内容填进去之后才知道要不要横滑
  scrollNavToActive();      // 角色过滤后导航项可能变少，重新对齐
}
function fmtBytes(b) {
  if (!b) return "0";
  const u = ["B","KB","MB","GB","TB"]; let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return b.toFixed(i ? 2 : 0) + " " + u[i];
}

/* ================= 备份管理 =================
   四类旧版本文件（数据归档 / 面板 .bak / 内核 .bak / 配置修订 .bak）统一成一个
   视图。删除一律走后端的白名单复核：这里只回传 key，不拼路径、不自行判断
   哪些文件能删。策略输入框只在首次进入时回填，避免「刷新一下把没保存的编辑冲掉」。 */
const BK_CAT_LABEL = { data:"数据归档", panel:"面板版本", core:"内核版本", revision:"配置修订" };
const BK_ORIGIN_LABEL = { auto:"自动", manual:"手动" };
let BK_POLICY_LOADED = false;
let BK_ENTRIES = [], BK_ORIGIN = "all", BK_PLANNED = 0;

/* 只有「按策略清理」是可禁用的：它没东西可删时先禁用，比点下去弹一句
   「没有要清理的条目」更早。行内的恢复/删除始终可点——空表里没有行。 */
function syncBackupActions() {
  const prune = document.querySelector('[data-act="runBackupPrune"]');
  if (prune) {
    prune.disabled = BK_PLANNED === 0;
    prune.title = BK_PLANNED === 0 ? "按当前策略没有需要清理的条目" : `将清理 ${BK_PLANNED} 份`;
  }
}

/* 搜索框只在本地过滤：盘点结果已经全在手里，再打一次接口只会让列表闪一下。 */
$("bk_q")?.addEventListener("input", () => { if (typeof renderBackupTable === "function") renderBackupTable(); });

async function loadBackupInventory() {
  try {
    renderBackupInventory(await req("/api/backups/inventory"));
  } catch (e) {
    const el = $("bk_foot");
    if (el) el.textContent = "加载失败：" + e.message;
  }
}

/* 稿 08 的「来源」只有自动/手动两档：定时备份由安装脚本 timer 落 <install>/backups，
   面板新建与升级留下的旧版本落 <data>/backups，后端按目录事实给 origin。
   筛选与搜索都在本地做——盘点是一次性结果，再打一次接口只会让列表闪。 */
function bkFiltered() {
  const q = ($("bk_q")?.value || "").trim().toLowerCase();
  return BK_ENTRIES.filter(e => {
    if (BK_ORIGIN !== "all" && (e.origin || "auto") !== BK_ORIGIN) return false;
    return !q || String(e.name || "").toLowerCase().includes(q);
  });
}

/* 时间列按稿写成「12-16 03:00」：同一年里年份是噪音，占宽又挤掉名称列。 */
function bkShortTime(s) {
  const d = new Date(s);
  if (isNaN(d)) return String(s || "").replace("T", " ").slice(5, 16);
  const p = n => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function bkPolicyLine(p) {
  const parts = [];
  if (+p.keep_count) parts.push(`每类保留 ${p.keep_count} 份`);
  if (+p.max_mb) parts.push(`总占用上限 ${p.max_mb} MB`);
  if (+p.max_days) parts.push(`保留 ${p.max_days} 天`);
  const rule = parts.length ? parts.join(" · ") + "，任一命中即清理" : "未设上限，全部保留";
  return rule + "；" + (p.auto_prune ? "后台自动清理已开启" : "后台自动清理关闭，只在点「按策略清理」时删");
}

function renderBackupInventory(j) {
  const s = j.summary || {}, p = j.policy || {};
  BK_ENTRIES = j.entries || [];
  if (!BK_POLICY_LOADED) {
    $("bk_keep").value = p.keep_count ?? 0;
    $("bk_maxmb").value = p.max_mb ?? 0;
    $("bk_maxdays").value = p.max_days ?? 0;
    $("bk_auto").checked = !!p.auto_prune;
    BK_POLICY_LOADED = true;
  }
  const line = $("bk_policy_line");
  if (line) line.textContent = bkPolicyLine(p);
  const hint = $("bk_policy_hint");
  if (hint) hint.textContent = s.hint || "";
  /* 页脚的两个数字与表里的行数必须对得上：稿的口径是「共 n 份」= 表里的行，
     所以这里用盘点总数（不过筛选），筛选生效时另说「筛选后 x 份」。 */
  const foot = $("bk_foot");
  if (foot) {
    foot.textContent = `共 ${s.count || 0} 份 · 占用 ${fmtBytes(s.total_bytes || 0)}`;
    if (s.disk_free) foot.title = `磁盘可用 ${fmtBytes(s.disk_free)}` +
      (s.disk_total ? ` / 共 ${fmtBytes(s.disk_total)}` : "");
  }
  renderBackupTable();
  renderBackupPreview(j.planned || [], []);
}

function renderBackupTable() {
  const rows = bkFiltered();
  const body = $("bk_body");
  if (!body) return;
  if (!rows.length) {
    const all = BK_ENTRIES.length;
    body.innerHTML = `<tr><td colspan="6" class="muted">` + (all
      ? `没有匹配的备份（共 ${all} 份，已按来源或关键词过滤）。`
      : "还没有面板生成的备份文件：升级、切换内核与「应用配置」都会在这里留下旧版本。") +
      `</td></tr>`;
    /* 一份都没有时收表头；筛选把行筛空时表头说明的是筛的维度，要留着。 */
    const tbl = body.closest("table");
    if (tbl) tbl.classList.toggle("is-empty", !all);
    markScrollableTables();
    return;
  }
  { const tbl = body.closest("table"); if (tbl) tbl.classList.remove("is-empty"); }
  body.innerHTML = rows.map(e => {
    const origin = e.origin || "auto";
    const cat = BK_CAT_LABEL[e.category] || e.category || "";
    /* 归档名自带日期与用途，再加一行「数据归档」只是把行高翻倍；
       面板/内核/修订的名字是一串时间戳，不标分类就不知道这是什么。 */
    const sub = e.category === "data" ? "" : (e.group ? `${cat} · ${e.group}` : cat);
    const contents = (e.contents || []).join(" + ");
    return `<tr>
      <td><div class="bk-name">${escHtml(e.name)}</div>${sub ? `<div class="bk-sub">${escHtml(sub)}</div>` : ""}</td>
      <td class="num">${escHtml(bkShortTime(e.mod_time))}</td>
      <td class="ta-r num">${fmtBytes(e.size)}</td>
      <td><span class="chip ghost">${BK_ORIGIN_LABEL[origin] || origin}</span></td>
      <td>${escHtml(contents || "—")}</td>
      <td class="ta-r">
        <button class="lnk" data-act="restoreBackup" data-args="${escJson([e.key])}">恢复</button>
        <button class="lnk dim need-admin" data-act="deleteOneBackup" data-args="${escJson([e.key])}">删除</button>
      </td>
    </tr>`;
  }).join("");
  markScrollableTables();
}

/* 恢复不能在页面里就地做：面板正持着 triune.db 的句柄，边跑边换数据目录
   会写回被移走的旧 inode（backup.Restore 的注释写明调用方必须先停服）。
   所以这里给的是可复制的命令行，而不是一个让人以为点一下就回滚的按钮。 */
function restoreBackup(key) {
  const e = BK_ENTRIES.find(x => x.key === key);
  if (!e) return;
  const where = (e.origin || "auto") === "auto" ? "安装目录/backups" : "数据目录/backups";
  viewContent("恢复这份备份", [
    `${e.name}  （${bkShortTime(e.mod_time)} · ${fmtBytes(e.size)}）`,
    "",
    "恢复必须先停掉面板服务，否则面板会继续写被替换掉的旧数据文件：",
    "",
    `  sudo systemctl stop triune-panel`,
    `  sudo triune-panel restore ${where}/${e.name} --yes`,
    `  sudo systemctl start triune-panel`,
    "",
    "归档若是 .age 加密的，恢复时还要带 --passphrase-file <口令文件>。",
    "恢复会用归档内容替换数据目录，但不会动 backups/ 本身——历史备份不会被清掉。"
  ].join("\n"));
}

async function createBackup() {
  if (!(await ask("新建备份",
    "将把数据目录打包成一份归档（含密码哈希与订阅令牌），并按策略轮转旧归档。继续？"))) return;
  try {
    const j = await req("/api/backups/create", { method:"POST", body:{} });
    toast(`备份完成 · ${fmtBytes(j.size || 0)}` +
      ((j.removed || []).length ? ` · 轮转删除 ${j.removed.length} 份` : ""));
    await loadBackupInventory();
  } catch (e) { toast("备份失败：" + e.message, "err"); }
}

function bkOrigin(kind) {
  BK_ORIGIN = kind || "all";
  document.querySelectorAll("#bk_org_seg button").forEach(b => {
    const on = String(b.dataset.args || "").indexOf(`"${BK_ORIGIN}"`) >= 0;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  renderBackupTable();
}

function toggleBackupPolicy() {
  const body = $("bk_policy_body"), btn = $("bk_policy_toggle");
  if (!body || !btn) return;
  const open = body.hasAttribute("hidden");
  if (open) body.removeAttribute("hidden"); else body.setAttribute("hidden", "");
  btn.setAttribute("aria-expanded", open ? "true" : "false");
  btn.textContent = open ? "收起" : "修改";
}

function renderBackupPreview(planned, failed) {
  const box = $("bk_preview");
  if (!box) return;
  planned = planned || []; failed = failed || [];
  BK_PLANNED = planned.length;
  syncBackupActions();
  if (!planned.length && !failed.length) {
    box.innerHTML = `<p class="muted">按当前策略没有需要清理的条目。</p>`;
    return;
  }
  const freed = planned.reduce((sum, e) => sum + (Number(e.size) || 0), 0);
  const shown = planned.slice(0, 8).map(e => escHtml(e.name)).join("、");
  box.innerHTML = `<div style="padding:10px 12px;border-radius:9px;font-size:13px;line-height:1.7;
      background:color-mix(in srgb,var(--warn) 10%,transparent);
      border:1px solid color-mix(in srgb,var(--warn) 35%,transparent)">
      <b>将清理 ${planned.length} 份，约 ${fmtBytes(freed)}</b>
      <div class="muted">${shown}${planned.length > 8 ? " …" : ""}</div></div>` +
    (failed.length ? `<div class="muted" style="margin-top:8px">${failed.map(x => escHtml(x)).join("；")}</div>` : "");
}

async function saveBackupPolicy() {
  const body = {
    backup_keep_count: String(Math.max(0, +$("bk_keep").value || 0)),
    backup_max_mb: String(Math.max(0, +$("bk_maxmb").value || 0)),
    backup_max_days: String(Math.max(0, +$("bk_maxdays").value || 0)),
    backup_auto_prune: $("bk_auto").checked ? "1" : "0"
  };
  try {
    await req("/api/settings", { method:"PUT", body });
    toast("保留策略已保存");
    BK_POLICY_LOADED = false;   // 回填成刚提交的服务器真值
    await loadBackupInventory();
  } catch (e) { toast(e.message, "err"); }
}

async function previewBackupPrune() {
  try {
    const j = await req("/api/backups/prune", { method:"POST", body:{ dry_run:true } });
    renderBackupPreview(j.planned || [], j.failed || []);
    toast(`按当前策略将清理 ${(j.planned || []).length} 份`, "info");
  } catch (e) { toast(e.message, "err"); }
}

async function runBackupPrune() {
  let pre;
  try { pre = await req("/api/backups/prune", { method:"POST", body:{ dry_run:true } }); }
  catch (e) { return toast(e.message, "err"); }
  const list = pre.planned || [];
  renderBackupPreview(list, pre.failed || []);
  if (!list.length) return toast("按当前策略没有要清理的条目", "info");
  const freed = list.reduce((sum, e) => sum + (Number(e.size) || 0), 0);
  if (!await ask("按策略清理备份",
    `将删除 ${list.length} 份旧备份，释放约 ${fmtBytes(freed)}。每个分类至少保留最新一份，删除后无法恢复。确定继续？`)) return;
  await doBackupPrune([]);
}

async function deleteOneBackup(key) {
  if (!await ask("删除备份", `确定删除这一份备份？删除后无法恢复。\n${key}`)) return;
  await doBackupPrune([key]);
}

async function doBackupPrune(keys) {
  try {
    const j = await req("/api/backups/prune", { method:"POST", body:{ confirm:true, keys } });
    toast(`已清理 ${(j.removed || []).length} 份，释放 ${fmtBytes(j.freed || 0)}`);
    await loadBackupInventory();
    if ((j.failed || []).length) viewContent("部分条目未清理", (j.failed || []).join("\n"));
  } catch (e) { toast(e.message, "err"); }
}

/* ================= 主机优化（网络参数） =================
   体检只读；两个写动作必须回传后端约定的确认字面量，并且只给超级管理员看按钮。
   这里不做任何「自动优化」——用户不点，系统设置永远不会被改。
   参数表由后端定义（六个键），前端只负责填值、预览差异、把选择原样回传。 */
let HO_REPORT = null;
let HO_TUNE = null;    // 后端当前的生效值
const HO_CONFIRM = "APPLY NET";
const HO_REVERT_CONFIRM = "REVERT NET";
// 单项修复与「应用六个参数」是两件事，确认串也分开：
// 前者改时钟开关 / 资源上限 / 连接跟踪表，后者改网络栈性能。
const HO_FIX_CONFIRM = "APPLY FIX";
const HO_FIX_REVERT_CONFIRM = "REVERT FIX";

/* 05 状态段：只读快照。每 10 秒刷一次（页面可见时才刷），
   离开页面就停——后台一直读 /proc 是白烧 CPU。 */
let HO_LIVE = null, HO_TIMER = null;

async function loadHostStats() {
  try { HO_LIVE = await req("/api/host/stats"); }
  catch (e) { HO_LIVE = { available: false, reason: e.message }; }
  renderHostStats();
  if (!HO_TIMER) {
    HO_TIMER = setInterval(() => {
      if (document.body.dataset.view === "hostopt" && !document.hidden) loadHostStats();
    }, 10000);
  }
}

function fmtDur(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60);
  if (d) return h ? `${d}d ${h}h` : `${d}d`;
  if (h) return m ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

function renderHostStats() {
  const L = HO_LIVE || {}, S = L.system || {};
  const gb = n => (n || 0) / 1073741824;
  const dash = v => (v === undefined || v === null || v === "" ? "—" : v);
  const setKpi = (id, val, bid, pct, cls) => {
    const v = $(id); if (v) v.innerHTML = val;
    const bar = $(bid);
    if (bar) {
      const p = Math.max(0, Math.min(100, +pct || 0));
      bar.style.width = p ? p + "%" : "0";
      bar.className = cls || "";
    }
  };
  const ok = L.available !== false;

  setKpi("ho_cpu", ok ? `${(L.cpu_percent || 0).toFixed(0)}<small>%</small>` : "—", "ho_cpu_bar", L.cpu_percent);
  const memUsed = gb((S.mem_total || 0) - (S.mem_avail || 0));
  const memPct = S.mem_total ? memUsed / gb(S.mem_total) * 100 : 0;
  setKpi("ho_mem", S.mem_total ? `${memUsed.toFixed(1)}<small> / ${Math.round(gb(S.mem_total))} GB</small>` : "—", "ho_mem_bar", memPct);
  const diskUsed = gb((S.disk_total || 0) - (S.disk_free || 0));
  const diskPct = S.disk_total ? diskUsed / gb(S.disk_total) * 100 : 0;
  // 磁盘条固定用 warn 色（稿 `.track i.w`）：磁盘满不是「趋势」，是已经要动手的事，
  // 与 CPU/内存/负载同色会被当成同一个量级。
  setKpi("ho_disk", S.disk_total ? `${diskPct.toFixed(0)}<small>%</small>` : "—", "ho_disk_bar", diskPct, "w");
  const load1 = (S.load || [])[0];
  setKpi("ho_load", load1 === undefined ? "—" : load1.toFixed(2), "ho_load_bar",
    S.cpu_count ? load1 / S.cpu_count * 100 : 0);

  if ($("ho_distro")) $("ho_distro").textContent = dash(L.distro);
  if ($("ho_kernel")) $("ho_kernel").textContent = dash(L.kernel);
  if ($("ho_uptime")) $("ho_uptime").textContent = L.uptime_sec ? fmtDur(L.uptime_sec) : "—";
  if ($("ho_clock")) {
    const c = L.clock;
    $("ho_clock").innerHTML = c === "synced" ? '<span class="chip ok">正常</span>'
      : c === "unsynced" ? '<span class="chip warn">未同步</span>'
      : '<span class="chip">未检测</span>';
  }
  if ($("ho_ipv4")) $("ho_ipv4").textContent = dash(L.ipv4);
  if ($("ho_ipv6")) $("ho_ipv6").innerHTML = L.ipv6_ok === undefined
    ? "—" : (L.ipv6_ok ? '<span class="chip ok">已启用</span>' : '<span class="chip">未启用</span>');
  if ($("ho_rate")) {
    // 速率不在 /api/host/stats 里：那份快照只管机器，速率由内核统计给。
    // 单独拉一次实时接口，失败就留「—」，不拖累整页。
    req("/api/traffic/live").then(j => {
      const up = j && j.up_bps, dn = j && j.down_bps;
      if ($("ho_rate")) $("ho_rate").textContent = (up || dn)
        ? `↑ ${fmtBytes(up || 0)}/s  ↓ ${fmtBytes(dn || 0)}/s` : "—";
    }).catch(() => { if ($("ho_rate")) $("ho_rate").textContent = "—"; });
  }

  const procs = L.procs || [];
  const tb = $("ho_procs");
  if (tb) {
    tb.innerHTML = procs.map(p => `<tr>
      <td class="num">${escHtml(p.name)}</td>
      <td class="ta-r num">${p.cpu_pct.toFixed(1)}%</td>
      <td class="ta-r num">${fmtBytes(p.rss)}</td>
      <td class="ta-r num">${fmtDur(p.uptime_sec)}</td></tr>`).join("")
      || `<tr class="empty-row"><td colspan="4" class="empty">${ok
        ? "没有可显示的进程（内核线程不占内存，已跳过）。"
        : escHtml(L.reason || "这台机器的指标读不到。")}</td></tr>`;
    /* 一行进程都没有时表头只是在指空白；有数据才需要「名称/CPU/内存/运行时长」这行字。 */
    const tbl = tb.closest("table");
    if (tbl) tbl.classList.toggle("is-empty", procs.length === 0);
    /* 刚写进去的行：窄屏卡片化要靠 data-th 出字段名（与管理员表同一套）。 */
    labelize();
  }
  /* 平台不支持时，同一句原因已经在进程表空态里说过一次；
     页尾再说一遍等于同一屏出现两行等义文字。 */
  const foot = $("ho_foot");
  if (foot) {
    foot.hidden = !ok;
    if (ok) foot.textContent = `每 10 秒采样 · 来源 /proc · ${S.cpu_count || "—"} 核 · 进程按内存排序取前 12`;
  }
}

async function loadHostOpt() {
  try {
    HO_REPORT = await req("/api/host-opt");
    renderHostOpt(HO_REPORT);
  } catch (e) {
    const el = $("ho_meta");
    if (el) el.textContent = "检测失败：" + e.message;
    const ctx = $("ho_meta_ctx");
    if (ctx) ctx.textContent = "";
  }
}

/* 系统概览：负载 / 内存 / 磁盘 / IPv6 / MTU，纯展示，不参与任何写操作。 */
function renderHoSys(s) {
  const host = $("ho_sys");
  if (!host) return;
  if (!s) { host.innerHTML = '<p class="muted">当前平台不支持系统概览</p>'; return; }
  const pctText = (used, total) => total ? Math.round(used / total * 100) + "%" : "—";
  const rows = [
    ["负载", (s.load || []).length ? s.load.map(x => x.toFixed(2)).join(" / ") : "—"],
    ["CPU", s.cpu_count ? s.cpu_count + " 核" : "—"],
    ["内存", s.mem_total ? `${fmtBytes(s.mem_total - s.mem_avail)} / ${fmtBytes(s.mem_total)}（${pctText(s.mem_total - s.mem_avail, s.mem_total)}）` : "—"],
    ["数据盘", s.disk_total ? `${fmtBytes(s.disk_total - s.disk_free)} / ${fmtBytes(s.disk_total)}（${pctText(s.disk_total - s.disk_free, s.disk_total)}）` : "—"],
    ["IPv6", s.ipv6 ? "已启用" : "已禁用"],
    ["默认网卡 MTU", s.mtu ? `${s.mtu}${s.mtu_if ? "（" + s.mtu_if + "）" : ""}` : "—"],
  ];
  host.innerHTML = rows.map(([k, v]) =>
    `<div style="display:flex;flex-wrap:wrap;gap:2px 12px;padding:7px 0;border-bottom:1px solid var(--line)">
       <span class="muted" style="flex:0 0 96px">${escHtml(k)}</span>
       <span class="mono" style="flex:1 1 140px;min-width:0;word-break:break-word">${escHtml(v)}</span>
     </div>`).join("");
  const warn = $("ho_sys_warn");
  if (warn) warn.textContent = (s.warnings || []).join("；");
}

/* 表单只负责「显示当前值」，第一次渲染后用户改过的内容不会被覆盖。 */
function fillHoForm(j) {
  HO_TUNE = j.tune || {};
  const opt = j.options || {};
  const fillSel = (id, list, cur) => {
    const el = $(id);
    if (!el) return;
    // 当前值可能不在推荐列表里（例如系统本来是 pfifo_fast）：必须补进去，
    // 否则 select 会显示成空白，用户以为参数丢了。
    const vals = [...new Set([cur, ...(list || [])].filter(Boolean))];
    el.innerHTML = vals.map(v => `<option value="${escHtml(v)}">${escHtml(v)}</option>`).join("");
    if (cur) el.value = cur;
  };
  fillSel("ho_cc", opt.cc, HO_TUNE.cc);
  fillSel("ho_qdisc", opt.qdisc, HO_TUNE.qdisc);
  // 缓冲用 MiB 输入，允许两位小数（默认值 212992 B = 0.2 MiB）。
  const mib = b => parseFloat(((b || 0) / 1048576).toFixed(6));
  $("ho_rmem").value = mib(HO_TUNE.rmem_max);
  $("ho_wmem").value = mib(HO_TUNE.wmem_max);
  $("ho_somaxconn").value = HO_TUNE.somaxconn || 4096;
  $("ho_pstart").value = HO_TUNE.port_start || 10240;
  $("ho_pend").value = HO_TUNE.port_end || 60999;
}

function hoDesired() {
  const num = id => parseInt($(id).value, 10) || 0;
  const cur = HO_TUNE || {};
  // MiB → 字节。输入框是十进制近似值，差 1～2 字节时按原值算：
  // 否则「没动过的字段」也会被标成变更，差异预览就失去了意义。
  const bytesOf = (id, curB) => {
    const v = parseFloat($(id).value);
    if (!isFinite(v)) return curB || 0;
    const b = Math.round(v * 1048576);
    return Math.abs(b - (curB || 0)) <= 2 ? (curB || 0) : b;
  };
  return {
    cc: $("ho_cc").value,
    qdisc: $("ho_qdisc").value,
    rmem_max: bytesOf("ho_rmem", cur.rmem_max),
    wmem_max: bytesOf("ho_wmem", cur.wmem_max),
    somaxconn: num("ho_somaxconn"),
    port_start: num("ho_pstart"),
    port_end: num("ho_pend"),
  };
}

/* 「现值 → 目标值」预览。用户改哪一格，这里立刻标红哪一行——
   应用前就知道会动什么，是这个页面最重要的防线。 */
function hoDiffRows() {
  const cur = HO_TUNE || {}, want = hoDesired();
  // 缓冲按字节展示（fmtBytes 会自动降到 KiB），比一律换算 MiB 更不容易出现 0。
  return [
    ["拥塞控制", cur.cc, want.cc],
    ["队列规则", cur.qdisc, want.qdisc],
    ["接收缓冲", fmtBytes(cur.rmem_max), fmtBytes(want.rmem_max)],
    ["发送缓冲", fmtBytes(cur.wmem_max), fmtBytes(want.wmem_max)],
    ["全连接队列", cur.somaxconn, want.somaxconn],
    ["本地端口", `${cur.port_start || "—"}–${cur.port_end || "—"}`, `${want.port_start}–${want.port_end}`],
  ].map(([k, c, v]) => ({ k, c: String(c ?? "—"), v: String(v), ch: String(c) !== String(v) }));
}

function hoPlatformLinux() {
  return !!HO_REPORT && String(HO_REPORT.platform || "").toLowerCase() === "linux";
}

function renderHoDiff() {
  const host = $("ho_diff");
  if (!host || !HO_REPORT) return;
  // macOS / Windows 上这六个 sysctl 键根本不存在。表单仍显示当前值作参考，
  // 但必须整块只读，且不能出现「N 项将被修改」这种不会发生的承诺。
  if (!hoPlatformLinux()) {
    host.innerHTML = `<p class="muted" style="font-size:12px;line-height:1.7;margin:0">` +
      `当前平台 ${escHtml(HO_REPORT.platform || "未知")} 不支持由面板修改这些网络参数；下面表单为只读。</p>`;
    return;
  }
  const rows = hoDiffRows();
  const n = rows.filter(r => r.ch).length;
  // 没有改动时不铺六行“当前值 → 新值”：表单本身就是当前值，
  // 六行同值对照只会把右栏撑高、在左栏留下大片空白。
  if (!n) {
    host.innerHTML = `<p class="muted" style="font-size:12px;line-height:1.7;margin:0">` +
      `与当前生效值一致，应用不会改动系统；上方表单即当前值。</p>`;
    return;
  }
  host.innerHTML =
    `<div class="muted" style="font-size:12px;margin-bottom:6px">${n} 项将被修改</div>` +
    rows.map(r =>
      `<div style="display:flex;flex-wrap:wrap;gap:2px 10px;padding:6px 8px;border-radius:6px;` +
      `background:${r.ch ? "var(--acc-soft)" : "transparent"};border-bottom:1px solid var(--line)">
         <span style="flex:0 0 84px;color:var(--muted)">${escHtml(r.k)}</span>
         <span class="mono" style="flex:1 1 100px;min-width:0;word-break:break-word">${escHtml(r.c)}</span>
         <span class="muted" style="flex:0 0 14px">→</span>
         <span class="mono" style="flex:1 1 100px;min-width:0;word-break:break-word;` +
      `color:${r.ch ? "var(--acc-text)" : "var(--muted)"};font-weight:${r.ch ? "600" : "400"}">${escHtml(r.v)}</span>
       </div>`).join("");
}

/* 输入框/下拉一改就重算差异；不写库、不发请求。 */
function hoEdit() { renderHoDiff(); syncHoApplyState(); }

function renderHostOpt(j) {
  const kv = [
    ["当前拥塞控制", j.current_cc || "读取失败"],
    ["可用算法", (j.available_cc || []).join(" ") || "读取失败"],
    ["默认 qdisc", j.default_qdisc || "读取失败"],
    ["tc 实测", j.qdisc_detail || "—"]
  ];
  const ctx = [
    ["平台 / 内核", `${j.platform || "—"} ${j.kernel || ""}`],
    ["运行环境", `${j.in_container ? "容器内" : "物理机 / 虚拟机"}，${j.is_root ? "root" : "非 root"}`],
    ["面板配置", j.applied ? "已应用，可撤销" : "未应用"]
  ];
  // 不用 table / 固定 min-width：tc qdisc 这种一长串英文在 320px 屏上会把
  // 整张卡片撑出横向滚动条。flex-wrap + min-width:0 + word-break 让每项自己换行。
  const metaRows = rows => rows.map(([k, v]) =>
    `<div style="display:flex;flex-wrap:wrap;gap:2px 12px;padding:6px 0;border-bottom:1px solid var(--line)">
       <span class="muted" style="flex:0 0 128px">${escHtml(k)}</span>
       <span class="mono" style="flex:1 1 140px;min-width:0;word-break:break-word">${escHtml(v)}</span>
     </div>`).join("");
  $("ho_meta").innerHTML = metaRows(kv);
  const ctxHost = $("ho_meta_ctx");
  if (ctxHost) ctxHost.innerHTML = metaRows(ctx);
  renderHoChecks(j);
  renderHoSys(j.system);
  fillHoForm(j);
  const linux = hoPlatformLinux();
  const note = $("ho_platform_note");
  if (note) {
    note.classList.toggle("hide", linux);
    note.textContent = linux ? "" :
      `当前平台 ${j.platform || "未知"} 不支持 BBR / fq 调参：下列值仅作只读参考，` +
      `面板不会也无法写入。Linux 主机上同一张卡会自动变为可编辑。`;
  }
  const form = $("ho_form");
  if (form) {
    form.classList.toggle("is-readonly", !linux);
    form.querySelectorAll("input,select").forEach(el => { el.disabled = !linux; });
  }
  renderHoDiff();
  renderHoFixes(j);
  $("ho_reason").textContent = (j.apply_enabled
    ? "此主机可以由面板应用；应用前会备份每个键的原值，写完回读复检，不符自动整体回滚。"
    : (j.reason || "当前主机不支持由面板应用，请按下面的命令手动处理。")) +
    (!isOwner() && j.apply_enabled ? "（应用与撤销仅超级管理员可操作）" : "");
  $("ho_cmds").textContent = (j.suggested || []).join("\n");
  const canAct = isOwner();
  $("ho_apply").classList.toggle("hide", !canAct || !j.apply_enabled);
  $("ho_revert").classList.toggle("hide", !canAct || !j.applied);
  syncHoApplyState();
}

/* 有差异才让点：无变更时把按钮禁用，比点下去再弹「无需应用」更直接。
   按钮常驻而不是应用完就消失——调完一个参数还能再应用一次。 */
function syncHoApplyState() {
  const btn = $("ho_apply");
  if (!btn || btn.classList.contains("hide") || !hoPlatformLinux()) return;
  const n = hoDiffRows().filter(r => r.ch).length;
  btn.disabled = n === 0;
  btn.textContent = n ? `应用 ${n} 项变更` : "应用网络参数";
}

/* ---- 体检项的单项修复 ----
   后端只给「确实失败、且面板能安全代劳」的项填 fix 标识；前端据此挂按钮，
   没有标识的项保持纯展示。ready=false 时不藏按钮而是禁用 + 写明原因：
   藏起来用户只会以为是页面漏了，禁用+原因才告诉他下一步该动哪里。 */
function hoFixOf(j, key) {
  return ((j && j.fixes) || []).find(a => a.key === key) || null;
}

function renderHoChecks(j) {
  const canAct = isOwner();
  $("ho_checks").innerHTML = (j.checks || []).map(c => {
    const mark = c.ok ? "✓" : (c.warn ? "!" : "✕");
    const color = c.ok ? "var(--ok, var(--acc))" : (c.warn ? "var(--warn)" : "var(--err, #d44)");
    const a = c.fix ? hoFixOf(j, c.fix) : null;
    let btn = "", reason = "";
    if (a && canAct) {
      btn = a.ready
        ? `<button class="btn sm" style="flex:none" data-act="hostOptFix" data-args='${escJson([a.key])}'>${escHtml(a.label)}</button>`
        : `<button class="btn sm" style="flex:none" disabled data-act="hostOptFix" data-args='${escJson([a.key])}' title="${escHtml(a.blocked || "")}">${escHtml(a.label)}</button>`;
      // 原因单独占一行：塞进按钮同一格会把按钮撑成一条横带，两端还不齐。
      if (!a.ready) {
        reason = `<span class="muted" style="flex:1 1 100%;font-size:12px;line-height:1.6">${escHtml(a.blocked || "")}</span>`;
      }
    } else if (a) {
      reason = `<span class="muted" style="flex:1 1 100%;font-size:12px">修复需超级管理员</span>`;
    }
    return `<div style="display:flex;flex-wrap:wrap;gap:3px 9px;align-items:center;padding:7px 0;border-bottom:1px solid var(--line)">
      <b style="color:${color};width:16px;flex:none">${mark}</b>
      <span style="flex:1 1 150px;min-width:0">${escHtml(c.name)}</span>
      ${btn}
      <span class="muted" style="flex:1 1 100%;min-width:0;word-break:break-word">${escHtml(c.detail || "")}</span>
      ${reason}
    </div>`;
  }).join("");
}

/* 已修复记录 + 回退入口。
   修复成功后体检项会转成 OK，行内修复按钮随之消失——所以回退不能挂在体检行上，
   必须单独驻留：「改过什么、什么时候改的、怎么还原」三件事都在这一块。 */
function renderHoFixes(j) {
  const host = $("ho_fixes");
  if (!host) return;
  const applied = ((j && j.fixes) || []).filter(a => a.applied);
  if (!applied.length) { host.innerHTML = ""; return; }
  host.innerHTML =
    `<div class="muted" style="font-size:12px;margin-bottom:6px">` +
    `面板已修复 ${applied.length} 项；回退按记录恢复原值，不猜。` +
    `<button class="btn sm" style="margin-left:8px" data-act="loadHostOpt">刷新</button></div>` +
    applied.map(a => `
      <div style="display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;padding:8px 10px;
                  border:1px solid var(--line);border-radius:var(--r);margin-bottom:6px">
        <b style="flex:0 0 auto">${escHtml(a.check)}</b>
        <span class="mono muted" style="flex:1 1 160px;min-width:0;font-size:12px;word-break:break-word">${escHtml(a.changes || "")}</span>
        <span class="muted" style="flex:0 0 auto;font-size:12px">${escHtml(a.at || "")}</span>
        ${isOwner()
          ? `<button class="btn sm" data-act="hostOptRevertFix" data-args='${escJson([a.key])}'>${escHtml(a.revert_label || "回退")}</button>`
          : ""}
      </div>`).join("");
}

async function hostOptFix(key) {
  const a = hoFixOf(HO_REPORT, key);
  if (!a) { toast("找不到该项的修复动作，请先重新检测", "err"); return; }
  if (!await ask("修复：" + a.check,
    (a.note || "") + "\n\n修复前会先记录原值，写完回读复检，不符自动恢复；之后可随时回退。确定继续？")) return;
  try {
    await req("/api/host-opt/fix", { method:"POST", body:{ confirm: HO_FIX_CONFIRM, key } });
    toast("已执行修复：" + a.label);
    await loadHostOpt();
  } catch (e) { toast(e.message, "err"); }
}

async function hostOptRevertFix(key) {
  const a = hoFixOf(HO_REPORT, key);
  const what = a ? `${a.check}${a.changes ? "（" + a.changes + "）" : ""}` : key;
  if (!await ask("回退修复", `将把「${what}」恢复到修复前的状态：删除面板写入的配置、恢复原值。确定继续？`)) return;
  try {
    await req("/api/host-opt/fix/revert", { method:"POST", body:{ confirm: HO_FIX_REVERT_CONFIRM, key } });
    toast("已回退该项修复");
    await loadHostOpt();
  } catch (e) { toast(e.message, "err"); }
}

async function hostOptApply() {
  const rows = hoDiffRows().filter(r => r.ch);
  if (!rows.length) { toast("与当前生效值一致，无需应用"); return; }
  const list = rows.map(r => `${r.k} ${r.c} → ${r.v}`).join("\n");
  if (!await ask("应用网络参数",
    "将写入 /etc/sysctl.d/99-triune-bbr.conf 并立即生效，共 " + rows.length + " 项变更：\n" + list +
    "\n\n应用前会备份每个键的原值，写完回读复检，不符自动整体回滚。确定继续？")) return;
  try {
    await req("/api/host-opt/apply", { method:"POST", body:{ confirm: HO_CONFIRM, tune: hoDesired() } });
    toast("已应用网络参数");
    await loadHostOpt();
  } catch (e) { toast(e.message, "err"); }
}

async function hostOptRevert() {
  if (!await ask("撤销面板的改动",
    "将把六个参数恢复成应用前的原值，并删除面板写入的配置文件。确定继续？")) return;
  try {
    await req("/api/host-opt/revert", { method:"POST", body:{ confirm: HO_REVERT_CONFIRM } });
    toast("已撤销面板的改动");
    await loadHostOpt();
  } catch (e) { toast(e.message, "err"); }
}

/* 导出体检报告：纯前端序列化当前报告，不发请求、不写服务端。 */
function hoExport() {
  if (!HO_REPORT) { toast("还没有体检结果", "err"); return; }
  const blob = new Blob([JSON.stringify(HO_REPORT, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "hostopt-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "") + ".json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast("已导出体检报告");
}

/* ---- 实时速率 ---- */
async function loadLive() {
  try {
    const j = await req("/api/traffic/live");
    $("liveUp").textContent = fmtBytes(j.up_bps) + "/s";
    $("liveDown").textContent = fmtBytes(j.down_bps) + "/s";
    const pl = $("pillLive");
    if (pl) pl.textContent = "↓ " + fmtBytes(j.down_bps) + "/s";
    const pt = { up: j.up_bps || 0, down: j.down_bps || 0 };
    if (DEMO && OV.hist.length) OV.hist[OV.hist.length - 1] = pt;  // 演示：替换末点，避免尖峰
    else { OV.hist.push(pt); if (OV.hist.length > 40) OV.hist.shift(); }
    if ($("v-overview") && $("v-overview").classList.contains("active")) drawLiveChart($("ov_live"), OV.hist);
    if (j.updated_at) $("live_at").textContent = "更新于 " + String(j.updated_at).replace("T", " ").slice(11, 19);
  } catch(e){}
}
setInterval(() => { if (TOKEN) loadLive(); }, 10000);

async function loadVersion() {
  try {
    const j = await req("/api/version");
    // 后端版本串可能自带 "v" 前缀（如 v0.8.0），此处只补不重复，避免出现 "vv0.8.0"
    const ver = /^v/i.test(j.version) ? j.version : "v" + j.version;
    $("curver").textContent = j.version;
    $("verinfo").textContent = ver;
    const lv = $("logoVer"); if (lv) lv.textContent = ver.replace(/-demo$/i, "");
    renderVerMismatch(j);
    // 自更新后刷新回来，核对一次「期望版本」：对不上就是重启没成功
    let exp = null;
    try { exp = sessionStorage.getItem("expectVer"); } catch(_) {}
    if (exp) {
      try { sessionStorage.removeItem("expectVer"); } catch(_) {}
      if (normVer(j.version) !== exp) {
        toast("面板重启后仍是 " + j.version + "，这次更新没生效——看「面板自更新」里的说明", "err");
      } else {
        toast("已更新到 " + j.version);
      }
    }
  } catch(e){}
}
/* 「磁盘版本 ≠ 运行版本」的提示。
   面板显示的版本号来自**进程**，所以二进制换了但没重启成功时，界面看着一切正常，
   只有版本号不动 —— 这正是「更新完了还是旧版本」的全部观感。
   两种证据都算：进程自报的重启失败说明，或磁盘二进制版本与运行版本不一致。

   现在的重点不是「告诉用户去重启」，而是「面板自己会切过去」：
   后端有一个守望者盯着二进制，几秒内就 exec 过去。所以这里一边说清楚，
   一边轮询 /api/version —— 版本一变就刷新页面，用户什么都不用做。 */
let __vmTimer = null, __vmTicks = 0;
function stopVerPoll() { if (__vmTimer) { clearInterval(__vmTimer); __vmTimer = null; } }
function startVerPoll(runVer) {
  if (__vmTimer) return;
  __vmTicks = 0;
  __vmTimer = setInterval(async () => {
    // 30 秒还没切过去就收手，别一直打接口
    if (++__vmTicks > 15) {
      stopVerPoll();
      const el = $("vm_auto");
      if (el) el.textContent = "自动切换没有在 30 秒内完成，请看下面的手动办法。";
      const m = $("vm_manual"); if (m) m.classList.remove("hide");
      return;
    }
    try {
      // 用免认证的 /api/public/info 探版本，而不是 /api/version：
      // 换进程意味着内存里的会话表被清空（重启即失效是既定设计），
      // 用带鉴权的接口探，切成功那一刻恰好会 401，反而看不见新版本。
      const p = await req("/api/public/info");
      if (normVer(p.version) !== normVer(runVer)) { location.reload(); return; }
      const j = await req("/api/version");
      renderVerMismatch(j);
    } catch(_) {}
  }, 2000);
}
function renderVerMismatch(j) {
  const box = $("ver_mismatch");
  if (!box) return;
  const disk = (j.binary_version || "").trim();
  const same = disk && normVer(disk) === normVer(j.version);
  const failed = (j.restart_failed || "").trim();
  if (same && !failed) { box.classList.add("hide"); stopVerPoll(); return; }
  // 空串只表示「这一步没读到」，不是「没配置」：所以不写「（读不到）」三个字，
  // 而是把后端给的原因接进句子里——路径没拿到、跑不起来、回了空行，三种处置完全不同。
  const note = (j.binary_version_note || "").trim();
  const from = (j.binary_version_from || "").trim();
  const lead = $("vm_lead"), mid = $("vm_mid");
  if (disk) {
    if (lead) lead.textContent = "磁盘上的二进制已经是";
    if (mid) mid.textContent = "，但进程仍在运行";
    $("vm_disk").textContent = shortVer(disk);
  } else {
    if (lead) lead.textContent = "读不到磁盘上那个二进制的版本（" + (note || "接口没给出原因") + "），进程仍在运行";
    if (mid) mid.textContent = "";
    $("vm_disk").textContent = "";
  }
  $("vm_run").textContent = j.version;
  $("vm_msg").textContent = failed
    || (disk ? (from === "缓存" ? "本次读数是 10 秒缓存里的；刚换过文件就再等几秒刷新。" : "")
             : "面板本身在跑，是读这个文件的版本这一步没成——不是没配置。");
  const au = $("vm_auto"), mn = $("vm_manual");
  // 版本已经对上了、只是留着一条旧的失败记录：不用做任何事
  if (same) {
    if (au) au.textContent = "现在运行的已经是这个版本，这条只是上一次失败的记录，可以忽略。";
    if (mn) mn.classList.add("hide");
    box.classList.remove("hide");
    stopVerPoll();
    return;
  }
  // auto_switch 缺省视为开启（后端默认开，只有显式 "0" 才是关）
  const auto = j.auto_switch !== "0";
  if (au) au.textContent = auto
    ? (failed ? "面板会在几秒内再试一次；一直不行就看下面的手动办法。"
              : "面板正在自动切换到新版本，几秒内完成，页面会自动刷新（换进程会重置登录态，需要重新登录一次）。")
    : "「自动切换」当前是关的，所以要你手动重启一次；勾上下面这一项，以后换了二进制面板会自己切过去。";
  if (mn) mn.classList.toggle("hide", auto && !failed);
  box.classList.remove("hide");
  if (auto) startVerPoll(j.version); else stopVerPoll();
}
// 二进制自报的是整行（"triune-panel v1.0.8 (linux/amd64)"），标题里只留版本与平台
function shortVer(s) {
  return String(s || "").replace(/^\s*triune-panel\s+/i, "").trim();
}
// 比较版本号时忽略二进制自报串里的多余描述（"triune-panel v1.0.9 (linux/amd64)"）
function normVer(s) {
  const m = String(s || "").match(/v?\d+\.\d+\.\d+[-\w.]*/i);
  return m ? m[0].toLowerCase() : String(s || "").trim().toLowerCase();
}
/* 内核状态：读成功 → 正常；读失败 → 顶栏与概览同时标「未知」。
   以前只有上电与切页各读一次，8 秒窗口里 0 次请求；进程在后台重启了，
   顶栏那个 x/3 会一直停在旧值上，看起来像「内核还活着」。 */
let STATUS_ERROR = "";
let STATUS_KNOWN = true;
async function loadStatus(opts) {
  const quiet = !!(opts && opts.quiet);
  try {
    const j = await req("/api/status");
    OV.cores = j.cores || [];
    STATUS_ERROR = ""; STATUS_KNOWN = true;
    paintCorePill();
    if ($("v-overview") && $("v-overview").classList.contains("active")) {
      renderKpis(); renderRings(); renderOvKv();
    }
  } catch (e) {
    STATUS_KNOWN = false;
    STATUS_ERROR = (e && e.message) || "接口无响应";
    paintCorePill();
    // 顶栏与概览必须同源：只改顶栏会让下面的环和 KPI 继续冒充「运行中」。
    if ($("v-overview") && $("v-overview").classList.contains("active")) {
      renderKpis(); renderRings(); renderOvKv();
    }
    if (!quiet) console.warn("loadStatus", e);
  }
}
function paintCorePill() {
  const pc = $("pillCore");
  if (!pc) return;
  const cores = OV.cores || [];
  if (!STATUS_KNOWN) {
    pc.innerHTML = `<i class="pulse off"></i> 内核 <b title="读不到状态">未知</b>`;
    pc.title = "读不到内核状态：" + STATUS_ERROR + "。概览里的内核数也只保留上一次的值，不代表现状。";
    pc.classList.add("stale");
    return;
  }
  pc.classList.remove("stale");
  const total = cores.length;
  const running = cores.filter(c => c.running).length;
  const pulse = total === 0 ? "off" : running === total ? "" : "warn";
  pc.innerHTML = `<i class="pulse${pulse ? " " + pulse : ""}"></i> 内核 <b>${running}/${total}</b>`;
  pc.title = total === 0
    ? "还没有内核记录；装好内核后这里会显示运行数"
    : running === total
      ? `全部 ${total} 个内核都在运行`
      : `只有 ${running} 个内核在运行，共 ${total} 个；琥珀点表示未全部运行`;
}
/* 15 秒轮询一次；页面在后台时跳过，切回来立刻补一次。
   轮询只碰 /api/status（一次读三个进程的 pid 与 bin_found），开销可以忽略。 */
setInterval(() => {
  const app = $("app");
  if (!app || app.classList.contains("hide") || document.hidden) return;
  loadStatus({quiet:true});
}, 15000);
document.addEventListener("visibilitychange", () => {
  const app = $("app");
  if (!document.hidden && app && !app.classList.contains("hide")) loadStatus({quiet:true});
});
/* 内核是否已装（bin_found）。界面所有「未安装」提示都走这里，口径只有一个：
   设置里有路径且文件真的在。OV.cores 来自 /api/status。 */
function coreStatus(name) {
  return (OV.cores || []).find(c => c.core === name) || null;
}
function coreInstalled(name) {
  const s = coreStatus(name);
  return !!(s && s.bin_found);
}
function installedCores() {
  return (OV.cores || []).filter(c => c.bin_found).map(c => c.core);
}
async function ensureCoreStatus() {
  if (!(OV.cores || []).length) await loadStatus();
}
let CLIENT_N = 0, CL_INBS = [], CL_MASKED = false;
/* 从入站行点用户数跳过来时带的筛选：只看绑定到这条入站的用户。
   null = 不筛。跳转与清除都在同一页里完成，不写 localStorage——
   下次自己打开用户列表时应该看到全部人。 */
let CL_INB = null;
/* 用户段的本地筛选：跨刷新保留（运维按某个人对账，刷新一次就重打一遍太蠢）。
   匹配用小写副本，输入框回填用原词；清空即删键，不留空串。 */
const CL_Q_KEY = "triune_clq";
let CL_Q = "";
try { CL_Q = (localStorage.getItem(CL_Q_KEY) || "").trim().toLowerCase(); } catch(e) {}
/* 与入站段同一条：动过框之后，清空不把框抽走（否则焦点连同光标一起丢）。 */
let CL_TOUCHED = !!CL_Q;
let CL_ALL = [];
/* 入站表的「用户数」和用户表都要 /api/clients。并发 callers 共享同一跳，
   避免首屏多打一次请求把环卡拖慢半拍；下一个 tick 自动失效，不会拿旧数据。 */
let _clJob = null;
function clientsJob() {
  if (_clJob) return _clJob;
  _clJob = req("/api/clients").catch(() => [])
    .finally(() => { setTimeout(() => { _clJob = null; }, 0); });
  return _clJob;
}
async function loadClients() {
  try {
    const j0 = await clientsJob();
    CLIENT_N = j0.length;
    // 订阅链接的主机名取自「节点公开地址」，渲染前必须先拿到它：
    // 否则表格先画一版当前访问地址、再画一版对外地址，用户会看到链接跳一下。
    await loadServerAddr();
    // 页签上的「用户」计数：与入站同一个口径，数量未知时写「—」而不是 0
    const cn = $("clTabN"); if (cn) cn.textContent = CLIENT_N ? String(CLIENT_N) : "—";
    // 只读账号拿到的凭据与订阅令牌是空的（服务端置空 + masked 标记）。
    // 这里不能渲染成「没配凭据」——要明确说是权限问题。
    CL_MASKED = !!(j0[0] && j0[0].masked);
    const inbs = await req("/api/inbounds").catch(() => []);
    CL_INBS = inbs;
    // 筛选指向的入站被删了就别硬筛：清掉并显示全部，免得用户对着空表找原因。
    const chip = $("clChip"), chipTxt = $("clChipTxt");
    let filtName = "";
    if (CL_INB != null) {
      const ib = inbs.find(i => i.id === CL_INB);
      if (!ib) CL_INB = null; else filtName = ib.name;
    }
    if (chip) chip.hidden = CL_INB == null;
    if (chipTxt) chipTxt.textContent = filtName ? `只看「${filtName}」的用户` : "";
    CL_ALL = j0;
    renderClients();
  } catch(e){}
}
/* 用户段自己也有筛选（名称 / 凭据 / 订阅令牌），和入站那条互不干扰：
   入站 chip 是「只看这条入站的人」，输入框是在结果里再收窄。 */
function clMatch(x, q) {
  const c = x.client || {};
  return [c.name, c.credential, c.sub_token, c.quota_gb ? c.quota_gb + " GB" : "不限",
    c.expires_at || ""].join(" ").toLowerCase().includes(q);
}
function renderClients() {
  const box = $("cltbody"); if (!box) return;
  const q = CL_Q;
  const base = CL_INB == null ? CL_ALL : CL_ALL.filter(x => (x.inbound_ids || []).includes(CL_INB));
  const j = q ? base.filter(x => clMatch(x, q)) : base;
  const qn = $("clQN");
  // 工具条常驻，不再按条数显隐（列表型的工具条是页面结构，不是提示）
  if (qn) { qn.textContent = q ? `${j.length}/${base.length}` : ""; qn.classList.toggle("on", !!q); }
  const foot = $("clFoot");
  if (foot) foot.textContent = (q || CL_INB != null)
    ? `筛选出 ${j.length} 条 · 共 ${CL_ALL.length} 条`
    : `共 ${CL_ALL.length} 条`;
  box.innerHTML = j.map(x => { const c = x.client, m = !!x.masked;
    /* 凭据是 UUID 一类的长串，列宽永远不够一次放全；截断可以，但截断后必须能
       一键拿走完整值——和订阅列同一形态（值 + 复制），不用去「更多」里找。 */
    const cred = m
      ? '<span class="muted" title="只读账号看不到凭据">—</span>'
      : `<span class="cell-copy"><span class="mono" title="${escHtml(c.credential)}">${escHtml(c.credential.slice(0,14))}…</span>
      <button class="btn sm" title="复制完整凭据（UUID / 密码）" data-act="copyCred" data-args="${escJson([c.credential])}">复制</button></span>`;
    /* 订阅列只留「链接 + 复制」这一个高频动作；完整凭据、二维码、重置、删除
       收进「更多」，桌面上操作列也从三颗按钮变回「编辑 + 更多」，手机才有位置做卡片。
       链接必须显示主机名：只写 `/sub/xxx…` 时看不出这是哪个站点的订阅，也没法直接念给别人。
       主机名只有本机能用时的提示不放在这一格里——那是整张表同一个状态，
       renderClients 末尾写一次到表上方，逐行重复只会让表格变成一排黄字。 */
    const subFull = subURL(c.sub_token);
    const sub = m
      ? '<span class="muted" title="只读账号看不到订阅令牌">—</span>'
      : `<span class="sub-token"><a href="${DEMO?"#":escHtml(subFull)}" target="_blank" rel="noopener" class="mono" title="${escHtml(subFull)}">${escHtml(subHost())}/sub/${escHtml(c.sub_token.slice(0,8))}…</a>
      <button class="btn sm" title="复制 Clash 订阅链接（mihomo / Clash 直接粘贴即可）" data-act="copySub" data-args="${escJson([c.sub_token,"clash"])}">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
      复制</button></span>`;
    const sw = m
      ? (c.enabled ? '<span class="badge b-ok">启用</span>' : '<span class="badge b-idle">停用</span>')
      : `<label class="sw"><input type="checkbox" ${c.enabled?"checked":""} data-act="toggleClient" data-args="${escJson([c.id])}" data-el="checked"><i></i></label>`;
    const more = m ? "" : `<details class="cl-more"><summary class="btn sm"><span class="mo">更多</span><span class="mc">收起</span></summary><div class="cl-more-list" data-more-panel="cl">
      <button class="btn sm" title="复制这条用户的完整凭据，便于手工导入客户端" data-act="copyCred" data-args="${escJson([c.credential])}">复制凭据</button>
      <button class="btn sm" title="通用格式：base64 的节点链接列表，v2rayN / Shadowrocket 等直接导入" data-act="copySub" data-args="${escJson([c.sub_token,""])}">复制通用订阅</button>
      <button class="btn sm" title="sing-box 格式：outbounds JSON，贴进 config.json 即用" data-act="copySub" data-args="${escJson([c.sub_token,"singbox"])}">复制 sing-box 订阅</button>
      <button class="btn sm" title="生成订阅/节点二维码，手机扫码即用" data-act="userQRSub" data-args="${escJson([c.sub_token,c.name])}">二维码</button>
      <button class="btn sm" title="重置后旧订阅链接立即失效" data-act="resetSubToken" data-args="${escJson([c.id])}">重置订阅</button>
      <button class="btn sm danger need-admin" data-act="delClient" data-args="${escJson([c.id])}">删除</button></div></details>`;
    const ops = m
      ? '<span class="muted" style="font-size:12px">只读</span>'
      : `<button class="btn sm" data-act="openClientModal" data-args="${escJson([c.id])}">编辑</button>${more}`;
    return `<tr>
    <td class="cl-name"><b>${c.name}</b></td>
    <td class="cl-cred">${cred}</td>
    <td class="cl-sub">${sub}</td>
    <td class="cl-quota">${c.quota_gb ? c.quota_gb + " GB" : "不限"}</td>
    <td class="cl-exp">${c.expires_at ? c.expires_at.slice(0,10) : '<span class="muted">永久</span>'}</td>
    <td class="cl-sw">${sw}</td>
    <td class="cl-acts ta-r">${ops}</td></tr>`;
  }).join("") || (q
    ? `<tr class="cl-empty-tr"><td colspan="7" class="empty">没有匹配「${escHtml(q)}」的用户，换个词或清空筛选</td></tr>`
    : (CL_INB != null
      ? `<tr class="cl-empty-tr"><td colspan="7" class="empty">这条入站还没有绑定用户；编辑用户时勾上它即可</td></tr>`
      : `<tr class="cl-empty-tr"><td colspan="7" class="empty">暂无用户，点击右上角「+ 新增用户」创建</td></tr>`));
  /* 订阅地址的主机名取自「节点公开地址」：没填时每条链接都只有本机能用。
     这是整张表同一个状态，说一次就够；有出口（跳去填），不做解释。 */
  const hint = $("clSubHint");
  if (hint) {
    const on = !CL_MASKED && CL_ALL.length > 0 && subHostIsLocal();
    hint.hidden = !on;
    hint.innerHTML = on
      ? '订阅地址只有本机能用 · <button type="button" class="sub-hint-a" data-act="gotoPublicHost">填面板对外地址</button>'
      : "";
  }
}
let INB_ROWS = [];      // 最近一次拉到的入站
/* 筛选词跨刷新保留（与用户段同一条口径）：第二次进来还是同一批入站，
   省得重新敲；键里的词清空即删，不留在本地。 */
const IB_Q_KEY = "triune_ibq";
let INB_Q = (() => { try { return (localStorage.getItem(IB_Q_KEY) || "").trim().toLowerCase(); } catch (e) { return ""; } })();
/* 这次进来动过筛选框没有。条数不足 6 条时，框本来不该出现；但用户一旦用过它，
   清空后当场把框抽走等于抢焦点，保留到刷新为止。 */
let IB_TOUCHED = !!INB_Q;
/* 两个筛选下拉：协议与状态。都只在前端筛，同一份 INB_ROWS。 */
let IB_PROTO = "";
let IB_STATE = "";
/* 排序也用「记住上次」：运维常按端口对账，每次进来重选一遍很烦。 */
/* 排序记忆存成「键:方向」：表头点两下是换个方向，下次进来还得记得方向，
   只存键会让「刚才是倒着看的」这件事每次刷新都丢。 */
let INB_SORT = (() => { try { return (localStorage.getItem("triune_ibsort") || "id:asc").split(":")[0] || "id"; } catch (e) { return "id"; } })();
let INB_DIR = (() => { try { return (localStorage.getItem("triune_ibsort") || "id:asc").split(":")[1] === "desc" ? "desc" : "asc"; } catch (e) { return "asc"; } })();
/* 批量模式与勾选：只在内存里，刷新即退出（批量操作不该「回来还在等着」）。 */
const IB_PICK = new Set();
let IB_VIS = [];         // 当前筛选+排序下看得见的 id（全选只作用于看得见的）
async function loadInbounds() {
  syncIbProto();
  try {
    const j = await req("/api/inbounds");
    await ensureCoreStatus();
    /* 「这条入站有几个用户」原来表里看不到，得进用户页一个个数。clients 里已经带
       inbound_ids，直接在本地数，不新增后端接口；loadClients 先跑过就共用同一跳。 */
    let cls = [];
    try { cls = await clientsJob(); } catch(e) { cls = []; }
    /* 「下行」这一列：后端只按用户记累计流量，没有按入站分桶。
       入站与用户是多对多，这里把「绑定到这条入站的用户」的累计下行加起来——
       口径写在表头 title 里，不假装是近 24 小时。 */
    let tr = [];
    try { tr = await req("/api/traffic"); } catch (e) { tr = []; }
    const downOf = new Map((tr || []).map(t => [t.id, t.down || 0]));
    INB_ROWS = j.map(i => {
      const mine = (cls || []).filter(c => (c.inbound_ids || []).includes(i.id));
      return { ...i, users: mine.length,
        down: mine.reduce((a, c) => a + (downOf.get(c.client.id) || 0), 0) };
    });
    INB_N = INB_ROWS.length;
    const stInb = $("st_inb"); if (stInb) stInb.textContent = INB_ROWS.length;
    renderInbounds();
    loadDrift().then(checkRunState);
  } catch(e){}
}

/* 筛选只在前端做：入站一般在几十条量级，没必要为它加接口。
   搜匹配名称 / 端口 / 协议 / 内核 / 传输 / TLS / 连接地址——用户脑子里
   记的可能是其中任何一个。 */
function ibMatch(i, q) {
  if (!q) return true;
  const hay = [i.name, i.port, i.protocol, i.core, i.transport, i.tls, i.node_host,
               i.tls === "self" ? "自签" : ""].join(" ").toLowerCase();
  return q.split(/\s+/).filter(Boolean).every(w => hay.includes(w));
}

/* 复制一条入站：同协议换个端口就是另一条线，手抄一遍 TLS/传输/REALITY 私钥
   很容易漏字段。端口从原端口往上找第一个「同内核没人占」的，名字加 -copy。 */
async function cloneInbound(id) {
  try {
    const all = await req("/api/inbounds");
    const src = all.find(x => x.id === id);
    if (!src) return toast("这条入站已经不在了，刷新看看", "err");
    const used = new Set(all.filter(x => x.core === src.core).map(x => x.port));
    let port = src.port + 1;
    while (port < 65536 && used.has(port)) port++;
    if (port >= 65536) return toast("没有空闲端口可用了，先腾一个出来", "err");
    /* 复制「复制出来的那条」时不要变成 xxx-copy-copy：先剥掉已有后缀再加。 */
    const base = src.name.replace(/(?:-copy\d*)+$/, "");
    const names = new Set(all.map(x => x.name));
    let name = base + "-copy", n = 2;
    while (names.has(name)) name = base + "-copy" + n++;
    const body = { name, core: src.core, protocol: src.protocol, listen: src.listen || "",
      port, transport: src.transport, tls: src.tls, settings: src.settings || "{}",
      node_host: src.node_host || "", tag: "", enabled: false };
    await req("/api/inbounds", { method: "POST", body });
    toast(`已复制为 ${name}（:${port}，未启用）`, "ok");
    loadInbounds();
  } catch (e) { toast(e.message, "err"); }
}

function ibSortRows(rows) {
  const r = rows.slice();
  const byName = (a, b) => a.name.localeCompare(b.name, "zh");
  if (INB_SORT === "name") r.sort(byName);
  else if (INB_SORT === "proto") r.sort((a, b) => a.protocol.localeCompare(b.protocol) || byName(a, b));
  else if (INB_SORT === "port") r.sort((a, b) => a.port - b.port || byName(a, b));
  else if (INB_SORT === "users") r.sort((a, b) => b.users - a.users || byName(a, b));
  if (INB_DIR === "desc") r.reverse();
  return r;
}

/* 状态口径只在这里算一次：草稿 > 未启用 > 已启用。
   「内核未装」不是状态，是运行态的事实，单独一枚徽章跟在后面。 */
function ibStateOf(i) { return i.draft ? "draft" : (i.enabled ? "on" : "off"); }

function ibSortBy(key) {
  if (INB_SORT === key) INB_DIR = INB_DIR === "asc" ? "desc" : "asc";
  else { INB_SORT = key; INB_DIR = "asc"; }
  try { localStorage.setItem("triune_ibsort", INB_SORT + ":" + INB_DIR); } catch (e) {}
  renderInbounds();
}

/* 协议下拉的选项跟着数据长：写死一份协议清单，新协议进来就筛不到。 */
function syncIbProto() {
  const sel = $("ibProto");
  if (!sel) return;
  const have = [...new Set(INB_ROWS.map(i => i.protocol).filter(Boolean))].sort();
  const want = '<option value="">全部协议</option>' +
    have.map(p => `<option value="${escHtml(p)}">${escHtml(p.toUpperCase())}</option>`).join("");
  if (sel.dataset.built !== have.join(",")) { sel.innerHTML = want; sel.dataset.built = have.join(","); }
  sel.value = have.includes(IB_PROTO) ? IB_PROTO : "";
  if (!have.includes(IB_PROTO)) IB_PROTO = "";
}

function renderInbounds() {
  const box = $("ibtbody"); if (!box) return;
  const q = INB_Q;
  const rows = ibSortRows(INB_ROWS.filter(i =>
    ibMatch(i, q) && (!IB_PROTO || i.protocol === IB_PROTO) && (!IB_STATE || ibStateOf(i) === IB_STATE)));
  IB_VIS = rows.map(r => r.id);
  const qn = $("ibQN");
  const filtered = !!(q || IB_PROTO || IB_STATE);
  if (qn) { qn.textContent = filtered ? `${rows.length}/${INB_ROWS.length}` : ""; qn.classList.toggle("on", filtered); }
  // 页签计数与页脚：数量未知时写「—」，不写 0（稿 366「共 — 条」）
  const tn = $("ibTabN"); if (tn) tn.textContent = INB_ROWS.length ? String(INB_ROWS.length) : "—";
  const foot = $("ibFoot");
  if (foot) foot.textContent = filtered
    ? `筛选出 ${rows.length} 条 · 共 ${INB_ROWS.length} 条`
    : `共 ${INB_ROWS.length} 条 · 每页 50 条`;
  // 表头排序态
  const conf = { name: "name", proto: "proto", port: "port", users: "users" };
  document.querySelectorAll("#v-inbounds .th-sort").forEach(b => {
    const k = (b.dataset.args || "").replace(/[^a-z]/g, "");
    const on = k === INB_SORT || (INB_SORT === "protocol" && k === "proto");
    b.classList.toggle("on", on);
    b.classList.toggle("asc", on && INB_DIR === "asc");
  });
  const tlsLabel = t => ({ none: "", tls: "TLS", self: "自签", reality: "Reality" }[t] ?? t);
  // 「地址」列画的是客户端连接地址（节点公开地址），不是监听地址——监听地址已经在「协议 · :端口」
  // 那一列里。一条都没配节点地址时整列都是「—」，那就把这一列收掉，不留一列空账。
  const hasAddr = rows.some(i => i.node_host);
  const tbl = box.closest("table"); if (tbl) tbl.classList.toggle("no-addr", !hasAddr);
  box.innerHTML = rows.map(i => {
    const coreOk = coreInstalled(i.core);
    /* 状态列给的是**能改的开关**，不是说明文字：写成徽标时「怎么启用」这个问题
       在页面上没有答案，只能猜到「编辑」里去找。开关照用户列同一套 .sw 画法，
       点一下就走 /api/inbounds/{id} 的 enabled 部分更新，改完仍需「应用配置」。 */
    const st = i.draft
      ? '<span class="badge b-warn">草稿</span>'
      : `<label class="sw" title="${i.enabled ? "启用中，点一下停用" : "已停用，点一下启用"}">` +
        `<input type="checkbox" ${i.enabled ? "checked" : ""} data-act="toggleInbound" data-args="${escJson([i.id])}" data-el="checked" aria-label="${escHtml(i.name)}：${i.enabled ? "启用中，点一下停用" : "已停用，点一下启用"}"><i></i></label>`;
    return `<tr>
      <td class="ib-sel"><input type="checkbox" data-act="ibPick" data-args="${escJson([i.id])}" data-el="checked"
        ${IB_PICK.has(i.id) ? "checked" : ""} aria-label="选择 ${escHtml(i.name)}"></td>
      <td class="ib-name" data-col="name"><b>${escHtml(i.name)}</b></td>
      <td class="num mid" data-col="addr">${i.node_host ? escHtml(i.node_host) : '<span class="muted" title="客户端连接地址跟随设置里的节点公开地址">—</span>'}</td>
      <td class="mid" data-col="proto" data-port="${i.port}" title="${escHtml([i.protocol.toUpperCase(), i.transport && i.transport !== "tcp" ? i.transport : "", tlsLabel(i.tls) || ""].filter(Boolean).join(" "))}">${escHtml(i.protocol.toUpperCase())}${i.transport && i.transport !== "tcp" ? ` <span class="muted">${escHtml(i.transport)}</span>` : ""}${tlsLabel(i.tls) ? ` <span class="muted">${escHtml(tlsLabel(i.tls))}</span>` : ""}</td>
      <td class="num mid" data-col="listen" title="监听 ${escHtml((i.listen && i.listen !== "::" ? i.listen : "*") + ":" + i.port)}${i.transport && i.transport !== "tcp" ? " / " + escHtml(i.transport) : ""}">:${i.port}${i.listen && i.listen !== "::" && i.listen !== "0.0.0.0" ? ` <span class="muted">${escHtml(i.listen)}</span>` : ""}</td>
      <td class="ta-r num" data-col="users">${i.users ? `<button class="ib-u-btn" data-act="gotoInboundUsers" data-args="${escJson([i.id])}"
        title="看绑定到这条入站的用户">${i.users}</button>` : '<span class="muted">—</span>'}</td>
      <td class="ta-r num" data-col="down">${i.down ? escHtml(fmtBytes(i.down)) : '<span class="muted">—</span>'}</td>
      <td data-col="st"${coreOk ? "" : ` title="运行态：${escHtml(i.core)} 还没安装，这条入站现在无法应用"`}>${st}</td>
      <td class="ta-r ib-acts" data-col="acts"><button class="btn sm" data-act="openInboundModal" data-args="${escJson([i.id])}">编辑</button>
        <details class="ib-more"><summary class="btn sm"><span class="mo">更多</span><span class="mc">收起</span></summary><div class="ib-more-list" data-more-panel="ib">
        <button class="btn sm" data-act="openCheckModal" data-args="${escJson([i.id])}" title="检测进程/端口/TLS/防火墙">自检</button>
        ${i.enabled && !i.draft ? `<button class="btn sm" data-act="openSwitchModal" data-args="${escJson([i.id])}">切换内核</button>` : ""}
        ${i.draft ? `<button class="btn sm" data-act="promoteInbound" data-args="${escJson([i.id])}">取消草稿</button>` : ""}
        <button class="btn sm" data-act="cloneInbound" data-args="${escJson([i.id])}" title="同协议换个端口再建一条，TLS/传输设置一并带过去">复制</button>
        <button class="btn sm" data-act="openExportModal" data-args="${escJson([i.id])}">导出</button>
        <button class="btn sm danger need-admin" data-act="delInbound" data-args="${escJson([i.id])}">删除</button></div></details></td></tr>`;
  }).join("") || (filtered
    ? `<tr class="ib-empty-tr"><td colspan="9" class="empty">没有符合条件的入站，换个词或把筛选清空</td></tr>`
    : `<tr class="ib-empty-tr"><td colspan="9" class="empty">还没有入站，点右上角「新建入站」建一条</td></tr>`);
  /* 一条入站都没有时表头（名称/协议/监听/用户/…）指向空白；筛选筛空时表头留着。 */
  { const t0 = box.closest("table");
    if (t0) t0.classList.toggle("is-empty", INB_ROWS.length === 0); }
  // 批量条只在勾选后浮出：没有选择时不占位，也不留一排看不懂能不能点的按钮
  const bar = $("ibBatch"), bn = $("ibBatchN");
  if (bar) bar.hidden = IB_PICK.size === 0;
  if (bn) bn.textContent = `已选 ${IB_PICK.size} 条`;
}

/* 筛选输入：委托到 document，省得在初始化顺序上再挂一个一次性监听。 */
document.addEventListener("input", e => {
  if (e.target && e.target.id === "clQ") {
    const raw = (e.target.value || "").trim();
    CL_Q = raw.toLowerCase();
    CL_TOUCHED = true;
    try { raw ? localStorage.setItem(CL_Q_KEY, raw) : localStorage.removeItem(CL_Q_KEY); } catch(e) {}
    renderClients();
    return;
  }
  if (e.target && e.target.id === "ibQ") {
    const raw = (e.target.value || "").trim();
    INB_Q = raw.toLowerCase();
    IB_TOUCHED = true;
    try { raw ? localStorage.setItem(IB_Q_KEY, raw) : localStorage.removeItem(IB_Q_KEY); } catch(e) {}
    IB_PICK.clear();
    renderInbounds();
  }
});

document.addEventListener("change", e => {
  if (e.target && e.target.id === "ibProto") {
    IB_PROTO = e.target.value || "";
    IB_PICK.clear();
    renderInbounds();
  }
  if (e.target && e.target.id === "ibState") {
    IB_STATE = e.target.value || "";
    IB_PICK.clear();
    renderInbounds();
  }
});

/* 入站行里的用户数：跳到同页「用户」段，并预置只看这条入站的用户。
   setVSect 必须在同一个任务里切完，切完再拉客户端（loadVSect 会拉一次，
   这里再拉一次是因为筛选值刚变，要按新值重渲染）。 */
function gotoInboundUsers(id) {
  const ib = INB_ROWS.find(x => x.id === id);
  CL_INB = id;
  setVSect("inbounds", "user", true);
  loadClients();
  const card = document.querySelector('#v-inbounds .card[data-vsect="user"]');
  if (card && card.scrollIntoView) card.scrollIntoView({ block: "start", behavior: "smooth" });
  if (ib && !(ib.users > 0)) toast(`「${ib.name}」还没有绑定用户`, "info");
}
function clearClFilter() {
  CL_INB = null;
  loadClients();
}

/* ---- 批量启停 ----
   勾选态只放内存：刷新后回到普通列表，避免几天后再点进来发现还挂着选择。
   后端没有批量接口，逐条 PUT；端口冲突等失败只影响那一条，其余照常生效，
   最后用一条 toast 交代「几条成功、哪条先失败」。 */
function ibPick(id, on) {
  if (on) IB_PICK.add(id); else IB_PICK.delete(id);
  const bn = $("ibBatchN");
  if (bn) bn.textContent = `已选 ${IB_PICK.size} 条`;
}
function ibBatchAll() {
  const allOn = IB_VIS.length > 0 && IB_VIS.every(id => IB_PICK.has(id));
  IB_VIS.forEach(id => allOn ? IB_PICK.delete(id) : IB_PICK.add(id));
  renderInbounds();
}
function ibBatchExit() { IB_PICK.clear(); renderInbounds(); }
function ibBatchEnable() { ibBatchSet(true); }
function ibBatchDel() {
  if (!IB_PICK.size) { toast("先勾选要删除的入站", "warn"); return; }
  const ids = [...IB_PICK];
  const rows = (INB_ROWS || []).filter(x => ids.includes(x.id));
  if (!rows.length) { toast("勾选的入站已经不在了，刷新看看", "warn"); return; }
  const users = rows.reduce((n, r) => n + ibBoundUsers(r.id).length, 0);
  const list = rows.slice(0, 3).map(r => r.name).join("、") + (rows.length > 3 ? ` 等 ${rows.length} 条` : "");
  (async () => {
    const who = users ? `这些入站上共绑着 ${users} 个用户，删除后他们会失去对应线路；用户本身不会被删。` : "这些入站上都没有绑定用户。";
    const alt = "只想临时下线的话，可以先关掉开关，不用删。";
    if (!(await ask("批量删除入站", `将删除 ${rows.length} 条入站（${list}）。\n${who}\n\n${alt}\n\n运行中的配置不受影响，下次「应用配置」才会从内核移除。确定删除？`))) return;
    let ok = 0; const bad = [];
    for (const id of ids) {
      try { await req("/api/inbounds/" + id, { method:"DELETE" }); ok++; }
      catch (e) { const r = rows.find(x => x.id === id); bad.push(`${r ? r.name : "#" + id}：${e.message}`); }
    }
    IB_PICK.clear();
    await loadInbounds(); if (users) loadClients();
    const head = `已删除 ${ok} 条` + (users ? `，${users} 个用户解除绑定` : "");
    if (bad.length) toast(`${head}；${bad.length} 条失败：${bad.slice(0, 2).join("；")}${bad.length > 2 ? " 等" : ""}`, "warn",
      { label:"去应用", run: openApply });
    else toast(`${head}，改完记得「应用配置」`, "ok", { label:"去应用", run: openApply });
  })();
}
function ibBatchDisable() { ibBatchSet(false); }
function ibBatchSet(en) {
  if (!IB_PICK.size) { toast("先勾选要" + (en ? "启用" : "停用") + "的入站", "warn"); return; }
  const ids = [...IB_PICK];
  (async () => {
    let all = [];
    try { all = await req("/api/inbounds"); } catch (e) { toast(e.message, "err"); return; }
    let ok = 0, same = 0;
    const bad = [];
    for (const id of ids) {
      const inb = all.find(x => x.id === id);
      if (!inb) { bad.push(`#${id} 已不存在`); continue; }
      if (!!inb.enabled === en) { same++; continue; }
      inb.enabled = en;
      try { await req("/api/inbounds/" + id, { method: "PUT", body: inb }); ok++; }
      catch (e) { bad.push(`${inb.name}：${e.message}`); }
    }
    IB_PICK.clear();
    await loadInbounds();
    const head = `已${en ? "启用" : "停用"} ${ok} 条` + (same ? `，${same} 条本来${en ? "就是启用" : "就是停用"}` : "");
    if (bad.length) toast(`${head}；${bad.length} 条失败：${bad.slice(0, 2).join("；")}${bad.length > 2 ? " 等" : ""}。改完记得「应用配置」`, "warn");
    else toast(`${head}，改完记得「应用配置」`, "ok");
  })();
}

/* 内核装了、入站也开着，但进程没起来——这时所有「已启用」都是假的，
   列表本身不会说。脏配置由「有改动尚未应用」负责，这里只补「已应用但没跑」。 */
async function checkRunState() {
  const box = $("ibRun"), txt = $("ibRunText");
  if (!box || !txt) return;
  const wrap = $("v-inbounds");
  if (wrap) wrap.classList.remove("ib-core-missing");
  const driftBox = $("ibDrift");
  if (driftBox && !driftBox.hidden) { box.hidden = true; return; }
  if (!INB_ROWS.length) { box.hidden = true; return; }
  await ensureCoreStatus();
  const missing = (OV.cores || []).filter(c => !c.bin_found).map(c => c.core);
  if (missing.length) {
    const used = missing.filter(core => INB_ROWS.some(i => i.core === core && i.enabled && !i.draft));
    const n = used.length
      ? INB_ROWS.filter(i => i.core && used.includes(i.core) && i.enabled && !i.draft).length
      : 0;
    if (n) {
      // 行内每一条都标「运行：内核未装」会重复同一件事；这里给一次总说明，
      // 并直接把下一步指到「更新与证书」。只列真的被启用入站用到的内核。
      txt.textContent = `${used.join("、")} 还没有安装：${n} 条已启用的入站现在无法运行。先到「${navPath("ops")}」安装内核。`;
      const btn = box.querySelector("[data-act='openApply']");
      if (btn) btn.style.display = "none";   // 未安装时「去应用」没有意义
      if (wrap) wrap.classList.add("ib-core-missing");
      box.hidden = false;
      return;
    }
  }
  const dead = [];
  for (const c of (OV.cores || [])) {
    if (!c.bin_found || c.running) continue;
    const n = INB_ROWS.filter(i => i.core === c.core && i.enabled && !i.draft).length;
    if (n) dead.push({ core: c.core, n });
  }
  if (!dead.length) { box.hidden = true; return; }
  const names = dead.map(d => d.core).join("、");
  const total = dead.reduce((a, d) => a + d.n, 0);
  txt.textContent = `${names} 已安装但没有在运行：${total} 条已启用的入站现在都连不上。应用配置会重新拉起内核。`;
  if (!isOwner()) txt.textContent = `${names} 没有在运行：${total} 条已启用的入站现在都连不上，需要管理员重新应用配置。`;
  const btn = box.querySelector("[data-act='openApply']");
  if (btn) { btn.style.display = ""; btn.hidden = !isOwner(); }
  box.hidden = false;
}

/* 「有改动尚未应用」：后端拿当前渲染结果的 hash 和上次成功应用的修订比，
   比出脏内核。这里只负责把话说清楚 + 给一条直达「应用配置」的路。 */
async function loadDrift() {
  const box = $("ibDrift"), txt = $("ibDriftText");
  if (!box || !txt) return;
  let d;
  try { d = await req("/api/drift"); } catch (e) { box.hidden = true; return; }
  const dirty = (d.cores || []).filter(c => c.dirty);
  if (!dirty.length) { box.hidden = true; return; }
  const names = dirty.map(c => c.core).join("、");
  const never = dirty.every(c => c.reason === "never_applied");
  if (!isOwner()) {
    txt.textContent = `${names} 有改动尚未应用，需要管理员在「应用配置」里应用后才生效。`;
  } else {
    txt.textContent = never
      ? `${names} 还没有应用过：开关和新建的入站都要在「应用配置」里应用后，端口才真正监听。`
      : `${names} 有改动尚未应用：内核里跑的仍是上一份配置，端口和用户数都不会变。`;
  }
  const btn = box.querySelector("[data-act='openApply']");
  if (btn) btn.hidden = !isOwner();
  box.hidden = false;
}

/* ---- 入站导出 ---- */
let exportId = null;
async function openExportModal(id) {
  exportId = id;
  const warn = $("ex_warn");
  if (warn) { warn.innerHTML = ""; warn.classList.add("hide"); }
  const notes = [];
  try {
    const all = await req("/api/inbounds");
    const i = all.find(x => x.id === id);
    $("ex_name").textContent = i ? `${i.name} (${i.core}:${i.port})` : "#" + id;
    // 导出的是「客户端该怎么连」，不是「服务端在监听」。入站停用/草稿时
    // 端口根本没有监听，而链接和 Clash 配置看起来完全正常——排查会一路跑到
    // 客户端、防火墙、REALITY 参数上去（3x-ui JSON 导入忘了开开关就是这么中招的）。
    if (i && (!i.enabled || i.draft)) {
      notes.push(
        `<b>⚠ 这条入站${i.draft ? "还是草稿" : "当前已停用"}，端口 ${i.port} 没有监听。</b><br>` +
        `下面的链接/配置参数本身没问题，但连上去一定失败（超时或被拒）。` +
        `请先在入站列表打开启用开关，点「应用配置」，确认端口在监听后再导出。`);
    }
    // 下载之前先说清「这份文件里到底有几个节点」。以前转换失败是静默跳过的，
    // 于是 vless+xhttp 这类 mihomo 表示不出来的传输会导出一个 proxies 为空的
    // 文件——客户端连加载都不肯，而界面只说「已下载」。
    try {
      const s = await req(`/api/inbounds/${id}/export?format=summary`);
      const skipHtml = (list, fmt) => (list || []).map(k =>
        `<div>· <span class="mono">${escHtml(k.name)}</span> — ${escHtml(k.reason)}</div>`).join("");
      const cs = (s.clash || {}).skipped || [], ss = (s.singbox || {}).skipped || [];
      if (!s.nodes) {
        notes.push(`<b>⚠ 这条入站下没有有效用户，导不出任何节点。</b><br>` +
          `先到「用户」里建一个用户，并在它上面勾选本入站，再回来导出。`);
      }
      if (cs.length) {
        notes.push(`<b>⚠ ${cs.length} 个节点无法转成 Clash 配置</b>（传输在 mihomo 里没有对应类型）。` +
          `下载的 Clash 文件里 PROXY 组只有 DIRECT——能加载，但等于直连：${skipHtml(cs)}`);
      }
      if (ss.length) {
        notes.push(`<b>⚠ ${ss.length} 个节点无法转成 sing-box 配置：</b>${skipHtml(ss)}`);
      }
    } catch (e) { /* 摘要拿不到不影响导出本身 */ }
  } catch(e){ $("ex_name").textContent = "#" + id; }
  if (warn && notes.length) {
    warn.classList.remove("hide");
    warn.innerHTML = notes.join(`<div style="height:8px"></div>`);
  }
  $("ex_links").value = "";
  openModal("mExport");
}
async function exportLinks() {
  if (DEMO) return [
    "vless://a1b2c3d4-1111-2222-3333-444455556666@demo.example.com:443?security=reality&sni=www.apple.com&pbk=demo-pubkey&sid=ab12&fp=chrome#demo-hk-user1",
    "vless://a1b2c3d4-7777-8888-9999-000011112222@demo.example.com:443?security=reality&sni=www.apple.com&pbk=demo-pubkey&sid=ab12&fp=chrome#demo-hk-user2"
  ].join("\n");
  const r = await fetch(`/api/inbounds/${exportId}/export?format=links`,
    { headers: { Authorization: "Bearer " + TOKEN } });
  if (!r.ok) throw new Error("导出失败(" + r.status + ")");
  return r.text();
}
async function exportInboundCopy() {
  try {
    const text = await exportLinks();
    $("ex_links").value = text;
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      toast("分享链接已复制到剪贴板");
    } else toast("已生成，请手动复制文本框内容", "info");
  } catch(e){ toast(e.message, "err"); }
}
async function exportInboundDownload(fmt) {
  try {
    const name = ($("ex_name").textContent.split(" (")[0] || "inbound").replace(/[\/\s]/g, "_");
    let blob, fname;
    if (DEMO) {
      // 演示模式也给一份**能被 mihomo 加载**的最小配置：
      // 空 proxy-group 会被拒收（`use` or `proxies` missing）
      const body = fmt === "clash"
        ? "proxies: []\nproxy-groups:\n  - name: PROXY\n    type: select\n    proxies: [DIRECT]\nrules:\n  - MATCH,PROXY\n"
        : JSON.stringify({ outbounds: [{ type: "direct", tag: "direct" }] }, null, 2);
      blob = new Blob([body], { type: fmt === "clash" ? "text/yaml" : "application/json" });
      fname = fmt === "clash" ? `${name}-clash.yaml` : fmt === "singbox" ? `${name}-singbox.json` : `${name}-inbound.json`;
    } else {
      const r = await fetch(`/api/inbounds/${exportId}/export?format=${fmt}`,
        { headers: { Authorization: "Bearer " + TOKEN } });
      if (!r.ok) throw new Error("导出失败(" + r.status + ")");
      blob = await r.blob();
      const m = (r.headers.get("Content-Disposition") || "").match(/filename=(.+)/);
      fname = m ? m[1] : `${name}-${fmt}`;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = fname;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    toast("已开始下载 " + fname);
  } catch(e){ toast(e.message, "err"); }
}

/* ---- 配置生成器 ---- */
let genCatalog = null, genPolicies = {}, genResult = null;
let genSetOrder = [];
let genCore = "mihomo", genTarget = "client", genScenario = "", genChecked = {}, genClosed = {};
/* 正在「按某份已保存配置调整」时记着它是谁：生成后的保存会变成覆盖它。
   以前这里是「按原参数原样重算」——规则重选不了，用户说「重新生成意义不大」。 */
let EDIT_CFG = null;
/* sing-box 各版本的配置结构不同，必须让用户明确选。1.11 与 1.12+ 是两套 JSON：
   1.11 的 DNS 用 address、没有 default_domain_resolver；写错一边内核直接 FATAL。
   1.12/1.13/1.14 实测配置完全一致，所以不要按「每个版本都不一样」去理解。 */
const SB_VERS = [
  { v: "1.11", note: "已停止维护（1.11.15 为最后一版），旧 DNS address 格式" },
  { v: "1.12", note: "稳定版，配置与 1.13 / 1.14 完全一致" },
  { v: "1.13", note: "写 download_detour；实测 1.13.9 接受（1.15 起不再接受该字段）" },
  { v: "1.14", note: "当前最新稳定版；写 http_client，实测 1.14.4 接受" },
  { v: "1.15", note: "预览版（alpha）；实测 1.15.0-beta.6 接受这份写法，download_detour 在那里已被拦成 FATAL" },
  { v: "1.16", note: "尚无正式版，按 1.15 的规则生成（「1.16 移除 download_detour」未实测）" }
];
let genSBVer = "1.14";
/* mihomo 的规则集格式随版本变：1.18 起才认 mrs（实测 1.17.0 报
   unsupported format type: mrs）。所以它有版本必须问，不能像以前那样
   当成「各版本语法稳定」直接写死。 */
const MH_VERS = [
  { v: "1.17", note: "不支持 mrs 规则集（实测 unsupported format type: mrs）：勾了规则集就生成不出来，要么升到 1.18+，要么把 format 换 yaml" },
  { v: "1.18", note: "mrs 规则集从这一版开始支持（实测 1.18.10 接受）" },
  { v: "1.19", note: "mrs 规则集照旧支持，字段写法与 1.18 相同；实测 1.19.33 校验 0.03s 通过，也能真起内核（3.01s 内进入运行）" }
];
let genMHVer = "1.18";
const GEN_TARGET_NOTES = {
  /* 7890 只是导出文件里的默认值。Clash Verge 默认 7897、FlClash 也有自己的设置，
     它们会覆盖 mixed-port；照着 7890 去配浏览器代理会连到没人监听的端口，
     现象是「节点在线、网页全打不开」。与 genconfig.go 的文件头提示保持一致。 */
  client: "客户端模式：混合端口 7890（HTTP/SOCKS）+ 系统代理或浏览器插件使用，不启用 TUN，最轻量。端口以客户端界面上显示的为准：Clash Verge 等会用自己的设置覆盖 7890（默认 7897）。",
  "main-router": "主路由模式：启用 TUN 接管全机流量 + DNS 劫持 :53 + 流量嗅探，局域网设备零配置；建议先在单设备上验证配置。",
  "side-router": "旁路由模式：启用 TUN + DNS 劫持 + 局域网监听；把设备的网关和 DNS 指向本机 IP 即可接管，主路由无需改动。",
  /* momo 是 OpenWrt 上的 sing-box 透明代理：profile 就是一份 config.json。
     它按固定 tag 找入站、自己铺 nftables 与策略路由，所以它和「主路由 /
     旁路由」的 auto_route:true 恰好相反。这两点不写清，用户把配置贴进
     LuCI 后只会看到一句 Profile Check failed。 */
  "openwrt-momo": "OpenWrt-momo：生成完整的 sing-box config.json 作为 profile，自带 dns-in / redirect-in / tproxy-in / tun-in 与 fake-ip DNS；momo 自己接管防火墙和路由，配置里的 TUN 必须保持 auto_route:false。只能用 sing-box 1.12+，把文件贴进 LuCI → Momo → 配置（或用订阅链接导入）；改过 /etc/config/momo 里 core 段的 tag 时要同步改名。"
};
const DEMO_CATALOG = {
  sets: [
    {
      "id": "geosite-cn",
      "name": "中国大陆域名",
      "group": "基础分流",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geoip-cn",
      "name": "中国大陆 IP",
      "group": "基础分流",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-private",
      "name": "局域网 / 私有域名",
      "group": "基础分流",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geoip-private",
      "name": "局域网 / 私有 IP",
      "group": "基础分流",
      "cores": "mihomo",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-geolocation-!cn",
      "name": "非中国大陆域名",
      "group": "基础分流",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-ads-all",
      "name": "广告域名（通用全量）",
      "group": "广告与隐私",
      "cores": "both",
      "policy": "REJECT"
    },
    {
      "id": "geosite-category-ads",
      "name": "广告域名（精简）",
      "group": "广告与隐私",
      "cores": "both",
      "policy": "REJECT"
    },
    {
      "id": "geosite-category-public-tracker",
      "name": "公共追踪器",
      "group": "广告与隐私",
      "cores": "both",
      "policy": "REJECT"
    },
    {
      "id": "geosite-category-telemetry",
      "name": "遥测 / 数据上报",
      "group": "广告与隐私",
      "cores": "both",
      "policy": "REJECT"
    },
    {
      "id": "geosite-category-consent-management",
      "name": "Cookie 同意管理",
      "group": "广告与隐私",
      "cores": "both",
      "policy": "REJECT"
    },
    {
      "id": "geosite-category-password-management",
      "name": "密码管理器",
      "group": "广告与隐私",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-ip-geo-detect",
      "name": "IP 归属地检测",
      "group": "广告与隐私",
      "cores": "both",
      "policy": "REJECT"
    },
    {
      "id": "geosite-category-anticensorship",
      "name": "反审查站点",
      "group": "广告与隐私",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-proxy-tunnels",
      "name": "代理隧道与中转",
      "group": "广告与隐私",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-vpnservices",
      "name": "VPN 服务商",
      "group": "广告与隐私",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-stun",
      "name": "STUN / TURN 服务",
      "group": "广告与隐私",
      "cores": "both",
      "policy": "REJECT"
    },
    {
      "id": "geosite-category-ipfs",
      "name": "IPFS 节点",
      "group": "广告与隐私",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-openai",
      "name": "OpenAI / ChatGPT",
      "group": "AI 服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-anthropic",
      "name": "Anthropic / Claude",
      "group": "AI 服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-ai-!cn",
      "name": "AI 服务（海外）",
      "group": "AI 服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-ai-chat-!cn",
      "name": "AI 对话（海外）",
      "group": "AI 服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-ai-cn",
      "name": "AI 服务（国内）",
      "group": "AI 服务",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-ai-ru",
      "name": "AI 服务（俄罗斯区）",
      "group": "AI 服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-google-gemini",
      "name": "Google Gemini",
      "group": "AI 服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-perplexity",
      "name": "Perplexity",
      "group": "AI 服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-deepseek",
      "name": "DeepSeek",
      "group": "AI 服务",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-doubao",
      "name": "豆包 Doubao",
      "group": "AI 服务",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-bing",
      "name": "Bing / Copilot",
      "group": "AI 服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-huggingface",
      "name": "Hugging Face",
      "group": "AI 服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-notion",
      "name": "Notion",
      "group": "AI 服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-netflix",
      "name": "Netflix",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-disney",
      "name": "Disney+",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-youtube",
      "name": "YouTube",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-tiktok",
      "name": "TikTok",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-spotify",
      "name": "Spotify",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-hbo",
      "name": "HBO",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-bahamut",
      "name": "巴哈姆特动漫",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-twitch",
      "name": "Twitch",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-netease",
      "name": "网易云音乐",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-bilibili",
      "name": "哔哩哔哩",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-iqiyi",
      "name": "爱奇艺",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-youku",
      "name": "优酷",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-media",
      "name": "影音媒体站点",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-media-cn",
      "name": "国内影音站点",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-entertainment",
      "name": "娱乐站点",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-entertainment-cn",
      "name": "国内娱乐站点",
      "group": "流媒体影音",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-telegram",
      "name": "Telegram",
      "group": "社交通讯",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-twitter",
      "name": "X / Twitter",
      "group": "社交通讯",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-facebook",
      "name": "Facebook",
      "group": "社交通讯",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-instagram",
      "name": "Instagram",
      "group": "社交通讯",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-whatsapp",
      "name": "WhatsApp",
      "group": "社交通讯",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-line",
      "name": "LINE",
      "group": "社交通讯",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-discord",
      "name": "Discord",
      "group": "社交通讯",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-reddit",
      "name": "Reddit",
      "group": "社交通讯",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-viber",
      "name": "Viber",
      "group": "社交通讯",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-signal",
      "name": "Signal",
      "group": "社交通讯",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-games",
      "name": "游戏平台（综合）",
      "group": "游戏加速",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-games-cn",
      "name": "国内游戏平台",
      "group": "游戏加速",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-game-accelerator-cn",
      "name": "国内游戏加速服务",
      "group": "游戏加速",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-enhance-gaming",
      "name": "游戏加速增强",
      "group": "游戏加速",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-flight-simulator",
      "name": "模拟器类游戏",
      "group": "游戏加速",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-steam",
      "name": "Steam",
      "group": "游戏加速",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-epicgames",
      "name": "Epic Games",
      "group": "游戏加速",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-playstation",
      "name": "PlayStation",
      "group": "游戏加速",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-xbox",
      "name": "Xbox",
      "group": "游戏加速",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-nintendo",
      "name": "Nintendo",
      "group": "游戏加速",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-blizzard",
      "name": "暴雪战网",
      "group": "游戏加速",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-mihoyo",
      "name": "米哈游（HoYoPlay）",
      "group": "游戏加速",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-github",
      "name": "GitHub",
      "group": "开发与技术",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-gitlab",
      "name": "GitLab",
      "group": "开发与技术",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-docker",
      "name": "Docker Hub",
      "group": "开发与技术",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-golang",
      "name": "Go 语言站点",
      "group": "开发与技术",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-nodejs",
      "name": "Node.js / npm",
      "group": "开发与技术",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-jetbrains",
      "name": "JetBrains",
      "group": "开发与技术",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-dev",
      "name": "开发者站点",
      "group": "开发与技术",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-dev-cn",
      "name": "国内开发者站点",
      "group": "开发与技术",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-cdn-!cn",
      "name": "海外 CDN",
      "group": "开发与技术",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-cdn-cn",
      "name": "国内 CDN",
      "group": "开发与技术",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-finance",
      "name": "金融理财站点",
      "group": "金融商务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-bank-cn",
      "name": "国内银行",
      "group": "金融商务",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-securities-cn",
      "name": "国内证券",
      "group": "金融商务",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-cryptocurrency",
      "name": "加密货币",
      "group": "金融商务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-paypal",
      "name": "PayPal",
      "group": "金融商务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-stripe",
      "name": "Stripe",
      "group": "金融商务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-wise",
      "name": "Wise 转账",
      "group": "金融商务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-amazon",
      "name": "Amazon",
      "group": "购物电商",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-ebay",
      "name": "eBay",
      "group": "购物电商",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-pinduoduo",
      "name": "拼多多",
      "group": "购物电商",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-ecommerce",
      "name": "电商平台",
      "group": "购物电商",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-microsoft",
      "name": "Microsoft",
      "group": "办公云服务",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-apple",
      "name": "Apple 服务",
      "group": "办公云服务",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-google",
      "name": "Google",
      "group": "办公云服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-dropbox",
      "name": "Dropbox",
      "group": "办公云服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-zoom",
      "name": "Zoom 会议",
      "group": "办公云服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-onedrive",
      "name": "OneDrive",
      "group": "办公云服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-icloud",
      "name": "iCloud",
      "group": "办公云服务",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-companies",
      "name": "大型企业站点",
      "group": "办公云服务",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-scholar-cn",
      "name": "国内学术资源",
      "group": "教育科研",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-scholar-!cn",
      "name": "海外学术资源",
      "group": "教育科研",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-scholar-hk",
      "name": "港澳学术资源",
      "group": "教育科研",
      "cores": "both",
      "policy": "PROXY"
    },
    {
      "id": "geosite-category-mooc-cn",
      "name": "国内慕课平台",
      "group": "教育科研",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-education-cn",
      "name": "国内教育站点",
      "group": "教育科研",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-documents-cn",
      "name": "国内文档站",
      "group": "教育科研",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-hospital-cn",
      "name": "国内医院与医疗",
      "group": "生活服务",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-food-cn",
      "name": "国内餐饮外卖",
      "group": "生活服务",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-logistics-cn",
      "name": "国内物流",
      "group": "生活服务",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-blog-cn",
      "name": "国内博客",
      "group": "生活服务",
      "cores": "both",
      "policy": "DIRECT"
    },
    {
      "id": "geosite-category-porn",
      "name": "成人内容（拦截用）",
      "group": "广告与隐私",
      "cores": "mihomo",
      "policy": "REJECT"
    }
  ],
  mirrors: [
    {id:"official", name:"官方（GitHub 直连）", kind:"official", note:"raw.githubusercontent.com，境外网络或已配置代理时最快"},
    {id:"gh-proxy", name:"gh-proxy.com", kind:"prefix", prefix:"https://gh-proxy.com/", note:"实测内容与官方一致"},
    {id:"jsdelivr", name:"jsDelivr CDN", kind:"jsdelivr", note:"改写成 cdn.jsdelivr.net/gh/…"},
    {id:"custom", name:"自定义前缀", kind:"prefix", note:"填 https:// 开头的前缀"}
  ],
  mirror: {id:"official", prefix:""},
  lan_dns: "",
  scenarios: [
    {
      "id": "balanced",
      "name": "均衡日常",
      "tag": "通用",
      "desc": "国内直连 + 广告拦截 + 常规外网走代理，绝大多数用户的默认选择",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-microsoft",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-google",
          "policy": "PROXY"
        }
      ]
    },
    {
      "id": "streaming",
      "name": "流媒体优先",
      "tag": "流媒体",
      "desc": "海外流媒体全量走代理，避免 CDN 落地变慢、区域限制",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-netflix",
          "policy": "PROXY"
        },
        {
          "id": "geosite-disney",
          "policy": "PROXY"
        },
        {
          "id": "geosite-youtube",
          "policy": "PROXY"
        },
        {
          "id": "geosite-tiktok",
          "policy": "PROXY"
        },
        {
          "id": "geosite-spotify",
          "policy": "PROXY"
        },
        {
          "id": "geosite-hbo",
          "policy": "PROXY"
        },
        {
          "id": "geosite-bahamut",
          "policy": "PROXY"
        },
        {
          "id": "geosite-twitch",
          "policy": "PROXY"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-microsoft",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "gaming",
      "name": "游戏加速",
      "tag": "游戏",
      "desc": "游戏平台与加速服务走代理，降低延迟；国内服务照常直连",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-games",
          "policy": "PROXY"
        },
        {
          "id": "geosite-steam",
          "policy": "PROXY"
        },
        {
          "id": "geosite-epicgames",
          "policy": "PROXY"
        },
        {
          "id": "geosite-playstation",
          "policy": "PROXY"
        },
        {
          "id": "geosite-xbox",
          "policy": "PROXY"
        },
        {
          "id": "geosite-nintendo",
          "policy": "PROXY"
        },
        {
          "id": "geosite-blizzard",
          "policy": "PROXY"
        },
        {
          "id": "geosite-mihoyo",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-enhance-gaming",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-flight-simulator",
          "policy": "PROXY"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "ai",
      "name": "AI 服务",
      "tag": "AI",
      "desc": "ChatGPT / Claude / Gemini 等走代理保证区域可用，国内 AI 服务直连",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-openai",
          "policy": "PROXY"
        },
        {
          "id": "geosite-anthropic",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-ai-!cn",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-ai-chat-!cn",
          "policy": "PROXY"
        },
        {
          "id": "geosite-google-gemini",
          "policy": "PROXY"
        },
        {
          "id": "geosite-perplexity",
          "policy": "PROXY"
        },
        {
          "id": "geosite-deepseek",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-huggingface",
          "policy": "PROXY"
        },
        {
          "id": "geosite-notion",
          "policy": "PROXY"
        },
        {
          "id": "geosite-bing",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-ai-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-doubao",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "privacy",
      "name": "隐私优先",
      "tag": "隐私",
      "desc": "广告 / 追踪 / 遥测全部拦截，除国内必需外一律走代理",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-public-tracker",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-telemetry",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-consent-management",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-password-management",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-ip-geo-detect",
          "policy": "REJECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        }
      ],
      "rules": [
        "DOMAIN-KEYWORD,analytics,REJECT",
        "DOMAIN-KEYWORD,tracker,REJECT",
        "DOMAIN-SUFFIX,doubleclick.net,REJECT"
      ]
    },
    {
      "id": "cn-max",
      "name": "国内直连优先",
      "tag": "通用",
      "desc": "只有明确在境外的站点走代理，可用性最高、延迟最低",
      "sets": [
        {
          "id": "geosite-geolocation-!cn",
          "policy": "PROXY"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "work",
      "name": "办公协作",
      "tag": "办公",
      "desc": "SaaS 协作工具走代理，保证海外团队会议与文档同步顺畅",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-zoom",
          "policy": "PROXY"
        },
        {
          "id": "geosite-dropbox",
          "policy": "PROXY"
        },
        {
          "id": "geosite-onedrive",
          "policy": "PROXY"
        },
        {
          "id": "geosite-microsoft",
          "policy": "PROXY"
        },
        {
          "id": "geosite-google",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-companies",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-cdn-!cn",
          "policy": "PROXY"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "dev",
      "name": "开发调试",
      "tag": "开发",
      "desc": "代码托管 / 镜像源 / 包管理走代理，国内镜像直连",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-github",
          "policy": "PROXY"
        },
        {
          "id": "geosite-gitlab",
          "policy": "PROXY"
        },
        {
          "id": "geosite-docker",
          "policy": "PROXY"
        },
        {
          "id": "geosite-golang",
          "policy": "PROXY"
        },
        {
          "id": "geosite-nodejs",
          "policy": "PROXY"
        },
        {
          "id": "geosite-jetbrains",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-dev",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-dev-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-category-cdn-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "study",
      "name": "学术科研",
      "tag": "学习",
      "desc": "海外学术资源走代理，国内教务与文档站直连",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-scholar-!cn",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-scholar-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-category-scholar-hk",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-category-mooc-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-category-education-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-category-documents-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "finance",
      "name": "金融证券",
      "tag": "商务",
      "desc": "海外支付与理财走代理，国内银行证券直连",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-finance",
          "policy": "PROXY"
        },
        {
          "id": "geosite-paypal",
          "policy": "PROXY"
        },
        {
          "id": "geosite-stripe",
          "policy": "PROXY"
        },
        {
          "id": "geosite-wise",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-cryptocurrency",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-bank-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-category-securities-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "shopping",
      "name": "海淘电商",
      "tag": "商务",
      "desc": "海外电商走代理保物流与风控稳定，国内电商直连",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-amazon",
          "policy": "PROXY"
        },
        {
          "id": "geosite-ebay",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-ecommerce",
          "policy": "PROXY"
        },
        {
          "id": "geosite-pinduoduo",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "social",
      "name": "社交通讯",
      "tag": "社交",
      "desc": "Telegram / X / Discord 等社交平台走代理，保留国内即时通讯直连",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-telegram",
          "policy": "PROXY"
        },
        {
          "id": "geosite-twitter",
          "policy": "PROXY"
        },
        {
          "id": "geosite-facebook",
          "policy": "PROXY"
        },
        {
          "id": "geosite-instagram",
          "policy": "PROXY"
        },
        {
          "id": "geosite-whatsapp",
          "policy": "PROXY"
        },
        {
          "id": "geosite-line",
          "policy": "PROXY"
        },
        {
          "id": "geosite-discord",
          "policy": "PROXY"
        },
        {
          "id": "geosite-reddit",
          "policy": "PROXY"
        },
        {
          "id": "geosite-signal",
          "policy": "PROXY"
        },
        {
          "id": "geosite-viber",
          "policy": "PROXY"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "video-call",
      "name": "视频会议",
      "tag": "办公",
      "desc": "会议与会议相关 SaaS 走代理，注意保留 UDP 以保证实时画质",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-zoom",
          "policy": "PROXY"
        },
        {
          "id": "geosite-microsoft",
          "policy": "PROXY"
        },
        {
          "id": "geosite-google",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-companies",
          "policy": "PROXY"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        }
      ],
      "rules": [
        "DOMAIN-SUFFIX,meet.google.com,PROXY"
      ]
    },
    {
      "id": "low-latency",
      "name": "低延迟精简",
      "tag": "通用",
      "desc": "只保留必要规则集，规则匹配开销最小，适合小内存路由与 NAS",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-geolocation-!cn",
          "policy": "PROXY"
        }
      ]
    },
    {
      "id": "ads-block",
      "name": "纯净拦截",
      "tag": "隐私",
      "desc": "专注拦广告，其余按国内直连 / 境外代理分流",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-ads",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-public-tracker",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-telemetry",
          "policy": "REJECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-geolocation-!cn",
          "policy": "PROXY"
        }
      ]
    },
    {
      "id": "overseas",
      "name": "出海商务",
      "tag": "商务",
      "desc": "除中国大陆外全部走代理，适合出海办公与海外业务",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-geolocation-!cn",
          "policy": "PROXY"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "back-to-cn",
      "name": "回国加速",
      "tag": "通用",
      "desc": "国内站点与国内 CDN 强制直连，境外走代理，适合回国使用",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-cdn-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-geolocation-!cn",
          "policy": "PROXY"
        }
      ]
    },
    {
      "id": "kid-safe",
      "name": "青少年模式",
      "tag": "隐私",
      "desc": "拦截成人内容与广告追踪，其余保持国内直连",
      "sets": [
        {
          "id": "geosite-category-porn",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-public-tracker",
          "policy": "REJECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "music",
      "name": "音乐听歌",
      "tag": "流媒体",
      "desc": "海外音乐平台走代理，国内音乐 App 直连",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-spotify",
          "policy": "PROXY"
        },
        {
          "id": "geosite-youtube",
          "policy": "PROXY"
        },
        {
          "id": "geosite-netease",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "anime",
      "name": "动漫追番",
      "tag": "流媒体",
      "desc": "B 站与巴哈姆特等正版平台，国内平台直连不卡顿",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-bilibili",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-bahamut",
          "policy": "PROXY"
        },
        {
          "id": "geosite-youtube",
          "policy": "PROXY"
        },
        {
          "id": "geosite-netease",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "news",
      "name": "资讯聚合",
      "tag": "生活",
      "desc": "海外媒体走代理，国内资讯与博客直连",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-category-media",
          "policy": "PROXY"
        },
        {
          "id": "geosite-category-media-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-category-blog-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "smart-home",
      "name": "智能家居直连",
      "tag": "生活",
      "desc": "局域网与国内 IoT / 生活服务全部直连，只把境外流量交给代理",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-category-food-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-category-hospital-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-category-logistics-cn",
          "policy": "DIRECT"
        }
      ]
    },
    {
      "id": "global",
      "name": "全局代理",
      "tag": "通用",
      "desc": "除中国大陆外所有流量统一走代理，规则最简洁",
      "sets": [
        {
          "id": "geosite-category-ads-all",
          "policy": "REJECT"
        },
        {
          "id": "geosite-geolocation-!cn",
          "policy": "PROXY"
        },
        {
          "id": "geosite-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geoip-cn",
          "policy": "DIRECT"
        },
        {
          "id": "geosite-private",
          "policy": "DIRECT"
        }
      ]
    }
  ]
};

/* 演示模式的类别表：真实内容由后端 /api/export/catalog 下发（见 systemClasses）。
   这里只是让离线 demo 的覆盖提示与体检脚本点得通，探针与 URL 不参与演示。 */
DEMO_CATALOG.classes = [
  { key:"apple-update", name:"Apple 系统更新 / 恢复", expect:"direct", sets:["geosite-apple"], hint:"检查更新会一直转圈，或下到一半校验失败" },
  { key:"apple-ocsp", name:"Apple 证书校验", expect:"direct", sets:["geosite-apple"], hint:"装 App / 跑更新卡在「正在验证」" },
  { key:"apple-loc", name:"Apple 定位、天气与 DNS 归属", expect:"direct", sets:["geosite-apple"], hint:"定位与天气漂到国外，私有 DNS 把解析判成海外" },
  { key:"apple-id", name:"Apple ID 登录", expect:"direct", sets:["geosite-apple"], hint:"登录被判异地，触发二次验证" },
  { key:"apple-push", name:"Apple 推送（APNs）", expect:"direct", sets:["geosite-apple"], hint:"推送延迟高、反复断连重连，待机耗电明显加快" },
  { key:"apple-messaging", name:"iMessage / FaceTime 注册", expect:"direct", sets:["geosite-apple"], hint:"一直「正在激活」，或能开但发不出、收不到" },
  { key:"apple-siri", name:"Siri 后端", expect:"direct", sets:["geosite-apple"], hint:"Siri 一直转圈或回「出错了」" },
  { key:"ms-login", name:"Microsoft 账号登录", expect:"direct", sets:["geosite-microsoft","geosite-onedrive"], hint:"OneDrive / Office / Teams 登不上" },
  { key:"win-update", name:"Windows 更新 / 应用商店", expect:"direct", sets:["geosite-microsoft"], hint:"更新龟速或报 0x8024402c" },
  { key:"connectivity", name:"系统连通性检测", expect:"direct", sets:[], hint:"被误判「无网络」，反复重连" },
  { key:"mediafire", name:"MediaFire", expect:"direct", sets:[], hint:"站点与下载节点都内置直连" },
  { key:"github", name:"GitHub 全系", expect:"proxy", sets:[], hint:"直连必然握手超时" },
  { key:"ntp", name:"时间同步", expect:"port", sets:[], hint:"时间漂移会让证书校验随机失败" }
];

function coreHasSet(def) {
  if (!def || !def.cores || def.cores === "both") return true;
  return def.cores === genCore;
}

async function loadGen() {
  try {
    const inbs = await req("/api/inbounds");
    const el = $("gen_inbounds");
    const cur = new Set([...el.querySelectorAll("input:checked")].map(i => i.value));
    el.innerHTML = inbs.length ? inbs.map(i =>
      `<label><input type="checkbox" value="${i.id}" ${cur.has(String(i.id)) ? "checked" : ""}>
        <span>${i.name}</span><span class="meta">${i.core}:${i.port}${i.draft ? " · 草稿" : ""}</span></label>`).join("")
      : '<span class="muted">暂无入站，请先在「入站」中创建</span>';
  } catch(e){}
  if (!genCatalog) {
    genCatalog = DEMO ? DEMO_CATALOG : await req("/api/export/catalog").catch(() => null);
    if (genCatalog) { renderScenarios(); renderMirror(); renderLANDNS(); renderSets(); }
  }
  genTargetNote();
  renderSBVerSelect();
  syncSBVerVisibility();
  syncGenTargetCore();
  await loadRuleTags();
}

function renderScenarios() {
  const list = genCatalog.scenarios || [];
  $("gen_scenarios").innerHTML = list.map(s =>
    `<div class="scn-card${s.id===genScenario?" on":""}" data-id="${s.id}" data-act="applyScenario" data-args="${escJson([s.id])}">
      <div class="scn-t"><b>${s.name}</b><span class="chip ghost">${s.tag||"通用"}</span></div>
      <div class="scn-d">${s.desc||""}</div>
      <div class="scn-m"><span class="chip">${(s.sets||[]).length} 规则集</span>${(s.rules||[]).length?`<span class="chip ghost">${s.rules.length} 条自定义规则</span>`:""}</div>
    </div>`).join("");
  $("gen_scn_count").textContent = list.length + " 个预设";
}

/* 规则集的默认策略来自后端目录（国内站点 DIRECT / 广告追踪 REJECT）。
   v1.0.0 之前这里一律按 PROXY 起手，勾「中国大陆域名」也会被塞进代理。 */
function defaultPolicyOf(id) {
  const def = ((genCatalog && genCatalog.sets) || []).find(s => s.id === id);
  return (def && def.policy) || "PROXY";
}

function applySetChoice(s, on) {
  if (on) {
    genChecked[s.id] = true;
    if (!genPolicies[s.id]) genPolicies[s.id] = defaultPolicyOf(s.id);
  } else delete genChecked[s.id];
}

function setRowHTML(s) {
  const usable = coreHasSet(s);
  const on = !!genChecked[s.id];
  const pol = genPolicies[s.id] || defaultPolicyOf(s.id);
  const tag = (s.cores && s.cores !== "both") ? `<span class="tagcore">仅 ${s.cores}</span>` : "";
  return `<div class="set-row${usable?"":" off"}" data-name="${(s.name||"").toLowerCase()} ${(s.id||"").toLowerCase()}">
    <label><input type="checkbox" class="gset" data-id="${s.id}" ${on?"checked":""} ${usable?"":"disabled"}
      data-act="toggleSet" data-args="${escJson([s.id])}" data-el="checked"><span title="${s.name}">${s.name}</span></label>
    ${tag}
    <select class="input gpol" data-id="${s.id}" ${on?"":"disabled"} data-act="genPolicySet" data-args="${escJson([s.id])}" data-el="value">
      <option ${pol==="DIRECT"?"selected":""}>DIRECT</option>
      <option ${pol==="PROXY"?"selected":""}>PROXY</option>
      <option ${pol==="REJECT"?"selected":""}>REJECT</option></select></div>`;
}

/* ==================== 规则集下载源 ==================== */

/* 规则集是**客户端**去下载的，raw.githubusercontent.com 在很多网络下不通，
   而拉不到规则集时内核只说一句 rule-provider load failed——用户看到的现象
   往往是「节点连上了但不能上网」，很难想到问题在规则集。
   这里让用户换源，并且可以真拉一次来验证：有好几家镜像是「HTTP 200 + 网页
   挑战页」，从状态码完全看不出问题，只有看内容才知道。 */
function mirrorList() { return (genCatalog && genCatalog.mirrors) || []; }
function mirrorById(id) { return mirrorList().find(m => m.id === id) || null; }

function renderMirror() {
  const sel = $("gen_mirror");
  if (!sel) return;
  const list = mirrorList();
  if (!list.length) {
    sel.innerHTML = `<option value="official">官方（GitHub 直连）</option>`;
    return;
  }
  // 默认值来自服务端设置：用户上次选过镜像，下次打开还是它
  const def = ((genCatalog && genCatalog.mirror) || {}).id || "official";
  if (def !== "custom" && !mirrorById(def)) { /* 设置里的值已经不在表里了，退回官方 */ }
  sel.innerHTML = list.map(m =>
    `<option value="${m.id}"${m.id === def ? " selected" : ""}>${escHtml(m.name)}</option>`).join("");
  const pref = ((genCatalog && genCatalog.mirror) || {}).prefix || "";
  if (pref) $("gen_mirror_prefix").value = pref;
  syncMirrorUI();
}

function syncMirrorUI() {
  const sel = $("gen_mirror");
  const id = sel ? sel.value : "official";
  const m = mirrorById(id);
  $("gen_mirror_prefix").classList.toggle("hide", id !== "custom");
  $("gen_mirror_note").textContent = m ? (m.note || "") : "";
  // 换了源，上一次的测试结论就不再适用，收起来避免误读
  $("gen_mirror_probe").classList.add("hide");
}

function genMirrorSet(v) {
  if ($("gen_mirror")) $("gen_mirror").value = v || "official";
  syncMirrorUI();
}

/* 记住选择。只在「测试通过」和「成功生成」时写，不在每次下拉变化时写：
   设置写入会记审计、发变更通知，随手点两下不该产生三条记录。 */
function saveMirrorPref() {
  const sel = $("gen_mirror");
  if (!sel) return;
  const id = sel.value;
  const prefix = id === "custom" ? ($("gen_mirror_prefix").value || "").trim() : "";
  req("/api/settings", { method: "PUT", body: { ruleset_mirror: id, ruleset_mirror_prefix: prefix } })
    .catch(() => {});   // 只读角色/网络抖动不该打断生成
}

function mirrorArgs() {
  const sel = $("gen_mirror");
  const id = sel ? sel.value : "official";
  const prefix = id === "custom" ? ($("gen_mirror_prefix").value || "").trim() : "";
  return { mirror: id, prefix };
}

/* 局域网 DNS：.lan / .local / .home.arpa / .localdomain 交给谁解析。
   留空是正常的初始状态——大多数网络根本不用这类名字，所以既不预填、也不报
   「未设置」，只在输入框下面写清后果（那段说明是常驻的，不是提示条）。
   值同样存进服务端设置，下次打开还是它。 */
function renderLANDNS() {
  const el = $("gen_lan_dns");
  if (!el) return;
  const v = (genCatalog && genCatalog.lan_dns) || "";
  if (v) el.value = v;
}

function lanDNSValue() {
  const el = $("gen_lan_dns");
  return el ? (el.value || "").trim() : "";
}

/* 只在「生成成功」时写库：输入框每敲一个字都 PUT 的话，审计里会多出一串
   无意义的记录，而用户其实还没决定。写失败不打断生成——值不合法时服务端
   会在导出结果里说明原因（那条提示是随产物一起回来的）。 */
function saveLANPref() {
  req("/api/settings", { method: "PUT", body: { lan_dns: lanDNSValue() } }).catch(() => {});
}

async function checkMirror() {
  const box = $("gen_mirror_probe");
  const a = mirrorArgs();
  if (a.mirror === "custom" && !a.prefix) { toast("请先填自定义前缀", "warn"); return; }
  box.classList.remove("hide");
  box.innerHTML = `<span class="muted" style="font-size:12.5px">正在真拉一次规则集…</span>`;
  try {
    const j = await req("/api/export/check-mirror", { method: "POST", body: a });
    const color = j.ok ? "var(--ok)" : "var(--err)";
    box.innerHTML = `<div style="margin:8px 0 2px;padding:8px 10px;border-radius:8px;font-size:12.5px;
        background:color-mix(in srgb, ${color} 10%, transparent);
        border:1px solid color-mix(in srgb, ${color} 38%, transparent)">
      <b style="color:${color}">${j.ok ? "可用" : "不可用"}</b>
      <span class="muted"> · HTTP ${j.status || "—"} · ${j.bytes} 字节 · ${j.ms}ms</span>
      <div>${escHtml(j.detail || "")}${j.warning ? `<br><span class="muted">${escHtml(j.warning)}</span>` : ""}</div>
      <div class="muted" style="font-size:11.5px;word-break:break-all">${escHtml(j.url || "")}</div>
    </div>`;
    if (j.ok) saveMirrorPref();
  } catch (e) {
    box.innerHTML = `<div style="color:var(--err);font-size:12.5px;margin-top:6px">测试失败：${escHtml(e.message || "")}</div>`;
  }
}

function renderSets() {
  const groups = {};
  (genCatalog.sets||[]).forEach(s => (groups[s.group||"其他"] = groups[s.group||"其他"]||[]).push(s));
  const order = Object.keys(groups);
  genSetOrder = order;             // 下标 → 分组名，供事件委托回查
  $("gen_sets").innerHTML = order.map((g, gi) => {
    const arr = groups[g];
    const usable = arr.filter(s => coreHasSet(s)).length;
    const picked = arr.filter(s => genChecked[s.id]).length;
    const closed = genClosed[g] ? " closed" : "";
    /* 分组名不进内联 onclick：escHtml 不转义引号，名字一旦带引号就会破坏属性。
       统一用 data-gi 下标 + 事件委托（见下方 #gen_sets 监听）。 */
    return `<div class="set-group${closed}" data-gi="${gi}">
      <div class="gh" title="点击展开 / 收起">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
        <span>${g}</span><span class="cnt">选中 ${picked}/${arr.length} · ${usable} 可用</span>
        <span class="gh-acts">
          <button class="btn sm ghost" data-gact="on" data-gi="${gi}" aria-label="全选「${g}」组" title="勾选本组内当前可见的可用规则集">全选</button>
          <button class="btn sm ghost" data-gact="off" data-gi="${gi}" aria-label="清空「${g}」组" title="取消勾选本组全部规则集" ${picked?"":"disabled"}>清空</button>
        </span></div>
      <div class="gb">${arr.map(setRowHTML).join("")}</div></div>`;
  }).join("");
  const picked = Object.keys(genChecked).filter(k => genChecked[k]).length;
  $("gen_sets_count").textContent = `已选 ${picked} / ${(genCatalog.sets||[]).length}`;
  renderCoverage();
}

/* 覆盖提示：把「勾了哪些规则集」翻译成「哪一类关键服务有保障」。
   类别表来自后端（与体检脚本、不变量测试同源），前端只做匹配——
   自己再维护一份，改了清单忘了改前端，提示就会撒谎。
   没有 sets 的类别（连通性检测、MediaFire、GitHub）由内置规则兜底，
   勾不勾规则集都不影响，标成灰色的「内置」而不是「未勾」。 */
function renderCoverage() {
  const box = $("gen_cover");
  if (!box) return;
  const classes = ((genCatalog && genCatalog.classes) || []).filter(c => c.expect !== "port");
  if (!classes.length) { box.innerHTML = ""; return; }
  /* 手机宽度只够三行：同一枚芯片留完整名与短名两份，CSS 按视口选一份。
     读屏与悬停仍拿完整名，短名只负责默认面少占宽度。 */
  const shortNames = {
    "Apple 系统更新 / 恢复": "Apple 更新",
    "Apple 证书校验": "Apple 证书",
    "Apple 定位、天气与 DNS 归属": "定位/天气",
    "iMessage / FaceTime 注册": "iMessage",
    "Siri 后端": "Siri",
    "Apple ID 登录": "Apple ID",
    "Apple 推送（APNs）": "APNs",
    "Microsoft 账号登录": "MS 登录",
    "Windows 更新 / 应用商店": "Win 更新",
    "系统连通性检测": "连通性",
    "MediaFire": "MediaFire",
    "GitHub 全系": "GitHub",
  };
  const nameHTML = name => {
    const short = shortNames[name] || name;
    if (short === name) return escHtml(name);
    return `<span class="cover-full">${escHtml(name)}</span><span class="cover-short">${escHtml(short)}</span>`;
  };
  const statusHTML = (full, short = "") =>
    `<span class="cover-full">${escHtml(full)}</span>` +
    (short ? `<span class="cover-short">${escHtml(short)}</span>` : "");
  const actions = classes.filter(c => (c.sets || []).length);
  const builtins = classes.filter(c => !(c.sets || []).length);
  const chips = actions.map(c => {
    const name = nameHTML(c.name);
    const hit = c.sets.filter(id => genChecked[id]);
    if (hit.length) {
      return `<span class="chip ok" title="由 ${escHtml(hit.join("、"))} 覆盖；${escHtml(c.hint || "")}" aria-label="${escHtml(c.name + "，由 " + hit.join("、") + " 覆盖")}">${name}${statusHTML(" · " + hit.join("、"), " ✓")}</span>`;
    }
    // 未勾时只标两个字；手机窄屏连这两个字也省掉，颜色与 aria-label 仍交代状态。
    return `<span class="chip warn" title="没勾覆盖这一类的规则集，只剩系统内置直连兜底；${escHtml(c.hint || "")}" aria-label="${escHtml(c.name + "，未勾，仅内置直连兜底")}">${name}${statusHTML(" · 未勾")}</span>`;
  }).concat(builtins.map(c => {
    const name = nameHTML(c.name);
    return `<span class="chip ghost cover-builtin-item" title="${escHtml(c.hint || "")}" aria-label="${escHtml(c.name + "，内置")}">${name} · 内置</span>`;
  }));
  if (builtins.length) {
    const names = builtins.map(c => c.name).join("、");
    chips.push(`<span class="chip ghost cover-builtin-group" title="${escHtml(names + "，均由内置规则兜底，不受规则集影响")}" aria-label="${escHtml(names + "，内置 " + builtins.length + " 类")}">内置 ${builtins.length} 类</span>`);
  }
  box.innerHTML = `<span class="muted" style="font-size:12.5px;white-space:nowrap"><span class="cover-full">关键服务保障</span><span class="cover-short">服务保障</span></span>` + chips.join("");
}

/* 分组全选 / 清空：只作用于本组内「当前搜索可见 + 本内核可用」的规则集，
   与顶部整体全选保持同一套语义（按钮不触发分组折叠）。 */
function selectGroup(gi, on) {
  if (!genCatalog) return;
  const g = genSetOrder[gi];
  if (!g) return;
  const q = ($("gen_set_search").value || "").trim().toLowerCase();
  (genCatalog.sets || []).forEach(s => {
    if ((s.group || "其他") !== g) return;
    if (!coreHasSet(s)) return;
    if (q && !((s.name || "") + " " + (s.id || "")).toLowerCase().includes(q)) return;
    applySetChoice(s, on);
  });
  renderSets();
  filterSets();
}

$("gen_sets").addEventListener("click", e => {
  const act = e.target.closest("[data-gact]");
  if (act) { e.stopPropagation(); selectGroup(+act.dataset.gi, act.dataset.gact === "on"); return; }
  const h = e.target.closest(".gh");
  if (h) toggleGroup(genSetOrder[+h.parentNode.dataset.gi]);
});

function toggleGroup(g) {
  genClosed[g] = !genClosed[g];
  renderSets();
  filterSets();
}

function toggleSet(id, on) {
  applySetChoice((genCatalog.sets||[]).find(s => s.id === id) || { id }, on);
  renderSets();
  filterSets();
}

/* 全选 / 清空：只作用于当前搜索过滤结果，跳过本内核不可用的规则集（默认策略取目录推荐值） */
function selectSets(on) {
  if (!genCatalog) return;
  const q = ($("gen_set_search").value || "").trim().toLowerCase();
  (genCatalog.sets || []).forEach(s => {
    if (!coreHasSet(s)) return;
    if (q) {
      const hay = ((s.name || "") + " " + (s.id || "")).toLowerCase();
      if (!hay.includes(q)) return;
    }
    applySetChoice(s, on);
  });
  renderSets();
  filterSets();
}

function filterSets() {
  const q = ($("gen_set_search").value || "").trim().toLowerCase();
  document.querySelectorAll("#gen_sets .set-row").forEach(r => {
    r.style.display = (!q || r.dataset.name.includes(q)) ? "" : "none";
  });
  document.querySelectorAll("#gen_sets .set-group").forEach(g => {
    const any = [...g.querySelectorAll(".set-row")].some(r => r.style.display !== "none");
    g.style.display = any ? "" : "none";
  });
}

function applyScenario(id) {
  const s = (genCatalog.scenarios||[]).find(x => x.id === id);
  if (!s) return;
  genScenario = id;
  genChecked = {}; genPolicies = {};
  let skipped = 0;
  (s.sets||[]).forEach(sp => {
    const def = (genCatalog.sets||[]).find(d => d.id === sp.id);
    if (!def) { skipped++; return; }
    if (!coreHasSet(def)) { skipped++; return; }
    genChecked[sp.id] = true;
    genPolicies[sp.id] = sp.policy;
  });
  if ((s.rules||[]).length) {
    const ta = $("gen_rules");
    const cur = ta.value.split("\n").map(x => x.trim()).filter(Boolean);
    (s.rules||[]).forEach(r => { if (cur.indexOf(r) < 0) cur.push(r); });
    ta.value = cur.join("\n");
  }
  renderScenarios(); renderSets(); filterSets();
  $("gen_scn_desc").innerHTML = `<b style="color:var(--text)">${s.name}</b> · ${s.desc||""}` +
    (skipped ? ` <span class="muted">（${skipped} 个规则集在 ${genCore} 上游不可用，已跳过）</span>` : "");
}

function genTargetNote() {
  $("gen_target_note").textContent = GEN_TARGET_NOTES[genTarget] || "";
}

/* 版本选择两个内核都要出：sing-box 的 DNS / rule_set 字段随版本变，mihomo 的
   rule-providers 格式也要 1.18+ 才认 mrs。以前这里只在 sing-box 下出现，
   理由是「mihomo 语法各版本稳定」——那句话在 mrs 上不成立。 */
function renderSBVerSelect() {
  const sel = $("g_sbver");
  const list = genCore === "mihomo" ? MH_VERS : SB_VERS;
  const curVal = genCore === "mihomo" ? genMHVer : genSBVer;
  const label = genCore === "mihomo" ? "mihomo" : "sing-box";
  sel.innerHTML = list.map(o =>
    `<option value="${o.v}"${o.v === curVal ? " selected" : ""}>${label} ${o.v}</option>`).join("");
  onSBVerChange();
}
function onSBVerChange() {
  const sel = $("g_sbver");
  if (sel) {
    if (genCore === "mihomo") genMHVer = sel.value;
    else genSBVer = sel.value;
  }
  const list = genCore === "mihomo" ? MH_VERS : SB_VERS;
  const cur = list.find(o => o.v === (genCore === "mihomo" ? genMHVer : genSBVer));
  $("g_sbver_note").textContent = cur ? cur.note : "";
  // 换版本后旧结果已失效，避免用户把 1.11 的 JSON 当成 1.14 的下走
  genResult = null;
  $("gen_dl").disabled = true;
  $("gen_verify").disabled = true;
  $("gen_save").disabled = true;
  $("gen_out").classList.add("hide");
  $("gen_vres").classList.add("hide");
  $("gen_check").classList.add("hide");
}
function syncSBVerVisibility() {
  // 两个内核都有版本问题，控件常显；切内核时重画选项（选项集合不一样）
  $("g_sbver_wrap").style.display = "";
  renderSBVerSelect();
}

/* OpenWrt-momo 只认 sing-box 的 config.json，且依赖 >= 1.12。
   选中它时把内核切过去、禁用 mihomo、把 1.11 抬到 1.12；切回别的目标恢复。
   不能只在请求体里偷偷改 core：界面上显示的「mihomo」和实际发走的
   「singbox」不一致，用户还以为自己导出的是 YAML。 */
function syncGenTargetCore() {
  const momo = genTarget === "openwrt-momo";
  const mihomoBtn = $("g_core_seg").querySelector('button[data-v="mihomo"]');
  if (mihomoBtn) {
    mihomoBtn.disabled = momo;
    mihomoBtn.title = momo ? "OpenWrt-momo 基于 sing-box，只能用 sing-box" : "";
  }
  if (momo && genCore !== "singbox") {
    genCore = "singbox";
    [...$("g_core_seg").children].forEach(x => x.classList.toggle("on", x.dataset.v === "singbox"));
    syncSBVerVisibility();
    // 规则集有「仅 mihomo / 仅 singbox」之分，切内核必须重画，否则置灰状态
    // 还停留在上一个内核，勾出来的规则集上游根本不存在。
    renderSets(); filterSets();
    if (genScenario) applyScenario(genScenario);
  }
  if (momo && genSBVer === "1.11") {
    genSBVer = "1.12";
    renderSBVerSelect();   // 顺带让旧生成结果失效
  }
}

$("g_core_seg").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.v === "mihomo" && genTarget === "openwrt-momo") {
    toast("OpenWrt-momo 只能用 sing-box；先切到别的使用目标", "warn"); return;
  }
  genCore = b.dataset.v;
  [...$("g_core_seg").children].forEach(x => x.classList.toggle("on", x === b));
  syncSBVerVisibility();
  renderSets(); filterSets();
  if (genScenario) applyScenario(genScenario);
});
$("g_target_seg").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  genTarget = b.dataset.v;
  [...$("g_target_seg").children].forEach(x => x.classList.toggle("on", x === b));
  syncGenTargetCore();
  genTargetNote();
  // 切了目标，上一次生成的配置就过期了：不清掉的话「下载」拿到的还是
  // 另一个目标的文件，却顶着新目标的名字。
  genOptionChanged();
});

function addCustomSetRow(name, url, beh, pol) {
  const d = document.createElement("div");
  d.className = "cset-row";
  d.style.cssText = "display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap";
  d.innerHTML = `
    <input class="input cs-name" placeholder="名称" style="width:140px" value="${name || ""}">
    <input class="input cs-url" placeholder="URL（.mrs / .yaml / .srs）" style="flex:1;min-width:220px" value="${url || ""}">
    <select class="input cs-beh" style="width:auto"><option value="domain">domain</option><option value="ipcidr">ipcidr</option><option value="classical">classical</option></select>
    <select class="input cs-pol" style="width:auto"><option>DIRECT</option><option selected>PROXY</option><option>REJECT</option></select>
    <button class="btn sm danger" data-act="removeSelf">删</button>`;
  if (beh) d.querySelector(".cs-beh").value = beh;
  if (pol) d.querySelector(".cs-pol").value = pol;
  $("gen_csets").appendChild(d);
}
let genLast = null, genLastCore = "singbox";

/* buildGenParams 把当前页面上的全部选项收成一个请求体。
   保存配置时原样存进 params，「调整参数」时按它填回控件——所以「一周后想再生成
   同一份」不用凭记忆把入站、规则集、场景重选一遍。 */
function buildGenParams() {
  const ids = [...document.querySelectorAll("#gen_inbounds input:checked")].map(i => +i.value);
  const sets = Object.keys(genChecked).filter(k => genChecked[k])
    // 兜底也要取目录推荐值：万一某条被勾上却没走过 applySetChoice（比如旧参数恢复），
    // 不能退回 PROXY，否则「国内站点走代理」又从这条路绕回来。
    .map(id => ({ id, policy: genPolicies[id] || defaultPolicyOf(id) }));
  const custom_rules = dedupeRules($("gen_rules").value);
  const custom_sets = [...document.querySelectorAll("#gen_csets .cset-row")].map(r => ({
    name: r.querySelector(".cs-name").value.trim(),
    url: r.querySelector(".cs-url").value.trim(),
    behavior: r.querySelector(".cs-beh").value,
    policy: r.querySelector(".cs-pol").value
  })).filter(s => s.name && s.url);
  const body = { core: genCore, target: genTarget, inbound_ids: ids,
    scenario: genScenario || "custom", sets, custom_rules, custom_sets };
  // 规则集下载源：官方时也显式带上，回落逻辑在服务端（空值 = 官方）
  const mir = mirrorArgs();
  body.rule_mirror = mir.mirror || "official";
  if (mir.mirror === "custom") body.rule_mirror_prefix = mir.prefix;
  // 自动直连节点服务器。存进 params，调整参数时才还原同一份规则——
  // 只写进配置正文、不写进参数的话，一周后重跑会悄悄少掉这组防回环规则。
  body.bypass_server = !!$("gen_bypass").checked;
  // 局域网 DNS 每次都带上：服务端不读库、只认请求（与下载源同一套约定），
  // 这样「界面上看到的值」与「产物里的值」不可能对不上。
  body.lan_dns = lanDNSValue();
  body.core_version = genCore === "mihomo" ? genMHVer : genSBVer;
  return body;
}

/* 开关变了以后，界面上那份生成结果就过期了：不清掉的话用户点「下载」
   拿到的是旧配置，却以为是刚勾的选项生效了（和换 sing-box 版本同理）。 */
function genOptionChanged() {
  genLast = null;
  // 回归结论跟着选项走：不清掉的话，改了预设还挂着上一次的「全绿」。
  REGRESS = null;
  const regCard = $("ob_reg_card");
  if (regCard) regCard.classList.add("hide");
  ["gen_dl", "gen_verify", "gen_save"].forEach(id => $(id).disabled = true);
  ["gen_out", "gen_vres", "gen_check"].forEach(id => $(id).classList.add("hide"));
  $("gen_fn").textContent = "";
}

async function genGenerate() {
  const core = genCore, target = genTarget;
  const body = buildGenParams();
  if (!body.inbound_ids.length) { toast("请至少选择一个入站", "warn"); return; }
  toast("生成中…", "info");
  try {
    let j;
    if (DEMO) {
      await new Promise(r => setTimeout(r, 600));
      j = { filename: `demo-${target}-${body.scenario}-${core}.${core === "mihomo" ? "yaml" : "json"}`,
            content: demoGenConfig(core, target, genSBVer, body.bypass_server), warnings: [] };
      if (body.bypass_server) j.bypass_servers = ["demo.example.com"];
      if (core === "singbox") {
        const o = SB_VERS.find(x => x.v === genSBVer);
        j.core_version = genSBVer;
        j.version_note = o ? o.note : "";
      }
    } else {
      j = await req("/api/export/config", { method: "POST", body });
    }
    genLast = j;
    genLastCore = core;
    // 配置刚生成，顺手验一遍分流：这一步只看规则，不联网、不落盘。
    loadRegress();
    $("gen_out").classList.remove("hide");
    $("gen_out").textContent = j.content;
    $("gen_fn").textContent = j.filename;
    $("gen_dl").disabled = false;
    $("gen_verify").disabled = false;
    $("gen_save").disabled = false;
    // 新配置还没校验过，先清掉上一次的结论，避免张冠李戴
    $("gen_check").classList.add("hide");
    // 版本信息常驻显示，不塞进 toast：用户可能几分钟后才去复制配置，
    // 那时候得还能看出这份 JSON 是给哪个版本写的。
    const vparts = [];
    if (j.core_version) {
      vparts.push(`按 <b>${genCore === "mihomo" ? "mihomo" : "sing-box"} ${escHtml(j.core_version)}</b> 生成` +
        (j.version_note ? ` · <span style="color:var(--warn)">${escHtml(j.version_note)}</span>` : ""));
    }
    // 规则集走镜像时也留一行：这份配置拿到别的网络里能不能拉到规则集，
    // 取决于这个源，事后要看得见（YAML 头注释里也写了，但 JSON 没有注释）。
    if (j.rule_mirror && j.rule_mirror !== "official") {
      vparts.push(`规则集下载源：<b>${escHtml(j.mirror_label || j.rule_mirror)}</b>`);
    }
    // TUN 下这几行规则决定「能不能连上节点」，把实际直连的地址摆出来，
    // 用户不用去几百行配置里翻，也能发现「公网地址没填、直连的是 127.0.0.1」。
    if (j.bypass_servers && j.bypass_servers.length) {
      vparts.push(`节点服务器直连：<b>${escHtml(j.bypass_servers.join("、"))}</b>`);
    }
    // 填了才回显：这是「确认它真的进了产物」的凭据，不是状态栏。
    if (lanDNSValue()) vparts.push(`局域网 DNS：<b>${escHtml(lanDNSValue())}</b>`);
    const vres = $("gen_vres");
    const warns = j.warnings || [];
    if (vparts.length || warns.length) {
      vres.classList.remove("hide");
      let html = vparts.join(" · ");
      // 警告必须留在页面上，不能只靠 toast：toast 三秒就没了，而「哪条自定义
      // 规则被纠正、哪条被跳过」正是用户下载前就得看见的事。看不到提示的人
      // 会带着一条永远不会命中的规则走，然后把时间花在怀疑分流顺序上。
      if (warns.length) {
        html += (html ? "<br>" : "") + warns.map(w => escHtml(w)).join("<br>");
      }
      vres.innerHTML = html;
    } else {
      vres.classList.add("hide");
    }
    // 生成成功说明这个源至少没被拒绝，值得记住
    if (j.rule_mirror && j.rule_mirror !== "official") saveMirrorPref();
    saveLANPref();
    warns.forEach(w => toast(w, "warn"));
    if (!warns.length) toast("生成完成：" + j.filename);
  } catch(e){
    toast(e.message, "err");
    // 失败原因必须**留在页面上**：toast 三秒就没了，而「为什么生成不出来」
    // 往往要读一会儿（例如「mixed 是本地代理协议，导不出客户端节点」）。
    // 顺便把上一份成功结果清掉——否则「用本机内核校验」还会去验旧配置，
    // 用户会以为刚失败的那次其实通过了。
    genLast = null;
    $("gen_out").classList.remove("hide");
    $("gen_out").textContent = "生成失败：" + e.message;
    $("gen_fn").textContent = "";
    $("gen_vres").classList.add("hide");
    $("gen_check").classList.add("hide");
    $("gen_dl").disabled = true;
    $("gen_verify").disabled = true;
    $("gen_save").disabled = true;
  }
}

/* 用面板上装的内核跑官方 check。这是唯一能证明「这份配置真的能加载」的办法，
   比任何静态检查都硬。但它校验的是**本机装的版本**，未必等于刚选的版本，
   所以结果里必须把实际版本打出来，不能让人误以为验的就是客户端那个版本。 */
async function genVerify() {
  if (!genLast) return;
  const core = genLastCore;
  const box = $("gen_check");
  box.classList.remove("hide");
  box.textContent = "校验中…";
  try {
    let j;
    if (DEMO) {
      await new Promise(r => setTimeout(r, 700));
      j = { ok: true, core, version: "sing-box version " + genSBVer + "（演示）", skipped: false, output: "" };
    } else {
      j = await req("/api/export/verify", { method: "POST", body: { core, content: genLast.content } });
    }
    if (j.skipped) {
      box.innerHTML = `<span style="color:var(--warn)">跳过：${escHtml(j.reason || "面板未配置内核")}</span>`;
      return;
    }
    const who = j.version ? `（${escHtml(j.version)}）` : "";
    if (j.ok) {
      box.innerHTML = `<span style="color:var(--ok)">✓ 内核校验通过</span>${who}` +
        ` <span class="muted">· 只验证能否加载，不联网、不校验节点凭据是否有效</span>`;
    } else {
      box.innerHTML = `<span style="color:var(--err)">✗ 内核拒绝这份配置</span>${who}`;
      // 版本冲突要逐字段列出来：内核原话只说「不认识这个字段」，
      // 用户需要知道的是「该把哪个字段换成什么」。
      if (j.problems && j.problems.length) {
        box.innerHTML += j.problems.map(pb =>
          `<div style="margin-top:6px;color:var(--err)">` +
          `<b>${escHtml(pb.field)}</b> 需要 ${escHtml(pb.need)}，这份产物是给 ${escHtml(pb.target)} 写的` +
          `<div class="muted" style="margin-top:2px">改哪里：${escHtml(pb.fix)}</div>` +
          `<div class="muted" style="margin-top:2px">实测读数：${escHtml(pb.reading)}</div></div>`).join("");
      }
      // 有逐字段诊断时不再追加汇总 hint：它是同一批冲突的浓缩版，重复一遍反而糊。
      if (j.hint && !(j.problems && j.problems.length)) {
        box.innerHTML += `<div class="muted" style="margin-top:4px">${escHtml(j.hint)}</div>`;
      }
      $("gen_out").classList.remove("hide");
      $("gen_out").textContent = (genLast.content || "") +
        "\n\n──────── 校验输出 ────────\n" + (j.output || "（无输出）");
    }
  } catch(e){
    box.innerHTML = `<span style="color:var(--err)">校验失败：${escHtml(e.message)}</span>`;
  }
}
function genDownload() {
  if (!genLast) return;
  const blob = new Blob([genLast.content], { type: genLast.content_type || "text/plain" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = genLast.filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
/* 下载规则体检脚本。
   与「用本机内核校验」不是一回事：那个跑的是内核的 -t，只证明配置能被加载；
   这个要在设备上跑，验证的是「这类域名到底走直连还是代理」。 */
async function downloadCheckScript() {
  try {
    const txt = await fetchText("/api/export/healthcheck");
    saveTextFile("tp-check.sh", txt);
  } catch (e) {
    alert("下载体检脚本失败：" + e.message);
  }
}

/* 诊断摘要：先贴到页面上，再尝试写剪贴板。
   面板常用明文 HTTP，navigator.clipboard 在非安全上下文里直接不可用，
   所以「复制不了」不是失败——文本已经展开在下面，用户可以手动全选。 */
async function copyDiagSummary() {
  const out = $("diag_out"), msg = $("diag_msg");
  try {
    const txt = await fetchText("/api/diagnose/summary");
    out.textContent = txt;
    out.classList.remove("hide");
    let ok = false;
    try { await navigator.clipboard.writeText(txt); ok = true; } catch (e) { ok = false; }
    msg.textContent = ok
      ? "已复制到剪贴板（下面这份内容相同，方便核对）"
      : "已展开在下方：浏览器没给剪贴板权限，请手动全选复制";
  } catch (e) {
    msg.textContent = "取诊断摘要失败：" + e.message;
  }
}

function saveTextFile(filename, text) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

function demoGenConfig(core, target, ver, bypass) {
  // 不传时读当前开关：离线演示里「下载已保存配置」也走这里，而它保存时
  // 的开关状态未必等于页面当前状态，所以下面两处调用会显式传值。
  const on = bypass === undefined ? !!$("gen_bypass").checked : !!bypass;
  if (core === "mihomo") return `# Triune Panel 生成 | mihomo | ${target}（演示数据）
${on ? "# 节点服务器直连（避免回环）：demo.example.com\n" : ""}mode: rule
mixed-port: 7890
allow-lan: ${target !== "client"}
tun:
  enable: ${target !== "client"}
  auto-route: true
  dns-hijack:
    - any:53
dns:
  enable: true
  enhanced-mode: fake-ip
proxies:
  - name: demo-hk-user1
    type: vless
    server: demo.example.com
    port: 443
    uuid: a1b2c3d4-1111-2222-3333-444455556666
    tls: true
    udp: true
proxy-groups:
  - name: PROXY
    type: select
    proxies: [Auto, demo-hk-user1]
rule-providers:
  geosite-cn:
    type: http
    behavior: domain
    format: mrs
    url: https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo/geosite/geosite-cn.mrs
rules:
${on ? "  - DOMAIN,demo.example.com,DIRECT\n" : ""}  - RULE-SET,geosite-cn,DIRECT
  - MATCH,PROXY`;

  /* 演示数据也按版本走真实分支，否则用户切到 1.11 看到的仍是 1.14 的写法，
     演示页就失去了「先看一眼长什么样」的意义。 */
  const [maj, min] = String(ver || "1.14").split(".").map(Number);
  const geq = (a, b) => maj > a || (maj === a && min >= b);
  const newDNS = geq(1, 12), noStack = geq(1, 15);
  const dnsServers = newDNS
    ? [{ type: "https", tag: "remote", server: "8.8.8.8", detour: "PROXY" },
       { type: "udp", tag: "local", server: "223.5.5.5", detour: "direct" }]
    : [{ tag: "remote", address: "https://8.8.8.8/dns-query", detour: "PROXY" },
       { tag: "local", address: "223.5.5.5", detour: "direct" }];

  /* 离线演示也要和后端 genMomo 同形：momo 的启动检查按 tag 找入站，
     演示里少了这些字段，用户在 demo.html 里看到的「先长什么样」就是错的。 */
  if (target === "openwrt-momo") {
    const tun = { type: "tun", tag: "tun-in", interface_name: "momo",
      address: ["172.19.0.1/30", "fdfe:dcba:9876::1/126"], auto_route: false };
    if (!noStack) tun.stack = "mixed";
    const momoIn = [
      { type: "direct", tag: "dns-in", listen: "::", listen_port: 1053 },
      { type: "redirect", tag: "redirect-in", listen: "::", listen_port: 7890 },
      { type: "tproxy", tag: "tproxy-in", listen: "::", listen_port: 7891 },
      tun,
      { type: "mixed", tag: "mixed-in", listen: "::", listen_port: 7892 }
    ];
    const momoDNS = {
      servers: dnsServers.concat([{ type: "fakeip", tag: "fake-ip-dns-server",
        inet4_range: "198.18.0.0/15", inet6_range: "fc00::/18" }]),
      rules: [
        { query_type: "HTTPS", action: "reject" },
        ...(on ? [{ domain: ["demo.example.com"], server: "local" }] : []),
        { rule_set: ["geosite-cn"], server: "local" },
        { clash_mode: "direct", server: "local" },
        { clash_mode: "global", server: "fake-ip-dns-server" },
        { query_type: ["A", "AAAA"], server: "fake-ip-dns-server" }
      ],
      final: "remote"
    };
    const momoRoute = {
      rules: [
        { action: "sniff", sniffer: ["http", "tls", "quic", "dns"] },
        { inbound: "dns-in", action: "hijack-dns" },
        { protocol: "dns", action: "hijack-dns" },
        ...(on ? [{ domain: ["demo.example.com"], outbound: "direct" }] : []),
        { rule_set: ["geosite-cn"], outbound: "direct" },
        { ip_cidr: ["192.168.0.0/16", "10.0.0.0/8"], outbound: "direct" }
      ],
      rule_set: [{ type: "remote", tag: "geosite-cn", format: "binary",
        url: "https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-cn.srs",
        download_detour: "direct", update_interval: "86400s" }],
      final: "PROXY",
      auto_detect_interface: true,
      default_domain_resolver: { server: "local" }
    };
    return JSON.stringify({
      log: { level: "info", timestamp: true },
      dns: momoDNS, inbounds: momoIn,
      outbounds: [
        { type: "urltest", tag: "Auto", outbounds: ["demo-hk-user1"],
          url: "http://www.gstatic.com/generate_204", interval: "5m" },
        { type: "selector", tag: "PROXY", outbounds: ["Auto", "demo-hk-user1"], default: "Auto" },
        { type: "vless", tag: "demo-hk-user1", server: "demo.example.com", server_port: 443,
          uuid: "a1b2c3d4-1111-2222-3333-444455556666", tls: { enabled: true } },
        { type: "direct", tag: "direct" }
      ],
      route: momoRoute
    }, null, 2);
  }

  const router = target !== "client";

  const inbounds = [];
  if (router) {
    const tun = { type: "tun", tag: "tun-in", address: ["172.19.0.1/30"], auto_route: true, strict_route: true };
    if (!noStack) tun.stack = "mixed";   // 1.15 起该字段废弃
    inbounds.push(tun);
  }
  inbounds.push({ type: "mixed", tag: "mixed-in", listen: router ? "0.0.0.0" : "127.0.0.1", listen_port: 7890 });

  const route = {
    rules: [
      { protocol: "dns", action: "hijack-dns" },
      ...(on ? [{ domain: ["demo.example.com"], outbound: "direct" }] : []),
      { rule_set: ["geosite-cn"], outbound: "direct" },
      { ip_cidr: ["192.168.0.0/16", "10.0.0.0/8"], outbound: "direct" }
    ],
    rule_set: [{
      type: "remote", tag: "geosite-cn", format: "binary",
      url: "https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-cn.srs",
      download_detour: "direct", update_interval: "86400s"
    }],
    final: "PROXY",
    auto_detect_interface: true
  };
  if (newDNS) route.default_domain_resolver = { server: "local" };

  return JSON.stringify({
    log: { level: "info", timestamp: true },
    dns: { servers: dnsServers, rules: [{ rule_set: ["geosite-cn"], server: "local" }], final: "remote" },
    inbounds,
    outbounds: [
      { type: "urltest", tag: "Auto", outbounds: ["demo-hk-user1"],
        url: "http://www.gstatic.com/generate_204", interval: "5m" },
      { type: "selector", tag: "PROXY", outbounds: ["Auto", "demo-hk-user1"], default: "Auto" },
      { type: "vless", tag: "demo-hk-user1", server: "demo.example.com", server_port: 443,
        uuid: "a1b2c3d4-1111-2222-3333-444455556666", tls: { enabled: true } },
      { type: "direct", tag: "direct" }
    ],
    route
  }, null, 2);
}

/* ================= 规则标签 ================= */
//
// 标签解决的是「同一组规则每次都要重敲一遍」。两种用法：
//   单选：点标签 → 输入框**替换**成该标签内容（换一组规则用）
//   多选：点标签 → **追加**到现有内容后（去重），再点一次取消该标签
//
// 取消时只移除「该标签独有」的行：如果两行也属于其他已选标签，保留。
// 手写行若恰好与标签行相同，取消会一并移除——去重后本来就只有一份，
// 没法区分来源，这一点在标签栏的 title 里写明了。

let RULE_TAGS = [], tagMode = "single", tagActive = new Set();

// dedupeRules 去空行、去首尾空白、去重（保留首次出现的顺序）。
// 内核不会因为重复行报错，只会白跑一遍匹配，所以在这里就清掉。
//
// 入参既接受多行文本也接受数组：applyTag 里会把「已有行」和「标签行」两个
// 数组合并后再过一遍。注意不能一律 String()——数组会被转成逗号连接的一行，
// 结果所有规则挤成一条，内核解析不了还不报错。
function dedupeRules(input) {
  const lines = Array.isArray(input) ? input : String(input || "").split("\n");
  const seen = new Set(), out = [];
  for (const raw of lines) {
    const s = String(raw).trim();
    if (!s || seen.has(s)) continue;
    seen.add(s); out.push(s);
  }
  return out;
}
function setRules(lines) { $("gen_rules").value = lines.join("\n"); }

async function loadRuleTags() {
  try {
    RULE_TAGS = DEMO ? MDB.ruleTags : await req("/api/rule-tags");
  } catch(e) { RULE_TAGS = []; }
  if (!Array.isArray(RULE_TAGS)) RULE_TAGS = [];
  renderRuleTags();
}

function renderRuleTags() {
  const el = $("gen_tags");
  if (!el) return;
  if (!RULE_TAGS.length) {
    el.innerHTML = `<span class="tag-empty">还没有标签，把常用规则存下来下次直接用</span>`;
    return;
  }
  el.innerHTML = RULE_TAGS.map(t => {
    const on = tagActive.has(t.id);
    return `<span class="tag-chip${on ? " on" : ""}" data-act="applyTag" data-args="${escJson([t.id])}"
      title="${escHtml(t.rules)}">
      <span>${escHtml(t.name)}</span><span class="n">${t.count}</span>
      <span class="x" data-act="deleteTag" data-args="${escJson([event,t.id])}" title="删除这个标签">×</span></span>`;
  }).join("");
}

function applyTag(id) {
  const t = RULE_TAGS.find(x => x.id === id);
  if (!t) return;
  const tagLines = dedupeRules(t.rules);
  const cur = dedupeRules($("gen_rules").value);

  if (tagMode === "single") {
    // 单选：替换。点谁就是谁，不 toggle——想换就点另一个。
    setRules(tagLines);
    tagActive = new Set([id]);
  } else if (tagActive.has(id)) {
    tagActive.delete(id);
    // 其他已选标签也含这些行时不能删
    const keep = new Set();
    tagActive.forEach(a => {
      const o = RULE_TAGS.find(x => x.id === a);
      if (o) dedupeRules(o.rules).forEach(l => keep.add(l));
    });
    const drop = new Set(tagLines);
    setRules(cur.filter(l => !drop.has(l) || keep.has(l)));
  } else {
    tagActive.add(id);
    setRules(dedupeRules(cur.concat(tagLines)));
  }
  renderRuleTags();
}

async function deleteTag(ev, id) {
  ev.stopPropagation();
  const t = RULE_TAGS.find(x => x.id === id);
  if (!t) return;
  if (!await ask("删除标签", `确定删除「${t.name}」？已经生成的配置不受影响。`)) return;
  try {
    if (DEMO) MDB.ruleTags = MDB.ruleTags.filter(x => x.id !== id);
    else await req("/api/rule-tags/" + id, { method: "DELETE" });
    tagActive.delete(id);
    toast("已删除标签「" + t.name + "」");
    await loadRuleTags();
  } catch(e){ toast(e.message, "err"); }
}

function openSaveTag() {
  const lines = dedupeRules($("gen_rules").value);
  if (!lines.length) { toast("输入框里还没有规则", "warn"); return; }
  $("st_name").value = "";
  $("st_meta").textContent = `将保存 ${lines.length} 条规则（重复行已去掉）`;
  openModal("mSaveTag");
  setTimeout(() => $("st_name").focus(), 80);
}

async function saveRuleTag() {
  const name = $("st_name").value.trim();
  if (!name) { toast("请输入标签名称", "warn"); return; }
  const rules = dedupeRules($("gen_rules").value).join("\n");
  if (!rules) { toast("输入框里还没有规则", "warn"); return; }
  try {
    if (DEMO) {
      if (MDB.ruleTags.some(t => t.name === name)) throw new Error("同名标签已存在");
      MDB.ruleTags.push({ id: Math.max(0, ...MDB.ruleTags.map(t => t.id)) + 1,
        name, rules, count: rules.split("\n").length, created_at: "2026-11-01 10:00:00" });
    } else {
      await req("/api/rule-tags", { method: "POST", body: { name, rules } });
    }
    closeModal("mSaveTag");
    toast("标签「" + name + "」已保存");
    await loadRuleTags();
  } catch(e){ toast(e.message, "err"); }
}

if ($("tag_mode_seg")) {
  $("tag_mode_seg").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    tagMode = b.dataset.v;
    [...$("tag_mode_seg").children].forEach(x => x.classList.toggle("on", x === b));
    if (tagMode === "single") { tagActive.clear(); renderRuleTags(); }
  });
}

/* ================= 配置管理 ================= */

const TARGET_LABEL = { client: "客户端", "main-router": "主路由", "side-router": "旁路由", "openwrt-momo": "OpenWrt-momo" };
let SAVED_CFGS = [];

function saveBlob(blob, filename) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

async function loadSavedConfigs() {
  try {
    SAVED_CFGS = DEMO ? MDB.savedConfigs : await req("/api/configs");
  } catch(e) { SAVED_CFGS = []; }
  if (!Array.isArray(SAVED_CFGS)) SAVED_CFGS = [];
  renderSavedConfigs();
}

/* 选中的配置 id。放在模块级而不是 DOM 里：表格每次重绘都会重建 checkbox，
   靠 DOM 记状态的话，「选中两份 → 在搜索框敲一个字」就全丢了。 */
let CFG_SEL = new Set();

function cfgFilter(q) {
  return SAVED_CFGS.filter(c => !q ||
    (c.name || "").toLowerCase().includes(q) || (c.note || "").toLowerCase().includes(q));
}

// 当前筛选条件下可见的配置。全选只作用于它——否则搜「家宽」后点全选，
// 会把看不见的那几十份一起删掉。
function cfgVisibleList() {
  return cfgFilter(($("cfg_search").value || "").trim().toLowerCase());
}

function renderCfgBulk() {
  const n = CFG_SEL.size;
  $("cfg_bulk").classList.toggle("hide", n === 0);
  $("cfg_bulk_n").textContent = `已选 ${n} 份`;
}

function renderSavedConfigs() {
  const q = ($("cfg_search").value || "").trim().toLowerCase();
  const list = cfgFilter(q);
  // 已经不存在的 id 不能留在选择集里：否则「已选 5 份」里有两份其实早被删了，
  // 批量删除时还要多报两条失败。
  const alive = new Set(SAVED_CFGS.map(c => c.id));
  for (const id of [...CFG_SEL]) if (!alive.has(id)) CFG_SEL.delete(id);

  $("cfgbody").innerHTML = list.map(c => {
    const kern = c.core === "singbox"
      ? "sing-box" + (c.core_version ? " " + escHtml(c.core_version) : "")
      : "mihomo";
    return `<tr>
      <td class="ta-c"><input type="checkbox" data-act="cfgToggle" data-el="checked" data-args="${escJson([c.id])}"
            ${CFG_SEL.has(c.id) ? "checked " : ""}aria-label="选择 ${escHtml(c.name)}"></td>
      <td><b>${escHtml(c.name)}</b>${driftChipHTML(c)}${c.note ? `<div class="muted" style="font-size:12px">${escHtml(c.note)}</div>` : ""}</td>
      <td>${kern}</td>
      <td>${escHtml(TARGET_LABEL[c.target] || c.target || "—")}</td>
      <td class="mono">${fmtBytes(c.size)}</td>
      <td>${escHtml(c.created_by || "—")}</td>
      <td class="muted">${escHtml(c.updated_at || c.created_at || "")}</td>
      <td><div class="rowact">
        <button class="btn sm" data-act="downloadConfig" data-args="${escJson([c.id])}">下载</button>
        <button class="btn sm" data-act="loadConfigParams" data-args="${escJson([c.id])}"
                title="把这份配置用过的参数带回生成页：内核、目标、入站、规则集都可以重选，改完生成即可覆盖它">调整参数</button>
        <button class="btn sm" data-act="editConfig" data-args="${escJson([c.id])}">改名</button>
        <button class="btn sm danger need-admin" data-act="deleteConfig" data-args="${escJson([c.id])}">删除</button>
      </div></td></tr>`;
  }).join("") || `<tr><td colspan="8" class="empty">还没有保存的配置。到「配置生成」页生成后点「保存配置」。</td></tr>`;

  // 空表在手机上必须放弃 8 列的 min-content 宽度，否则整句被 .tbl-wrap 横向裁掉。
  const cfgTable = $("cfg_table");
  if (cfgTable) cfgTable.classList.toggle("is-empty", list.length === 0);

  const picked = list.filter(c => CFG_SEL.has(c.id)).length;
  const all = $("cfg_all");
  if (all) {
    all.checked = list.length > 0 && picked === list.length;
    // 部分选中时表头显示成「减号」：全空和全选都看不出来还有没选的
    all.indeterminate = picked > 0 && picked < list.length;
    all.disabled = list.length === 0;
  }
  renderCfgBulk();

  $("cfg_count").textContent = SAVED_CFGS.length
    ? `共 ${SAVED_CFGS.length} 份${q ? `，匹配 ${list.length} 份` : ""}（上限 200 份）`
    : "";
}

/* 漂移徽标：这份配置生成之后，面板内置的强制直连 / 代理清单又变了。
   不标出来，用户会一直用着缺规则的旧配置，还以为是「规则没用」。
   unknown = 加字段之前存的记录（没有快照可比），不假装它是最新的。 */
function driftChipHTML(c) {
  const d = c.drift;
  if (!d || !d.stale) return "";
  const txt = d.unknown
    ? "旧版本生成"
    : (d.added_count ? `落后 ${d.added_count} 条`
      : (d.removed_count ? `少 ${d.removed_count} 条` : "生成器已更新"));
  const tip = d.unknown
    ? "这份配置保存时还没记录规则快照，无法判断差在哪，建议用「调整参数」重新生成一次"
    : (d.generator_changed && !d.added_count && !d.removed_count
      ? "内置规则没变，但生成器行为变了（嗅探 / TUN / 规则顺序这类），产物会不一样"
      : "点开看多了 / 少了哪几条内置规则");
  return ` <button class="chip warn" style="border:0;cursor:pointer;vertical-align:middle"
      data-act="showDrift" data-args="${escJson([c.id, c.name])}" title="${escHtml(tip)}">${escHtml(txt)}</button>`;
}

/* 点开看明细。列表里只带计数（快照几十条 × 200 份会把列表撑大），
   具体规则行按需拉一次。 */
async function showDrift(id, name) {
  const body = $("dr_body");
  $("dr_name").textContent = name || "";
  body.innerHTML = `<span class="muted">加载中…</span>`;
  openModal("mDrift");
  try {
    const d = DEMO ? demoDrift() : await req(`/api/configs/${id}/drift`);
    const rows = arr => arr.map(r => `<div class="mono" style="font-size:12px;padding:2px 0">${escHtml(r)}</div>`).join("");
    let html = `<p class="muted" style="margin-bottom:10px">生成于 <b>${escHtml(d.panel_version || "未知版本")}</b>，当前面板 <b>${escHtml(d.current_version || "")}</b>。</p>`;
    if (d.unknown) {
      html += `<p>这份配置保存时还没有规则快照（旧版本存的），因此无法列出差异。<br>
        建议点「调整参数」把这份配置带回生成页（入站与规则集都按原样填好，可以改），生成后覆盖它即可拿到当前版本的规则。</p>`;
    } else if (!d.stale) {
      html += `<p class="muted">内置规则与当前版本一致，没有需要补的条目。</p>`;
    } else {
      if (d.generator_changed) {
        html += `<p>这份配置是旧版生成器产出的：内置规则一条不差，但产物的行为变了
          （嗅探端口、TUN MTU、规则顺序这类不在规则行里的设置）。旧产物的表现可能和新版本
          对不上，用「调整参数」生成一次覆盖它就好。</p>`;
      }
      if ((d.added || []).length) {
        html += `<h4 style="margin:12px 0 6px;font-size:13.5px">当前版本新增 ${d.added.length} 条（你的配置里没有）</h4>${rows(d.added)}`;
      }
      if ((d.removed || []).length) {
        html += `<h4 style="margin:12px 0 6px;font-size:13.5px">当前版本已移除 ${d.removed.length} 条（你的配置里还留着）</h4>${rows(d.removed)}`;
      }
      html += `<p class="muted" style="margin-top:12px">点「调整参数」把参数带回生成页，生成后保存即覆盖这份配置，漂移随即清零。</p>`;
    }
    body.innerHTML = html;
  } catch (e) {
    body.innerHTML = `<p class="muted">取漂移失败：${escHtml(e.message)}</p>`;
  }
}

function demoDrift() {
  return {
    panel_version: "v2.0.7", current_version: "v2.0.9",
    stale: true, unknown: false, added_count: 2, removed_count: 0, generator_changed: false,
    added: ["DOMAIN,ocsp.apple.com,DIRECT", "DOMAIN-SUFFIX,ls.apple.com,DIRECT"],
    removed: []
  };
}

// 表头复选框：只对当前筛选结果生效，语义与「全选」按钮一致。
function cfgSelectAll(on) {
  const list = cfgVisibleList();
  for (const c of list) {
    if (on) CFG_SEL.add(c.id); else CFG_SEL.delete(c.id);
  }
  renderSavedConfigs();
}

function cfgToggle(id, on) {
  if (on) CFG_SEL.add(id); else CFG_SEL.delete(id);
  renderSavedConfigs();
}

function cfgClearSel() {
  CFG_SEL.clear();
  renderSavedConfigs();
}

// 批量删除：一次确认，确认框里列出前五个名字，避免「删了却不知道删的什么」。
async function cfgBatchDelete() {
  const ids = [...CFG_SEL];
  if (!ids.length) return;
  const picked = SAVED_CFGS.filter(c => CFG_SEL.has(c.id));
  const head = picked.slice(0, 5).map(c => `「${c.name}」`).join("、");
  const tail = picked.length > 5 ? ` 等 ${picked.length} 份` : "";
  if (!await ask("删除配置", `确定删除 ${picked.length} 份配置：${head}${tail}。删除后无法恢复。`)) return;
  try {
    if (DEMO) {
      MDB.savedConfigs = MDB.savedConfigs.filter(c => !CFG_SEL.has(c.id));
      SAVED_CFGS = MDB.savedConfigs;
      CFG_SEL.clear();
      toast(`已删除 ${ids.length} 份配置`);
    } else {
      const r = await req("/api/configs/batch-delete", { method: "POST", body: { ids } });
      CFG_SEL.clear();
      const bad = (r.failed || []).length;
      if (bad) toast(`已删除 ${r.deleted} 份，${bad} 份未能删除（可能已被别处删掉）`, "err");
      else toast(`已删除 ${r.deleted} 份配置`);
    }
    await loadSavedConfigs();
  } catch(e){ toast(e.message, "err"); }
}

// 批量打包下载：后端打一个 zip，比连点十几个「下载」可靠得多。
async function cfgBatchDownload() {
  const ids = [...CFG_SEL];
  if (!ids.length) return;
  try {
    if (DEMO) {
      // 示例页没有后端，只能逐个触发；真实实例是一次 zip
      for (const c of SAVED_CFGS.filter(x => CFG_SEL.has(x.id))) {
        let by = true;
        try { by = JSON.parse(c.params || "{}").bypass_server !== false; } catch (_) {}
        saveBlob(new Blob([demoGenConfig(c.core, c.target, c.core_version, by)], { type: "text/plain" }),
          `${c.name}.${c.core === "mihomo" ? "yaml" : "json"}`);
      }
      toast(`示例页逐个下载 ${ids.length} 份；正式实例会打成一份 zip`);
      return;
    }
    const r = await fetch("/api/configs/batch-download", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + TOKEN },
      body: JSON.stringify({ ids })
    });
    if (!r.ok) {
      let msg = "打包下载失败（" + r.status + "）";
      try { const j = await r.json(); if (j.error) msg = j.error; } catch(_) {}
      throw new Error(msg);
    }
    const m = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") || "");
    saveBlob(await r.blob(), m ? m[1] : "configs.zip");
    toast(`已打包 ${ids.length} 份配置`);
  } catch(e){ toast(e.message, "err"); }
}

async function downloadConfig(id) {
  const c = SAVED_CFGS.find(x => x.id === id);
  if (!c) return;
  const ext = c.core === "mihomo" ? "yaml" : "json";
  try {
    if (DEMO) {
      let by = true;
      try { by = JSON.parse(c.params || "{}").bypass_server !== false; } catch (_) {}
      saveBlob(new Blob([demoGenConfig(c.core, c.target, c.core_version, by)], { type: "text/plain" }),
        `${c.name}.${ext}`);
      toast("已开始下载 " + c.name + "." + ext);
      return;
    }
    // 下载接口要带 Bearer，不能直接 location.href（那样会 401 到登录页）
    const r = await fetch(`/api/configs/${id}/download`, {
      headers: { Authorization: "Bearer " + TOKEN }
    });
    if (!r.ok) {
      let msg = "下载失败（" + r.status + "）";
      try { const j = await r.json(); if (j.error) msg = j.error; } catch(_) {}
      throw new Error(msg);
    }
    saveBlob(await r.blob(), `${c.name}.${ext}`);
    toast("已开始下载 " + c.name + "." + ext);
  } catch(e){ toast(e.message, "err"); }
}

async function deleteConfig(id) {
  const c = SAVED_CFGS.find(x => x.id === id);
  if (!c) return;
  if (!await ask("删除配置", `确定删除「${c.name}」？删除后无法恢复。`)) return;
  try {
    if (DEMO) MDB.savedConfigs = MDB.savedConfigs.filter(x => x.id !== id);
    else await req("/api/configs/" + id, { method: "DELETE" });
    toast("已删除「" + c.name + "」");
    await loadSavedConfigs();
  } catch(e){ toast(e.message, "err"); }
}

function editConfig(id) {
  const c = SAVED_CFGS.find(x => x.id === id);
  if (!c) return;
  $("mSaveCfg").dataset.editId = String(id);
  $("sc_title").textContent = "重命名配置";
  $("sc_ok").textContent = "保存";
  $("sc_name").value = c.name;
  $("sc_note").value = c.note || "";
  $("sc_meta").textContent = `${c.core === "singbox" ? "sing-box " + (c.core_version || "") : "mihomo"} · ` +
    `${TARGET_LABEL[c.target] || c.target || "—"} · ${fmtBytes(c.size)} · 保存于 ${c.created_at || ""}`;
  openModal("mSaveCfg");
  setTimeout(() => { $("sc_name").focus(); $("sc_name").select(); }, 80);
}

/* loadConfigParams 把一份已保存配置的参数带回生成页，而不是原样重跑。
   原样重跑的产物和存的那份只差「节点有没有变」，规则一条也改不了——用户想做的是
   「在这份基础上换个场景/加两条规则」，所以这里只负责把参数填回控件，生成仍由
   用户点「生成配置」触发，保存时默认覆盖原条目（也能改名另存）。 */
async function loadConfigParams(id) {
  const c = SAVED_CFGS.find(x => x.id === id);
  if (!c) return;
  let p;
  try { p = JSON.parse(c.params || "{}"); } catch(_) { p = null; }
  if (!p || !Array.isArray(p.inbound_ids) || !p.inbound_ids.length) {
    toast("这份配置没留下生成参数，无法据此调整；只能下载或删除", "err");
    return;
  }
  await loadGen();            // 入站列表、规则集目录、镜像表都要先就位
  applyGenParams(p);
  EDIT_CFG = { id: c.id, name: c.name };
  renderEditChip();
  goto("gen", "generate");
  toast("已载入「" + c.name + "」的参数，改完点「生成配置」");
}

/* applyGenParams 的每一段都对应 generate 页上的一处控件。
   顺序有讲究：先定内核与目标（决定规则集是否可用），再定规则集与规则，
   最后才是开关类，否则内核一换，前面勾的规则集会被「上游没有」清掉。 */
function applyGenParams(p) {
  // 内核
  genCore = p.core === "singbox" ? "singbox" : "mihomo";
  [...$("g_core_seg").children].forEach(x => x.classList.toggle("on", x.dataset.v === genCore));
  // 目标
  genTarget = TARGET_LABEL[p.target] ? p.target : "client";
  [...$("g_target_seg").children].forEach(x => x.classList.toggle("on", x.dataset.v === genTarget));
  syncSBVerVisibility();
  syncGenTargetCore();        // momo 会把内核按规则抬成 sing-box
  genTargetNote();
  if (genCore === "singbox" && p.core_version) {
    if (SB_VERS.some(o => o.v === p.core_version)) { genSBVer = p.core_version; renderSBVerSelect(); }
  }
  // 入站勾选
  const want = new Set((p.inbound_ids || []).map(String));
  $("gen_inbounds").querySelectorAll("input").forEach(i => { i.checked = want.has(i.value); });

  // 规则集：以 sets 为准（场景只是「一次勾一批」的快捷方式）。
  // 老配置没有 sets 时退回按场景复原，不能把用户当初的勾选清成空。
  genChecked = {}; genPolicies = {};
  if (Array.isArray(p.sets) && p.sets.length) {
    genScenario = "";
    p.sets.forEach(sp => {
      genChecked[sp.id] = true;
      if (sp.policy) genPolicies[sp.id] = sp.policy;
    });
    renderSets(); filterSets();
    $("gen_scn_desc").textContent = "";
  } else if (p.scenario && p.scenario !== "custom") {
    applyScenario(p.scenario);
  } else {
    genScenario = "";
    renderSets(); filterSets();
  }

  // 自定义规则与自定义规则集：覆盖写，不是追加——追加会把上一次的残留带进来
  $("gen_rules").value = (p.custom_rules || []).join("\n");
  const box = $("gen_csets");
  box.innerHTML = "";
  (p.custom_sets || []).forEach(x => addCustomSetRow(x.name, x.url, x.behavior, x.policy));

  // 规则集下载源
  const sel = $("gen_mirror");
  if (sel && p.rule_mirror) {
    if ([...sel.options].some(o => o.value === p.rule_mirror)) {
      sel.value = p.rule_mirror;
      if (p.rule_mirror === "custom") $("gen_mirror_prefix").value = p.rule_mirror_prefix || "";
      syncMirrorUI();
    }
  }

  // 开关类
  $("gen_bypass").checked = p.bypass_server !== false;
  $("gen_lan_dns").value = p.lan_dns || "";
  genOptionChanged();         // 上一次的生成结果与校验结论都不再属于当前控件
}

/* 编辑态的可见凭据：不说清楚「现在保存会覆盖谁」，用户不敢按保存。 */
function renderEditChip() {
  const el = $("gen_edit_chip");
  if (!el) return;
  if (!EDIT_CFG) { el.classList.add("hide"); el.innerHTML = ""; return; }
  el.classList.remove("hide");
  el.innerHTML = `正在调整已保存的「<b style="color:var(--text)">${escHtml(EDIT_CFG.name)}</b>」：` +
    `生成后保存会覆盖它 <button class="btn sm ghost" data-act="cancelEditCfg">改为另存</button>`;
}

function cancelEditCfg() {
  EDIT_CFG = null;
  renderEditChip();
  toast("已取消覆盖，本次保存会新建一份");
}

/* ---- 保存当前生成结果 ---- */

function defaultConfigName() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const core = genCore === "singbox" ? "singbox" + genSBVer : "mihomo";
  return `${TARGET_LABEL[genTarget] || genTarget}-${core}-${mm}${dd}`;
}

function openSaveConfig() {
  if (!genLast) return;
  $("mSaveCfg").dataset.editId = "";
  const edit = EDIT_CFG;
  $("sc_title").textContent = edit ? "覆盖保存" : "保存配置";
  $("sc_ok").textContent = edit ? "覆盖" : "保存";
  $("sc_name").value = edit ? edit.name : defaultConfigName();
  $("sc_note").value = "";
  const c = genLast.content || "";
  const lines = (c.match(/\n/g) || []).length + 1;
  $("sc_meta").textContent =
    `${genCore === "singbox" ? "sing-box " + genSBVer : "mihomo"} · ` +
    `${TARGET_LABEL[genTarget] || genTarget} · ${fmtBytes(c.length)} · ${lines} 行` +
    (edit ? ` · 将覆盖「${edit.name}」` : "");
  openModal("mSaveCfg");
  setTimeout(() => { $("sc_name").focus(); $("sc_name").select(); }, 80);
}

async function submitSaveConfig() {
  const name = $("sc_name").value.trim();
  if (!name) { toast("请输入名称", "warn"); return; }
  const note = $("sc_note").value.trim();
  const editId = $("mSaveCfg").dataset.editId;

  try {
    if (editId) {
      if (DEMO) {
        const c = MDB.savedConfigs.find(x => x.id === +editId);
        if (c) { c.name = name; c.note = note; c.updated_at = "2026-11-01 10:20:00"; }
      } else {
        await req("/api/configs/" + editId, { method: "PUT", body: { name, note } });
      }
      closeModal("mSaveCfg");
      toast("已更新");
      await loadSavedConfigs();
      return;
    }

    if (!genLast) { toast("先生成配置", "warn"); return; }

    // 覆盖保存：同一份配置在原有 id 上更新内容与参数，不新增条目。
    // 这条路径替代了原来那个「按原参数原样重跑」的重新生成。
    if (EDIT_CFG) {
      const params = JSON.stringify(buildGenParams());
      const body = {
        name, params, content: genLast.content,
        core: genCore, target: genTarget, scenario: genScenario || "custom",
        core_version: genCore === "singbox" ? genSBVer : ""
      };
      if (note) body.note = note;
      if (DEMO) {
        const c = MDB.savedConfigs.find(x => x.id === EDIT_CFG.id);
        if (c) {
          c.name = name; c.params = params; c.content = genLast.content;
          c.size = genLast.content.length; c.core_version = body.core_version;
          c.core = body.core; c.target = body.target; c.scenario = body.scenario;
          c.updated_at = "2026-11-01 10:30:00";
        }
      } else {
        await req("/api/configs/" + EDIT_CFG.id, { method: "PUT", body });
      }
      const was = EDIT_CFG.name;
      EDIT_CFG = null;
      renderEditChip();
      closeModal("mSaveCfg");
      if (CURRENT !== "gen") goto("gen", "saved");
      else setVSect("gen", "saved", true);
      toast("已覆盖「" + was + "」");
      await loadSavedConfigs();
      return;
    }

    const params = JSON.stringify(buildGenParams());
    const body = {
      name, note,
      core: genCore,
      core_version: genCore === "singbox" ? genSBVer : "",
      target: genTarget,
      scenario: genScenario || "custom",
      params,
      content: genLast.content
    };
    if (DEMO) {
      MDB.savedConfigs.unshift({
        id: Math.max(0, ...MDB.savedConfigs.map(x => x.id)) + 1,
        name, note, core: body.core, core_version: body.core_version,
        target: body.target, scenario: body.scenario, params,
        content: body.content, size: body.content.length,
        hash: "demo", created_by: ME.user || "admin",
        created_at: "2026-11-01 10:20:00", updated_at: "2026-11-01 10:20:00"
      });
    } else {
      await req("/api/configs", { method: "POST", body });
    }
    closeModal("mSaveCfg");
    // 保存完直接落到「已保存」段：用户下一步一定是确认它在那儿、或者点下载。
    // 原来要自己再点一次侧栏的「配置管理」，切过去还得重新找。
    if (CURRENT !== "gen") goto("gen", "saved");
    else setVSect("gen", "saved", true);
    toast("已保存");
    await loadSavedConfigs();
  } catch(e){ toast(e.message, "err"); }
}

/* ---- 用户弹窗 ---- */
async function openClientModal(id) {
  $("cltitle").textContent = id ? "编辑用户" : "新增用户";
  $("cl_name").dataset.editing = id || "";
  const inbs = await req("/api/inbounds").catch(() => []);
  let sel = [], vals = { name:"", cred:"", quota:0, exp:"" };
  if (id) {
    const all = await req("/api/clients");
    const x = all.find(v => v.client.id === id);
    if (x) { sel = x.inbound_ids || [];
      vals = { name:x.client.name, cred:x.client.credential, quota:x.client.quota_gb||0, exp:x.client.expires_at ? fmtLocalDT(x.client.expires_at) : "" }; }
  }
  $("cl_inbs").innerHTML = inbs.length ? inbs.map(i =>
    `<label><input type="checkbox" value="${i.id}" ${sel.includes(i.id)?"checked":""}> ${i.name} <span class="muted">(${i.core}:${i.port})</span></label>`).join("")
    : '<span class="muted">暂无入站，请先创建入站</span>';
  $("cl_name").value = vals.name; $("cl_cred").value = vals.cred;
  $("cl_quota").value = vals.quota; $("cl_exp").value = vals.exp;
  openModal("mClient");
  setTimeout(() => $("cl_name").focus(), 120);
}
function fmtLocalDT(iso){ return iso ? iso.slice(0,16) : ""; }
async function saveClient() {
  const ids = [...document.querySelectorAll("#cl_inbs input:checked")].map(i => +i.value);
  const exp = $("cl_exp").value ? new Date($("cl_exp").value).toISOString() : null;
  const editing = $("cl_name").dataset.editing;
  try {
    if (editing) {
      const all = await req("/api/clients");
      const x = all.find(v => v.client.id === +editing);
      const c = x.client;
      c.name = $("cl_name").value; c.credential = $("cl_cred").value;
      c.quota_gb = +$("cl_quota").value || 0; c.expires_at = exp;
      await req("/api/clients/" + editing, { method:"PUT", body:c });
      await req("/api/clients/" + editing + "/inbounds", { method:"PUT", body:{ inbound_ids:ids } });
      toast("用户已更新");
    } else {
      await req("/api/clients", { method:"POST", body:{ name:$("cl_name").value, credential:$("cl_cred").value, quota_gb:+$("cl_quota").value||0, expires_at:exp, inbound_ids:ids } });
      toast("用户已创建");
    }
    closeModal("mClient"); loadClients();
  } catch (e) { toast(e.message, "err"); }
}
async function genUuid(){ try { const j = await req("/api/tools/uuid"); $("cl_cred").value = j.uuid; } catch(e){ toast(e.message,"err"); } }
async function toggleClient(id, en) {
  try { const all = await req("/api/clients"); const x = all.find(v=>v.client.id===id);
    const c = x.client; c.enabled = en;
    await req("/api/clients/"+id, { method:"PUT", body:c });
    toast(en ? "用户已启用" : "用户已停用", en ? "ok" : "warn");
    toast("开关变更需「应用配置」后才影响内核", "info");
  } catch(e){ toast(e.message,"err"); }
}
async function delClient(id) {
  if (!(await ask("删除用户", "删除后该用户的订阅立即失效（运行配置在下次应用后更新）。确定删除？"))) return;
  try { await req("/api/clients/"+id, { method:"DELETE" }); toast("已删除"); loadClients(); } catch(e){ toast(e.message,"err"); }
}
/* ---- 订阅链接的唯一出处 ----
   链接必须能被别人在别的机器上打开，所以主机名不能取 location.host：
   用 127.0.0.1 / 内网 IP 打开面板时，location.host 拼出来的链接只有本机能用，
   而界面此前不告诉用户这件事。主名取「偏好与安全 → 节点公开地址」，
   那里留空才回退到当前访问地址。
   端口：订阅端点挂在面板端口上，public_host 只填域名时要补上当前端口，
   否则发出去的链接会打到 80/443。 */
function subHost() {
  const ph = String(IB_ADDR.public_host || "").trim();
  if (!ph) return location.host;
  if (/:\d+$/.test(ph) || /^\[.*\]$/.test(ph)) return ph;   // 已带端口 / IPv6 字面量
  return location.port ? ph + ":" + location.port : ph;
}
function subURL(token, fmt) {
  const q = fmt ? "?target=" + fmt : "";
  return location.protocol + "//" + subHost() + "/sub/" + token + q;
}
/* 只有本机能用：与后端 isLoopbackHost 同一判定口径（空 / localhost / 127.0.0.0/8 / ::1 / 0.0.0.0）。 */
function subHostIsLocal() {
  const h = subHost().replace(/^\[|\]$/g, "");
  const host = h.replace(/:\d+$/, "");
  if (!host) return true;
  if (host.toLowerCase() === "localhost") return true;
  if (/^127\./.test(host) || host === "0.0.0.0" || host === "::1" || host === "::") return true;
  return false;
}
const SUB_FMT_LABEL = { "": "通用（base64 链接列表）", clash: "Clash / mihomo（YAML）", singbox: "sing-box（outbounds JSON）" };
function copySub(token, fmt) {
  const url = subURL(token, fmt);
  (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject())
    .then(() => toast("已复制：" + (SUB_FMT_LABEL[fmt || ""] || "通用")))
    .catch(() => viewContent("订阅链接（" + (SUB_FMT_LABEL[fmt || ""] || "通用") + "）", url));
}
/* 提示里给出口，不给解释：链接为什么只有本机能用是设置项的问题，直接跳过去改。 */
function gotoPublicHost() {
  const el = $("s_host");
  if (el) {
    el.scrollIntoView({ block: "center" });
    el.focus();
    toast("在这填面板的对外地址，订阅链接会立刻跟着变", "info");
  }
}
/* 凭据在表格里只显示前 14 位，手机上没有 hover 看不到完整值；
   收进「更多」提供一个显式复制入口，不额外占用默认行动作位。 */
function copyCred(text) {
  (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject())
    .then(() => toast("凭据已复制"))
    .catch(() => viewContent("用户凭据", text));
}

/* ---- 二维码分享 ---- */
let QR_LINKS = [], QR_IDX = 0;
function showQRModal(links, title) {
  QR_LINKS = (links || []).filter(Boolean);
  if (!QR_LINKS.length) { toast("没有可生成二维码的链接", "err"); return; }
  $("qr_name").textContent = title || "";
  QR_IDX = 0;
  if (QR_LINKS.length > 1) {
    $("qr_list").innerHTML = QR_LINKS.map((l, i) => {
      let name = ("节点 " + (i + 1));
      try { name = decodeURIComponent((l.split("#")[1] || name)).slice(0, 24); } catch (e) {}
      return `<button class="btn sm${i === 0 ? " primary" : ""}" data-act="qrPick" data-args="${escJson([i])}" data-el="1">${name}</button>`;
    }).join("");
  } else $("qr_list").innerHTML = "";
  qrRender();
  openModal("mQR");
}
function qrPick(i, btn) {
  QR_IDX = i;
  document.querySelectorAll("#qr_list .btn").forEach(b => b.classList.remove("primary"));
  if (btn) btn.classList.add("primary");
  qrRender();
}
function qrRender() {
  const text = QR_LINKS[QR_IDX] || "";
  $("qr_hint").textContent = text;
  const cv = $("qr_canvas");
  const ctx = cv.getContext("2d");
  try {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount(), size = 264, cell = Math.floor(size / n);
    const off = Math.floor((size - cell * n) / 2);
    cv.width = cv.height = size;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "#111";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
      if (qr.isDark(r, c)) ctx.fillRect(off + c * cell, off + r * cell, cell, cell);
  } catch (e) {
    cv.width = cv.height = 264;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 264, 264);
    $("qr_hint").textContent = "链接过长无法生成二维码，请使用「复制链接」：" + text;
  }
}
function qrDownload() {
  const a = document.createElement("a");
  a.href = $("qr_canvas").toDataURL("image/png");
  a.download = "node-qr-" + (QR_IDX + 1) + ".png";
  document.body.appendChild(a); a.click(); a.remove();
  toast("二维码已保存");
}
function qrCopy() {
  const text = QR_LINKS[QR_IDX] || "";
  (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject())
    .then(() => toast("链接已复制"))
    .catch(() => viewContent("节点链接", text));
}
// 用户订阅二维码：真实模式扫订阅链接（App 内自动拉取全部节点）；演示模式给示例节点
function userQRSub(token, name) {
  if (DEMO) return showQRModal(
    ["vless://a1b2c3d4-1111-2222-3333-444455556666@demo.example.com:443?security=reality&sni=www.apple.com&pbk=demo-pubkey&sid=ab12&fp=chrome#" + name],
    name + "（演示节点）");
  /* 二维码里必须是「手机能拉到」的地址，和单元格显示同一个口径：
     用 location.origin 在 127.0.0.1 打开时，扫出来的码只有本机能用。 */
  showQRModal([subURL(token)], name + " 的订阅");
}

async function exportInboundQR() {
  try {
    const text = await exportLinks();
    $("ex_links").value = text;
    const lines = text.split("\n").map(s => s.trim()).filter(s => s && !s.startsWith("#"));
    showQRModal(lines, $("ex_name").textContent);
  } catch (e) { toast(e.message, "err"); }
}

/* ---- 订阅令牌重置 ---- */
async function resetSubToken(id) {
  if (!(await ask("重置订阅令牌", "该用户当前订阅链接将立即失效（客户端会拉取失败），需要把新链接重新发给用户。确定重置？"))) return;
  try {
    await req("/api/clients/" + id + "/reset-token", { method: "POST" });
    toast("订阅令牌已重置，旧链接已失效", "warn");
    loadClients();
  } catch (e) { toast(e.message, "err"); }
}

/* ---- 入站自检 ---- */
let CK_ID = null;
function openCheckModal(id) { CK_ID = id; $("ck_body").innerHTML = '<span class="muted">检测中…</span>'; openModal("mCheck"); checkInboundRun(); }
async function checkInboundRun() {
  if (!CK_ID) return;
  $("ck_body").innerHTML = '<span class="muted">检测中…</span>';
  try {
    const j = await req("/api/inbounds/" + CK_ID + "/check");
    $("ck_name").textContent = (j.inbound || {}).name || "";
    $("ck_body").innerHTML = (j.checks || []).map(c =>
      `<div style="display:flex;gap:9px;padding:8px 0;border-bottom:1px solid var(--line)">
        <span style="flex:none">${c.ok ? (c.warn ? "🟡" : "🟢") : "🔴"}</span>
        <div style="min-width:0"><b style="font-size:13.5px">${c.name}</b>
        <div class="muted" style="font-size:12.5px;margin-top:2px;word-break:break-all">${c.detail}</div></div></div>`).join("") +
      `<div style="margin-top:10px;font-weight:600;color:${j.all_ok ? "var(--ok)" : "var(--warn)"}">${j.all_ok ? "✓ 全部通过" : "存在未通过项，请按提示处理"}</div>`;
  } catch (e) {
    $("ck_body").innerHTML = `<span style="color:var(--err)">检测失败: ${e.message}</span>`;
  }
}

/* ---- 配置 diff ---- */
function escHtml(s) { return (s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
async function showDiff() {
  const core = $("ap_core").value;
  try {
    const j = await req("/api/config/diff", { method: "POST", body: { core } });
    const stat = j.old_missing
      ? "尚无运行中的配置文件，应用后将全部新建"
      : `共 ${j.changed} 行变更` + (j.changed === 0 ? " —— 当前已是最新，无需应用" : "");
    const pre = apResult("变更对比 · " + core, stat);
    $("ap_detail").open = true;
    $("ap_detail_sum").textContent = "变更行（+ 新增 / − 删除 / 未变）";
    pre.innerHTML = (j.diff || []).map(o => {
      if (o.op === "+") return `<span style="color:var(--ok)">+ ${escHtml(o.text)}</span>`;
      if (o.op === "-") return `<span style="color:var(--err)">- ${escHtml(o.text)}</span>`;
      return `<span style="opacity:.5">  ${escHtml(o.text)}</span>`;
    }).join("\n");
  } catch (e) { toast(e.message, "err"); }
}

/* ---- 订阅 URL 聚合 ---- */
async function importSubURL() {
  const url = $("iu_url").value.trim();
  if (!url) { toast("请填写订阅 URL", "err"); return; }
  try {
    const j = await req("/api/external-nodes/import-url", { method: "POST", body: { url, prefix: $("iu_prefix").value.trim() } });
    const ok = (j.created || []).length, sk = (j.skipped || []).length;
    $("iumsg").innerHTML =
      (j.created || []).map(s => `<div style="color:var(--ok)">✓ ${s}</div>`).join("") +
      (j.skipped || []).map(s => `<div class="muted">= ${s}</div>`).join("") +
      (j.failed || []).map(s => `<div style="color:var(--err)">✕ ${s}</div>`).join("") +
      (j.parse_errors || []).map(s => `<div style="color:var(--err)">✕ 解析失败: ${s}</div>`).join("");
    if (ok) { toast(`已导入 ${ok} 个外部节点`); loadExternal(); }
    else if (sk) toast(`无新增节点（${sk} 个已存在）`, "info");
  } catch (e) { toast(e.message, "err"); }
}

/* ---- 入站弹窗 ---- */
/* ---- 入站规格矩阵（与各内核渲染器的支持范围保持同步）---- */
const IB_SPECS = {
  singbox: { protocols:["vless","vmess","trojan","shadowsocks","hysteria2","tuic","anytls","mixed","socks","http","direct"],
             transports:["tcp","ws","grpc","h2","httpupgrade","quic"], tls:["none","tls","reality"] },
  xray:    { protocols:["vless","vmess","trojan","shadowsocks","socks","http","dokodemo-door","wireguard"],
             transports:["tcp","ws","grpc","httpupgrade","xhttp","kcp"], tls:["none","tls","reality"] },
  mihomo:  { protocols:["mixed","socks","http","shadowsocks","vmess","trojan","tuic","hysteria2"],
             transports:["tcp"], tls:["none","tls"] }
};
const IB_PROTO_LABEL = {
  vless:"VLESS（推荐，配 Reality 免域名）", vmess:"VMess", trojan:"Trojan（需域名+证书）",
  shadowsocks:"Shadowsocks（单密码共享）", hysteria2:"Hysteria2（QUIC/UDP，弱网快）",
  tuic:"TUIC（QUIC/UDP 低延迟）", anytls:"AnyTLS（新协议）",
  mixed:"Mixed（HTTP+SOCKS 本机代理）", socks:"SOCKS5（本机代理/多用户）",
  http:"HTTP 代理（本机/多用户）", "dokodemo-door":"dokodemo-door（端口转发）",
  direct:"direct（端口转发，sing-box）", wireguard:"WireGuard（原始参数透传）"
};
const IB_PROTO_HINT = {
  vless:"最常用组合：Reality 传输 + 443 端口，无需域名和证书，客户端伪装成访问真实网站。",
  vmess:"老牌协议；明文传输易被识别，建议配 WS+TLS 使用。",
  trojan:"密码认证 + 标准 TLS 流量，必须有域名和证书（可在下方填入，或用面板 ACME 签发）。",
  shadowsocks:"对称加密；注意多用户共享同一端口和加密方法。",
  hysteria2:"基于 QUIC（UDP 端口），高丢包/移动网络下速度优势明显；确保防火墙/安全组放行的是 UDP。",
  tuic:"基于 QUIC（UDP 端口），低延迟；确保放行 UDP。",
  anytls:"TLS 伪装的新一代协议，仅 sing-box 支持。",
  mixed:"给本机或局域网设备用的混合代理端口，公网机器建议配合强密码。",
  socks:"本机 SOCKS5 代理端口；多用户时每行一个「用户名:密码」。",
  http:"本机 HTTP 代理端口；多用户时每行一个「用户名:密码」。",
  "dokodemo-door":"端口转发：把本机端口原样转到目标地址，不需要用户与订阅。",
  direct:"端口转发（sing-box 的 direct 入站）：把本机端口转到目标地址。",
  wireguard:"WireGuard 入站参数（secretKey / peers）以原始 settings 透传，只支持 xray。"
};
const IB_PORT_DEFAULT = { vless:443, vmess:10086, trojan:443, shadowsocks:8388,
  hysteria2:36712, tuic:443, anytls:443, mixed:2080, socks:1080, http:8080,
  "dokodemo-door":9000, direct:9000, wireguard:51820 };

// ---- 兼容内核（mihomo）可见性 ----
// mihomo 的协议是 sing-box 的真子集且缺 vless / reality，选它是纯降级，
// 所以默认不出现在「新建入站」和「切换目标」里。但两件事必须守住：
//   1. 已存在的 mihomo 入站要能在下拉里看到自己 —— 否则 select 赋不上值会
//      静默回落成第一项，用户点保存就把内核换了，界面上毫无提示；
//   2. 开关改了要立刻生效，不必刷新页面。
let __compatCore = null;           // null = 还不知道，首用时去拉
async function compatCoreEnabled() {
  if (__compatCore !== null) return __compatCore;
  try {
    const j = await req("/api/settings");
    __compatCore = j.show_compat_core === "1";
  } catch (e) { __compatCore = false; }
  return __compatCore;
}
async function saveCompatCore(on) {
  try {
    await req("/api/settings", { method:"PUT", body:{ show_compat_core: on ? "1" : "0" } });
    __compatCore = on;
    toast(on ? "已显示 mihomo：新建入站时可选" : "已隐藏 mihomo：新建入站只提供 sing-box / xray");
  } catch (e) {
    $("s_compat").checked = !on;   // 存不上就把勾退回去，别让界面撒谎
    toast(e.message, "err");
  }
}
function coreChoices(allowMihomo) {
  return allowMihomo ? ["singbox", "xray", "mihomo"] : ["singbox", "xray"];
}
// fillCoreSelect 重建选项并尽量保住当前值
function fillCoreSelect(el, allowMihomo) {
  const cur = el.value;
  el.innerHTML = coreChoices(allowMihomo).map(v => `<option value="${v}">${v}</option>`).join("");
  if (cur && coreChoices(allowMihomo).includes(cur)) el.value = cur;
}

function ibSpec() { return IB_SPECS[$("ib_core").value] || IB_SPECS.singbox; }
function ibProto() { return $("ib_protocol").value; }
function ibGetSettings() { try { return JSON.parse($("ib_settings").value||"{}") || {}; } catch(e){ return {}; } }
function ibPutSettings(s) { $("ib_settings").value = JSON.stringify(s, null, 2); }

function ibRecommendedTLS(core, proto) {
  if (proto==="trojan"||proto==="hysteria2"||proto==="tuic"||proto==="anytls") return "tls";
  if (proto==="vless") return IB_SPECS[core].tls.includes("reality") ? "reality" : "none";
  return "none";
}

// ibFillSelects 按内核刷新 协议/传输/TLS 三个下拉的可选项
function ibFillSelects() {
  const sp = ibSpec();
  $("ib_protocol").innerHTML = sp.protocols.map(p=>`<option value="${p}">${IB_PROTO_LABEL[p]||p}</option>`).join("");
  $("ib_transport").innerHTML = sp.transports.map(t=>`<option>${t}</option>`).join("");
  $("ib_tls").innerHTML = sp.tls.map(t=>`<option>${t}</option>`).join("");
}

// ibOnCore 内核切换：保留仍受支持的协议/传输/TLS，否则换成推荐值，再联动动态字段
function ibOnCore(keepProto) {
  const sp = ibSpec();
  const cur = { proto: ibProto(), tr: $("ib_transport").value, tls: $("ib_tls").value };
  ibFillSelects();
  $("ib_protocol").value = sp.protocols.includes(cur.proto) ? cur.proto : sp.protocols[0];
  $("ib_transport").value = sp.transports.includes(cur.tr) ? cur.tr : "tcp";
  $("ib_tls").value = sp.tls.includes(cur.tls) ? cur.tls : ibRecommendedTLS($("ib_core").value, ibProto());
  if (!keepProto) ibSuggestNamePort();
  ibDynamic(true);
}

function ibOnProto() {
  // 协议切换：重置为该协议推荐的 TLS，端口重推
  $("ib_tls").value = ibRecommendedTLS($("ib_core").value, ibProto());
  ibSuggestNamePort();
  ibDynamic(true);
}

// ibOnTLS 切换 TLS：清掉不再适用的键；新建入站切到 Reality 时把短 ID 补上。
// 只有「新建」才补：编辑已有入站时，空的 shortIds 可能是用户有意为之
// （客户端确实不带短 ID），自动填进去会把在用的配置改掉。
function ibOnTLS() {
  const tls = $("ib_tls").value;
  const editing = !!$("ib_name").dataset.editing;
  if (tls === "reality" && !editing) {
    const s = ibGetSettings();
    const cur = Array.isArray(s.short_ids) ? s.short_ids.join("") : String(s.short_ids || s.short_id || "");
    if (!cur.trim()) {
      Object.assign(s, realityDefaultSettings());
      ibPutSettings(s);
    }
  }
  ibDynamic(true);
}

// ibSuggestNamePort 自动名称与推荐端口（端口冲突自动顺延）
function ibSuggestNamePort() {
  const used = new Set((window.__ibAll||[]).map(i=>+i.port));
  let port = IB_PORT_DEFAULT[ibProto()] || 8443;
  while (used.has(port)) port++;
  $("ib_port").value = port;
  const tls = $("ib_tls").value;
  const suffix = tls==="reality" ? "-reality" : tls==="tls" ? "-tls" : $("ib_transport").value==="ws" ? "-ws" : "";
  if (!$("ib_name").value || $("ib_name").dataset.auto === "1")
    $("ib_name").value = ibProto() + suffix + "-" + port;
  $("ib_name").dataset.auto = "1";
}

/* 入站表单的下拉候选：能选就不让人手打，手打一定会打错大小写和分隔符 */
const IB_ALPN = [["", "不指定（内核默认）"], ["h2,http/1.1", "h2 + http/1.1"], ["http/1.1", "http/1.1"], ["h2", "h2"], ["h3", "h3"]];
const IB_SS_METHODS = [
  ["aes-256-gcm", "aes-256-gcm（默认）"], ["aes-128-gcm", "aes-128-gcm"],
  ["chacha20-ietf-poly1305", "chacha20-ietf-poly1305"],
  ["2022-blake3-aes-256-gcm", "2022-blake3-aes-256-gcm（多用户）"],
  ["2022-blake3-aes-128-gcm", "2022-blake3-aes-128-gcm"],
  ["2022-blake3-chacha20-poly1305", "2022-blake3-chacha20-poly1305"],
  ["none", "none（不加密，仅内网）"]
];
const IB_SS_NET = [["tcp,udp", "TCP + UDP（默认）"], ["tcp", "仅 TCP"], ["udp", "仅 UDP"]];
/* Reality 握手目标候选。
   刻意不只用那几张大站：dest 的「快」取决于本机到它的网络路径，同一个机房到
   Apple/Microsoft 慢、到游戏/零售 CDN 快是很常见的。列表按行业与地区分散，
   覆盖北美 / 欧洲 / 日本，含流媒体、游戏、SaaS、电商、汽车、新闻、航天、开发者站。
   真实选择仍由「目标择优」实测决定——这里只是给它一批更值得测的候选。 */
const IB_HANDSHAKE_SITES = [
  // 最早的一批（连通性最稳，作为基准）
  "www.apple.com", "www.microsoft.com", "www.cloudflare.com",
  "addons.mozilla.org", "www.bing.com", "www.yahoo.com", "www.samsung.com",
  "gateway.icloud.com", "www.nvidia.com", "www.amd.com", "www.lovelive-anime.jp",
  // 流媒体 / 游戏（CDN 分布密集，亚洲机房常比办公站快）
  "www.spotify.com", "www.twitch.tv", "store.steampowered.com",
  "www.playstation.com", "www.nintendo.com",
  // SaaS / 开发者（TLS 1.3 + H2 齐全）
  "www.salesforce.com", "www.jetbrains.com", "www.atlassian.com",
  // 电商 / 零售（各地区本地化 CDN）
  "www.shopify.com", "www.etsy.com", "www.ikea.com", "www.uniqlo.com",
  // 汽车 / 出行
  "www.tesla.com", "www.bmw.com", "www.toyota.com",
  "www.airbnb.com", "www.booking.com",
  // 新闻 / 航天 / 创意
  "www.bbc.co.uk", "www.reuters.com", "www.nasa.gov", "www.adobe.com",
];
/* spiderX 没有「正确值」这回事：它只是握手成功后客户端去目标站点上「爬」的路径，
   用来模仿真实浏览。固定填 / 是最常见的默认值，也正好是最好认的指纹，
   所以新建时直接给一串随机的——想手填就在输入框里改。 */
function realityRandSpider() {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return "/" + Array.from(b, x => chars[x % chars.length]).join("");
}

/* 新建 Reality 入站的默认短 ID 与 spiderX（参考 3x-ui 的做法）。
   为什么不留空：
     - 留空时 xray 的 shortIds 就是 [""]，等于放行「不带短 ID」的客户端——
       新建入站默认开这个口子没有道理，要留空可以自己删掉；
     - 给多个是为了轮换：一个客户端分一个，泄了只换那一个，不用全员重发配置；
     - 长度都取偶数（8 或 16 个十六进制字符）：xray 只认十六进制、且必须成对。 */
function realityRandHex(bytes) {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
}
function realityDefaultSettings() {
  return { short_ids: [realityRandHex(8), realityRandHex(8), realityRandHex(4)], spider_x: realityRandSpider() };
}

// ibDynamic 按协议/传输/TLS 渲染需要的动态字段；表单值写回 settings
function ibDynamic(userTriggered) {
  const core = $("ib_core").value, proto = ibProto(), tr = $("ib_transport").value, tls = $("ib_tls").value;
  // 兼容内核提示：让人在选的时候就看见代价，而不是建完发现没有 vless
  const cw = $("ib_core_warn");
  if (cw) {
    let warn = "";
    if (core === "mihomo") {
      warn = "mihomo 是兼容内核：不支持 vless / reality / anytls，建议改用 sing-box";
    }
    // 没装内核时也要在选的时候就看见：保存能成功，但「应用配置」必然失败。
    // OV.cores 为空（状态还没拉到）时不下结论，避免冤枉一个其实装好的内核。
    if ((OV.cores || []).length && !coreInstalled(core)) {
      warn = (warn ? warn + "；" : "") + core + ` 还没有安装：保存没问题，但应用配置会失败，先到「${navPath("ops")} → 组件更新」安装`;
    }
    if (warn) { cw.textContent = warn; cw.classList.remove("hide"); }
    else { cw.textContent = ""; cw.classList.add("hide"); }
  }
  let s = ibGetSettings();
  if (userTriggered) {
    // 切换走后清理不再适用的键，避免残留脏配置
    const pathTr = ["ws","h2","httpupgrade","xhttp"];
    if (!pathTr.includes(tr)) { delete s.path; delete s.ws_host; }
    if (tr !== "grpc") delete s.service_name;
    if (tr !== "xhttp") delete s.xhttp_mode;
    if (tr !== "kcp") { delete s.kcp_seed; delete s.kcp_header; }
    if (tr !== "quic") { delete s.quic_security; delete s.quic_key; delete s.quic_header; }
    if (tr !== "tcp") delete s.accept_proxy_protocol;
    if (!["socks","http"].includes(proto)) { delete s.account_auth; delete s.udp; }
    if (!["dokodemo-door","direct"].includes(proto)) { delete s.dd_address; delete s.dd_port; delete s.dd_network; delete s.dd_follow_redirect; }
    if (tls !== "tls") { delete s.server_name; delete s.certificate_path; delete s.key_path; delete s.alpn; delete s.certificate_pem; delete s.key_pem; }
    if (tls !== "reality") { delete s.handshake_server; delete s.handshake_port; delete s.server_names; delete s.private_key; delete s.pbk; delete s.short_id; delete s.short_ids; delete s.spider_x; delete s.max_time_diff; }
    if (proto !== "shadowsocks") { delete s.method; delete s.ss_network; }
    if (proto !== "vless") delete s.flow;
  }
  const esc = v => String(v == null ? "" : v).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;");
  const sel = (id, pairs, cur) => `<select id="${id}" class="input">` + pairs.map(([v,n]) =>
    `<option value="${esc(v)}"${String(cur||"")===v?" selected":""}>${n}</option>`).join("") + `</select>`;
  let rows = "";

  // ---- 传输层 ----
  // ws / h2 / httpupgrade / xhttp 都用 path + Host，只是内核里叫法不同
  if (["ws","h2","httpupgrade","xhttp"].includes(tr)) {
    const def = s.path || (tr === "ws" ? ("/ws-" + Math.random().toString(36).slice(2,6)) : "/");
    rows += `<div><label>${tr === "ws" ? "WS 路径" : "路径 path"}</label><input id="ib_f_path" class="input" value="${esc(def)}"></div>`;
    rows += `<div><label>Host 头 <span class="muted" style="font-weight:400">（CDN 前置/虚拟主机时填）</span></label>
      <input id="ib_f_wshost" class="input" value="${esc(s.ws_host)}" placeholder="cdn.example.com"></div>`;
  }
  if (tr === "grpc") {
    rows += `<div><label>gRPC 服务名</label><input id="ib_f_svc" class="input" value="${esc(s.service_name)}" placeholder="可留空"></div>`;
  }
  if (tr === "xhttp") {
    rows += `<div><label>xhttp 模式</label>${sel("ib_f_xhmode",
      [["auto","auto（默认）"],["packet-up","packet-up"],["stream-up","stream-up"],["stream-one","stream-one"]], s.xhttp_mode || "auto")}</div>`;
  }
  if (tr === "kcp") {
    rows += `<div><label>KCP seed <span class="muted" style="font-weight:400">（客户端必须一致）</span></label>
      <input id="ib_f_kcpseed" class="input" value="${esc(s.kcp_seed)}" placeholder="留空则随机"></div>`;
    rows += `<div><label>KCP 伪装头</label>${sel("ib_f_kcpheader",
      [["","none"],["srtp","srtp"],["utp","utp"],["wechat-video","wechat-video"],["dtls","dtls"],["wireguard","wireguard"]], s.kcp_header || "")}</div>`;
  }
  if (tr === "quic") {
    rows += `<div><label>QUIC 加密</label>${sel("ib_f_qsecurity",
      [["none","none"],["aes-128-gcm","aes-128-gcm"],["chacha20-poly1305","chacha20-poly1305"]], s.quic_security || "none")}</div>`;
    rows += `<div><label>QUIC key</label><input id="ib_f_qkey" class="input" value="${esc(s.quic_key)}" placeholder="加密不为 none 时必填"></div>`;
    rows += `<div><label>QUIC 伪装头</label>${sel("ib_f_qheader",
      [["","none"],["srtp","srtp"],["utp","utp"],["wechat-video","wechat-video"],["dtls","dtls"],["wireguard","wireguard"]], s.quic_header || "")}</div>`;
  }
  if (tr === "tcp" && core === "xray") {
    rows += `<div><label>PROXY protocol <span class="muted" style="font-weight:400">（前面有 nginx/haproxy 时开）</span></label>
      ${sel("ib_f_pp", [["0","否"],["1","是"]], String(s.accept_proxy_protocol||"0"))}</div>`;
  }

  // ---- 协议级 ----
  if (proto === "vless") {
    rows += `<div><label>Flow</label>${sel("ib_f_flow",
      [["", "无"], ["xtls-rprx-vision", "xtls-rprx-vision（Reality/TLS 推荐）"]], s.flow)}</div>`;
  }
  if (proto === "shadowsocks") {
    rows += `<div><label>加密方法</label>${sel("ib_f_method", IB_SS_METHODS, s.method || "aes-256-gcm")}</div>`;
    rows += `<div><label>网络</label>${sel("ib_f_ssnet", IB_SS_NET, s.ss_network || "tcp,udp")}</div>`;
  }
  if (proto === "socks" || proto === "http") {
    rows += `<div><label>认证方式</label>${sel("ib_f_auth",
      [["noauth","免认证（内网/本机）"],["password","用户名 + 密码"]], s.account_auth || "noauth")}</div>`;
    if (proto === "socks") {
      rows += `<div><label>UDP 转发</label>${sel("ib_f_udp",
        [["0","关闭"],["1","开启（需客户端支持）"]], String(s.udp ? 1 : 0))}</div>`;
    }
  }
  if (proto === "wireguard") {
    rows += `<div class="full"><div class="muted" style="font-size:12.5px;line-height:1.55">
      WireGuard 的 <code>secretKey</code> / <code>peers</code> / <code>mtu</code> 填在下方「透传 Settings」里（JSON 对象），
      面板原样交给 xray，不做结构化校验。
    </div></div>`;
  }
  if (proto === "dokodemo-door" || proto === "direct") {
    rows += `<div><label>目标地址</label><input id="ib_f_ddaddr" class="input" value="${esc(s.dd_address)}" placeholder="1.1.1.1"></div>`;
    rows += `<div><label>目标端口</label><input id="ib_f_ddport" class="input" type="number" min="1" max="65535" value="${esc(s.dd_port)}" placeholder="80"></div>`;
    rows += `<div><label>网络</label>${sel("ib_f_ddnet", [["tcp","TCP"],["udp","UDP"],["tcp,udp","TCP + UDP"]], s.dd_network || "tcp")}</div>`;
    if (core === "xray") {
      rows += `<div><label>跟随目标地址</label>${sel("ib_f_ddfollow",
        [["0","否（固定转发到上面填的地址）"],["1","是（按客户端请求的地址转发）"]], String(s.dd_follow_redirect ? 1 : 0))}</div>`;
    }
  }
  $("ib_dyn_row").style.display = rows ? "" : "none";
  $("ib_dyn_inner").innerHTML = rows;

  // ---- TLS ----
  let tlsRows = "";
  if (tls === "tls") {
    tlsRows += `<div><label>TLS 域名 SNI</label><input id="ib_f_sni" class="input" value="${esc(s.server_name)}" placeholder="panel.example.com"></div>`;
    tlsRows += `<div><label>ALPN</label>${sel("ib_f_alpn", IB_ALPN, s.alpn || "")}</div>`;
    // 路径是绝对路径，两列并排必被截断，用户没法一眼确认自己选的是哪张证书
    tlsRows += `<div class="full"><label>证书路径 <span class="muted" style="font-weight:400">（留空可用面板 ACME）</span></label><input id="ib_f_cert" class="input mono" value="${esc(s.certificate_path)}" placeholder="/opt/triune-panel/data/certs/fullchain.pem"></div>`;
    tlsRows += `<div class="full"><label>私钥路径</label><input id="ib_f_key" class="input mono" value="${esc(s.key_path)}" placeholder="/opt/triune-panel/data/certs/privkey.pem"></div>`;
    // 没有域名的用户占多数，而 QUIC 类协议必须有证书。以前这里只有两个空
    // 输入框，用户得自己去搜 openssl 命令——面板明明会签证书，却把这一步
    // 推给用户。按钮直接生成并回填，省掉「生成完还要抄路径」的手工环节。
    tlsRows += `<div class="full">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <button class="btn sm" data-act="ibSelfSignBox">生成自签证书</button>
        <span class="muted" style="font-size:11.5px">没有域名也能用：生成后自动填好证书与私钥路径，客户端需允许不安全证书</span>
      </div>
      <div id="ib_ss" style="display:none;margin-top:8px;padding:10px 12px;border:1px solid var(--line);border-radius:8px">
        <div class="frm">
          <div class="full"><label>证书覆盖的名字 / IP <span class="muted" style="font-weight:400">（逗号分隔；第一个同时作为 SNI）</span></label>
            <input id="ib_ss_hosts" class="input mono" placeholder="hy2.local"></div>
          <div><label>有效期（天）</label><input id="ib_ss_days" class="input" type="number" min="1" max="36500" value="3650"></div>
          <div class="full" style="display:flex;gap:8px;align-items:center">
            <input type="checkbox" id="ib_ss_over">
            <span class="muted" style="font-size:12.5px;font-weight:400">覆盖同名目录里已有的证书（会让已发出的客户端失效）</span>
          </div>
          <div class="full" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <button class="btn primary sm" data-act="ibSelfSignRun">生成并填入</button>
            <span class="muted" id="ib_ss_msg" style="font-size:12px"></span>
          </div>
        </div>
      </div></div>`;
    // 没有现成文件时可以直接粘贴 PEM：保存时后端会落盘成文件，
    // 这样 sing-box（只认路径）也能用，不用先手动 scp 证书上机。
    tlsRows += `<div class="full"><details>
      <summary class="muted" style="cursor:pointer;font-size:12.5px">没有证书文件？直接粘贴 PEM（保存时自动写入 data/certs/）</summary>
      <div class="frm" style="margin-top:8px">
        <div class="full"><label>证书 PEM</label><textarea id="ib_f_certpem" class="input mono" style="min-height:60px;font-size:11.5px" placeholder="-----BEGIN CERTIFICATE-----">${esc(s.certificate_pem)}</textarea></div>
        <div class="full"><label>私钥 PEM</label><textarea id="ib_f_keypem" class="input mono" style="min-height:60px;font-size:11.5px" placeholder="-----BEGIN PRIVATE KEY-----">${esc(s.key_pem)}</textarea></div>
      </div>
    </details></div>`;
  }
  if (tls === "reality") {
    // 目标择优：dest 决定了「每个客户端每次握手要多花多久」，只能从这台服务器
    // 实测，所以把测速做进表单，而不是让人凭印象填个大站。
    tlsRows += `<div class="full"><label>握手目标 dest
        <span class="muted" style="font-weight:400">（客户端伪装成访问它；越近越快）</span></label>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <input id="ib_f_handshake" class="input" list="ib_sites" style="flex:1;min-width:180px" value="${esc(s.handshake_server || "www.apple.com")}" placeholder="www.apple.com">
        <button class="btn sm" data-act="openDestPick">目标择优</button>
      </div>
      <datalist id="ib_sites">${IB_HANDSHAKE_SITES.map(d=>`<option value="${d}">`).join("")}</datalist>
      <span class="muted" style="font-size:11.5px">实测这台服务器到各目标的 TLS 1.3 握手延迟与证书，挑最快的那个</span></div>`;
    tlsRows += `<div><label>握手端口</label><input id="ib_f_hsport" class="input" type="number" min="1" max="65535" value="${esc(s.handshake_port || 443)}"></div>`;
    tlsRows += `<div><label>SNI serverNames <span class="muted" style="font-weight:400">（逗号分隔多个）</span></label>
      <input id="ib_f_snames" class="input" value="${esc(s.server_names || s.server_name || "www.apple.com")}" placeholder="www.apple.com,apple.com"></div>`;
    // 后面三项都有默认值、大多数人从不改，平铺出来只会把「目标」「端口」
    // 这两项真正要看的挤到下面。默认收起，改过的人点一下就能回到原值。
    const sids = Array.isArray(s.short_ids) ? s.short_ids.join(",") : (s.short_ids || s.short_id || "");
    const advHit = !!(sids || (s.spider_x && s.spider_x !== "/") || Number(s.max_time_diff || 0) > 0);
    tlsRows += `<div class="full"><details class="ib-adv"${advHit ? " open" : ""}>
      <summary class="muted" style="cursor:pointer;font-size:12.5px">高级参数：shortIds / spiderX / maxTimeDiff${advHit ? "（已自定义）" : "（一般不用改）"}</summary>
      <div class="frm" style="margin-top:8px">
        <div class="full"><label>shortIds <span class="muted" style="font-weight:400">（逗号分隔；留空=允许空 ID）</span></label>
          <input id="ib_f_shortids" class="input mono" value="${esc(sids)}" placeholder="ab12,cd34"></div>
        <div><label>spiderX <span class="muted" style="font-weight:400">（握手后爬的路径）</span></label>
          <div style="display:flex;gap:6px">
            <input id="ib_f_spider" class="input mono" style="flex:1;min-width:0" value="${esc(s.spider_x || "/")}" placeholder="/abc123">
            <button class="btn sm" data-act="genSpider" title="重新生成一个随机路径">随机</button>
          </div>
          <span class="muted" style="font-size:11.5px">握手成功后去目标站点这个路径「爬」一下，模仿真实浏览；固定的 / 最好认</span></div>
        <div><label>maxTimeDiff <span class="muted" style="font-weight:400">（毫秒，0=默认）</span></label>
          <input id="ib_f_mtd" class="input" type="number" min="0" value="${esc(s.max_time_diff || 0)}"></div>
      </div>
    </details></div>`;
  }
  $("ib_dyn_tls").style.display = tlsRows ? "" : "none";
  $("ib_dyn_tls_inner").innerHTML = tlsRows;

  // ---- Reality 密钥对（独立区块，不随 innerHTML 重建，避免正在输入的私钥被清掉）----
  const isReality = tls === "reality";
  $("ib_reality_row").style.display = isReality ? "" : "none";
  if (isReality) {
    if (!$("ib_f_privkey").dataset.dirty) $("ib_f_privkey").value = s.private_key || "";
    $("ib_f_pubkey").value = s.pbk || "";
  }
  $("ib_hint").textContent = IB_PROTO_HINT[proto] || "";

  if (userTriggered) ibPutSettings(s);
}

// ibFormToSettings 保存时把动态表单值并入 settings（保留用户透传的其它键）
function ibFormToSettings() {
  const core = $("ib_core").value, proto = ibProto(), tr = $("ib_transport").value, tls = $("ib_tls").value;
  const s = ibGetSettings();
  const g = id => { const el = $(id); return el ? el.value.trim() : ""; };
  const setIf = (k, v) => { if (v !== "" && v != null) s[k] = v; else delete s[k]; };
  if (["ws","h2","httpupgrade","xhttp"].includes(tr)) { setIf("path", g("ib_f_path")); setIf("ws_host", g("ib_f_wshost")); }
  if (tr === "grpc") setIf("service_name", g("ib_f_svc"));
  if (tr === "xhttp") {
    const m = g("ib_f_xhmode");
    if (m && m !== "auto") s.xhttp_mode = m; else delete s.xhttp_mode;
  }
  if (tr === "kcp") { setIf("kcp_seed", g("ib_f_kcpseed")); setIf("kcp_header", g("ib_f_kcpheader")); }
  if (tr === "quic") {
    const qs = g("ib_f_qsecurity");
    if (qs && qs !== "none") s.quic_security = qs; else delete s.quic_security;
    setIf("quic_key", g("ib_f_qkey"));
    setIf("quic_header", g("ib_f_qheader"));
  }
  if (tr === "tcp" && core === "xray") {
    if (g("ib_f_pp") === "1") s.accept_proxy_protocol = 1; else delete s.accept_proxy_protocol;
  }
  if (proto === "socks" || proto === "http") {
    const a = g("ib_f_auth");
    if (a && a !== "noauth") s.account_auth = a; else delete s.account_auth;
    if (proto === "socks" && g("ib_f_udp") === "1") s.udp = true; else delete s.udp;
  }
  if (proto === "dokodemo-door" || proto === "direct") {
    setIf("dd_address", g("ib_f_ddaddr"));
    const dp = +g("ib_f_ddport") || 0;
    if (dp > 0) s.dd_port = dp; else delete s.dd_port;
    const dn = g("ib_f_ddnet");
    if (dn && dn !== "tcp") s.dd_network = dn; else delete s.dd_network;
    if (g("ib_f_ddfollow") === "1") s.dd_follow_redirect = true; else delete s.dd_follow_redirect;
  }
  if (proto === "vless") setIf("flow", g("ib_f_flow"));
  if (proto === "shadowsocks") {
    setIf("method", g("ib_f_method"));
    const net = g("ib_f_ssnet");
    if (net && net !== "tcp,udp") s.ss_network = net; else delete s.ss_network;
  }
  if (tls === "tls") {
    setIf("server_name", g("ib_f_sni"));
    setIf("alpn", g("ib_f_alpn"));
    setIf("certificate_path", g("ib_f_cert"));
    setIf("key_path", g("ib_f_key"));
    setIf("certificate_pem", g("ib_f_certpem"));
    setIf("key_pem", g("ib_f_keypem"));
    // 填了 PEM 就以 PEM 为准：旧路径可能指向不存在的文件（迁移场景），
    // 留着会让后端以为「已经有文件」而不落盘。
    if (s.certificate_pem) delete s.certificate_path;
    if (s.key_pem) delete s.key_path;
  }
  if (tls === "reality") {
    setIf("handshake_server", g("ib_f_handshake"));
    const hp = +g("ib_f_hsport") || 443;
    if (hp !== 443) s.handshake_port = hp; else delete s.handshake_port;
    setIf("server_names", g("ib_f_snames"));
    // shortIds 存数组：xray 的 "" 是合法短 ID，拼成字符串会把它当空项丢掉
    const rawSids = g("ib_f_shortids");
    if (rawSids === "") { delete s.short_ids; }
    else { s.short_ids = rawSids.split(",").map(x => x.trim()); delete s.short_id; }
    setIf("spider_x", g("ib_f_spider"));
    const mtd = +g("ib_f_mtd") || 0;
    if (mtd > 0) s.max_time_diff = mtd; else delete s.max_time_diff;
    // 私钥/公钥以表单为准：手改私钥后必须重新推导公钥，否则两边对不上
    const pk = g("ib_f_privkey"), pub = g("ib_f_pubkey");
    if (pk) s.private_key = pk; else delete s.private_key;
    if (pub) s.pbk = pub; else delete s.pbk;
  }
  return s;
}

/* ---- 从 JSON 填入入站表单 ----
   解析结果逐项写进表单控件（不是直接落库）：每个字段改得动、看得见来源，
   确认无误再点保存。只解析入站本身，DNS / 路由这类全局段不在这里处理。 */
let __ibImpItems = [], __ibImpIdx = 0, __ibImpClients = [], __ibImpShowCred = false;

function ibImpPick(input) {
  const f = input.files && input.files[0];
  if (!f) return;
  if (f.size > 8*1024*1024) { toast("文件超过 8 MB，请拆分后再填", "err"); input.value = ""; return; }
  const r = new FileReader();
  r.onload = () => { $("ib_imp_text").value = String(r.result || ""); ibImpParse(); };
  r.onerror = () => toast("读取文件失败", "err");
  r.readAsText(f);
}

async function ibImpParse() {
  const text = $("ib_imp_text").value.trim();
  if (!text) { toast("先粘贴 JSON 或选一个文件", "warn"); return; }
  const core = $("ib_core").value;
  $("ib_imp_msg").textContent = "解析中…";
  $("ib_imp_result").innerHTML = "";
  try {
    const j = await req("/api/inbounds/parse-json", { method:"POST", body:{ text, core } });
    const items = j.items || [];
    if (!items.length) throw new Error("没有解析到入站（根节点既不是数组，也没有 inbounds 字段）");
    __ibImpItems = items; __ibImpIdx = 0; __ibImpShowCred = false;
    $("ib_imp_msg").textContent = `${items.length} 条入站 · 目标内核 ${j.core}` + (j.global_ignored ? " · " + j.global_ignored : "");
    const first = items.findIndex(x => !x.skip);
    ibImpFill(first < 0 ? 0 : first);   // 全都不支持时也让用户看到原因
  } catch (e) {
    __ibImpItems = []; __ibImpClients = [];
    $("ib_imp_msg").textContent = "";
    $("ib_imp_sel_wrap").classList.add("hide");
    $("ib_imp_result").innerHTML = `<div style="color:var(--err);font-size:12.5px">✕ ${escHtml(e.message)}</div>`;
  }
}

function ibImpFill(idx) {
  const it = (__ibImpItems || [])[idx];
  if (!it) return;
  __ibImpIdx = idx;
  __ibImpClients = (it.clients || []).slice();
  ibImpRenderSelect();
  if (it.skip) {
    $("ib_imp_result").innerHTML =
      `<div style="font-size:12.5px;color:var(--err)">✕ 这条填不进来：${escHtml((it.warnings||[])[0] || "当前内核不支持")}</div>` +
      ibImpWarnHtml(it.warnings);
    return;
  }
  const sp = ibSpec();
  if (!sp.protocols.includes(it.protocol)) {
    $("ib_imp_result").innerHTML = `<div style="font-size:12.5px;color:var(--err)">✕ 当前内核不支持 ${escHtml(it.protocol)}，请先切换内核再解析</div>`;
    return;
  }
  // ---- 逐项回填 ----
  $("ib_protocol").value = it.protocol;
  $("ib_transport").value = sp.transports.includes(it.transport) ? it.transport : "tcp";
  $("ib_tls").value = sp.tls.includes(it.tls) ? it.tls : "none";
  $("ib_name").value = it.name || "";
  $("ib_name").dataset.auto = "0";   // 填进来的名字不能被「自动命名」再改一遍
  $("ib_listen").value = it.listen || "";
  $("ib_port").value = it.port || "";
  ibPutSettings(it.settings || {});
  ibDynamic(false);                  // 用 settings 渲染动态字段，值一并带出
  // Reality 私钥单独处理：genReality() 会打 dirty 标记，不清掉的话渲染时
  // 不会用导入的私钥，最后保存下来是另一对密钥，客户端全都连不上。
  if (it.tls === "reality") {
    $("ib_f_privkey").dataset.dirty = "";
    $("ib_f_privkey").value = (it.settings && it.settings.private_key) || "";
    $("ib_f_pubkey").value = (it.settings && it.settings.pbk) || "";
  }
  $("ib_imp_result").innerHTML = ibImpSummaryHtml(it) + ibImpWarnHtml(it.warnings) + ibImpUsersHtml();
}

function ibImpRenderSelect() {
  const items = __ibImpItems || [];
  $("ib_imp_sel_wrap").classList.toggle("hide", items.length < 2);
  $("ib_imp_count").textContent = items.length;
  $("ib_imp_sel").innerHTML = items.map((it, i) =>
    `<option value="${i}">${i+1}. ${escHtml(it.name || "(未命名)")} · ${escHtml(it.protocol)} :${it.port}${it.skip ? "（不支持）" : ""}</option>`).join("");
  $("ib_imp_sel").value = String(__ibImpIdx);
}

function ibImpSummaryHtml(it) {
  const bits = [escHtml(it.protocol), ":" + it.port, escHtml(it.transport || "tcp"), it.tls && it.tls !== "none" ? escHtml(it.tls) : "无 TLS"];
  return `<div style="font-size:12.5px;color:var(--ok)">✓ 已填入表单：${bits.join(" · ")}
    <span class="muted">— 上面的字段都可直接改，改完点「保存」</span></div>`;
}

function ibImpWarnHtml(ws) {
  return (ws || []).map(w =>
    `<div style="font-size:12px;color:var(--warn,#c47f17);margin-top:3px">⚠ ${escHtml(w)}</div>`).join("");
}

// ibImpUsersHtml 展示「保存时会建哪些用户」。
// 凭据默认打码：这块内容常被截图发群里，明文 UUID/密码没必要整段露出来。
function ibImpUsersHtml() {
  const cs = __ibImpClients || [];
  const editing = !!$("ib_name").dataset.editing;
  if (!cs.length) {
    return `<div class="muted" style="font-size:12.5px;margin-top:10px">
      这条入站不需要用户（端口转发 / 免认证代理），保存时不会建用户。</div>`;
  }
  const auto = cs.filter(c => c.auto).length;
  const rows = cs.map(c => `<tr>
      <td>${escHtml(c.name)}</td>
      <td>${escHtml(c.kind || "")}</td>
      <td class="mono" style="font-size:11.5px;word-break:break-all">${escHtml(__ibImpShowCred ? c.credential : maskCred(c.credential))}</td>
      <td>${c.auto ? '<span class="badge b-acc">自动生成</span>' : '<span class="badge">来自 JSON</span>'}</td>
    </tr>`).join("");
  return `<div style="margin-top:10px;padding:10px 12px;border:1px solid var(--line);border-radius:10px">
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      <b style="font-size:13px">用户 ${cs.length} 个</b>
      ${editing
        ? `<span class="muted" style="font-size:12.5px">编辑已有入站不会自动建用户（避免重复）；要加用户请保存后到「用户」页添加</span>`
        : `<label class="muted" style="font-size:12.5px;display:flex;align-items:center;gap:5px;margin:0">
             <input type="checkbox" id="ib_imp_users" checked> 保存入站时一并创建
           </label>`}
      <span style="flex:1"></span>
      <button class="btn sm" data-act="ibImpToggleCred">${__ibImpShowCred ? "隐藏凭据" : "显示凭据"}</button>
    </div>
    <div class="tbl-wrap" style="margin-top:8px"><table>
      <thead><tr><th>用户名</th><th>凭据类型</th><th>凭据</th><th>来源</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    ${auto ? `<div class="muted" style="font-size:12px;margin-top:6px">
      其中 ${auto} 个是 JSON 里没有、由面板生成的（UUID / 密码已生成好，保存后可在「用户」页看到并用于客户端配置）。</div>` : ""}
  </div>`;
}

function ibImpToggleCred() {
  __ibImpShowCred = !__ibImpShowCred;
  const it = (__ibImpItems || [])[__ibImpIdx];
  if (!it) return;
  const keep = ($("ib_imp_users") || {}).checked;
  $("ib_imp_result").innerHTML = (it.skip ? "" : ibImpSummaryHtml(it)) + ibImpWarnHtml(it.warnings) + ibImpUsersHtml();
  const box = $("ib_imp_users");
  if (box && keep !== undefined) box.checked = keep;
}

/* 凭据打码：与后端预览用同一套规则 */
function maskCred(s) {
  s = String(s == null ? "" : s);
  if (!s) return "";
  const i = s.indexOf(":");
  if (i > 0 && i < s.length - 1) return s.slice(0, Math.min(i, 4)) + "…:***";
  return s.length <= 8 ? "*".repeat(s.length) : s.slice(0, 6) + "…（" + s.length + " 位）";
}

/* ---- 入站节点地址（客户端连 IP 还是域名）----
   域名经常解析到 CDN（Cloudflare 小黄云）：此时 REALITY / 直连 TLS 的客户端
   必须连源站 IP，而走 CDN 的 ws+tls 入站反过来必须连域名。一台机器上两类入站
   同时存在，一个全局「节点公开地址」必然写错一半——所以地址下沉到入站级。
   留空 = 跟随面板设置，与加这个功能之前的行为完全一致（老库升级后链接不变）。 */
let IB_ADDR = { ip: "", domains: [], public_host: "", loaded: false };

async function loadServerAddr() {
  if (IB_ADDR.loaded) return IB_ADDR;
  try {
    const j = await req("/api/server/addr");
    IB_ADDR = { ip: j.ip || "", domains: j.domains || [], public_host: j.public_host || "", loaded: true };
  } catch (e) {
    // 探测失败不该挡住建入站：选择器退化成「跟随面板设置 + 手填」
    IB_ADDR = { ip: "", domains: [], public_host: "", loaded: true };
  }
  return IB_ADDR;
}

// ibAddrIsIP 判定一个地址字符串是 IP（含 IPv6）而不是域名，用于回填时选模式。
function ibAddrIsIP(s) {
  if (!s) return false;
  if (s.includes(":")) return true;                    // IPv6
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(s);            // IPv4
}

function ibAddrHint() {
  const mode = $("ib_nodehost").dataset.mode || "inherit";
  const h = $("ib_addr_hint");
  if (!h) return;
  if (mode === "inherit") {
    h.textContent = IB_ADDR.public_host
      ? "跟随「偏好与安全 → 节点公开地址」：" + IB_ADDR.public_host
      : "跟随「偏好与安全 → 节点公开地址」；那里留空时用访问面板的地址";
  } else if (mode === "ip") {
    h.textContent = IB_ADDR.ip
      ? "域名解析到 CDN 时选这个：REALITY / 直连 TLS 连域名会连到 CDN，握手进不来"
      : "没探测到公网 IP（弹性 IP / NAT 机器拿到的是内网地址），请手填源站 IP";
  } else {
    h.textContent = IB_ADDR.domains.length
      ? "走 CDN 回源、或客户端要按域名校验证书时选这个"
      : "没有已知域名，请手填（ACME 域名与「节点公开地址」会自动带出来）";
  }
}

function ibAddrSet(mode, value) {
  [...$("ib_addr_seg").children].forEach(b => b.classList.toggle("on", b.dataset.mode === mode));
  const inp = $("ib_nodehost");
  inp.dataset.mode = mode;
  inp.classList.toggle("hide", mode === "inherit");
  if (value != null) inp.value = value;
  ibAddrHint();
}

async function ibAddrMode(mode) {
  await loadServerAddr();
  const cur = $("ib_nodehost").value.trim();
  let v = cur;
  if (mode === "inherit") v = "";
  // 只在「当前值是自动带出来的」时才替换：用户手填过的地址不因为他点一下
  // 另一个模式就被抹掉（他可能就是想让 IP 和域名都留着对比）。
  else if (mode === "ip" && (!cur || cur === IB_ADDR.domains[0])) v = IB_ADDR.ip || "";
  else if (mode === "domain" && (!cur || cur === IB_ADDR.ip)) v = IB_ADDR.domains[0] || "";
  ibAddrSet(mode, v);
  if (v) $("ib_nodehost").focus();
}

async function openInboundModal(id) {
  $("ibtitle").textContent = id ? "编辑入站" : "新增入站";
  // 每次打开都清空上一次的 JSON 解析结果：新增入站时带着上一条的
  // 「待创建用户」是灾难——点保存会给别家入站多建几个用户。
  __ibImpItems = []; __ibImpIdx = 0; __ibImpClients = []; __ibImpShowCred = false;
  $("ib_imp_text").value = "";
  $("ib_imp_msg").textContent = "";
  $("ib_imp_result").innerHTML = "";
  $("ib_imp_sel_wrap").classList.add("hide");
  $("ib_name").dataset.editing = id || "";
  $("ib_name").dataset.auto = id ? "0" : "1";
  // 每次打开都清掉"用户改过私钥"的标记，否则新入站会沿用上一条的脏值
  $("ib_f_privkey").dataset.dirty = "";
  $("ib_f_privkey").value = "";
  $("ib_f_pubkey").value = "";
  try { window.__ibAll = await req("/api/inbounds"); } catch(e){ window.__ibAll = []; }
  // 内核装没装要在这里就有结论，ibDynamic 的提示与保存后的 toast 都靠它。
  await ensureCoreStatus();
  let v = { name:"", core:"singbox", protocol:"vless", listen:"", port:"", transport:"tcp", tls:"none", settings:"{}" };
  if (id) { const i = (window.__ibAll).find(x=>x.id===id); if (i) v = i; }
  // 已有 mihomo 入站必须把 mihomo 放回下拉：否则 value 赋不上，
  // 浏览器留空 → ibSpec() 回退 sing-box，用户点保存就把内核静默换了。
  fillCoreSelect($("ib_core"), (await compatCoreEnabled()) || v.core === "mihomo");
  $("ib_core").value = v.core || "singbox";
  ibFillSelects();
  $("ib_protocol").value = v.protocol || ibSpec().protocols[0];
  $("ib_transport").value = v.transport || "tcp";
  $("ib_tls").value = v.tls || "none";
  $("ib_name").value = v.name || "";
  $("ib_listen").value = v.listen || "";
  $("ib_port").value = v.port || "";
  $("ib_settings").value = v.settings || "{}";
  // 节点地址：老入站没有这个字段（空串）= 跟随面板设置。
  // 回填时按值的形态选模式，让「这条到底连的是 IP 还是域名」一眼可见。
  await loadServerAddr();
  $("ib_addr_domains").innerHTML = IB_ADDR.domains
    .map(d => `<option value="${escHtml(d)}">`).join("");
  const nh = (v.node_host || "").trim();
  ibAddrSet(nh ? (ibAddrIsIP(nh) ? "ip" : "domain") : "inherit", nh);
  // 运行中的入站改内核必须走安全切换流程，编辑弹窗里直接锁住内核选择
  const lockCore = id && v.enabled && !v.draft;
  $("ib_core").disabled = lockCore;
  $("ib_core").title = lockCore ? "运行中的入站请用「切换内核」按钮安全迁移（只影响这一条，其它入站留在原内核）" : "";
  ibDynamic(false);
  if (!id) {
    // 新增：应用该协议在当前内核下的推荐 TLS，再自动名称/端口与动态字段
    $("ib_tls").value = ibRecommendedTLS($("ib_core").value, ibProto());
    ibSuggestNamePort();
    ibPutSettings({}); // 新增：settings 从零开始，动态字段负责填充
    // 新建 Reality：短 ID 与 spiderX 一并给好（参考 3x-ui）。否则默认是空
    // shortIds，等于放行不带短 ID 的客户端，且用户还得自己去凑一串合法的十六进制。
    if ($("ib_tls").value === "reality") ibPutSettings(realityDefaultSettings());
    ibDynamic(false);
    // 默认组合自动生成 Reality 密钥（失败不阻塞，可后补）
    // 静默生成：弹窗一打开就弹「已生成新的密钥对」，用户会以为自己点了什么，
    // 而且这条消息每条新建都要看一遍。密钥直接落在输入框里，看得见就够了。
    if ($("ib_tls").value === "reality") genReality(true).catch(()=>{});
  }
  openModal("mInbound");
  setTimeout(() => $("ib_name").focus(), 120);
}
// 表单 → 保存体。体检与保存必须用同一份构造：分开写的话，检的和存下去
// 的可能不是同一条入站，用户看到「通过」却保存了另一个值。
function ibFormBody(){
  const editing = $("ib_name").dataset.editing;
  let settings;
  try { settings = JSON.stringify(ibFormToSettings()); }
  catch(e){ throw new Error("Settings JSON 无效: " + e.message); }
  // 节点地址：跟随面板设置时显式传空串（= 用全局），否则用输入框里的值。
  // 空着却选了「用 IP / 用域名」是没填完，不能静默退回跟随——那会让用户
  // 以为链接用的是 IP，实际发出去的是别处的地址。
  const addrMode = $("ib_nodehost").dataset.mode || "inherit";
  const nodeHost = addrMode === "inherit" ? "" : $("ib_nodehost").value.trim();
  if (addrMode !== "inherit" && !nodeHost) {
    throw new Error("节点地址选了「" + (addrMode === "ip" ? "用 IP" : "用域名") + "」但没填值，或改回「跟随面板设置」");
  }
  const body = { name:$("ib_name").value, core:$("ib_core").value, protocol:ibProto(),
    listen:$("ib_listen").value, port:+$("ib_port").value, transport:$("ib_transport").value,
    tls:$("ib_tls").value, settings, node_host:nodeHost };
  if (!body.name || !body.port) throw new Error("名称与端口不能为空");
  // 从 JSON 填表时勾了「一并创建用户」：和入站一起提交。
  // 分两个请求会出现「入站建好了、用户没建上」——面板上看着和成功一模一样。
  const userBox = $("ib_imp_users");
  const wantUsers = !editing && userBox && userBox.checked && __ibImpClients.length;
  if (wantUsers) {
    body.clients = __ibImpClients.map(c => ({
      name: c.name, credential: c.credential,
      quota_gb: c.quota_gb || 0, expires_at: c.expires_at || null
    }));
  } else if (!editing && __ibImpClients.length) {
    // 解析出了用户但用户取消了勾选：明确传空数组 = 这条入站不要用户。
    // 不传的话后端会当成「没人提过用户」而自动补一个随机用户，等于把用户
    // 刚刚取消掉的勾选又替他点回去了。
    body.clients = [];
  }
  return body;
}

// 体检结果直接画在入站弹窗里，不弹新层：用户要一边看结论一边改上面那几格，
// 弹窗挡住表单等于让他背下来再改。
function ibRenderPreflight(res){
  const box = $("ib_pf"); if (!box) return;
  const rows = (res.checks || []).map(c => {
    const col = c.level === "error" ? "var(--err)" : c.level === "warn" ? "var(--warn)" : "var(--ok)";
    const mark = c.level === "error" ? "✕" : c.level === "warn" ? "!" : "✓";
    return `<div style="display:flex;gap:8px;align-items:flex-start;font-size:12.5px;line-height:1.55">
      <span style="color:${col};font-weight:700;min-width:10px">${mark}</span>
      <span><b>${escHtml(c.name)}</b>　${escHtml(c.detail)}</span></div>`;
  }).join("");
  const head = res.ok
    ? (res.warnings && res.warnings.length ? `体检通过（${res.warnings.length} 条提示）` : "体检通过：端口空闲、证书可用、协议组合成立")
    : `体检没通过：${res.errors.length} 个问题`;
  box.innerHTML = `<div style="padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--hover);margin-top:10px">
    <div style="font-weight:600;font-size:12.5px;margin-bottom:6px;color:${res.ok ? "var(--ok)" : "var(--err)"}">${escHtml(head)}</div>${rows}</div>`;
  box.style.display = "";
  box.scrollIntoView({ block:"nearest" });
}

// 手点「体检」：不保存，只把结论摆出来。
async function ibPreflightNow(){
  let body;
  try { body = ibFormBody(); }
  catch(e){ toast(e.message, "err"); return; }
  try {
    const r = await req("/api/inbounds/preflight", { method:"POST", body });
    ibRenderPreflight(r);
    toast(r.ok ? (r.warnings.length ? "体检通过，有 " + r.warnings.length + " 条提示" : "体检通过") : "体检没通过：" + r.errors[0],
      r.ok ? "ok" : "err");
  } catch(e){ toast("体检失败：" + e.message, "err"); }
}

function ibSelfSignBox(){
  const box = $("ib_ss"); if (!box) return;
  const opening = box.style.display === "none";
  box.style.display = opening ? "" : "none";
  if (!opening) return;
  const inp = $("ib_ss_hosts");
  if (inp && !inp.value.trim()) {
    const node = ($("ib_nodehost").value || "").trim();
    const proto = typeof ibProto === "function" ? ibProto() : "hy2";
    inp.value = node || (proto + ".local");
  }
  if (inp) inp.focus();
}

async function ibSelfSignRun(){
  const hosts = ($("ib_ss_hosts").value || "").split(",").map(x => x.trim()).filter(Boolean);
  if (!hosts.length) { toast("先填一个名字：有域名填域名，没有域名填一个固定名字（例如 hy2.local），客户端 SNI 要填同一个", "err"); return; }
  const msg = $("ib_ss_msg");
  if (msg) msg.textContent = "生成中…";
  try {
    const r = await req("/api/certs/selfsigned", { method:"POST", body:{
      hosts, days: +$("ib_ss_days").value || 3650, overwrite: !!$("ib_ss_over").checked } });
    $("ib_f_cert").value = r.cert_path;
    $("ib_f_key").value = r.key_path;
    const sni = $("ib_f_sni"); if (sni) sni.value = (r.hosts && r.hosts[0]) || hosts[0];
    if (msg) msg.textContent = "已生成：" + r.cert_path;
    toast("自签证书已生成并填入：客户端需允许不安全证书，SNI 填 " + ((r.hosts && r.hosts[0]) || hosts[0]), "ok");
  } catch(e) {
    if (msg) msg.textContent = "生成失败";
    toast("生成自签证书失败：" + e.message, "err");
  }
}

async function saveInbound() {
  const editing = $("ib_name").dataset.editing;
  // Reality 必须有服务端私钥。缺了就自动生成——但只在这里兜底，
  // 手填的私钥一律以表单为准（导入的配置可能自带私钥）。
  if ($("ib_tls").value === "reality") {
    if (!$("ib_f_privkey").value.trim()) {
      try {
        await genReality(true);
        toast("已自动生成 Reality 密钥对：客户端需改用新的公钥（重新导出/扫码）", "info");
      } catch (e) {
        toast("Reality 密钥对生成失败：" + (e.message || e), "err");
        return;
      }
    } else if (!$("ib_f_pubkey").value.trim()) {
      // 有私钥没公钥：能推就推，推不出来让用户自己点
      try { await ibDerivePub(true); } catch (e) { /* 交给后端 apply 时报错 */ }
    }
  }
  let body;
  try { body = ibFormBody(); }
  catch(e){ toast(e.message, "err"); return; }
  const wantUsers = Array.isArray(body.clients) && body.clients.length > 0;
  // 保存前体检：端口是不是真被别的程序占着、证书能不能用、这组「内核 × 协议 ×
  // TLS」起不起来。以前这些只能在「应用配置」时由内核以英文日志吐出，用户
  // 拿到一句「启动失败」却不知道该改哪一格。
  let pf = null;
  try { pf = await req("/api/inbounds/preflight", { method:"POST", body }); }
  catch(e){ /* 体检接口不可用（旧版本后端 / 演示未覆盖）不该阻塞保存 */ }
  if (pf) {
    ibRenderPreflight(pf);
    if (!pf.ok) { toast("体检没通过：" + pf.errors[0], "err"); return; }
    if (pf.warnings && pf.warnings.length) {
      const go = await ask("体检通过，但有 " + pf.warnings.length + " 条提示", pf.warnings.join("\n") + "\n\n仍然保存吗？");
      if (!go) return;
    }
  }
  try {
    if (editing) { await req("/api/inbounds/"+editing, { method:"PUT", body:Object.assign({},body,{id:+editing}) }); toast("入站已更新，如已启用请记得「应用配置」"); }
    else {
      const made = await req("/api/inbounds", { method:"POST", body });
      // 后端在请求没带 clients 时会自动建一个用户（8 位随机名）。名字得说出来，
      // 否则用户只知道「保存成功」，回头发现用户页多了一个不认识的人。
      if (made && made.auto_client) {
        toast(`入站已保存（未启用），已自动创建用户 ${made.auto_client}`, "ok");
      } else {
        toast(wantUsers
          ? `入站已保存（未启用），同时提交 ${body.clients.length} 个用户`
          : "入站已保存（未启用），确认无误后打开开关并应用");
      }
      if (wantUsers || (made && made.auto_client)) loadClients();
    }
    // 保存成功但内核没装，是「看起来做完了、其实永远应用不了」的典型；
    // 必须在同一个提示里点破，别等用户点应用才看到失败。
    if (!coreInstalled(body.core)) {
      toast(`${body.core} 还没安装：这条入站现在无法应用，先到「${navPath("ops")} → 组件更新」安装`, "warn");
    }
    closeModal("mInbound");
    loadInbounds();
  } catch (e) { toast(e.message, "err"); }
}
async function toggleInbound(id, en) {
  try { const all = await req("/api/inbounds"); const inb = all.find(x=>x.id===id);
    /* 只发 enabled 一个键：updateInbound 是部分更新，整行回传等于把 settings/tls
       这些没动过的字段也写一遍，历史上就是这么把配置静默清空的。 */
    await req("/api/inbounds/"+id, { method:"PUT", body:{ enabled: !!en } });
    /* 内核没装时「已启用」是个空承诺：生成配置会跳过它，链接永远连不上。
       不能只报「需应用配置后生效」——按下去像是在成功，其实永远生效不了。 */
    if (en && !coreInstalled(inb.core)) {
      toast(`已启用，但 ${inb.core} 还没安装：这条入站现在应用不了，生成配置时会跳过它。先到「${navPath("ops")}」安装`, "warn");
    } else {
      toast(en ? "已启用，需「应用配置」后生效" : "已停用，需「应用配置」后从内核移除", "info");
    }
    /* 开关只改了输入框的勾选态，端口冲突、用户数、「内核未装」都还是旧数据，
       不重拉就会出现「开关拨过去了，旁边那列还写着上一轮的事实」。 */
    loadInbounds();
  } catch(e){ toast(e.message,"err"); loadInbounds(); }
}
async function promoteInbound(id) {
  try { const all = await req("/api/inbounds"); const inb = all.find(x=>x.id===id);
    inb.draft = false; await req("/api/inbounds/"+id, { method:"PUT", body:inb }); toast("已取消草稿"); loadInbounds();
  } catch(e){ toast(e.message,"err"); }
}

/* ---- 切换内核 ---- */
let swInbound = null;
async function openSwitchModal(id) {
  const all = await req("/api/inbounds");
  const i = all.find(x=>x.id===id); if (!i) return;
  swInbound = i;
  $("sw_inbound").value = `#${i.id} ${i.name}（当前 ${i.core}，端口 ${i.port}）`;
  // 只列出同时支持该协议的内核，避免选完才被后端预检拒绝。
  // mihomo 默认不作为切换目标：切过去是降级（缺 vless / reality）。
  const allowMihomo = await compatCoreEnabled();
  const opts = coreChoices(allowMihomo)
    .filter(c => c !== i.core && (IB_SPECS[c]||{protocols:[]}).protocols.includes(i.protocol));
  if (!opts.length) {
    toast(`协议 ${i.protocol} 只有 ${i.core} 支持，无法切换内核`, "err");
    return;
  }
  $("sw_to").innerHTML = opts.map(c => `<option>${c}</option>`).join("");
  $("sw_preview").classList.add("hide"); $("sw_preview").textContent = "";
  $("sw_go").disabled = false;
  openModal("mSwitch");
}
async function previewSwitch() {
  if (!swInbound) return;
  try {
    const j = await req("/api/switch-core", { method:"POST", body:{ to:$("sw_to").value, inbound_ids:[swInbound.id], dry_run:true } });
    const p = $("sw_preview"); p.classList.remove("hide");
    p.textContent = `✅ 预检通过（${j.to} 校验${j.validated ? "成功" : "已跳过：未配置二进制"}，配置哈希 ${j.hash}）\n\n` + j.content;
  } catch(e){ $("sw_preview").classList.remove("hide"); $("sw_preview").textContent = "❌ " + e.message; }
}
async function doSwitch() {
  if (!swInbound) return;
  const to = $("sw_to").value;
  if (!(await ask("切换内核", `确认把入站「${swInbound.name}」从 ${swInbound.core} 迁移到 ${to}？只影响这一条，${swInbound.core} 上其它入站继续运行。预检或旧内核收缩失败都不会切换；新内核启动失败会自动回滚。`))) return;
  $("sw_go").disabled = true;
  try {
    const j = await req("/api/switch-core", { method:"POST", body:{ to, inbound_ids:[swInbound.id] } });
    closeModal("mSwitch");
    toast(`已切换到 ${to}（配置哈希 ${j.hash}），当前服务正常`, "ok");
    (j.warnings||[]).forEach(w => toast(w, "warn"));
    loadInbounds(); loadStatus();
  } catch(e){ toast(e.message, "err"); $("sw_go").disabled = false; }
}
/* 这条入站上挂着谁：删除前必须说清，否则「删一条记录」实际是「几个人当场少一条线路」。 */
function ibBoundUsers(id) {
  return (CL_ALL || []).filter(x => (x.inbound_ids || []).includes(id)).map(x => (x.client || {}).name).filter(Boolean);
}
async function delInbound(id) {
  const inb = (INB_ROWS || []).find(x => x.id === id);
  const names = ibBoundUsers(id);
  const who = names.length
    ? `这条入站上还绑着 ${names.length} 个用户（${names.slice(0,3).join("、")}${names.length>3?` 等 ${names.length} 个`:""}）。删除后他们会失去这条线路，订阅里这一段直接消失；用户本身不会被删，可以到用户页重新绑定。`
    : "这条入站上没有绑定用户。";
  const alt = "只想临时下线的话，可以先关掉开关，不用删。";
  if (!(await ask(`删除入站${inb?`「${inb.name}」`:""}`, `${who}\n\n${alt}\n\n运行中的配置不受影响，下次「应用配置」才会从内核移除。确定删除？`))) return;
  try {
    await req("/api/inbounds/"+id, { method:"DELETE" });
    toast(names.length ? `已删除；${names.length} 个用户已解除绑定` : "已删除", "ok",
      { label:"去应用", run: openApply });
    loadInbounds(); if (names.length) loadClients();
  } catch(e){ toast(e.message,"err"); }
}
// genSpider 换一个随机 spiderX。同时写回 settings：动态字段是按 settings
// 重建的，只改输入框的话，切一下传输方式就被冲掉了。
function genSpider() {
  const el = $("ib_f_spider");
  if (!el) return;
  const v = realityRandSpider();
  el.value = v;
  const s = ibGetSettings();
  s.spider_x = v;
  ibPutSettings(s);
  toast("已生成随机 spiderX：" + v, "info");
}

async function genReality(quiet) {
  try {
    // 不传 core：密钥是标准 X25519，后端用 crypto/ecdh 直接算，与内核无关
    const j = await req("/api/tools/reality-keypair", { method:"POST", body:{} });
    $("ib_f_privkey").value = j.private_key;
    $("ib_f_privkey").dataset.dirty = "1";
    $("ib_f_pubkey").value = j.public_key;
    if (!quiet) toast("已生成新的 Reality 密钥对：客户端需改用新公钥", "info");
    return j;
  } catch (e) {
    if (!quiet) toast("生成密钥对失败：" + e.message, "err");
    throw e;
  }
}

// ibDerivePub 由私钥推导公钥。手改私钥后必须重推，否则客户端拿到的 pbk
// 与服务端私钥不匹配，表现为"握手一直失败而服务端日志一切正常"。
async function ibDerivePub(quiet) {
  const pk = $("ib_f_privkey").value.trim();
  if (!pk) { if (!quiet) toast("先填私钥，或点「重新生成」", "warn"); return ""; }
  try {
    const j = await req("/api/tools/reality-keypair", { method:"POST", body:{ private_key: pk } });
    $("ib_f_pubkey").value = j.public_key;
    if (!quiet) toast("已由私钥推导出公钥");
    return j.public_key;
  } catch (e) {
    if (!quiet) toast(e.message, "err");
    throw e;
  }
}

async function ibCopyPub() {
  const v = $("ib_f_pubkey").value.trim();
  if (!v) { toast("还没有公钥", "warn"); return; }
  try { await navigator.clipboard.writeText(v); toast("公钥已复制"); }
  catch (e) { toast("复制失败，请手动选中：" + v, "err"); }
}

/* ---- Reality 握手目标择优 ----
   测的是「这台服务器 → 目标」的那段网络，这也正是客户端握手时要走的路：
   REALITY 服务端收到 ClientHello 后会把它转给 dest，dest 慢的话每个客户端
   每次握手都要多等这么久。所以这个数只能在这里测，在家里测没有意义。 */
let __destResults = [];
// 上一次「取 SNI」验过的名字（小写）。只用来判断「serverNames 首位可不可信」，
// 不做任何回填——验过的名单在弹窗里看得见，回填由用户点按钮决定。
let __sniVerified = null;

function openDestPick() {
  const cur = ($("ib_f_handshake") || {}).value || "";
  const port = +($("ib_f_hsport") || {}).value || 443;
  const lines = [];
  const push = v => { if (v && !lines.includes(v)) lines.push(v); };
  if (cur.trim()) push(cur.trim().includes(":") ? cur.trim() : cur.trim() + ":" + port);
  IB_HANDSHAKE_SITES.forEach(h => push(h + ":443"));
  $("dest_list").value = lines.join("\n");
  $("dest_msg").textContent = "";
  $("dest_result").innerHTML = `<div class="muted" style="font-size:12.5px">
    还没测。点「开始测速」会从这台服务器逐个真握手 3 次，按「可用 → 证书对得上 → 快」排序。</div>`;
  $("dest_sni").innerHTML = "";
  __destResults = [];
  __sniVerified = null;
  openModal("mDest");
}

// parseDestLines 每行一个 host 或 host:port（也认空格分隔）。
// 上限与后端 destProbeMaxCandidates 保持一致：多出来的会被后端整批拒绝，
// 在界面这一层就截断，避免用户填了 40 个却只得到一句「一次最多测 32 个」。
function parseDestLines(text) {
  const out = [];
  String(text || "").split(/[\s,]+/).forEach(s => {
    s = s.trim();
    if (!s || out.length >= 32) return;
    let host = s, port = 443;
    const i = s.lastIndexOf(":");
    if (i > 0 && /^\d+$/.test(s.slice(i + 1))) {
      host = s.slice(0, i);
      port = +s.slice(i + 1) || 443;
    }
    out.push({ host, port });
  });
  return out;
}

async function runDestProbe() {
  const cands = parseDestLines($("dest_list").value);
  if (!cands.length) { toast("先填至少一个目标", "warn"); return; }
  $("dest_msg").textContent = `正在实测 ${cands.length} 个目标（每个握手 3 次取中位数）…`;
  $("dest_result").innerHTML = "";
  $("dest_sni").innerHTML = "";
  __sniVerified = null;
  try {
    const j = await req("/api/tools/reality-dest", { method: "POST", body: { candidates: cands } });
    __destResults = j.results || [];
    renderDestResults();
    const ok = __destResults.filter(r => r.ok).length;
    $("dest_msg").textContent = `实测完成：${ok} / ${__destResults.length} 个可用` +
      (j.best ? `，推荐 ${j.best}` : "，没有一个可用——换个目标或确认这台机器能正常出网");
  } catch (e) {
    $("dest_msg").textContent = "";
    $("dest_result").innerHTML = `<div style="color:var(--err);font-size:12.5px">测速失败：${escHtml(e.message)}</div>`;
  }
}

function renderDestResults() {
  // 列数刻意少：说明太长时整张表会横着撑出弹窗，把「使用」按钮推到看不见的地方。
  // TLS / ALPN / 证书这些次要信息压到目标下面一行，主列只留结论与说明。
  const rows = (__destResults || []).map((r, i) => {
    const badge = !r.ok ? `<span class="badge b-err">不可用</span>`
      : !r.cert_ok ? `<span class="badge b-warn">证书不符</span>`
      : `<span class="badge b-ok">可用</span>`;
    const best = r.best ? ` <span class="badge b-acc">推荐</span>` : "";
    const info = [
      r.tls ? "TLS " + r.tls : "",
      r.alpn ? "ALPN " + r.alpn : "无 ALPN",
      r.issuer || "",
      r.days_left > 0 ? `证书 ${r.days_left} 天` : ""
    ].filter(Boolean).join(" · ");
    return `<tr>
      <td style="white-space:normal"><b style="font-size:12.5px">${escHtml(r.host)}</b><span class="muted">:${r.port}</span>
        <div class="muted" style="font-size:11.5px">${escHtml(info)}</div></td>
      <td class="ta-r num" style="white-space:nowrap">${r.ok ? r.ms + " ms" : "—"}</td>
      <td style="white-space:nowrap">${badge}${best}</td>
      <td style="font-size:12px;white-space:normal;word-break:break-word">${escHtml(r.detail || "")}${r.warning ? `<div class="muted" style="margin-top:2px">⚠ ${escHtml(r.warning)}</div>` : ""}</td>
      <td class="ta-r" style="white-space:nowrap">
        <button class="btn sm" data-act="useDest" data-args="${escJson([i])}"${r.ok ? "" : " disabled"}>使用</button>
        <button class="btn sm" data-act="collectSNI" data-args="${escJson([i])}"${r.ok ? "" : " disabled"} title="读这个目标的证书，验出能填进 serverNames 的域名">取 SNI</button>
      </td>
    </tr>`;
  }).join("");
  // table-layout:fixed + 固定列宽：失败行的 warning 是一长句，自动布局会把表格
  // 撑到弹窗外面，把「使用」按钮推到水平滚动区——用户根本看不见该点哪儿。
  $("dest_result").innerHTML = `<div class="tbl-wrap" style="margin-top:8px"><table style="table-layout:fixed">
    <colgroup><col style="width:26%"><col style="width:72px"><col style="width:104px"><col><col style="width:132px"></colgroup>
    <thead><tr><th>目标</th><th class="ta-r">握手</th><th>结论</th><th>说明</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

/* ---- 同站 SNI 收集 ----
   目标择优回答「填哪个 dest」，这里回答「serverNames 填什么」。
   REALITY 只接受名单里的 SNI，而该填哪些取决于 dest 那张证书覆盖了谁；
   接口会把证书里的域名逐个真握手验一遍，只有验过的才返回。 */
async function collectSNI(i) {
  const r = (__destResults || [])[i];
  if (!r) return;
  $("dest_msg").textContent = `正在读 ${r.host} 的证书，并逐个验证…`;
  $("dest_sni").innerHTML = `<div class="muted" style="font-size:12.5px;margin-top:8px">读取中…</div>`;
  try {
    const j = await req("/api/tools/reality-sni", { method:"POST", body:{ host: r.host, port: r.port } });
    renderSNIPanel(r, j);
    $("dest_msg").textContent = `「${r.host}」验出 ${(j.snis || []).length} 个可用 SNI（共试 ${j.tried} 个）`;
    // 结果在目标表格下方，弹窗高度有限时会被挡在折叠线外。
    // 不用平滑滚动：动画途中按钮还在动，点下去容易点空。
    const panel = $("dest_sni");
    if (panel && panel.scrollIntoView) panel.scrollIntoView({ block: "nearest" });
  } catch (e) {
    $("dest_msg").textContent = "";
    $("dest_sni").innerHTML = `<div style="color:var(--err);font-size:12.5px;margin-top:8px">取 SNI 失败：${escHtml(e.message)}</div>`;
  }
}

function renderSNIPanel(r, j) {
  const cert = j.cert || {};
  __sniVerified = new Set((j.snis || []).map(s => String(s.sni || "").toLowerCase()));
  const meta = [cert.issuer || "",
    cert.not_after ? "到期 " + cert.not_after : "",
    cert.days_left > 0 ? "剩 " + cert.days_left + " 天" : ""].filter(Boolean).join(" · ");
  const wc = (cert.wildcards || []).length
    ? `<div class="muted" style="font-size:11.5px;margin-top:2px">
        证书还覆盖 ${(cert.wildcards || []).map(escHtml).join("、")}——单级子域都能用，但下面只列真验过的</div>`
    : "";
  const snis = j.snis || [];
  const rows = snis.map(s => `<tr>
      <td class="mono" style="font-size:12px">${escHtml(s.sni)}</td>
      <td class="muted" style="font-size:11.5px">${escHtml(s.source || "")}</td>
      <td class="ta-r num" style="font-size:11.5px">${s.ms} ms</td>
      <td class="ta-r"><button class="btn sm" data-act="mergeSNI" data-args="${escJson([[s.sni]])}">加入</button></td>
    </tr>`).join("");
  const rej = (j.rejected || []).map(x =>
    `<div class="muted" style="font-size:11.5px">✗ <span class="mono">${escHtml(x.sni)}</span> — ${escHtml(x.detail || "")}</div>`).join("");
  $("dest_sni").innerHTML = `<div style="margin-top:12px;padding:10px 12px;border-radius:8px;
      background:rgba(127,127,127,.07);border:1px solid rgba(127,127,127,.22)">
    <div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:6px">
      <b style="font-size:12.5px">${escHtml(r.host)} 的合法 SNI</b>
      <span class="muted" style="font-size:11.5px">${escHtml(meta)}</span>
      <span style="flex:1"></span>
      ${snis.length ? `<button class="btn sm primary" data-act="mergeSNI" data-args="${escJson([snis.map(s => s.sni)])}">全部并入 serverNames</button>` : ""}
    </div>
    ${wc}
    ${snis.length ? `<div class="tbl-wrap" style="margin-top:6px"><table style="table-layout:fixed">
        <colgroup><col><col style="width:92px"><col style="width:66px"><col style="width:56px"></colgroup>
        <thead><tr><th>域名</th><th>来源</th><th class="ta-r">握手</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>`
      : `<div class="muted" style="font-size:12px">一个都没验过。${escHtml(j.note || "")}</div>`}
    ${rej ? `<div style="margin-top:8px"><div class="muted" style="font-size:11.5px">没验过的（不能填）：</div>${rej}</div>` : ""}
    ${j.note && snis.length ? `<div class="muted" style="font-size:11.5px;margin-top:8px">${escHtml(j.note)}</div>` : ""}
  </div>`;
}

// mergeSNI 把验过的域名并进 serverNames。只加不换：用户自己填的其它名字
// 可能来自别处（多目标轮换），删掉等于替他做决定。
function mergeSNI(names) {
  const sn = $("ib_f_snames");
  if (!sn) return;
  const cur = String(sn.value || "").split(/[\s,]+/).map(x => x.trim()).filter(Boolean);
  const seen = new Set(cur.map(x => x.toLowerCase()));
  let added = 0;
  (names || []).forEach(n => {
    n = String(n || "").trim().toLowerCase();
    if (!n || seen.has(n)) return;
    seen.add(n);
    cur.push(n);
    added++;
  });
  sn.value = cur.join(",");
  toast(added ? `已并入 ${added} 个 SNI（现在共 ${cur.length} 个）` : "这些域名已经在 serverNames 里了",
    added ? "ok" : "warn");
}

function useDest(i) {
  const r = (__destResults || [])[i];
  if (!r) return;
  const oldHost = ($("ib_f_handshake").value || "").trim().replace(/:\d+$/, "");
  $("ib_f_handshake").value = r.host;
  $("ib_f_hsport").value = r.port;
  // SNI 要跟着 dest 走：REALITY 只接受 serverNames 里的 SNI，而且导出时客户端
  // 拿**第一项**当 SNI——换了目标却把旧目标的域名留在首位，客户端就会拿一个
  // 新 dest 证书覆盖不到的名字去握手，直接连不上。
  //
  // 所以这里只做两件事：摘掉「旧 dest 主机名」那一项（它只是旧目标的镜像），
  // 再确保新目标的 SNI 在名单里。用户自己填的其它名字一律不动——那可能是
  // 他按轮换配的。
  const sn = $("ib_f_snames");
  const name = r.sni || r.host;
  const cur = String(sn.value || "").split(/[\s,]+/).map(x => x.trim()).filter(Boolean);
  // 目标没换（重复点同一个「使用」）时不要摘：那一项就是当前目标的域名，仍然有效，
  // 摘掉再追加只会把首位换掉。
  const changing = oldHost && oldHost.toLowerCase() !== String(r.host).toLowerCase();
  const kept = changing ? cur.filter(x => x.toLowerCase() !== oldHost.toLowerCase()) : cur.slice();
  const has = kept.some(x => x.toLowerCase() === name.toLowerCase());
  if (!has) kept.push(name);
  sn.value = kept.join(",");
  if (kept.length === 1) {
    toast(`已选用 ${r.host}:${r.port}，SNI 同步为 ${name}`);
  } else {
    // 客户端导出时取首位当 SNI。首位是不是可信的：等于目标自己的名字，
    // 或者刚被「取 SNI」验过。都不是就提醒一句，别让人带着一个错的首位走。
    const first = String(kept[0] || "").toLowerCase();
    const trusted = first === name.toLowerCase() || (__sniVerified && __sniVerified.has(first));
    toast(`已选用 ${r.host}:${r.port}；serverNames 现在 ${kept.length} 个，客户端会用首位 ${kept[0]}` +
      (trusted ? "" : "——它没被验证过是否在该目标的证书里"), trusted ? "ok" : "warn");
  }
  closeModal("mDest");
}

/* ---- 流量 ---- */
/* 用户用量：接口只给「按人累计」，没有连接级明细，
   所以这一页主视图是「按用户」而不是稿里的逐连接流水（见 D-03-1）。
   行数据留一份在 TR_ROWS，筛选与导出 CSV 都从这一份走，不重复请求。 */
let TR_ROWS = [];
async function loadTraffic() {
  try {
    const j = await req("/api/traffic"); // 后端已按用量降序排行
    TR_ROWS = j || [];
    renderTraffic();
  } catch (e) {}
}

function renderTraffic() {
    const q = ($("tr_q")?.value || "").trim().toLowerCase();
    const rows = TR_ROWS.filter(r => !q || String(r.name).toLowerCase().includes(q));
    // 合计按「全部用户」算，不跟着筛选走：筛出 0 个时合计仍是全站用量，
    // 否则筛一下合计就变 0，看着像数据丢了。只在渲染前累加一次。
    let totalAll = 0;
    TR_ROWS.forEach(r => { totalAll += r.total; });
    $("trtbody").innerHTML = rows.map((r, i) => {
      const pct = r.pct || 0;
      const bar = r.quota_gb
        ? `<span class="progress"><i style="width:${Math.min(100, pct).toFixed(1)}%;background:${pct>=100?"var(--err)":r.warn?"var(--warn)":"var(--ok)"}"></i></span> <span class="muted">${pct.toFixed(0)}%</span>`
        : '<span class="muted">—</span>';
      const st = !r.enabled ? '<span class="badge b-err">已停用</span>'
        : r.exceeded ? '<span class="badge b-err">已达配额</span>'
        : r.expired ? '<span class="badge b-err">已到期</span>'
        : r.expiring ? '<span class="badge b-warn">3天内到期</span>'
        : r.warn ? '<span class="badge b-warn">接近配额</span>'
        : '<span class="badge b-ok">正常</span>';
      return `<tr>
      <td class="muted mono tr-rank">${i + 1}</td>
      <td class="tr-user"><b>${r.name}</b></td>
      <td class="ta-r num" data-label="上行">${fmtBytes(r.up)}</td><td class="ta-r num" data-label="下行">${fmtBytes(r.down)}</td>
      <td class="ta-r num tr-total" data-label="合计"><b>${fmtBytes(r.total)}</b></td><td class="tr-usage" data-label="用量">${bar}</td>
      <td class="ta-r tr-quota" data-label="配额">${r.quota_gb ? r.quota_gb + " GB" : "不限"}</td>
      <td class="tr-status">${st}</td></tr>`;
    }).join("") || `<tr class="empty-row"><td colspan="8" class="empty">${TR_ROWS.length
      ? "没有匹配的用户名。"
      : "还没有流量记录。到「偏好与安全 → 流量统计」打开<b>开启流量统计</b>，保存后到「应用」生成配置并重启内核，之后这里才有数据。"}</td></tr>`;
    const st = $("st_traffic"); if (st) st.textContent = fmtBytes(totalAll);
    /* 一个用户都没有流量记录时收表头；按用户名筛空时表头留着。 */
    const trTbl = $("trtbody") && $("trtbody").closest("table");
    if (trTbl) trTbl.classList.toggle("is-empty", TR_ROWS.length === 0);
    const n = $("tr_n"); if (n) n.textContent = TR_ROWS.length ? String(TR_ROWS.length) : "—";
    const warn = TR_ROWS.filter(r => !r.enabled || r.exceeded || r.expired || r.expiring || r.warn).length;
    const foot = $("tr_foot");
    if (foot) foot.textContent = `共 ${TR_ROWS.length} 个用户${q ? `（筛出 ${rows.length} 个）` : ""} · 合计 ${fmtBytes(totalAll)}` +
      (warn ? ` · ${warn} 个需处理` : "");
}

/* 导出 CSV：数据就是表里这一份，不额外造字段；带 BOM 让 Excel 不把中文读成乱码。 */
function trExport() {
  if (!TR_ROWS.length) return toast("没有可导出的数据", "warn");
  const head = ["用户", "上行", "下行", "合计", "配额GB", "已用%", "状态"];
  const cell = v => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
  const lines = [head.join(",")].concat(TR_ROWS.map(r => [
    r.name, r.up, r.down, r.total, r.quota_gb || "", (r.pct || 0).toFixed(1),
    !r.enabled ? "已停用" : r.exceeded ? "已达配额" : r.expired ? "已到期" : r.expiring ? "3天内到期" : r.warn ? "接近配额" : "正常"
  ].map(cell).join(",")));
  const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `triune-traffic-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(`已导出 ${TR_ROWS.length} 行`, "ok");
}

$("tr_q")?.addEventListener("input", () => { if (typeof renderTraffic === "function") renderTraffic(); });
/* 时间范围是「分段不是页签」：只换数据不换页（稿 p3 说明第 2 条）。
   TR_DAYS 是当前区间，段选 on 态与页头文案都由它推导，不两处各写一遍。 */
let TR_DAYS = 30;
async function loadDaily(days) {
  if (days) TR_DAYS = +days;
  document.querySelectorAll("#tr_range button").forEach(bt => {
    const on = +JSON.parse(bt.dataset.args || "[0]")[0] === TR_DAYS;
    bt.classList.toggle("on", on); bt.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const note = $("tr_range_note"); if (note) note.textContent = "近 " + TR_DAYS + " 天";
  try {
    const points = await req("/api/traffic/daily?days=" + TR_DAYS);
    drawFlowChart($("tr_chart"), points, $("tr_tip"));
    const total = (points || []).reduce((s, p) => s + p.up + p.down, 0);
    $("tr_total").textContent = "区间合计: " + fmtBytes(total);
  } catch(e){}
}
function cssVar(n){ return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
function niceCeil(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1,2,5,10]) if (v <= m * p) return m * p;
  return 10 * p;
}
window.addEventListener("resize", () => { if (typeof redrawCharts === "function") redrawCharts(); });

/* ================= 图表引擎（纯 Canvas，无外部依赖） ================= */
function chartSetup(cv, h) {
  const dpr = window.devicePixelRatio || 1;
  const H = h || 200;
  // 宽度一律交给 CSS（.chart-wrap canvas{width:100%}），这里只按**量到的实际宽度**
  // 设位图尺寸，绝不写死 style.width。
  // 旧实现是 `clientWidth || 父宽 || 600` 再 `style.width = W + "px"`：容器还没布局
  // （display:none 的 view、刚插入的节点）时量到 0，就回落到 600 并把画布钉成 600px
  // 固定宽——卡片内宽只有 314px，右边直接被裁掉，正是手机上「图表宽度太大、
  // 显示不全」的成因。现在量不到就这轮不画，等切页/缩放的 redraw 再来。
  cv.style.width = "";
  const W = Math.round(cv.getBoundingClientRect().width);
  if (!W) return null;
  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  cv.style.height = H + "px";
  const ctx = cv.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  return { ctx, W, H };
}
function hexA(c, a) {
  c = (c || "").trim();
  if (!c) return "rgba(120,140,180," + a + ")";
  if (c.startsWith("rgb")) return c.replace(/rgba?\(([^)]+)\)/, (m, g) => "rgba(" + g.split(",").slice(0, 3).join(",") + "," + a + ")");
  if (c.length === 4) c = "#" + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
  const n = parseInt(c.slice(1), 16);
  return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
}
function smoothPath(ctx, pts) {
  if (!pts.length) return;
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    ctx.bezierCurveTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6,
                     p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
  }
}
function fmtRate(b) {
  if (!b) return "0";
  const u = ["B", "KB", "MB", "GB"]; let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  // 小于 10 且不是整数时保留一位：否则 0.5 B/s 被 toFixed(0) 舍成 1 B/s，
  // 实时速率的 y 轴会出现上下两行一模一样的「1 B/s」。
  const d = i ? 1 : (b < 10 && !Number.isInteger(b) ? 1 : 0);
  return b.toFixed(d) + " " + u[i];
}

/* —— 流量趋势：双序列平滑面积图 + 悬停十字线 —— */
function drawFlowChart(cv, points, tipEl) {
  // 空态不占满高：之前 268 高的空画布把「流量趋势」撑成首屏最大的一张卡，
  // 里面只有一句「还没有流量」。有数据才回到 268。
  const empty = !points || !points.length || points.every(p => !p.up && !p.down);
  // 概览首卡的类是 .card.ov-card，`closest(".wb-card")` 在这里返回 null，
  // 于是 .is-empty 从来没挂上过，空态那套收高度的规则一直没生效。
  const card = cv.closest(".wb-card, .ov-card, .ap-card");
  if (card) card.classList.toggle("is-empty", empty);
  // 概览首卡：画布吃掉卡里的剩余高度（稿要求这张卡吸收剩余高度）。
  // 高度从 .ov-cb 量，不从画布自己的父层量——父层高度由画布撑开，量它就成了循环。
  let ovH = 0;
  if (cv.id === "ov_chart" && !empty) {
    const cb = cv.closest(".ov-cb"), stats = cb && cb.querySelector(".ov-stats");
    if (cb) ovH = cb.clientHeight - (stats ? stats.offsetHeight : 0) - 14;
    // 卡被 flex 压矮时（1024×768 概览卡只有 166），.ov-cb 自己也是被画布撑高的，
    // 量出来仍是旧值，于是回退到 268 把画布画到卡外 —— 「更多数据」条就压在曲线上。
    // 这时改从卡片可用高度倒推。
    if (ovH < 160) {
      const cardEl = cv.closest(".wb-card") || cv.closest(".ov-card");
      if (cardEl) {
        const cs2 = getComputedStyle(cardEl);
        const head = cardEl.querySelector(".wb-head, .ov-card-h");
        const pad = parseFloat(cs2.paddingTop) + parseFloat(cs2.paddingBottom);
        const avail = cardEl.clientHeight - pad - (head ? head.offsetHeight : 0)
          - (stats ? stats.offsetHeight : 0) - 24;
        if (avail > 60) ovH = avail;
      }
    }
    if (ovH < 60) ovH = 0;
  }
  // 兜底不再回 268：容器装不下时画 120，宁可矮一点也不能画到卡外。
  // 空态按内容给高度：236 的空画布配上面那句「这段时间还没有流量」，
  // 在手机上就是半屏空白。
  const s = chartSetup(cv, ovH || (cv.id === "ov_chart" ? (empty ? 84 : 120) : (empty ? 96 : 236))); if (!s) return;
  const { ctx, W } = s;
  const H = s.H;
  if (!points || !points.length) return;
  const maxV = Math.max(1, ...points.map(p => p.up + p.down));
  // 全 0 时不画坐标轴：niceCeil(1) 会造出 0 B / 0.25 B / 0.5 B 这类
  // 根本不存在的刻度，看着像数据坏了。直接说「这段时间没有流量」。
  if (points.every(p => !p.up && !p.down)) {
    cv._geo = null;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = cssVar("--muted"); ctx.font = "13px " + (cssVar("--font") || "sans-serif");
    ctx.fillText("这段时间还没有流量", W / 2, H / 2 - 8);
    ctx.font = "11px " + (cssVar("--font") || "sans-serif");
    ctx.globalAlpha = .75;
    ctx.fillText("有客户端连上并入站跑起来后，这里会出现曲线", W / 2, H / 2 + 12);
    ctx.globalAlpha = 1;
    return;
  }
  const nice = niceCeil(maxV);
  const n = points.length;
  const cUp = cssVar("--chart-up"), cDn = cssVar("--chart-down");
  const cGrid = cssVar("--grid"), cText = cssVar("--muted");
  ctx.font = "11px " + (cssVar("--font") || "sans-serif");
  ctx.textBaseline = "middle";

  // Y 轴刻度先算好并测量最宽标签，动态决定左留白——
  // 否则 "46.57 GB" 这类长标签会被画布左缘裁掉首位数字，看起来像刻度错乱
  const tickLabels = [];
  for (let i = 0; i <= 4; i++) tickLabels.push(fmtBytes(nice * i / 4));
  let yw = 0; tickLabels.forEach(t => yw = Math.max(yw, ctx.measureText(t).width));
  const pad = { l: Math.min(W - 120, Math.ceil(yw) + 14), r: 10, t: 14, b: 24 };
  const cw = W - pad.l - pad.r, ch = H - pad.t - pad.b;
  const step = cw / Math.max(1, n - 1);

  // 网格三态：solid 通栏 / none 只留基线 / ticks 短刻线（皮肤令牌决定）
  const tGrid = cssVar("--chart-grid") || "solid";
  const tGridOp = parseFloat(cssVar("--chart-grid-op") || ".45");
  const tLw = parseFloat(cssVar("--chart-lw") || "2");
  const tCap = cssVar("--chart-cap") || "round";
  const tArea = parseFloat(cssVar("--chart-area") || ".34");
  const tGlow = cssVar("--chart-glow") === "1";
  const tPoint = cssVar("--chart-point") === "1";
  const tPointR = parseFloat(cssVar("--chart-point-r") || "0");
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + ch - ch * i / 4;
    ctx.fillStyle = cText; ctx.textAlign = "right";
    ctx.fillText(tickLabels[i], pad.l - 8, y);
    if (tGrid === "none" && i !== 0) continue;
    ctx.strokeStyle = cGrid; ctx.lineWidth = 1;
    ctx.globalAlpha = tGrid === "ticks" ? Math.min(1, tGridOp + .25) : tGridOp;
    ctx.beginPath();
    if (tGrid === "ticks") { ctx.moveTo(W - pad.r - 7, y + .5); ctx.lineTo(W - pad.r, y + .5); }
    else { ctx.moveTo(pad.l, y + .5); ctx.lineTo(W - pad.r, y + .5); }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const X = i => pad.l + step * i;
  const Y = v => pad.t + ch - ch * (v / nice);

  const series = [
    { key: "down", color: cDn, vals: points.map(p => p.down) },
    { key: "up", color: cUp, vals: points.map(p => p.up) }
  ];
  series.forEach(s => {
    const pts = s.vals.map((v, i) => [X(i), Y(v)]);
    // 面积
    ctx.beginPath(); smoothPath(ctx, pts);
    ctx.lineTo(pts[pts.length - 1][0], pad.t + ch);
    ctx.lineTo(pts[0][0], pad.t + ch);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, pad.t, 0, pad.t + ch);
    g.addColorStop(0, hexA(s.color, tArea));
    g.addColorStop(1, hexA(s.color, 0));
    ctx.fillStyle = g; ctx.fill();
    // 描线
    ctx.beginPath(); smoothPath(ctx, pts);
    ctx.strokeStyle = s.color; ctx.lineWidth = tLw; ctx.lineJoin = "round"; ctx.lineCap = tCap;
    if (tGlow) { ctx.shadowColor = hexA(s.color, .35); ctx.shadowBlur = 8; ctx.shadowOffsetY = 2; }
    ctx.stroke();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    if (tPoint) {
      // 点太密就只剩末点，否则曲线会被钉成一串珠子
      const dots = n <= 12 ? pts : [pts[pts.length - 1]];
      ctx.fillStyle = s.color;
      dots.forEach(q => { ctx.beginPath(); ctx.arc(q[0], q[1], tPointR, 0, Math.PI * 2); ctx.fill(); });
    }
  });

  // X 轴日期
  ctx.fillStyle = cText; ctx.textAlign = "center";
  const every = Math.max(1, Math.ceil(n / 7));
  points.forEach((p, i) => {
    if (i % every === 0 || i === n - 1) ctx.fillText(String(p.day || "").slice(5), X(i), H - 10);
  });

  // 交互层
  cv.__params = { lw: tLw, cap: tCap, grid: tGrid, gridOp: tGridOp, area: tArea,
                  glow: tGlow ? 1 : 0, point: tPoint ? 1 : 0, pointR: tPointR };
  cv._geo = { pts: points, X, Y, pad, cw, ch, tip: tipEl };
  if (!cv._hoverBound) {
    cv._hoverBound = true;
    cv.addEventListener("mousemove", e => {
      const g = cv._geo; if (!g) return;
      const r = cv.getBoundingClientRect();
      const mx = e.clientX - r.left;
      let idx = Math.round((mx - g.pad.l) / (g.cw / Math.max(1, g.pts.length - 1)));
      idx = Math.max(0, Math.min(g.pts.length - 1, idx));
      drawFlowChart(cv, g.pts, g.tip);
      drawCrosshair(cv, g, idx);
    });
    cv.addEventListener("mouseleave", () => {
      const g = cv._geo; if (!g) return;
      if (g.tip) g.tip.classList.remove("show");
      drawFlowChart(cv, g.pts, g.tip);
    });
  }
}
function drawCrosshair(cv, g, idx) {
  const { ctx } = { ctx: cv.getContext("2d") };
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const p = g.pts[idx];
  const x = g.X(idx);
  const cUp = cssVar("--chart-up"), cDn = cssVar("--chart-down");
  ctx.strokeStyle = cssVar("--muted"); ctx.globalAlpha = .45; ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(x, g.pad.t); ctx.lineTo(x, g.pad.t + g.ch); ctx.stroke();
  ctx.setLineDash([]); ctx.globalAlpha = 1;
  [["down", p.down, cDn], ["up", p.up, cUp]].forEach(([k, v, c]) => {
    const y = g.Y(v);
    ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = c; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = cssVar("--card"); ctx.stroke();
  });
  if (g.tip) {
    g.tip.innerHTML = `<div class="t-d">${p.day || ""}</div>
      <div class="t-r"><span><i style="background:${cDn}"></i>下行</span><b>${fmtBytes(p.down)}</b></div>
      <div class="t-r"><span><i style="background:${cUp}"></i>上行</span><b>${fmtBytes(p.up)}</b></div>
      <div class="t-r"><span>合计</span><b>${fmtBytes(p.up + p.down)}</b></div>`;
    g.tip.style.left = x + "px";
    g.tip.style.top = (g.pad.t + 8) + "px";
    g.tip.classList.add("show");
  }
}

/* —— 迷你折线（KPI 卡内） —— */
function drawSpark(cv, values, color) {
  const s = chartSetup(cv, 52); if (!s) return;
  const { ctx, W, H } = s;
  if (!values || values.length < 2) return;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => [ (W - 4) * i / (values.length - 1) + 2, H - 4 - (H - 10) * (v / max) ]);
  ctx.beginPath(); smoothPath(ctx, pts);
  ctx.lineTo(pts[pts.length - 1][0], H); ctx.lineTo(pts[0][0], H); ctx.closePath();
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, hexA(color, .35)); g.addColorStop(1, hexA(color, 0));
  ctx.fillStyle = g; ctx.fill();
  ctx.beginPath(); smoothPath(ctx, pts);
  const slw = parseFloat(cssVar("--chart-spark-lw") || "1.6");
  ctx.strokeStyle = color; ctx.lineWidth = slw; ctx.stroke();
}

/* —— 实时速率双线 —— */
function drawLiveChart(cv, hist) {
  const empty = !hist || hist.length < 2;
  const card = cv.closest(".wb-card");
  if (card) card.classList.toggle("is-empty", empty);
  const s = chartSetup(cv, empty ? 64 : 120); if (!s) return;
  const { ctx, W, H } = s;
  if (empty) {
    ctx.fillStyle = cssVar("--muted"); ctx.font = "12px " + (cssVar("--font") || "sans-serif");
    ctx.textAlign = "center"; ctx.fillText("等待采样数据…", W / 2, H / 2);
    return;
  }
  const max = Math.max(1, ...hist.map(h => Math.max(h.up, h.down)));
  const cUp = cssVar("--chart-up"), cDn = cssVar("--chart-down"), cGrid = cssVar("--grid");
  ctx.font = "10px " + (cssVar("--font") || "sans-serif");
  ctx.textBaseline = "middle";
  // 速率标签动态留白，避免长标签（如 "12.5 MB/s"）被左缘裁切
  let yw = 0;
  for (let i = 0; i <= 2; i++) yw = Math.max(yw, ctx.measureText(fmtRate(max * i / 2) + "/s").width);
  const pad = { l: Math.min(W - 100, Math.ceil(yw) + 12), r: 8, t: 10, b: 16 };
  const cw = W - pad.l - pad.r, ch = H - pad.t - pad.b;
  // 与趋势图同一套网格三态，别让「实时速率」还留着通栏网格
  const lGrid = cssVar("--chart-grid") || "solid";
  const lGridOp = parseFloat(cssVar("--chart-grid-op") || ".45");
  for (let i = 0; i <= 2; i++) {
    const y = pad.t + ch - ch * i / 2;
    ctx.fillStyle = cssVar("--muted"); ctx.textAlign = "right";
    ctx.fillText(fmtRate(max * i / 2) + "/s", pad.l - 6, y);
    if (lGrid === "none" && i !== 0) continue;
    ctx.strokeStyle = cGrid; ctx.lineWidth = 1;
    ctx.globalAlpha = lGrid === "ticks" ? Math.min(1, lGridOp + .25) : lGridOp;
    ctx.beginPath();
    if (lGrid === "ticks") { ctx.moveTo(W - pad.r - 7, y + .5); ctx.lineTo(W - pad.r, y + .5); }
    else { ctx.moveTo(pad.l, y + .5); ctx.lineTo(W - pad.r, y + .5); }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const X = i => pad.l + cw * i / (hist.length - 1);
  const Y = v => pad.t + ch - ch * (v / max);
  [{ key: "down", color: cDn }, { key: "up", color: cUp }].forEach(s => {
    const pts = hist.map((h, i) => [X(i), Y(h[s.key] || 0)]);
    ctx.beginPath(); smoothPath(ctx, pts);
    ctx.lineTo(pts[pts.length - 1][0], pad.t + ch); ctx.lineTo(pts[0][0], pad.t + ch); ctx.closePath();
    const g = ctx.createLinearGradient(0, pad.t, 0, pad.t + ch);
    g.addColorStop(0, hexA(s.color, .28)); g.addColorStop(1, hexA(s.color, 0));
    ctx.fillStyle = g; ctx.fill();
    ctx.beginPath(); smoothPath(ctx, pts);
    ctx.strokeStyle = s.color; ctx.lineWidth = parseFloat(cssVar("--chart-lw") || "2"); ctx.stroke();
  });
}

/* —— 环形图 —— */
function drawDonut(cv, items) {
  const s = chartSetup(cv, 172); if (!s) return;
  const { ctx, W, H } = s;
  const total = items.reduce((s, i) => s + i.value, 0);
  const cx = W / 2, cy = H / 2, r = Math.min(W, H) / 2 - 12;
  // 环厚按半径比例给，换画布尺寸不用重算；端帽由皮肤决定平头还是圆头
  const ratio = parseFloat(cssVar("--chart-donut-w") || ".38");
  const bw = r * ratio, rm = r - bw / 2;
  const cap = cssVar("--chart-donut-cap") || "butt";
  ctx.lineCap = cap;
  if (!total) {
    ctx.strokeStyle = cssVar("--line"); ctx.lineWidth = bw;
    ctx.beginPath(); ctx.arc(cx, cy, rm, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = cssVar("--muted"); ctx.font = "12px " + (cssVar("--font") || "sans-serif");
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("暂无流量", cx, cy);
    cv.__params = { w: ratio, cap };
    return;
  }
  const gap = cap === "round" ? .05 : Math.min(.012, 1.6 / total);
  let a = -Math.PI / 2;
  items.forEach(it => {
    const ang = it.value / total * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, rm, a + gap / 2, Math.max(a + gap / 2, a + ang - gap / 2));
    ctx.strokeStyle = it.color; ctx.lineWidth = bw; ctx.stroke();
    a += ang;
  });
  ctx.fillStyle = cssVar("--text"); ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "700 15px " + (cssVar("--font") || "sans-serif");
  ctx.fillText(fmtBytes(total), cx, cy - 7);
  ctx.fillStyle = cssVar("--muted"); ctx.font = "11px " + (cssVar("--font") || "sans-serif");
  ctx.fillText("总流量", cx, cy + 11);
  cv.__params = { w: ratio, cap };
}

/* —— 状态环（内核运行状态） —— */
function drawRing(cv, pct, color, label) {
  const s = chartSetup(cv, 92); if (!s) return;
  const { ctx, W, H } = s;
  const cx = W / 2, cy = H / 2, r = Math.min(W, H) / 2 - 9, lw = 7;
  ctx.lineCap = "round";
  ctx.strokeStyle = cssVar("--line"); ctx.lineWidth = lw;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  if (pct > 0) {
    ctx.strokeStyle = color; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, pct));
    ctx.stroke();
  }
  ctx.fillStyle = color; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = "700 15px " + (cssVar("--font") || "sans-serif");
  ctx.fillText(label, cx, cy);
}

/* ================= 仪表盘 ================= */
const DONUT_COLORS = ["--acc", "--chart-down", "--chart-4", "--chart-3", "--chart-5", "--warn"];

function ovCoresRunning() { return OV.cores.filter(c => c.running).length; }

function renderKpis() {
  const total = OV.traffic.reduce((s, r) => s + (r.total || 0), 0);
  const running = ovCoresRunning(), totalC = OV.cores.length;
  const statusUnknown = !STATUS_KNOWN;
  const coreVal = statusUnknown ? "—" : running + `<span class="unit">/ ${totalC}</span>`;
  const coreDelta = statusUnknown
    ? `状态未知 · 上次读到 ${totalC ? running + "/" + totalC : "无缓存"}，不代表现状`
    : (running === totalC && totalC ? "全部在线" : (totalC - running) + " 个未运行") + " · 各内核独立并存";
  // 三类计数分开报：「装了没」「生成配置没」「跑起来没」是三件事。只报一个
  // 「已有配置数」会让「路径齐全却显示 0」这种矛盾无处解释。
  const installed = OV.cores.filter(c => c.bin_found).length;
  const configured = OV.cores.filter(c => c.config_exists).length;
  const yesterday = OV.daily.length > 1 ? (OV.daily[OV.daily.length - 2].up + OV.daily[OV.daily.length - 2].down) : 0;
  const today = OV.daily.length ? (OV.daily[OV.daily.length - 1].up + OV.daily[OV.daily.length - 1].down) : 0;
  const delta = yesterday ? Math.round((today - yesterday) / yesterday * 100) : 0;
  const deltaHTML = yesterday
    ? `<span class="${delta >= 0 ? "up" : "down"}">${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta)}%</span> 较昨日`
    : "暂无对比数据";
  $("kpis").innerHTML = `
    <div class="kpi${statusUnknown ? " stale" : ""}">
      <div class="kpi-top"><div class="kpi-ic">${svgIcon("cores",19)}</div>
        <div class="kpi-lb">内核运行中</div></div>
      <div class="kpi-val">${coreVal}</div>
      <div class="kpi-delta">${coreDelta}</div>
    </div>
    <div class="kpi">
      <div class="kpi-top"><div class="kpi-ic">${svgIcon("clients",19)}</div>
        <div class="kpi-lb">用户总数</div></div>
      <div class="kpi-val">${CLIENT_N}</div>
      <div class="kpi-delta">${OV.traffic.filter(r => r.enabled).length} 个启用中 · ${OV.traffic.filter(r => !r.enabled).length} 个停用</div>
    </div>
    <div class="kpi">
      <div class="kpi-top"><div class="kpi-ic">${svgIcon("traffic",19)}</div>
        <div class="kpi-lb">累计流量</div></div>
      <div class="kpi-val">${total ? fmtBytes(total) : "—"}</div>
      <div class="kpi-delta">${total ? deltaHTML : "还没有记到流量 · 统计没开或没人连"}</div>
    </div>
    <div class="kpi">
      <div class="kpi-top"><div class="kpi-ic">${svgIcon("inbounds",19)}</div>
        <div class="kpi-lb">入站数量</div></div>
      <div class="kpi-val">${INB_N}</div>
      <div class="kpi-delta">${installed} 个已装二进制 · ${configured} 个已生成配置</div>
    </div>`;
}

/* 环卡状态：bin_set / bin_found / config_exists / running 是同一份事实的四种取值，
   必须在一处按优先级判定一次。以前文案与圆环各自 if/else，两个分支都漏了 bin_*，
   于是「填了路径、装了二进制、只是还没生成配置」会被写成「未配置二进制路径」，
   和「更新与证书」页显示的路径、版本当场互否——用户看到两个页面各说一套。
   新增状态只改这里，两个渲染点跟着走，不会再分叉。 */
function ringState(c) {
  if (c.running) return { pct: 1, tone: "--ok", label: "运行", st: "配置与进程正常" };
  if (!c.bin_set) return { pct: 0, tone: "--muted", label: "未配", st: "未设置内核二进制路径" };
  if (!c.bin_found) return { pct: 0, tone: "--err", label: "失效", st: "已设路径，但文件不存在" };
  if (!c.config_exists) return { pct: .3, tone: "--warn", label: "待配", st: "二进制已就绪，尚未生成配置" };
  return { pct: .5, tone: "--warn", label: "待启", st: "有配置但未运行" };
}

function renderRings() {
  const el = $("ov_rings");
  if (!el) return;
  if (!STATUS_KNOWN) {
    if (!OV.cores.length) {
      el.innerHTML = `<div class="muted" style="grid-column:1/-1">内核状态未知：读不到 /api/status</div>`;
      return;
    }
    el.innerHTML = OV.cores.map((c, i) => {
      const s = ringState(c);
      return `<div class="ring-card stale">
        <canvas id="ring_${i}" height="92"></canvas>
        <div class="nm">${c.core}</div><div class="st" title="上次成功读到：${s.st}">状态未知 · 上次 ${s.label}</div></div>`;
    }).join("");
    OV.cores.forEach((c, i) => {
      const cv = $("ring_" + i); if (!cv) return;
      drawRing(cv, 0, cssVar("--muted"), "未知");
    });
    return;
  }
  if (!OV.cores.length) { el.innerHTML = `<div class="muted" style="grid-column:1/-1">未获取到内核状态</div>`; return; }
  el.innerHTML = OV.cores.map((c, i) => {
    const s = ringState(c);
    return `<div class="ring-card">
      <canvas id="ring_${i}" height="92"></canvas>
      <div class="nm">${c.core}</div><div class="st">${s.st}</div></div>`;
  }).join("");
  OV.cores.forEach((c, i) => {
    const cv = $("ring_" + i); if (!cv) return;
    const s = ringState(c);
    drawRing(cv, s.pct, cssVar(s.tone), s.label);
  });
}

function renderDonut() {
  const items = OV.traffic.filter(r => r.total > 0).sort((a, b) => b.total - a.total).slice(0, 6);
  const cv = $("ov_donut"); if (!cv) return;
  const data = items.map((r, i) => ({
    name: r.name, value: r.total,
    color: cssVar(DONUT_COLORS[i % DONUT_COLORS.length]) || cssVar("--acc")
  }));
  drawDonut(cv, data);
  const lg = $("ov_legend");
  if (lg) {
    const total = OV.traffic.reduce((s, r) => s + (r.total || 0), 0) || 1;
    lg.innerHTML = data.length ? data.map(d =>
      `<span class="li" style="width:100%"><i style="background:${d.color}"></i>
        <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${d.name}</span>
        <b style="color:var(--text);font-variant-numeric:tabular-nums">${fmtBytes(d.value)}</b>
        <span style="width:44px;text-align:right">${(d.value / total * 100).toFixed(1)}%</span></span>`).join("")
      : `<span class="muted">暂无流量数据 —— 需在设置中开启统计并应用生效</span>`;
    lg.style.flexDirection = "column";
    lg.style.gap = "9px";
    // 空态只有一句话，flex:1 会把它推到卡中间、离环形图 400 多像素。
    lg.style.flex = data.length ? "1" : "0 1 auto";
  }
}

function renderRank() {
  const el = $("ov_rank"); if (!el) return;
  const rows = OV.traffic.filter(r => r.total > 0).sort((a, b) => b.total - a.total).slice(0, 6);
  const max = rows.length ? rows[0].total : 1;
  el.innerHTML = rows.length ? rows.map((r, i) => {
    const flag = r.exceeded ? ' <span style="color:var(--err)" title="已达配额">✕</span>'
      : r.warn ? ' <span style="color:var(--warn)" title="接近配额">⚠</span>' : "";
    return `<div class="rank-row"><span class="idx">${i + 1}</span>
      <span class="nm" title="${r.name}">${r.name}${flag}</span>
      <span class="vl">${fmtBytes(r.total)}</span>
      <span class="bar"><i style="width:${(r.total / max * 100).toFixed(1)}%"></i></span></div>`;
  }).join("")
    : `<div class="muted" style="padding:14px 2px">暂无流量数据</div>`;
}

function renderMiniStats() {
  const el = $("ov_stats"); if (!el) return;
  const d = OV.daily || [];
  const total = d.reduce((s, p) => s + p.up + p.down, 0);
  const peak = d.reduce((m, p) => (p.up + p.down) > (m.v || 0) ? { v: p.up + p.down, day: p.day } : m, {});
  const active = d.filter(p => p.up + p.down > 0).length;
  // 三个 0 并排占一整行没有信息量，还把空态卡撑高。零流量时收成一行。
  if (!total) {
    el.classList.add("empty");
    el.innerHTML = `<div class="ms-zero" style="padding:8px 14px;border:0;background:transparent">区间合计 0 · 日均 0 · 暂无峰值</div>`;
    return;
  }
  el.classList.remove("empty");
  el.innerHTML = `
    <div><div class="ms-l">区间合计</div><div class="ms-v">${fmtBytes(total)}</div></div>
    <div><div class="ms-l">日均流量</div><div class="ms-v">${fmtBytes(d.length ? total / d.length : 0)}</div></div>
    <div><div class="ms-l">峰值日${peak.day ? " · " + String(peak.day).slice(5) : ""}</div><div class="ms-v">${fmtBytes(peak.v || 0)}</div></div>`;
}

/* ================= 概览型：四个快捷动作（稿 248–253） =================
   这四个都必须在「这一屏」里把事推进一步，不能只是跳页的别名。
   能力边界照实来：应用/重启合成一条真实链路（apply = 渲染→校验→替换→重启），
   测速走逐入站真握手，新建备份与 CLI `backup` 同一条打包路径。 */
function ovApplyAll() { openApply(); }

async function ovRestartCore() {
  if (isViewer()) { toast("当前账号为只读角色，无权重启内核", "err"); return; }
  const cores = (OV.cores || []).filter(c => c.running);
  if (!cores.length) { toast("没有运行中的内核可重启", "warn"); return; }
  const core = cores.length === 1 ? cores[0].core : (cores.find(c => c.core === OV.core) || cores[0]).core;
  if (!(await ask("重启内核", `将重新渲染并校验「${core}」的当前配置，通过后原子替换并重启内核。校验失败时运行中的配置不受影响。继续？`))) return;
  try {
    const j = await req("/api/apply", { method:"POST", body:{ core, note:"overview restart" } });
    toast(`已重启 · 修订 #${j.revision_id} · 校验${j.validated ? "通过" : "跳过"}`);
    loadStatus({ quiet:true }); loadOverview();
  } catch (e) { toast(e.message, "err"); }
}

async function ovSpeedTest() {
  /* 「测速」在这里是逐入站真握手（GET /api/inbounds/{id}/check），
     不是拿一个数字糊人：每个入站到底能不能连、握手多久，是这台机器最常被问的事。 */
  if (!INB.length) { toast("还没有入站可测", "info"); return; }
  toast(`正在逐个握手 ${INB.length} 个入站…`, "info");
  const rows = [];
  for (const ib of INB) {
    const t0 = performance.now();
    try {
      await req(`/api/inbounds/${ib.id}/check`);
      rows.push({ name: ib.name || ("#" + ib.id), ok: true, ms: Math.round(performance.now() - t0) });
    } catch (e) {
      rows.push({ name: ib.name || ("#" + ib.id), ok: false, ms: 0 });
    }
  }
  const okN = rows.filter(r => r.ok).length;
  const avg = okN ? Math.round(rows.filter(r => r.ok).reduce((a, r) => a + r.ms, 0) / okN) : 0;
  toast(`测速完成：${okN}/${rows.length} 个可达` + (okN ? ` · 平均 ${avg} ms` : ""), okN === rows.length ? "ok" : "warn");
  const bad = rows.filter(r => !r.ok);
  if (bad.length) toast("不可达：" + bad.map(r => r.name).join("、"), "err");
}

async function ovNewBackup() {
  if (!(await ask("新建备份", "将把数据目录打包成一份归档（含密码哈希与订阅令牌），并按保留策略轮转旧归档。继续？"))) return;
  try {
    const j = await req("/api/backups/create", { method:"POST", body:{} });
    toast(`备份完成 · ${fmtBytes(j.size || 0)}` + ((j.removed || []).length ? ` · 轮转删除 ${j.removed.length} 份` : ""));
    loadBackupInventory().catch(() => {});
  } catch (e) { toast("备份失败：" + e.message, "err"); }
}

/* 「稍后」只是把这条提示收起这一次，不改任何状态：待办还在，下次进页面还看得见。 */
function ovAlertLater() {
  const el = $("ov_alert");
  if (el) el.hidden = true;
}

let OV_DAYS = 14;
/* 区间切换只换询问的天数，不换图：图表与三格统计都从同一份 daily 渲染，
   所以切完必须两处一起重画，否则会出现「图是 7 天、下面的合计还是 14 天」。 */
async function ovRange(days) {
  OV_DAYS = days;
  document.querySelectorAll("#ov_range_seg button").forEach(b => {
    const on = String(b.dataset.args || "").indexOf(String(days)) >= 0;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const lbl = $("ov_range");
  if (lbl) lbl.textContent = `近 ${days} 天 · 上行 / 下行`;
  try { OV.daily = (await req(`/api/traffic/daily?days=${days}`)) || []; } catch (e) { /* 保留上一次的序列 */ }
  drawOverviewChart(); renderMiniStats();
}

function drawOverviewChart() {
  const cv = $("ov_chart"); if (!cv) return;
  // 一条流量都没有时，双卡等高会把「入站流量」拉成半屏空白（692 高里只有一句
  // 「这段时间还没有流量」）。空态按内容走高度，页面别被一张空卡吃掉。
  const empty = !OV.daily.length || OV.daily.every(p => !p.up && !p.down);
  const pair = cv.closest(".ov-pair");
  if (pair) pair.classList.toggle("pair-empty", empty);
  drawFlowChart(cv, OV.daily, $("ov_tip"));
  const total = OV.daily.reduce((s, p) => s + p.up + p.down, 0);
  const el = $("ov_total");
  if (el) el.textContent = "区间合计 " + fmtBytes(total) + " · 日均 " + fmtBytes(OV.daily.length ? total / OV.daily.length : 0);
}

/* 内核卡七行：只写「这台机器确实有数」的字段。
   运行时长、活动连接、DNS 查询率需要内核 telemetry，当前后端没有采集入口，
   这里就不摆一排「—」占位——没数的一行比少一行更让人怀疑整页都在糊。 */
function renderOvKv() {
  const box = $("kvlist");
  if (!box) return;
  const cores = OV.cores || [];
  const run = cores.filter(c => c.running).length;
  const stop = cores.filter(c => !c.running && c.bin_set).length;
  const main = cores.find(c => c.core === OV.core) || cores.find(c => c.running) || cores[0] || {};
  const name = $("kv_core_name");
  if (name) name.textContent = main.version ? String(main.version).split(" ").slice(0, 2).join(" ") : (main.core || "—");
  const bd = $("kv_cores_bd");
  if (bd) {
    bd.innerHTML = [
      run ? `<span class="badge b-ok">${run} 运行中</span>` : "",
      stop ? `<span class="badge b-idle">${stop} 已停止</span>` : "",
      // 「未配置」读成「配置有问题」；这里其实是「没有可用的内核二进制，也没有在跑的」。
    ].filter(Boolean).join(" ") || `<span class="badge b-idle">未装内核</span>`;
  }
  const driftDirty = (OV.driftDirty || []).length;
  const rows = [
    ["运行状态", `${run} 运行中 · ${stop} 已停止`, "num"],
    ["当前配置", driftDirty ? `${driftDirty} 个内核有改动待应用` : "已应用 · 与当前配置一致", ""],
    ["入站", `${INB_N}`, "num"],
    ["用户", `${CLIENT_N}`, "num"],
  ];
  // 备份与证书是「这台机器还健康吗」的另一半，和运行状态同属一眼看板；
  // 取不到时写清状态（还没有备份 / 没有证书），不留空行也不摆占位符。
  if (OV.backupRow) rows.push(OV.backupRow);
  if (OV.certRow) rows.push(OV.certRow);
  box.innerHTML = rows.map(([k, v, cls]) =>
    `<div class="kv"><span class="k">${escHtml(k)}</span><span class="v ${cls}">${escHtml(String(v))}</span></div>`).join("");
}

/* 提示条：一行说清「有几件要处理、最早一件什么时候」，没有就整条不出现。
   数据只来自 /api/drift（哪个内核有未应用的改动），不编造修订条数。 */
function renderOvAlert() {
  const box = $("ov_alert"), txt = $("ov_alert_text");
  if (!box || !txt) return;
  const dirty = OV.driftDirty || [];
  if (!dirty.length) { box.hidden = true; return; }
  const names = dirty.map(d => d.core).join("、");
  const never = dirty.every(d => d.reason === "never_applied");
  txt.textContent = never
    ? `「${names}」还没有应用过配置：端口与用户数要应用后才真正生效`
    : `「${names}」有改动尚未应用：内核里跑的仍是上一份配置`;
  box.hidden = false;
}

async function loadOverview() {
  try {
    const [daily, traffic] = await Promise.all([
      req("/api/traffic/daily?days=14").catch(() => []),
      req("/api/traffic").catch(() => [])
    ]);
    OV.daily = daily || [];
    OV.traffic = traffic || [];
    // 内核状态只走 loadStatus 这一个入口：它同时更新顶栏、STATUS_KNOWN 和 OV.cores。
    // 以前这里再单独请求一次 /api/status，两个请求一成一败时，顶栏和环卡会各说一套。
    try {
      const d = await req("/api/drift");
      OV.driftDirty = ((d && d.cores) || []).filter(c => c.dirty);
    } catch (e) { OV.driftDirty = []; }
    // 提示条与内核卡先画：它们只依赖 drift 与缓存计数。
    // 原来放在 loadStatus 后面，status 一失败整段被外层 catch 吞掉，
    // 表现是「提示条永远不出现」——一条真正该被看见的提示，输在一个静默的 catch 上。
    renderOvKv(); renderOvAlert();
    // 备份/证书与 status 并行取：它们只补内核卡两行，失败就少两行，不影响主信息。
    const [bk, ct] = await Promise.all([
      req("/api/backups/inventory").catch(() => null),
      req("/api/certs").catch(() => null),
    ]);
    if (bk) {
      const list = (bk.archives || bk.entries || []).slice();
      const when = a => String(a.mod_time || a.created_at || "");
      list.sort((a, b) => when(b).localeCompare(when(a)));
      const a = list[0];
      OV.backupRow = a
        ? ["最近备份", `${fmtBytes(a.size || a.bytes || 0)} · ${when(a).replace("T", " ").slice(5, 16)}`, "num"]
        : ["备份", "还没有备份", ""];
    }
    if (Array.isArray(ct)) {
      OV.certRow = ["证书", ovCertSummary(ct), "num"];
    }
    renderOvKv();
    await loadStatus({ quiet: true }).catch(e => console.warn("status", e));
    renderOvKv(); renderOvAlert();
    renderKpis(); drawOverviewChart(); renderMiniStats(); renderRings(); renderDonut(); renderRank();
  } catch (e) { console.warn("overview", e); }
}

function redrawCharts() {
  if ($("v-overview") && $("v-overview").classList.contains("active")) {
    drawOverviewChart(); renderRings(); renderDonut();
  }
  if ($("v-traffic") && $("v-traffic").classList.contains("active")) loadDaily();
}

/* ---- 导入 ---- */
async function doImport() {
  try {
    const j = await req("/api/import", { method:"POST", body:{ text:$("im_text").value } });
    const ok = (j.created||[]).length, sk = (j.skipped||[]).length;
    $("immsg").innerHTML =
      (j.created||[]).map(s => `<div class="muted" style="color:var(--ok)">✓ ${escHtml(s)}</div>`).join("") +
      (j.skipped||[]).map(s => `<div class="muted">= ${escHtml(s)}</div>`).join("") +
      (j.failed||[]).map(s => `<div class="muted" style="color:var(--err)">✕ ${escHtml(s)}</div>`).join("") +
      (j.parse_errors||[]).map(s => `<div class="muted" style="color:var(--err)">✕ 解析失败: ${escHtml(s)}</div>`).join("");
    if (ok) { toast(`已导入 ${ok} 条外部节点` + (sk ? `，跳过 ${sk} 条重复` : "")); loadExternal(); }
    else if (sk) toast(`这 ${sk} 条已经在列表里了`, "info");
  } catch (e) { toast(e.message, "err"); }
}

/* ---- 出站 / 路由 / DNS（只读）---- */
// 这一页不做任何配置：服务端出站固定 direct，展示的只是"渲染出来是什么"。
// 价值在排障——「我导入的路由规则到底生效了没」「统计规则的顺序对不对」
// 这两个问题，看渲染结果最快。
/* 这个域名会走哪：一次问一句，答一句。
   口径必须带「可信程度」——同一句「走 PROXY」，在「前面什么都没有」和
   「前面压着三条规则集」两种情况下含义完全不同，只给去向等于骗人。 */
const RQ_POL = { DIRECT: ["b-idle", "直连"], PROXY: ["b-acc", "走代理"], REJECT: ["b-err", "拦截"] };
const RQ_VERDICT = {
  certain: ["b-ok", "确定"],
  "after-skipped": ["b-warn", "前面有没参与判断的规则"],
  never: ["b-err", "没有规则命中"],
};

async function explainRoute(v) {
  const input = $("rq_domain"), box = $("rq_out");
  if (!box) return;
  const domain = (typeof v === "string" && v.trim()) ? v.trim() : (input ? input.value.trim() : "");
  if (!domain) {
    box.innerHTML = `<div class="muted">先输入一个域名。</div>`;
    if (input) input.focus();
    return;
  }
  const core = $("ob_core") ? $("ob_core").value : "";
  box.innerHTML = `<div class="muted">查询中…</div>`;
  let j;
  try { j = await req("/api/route/explain?domain=" + encodeURIComponent(domain) + (core ? "&core=" + core : "")); }
  catch (e) { box.innerHTML = `<div style="color:var(--err)">${escHtml(e.message)}</div>`; return; }
  renderRouteExplain(j);
}

function renderRouteExplain(j) {
  const box = $("rq_out");
  if (!box) return;
  if (j.render_error) {
    box.innerHTML = `<div style="color:var(--err)">渲染失败：${escHtml(j.render_error)}</div>`;
    return;
  }
  const vd = RQ_VERDICT[j.verdict] || ["b-idle", j.verdict || "—"];
  let head;
  if (j.hit) {
    const pol = RQ_POL[j.hit.policy] || ["b-idle", j.hit.policy || "—"];
    head = `<div class="rq-res">
        <code class="mono">${escHtml(j.domain)}</code>
        <span class="ob-arrow">→</span>
        <span class="badge ${pol[0]}">${escHtml(pol[1])}</span>
        <span class="muted">第 ${j.hit.index} 条${j.rules_total ? ` · 共 ${j.rules_total} 条` : ""}</span>
        <span class="badge ${vd[0]}">${escHtml(vd[1])}</span>
      </div>
      <div style="margin-top:8px"><code class="rq-rule">${escHtml(j.hit.rule)}</code></div>`;
  } else {
    head = `<div class="rq-res"><code class="mono">${escHtml(j.domain)}</code>
        <span class="badge ${vd[0]}">${escHtml(vd[1])}</span></div>`;
  }
  const notes = (j.notes || []).map(n => `<li>${escHtml(n)}</li>`).join("");
  box.innerHTML = head + (notes ? `<ul class="rq-notes">${notes}</ul>` : "");
}

async function loadOutbounds() {
  const core = $("ob_core").value;
  let j;
  try { j = await req("/api/outbounds?core=" + core); }
  catch (e) { j = { render_error: e.message }; }
  renderOutbounds(j);
}

/* 出站与路由（稿 p4）：三张卡按「路由 → 出站 → DNS」的因果排，
   下面是命中明细。稿里的延迟 / 在线 / 查询数 / 缓存命中率 / FakeIP 池
   这五个数字**接口不提供**，一律不造：缺的字段直接不着墨，
   整块拿不到的写「—」并说明原因（稿 p11 三态口径）。 */
function renderOutbounds(j) {
  const outs = j.outbounds || [], rules = j.route_rules || [];
  const err = j.render_error;

  const rulesBox = $("ob_rules");
  if (err) {
    rulesBox.innerHTML = `<div style="color:var(--err);font-size:12.5px">渲染失败：${escHtml(err)}</div>`;
  } else {
    const rows = rules.map(r => `
      <div class="ob-rule">
        <span class="chip ghost">${r.index}</span>
        <span class="ob-cond" title="${escHtml(r.summary || "—")}">${escHtml(r.summary || "—")}</span>
        <span class="ob-arrow">→</span>
        <span class="mono">${escHtml(r.outbound || "—")}</span>
        <span class="ob-src">${r.source === "panel" ? "面板" : "导入"}</span>
      </div>`);
    rows.push(`
      <div class="ob-rule">
        <span class="chip ghost">默认</span>
        <span class="ob-cond" title="其余流量">其余流量</span>
        <span class="ob-arrow">→</span>
        <span class="mono">final · ${escHtml((outs[0] && outs[0].tag) || "direct")}</span>
        <span class="ob-src">内置</span>
      </div>`);
    rulesBox.innerHTML = `<div class="ob-rules">${rows.join("")}</div>
      <div class="ob-foot"><span>规则 <b>${rules.length}</b> 条</span>
      <span>导入 <b>${rules.filter(r => r.source !== "panel").length}</b> 条</span></div>`;
  }

  $("ob_out_n").textContent = outs.length ? `${outs.length} 条` : "—";
  $("obtbody").innerHTML = outs.map(o => `<tr>
      <td class="mono">${escHtml(o.tag)}</td>
      <td class="muted">${escHtml(o.type)}</td>
      <td class="ta-r">${o.source === "imported" ? "导入" : "内置"}</td>
    </tr>`).join("") || `<tr><td colspan="3" class="muted">没有任何出站</td></tr>`;

  // DNS：只有「上游」和「这段 DNS 是谁写的」两个事实可读，其余统计项不给。
  const servers = (j.dns && j.dns.servers) || [];
  // 只数「有地址的上游」：有的内核会写空地址的占位 server，
  // 按数组长度报「2 条」但上游显示「内核默认」会自相矛盾。
  const upList = servers.map(x => x.address).filter(Boolean);
  const up = upList.slice(0, 2).join(" · ");
  $("ob_dns_src").textContent = j.dns ? (j.dns_imported ? "来自导入配置" : "面板渲染") : "无 dns 段";
  // 没有 dns 段时三行 KV 里两行是「—」，读者还是不知道内核按什么解析。
  // 一行说清结论，比三行占位有用。命中统计与「活跃连接」卡重复，不在这里再说一次。
  $("ob_dns_kv").innerHTML = j.dns
    ? `<div class="kv"><span class="k">上游</span><span class="v">${escHtml(up || "系统 DNS")}</span></div>
    <div class="kv"><span class="k">上游条数</span><span class="v">${upList.length}</span></div>`
    : `<div class="kv"><span class="k">上游</span><span class="v">系统 DNS</span></div>`;

  // 命中明细：交给内核的连接列表。旧实现在这里写死「当前内核不记录逐条命中」，
  // 那只对 xray 成立——mihomo / sing-box 都记，写了会让人白跑一趟日志。
  loadConnections(j.core);
}

/* 活跃连接：内核 clash 兼容接口的 /connections。
   与上面「这个域名会走哪」是一对——一个按规则算，一个看内核实际怎么处置。
   域名列的三态是这块的重点：客户端给的域名 / 嗅探补回的 / 只剩 IP。
   最后一种就是 KL-12 的症状：域名规则匹配不到，流量落进兜底。 */
async function loadConnections(core) {
  core = core || $("ob_core").value;
  let j;
  try { j = await req("/api/connections?core=" + core); }
  catch (e) { j = { core: core, supported: false, items: [], note: e.message }; }
  renderConnections(j);
}

function fmtAge(sec) {
  sec = Math.max(0, sec | 0);
  if (sec < 60) return sec + "s";
  if (sec < 3600) return Math.floor(sec / 60) + "m " + (sec % 60) + "s";
  return Math.floor(sec / 3600) + "h " + Math.floor((sec % 3600) / 60) + "m";
}

function hhmmss(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return d.toTimeString().slice(0, 8);
}

const CONN_HOST_TIP = "这条连接里没有域名：客户端直连 IP，或端口不在嗅探范围。域名规则按名字匹配，"
  + "匹配不到就会落进兜底——这正是「明明写了规则却没生效」最常见的原因。";

function renderConnections(j) {
  const sub = $("ob_hit_sub"), body = $("obhbody");
  const items = j.items || [];
  // 表体一变就要重算要不要横滚提示：进页那一刻表是空的，算过一次「不用滑」，
  // 数据填进来后如果变宽，提示不该缺席；窄屏列已收窄不溢出时，提示也不该留着骗人。
  const settle = () => { try { markScrollableTables(); } catch (e) {} };
  // 没有行可列时表头只是指着一片空白，给卡挂 is-empty 让 CSS 收掉 thead。
  const hitsCard = body.closest(".ob-hits");
  const markEmpty = (isEmpty) => { if (hitsCard) hitsCard.classList.toggle("is-empty", isEmpty); };
  if (!j.supported) {
    // 状态词跟着 reason 走：「内核不提供」「没开统计」「读不到」是三件不同的事，
    // 三种都写「读不到明细」，会把「去设置里开一下开关」这种情况藏起来。
    sub.textContent = j.reason === "core" ? "内核不提供"
      : j.reason === "stats-off" ? "没开流量统计" : "读不到明细";
    markEmpty(true);
    body.innerHTML = `<tr><td colspan="5" class="muted">${escHtml(j.note || "读不到连接列表。")}</td></tr>`;
    settle(); return;
  }
  if (!items.length) {
    markEmpty(true);
    sub.textContent = "当前没有活跃连接";
    body.innerHTML = `<tr><td colspan="5" class="muted">现在没有活跃连接。这里只列「还活着」的连接，
      请求一结束就不在了——要抓某一下，刷新的时机比时间范围更重要。</td></tr>`;
    settle(); return;
  }
  markEmpty(false);
  sub.textContent = items.length + " 条 · 内核记录";
  body.innerHTML = items.map(it => {
    // 「嗅探」是备注不是标签：它说明域名是补回来的，不是客户端给的。
    // 用浅色小字而不是 badge——信息安静，才不会和「没有域名」这种真警示抢注意力。
    const host = it.host
      ? `${escHtml(it.host)}${it.host_src === "sniff" ? '<span class="muted" style="font-size:11px"> 嗅探</span>' : ""}`
      : `<span class="badge b-warn" title="${escHtml(CONN_HOST_TIP)}">没有域名</span>`;
    // sing-box 的 destinationIP 可能为空：这时 target 只剩「:443」，
    // 直接甩给读者等于考他网络语法，写成「端口 443」。
    const tgtTxt = it.target ? (it.target.charAt(0) === ":" ? "端口 " + it.target.slice(1) : it.target) : "";
    const tgt = tgtTxt ? `<div class="muted mono" style="font-size:11.5px">${escHtml(tgtTxt)}</div>` : "";
    return `<tr>
      <td class="mono c-st">${hhmmss(it.start)}</td>
      <td class="c-host">${host}${tgt}</td>
      <td class="mono c-rule">${escHtml(it.rule || "—")}</td>
      <td class="mono">${escHtml(it.chain || "—")}</td>
      <td class="ta-r mono">${fmtAge(it.age_sec)}</td>
    </tr>`;
  }).join("");
  settle();
}

/* 分流回归：把「已知会坏的域名」跑一遍当前产物。
   与上面两块是三件事：这块算的是预测、连接表看的是现场、这块验的是**历史**——
   那些真的坏过一次的域名，现在还在原位吗。
   后端样本派生自系统规则类，这里不做任何「猜期望」的判断，只负责把结论摆出来。 */
const REG_STATUS = {
  pass: ["b-ok", "通过"],
  warn: ["b-warn", "待实测"],
  fail: ["b-err", "走错"],
  skip: ["b-idle", "不适用"],
};
/* 期望与实际都从内核原文来：clash 写 DIRECT/PROXY/REJECT，sing-box / xray 写
   direct/proxy/block。显示上统一翻成人话，避免同一列里三种写法混排。 */
function regPol(s) {
  const u = String(s || "").toUpperCase();
  if (!u) return "—";
  if (u === "BLOCK" || u.indexOf("REJECT") >= 0 || u.indexOf("BLOCK") >= 0) return "拦截";
  if (u.indexOf("DIRECT") >= 0) return "直连";
  if (u.indexOf("PROXY") >= 0 || u.indexOf("SELECT") >= 0 || u.indexOf("URLTEST") >= 0
    || u.indexOf("BALANCE") >= 0) return "走代理";
  return s;
}

let REGRESS = null;
let REGRESS_ALL = false;

/* 请求体就是导出请求体（buildGenParams）：验的必须是用户真要下载的那份配置。
   放在导出页也是这个道理——样本只服务导出的客户端配置。 */
async function loadRegress() {
  const body = buildGenParams();
  const card = $("ob_reg_card"), sum = $("ob_reg_sum"), tb = $("obrbody");
  if (!body.inbound_ids.length) {
    if (card) card.classList.add("hide");
    return;
  }
  if (card) card.classList.remove("hide");
  if (sum) sum.innerHTML = "";
  if (tb) tb.innerHTML = `<tr><td colspan="5" class="muted">跑一遍中…</td></tr>`;
  let j;
  try { j = await req("/api/route/regress", { method: "POST", body }); }
  catch (e) { j = { core: body.core, items: [], render_error: e.message }; }
  REGRESS = j;
  renderRegress();
}

function renderRegress() {
  const j = REGRESS, body = $("obrbody"), sum = $("ob_reg_sum"), more = $("ob_reg_more");
  const sub = $("ob_reg_sub");
  if (!body) return;
  if (!j || j.render_error) {
    if (sub) sub.textContent = "跑不了";
    if (sum) sum.innerHTML = "";
    if (more) more.innerHTML = "";
    body.innerHTML = `<tr><td colspan="5" class="muted">${
      escHtml((j && j.render_error) || "没有结果")}</td></tr>`;
    return;
  }
  const items = j.items || [];
  const st = (s) => REG_STATUS[s] || ["b-idle", s || "—"];
  if (sub) {
    const what = j.source ? j.source : (j.core ? j.core + " 产物" : "刚生成的配置");
    sub.textContent = what;
  }

  // 汇总先说结论：有多少条真的走错了。全部通过时不给表格，一句话收口。
  if (sum) {
    const bits = [`<span class="reg-sum">共 <b>${j.total}</b> 条</span>`];
    if (j.fail) bits.push(`<span class="badge b-err">走错 ${j.fail}</span>`);
    if (j.warn) bits.push(`<span class="badge b-warn">待实测 ${j.warn}</span>`);
    bits.push(`<span class="badge b-ok">通过 ${j.pass}</span>`);
    if (j.skip) bits.push(`<span class="badge b-idle">不适用 ${j.skip}</span>`);
    const notes = (j.notes || []).map(n => `<div class="muted" style="font-size:12px;line-height:1.6">${escHtml(n)}</div>`).join("");
    sum.innerHTML = `<div class="reg-sum">${bits.join("")}</div>${notes}`;
  }

  const bad = items.filter(it => it.status !== "pass");
  const good = items.filter(it => it.status === "pass");
  const show = REGRESS_ALL ? items : bad;

  const rowOf = (it) => {
    const s = st(it.status);
    const tip = [it.rule && ("规则：" + it.rule), it.index && ("第 " + it.index + " 条"), it.why]
      .filter(Boolean).join("\n");
    const row = `<tr title="${escHtml(tip)}">
      <td class="muted">${escHtml(it.class || "—")}</td>
      <td class="reg-dom">${escHtml(it.domain)}</td>
      <td class="c-want">${escHtml(regPol(it.want))}</td>
      <td class="c-act">${escHtml(it.actual ? regPol(it.actual) : "—")}</td>
      <td class="ta-r"><span class="badge ${s[0]}">${escHtml(s[1])}</span></td>
    </tr>`;
    // 只有「走错 / 待实测」才展开解释：这两类才需要知道后果与不确性的来源。
    // 「不适用」不展开——它往往一次出现好几条（没开拦截、没引集合），
    // 每条都铺一句会把真正红的挤出屏幕；原因挂在结论的悬浮提示里。
    if (it.status === "skip") {
      return `<tr title="${escHtml(it.hint || "")}">
        <td class="muted">${escHtml(it.class || "—")}</td>
        <td class="reg-dom">${escHtml(it.domain)}</td>
        <td class="c-want">${escHtml(regPol(it.want))}</td>
        <td class="c-act">—</td>
        <td class="ta-r"><span class="badge ${s[0]}" title="${escHtml(it.hint || "")}">${escHtml(s[1])}</span></td>
      </tr>`;
    }
    if (it.status === "pass" || !it.hint) return row;
    const what = it.status === "fail" ? "坏了会怎样" : "为什么不算数";
    return row + `<tr class="reg-hint"><td></td><td colspan="4"><span class="rg-what">${what}：</span>${
      escHtml(it.hint)}</td></tr>`;
  };

  if (!show.length) {
    body.innerHTML = `<tr><td colspan="5" class="muted">没有需要看的条目。</td></tr>`;
  } else {
    body.innerHTML = show.map(rowOf).join("");
  }

  const skipN = items.filter(it => it.status === "skip").length;
  if (more) {
    if (!good.length) {
      more.innerHTML = "";
    } else if (REGRESS_ALL) {
      more.innerHTML = `<div class="reg-more"><span>含 ${good.length} 条通过${skipN ? ` · ${skipN} 条不适用` : ""}</span>
        <button class="lnk" data-act="toggleRegressAll">只看有问题的</button></div>`;
    } else {
      more.innerHTML = `<div class="reg-more"><span>另有 ${good.length} 条通过</span>
        <button class="lnk" data-act="toggleRegressAll">显示全部 ${items.length} 条</button>
        <span class="muted">不适用 = 当前配置里没有它要的东西（没开拦截、没引用那个集合）</span></div>`;
    }
  }
  try { markScrollableTables(); } catch (e) {}
}

function toggleRegressAll() {
  REGRESS_ALL = !REGRESS_ALL;
  renderRegress();
}

async function obDns() {
  const core = $("ob_core").value;
  try {
    const j = await req("/api/outbounds?core=" + core);
    viewContent("DNS 配置 · " + core, j.dns ? JSON.stringify(j.dns, null, 2)
      : "没有 dns 段：域名解析走内核默认（系统 DNS）。");
  } catch (e) { toast(e.message, "err"); }
}
/* 外部节点表：EXT 是列表快照，EXT_NET/EXT_SEC 把内核里的值翻成人话。
   这三个名字曾被一次性重写误删，症状是整张表空着——加载函数在 catch 里静默，
   页面看起来像「本来就没有外部节点」。 */
let EXT = [];
const EXT_NET = { tcp: "TCP", ws: "WebSocket", grpc: "gRPC", http: "HTTP", h2: "HTTP/2", quic: "QUIC" };
const EXT_SEC = { tls: "TLS", reality: "Reality", none: "无 TLS", "": "无 TLS" };

function extRow(n) {
  const p = n.parsed || {};
  const ok = !!p.ok;
  const proto = ok ? p.protocol : "—";
  const addr = ok ? `${p.host}:${p.port}` : "—";
  const trans = ok ? [EXT_NET[p.network] || p.network || "TCP", EXT_SEC[p.security] || p.security || "无 TLS"]
    .filter(Boolean).join(" · ") : "";
  const sni = ok && p.sni && p.sni !== p.host
    ? `<div class="muted" style="font-size:11.5px">SNI ${escHtml(p.sni)}</div>` : "";
  // 解析失败必须在列表上说出来：订阅渲染会静默跳过这类节点，
  // 用户看不到提示就只会觉得「明明加进去了怎么没有」。
  const state = ok
    ? `<span class="badge b-ok">可导出</span>`
    : `<span class="badge b-err">无法解析</span>
       <div style="color:var(--err);font-size:11.5px;margin-top:3px;white-space:normal;max-width:220px">这条不会出现在订阅里：${escHtml(p.error || "无法解析")}</div>`;
  return `<tr>
    <td style="white-space:normal;word-break:break-word;max-width:240px">
      <b>${escHtml(n.name)}</b>
      <div class="muted" style="font-size:11.5px">${escHtml((n.created_at || "").replace("T", " ").slice(0, 16))}</div>
    </td>
    <td><span class="badge b-acc">${escHtml(proto)}</span></td>
    <td class="mono" style="white-space:normal;word-break:break-all;max-width:220px">${escHtml(addr)}</td>
    <td style="font-size:12px">${escHtml(trans)}${sni}</td>
    <td style="white-space:normal">${state}</td>
    <td class="ta-r" style="white-space:nowrap">
      <button class="btn sm" data-act="editExternal" data-args="${escJson([n.id])}">编辑</button>
      <button class="btn sm danger need-admin" data-act="delExternal" data-args="${escJson([n.id])}">删除</button>
    </td></tr>`;
}

async function loadExternal() {
  try {
    EXT = await req("/api/external-nodes") || [];
    $("extbody").innerHTML = EXT.map(extRow).join("") ||
      `<tr><td colspan="6" class="empty">暂无外部节点 —— 在上方粘贴链接导入后显示</td></tr>`;
    /* 没有外部节点时表头（名称/协议/地址/传输·TLS/状态/操作）指向空白，收掉。 */
    const extTbl = $("extbody").closest("table");
    if (extTbl) extTbl.classList.toggle("is-empty", !EXT.length);
    const bad = EXT.filter(n => !(n.parsed && n.parsed.ok)).length;
    const sum = $("ext_sum");
    if (sum) sum.innerHTML = !EXT.length ? "" :
      `共 <b>${EXT.length}</b> 个 · ${EXT.length - bad} 个可导出` +
      (bad ? ` · <span style="color:var(--err)">${bad} 个无法解析</span>（不会出现在订阅里）` : "") +
      ` · 解析结果实时来自链接，不落库`;
  } catch (e) {
    /* 不弹 toast（这一页的失败多数是会话过期，全局会另有提示），但必须留下痕迹：
       整段静默的结果是表格空着、页脚也空着，看着像「本来就没有外部节点」。 */
    console.warn("loadExternal failed:", e && e.message ? e.message : e);
  }
}

let EXT_EDIT_ID = 0;
let GN_ORIG = null;

/* 稿 p6 的形态：改配置要验证，验证过才算改。
   以前「编辑」开一个只有名称 + 链接的弹窗，改完点保存，出错只能事后看日志；
   现在改成页内三步——选节点 / 填参数 / 校验并应用，右侧一栏就是判定结果，
   判定不过按钮不放行。
   字段只有名称和链接是「能改的」：地址、端口、传输、TLS、UUID 全部从链接解析
   出来，只读展示。产品里一个外部节点的真相就是那条链接（库表只存 raw_link），
   另开一套字段会立刻和链接打架——改完链接，旧字段还留着上一次的值。 */
function openNodeFlow(id) {
  const n = EXT.find(x => x.id === id);
  if (!n) return;
  EXT_EDIT_ID = id;
  GN_ORIG = { name: n.name || "", link: n.raw_link || "" };
  $("gn_name").value = GN_ORIG.name;
  $("gn_link").value = GN_ORIG.link;
  $("gn_flow").classList.remove("hide");
  $("gn_list").classList.add("hide");
  gnRefresh();
  setTimeout(() => { const el = $("gn_name"); if (el) { el.focus(); el.select(); } }, 40);
}
/* 兼容旧调用点（表格行的「编辑」按钮仍叫 editExternal）。 */
function editExternal(id) { openNodeFlow(id); }

function gnFlowBack() {
  $("gn_flow").classList.add("hide");
  $("gn_list").classList.remove("hide");
  EXT_EDIT_ID = 0; GN_ORIG = null;
}

/* 浅解析只用来把参数摊开到只读格子里，判定以服务端解析为准：
   ss:// 是 base64、hysteria2 带非标准参数，前端自己实现一套解析器必然与后端
   不一致，那时「页面说没问题、订阅里没有」就成了最难查的一类问题。 */
function gnParse(link) {
  const out = { ok: false, scheme: "", host: "", port: "", net: "", sec: "", flow: "", user: "" };
  try {
    const u = new URL(link);
    out.scheme = (u.protocol || "").replace(":", "").toLowerCase();
    out.host = u.hostname || "";
    out.port = u.port || "";
    out.user = decodeURIComponent(u.username || "");
    out.net = (u.searchParams.get("type") || "").toLowerCase();
    out.sec = (u.searchParams.get("security") || "").toLowerCase();
    out.flow = (u.searchParams.get("flow") || "").toLowerCase();
    out.ok = !!out.host;
  } catch (e) { out.error = "不是合法的链接（缺少 scheme:// 或形如 host:port 的主体）"; }
  return out;
}

const GN_SCHEMES = ["vless", "vmess", "trojan", "ss", "hysteria2", "tuic"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* 逐项给结论，每一条都指到能改的地方（名称或链接），不给「配置存在问题」这种空话。 */
function gnRefresh() {
  const name = $("gn_name").value.trim();
  const link = $("gn_link").value.trim();
  const p = gnParse(link);
  const rows = []; let errs = 0, warns = 0;
  const err = t => { rows.push(["err", t]); errs++; };
  const warn = t => { rows.push(["warn", t]); warns++; };
  const ok = t => rows.push(["ok", t]);
  const info = t => rows.push(["", t]);

  /* 只读格子 */
  const protoTxt = p.ok ? p.scheme.toUpperCase() : "—";
  $("gn_proto").textContent = protoTxt;
  $("gn_host").textContent = p.host || "—";
  $("gn_port").textContent = p.port || (p.ok ? "默认" : "—");
  $("gn_net").textContent = (p.net || "tcp").toUpperCase() + (p.net === "ws" ? "（WebSocket）" : "");
  $("gn_tls").textContent = p.sec ? p.sec.toUpperCase() : "无";
  $("gn_sub").textContent = p.ok ? `${p.host}:${p.port || "默认"} · ${p.scheme.toUpperCase()}` : "链接无法解析";

  /* 1 名称 */
  if (!name) err("✗ 名称不能为空 —— 订阅里要靠它认节点");
  else if (name.length > 64) err("✗ 名称超过 64 字");
  else if (EXT.some(n => n.id !== EXT_EDIT_ID && (n.name || "").trim() === name))
    warn("! 已有同名节点：订阅里会出现两个同名项，客户端按名字去重时只能留一个");
  else ok("✓ 名称可用");

  /* 2 链接 */
  if (!link) err("✗ 分享链接不能为空");
  else if (!p.ok) err("✗ " + (p.error || "链接无法解析"));
  else {
    if (!GN_SCHEMES.includes(p.scheme))
      err(`✗ 不支持 ${p.scheme}:// —— 只认 ${GN_SCHEMES.join(" / ")}`);
    else ok(`✓ 协议 ${p.scheme} 在支持列表内`);
    const port = Number(p.port || 0);
    if (p.port && (port < 1 || port > 65535)) err(`✗ 端口 ${p.port} 越界（1–65535）`);
    else ok(`✓ 端口 ${p.port || "默认"} 合法`);
    if ((p.scheme === "vless" || p.scheme === "vmess") && p.user) {
      if (UUID_RE.test(p.user)) ok("✓ UUID 格式正确");
      else err("✗ UUID 不是 36 位标准格式，客户端会直接拒绝这条节点");
    } else if (p.scheme === "vless" || p.scheme === "vmess") {
      err("✗ 缺少 UUID");
    }
    /* 传输 × 流控：vision 只在 TCP/Reality 下有意义，选 ws/gRPC 时内核会忽略它。
       稿里那条警告就是这一类，这里做同样的判定，不假装检查证书链与端口占用
       （那要连到对方服务器，面板没有这个权限，也不该拿别人的机器做探测）。 */
    if (p.flow && p.flow.includes("vision") && ["ws", "grpc", "http", "h2"].includes(p.net))
      warn(`! ${p.net} 传输下 ${p.flow} 流控不生效，客户端会按无流控处理`);
    if (p.net === "ws" && !/[?&]path=/.test(link))
      info("· 链接里没有 path 参数：WebSocket 会走服务端默认路径，与对端不一致时连不上");
  }

  /* 3 变更 */
  if (GN_ORIG) {
    const dn = name !== GN_ORIG.name, dl = link !== GN_ORIG.link;
    if (!dn && !dl) info("· 与当前值一致，没有可应用的变更");
    else {
      const diff = [];
      if (dn) {
        diff.push(`<div class="del">- 名称 ${escHtml(GN_ORIG.name || "（空）")}</div>`);
        diff.push(`<div class="add">+ 名称 ${escHtml(name || "（空）")}</div>`);
      }
      if (dl) {
        diff.push(`<div class="del">- 链接 ${escHtml(GN_ORIG.link.slice(0, 72))}${GN_ORIG.link.length > 72 ? "…" : ""}</div>`);
        diff.push(`<div class="add">+ 链接 ${escHtml(link.slice(0, 72))}${link.length > 72 ? "…" : ""}</div>`);
      }
      rows.push(["diff", diff.join("")]);
    }
  }

  const t = new Date().toTimeString().slice(0, 8);
  const html = `<div class="ts">${t} 载入 1 个外部节点 · ${EXT.length} 个在库</div>` +
    rows.map(([k, v]) => k === "diff" ? `<div class="diff">${v}</div>`
      : `<div class="${k}">${v}</div>`).join("") +
    `<div class="tail">保存后面板立刻按新链接渲染订阅，不重启内核、不断开现有连接
       ——外部节点不进服务端配置，只出现在订阅输出里。</div>`;
  $("gn_log").innerHTML = html;

  const badge = $("gn_badge");
  const clean = errs === 0;
  badge.className = "badge " + (!clean ? "b-err" : warns ? "b-warn" : "b-ok");
  badge.textContent = !clean ? `${errs} 项不通过` : warns ? `通过 · ${warns} 条提示` : "通过";
  const btn = $("gn_apply");
  if (btn) { btn.disabled = !clean; btn.title = clean ? "" : "先修掉不通过的项"; }
  return { errs, warns, clean, name, link, changed: !!GN_ORIG && (name !== GN_ORIG.name || link !== GN_ORIG.link) };
}

/* 「试运行」= 只算不存。稿里这一颗按钮的意义就是「先看一眼再决定」，
   不落库、不写审计，只把同一套判定重跑一遍。 */
function gnDryRun() {
  const r = gnRefresh();
  toast(r.clean ? (r.changed ? "判定通过，可以应用" : "判定通过：没有变更") : `还有 ${r.errs} 项不通过`, r.clean ? "" : "warn");
}

async function gnApply() {
  const r = gnRefresh();
  if (!r.clean) { toast(`还有 ${r.errs} 项不通过，先按提示改`, "err"); return; }
  if (!r.changed) { toast("没有变更可应用", "warn"); return; }
  try {
    await req("/api/external-nodes/" + EXT_EDIT_ID, { method: "PUT", body: { name: r.name, raw_link: r.link } });
    toast("已应用");
    gnFlowBack();
    loadExternal();
  } catch (e) { toast(e.message, "err"); }
}

/* 边打边判定：输入框挂 input 事件，判定结果与按钮可用性同步刷新。 */
function gnInput() { gnRefresh(); }

async function delExternal(id) {
  const n = EXT.find(x => x.id === id);
  const name = n ? n.name : "#" + id;
  if (!(await ask("删除外部节点", `删除「${name}」？它将从订阅中移除，不影响任何运行中的配置。`))) return;
  try { await req("/api/external-nodes/" + id, { method: "DELETE" }); toast("已删除"); loadExternal(); }
  catch (e) { toast(e.message, "err"); }
}

/* ---- 应用 / 修订 / 日志 ---- */
/* 「应用配置」是动作，不是页面：任何界面点常驻按钮都开 #mApply，关掉后仍停在
   原页面。以前是 goto("apply")——改完配置点一下，页面被换走，回来还得重新找位置，
   用户报的「违反操作逻辑」就是这个。 */
async function syncApplyCores() {
  await ensureCoreStatus();
  const sel = $("ap_core"), tip = $("ap_core_hint");
  const cs = (OV.cores || []).filter(c => c && c.core);
  if (!cs.length) return;                       // 拿不到状态就不动，保留默认三项
  const cur = sel ? sel.value : "";
  // 没装的内核**也留着可选**：预检对「没装」有独立出口（橙色未验），
  // 把选项置灰等于把这个状态藏起来——「装了 xray、没装 sing-box」的机器上
  // 就永远点不到 sing-box 的未验态（T44）。能不能「应用」由下面单独判，
  // 这里只管「能不能选」。
  if (sel) sel.innerHTML = cs.map(c => `<option value="${c.core}">${c.core}${c.bin_found ? "" : "（未安装）"}</option>`).join("");
  const usable = cs.filter(c => c.bin_found).map(c => c.core);
  if (sel) sel.value = cs.some(c => c.core === cur) ? cur : (usable[0] || cs[0].core);
  const miss = cs.filter(c => !c.bin_found).map(c => c.core);
  if (tip) {
    tip.textContent = miss.length
      ? `未安装：${miss.join(" / ")} —— 选中它照样能预检（只会是「未验」），装上之后才能应用。`
      : "";
    tip.classList.toggle("hide", !miss.length);
  }
  syncApplyTarget();
}
/* 「应用」按当前选中的内核单独判：没装的内核不许应用（配置换上去内核一定
   起不来，那时该内核下的节点已经全断），但预检与对比不受影响。 */
function syncApplyTarget() {
  const sel = $("ap_core"), btn = $("ap_btn_apply");
  if (!sel || !btn) return;
  const cs = (OV.cores || []).filter(c => c && c.core);
  if (!cs.length) return;                       // 状态拿不到：不自作主张改按钮
  const c = cs.find(x => x.core === sel.value);
  const ok = !!(c && c.bin_found);
  btn.disabled = !ok;
  btn.title = ok ? "" : "这个内核还没安装：先到「组件更新」装一个，或换一个已装的内核";
}
function pickApplyCore() { syncApplyTarget(); }
function openApply() {
  if (isViewer()) { toast("当前账号为只读角色，无权应用配置", "err"); return; }
  $("ap_res").classList.add("hide");
  $("ap_pre").textContent = "";
  $("ap_sum").innerHTML = "";
  $("ap_detail").open = false;
  $("ap_res_title").textContent = "";
  $("ap_res_sub").textContent = "";
  openModal("mApply");
  syncApplyCores();
}
/* 修订历史不占导航位，从弹窗里的「修订历史 →」进来；顺手把内核切到刚操作的那个，
   否则看的是另一个内核的记录，会以为刚才那次没留下修订。 */
function openRevisions() {
  const core = $("ap_core").value;
  closeModal("mApply");
  if (core) $("rev_core").value = core;
  goto("apply");
}
/* 预检 / 对比的结果就地展开在弹窗里，不叠第二层遮罩。
   结论放 ap_sum，正文进折叠的 ap_detail——几十 KB JSON 默认不该铺满一屏。 */
function apResult(title, sub) {
  $("ap_res").classList.remove("hide");
  $("ap_res_title").textContent = title;
  $("ap_res_sub").textContent = sub || "";
  $("ap_sum").innerHTML = "";
  $("ap_detail").open = false;
  $("ap_detail_sum").textContent = "查看渲染出的配置";
  return $("ap_pre");
}
// 内核报错是整段日志。把判定性的那几行挑出来，原文仍留在下面：
// 用户先看「哪条不对」，需要时再展开看全量，不用在 4KB 里自己找。
function kernelHints(msg) {
  const keys = /unknown field|invalid field|illegal ip rule|failed to open|failed to load|detour to an empty|address already in use|no such file|unsupported|conflict/i;
  const out = [];
  for (const raw of String(msg || "").split("\n")) {
    const line = raw.replace(/^\s*\d{4}\/\d{2}\/\d{2}\s+\d{2}:\d{2}:\d{2}(\.\d+)?\s*/, "").trim();
    if (!line || !keys.test(line) || out.includes(line)) continue;
    out.push(line);
    if (out.length >= 4) break;
  }
  return out;
}
async function dryRun() {
  const core = $("ap_core").value;
  const pre = apResult("预检 · " + core, "渲染 → 静态校验 → 起内核跑 3 秒 → 回环握手，不写磁盘");
  pre.textContent = "渲染并起内核试跑、再握一次手…（约 3 秒）";
  const sum = $("ap_sum");
  const btn = $("ap_btn_dry");
  if (btn) btn.disabled = true;
  try {
    const j = await req("/api/apply/dry-run", { method:"POST", body:{ core } });
    const txt = j.content || "";
    const r = j.result || {};
    const st = r.start || null;             // 试跑结果：state = alive / crash / timeout / off
    pre.textContent = txt || "（内核没有渲染出内容）";
    const bytes = new Blob([txt]).size;
    const lines = txt ? txt.replace(/\n$/, "").split("\n").length : 0;
    const meta = [
      `<span><b>${lines}</b> 行 · <b>${fmtBytes(bytes)}</b></span>`,
      r.hash ? `<span class="mono">sha256 ${escHtml(String(r.hash).slice(0, 12))}</span>` : "",
      st && st.ms ? `<span>试跑 <b>${(st.ms / 1000).toFixed(1)}</b> 秒</span>` : "",
    ].filter(Boolean);
    // 五档互不同形：判活（绿）／未验（橙，没二进制）／未判活（橙，到点没起来）／
    // 未通过（红，内核拒收或起来就退）／未通过（红，端口在但握手不通）。
    // 关键的一条：**超时绝不算通过**。进程到点还活着只说明它没退出，端口没起来
    // 就还没法证明这份配置能服务，所以它落在橙档并写明「这次不算通过」。
    if (!r.validated) {
      sum.innerHTML = [
        `<span class="warn">! 未验 · 没配置可用的内核二进制，这份配置没有被校验过</span>`,
        ...meta,
        `<span>配好内核二进制路径后重跑预检，才是真校验</span>`,
      ].join("");
    } else if (!st) {
      // 校验过了却没有试跑结果（后端没做这一步）：如实说没判活，不冒充。
      sum.innerHTML = [
        `<span class="warn">! 未判活 · 内核接受了配置，但这一轮没有试跑结果</span>`,
        ...meta,
        `<span>静态校验只说明这份配置能加载，能不能起来没验到</span>`,
      ].join("");
    } else if (st.state === "alive") {
      sum.innerHTML = [
        `<span class="ok">✓ 已校验 · 内核接受这份配置，起起来后一直活到窗口结束</span>`,
        ...meta,
        `<span>试跑用的是临时端口，正在运行的内核没被碰过；配置还没写到磁盘</span>`,
      ].join("");
    } else if (st.state === "handshake") {
      // 端口起来了、但没有一次真实的连接能走通：端口在听不是「能服务」的证据。
      const why = String(st.detail || "").split("\n").filter(Boolean).slice(0, 3);
      sum.innerHTML = [
        `<span class="err">✗ 未通过 · 端口起来了，但一次真实连接都走不通</span>`,
        ...why.map(h => `<div class="err" style="width:100%;font-family:var(--mono,monospace);font-size:12px">${escHtml(h)}</div>`),
        ...meta,
        `<span>这一段是预检自己发的一次 CONNECT：经内核入站 → 直连 → 本机 echo 再原路回来，断在哪一步上面已经写明</span>`,
      ].join("");
    } else if (st.state === "timeout") {
      sum.innerHTML = [
        `<span class="warn">! 未判活 · ${escHtml(st.detail || "3 秒内端口没起来")}，这次不算通过</span>`,
        ...meta,
        `<span>到点还活着只说明进程没退出；重跑预检再判一次，连着两次都这样再看内核日志</span>`,
      ].join("");
    } else if (st.state === "crash") {
      const why = String(st.detail || "").split("\n").filter(Boolean).slice(0, 4);
      sum.innerHTML = [
        `<span class="err">✗ 未通过 · 内核起来后立刻退出</span>`,
        ...why.map(h => `<div class="err" style="width:100%;font-family:var(--mono,monospace);font-size:12px">${escHtml(h)}</div>`),
        ...meta,
        `<span>静态校验只看语法，起不来的原因在这里；展开下面是它退出前说的话</span>`,
      ].join("");
    } else {
      sum.innerHTML = [
        `<span class="warn">! 未判活 · 试跑没跑成</span>`,
        `<span>${escHtml(st.detail || "没有更细的原因")}</span>`,
        ...meta,
      ].join("");
    }
    $("ap_detail_sum").textContent = `查看渲染出的配置（${fmtBytes(bytes)}）`;
  } catch (e) {
    const msg = String(e.message || "");
    pre.textContent = msg;
    const hits = kernelHints(msg);
    sum.innerHTML = [
      `<span class="err">✗ 未通过 · 内核拒绝这份配置</span>`,
      ...hits.map(h => `<div class="err" style="width:100%;font-family:var(--mono,monospace);font-size:12px">${escHtml(h)}</div>`),
      hits.length ? "" : `<span>没认出具体字段，展开下面的内核原文自己找</span>`,
    ].filter(Boolean).join("");
    $("ap_detail_sum").textContent = "查看内核原文";
    toast("预检未通过", "err");
  } finally {
    if (btn) btn.disabled = false;
  }
}
async function applyCfg() {
  const core = $("ap_core").value;
  if (!(await ask("应用配置", "将把「" + core + "」的配置渲染 → 内核校验 → 原子替换 → 重启内核。校验失败时运行中的配置不会受任何影响。继续？"))) return;
  try {
    const j = await req("/api/apply", { method:"POST", body:{ core, note:"web apply" } });
    toast(`应用成功 · 修订 #${j.revision_id} · 校验${j.validated?"通过":"跳过"} · 内核${j.restarted?"已重启":"未重启"}`);
    // 应用完就关掉：这是「做完」的动作，弹窗留着反而挡住结果。当前页面不受影响。
    closeModal("mApply");
    $("rev_core").value = core;
    loadRevisions(); loadStatus(); loadDrift();
  } catch (e) {
    toast(e.message, "err");
    // 后端会在错误里写明是否已回滚。只有真的没动过 / 已回滚，才能说
    // 「服务不受影响」——原来无条件补这句，内核已经停了却告诉用户没事。
    if (/未被修改|保持原配置|自动回滚|服务保持可用/.test(e.message || "")) {
      toast("运行中的配置未被修改，服务不受影响", "info");
    }
    loadRevisions(); loadStatus();
  }
}
async function rollback() {
  if (!(await ask("回滚配置", "将恢复到最近一次自动备份并重启内核，确定？"))) return;
  try { const j = await req("/api/rollback", { method:"POST", body:{ core:$("ap_core").value } });
    toast("已从 " + j.restored_from + " 恢复");
    $("rev_core").value = $("ap_core").value;
    loadRevisions();
  } catch (e) { toast(e.message, "err"); }
}
/* ============ 修订与日志（稿 798–840）：双页签 + 一张表 + 日志卡 ============
   页签计数用「本次载入条数」：`/api/revisions` 有 limit，`/api/logs` 只回尾部 N 行，
   两个接口都不给总量，所以拿不到就写 —，不写 0（稿 p11 三态同一口径）。 */
let REV_ROWS = [], LG_LINES = [], LG_ONLY = "all";
const REV_STATUS = {
  applied: ["已应用", "ok"], pending: ["待应用", "warn"],
  failed: ["失败", "err"], failed_validation: ["校验失败", "err"],
  rolled_back: ["已回滚", "err"], superseded: ["已被取代", "ghost"]
};

function apTime(s) {
  const d = new Date(s);
  if (isNaN(d)) return String(s || "").replace("T", " ").slice(5, 16);
  const p = n => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function applyTab(which) {
  const tab = which === "log" ? "log" : "rev";
  const rev = $("ap_pane_rev"), log = $("ap_pane_log");
  if (rev) rev.hidden = tab !== "rev";
  if (log) log.hidden = tab !== "log";
  document.querySelectorAll("#v-apply .ap-tabs button").forEach(b => {
    const on = String(b.dataset.args || "").indexOf(`"${tab}"`) >= 0;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  if (tab === "rev") loadRevisions(); else loadLogs();
}

async function loadRevisions() {
  const core = $("rev_core")?.value || "";
  try {
    REV_ROWS = (await req("/api/revisions?core=" + encodeURIComponent(core) + "&limit=50")) || [];
  } catch (e) { REV_ROWS = []; }
  const n = $("ap_rev_n");
  if (n) n.textContent = REV_ROWS.length ? String(REV_ROWS.length) : "—";
  renderRevisions();
}

function renderRevisions() {
  const q = ($("rev_q")?.value || "").trim().toLowerCase();
  const rows = REV_ROWS.filter(r => !q || String(r.note || "").toLowerCase().includes(q));
  const body = $("revtbody");
  if (!body) return;
  body.innerHTML = rows.map(r => {
    const st = REV_STATUS[r.status] || [r.status || "—", "ghost"];
    return `<tr>
      <td class="num">${escHtml(apTime(r.created_at))}</td>
      <td><span class="chip ghost">${escHtml(r.core || "—")}</span></td>
      <td>${escHtml(r.note || "—")}</td>
      <td><span class="chip ${st[1]}">${escHtml(st[0])}</span></td>
      <td class="ta-r"><button class="lnk" data-act="diffRevision" data-args="${escJson([r.id])}">对比</button></td>
    </tr>`;
  }).join("") || `<tr><td colspan="5" class="muted">` + (REV_ROWS.length
    ? "没有匹配关键词的修订。"
    : "还没有修订记录：每次「应用配置」成功或失败都会在这里留一条。") + `</td></tr>`;
  /* 只有「一条修订都没有」才收表头；关键词筛空时表头说明的是筛的维度，要留着。 */
  const tbl = body.closest("table");
  if (tbl) tbl.classList.toggle("is-empty", REV_ROWS.length === 0);
  /* 刚写进去的行：窄屏卡片化要靠 data-th 出字段名（与管理员表同一套）。 */
  labelize();
}

function simpleDiff(a, b) {
  const A = String(a || "").split("\n"), B = String(b || "").split("\n");
  const setA = new Set(A), setB = new Set(B);
  const out = [];
  let minus = 0, plus = 0;
  A.forEach(l => { if (l.trim() && !setB.has(l)) { minus++; if (out.length < 400) out.push("- " + l); } });
  B.forEach(l => { if (l.trim() && !setA.has(l)) { plus++; if (out.length < 400) out.push("+ " + l); } });
  if (!minus && !plus) return "两版内容一致（只有空白或顺序变化）。";
  return out.join("\n") + `\n\n共 -${minus} 行 / +${plus} 行`;
}

/* 「对比」比的是同一内核上一条修订：跨内核比两份无关配置没有意义，
   所以只在同 core 的历史里找上一版。 */
async function diffRevision(id) {
  const core = $("rev_core")?.value || "";
  try {
    const list = await req("/api/revisions?core=" + encodeURIComponent(core) + "&limit=50");
    const i = (list || []).findIndex(x => x.id === id);
    if (i < 0) return toast("这条修订已不在最近 50 条里", "warn");
    const cur = list[i], prev = list.slice(i + 1).find(x => x.core === cur.core);
    viewContent(`修订对比 · #${cur.id}`,
      (prev ? `与本内核上一条修订 #${prev.id}（${prev.status}）相比：\n\n`
            : "这是该内核的第一条修订，没有可对比的上一版。\n\n") +
      simpleDiff(prev ? prev.content : "", cur.content));
  } catch (e) { toast(e.message, "err"); }
}

async function viewRevision(id) {
  const core = $("rev_core")?.value || "";
  try {
    const j = await req("/api/revisions?core=" + encodeURIComponent(core) + "&limit=50");
    const r = (j || []).find(x => x.id === id);
    if (r) viewContent("修订 #" + r.id + " · " + (r.status || ""), r.detail || r.content || "（无详情）");
  } catch (e) {}
}

function lgLevel(line) {
  const m = String(line).match(/\b(ERROR|WARN|WARNING|INFO|DEBUG|TRACE)\b/i);
  return m ? m[1].toLowerCase().replace("warning", "warn") : "";
}

/* 级别上色：稿里一行日志只有级别染色（warn 黄 / error 红），时间戳压暗。
   只染色不改字，日志原文一个字符都不动，行首时间还能整段复制去 grep。 */
function logLineHtml(line) {
  const t = escHtml(line);
  return t.replace(/\b(ERROR|WARN|WARNING|INFO|DEBUG|TRACE)\b/i, m => {
    const lv = m.toLowerCase().replace("warning", "warn");
    return `<b class="lg-${lv}">${m}</b>`;
  }).replace(/^([\d-]+ )?([\d:]{5,8})/, m => `<span class="lg-ts">${m}</span>`);
}

function renderLogs() {
  const out = $("lgout");
  if (!out) return;
  const rows = LG_LINES.filter(l => LG_ONLY === "all" || lgLevel(l) === LG_ONLY);
  out.innerHTML = rows.map(logLineHtml).join("\n") || escHtml(LG_ONLY === "all"
    ? "（暂无日志）"
    : `（最近 ${LG_LINES.length} 行里没有 ${LG_ONLY} 级日志）`);
  if (LG_ONLY === "all") out.scrollTop = out.scrollHeight;
}

function lgOnly(which) {
  LG_ONLY = which || "all";
  document.querySelectorAll("#lg_seg button").forEach(b => {
    const on = String(b.dataset.args || "").indexOf(`"${LG_ONLY}"`) >= 0;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  renderLogs();
}

async function loadLogs() {
  const core = $("lg_core")?.value || "singbox";
  try {
    const j = await req("/api/logs?core=" + core + "&lines=200");
    LG_LINES = (j.logs || []).slice();
    const n = $("ap_log_n");
    if (n) n.textContent = LG_LINES.length ? String(LG_LINES.length) : "—";
    // 占用写在卡片右上角：出过 14G 那种事之后，「日志现在多大」得一眼看到。
    const rot = j.rotated ? " · 上一份 " + fmtBytes(j.rotated) : "";
    const size = $("lgsize");
    if (size) size.textContent = "当前 " + fmtBytes(j.size || 0) + rot +
      (j.max_bytes ? " · 上限 " + fmtBytes(j.max_bytes) : "");
    renderLogs();
  } catch (e) { const out = $("lgout"); if (out) out.textContent = e.message; }
}

$("rev_q")?.addEventListener("input", () => { if (typeof renderRevisions === "function") renderRevisions(); });

/* 日志级别：落库后要点一次「应用配置」才写进内核配置文件。
   默认 warn——info 下 sing-box 每条连接一行，曾经把宿主写到 14G。 */
async function saveLogLevel() {
  const v = $("lg_level").value;
  try {
    await req("/api/settings", { method:"PUT", body:{ core_log_level: v } });
    toast(v === "warn" || v === "error"
      ? "已改为「" + $("lg_level").selectedOptions[0].textContent.replace("日志：","") + "」，点一次「应用配置」后生效"
      : "已临时放开日志，点一次「应用配置」后生效；排查完记得调回「只记警告」");
  } catch (e) {
    toast(e.message, "err");
    loadLogLevel();   // 写失败时把下拉退回去，别让人以为已经生效
  }
}

async function loadLogLevel() {
  try {
    const j = await req("/api/settings");
    $("lg_level").value = j.core_log_level || "warn";
  } catch (_) {}
}

async function clearLogs() {
  const core = $("lg_core").value;
  if (!(await ask("清空内核日志",
    "将清空「" + core + "」的 core.log 与 core.log.1，磁盘占用立即释放。" +
    "只影响日志文件，配置与运行中的内核不受影响，但日志清掉后不可恢复。继续？"))) return;
  try {
    const j = await req("/api/logs/clear?core=" + core, { method:"POST" });
    toast("已清空 · 释放 " + fmtBytes(j.freed||0));
    $("lgout").textContent = "（暂无日志）";
    loadLogs();
  } catch (e) { toast(e.message, "err"); }
}

/* ---- 设置 ---- */
/* 概览「证书」那格的一句话。抽成函数是为了它能被直接量：
   签发失败的行没有到期时间（现在后端给空串，历史形状是 0001-01-01），
   这一格必须说「到期时间未知」——不能拿零值日期算成「已过期 739977 天」。
   一句离谱的读数比没有读数更糟：用户会去翻一张根本不存在的证书。 */
function ovCertSummary(ct) {
  const list = Array.isArray(ct) ? ct : [];
  if (!list.length) return "没有证书";
  const ds = list.map(c => certDaysLeft(c.not_after)).filter(d => d !== null);
  if (!ds.length) return "到期时间未知";
  const d = Math.min(...ds);
  return d < 0 ? `已过期 ${-d} 天` : `最近一张剩余 ${d} 天`;
}
/* 证书剩余天数：ACME 续期是后台自动跑的，一旦续期失败（80 端口被占、
   DNS 变了、Let's Encrypt 限流），证书会静默到期，等到浏览器报错就晚了。
   所以这里按剩余天数分级上色，14 天内直接标红——那时续期早该成功了。 */
function certDaysLeft(notAfter) {
  const t = Date.parse(notAfter);
  if (!t) return null;
  /* 2000 年之前不可能有还在用的证书。这一刀接的是「零值日期」：
     签发失败的行没有到期时间，历史形状给的是 0001-01-01，
     Date.parse 照样成功，照着算就是「已过期 739977 天」。
     缺数据要说「未知」，不能编一个天文数字。 */
  if (t < Date.UTC(2000, 0, 1)) return null;
  return Math.floor((t - Date.now()) / 86400000);
}
async function loadCerts() {
  try {
    const j = await req("/api/certs");
    const tb = $("certbody"), badge = $("cert_badge"), sum = $("cert_sum"), n = $("cert_n");
    if (n) n.textContent = j.length ? String(j.length) : "—";
    if (!j.length) {
      tb.innerHTML = `<tr><td colspan="6" class="muted">还没有证书：点右上「申请证书」签一张，或用「导入」填已有的证书与私钥路径。</td></tr>`;
      if (sum) sum.textContent = "到期前 14 天提醒";
      const ci0 = $("certinfo"); if (ci0) ci0.textContent = "";
      badge.classList.add("hide");
      $("cert_alert").classList.add("hide");
      return;
    }
    /* 稿 07 的清单：域名 / 签发 / 到期 / 剩余 / 状态 / 操作。
       「签发」用真实 issuer（ACME 回来的是 CA 名，自签写「自签」），
       不写「Let's Encrypt」冒充——用户可能是 ZeroSSL，也可能是本地自签。 */
    let worst = 0, soon = [];   // 0 正常 / 1 即将到期 / 2 需要处理
    tb.innerHTML = j.map(c => {
      const self = c.kind === "self-signed";
      const names = (c.domains && c.domains.length) ? c.domains.join(", ") : (c.domain || "?");
      const dom = `<span class="mono" title="${escHtml(names)}">${escHtml(names)}</span>`;
      const issuerCell = self ? "自签" : (c.issuer ? escHtml(displayCA(c.issuer)) : (c.challenge === "dns" ? "ACME · DNS-01" : "ACME"));
      let acc = "—", leftCell = "—", stateCell = `<span class="badge b-idle">未知</span>`;
      let errTip = "";
      if (c.error) {
        worst = 2; errTip = String(c.error);
        stateCell = `<span class="badge b-err">失败</span>`;
        leftCell = `<span style="color:var(--err)">—</span>`;
        soon.push({ dom: names, d: null, err: errTip });
      } else {
        const d = certDaysLeft(c.not_after);
        const until = String(c.not_after || "").replace("T", " ").slice(0, 10);
        acc = until || "—";
        if (d === null) {
          worst = Math.max(worst, 1);
          leftCell = `<span style="color:var(--warn)">未知</span>`;
          stateCell = `<span class="badge b-warn">待确认</span>`;
        } else if (d < 0) {
          worst = 2;
          leftCell = `<span style="color:var(--err)">已过期</span>`;
          stateCell = `<span class="badge b-err">已过期</span>`;
          soon.push({ dom: names, d, err: "" });
        } else if (!self && d <= 14) {
          worst = 2;
          leftCell = `<span style="color:var(--err)">${d} 天</span>`;
          stateCell = `<span class="badge b-err">将到期</span>`;
          soon.push({ dom: names, d, err: "" });
        } else if (!self && d <= 30) {
          worst = Math.max(worst, 1);
          leftCell = `<span style="color:var(--warn)">${d} 天</span>`;
          stateCell = `<span class="badge b-warn">将到期</span>`;
          soon.push({ dom: names, d, err: "" });
        } else {
          leftCell = `<span style="color:var(--ok)">${d} 天</span>`;
          stateCell = `<span class="badge b-ok">有效</span>`;
        }
      }
      /* 操作列：ACME 签的给「续期」（走同一个签发检查），自签给「删除」。
         自签不会自动续期，所以续期按钮对它没有意义，宁可不放。 */
      const act = self
        ? (isAdminish() ? `<button class="lnk" data-act="delSelfSigned" data-args='${escJson([c.name])}' title="删除这张自签证书（文件一并删掉）">删除</button>` : "")
        : `<button class="lnk" data-act="issueCert" title="立即触发一次签发 / 续期检查">续期</button>`;
      const pathTip = (certPathsOf(c).cert ? `证书 ${certPathsOf(c).cert}\n私钥 ${certPathsOf(c).key}` : "");
      /* 每格带 data-th：≤700 时这张表转成「一条证书一张卡」，
         字段名由 ::before 读这个属性补上（与入站 / 用户 / 设备那几张表同一套机制）。 */
      return `<tr>
        <td data-th="域名" title="${escHtml(names + (pathTip ? "\n" + pathTip : ""))}">${dom}</td>
        <td data-th="签发">${issuerCell}</td>
        <td data-th="到期" class="ta-r mono">${escHtml(acc)}</td>
        <td data-th="剩余" class="ta-r mono">${leftCell}</td>
        <td data-th="状态">${stateCell}</td>
        <td data-th="操作" class="ta-r">${act}</td></tr>`;
    }).join("");

    if (sum) sum.textContent = j.length + " 张 · 到期前 14 天提醒";
    /* 表下那行路径清单：每张证书「覆盖哪些名字 → fullchain / privkey 在哪」。
       放进 title 只能在有鼠标的地方看到，复制不出来；证书路径恰恰是用户要抄到
       nginx / Caddy 里的东西，所以必须落成可见文本。 */
    const ci = $("certinfo");
    if (ci) ci.innerHTML = j.map(c => {
      const self = c.kind === "self-signed";
      const names = (c.domains && c.domains.length) ? c.domains.join(", ") : (c.domain || "?");
      const p = certPathsOf(c);
      // 「怎么签的」也要写出来：DNS-01 带服务商名，用户才知道改的是哪一家的凭据；
      // 自签补一句不续期，免得有人等它自动续。
      const via = self ? "自签 · 不会自动续期" : (c.challenge ? (c.provider ? `DNS-01 · ${c.provider}` : "HTTP-01") : "");
      return `✓ <span class="mono">${escHtml(names)}</span>`
        + (via ? ` · ${escHtml(via)}` : "")
        + ` → <span class="mono">${escHtml(p.cert || "—")}</span>`
        + (p.key ? ` · <span class="mono">${escHtml(p.key)}</span>` : "");
    }).join("<br>");
    badge.classList.remove("hide", "b-ok", "b-warn", "b-err", "b-idle");
    if (worst === 2) { badge.classList.add("b-err"); badge.textContent = "证书需要处理"; }
    else if (worst === 1) { badge.classList.add("b-warn"); badge.textContent = "证书即将到期"; }
    else { badge.classList.add("b-ok"); badge.textContent = "证书正常"; }

    /* 将到期提示条：稿要求「要处置的东西永远在最后一条提示里点得到」。
       只列 14 天内到期 / 已过期 / 签发失败的，正常的不进提示条。 */
    const al = $("cert_alert"), txt = $("cert_alert_txt");
    if (soon.length) {
      const one = soon[0];
      const more = soon.length > 1 ? `（另有 ${soon.length - 1} 张）` : "";
      txt.textContent = one.err
        ? `${one.dom} 签发 / 续期失败：${one.err}${more}`
        : one.d < 0
          ? `${one.dom} 已过期 ${-one.d} 天，HTTP-01 续期需域名解析到本机${more}`
          : `${one.dom} 将在 ${one.d} 天后到期，自动续期可能已失败${more}`;
      al.classList.remove("hide");
    } else {
      al.classList.add("hide");
    }
  } catch(e){}
}
/* 「签发」列怎么显示：后端给的是证书的真实 issuer，但 CA 常只报中间证书名
   （R11 / E5 这类代号），单看这四个字符用户认不出是谁签的。所以：
   长名（Let's Encrypt、ZeroSSL）原样显示；短代号补一个 ACME 前缀，
   既不猜 CA 也不让格子变成一串无意义的字母。 */
function displayCA(s) {
  const t = String(s || "").replace(/^CN=/, "").trim();
  if (!t) return "ACME";
  return t.length <= 6 && !/\s/.test(t) ? "ACME · " + t : t;
}
/* 提示条的「查看原因」：ACME 的失败原因就在下面的设置卡里（certmsg 会写），
   这里滚过去并把焦点交给「立即签发」，不弹一个只有一句话的空窗。 */
function certAlertGo() {
  const card = $("set_card_cert");
  if (card && card.scrollIntoView) card.scrollIntoView({ block: "start", behavior: "smooth" });
  const b = document.querySelector('#set_card_cert button[data-act="issueCert"]');
  if (b) b.focus();
}
function isAdminish() { return !isViewer(); }
async function delSelfSigned(name) {
  if (!await ask("删除自签证书", "会把 " + name + " 的证书与私钥文件一起删掉，已经用它的入站会连不上。确定删除？")) return;
  try {
    await req("/api/certs/selfsigned/" + encodeURIComponent(name), { method: "DELETE" });
    toast("已删除自签证书 " + name);
    loadCerts();
  } catch (e) { toast("删除失败：" + (e.message || e), "err"); }
}
/* ---- ACME 验证方式（HTTP-01 / DNS-01）----
   服务商清单从后端取，因为它是「编译进二进制的那几个 lego provider」：
   前端硬编码一份必然漂移，而漂移的后果是用户照着填了一个根本不存在的变量名。 */
let acmeProviders = null;
async function loadAcmeProviders() {
  if (!acmeProviders) {
    try { const j = await req("/api/certs/providers"); acmeProviders = (j && j.providers) || []; }
    catch (e) { acmeProviders = []; }
    const sel = $("s_acme_dns_provider");
    if (sel) sel.innerHTML = `<option value="">HTTP-01 · 不需要凭据（签发时占用 :80）</option>` +
      acmeProviders.map(p => `<option value="${escHtml(p.id)}">DNS-01 · ${escHtml(p.label)}</option>`).join("");
  }
  return acmeProviders;
}
function acmeCurrentProvider() {
  const id = $("s_acme_dns_provider").value;
  return { id, p: (acmeProviders || []).find(x => x.id === id) };
}
function acmeSyncUI() {
  const { id, p } = acmeCurrentProvider();
  $("acme_dns_box").classList.toggle("hide", !id);
  if (id && p) {
    const ta = $("s_acme_dns_env");
    if (!ta.value || ta.value === "********") ta.placeholder = p.example || "";
    $("acme_dns_hint").innerHTML = escHtml(p.hint) + "<br>必须提供：" +
      p.env.map(k => `<code>${escHtml(k)}</code>`).join(" ");
    $("acme_mode_hint").textContent =
      "DNS-01 不占用任何端口，域名也不必解析到本机，泛域名（*.example.com）只能用这一种。" +
      "凭据存在面板数据库里，接口只返回占位符，要改就整段重填。";
  } else {
    $("acme_mode_hint").textContent =
      "HTTP-01 在签发时临时占用 :80，域名必须此刻解析到本机；泛域名用不了这一种。" +
      "要签 *.example.com 请在上面选一个 DNS 服务商。";
  }
}
function acmeProviderChange() { acmeSyncUI(); }
/* 证书文件名：用户要把它填进入站的 TLS 设置，自己拼容易漏一层目录。 */
function certPathsOf(c) {
  if (c.cert_path && c.key_path) return { cert: c.cert_path, key: c.key_path };
  const dir = c.file || "";
  return dir ? { cert: dir.replace(/\/+$/, "") + "/fullchain.pem",
                 key: dir.replace(/\/+$/, "") + "/privkey.pem" } : { cert: "", key: "" };
}
async function issueCert() {
  // 签发读的是**库里已保存的**设置，不是界面上正在编辑的值。改了没保存就签发，
  // 签的还是旧方式（典型现象：泛域名报「只能用 DNS-01」，而界面明明选着 DNS-01）。
  if (SET_DIRTY.has("set_card_cert")) toast("证书设置还没保存，这次签发用的是已保存的值", "warn");
  try {
    const j = await req("/api/certs/issue", { method:"POST" });
    $("certmsg").textContent = j.msg || "已触发";
    const via = acmeCurrentProvider().id
      ? "DNS-01 取决于 DNS 记录传播速度，通常几十秒到两分钟"
      : "HTTP-01 需域名解析到本机且 :80 可用";
    toast("已触发签发检查（" + via + "）", "info");
    setTimeout(loadCerts, 6000);
    setTimeout(loadCerts, 20000);
    setTimeout(() => { $("certmsg").textContent = ""; }, 10000);
  } catch(e){ toast(e.message, "err"); }
}
/* HTTPS 一键引导 */
function openHttpsModal() {
  // 域名可能是一张证书里的多个名字（example.com, *.example.com），
  // 这个弹窗只问「用哪个域名访问面板」，取第一个。
  const first = String($("s_acme_domain").value || "").split(/[,;，\s]+/).filter(Boolean)[0] || "";
  $("hs_domain").value = first || $("s_host").value || "";
  $("hs_email").value = $("s_acme_email").value || "";
  $("mHttps").classList.add("show");
  syncBodyLock();
  $("hs_domain").focus();
}
async function submitHTTPS() {
  const domain = $("hs_domain").value.trim(), email = $("hs_email").value.trim();
  if (!domain) { toast("请填写面板域名", "err"); return; }
  if (!email) { toast("请填写邮箱（用于证书到期通知）", "err"); return; }
  try {
    // 验证方式与凭据也要一起提交：PUT 是部分更新，只写这三个键的话，
    // 界面上刚切成 DNS-01、库里还是 HTTP-01，签发必然按旧方式走。
    await req("/api/settings", { method:"PUT", body:{
      acme_enabled:"1", acme_domain:domain, acme_email:email,
      acme_dns_provider:$("s_acme_dns_provider").value,
      acme_dns_env:$("s_acme_dns_env").value } });
    markDirty("set_card_cert", false);
    // 回读服务端而不是就地改输入框：服务端会归一化域名（补逗号、去尾点），
    // 就地赋值会让卡片显示和库里不一致，用户下次「保存」时又把脏值写回去。
    await loadSettings();
    closeModal("mHttps");
    toast("已启用 HTTPS 并触发签发：HTTP-01 通常几秒，DNS-01 取决于记录传播；稍后刷新证书卡片查看结果", "info");
    await issueCert();
    $("certmsg").textContent = "正在为 " + domain + " 签发证书…";
  } catch (e) { toast("启用失败：" + e.message, "err"); }
}
/* ---- 面板自更新 ----

   为什么不只是「刷新前等一下」：自更新会把进程整个换掉（syscall.Exec），
   内存里的会话表随之清空，所以刷新回来必然 401。旧实现在这里直接
   `setTimeout(reload, 5000)` ——固定 5 秒是猜的，猜早了撞上重启中的连接拒绝，
   猜晚了白等；而且那 5 秒里页面还停在旧界面，用户点任何东西都只会失败，
   点「退出登录」还会把自己那点残留 token 清掉。

   现在的做法：
     1. 点更新的那一刻就盖一层不可关闭的等待层，把误操作挡在外面
     2. 轮询免认证的 /api/public/info 判「新进程起来了没有」，不靠猜秒数
     3. 起来了就拿服务端在重启前签发的一次性凭证换回会话（见 panelresume.go），
        换到了直接 reload 回原页面；换不到才让人重新登录
     4. 起不来看得出原因：exec 失败会被后端记成 restart_failed，直接摊开说

   UPD 只描述「现在停在哪一步」，所有 DOM 只在 upd* 函数里改，便于 e2e 断言。 */
const UPD = { on: false, kind: "update", old: "", expect: "", ticket: "", t0: 0, timer: null };

/* 三步的默认文案（与 index.html 里的 li 一致）。回退时第 1 步会被换成
   「校验备份并准备替换」，所以每次开新任务都按这张表复位。 */
const UPD_STEP_TEXT = ["下载并校验新版本", "替换二进制并重启", "等待面板回来"];

/* 重启判定的总预算。exec 正常 1~3 秒；90 秒是给「机器很慢 + 内核起得慢」的余量，
   再长就只是让用户盯着一个不动的圈。演示模式要能在 e2e 里跑完，单独放短。 */
function updBudget() {
  const o = typeof window !== "undefined" ? +window.__updBudgetMs : 0;
  return (o > 0) ? o : (DEMO ? 4000 : 90000);
}

function stopUpdPoll() {
  if (UPD.timer) { clearTimeout(UPD.timer); UPD.timer = null; }
}

/* 遮罩挡得住鼠标，挡不住 Tab 键。inert 让底下整页不可聚焦、不可点，
   比逐个禁用控件可靠。老内核没有 inert 就退化成纯视觉遮挡（遮罩仍然
   全屏覆盖，点击落到遮罩上不会穿透）。 */
function setUpdInert(on) {
  for (const el of document.body.children) {
    if (!el || el.id === "upwait") continue;
    if (el.tagName === "SCRIPT" || el.tagName === "STYLE") continue;
    if (on) el.setAttribute("inert", ""); else el.removeAttribute("inert");
  }
}

function updShow(title, sub) {
  UPD.on = true;
  const box = $("upwait");
  box.classList.remove("hide", "done", "fail", "rollback");
  if (UPD.kind === "rollback") box.classList.add("rollback");
  $("upwait_act").classList.add("hide");
  $("upwait_hint").classList.add("hide");
  $("upwait_hint").innerHTML = "";
  $("upwait_title").textContent = title;
  $("upwait_sub").textContent = sub;
  $("upwait_ver").textContent = "";
  // 步骤文字会被上一次操作改过（回退的第 1 步和更新不同），这里恢复默认
  for (const li of $("upwait_steps").children) {
    li.className = "";
    const d = UPD_STEP_TEXT[+li.dataset.step - 1];
    if (d) li.textContent = d;
  }
  // 等待层自己在最顶层；同时把页面滚动按住，别让底下的内容跟着滑
  document.documentElement.classList.add("upwaiting");
  setUpdInert(true);
}

function updMsg(title, sub) {
  $("upwait_title").textContent = title;
  $("upwait_sub").textContent = sub;
}

/* 等待期的副标题要说清「在等什么 + 等了多久」。判定的真实预算有 90 秒
   （见 updBudget），写死一句「这几秒」会让慢机器上的正常等待被读成卡死。 */
function updWaitSub(t0) {
  const n = Math.max(1, Math.round((Date.now() - t0) / 1000));
  const what = UPD.kind === "rollback" ? "已发出回滚，正在等新进程接手" : "正在等新进程接手";
  $("upwait_sub").textContent = what + "（已等 " + n + " 秒）"
    + (n >= 15 ? "，比平时慢，仍在等" : "");
}

/* 走到第 n 步：之前的都算完成，当前高亮。n 超出步数就是全完成。 */
function updStep(n, txt) {
  for (const li of $("upwait_steps").children) {
    const s = +li.dataset.step;
    li.className = s < n ? "ok" : (s === n ? "on" : "");
    if (s === n && txt) li.textContent = txt;
  }
}

function updHide() {
  UPD.on = false;
  stopUpdPoll();
  $("upwait").classList.add("hide");
  $("upwait").classList.remove("rollback");
  document.documentElement.classList.remove("upwaiting");
  setUpdInert(false);
}

/* 判定结束但没成：标题说结论，副标题说原因，hint 给下一步动作。
   goLabel/retry 决定底部按钮长什么样——失败时是「刷新页面 / 再等一会儿」，
   需要重登时只留一个「去登录」。 */
function updStop(kind, title, sub, hint, opts) {
  UPD.on = false;
  stopUpdPoll();
  // 已经有结论了（成功换票/需要重登/等不到），下次载入不该再被等待层拦住
  clearUpdRun();
  const o = opts || {};
  UPD.goReload = !!o.reload;
  $("upwait").classList.add(kind);   // done / fail：环色、对勾/叉、进度条走完
  updMsg(title, sub);
  const h = $("upwait_hint");
  if (hint) { h.innerHTML = hint; h.classList.remove("hide"); } else { h.classList.add("hide"); }
  const go = document.querySelector('[data-act="upwaitGo"]');
  const retry = document.querySelector('[data-act="upwaitRetry"]');
  if (go) go.textContent = o.goLabel || "刷新页面";
  if (retry) retry.classList.toggle("hide", !o.retry);
  $("upwait_act").classList.remove("hide");
}

/* 更新请求本身。返回值统一成 {status, body}：
   status === 0 表示「连不上」——那一瞬间可能正是进程在 exec，不能当失败。 */
async function updCall(path, body) {
  if (DEMO) {
    try { return { status: 200, body: await mockRoute(path, { method: "POST", body }) }; }
    catch (e) { return { status: 401, body: { error: e.message } }; }
  }
  try {
    const r = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + TOKEN },
      body: JSON.stringify(body || {})
    });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, body: j };
  } catch (e) {
    return { status: 0, body: { error: e.message } };
  }
}

/* 探「现在跑的是哪个版本」。必须用免认证端点：换进程的那一刻旧 token 必然
   401，用 /api/version 探会在成功的那一刻恰好看不见新版本。 */
async function probePanelVersion() {
  if (DEMO) return demoProbeVersion();
  const r = await fetch("/api/public/info", { cache: "no-store" });
  if (!r.ok) return "";
  const j = await r.json().catch(() => ({}));
  return j.version || "";
}

/* 演示模式下的假时间线：前几次仍是旧版本，之后变成新版本。
   分支由 window.__demoUpdate 指定，e2e 用它覆盖四种结局。 */
let DEMO_UPD_TICKS = 0;
function demoUpdateReset() { DEMO_UPD_TICKS = 0; }
function demoProbeVersion() {
  const mode = (typeof window !== "undefined" && window.__demoUpdate) || "ok";
  DEMO_UPD_TICKS++;
  const old = "v2.1.8-demo";
  if (mode === "restart-fail" || mode === "timeout") return old;  // 进程始终没换
  // 回滚的目标版本与更新不同，判据得跟着操作类型走
  const nv = UPD.kind === "rollback" ? "v2.0.0-demo" : "v9.9.9-demo";
  return DEMO_UPD_TICKS >= 2 ? nv : old;
}

async function selfUpdate() {
  if (isViewer()) { toast("当前账号为只读角色，无权执行此操作", "err"); return; }
  const url = ($("up_url").value || "").trim();
  if (!DEMO && !url) { toast("先填新版本二进制的下载地址", "err"); return; }
  if (!(await ask("面板自更新", "下载新版本并重启面板？更新自动备份旧文件为 *.bak，数据与配置不受影响。"))) return;
  await runPanelOp("update", { url, sha256: ($("up_sha").value || "").trim() });
}

/* 「会让面板换进程」的操作统一入口：更新、回滚，都是这一条。
 *
 * 为什么必须收敛成一个函数：v2.1.9 只把等待层接在「面板自更新」卡片上，
 * 版本列表弹窗那条路还在 setTimeout(reload, 5000) 猜——而用户点的是
 * 版本列表。只覆盖一半的「修好」等于没修，而且比没修更难发现：另一条路
 * 看着是好的。
 *
 * 判据不是「有没有等待层」，而是**谁负责收尾**：只要这个请求会让进程消失，
 * 就必须由这里收尾（挂层 → 拿票 → 轮询 → 换票 → reload）。新加一个重启
 * 入口时只要调它，就不会再漏。e2e 里每个入口各有一条用例钉着。
 *
 * 顺带在**发请求之前**写 sessionStorage.updRun：那时还什么都没有发生，
 * 但接下来这一两秒页面可能被刷新、被浏览器丢掉、或用户手快按了 F5。
 * 有了这个标记，下次载入能自己把等待层接回去，而不是停在旧界面乱点、
 * 或者干脆掉到登录页。 */
async function runPanelOp(kind, body) {
  const isRollback = kind === "rollback";
  const path  = isRollback ? "/api/panel/rollback" : "/api/self-update";
  const title = isRollback ? "正在回滚面板" : "正在更新面板";
  const sub   = isRollback
    ? "正在用备份替换二进制，随后面板会重启。"
    : "正在下载并校验新版本，这一步可能要几十秒…";

  UPD.kind = kind;
  UPD.old = ($("curver").textContent || "").trim();
  UPD.expect = ""; UPD.ticket = ""; UPD.goReload = false;
  demoUpdateReset();
  try { sessionStorage.removeItem("updResume"); } catch (_) {}
  setUpdRun({ kind, t0: Date.now(), old: UPD.old, expect: "" });

  updShow(title, sub);
  updStep(1, isRollback ? "校验备份并准备替换" : "");
  if (UPD.old) $("upwait_ver").textContent = "当前版本 " + UPD.old;

  const r = await updCall(path, body);
  if (r.status !== 200) {
    // 下载失败 / sha256 不符 / 新二进制跑不起来 / 备份不可执行，全在这里，
    // 进程一步都没动 —— 所以标记也要撤掉，否则刷新会误以为还在更新
    clearUpdRun();
    const why = (r.body && r.body.error) || (r.status === 0 ? "连接中断" : "HTTP " + r.status);
    updStop("fail", isRollback ? "回滚没有开始" : "更新没有开始", why,
      isRollback
        ? "现有版本还在跑，什么都没变。可以换一个备份再试。"
        : "现有版本还在跑，什么都没变。核对下载地址与 sha256 后可以重试。",
      { goLabel: "知道了", retry: false });
    return;
  }

  UPD.expect = normVer((r.body && r.body.new_version) || "");
  UPD.ticket = (r.body && r.body.resume_token) || "";
  if (UPD.ticket) { try { sessionStorage.setItem("updResume", UPD.ticket); } catch (_) {} }
  setUpdRun({ kind, t0: Date.now(), old: UPD.old, expect: UPD.expect });

  updStep(2, "替换二进制并重启");
  updMsg("正在重启面板", "面板会换一个新进程，这段时间页面连不上是正常的。");
  $("upwait_ver").textContent = UPD.old
    ? UPD.old + " → " + (isRollback ? (UPD.expect || "备份版本") : (UPD.expect || "新版本"))
    : (UPD.expect || "");
  UPD.t0 = Date.now();
  await updWatch();
}

/* 更新/回滚在途标记。写在 sessionStorage 而不是内存：这个标记要能活过
   「页面被刷新/被丢掉」，那正是它唯一的用途。 */
const UPD_RUN_KEY = "updRun";
const UPD_RUN_WINDOW = 10 * 60 * 1000;   // 超过这么久就不再试图接回去
function setUpdRun(st) {
  try { sessionStorage.setItem(UPD_RUN_KEY, JSON.stringify(st)); } catch (_) {}
}
function clearUpdRun() {
  try { sessionStorage.removeItem(UPD_RUN_KEY); } catch (_) {}
}
function readUpdRun() {
  try {
    const st = JSON.parse(sessionStorage.getItem(UPD_RUN_KEY) || "null");
    if (!st || !st.t0) return null;
    if (Date.now() - st.t0 > UPD_RUN_WINDOW) { clearUpdRun(); return null; }
    return st;
  } catch (_) { return null; }
}

/* 页面重新载入时，如果上一次更新还没走完，就把等待层接回去。
   返回 true 表示由等待层接管，调用方不要再画主界面、也不要跑那次
   会踢人的 /api/status 复核。 */
function resumeUpdWait() {
  const st = readUpdRun();
  if (!st) return false;
  UPD.kind = st.kind || "update";
  UPD.old = st.old || "";
  UPD.expect = st.expect || "";
  UPD.t0 = st.t0;
  try { UPD.ticket = sessionStorage.getItem("updResume") || ""; } catch (_) { UPD.ticket = ""; }
  demoUpdateReset();

  updShow(UPD.kind === "rollback" ? "正在回滚面板" : "正在更新面板",
    "页面刚才被重新载入，正在接着等面板回来…");
  updStep(3, "等待面板回来");
  if (UPD.old) $("upwait_ver").textContent = UPD.old +
    (UPD.expect ? " → " + UPD.expect : " → 新版本");
  updWatch();
  return true;
}

/* 轮询直到「新进程起来了」。判据是版本号匹配期望值；期望值丢失时
   （响应被 exec 掐断）退化成「版本变了就算」。 */
async function updWatch() {
  stopUpdPoll();
  const budget = updBudget();
  const step = async () => {
    if (!UPD.on) return;
    /* 第三步「等待面板回来」就是轮询本身：原来只在成功之后才点亮它，
       于是整个等待期界面都停在「替换二进制」上，看着像卡死。 */
    updStep(3, "等待面板回来");
    updWaitSub(UPD.t0);
    let v = "";
    try { v = await probePanelVersion(); } catch (e) { v = ""; }
    if (!UPD.on) return;

    const nv = normVer(v);
    const hit = v && (UPD.expect
      ? nv === UPD.expect
      : (UPD.old ? nv !== normVer(UPD.old) : true));
    if (hit) { await updBackOnline(v); return; }

    if (Date.now() - UPD.t0 > budget) { await updGiveUp(); return; }
    UPD.timer = setTimeout(step, 1200);
  };
  UPD.timer = setTimeout(step, 900);
}

/* 新进程回来了。有凭证就换票，换到直接 reload 回原页面；
   换不到（过期 / 用过了 / 更新期间改过密码）就明说，别丢一句 unauthorized。 */
async function updBackOnline(v) {
  stopUpdPoll();
  updStep(4);
  $("upwait_sub").textContent = "面板已经起来了，正在恢复登录状态…";

  if (!UPD.ticket) {
    updNeedLogin("", "这次没能自动恢复登录（没有拿到接力凭证）。账密没有变化，登录后仍会回到原来的页面。");
    return;
  }
  const r = await updCall("/api/session/resume", { token: UPD.ticket });
  if (r.status !== 200 || !r.body || !r.body.token) {
    const why = (r.body && r.body.error) || "恢复登录失败";
    updNeedLogin(why, "账密没有变化，登录后仍会回到原来的页面。");
    return;
  }

  // 先落盘再 reload：reload 后 boot 直接按新 token 画主界面，不会再撞 401
  TOKEN = r.body.token;
  try {
    localStorage.setItem("triune_token", TOKEN);
    if (r.body.user) localStorage.setItem("triune_user", r.body.user);
    if (r.body.role) localStorage.setItem("triune_role", r.body.role);
    sessionStorage.removeItem("updResume");
    sessionStorage.setItem("expectVer", normVer(v));   // loadVersion 会据此报「已更新到」
  } catch (_) {}

  UPD.on = false;
  clearUpdRun();   // 马上要 reload，新页面不能被等待层再拦一次
  const rb = UPD.kind === "rollback";
  $("upwait").classList.add("done");
  $("upwait_title").textContent = rb ? "回滚完成" : "更新完成";
  $("upwait_sub").textContent = (rb ? "已回滚到 " : "已更新到 ") + v + "，正在回到原来的页面…";
  updStep(4);
  setTimeout(() => location.reload(), 900);
}

/* 更新完成但会话没能接上：把登录页准备好，再让用户自己按「去登录」。
   不直接 showLogin 是因为等待层还盖着——先切页面、再撤层，中间不会闪。 */
function updNeedLogin(why, hint) {
  dropSession();
  showLogin();
  $("upwait").classList.add("done");
  updStop("done", (UPD.kind === "rollback" ? "回滚完成" : "更新完成") + "，请重新登录",
    why || "面板重启后需要重新登录一次。",
    hint || "", { goLabel: "去登录", retry: false });
}

/* 等不到新进程。先分辨「真的换了文件但没起来」——那种情况进程还是旧的，
   旧 token 仍然有效，后端会把原因写在 restart_failed 里。 */
async function updGiveUp() {
  let failed = "";
  if (DEMO) {
    if (window.__demoUpdate === "restart-fail") {
      failed = "二进制已更新，但重启失败（演示）：进程仍在运行 v2.1.8-demo";
    }
  } else {
    try {
      const r = await fetch("/api/version", { headers: { Authorization: "Bearer " + TOKEN } });
      if (r.ok) { const j = await r.json(); failed = j.restart_failed || ""; }
    } catch (_) {}
  }
  if (failed) {
    updStop("fail", updWord() + "没有完成", failed,
      "配置与数据都没受影响。回滚：命令行跑 <code>tp update --rollback</code>，" +
      "或用「更新与证书 → 面板自更新」里的回滚入口。",
      { goLabel: "刷新页面", reload: true, retry: false });
    return;
  }
  updStop("fail", "面板还没有回来", "等了一会儿没连上新进程。可能只是比预期慢，也可能这次没成功。",
    "可以先「再等一会儿」；仍然不行就刷新页面看版本号有没有变。" +
    "没变就回滚：<code>tp update --rollback</code>。",
    { goLabel: "刷新页面", reload: true, retry: true });
}

/* 当前操作的说法：回退与更新在文案上必须分开，否则用户会以为「回滚」把
   面板升到了某个版本。 */
function updWord() { return UPD.kind === "rollback" ? "回滚" : "更新"; }

/* 等待层上的两个按钮。做成具名函数是因为动作分发按 window[name] 找。 */
function upwaitGo() {
  if (UPD.goReload) { location.reload(); return; }
  updHide();
}
function upwaitRetry() {
  const box = $("upwait");
  box.classList.remove("fail", "done");
  if (UPD.kind === "rollback") box.classList.add("rollback");
  updMsg("继续等待面板", "正在重新确认进程状态…");
  $("upwait_act").classList.add("hide");
  $("upwait_hint").classList.add("hide");
  UPD.on = true;
  UPD.t0 = Date.now();
  updWatch();
}
/* 外部节点是否混入订阅：开关只影响订阅输出，不动本机内核配置。
   默认关闭——外部节点是全局的，混进去等于给每个用户都塞上别人的节点。 */
function extSwitchLabel(on) {
  const el = $("ext_sw_state");
  if (el) el.textContent = on ? "已开启：外部节点会进入每个用户的订阅" : "已关闭：订阅只包含本机入站";
}
async function saveExtInSub(on) {
  try {
    await req("/api/settings", { method:"PUT", body:{ external_in_sub: on ? "1" : "0" } });
    extSwitchLabel(on);
    toast(on ? "已开启：外部节点将混入所有用户的订阅" : "已关闭：订阅只含本机节点");
  } catch (e) {
    // 保存失败要把勾选状态退回去，否则界面显示"已开启"但实际没生效
    $("ext_in_sub").checked = !on;
    extSwitchLabel(!on);
    toast(e.message, "err");
  }
}

/* 二进制换了要不要自己切过去（后端 watch.go 的守望者）。
   默认开：用户要的是「升级完成后立刻是最新版」，而不是「面板提示该重启了」。 */
async function saveAutoSwitch(on) {
  try {
    await req("/api/settings", { method:"PUT", body:{ auto_switch_panel: on ? "1" : "0" } });
    toast(on ? "已开启：磁盘上的二进制换了新版本会自动切过去" : "已关闭：换二进制后需要手动重启");
  } catch (e) {
    $("s_autoswitch").checked = !on;
    toast(e.message, "err");
  }
}

/* ---- 面板 HTTPS ----
   自签证书能加密、不能证明身份，所以这里必须把指纹摊开：
   「首次信任时人工比对指纹」是自签唯一能落地的认证手段。
   只显示一个绿色「已加密」会让人以为有了证书就等于安全。 */
async function loadPanelTLS() {
  const badge = $("tls_state");
  if (!badge) return;
  if (DEMO) {
    $("s_panel_https").checked = false;
    badge.className = "badge b-idle"; badge.textContent = "演示";
    $("tls_active").textContent = "HTTP（明文，演示数据）";
    $("tls_source").textContent = "—";
    $("tls_sans").textContent = "127.0.0.1 / 10.0.0.2";
    $("tls_expire").textContent = "—";
    $("tls_fp").textContent = "—";
    return;
  }
  try {
    const j = await req("/api/panel/tls");
    $("s_panel_https").checked = !!j.enabled;
    if (j.active) {
      badge.className = "badge b-ok"; badge.textContent = "HTTPS 运行中";
      $("tls_active").textContent = "HTTPS（TLS）";
    } else if (j.enabled) {
      // 开了但没生效：最可能是刚保存还没重启。必须说清楚，
      // 否则用户会以为已经在加密连接上，实际还在明文传密码。
      badge.className = "badge b-warn"; badge.textContent = "已开启，待重启";
      $("tls_active").textContent = "HTTP（明文）— 设置已开启，重启面板后生效";
    } else {
      badge.className = "badge b-idle"; badge.textContent = "未启用";
      $("tls_active").textContent = "HTTP（明文）";
    }
    if (!j.cert_ready) {
      $("tls_source").textContent = "尚未生成（启用后首次启动自动生成自签证书）";
      $("tls_expire").textContent = "—";
      $("tls_fp").textContent = "—";
      $("tls_sans").textContent = "—";
      return;
    }
    $("tls_source").textContent = j.source === "user"
      ? "用户提供（面板不会覆盖，升级/重启都不动它）"
      : "面板自签（浏览器会警告，需在设备上手动信任）";
    $("tls_sans").textContent = (j.sans || []).join("  ") || "—";
    const days = j.days_left;
    $("tls_expire").textContent = (j.not_after || "").slice(0, 10) +
      (j.expired ? "（已过期！）" : days != null ? `（剩 ${days} 天）` : "");
    $("tls_expire").style.color = j.expired ? "var(--err)" : days != null && days < 15 ? "var(--warn)" : "";
    $("tls_fp").textContent = j.fingerprint || "—";
  } catch(e){
    badge.className = "badge b-idle"; badge.textContent = "未知";
  }
}

async function savePanelTLS(on) {
  try {
    await req("/api/settings", { method:"PUT", body:{ panel_https: on ? "1" : "0" } });
    // 重启后加密方式会变，当前页面还在旧协议上——旧页面的请求会失效，
    // 所以只提示怎么做，不假装「已生效」。
    $("tls_msg").textContent = on
      ? "已保存。执行 sudo systemctl restart triune-panel 后生效，之后请用 https:// 访问（浏览器会提示证书不受信任，属正常）。"
      : "已保存。重启面板后恢复 http:// 访问。";
    toast(on ? "已开启 HTTPS，重启面板后生效" : "已关闭 HTTPS，重启面板后生效");
    loadPanelTLS();
  } catch(e){
    $("s_panel_https").checked = !on;
    toast(e.message, "err");
  }
}

async function downloadPanelCert() {
  if (DEMO) { toast("演示模式不提供下载", "info"); return; }
  try {
    // 下载接口要带 Bearer，不能直接 location.href（那样会 401 到登录页）
    const r = await fetch("/api/panel/tls/cert", { headers: { Authorization: "Bearer " + TOKEN } });
    if (!r.ok) {
      let msg = "下载失败（" + r.status + "）";
      try { const j = await r.json(); if (j.error) msg = j.error; } catch(_) {}
      throw new Error(msg);
    }
    saveBlob(await r.blob(), "triune-panel.crt");
    toast("已下载公钥证书；私钥留在服务器上，不会外传");
  } catch(e){ toast(e.message, "err"); }
}

async function loadSettings() {
  // 有没保存的改动就别回填：goto 离开设置页再回来会走 loadAll，
  // 这一趟会把用户正在编辑的内容整个冲掉，而且悄无声息。
  // 保存成功后脏标记就清了，下次进来照常刷新。
  if (SET_DIRTY.size) return;
  try {
    const j = await req("/api/settings");
    $("s_binsingbox").value = j.bin_singbox || ""; $("s_binxray").value = j.bin_xray || "";
    $("s_binmihomo").value = j.bin_mihomo || ""; $("s_host").value = j.public_host || "";
    $("s_serverip").value = j.server_ip || "";
    $("s_stats").checked = j.stats_enabled === "1"; $("s_stats_secret").value = j.stats_secret || "";
    $("ext_in_sub").checked = j.external_in_sub === "1"; extSwitchLabel(j.external_in_sub === "1");
    $("s_metrics_token").value = j.metrics_token || "";
    $("s_warn_pct").value = j.quota_warn_pct || 80;
    $("s_fwauto").checked = j.fw_auto !== "0";
    $("s_btblock").checked = j.block_bittorrent === "1";
    $("s_compat").checked = j.show_compat_core === "1";
    __compatCore = j.show_compat_core === "1";
    // 未设置 = 默认开启，只有显式 "0" 才是关
    $("s_autoswitch").checked = j.auto_switch_panel !== "0";
    $("s_trusted_proxies").value = j.trusted_proxies || "";
    $("s_acme").checked = j.acme_enabled === "1"; $("s_acme_domain").value = j.acme_domain || ""; $("s_acme_email").value = j.acme_email || "";
    await loadAcmeProviders();
    $("s_acme_dns_provider").value = j.acme_dns_provider || "";
    // 凭据可能已被打码（"********"）：照原样填进去，保存时原样提交回去表示「没改」。
    // 不填成空的话，用户只改邮箱就会把凭据整段清掉。
    $("s_acme_dns_env").value = j.acme_dns_env || "";
    acmeSyncUI();
    $("s_gh_mirror").value = j.gh_mirror || ""; $("s_panel_index").value = j.panel_update_index || "";
    // Token 和 DNS 凭据一样只回占位符：照原样填回，保存时原样提交 = 没改。
    // 清空才是「退回匿名」，所以这里不能把占位符当空值处理。
    $("s_gh_token").value = j.gh_token || "";
    $("s_auth_email").value = j.auth_email || "";
    $("s_smtp_host").value = j.smtp_host || ""; $("s_smtp_port").value = j.smtp_port || "";
    $("s_smtp_user").value = j.smtp_user || ""; $("s_smtp_from").value = j.smtp_from || "";
    syncEmailMoreDefault();
    applyNotifyValues(j);
    // 回填的是服务器真值，之前的「未保存」已经不存在了
    SET_SAVE_CARDS.forEach(id => markDirty(id, false));
  } catch(e){}
}

/* ---- 变更通知 ----
   订阅项按审计动作前缀登记：勾「设置变更」= settings（含 settings.update /
   settings.password）。全不选时后端用默认集合（不含登录，否则收件箱很快就没人看）。 */
const NOTIFY_EVENTS = [
  ["settings","设置变更"], ["inbound","入站增删改"], ["client","用户增删改"],
  ["admin","管理员账号"], ["apply","应用配置"], ["session","吊销会话"],
  ["auth2fa","二次验证"], ["update","版本更新"]
];
function renderNotifyEvents() {
  const box = $("nt_events");
  if (!box) return;
  box.innerHTML = NOTIFY_EVENTS.map(([k, label]) =>
    `<label><input type="checkbox" value="${k}"> ${label}</label>`).join("");
}
renderNotifyEvents();

function applyNotifyValues(j) {
  if (!$("s_notify_email")) return;
  $("s_notify_email").value = j.notify_email || "";
  $("s_notify_webhook").value = j.notify_webhook || "";
  const sel = String(j.notify_events || "").split(",").map(s => s.trim()).filter(Boolean);
  document.querySelectorAll("#nt_events input").forEach(i => { i.checked = sel.includes(i.value); });
  const ch = [];
  if ((j.notify_email || "").trim()) ch.push("邮件");
  if ((j.notify_webhook || "").trim()) ch.push("Webhook");
  $("nt_state").textContent = ch.length ? "已启用：" + ch.join(" + ") : "未启用";
}

async function saveNotify() {
  const events = [...document.querySelectorAll("#nt_events input:checked")].map(i => i.value).join(",");
  try {
    await req("/api/settings", { method: "PUT", body: {
      notify_email: $("s_notify_email").value.trim(),
      notify_webhook: $("s_notify_webhook").value.trim(),
      notify_events: events,
    }});
    markDirty("set_card_notify", false);
    $("nt_msg").textContent = "已保存";
    toast("通知设置已保存");
    // 这里原来调 loadSettings() 整体重载，会把「基础设置」里还没保存的改动
    // 一起冲掉。nt_state 只依赖刚存过的两个输入框，就地重算即可。
    const ch = [];
    if ($("s_notify_email").value.trim()) ch.push("邮件");
    if ($("s_notify_webhook").value.trim()) ch.push("Webhook");
    $("nt_state").textContent = ch.length ? "已启用：" + ch.join(" + ") : "未启用";
  } catch (e) { toast("保存失败：" + e.message, "err"); }
}

async function testNotify() {
  $("nt_msg").textContent = "发送中…";
  try {
    const j = await req("/api/notify/test", { method: "POST" });
    if (j.ok) {
      $("nt_msg").textContent = "已发送：" + (j.channels || []).join("、");
      toast("测试通知已发送");
    } else {
      $("nt_msg").textContent = (j.errors || []).join("；");
      toast("测试通知发送失败", "err");
    }
  } catch (e) {
    $("nt_msg").textContent = e.message;
    toast("测试失败：" + e.message, "err");
  }
}

/* ================= 登录二次验证（2FA 管理） ================= */

/* TOTP 绑定二维码：内容就是后端给的 otpauth:// URI，和下方只读输入框一字不差。
   必须本地画（qr.js 已在 /assets 里）——把密钥发给第三方二维码服务等于把
   二次验证直接交出去。白底 + 4 模块静区是手机识别率的最低要求。 */
function renderTotpQR(uri) {
  const cv = $("fa_totp_qr"), msg = $("fa_totp_qr_msg");
  if (!cv) return;
  const size = 180;
  cv.width = cv.height = size;                 // 顺带擦掉上一次的密钥
  const ctx = cv.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, size, size);
  try {
    const qr = qrcode(0, "M");
    qr.addData(uri); qr.make();
    const n = qr.getModuleCount();
    const cell = Math.max(1, Math.floor((size - 16) / n));  // 上下左右各留 4 模块静区
    const off = Math.floor((size - cell * n) / 2);
    ctx.fillStyle = "#111";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
      if (qr.isDark(r, c)) ctx.fillRect(off + c * cell, off + r * cell, cell, cell);
    if (msg) msg.textContent = "二维码已生成：扫码后输入下方 6 位口令确认绑定。";
  } catch (e) {
    if (msg) msg.textContent = "二维码生成失败，请手动输入下方密钥：" + e.message;
  }
}
/* 启用成功 / 关闭 2FA 后把暂存密钥从界面上清掉：二维码贴在屏幕上等于把
   二次验证的凭据留在明处，别人路过拍一张就能算出后续所有动态口令。 */
function clearTotpStaged() {
  ["fa_secret", "fa_uri", "fa_totp_code"].forEach(id => { $(id).value = ""; });
  const cv = $("fa_totp_qr");
  if (cv) {
    cv.width = cv.height = 180;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 180, 180);
  }
  $("fa_totp_qr_msg").textContent = "";
  $("fa_totp_box").classList.add("hide");
  $("fa_totp_start").classList.remove("hide");
}
async function faCopyUri() {
  const uri = $("fa_uri").value;
  if (!uri) { toast("请先生成密钥", "warn"); return; }
  try {
    if (!navigator.clipboard) throw new Error("clipboard unavailable");
    await navigator.clipboard.writeText(uri);
    toast("绑定 URI 已复制");
  } catch (e) {
    viewContent("绑定 URI", uri);   // file:// / 非安全上下文里选中复制兜底
  }
}

/* 两种验证方式二选一：默认面只铺当前方式，切换后才铺另一套表单。
   启用状态从服务端读；用户手动切过方式后，后续刷新不再把选择抢回去。 */
let faMethodTouched = false;
/* 手机上 SMTP 登录三项默认折叠；已有用户名/发件人时保持收起，
   新配置则展开，避免用户看不到必填项。桌面端始终展开，不改变原布局。 */
let faEmailMoreTouched = false;
function syncEmailMoreDefault() {
  const body = $("fa_email_more_body"), btn = $("fa_email_more_toggle");
  if (!body || !btn || faEmailMoreTouched) return;
  if (!matchMedia("(max-width:560px)").matches) {
    body.classList.remove("open");
    btn.setAttribute("aria-expanded", "false");
    return;
  }
  const user = ($("s_smtp_user") && $("s_smtp_user").value || "").trim();
  const from = ($("s_smtp_from") && $("s_smtp_from").value || "").trim();
  const open = !(user || from);
  body.classList.toggle("open", open);
  btn.setAttribute("aria-expanded", open ? "true" : "false");
}
function faEmailMore(el) {
  const body = $("fa_email_more_body"), btn = el || $("fa_email_more_toggle");
  if (!body || !btn) return;
  faEmailMoreTouched = true;
  const open = !body.classList.contains("open");
  body.classList.toggle("open", open);
  btn.setAttribute("aria-expanded", open ? "true" : "false");
  if (open) {
    const first = body.querySelector("input");
    if (first) first.focus({ preventScroll: true });
    faEmailWatchViewport(true);
    faEmailScrollIntoView();
  } else {
    faEmailWatchViewport(false);
  }
}
/* 手机上展开登录三项后，整张 2FA 卡片通常已经超出视口；只 focus 不滚动，
   用户看到的是「点了没反应」或者密码框/保存按钮被底部导航压住。
   大多数皮肤能把卡片完整放进可视区，优先把卡片顶对齐；已经完整可见时不动。
   M3 卡片比「视口减底栏」高约 16px，顶对齐后仍会压住保存按钮，需再上移这一小段。
   软键盘弹出后 visualViewport 会再变矮，所以同时监听它的 resize 重算一次。 */
let faEmailViewportWatching = false;
let faEmailViewportTimer = 0;
let faEmailViewportH = 0;
function faEmailViewportNow() {
  const vv = window.visualViewport;
  return vv ? vv.height : innerHeight;
}
function faEmailViewportTargets() {
  const list = [window];
  if (window.visualViewport) list.push(window.visualViewport);
  return list;
}
function faEmailWatchViewport(on) {
  if (on === faEmailViewportWatching) return;
  faEmailViewportWatching = on;
  for (const t of faEmailViewportTargets()) {
    if (on) t.addEventListener("resize", faEmailViewportChanged);
    else t.removeEventListener("resize", faEmailViewportChanged);
  }
  clearTimeout(faEmailViewportTimer);
  if (on) faEmailViewportH = faEmailViewportNow();
}
function faEmailViewportChanged() {
  if (!faEmailViewportWatching) return;
  const h = faEmailViewportNow();
  const shrank = h < faEmailViewportH - 40;   // 地址栏收起只是变高，不抢滚动
  faEmailViewportH = h;
  if (!shrank) return;
  const active = document.activeElement;
  if (!active || !active.closest || !active.closest("#fa_pane_email")) return;
  clearTimeout(faEmailViewportTimer);
  faEmailViewportTimer = setTimeout(() => faEmailScrollIntoView({ instant: true }), 180);
}
function faEmailScrollIntoView(opts) {
  if (!matchMedia("(max-width:560px)").matches) return;
  const pane = $("fa_pane_email");
  const card = pane && pane.closest(".card");
  if (!card) return;
  const instant = !!(opts && opts.instant);
  requestAnimationFrame(() => {
    const nav = document.querySelector(".side");
    const vv = window.visualViewport;
    // getBoundingClientRect 相对布局视口；软键盘弹出时可视底边是
    // visualViewport.offsetTop + height，不是 innerHeight。
    const viewTop = vv ? vv.offsetTop : 0;
    const viewBottom = vv ? vv.offsetTop + vv.height : innerHeight;
    const navTop = Math.min(nav ? nav.getBoundingClientRect().top : viewBottom, viewBottom);
    const pad = 8;
    const r = card.getBoundingClientRect();
    const last = pane.querySelector('[data-act="faEmailEnable"]') || card;
    const lastR = last.getBoundingClientRect();
    if (r.top >= viewTop + pad && lastR.bottom <= navTop - pad) return;
    let top = Math.max(0, scrollY + r.top - viewTop - pad);
    // M3 的卡片本身比「视口减底栏」高约 16px：顶对齐后保存按钮仍会被底栏压住，
    // 此时再上移这一小段，优先保证 6 个字段与保存/测试按钮都可见。
    const applied = top - scrollY;
    const overflow = lastR.bottom - applied - (navTop - pad);
    if (overflow > 0) top += overflow;
    top = Math.min(top, document.documentElement.scrollHeight - innerHeight);
    if (Math.abs(top - scrollY) < 1) return;
    const reduce = instant || matchMedia("(prefers-reduced-motion: reduce)").matches;
    scrollTo({ top, behavior: reduce ? "auto" : "smooth" });
  });
}
if (window.matchMedia) {
  const emailMoreMQ = matchMedia("(max-width:560px)");
  if (emailMoreMQ.addEventListener) emailMoreMQ.addEventListener("change", syncEmailMoreDefault);
}
function faShowMethod(mode) {
  const email = mode === "email";
  $("fa_pane_totp").classList.toggle("hide", email);
  $("fa_pane_email").classList.toggle("hide", !email);
  if (!email) faEmailWatchViewport(false);
  const box = $("fa_method");
  if (!box) return;
  box.querySelectorAll("button[data-method]").forEach(b => {
    const on = b.dataset.method === (email ? "email" : "totp");
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
}
function faMethod(mode) {
  faMethodTouched = true;
  faShowMethod(mode);
}

async function loadAuth2FA() {
  try {
    const j = await req("/api/auth2fa");
    const names = { off:"未开启", totp:"TOTP 动态口令", email:"邮箱验证码" };
    $("fa_mode").textContent = names[j.mode] || ("状态：" + (j.mode || "off"));
    /* 账号条上的「两步验证」与这张卡是同一个事实，用同一份状态渲染，
       免得条上写「已开启」、卡里写「未开启」。 */
    const abFa = $("ab_fa");
    if (abFa) {
      const on = !!j.mode && j.mode !== "off";
      abFa.innerHTML = `<span class="badge ${on ? "b-idle" : "b-warn"}">${on ? "已开启" : "未开启"}</span>`;
    }
    $("fa_off").classList.toggle("hide", !j.mode || j.mode === "off");
    if (!faMethodTouched) faShowMethod(j.mode === "email" ? "email" : "totp");
    syncEmailMoreDefault();
  } catch(e){}
}
async function faTotpSetup() {
  try {
    const j = await req("/api/auth2fa/totp/setup", { method:"POST", body:{} });
    $("fa_totp_box").classList.remove("hide");
    $("fa_totp_start").classList.add("hide");
    $("fa_secret").value = j.secret;
    $("fa_uri").value = j.uri;
    $("fa_totp_code").value = "";
    renderTotpQR(j.uri || "");
    toast("密钥已生成：用验证器 App 扫码，或手动输入密钥，再输入当前口令确认", "info");
  } catch(e){ toast(e.message, "err"); }
}
async function faTotpEnable() {
  const code = $("fa_totp_code").value.trim();
  if (!code) { toast("请先输入验证器 App 显示的 6 位口令", "warn"); return; }
  try {
    await req("/api/auth2fa/totp/enable", { method:"POST", body:{ code } });
    toast("TOTP 二次验证已启用，下次登录需要输入动态口令");
    clearTotpStaged();
    loadAuth2FA();
  } catch(e){ toast(e.message, "err"); }
}
function faEmailBody() {
  return { email:$("s_auth_email").value.trim(), smtp_host:$("s_smtp_host").value.trim(),
    smtp_port:$("s_smtp_port").value.trim(), smtp_user:$("s_smtp_user").value.trim(),
    smtp_pass:$("s_smtp_pass").value, smtp_from:$("s_smtp_from").value.trim() };
}
/* 手机端登录三项默认收起：保存/测试前如果用户名还是空，先把折叠段打开，
   不让用户对着一句后端报错猜「哪个字段没填」。 */
function faEmailNeedLogin(b) {
  if (matchMedia("(max-width:560px)").matches && !$("fa_email_more_body").classList.contains("open") && !b.smtp_user) {
    faEmailMore($("fa_email_more_toggle"));
    toast("请先展开填写 SMTP 用户名与密码", "warn");
    return true;
  }
  return false;
}
async function faEmailEnable() {
  const b = faEmailBody();
  if (!b.email.includes("@")) { toast("请填写有效的收件邮箱", "warn"); return; }
  if (!b.smtp_host) { toast("请填写 SMTP 服务器地址", "warn"); return; }
  if (faEmailNeedLogin(b)) return;
  try {
    await req("/api/auth2fa/email/enable", { method:"POST", body:b });
    $("s_smtp_pass").value = "";
    toast("邮箱验证码二次验证已启用，测试邮件已发送到 " + b.email);
    loadAuth2FA();
  } catch(e){ toast(e.message, "err"); }
}
async function faEmailTest() {
  const b = faEmailBody();
  if (faEmailNeedLogin(b)) return;
  try {
    // 先保存表单（不含密码——留空即保持已保存值），再用已保存配置发测试邮件
    await req("/api/settings", { method:"PUT", body:{ auth_email:b.email, smtp_host:b.smtp_host,
      smtp_port:b.smtp_port, smtp_user:b.smtp_user, smtp_from:b.smtp_from } });
    await req("/api/auth2fa/email/test", { method:"POST", body:{} });
    toast("测试邮件已发送，请查收");
  } catch(e){ toast(e.message, "err"); }
}
async function faDisable() {
  if (!(await ask("关闭二次验证", "关闭后登录仅需账号密码，安全性将降低。确认关闭？"))) return;
  try {
    await req("/api/auth2fa/disable", { method:"POST", body:{} });
    toast("二次验证已关闭");
    clearTotpStaged();
    loadAuth2FA();
  } catch(e){ toast(e.message, "err"); }
}

/* ================= 组件更新与版本管理 ================= */
let compData = null;
async function loadComponents() {
  try {
    compData = await req("/api/components");
    const rows = [];
    const p = compData.panel;
    rows.push(`<tr><td><b>panel</b>（本面板）</td>
      <td class="muted mono upd-bin" title="${escHtml(p.bin || "面板自身的可执行文件")}">${escHtml(p.bin || "—")}</td>
      <td class="mono upd-ver" title="${escHtml(p.version)}">${escHtml(p.version)}</td>
      <td class="upd-upd" id="upd_panel">${updCellHTML("panel", p.version)}</td>
      <td><span class="badge b-ok">运行中</span></td>
      <td><div class="upd-acts">
        <button class="btn sm" data-act="fetchVersions" data-args='["panel"]'>版本列表</button>
        <button class="btn sm need-admin rb" data-act="panelRollbackDlg">回滚</button></div></td></tr>`);
    for (const c of compData.cores) {
      const st = c.running ? '<span class="badge b-ok">运行中</span>'
        : c.version_error ? `<span class="badge b-warn" title="${escHtml(c.version_error)}">二进制异常</span>`
        : '<span class="badge b-idle">未运行</span>';
      const primary = c.bin_set
        ? `<button class="btn sm" data-act="fetchVersions" data-args="${escJson([c.component])}">版本列表</button>`
        : `<select class="sel-sm" id="ch_${c.component}" data-comp="${c.component}" data-act="pickChannel" data-args='[]' data-el="1" title="安装分支：稳定版不含 alpha / beta / rc">
             ${channelOptions(c.component)}</select>
           <button class="btn sm" data-act="fetchVersions" data-args="${escJson([c.component,true])}" aria-label="一键安装 ${escHtml(c.component)}">一键安装</button>`;
      const rb = c.backups && c.backups.length
        ? `<button class="btn sm need-admin rb" data-act="coreRollbackDlg" data-args="${escJson([c.component])}">回滚(${c.backups.length})</button>` : "";
      rows.push(`<tr>
        <td><b>${escHtml(c.component)}</b></td>
        <td class="muted mono upd-bin" title="${escHtml(c.bin || "")}">${escHtml(c.bin || "未配置路径")}</td>
        <td class="mono upd-ver" title="${escHtml(c.version || "")}">${c.version ? escHtml(c.version) : '<span class="muted">未知</span>'}</td>
        <td class="upd-upd" id="upd_${escHtml(c.component)}">${updCellHTML(c.component, c.version)}</td>
        <td>${st}</td>
        <td><div class="upd-acts">${primary}${rb}</div></td></tr>`);
    }
    $("updtbody").innerHTML = rows.join("");
    $("updtbody").closest("table").classList.remove("is-empty");
    refreshComponentUpdates();
  } catch(e){
    /* 错误态与空态是同一件事的两面：没有数据行时还摆着 6 个列头，读起来像「表是空的」
       而不是「读失败了」。掩掉表头，并把原因写出来。 */
    const t = $("updtbody") && $("updtbody").closest("table");
    if (t) t.classList.add("is-empty");
    $("updtbody").innerHTML = `<tr><td colspan="6" class="muted">加载失败：${escHtml(e.message || "接口无响应")}</td></tr>`;
  }
}

/* ================= 组件更新提醒 =================
   把各组件的最新稳定版拉下来，和当前版本比一比，在「可更新」列给出提示。
   - 只取稳定版（channel=stable）：预发布不该在生产面板上被提示成「可更新」。
   - 频率控制：结果写 localStorage，6 小时内不再问 GitHub —— 匿名 GitHub API
     每 IP 每小时只有 60 次请求，每次进设置页都问一遍必然被限流。
   - 拿不到就静默降级成「—」，不弹错误、不挡页面。 */
const UPD_TTL = 6 * 3600 * 1000;
const UPD_KEY = "tp_comp_upd";
let compUpd = {};

function updCacheRead() {
  try {
    const j = JSON.parse(localStorage.getItem(UPD_KEY) || "null");
    return j && typeof j === "object" ? j : null;
  } catch(e){ return null; }
}
function updCacheWrite(j) {
  try { localStorage.setItem(UPD_KEY, JSON.stringify(j)); } catch(e){}
}
// 从「sing-box version 1.9.7」这类输出里取版本号；取不到返回 null
function verOf(s) {
  const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(s || ""));
  return m ? [+m[1], +m[2], +(m[3] || 0)] : null;
}
// a 比 b 新吗？逐段比；预发布后缀不比（1.11.0 与 1.11.0-alpha 视作同一版本）
function verNewer(a, b) {
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
function updCellHTML(comp, cur) {
  const u = compUpd && compUpd[comp];
  if (!u || !u.tag) return `<span class="muted upd-none" title="尚未检查更新">—</span>`;
  const lat = verOf(u.tag), curv = verOf(cur);
  if (!lat || !curv) return `<span class="muted upd-none" title="当前版本无法比较">—</span>`;
  if (!verNewer(lat, curv)) return `<span class="muted upd-none">最新</span>`;
  // 这个新版本与 mihomo 客户端不兼容（xray ≥ 26.7.11 的 REALITY 拒它）：
  // 徽标上就要带出来。否则「↑ v26.x」看起来只是「有新版」，用户点进去之前
  // 根本不会想到 REALITY 会因此连不上。
  const ic = !!u.ic;
  const title = `可更新到 ${u.tag}（当前 ${cur}）` +
    (ic ? "；该版本的 REALITY 不接受 mihomo / Clash 客户端" : "");
  return `<span class="badge b-warn upd-new" title="${escHtml(title)}">` +
    `↑ ${escHtml(u.tag)}${ic ? " ⚠" : ""}</span>`;
}
function renderUpdCells() {
  if (!compData) return;
  const list = [{ c: "panel", v: compData.panel && compData.panel.version }];
  for (const c of (compData.cores || [])) list.push({ c: c.component, v: c.version });
  for (const it of list) {
    const el = $("upd_" + it.c);
    if (el) el.innerHTML = updCellHTML(it.c, it.v);
  }
}
async function refreshComponentUpdates() {
  const cache = updCacheRead();
  if (cache) {
    compUpd = cache;
    renderUpdCells();                       // 先用缓存画出来，别让徽标闪一下
    if (Date.now() - (cache.at || 0) < UPD_TTL) return;  // 缓存还新鲜
  }
  const comps = ["panel", "singbox", "xray", "mihomo"];
  const out = {};
  await Promise.all(comps.map(async c => {
    try {
      const j = await req("/api/updates/versions?component=" + c + "&channel=stable");
      const rel = (j.releases || [])[0];
      // ic 一起缓存：徽标要能立刻说「这个新版与 mihomo 客户端不兼容」，
      // 而缓存在 localStorage 里的只有标签，重新判断需要再解析一次版本号。
      out[c] = { tag: rel ? rel.tag : "", ic: !!(rel && rel.mihomo_incompatible) };
    } catch(e){ out[c] = { tag: "" }; }
  }));
  out.at = Date.now();
  compUpd = out;
  updCacheWrite(out);
  renderUpdCells();
}

/* ================= 下载镜像 ================= */
// 候选来自后端（update.Mirrors），前端不写死任何镜像地址：
// 加速站换域名是常态，改一处比改两处可靠。
let MIRROR_LIST = null;
const OFFICIAL = { id: "official", name: "官方地址", base: "" };

async function loadMirrors() {
  if (MIRROR_LIST) return MIRROR_LIST;
  try {
    const j = await req("/api/mirrors");
    MIRROR_LIST = j.mirrors && j.mirrors.length ? j.mirrors : [OFFICIAL];
  } catch (e) {
    MIRROR_LIST = [OFFICIAL]; // 拿不到列表也不能挡住安装，至少留官方地址
  }
  return MIRROR_LIST;
}

// 画镜像下拉。results 为空 = 还没测速，按原始顺序（官方地址在最前）。
// 测速之后只保留可用的：把九个「不可用」摆在列表里除了让人犹豫没别的作用，
// 具体挂了几个写在下面的提示里。
function renderMirrorOptions(results, pick) {
  let list;
  if (results) {
    list = results.filter(m => m.ok);
    if (!list.length) list = [OFFICIAL];
  } else {
    list = MIRROR_LIST || [OFFICIAL];
  }
  $("vs_mirror").innerHTML = list.map(m => {
    const tag = results ? ` · ${m.ms}ms` : "";
    return `<option value="${m.base}">${m.name}${tag}</option>`;
  }).join("");
  const want = pick !== undefined ? pick : "";
  $("vs_mirror").value = want;
  // 选中的镜像不在列表里（列表变了）就退回第一个，而不是留一个空白选项
  if ($("vs_mirror").value === "" && want !== "") $("vs_mirror").selectedIndex = 0;
}

function mirrorMsg(text, cls) {
  const el = $("vs_mirror_msg");
  el.className = "mirror-msg" + (cls ? " " + cls : "");
  el.innerHTML = text;
}

async function testMirrors() {
  const comp = $("vs_component").textContent;
  const ver = verList[+$("vs_select").value]?.tag || "";
  const url = $("vs_url").value.trim();
  if (!url && !ver) { toast("先选一个版本再测速", "warn"); return; }
  const btn = $("vs_probe");
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = "测速中…";
  mirrorMsg("正在并发探测全部镜像（最多 6 秒）。测的是<b>你要下的那个文件</b>，只取首字节——加速站只转发 release 路径，拿别的地址测会误判成挂了。");
  try {
    const j = await req("/api/mirrors/test", { method: "POST", body: url ? { url } : { component: comp, version: ver } });
    const results = j.results || [];
    const best = results.find(r => r.ok);
    if (!best) {
      renderMirrorOptions(results, "");
      mirrorMsg("所有镜像和官方地址都不可达 —— 先检查本机网络或代理设置，再试一次。", "err");
      return;
    }
    renderMirrorOptions(results, best.base);
    const dead = results.length - j.ok_count;
    const tail = dead ? `，${dead} 个不可用已从列表里隐藏` : "";
    if (!best.base) {
      mirrorMsg(`<b>官方地址最快</b>（${best.ms}ms），不用镜像${tail}。`, "ok");
    } else {
      mirrorMsg(`已选择 <b>${best.name}</b>（${best.ms}ms），其余按延迟排在后面${tail}。`, "ok");
    }
  } catch (e) {
    mirrorMsg("测速失败：" + e.message, "err");
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

/* 版本列表弹窗（复用通用内容弹窗思路，独立实现带选择） */
let verList = [], verAll = [], verCounts = {}, verChannel = "stable", verInstallMode = false;
// 每个内核记住用户上次选的分支：装过一次之后再看别的内核，不该又跳回默认。
const CHANNEL_PICK = {};
const CHANNEL_DEFS = [["stable", "稳定版"], ["prerelease", "预发布"], ["all", "全部"]];
function channelOptions(comp) {
  const cur = CHANNEL_PICK[comp] || "stable";
  return CHANNEL_DEFS.map(([v, n]) =>
    `<option value="${v}"${v === cur ? " selected" : ""}>${n}</option>`).join("");
}
function pickChannel(sel) {
  CHANNEL_PICK[sel.dataset.comp] = sel.value;
}

async function fetchVersions(comp, install = false) {
  verInstallMode = install;
  // 一次拿全量，分支切换在本地过滤：换分支不该再等一次网络往返
  verChannel = install ? (CHANNEL_PICK[comp] || "stable") : "all";
  toast("正在获取版本列表…", "info");
  try {
    const j = await req("/api/updates/versions?component=" + comp + "&channel=all");
    verAll = j.releases || [];
    // 走的是订阅兜底：列表是真的，但没有资产校验值。不说清楚的话，用户会在
    // 「为什么这次没有 sha256」上怀疑面板出了别的问题。
    if (j.source === "atom") toast("接口配额已用完，本次版本列表改读 releases 订阅（无 sha256；下载后仍会校验可执行性与版本号）", "warn");
    verCounts = j.counts || {};
    if (!verAll.length) { toast("版本列表为空", "warn"); return; }
    $("vs_component").textContent = comp;
    $("vs_title").firstChild.textContent = install ? "安装 " : "更新 ";
    $("vs_confirm").textContent = install ? "安装选中版本" : "更新到选中版本";
    $("vs_url").value = ""; $("vs_sha").value = "";
    // 兼容性提示跟着上一次选的版本走会误导人：新列表新判断
    if ($("vs_compat")) { $("vs_compat").style.display = "none"; $("vs_compat").innerHTML = ""; }
    $("vs_confirm").disabled = false;
    // 每次打开都回到官方地址：上一次选的镜像不该悄悄延续到另一次安装
    await loadMirrors();
    renderMirrorOptions(null, "");
    mirrorMsg("默认走官方地址。连不上或太慢时，点「自动选择最快」让面板并发测一遍。");
    renderChannelSeg();
    openModal("mVersions");
  } catch(e){ toast(e.message, "err"); }
}
// 分支条：括号里是该分支的版本数，空分支直接禁用（点了只会看到空列表）
function renderChannelSeg() {
  $("vs_chan").innerHTML = CHANNEL_DEFS.map(([v, n]) => {
    const c = verCounts[v] || 0;
    const on = v === verChannel ? " on" : "";
    return `<button data-ch="${v}" class="${on.trim()}"${c ? "" : " disabled"}
      data-act="setChannel" data-args="${escJson([v])}">${n} <span style="opacity:.6;font-weight:400">${c}</span></button>`;
  }).join("");
  renderVersionOptions();
}
function setChannel(ch) {
  if (ch === verChannel) return;
  verChannel = ch;
  renderChannelSeg();
}
function renderVersionOptions() {
  verList = verAll.filter(r => verChannel === "all" || (verChannel === "prerelease") === !!r.prerelease);
  if (!verList.length) {
    $("vs_select").innerHTML = `<option>该分支暂无版本</option>`;
    $("vs_confirm").disabled = true;
    $("vs_notes_wrap").style.display = "none";
    return;
  }
  $("vs_select").innerHTML = verList.map((r, i) =>
    `<option value="${i}">${r.tag}${r.prerelease ? " · 预发布" : ""}${r.sha256 ? " ✔" : ""}` +
    `${r.mihomo_incompatible ? " · ⚠ 与 mihomo 不兼容" : ""}</option>`).join("");
  $("vs_confirm").disabled = false;
  pickVersion(); // 默认选中该分支最新版本并展示其 Release Notes
}
function pickVersion() {
  const r = verList[+$("vs_select").value];
  if (!r) return;
  $("vs_url").value = r.url || ""; $("vs_sha").value = r.sha256 || "";
  if (!r.url) $("vs_url").placeholder = `将按官方地址自动下载 ${r.tag}`;
  // 与 mihomo 不兼容的版本：选中的那一刻就把话说全。
  // 说明必须具体到「谁的 REALITY 拒谁」，否则用户只会记住「这个版本不好」，
  // 下次在别处又装回去。
  const compat = $("vs_compat");
  if (compat) {
    if (r.mihomo_incompatible) {
      compat.className = "mirror-msg warn";
      compat.style.display = "";
      compat.innerHTML = `<b>这个版本装上去以后，mihomo / Clash 客户端连不上 REALITY 节点。</b>` +
        `${escHtml(r.tag)} 起 xray 的 REALITY 默认只接受 xray 26.3.27 以上的客户端，` +
        `而 mihomo 把客户端版本写死在 1.8.2（MetaCubeX/mihomo#3039），握手会报 ` +
        `<code>REALITY authentication failed</code>，服务端日志只说 authentication failed——` +
        `节点参数其实是对的。不用 REALITY 的入站不受影响。要兼顾两条路：` +
        `停在 26.3.27 或 1.8.x；或者客户端换 xray 内核（v2RayN / Shadowrocket / NekoBox）。`;
    } else {
      compat.className = "mirror-msg";
      compat.style.display = "none";
      compat.innerHTML = "";
    }
  }
  // Release Notes：轻量 markdown 渲染（标题/加粗/行内代码/列表/链接）
  const wrap = $("vs_notes_wrap"), box = $("vs_notes");
  if (r.notes && r.notes.trim()) {
    box.innerHTML = mdLite(r.notes);
    $("vs_notes_tag").textContent = r.tag;
    wrap.style.display = "";
  } else {
    box.innerHTML = ""; wrap.style.display = "none";
  }
}
// mdLite 极简 markdown → HTML（仅用于 Release Notes 展示，全部先做 HTML 转义）
function mdLite(src) {
  const esc = s => s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  const inline = s => esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const lines = String(src).split(/\r?\n/);
  let html = "", inUl = false, inCode = false, codeBuf = [];
  const closeUl = () => { if (inUl) { html += "</ul>"; inUl = false; } };
  for (const ln of lines) {
    if (/^```/.test(ln.trim())) {
      if (inCode) { html += "<pre>" + esc(codeBuf.join("\n")) + "</pre>"; codeBuf = []; inCode = false; }
      else { closeUl(); inCode = true; }
      continue;
    }
    if (inCode) { codeBuf.push(ln); continue; }
    let m;
    if ((m = ln.match(/^(#{1,4})\s+(.*)/))) {
      closeUl();
      html += `<div style="font-weight:600;margin:8px 0 2px">${inline(m[2])}</div>`;
    } else if ((m = ln.match(/^\s*[-*]\s+(.*)/))) {
      if (!inUl) { html += "<ul style=\"margin:4px 0 4px 18px;padding:0\">"; inUl = true; }
      html += `<li>${inline(m[1])}</li>`;
    } else if (ln.trim() === "") {
      closeUl();
    } else {
      closeUl();
      html += `<div style="margin:3px 0">${inline(ln)}</div>`;
    }
  }
  if (inCode && codeBuf.length) html += "<pre>" + esc(codeBuf.join("\n")) + "</pre>";
  closeUl();
  return html;
}
async function confirmVersionUpdate() {
  const comp = $("vs_component").textContent;
  const ver = verList[+$("vs_select").value]?.tag || "";
  const url = $("vs_url").value;
  const mirror = $("vs_mirror").value;
  if (!ver && !url) { toast("请选择版本或填写 URL", "warn"); return; }
  const isPanel = comp === "panel";
  const action = verInstallMode ? "安装" : "更新";
  // 走了镜像就在确认框里说清楚：下载来源变了，出事时能一眼看出走的哪条路
  const via = mirror ? `\n下载走镜像 ${mirror}（二进制仍要过可执行验证与配置校验）。` : "";
  if (!(await ask(action + " " + comp,
    (verInstallMode
      ? `确认下载 ${comp} ${ver || "指定版本"} 并安装到面板专用目录（data/bin/${comp}/）？\n不触碰系统里其他服务使用的二进制。`
      : `确认把 ${comp} ${ver ? "更新/降级到 " + ver : "更新到指定 URL 版本"}？\n全程安全保护：验证 → 校验 → 备份 → 替换 → 健康检查，失败自动回滚。`) + via))) return;
  $("vs_confirm").disabled = true;
  toast(verInstallMode ? "下载与安装中，请稍候…" : "下载与更新中，请稍候（视网络可能需要 1-3 分钟）…", "info");
  try {
    if (isPanel) {
      // 走和「面板自更新」卡片同一个入口：等待层、接力凭证、轮询判活都在那儿。
      // v2.1.9 这里是 setTimeout(reload, 5000)，于是这条路上的用户既看不到
      // 等待界面，也必然被踢回登录页。
      closeModal("mVersions");
      await runPanelOp("update", { url, sha256:$("vs_sha").value, mirror });
    } else {
      const j = await req("/api/cores/" + comp + "/update", { method:"POST", body:{ version: url ? "" : ver, url, sha256:$("vs_sha").value, mirror } });
      closeModal("mVersions");
      toast(j.installed
        ? `${comp} ${j.version} 已安装到面板专用目录（${j.target}），在「设置」中即可看到路径`
        : `${comp} 已更新：${j.version}${j.restarted ? "，进程已重启且健康检查通过" : ""}`, "ok");
      loadComponents(); loadStatus();
    }
  } catch(e){ toast(e.message, "err"); $("vs_confirm").disabled = false; }
}

async function panelRollbackDlg() {
  try {
    const j = await req("/api/panel/backups");
    const all = [...(j.backups||[])];
    const opts = all.map(b=>`<option>${b}</option>`).join("")
      + (j.bak_exists ? `<option value="__bak__">${"(最近一次自更新备份) *.bak"}</option>` : "");
    if (!opts) { toast("暂无历史备份（更新过才会有）", "warn"); return; }
    $("rb_select").innerHTML = opts;
    openModal("mRollback");
  } catch(e){ toast(e.message, "err"); }
}
async function doPanelRollback() {
  let b = $("rb_select").value;
  if (!(await ask("回滚面板", `确认回滚到 ${b} 并重启？数据与配置不受影响。`))) return;
  try {
    if (b === "__bak__") {
      // exe.bak 模式：直接用 self-update 的 URL 不适用 —— 后端 panel/rollback 仅支持版本化备份，
      // exe.bak 通过重启脚本恢复；这里提示用户
      toast("最近备份请通过恢复 exe.bak 的方式手动还原，或选择版本化备份", "warn");
      return;
    }
    // 回滚同样是 exec 换进程，之前也是 setTimeout 猜 5 秒 + 必然掉登录
    closeModal("mRollback");
    await runPanelOp("rollback", { backup:b });
  } catch(e){ toast(e.message, "err"); }
}

async function coreRollbackDlg(comp) {
  const c = (compData?.cores||[]).find(x=>x.component===comp);
  const bs = c?.backups || [];
  if (!bs.length) { toast("暂无备份", "warn"); return; }
  const pick = prompt(`回滚 ${comp}，可用备份（复制一份粘贴）：\n\n${bs.join("\n")}\n\n输入要恢复的备份名：`);
  if (!pick) return;
  if (!(await ask("回滚内核", `确认把 ${comp} 回滚到 ${pick}？将自动重启并通过健康检查。`))) return;
  try {
    const j = await req("/api/cores/" + comp + "/rollback", { method:"POST", body:{ backup:pick } });
    toast(`${comp} 已回滚到 ${j.restored}，健康检查通过`, "ok");
    loadComponents(); loadStatus();
  } catch(e){ toast(e.message, "err"); }
}

async function saveUpdateSettings() {
  try {
    await req("/api/settings", { method:"PUT", body:{ gh_mirror:$("s_gh_mirror").value, panel_update_index:$("s_panel_index").value,
      gh_token:$("s_gh_token").value.trim() } });
    markDirty("set_card_update", false);
    $("updsetmsg").textContent = "已保存"; setTimeout(()=>$("updsetmsg").textContent="", 2500);
  } catch(e){ toast(e.message, "err"); }
}
// 生成 /metrics 访问令牌（24 字节 → 48 位十六进制）
function genMetricsToken(){
  const a = new Uint8Array(24); crypto.getRandomValues(a);
  $("s_metrics_token").value = [...a].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function saveSettings() {
  const body = { bin_singbox:$("s_binsingbox").value, bin_xray:$("s_binxray").value,
    bin_mihomo:$("s_binmihomo").value, public_host:$("s_host").value, server_ip:$("s_serverip").value.trim(),
    stats_enabled:$("s_stats").checked?"1":"0", stats_secret:$("s_stats_secret").value,
    metrics_token:$("s_metrics_token").value.trim(),
    quota_warn_pct:String(+$("s_warn_pct").value || 80),
    fw_auto:$("s_fwauto").checked?"1":"0",
    block_bittorrent:$("s_btblock").checked?"1":"0",
    trusted_proxies:$("s_trusted_proxies").value.trim(),
    acme_enabled:$("s_acme").checked?"1":"0", acme_domain:$("s_acme_domain").value, acme_email:$("s_acme_email").value,
    // 凭据框里若还是打码占位符，后端会当成「没改过」跳过（见 putSettings）
    acme_dns_provider:$("s_acme_dns_provider").value, acme_dns_env:$("s_acme_dns_env").value };
  try {
    await req("/api/settings", { method:"PUT", body });
    markDirty("set_card_basic", false);
    // 这个 body 里也带着 acme_* 四个键：用户若是先改了证书卡、再点这里的「保存设置」，
    // 证书卡上的脏点必须一起消掉，否则会一直挂着「未保存」。
    markDirty("set_card_cert", false);
    toast("设置已保存（统计开关需应用后生效）");
  }
  catch (e) { toast(e.message, "err"); }
}

/* ---- 证书卡自己的保存 ----
   证书卡在「运维」分组，而「保存设置」在「偏好」分组里；没有自己的按钮时，
   「切到 DNS-01 → 填凭据」之后没有任何入口可按，改动也从不点亮脏点——
   用户会以为已经存上了，下次续期才发现还在用 HTTP-01。
   凭据框里若是打码占位符就原样提交，后端会当成「没改过」（见 putSettings）。 */
async function saveCertSettings() {
  const body = {
    acme_enabled:$("s_acme").checked?"1":"0",
    acme_domain:$("s_acme_domain").value,
    acme_email:$("s_acme_email").value,
    acme_dns_provider:$("s_acme_dns_provider").value,
    acme_dns_env:$("s_acme_dns_env").value };
  try {
    await req("/api/settings", { method:"PUT", body });
    markDirty("set_card_cert", false);
    // 回读打码值：真凭据已经进库，输入框里不该继续留着明文
    const ta = $("s_acme_dns_env");
    if (ta.value && ta.value !== "********") ta.value = "********";
    // acme_enabled 为 1 时后端保存完就会触发一次检查（putSettings 末尾），这里照实说
    toast($("s_acme").checked ? "证书设置已保存，已触发一次签发检查" : "证书设置已保存");
  } catch (e) { toast(e.message, "err"); }
}

/* ---- 保存入口只留在卡片内 ----
   设置页与更新/证书页的保存按钮都跟着卡片走；不再做底部常驻条。
   旧的常驻条配置把同一动作复制成第二个入口，既重复又会在手机
   窄屏只剩一个按钮、横跨全宽，还因为 onclick 与 data-act 双绑重复提交。 */

/* ---- 设置页分组 ----
   整页十张卡片一屏放不下：常用（基础设置 / 通知）、安全（人、密码、登录）、
   运维（证书与更新）。切换只动 [data-sect] 卡片的 hidden，不动数据。 */

/* 窄屏导航条（.side 变成横向一行）是 fixed 的，内容底部要按它的实际高度留白，
   高度随字号和安全区变化，所以量进 --nav-h。桌面上 .side 是整列侧栏，
   量出来的值只被窄屏媒体查询用，不影响桌面布局。 */
function syncNavH() {
  const s = document.querySelector(".side");
  if (!s || !s.offsetHeight) return;
  document.documentElement.style.setProperty("--nav-h", s.offsetHeight + "px");
}
syncNavH();
window.addEventListener("resize", syncNavH);
if (window.ResizeObserver) {
  const s = document.querySelector(".side");
  if (s) new ResizeObserver(syncNavH).observe(s);
}

/* 设置页只剩两段：运维（ACME / 面板自更新 / 组件更新）已经拆成独立页，
   它原来在这里当第三个标签，等于把高频动作藏在两次点击之后。 */
/* 四段按「改动影响谁」分（稿 790）：谁能进来（账号与安全）／我看到什么（偏好）／
   什么时候找我（通知）／出问题怎么查（排障）。不按功能罗列——「安全」和「管理员」
   拆成两段时，人要在两段之间来回对照同一件事，等于多一层操作却没多一个答案。 */
const SET_SECTS = {
  security: "账号、二次验证、登录设备与管理员",
  prefs:    "连接地址与访问控制",
  notify:   "变更通知与推送通道",
  debug:    "诊断摘要与规则体检",
};
const SECT_LABEL = { security: "账号与安全", prefs: "偏好", notify: "通知", debug: "排障" };
const SET_SECT_ORDER = ["security", "prefs", "notify", "debug"];
let setSectCur = "security";   // 当前分段，角色变化后要按新权限重算一遍

/* 当前角色下，每组还剩几张能显示的卡片。
   先把卡片全显出来再量 offsetParent：.need-admin / .need-owner 是用
   display:none!important 藏父级的，卡片自身的 hidden 仍是 false，
   只有 offsetParent 能反映「真的看不到」。 */
function setSectUsable(cards) {
  const was = cards.map(el => el.hidden);
  cards.forEach(el => { el.hidden = false; });
  const usable = new Set();
  cards.forEach(el => { if (el.offsetParent !== null) usable.add(el.dataset.sect); });
  cards.forEach((el, i) => { el.hidden = was[i]; });
  return usable;
}

// persist 只在「用户自己点的」时候为真；按存储恢复、角色变化后的重算都不写，
// 否则只读账号被顶到「安全」会把 owner 存的「运维」冲掉。
function setSect(name, persist = true) {
  // 首屏 CSS 用 !important 藏了非目标组的卡片。量 offsetParent 之前必须撤掉，
  // 否则 setSectUsable() 会把「被首屏规则藏住」误当成「当前角色没权限」，
  // 于是 usable 只剩一组，分组条被收起来、权限判定也跟着错。
  document.documentElement.removeAttribute("data-boot-sect");
  const cards = [...document.querySelectorAll("#v-settings .card[data-sect]")];
  const usable = setSectUsable(cards);
  // 上次存的那组在这个角色下可能是空的（只读账号没有「常用」「运维」），
  // 退回第一个有内容的组，否则进设置页会是白板。
  let pick = SET_SECTS[name] ? name : "security";
  if (!usable.has(pick)) pick = SET_SECT_ORDER.find(s => usable.has(s)) || pick;
  setSectCur = pick;
  cards.forEach(el => { el.hidden = el.dataset.sect !== pick; });

  document.querySelectorAll("#set_sect_seg button").forEach(b => {
    const ok = usable.has(b.dataset.sect);
    const on = b.dataset.sect === pick;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
    b.disabled = !ok;
    b.title = ok ? "" : "当前角色没有可修改的项";
  });
  // 只剩一段时段导航没意义（只读账号只看得到「账号与安全」），整条收起来
  const tabs = document.querySelector("#set_sect_seg");
  if (tabs) tabs.hidden = usable.size <= 1;

  const hint = $("set_sect_hint");
  if (hint) hint.textContent = SET_SECTS[pick];
  // 只在「要的那组真的要到了」时才记住。因权限被顶到别的组时（只读账号
  // 被顶到「安全」）不写，否则会把用户自己的选择盖掉。
  if (persist && pick === name) {
    try { localStorage.setItem("triune_settings_sect", pick); } catch (e) { /* 隐私模式 */ }
  }
}
/* 按记住的分组显示，不写回存储 */
function setSectSaved() {
  let want = "security";
  try { want = localStorage.getItem("triune_settings_sect") || "security"; } catch (e) { /* 隐私模式 */ }
  setSect(want, false);
}
const setSectSeg = $("set_sect_seg");
if (setSectSeg) setSectSeg.addEventListener("click", e => {
  const b = e.target.closest("button[data-sect]");
  if (!b) return;
  const from = setSectCur;
  setSect(b.dataset.sect, true);
  // 切走时提示一句：卡片一藏，保存按钮也跟着看不见了，
  // 容易让人以为「已经存过了」。改动其实还在，切回来就能接着改。
  if (from !== b.dataset.sect && SET_DIRTY.size) {
    const left = [...SET_DIRTY].some(id => { const el = $(id); return el && el.dataset.sect === from; });
    if (left) toast(`「${SECT_LABEL[from]}」还有未保存的改动`, "warn");
  }
});

/* ---- 未保存改动标记 ----
   四张卡各有自己的保存按钮，切组会把卡片藏起来。给改过的组在标签上点个圆点，
   切回来一眼能看到「这组还有东西没存」。
   只认这四张卡：2FA 与管理员账号是即时生效的按钮，没有「未保存」这个状态。 */
const SET_SAVE_CARDS = ["set_card_basic", "set_card_notify", "set_card_cert", "set_card_update"];
const SET_DIRTY = new Set();
function markDirty(id, on) {
  if (on) SET_DIRTY.add(id); else SET_DIRTY.delete(id);
  /* 保存条是临时件：只有这张卡真的有草稿时才让它出现（稿 792）。
     干净态里页面不该挂着一条「保存」——那会让人以为随时有待存的改动。 */
  document.querySelectorAll("[data-savebar]").forEach(bar => {
    bar.hidden = !SET_DIRTY.has(bar.dataset.savebar);
  });
  const sects = new Set(), vsecs = new Set();
  for (const cid of SET_DIRTY) {
    const el = $(cid);
    if (!el) continue;
    if (el.dataset.sect) sects.add(el.dataset.sect);
    if (el.dataset.vsect) vsecs.add(el.dataset.vsect);
  }
  document.querySelectorAll("#set_sect_seg button").forEach(b => {
    b.classList.toggle("dirty", sects.has(b.dataset.sect));
  });
  // 更新 / 证书页是页签分段（v2.8.0 起类是 .ap-tabs，选择器只认 data-vsec-go，
  // 不再绑 .vsec-seg 这个旧类名——绑类名时改一次样式，脏点就静默失效）。
  // 脏点必须跟着这两段走，否则用户改完更新设置切到证书再回来，
  // 看不到「还有东西没存」。
  document.querySelectorAll('#v-ops [data-vsec-go]').forEach(b => {
    b.classList.toggle("dirty", vsecs.has(b.dataset.vsecGo));
  });
}
// input 管文本框，change 管下拉与勾选框；两者都触发也没关系，markDirty 是幂等的。
// 四张保存卡分在两页（设置 / 更新与证书），监听必须都挂；只挂 #v-settings
// 时 ops 页改了凭据不打脏点，切页也看不到未保存提示。
["input", "change"].forEach(ev => {
  ["#v-settings", "#v-ops"].forEach(sel => {
    const host = document.querySelector(sel);
    if (!host) return;
    host.addEventListener(ev, e => {
      const card = e.target.closest(".card");
      if (card && SET_SAVE_CARDS.includes(card.id)) markDirty(card.id, true);
    });
  });
});

/* 账号条上的「修改密码」不重复一套表单，只把视线带到改密卡那一行：
   同一个动作两个入口各有一套输入框，最后两个都会成为「过期的那一个」。 */
function focusPwd() {
  const card = $("set_card_pwd");
  if (!card) return;
  card.scrollIntoView({ block: "center", behavior: "smooth" });
  const el = $("me_old");
  if (el) setTimeout(() => el.focus({ preventScroll: true }), 220);
}

/* ---- 我的账号：改自己的密码（需原密码，首次设密码时留空） ---- */
async function changeMyPassword() {
  const oldP = $("me_old").value, newP = $("me_new").value;
  if (newP.length < 8) { toast("新密码至少 8 位", "err"); return; }
  if (!(await ask("修改密码", "确认修改当前账号的密码？改完需要用新密码重新登录。"))) return;
  try {
    const r = await req("/api/me/password", { method:"PUT", body:{ old: oldP, new: newP } });
    $("me_old").value = ""; $("me_new").value = "";
    if (r && r.relogin) { toast("密码已更新，请用新密码重新登录"); logout(); return; }
  } catch (e) { toast("修改失败：" + e.message, "err"); }
}

/* ---- 管理员账号（仅超级管理员） ---- */
let ME_P = null;
function loadMe() {
  // 幂等：工作台、loadAll 都要「先知道角色」，各自 await 同一个 promise。
  // 既不重复打 /api/me，也不会在 ROLE 还是空字符串时按管理员去拉接口（403 的来源）。
  if (!ME_P) ME_P = loadMeOnce();
  return ME_P;
}
async function loadMeOnce() {
  try {
    const j = await req("/api/me");
    ME = j; ROLE = j.role || "";
    localStorage.setItem("triune_role", ROLE);
    localStorage.setItem("triune_user", j.user || "");
    applyRole();
    $("me_user").value = j.user || "";
    $("me_last").value = j.last_ip ? `${j.last_ip}${j.last_login ? " · " + j.last_login : ""}` : "—";
    /* 账号条：跨段常驻的五个只读字段（稿 735–739）。这里只填「事实」，
       要不要显示两步验证的徽章由 2FA 加载结果决定，先按角色给个保守值。 */
    const abU = $("ab_user"); if (abU) abU.textContent = j.user || "—";
    const abAv = $("ab_av"); if (abAv) abAv.textContent = (j.user || "—").slice(0, 2).toUpperCase();
    const abLast = $("ab_last");
    if (abLast) abLast.textContent = j.last_login ? String(j.last_login).slice(0, 11) : "—";
    // 概览页展示最近一次登录（按人记录，便于发现异常访问）
    if (j.last_ip) {
      const el = $("last_login_line");
      el.textContent = `上次登录：${j.last_ip}${j.last_login ? " · " + j.last_login : ""}`;
      el.classList.remove("hide");
    }
    const badge = $("me_role_badge");
    // 角色是身份，不是健康度：三种角色一律中性面，靠文字区分。
    // 给超管上 b-warn 等于每天给用户一个假警报；给管理员上 b-ok 又把身份说成了状态。
    if (badge) { badge.textContent = ROLE_LABEL[ROLE] || ROLE; badge.className = "badge b-idle"; }
  } catch (e) { /* 401 已由 req 处理 */ }
}

function applyRole() {
  document.body.dataset.role = ROLE || "admin";
  const u = $("whoami_user"), r = $("whoami_role"), av = $("whoami_av");
  if (u) u.textContent = ME.user || "—";
  if (av) av.textContent = (ME.user || "—").slice(0, 2);
  if (r) { r.textContent = ROLE_LABEL[ROLE] || ROLE || ""; r.className = "whoami-role " + (ROLE || ""); }
  // 只读账号没有应用权限：常驻按钮与概览的两个入口都带 .need-admin，
  // 由 body[data-role="viewer"] 的规则统一藏掉（见 index.html），不在这里逐个判。
  renderNav();
  if (typeof composeSkin === "function") composeSkin();
  // 角色变了，可用的分组也跟着变（只读账号没有「常用」「运维」），
  // 停在设置页时得按新权限重挑一次，否则会停在刚被禁用的那组。
  if (CURRENT === "settings") setSectSaved();
}

async function loadAdmins() {
  if (!isOwner()) return;
  try {
    const list = await req("/api/admins");
    const tb = $("admbody");
    if (!list.length) { tb.innerHTML = '<tr><td colspan="6" class="muted">暂无账号</td></tr>'; return; }
    tb.innerHTML = list.map(a => {
      const roleTxt = ROLE_LABEL[a.role] || a.role;
      const self = a.username === ME.user;
      const ops = [];
      // 操作列只有一个「—」时，卡片形态下整格收掉（见 .adm-tbl td.ops-empty）。
      let opsEmpty = false;
      if (a.role !== "owner") {
        ops.push(`<button class="btn sm" data-act="toggleAdmin" data-args="${escJson([a.id,!a.enabled])}">${a.enabled ? "停用" : "启用"}</button>`);
        ops.push(`<button class="btn sm" data-act="resetAdminPassword" data-args="${escJson([a.id,a.username])}">重置密码</button>`);
        ops.push(`<button class="btn sm danger need-admin" data-act="deleteAdmin" data-args="${escJson([a.id,a.username])}">删除</button>`);
      } else {
        ops.push('<span class="muted" style="font-size:12px" title="所有者账号不可停用、不可删除">—</span>');
        opsEmpty = true;
      }
      /* 6 列（稿 750）：账号 / 角色 / 状态 / 两步验证 / 上次登录 / 操作。
         状态与「两步验证」都走中性徽章，只有「未开启」上琥珀——8 行里让人抬眼的
         只该是那一处。 */
      return `<tr>
        <td class="num"><b>${escHtml(a.username)}</b>${self ? ' <span class="muted" style="font-size:11px">（我）</span>' : ""}</td>
        <td>${roleTxt}</td>
        <td>${a.enabled ? '<span class="badge b-idle">正常</span>' : '<span class="badge b-idle">已禁用</span>'}</td>
        <td>${a.has_totp ? '<span class="badge b-idle">已开启</span>' : '<span class="badge b-warn"><i></i>未开启</span>'}</td>
        <td class="muted ta-r" style="font-size:12px">${a.last_login ? escHtml(a.last_login) : "—"}</td>
        <td class="ta-r${opsEmpty ? " ops-empty" : ""}">${ops.join(" ")}</td></tr>`;
    }).join("");
    // 表格是刚写进去的：卡片形态要靠 labelize 把 thead 文字抄成 data-th。
    labelize();
  } catch (e) { toast(e.message, "err"); }
}

async function createAdmin() {
  const username = $("adm_user").value.trim();
  const role = $("adm_role").value;
  const password = $("adm_pass").value;
  if (!username) { toast("请填写用户名", "err"); return; }
  try {
    const j = await req("/api/admins", { method:"POST", body:{ username, role, password } });
    $("adm_user").value = ""; $("adm_pass").value = "";
    if (j.password) {
      // 生成的密码只出现这一次，必须让用户有机会抄下来
      openModal("mAdminPass");
      $("ap_user").textContent = username;
      $("ap_pass").textContent = j.password;
    } else {
      toast("已新建管理员 " + username);
    }
    loadAdmins();
  } catch (e) { toast(e.message, "err"); }
}

async function toggleAdmin(id, enabled) {
  try {
    await req("/api/admins/" + id, { method:"PUT", body:{ enabled } });
    toast(enabled ? "已启用" : "已停用（该账号在线会话立即失效）");
    loadAdmins();
  } catch (e) { toast(e.message, "err"); }
}

async function resetAdminPassword(id, name) {
  const p = prompt(`为 ${name} 设置新密码（至少 8 位，留空自动生成）：`);
  if (p === null) return;
  const body = p ? { password: p } : { password: "" };
  try {
    if (!p) {
      // 留空 = 服务端不接受空密码，这里自己生成一个再提交，避免「重置成空」
      const gen = Array.from(crypto.getRandomValues(new Uint8Array(16))).map(b => "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"[b % 56]).join("");
      body.password = gen;
      await req("/api/admins/" + id, { method:"PUT", body });
      openModal("mAdminPass"); $("ap_user").textContent = name; $("ap_pass").textContent = gen;
    } else {
      if (p.length < 8) { toast("密码至少 8 位", "err"); return; }
      await req("/api/admins/" + id, { method:"PUT", body });
      toast("密码已重置（该账号旧会话立即失效）");
    }
    loadAdmins();
  } catch (e) { toast(e.message, "err"); }
}

async function deleteAdmin(id, name) {
  if (!(await ask("删除管理员", `确认删除 ${name}？该账号的在线会话会立即失效，操作会记入审计。`))) return;
  try {
    await req("/api/admins/" + id, { method:"DELETE" });
    toast("已删除 " + name);
    loadAdmins();
  } catch (e) { toast(e.message, "err"); }
}

/* ---- 登录设备：会话列表与精准吊销 ----
   服务端只回 sid（token 的哈希前缀），前端拿不到也不需要真凭据；
   账号名/IP 这些不放进内联 onclick 的字符串里（escHtml 不转义引号，
   设备名里带个单引号就能把属性撑破），统一用 SESS 缓存按 id 回查。 */
let SESS = [];
async function loadSessions() {
  const tb = $("sessbody");
  if (!tb) return;
  try {
    const list = await req("/api/sessions");
    SESS = Array.isArray(list) ? list : [];
    /* 会话数只留一处：设备卡头写着「N 个在线会话」，下面是明细。
       账号条再放一个「活跃会话 N 个」是同一件事的第二遍。 */
    $("sess_count").textContent = SESS.length ? SESS.length + " 个在线会话" : "";
    if (!SESS.length) {
      tb.innerHTML = '<tr><td colspan="6" class="muted">暂无在线会话</td></tr>';
      return;
    }
    tb.innerHTML = SESS.map(s => {
      const roleTxt = ROLE_LABEL[s.role] || s.role || "—";
      let ops;
      if (s.current) ops = '<span class="badge b-ok">本机</span>';
      else if (s.revocable) ops = `<button class="btn sm danger" data-act="revokeSession" data-args="${escJson([s.id])}">踢下线</button>`;
      else ops = '<span class="muted" style="font-size:12px" title="只能吊销自己或权限更低的会话">不可吊销</span>';
      // UA 全文放 title：设备名是压缩过的，排查异常登录时原文有用
      return `<tr>
        <td title="${escHtml(s.ua || "")}"><b>${escHtml(s.device)}</b>${s.current ? ' <span class="muted" style="font-size:11px">（当前）</span>' : ""}</td>
        <td>${escHtml(s.user)}<span class="muted" style="font-size:11px"> · ${roleTxt}</span></td>
        <td class="mono" style="font-size:12px">${escHtml(s.ip || "—")}</td>
        <td class="muted" style="font-size:12px">${escHtml(s.created || "—")}</td>
        <td class="muted" style="font-size:12px">${escHtml(s.last_seen || "—")}</td>
        <td class="ta-r">${ops}</td></tr>`;
    }).join("");
    const mine = SESS.filter(s => s.user === (ME.user || "") && !s.current).length;
    $("sess_msg").textContent = mine
      ? `你还有 ${mine} 台设备在线，可一键退出。`
      : "被踢的设备下一次请求就会掉回登录页。";
  } catch (e) {
    tb.innerHTML = `<tr><td colspan="6" class="muted">${escHtml(e.message)}</td></tr>`;
  }
}

async function revokeSession(sid) {
  const s = SESS.find(x => x.id === sid);
  const label = s ? `${s.user} · ${s.device} · ${s.ip}` : "该会话";
  if (!(await ask("吊销会话", `确认把「${label}」踢下线？该设备下一次请求会掉回登录页，需要重新输入密码。`))) return;
  try {
    await req("/api/sessions/" + encodeURIComponent(sid), { method: "DELETE" });
    toast("已吊销该会话");
    loadSessions();
  } catch (e) { toast("吊销失败：" + e.message, "err"); }
}

async function revokeOtherDevices() {
  const mine = SESS.filter(s => s.user === (ME.user || "") && !s.current).length;
  if (!mine) { toast("没有其他在线设备", "info"); return; }
  if (!(await ask("退出其他设备", `确认吊销你账号在另外 ${mine} 台设备上的会话？本机保持登录。`))) return;
  try {
    const j = await req("/api/sessions", { method: "DELETE" });
    toast(`已退出 ${(j && j.revoked) || 0} 台设备`);
    loadSessions();
  } catch (e) { toast("操作失败：" + e.message, "err"); }
}

/* ---- 登录历史：审计里的 login 记录按人聚合 ---- */
let LH = [];
async function loadLoginHistory() {
  const tb = $("lhbody");
  if (!tb) return;
  try {
    const days = $("lh_days") ? $("lh_days").value : 7;
    const j = await req("/api/login-history?days=" + days);
    LH = j.items || [];
    $("lh_msg").textContent = j.truncated
      ? `只扫描了最近 ${j.scanned} 条登录记录，更早的没统计进来（缩小时间范围会更准）。`
      : (j.scanned ? `该时间段内共 ${j.scanned} 条登录记录。` : "该时间段内没有登录记录。");
    if (!LH.length) {
      tb.innerHTML = '<tr><td colspan="6" class="muted">暂无登录记录</td></tr>';
      return;
    }
    tb.innerHTML = LH.map((h, i) => {
      // 成功/失败是一对数字：0 次成功不算「好」，用中性面；两枚之间给分隔符，
      // 否则「0 5」两个色块紧挨着，只能靠底色猜哪个是成功。
      const okB = h.ok ? `<span class="badge b-ok">${h.ok}</span>` : '<span class="badge b-idle">0</span>';
      const failB = h.fail ? `<span class="badge b-warn">${h.fail}</span>` : '<span class="muted">0</span>';
      const ips = (h.ips || []).length
        ? h.ips.map(ip => `<span class="mono" style="font-size:12px">${escHtml(ip)}</span>`).join(", ")
        : '<span class="muted">—</span>';
      // 账号名可能是任意「被尝试的用户名」（有人在猜 admin"），不能拼进内联 JS 字符串，
      // 所以传下标，函数里再回查
      return `<tr>
        <td><b>${escHtml(h.user)}</b>${h.user === (ME.user || "") ? ' <span class="muted" style="font-size:11px">（我）</span>' : ""}</td>
        <td>${okB}<span class="muted" style="margin:0 5px">/</span>${failB}</td>
        <td>${ips}</td>
        <td class="muted" style="font-size:12px">${escHtml(h.last_ok || "—")}</td>
        <td class="muted" style="font-size:12px">${escHtml(h.last_fail || "—")}</td>
        <td class="ta-r"><button class="btn sm" data-act="showLoginTimeline" data-args="${escJson([i])}">时间线</button></td></tr>`;
    }).join("");
  } catch (e) {
    tb.innerHTML = `<tr><td colspan="6" class="muted">${escHtml(e.message)}</td></tr>`;
  }
}
function showLoginTimeline(idx) {
  const h = LH[idx];
  if (!h) return;
  const lines = (h.events || []).map(e =>
    `${e.time}  ${e.result === "ok" ? "✓ 成功" : "✕ 失败"}  ${e.ip || "-"}  ${e.detail || ""}`);
  viewContent(`登录时间线 · ${h.user}`, lines.length ? lines.join("\n") : "暂无记录");
}

/* ================= 审计日志 ================= */
const AU_LABEL = {
  "login":"登录","logout":"登出",
  "settings.password":"修改密码","settings.update":"修改设置",
  "inbound.create":"新增入站","inbound.update":"修改入站","inbound.delete":"删除入站",
  "client.create":"新增用户","client.update":"修改用户","client.delete":"删除用户",
  "client.reset-token":"重置订阅令牌",
  "apply":"应用配置","apply.dry-run":"预检","rollback":"回滚配置","switch-core":"切换内核",
  "import":"导入配置","external":"外部节点","auth2fa":"二次验证",
  "cert.issue":"证书签发","update":"版本更新","restore":"数据恢复","audit.clear":"清空审计",
  "admin":"管理员账号","rbac.deny":"越权拦截",
  "session":"登录设备","session.revoke":"吊销会话"
};
// 未登记的动作名退化为前缀标签（如 foo.bar → foo 的标签），不至于显示成一串英文
function auLabel(a) {
  if (AU_LABEL[a]) return AU_LABEL[a];
  const p = String(a || "").split(".")[0];
  return AU_LABEL[p] || a || "—";
}
let auOffset = 0;
async function loadAudit(more) {
  const body = $("autbody");
  if (!more) { auOffset = 0; body.innerHTML = `<tr><td colspan="7" class="muted">加载中…</td></tr>`; }
  try {
    const q = new URLSearchParams({ limit: 100, offset: auOffset });
    if ($("au_prefix").value) q.set("prefix", $("au_prefix").value);
    if ($("au_result").value) q.set("result", $("au_result").value);
    const j = await req("/api/audit?" + q.toString());
    const rows = j.map(e => {
      const badge = e.result === "ok"
        ? `<span class="badge b-ok">成功</span>`
        : `<span class="badge b-err">失败</span>`;
      return `<tr>
        <td class="muted" style="white-space:nowrap">${escHtml(e.time)}</td>
        <td>${e.actor ? escHtml(e.actor) : '<span class="muted">—</span>'}</td>
        <td>${escHtml(auLabel(e.action))}<div class="muted" style="font-size:11px">${escHtml(e.action)}</div></td>
        <td>${e.target ? escHtml(e.target) : '<span class="muted">—</span>'}</td>
        <td class="muted">${e.ip ? escHtml(e.ip) : "—"}</td>
        <td>${badge}</td>
        <td class="muted">${escHtml(e.detail)}</td></tr>`;
    }).join("");
    if (!more) body.innerHTML = rows || `<tr><td colspan="7" class="muted">暂无记录</td></tr>`;
    else body.insertAdjacentHTML("beforeend", rows);
    auOffset += j.length;
    const an = $("au_n"); if (an) an.textContent = auOffset ? String(auOffset) : "—";
    const af = $("au_foot"); if (af) af.textContent = auOffset
      ? `已载入 ${auOffset} 条 · 超过 90 天自动清理` : "超过 90 天自动清理";
    $("au_more").classList.toggle("hide", j.length < 100);
    $("au_msg").textContent = auOffset ? `已显示 ${auOffset} 条` : "";
  } catch(e) {
    body.innerHTML = `<tr><td colspan="7" style="color:var(--err)">加载失败：${escHtml(e.message)}</td></tr>`;
  }
}
async function clearAudit() {
  if (!confirm("确定清空全部审计记录？\n\n清空动作本身会留下一条记录，说明是谁在什么时候清的。")) return;
  try {
    await req("/api/audit", { method: "DELETE" });
    toast("审计记录已清空");
    loadAudit();
  } catch(e) { toast(e.message, "err"); }
}

/* ================= PWA：注册 service worker =================
   service worker 只在安全上下文里可用（HTTPS，或 localhost/127.0.0.1）。
   面板经常直接挂在 http://<公网 IP> 上，那种情况下 register() 必然抛
   SecurityError——先判断再注册，别在控制台留一堆红字。

   SW 本身不做离线缓存（面板每屏都是要登录的实时数据），它只负责让浏览器
   认可「可安装」，以及断网时给一页说明。详见 internal/webui/pwa/sw.js。 */
(function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  const secure = location.protocol === "https:" ||
    /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (!secure) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  });
})();

/* ================= 启动 ================= */
/* 上一次更新没走完（页面被刷新 / 标签页被回收 / 浏览器崩了）：由等待层接管。
 *
 * 这一句**必须在分支之前**判定一次。写成「演示模式里一份、登录态里一份」的话，
 * e2e 走的是演示那份，线上跑的是另一份——两边各写一遍，等于线上那条没人盯。
 * 这条教训是真实踩到的：恢复逻辑写完，把登录分支里的调用删掉，e2e 依然全绿。 */
const UPD_HANDOFF = resumeUpdWait();

if (DEMO) {
  // 演示模式：直接进入主界面，无需登录（演示的是超级管理员视角）
  ROLE = "owner"; ME = { user: "admin", role: "owner" };
  $("forgot_hint").classList.add("hide");
  applyRole();
  showApp();
} else if (TOKEN) {
  /* 首屏已经由 boot.js 画成主界面，这里**不再等** /api/status 的往返才决定显隐：
     立刻套上本地角色（只读账号不该闪一下管理员按钮）并开始拉数据。 */
  applyRole();
  showApp();
  /* 上一次更新还没走完（用户手快 F5 / 浏览器把标签页丢了 / 更新入口漏了接
     等待层）：由等待层接管，并且**不跑**下面那次复核——那一刻 401 是预期的，
     跑它只会把刚要换回来的会话自己扔掉。 */
  if (!UPD_HANDOFF) {
    /* 会话可能在别的设备上被吊销、或面板重启后 token 失效：后台复核一次，
       只有明确的 401 才回登录页。网络暂时不通（面板正在重启、断网重连）不踢人，
       否则一次抖动就变成「刷新一下要重新登录」。 */
    fetch("/api/status", { headers:{ Authorization:"Bearer "+TOKEN } })
      .then(r => { if (r.status === 401) { dropSession(); showLogin(); } })
      .catch(() => {});
  }
} else if (!UPD_HANDOFF) showLogin();

/* 问号提示（.qh + data-qh）：解释性文字收进按钮，悬停 / 键盘聚焦 / 点击时展开。
   气泡是 body 下的一层 fixed 元素：卡片与表格都是 overflow 容器，挂在按钮内部的
   绝对定位气泡会被裁掉，而且滚动时位置就错了。这里只做三件事——把按钮矩形换成
   气泡矩形、贴边夹取、下方放不下就翻到上方；滚动与 Esc 一律收起。 */
(() => {
  const pop = document.createElement("div");
  pop.id = "qh-pop";
  pop.setAttribute("role", "tooltip");
  document.body.appendChild(pop);
  let cur = null;

  const hide = () => { cur = null; pop.classList.remove("on"); };

  const show = el => {
    const text = el.getAttribute("data-qh");
    if (!text) return;
    cur = el;
    pop.textContent = text;
    pop.classList.add("on");
    const r = el.getBoundingClientRect();
    const b = pop.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left + r.width / 2 - b.width / 2, innerWidth - b.width - 8));
    let top = r.bottom + 8;
    if (top + b.height > innerHeight - 8) top = r.top - b.height - 8;
    pop.style.left = left + "px";
    pop.style.top = Math.max(8, top) + "px";
  };

  document.addEventListener("pointerover", e => {
    const el = e.target.closest && e.target.closest(".qh");
    if (el && el !== cur) show(el);
  });
  document.addEventListener("pointerout", e => {
    const el = e.target.closest && e.target.closest(".qh");
    if (el && !el.contains(e.relatedTarget)) hide();
  });
  document.addEventListener("focusin", e => {
    const el = e.target.closest && e.target.closest(".qh");
    if (el) show(el);
  });
  document.addEventListener("focusout", e => {
    if (e.target.closest && e.target.closest(".qh")) hide();
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && cur) hide();
  });
  addEventListener("scroll", hide, true);
})();

/* 行内「更多」菜单：body 下唯一一层 fixed 面板。
 *
 * 为什么不能留在 details 里：列表卡的 td 一律是裁切容器（省略号靠
 * `.card.list-card tbody td{overflow:hidden}`），td 里的绝对定位面板会被裁成
 * 操作格那么大——v3.2.8 就是如此：五个动作只有落在格内的「删除」还画得出来，
 * 其余四个既不绘制也点不中，点下去命中的是下面的表格，菜单等于半个空壳。
 * 换定位、调 z-index、给某个 td 开 overflow 都只是把裁切换个地方；面板必须离开
 * 文档流里的那条裁切链。这里按触发按钮的矩形算位置：右边缘对齐、向下展开、
 * 下方放不下翻到上方、视口内 8px 夹取；打开后点外面 / Esc / 滚动 / 缩放一律收起。
 * 面板节点是**move**过去的，不是复制：动作按钮上的 data-act 委托、按钮上的状态
 * 都还在原节点上，不需要第二套渲染。
 */
(() => {
  const MENU_OPEN = /^(ib|cl)-more$/;
  const layer = document.createElement("div");
  layer.id = "pop-menu";
  layer.setAttribute("role", "menu");
  document.body.appendChild(layer);

  let host = null;    // 当前打开的 details
  let panel = null;   // 被移出去的面板节点
  let back = null;    // 它原来的父节点（details）

  const place = () => {
    if (!host) return;
    const sum = host.querySelector("summary");
    if (!sum) return;
    const r = sum.getBoundingClientRect();
    /* 竖直方向按「整行」对齐，不按触发按钮：表格行里按钮只占最右一格，
       从按钮下沿展开必然压住同一行的开关与编辑键（1024 档就这么压住了启用开关）。 */
    const row = host.closest("tr") || host;
    const rr = row.getBoundingClientRect();
    layer.classList.add("on");
    const b = layer.getBoundingClientRect();
    let left = r.right - b.width;
    left = Math.max(8, Math.min(left, innerWidth - b.width - 8));
    let top = Math.max(r.bottom, rr.bottom) + 6;
    if (top + b.height > innerHeight - 8) top = Math.min(r.top, rr.top) - b.height - 6;
    top = Math.max(8, Math.min(top, innerHeight - b.height - 8));
    layer.style.left = Math.round(left) + "px";
    layer.style.top = Math.round(top) + "px";
  };

  const close = () => {
    if (!host) return;
    const h = host, p = panel, b = back;
    host = panel = back = null;
    layer.classList.remove("on");
    layer.style.left = layer.style.top = "";
    if (b && p) b.appendChild(p);
    if (h.open) h.open = false;   // 触发 toggle，被下面的守卫忽略
  };

  /* 窄档（卡片化之后）不走浮层：卡片里每个格子都在同一列，浮层无论往上往下都会压住
     本行的开关或主按钮——那正是「启用按不动」的形态。窄档直接把面板在格子里展开，
     这一行自己撑高，别人的格子一个都不覆盖。 */
  const NARROW = "(max-width:760px)";
  const narrow = () => matchMedia(NARROW).matches;

  const scroller = el => {
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const oy = getComputedStyle(n).overflowY;
      if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight + 1) return n;
    }
    return null;
  };
  /* 固定底栏不参与文档流，scrollIntoView 不知道它存在：按它的实测高度留出下界 */
  const revealInline = list => {
    const navH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-h")) || 0;
    const r = list.getBoundingClientRect();
    const low = innerHeight - navH - 8;
    const sc = scroller(list);
    const by = (d) => { if (sc) sc.scrollTop += d; else window.scrollBy(0, d); };
    if (r.bottom > low) by(r.bottom - low);
    else if (r.top < 8) by(r.top - 8);
  };

  const open = d => {
    if (host === d) return;
    close();
    const list = d.querySelector(".ib-more-list, .cl-more-list");
    if (!list) return;
    if (narrow()) {
      // 一次只开一个。节点不动，靠 CSS 就地展开；展开后把面板滚进「底栏以上」的可用区，
      // 否则最后一行的菜单会整块躺在固定底栏下面（看得见、点不中）。
      document.querySelectorAll("details.ib-more, details.cl-more").forEach(o => {
        if (o !== d && o.open) o.open = false;
      });
      requestAnimationFrame(() => revealInline(list));
      return;
    }
    host = d; panel = list; back = list.parentElement;
    layer.appendChild(list);
    place();
  };

  /* toggle 不冒泡，必须在捕获阶段听 */
  document.addEventListener("toggle", e => {
    const d = e.target;
    if (!d || d.tagName !== "DETAILS") return;
    if (![...d.classList].some(c => MENU_OPEN.test(c))) return;
    if (d.open) open(d);
    else if (host === d) close();
  }, true);

  /* 点面板里的动作：先让委托的 [data-act] 跑完（有些动作会开弹窗），再收起 */
  /* 窄档是内联展开，节点没进浮层，收起全靠这里 */
  const closeInline = () => {
    let hit = false;
    document.querySelectorAll("details.ib-more[open], details.cl-more[open]").forEach(d => { d.open = false; hit = true; });
    return hit;
  };
  document.addEventListener("click", e => {
    if (host) {
      if (layer.contains(e.target)) { setTimeout(close, 0); return; }
      if (host.contains(e.target)) return;
      close();
      return;
    }
    if (narrow() && !e.target.closest("details.ib-more, details.cl-more")) closeInline();
  }, true);
  document.addEventListener("pointerdown", e => {
    if (!host) return;
    if (layer.contains(e.target) || host.contains(e.target)) return;
    close();
  }, true);
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if (host) { e.stopPropagation(); close(); return; }
    if (narrow() && closeInline()) e.stopPropagation();
  }, true);
  /* 跨断点时收起：节点可能正躺在浮层里，切到窄档就没人管它了 */
  matchMedia(NARROW).addEventListener("change", () => { close(); closeInline(); });
  /* 页面滚动时不收起、只重新贴一次坐标：点按钮本身就可能带一次滚动（元素被
     滚进视口、移动端地址栏收起），一滚就关会表现成「点了没反应」。
     触发按钮整块离开视口才收起——那时候菜单已经没有可指的对象了。 */
  addEventListener("scroll", e => {
    if (!host || layer.contains(e.target)) return;
    const r = host.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) { close(); return; }
    place();
  }, true);
  addEventListener("resize", () => { if (host) place(); });
})();
