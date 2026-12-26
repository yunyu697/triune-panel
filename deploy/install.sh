#!/usr/bin/env bash
# ============================================================
# Triune Panel 一键安装 / 升级脚本
#
# 在线一键安装（VPS 上执行）:
#   curl -fsSL https://raw.githubusercontent.com/yunyu697/triune-panel/main/deploy/install.sh | sudo bash
#
# 忘记 sudo 也能装（脚本会自动用 sudo 执行特权步骤）:
#   curl -fsSL https://raw.githubusercontent.com/yunyu697/triune-panel/main/deploy/install.sh | bash
#
# 指定架构（默认自动检测）:
#   curl -fsSL .../install.sh | sudo bash -s -- arm64
#
# 安装到自定义目录（无需 root，写到用户目录）:
#   TRIUNE_INSTALL_DIR=~/.local/triune-panel bash install.sh
#
# 指定版本（默认自动取最新）:
#   curl -fsSL .../install.sh | bash -s -- amd64 v0.8.0
#
# 自定义面板监听端口（默认 10010）:
#   curl -fsSL .../install.sh | sudo TRIUNE_PANEL_PORT=10010 bash
#
# 仅本机监听（不暴露公网，用 SSH 隧道访问）:
#   curl -fsSL .../install.sh | sudo TRIUNE_LISTEN=local bash
#   访问方式: ssh -L 10010:127.0.0.1:10010 user@server 后打开 http://127.0.0.1:10010
#
# 安装时自动放行防火墙端口（ufw / firewalld / iptables 有则自动配，
# 云服务器还需在厂商控制台安全组放行同一端口）。
#
# 全新安装自动生成随机管理密码（替代默认 admin/admin，安装完成时打印一次）。
# 每日 03:30 自动备份数据目录到 backups/（保留最近 7 份，需 systemd）。
#
# 直接卸载（免下载卸载脚本）:
#   curl -fsSL .../install.sh | sudo bash -s -- --uninstall
#
# 忘记密码时重置（免登录，直接改本地数据库）:
#   curl -fsSL .../install.sh | sudo bash -s -- --reset-password
#   或直接执行: sudo /opt/triune-panel/triune-panel reset-password
#   （默认生成随机密码并关闭二次验证；保留 2FA 加 --keep-2fa）
#
# 下载源 = GitHub 原始地址 + 多个加速镜像，写在同一个候选池里；
# 运行时并行探测全部候选，自动选择最快的源下载，失败自动切换次优；
# 官方地址 504 且镜像全不可用时，最后再试 GitHub API 的 asset 直连。
# 也可手动指定镜像跳过探测:  curl -fsSL .../install.sh | sudo GH_PROXY=https://ghfast.top bash
#
# ★ 防"装到旧版本"三件套（重要）:
#   1) 先向 GitHub 解析出真实的最新 tag，再按 tag 拼固定版本 URL 下载
#      —— 不用 releases/latest，避免镜像/代理缓存了旧的 latest 指向。
#   2) 下载后比对 sha256（与 GitHub API / sha256sums.txt 一致），不匹配即换源重下。
#   3) 校验二进制自报版本必须等于目标 tag，且比已安装版本更新，否则中止。
#      —— 即使某个镜像返回 HTTP 200 但内容是旧的/截断的，也装不上。
#
# 离线模式：脚本同目录存在 triune-panel-linux-<arch> 时直接使用，不联网。
# 升级安全：已有安装时只替换面板二进制，数据目录 /opt/triune-panel/data 原样保留。
# 卸载：安装完成后卸载脚本落地在 /opt/triune-panel/uninstall.sh，直接本地执行，无需联网。
# ============================================================
set -euo pipefail

REPO="yunyu697/triune-panel"
INSTALL_DIR="${TRIUNE_INSTALL_DIR:-/opt/triune-panel}"
SYSTEMD_DIR="${TRIUNE_SYSTEMD_DIR:-/etc/systemd/system}"
SERVICE=triune-panel.service
PANEL_PORT="${TRIUNE_PANEL_PORT:-10010}"   # 面板监听端口，可用环境变量覆盖
LISTEN_MODE="${TRIUNE_LISTEN:-all}"        # all=监听全部网卡；local=仅 127.0.0.1（SSH 隧道访问）
GH_PROXY="${GH_PROXY:-}"
RAW_BASE="https://raw.githubusercontent.com/$REPO/main"

# ---- --uninstall 直通：免下载卸载脚本，优先用本地已落地的那份 ----
if [[ "${1:-}" == "--uninstall" || "${1:-}" == "uninstall" ]]; then
  shift
  if [[ -f "$INSTALL_DIR/uninstall.sh" ]]; then
    echo "→ 使用本地卸载脚本: $INSTALL_DIR/uninstall.sh"
    exec bash "$INSTALL_DIR/uninstall.sh" "$@"
  fi
  echo "→ 本地无卸载脚本，尝试在线获取…"
  TMP_UN="$(mktemp)"
  UN_OK=0
  for src in "$RAW_BASE/deploy/uninstall.sh" \
             "https://ghfast.top/$RAW_BASE/deploy/uninstall.sh" \
             "https://gh-proxy.com/$RAW_BASE/deploy/uninstall.sh"; do
    if curl -fsSL --connect-timeout 8 --max-time 30 "$src" -o "$TMP_UN" 2>/dev/null \
       && grep -q "Triune Panel 卸载" "$TMP_UN" 2>/dev/null; then
      UN_OK=1; break
    fi
  done
  if [[ "$UN_OK" -eq 1 ]]; then
    bash "$TMP_UN" "$@"
    RC=$?
    rm -f "$TMP_UN"
    exit "$RC"
  fi
  rm -f "$TMP_UN"
  echo "✘ 无法获取卸载脚本：本地未安装过（或卸载脚本已删除）且在线下载失败。"
  echo "  可手动清理：sudo systemctl disable --now triune-panel.service && sudo rm -rf $INSTALL_DIR"
  exit 1
fi

# ---- --reset-password 直通：忘记密码时的最短路径，无需重装 ----
# 用法: curl -fsSL .../install.sh | sudo bash -s -- --reset-password
#       curl -fsSL .../install.sh | sudo bash -s -- --reset-password --keep-2fa
if [[ "${1:-}" == "--reset-password" || "${1:-}" == "reset-password" ]]; then
  shift
  RP_BIN="$INSTALL_DIR/triune-panel"
  if [[ ! -x "$RP_BIN" ]]; then
    echo "✘ 未找到可执行文件 ${RP_BIN}，请先安装面板（或不带参数运行本脚本）"
    exit 1
  fi
  if [[ "$(id -u)" -eq 0 ]]; then exec "$RP_BIN" reset-password --data "$INSTALL_DIR/data" "$@"; fi
  if command -v sudo >/dev/null 2>&1; then exec sudo "$RP_BIN" reset-password --data "$INSTALL_DIR/data" "$@"; fi
  echo "✘ 需要 root 权限（或安装 sudo）才能重置密码"
  exit 1
fi

# ---- 权限处理：特权步骤单独用 sudo 执行，脚本主体可在普通用户下运行 ----
# 背景：常见踩坑是「目录已存在但属主是 root，普通用户重装时
#   install: cannot create regular file '/opt/triune-panel/triune-panel': Permission denied」。
#   这里不让脚本整体要求 root，而是把写 /opt、写 systemd、发指令这些动作
#   逐条交给 sudo；已经以 root 运行时则直接执行，不多套一层。
if [[ "$(id -u)" -eq 0 ]]; then
  SUDO=""
elif command -v sudo >/dev/null 2>&1; then
  SUDO="sudo"
else
  SUDO=""
fi

# 需要 root 才能完成的操作；无 sudo 且非 root 时给出可执行的指引
need_root() {
  if [[ -n "$SUDO" || "$(id -u)" -eq 0 ]]; then
    return 0
  fi
  echo ""
  echo "✘ 该操作需要 root 权限（当前用户: $(id -un)，且系统无 sudo 命令）"
  echo "  可选方案："
  echo "    1) 用 root 执行本脚本:  curl -fsSL $RAW_BASE/deploy/install.sh | sudo bash"
  echo "    2) 安装到用户目录（无需 root）:  TRIUNE_INSTALL_DIR=\$HOME/triune-panel bash install.sh"
  echo ""
  exit 1
}

# 候选镜像池（与 GitHub 原始地址同池竞争，运行时按实测速度自动择优）
MIRRORS=(
  "https://ghfast.top/"
  "https://gh-proxy.com/"
  "https://gh-proxy.org/"
  "https://ghproxy.cn/"
  "https://gh-proxy.net/"
  "https://ghproxy.net/"
  "https://gh.ddlc.top/"
  "https://ghproxy.link/"
)

# ---- 架构检测 ----
ARCH="${1:-}"
WANT_TAG="${2:-}"
if [[ -z "$ARCH" ]]; then
  MACHINE="$(uname -m 2>/dev/null || true)"
  if [[ -z "$MACHINE" ]]; then
    echo "✘ 无法检测系统架构（uname 命令不可用）"
    echo "  请手动指定架构:  bash install.sh amd64   或   bash install.sh arm64"
    exit 1
  fi
  case "$MACHINE" in
    x86_64|amd64)  ARCH=amd64 ;;
    aarch64|arm64) ARCH=arm64 ;;
    *) echo "✘ 不支持的架构: ${MACHINE}，可用参数指定 amd64/arm64"; exit 1 ;;
  esac
fi
case "$ARCH" in amd64|arm64) ;; *) echo "✘ 架构参数只能是 amd64 或 arm64"; exit 1 ;; esac

BIN_NAME="triune-panel-linux-${ARCH}"

# 脚本自身是否是「真实文件」。
# 管道执行（curl ... | bash）时 BASH_SOURCE 为空、$0=bash，dirname 会落到 "."
# 再 pwd 出来就是**执行命令时的当前目录**。早前用它判定离线模式，结果只要
# 当前目录里躺着一个旧的 triune-panel-linux-<arch>，重跑安装就会静默装回旧版本
# （离线模式没有目标 tag，连版本比对都跳过）。所以离线判定必须区分这两者。
SCRIPT_PATH="${BASH_SOURCE[0]:-}"
if [[ -n "$SCRIPT_PATH" && -f "$SCRIPT_PATH" ]]; then
  SCRIPT_DIR="$(cd "$(dirname "$SCRIPT_PATH")" && pwd)"
  SCRIPT_IS_FILE=1
else
  SCRIPT_DIR="$(pwd)"
  SCRIPT_IS_FILE=0
fi

