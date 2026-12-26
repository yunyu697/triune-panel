#!/usr/bin/env bash
# release.sh 里「等 tag 上的 CI」那段的桩测（离线，不碰 GitHub）。
#
# 钉住 T43 的三条：
#   1. databaseId 给空串、url 有 → 进行中行带的是那条链接，不再是 `run ；`；
#   2. databaseId 与 url 都没有 → 打「取不到 run id」，不许静默打空；
#   3. databaseId 正常 → 用 run id，不画蛇添足去打链接。
# 另外钉住「这一段永远不改退出码」：它只报结论，红绿都由人来看。
set -euo pipefail
SELF_DIR="$(cd -P "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT="$(cd -P "$SELF_DIR/../.." && pwd -P)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/triune-ci-ref.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

python3 - "$ROOT/deploy/release.sh" "$TMP/func.sh" <<'PY'
import sys
src = open(sys.argv[1], encoding="utf-8").read().splitlines(keepends=True)
start = next(i for i, l in enumerate(src) if l.startswith("wait_tag_ci()"))
end = next(i for i in range(start, len(src)) if src[i].rstrip("\n") == "}")
open(sys.argv[2], "w", encoding="utf-8").write("".join(src[start:end + 1]))
PY
# shellcheck disable=SC1090
source "$TMP/func.sh"

SHA="0123456789abcdef0123456789abcdef01234567"
OUT="$TMP/out"
: > "$OUT"

# STUB_TSV：gh 每次返回的那一行（字段顺序同 release.sh 的 --json/--jq，竖线分隔）
# SEQFILE：按轮次依次返回的一组行，每取一行就从文件里吃掉一行（用完一直给最后一行）。
# 用文件而不是变量，是因为调用点在 `$( )` 里——子 shell 里改的计数器不会回传。
STUB_TSV=""
SEQFILE=""
gh() {
  [[ "$1" == "run" && "$2" == "list" ]] || return 1
  if [[ -z "$SEQFILE" ]]; then
    printf '%s\n' "$STUB_TSV"
    return 0
  fi
  local first total
  first="$(head -n 1 "$SEQFILE")"
  total="$(wc -l < "$SEQFILE" | tr -d ' ')"
  if [[ "$total" -gt 1 ]]; then
    tail -n +2 "$SEQFILE" > "$SEQFILE.next" && mv "$SEQFILE.next" "$SEQFILE"
  fi
  printf '%s\n' "$first"
}
say() { printf '%s\n' "$*" >> "$OUT"; }
sleep() { :; }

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
# run <轮数>：清空输出、跑函数。轮数用 1 表示「这一轮就出结论」。
run() { : > "$OUT"; CI_SUMMARY=""; wait_tag_ci "$SHA" "${1:-1}" 2 || true; }

# ---- 1) databaseId 空、url 在：进行中行与结论行都要用链接 ----
printf 'in_progress|-||https://github.com/o/r/actions/runs/51990455754\ncompleted|success||https://github.com/o/r/actions/runs/51990455754\n' > "$TMP/seq"
SEQFILE="$TMP/seq"
run 2
SEQFILE=""
ck "进行中行带链接" "1" "$(grep -c '进行中（in_progress，链接 https://github.com/o/r/actions/runs/51990455754' "$OUT" || true)"
ck "结论行带链接" "1" "$(grep -c 'tag CI 绿（链接 https://github.com/o/r/actions/runs/51990455754）' "$OUT" || true)"
ck "不再出现空壳 run ；" "0" "$(grep -c 'run ；' "$OUT" || true)"
ck "没有静默打空" "0" "$(grep -c '进行中（）' "$OUT" || true)"

# ---- 2) 两个都取不到：必须看见「取不到 run id」 ----
STUB_TSV="$(printf 'in_progress|-||-')"
run
ck "取不到时写明取不到" "1" "$(grep -c '取不到 run id' "$OUT" || true)"
ck "取不到时也不打空壳" "0" "$(grep -c 'run ；' "$OUT" || true)"

# 取不到 id 又红了：给能照做的下一步，而不是一条空参数的 gh run view
STUB_TSV="$(printf 'completed|failure||-')"
run
ck "红的结论照样说清取不到 id" "1" "$(grep -c 'tag CI failure（取不到 run id' "$OUT" || true)"
ck "没有空参数的 gh run view" "0" "$(grep -c 'gh run view  --log-failed' "$OUT" || true)"
ck "给了可照做的下一步" "1" "$(grep -c 'gh run list --commit' "$OUT" || true)"

# ---- 3) databaseId 正常：用 id，不打链接 ----
STUB_TSV="$(printf 'completed|success|51990455754|-')"
run
ck "正常情况用 run id" "1" "$(grep -c 'tag CI 绿（run 51990455754）' "$OUT" || true)"
ck "正常情况不提链接" "0" "$(grep -c '链接' "$OUT" || true)"

# ---- 4) 一次都没看到 run：轮询完给一句话，不空手 ----
STUB_TSV=""
run 2
ck "没 run 也要说一句" "2" "$(grep -c '还没看到 0123456 的 run' "$OUT" || true)"
ck "CI_SUMMARY 不为空" "1" "$([[ -n "$CI_SUMMARY" ]] && echo 1 || echo 0)"

printf 'release-ci-ref: %d 通过，%d 失败\n' "$PASS" "$FAIL"
[[ "$FAIL" -eq 0 ]]
