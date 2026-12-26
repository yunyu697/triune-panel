#!/usr/bin/env bash
# 取三份测试用内核（mihomo / sing-box / xray），供订阅链路的配置校验真跑。
#
# 为什么要有这一步：`.e2e/sub-link.js` 的 S4a/S4b 是「面板给出的订阅地址，产物真能被
# 客户端吃下」的唯一出口；CI 上没有内核时它只能记 SKIP，而一份长期 SKIP 的判据等于没有。
#
# 用法：
#   deploy/fetch-test-kernels.sh [目标目录]        默认 .e2e/bin
#   deploy/fetch-test-kernels.sh --check [目录]    只核已在位的版本，不下载
#
# 约定：
#   - 版本写死在下面两个常量里。内核行为会随版本变，跟着「最新」走等于让判据漂。
#   - 每个资产都按 GitHub Release 的 digest 校 sha256；取不到 digest 直接失败，
#     不退化成「下到就算」。下错版本比没下更坏：`-t` 通过会给出假的安心。
#   - linux-amd64 取 mihomo 的 `-compatible` 变体：官方默认产物是 x86-64-v3 构建，
#     老机器上直接拒跑（见台账 GW-33），CI runner 与低端机的组合不能赌。
set -euo pipefail

MIHOMO_TAG="v1.19.33"
SINGBOX_TAG="v1.14.11"
XRAY_TAG="v26.12.22"

DEST="${1:-.e2e/bin}"
CHECK_ONLY=0
if [[ "${1:-}" == "--check" ]]; then
	CHECK_ONLY=1
	DEST="${2:-.e2e/bin}"
fi

os=$(uname -s | tr '[:upper:]' '[:lower:]')
case "$(uname -m)" in
x86_64 | amd64) arch=amd64 ;;
arm64 | aarch64) arch=arm64 ;;
*)
	echo "✘ 不认识的架构：$(uname -m)" >&2
	exit 1
	;;
esac
case "$os" in
linux | darwin) ;;
*)
	echo "✘ 不支持的系统：${os}（只做 linux / darwin）" >&2
	exit 1
	;;
esac

# mihomo 资产名：linux 走 compatible 变体，darwin 用常规产物
if [[ "$os" == "linux" && "$arch" == "amd64" ]]; then
	MIHOMO_ASSET="mihomo-linux-amd64-compatible-${MIHOMO_TAG}.gz"
else
	MIHOMO_ASSET="mihomo-${os}-${arch}-${MIHOMO_TAG}.gz"
fi
SINGBOX_VER="${SINGBOX_TAG#v}"
SINGBOX_ASSET="sing-box-${SINGBOX_VER}-${os}-${arch}.tar.gz"

# xray 的资产名不跟 uname 走：上游把平台名写死在文件名里，amd64 叫 `64`、arm64 叫 `arm64-v8a`，
# macOS 只发 arm64。名字对不上就是 404，所以这里显式列一遍，不做拼接猜。
case "${os}-${arch}" in
linux-amd64) XRAY_ASSET="Xray-linux-64.zip" ;;
linux-arm64) XRAY_ASSET="Xray-linux-arm64-v8a.zip" ;;
darwin-arm64) XRAY_ASSET="Xray-macos-arm64-v8a.zip" ;;
*)
	echo "✘ xray 没有 ${os}-${arch} 的官方资产（CI 与本机只覆盖这三组）" >&2
	exit 1
	;;
esac

sha_of() { # sha_of <文件> → 小写 sha256
	if command -v sha256sum >/dev/null 2>&1; then
		sha256sum "$1" | awk '{print $1}'
	elif command -v shasum >/dev/null 2>&1; then
		shasum -a 256 "$1" | awk '{print $1}'
	else
		openssl dgst -sha256 "$1" | awk '{print $NF}'
	fi
}

want_sha() { # want_sha <repo> <tag> <资产名> → Release digest 里的 sha256
	local repo="$1" tag="$2" asset="$3" json
	json=$(curl -fsSL "https://api.github.com/repos/${repo}/releases/tags/${tag}" 2>/dev/null) || {
		echo "✘ 取不到 ${repo} ${tag} 的 Release 信息" >&2
		return 1
	}
	printf '%s' "$json" | ASSET="$asset" python3 -c '
import json, os, sys
asset = os.environ["ASSET"]
rel = json.load(sys.stdin)
for a in rel.get("assets", []):
    if a.get("name") == asset:
        d = (a.get("digest") or "").strip()
        if d.startswith("sha256:"):
            print(d.split(":", 1)[1])
            sys.exit(0)
        print("资产 " + asset + " 没有 sha256 digest，拒绝无校验下载", file=sys.stderr)
        sys.exit(2)
print("资产 " + asset + " 不在这个 Release 里", file=sys.stderr)
sys.exit(3)
'
}