# ============================================================
# 版本解析：先确定"要装哪个版本"，再按 tag 拼固定 URL。
#
# 为什么不用 releases/latest：
#   releases/latest 是一条 302，很多加速镜像/CDN 会缓存这条重定向，
#   缓存期内即使仓库已经发了新 Release，镜像仍会把你导向旧 tag，
#   于是"装到的还是旧版本"。所以这里先解析出真实 tag，
#   再拼 releases/download/<tag>/<file> 这种不可变 URL。
# ============================================================
resolve_latest_tag() {
  # 1) GitHub API（最权威，带 tag_name）
  local tag json
  # `curl | grep -m1` 在 pipefail 下是竞态：grep 取到第一处就关管道，curl 吃 SIGPIPE
  # 退出非零，整条命令替换跟着失败。先把响应落到变量，再对变量做 grep。
  json=$(curl -fsSL --connect-timeout 8 --max-time 20 \
        -H "Accept: application/vnd.github+json" \
        "https://api.github.com/repos/$REPO/releases/latest" 2>/dev/null) || true
  tag=$(grep -m1 '"tag_name"' <<<"$json" | sed -E 's/.*"tag_name"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/') || true
  if [[ -n "$tag" ]]; then printf '%s' "$tag"; return 0; fi

  # 2) releases/latest 的 302 Location（API 不可用时的退路）
  tag=$(curl -fsSI --connect-timeout 8 --max-time 20 \
        "https://github.com/$REPO/releases/latest" 2>/dev/null \
        | tr -d '\r' | grep -i '^location:' | sed -E 's#.*/releases/tag/([^/[:space:]]+).*#\1#' | head -1) || true
  if [[ -n "$tag" ]]; then printf '%s' "$tag"; return 0; fi

  return 1
}

# 读取目标版本对应资产的 sha256（优先 API，其次 sha256sums.txt 资产）
# 从 /releases/tags/<tag> 的 JSON 里取某个资产的字段。
# 为什么不再用 grep/sed 切段：真实响应是多行 pretty JSON，而且每个 asset 里还嵌着
# uploader 对象——按 `{` 切段会把 name 与 digest 切进两段，按行 grep 只能看到半截。
# 旧写法在真机上永远取不到 digest：每次安装都静默改走 sha256sums.txt，API 侧的
# 校验与 asset id 兜底形同虚设（离线测试的桩是平铺结构，替生产把这个缺陷盖住了）。
# 没有 python3 时不猜：返回空，让调用方走 sums 退路——那条路本来就在，且可靠。
asset_field() { # asset_field <release_json> <bin_name> <sha|id>
  local json="$1" bin="$2" field="$3"
  command -v python3 >/dev/null 2>&1 || return 0
  printf '%s' "$json" | BIN="$bin" FIELD="$field" python3 -c '
import json, os, sys
try:
    rel = json.load(sys.stdin)
except Exception:
    sys.exit(0)
want = os.environ["BIN"]
field = os.environ["FIELD"]
for a in rel.get("assets", []):
    if a.get("name") != want:
        continue
    if field == "sha":
        d = (a.get("digest") or "").strip()
        if d.startswith("sha256:"):
            print(d.split(":", 1)[1])
    else:
        print(a.get("id") or "")
    break
' 2>/dev/null || true
}

