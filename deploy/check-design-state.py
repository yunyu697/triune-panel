#!/usr/bin/env python3
"""按 DPP-1.1 第 5 节校验 design/parity.config.json。

第 5 节的硬性校验里，只有「state=active 时设计目录/文件/合同/报告必须存在」这一条
自带了状态前提。其余几条（规范已确认、选择器两侧齐全、gate.script 存在）在本脚本里
同样按状态分级：规范确认与映射只在 active / pending-adopt 是硬要求，
pending-baseline（有界面但还没有设计稿）的项目本来就无法确认规范，逼它填值只会
逼出一个假的 confirmed——那正是本规范要防的事。

退出码沿用规范第 6.5 节，不另定义：
  0  通过（active 合法，或状态本身不需要门禁）
  1  未达标（本脚本不测量，保留给审计程序）
  2  配置缺失或不合法 / 规范未确认

用法：
  check-design-state.py [项目根]
  check-design-state.py --json [项目根]
"""

import json
import os
import sys

STATES = ("active", "pending-adopt", "pending-baseline", "n/a")
NO_GATE_STATES = ("pending-baseline", "n/a")
STYLES = ("fluent2", "apple-hig", "material3", "ant-design", "project-existing")

UI_MARKERS = (
    "index.html",
    "app.css",
    "style.css",
    "src/App.vue",
    "src/App.jsx",
    "src/App.tsx",
    "frontend/index.html",
    "internal/webui/index.html",
    "public/index.html",
)


def fail(msg, problems, as_json, extra=None):
    if msg:
        problems.append(msg)
    if as_json:
        print(json.dumps({"ok": False, "problems": problems, **(extra or {})},
                         ensure_ascii=False, indent=2))
    else:
        for p in problems:
            print("  FAIL " + p)
        print("\n配置不合法（退出码 2）")
    return 2


def ok(msg, as_json, extra=None):
    if as_json:
        print(json.dumps({"ok": True, "problems": [], **(extra or {})},
                         ensure_ascii=False, indent=2))
    else:
        print("  PASS " + msg)
        print("\n通过（退出码 0）")
    return 0


def detect_ui(root):
    hits = [m for m in UI_MARKERS if os.path.isfile(os.path.join(root, m))]
    if hits:
        return hits
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames
                       if d not in (".git", "node_modules", "dist", "vendor", "design")]
        if any(f.endswith((".css", ".scss", ".vue", ".jsx", ".tsx")) for f in filenames):
            return [os.path.relpath(os.path.join(dirpath), root)]
    return []


def main(argv):
    as_json = "--json" in argv
    args = [a for a in argv if not a.startswith("--")]
    root = os.path.abspath(args[0]) if args else os.getcwd()
    cfg_path = os.path.join(root, "design", "parity.config.json")
    problems = []

    if not os.path.isfile(cfg_path):
        ui = detect_ui(root)
        if ui:
            return fail(
                "项目有界面（%s）但没有 design/parity.config.json：设计规范未确认，"
                "状态未登记。没有设计 HTML 就写 pending-baseline，不要拿当前界面当基准。"
                % ", ".join(ui[:3]), problems, as_json,
                {"state": None, "config": None})
        return ok("项目没有界面，无需设计门禁（若判断有误，请登记 n/a）", as_json,
                  {"state": "n/a", "config": None})

    try:
        with open(cfg_path, encoding="utf-8") as f:
            cfg = json.load(f)
    except Exception as e:  # noqa: BLE001
        return fail("design/parity.config.json 无法解析：%s" % e, problems, as_json)

    if not isinstance(cfg, dict):
        return fail("配置根节点必须是对象", problems, as_json)

    if cfg.get("schemaVersion") != 1:
        problems.append("schemaVersion 必须为 1，实际 %r" % cfg.get("schemaVersion"))

    state = cfg.get("state")
    if state not in STATES:
        problems.append("state 必须是 %s 之一，实际 %r" % ("/".join(STATES), state))

    # 规范确认只在真要动手做界面时才是硬要求。pending-baseline 的项目连设计稿
    # 都没有，逼它填 style.confirmed 只会逼人编一个假的——那正是本规范要防的。
    needs_style = state in ("active", "pending-adopt")
    style = cfg.get("style") or {}
    confirmed = (style.get("confirmed") or "").strip()
    if not confirmed:
        if needs_style:
            problems.append("state=%s 但 style.confirmed 为空：本次设计规范未确认，禁止开工"
                            % state)
    elif confirmed not in STYLES:
        problems.append("style.confirmed=%r 不在允许值 %s 内" % (confirmed, "/".join(STYLES)))
    if confirmed and not (style.get("confirmedWith") or "").strip():
        problems.append("style.confirmed 有值但缺少 confirmedWith（谁在什么时候确认的）")

    # selectors：active 必须有映射；其它状态允许为空，但只要写了就必须两侧齐全。
    sel = cfg.get("selectors")
    if sel is None:
        if state == "active":
            problems.append("selectors 必须是非空对象")
    elif not isinstance(sel, dict):
        problems.append("selectors 必须是对象")
    elif not sel and state == "active":
        problems.append("selectors 为空：每个设计元素都要有唯一应用映射")
    else:
        for k, v in sel.items():
            if not isinstance(v, dict):
                problems.append("selectors.%s 必须是对象" % k)
                continue
            for side in ("design", "app"):
                if not (v.get(side) or "").strip():
                    problems.append("selectors.%s 缺少 %s" % (k, side))

    # gate：active 必须能跑；其余状态可以尚未建立，但写了就得指到真文件。
    gate = cfg.get("gate") or {}
    script = (gate.get("script") or "").strip()
    if script and not os.path.isfile(os.path.join(root, script)):
        problems.append("gate.script 指向的文件不存在：%s" % script)
    elif state == "active" and not script:
        problems.append("state=active 但 gate.script 为空")

    if state in ("active", "pending-adopt"):
        design = cfg.get("design") or {}
        ddir = (design.get("dir") or "").strip()
        if not ddir:
            problems.append("state=%s 但没有 design.dir" % state)
        elif not os.path.isdir(os.path.join(root, ddir)):
            problems.append("设计目录不存在：%s" % ddir)
        files = design.get("files") or {}
        if not files:
            problems.append("state=%s 但 design.files 为空：每个皮肤都要有唯一设计文件" % state)
        for skin, rel in files.items():
            p = os.path.join(root, ddir, rel)
            if not os.path.isfile(p):
                problems.append("皮肤 %s 的设计文件不存在：%s" % (skin, os.path.join(ddir, rel)))
    if state == "active":
        arts = cfg.get("artifacts") or {}
        for key in ("contract", "report", "deviations"):
            rel = (arts.get(key) or "").strip()
            if not rel:
                problems.append("state=active 但 artifacts.%s 为空" % key)
            elif not os.path.isfile(os.path.join(root, rel)):
                problems.append("artifacts.%s 指向的文件不存在：%s" % (key, rel))

    if problems:
        return fail("", problems, as_json, {"state": state, "config": cfg_path})

    tail = ""
    if state in NO_GATE_STATES:
        tail = "（不跑设计门禁；设计定稿后改 %s 并补合同）" % ("pending-adopt" if state == "pending-baseline" else "active")
    return ok("design/parity.config.json 合法，state=%s，规范=%s%s"
              % (state, confirmed or "未确认", tail), as_json,
              {"state": state, "config": cfg_path})


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
