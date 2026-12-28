#!/usr/bin/env bash
# KL-05 的离线判据：unit 文件里的加固项到底写对了没有。
#
# `systemd-analyze security` 默认评估的是**已加载**的 unit：要有 systemd 当
# init、要有 root。Mac 上两样都没有，云主机上的 systemd 又是 249（还不到
# 支持离线评估的 250，且不是 init），所以这条限制一直只能靠眼睛读 unit。
# systemd 250 起有 `--offline=true`：直接读 unit 文件评估，不需要 init、也
# 不需要 root —— 判据因此可以搬进 CI 的 Linux runner。
#
# 判的是「写对了没有」，不是「总分够不够低」：总分随 systemd 版本增减评估项
# 而浮动，把阈值钉在分数上会两头出错（版本更新后假红、项被删后假绿）。所以
# 断言分三组：
#   A 必须 OK   —— unit 里声明开了的加固项，评估结果必须是 ✓
#   B 必须不 OK —— 刻意停在这一档的项，必须是 ✗。其中三项（PrivateDevices /
#                  CapabilityBoundingSet / SystemCallFilter）开了会打断 TUN 与
#                  防火墙自动放行；ProtectSystem 是因为面板只能用 yes：full 与
#                  strict 会把 /etc 变只读，ufw 写 /etc/ufw 会失败——评估器只认
#                  full/strict 为 ✓，所以它对 yes 必然打 ✗，这一档正是我们要的。
#   C 写死值    —— unit 文本里必须一字不差的东西：ProtectSystem 恰好是 yes、
#                  ReadWritePaths 覆盖自更新/数据/内核三个目录
# 总分与等级只打印、不进判据。
#
# 用法：
#   bash deploy/tests/systemd-hardening.sh                # 真跑（CI 里就是这条）
#   bash deploy/tests/systemd-hardening.sh --require      # 读不到直接判红
#   bash deploy/tests/systemd-hardening.sh --from-file F  # 用抓下来的评估输出跑解析
#   bash deploy/tests/systemd-hardening.sh --self-test    # 样本自检：好的全绿、坏的必须被判红
set -uo pipefail

SELF_DIR="$(cd -P "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT="$(cd -P "$SELF_DIR/../.." && pwd -P)"
UNIT="$ROOT/deploy/triune-panel.service"
FIXTURES="$SELF_DIR/fixtures"

# A：unit 里声明开了，评估必须是 ✓
MUST_OK=(NoNewPrivileges= PrivateTmp= ProtectHome=
	ProtectKernelTunables= ProtectControlGroups= RestrictSUIDSGID=
	RestrictRealtime= LockPersonality=)
# B：必须停在 ✗ 档（开了会静默打断功能，见 unit 注释）
MUST_NOT=(PrivateDevices= CapabilityBoundingSet= SystemCallFilter= ProtectSystem=)
# C： ProtectSystem=yes 下必须可写的三处
RW_WANT=(/opt/triune-panel /opt/triune-panel/data /usr/local/bin)

PASS=0
FAIL=0
ok() { PASS=$((PASS + 1)); printf 'PASS %s\n' "$*"; }
ng() { FAIL=$((FAIL + 1)); printf 'FAIL %s\n' "$*"; }

# 从评估输出里取某一项的状态：OK / FAIL / NA / MISSING。
# 不按列对齐切，只认「行首符号 + 项名」——systemd 各版本的列宽不同。
sym_of() {
	awk -v want="$2" '
		{
			line = $0
			sub(/^[ \t]+/, "", line)
			s = ""
			if (line ~ /^[✓✔]/) { s = "OK";   sub(/^[✓✔][ \t]*/, "", line) }
			else if (line ~ /^[✗✘×]/) { s = "FAIL"; sub(/^[✗✘×][ \t]*/, "", line) }
			else if (line ~ /^—/) { s = "NA"; sub(/^—[ \t]*/, "", line) }
			if (s != "" && substr(line, 1, length(want)) == want) { print s; found = 1; exit }
		}
		END { if (!found) print "MISSING" }
	' "$1"
}

# B 组被打开时，说清楚会打断什么（每项的代价不一样，不要一句话盖住）
why_not() {
	case "$1" in
	PrivateDevices=) printf '隐藏 /dev/net/tun，TUN 模式与部分内核功能失效' ;;
	CapabilityBoundingSet=) printf '面板要 CAP_NET_ADMIN 改防火墙、建 TUN，收紧容易漏掉某一项' ;;
	ProtectSystem=) printf '收紧到 full/strict 会让 /etc 只读，防火墙自动放行会静默失效（只允许 yes）' ;;
	*) printf '这项在 unit 里是刻意不开的' ;;
	esac
}

