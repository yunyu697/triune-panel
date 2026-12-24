#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成 index.html 的主题令牌块。

为什么要有生成器：以前 7 套配色 × 亮暗两层是手写在 CSS 里的，mode 层管
中性色/语义色/阴影，scheme 层只管强调色与图表色。结果「换配色」时语义色、
阴影、玻璃层、图表辅助色都不动，颜色方案看起来只是换了几个按钮；不同方案
覆盖的中性色键还参差不齐。

现在一份配色表派生出**同一组**四层令牌（表面 / 品牌 / 语义 / 图表与景深），
14 个组合的变量名集合完全一致，由 internal/webui/theme_contract_test.go
逐项钉住。改配色改这张表，然后跑本脚本，不要手改生成的 CSS。

用法：
  python3 deploy/build-theme.py           写回 index.html
  python3 deploy/build-theme.py --stdout  只打印生成的 CSS 块
  python3 deploy/build-theme.py --check   检查 index.html 是否与生成器一致
"""
import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX = ROOT / "internal" / "webui" / "index.html"
BEGIN = "/* THEME:BEGIN 由 deploy/build-theme.py 生成，勿手改 */"
END = "/* THEME:END */"

# 每套方案给出亮暗两套基色。语义三色显式列出（不从主色派生）：绿色的「成功」
# 必须还是绿色，不能因为换到玫瑰配色就变成粉色状态灯。但 soft 底色、图表
# 色板、阴影染色、焦点环都跟着这套色走，整体才是一套配色而不是几个按钮。
SCHEMES = [
    dict(id="azure", name="蔚蓝",
         # 2026-12-16 起这套亮色改为 Triune v3 设计稿的取值（DPP 1.33.3 §7.10 K11）：
         # 墨色三档、线三档、主色 #1b6de0 与其深色 #0f4fa8；状态三色按「小字配自己的浅底」
         # 实测 ≥4.5（ok 4.83 / warn 4.97 / err 5.1）。旧值 acc #3b82f6 是 UI 蓝，不是这套稿的蓝。
         light=dict(bg="#f6f7f9", side="#ffffff", card="#ffffff", text="#1a1f27",
                    muted="#5c6470", line="#e8ebf0", hover="#f2f4f7",
                    acc="#1b6de0", acc2="#0f4fa8", acc_text="#0f4fa8", on_acc="#ffffff",
                    ok="#0f7a58", err="#c0273f", warn="#9c5a00",
                    chart_3="#0d9488", chart_down="#22c55e", chart_4="#f59e0b"),
         # 暗色同步 v3：二级色原来是紫（#a78bfa），在深底上和蓝主色一起出现就成了
         # 「蓝紫双主色」——而二级色只出现在渐变与次要点缀里，不该自带一个色相。
         # 换成同色相更深一档的蓝，靠明度拉开层次。
         dark=dict(bg="#0d1016", side="#11151c", card="#151a22", text="#e6eaf0",
                   muted="#8b94a3", line="#232a34", hover="#1b222c",
                   acc="#5b9cf8", acc2="#2f6fd0", acc_text="#7cabf9", on_acc="#0b1017",
                   # 2026-12-24：chart_down 原是 #2fca7f，与 ok 逐字节同值——
                   # 图表下行线与「成功」分不开，方案卡上的第 3/4 枚色点也长得一样。
                   ok="#2fca7f", err="#f06a6a", warn="#eab308",
                   chart_3="#2dd4bf", chart_down="#86efac", chart_4="#fbbf24")),
    dict(id="indigo", name="靛夜",
         light=dict(bg="#f5f6fd", side="#ffffff", card="#ffffff", text="#191c2e",
                    muted="#6b7194", line="#e4e7f5", hover="#eef0fb",
                    acc="#6366f1", acc2="#0891b2", acc_text="#4f46e5", on_acc="#ffffff",
                    ok="#0f8f63", err="#d63d63", warn="#b45309",
                    chart_down="#10b981", chart_4="#f59e0b"),
         dark=dict(bg="#080d1a", side="#0c1324", card="#0f1729", text="#e0e7f5",
                   muted="#7e8cab", line="#1c2740", hover="#152038",
                   acc="#818cf8", acc2="#22d3ee", acc_text="#a5b0fb", on_acc="#080d1a",
                   ok="#34d399", err="#f472b6", warn="#fbbf24",
                   chart_down="#4ade80", chart_4="#fbbf24")),
    dict(id="forest", name="森野",
         light=dict(bg="#f3f8f5", side="#ffffff", card="#ffffff", text="#14251b",
                    muted="#5f7d6b", line="#dcebe2", hover="#e9f4ee",
                    acc="#16a34a", acc2="#65a30d", acc_text="#15803d", on_acc="#ffffff",
                    ok="#15803d", err="#c2410c", warn="#a16207",
                    # 2026-12-24：chart_down 原是 #65a30d，与 acc2 同值，卡上两枚点同色。
                    chart_down="#84cc16", chart_4="#d97706"),
         dark=dict(bg="#0a120e", side="#0f1a14", card="#111e17", text="#e3ece5",
                   muted="#83a08d", line="#1e3228", hover="#17271e",
                   acc="#34d399", acc2="#a3e635", acc_text="#5fe0b0", on_acc="#0a120e",
                   # 2026-12-24：原来 ok==acc(#34d399)、chart_down==acc2(#a3e635)，
                   # 深色森林的 5 枚色点实际只剩两种绿。
                   ok="#7ee787", err="#fb7185", warn="#facc15",
                   chart_down="#84cc16", chart_4="#fbbf24")),
    dict(id="rose", name="玫瑰",
         light=dict(bg="#fdf5f7", side="#ffffff", card="#ffffff", text="#2b1620",
                    muted="#8a6a76", line="#f2dfe5", hover="#fbebef",
                    acc="#e11d48", acc2="#a855f7", acc_text="#be123c", on_acc="#ffffff",
                    ok="#0f766e", err="#be123c", warn="#b45309",
                    chart_3="#2563eb", chart_down="#0d9488", chart_4="#f59e0b"),
         dark=dict(bg="#120e13", side="#181219", card="#1d151c", text="#efe4e9",
                   muted="#a58a96", line="#2c212a", hover="#261b23",
                   acc="#fb7185", acc2="#c084fc", acc_text="#fc93a2", on_acc="#120e13",
                   ok="#4ade80", err="#fda4af", warn="#fbbf24",
                   chart_3="#60a5fa", chart_down="#2dd4bf", chart_4="#fbbf24")),
    dict(id="solar", name="暖阳",
         light=dict(bg="#f7f2e9", side="#fffdf8", card="#fffdf8", text="#3b3026",
                    muted="#8e7f6c", line="#e9dfcd", hover="#f3ebdb",
                    acc="#e08a2e", acc2="#c2410c", acc_text="#bf6f1c", on_acc="#ffffff",
                    ok="#4d7c0f", err="#b91c1c", warn="#a16207",
                    chart_down="#5a9d3f", chart_4="#b45309"),
         dark=dict(bg="#17110a", side="#1e1610", card="#251b12", text="#f0e6d8",
                   muted="#a3907a", line="#3a2c1e", hover="#2c2116",
                   acc="#e8a04a", acc2="#f97316", acc_text="#f0b76a", on_acc="#17110a",
                   ok="#4ade80", err="#f87171", warn="#fbbf24",
                   chart_down="#86efac", chart_4="#fbbf24")),
    dict(id="steel", name="雾蓝",
         light=dict(bg="#eceff4", side="#ffffff", card="#ffffff", text="#1f2732",
                    muted="#69758a", line="#dbe2ea", hover="#e8edf4",
                    acc="#5470a8", acc2="#3f7fa0", acc_text="#415c8c", on_acc="#ffffff",
                    ok="#1b7f5a", err="#c24545", warn="#9a6b0b",
                    chart_down="#2e8f5e", chart_4="#b07d1a"),
         dark=dict(bg="#0e1319", side="#131a22", card="#18202a", text="#dfe6ef",
                   muted="#8593a5", line="#26313d", hover="#1e2833",
                   acc="#7f9bd1", acc2="#5fa8c9", acc_text="#9db4e0", on_acc="#0e1319",
                   ok="#34d399", err="#f87171", warn="#eab308",
                   chart_down="#5eead4", chart_4="#eab308")),
    dict(id="violet", name="紫罗兰",
         # 2026-12-24：第八套。原来 7 套摆在 4 列网格里，最后一行只有 3 张、右边空一格，
         # 读起来像「第 8 套没加载出来」。这里补的是色相空缺（285°），不是又一支蓝或绿：
         # 主紫 #7c3aed、辅品红 #c026d3，语义三色仍走青绿/红/橙，状态灯不跟主色变紫。
         light=dict(bg="#f7f4fd", side="#ffffff", card="#ffffff", text="#1f1832",
                    muted="#6f6486", line="#e7e2f5", hover="#f1ecfb",
                    acc="#7c3aed", acc2="#c026d3", acc_text="#6d28d9", on_acc="#ffffff",
                    ok="#0f766e", err="#be123c", warn="#b45309",
                    chart_3="#0ea5e9", chart_down="#16a34a", chart_4="#f59e0b"),
         dark=dict(bg="#100c18", side="#161020", card="#1b1426", text="#eae4f5",
                   muted="#9d92b5", line="#2c2440", hover="#241b33",
                   acc="#a78bfa", acc2="#e879f9", acc_text="#bda6fb", on_acc="#100c18",
                   ok="#34d399", err="#fb7185", warn="#fbbf24",
                   chart_3="#38bdf8", chart_down="#86efac", chart_4="#fbbf24")),
    dict(id="ocean", name="海盐",
         light=dict(bg="#eef6f7", side="#ffffff", card="#ffffff", text="#12303a",
                    muted="#5b7f8a", line="#d7e6ea", hover="#e5f0f3",
                    acc="#0f9db8", acc2="#0d9488", acc_text="#0a7f97", on_acc="#ffffff",
                    ok="#0f766e", err="#be3b4a", warn="#a16207",
                    chart_down="#1f9d61", chart_4="#d98b1f"),
         dark=dict(bg="#061417", side="#0a1c20", card="#0d2429", text="#d9eef2",
                   muted="#7fa3ab", line="#17363d", hover="#103038",
                   acc="#22b8d4", acc2="#2dd4bf", acc_text="#4ecfe6", on_acc="#061417",
                   ok="#34d399", err="#fb7185", warn="#fbbf24",
                   chart_down="#67e8f9", chart_4="#fbbf24")),
]


def rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t):
    """把 b 按 t 的比例混进 a，返回不透明 hex（老内核对 rgba 更挑）。"""
    ra, rb = rgb(a), rgb(b)
    return "#%02x%02x%02x" % tuple(round(x * (1 - t) + y * t) for x, y in zip(ra, rb))


def alpha(h, a):
    r, g, b = rgb(h)
    return "rgba(%d,%d,%d,%s)" % (r, g, b, a)


def luminance(h):
    def f(c):
        c /= 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = rgb(h)
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)


def contrast(a, b):
    la, lb = luminance(a), luminance(b)
    if la < lb:
        la, lb = lb, la
    return (la + 0.05) / (lb + 0.05)


def ensure_contrast(fg, bgs, target=4.6, toward=None):
    """把前景色朝 toward 逐步推，直到在所有底色上都过 WCAG AA。

    手写 7 套配色时，浅色方案的 muted 小字普遍只有 3.5～4.4:1；逐套手调
    既容易漏，新增配色又会重犯。交给生成器算，颜色仍沿原本色相走。
    """
    toward = toward or fg
    cur = fg
    for _ in range(80):
        if all(contrast(cur, bg) >= target for bg in bgs):
            break
        cur = mix(cur, toward, .04)
    return cur


def button_color(acc, on_acc):
    """实心品牌面（主按钮 / 图标底）的专用色，保证上面的文字达标。

    品牌主色本身要兼顾边框、图表与渐变，不能为了按钮文字一味压暗；所以
    拆出 --acc-btn / --acc2-btn 这一层，视觉仍是同一色相。
    """
    toward = "#000000" if luminance(on_acc) > .5 else "#ffffff"
    cur = acc
    for _ in range(80):
        if contrast(cur, on_acc) >= 4.6:
            break
        cur = mix(cur, toward, .04)
    return cur


def tokens(s, mode):
    dark = mode == "dark"
    soft_t = .17 if dark else .11
    # 先把「文字其实坐在上面」的面算出来，再据此校正文字色。以前只对
    # bg / card / side 三块做校正，于是悬停底、斑马纹、代码底、玻璃面板、
    # 品牌浅底、语义浅底上的小字全都掉到 4.0～4.4——正是「换主题后可读性变差」
    # 的手感来源。顺序反了（先定色再算面）就会漏。
    acc_soft = mix(s["bg"], s["acc"], soft_t)
    ok_soft = mix(s["bg"], s["ok"], soft_t)
    err_soft = mix(s["bg"], s["err"], soft_t)
    warn_soft = mix(s["bg"], s["warn"], soft_t)
    zebra = mix(s["card"], s["hover"], .55)
    code_bg = mix(s["bg"], s["hover"], .7)
    # 悬浮玻璃面板：亮色 .82 白压环境底纹，暗色 .10 白层把面板提亮一档。
    glass = mix(s["bg"], "#ffffff", .10 if dark else .82)
    # 玻璃顶上还有一层 --glass-hi 高光（暗色 .11 / 亮色 .85 白），导航文字正好
    # 落在这一带；只算 --glass 会低估实际底色，暗色侧栏实测掉到 3.9:1。
    glass_hi = mix(glass, "#ffffff", .11 if dark else .85)
    text_surfaces = [s["bg"], s["card"], s["side"], s["hover"], zebra, code_bg,
                     glass, glass_hi, acc_soft, ok_soft, err_soft, warn_soft]
    # 目标留 0.15 余量：上面的「面」是算出来的近似值，真实渲染还有底纹与
    # 渐变叠加，卡在 4.5 上会有一半个组合在浏览器里掉到 4.4。
    muted = ensure_contrast(s["muted"], text_surfaces, target=4.65, toward=s["text"])
    acc_text = ensure_contrast(s["acc_text"], [s["bg"], s["card"], s["side"], acc_soft],
                              target=4.65, toward=s["text"])
    ok = ensure_contrast(s["ok"], [s["bg"], s["card"], s["side"], ok_soft],
                         target=4.65, toward=s["text"])
    err = ensure_contrast(s["err"], [s["bg"], s["card"], s["side"], err_soft],
                          target=4.65, toward=s["text"])
    warn = ensure_contrast(s["warn"], [s["bg"], s["card"], s["side"], warn_soft],
                           target=4.65, toward=s["text"])
    surfaces = {
        "--bg": s["bg"], "--side": s["side"], "--card": s["card"],
        "--text": s["text"], "--muted": muted,
        # 三级文字（DPP §7.4：只有图标、占位、单位这类附属信息用它）。
        # 之前只在使用处写 var(--text-2)，从来没有定义——声明无效等于继承父色，
        # 该弱的地方反而不弱。定义成 muted，语义「比正文弱一档」，不再另造一档灰度。
        "--text-2": muted,
        "--line": s["line"], "--hover": s["hover"],
    }
    brand = {
        "--acc": s["acc"], "--acc2": s["acc2"],
        "--acc-soft": acc_soft,
        "--acc-text": acc_text, "--on-acc": s["on_acc"],
        "--acc-btn": button_color(s["acc"], s["on_acc"]),
        "--acc2-btn": button_color(s["acc2"], s["on_acc"]),
    }
    # 语义色的 soft 底跟随本方案的背景，而不是所有方案共用一块固定浅灰。
    semantic = {
        "--ok": ok, "--ok-soft": ok_soft,
        "--err": err, "--err-soft": err_soft,
        "--warn": warn, "--warn-soft": warn_soft,
    }
    ink = (0, 0, 0) if dark else (16, 24, 40)
    sh = "rgba(%d,%d,%d," % ink
    ar, ag, ab = rgb(s["acc"])
    charts = {
        "--chart-up": s["acc"], "--chart-down": s["chart_down"],
        "--chart-3": s.get("chart_3", s["acc2"]), "--chart-4": s["chart_4"], "--chart-5": s["ok"],
        "--grid": "rgba(255,255,255,.07)" if dark else alpha(s["text"], .075),
    }
    depth = {
        "--shadow-sm": "0 1px 2px " + sh + (".4)" if dark else ".05)"),
        "--shadow": ("0 1px 2px " + sh + (".35)" if dark else ".04)") +
                     ",0 12px 30px -16px " + sh + (".7)" if dark else ".20)")),
        "--shadow-lg": "0 30px 70px -28px " + sh + (".85)" if dark else ".34)"),
        # 景深三层：静止 / 悬浮 / 浮层。悬浮层带主色染色，换配色时一起变。
        "--elev-0": "0 1px 2px " + sh + (".4)" if dark else ".05)"),
        "--elev-1": ("0 1px 2px " + sh + (".35)" if dark else ".04)") +
                     ",0 10px 26px -14px " + sh + (".55)" if dark else ".20)")),
        "--elev-2": ("0 2px 5px " + sh + (".45)" if dark else ".07)") +
                     ",0 20px 42px -20px rgba(%d,%d,%d,.30)" % (ar, ag, ab)),
        # 亮色：白玻璃压在彩色环境底纹上；暗色：半透明白层让面板比背景亮一档，
        # 否则 --glass 取 bg 自身的半透明，等于和背景同色，磨砂完全看不出来。
        "--glass": "rgba(255,255,255,.10)" if dark else "rgba(255,255,255,.82)",
        # 悬浮玻璃面板专用：描边 / 顶部高光 / 带主色晕的浮起阴影。
        # 亮色用 .82 白玻璃：面板里有 11px 分组标题和 12.5px 状态文字，
        # 再透一点就会掉到 WCAG AA 以下。暗色反过来用 .10 白层把面板提亮，
        # 取 bg 自身的半透明会跟背景同色，磨砂等于没做。
        "--glass-edge": alpha(s["text"], .12) if dark else alpha(s["text"], .10),
        "--glass-hi": "rgba(255,255,255,.11)" if dark else "rgba(255,255,255,.85)",
        "--float-shadow": ("0 1px 2px " + sh + (".45)" if dark else ".07)") +
                          ",0 12px 26px -8px " + sh + (".62)" if dark else ".16)") +
                          ",0 30px 60px -26px " + sh + (".72)" if dark else ".26)") +
                          ",0 48px 110px -58px rgba(%d,%d,%d,.45)" % (ar, ag, ab)),
        "--mask": "rgba(0,0,0,.58)" if dark else "rgba(15,20,28,.44)",
        "--glow": "0 10px 24px -10px rgba(%d,%d,%d,.55)" % (ar, ag, ab),
        "--tint": "rgba(%d,%d,%d,.08)" % (ar, ag, ab),
        "--focus": "rgba(%d,%d,%d,.45)" % (ar, ag, ab),
    }
    extras = {
        # 代码块 / 表格斑马纹：与上面校正文字色时用的是同一组值，别再算一遍
        # （两边各算一次，日后改系数就会出现「校正的是 A、实际用的是 B」）。
        "--code-bg": code_bg,
        "--zebra": zebra,
    }
    out = {}
    for d in (surfaces, brand, semantic, charts, depth, extras):
        out.update(d)
    return out


def css_block():
    lines = [BEGIN, "", "/* 四层令牌：表面 / 品牌 / 语义 / 图表与景深。每个组合都由",
             "   tokens() 展开同一组变量，集合完全一致（Go 守卫逐项比）。 */"]
    # 兜底：scheme 不合法时仍有一套完整变量，避免整页没有样式。
    for mode in ("light", "dark"):
        base = SCHEMES[0][mode]
        decl = "".join("%s:%s;" % (k, v) for k, v in tokens(base, mode).items())
        # 必须限定在 html 上：`[data-mode]` 这个属性名同时被外观切换按钮占用
        # （<button data-mode="dark">），不限定作用域时整块令牌会漏到按钮子树上，
        # 亮色模式里「暗色」那个按钮会拿到暗色的 --muted，字几乎看不见。
        lines.append('html[data-mode="%s"]{%s}' % (mode, decl))
    lines.append("")
    for sc in SCHEMES:
        lines.append("/* --- %s %s --- */" % (sc["id"], sc["name"]))
        for mode in ("light", "dark"):
            decl = "".join("%s:%s;" % (k, v) for k, v in tokens(sc[mode], mode).items())
            lines.append('html[data-mode="%s"][data-scheme="%s"]{%s}' % (mode, sc["id"], decl))
        lines.append("")
    lines += [
        "/* 密度与圆角是第三、第四根轴；形状本身归皮肤，这里只给乘数。 */",
        ":root{--dens-f:1;--shape-f:1;--dens-font:14px}",
        'html[data-density="compact"]{--dens-f:.82;--dens-font:13px}',
        'html[data-density="comfortable"]{--dens-f:1.18;--dens-font:14px}',
        'html[data-radius="sharp"]{--shape-f:.6}',
        'html[data-radius="soft"]{--shape-f:1.32}',
        "", END,
    ]
    return "\n".join(lines)


def render(current):
    block = css_block()
    if BEGIN in current and END in current:
        head, rest = current.split(BEGIN, 1)
        _, tail = rest.split(END, 1)
        return head + block + tail
    # 首次迁移：把旧的手写主题段落整体换掉。
    start = current.find("/* ============ 主题：亮暗（mode）× 色彩方案（scheme） ============")
    stop = current.find("/* ============ 基础 ============ */")
    if start < 0 or stop < 0 or stop <= start:
        raise SystemExit("找不到旧主题段落边界，拒绝猜测着改 index.html")
    return current[:start] + block + "\n\n" + current[stop:]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--stdout", action="store_true", help="只打印生成的 CSS 块")
    ap.add_argument("--check", action="store_true", help="检查 index.html 是否已同步")
    args = ap.parse_args()
    if args.stdout:
        sys.stdout.write(css_block())
        return 0
    cur = INDEX.read_text(encoding="utf-8")
    want = render(cur)
    if args.check:
        if want != cur:
            print("index.html 的主题令牌块与生成器不一致，请跑 python3 deploy/build-theme.py")
            return 1
        print("主题令牌块已同步：%d 组合 / 四层令牌" % (len(SCHEMES) * 2))
        return 0
    if want != cur:
        INDEX.write_text(want, encoding="utf-8")
        print("已重建 index.html 主题令牌块（%d 组合）" % (len(SCHEMES) * 2))
    else:
        print("主题令牌块无变化")
    return 0


if __name__ == "__main__":
    sys.exit(main())
