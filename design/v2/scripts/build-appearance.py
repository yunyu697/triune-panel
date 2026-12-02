#!/usr/bin/env python3
"""把 tokens 内联进 appearance.html 的两个标记块。

字形与数值都只有一份来源：
  - 颜色     tokens/schemes.json（7 套方案 × 亮暗，原版令牌）
  - 造型     tokens/appearance.json（图标 / 图表的皮肤旋钮）
  - M3 字形  tokens/icons-m3.json（Material Symbols fill1）
  - 描边字形 internal/webui/index.html 里对应的内联 svg（按行号锚定，取 <svg> 内层）

用法：python3 design/v2/scripts/build-appearance.py           # 写入
      python3 design/v2/scripts/build-appearance.py --check   # 只校验是否与源一致
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
V2 = ROOT / "design/v2"
HTML = V2 / "appearance.html"
SRC = ROOT / "internal/webui/index.html"

THEME_B = "/* THEME:BEGIN */"
THEME_E = "/* THEME:END */"
TOK_B = "/* SKINTOK:BEGIN */"
TOK_E = "/* SKINTOK:END */"
DATA_B = "/* DATA:BEGIN */"
DATA_E = "/* DATA:END */"

# 概念名 / 展示名 / 在 index.html 里按 data-ms 取第一处 / M3 字形名
ICONS = [
    ("search", "搜索", "search"),
    ("add", "新增", "add"),
    ("tune", "生成配置", "tune"),
    ("settings", "设置", "settings"),
    ("person_add", "新增用户", "person_add"),
    ("link", "外部节点", "link"),
    ("monitoring", "流量趋势", "monitoring"),
    ("dns", "入站", "dns"),
    ("restart", "刷新自检", "restart_alt"),
    ("verified", "已应用", "verified_user"),
    ("light", "亮色", "light_mode"),
    ("dark", "暗色", "dark_mode"),
    ("logout", "登出", "logout"),
    ("check", "对勾", "check"),
    ("menu", "菜单", "menu"),
]

KEEP = {
    "icons": ["--ico-sw", "--ico-cap", "--ico-join", "--ico-fill", "--ico-btn", "--ico-head"],
    "charts": ["--chart-lw", "--chart-spark-lw", "--chart-cap", "--chart-grid", "--chart-grid-op",
               "--chart-area", "--chart-point", "--chart-point-r", "--chart-donut-w",
               "--chart-donut-cap", "--chart-glow"],
}


def outline_by_line(ms_name: str) -> str:
    """按 data-ms 取第一个同名 svg 的描边路径（行号会被皮肤块注入打乱，不能用）。"""
    html = SRC.read_text(encoding="utf-8")
    m = re.search(r'<svg[^>]*data-ms="' + re.escape(ms_name) + r'"[^>]*>.*?</svg>', html, re.S)
    if not m:
        sys.exit(f"✗ index.html 里找不到 data-ms={ms_name} 的图标")
    line = m.group(0)
    # 真实应用里的 svg 已是「同构双组」：描边路径在 <g class="i-o"> 里
    m = re.search(r'<g class="i-o">(.*?)</g>', line)
    if m:
        return m.group(1)
    inner = re.search(r"<svg[^>]*>(.*)</svg>", line)
    if not inner:
        sys.exit(f"✗ 第 {line_no} 行取不到图标路径")
    return inner.group(1)


def theme_css(schemes: dict) -> str:
    out = []
    for key, bag in schemes["combos"].items():
        mode, scheme = key.split("/", 1)
        picks = {k: v for k, v in bag.items()
                 if k in ("--bg", "--card", "--text", "--muted", "--line", "--hover",
                          "--acc", "--acc-text", "--acc-soft", "--chart-up", "--chart-down",
                          "--chart-3", "--grid", "--shadow-sm", "--side")}
        body = "".join(f"{k}:{v};" for k, v in picks.items())
        out.append(f'html[data-mode="{mode}"][data-scheme="{scheme}"]{{{body}}}')
    return "\n".join(out)


def skintok_css(app: dict) -> str:
    out = []
    for skin, spec in app["icons"].items():
        body = "".join(f"{k}:{v};" for k, v in spec["tokens"].items() if k in KEEP["icons"])
        out.append(f'[data-skin="{skin}"]{{{body}}}')
    for skin, spec in app["charts"].items():
        body = "".join(f"{k}:{v};" for k, v in spec["tokens"].items() if k in KEEP["charts"])
        out.append(f'[data-skin="{skin}"]{{{body}}}')
    return "\n".join(out)


def data_js(app: dict, schemes: dict, m3: dict) -> str:
    icons = []
    for key, label, ms in ICONS:
        icons.append({"key": key, "name": label,
                      "outline": outline_by_line(ms),
                      "filled": m3["icons"][ms]})
    payload = {
        "schemes": [{"id": s["id"], "name": s.get("name", s["id"])} for s in schemes["schemes"]],
        "defaults": {"mode": "light", "scheme": "azure"},
        "skins": app["icons"],
        "charts": app["charts"],
        "icons": icons,
    }
    return "window.APPEARANCE = " + json.dumps(payload, ensure_ascii=False, indent=1) + ";"


def replace_block(text: str, begin: str, end: str, body: str) -> str:
    i, j = text.find(begin), text.find(end)
    if i < 0 or j < i:
        sys.exit(f"✗ appearance.html 找不到 {begin} / {end} 标记")
    return text[:i + len(begin)] + "\n" + body + "\n" + text[j:]


def main() -> None:
    app = json.loads((V2 / "tokens/appearance.json").read_text(encoding="utf-8"))
    schemes = json.loads((V2 / "tokens/schemes.json").read_text(encoding="utf-8"))
    m3 = json.loads((V2 / "tokens/icons-m3.json").read_text(encoding="utf-8"))
    html = HTML.read_text(encoding="utf-8")

    new = replace_block(html, THEME_B, THEME_E, theme_css(schemes))
    new = replace_block(new, TOK_B, TOK_E, skintok_css(app))
    new = replace_block(new, DATA_B, DATA_E, data_js(app, schemes, m3))

    if "--check" in sys.argv:
        if new != html:
            sys.exit("✗ appearance.html 与 tokens 不一致，请跑 python3 design/v2/scripts/build-appearance.py")
        print("✓ appearance.html 与 tokens 一致")
        return

    HTML.write_text(new, encoding="utf-8")
    print(f"✓ appearance.html 已重写（{len(new.encode('utf-8')) // 1024} KB，{len(ICONS)} 个图标）")


if __name__ == "__main__":
    main()
