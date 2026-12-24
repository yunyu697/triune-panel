/* 首屏引导：在 <head> 里同步决定「第一帧画登录页还是主界面」、
 * 「主界面里画哪一页」、「设置页画哪一组」，以及「用哪套主题」。
 *
 * 原来 index.html 里登录页默认可见、#app 默认 .hide，而 app.js 要等
 * /api/status 一个网络往返回来才 showApp()——刷新时这一来一回就是用户
 * 看到的「先闪一下登录页，然后跳回主页」。第二个问题是 HTML 里
 * #v-overview 写死带 .active，刷新一律回概览。第三个是主题：
 * data-mode/data-scheme 写死 light/azure，等 body 末尾的 app.js 跑
 * initTheme() 才改成用户偏好，而 body 带 background/color transition，
 * 于是深色用户每次刷新都看着整页从浅色渐变到深色。第四个是设置页分组：
 * HTML 里「常用」按钮写死高亮、三组卡片全可见，app.js 要 30ms 后才
 * setSectSaved()，停在「运维」刷新就会先画一帧「常用」。
 *
 * 这里只做一件事：按本地存下来的会话、页面偏好、分组偏好与主题偏好，在
 * **首次绘制之前**给 <html> 打上属性，index.html 的 CSS 据此决定显隐与
 * 配色。之后 app.js 调 showApp() / showLogin() 时会清掉 data-boot*，显隐
 * 重新由 .hide / .active / [hidden] 全权决定；主题属性保留（applyTheme()
 * 会写成同一个值，不会触发过渡）。
 *
 * 这不是权限判断：token 可能已过期，真正的校验仍在服务端（/api/status 与
 * 每个 API 的 401）。伪造 localStorage 只能让本机先看到一层没有数据的空壳。
 * 只读账号的页面纠正由 app.js 的 goto() 在同一个 JS 任务里完成，浏览器
 * 不会绘制中间态，所以这里不需要复制一份角色白名单。
 *
 * 必须外置：CSP 是 script-src 'self'，内联 <script> 会被浏览器直接忽略。
 * localStorage 在隐私模式 / file:// 下可能抛异常，那时退回登录页 / 概览 /
 * 默认主题。
 */

/* 与 app.js 的 VIEWS 保持一致，由 embed_test.go 的 TestViewRestoreOnReload 钉住。
 * 只认白名单里的值：localStorage 是同源可控数据，但手改/旧版本残留一个
 * 不存在的页面名时，CSS 的「先藏概览」会没有对应显示规则 → 整页空白。
 * 非法值干脆不设属性，退回 index.html 默认的概览页。 */
var BOOT_VIEWS = ["overview", "traffic", "outbounds", "hostopt",
  "inbounds", "gen", "ops", "backups", "settings", "apply"];

/* 合并之后不再占导航位的旧页面名。旧书签、通知里的链接、升级前存下的
   triune_view 都会带着它们，首帧要直接落到合并后的页与那一段；否则会先
   画一帧合并页的默认段，再跳到用户真正要看的段，等于白闪一次。
   与 app.js 的 VIEW_ALIAS 一致，由 embed_test.go 钉住。 */
var BOOT_VIEW_ALIAS = {
  clients: ["inbounds", "user"],
  import: ["gen", "nodes"],
  configs: ["gen", "saved"],
  audit: ["traffic", "audit"]
};

/* 合并页的页内分段白名单。def 必须与 app.js 的 VSECTS.def 一致：没存过
   偏好的人首帧就落在这一段的卡片上，app.js 接手时算出的也是同一段，
   否则会先画一段再跳另一段，等于白闪一次。
   gen 的默认是「生成」而不是排第一的「外部节点」。 */
var BOOT_VIEW_SECTS = {
  traffic: { order: ["traffic", "audit"], def: "traffic" },
  inbounds: { order: ["inbound", "user"], def: "inbound" },
  gen: { order: ["nodes", "generate", "saved"], def: "nodes" },
  ops: { order: ["update", "cert"], def: "update" },
  hostopt: { order: ["status", "tune"], def: "status" }
};

