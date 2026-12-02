#!/usr/bin/env python3
"""生成形状与节奏设计稿 design/v2/shape.html。

令牌只从 tokens/shape.json 读，稿子里的示例块用内联 CSS 变量渲染同一批数值——
数字改了稿子跟着改，不存在「稿子和实现各写一套」。
"""
import json
from pathlib import Path

V2 = Path(__file__).resolve().parent.parent
SHAPE = json.loads((V2 / "tokens/shape.json").read_text(encoding="utf-8"))
SCHEMES = json.loads((V2 / "tokens/schemes.json").read_text(encoding="utf-8"))
OUT = V2 / "shape.html"

SCHEME_NAMES = {"azure": "天青", "forest": "森林", "indigo": "靛蓝", "ocean": "海盐",
                "rose": "玫瑰", "solar": "暖阳", "steel": "雾蓝"}

CSS = """
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,"PingFang SC","Noto Sans SC",sans-serif;background:var(--bg);color:var(--text);
  --r-n:10px;transition:background .2s,color .2s}
.wrap{max-width:1500px;margin:0 auto;padding:26px max(20px,3vw) 60px}
header h1{font-size:24px;letter-spacing:-.01em}
header p{margin-top:8px;color:var(--muted);font-size:13.5px;line-height:1.7;max-width:900px}
.ctrl{position:sticky;top:0;z-index:20;display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center;
  margin:18px 0 22px;padding:12px 14px;background:var(--panel);border:1px solid var(--line);border-radius:12px}
.ctrl .grp{display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--muted)}
.ctrl button{font:inherit;font-size:12.5px;padding:5px 10px;border-radius:8px;border:1px solid var(--line);
  background:transparent;color:var(--text);cursor:pointer}
.ctrl button.on{background:var(--acc);border-color:transparent;color:#fff}
.sw{width:16px;height:16px;border-radius:50%;border:1px solid rgba(0,0,0,.12)}
.cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}
@media (max-width:1080px){.cols{grid-template-columns:1fr}}
.col{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:18px;display:flex;flex-direction:column;gap:14px}
.col h2{font-size:15px;display:flex;align-items:baseline;gap:8px}
.col h2 small{font-weight:400;font-size:11.5px;color:var(--muted)}
.basis{font-size:12.5px;line-height:1.65;color:var(--muted);min-height:52px}
.stage{display:flex;flex-direction:column;gap:10px;padding:14px;background:var(--surface);border:1px dashed var(--line);border-radius:10px}
.lbl{font-size:11px;color:var(--muted);letter-spacing:.04em}
.nav{display:flex;align-items:center;gap:8px;font-size:13px;padding:0 10px;background:var(--acc-soft);color:var(--acc-text)}
.btn{display:inline-flex;align-items:center;justify-content:center;font-size:13px;border:1px solid var(--line);
  background:var(--acc);color:#fff;width:fit-content;font-weight:500}
.input{display:flex;align-items:center;font-size:13px;background:var(--surface);border:1px solid var(--line);color:var(--muted)}
.card{padding:14px;background:var(--surface);border:1px solid var(--line);font-size:12.5px;line-height:1.6}
.tag{display:inline-flex;align-items:center;padding:3px 9px;font-size:11.5px;background:var(--acc-soft);color:var(--acc-text);width:fit-content}
.dlg{background:var(--surface);border:1px solid var(--line);padding:14px;font-size:12.5px;box-shadow:0 18px 40px -28px rgba(0,0,0,.45)}
.scale{display:flex;gap:8px;align-items:flex-end;margin-top:2px}
.scale .chip{width:15%;height:26px;background:var(--acc-soft);border:1px solid var(--line);display:flex;align-items:center;justify-content:center;font-size:9px;color:var(--muted)}
table{width:100%;border-collapse:collapse;font-size:12px}
th,td{text-align:left;padding:6px 6px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:500}
td.n{font-variant-numeric:tabular-nums;white-space:nowrap}
.note{font-size:11.5px;color:var(--muted);line-height:1.6}
.rules{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-top:26px}
@media (max-width:1080px){.rules{grid-template-columns:1fr}}
.rule{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px;font-size:12.5px;line-height:1.7}
.rule b{display:block;margin-bottom:4px;font-size:13px}
h3.sec{font-size:14px;margin:30px 0 10px}
"""