resolve_sha256() { # resolve_sha256 <tag> <bin_name> [release_json]
  # 第三参数是调用方已经取到的 /releases/tags/<tag> JSON：一次请求同时拿
  # 校验和与 asset id，别为了兜底地址再打一次匿名 API（限额只有 60/h）。
  local tag="$1" bin="$2" sha="" meta=""
  # 传了第三参数就表示调用方已经取过元数据（哪怕为空、取失败），别再打一次
  # 匿名 API；旧的两参数调用仍保持「自己取」的行为。
  if [[ $# -ge 3 ]]; then
    meta="${3:-}"
  else
    meta=$(curl -fsSL --connect-timeout 8 --max-time 25 \
          -H "Accept: application/vnd.github+json" \
          "https://api.github.com/repos/$REPO/releases/tags/$tag" 2>/dev/null) || true
  fi
  if [[ -n "$meta" ]]; then
    sha=$(asset_field "$meta" "$bin" sha)
  fi
  if [[ -n "$sha" ]]; then printf '%s' "$sha"; return 0; fi

  # 退路：Release 附带的 sha256sums.txt
  local sums
  sums=$(curl -fsSL --connect-timeout 8 --max-time 20 \
         "https://github.com/$REPO/releases/download/$tag/sha256sums.txt" 2>/dev/null) || true
  sha=$(printf '%s' "$sums" | awk -v b="$bin" '$2==b{print $1; exit}')
  if [[ -n "$sha" ]]; then printf '%s' "$sha"; return 0; fi

  return 1
}

# 从同一份 Release JSON 里取出资产的 id，拼成 API 直连兜底地址。
# github.com/.../releases/download 的边缘节点会间歇 504；api.github.com 的
# asset 端点走的是对象存储，通常还活着。id<=0 或解析不到就返回 1（不兜底）。
resolve_asset_id() { # resolve_asset_id <bin_name> <release_json>
  local bin="$1" json="${2:-}" id=""
  [[ -n "$json" ]] || return 1
  id=$(asset_field "$json" "$bin" id)
  [[ "$id" =~ ^[0-9]+$ ]] || return 1
  printf '%s' "$id"
}

# 计算本地文件 sha256（兼容 sha256sum / shasum / openssl）
file_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" 2>/dev/null | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" 2>/dev/null | awk '{print $1}'
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 "$1" 2>/dev/null | awk '{print $NF}'
  else
    return 1
  fi
}

# ---- 源探测：并行测试 原始地址 + 各镜像，按响应速度排出可用源顺序 ----
# 探测用 Range 请求只取前 1KB，既快又能验证"该源真能吐出二进制"：
#   - 必须返回 206/200 且 content-type 不是 html（html = 反爬/挑战页假响应）
#   - 实测 ghproxy.cn / ghproxy.link 会返回 200 + HTML 挑战页，必须剔除
rank_sources() { # rank_sources <探测URL>
  local probe="$1"
  local tmp; tmp=$(mktemp -d)
  local bases=("" "${MIRRORS[@]}")
  local i=0
  for b in "${bases[@]}"; do
    (
      local r
      r=$(curl -fsL -r 0-1023 -o /dev/null --connect-timeout 5 --max-time 10 \
            -w '%{time_total}|%{http_code}|%{content_type}' "${b}${probe}" 2>/dev/null || echo "999|000|")
      local t="${r%%|*}"; local rest="${r#*|}"
      local code="${rest%%|*}"; local ct="${rest#*|}"
      # 只认 200/206 + 非 HTML + 有实际字节
      if [[ ("$code" == "200" || "$code" == "206") && "$ct" != *html* && "$t" != "999" ]]; then
        printf '%s\t%s\n' "$t" "$b" > "$tmp/$i"
      fi
    ) &
    i=$((i+1))
  done
  wait
  # 输出按耗时升序的 base 列表（空串=直连）
  sort -n "$tmp"/* 2>/dev/null | cut -f2 || true
  rm -rf "$tmp"
}

# ---- 下载：按择优顺序尝试；任一源失败（下载失败/校验不过）自动换下一个 ----
# 用法: dl <输出文件> <期望sha256> <URL> [API 兜底 URL]
# 最后一个候选是 GitHub API 的 asset 直连：官方 releases/download 边缘 504、
# 加速镜像又都不可用的时候，至少还有一条不依赖第三方镜像的路。
# ---- 完整性校验：sha256 不符说明拿到的是损坏/旧内容，必须换源 ----
dl_verify_sha() { # dl_verify_sha <文件> <期望sha256> → 0 通过/无校验，1 不匹配
  local f="$1" want="$2" got
  [[ -n "$want" ]] || return 0
  got=$(file_sha256 "$f" || true)
  if [[ -z "$got" ]]; then
    echo "  ✗ 无法计算 sha256（缺少 sha256sum/shasum/openssl），跳过校验"
    return 0
  fi
  if [[ "$got" != "$want" ]]; then
    echo "  ✗ sha256 不匹配（期望 ${want:0:16}… 实得 ${got:0:16}…）—— 该源返回的不是当前版本，换下一个源"
    return 1
  fi
  echo "  ✓ sha256 校验通过"
  return 0
}

dl() { # dl <输出文件> <期望sha256> <完整URL> [API 兜底URL]
  local out="$1" want_sha="$2" url="$3" api_url="${4:-}"
  local base ordered=()
  if [[ -n "$GH_PROXY" ]]; then
    ordered=("${GH_PROXY%/}/")
  fi
  # 自动探测择优（GH_PROXY 已在首位，探测结果紧随其后兜底；空行=直连）
  while IFS= read -r b; do
    ordered+=("$b")
  done < <(rank_sources "$url")
  if [[ ${#ordered[@]} -eq 0 ]]; then
    # 探测全部失败（可能断网/仓库不可见）——退回静态顺序兜底
    ordered=("" "${MIRRORS[@]}")
  fi
  for base in "${ordered[@]}"; do
    local label="${base:-GitHub 直连}"
    echo "→ 下载 ${label}${url}"
    rm -f "$out"
    # --speed-time/--speed-limit: 15 秒内速度低于 10KB/s 判定失败，切换下一源
    if ! curl -fL --connect-timeout 8 --retry 1 \
         --speed-time 15 --speed-limit 10240 \
         -o "$out" "${base}${url}" 2>/dev/null; then
      echo "  ✗ 下载失败，尝试下一个源"
      continue
    fi
    if ! dl_verify_sha "$out" "$want_sha"; then
      continue
    fi
    return 0
  done
  # 所有常规候选都失败，最后试一次 API asset 直连（不套任何镜像前缀）。
  if [[ -n "$api_url" ]]; then
    echo "→ 下载 GitHub API 直连（不走镜像）${api_url}"
    rm -f "$out"
    # asset 端点必须带这个 Accept 才回二进制，否则下到的是 JSON 元数据。
    if curl -fL --connect-timeout 8 --retry 1 \
         --speed-time 15 --speed-limit 10240 \
         -H 'Accept: application/octet-stream' \
         -o "$out" "$api_url" 2>/dev/null && dl_verify_sha "$out" "$want_sha"; then
      return 0
    fi
  fi
  return 1
}

# ---- 获取二进制 ----
TMP_BIN=$(mktemp)

# 离线模式的判定（见上文 SCRIPT_IS_FILE 的说明）：
#   · TRIUNE_OFFLINE=1  —— 显式要求离线，找不到包就报错，不偷偷联网
#   · 脚本是真实文件、且同目录有对应架构的包 —— 即「下载了 install.sh + 二进制」的用法
#   · 管道执行（curl | bash）一律走在线，**不再**因为当前目录里有同名文件就离线
OFFLINE_BIN=""
if [[ "${TRIUNE_OFFLINE:-0}" == "1" ]]; then
  for cand in "$SCRIPT_DIR/$BIN_NAME" "$(pwd)/$BIN_NAME"; do
    [[ -f "$cand" ]] && { OFFLINE_BIN="$cand"; break; }
  done
  if [[ -z "$OFFLINE_BIN" ]]; then
    echo ""
    echo "✘ 指定了 TRIUNE_OFFLINE=1，但没找到 $BIN_NAME"
    echo "  查找位置: $SCRIPT_DIR/ 与 $(pwd)/"
    echo "  请把 $BIN_NAME 放到上述目录之一，或去掉 TRIUNE_OFFLINE 走在线安装"
    echo ""
    rm -f "$TMP_BIN"; exit 1
  fi
elif [[ "$SCRIPT_IS_FILE" -eq 1 && -f "$SCRIPT_DIR/$BIN_NAME" ]]; then
  OFFLINE_BIN="$SCRIPT_DIR/$BIN_NAME"
fi

if [[ -n "$OFFLINE_BIN" ]]; then
  echo "→ 离线模式：使用本地 $OFFLINE_BIN"
  echo "  ⚠ 离线模式不联网核对最新版本，只保证「不降级」；要装最新版请走在线安装"
  cp "$OFFLINE_BIN" "$TMP_BIN"
else
  echo "→ 检测架构: $ARCH"

  # ---- 步骤1：确定目标版本 ----
  if [[ -n "$WANT_TAG" ]]; then
    TAG="$WANT_TAG"
    echo "→ 指定版本: $TAG"
  else
    echo "→ 正在解析最新版本..."
    TAG=$(resolve_latest_tag || true)
    if [[ -z "$TAG" ]]; then
      echo ""
      echo "✘ 无法解析最新版本（GitHub API 与 releases/latest 均不可达）"
      echo "  可能原因：网络受限、仓库为私有、或代理未放行 api.github.com"
      echo "  解决办法："
      echo "    · 指定版本重试:  .../install.sh | bash -s -- $ARCH v0.8.0"
      echo "    · 手动指定镜像:  .../install.sh | bash -s -- $ARCH   （配合 GH_PROXY=）"
      echo ""
      rm -f "$TMP_BIN"
      exit 1
    fi
    echo "→ 最新版本: $TAG"
  fi

  # ---- 步骤2：一次取 Release 元数据，同时拿到校验和与 asset id ----
  echo "→ 正在获取 ${TAG} 的校验和..."
  REL_JSON="$(curl -fsSL --connect-timeout 8 --max-time 25 \
    -H "Accept: application/vnd.github+json" \
    "https://api.github.com/repos/${REPO}/releases/tags/${TAG}" 2>/dev/null)" || REL_JSON=""
  WANT_SHA=$(resolve_sha256 "$TAG" "$BIN_NAME" "$REL_JSON" || true)
  ASSET_ID=$(resolve_asset_id "$BIN_NAME" "$REL_JSON" || true)
  if [[ -n "$WANT_SHA" ]]; then
    echo "  sha256: ${WANT_SHA:0:16}…"
  else
    echo "  (未获取到 sha256，将只做版本号校验)"
  fi

  # ---- 步骤3：按固定 tag URL 下载（不用 latest，避免镜像缓存旧版本）----
  ASSET_URL="https://github.com/${REPO}/releases/download/${TAG}/${BIN_NAME}"
  API_ASSET_URL=""
  if [[ -n "$ASSET_ID" ]]; then
    API_ASSET_URL="https://api.github.com/repos/${REPO}/releases/assets/${ASSET_ID}"
  fi
  echo "→ 正在探测下载源（GitHub 原始地址 + ${#MIRRORS[@]} 个镜像，自动择优）..."
  dl "$TMP_BIN" "$WANT_SHA" "$ASSET_URL" "$API_ASSET_URL" \
     || { echo "✘ 全部下载源均失败或校验不通过";
          echo "  请检查网络；若仓库为私有，匿名无法拉取，请将仓库设为 Public 或改用离线安装";
          rm -f "$TMP_BIN"; exit 1; }
fi
chmod +x "$TMP_BIN"

# ---- 版本确认（同时校验二进制可执行，架构不匹配/文件损坏时立即中止）----
if ! BIN_VER_OUT=$("$TMP_BIN" -version 2>/dev/null); then
  echo ""
  echo "✘ 下载的二进制无法执行，可能架构不匹配或文件已损坏"
  echo "  目标架构: $ARCH  （uname -m = $(uname -m)）"
  echo "  文件信息: $(file "$TMP_BIN" 2>/dev/null || ls -la "$TMP_BIN")"
  echo "  请手动指定架构参数重试:  .../install.sh | bash -s -- amd64   或   .../install.sh | bash -s -- arm64"
  echo ""
  rm -f "$TMP_BIN"
  exit 1
fi
# 输出形如: triune-panel v0.8.0 (linux/arm64)
GOT_VER=$(printf '%s' "$BIN_VER_OUT" | awk '{print $2}')
echo "→ 下载完成: $BIN_VER_OUT"
# ---- 版本必须等于目标 tag —— 挡住"镜像返回旧版本"的最后一道闸 ----
if [[ -n "${TAG:-}" && -n "$GOT_VER" && "$GOT_VER" != "$TAG" ]]; then
  echo ""
  echo "✘ 版本校验失败：期望 ${TAG}，实际 $GOT_VER"
  echo "  该源返回的是旧版本（可能是镜像缓存未更新），请重试或指定其它镜像："
  echo "    GH_PROXY=https://ghfast.top bash install.sh $ARCH $TAG"
  echo ""
  rm -f "$TMP_BIN"
  exit 1
fi
# ---- 不允许降级：目标版本必须不低于已安装版本 ----
OLD_VER=""
if [[ -x "$INSTALL_DIR/triune-panel" ]]; then
  OLD_VER=$("$INSTALL_DIR/triune-panel" -version 2>/dev/null | awk '{print $2}' || true)
fi
if [[ -n "$OLD_VER" && -n "$GOT_VER" && "$GOT_VER" != "$OLD_VER" ]]; then
  # 仅做字符串比较：vX.Y.Z 数字段逐段比大小
  ver_lt() {
    local a="${1#v}" b="${2#v}"
    local IFS=.
    local -a A=($a) B=($b)
    for i in 0 1 2; do
      local x="${A[$i]:-0}" y="${B[$i]:-0}"
      x=$((10#${x:-0})); y=$((10#${y:-0}))
      [[ "$x" -lt "$y" ]] && return 0
      [[ "$x" -gt "$y" ]] && return 1
    done
    return 1
  }
  if ver_lt "$GOT_VER" "$OLD_VER"; then
    echo ""
    echo "✘ 拒绝降级：已安装版本 $OLD_VER 高于本次获取到的 $GOT_VER"
    echo "  如确认需要降级，请手动指定版本:  .../install.sh | bash -s -- $ARCH $GOT_VER"
    echo ""
    rm -f "$TMP_BIN"
    exit 1
  fi
fi

# ---- 停旧实例（升级场景）----
# 判据是「谁在监听面板端口」，不是「有没有同名 systemd 单元」。
#
# 旧实现只在 UNIT_EXISTS=1 时发 systemctl stop，然后立刻采样一次端口。两个坑：
#   1) 单元不存在（手动 nohup / docker / openrc / 单元名改过 / systemd 不可用）时
#      它一个进程都不停，紧接着就撞上端口检查。占用者恰恰是面板自己，用户看到的是
#      「端口仍被占用，新版本不会生效」——而脚本从没说过该杀谁，也没试过自己杀；
#   2) 单元存在时，systemctl stop 返回后进程可能还在收尾（停内核、刷库），
#      监听套接字尚未关闭，单次采样会把「正在退出」判成「还在服务」。
#
# 所以改成：先按单元停 → 轮询等端口真正释放 → 仍有占用就按 PID 判断
# 「是不是面板自己」：是就结束它（这是升级，不是重装别人的服务），
# 不是就带着完整信息中止，绝不替用户杀无关进程。
# 「装了 systemctl 但 systemd 没在跑」（容器里很常见，镜像带 systemd 却以别的 init 启动）
# 和「压根没有 systemd」要当成同一种情况处理。/run/systemd/system 是 systemd 运行时
# 才有的目录，这是判断它真的在管进程的标准做法。
HAVE_SYSTEMD=0
if command -v systemctl >/dev/null 2>&1 && [[ -d /run/systemd/system ]]; then
  HAVE_SYSTEMD=1
fi

UNIT_EXISTS=0
if [[ "$HAVE_SYSTEMD" -eq 1 ]] && grep -q "^$SERVICE" < <(systemctl list-unit-files 2>/dev/null); then
  UNIT_EXISTS=1
fi

# 本次是否「由脚本亲手结束了非 systemd 托管的面板进程」——是的话装完要拉起来
PANEL_KILLED_MANUAL=0
# 面板是否是容器里的 PID 1：是的话**不能**停它（停它等于停整个容器，脚本自己也活不了），
# 只能把新二进制放好，让用户重启容器
PANEL_IS_INIT=0
PANEL_OLD_ARGS=()
PANEL_OLD_PID=""

# 给人看的原始行（ss/lsof/netstat 三者取其一）
port_listener_lines() {
  if command -v ss >/dev/null 2>&1; then
    $SUDO ss -lptnH "sport = :$PANEL_PORT" 2>/dev/null | head -5
  elif command -v lsof >/dev/null 2>&1; then
    $SUDO lsof -nP -iTCP:"$PANEL_PORT" -sTCP:LISTEN 2>/dev/null | tail -n +2 | head -5
  elif command -v netstat >/dev/null 2>&1; then
    $SUDO netstat -lptn 2>/dev/null | grep -E "[:.]${PANEL_PORT}[[:space:]]" | head -5
  fi
}

# 无 ss/lsof 时的兜底：从 /proc 按监听套接字 inode 反查持有者。
# state 0A = TCP_LISTEN；只看 LISTEN，避免把 TIME_WAIT 的连接当成占用。
port_pids_from_proc() {
  local hex inodes pid fd link
  [[ -r /proc/net/tcp ]] || return 0
  hex=$(printf '%04X' "$PANEL_PORT")
  inodes=$(awk -v p=":$hex" 'NR>1 && $2 ~ p"$" && $4=="0A" {print $10}' \
           /proc/net/tcp /proc/net/tcp6 2>/dev/null | sort -u)
  [[ -n "$inodes" ]] || return 0
  for pid in /proc/[0-9]*; do
    [[ -d "$pid/fd" ]] || continue
    for fd in "$pid"/fd/*; do
      link=$(readlink "$fd" 2>/dev/null) || continue
      case "$link" in
        "socket:["*"]")
          for i in $inodes; do
            if [[ "$link" == "socket:[$i]" ]]; then printf '%s\n' "${pid#/proc/}"; break; fi
          done ;;
      esac
    done
  done | sort -u
}

port_listener_pids() {
  local pids=""
  if command -v ss >/dev/null 2>&1; then
    pids=$($SUDO ss -lptnH "sport = :$PANEL_PORT" 2>/dev/null \
           | grep -o 'pid=[0-9][0-9]*' | cut -d= -f2 | sort -u)
  fi
  if [[ -z "$pids" ]] && command -v lsof >/dev/null 2>&1; then
    pids=$($SUDO lsof -nP -t -iTCP:"$PANEL_PORT" -sTCP:LISTEN 2>/dev/null | sort -u)
  fi
  if [[ -z "$pids" ]]; then pids=$(port_pids_from_proc); fi
  printf '%s\n' "$pids" | grep -E '^[0-9]+$' | sort -u || true
}

# 端口上有没有人在应答：纯 TCP 连接，不需要任何权限，也不需要 ss/lsof。
# 用来兜住「枚举不到占用者」这种情况——枚举为空可能只是没权限，不是没人监听。
port_answers() {
  local h=127.0.0.1
  if (exec 3<>"/dev/tcp/$h/$PANEL_PORT") 2>/dev/null; then return 0; fi
  if command -v curl >/dev/null 2>&1; then
    curl -s -o /dev/null --noproxy '*' --connect-timeout 1 --max-time 2 \
      "http://$h:$PANEL_PORT/" >/dev/null 2>&1 && return 0
  fi
  return 1
}

# 进程的可执行文件路径；Linux 上二进制被替换后 readlink 会带 " (deleted)" 后缀，
# 不剥掉就认不出「这就是面板自己」——正好是升级场景。
# 没有 /proc 时用 lsof，但必须限定 -a -d txt（只要可执行文件），
# 否则第一行拿到的是进程的 cwd，永远匹配不上面板。
pid_exe() {
  local p=""
  p=$(readlink "/proc/$1/exe" 2>/dev/null) || true
  if [[ -z "$p" ]] && command -v lsof >/dev/null 2>&1; then
    p=$($SUDO lsof -nP -p "$1" -a -d txt -Fn 2>/dev/null | sed -n 's/^n//p' | head -1)
  fi
  printf '%s' "$p" | sed 's/ (deleted)$//'
}

pid_cmdline() {
  local c=""
  if [[ -r "/proc/$1/cmdline" ]]; then
    c=$(tr '\0' ' ' < "/proc/$1/cmdline" 2>/dev/null) || true
  fi
  # ps 在某些受限环境（容器安全策略、沙箱）里不可用，拿不到就算了，
  # 调用方只把它当「给人看的补充信息」
  if [[ -z "$c" ]]; then c=$(ps -o command= -p "$1" 2>/dev/null) || true; fi
  printf '%s' "$c" | sed 's/[[:space:]]*$//'
}

# 进程所属的 systemd 单元（拿不到则为空）。用于「单元名不是 triune-panel.service、
# 或它其实被另一个 unit 托管」时优先走 systemctl，而不是直接 SIGKILL。
pid_unit() {
  [[ -r "/proc/$1/cgroup" ]] || return 0
  sed -n 's|.*/\([^/]*\.service\).*|\1|p' "/proc/$1/cgroup" 2>/dev/null | head -1
}

# 进程是否跑在容器里：看 cgroup 里有没有容器运行时留下的路径片段。
# 用来避免「在宿主机上把容器里的面板杀了」——那等于停掉整个容器；有 restart 策略的
# 还会被立刻拉起来，于是端口永远占用，看起来就像「升级不生效」。而且容器内的数据卷
# 不在宿主机的安装目录里，宿主机脚本既换不了容器里的二进制，也拉不起容器里的进程。
cgroup_is_container() {
  case "${1:-}" in
    *docker*|*kubepods*|*containerd*|*libpod*|*podman*|*lxc*) return 0 ;;
  esac
  return 1
}

