#!/usr/bin/env bash
# 发布后校验：把每次发版完手工敲的那串检查固化成一条命令。
#
#   deploy/verify-release.sh v1.3.1
#
# 查的不是「资产名存在」——GitHub 抽风时（422/500/EOF）报了错的对象可能已经
# 建好了一部分，只列名字会漏掉「草稿没发布」「资产是旧的」这类半成品状态。
# 所以：元数据走匿名 API、索引走匿名 API（面板更新检查用的就是这条）、
# 五个资产全部下载下来与本地 dist/ 逐字节 cmp。
#
# 下载优先走用户实际用的 github.com/releases/download；刚上传完大文件时该
# 边缘节点会间歇返 504（92 字节 HTML），此时回退到 API 的 asset 通道，
# 仍然逐字节比对——只把「CDN 抽风」和「资产被替换/损坏」区分开。
# 元数据/资产请求在有 gh token 时用认证额度（匿名 60 次/小时很容易耗尽）；
# 匿名版本索引必须保持匿名，因为面板更新检查走的就是这条。
#
# 退出码（限流不能被当成发布事故，但也不能被当成通过）：
#   0  全部直证通过
#   1  有真失败，需要处理
#   2  有限流导致的未验证项（SKIP），过一会儿重跑即可；发布产物本身未必有问题
#
# 前置：刚跑完 release.sh，dist/ 或 deploy/ 里还留着那批二进制。
# 选项：
#   --repo O/R        仓库（默认从 git remote origin 推出来）
#   --no-download     跳过资产逐字节比对（快速 / 离线检查元数据）
#   --allow-dirty     工作区有改动时不算失败
set -euo pipefail

PROG="$(basename "$0")"
SELF_DIR="$(cd -P "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT="$(cd -P "$SELF_DIR/.." && pwd -P)"
cd "$ROOT"

die() { printf '✘ %s\n' "$*" >&2; exit 1; }
# 必须自己定义：macOS 有 /usr/bin/say（语音合成），漏定义时脚本不会报错、
# 只会把仓库名念出来；换到 Linux CI 就是 command not found + set -e 直接退出。
say() { printf '%s\n' "$*"; }
step() { printf '\n\033[1m→ %s\033[0m\n' "$*"; }
PASS=0
FAIL=0
# 因限流无法验证的项。既不算通过（假绿），也不算失败（会把一次正常发布误判成事故），
# 单独计数并让退出码变成 2，调用方据此决定「稍后重跑」而不是「去修发布」。
DEGRADED=0
ok() { printf '  \033[32mPASS\033[0m %s\n' "$*"; PASS=$((PASS + 1)); }
bad() { printf '  \033[31mFAIL\033[0m %s\n' "$*"; FAIL=$((FAIL + 1)); }
skip() { printf '  \033[33mSKIP\033[0m %s\n' "$*"; DEGRADED=$((DEGRADED + 1)); }
ck() {
  local name="$1" want="$2" got="$3"
  if [[ "$want" == "$got" ]]; then ok "$name"; else bad "$name  期望=[${want}] 实际=[${got}]"; fi
}

usage() {
  cat <<USAGE
用法: ${PROG} <版本> [选项]

  --repo O/R        仓库（默认从 git remote origin 推出来）
  --no-download     跳过资产逐字节比对
  --allow-dirty     工作区有改动时不算失败
  -h, --help        显示这段说明

示例: ${PROG} v1.3.1

退出码: 0 全部通过 / 1 有真失败 / 2 有因匿名限流未能验证的项（稍后重跑即可）
USAGE
  exit "${1:-0}"
}

VER=""
REPO=""
NO_DL=0
ALLOW_DIRTY=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help) usage 0 ;;
    --no-download) NO_DL=1; shift ;;
    --allow-dirty) ALLOW_DIRTY=1; shift ;;
    --repo) [[ -n "${2:-}" ]] || die "--repo 需要一个值"; REPO="$2"; shift 2 ;;
    -*) die "未知选项: $1" ;;
    *) [[ -z "$VER" ]] || die "多余的参数: $1"; VER="$1"; shift ;;
  esac