fetch() { # fetch <repo> <tag> <资产名> <落地名> <gz|tar>
	local repo="$1" tag="$2" asset="$3" name="$4" mode="$5" want tmp
	want=$(want_sha "$repo" "$tag" "$asset") || return 1
	tmp=$(mktemp -d)
	# shellcheck disable=SC2064  # tmp 在这里就要定格，脱出后仍需清理
	trap "rm -rf '$tmp'" RETURN
	echo "→ ${name} ${tag}（${asset}）"
	curl -fsSL --retry 3 -o "$tmp/pkg" \
		"https://github.com/${repo}/releases/download/${tag}/${asset}" || {
		echo "✘ 下载失败：${asset}" >&2
		return 1
	}
	local got
	got=$(sha_of "$tmp/pkg")
	if [[ "$got" != "$want" ]]; then
		echo "✘ sha256 不符（期望 ${want:0:16}… 实得 ${got:0:16}…）" >&2
		return 1
	fi
	case "$mode" in
	gz)
		gunzip -c "$tmp/pkg" >"$tmp/bin"
		;;
	tar)
		tar -xzf "$tmp/pkg" -C "$tmp"
		# 单文件在 tar 里是包名目录+symlink，按真实文件取
		cp "$tmp"/*/"${name}" "$tmp/bin"
		;;
	zip)
		# xray 发的是平铺 zip：可执行文件 + 两份 geodata，没有目录层。
		# geodata 不能漏：用例里有 geoip:private / geosite:cn 两类规则，
		# 少了它们 xray 报「failed to open geoip.dat」直接起不来——只取二进制的话，
		# 本地因为目录里早有旧 dat 而全绿，CI 上必红。
		unzip -q -o "$tmp/pkg" -d "$tmp/z"
		cp "$tmp/z/${name}" "$tmp/bin"
		for g in geoip.dat geosite.dat; do
			if [[ -f "$tmp/z/$g" ]]; then
				install -m 0644 "$tmp/z/$g" "${DEST}/${g}"
			fi
		done
		;;
	esac
	install -m 0755 "$tmp/bin" "${DEST}/${name}"
	echo "  ✓ ${name} 已就位（sha256 ${want:0:16}…）"
}

verify() { # verify <落地名> <版本参数> <期望版本串>
	local name="$1" flag="$2" want="$3" out
	if [[ ! -x "${DEST}/${name}" ]]; then
		echo "✘ 缺 ${DEST}/${name}" >&2
		return 1
	fi
	out=$("${DEST}/${name}" "$flag" 2>&1 | head -1 || true)
	if [[ "$out" != *"$want"* ]]; then
		echo "✘ ${name} 版本不对：期望含 ${want}，实际 ${out}" >&2
		return 1
	fi
	echo "  ✓ ${name}：${out}"
}

need_geodata() { # xray 用例里的 geoip:private / geosite:cn 要靠这两份文件
	local g miss=()
	for g in geoip.dat geosite.dat; do
		[[ -f "${DEST}/${g}" ]] || miss+=("$g")
	done
	if [[ ${#miss[@]} -gt 0 ]]; then
		echo "✘ 缺 ${DEST}/${miss[*]}：xray 起来会报 failed to open，重跑一次本脚本即可取到" >&2
		return 1
	fi
	echo "  ✓ geodata：geoip.dat、geosite.dat 在位"
}

if [[ "$CHECK_ONLY" == "1" ]]; then
	verify mihomo -v "${MIHOMO_TAG#v}"
	verify sing-box version "${SINGBOX_VER}"
	verify xray version "${XRAY_TAG#v}"
	need_geodata
	exit 0
fi

mkdir -p "$DEST"
fetch MetaCubeX/mihomo "$MIHOMO_TAG" "$MIHOMO_ASSET" mihomo gz
fetch SagerNet/sing-box "$SINGBOX_TAG" "$SINGBOX_ASSET" sing-box tar
verify mihomo -v "${MIHOMO_TAG#v}"
verify sing-box version "${SINGBOX_VER}"
# xray 放在最后：它体积最小、也最不容易成为整步的瓶颈；但必须取——
# 订阅链路里有三处用例只在 xray 在位时才真跑，长期缺它就是长期没人验那三种协议。
fetch XTLS/Xray-core "$XRAY_TAG" "$XRAY_ASSET" xray zip
verify xray version "${XRAY_TAG#v}"
need_geodata
echo "✓ 测试内核就位：${DEST}/mihomo、${DEST}/sing-box、${DEST}/xray"