pid_in_container() {
  [[ -r "/proc/$1/cgroup" ]] || return 1
  cgroup_is_container "$(cat "/proc/$1/cgroup" 2>/dev/null || true)"
}

# 本脚本自己是否跑在「会随进程一起消失」的容器里：是的话杀面板可能连带容器一起退出，
# 脚本自己也活不了。
# 故意不看 lxc / systemd-nspawn：那种「整机容器」（廉价 VPS 常见）里面板只是个普通进程，
# 结束它不会带走整台环境，照常「杀 + 拉起」才是对的。
self_in_container() {
  if [[ -f /.dockerenv || -f /.containerenv ]]; then return 0; fi
  if [[ -n "${KUBERNETES_SERVICE_HOST:-}" ]]; then return 0; fi
  [[ -r /proc/self/cgroup ]] || return 1
  case "$(cat /proc/self/cgroup 2>/dev/null || true)" in
    *docker*|*kubepods*|*containerd*|*libpod*|*podman*) return 0 ;;
  esac
  return 1
}

is_panel_exe() {
  case "$(basename "${1:-}" 2>/dev/null)" in
    triune-panel|triune-panel.exe) return 0 ;;
    *) return 1 ;;
  esac
}

print_listener_details() {
  local pid unit
  for pid in "$@"; do
    echo "    PID $pid  可执行: $(pid_exe "$pid")"
    echo "           命令行: $(pid_cmdline "$pid")"
    unit=$(pid_unit "$pid")
    [[ -n "$unit" ]] && echo "           所属单元: $unit"
  done
  return 0
}

# 轮询到端口真正释放（单位：秒）。进程收到 SIGTERM 后会先收尾再关套接字，
# 单次采样必然误判，必须等。
wait_port_free() {
  local max="${1:-10}" i=0
  while [[ "$i" -lt $((max * 2)) ]]; do
    if [[ -z "$(port_listener_pids)" && -z "$(port_listener_lines)" ]]; then return 0; fi
    sleep 0.5
    i=$((i + 1))
  done
  [[ -z "$(port_listener_pids)" && -z "$(port_listener_lines)" ]]
}

