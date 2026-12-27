#!/usr/bin/env bash
# 一条命令走完发版：预检依赖 → 校验版本号 → 四平台构建 → 生成校验和 →
# 打 tag → 推送 → 建 Release。
#
# 前置条件：工作区干净（要发的提交必须已经 commit），本地与远端都没有同名 tag。
# 版本号规则见 check-version.sh，发布号必须是它的合规输出。
#
# 中途断在 push / 建 Release 时用 --resume 续跑：脚本会先查远端真实状态
# （tag 在不在、Release 是不是草稿、缺哪几个资产），只补没做完的那几步。
# **不要**直接重跑原命令：tag 已经建好的话会死在「本地已有 tag」。
set -euo pipefail

PROG="$(basename "$0")"
# 一律取物理路径：macOS 的 /tmp 是 /private/tmp 的符号链接，而 git rev-parse
# --show-toplevel 返回物理路径、pwd 默认返回逻辑路径。两者不相等会让下面的
# 「请在仓库根目录运行」误伤放在符号链接目录下的克隆（CI 临时工作区常见）。
SELF_DIR="$(cd -P "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT="$(cd -P "$SELF_DIR/.." && pwd -P)"
cd "$ROOT"

# 发布带几个平台，这里就是几个；CI 的交叉编译列表必须与之一致
TARGETS="linux/amd64 linux/arm64 darwin/amd64 darwin/arm64"

die() { printf '✘ %s\n' "$*" >&2; exit 1; }
say() { printf '%s\n' "$*"; }
step() { printf '\n\033[1m→ %s\033[0m\n' "$*"; }

# 续跑时 dist/ 可能还是上一次构建出来的完整产物；校验和过了就别重编四份，
# 尤其断线时往往连 Go 工具链都不在当前环境里。
dist_ok() {
  [[ -f dist/sha256sums.txt ]] || return 1
  # shellcheck disable=SC2086
  for t in $TARGETS; do
    [[ -f "dist/triune-panel-${t%/*}-${t#*/}" ]] || return 1
  done
  ( cd dist && shasum -a 256 -c sha256sums.txt >/dev/null 2>&1 )
}

# 断点续跑时不能只按名字跳过资产：上传到一半的残件同名却字节不对。
# GitHub API 的 assets[].digest 就是远端 sha256，拿它和本地产物逐份比；
# 缺失或不一致都 --clobber 覆盖重传，一致才跳过。
# 依赖全局 VER / REPO / REL_ASSETS / ASSETS（抽函数桩测时由调用方设置）。
sync_existing_assets() {
  local digests="" a name remote local_sum
  digests="$(gh api "repos/${REPO}/releases/tags/${VER}" \
    --jq '.assets[] | [.name, (.digest // "")] | @tsv')" \
    || die "读不到 ${VER} 的资产元数据，无法核对已上传资产的字节"
  for a in "${ASSETS[@]}"; do
    name="$(basename "$a")"
    case ",${REL_ASSETS}," in
      *",${name},"*)
        remote="$(printf '%s\n' "$digests" | awk -F'\t' -v n="$name" '$1==n{print $2; exit}')"
        local_sum="$(shasum -a 256 "$a" | awk '{print $1}')"
        if [[ -z "$remote" ]]; then
          say "  ! ${name}：API 没给 digest，保守覆盖重传"
          gh release upload "$VER" "$a" --clobber
        elif [[ "${remote#sha256:}" != "$local_sum" ]]; then
          say "  ! ${name}：远端字节不一致，覆盖重传"
          gh release upload "$VER" "$a" --clobber
        else
          say "  ✓ ${name}：远端字节一致"
        fi
        ;;
      *) say "  + 补传 ${name}"; gh release upload "$VER" "$a" ;;
    esac
  done
}