check_output() {
	local file="$1"
	local name sym

	for name in "${MUST_OK[@]}"; do
		sym="$(sym_of "$file" "$name")"
		case "$sym" in
		OK) ok "A $name 已启用" ;;
		FAIL) ng "A $name 未启用（unit 里写了 yes，评估结果却是 ✗）" ;;
		NA) ng "A $name 不适用（写了 yes 却评估为 —，说明写法在该版本无效）" ;;
		*) ng "A $name 在评估输出里找不到" ;;
		esac
	done

	for name in "${MUST_NOT[@]}"; do
		sym="$(sym_of "$file" "$name")"
		case "$sym" in
		FAIL) ok "B $name 停在写定的档位" ;;
		OK) ng "B $name 被越过了：$(why_not "$name")" ;;
		NA) ok "B $name 停在写定的档位（不适用）" ;;
		*) ng "B $name 在评估输出里找不到" ;;
		esac
	done

	# C 第一项：ProtectSystem 只允许 yes（评估器认 full/strict 为 ✓，少一档就是 /etc 可写）
	local ps
	ps="$(grep -m1 '^ProtectSystem=' "$UNIT" 2>/dev/null || true)"
	if [[ "$ps" == "ProtectSystem=yes" ]]; then
		ok "C ProtectSystem 恰好是 yes"
	else
		ng "C ProtectSystem 应为 yes，实际是 ${ps:-空}（full/strict = /etc 只读、防火墙失效；no = /usr 可写）"
	fi

	local rw path miss word
	local -a words=()
	rw="$(grep -m1 '^ReadWritePaths=' "$UNIT" 2>/dev/null || true)"
	# 按空格切开逐段比对，避免 /opt/triune-panel 命中 /opt/triune-panel2
	read -r -a words <<<"${rw#ReadWritePaths=}"
	for path in "${RW_WANT[@]}"; do
		miss=1
		for word in ${words[@]+"${words[@]}"}; do
			if [[ "$word" == "$path" ]]; then miss=0; fi
		done
		if [[ $miss -eq 0 ]]; then
			ok "C ReadWritePaths 覆盖 $path"
		else
			ng "C ReadWritePaths 缺 ${path}（unit 现在写的是：${rw:-空}）"
		fi
	done

	grep -m1 'Overall exposure level' "$file" || printf '%s\n' '（输出里没有总分行）'
}

collect() {
	local out
	out="$(systemd-analyze security --offline=true --no-pager "$UNIT" 2>&1)" || {
		ng "systemd-analyze 执行失败：$(printf '%s' "$out" | head -1)"
		return 1
	}
	printf '%s\n' "$out" >"${TMP_OUT}"
	check_output "${TMP_OUT}"
}

TMP_OUT="$(mktemp "${TMPDIR:-/tmp}/triune-sh.XXXXXX")"
trap 'rm -f "$TMP_OUT"' EXIT

MODE="run"
FROM_FILE=""
for arg in "$@"; do
	case "$arg" in
	--require) REQUIRE=1 ;;
	--self-test) MODE="self" ;;
	--from-file) MODE="file" ;;
	*) [[ -f "$arg" ]] && FROM_FILE="$arg" ;;
	esac
done
REQUIRE="${REQUIRE:-0}"

if [[ "$MODE" == "self" ]]; then
	good="$FIXTURES/systemd-security-good.txt"
	bad="$FIXTURES/systemd-security-bad.txt"
	for f in "$good" "$bad"; do
		[[ -f "$f" ]] || { ng "样本缺失：${f#"$ROOT"/}"; }
	done
	if [[ $FAIL -gt 0 ]]; then
		printf '\n%d PASS / %d FAIL\n' "$PASS" "$FAIL"
		exit 1
	fi
	if bash "${BASH_SOURCE[0]}" --from-file "$good" >/dev/null 2>&1; then
		ok "自检：合格样本全绿"
	else
		ng "自检：合格样本被判红（判据自己写错了）"
	fi
	if bash "${BASH_SOURCE[0]}" --from-file "$bad" >/dev/null 2>&1; then
		ng "自检：坏样本竟然全绿（判据不会红，等于没判据）"
	else
		ok "自检：坏样本被判红"
	fi
	printf '\n%d PASS / %d FAIL\n' "$PASS" "$FAIL"
	[[ $FAIL -eq 0 ]]
	exit
fi

if [[ "$MODE" == "file" ]]; then
	[[ -n "$FROM_FILE" && -f "$FROM_FILE" ]] || {
		printf 'FAIL --from-file 需要存在的文件路径\n'
		exit 1
	}
	check_output "$FROM_FILE"
	printf '\n%d PASS / %d FAIL\n' "$PASS" "$FAIL"
	[[ $FAIL -eq 0 ]]
	exit
fi

# 真跑：先确认这台机器的 systemd 能不能离线评估
if ! command -v systemd-analyze >/dev/null 2>&1; then
	WHY="这台机器没有 systemd-analyze"
else
	SYSVER="$(systemd-analyze --version 2>/dev/null | head -1 | awk '{print $2}')"
	SYSMAJOR="${SYSVER%%.*}"
	# 版本号不是纯数字（或取不到）就当「读不到」，别让算术比较报错蒙混过去
	if [[ "$SYSMAJOR" =~ ^[0-9]+$ ]] && [[ "$SYSMAJOR" -ge 250 ]]; then
		WHY=""
	else
		WHY="systemd ${SYSVER:-未知} 不支持 --offline=true（需要 250+）"
	fi
fi

if [[ -n "$WHY" ]]; then
	if [[ "$REQUIRE" == "1" || "${CI:-}" == "true" ]]; then
		printf 'FAIL %s；这一档不许跳过，判红\n' "$WHY"
		exit 1
	fi
	printf 'SKIP %s：本机读不到读数，**不算验证通过**；覆盖率在 CI（CI=true 下这一档直接判红）\n' "$WHY"
	exit 0
fi

collect
SYSVER_SHOWN="${SYSVER:-?}"
printf '\n（systemd %s）\n' "$SYSVER_SHOWN"
printf '\n%d PASS / %d FAIL\n' "$PASS" "$FAIL"
[[ $FAIL -eq 0 ]]