stop_existing_panel() {
  local pids pid exe unit
  local -a ours=() others=()

  # (1) 优先交给 systemd：它能连子进程一起收，也不会漏掉 ExecStart 里的参数
  if [[ "$UNIT_EXISTS" -eq 1 ]] && systemctl is-active --quiet "$SERVICE" 2>/dev/null; then
    echo "→ 检测到已有安装，停止旧服务 ${SERVICE}（数据目录保留）"
    $SUDO systemctl stop "$SERVICE" 2>/dev/null || true
    if wait_port_free 10; then return 0; fi
    echo "  ${SERVICE} 已停止，但 $PANEL_PORT 仍被占用，继续按进程排查"
  fi

  # (2) 端口上还有监听者吗
  pids="$(port_listener_pids)"
  if [[ -z "$pids" ]]; then
    if [[ -n "$(port_listener_lines)" ]]; then
      echo ""
      echo "✘ 端口 $PANEL_PORT 仍被占用，且无法识别占用进程（权限不足或工具缺失）"
      echo "  占用者："
      port_listener_lines | sed 's/^/    /'
      echo "  请用 root 重跑本脚本（sudo bash install.sh），或手动结束该进程后重试"
      echo ""
      return 1
    fi
    # 看不到占用者 ≠ 没人占。非 root 且没装 ss/lsof 时枚举会全空（/proc/<pid>/fd
    # 也读不到别人的），这时若直接往下走，就会把二进制换掉、旧进程继续用旧 inode
    # 服务——用户看到的是「装完了，页面还是旧版本」。所以这里做一个不需要权限的
    # 连通性探测：有人在应答就停下来说清楚，别装作端口是空的。
    if port_answers; then
      echo ""
      echo "✘ 端口 $PANEL_PORT 有服务在应答，但看不到是哪个进程（权限不足或缺少 ss/lsof）"
      echo "  这种情况下换二进制不会生效：旧进程会继续用旧文件服务，页面仍显示旧版本。"
      echo "  处理：用 root 重跑（curl … | sudo bash），或先装 iproute2 / lsof 再重试"
      echo ""
      return 1
    fi
    return 0
  fi

  # (3) 分类：占用者是面板自己，还是别的程序
  for pid in $pids; do
    exe="$(pid_exe "$pid")"
    if is_panel_exe "$exe"; then ours+=("$pid"); else others+=("$pid"); fi
  done

  if [[ ${#others[@]} -gt 0 ]]; then
    echo ""
    echo "✘ 端口 $PANEL_PORT 被非面板进程占用，换二进制也不会生效，已中止"
    echo "  占用者："
    print_listener_details "${others[@]}"
    echo "  处理：先结束上面这些进程（sudo kill <PID>，或停掉它所属的服务），再重跑本脚本。"
    echo "        若它其实就是面板（改了名字/自编译），请先把 PANEL_PORT 换成别的端口。"
    echo ""
    return 1
  fi

  # (3.4) 容器边界：占着端口的面板跑在容器里，而本脚本在宿主机上。
  #       杀它 = 停掉整个容器，配了 restart 策略的还会被立刻拉起来（端口继续被占，
  #       看起来就是「怎么升都不生效」）；而且宿主机的安装目录和容器内的数据卷是
  #       两回事，就算换了文件也换不到容器里那份。所以不杀、不装，把做法说清楚。
  if ! self_in_container; then
    for pid in "${ours[@]}"; do
      if pid_in_container "$pid"; then
        echo ""
        echo "✘ 端口 ${PANEL_PORT} 上的面板跑在容器里，不是本机安装的实例"
        print_listener_details "$pid"
        echo "  本脚本在宿主机上改不了容器内的二进制，也不会去杀容器里的进程"
        echo "  （杀了等于停容器；配了 restart 策略的会被立刻拉起来，端口还是被占）。"
        echo ""
        echo "  处理：在容器里升级后重建容器，例如"
        echo "    docker compose pull && docker compose up -d"
        echo "  或进入容器执行：docker exec -it <容器名> bash，再在里面跑本脚本"
        echo ""
        return 1
      fi
    done
  fi

  # (3.5) 面板就在本容器内（常见于面板是容器主进程 PID 1）。杀掉它 = 杀掉整个容器，
  #       脚本自己也会跟着死，所以不杀，改为「新二进制就位 + 重启容器」，在装完后提示。
  if [[ " ${ours[*]} " == *" 1 "* ]]; then
    PANEL_IS_INIT=1
    echo "→ 面板在本容器内是 PID 1（pid=1），不停止它（停止会连带容器一起消失）"
    echo "  新二进制放好后重启容器即可生效"
    return 0
  fi
  if self_in_container; then
    PANEL_IS_INIT=1
    echo "→ 本脚本运行在容器内，结束面板会连带容器一起退出（脚本自己也会被带走），不停止它"
    echo "  新二进制放好后重启容器即可生效"
    return 0
  fi

  # (4) 只剩面板自己：手动启动 / openrc / 单元名被改过 / systemd 不可用
  #     （容器里的两种情况已在 3.4 / 3.5 处理掉）。
  #     旧实现在这里一个进程都不停，于是升级永远卡在端口检查。
  echo "→ 面板进程仍占用 ${PANEL_PORT}（不归 $SERVICE 管），结束它以便替换二进制"
  for pid in "${ours[@]}"; do
    echo "    PID $pid  $(pid_exe "$pid")"
  done

  PANEL_KILLED_MANUAL=1
  PANEL_OLD_PID="${ours[0]}"
  # 记下原参数，无 systemd 时按原样拉起（argv[0] 会被新路径替换，这里只留参数）
  read -r -a PANEL_OLD_ARGS <<< "$(pid_cmdline "${ours[0]}")"

  # 如果它其实属于某个 unit（只是名字不叫 triune-panel.service），先交给 systemd
  for pid in "${ours[@]}"; do
    unit=$(pid_unit "$pid")
    if [[ -n "$unit" ]]; then
      echo "    它属于 ${unit}，用 systemctl stop 停"
      $SUDO systemctl stop "$unit" 2>/dev/null || true
    fi
  done
  sleep 0.5

  for pid in "${ours[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then $SUDO kill "$pid" 2>/dev/null || true; fi
  done
  if wait_port_free 10; then
    echo "  ✓ 端口 $PANEL_PORT 已释放"
    return 0
  fi

  # 还在活着：SIGKILL 一次（面板自己的进程，不会有未落盘的数据损失——
  # 配置写盘是同步的，统计口径允许丢最后几秒）
  for pid in "${ours[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then $SUDO kill -9 "$pid" 2>/dev/null || true; fi
  done
  if wait_port_free 5; then
    echo "  ✓ 端口 $PANEL_PORT 已释放（SIGKILL）"
    return 0
  fi

  echo ""
  echo "✘ 结束不掉占用 $PANEL_PORT 的进程，已中止（否则会装上一个不生效的新版本）"
  port_listener_lines | sed 's/^/    /'
  echo "  可能原因：权限不足（用 root 重跑）、被 docker / supervisor 托管、或处于 D 状态。"
  echo ""
  return 1
}

if ! stop_existing_panel; then
  rm -f "$TMP_BIN"; exit 1
fi

# ---- 安装目录准备：不存在则创建，存在但不可写则修正属主 ----
if [[ ! -d "$INSTALL_DIR" ]]; then
  need_root
  echo "→ 创建安装目录 $INSTALL_DIR"
  $SUDO mkdir -p "$INSTALL_DIR"
elif [[ ! -w "$INSTALL_DIR" ]]; then
  # 目录已存在但当前用户写不进去（多半是之前用 root 装的）
  if [[ -n "$SUDO" ]]; then
    echo "→ 安装目录 $INSTALL_DIR 已存在且当前用户无写权限，使用 sudo 修正"
    $SUDO mkdir -p "$INSTALL_DIR"
  else
    echo ""
    echo "✘ 安装目录 $INSTALL_DIR 已存在，但当前用户 $(id -un) 无写权限"
    echo "  目录信息: $(ls -ld "$INSTALL_DIR" 2>/dev/null | awk '{print $1, $3":"$4}')"
    echo "  请用 root 安装:  curl -fsSL $RAW_BASE/deploy/install.sh | sudo bash"
    echo "  或装到用户目录:  TRIUNE_INSTALL_DIR=\$HOME/triune-panel bash install.sh"
    echo ""
    exit 1
  fi
fi

# ---- 安装二进制 ----
if ! $SUDO install -m 755 "$TMP_BIN" "$INSTALL_DIR/triune-panel"; then
  echo ""
  echo "✘ 安装二进制失败：无法写入 $INSTALL_DIR/triune-panel"
  echo "  诊断信息："
  echo "    当前用户: $(id -un) (uid=$(id -u))"
  echo "    目录权限: $(ls -ld "$INSTALL_DIR" 2>/dev/null | awk '{print $1, $3":"$4}' || echo '目录不存在')"
  echo "    磁盘空间: $(df -h "$INSTALL_DIR" 2>/dev/null | awk 'NR==2{print $4" 可用 / "$2" 总计"}' || echo '未知')"
  echo "  常见原因与处理："
  echo "    · 目录属主为 root → 用 sudo 安装:  curl -fsSL $RAW_BASE/deploy/install.sh | sudo bash"
  echo "    · 磁盘空间不足 → 清理后重试:  df -h / && du -sh $INSTALL_DIR"
  echo "    · 文件系统只读 → 检查挂载:  mount | grep ' / '"
  echo ""
  exit 1
fi
rm -f "$TMP_BIN"

# ---- 装一个 tp 短命令 ----
# 同一个二进制，靠 argv[0] 区分：「tp 不带参数」= 看状态，
# 「triune-panel 不带参数」= 启动服务（systemd 的 ExecStart 依赖后者，不能动）。
# 软链失败不算安装失败——面板照样能跑，只是要打全名。
TP_LINK="/usr/local/bin/tp"
if [[ -d /usr/local/bin ]]; then
  if $SUDO ln -sfn "$INSTALL_DIR/triune-panel" "$TP_LINK" 2>/dev/null; then
    echo "→ 已安装命令 ${TP_LINK}（tp help 看用法）"
  else
    echo "→ 未能创建 ${TP_LINK}，可用完整路径: $INSTALL_DIR/triune-panel"
  fi
fi

# ---- 全新安装：生成随机管理密码，落地 bootstrap.creds 由面板首次启动消费 ----
# 面板安全规则：仅当管理密码仍是出厂默认时应用；用户改过密码则该文件被忽略并删除，
# 因此升级安装（data/triune.db 已存在）不会生成，也不影响已有凭据。
PANEL_PASS=""
if [[ ! -f "$INSTALL_DIR/data/triune.db" ]]; then
  need_root
  echo "→ 全新安装：生成随机管理密码（替代默认 admin/admin）"
  # 注意：不能 tr 直接读 /dev/urandom 无限流——head 取够字节退出后 tr 收到
  # SIGPIPE，在 set -o pipefail 下整条管线判失败且输出可能为空。
  # 先 head 限量读 256 字节，再 base64 → 过滤字母数字 → 取 16 位。
  PANEL_PASS="$(head -c 256 /dev/urandom 2>/dev/null | base64 2>/dev/null | tr -dc 'A-Za-z0-9' | head -c 16 || true)"
  if [[ ${#PANEL_PASS} -lt 12 ]]; then
    echo "✘ 随机密码生成失败（系统缺少 /dev/urandom？），中止以免回落到默认密码"
    exit 1
  fi
  $SUDO mkdir -p "$INSTALL_DIR/data"
  printf 'admin_user=admin\nadmin_pass=%s\n' "$PANEL_PASS" \
    | $SUDO tee "$INSTALL_DIR/data/bootstrap.creds" >/dev/null
  $SUDO chmod 600 "$INSTALL_DIR/data/bootstrap.creds"
fi

need_root
# systemd 单元目录通常已存在，但自定义 SYSTEMD_DIR 时可能缺失 —— 先确保存在，
# 否则 tee 写不进去会因 set -e 静默退出，用户看不到原因。
if [[ ! -d "$SYSTEMD_DIR" ]]; then
  echo "→ 创建 systemd 单元目录 $SYSTEMD_DIR"
  $SUDO mkdir -p "$SYSTEMD_DIR"
fi
# systemd ExecStart 的路径必须跟随实际安装目录；路径含空格时需双引号包裹
exec_prefix() {
  case "$1" in
    *[[:space:]]*) printf '"%s"' "$1" ;;
    *) printf '%s' "$1" ;;
  esac
}
UNIT_TMP=$(mktemp)
cat > "$UNIT_TMP" <<'UNIT'
[Unit]
Description=Triune Panel (mihomo/sing-box/xray 管理面板)
After=network.target
Wants=network.target
StartLimitIntervalSec=60
StartLimitBurst=5

[Service]
Type=simple
ExecStart=@EXEC@ -addr @ADDR@ -data @DATA@
Restart=on-failure
RestartSec=3
User=root
LimitNOFILE=65535
# 控制套接字目录：tp 的写操作经 /run/triune-panel/control.sock 交给面板执行。
# 放 tmpfs 是因为停止/重启后自动清空，不会留下上次崩掉的陈尸套接字；
# 0700 目录 + 0600 套接字 + SO_PEERCRED 三层，才叫「只有本机能改」。
RuntimeDirectory=triune-panel
RuntimeDirectoryMode=0700
# 加固：面板必须以 root 跑（绑 :80/:443、改防火墙、fork 内核），
# 所以这里限制的是「它能碰到什么」，而不是降权。
NoNewPrivileges=yes
PrivateTmp=yes
ProtectHome=yes
ProtectSystem=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
RestrictRealtime=yes
LockPersonality=yes
UMask=0027
# 安装目录（自更新替换自身）、数据目录（库/配置/证书/备份）、
# /usr/local/bin（内核二进制默认安装位置）必须可写，否则写入会失败。
ReadWritePaths=@RW@

[Install]
WantedBy=multi-user.target
UNIT
# 监听地址：all=全部网卡；local=仅 127.0.0.1（配合 SSH 隧道使用）
case "$LISTEN_MODE" in
  local) BIND_ADDR="127.0.0.1:$PANEL_PORT" ;;
  *)     BIND_ADDR=":$PANEL_PORT" ;;
esac
sed -i.bak \
  -e "s|@EXEC@|$(exec_prefix "$INSTALL_DIR/triune-panel")|g" \
  -e "s|@DATA@|$(exec_prefix "$INSTALL_DIR/data")|g" \
  -e "s|@RW@|$(exec_prefix "$INSTALL_DIR") $(exec_prefix "$INSTALL_DIR/data") /usr/local/bin|g" \
  -e "s|@ADDR@|$BIND_ADDR|g" "$UNIT_TMP" && rm -f "$UNIT_TMP.bak"
if ! $SUDO tee "${SYSTEMD_DIR%/}/$SERVICE" >/dev/null < "$UNIT_TMP"; then
  echo ""
  echo "✘ 写入 systemd 单元失败: ${SYSTEMD_DIR%/}/$SERVICE"
  echo "  目录信息: $(ls -ld "$SYSTEMD_DIR" 2>/dev/null | awk '{print $1, $3":"$4}' || echo '目录不存在')"
  echo "  请检查该目录是否存在且可写，或用 TRIUNE_SYSTEMD_DIR 指定其他目录"
  echo ""
  rm -f "$UNIT_TMP"
  exit 1
fi
rm -f "$UNIT_TMP"

# ---- 启停服务（无 systemd 的环境自己拉起）----
# 无 systemd 时旧实现只打印「跳过服务注册」，什么也不启动。升级流程如果刚结束掉
# 旧进程（PANEL_KILLED_MANUAL=1），结果就是「二进制换好了、面板没了」——比卡住更糟。
start_panel_manually() {
  local bin="$INSTALL_DIR/triune-panel" log="$INSTALL_DIR/data/panel.log"
  local -a args=()
  # 路径含空格时 cmdline 反解不可靠（read -a 按空白切分），宁可退回默认参数，
  # 也别拿一串被切碎的参数去启动一个起不来的进程。
  if [[ ${#PANEL_OLD_ARGS[@]} -gt 0 && "$INSTALL_DIR" != *" "* ]]; then
    # 丢掉旧 argv[0]（指向已被替换的 inode），只保留 -addr / -data 这类参数
    args=("${PANEL_OLD_ARGS[@]:1}")
  fi
  [[ ${#args[@]} -gt 0 ]] || args=(-addr ":$PANEL_PORT" -data "$INSTALL_DIR/data")

  # 容器里面板常常就是 PID 1：在本脚本里杀自己等于容器当场消失，没法自动拉起
  if [[ "$PANEL_OLD_PID" == "1" || -f /.dockerenv || -f /.containerenv \
        || -n "${KUBERNETES_SERVICE_HOST:-}" ]]; then
    echo ""
    echo "→ 容器 / PID 1 环境：旧进程已结束，新二进制已就位"
    echo "   重启容器即可生效：docker restart <容器名>（或 kubectl rollout restart）"
    echo "   面板是 PID 1 时，脚本无法在自己的进程里重启自己。"
    return 0
  fi

  if [[ ! -d "$INSTALL_DIR/data" ]] && [[ -w "$INSTALL_DIR" ]]; then
    mkdir -p "$INSTALL_DIR/data" 2>/dev/null || true
  fi
  # 能不能拉起，取决于当前用户能否写数据目录（root 或自定义目录安装可以，
  # 装到 /opt 的普通用户不行——那就把命令原样交给用户，别装作做到了）
  if [[ ! -w "$INSTALL_DIR/data" ]]; then
    echo ""
    echo "→ 旧进程已结束，但当前用户无权写 $INSTALL_DIR/data，无法在后台拉起面板。请手动启动："
    echo "    sudo -b $bin ${args[*]} >> $log 2>&1 &"
    return 0
  fi

  echo "→ 无 systemd，按原参数在后台启动面板"
  # setsid 只有 Linux（util-linux）才有，macOS 上没有；没有就退回普通 nohup，
  # 反正脚本退出时 nohup 已经屏蔽了 SIGHUP。
  # 注意别用「空数组 + ${arr[@]}」：bash 3.2（macOS 自带）在 set -u 下会把它
  # 当成 unbound variable 直接报错，而这个脚本是要给别人在 mac 上跑得起来的。
  if command -v setsid >/dev/null 2>&1; then
    nohup setsid "$bin" "${args[@]}" >>"$log" 2>&1 </dev/null &
  else
    nohup "$bin" "${args[@]}" >>"$log" 2>&1 </dev/null &
  fi
  sleep 2
  if [[ -n "$(port_listener_pids)" ]]; then
    echo "  ✓ 已在 $PANEL_PORT 上监听（PID $(port_listener_pids | head -1)），日志：$log"
    return 0
  fi
  echo "  ✘ 没能在 $PANEL_PORT 上监听，日志：$log"
  tail -n 15 "$log" 2>/dev/null | sed 's/^/    /' || true
  return 1
}

if [[ "$HAVE_SYSTEMD" -eq 1 ]]; then
  $SUDO systemctl daemon-reload || true
  $SUDO systemctl enable "$SERVICE" >/dev/null 2>&1 || true
  # 用 restart 而不是 enable --now：后者对「已经在运行」的单元是空操作，
  # 于是升级时会出现「二进制换了、进程没换」。restart 对未运行的单元等价于 start。
  if ! $SUDO systemctl restart "$SERVICE"; then
    echo ""
    echo "✘ systemctl restart $SERVICE 失败，新版本没有跑起来"
    echo "  单元状态："
    systemctl status "$SERVICE" --no-pager -l 2>/dev/null | sed -n '1,12p' | sed 's/^/    /' || true
    echo "  最近日志："
    journalctl -u "$SERVICE" -n 15 --no-pager 2>/dev/null | sed 's/^/    /' || true
    echo "  修掉原因后执行: sudo systemctl restart $SERVICE"
    echo ""
    exit 1
  fi
  SERVICE_STARTED=1
else
  SERVICE_STARTED=0
  echo "→ 未检测到 systemd，跳过服务注册（当前环境可能使用 openrc 等其他 init）"
  if [[ "$PANEL_IS_INIT" -eq 1 ]]; then
    echo "→ 新二进制已就位，重启容器让新版本生效：docker restart <容器名>"
  elif [[ "$PANEL_KILLED_MANUAL" -eq 1 ]]; then
    # 旧进程是我们结束的，拉不起来就必须明说失败——不能让脚本接着打印「安装完成」
    if ! start_panel_manually; then
      echo ""
      echo "✘ 面板没有启动（二进制已就位，但进程没起来）。排查上面日志后手动启动："
      echo "    $INSTALL_DIR/triune-panel -addr :$PANEL_PORT -data $INSTALL_DIR/data"
      echo ""
      exit 1
    fi
  fi
fi

# ---- 卸载脚本落地：卸载从此不依赖网络 ----
$SUDO tee "$INSTALL_DIR/uninstall.sh" >/dev/null <<'UNINSTALL'
#!/usr/bin/env bash
# Triune Panel 卸载脚本（安装时自动落地，本地执行，无需联网）
#   保留数据:   sudo bash /opt/triune-panel/uninstall.sh
#   彻底删除:   sudo bash /opt/triune-panel/uninstall.sh --purge
set -euo pipefail

INSTALL_DIR="${TRIUNE_INSTALL_DIR:-/opt/triune-panel}"
SYSTEMD_DIR="${TRIUNE_SYSTEMD_DIR:-/etc/systemd/system}"
SERVICE=triune-panel.service
PURGE=0
[[ "${1:-}" == "--purge" ]] && PURGE=1

if [[ "$(id -u)" -ne 0 ]]; then
  if command -v sudo >/dev/null 2>&1; then
    SUDO="sudo"
  else
    echo "✘ 卸载需要 root 权限（当前用户 $(id -un)）"
    echo "  请改用: sudo bash $INSTALL_DIR/uninstall.sh"
    exit 1
  fi
else
  SUDO=""
fi

echo "=== Triune Panel 卸载 ==="

# ---- 0. 停用并删除每日自动备份任务 ----
for U in triune-panel-backup.timer triune-panel-backup.service; do
  if [[ -f "${SYSTEMD_DIR%/}/$U" ]]; then
    $SUDO systemctl disable --now "$U" 2>/dev/null || true
    $SUDO rm -f "${SYSTEMD_DIR%/}/$U"
    echo "→ 已删除 $U"
  fi
done
if systemctl list-unit-files 2>/dev/null | grep -q triune-panel-backup; then
  $SUDO systemctl daemon-reload
fi
if [[ -f "$INSTALL_DIR/backup.sh" ]]; then
  $SUDO rm -f "$INSTALL_DIR/backup.sh"
  echo "→ 已删除 $INSTALL_DIR/backup.sh"
fi

# ---- 1. 停止并禁用服务（面板退出时会一并停止其托管的内核进程）----
if systemctl list-unit-files 2>/dev/null | grep -q "^$SERVICE"; then
  echo "→ 停止服务 ${SERVICE}（含其托管的 sing-box / xray / mihomo 内核进程）"
  $SUDO systemctl disable --now "$SERVICE" 2>/dev/null || $SUDO systemctl stop "$SERVICE" 2>/dev/null || true
  sleep 1
else
  echo "→ 未检测到 systemd 服务（可能已卸载）"
fi

# 兜底：确认没有残留的面板进程
if pgrep -f "$INSTALL_DIR/triune-panel" >/dev/null 2>&1; then
  echo "→ 结束残留面板进程"
  $SUDO pkill -f "$INSTALL_DIR/triune-panel" 2>/dev/null || true
  sleep 0.5
fi

# ---- 2. 删除服务单元与二进制 ----
if [[ -f "${SYSTEMD_DIR%/}/$SERVICE" ]]; then
  $SUDO rm -f "${SYSTEMD_DIR%/}/$SERVICE"
  $SUDO systemctl daemon-reload
  echo "→ 已删除服务单元 ${SYSTEMD_DIR%/}/$SERVICE"
fi
if [[ -f "$INSTALL_DIR/triune-panel" ]]; then
  $SUDO rm -f "$INSTALL_DIR/triune-panel"
  echo "→ 已删除二进制 $INSTALL_DIR/triune-panel"
fi
# tp 软链：只删指向本安装的那一个。用户自己可能也有个叫 tp 的命令，
# 无脑 rm 会把别人的东西删掉。
if [[ -L /usr/local/bin/tp ]] && [[ "$(readlink /usr/local/bin/tp)" == "$INSTALL_DIR/triune-panel" ]]; then
  $SUDO rm -f /usr/local/bin/tp
  echo "→ 已删除命令软链 /usr/local/bin/tp"
fi

# ---- 3. 数据目录处理 ----
DATA_DIR="$INSTALL_DIR/data"
if [[ -d "$DATA_DIR" ]]; then
  if [[ $PURGE -eq 1 ]]; then
    echo "→ --purge 模式：删除数据目录 ${DATA_DIR}（含数据库/证书/内核副本/备份）"
    $SUDO rm -rf "$DATA_DIR"
  elif [[ -t 0 ]]; then
    printf "是否同时删除数据目录 %s（数据库、证书、自动备份等，删除后不可恢复）？[y/N] " "$DATA_DIR"
    read -r ans
    if [[ "$ans" == "y" || "$ans" == "Y" ]]; then
      $SUDO rm -rf "$DATA_DIR"
      echo "→ 数据目录已删除"
    else
      echo "→ 数据目录已保留: ${DATA_DIR}（重装脚本会自动复用）"
    fi
  else
    echo "→ 数据目录已保留: ${DATA_DIR}（默认保留，重装可恢复全部数据）"
    echo "  确认不再需要可手动执行: sudo rm -rf $DATA_DIR"
  fi
fi

# ---- 4. 清理脚本自身与空目录 ----
$SUDO rm -f "$INSTALL_DIR/uninstall.sh"
$SUDO rmdir "$INSTALL_DIR" 2>/dev/null || true

echo ""
echo "✔ Triune Panel 卸载完成"
UNINSTALL
$SUDO chmod 755 "$INSTALL_DIR/uninstall.sh"

# ---- 每日自动备份（需 systemd；无 systemd 的环境跳过）----
# 走 triune-panel backup：与手动备份同一套逻辑（排除 backups/ 自身、按时间轮转、
# 可选 age 加密），而不是裸 tar —— 裸 tar 拷运行中的 WAL 库拿不到一致快照。
if [[ "$SERVICE_STARTED" -eq 1 ]]; then
  echo "→ 部署每日自动备份（03:30，保留最近 7 份）"
  $SUDO tee "$INSTALL_DIR/backup.sh" >/dev/null <<'BKSH'
#!/usr/bin/env bash
# Triune Panel 数据目录自动备份（由 systemd timer 每日触发）
#
# 想开启加密：把口令写进 $INSTALL_DIR/backup.pass 并 chmod 600 即可，
# 本脚本检测到该文件非空就自动加 --passphrase-file。
# 注意口令丢失 = 备份永久打不开，请另存一份到密码管理器。
#
# 想开启异地备份：装好 rclone 并 `sudo rclone config` 配好远端后，
# 在 $INSTALL_DIR/backup.env 里写 TRIUNE_BACKUP_REMOTE=r2:triune-backups 即可。
set -euo pipefail
INSTALL_DIR="${TRIUNE_INSTALL_DIR:-/opt/triune-panel}"
BIN="$INSTALL_DIR/triune-panel"
PASS_FILE="${TRIUNE_BACKUP_PASS_FILE:-$INSTALL_DIR/backup.pass}"
KEEP=7

# 可选的环境变量文件（远端地址等），不存在就跳过
if [[ -f "$INSTALL_DIR/backup.env" ]]; then
  # shellcheck disable=SC1091
  . "$INSTALL_DIR/backup.env"
fi

ARGS=(backup --data "$INSTALL_DIR/data" --out "$INSTALL_DIR/backups" --keep "$KEEP")
if [[ -s "$PASS_FILE" ]]; then
  ARGS+=(--passphrase-file "$PASS_FILE")
fi
if [[ -n "${TRIUNE_BACKUP_REMOTE:-}" ]]; then
  ARGS+=(--upload "$TRIUNE_BACKUP_REMOTE")
  # 远端默认保留 7 份；设 0 可关掉远端清理
  ARGS+=(--upload-keep "${TRIUNE_BACKUP_REMOTE_KEEP:-7}")
fi
exec "$BIN" "${ARGS[@]}"
BKSH
  $SUDO chmod 755 "$INSTALL_DIR/backup.sh"

  $SUDO tee "${SYSTEMD_DIR%/}/triune-panel-backup.service" >/dev/null <<'BKSVC'
[Unit]
Description=Triune Panel data backup (daily)

[Service]
Type=oneshot
ExecStart=@INSTALL@/backup.sh
BKSVC
  $SUDO sed -i "s|@INSTALL@|$(exec_prefix "$INSTALL_DIR")|g" "${SYSTEMD_DIR%/}/triune-panel-backup.service"

  $SUDO tee "${SYSTEMD_DIR%/}/triune-panel-backup.timer" >/dev/null <<'BKTMR'
[Unit]
Description=Triune Panel daily data backup

[Timer]
OnCalendar=*-*-* 03:30:00
RandomizedDelaySec=1800
Persistent=true

[Install]
WantedBy=timers.target
BKTMR
  $SUDO systemctl daemon-reload
  $SUDO systemctl enable --now triune-panel-backup.timer 2>/dev/null || true
  echo "  ✔ 备份目录: $INSTALL_DIR/backups（手动备份: sudo bash $INSTALL_DIR/backup.sh）"
  echo "    加密备份: 写入 $INSTALL_DIR/backup.pass 后 chmod 600，之后自动加密"
  echo "    异地备份: 装好 rclone 并在 $INSTALL_DIR/backup.env 写 TRIUNE_BACKUP_REMOTE=<remote:path>"
else
  echo "→ 未检测到 systemd，跳过每日自动备份（可手动: tar czf backup.tar.gz -C $INSTALL_DIR data）"
fi

# panel_info：向运行中的面板要 /api/public/info。
# 面板可以只以 HTTPS 监听（设置 → 安全 → 面板 HTTPS），只试 http 会一直拿不到
# 版本，于是「装好了」被误报成「读不到运行中版本」。自签证书用 -k 跳过校验：
# 这里只关心它是谁、什么版本，不传任何凭据。
panel_info() {
  local body=""
  command -v curl >/dev/null 2>&1 || { printf ''; return 0; }
  body=$(curl -sk --noproxy '*' --connect-timeout 2 --max-time 3 \
    "https://127.0.0.1:$PANEL_PORT/api/public/info" 2>/dev/null) || true
  case "$body" in
    *'"version"'*) printf '%s' "$body"; return 0 ;;
  esac
  body=$(curl -s --noproxy '*' --connect-timeout 2 --max-time 3 \
    "http://127.0.0.1:$PANEL_PORT/api/public/info" 2>/dev/null) || true
  printf '%s' "$body"
}

# ---- 健康检查：确认「跑起来的」就是刚装的那个版本 ----
# 光看 systemd 说 active 不够——单元可能是旧进程在撑着（这正是
# 「更新完打开还是旧版本」的成因）。直接问面板自己：/api/public/info
# 返回的是**运行中二进制**的 Version，不是磁盘上的文件。
RUNNING_VER=""
if [[ "$SERVICE_STARTED" -eq 1 ]]; then
  _try=0
  while [[ "$_try" -lt 24 ]]; do
    RUNNING_VER=$(panel_info \
      | sed -nE 's/.*"version"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' | head -1) || true
    # 没解析出 JSON 字段就当作「还没起来」（返回的是错误页/空串）
    case "$RUNNING_VER" in ""|*'{'*|*'"'*) RUNNING_VER="" ;; esac
    if [[ -n "$RUNNING_VER" ]]; then break; fi
    sleep 0.5
    _try=$((_try + 1))
  done
else
  sleep 1.5
fi

if [[ -n "$GOT_VER" && -n "$RUNNING_VER" && "$RUNNING_VER" != "$GOT_VER" ]]; then
  PID_NOW=""
  EXE_NOW=""
  if [[ "$SERVICE_STARTED" -eq 1 ]]; then
    PID_NOW=$(systemctl show -p MainPID --value "$SERVICE" 2>/dev/null || true)
    EXE_NOW=$(readlink "/proc/${PID_NOW}/exe" 2>/dev/null || true)
  else
    PID_NOW=$(port_listener_pids | head -1)
    EXE_NOW=$(pid_exe "$PID_NOW")
  fi
  echo ""
  echo "✘ 版本对不上：已安装 ${GOT_VER}，但正在运行的是 ${RUNNING_VER}"
  echo "  这说明新二进制已落盘，但旧进程没被换掉（页面会一直显示旧版本）。"
  echo "  诊断信息："
  echo "    运行中进程: PID=${PID_NOW:-未知}"
  case "$EXE_NOW" in
    *"(deleted)"*) echo "    实际可执行: ${EXE_NOW}  ← 文件已被替换，进程仍在跑旧 inode" ;;
    "")            echo "    实际可执行: 未知" ;;
    *)             echo "    实际可执行: ${EXE_NOW}" ;;
  esac
  echo "    命令行: $(pid_cmdline "$PID_NOW")"
  echo "    端口占用:"
  port_listener_lines | sed 's/^/      /' || true
  echo "  处理："
  if [[ "$SERVICE_STARTED" -eq 1 ]]; then
    echo "    sudo systemctl restart $SERVICE"
    echo "    journalctl -u $SERVICE -n 30 --no-pager"
  else
    echo "    sudo kill -9 ${PID_NOW:-<PID>} 后重跑本脚本"
  fi
  echo "    curl -sk --noproxy '*' https://127.0.0.1:$PANEL_PORT/api/public/info  # 开了 HTTPS 时"
  echo "    curl -s  --noproxy '*' http://127.0.0.1:$PANEL_PORT/api/public/info   # 明文时"
  echo "  仍不行请把上面几行贴出来（多半是还有别的进程在服务这个端口）。"
  echo ""
  exit 1
fi

if [[ "$SERVICE_STARTED" -eq 1 && -z "$RUNNING_VER" ]] \
   && systemctl is-active --quiet "$SERVICE" 2>/dev/null; then
  echo "⚠ 装完了，但没能从 /api/public/info 读到运行中版本（curl 不可用或面板未监听 ${PANEL_PORT}）"
  echo "  请自行核对: curl -sk https://127.0.0.1:$PANEL_PORT/api/public/info （开了 HTTPS 时）"
  echo "  端口占用情况："
  port_listener_lines | sed 's/^/    /' || true
  echo "  最近日志："
  journalctl -u "$SERVICE" -n 15 --no-pager 2>/dev/null | sed 's/^/    /' || true
fi

# 访问地址探测：
#   1) 先取本机默认路由源 IP（不受系统代理干扰）——云服务器上这通常是内网 IP；
#   2) 源 IP 是内网/回环地址（或取不到）时，再探测公网出口 IP。
# 公网探测必须全部加 --noproxy '*'：否则系统里配置的代理（http_proxy 等）
# 会让"公网 IP"显示成代理节点的 IP，而不是本机真实 IP——这是此前版本的 bug。
# 探测源覆盖国际与国内可达服务，任一成功即返回；全部失败则输出空串，
# 由调用方给出自查指引，绝不显示代理 IP 或错误 IP。
detect_ip() {
  local ip=""
  ip=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++)if($i=="src"){print $(i+1)}}' | head -1) || true
  [[ -z "$ip" ]] && ip=$(ip route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++)if($i=="src"){print $(i+1)}}' | head -1) || true
  [[ -z "$ip" ]] && ip=$(hostname -I 2>/dev/null | awk '{print $1}') || true
  case "$ip" in
    ""|10.*|192.168.*|172.1[6-9].*|172.2[0-9].*|172.3[0-1].*|127.*)
      local pub c
      for c in "https://api.ipify.org" "https://ifconfig.me/ip" "https://4.ipw.cn" \
               "https://ip.3322.net" "https://api-ipv4.ip.sb/ip" "https://ipv4.icanhazip.com"; do
        pub=$(curl --noproxy '*' -4 -s --connect-timeout 2 --max-time 4 "$c" 2>/dev/null | tr -d '[:space:]') || true
        # 只接受形如 IPv4 的返回，防止代理/镜像返回 HTML 或代理自身 IP 以外的垃圾内容
        case "$pub" in
          [1-9]*.[0-9]*.[0-9]*.[0-9]*)
            case "$pub" in
              10.*|192.168.*|172.1[6-9].*|172.2[0-9].*|172.3[0-1].*|127.*|100.6[4-9].*|100.1[0-1][0-9].*|100.12[0-7].*)
                continue ;;  # 返回的还是内网/CGNAT 地址，换下一个源
              *) printf '%s' "$pub"; return 0 ;;
            esac ;;
        esac
      done
      printf '%s' "$ip"  # 公网探测全部失败：回退显示内网地址，由调用方提示
      ;;
    *) printf '%s' "$ip"; return 0 ;;
  esac
}