done
[[ -n "$VER" ]] || usage 2
# 版本规则以 deploy/check-version.sh 为唯一来源（CHANGELOG 的「单位数进位制」）。
# 这里不能再抄一份正则：规则一改就会变成「发版放行、发布校验拒绝」的错位。
bash "$SELF_DIR/check-version.sh" "$VER" >/dev/null || exit 1

step "预检依赖"
for c in curl python3 git cmp; do
  command -v "$c" >/dev/null 2>&1 || die "缺少 ${c}，先装上再跑"
done
ok "curl / python3 / git / cmp 齐备"

if [[ -z "$REPO" ]]; then
  ORIGIN="$(git remote get-url origin)" || die "读不到 git remote origin，用 --repo 指定"
  REPO="$(printf '%s' "$ORIGIN" | sed -E 's#^(https?://[^/]+/|git@[^:]+:)##; s#\.git$##')"
fi
[[ "$REPO" == */* ]] || die "推不出 owner/repo：${REPO}，用 --repo 指定"
API="https://api.github.com/repos/${REPO}"
UA="triune-panel-verify"
say "  仓库 ${REPO}"

TARGETS="$(sed -n 's/^TARGETS="\(.*\)"/\1/p' "$SELF_DIR/release.sh" | head -1)"
[[ -n "$TARGETS" ]] || die "从 deploy/release.sh 里解析不出 TARGETS"
# 两个安装脚本也是资产：只发二进制的话，「装 vX」的人得去 main 分支取脚本，
# 而脚本可能已经按新版资产名/参数改过。校验它们存在且与仓库这份逐字节一致。
EXPECT=(sha256sums.txt install.sh uninstall.sh)
# shellcheck disable=SC2086
for t in $TARGETS; do
  os="${t%/*}"; arch="${t#*/}"
  EXPECT+=("triune-panel-${os}-${arch}")
done
sorted() { printf '%s\n' "$@" | LC_ALL=C sort | tr '\n' ' '; }
WANT_ASSETS="$(sorted "${EXPECT[@]}")"

# GitHub 匿名 API 只有 60 次/小时：连续发版/校验很容易撞 403，脚本会把限流
# 误报成「草稿 Release」。元数据与资产下载能用 gh token 就用（认证 5000/h）；
# 但**匿名版本索引必须保持匿名**——面板更新检查走的就是这条，带 token 会
# 掩盖「匿名看不到」的真实故障。所以 get 带认证、get_anon 一律不带。
AUTH_TOKEN=""
if command -v gh >/dev/null 2>&1; then
  AUTH_TOKEN="$(gh auth token 2>/dev/null || true)"
fi
# 所有请求都设超时：release 刚传完时 CDN 偶尔把连接挂住，没有 --max-time
# 会一直卡着不返回（看着像「CI 挂了」）。
CURL_OPTS=(-fsSL --connect-timeout 15 --max-time 300 --retry 3 --retry-delay 2 -A "$UA")
get() {
  if [[ -n "$AUTH_TOKEN" ]]; then
    curl "${CURL_OPTS[@]}" -H "Authorization: Bearer ${AUTH_TOKEN}" "$@"
  else
    curl "${CURL_OPTS[@]}" "$@"
  fi
}
get_anon() { curl "${CURL_OPTS[@]}" "$@"; }

# 区分「被限流」与「真故障」。只认响应头 x-ratelimit-remaining: 0：
# 403/429 也可能是代理或权限问题，拿状态码当限流会让真故障被降级放过，
# 这正是「skip 等于假绿」的老路。`/rate_limit` 端点自身不消耗配额。
# 结果缓存一次，避免多处调用重复探测。
RATE_PROBE=""
rate_limited() {
  if [[ -z "$RATE_PROBE" ]]; then
    local hdr rem
    # 不用 CURL_OPTS：里面的 -f 会在 4xx 时不吐响应头，正好丢掉的就是要看的东西。
    hdr="$(curl -sS -D - -o /dev/null --connect-timeout 15 --max-time 30 -A "$UA" \
      "https://api.github.com/rate_limit" 2>/dev/null || true)"
    rem="$(printf '%s' "$hdr" | tr -d '\r' | awk 'tolower($1)=="x-ratelimit-remaining:"{print $2; exit}')"
    if [[ "$rem" == "0" ]]; then RATE_PROBE=yes; else RATE_PROBE=no; fi
  fi
  [[ "$RATE_PROBE" == "yes" ]]
}

step "Release 元数据"
if ! META="$(get "$API/releases/tags/$VER" 2>/dev/null)"; then
  # 连元数据都拿不到时没法往下走，但要分清「限流」与「真是草的」——
  # 前者稍后重跑就好，后者才需要补 Release。混在一起会让人去修一个不存在的问题。
  if rate_limited; then
    bad "拿不到 ${VER} 的 Release，且 API 配额已耗尽（remaining=0）：无法判断是草稿还是限流"
    printf '  配额重置后重跑本脚本即可。查配额：curl -s https://api.github.com/rate_limit\n' >&2
    exit 2
  fi
  bad "拿不到 ${VER} 的 Release"
  cat >&2 <<HINT
  /releases/tags/<tag> 对草稿返 404 —— 很可能是上一轮 gh release create
  报错后留下了一个 draft；也可能是匿名 API 撞了 403 限流（60 次/小时，
  连续发版/校验很容易耗尽），此时不是发布失败。先查远端真实状态再决定是否重试：
    gh release view ${VER} --json isDraft,assets
    gh api repos/${REPO}/releases --paginate -q '.[]|select(.tag_name=="${VER}")'
HINT
  exit 1
fi
PARSED="$(printf '%s' "$META" | python3 -c '
import json, sys
d = json.load(sys.stdin)
a = d.get("assets", [])
# tab 是 IFS 空白字符：bash 的 read 会把连续分隔符合并，中间的空列会让
# 后面的字段整体错位（曾经把 asset id 列表读进「坏资产」里）。空值一律
# 用 "-" 占位，读完再还原。
nz = lambda s: s if s else "-"
print("\t".join([
    str(bool(d.get("draft"))).lower(),
    str(bool(d.get("prerelease"))).lower(),
    nz(",".join(x["name"] for x in a)),
    nz(",".join(x["name"] for x in a if x.get("state") != "uploaded" or x.get("size", 0) <= 0)),
    nz(",".join("%s:%s" % (x["name"], x["id"]) for x in a)),
]))
')" || die "解析 Release 元数据失败"
IFS=$'\t' read -r DRAFT PRE ASSET_NAMES BAD_ASSETS ASSET_IDS <<< "$PARSED"
if [[ "$ASSET_NAMES" == "-" ]]; then ASSET_NAMES=""; fi
if [[ "$BAD_ASSETS" == "-" ]]; then BAD_ASSETS=""; fi
if [[ "$ASSET_IDS" == "-" ]]; then ASSET_IDS=""; fi
ck "不是草稿" false "$DRAFT"
ck "不是预发布" false "$PRE"
# 一个资产都没有时 GOT_ASSETS 是空数组：bash 3.2 + set -u 下展开
# "${GOT_ASSETS[@]}" 会直接报 unbound variable，脚本挂在这里而不是打印
# FAIL——可这份检查的用途恰恰是发现「资产没传完」的半成品 Release。
# 按字符串判空走两条分支，别展开空数组。
if [[ -n "$ASSET_NAMES" ]]; then
  IFS=',' read -r -a GOT_ASSETS <<< "$ASSET_NAMES"
  ck "资产清单与 release.sh 的 TARGETS 一致" "$WANT_ASSETS" "$(sorted "${GOT_ASSETS[@]}")"
else
  ck "资产清单与 release.sh 的 TARGETS 一致" "$WANT_ASSETS" ""
fi
ck "所有资产都是 uploaded 且非空" "" "$BAD_ASSETS"

step "匿名版本索引（面板更新检查走的就是这条）"
# 匿名 403 是限流，不是发布失败。以前记 FAIL：结果是一次正常发布会因为「配额用完了」
# 报 5 项失败 + 退出码 1，被当成发布事故去查（2026-11-18 实际发生）。
# 但也不能记 PASS —— 面板更新走这条，没验就是没验。所以记 SKIP 并让退出码变 2。
# 更不能拿带 token 的结果冒充「匿名可见」：那会掩盖 v1.2.9 那种
# 「鉴权接口全正常、匿名列表整条漏掉」的真实故障。
IDX_DEGRADED=0
# 退出码不可靠：curl 8.14.1 上 `-f --retry 3` 撞 403 会往 stderr 报 (22)，
# 却仍退 0 且 stdout 为空（2026-12-19 实测）。只信内容：不是 JSON 数组就当没拿到，
# 否则空串会一路冲进 python3，变成一屏 traceback，把人往「脚本坏了」引。
# 判「内容是不是 JSON 数组」用 case，不要用 `printf | head -c 1 | grep`：
# 索引响应会随 release 数量长大（30 条已 300KB+），head 读 1 字节就退出，
# printf 后续写撞 SIGPIPE，pipefail 下整条管道返回 141 —— 明明拿到了列表，
# 却被判成「不可读」。这个坑只有列表长到一次 write 装不下时才发作。
IDX_RAW="$(get_anon "$API/releases?per_page=30" 2>/dev/null || true)"
case "$IDX_RAW" in
  \[*) IDX="$IDX_RAW" ;;
  *)
  if rate_limited; then
    skip "匿名版本列表不可读：匿名 API 已限流（x-ratelimit-remaining: 0），匿名可见性本轮未证"
    IDX_DEGRADED=1
  else
    bad "匿名版本列表不可读，且不是限流（网络或仓库状态问题，需要排查）"
  fi
  IDX="[]" ;;
