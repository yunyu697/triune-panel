const { launch } = require("./browser");
const path = require("path");
const URL = "file://" + path.resolve(__dirname, "..", "demo.html") + "#demo";
let pass = 0, fail = 0;
const ck = (n, want, got) => { const ok = String(want) === String(got); ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"} ${n}${ok ? "" : ` 期望=[${want}] 实际=[${got}]`}`); };
(async () => {
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto(URL); await page.waitForTimeout(800);
  // 侧栏分组与顺序
  const nav = await page.evaluate(() => [...document.querySelectorAll("#nav .nav-sec")].map(e => e.textContent.trim()));
  // 分组名按 v3 定稿壳层：状态 / 用户与流量 / 网络与配置 / 系统
  ck("侧栏四组", "状态,用户与流量,网络与配置,系统", nav.join(","));
  // 导航项里有两个 span：.nv-l 全名、.nv-s 两字短名（M3 才显示）。断言认全名。
  const labels = await page.evaluate(() => [...document.querySelectorAll("#nav .nav-item")]
    .map(e => (e.querySelector(".nv-l") || e).textContent.trim()));
  ck("主机状态名称", true, labels.includes("主机状态"));
  ck("入站与用户名称", true, labels.includes("入站与用户"));
  ck("节点与配置名称", true, labels.includes("节点与配置"));
  ck("旧导航名不在侧栏", false, labels.some(l => ["用户","外部节点","配置管理","运维","流量","审计"].includes(l)));
  ck("流量与审计合成一项", true, labels.includes("流量与审计"));
  // 入站与用户：两段切换
  await page.evaluate(() => window.goto("inbounds"));
  await page.waitForTimeout(300);
  let v = await page.evaluate(() => ({
    seg: [...document.querySelectorAll("#v-inbounds [data-vsec-go]")].filter(b => b.classList.contains("on")).map(b => b.dataset.vsecGo),
    shown: [...document.querySelectorAll("#v-inbounds .card[data-vsect]")].filter(c => !c.hidden).map(c => c.dataset.vsect),
  }));
  ck("入站页默认段", "inbound", v.seg.join(","));
  ck("入站页默认只显示入站段卡片", "inbound", [...new Set(v.shown)].join(","));
  await page.click('#v-inbounds [data-vsec-go="user"]');
  await page.waitForTimeout(200);
  v = await page.evaluate(() => ({
    seg: [...document.querySelectorAll("#v-inbounds [data-vsec-go]")].filter(b => b.classList.contains("on")).map(b => b.dataset.vsecGo),
    shown: [...document.querySelectorAll("#v-inbounds .card[data-vsect]")].filter(c => !c.hidden).map(c => c.dataset.vsect),
    saved: localStorage.getItem("triune_vsect_inbounds"),
  }));
  ck("切到用户段按钮高亮", "user", v.seg.join(","));
  ck("切到用户段只显示用户段卡片", "user", [...new Set(v.shown)].join(","));
  ck("用户段偏好已持久化", "user", v.saved);
  // 节点与配置：默认段是外部节点（稿 p6 是流程页，入口是节点列表；
  // 页签也换成了下划线型 .ap-tabs，不再查 .vsec-seg）
  await page.evaluate(() => window.goto("gen"));
  await page.waitForTimeout(300);
  v = await page.evaluate(() => ({
    seg: [...document.querySelectorAll("#v-gen [data-vsec-go]")].filter(b => b.classList.contains("on")).map(b => b.dataset.vsecGo),
    shown: [...document.querySelectorAll("#v-gen .card[data-vsect]")].filter(c => !c.hidden).map(c => c.dataset.vsect),
  }));
  ck("节点与配置默认段", "nodes", v.seg.join(","));
  ck("节点与配置默认只显示外部节点段卡片", "nodes", [...new Set(v.shown)].join(","));
  // 流量与审计：两段切换 + 旧页名别名。审计接口只读账号无权访问，
  // 段级权限由 setVSect 处理，这里验的是 owner 路径。
  await page.evaluate(() => window.goto("traffic"));
  await page.waitForTimeout(250);
  v = await page.evaluate(() => ({
    seg: [...document.querySelectorAll("#v-traffic button[data-vsec-go]")].filter(b => b.classList.contains("on")).map(b => b.dataset.vsecGo),
    shown: [...new Set([...document.querySelectorAll("#v-traffic .card[data-vsect]")].filter(c => !c.hidden).map(c => c.dataset.vsect))].join(","),
  }));
  ck("流量与审计默认段", "traffic", v.seg.join(","));
  ck("流量与审计默认只显示流量段卡片", "traffic", v.shown);
  await page.click('#v-traffic button[data-vsec-go][data-vsec-go="audit"]');
  await page.waitForTimeout(200);
  v = await page.evaluate(() => ({
    seg: [...document.querySelectorAll("#v-traffic button[data-vsec-go]")].filter(b => b.classList.contains("on")).map(b => b.dataset.vsecGo),
    shown: [...new Set([...document.querySelectorAll("#v-traffic .card[data-vsect]")].filter(c => !c.hidden).map(c => c.dataset.vsect))].join(","),
    saved: localStorage.getItem("triune_vsect_traffic"),
  }));
  ck("切到审计段按钮高亮", "audit", v.seg.join(","));
  ck("切到审计段只显示审计段卡片", "audit", v.shown);
  ck("审计段偏好已持久化", "audit", v.saved);
  // 旧 audit 书签必须落到新页的审计段，不能退回流量段。
  await page.evaluate(() => window.goto("traffic"));
  await page.waitForTimeout(150);
  await page.evaluate(() => window.goto("audit"));
  await page.waitForTimeout(200);
  v = await page.evaluate(() => ({
    view: document.body.dataset.view,
    saved: localStorage.getItem("triune_vsect_traffic"),
  }));
  ck("旧 audit 别名落到 traffic/audit", "traffic|audit", v.view + "|" + v.saved);
  // 更新与证书：默认落更新段，组件更新表在页内第一张卡
  await page.evaluate(() => window.goto("ops"));
  await page.waitForTimeout(250);
  v = await page.evaluate(() => ({
    seg: [...document.querySelectorAll("#v-ops [data-vsec-go]")].filter(b => b.classList.contains("on")).map(b => b.dataset.vsecGo),
    shown: [...new Set([...document.querySelectorAll("#v-ops .card[data-vsect]")].filter(c => !c.hidden).map(c => c.dataset.vsect))].join(","),
    first: document.querySelector("#v-ops .card[data-vsect] h3")?.textContent.trim(),
  }));
  ck("更新与证书默认段", "update", v.seg.join(","));
  ck("更新与证书默认只显示更新段卡片", "update", v.shown);
  ck("组件更新表排在最上面", "组件更新与版本管理", v.first);
  await page.click('#v-ops .ap-tabs button[data-vsec-go="cert"]');
  await page.waitForTimeout(200);
  v = await page.evaluate(() => ({
    seg: [...document.querySelectorAll("#v-ops [data-vsec-go]")].filter(b => b.classList.contains("on")).map(b => b.dataset.vsecGo),
    shown: [...new Set([...document.querySelectorAll("#v-ops .card[data-vsect]")].filter(c => !c.hidden).map(c => c.dataset.vsect))].join(","),
    saved: localStorage.getItem("triune_vsect_ops"),
  }));
  ck("切到证书段按钮高亮", "cert", v.seg.join(","));
  ck("切到证书段只显示证书卡片", "cert", v.shown);
  ck("证书段偏好已持久化", "cert", v.saved);
  // 旧书签别名
  await page.evaluate(() => window.goto("configs"));
  await page.waitForTimeout(200);
  v = await page.evaluate(() => ({ view: localStorage.getItem("triune_view"), saved: localStorage.getItem("triune_vsect_gen") }));
  ck("旧 configs 别名落到 gen/saved", "gen|saved", v.view + "|" + v.saved);
  ck("页面无 JS 异常", "", errors.join(" | "));
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
