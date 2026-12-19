#!/usr/bin/env python3
"""上游 @cn 条目漂移巡检。

背景（KL-14）：系统直连清单是人工维护的白名单，上游新增的系统服务域名
不会自动跟进；漏一条的表现是「检查更新转圈 / 登录被判异地 / 商店加载不出」，
而配置与日志都干净。

这个脚本只负责「报差集」，不自动改代码：哪些域名算系统服务（更新 / 激活 /
认证）必须人判断，整类放开会把 iCloud、Office 内容一起拉成直连。

用法：
    python3 deploy/check-cn-drift.py            # 联网拉上游名单
    python3 deploy/check-cn-drift.py --json     # 机器可读
    python3 deploy/check-cn-drift.py --offline dir/  # 用本地名单文件（apple/microsoft）

退出码：默认恒为 0（只报告）；加 --strict 时有未覆盖条目返回 1。
"""

import argparse
import json
import re
import sys
import urllib.request
from pathlib import Path

UPSTREAM = (
    "https://raw.githubusercontent.com/v2fly/domain-list-community/master/data/{}"
)
SOURCES = ("apple", "microsoft")
ROOT = Path(__file__).resolve().parent.parent
SYSTEMRULES = ROOT / "internal" / "api" / "systemrules.go"
ALLOW = ROOT / "deploy" / "cn-drift-allow.txt"

# 只认 @cn 标记；带 # 注释的行也收（例：`dcg.microsoft.com @cn #2105`）
CN_LINE = re.compile(r"^([^\s#]+)\s+@cn\b")
# 面板侧：DOMAIN,host,DIRECT / DOMAIN-SUFFIX,suffix,DIRECT
GO_RULE = re.compile(r'"(DOMAIN|DOMAIN-SUFFIX),([A-Za-z0-9._*-]+),DIRECT"')


def fetch(name, offline):
    if offline:
        p = Path(offline) / name
        if not p.exists():
            sys.exit("离线模式缺少名单文件：%s" % p)
        return p.read_text(encoding="utf-8")
    with urllib.request.urlopen(UPSTREAM.format(name), timeout=30) as r:
        return r.read().decode("utf-8")


def upstream_cn(text):
    """返回 [(kind, host)]，kind 为 exact / suffix。"""
    out = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        m = CN_LINE.match(line)
        if not m:
            continue
        host = m.group(1).strip().lower()
        if host.startswith("full:"):
            out.append(("exact", host[5:]))
        elif host.startswith("domain:"):
            out.append(("suffix", host[7:]))
        else:
            out.append(("suffix", host))
    return out


def panel_rules(path=SYSTEMRULES):
    exact, suffix = set(), set()
    text = path.read_text(encoding="utf-8")
    for kind, host in GO_RULE.findall(text):
        if kind == "DOMAIN":
            exact.add(host.lower())
        else:
            suffix.add(host.lower())
    return exact, suffix


def load_allow(path=ALLOW):
    """已按准入判据排除的域名：host -> 原因。"""
    out = {}
    if not path.exists():
        return out
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.split("#", 1)
        host = line[0].strip().lower()
        if not host:
            continue
        out[host] = line[1].strip() if len(line) > 1 else ""
    return out


def covered(kind, host, exact, suffix):
    if host in exact:
        return True
    if host in suffix:
        return True
    # 上游 full 型主机被面板的后缀规则覆盖也算覆盖（后缀比精确更宽）
    for s in suffix:
        if host == s or host.endswith("." + s):
            return True
    return False


# 系统服务（更新 / 激活 / 认证 / 推送 / DNS / 天气）的判据关键字。
# 不在这个名单里的 @cn 条目多半是品牌站、官网、商店广告或内容服务，
# 它们本就不该进系统直连清单——整类放开是 v2.0.8 已否掉的越权做法。
SYSTEM_HINTS = (
    "windowsupdate", "update.microsoft", "activation", "licensing", "delivery.mp",
    "mp.microsoft.com", "storeedge", "microsoftonline",
    "msftauth", "msauth", "login.", "account.", "mesu", "swcatalog", "swscan",
    "swcdn", "swdist", "swdownload", "ocsp", "apple-dns", "appledns",
    "guzzoni", "siri", "init.", "push.", "weather-data", "weather-map",
    "weatherkit", "ncsi", "connecttest", "time.", "ntp",
)


def system_like(host):
    for h in SYSTEM_HINTS:
        if h in host:
            return h
    return ""


def guess_class(source, host):
    if source == "apple":
        return "apple-*"
    if any(k in host for k in ("windowsupdate", "delivery.mp", "mp.microsoft.com", "storeedge")):
        return "win-update"
    return "ms-login"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--strict", action="store_true")
    ap.add_argument("--offline", metavar="DIR", help="用本地名单目录（含 apple / microsoft 文件）")
    args = ap.parse_args()

    exact, suffix = panel_rules()
    allow = load_allow()
    report = {}
    missing = []
    total_cn = 0
    for src in SOURCES:
        items = upstream_cn(fetch(src, args.offline))
        total_cn += len(items)
        rows = []
        for kind, host in items:
            ok = covered(kind, host, exact, suffix)
            rows.append({"kind": kind, "host": host, "covered": ok,
                         "class": guess_class(src, host), "hint": system_like(host)})
            if not ok:
                missing.append({"source": src, **rows[-1]})
        report[src] = rows

    # 分桶：不像系统服务的 @cn 条目（品牌站 / 官网 / 商店广告 / 内容）不算缺口
    allowed = [m for m in missing if m["host"] in allow]
    missing = [m for m in missing if m["host"] not in allow]
    system_missing = [m for m in missing if m["hint"]]
    other_missing = [m for m in missing if not m["hint"]]

    if args.json:
        print(json.dumps({
            "upstream_cn_total": total_cn,
            "panel_exact": len(exact),
            "panel_suffix": len(suffix),
            "missing_system_like": system_missing,
            "missing_other": other_missing,
            "excluded_by_allow": [{"host": m["host"], "reason": allow[m["host"]]} for m in allowed],
        }, ensure_ascii=False, indent=2))
    else:
        print("上游 @cn 条目：%d 条（apple / microsoft）" % total_cn)
        print("面板系统直连清单：精确 %d 条、后缀 %d 条" % (len(exact), len(suffix)))
        print("已覆盖：%d 条" % (total_cn - len(missing)))
        if not system_missing:
            print("疑似系统服务但未覆盖：0 条。")
        else:
            print("疑似系统服务但未覆盖：%d 条（这些才是缺口，逐条判断后加成对应类的 Rules）"
                  % len(system_missing))
            for m in system_missing:
                print("  [%s] %-40s %-6s 命中 %-16s 建议归属：%s"
                      % (m["source"], m["host"], m["kind"], m["hint"], m["class"]))
        print("不像系统服务、未覆盖：%d 条（品牌站 / 官网 / 商店广告 / 内容，不处理）"
              % len(other_missing))
        if allowed:
            print("按准入判据主动排除：%d 条（见 deploy/cn-drift-allow.txt）" % len(allowed))
            for m in allowed:
                print("  %-40s %s" % (m["host"], allow[m["host"]]))

    if args.strict and system_missing:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