esac
if [[ $IDX_DEGRADED -eq 1 ]]; then
  skip "匿名列表第一条 / 不为空 / 无残留草稿：因限流未验"
else
  IDX_INFO="$(printf '%s' "$IDX" | python3 -c '
import json, sys
rs = json.load(sys.stdin)
vis = [r["tag_name"] for r in rs if not r.get("draft")]
drafts = [r["tag_name"] for r in rs if r.get("draft")]
print("\t".join([vis[0] if vis else "-", str(len(vis)), ",".join(drafts) or "-"]))
')" || die "解析匿名版本列表失败"
IFS=$'\t' read -r FIRST N_VIS DRAFTS <<< "$IDX_INFO"
if [[ "$FIRST" == "-" ]]; then FIRST=""; fi
if [[ "$DRAFTS" == "-" ]]; then DRAFTS=""; fi
ck "匿名列表第一条就是 ${VER}" "$VER" "$FIRST"
if [[ "$N_VIS" -gt 0 ]]; then IDX_OK=true; else IDX_OK=false; fi
ck "匿名列表不为空" "true" "$IDX_OK"
ck "没有残留的草稿 Release" "" "$DRAFTS"
fi
LATEST_DEGRADED=0
# 同上一段：curl 的退出码在 403+--retry 下不可信，只看内容是不是 JSON 对象。
LATEST_RAW="$(get_anon "$API/releases/latest" 2>/dev/null || true)"
case "$LATEST_RAW" in
  \{*)
    LATEST="$(printf '%s' "$LATEST_RAW" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("tag_name",""))')" \
      || die "解析 /releases/latest 失败"
    ;;
  *)
    if rate_limited; then
      skip "/releases/latest 不可读：匿名 API 已限流，未证"
      LATEST_DEGRADED=1
    else
      bad "/releases/latest 不可读，且不是限流（需要排查）"
    fi
    LATEST=""
    ;;