/* 主题白名单与旧版迁移表必须与 app.js 的 MODE_NAME / SCHEMES / LEGACY_THEME
 * 一致，由 TestFirstPaintTheme 逐项比对。不认的值回落 light/azure：写进
 * <html> 一个不存在的 scheme，CSS 变量就没了，首帧会画成没有样式的一页。
 * 旧版把亮暗与配色揉成一个 triune_theme，升级后第一次刷新也要直接画对，
 * 不能等 app.js 迁移完再跳一次。 */
var BOOT_MODES = ["light", "dark"];
var BOOT_SCHEMES = ["azure", "indigo", "forest", "rose", "solar", "steel", "ocean", "violet"];

/* 皮肤只改骨架（形状/材质），不参与配色计算。与 mode/scheme 一样必须在首帧
   写上：等 app.js 起来再挂 data-skin，HIG/M3 用户刷新会先闪一帧原版。 */
var BOOT_SKINS = ["base", "hig", "m3", "ant"];
var BOOT_LEGACY_THEME = {
  light: ["light", "azure"], dark: ["dark", "azure"], midnight: ["dark", "indigo"],
  forest: ["dark", "forest"], rose: ["dark", "rose"],
  solar: ["light", "solar"], steel: ["light", "steel"], ocean: ["light", "ocean"]
};

/* 设置页分组白名单，与 app.js 的 SET_SECTS 键一致（由 TestFirstPaintSettings
 * Section 比对）。不认的值一律回落 "common"：HTML 里两组卡片默认全部可见，
 * 不设标记就会在 app.js 接手前画出一帧「两组一起摊开」。
 * 「运维」已经拆成独立页（ops），不再是这里的一段。
 * 角色相关的纠正（只读账号只能看「安全」）不在这里复制一份白名单：
 * app.js 的 setSect() 已经在同一个 JS 任务里同步算完，浏览器不会绘制中间态。 */
var BOOT_SECTS = ["security", "prefs", "notify", "debug"];

/* 密度与圆角也要在首帧恢复：它们改的是卡片内距、字号与圆角，等 app.js
   跑起来才改会让整页在刷新后「先松后紧」跳一下。白名单与 app.js 的
   DENSITIES / RADII 一致，非法值回落默认档。 */
var BOOT_DENSITIES = ["compact", "comfortable"];
var BOOT_RADII = ["sharp", "normal", "soft"];

