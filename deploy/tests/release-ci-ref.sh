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

python3 - "$ROOT/deploy/release.sh" "$TMP/func.sh" "$TMP/outcome.sh" <<'PY'
import sys
src = open(sys.argv[1], encoding="utf-8").read().splitlines(keepends=True)


def grab(name):
    """取一个顶层函数的源码；不存在就给空串（让用例自己判红，不要抛栈）。"""
    head = name + "()"
    for i, l in enumerate(src):
        if l.startswith(head):
            end = next((j for j in range(i, len(src)) if src[j].rstrip("\n") == "}"), None)
            if end is None:
                return ""
            return "".join(src[i:end + 1])
    return ""


open(sys.argv[2], "w", encoding="utf-8").write(grab("wait_tag_ci"))
open(sys.argv[3], "w", encoding="utf-8").write(grab("report_ci_outcome"))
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


# ===================== V 批：红之后能做什么 / 不能做什么 =====================
# 口径写在 design/PLAN-3.6.0.md 的「U 批口径」一节，v3.8.2 起变成代码。
# 真样本：run 52038267655（v3.8.1 的 tag CI 红在「测试用内核」step，
# 上游取不到 MetaCubeX/mihomo v1.19.33 的 Release 信息）。本用例只按那一笔的
# **结构**造桩，不去重跑那一笔。
source "$TMP/outcome.sh"

REF_RED="run 52038267655"
JOBS_RED="$(printf 'vet + test + 交叉编译')"
OUT2="$TMP/out2"

# report_ci_outcome 用到的外部调用：gh（取失败 job）、say。sleep 不用。
STUB_JOBS=""
STUB_FAIL=""
gh() {
  if [[ "$1" == "run" && "$2" == "view" && "$4" == "--json" ]]; then
    if [[ -n "$STUB_FAIL" ]]; then
      printf '%s\n' "$STUB_FAIL" >&2
      return 1
    fi
    printf '%s\n' "$STUB_JOBS"
    return 0
  fi
  return 1
}
say() { printf '%s\n' "$*" >> "$OUT2"; }

# report <结论> <run 引用> <run id>
report() {
  : > "$OUT2"
  CI_STATE="$1"; CI_REF="$2"; CI_ID="$3"; CI_SUMMARY="tag CI failure（${2}）"
  # 置成全局（脚本里的 report_ci_outcome 读的就是这三个），顺带让「赋值未使用」这条检查不误报。
  export CI_STATE CI_REF CI_ID
  set +e
  report_ci_outcome "$SHA" >/dev/null 2>&1
  RC=$?
  set -e
}

# ---- 5) 红出口：固定前缀 + run id + 「本次发布未通过」+ 给下一步 ----
STUB_JOBS="$JOBS_RED"
report red "$REF_RED" 52038267655
ck "红出口打固定前缀" "1" "$(grep -c '^发布未通过' "$OUT2" || true)"
ck "红出口写明本次发布未通过" "1" "$(grep -c '本次发布未通过' "$OUT2" || true)"
ck "红出口带 run id" "1" "$(grep -q '52038267655' "$OUT2" && echo 1 || echo 0)"
ck "红出口给 rerun 下一步" "1" "$(grep -c 'gh run rerun 52038267655 --failed' "$OUT2" || true)"
ck "红出口说明发布已发出" "1" "$(grep -c '已经发出' "$OUT2" || true)"
ck "红出口带上失败 job" "1" "$(grep -c '失败 job：vet + test + 交叉编译' "$OUT2" || true)"

# ---- 6) 不许把红改写成绿 ----
ck "红出口没有 ✓" "0" "$(grep -c '✓' "$OUT2" || true)"
ck "红出口不写 tag CI 绿" "0" "$(grep -c 'tag CI 绿' "$OUT2" || true)"

# ---- 7) 取不到失败 job：明说取不到，不许留空 ----
STUB_JOBS=""; STUB_FAIL="HTTP 502"
report red "$REF_RED" 52038267655
ck "取不到失败 job 时明说" "1" "$(grep -c '失败 job：取不到' "$OUT2" || true)"
STUB_FAIL=""

# 取不到 run id 又红了：不许拼出空参数的 gh run rerun
report red "取不到 run id（gh run list 既没给 databaseId，也没给 url）" ""
ck "没 id 时不拼空参数 rerun" "0" "$(grep -c 'gh run rerun  --failed' "$OUT2" || true)"
ck "没 id 时给的是 gh run list" "1" "$(grep -c 'gh run list --commit' "$OUT2" || true)"

# ---- 8) 退出码：绿 0、红 3，且红≠「没发出去」的 1 ----
report green "run 52027508976" 52027508976
ck "绿出口退出码 0" "0" "$RC"
STUB_JOBS="$JOBS_RED"
report red "$REF_RED" 52038267655
ck "红出口退出码 3" "3" "$RC"
report unknown "取不到 run id（gh run list 既没给 databaseId，也没给 url）" ""
ck "没结论时退出码 0（还没红，不许冒充红）" "0" "$RC"

# ---- 9) 红出口段里不许出现删 tag / 删 Release / 重写已发布资产 ----
ck "红出口没有 gh release delete" "0" "$(grep -c 'gh release delete' "$TMP/outcome.sh" || true)"
ck "红出口没有 git push --delete" "0" "$(grep -c 'push .*--delete' "$TMP/outcome.sh" || true)"
ck "红出口没有 git tag -d" "0" "$(grep -c 'git tag -d' "$TMP/outcome.sh" || true)"
ck "红出口没有 --clobber 重传" "0" "$(grep -c 'clobber' "$TMP/outcome.sh" || true)"

# ---- 10) 不许「main 没修就重打同一个 tag」：push 之前必须挡同名 tag ----
ck "本地同名 tag 在 push 前就被挡" "1" "$(grep -q 'die "本地已有 tag' "$ROOT/deploy/release.sh" && echo 1 || echo 0)"
ck "远端同名 tag 在 push 前就被挡" "1" "$(grep -q 'die "远端已有 tag' "$ROOT/deploy/release.sh" && echo 1 || echo 0)"

printf 'release-ci-ref: %d 通过，%d 失败\n' "$PASS" "$FAIL"
[[ "$FAIL" -eq 0 ]]