esac
if [[ $LATEST_DEGRADED -eq 0 ]]; then
  ck "/releases/latest 指向 ${VER}" "$VER" "$LATEST"
fi

step "tag 与提交"
# 发版后 main 继续往前走是常态；重跑历史版本的校验不该因为 HEAD != tag 就假红。
# 该钉死的是「远端 tag 与本地 tag 指向同一提交」，HEAD 与 tag 的关系只作提示。
LOCAL_TAG_COMMIT=""
if git rev-parse -q --verify "refs/tags/$VER" >/dev/null; then
  LOCAL_TAG_COMMIT="$(git rev-parse "$VER^{commit}")"
  ok "本地存在 tag ${VER} 且能解引用到提交"
else
  bad "本地存在 tag ${VER}"
fi
REMOTE_COMMIT="$(git ls-remote origin "refs/tags/$VER" "refs/tags/$VER^{}" | awk '/\^\{\}$/{print $1}' | head -1)"
if [[ -z "$REMOTE_COMMIT" ]]; then
  REMOTE_COMMIT="$(git ls-remote origin "refs/tags/$VER" | awk '{print $1}' | head -1)"
fi
if [[ -n "$REMOTE_COMMIT" ]]; then RMT_OK=true; else RMT_OK=false; fi
ck "远端存在 tag ${VER}" "true" "$RMT_OK"
if [[ "$RMT_OK" == "true" && -n "$LOCAL_TAG_COMMIT" ]]; then
  ck "远端 tag 与本地 tag 指向同一提交" "$LOCAL_TAG_COMMIT" "$REMOTE_COMMIT"
