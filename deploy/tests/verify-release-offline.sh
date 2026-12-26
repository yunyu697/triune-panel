#!/usr/bin/env bash
# verify-release.sh 的完全离线回归：桩掉 curl 和 git，自己造一个假仓库 + 假 dist。
# 不联网、不耗 GitHub API 配额、不需要真实 tag 或发布产物，因此可以直接进 CI。
#
# 钉住七件事：
#   A 公开下载 504 → 5 次 API 回退，校验全绿
#   E 公开下载正常 → 一次都不回退
#   B 回退通道返回坏字节 → 5 项「字节不一致」（回退不等于放宽校验）
#   C 去掉回退的变异版 → 5 项「下载失败」（回滚修复必须转红）
#   D 匿名版本索引被改成带 token → 桩直接拒绝（面板更新检查必须匿名）
#   F 匿名配额耗尽（remaining=0）→ 记 SKIP、退出码 2，不能报 5 项失败
#   G 索引读不到但配额没耗尽（真故障）→ 照样 5 项失败、退出码 1
#     （G 是给 F 上的锁：限流降级不能把真故障一起放过）
set -euo pipefail
SELF_DIR="$(cd -P "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT="$(cd -P "$SELF_DIR/../.." && pwd -P)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/triune-verify-offline.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
REPO="$TMP/repo"
mkdir -p "$REPO/deploy" "$REPO/dist" "$TMP/bin"
cp "$ROOT/deploy/verify-release.sh" "$ROOT/deploy/release.sh" "$ROOT/deploy/check-version.sh" "$REPO/deploy/"
export STUB_DIR="$TMP"
export STUB_SHA="1111111111111111111111111111111111111111"
# 这两个要 export：桩 curl 是被校验脚本拉起的子进程，普通赋值传不进去
export STUB_PUBLIC_OK=0 STUB_BAD=0 STUB_RATE_LIMIT=0
VER="v9.9.9"

# 造 4 份假二进制 + sha256sums.txt + 固定 API 响应，asset id 由脚本生成，
# 不硬编码任何真实 Release 的 id。
python3 - "$REPO" <<'PY'
import hashlib, json, os, re, sys
repo = sys.argv[1]
rel = open(os.path.join(repo, "deploy", "release.sh"), encoding="utf-8").read()
targets = re.search(r'^TARGETS="(.*)"', rel, re.M).group(1).split()
bins = ["triune-panel-%s-%s" % tuple(t.split("/")) for t in targets]
# 两个安装脚本也是资产：v3.7.5 起随 Release 一起发，校验器按 EXPECT 逐个比对，
# 桩里少造一个就会让每条用例都多出两个「缺资产」的失败，期望值全部失效。
scripts = ["install.sh", "uninstall.sh"]
names = ["sha256sums.txt"] + bins + scripts
for n in bins:
    with open(os.path.join(repo, "dist", n), "w", encoding="utf-8") as f:
        f.write("FAKE-BINARY-" + n)
for n in scripts:
    with open(os.path.join(repo, "dist", n), "w", encoding="utf-8") as f:
        f.write("FAKE-SCRIPT-" + n + "\n")
lines = []
for n in bins + scripts:
    p = os.path.join(repo, "dist", n)
    lines.append("%s  %s" % (hashlib.sha256(open(p, "rb").read()).hexdigest(), n))
open(os.path.join(repo, "dist", "sha256sums.txt"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
assets = [{"name": n, "id": i, "state": "uploaded",
           "size": os.path.getsize(os.path.join(repo, "dist", n))}
          for i, n in enumerate(names, 1)]
json.dump({"draft": False, "prerelease": False, "assets": assets},
          open(os.path.join(os.path.dirname(repo), "meta.json"), "w", encoding="utf-8"))
json.dump([{"tag_name": "v9.9.9", "draft": False}],
          open(os.path.join(os.path.dirname(repo), "index.json"), "w", encoding="utf-8"))
json.dump({"tag_name": "v9.9.9", "draft": False, "prerelease": False},
          open(os.path.join(os.path.dirname(repo), "latest.json"), "w", encoding="utf-8"))
with open(os.path.join(os.path.dirname(repo), "idmap"), "w", encoding="utf-8") as f:
    for i, n in enumerate(names, 1):
        f.write("%d %s\n" % (i, n))
PY

cat > "$TMP/bin/curl" <<'STUB'
#!/usr/bin/env bash
out=""; kind=""; url=""; prev=""; has_auth=0
for a in "$@"; do
  [[ "$prev" == "-o" ]] && out="$a"
  prev="$a"
  case "$a" in
    Authorization:*) has_auth=1 ;;
    https://github.com/*/releases/download/*) kind="public"; url="$a" ;;
    */releases/assets/*) kind="asset"; url="$a" ;;
    */releases/tags/*) kind="meta" ;;
    *per_page=30*) kind="idx" ;;
    */releases/latest) kind="latest" ;;
    */rate_limit) kind="rlimit" ;;
  esac