usage() {
  cat <<USAGE
用法:
  ${PROG} <版本> [选项]

选项:
  --title <标题>   Release 标题（默认就用版本号）
  --notes <文件>   Release 说明（默认取 CHANGELOG.md 里对应版本的小节）
  --dry-run        只构建并打印将要执行的动作，不动远端
  --resume         断点续跑：跳过已完成的部分，补齐没做完的远端步骤
  --yes, -y        跳过二次确认
  -h, --help       显示这段说明

示例:
  ${PROG} v1.0.1
  ${PROG} v1.0.1 --title "v1.0.1 — 修掉 xxx" --dry-run
  ${PROG} v1.0.1 --resume --notes /tmp/notes.md   # 上一步建 Release 时断线了

发布前请先把 CHANGELOG.md 里对应版本的小节写好并 commit——工作区不干净会直接退出。
USAGE
  exit "${1:-0}"
}

VER=""
TITLE=""
NOTES=""
DRY=0
ASSUME_YES=0
RESUME=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help) usage 0 ;;
    --dry-run) DRY=1; shift ;;
    --resume)  RESUME=1; shift ;;
    --yes|-y)  ASSUME_YES=1; shift ;;
    --title)   [[ -n "${2:-}" ]] || die "--title 需要一个值"; TITLE="$2"; shift 2 ;;
    --notes)   [[ -n "${2:-}" ]] || die "--notes 需要一个文件路径"; NOTES="$2"; shift 2 ;;
    -*)        die "未知选项: $1" ;;
    *)         [[ -z "$VER" ]] || die "多余的参数: $1"; VER="$1"; shift ;;
  esac
done

[[ -n "$VER" ]] || usage 2
[[ -n "$TITLE" ]] || TITLE="$VER"

step "预检依赖"
# 后台 shell 不加载交互 profile，go / gh 常常不在 PATH 里：原来要到「构建
# 四平台二进制」才炸，那时版本材料和确认都已经走完了，白等一轮。前移到这里。
for c in go git gh shasum sed awk cp; do
  command -v "$c" >/dev/null 2>&1 || die "缺少 ${c}（后台任务记得显式 export PATH）"
done
go version >/dev/null 2>&1 || die "go 不能执行: $(command -v go)"
# 续跑要查远端真实状态，即使 --dry-run 也需要 gh 能读。
if [[ $DRY -eq 0 || $RESUME -eq 1 ]]; then
  gh auth status >/dev/null 2>&1 || die "gh 未登录（gh auth login，或设置 GH_TOKEN）"
fi
say "  $(go version | head -1)"

step "校验版本号"
"$SELF_DIR/check-version.sh" "$VER" || exit 1

step "校验 Web UI 的 build 标记"
# index.html 头部的 <!-- triune-panel-web/<ver> --> 是「升级后要不要覆盖
# data/web/index.html」的唯一依据：标记与二进制里的不一致才会覆盖。
# 改了 UI 却忘了改标记，老用户升级后打开还是旧界面——v1.0.0 修的就是这个坑，
# 而它只会在"升级"这一条路径上出现，日常开发和 CI 都碰不到。这里硬性卡住。
WEB_MARK="$(sed -n 's/.*triune-panel-web\/\([^ >]*\).*/\1/p' internal/webui/index.html | head -1)"
if [[ "$WEB_MARK" != "$VER" ]]; then
  die "internal/webui/index.html 的 build 标记是「${WEB_MARK}」，与发布版本 ${VER} 不一致。
    改成 ${VER} 后重新提交（记得同步 demo.html），否则升级上来的用户会继续看到旧界面。"
fi
say "  标记一致：triune-panel-web/${WEB_MARK}"

step "检查工作区与 tag"
[[ "$(git rev-parse --show-toplevel)" == "$ROOT" ]] || die "请在仓库根目录运行"
if [[ -n "$(git status --porcelain)" ]]; then
  die "工作区不干净，先把改动提交掉：