# is_private_ip 判断给定地址是否内网/回环。
is_private_ip() {
  case "$1" in
    ""|10.*|192.168.*|172.1[6-9].*|172.2[0-9].*|172.3[0-1].*|127.*) return 0 ;;
    *) return 1 ;;
  esac
}

# print_login_info 输出登录凭据信息：
#   全新安装 → 随机密码（打印一次，提醒保存）；
#   升级安装 → 密码保持不变。
print_login_info() {
  if [[ -n "$PANEL_PASS" ]]; then
    echo "  管理员账号: admin / $PANEL_PASS"
    echo "             ↑ 随机生成的初始密码，仅此一次显示，请立即保存并登录修改"
  else
    echo "  管理员账号: 与之前安装一致（升级不改动已有密码）"
  fi
}

# ensure_port_open 安装时检查面板端口是否已放行，未放行则自动放行。
# 只在检测到已启用的防火墙时才动配置：
#   - ufw / firewalld：查询状态 → 未放行则 add；
#   - iptables：仅当 INPUT 链默认策略为 DROP/REJECT 时才插入放行规则
#     （避免在无防火墙的机器上无谓改动）；
#   - 都没有：跳过并提示云服务器安全组需要放行（安全组无法在机器内修改）。
ensure_port_open() {
  local port="$1"
  echo "→ 检查防火墙对端口 $port/tcp 的放行状态"
  # 1) ufw
  if command -v ufw >/dev/null 2>&1; then
    if grep -qi "status: active" < <($SUDO ufw status 2>/dev/null); then
      if grep -q "$port/tcp" < <($SUDO ufw status 2>/dev/null); then
        echo "  ✔ ufw 已放行 $port/tcp"
      else
        if $SUDO ufw allow "$port/tcp" >/dev/null 2>&1; then
          echo "  ✔ 已在 ufw 放行 $port/tcp"
        else
          echo "  ⚠ ufw 放行失败，请手动执行: sudo ufw allow $port/tcp"
        fi
      fi
    else
      echo "  · ufw 未启用，跳过"
    fi
    return 0
  fi
  # 2) firewalld
  if command -v firewall-cmd >/dev/null 2>&1 && $SUDO firewall-cmd --state >/dev/null 2>&1; then
    if grep -q yes < <($SUDO firewall-cmd --query-port="$port/tcp" 2>/dev/null); then
      echo "  ✔ firewalld 已放行 $port/tcp"
    else
      if $SUDO firewall-cmd --permanent --add-port="$port/tcp" >/dev/null 2>&1 \
         && $SUDO firewall-cmd --reload >/dev/null 2>&1; then
        echo "  ✔ 已在 firewalld 放行 $port/tcp"
      else
        echo "  ⚠ firewalld 放行失败，请手动执行:"
        echo "      sudo firewall-cmd --permanent --add-port=$port/tcp && sudo firewall-cmd --reload"
      fi
    fi
    return 0
  fi
  # 3) iptables（仅默认策略为 DROP/REJECT 时才需要放行）
  if command -v iptables >/dev/null 2>&1; then
    if grep -Eq -- "-P INPUT (DROP|REJECT)" < <($SUDO iptables -S INPUT 2>/dev/null); then
      if $SUDO iptables -C INPUT -p tcp --dport "$port" -j ACCEPT 2>/dev/null; then
        echo "  ✔ iptables 已放行 $port/tcp"
      elif $SUDO iptables -I INPUT -p tcp --dport "$port" -j ACCEPT 2>/dev/null; then
        echo "  ✔ 已在 iptables 放行 $port/tcp（注意：该规则重启后失效，建议持久化）"
      else
        echo "  ⚠ iptables 放行失败，请手动执行: sudo iptables -I INPUT -p tcp --dport $port -j ACCEPT"
      fi
    else
      echo "  · iptables INPUT 默认策略非 DROP/REJECT，跳过"
    fi
    return 0
  fi
  echo "  · 未检测到防火墙工具，跳过"
}