JS = """
const S = window.SHAPE, AX = S.userAxes;
const $ = s => document.querySelector(s);
let mode = "light", scheme = "azure", dens = "default", rad = "default", zoom = 1;
const baseRGB = {azure:["#2a6df5","#3b82f6"],forest:["#2f8f57","#3fa66b"],indigo:["#4f46e5","#6366f1"],
  ocean:["#0e94a8","#14a3b8"],rose:["#e2567f","#f472b6"],solar:["#d98a2b","#e0a44a"],steel:["#5a6b8a","#7f8fae"]};
function skin(col){ return `--shape-nav:${col.nav}px;--shape-btn:${col.btn}px;--shape-input:${col.input}px;
  --shape-chip:${col.chip}px;--shape-card:${col.card}px;--shape-dialog:${col.dialog}px;--shape-panel:${col.panel}px;
  --sh-nav-h:${col.navH}px;--sh-btn-h:${col.btnH}px;--sh-input-h:${col.inputH}px;
  --sh-pad-card:${col.padCard}px;--sh-gap-card:${col.gapCard}px; --r:calc(var(--shape-nav) * var(--f));`; }
function paint(){
  const [a1,a2] = baseRGB[scheme];
  const dark = mode === "dark";
  const f = AX.radius[rad], d = AX.density[dens];
  document.documentElement.style.setProperty("--bg", dark ? "#0d1117" : "#f2f4f8");
  document.documentElement.style.setProperty("--panel", dark ? "#151b23" : "#ffffff");
  document.documentElement.style.setProperty("--surface", dark ? "#1b232d" : "#f7f9fc");
  document.documentElement.style.setProperty("--text", dark ? "#e6edf6" : "#1b2431");
  document.documentElement.style.setProperty("--muted", dark ? "#9fb0c4" : "#5c6b80");
  document.documentElement.style.setProperty("--line", dark ? "#28323e" : "#dfe6ef");
  document.documentElement.style.setProperty("--acc", a1);
  document.documentElement.style.setProperty("--acc-soft", dark ? "rgba(255,255,255,.10)" : a1 + "1a");
  document.documentElement.style.setProperty("--acc-text", dark ? a1 : a1);
  document.querySelectorAll(".col").forEach(col => {
    const s = S.shapes[col.dataset.skin];
    const f = AX.radius[rad], d = AX.density[dens];
    col.style.setProperty("--f", f); col.style.setProperty("--d", d);
    col.style.setProperty("--shape-nav", s.nav + "px"); col.style.setProperty("--shape-btn", s.btn + "px");
    col.style.setProperty("--shape-input", s.input + "px"); col.style.setProperty("--shape-chip", s.chip + "px");
    col.style.setProperty("--shape-card", s.card + "px"); col.style.setProperty("--shape-dialog", s.dialog + "px");
    col.style.setProperty("--shape-panel", s.panel + "px");
    col.style.setProperty("--sh-nav-h", s.navH + "px"); col.style.setProperty("--sh-btn-h", s.btnH + "px");
    col.style.setProperty("--sh-input-h", s.inputH + "px");
    col.style.setProperty("--sh-pad-card", (s.padCard * d) + "px");
    col.style.setProperty("--sh-gap-card", (s.gapCard * d) + "px");
  });
  document.querySelectorAll(".col").forEach(col => {
    const f = AX.radius[rad];
    col.querySelectorAll(".nav").forEach(e => { e.style.height = "var(--sh-nav-h)";
      e.style.borderRadius = `calc(var(--shape-nav) * ${f})`; });
    col.querySelectorAll(".btn").forEach(e => { e.style.height = "var(--sh-btn-h)"; e.style.padding = "0 14px";
      e.style.borderRadius = `calc(var(--shape-btn) * ${f})`; });
    col.querySelectorAll(".input").forEach(e => { e.style.height = "var(--sh-input-h)"; e.style.padding = "0 10px";
      e.style.borderRadius = `calc(var(--shape-input) * ${f})`; });
    col.querySelectorAll(".card").forEach(e => { e.style.borderRadius = `calc(var(--shape-card) * ${f})`; });
    col.querySelectorAll(".dlg").forEach(e => { e.style.borderRadius = `calc(var(--shape-dialog) * ${f})`; });
    col.querySelectorAll(".tag").forEach(e => { e.style.borderRadius = `calc(var(--shape-chip) * ${f})`; });
    col.querySelectorAll(".scale .chip").forEach((e,i) => {
      const s = S.shapes[col.dataset.skin];
      const vals = [s.chip, s.card, s.dialog, s.panel, s.btn];
      e.style.borderRadius = `calc(${vals[i]}px * ${f})`;
    });
    col.querySelectorAll(".num").forEach(e => {
      const key = e.dataset.k, s = S.shapes[col.dataset.skin];
      const v = key === "navH" || key === "btnH" || key === "inputH" ? s[key] : s[key];
      e.textContent = (key === "padCard" || key === "gapCard") ? Math.round(v * AX.density[dens]) : v;
    });
  });
  document.querySelectorAll(".ctrl button[data-k]").forEach(b => b.classList.toggle("on", b.dataset.v === ({mode,scheme,dens,rad}[b.dataset.k])));
  document.body.style.zoom = zoom; document.documentElement.style.background = "var(--bg)";
}
document.querySelectorAll(".ctrl").forEach(c => c.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  const k = b.dataset.k; if (k === "mode") mode = b.dataset.v;
  if (k === "scheme") scheme = b.dataset.v;
  if (k === "dens") dens = b.dataset.v;
  if (k === "rad") rad = b.dataset.v;
  if (k === "zoom") zoom = Number(b.dataset.v);
  paint();
}));
paint();
"""