$(git status --short)"
fi
ORIGIN="$(git remote get-url origin)" || die "读不到 git remote origin"
REPO="$(printf '%s' "$ORIGIN" | sed -E 's#^(https?://[^/]+/|git@[^:]+:)##; s#\.git$##')"
[[ "$REPO" == */* ]] || die "推不出 owner/repo：${REPO}"
if [[ $RESUME -eq 0 ]]; then
  if git rev-parse -q --verify "refs/tags/$VER" >/dev/null; then
    die "本地已有 tag ${VER}（断在半路的话用 --resume 续跑）"
  fi
  if git ls-remote --tags --exit-code origin "refs/tags/$VER" >/dev/null 2>&1; then
    die "远端已有 tag ${VER}（断在半路的话用 --resume 续跑）"
  fi
else
  # 续跑最重要的不是「敢重试」，而是先看清远端已经生效了多少。
  # GitHub 抽风时报了 422/500/EOF 的那个请求可能已经建好了 draft + 部分资产。
  step "续跑：探测远端状态"
  REL_LINE="$(gh release view "$VER" --json databaseId,isDraft,assets \
    --jq '[(.databaseId|tostring), (.isDraft|tostring), ([.assets[].name] | join(","))] | @tsv' \
    2>/dev/null || true)"
  if [[ -n "$REL_LINE" ]]; then
    IFS=$'\t' read -r REL_ID REL_DRAFT REL_ASSETS <<< "$REL_LINE"
    say "  Release 已存在：id=${REL_ID} draft=${REL_DRAFT}"
    say "  现有资产：${REL_ASSETS}"
  else
    REL_ID=""; REL_DRAFT=""; REL_ASSETS=""
    say "  远端还没有 ${VER} 的 Release（含草稿）"
  fi
  if git ls-remote --tags --exit-code origin "refs/tags/$VER" >/dev/null 2>&1; then
    say "  远端已有 tag ${VER}"
  else
    say "  远端还没有 tag ${VER}"
  fi
fi
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
[[ "$BRANCH" == "main" ]] || say "! 当前分支是 ${BRANCH}，不是 main"

if [[ -n "$NOTES" ]]; then
  [[ -f "$NOTES" ]] || die "找不到说明文件: $NOTES"
  NOTE_SRC="文件 $NOTES"
else
  # 没指定就取 CHANGELOG 里「## <版本>」到下一个二级标题之间的内容
  NOTES="$(mktemp "${TMPDIR:-/tmp}/triune-notes.XXXXXX")"
  trap 'rm -f "$NOTES"' EXIT
  awk -v v="## $VER" 'index($0,v)==1{f=1;next} f&&/^## /{exit} f' CHANGELOG.md > "$NOTES"
  [[ -s "$NOTES" ]] || die "CHANGELOG.md 里没有「## ${VER}」小节，也没有用 --notes 指定说明"
  NOTE_SRC="CHANGELOG.md 的「## ${VER}」小节"
fi

# 发布门禁：单测 / e2e / 真内核启动判活 / 已知限制登记。失败即停，没有跳过开关。
#
# --resume 也跑：续跑最常见的场景是「上一次死在推送」，此时产物已在 dist/ 里，
# 但它是上一次那轮验证过的；跳过门禁等于把没验过的产物补发出去。
# --dry-run 也跑：预检的意义就是提前暴露问题，别等真发时才发现。
step "发布门禁"
"$SELF_DIR/preflight.sh" "$VER" || die "发布门禁未通过（见上面的 FAIL 行），已停止，远端未改动"

step "构建四平台二进制"
ASSETS=()
REUSE=0
if [[ $RESUME -eq 1 ]] && dist_ok; then
  REUSE=1
  say "  dist/ 里四份产物齐全且校验和通过，复用（--resume）"
else
  rm -rf dist && mkdir -p dist
fi
# shellcheck disable=SC2086
for t in $TARGETS; do
  os="${t%/*}"; arch="${t#*/}"
  out="dist/triune-panel-${os}-${arch}"
  if [[ $REUSE -eq 0 ]]; then
    say "  ${os}/${arch}"
    CGO_ENABLED=0 GOOS="$os" GOARCH="$arch" \
      go build -trimpath -ldflags "-s -w -X main.Version=$VER" -o "$out" ./cmd/server
  fi
  ASSETS+=("$out")
done

# 本机架构能直接跑，顺手核一下版本串有没有注入进去
HOST_BIN="dist/triune-panel-$(go env GOOS)-$(go env GOARCH)"
if [[ -x "$HOST_BIN" ]]; then
  GOT="$("$HOST_BIN" -version | awk '{print $2}')"
  [[ "$GOT" == "$VER" ]] || die "二进制自报 ${GOT}，期望 ${VER}（ldflags 没生效？）"
  say "  自检通过：$("$HOST_BIN" -version)"
fi

step "生成校验和"
# 安装脚本也随 Release 发。README 里那条 curl 指向 main 分支的 raw 脚本，恒取最新；
# 代价是「装历史版本」的人手上没有与那个版本配套的脚本——脚本一改（新增资产名、
# 新增参数），旧 tag 就装不上。把这一版的 install.sh / uninstall.sh 一起发出去，
# 装哪个版本就用哪个版本的脚本，离线安装也只需下载同一批资产。
cp deploy/install.sh deploy/uninstall.sh dist/
( cd dist && shasum -a 256 triune-panel-* install.sh uninstall.sh > sha256sums.txt &&
    shasum -a 256 -c sha256sums.txt )
ASSETS+=("dist/sha256sums.txt" "dist/install.sh" "dist/uninstall.sh")

# 离线安装要用：install.sh 在同目录找到二进制就不联网
cp dist/triune-panel-* dist/sha256sums.txt deploy/

step "将执行"
say "  版本    ${VER}（标题 ${TITLE}）"
say "  tag     $VER → $(git rev-parse --short HEAD)"
say "  资产    ${#ASSETS[@]} 个$(if [[ $REUSE -eq 1 ]]; then printf '（复用 dist/）'; fi)"
say "  说明    $NOTE_SRC"
say "  推送    origin $BRANCH + $VER"
if [[ $RESUME -eq 1 ]]; then say "  模式    断点续跑（按远端已有状态逐项补齐）"; fi

if [[ $DRY -eq 1 ]]; then
  say ""
  if [[ $RESUME -eq 1 ]]; then
    say "（--resume --dry-run：下面是探测到的续跑计划，远端未改动）"
    if [[ -z "${REL_ID:-}" ]]; then
      say "  · Release 不存在，续跑时会新建"
    elif [[ "$REL_DRAFT" == "true" ]]; then
      say "  · Release 已存在但仍是草稿：只补缺的资产，最后 PATCH draft=false 发布"
    else
      say "  · Release 已存在且已发布：核对已上传资产的 sha256（不一致覆盖重传）、补缺，不动草稿状态"
    fi
    if [[ -n "$(git ls-remote --tags origin "refs/tags/$VER" 2>/dev/null)" ]]; then
      say "  · 远端 tag 已存在，跳过推送"
    else
      say "  · 远端 tag 不存在，续跑时会推送"
    fi
  else
    say "（--dry-run：到此为止，远端未改动）"
  fi
  exit 0
fi

if [[ $ASSUME_YES -eq 0 ]]; then
  printf '\n继续？[y/N] '
  read -r ans
  [[ "$ans" == "y" || "$ans" == "Y" ]] || die "已取消"
fi

step "打 tag 并推送"
if git rev-parse -q --verify "refs/tags/$VER" >/dev/null; then
  [[ $RESUME -eq 1 ]] || die "本地已有 tag $VER"
  say "  ! 本地已有 tag ${VER}，跳过创建"
else
  git tag -a "$VER" -m "$TITLE"
fi
git push origin "$BRANCH"
# 远端 tag 可能已经推上去了。先查再推：盲目 push 会撞 already exists，
# 更要紧的是远端 tag 指向别的提交时必须停下来，别把版本挂错地方。
REMOTE_TAG="$(git ls-remote --tags origin "refs/tags/$VER" | awk '{print $1}' | head -1)"
LOCAL_TAG="$(git rev-parse "$VER")"
if [[ -n "$REMOTE_TAG" ]]; then
  [[ "$REMOTE_TAG" == "$LOCAL_TAG" ]] || \
    die "远端 tag $VER 指向 ${REMOTE_TAG}，本地是 ${LOCAL_TAG}，先查清楚再续跑"
  say "  ! 远端已有 tag $VER 且一致，跳过推送"
else
  git push origin "$VER"
fi

step "创建 Release"
# gh release view 能找到草稿；/releases/tags/<tag> 对草稿返 404，不能用它判存不存在。
if [[ -z "${REL_ID:-}" ]]; then
  REL_LINE="$(gh release view "$VER" --json databaseId,isDraft,assets \
    --jq '[(.databaseId|tostring), (.isDraft|tostring), ([.assets[].name] | join(","))] | @tsv' \
    2>/dev/null || true)"
  if [[ -n "$REL_LINE" ]]; then
    IFS=$'\t' read -r REL_ID REL_DRAFT REL_ASSETS <<< "$REL_LINE"
  else
    REL_ID=""; REL_DRAFT=""; REL_ASSETS=""
  fi
fi
if [[ -z "$REL_ID" ]]; then
  gh release create "$VER" --title "$TITLE" --notes-file "$NOTES" "${ASSETS[@]}"
else
  [[ $RESUME -eq 1 ]] || die "远端已有 ${VER} 的 Release（断在半路的话用 --resume 续跑）"
  say "  ! Release 已存在（id=${REL_ID}），核对已上传资产字节并补缺"
  sync_existing_assets
  if [[ "$REL_DRAFT" == "true" ]]; then
    say "  · 发布草稿"
    printf '{"draft":false}' | gh api --method PATCH "repos/${REPO}/releases/${REL_ID}" --input - >/dev/null
  fi
fi

step "等 tag 上的 CI（只报结论，不撤回发布）"
# 「发了」不等于「tag 上的检查是绿的」：push main 的 run 与 tag 的 run 是两笔。
# v3.7.5 就是打完 tag、建完 Release 之后才发现 tag run 红在缺 geodata。
#
# 这一段抽成函数是为了能离线验（deploy/tests/release-ci-ref.sh）：循环里只有
# gh / say / sleep 三个外部调用，桩掉就能跑。
wait_tag_ci() {
	local sha="$1" tries="${2:-80}" line status concl id url ref summary
	summary="tag CI 未确认（没看到这笔提交的 run）"
	# 结论状态给 report_ci_outcome 用：green / red / unknown。
	# 单独记，是因为 CI_SUMMARY 是给人看的一句话，不该被程序反解。
	CI_STATE="unknown"
	CI_REF=""
	CI_ID=""
	CI_CONCL=""
	for _ in $(seq 1 "$tries"); do
		line="$(gh run list --commit "$sha" --limit 1 \
			--json status,conclusion,databaseId,url \
			--jq '.[0] | [.status, (.conclusion // "-"), (.databaseId|tostring), (.url // "-")] | join("|")' 2>/dev/null || true)"
		if [[ -z "$line" ]]; then
			say "  · 还没看到 ${sha:0:7} 的 run，等 30s"
		else
			# 分隔符不能用 tab：`read` 把 tab 当 IFS 空白，连续两个 tab 会被折叠，
			# 空的 databaseId 就把 url 顶到 id 位上（这正是 T43 的原地）。
			IFS='|' read -r status concl id url <<<"$line"
			# databaseId 在本机 gh 上会给出空串（T43），只有结论行才碰巧带得到 id；
			# 于是「进行中」那行打成 `run ；`——一半的用处没了。空就退 url，
			# 两个都没有时把「取不到」本身打出来：空着不说，等于让人干等。
			if [[ -n "$id" ]]; then
				ref="run ${id}"
			elif [[ -n "$url" && "$url" != "-" ]]; then
				ref="链接 ${url}"
			else
				ref="取不到 run id（gh run list 既没给 databaseId，也没给 url）"
			fi
			if [[ "$status" == "completed" ]]; then
				CI_REF="$ref"
				CI_ID="$id"
				CI_CONCL="$concl"
				if [[ "$concl" == "success" ]]; then
					CI_STATE="green"
					summary="tag CI 绿（${ref}）"
					say "  ✓ ${summary}"
				else
					CI_STATE="red"
					summary="tag CI ${concl}（${ref}）"
					say "  ✘ ${summary}"
					if [[ -n "$id" ]]; then
						say "    看失败在哪：gh run view ${id} --log-failed"
					else
						say "    看失败在哪：gh run list --commit ${sha} --limit 1（本机 gh 没给出 run id）"
					fi
					say "    资产已逐字节核对、产物与 tag 提交一致，发布不撤回；"
					say "    修法是在 main 上修完再验，不要删 tag 或重发同一个版本号。"
				fi
				break
			fi
			say "  · CI 进行中（${status}，${ref}；首屏回归约 25 分钟）"
		fi
		sleep 30
	done
	CI_SUMMARY="$summary"
}

# 发布已经发出去了，这里只处理「tag CI 红」这一种收尾。
#
# 能做的三件事：如实报（结论 + run id/链接 + 失败 job）、给下一步（rerun --failed
# 或 main 上修完发下一版）、留一个可检索的固定前缀「发布未通过」。
# 不能做的四件事：删 tag / 删 Release / 重写已发布资产；把红说成绿；把红吞掉；
# 在 main 没有修复的情况下重打同一个 tag。口径见 design/PLAN-3.6.0.md 的
# 「U 批口径」一节。
#
# 退出码：绿 0、红 3。**红不用 1**：1 在本脚本里是「没发出去」（die 的出口），
# 包装脚本与 CI 看到 1 会以为 Release 没建成、进而再发一次；3 只表示「发出去了、
# 但这一版的 tag 检查没过」。
report_ci_outcome() {
	local sha="$1" ver="${VER:-<version>}" jobs
	[[ "${CI_STATE:-unknown}" == "red" ]] || return 0
	say ""
	say "发布未通过：${ver} 已经发出，但 tag 上的 CI 红了（本次发布未通过）"
	say "  tag CI 结论：${CI_CONCL:-failure}（${CI_REF:-取不到 run}）"
	if [[ -n "${CI_ID:-}" ]]; then
		# 失败 job 名是「该去看哪一段」的唯一线索：内核取不到、首屏回归、
		# 静态检查三种红的修法完全不同，不给名字等于让人翻整份日志。
		jobs="$(gh run view "$CI_ID" --json jobs \
			--jq '[.jobs[] | select(.conclusion=="failure") | .name] | join("、")' 2>/dev/null || true)"
		if [[ -n "$jobs" ]]; then
			say "  失败 job：${jobs}"
		else
			say "  失败 job：取不到（gh run view ${CI_ID} --json jobs 没给出失败 job 名）"
		fi
		say "  看细节：gh run view ${CI_ID} --log-failed"
		say "  下一步：外部原因（比如上游 Release 取不到）就 gh run rerun ${CI_ID} --failed；"
		say "          代码问题在 main 上修完发下一版，不许删 tag、不许重打 ${ver}"
	else
		say "  失败 job：取不到（gh run list 既没给 databaseId，也没给 url）"
		say "  看细节：gh run list --commit ${sha} --limit 1"
		say "  下一步：先在 main 上修完，再发下一版；不许删 tag、不许重打 ${ver}"
	fi
	say "  已经确定的事：四份产物与 install/uninstall 已随 Release 发出、与 tag 提交一致；"
	say "          受影响的是升级到 ${ver} 的人；./deploy/verify-release.sh ${ver} 仍可单独跑"
	return 3
}

TAG_SHA="$(git rev-list -n1 "$VER" 2>/dev/null || true)"
CI_SUMMARY="tag CI 未确认（没取到 tag 提交或没看到 run）"
if [[ -n "$TAG_SHA" ]]; then
	wait_tag_ci "$TAG_SHA"
fi

step "完成"
gh release view "$VER" --json url -q .url
say "  ${CI_SUMMARY}"
say "  发完建议跑一次 ./deploy/verify-release.sh $VER"
# 红在这里变成退出码 3：发布不撤回，但调用方不能当它绿。
report_ci_outcome "$TAG_SHA" || exit $?