if [[ "$SERVICE_STARTED" -eq 0 ]]; then
  # 无 systemd：服务未注册，手动前台/后台启动并给出访问地址
  echo ""
  echo "✔ Triune Panel 已安装完成（当前环境无 systemd，未注册开机自启）"
  echo "  已安装版本: $GOT_VER${TAG:+  (目标版本 $TAG)}"
  echo "  手动启动: $INSTALL_DIR/triune-panel -addr $BIND_ADDR -data $INSTALL_DIR/data"
  echo "  后台启动: nohup $INSTALL_DIR/triune-panel -addr $BIND_ADDR -data $INSTALL_DIR/data >/var/log/triune-panel.log 2>&1 &"
  if [[ "$LISTEN_MODE" == "local" ]]; then
    echo "  访问:      仅监听 127.0.0.1:${PANEL_PORT}（local 模式，不暴露公网）"
    echo "             本机执行: ssh -L $PANEL_PORT:127.0.0.1:$PANEL_PORT user@server"
    echo "             然后浏览器打开 http://127.0.0.1:$PANEL_PORT"
  else
    ensure_port_open "$PANEL_PORT"
    IP=$(detect_ip)
    if is_private_ip "$IP" || [[ -z "$IP" ]]; then
      echo "  访问:      http://<服务器公网IP>:$PANEL_PORT"
      echo "  （未能自动取得公网 IP。内网网卡地址: ${IP:-未检测到}；"
      echo "    可手动执行 'curl -4 ip.3322.net' 查询，或在云控制台查看公网 IP）"
    else
      echo "  访问:      http://$IP:$PANEL_PORT"
    fi
  fi
  print_login_info
  echo "  数据目录:  $INSTALL_DIR/data"
  echo "  命令行:    tp status（tp help 看全部命令）"
  echo "  卸载:      sudo bash $INSTALL_DIR/uninstall.sh （本地执行，无需联网）"
  exit 0