fi
if [[ -n "$LOCAL_TAG_COMMIT" && "$(git rev-parse HEAD)" != "$LOCAL_TAG_COMMIT" ]]; then
  say "  · HEAD 已领先 tag（发版后又有提交），按 tag 提交校验"
fi

step "资产逐字节比对"
LOCAL_DIR=""
if [[ -f dist/sha256sums.txt ]]; then LOCAL_DIR="dist"
elif [[ -f deploy/sha256sums.txt ]]; then LOCAL_DIR="deploy"; fi
if [[ $NO_DL -eq 1 ]]; then
  printf '  SKIP --no-download：只核元数据，没比字节\n'
elif [[ -z "$LOCAL_DIR" ]]; then
  bad "dist/ 与 deploy/ 里都没有 sha256sums.txt，没法比对（发版产物被清掉了？）"
else
  TMP="$(mktemp -d "${TMPDIR:-/tmp}/triune-verify.XXXXXX")"
  trap 'rm -rf "$TMP"' EXIT
  say "  本地基准目录 ${LOCAL_DIR}/"
  step "本地基准自洽"
  # 远端与 dist/ 逐字节一致还不够：dist/ 可能被后来一次构建覆盖，而
  # sha256sums.txt 还是上一版的。用 python3 重算，不引入 shasum 依赖。
  if python3 - "$LOCAL_DIR" <<'PY'
import hashlib, os, sys
d = sys.argv[1]
try:
    lines = open(os.path.join(d, "sha256sums.txt"), encoding="utf-8").read().splitlines()
except OSError:
    sys.exit(1)
ok = bool(lines)
for line in lines:
    parts = line.strip().split(None, 1)
    if len(parts) != 2:
        ok = False
        continue
    want, name = parts[0].lower(), parts[1].lstrip("* ")
    try:
        with open(os.path.join(d, name), "rb") as f:
            got = hashlib.sha256(f.read()).hexdigest()
    except OSError:
        ok = False
        continue
    if got != want:
        ok = False