done
emit() { if [[ -n "$out" ]]; then cat "$1" > "$out"; else cat "$1"; fi; }
# 匿名版本索引 / latest 绝不能带认证头：带了就说明有人把 get_anon 改成 get。
if [[ "$kind" == "idx" || "$kind" == "latest" ]] && [[ "$has_auth" -eq 1 ]]; then
  printf 'leak\n' >> "$STUB_DIR/auth_leak"
  printf 'stub: 匿名索引请求带了认证头\n' >&2
  exit 90
fi
case "$kind" in
  meta)   emit "$STUB_DIR/meta.json"; exit 0 ;;
  # 只吐响应头：脚本用 curl -D - -o /dev/null 探配额。
  # STUB_RATE_LIMIT=1 表示真的耗尽；2 表示「接口读不到但配额没耗尽」，即真故障。
  rlimit)
    if [[ "${STUB_RATE_LIMIT:-0}" == "1" ]]; then
      printf 'x-ratelimit-remaining: 0\r\n'
    else
      printf 'x-ratelimit-remaining: 42\r\n'
    fi
    exit 0
    ;;
  idx)
    if [[ "${STUB_RATE_LIMIT:-0}" != "0" ]]; then
      printf 'curl: (22) The requested URL returned error: 403\n' >&2
      exit 22
    fi
    emit "$STUB_DIR/index.json"; exit 0 ;;
  latest)
    if [[ "${STUB_RATE_LIMIT:-0}" != "0" ]]; then
      printf 'curl: (22) The requested URL returned error: 403\n' >&2
      exit 22
    fi
    emit "$STUB_DIR/latest.json"; exit 0 ;;
  public)
    name="${url##*/}"
    if [[ "${STUB_PUBLIC_OK:-0}" == "1" ]]; then
      emit "$STUB_DIR/repo/dist/$name"; exit 0
    fi
    [[ -n "$out" ]] && printf '<html>504 Gateway Time-out</html>' > "$out"
    printf 'curl: (56) The requested URL returned error: 504\n' >&2
    exit 56
    ;;
  asset)
    id="${url##*/}"
    name="$(awk -v i="$id" '$1==i{print $2; exit}' "$STUB_DIR/idmap")"
    if [[ "${STUB_BAD:-0}" == "1" ]]; then
      if [[ -n "$out" ]]; then printf 'BROKEN-ASSET' > "$out"; else printf 'BROKEN-ASSET'; fi
      exit 0
    fi
    emit "$STUB_DIR/repo/dist/$name"
    exit 0
    ;;
esac
exit 1
STUB

cat > "$TMP/bin/git" <<'STUB'
#!/usr/bin/env bash
case "${1:-}" in
  remote) printf 'https://github.com/o/r.git\n' ;;
  ls-remote)
    printf '%s\trefs/tags/v9.9.9^{}\n%s\trefs/tags/v9.9.9\n' "$STUB_SHA" "$STUB_SHA"
    ;;
  status) : ;;
  rev-parse)
    case "$*" in *-q*) exit 0 ;; esac
    printf '%s\n' "$STUB_SHA"
    ;;
  *) exit 1 ;;
esac
STUB
cat > "$TMP/bin/gh" <<'STUB'
#!/usr/bin/env bash
# 桩：让校验器一定拿到 token。CI runner 没有 gh 登录时，变异版「索引带 token」
# 恰好也不带 token，守卫就测不出问题——回归不能依赖运行环境有没有凭证。
if [[ "${1:-}" == "auth" && "${2:-}" == "token" ]]; then
  printf 'stub-token-for-verify\n'
  exit 0
fi
exit 1
STUB
chmod +x "$TMP/bin/curl" "$TMP/bin/git" "$TMP/bin/gh"