fi

# local 模式不监听公网，无需放行防火墙
if [[ "$LISTEN_MODE" != "local" ]]; then
  ensure_port_open "$PANEL_PORT"
fi

if systemctl is-active --quiet "$SERVICE"; then
  IP=$(detect_ip)
  echo ""
  echo "✔ Triune Panel 安装并启动成功"
  echo "  已安装版本: $GOT_VER${TAG:+  (目标版本 $TAG)}"
  if [[ -n "$RUNNING_VER" ]]; then
    echo "  运行中版本: $RUNNING_VER  （已核对，与磁盘一致）"
  fi
  if [[ "$LISTEN_MODE" == "local" ]]; then
    echo "  访问:      仅监听 127.0.0.1:${PANEL_PORT}（local 模式，不暴露公网）"
    echo "             本机执行: ssh -L $PANEL_PORT:127.0.0.1:$PANEL_PORT user@server"
    echo "             然后浏览器打开 http://127.0.0.1:$PANEL_PORT"
    echo "  （local 模式无需放行防火墙/安全组；如需公网访问改用 TRIUNE_LISTEN=all 重装）"
  else
    if is_private_ip "$IP" || [[ -z "$IP" ]]; then
      echo "  访问:      http://<服务器公网IP>:$PANEL_PORT"
      echo "  （未能自动取得公网 IP。内网网卡地址: ${IP:-未检测到}；"
      echo "    可手动执行 'curl -4 ip.3322.net' 查询，或在云控制台查看公网 IP）"
    else
      echo "  访问:      http://$IP:$PANEL_PORT"
    fi
    echo "  云服务器请在控制台安全组放行 $PANEL_PORT/tcp（机器内无法代改）"
  fi
  print_login_info
  echo "  自动备份:  每日 03:30 → $INSTALL_DIR/backups（保留 7 份；手动: sudo bash $INSTALL_DIR/backup.sh）"
  echo "  备份加密:  写入 $INSTALL_DIR/backup.pass 并 chmod 600 后自动启用（age 口令加密）"
  echo "  异地备份:  装 rclone + 在 $INSTALL_DIR/backup.env 写 TRIUNE_BACKUP_REMOTE=<remote:path>"
  echo "  数据目录:  $INSTALL_DIR/data"
  echo "  命令行:    tp status（tp help 看全部命令）"
  echo "  查看日志:  journalctl -u triune-panel -f"
  echo "  卸载:      sudo bash $INSTALL_DIR/uninstall.sh （本地执行，无需联网；或 curl -fsSL $RAW_BASE/deploy/install.sh | sudo bash -s -- --uninstall）"
  echo ""
  echo "  下一步：设置 → 组件更新与版本管理 → 一键安装内核（sing-box / xray / mihomo）"
  echo "          设置 → ACME 证书 → 一键启用 HTTPS（有域名时强烈建议）"
else
  echo "✘ 启动失败，最近日志:"
  journalctl -u "$SERVICE" --no-pager -n 20 2>/dev/null || echo "  (无法读取 journalctl，请手动执行: journalctl -u $SERVICE -n 50)"
  exit 1
fi