sys.exit(0 if ok else 1)
PY
  then
    ok "sha256sums.txt 与本地四份二进制一致"
  else
    bad "本地基准不自洽：sha256sums.txt 与 ${LOCAL_DIR}/ 里的二进制对不上"
  fi
  say "  · 下载通道：公开 URL 优先，失败时回退匿名 API（仍逐字节比对）"
  for name in "${EXPECT[@]}"; do
    local_file="${LOCAL_DIR}/${name}"
    if [[ ! -f "$local_file" ]]; then
      bad "${name}：本地文件不存在"
      continue
    fi
    url="https://github.com/${REPO}/releases/download/${VER}/${name}"
    if ! get_anon "$url" -o "$TMP/$name"; then
      # github.com/releases/download 的边缘节点对刚上传的资产会间歇返 504
      # （92 字节 HTML，同一 URL 重试时 200/504 随机）。换匿名 API 的 asset
      # 通道再取一次，依旧逐字节 cmp —— 只把「CDN 抽风」与「资产被替换/损坏」
      # 区分开，不因为换了通道就放宽校验。
      asset_id=""
      # shellcheck disable=SC2086
      for pair in $(printf '%s' "${ASSET_IDS:-}" | tr ',' ' '); do
        if [[ "${pair%%:*}" == "$name" ]]; then asset_id="${pair#*:}"; break; fi
      done
      if [[ -z "$asset_id" ]]; then
        bad "${name}：下载失败，且元数据里找不到 asset id"
        continue
      fi
      if ! get "$API/releases/assets/$asset_id" -H 'Accept: application/octet-stream' -o "$TMP/$name"; then
        bad "${name}：下载失败（公开 URL 与匿名 API 回退都失败）"
        continue
      fi
      say "  ↳ ${name}：公开下载节点异常，已改走匿名 API 通道"
    fi
    if cmp -s "$local_file" "$TMP/$name"; then
      ok "${name} 与远端一致"
    else
      bad "${name} 与远端字节不一致（发版中途补传过资产？）"
    fi
  done
fi

step "工作区"
if [[ -n "$(git status --porcelain)" ]]; then
  if [[ $ALLOW_DIRTY -eq 1 ]]; then
    printf '  SKIP 工作区有改动（--allow-dirty）\n'
  else
    ck "工作区干净" "" "$(git status --short | head -3 | tr '\n' ' ')"
  fi
else
  ok "工作区干净"
fi

printf '\n%d 项通过，%d 项失败，%d 项因限流未验\n' "$PASS" "$FAIL" "$DEGRADED"
if [[ "$FAIL" -gt 0 ]]; then
  cat >&2 <<HINT
注意：GitHub 报 422/500/EOF 时，那次请求可能已经生效了一部分。
先查远端真实状态（上面的草稿查询 / gh release view），再决定是补资产、
PATCH draft=false，还是补建 Release —— 盲目重跑 release.sh 会撞「tag 已存在」。
若失败项都是「下载失败」：只有公开 URL 与匿名 API 回退都取不到才需要怀疑
资产本身；单条通道异常通常是 CDN 抽风，换网络或稍后重试即可，不是发布失败。
HINT
  exit 1
fi
if [[ "$DEGRADED" -gt 0 ]]; then
  cat >&2 <<HINT
有 ${DEGRADED} 项因匿名 API 限流未验（通常是匿名版本索引与 /releases/latest）。
**这不是发布失败**：认证通道的元数据与资产逐字节比对已经通过。
但面板更新检查走匿名接口，「匿名可见性」确实还没证，别当成已验过。
配额重置后重跑即可：
  ./deploy/verify-release.sh ${VER}
查配额：curl -s https://api.github.com/rate_limit | grep -A2 '"core"'
HINT
  exit 2
fi
