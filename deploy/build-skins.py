#!/usr/bin/env python3
"""把设计稿的皮肤层并入 index.html。

镜像 deploy/build-theme.py 的做法：源文件只有一份（design/v2/skins/*.css），
这里把它整段写进 index.html 的 /* SKINS:BEGIN */ … /* SKINS:END */ 标记之间。
皮肤层只允许改形状/材质，色值一律取自主题令牌，这条由 design/v2 的验收脚本
（node scripts/verify.mjs，静态检查禁止颜色字面量）把关。

用法：python3 deploy/build-skins.py          # 写入
      python3 deploy/build-skins.py --check  # 只校验是否与源一致（CI 用）
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TARGET = ROOT / "internal/webui/index.html"
SKINS = [("默认 Triune v3", ROOT / "design/v2/skins/base.css"),
         ("Apple HIG", ROOT / "design/v2/skins/hig.css"),
         ("Material 3", ROOT / "design/v2/skins/m3.css"),
         ("Ant Design", ROOT / "design/v2/skins/ant.css"),
         ("结构层 三套骨架", ROOT / "design/v2/skins/structure.css")]
BEGIN = "/* SKINS:BEGIN"
END = "/* SKINS:END */"


def render() -> str:
    parts = [BEGIN + " 由 deploy/build-skins.py 生成，勿手改；源文件 design/v2/skins/*.css */"]
    for name, path in SKINS:
        if not path.exists():
            sys.exit(f"✗ 缺少皮肤源文件 {path}")
        css = path.read_text(encoding="utf-8").strip("\n")
        parts.append(f"\n/* ===== {name} · 来自 {path.relative_to(ROOT)} ===== */\n{css}")
    parts.append("\n" + END)
    return "\n".join(parts)


def main() -> None:
    html = TARGET.read_text(encoding="utf-8")
    i, j = html.find(BEGIN), html.find(END)
    if i < 0 or j < i:
        sys.exit("✗ index.html 找不到 SKINS:BEGIN / SKINS:END 标记")
    body = render()
    new = html[:i] + body + html[j + len(END):]
    if "--check" in sys.argv:
        if new != html:
            sys.exit("✗ index.html 的皮肤块与 design/v2/skins 不一致，请跑 python3 deploy/build-skins.py")
        print("✓ 皮肤块与源文件一致")
        return
    TARGET.write_text(new, encoding="utf-8")
    kb = len(new.encode("utf-8")) // 1024
    print(f"✓ index.html 已并入皮肤层（{len(SKINS)} 套，{kb} KB）")


if __name__ == "__main__":
    main()
