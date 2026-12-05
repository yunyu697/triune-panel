#!/usr/bin/env python3
"""把 tokens/shape.json 的形状语义写进 base(:root) 与各套皮肤，并校验一致。

用法：
    python3 design/v2/scripts/build-shape.py            # 写入
    python3 design/v2/scripts/build-shape.py --check    # 只校验

块标记：/* SHAPE:BEGIN */ … /* SHAPE:END */
"""
import json
import re
import sys
from pathlib import Path

V2 = Path(__file__).resolve().parent.parent
ROOT = V2.parent.parent
INDEX = ROOT / "internal/webui/index.html"
SKINS = {s: V2 / "skins" / f"{s}.css" for s in ("hig", "m3", "ant")}
B, E = "/* SHAPE:BEGIN */", "/* SHAPE:END */"


def block(spec: dict) -> str:
    def px(v):
        return "999px" if v == 999 else f"{v}px"
    return (f"--shape-nav:{px(spec['nav'])};--shape-btn:{px(spec['btn'])};"
            f"--shape-input:{px(spec['input'])};--shape-chip:{px(spec['chip'])};"
            f"--shape-card:{px(spec['card'])};--shape-dialog:{px(spec['dialog'])};"
            f"--shape-panel:{px(spec['panel'])};"
            f"--sh-nav-h:{spec['navH']}px;--sh-btn-h:{spec['btnH']}px;--sh-input-h:{spec['inputH']}px;"
            f"--sh-pad-card:{spec['padCard']}px;--sh-gap-card:{spec['gapCard']}px;"
            f"--st-side-w:{spec['structure']['sideW']}px;--st-bar-h:{spec['structure']['barH']}px;"
            f"--st-bar-r:{spec['structure']['barR']}px;"
            f"--st-nav-r:{spec['structure'].get('navR', spec['nav'])}px;"
            f"--st-ind-r:{spec['structure'].get('indR', 0)}px;")


def splice(text: str, body: str) -> str:
    if B not in text:
        raise SystemExit("✗ 找不到 SHAPE:BEGIN 标记")
    return re.sub(re.escape(B) + r".*?" + re.escape(E),
                  f"{B}\n  {body}\n{E}", text, count=1, flags=re.S)


def main() -> None:
    spec = json.loads((V2 / "tokens/shape.json").read_text(encoding="utf-8"))["shapes"]
    check = "--check" in sys.argv
    targets = [(INDEX, spec["base"], None),
               (SKINS["hig"], spec["hig"], "hig"),
               (SKINS["m3"], spec["m3"], "m3"),
               (SKINS["ant"], spec["ant"], "ant")]
    bad = 0
    for path, s, skin in targets:
        text = path.read_text(encoding="utf-8")
        body = block(s) if skin is None else f'html[data-skin="{skin}"]{{\n  {block(s)}\n}}'
        want = splice(text, body)
        if check:
            if text != want:
                print(f"✗ {path.name} 与 shape.json 不一致，跑一次 build-shape.py")
                bad += 1
        else:
            path.write_text(want, encoding="utf-8")
    if check:
        sys.exit(1 if bad else 0)
    print("✓ 形状语义已写入 base / hig / m3 / ant")


if __name__ == "__main__":
    main()