def col(skin: str) -> str:
    s = SHAPE["shapes"][skin]
    ladder = [s["chip"], s["card"], s["dialog"], s["panel"], s["btn"]]
    chips = "".join(f'<div class="chip">{v}</div>' for v in ladder)
    return f"""
<section class="col" data-skin="{skin}">
  <h2>{s['label']}<small>{skin}</small></h2>
  <p class="basis">{s['basis']}</p>
  <div class="stage">
    <span class="lbl">导航行 / 按钮 / 输入</span>
    <div class="nav">概览</div>
    <div class="stage" style="padding:8px;border:0;gap:8px">
      <div class="btn">应用配置</div>
      <div class="input">粘贴订阅链接</div>
    </div>
    <span class="lbl">卡片 / 标签 / 弹窗</span>
    <div class="card">内核状态 · 运行中<br><span style="color:var(--muted)">配置与进程正常</span></div>
    <div class="tag">已运行 · 3 天</div>
    <div class="dlg">确认重启 Xray？<br><span style="color:var(--muted);font-size:11.5px">会中断现有连接约 2 秒</span></div>
  </div>
  <div>
    <span class="lbl">形状刻度（chip → btn）</span>
    <div class="scale">{chips}</div>
  </div>
  <table>
    <tr><th>项</th><th>圆角</th><th>尺寸</th></tr>
    <tr><td>导航行</td><td class="n num" data-k="nav">—</td><td class="n num" data-k="navH">—</td></tr>
    <tr><td>按钮</td><td class="n num" data-k="btn">—</td><td class="n num" data-k="btnH">—</td></tr>
    <tr><td>输入</td><td class="n num" data-k="input">—</td><td class="n num" data-k="inputH">—</td></tr>
    <tr><td>卡片</td><td class="n num" data-k="card">—</td><td class="n num" data-k="padCard">—</td></tr>
    <tr><td>标签</td><td class="n num" data-k="chip">—</td><td>—</td></tr>
    <tr><td>弹窗</td><td class="n num" data-k="dialog">—</td><td>—</td></tr>
  </table>
</section>"""


def main() -> None:
    ctrl_schemes = "".join(
        f'<button data-k="scheme" data-v="{k}">{SCHEME_NAMES.get(k, k)}</button>' for k in SCHEME_NAMES)
    html = f"""<!doctype html>
<html lang="zh-CN" data-mode="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Triune Panel · 形状与节奏三套皮肤</title>
<style>{CSS}</style>
</head>
<body>
<div class="wrap">
<header>
  <h1>形状与节奏：三套皮肤各自成一套刻度</h1>
  <p>上一版的毛病是皮肤没有自己的形状——HIG 22 条、M3 17 条 <code>calc(var(--r…) + N)</code>，等于在原版基准上加 1～10px；用户级「圆角」还会把基准整块换掉。这一版把形状交回皮肤：七档语义圆角 + 三种控件高度 + 两个留白节奏，每套按自己的规范取值；用户级圆角与密度降为乘数，只调整体软硬与疏密。</p>
</header>

<div class="ctrl">
  <span class="grp">模式<button data-k="mode" data-v="light">亮</button><button data-k="mode" data-v="dark">暗</button></span>
  <span class="grp">配色{ctrl_schemes}</span>
  <span class="grp">密度<button data-k="dens" data-v="compact">紧凑</button><button data-k="dens" data-v="default">标准</button><button data-k="dens" data-v="comfortable">宽松</button></span>
  <span class="grp">圆角<button data-k="rad" data-v="sharp">锐</button><button data-k="rad" data-v="default">标准</button><button data-k="rad" data-v="soft">圆</button></span>
  <span class="grp">倍数<button data-k="zoom" data-v="1">1×</button><button data-k="zoom" data-v="1.5">1.5×</button></span>
</div>

<div class="cols">
{col('base')}
{col('hig')}
{col('m3')}
</div>

<h3 class="sec">为什么不能是「同一骨架 + 换色」</h3>
<div class="rules">
  <div class="rule"><b>形状是规范的语言</b>Material 的按钮天生是胶囊（full）、输入框只有 4dp 角；Apple 的控件反而更方（6–7），弹窗只到 16。硬把两套塞进同一个圆角基准，无论加几像素都不像任何一套。</div>
  <div class="rule"><b>节奏跟着控件走</b>M3 的控件 40 高、行 44，Apple 是 28 / 32。同一张概览卡在这两套里该占的高度本来就不同，靠「间距改 2px」是补不出来的。</div>
  <div class="rule"><b>用户轴只能乘</b>用户选「锐/标准/圆」是调整体软硬，不该把 M3 的胶囊改成方块。所以用户轴退成 0.6 / 1 / 1.32 的乘数；密度只管留白，不碰圆角。</div>
</div>
</div>
<script>window.SHAPE = {json.dumps(SHAPE, ensure_ascii=False)};</script>
<script>{JS}</script>
</body>
</html>
"""
    OUT.write_text(html, encoding="utf-8")
    print(f"wrote {OUT.relative_to(V2.parent.parent)} ({len(html.encode()) // 1024} KB)")


if __name__ == "__main__":
    main()
