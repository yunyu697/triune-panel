#!/usr/bin/env bash
# check-known-limits.py 的离线回归。钉住发布门禁的最后一道：
# 允许带「已登记」的限制发布，不允许带「未决」的发布。
#
# 这里的用例都是纯文本，不联网、不跑 go/node，可以直接进 CI。
set -euo pipefail
SELF_DIR="$(cd -P "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT="$(cd -P "$SELF_DIR/../.." && pwd -P)"
CHECK="$ROOT/deploy/check-known-limits.py"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/triune-kl.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

PASS=0
FAIL=0
ok() { PASS=$((PASS + 1)); printf 'PASS %s\n' "$*"; }
ng() { FAIL=$((FAIL + 1)); printf 'FAIL %s\n' "$*"; }

run() { python3 "$CHECK" "$1"; }

# A 全合法：一条未验证、一条已验证 → 退出 0，两条都解析到
cat >"$TMP/a.md" <<'EOF'
| ID | 条目 | 影响 | 状态 | 验证方式 | 登记于 |
|---|---|---|---|---|---|
| KL-01 | 条目一 | 影响一 | 未验证 | 方式一 | v1 |
| KL-02 | 条目二 | 影响二 | 已验证 | 方式二 | v1 |
EOF
if out="$(run "$TMP/a.md")" && grep -q '^ROWS	2$' <<<"$out"; then
	if grep -q '^UNVERIFIED	KL-01' <<<"$out"; then
		ok "A 全合法：退出 0、解析到 2 条、列出未验证项"
	else
		ng "A 未验证项没被列出"
	fi
else
	ng "A 全合法的登记册被判失败"
fi

# B 「未决」必须阻断（这是「允许带限制发布」的唯一边界）
cat >"$TMP/b.md" <<'EOF'
| ID | 条目 | 影响 | 状态 | 验证方式 | 登记于 |
|---|---|---|---|---|---|
| KL-01 | 条目一 | 影响一 | 未决 | 待补 | v1 |
EOF
if out="$(run "$TMP/b.md")"; then
	ng "B 未决条目没有阻断"
else
	if grep -q '^UNRESOLVED	KL-01' <<<"$out"; then
		ok "B 未决条目阻断且指出是哪一条"
	else
		ng "B 阻断了但没说清是哪一条"
	fi
fi

# C 影响列为空 = 没想清，按未决处理
cat >"$TMP/c.md" <<'EOF'
| ID | 条目 | 影响 | 状态 | 验证方式 | 登记于 |
|---|---|---|---|---|---|
| KL-01 | 条目一 |  | 未验证 | 方式一 | v1 |
EOF
if run "$TMP/c.md" >/dev/null; then
	ng "C 影响列为空却放行了"
else
	ok "C 影响列为空按未决阻断"
fi

# D 只有表头 → 没有条目，不能当作「零限制」放行
cat >"$TMP/d.md" <<'EOF'
| ID | 条目 | 影响 | 状态 | 验证方式 | 登记于 |
|---|---|---|---|---|---|
EOF
if run "$TMP/d.md" >/dev/null; then
	ng "D 空表被放行了（零限制 ≠ 没登记）"
else
	ok "D 空表阻断"
fi

# E 文件不存在 → 阻断，不是崩溃
if run "$TMP/nope.md" >/dev/null 2>&1; then
	ng "E 文件不存在却放行"
else
	ok "E 文件不存在阻断"
fi

# F 真实登记册必须能过（防止改了格式把门禁自己弄红）
if run "$ROOT/docs/known-limits.md" >/dev/null; then
	ok "F 仓库内的登记册格式合法"
else
	ng "F 仓库内的登记册格式不合法"
fi