PASS=0
FAIL=0
ck() {
  if [[ "$2" == "$3" ]]; then
    PASS=$((PASS + 1))
  else
    FAIL=$((FAIL + 1))
    printf '  FAIL %s  期望=[%s] 实际=[%s]\n' "$1" "$2" "$3"
  fi
}
run_case() { # <标签> <脚本> <期望失败数> <期望回退次数> [额外关键字] [期望出现次数] [期望退出码]
  local label="$1" script="$2" want_fail="$3" want_fb="$4" extra="${5:-}" want_extra="${6:-0}" want_rc="${7:-}"
  local out="$TMP/out.txt" got_fail got_fb got_extra rc=0
  PATH="$TMP/bin:$PATH" bash "$script" "$VER" > "$out" 2>&1 || rc=$?
  got_fail="$(sed -n -E 's/.*，([0-9]+) 项失败.*/\1/p' "$out" | tail -1)"
  got_fb="$(grep -c '已改走匿名 API 通道' "$out" || true)"
  ck "${label}：失败数" "$want_fail" "${got_fail:-<none>}"
  ck "${label}：回退次数" "$want_fb" "${got_fb:-0}"
  if [[ -n "$extra" ]]; then
    got_extra="$(grep -c "$extra" "$out" || true)"
    ck "${label}：${extra}" "$want_extra" "${got_extra:-0}"
  fi
  # 退出码是 F/G 的核心判据：限流必须是 2（稍后重跑），真故障必须是 1（去修）。
  if [[ -n "$want_rc" ]]; then
    ck "${label}：退出码" "$want_rc" "$rc"
  fi
}

# 期望值按资产数走：4 份二进制 + sha256sums.txt + install.sh + uninstall.sh = 7。
# 加资产时这张表要一起改，但别只改数字——先确认多出来的那条失败/回退是真的多一个请求，
# 而不是判定逻辑走偏（D 的失败数就仍是 3：它数的是「匿名索引带 token」这一处）。
# 两个变异版：禁用回退 / 让匿名索引带 token
python3 - "$REPO/deploy/verify-release.sh" "$REPO/deploy/mutant-no-fallback.sh" <<'PY'
import sys
s = open(sys.argv[1], encoding="utf-8").read()
old = 'get "$API/releases/assets/$asset_id"'
assert old in s, "变异锚点失效：verify-release.sh 的资产回退调用已改写"
mut = s.replace(old, "false")
assert mut != s, "变异未生效：锚点命中但替换后内容不变"
open(sys.argv[2], "w", encoding="utf-8").write(mut)
PY
python3 - "$REPO/deploy/verify-release.sh" "$REPO/deploy/mutant-idx-token.sh" <<'PY'
import sys
s = open(sys.argv[1], encoding="utf-8").read()
# 锚点写在「匿名索引调用」这行本身，不写整条赋值：verify-release 改过限流分支
# （IDX 拆成 IDX_RAW + 落盘判定），整条赋值一变断言就挂，变异没生成而脚本还往下跑。
old = 'IDX_RAW="$(get_anon "$API/releases?per_page=30" 2>/dev/null || true)"'
assert old in s, "变异锚点失效：verify-release.sh 的匿名索引调用已改写"
mut = s.replace(old, old.replace("get_anon", "get"))
assert mut != s, "变异未生效：锚点命中但替换后内容不变"
open(sys.argv[2], "w", encoding="utf-8").write(mut)
PY

ORIG="$REPO/deploy/verify-release.sh"
STUB_PUBLIC_OK=0 STUB_BAD=0
run_case "A 504 回退全绿" "$ORIG" 0 7
STUB_PUBLIC_OK=1
run_case "E 主地址正常不回退" "$ORIG" 0 0
STUB_PUBLIC_OK=0 STUB_BAD=1
run_case "B 坏字节被拒" "$ORIG" 7 7 "字节不一致" 7
STUB_BAD=0
# FAIL 行带 ANSI 颜色码，别用 "FAIL .*" 去匹配；中文冒号只出现在那 5 行里
run_case "C 变异：禁用回退" "$REPO/deploy/mutant-no-fallback.sh" 7 0 "：下载失败" 7
rm -f "$TMP/auth_leak"
run_case "D 变异：索引带 token" "$REPO/deploy/mutant-idx-token.sh" 3 7 "" 
ck "D：匿名索引守卫确实拦截" "1" "$(if [[ -f "$TMP/auth_leak" ]]; then printf '1'; else printf '0'; fi)"

# F/G 是同一现象（索引读不到）的两种成因，结论相反。只做 F 不做 G，
# 等于给「限流降级」开了个可以吞掉真故障的口子。
STUB_PUBLIC_OK=1 STUB_RATE_LIMIT=1
run_case "F 限流降级不报失败" "$ORIG" 0 0 "SKIP" 3 2
STUB_RATE_LIMIT=2
# G 的 5 条全是索引侧派生（列表不可读 + 第一条 + 不为空 + latest 不可读 + latest 指向），
# 与资产数无关：它根本走不到逐字节比对那一步。别把这里的 5 跟着资产数一起改。
run_case "G 非限流故障仍报失败" "$ORIG" 5 0 "" 0 1
STUB_RATE_LIMIT=0

printf '\n%s：%d 项通过，%d 项失败\n' "$(basename "$0")" "$PASS" "$FAIL"
[[ "$FAIL" -eq 0 ]]