(function () {
  var boot = "guest", view = "", mode = "light", scheme = "azure", sect = "security", vsect = "";
  var skin = "base";
  var density = "comfortable", radius = "normal";
  try {
    if (window.localStorage) {
      /* 有 token 只证明「本机记得身份」，不证明服务端还认它：面板重启（发版必
         重启）、改密、24h 过期都会让服务端那条内存会话消失，而 localStorage
         里的 token 还在。直接按 token 画主界面，就是用户反复看到的那一幕——
         打开先闪一下概览页，再被 401 打回登录页。
         所以先落 pending：首帧两层都不画（只留 body 底色），等 app.js 第一次
         /api/status 回来，showApp() 或 showLogin() 各自撤标记。 */
      if (localStorage.getItem("triune_token")) boot = "pending";
      view = localStorage.getItem("triune_view") || "";
      // 旧页面名先展开成「合并后的页 + 那一段」。别名本身已经指明要看哪一段，
      // 下面按存储恢复分段时不再覆盖它——否则会退回到默认段。
      var viewAlias = BOOT_VIEW_ALIAS[view];
      if (viewAlias) { view = viewAlias[0]; vsect = viewAlias[1]; }
      if (!vsect && BOOT_VIEW_SECTS[view]) {
        var vconf = BOOT_VIEW_SECTS[view];
        var savedVs = localStorage.getItem("triune_vsect_" + view) || "";
        // 没存过也要定到 def：不定的话首帧会把所有段一起摊开。
        vsect = vconf.order.indexOf(savedVs) >= 0 ? savedVs : vconf.def;
      }

      var savedSect = localStorage.getItem("triune_settings_sect") || "security";
      if (BOOT_SECTS.indexOf(savedSect) >= 0) sect = savedSect;

      var m = localStorage.getItem("triune_mode");
      var s = localStorage.getItem("triune_scheme");
      if (!m && !s) {
        var legacy = BOOT_LEGACY_THEME[localStorage.getItem("triune_theme") || ""];
        // 挡掉 "__proto__" 之类命中原型链的键：那会拿到一个对象而不是数组。
        if (legacy && legacy.length === 2) { m = legacy[0]; s = legacy[1]; }
      }
      if (BOOT_MODES.indexOf(m) >= 0) mode = m;
      if (BOOT_SCHEMES.indexOf(s) >= 0) scheme = s;
      // 与 app.js 同序：地址栏 ?skin= 优先（预览/对稿链接不该先闪一帧原版），
      // 其次本机记忆。写回 localStorage 由 app.js 负责，boot 只读不写。
      var sk = "";
      try {
        var qsk = new URLSearchParams(location.search).get("skin");
        if (BOOT_SKINS.indexOf(qsk) >= 0) sk = qsk;
      } catch (e2) { /* 老浏览器没有 URLSearchParams：退回本机记忆 */ }
      if (!sk) sk = localStorage.getItem("triune_skin");
      if (BOOT_SKINS.indexOf(sk) >= 0) skin = sk;
      var d = localStorage.getItem("triune_density");
      var rad = localStorage.getItem("triune_radius");
      if (BOOT_DENSITIES.indexOf(d) >= 0) density = d;
      if (BOOT_RADII.indexOf(rad) >= 0) radius = rad;
    }
  } catch (e) { /* 存储不可用：保持登录页 / 概览页 / 默认主题 */ }

  var root = document.documentElement;
  root.setAttribute("data-boot", boot);
  /* pending 的兜底：正常情况下 app.js 拿到第一次 /api/status 就会 showApp() 或
     showLogin()，顺手撤掉标记。万一那个往返卡住（弱网、代理劫持、服务端半死），
     160ms 后按本地会话乐观显示主界面——退化成旧行为，也好过让用户对着纯底色
     干等。160ms 是「本地访问几乎无感、远程访问还不至于被当成卡死」的折中。 */
  if (boot === "pending") {
    setTimeout(function () {
      if (root.getAttribute("data-boot") === "pending") root.setAttribute("data-boot", "app");
    }, 160);
  }
  // 主题与登录态无关：登录页也用同一套配色，深色偏好下不该先亮一帧。
  root.setAttribute("data-mode", mode);
  root.setAttribute("data-scheme", scheme);
  root.setAttribute("data-skin", skin);
  root.setAttribute("data-density", density);
  if (radius === "normal") root.removeAttribute("data-radius");
  else root.setAttribute("data-radius", radius);
  // 概览是 HTML 默认页，不需要标记；只有停在别处时才需要首帧纠偏，
  // 这样「属性存在但值没匹配上」的风险面只剩这一种情况，且已被白名单挡住。
  if (boot !== "guest" && view !== "overview" && BOOT_VIEWS.indexOf(view) >= 0) {
    root.setAttribute("data-boot-view", view);
  }
  // 只在设置页打：别的页面里带着它，CSS 会白藏一遍设置页的卡片。
  // common 也要打——否则首帧是「三组卡片全显示」，app.js 收起来时又是一跳。
  if (boot !== "guest" && view === "settings") {
    root.setAttribute("data-boot-sect", sect);
  }
  // 合并页的页内分段：同样只在目标页打。别的页面带着它，CSS 会白藏一遍
  // 那一页里同名属性的卡片。
  if (boot !== "guest" && vsect && BOOT_VIEW_SECTS[view]) {
    root.setAttribute("data-boot-vsec", view + ":" + vsect);
  }
})();