# G 读数必须落在册上：门限表里写的「测到哪一档」是给用户判断能不能升的依据，
# 只写在提交说明或回复里等于没有。这两条钉住「读数在、且没拿 beta 冒充正式版」。
KL_ROWS="$(grep -E '^\| KL-(10|11) \|' "$ROOT/docs/known-limits.md")"
# 只认「1.19 档 + 具体尾号 + 真起结论」三样都在：光提一句版本号不算读数。
if grep -Eq '1\.19\.33[^|]{0,240}存活' <<<"$KL_ROWS"; then
	ok "G1 KL-11 记了 mihomo 1.19.33 的真起读数（尾号后面紧跟存活结论）"
else
	ng "G1 门限表里没有 1.19.33 的真起读数（只测到 1.18.10 就等于没测过 CI 拉的那一版）"
fi
if grep -q '未测得，出正式版后补' <<<"$KL_ROWS"; then
	ok "G2 sing-box 1.16 明写「未测得，出正式版后补」"
else
	ng "G2 sing-box 1.16 没写清「未测得 + 出正式版后补」"
fi
if grep -Eq '1\.16[^|]{0,12}(接受|拒绝|通过)' <<<"$KL_ROWS"; then
	ng "G3 拿 1.15 的 beta 或别的东西冒充了 1.16 的读数"
else
	ok "G3 没有把 beta 的读数记成 1.16"
fi

# H 上游策略类条目：状态不能停在「未验证」，而且点名的判据必须真的在仓库里。
# 这四条以前每次发版只打一行 WARN——放行次数多了就没人再读。现在每一行都指向一条
# 会跑的离线判据；判据被删而状态还留着「已缓解」，等于把没验证的东西说成验证过。
KL_UPSTREAM="KL-01:TestMomoProfileCheckContractHolds
KL-02:TestACMEIssueFailuresCarryNextStep
KL-07:TestPrivilegedProductsDeclareNeededCaps
KL-13:TestBlockExemptIsCatalogOnlyAndExactlyTwo
KL-19:TestRealityNoticePinsXrayOnly
KL-20:TestConnectMatrixUncoveredCellsCarryReason"
UPSTREAM_OK=0
while IFS=: read -r rid tc; do
	[[ -z "$rid" ]] && continue
	row="$(grep -E "^\| ${rid} \|" "$ROOT/docs/known-limits.md" || true)"
	if [[ -z "$row" ]]; then
		ng "H ${rid} 不在登记册里（编号被删或改了写法）"
		continue
	fi
	if ! grep -q "已缓解" <<<"$row"; then
		ng "H ${rid} 的状态又回到「未验证」了：这类条目要么带判据，要么回 WARN 放行"
		continue
	fi
	if ! grep -q "$tc" <<<"$row"; then
		ng "H ${rid} 的验证方式没写判据名 ${tc}"
		continue
	fi
	# 判据函数按名在 internal/ 下递归找：不同条目的判据落在各自的包里
	# （certmgr 的签发文案、privcap 的能力体检、api 的产物形态），
	# 只认一个文件会把「判据真的存在」误判成「判据没了」。
	if ! grep -rq "func ${tc}(" "$ROOT/internal" 2>/dev/null; then
		ng "H ${rid} 点名的 ${tc} 在仓库里不存在（状态说已缓解，判据却没了）"
		continue
	fi
	UPSTREAM_OK=$((UPSTREAM_OK + 1))
	ok "H ${rid} 有离线判据 ${tc}，状态不再靠 WARN 放行"
done <<<"$KL_UPSTREAM"
KL_TOTAL="$(grep -c . <<<"$KL_UPSTREAM")"
if [[ $UPSTREAM_OK -eq $KL_TOTAL ]]; then
	ok "H ${KL_TOTAL} 条「能离线验一半」的条目全部带离线判据"
else
	ng "H 只有 ${UPSTREAM_OK}/${KL_TOTAL} 条带离线判据"
fi

printf '\n%d PASS / %d FAIL\n' "$PASS" "$FAIL"
[[ $FAIL -eq 0 ]]
