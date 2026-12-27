// Package update 提供组件（面板与三内核二进制）的通用安全更新能力。
//
// 可靠性原则（与配置流水线同构）：
//  1. 任何新二进制先在临时目录完成"可执行验证"（跑 version 命令），
//     再用新二进制对当前渲染配置做真实校验 —— 两关都过才触碰旧文件；
//  2. 旧二进制备份到 data/backups/<组件>/，可回滚到任意历史版本；
//  3. 替换是同目录 rename，原子完成，不存在半写状态；
//  4. 运行中的内核在替换后经健康检查，失败自动回滚旧版本并重启。
package update

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"time"

	"triune/internal/extprobe"
)

func execCmd(bin string, args ...string) *exec.Cmd { return exec.Command(bin, args...) }

// Release GitHub Release 摘要（版本列表用）。
type Release struct {
	Tag    string   `json:"tag"`
	URL    string   `json:"url,omitempty"`
	Sha256 string   `json:"sha256,omitempty"`
	Notes  string   `json:"notes,omitempty"` // Release 说明正文（markdown 原文）
	Assets []string `json:"assets,omitempty"`
	// AssetURLs 资产名 → 下载直链（不序列化：几十个资产塞进 JSON 太吵，
	// 调用方按需取一个即可，见 api 里的 fillPanelAssetURL）。
	AssetURLs map[string]string `json:"-"`
	// AssetAPIURLs 资产名 → GitHub API asset 直连地址
	// （<apiBase>/repos/<owner>/<repo>/releases/assets/<id>）。当主下载地址
	// github.com/<repo>/releases/download/... 的 CDN 边缘节点间歇 504 时，用它兜底直连。
	// 与 AssetURLs 一样不序列化：只在服务端下载时用，前端不需要。
	AssetAPIURLs map[string]string `json:"-"`
	Prerelease   bool              `json:"prerelease"`             // 预发布（alpha/beta/rc）
	PublishedAt  string            `json:"published_at,omitempty"` // RFC3339，仅用于排序兜底
	// MihomoIncompatible 标记「这个版本装上去以后，mihomo 客户端会连不上」。
	//
	// 目前只有 xray 会带这个标记：xray ≥ 26.7.11 的 REALITY 默认只接受
	// 26.3.27 以上的客户端，而 mihomo 把 REALITY 客户端版本写死在 1.8.2
	// （MetaCubeX/mihomo#3039），于是握手报 `REALITY authentication failed`，
	// 服务端日志只说 authentication failed——节点参数其实全对。
	//
	// 由 api 层按版本线填（这里只存结论，不判断内核语义）：版本列表拿到的
	// 是 GitHub 的原始数据，而「哪条版本线开始不兼容」是面板的产品知识。
	MihomoIncompatible bool `json:"mihomo_incompatible,omitempty"`
	// UpdatedAt 资产最后一次刷新的时间（滚动 tag 用；普通 release 与 PublishedAt 相同）。
	UpdatedAt string `json:"updated_at,omitempty"`
}

// stamp 排序兜底用的时间戳：滚动 tag（mihomo Prerelease-Alpha）的
// published_at 停在首次发布，只有 updated_at 会随新构建前进，取较晚的一个。
func (r Release) stamp() string {
	if r.UpdatedAt > r.PublishedAt {
		return r.UpdatedAt
	}
	return r.PublishedAt
}

// 版本分支：GitHub Releases 是稳定版与预发布混在一起的列表，
// 「装最新」如果不区分分支，会直接把 alpha 装到生产面板上。
const (
	ChannelAll        = "all"
	ChannelStable     = "stable"
	ChannelPrerelease = "prerelease"
)

// NormalizeChannel 把外部传入的分支名收敛到已知值，空值视为 all。
func NormalizeChannel(s string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "", ChannelAll:
		return ChannelAll, true
	case ChannelStable:
		return ChannelStable, true
	case ChannelPrerelease:
		return ChannelPrerelease, true
	}
	return "", false
}

// FilterChannel 按分支过滤版本列表（保持原有顺序）。
func FilterChannel(rels []Release, channel string) []Release {
	ch, ok := NormalizeChannel(channel)
	if !ok || ch == ChannelAll {
		return rels
	}
	out := make([]Release, 0, len(rels))
	for _, r := range rels {
		if (ch == ChannelPrerelease) == r.Prerelease {
			out = append(out, r)
		}
	}
	return out
}

// parseSemver 从 tag 里取出三段数字与预发布后缀。
// 只认 "1.2.3" / "v1.2.3" / "v1.2.3-alpha.1" 这类写法；
// 认不出（如日期型 tag）返回 ok=false，排序时退化为按发布时间。
func parseSemver(tag string) (nums [3]int, pre string, ok bool) {
	s := strings.TrimSpace(tag)
	s = strings.TrimPrefix(strings.TrimPrefix(s, "v"), "V")
	if i := strings.IndexAny(s, "-+"); i >= 0 {
		pre = s[i+1:]
		s = s[:i]
	}
	parts := strings.Split(s, ".")
	if len(parts) < 2 || len(parts) > 3 {
		return nums, pre, false
	}
	for i, p := range parts {
		n, err := strconv.Atoi(p)
		if err != nil {
			return nums, pre, false
		}
		nums[i] = n
	}
	return nums, pre, true
}

// comparePrerelease 按 semver 2.0 规则比较两段预发布标识，返回 1 / 0 / -1。
//
// 这里**不能**用字符串比较：字典序里 "alpha.9" > "alpha.13"（'9' > '1'），
// 版本序里正好相反。v1.0.3 之前 prerelease 段直接比字符串，于是面板把
// v1.15.0-alpha.9 当成「最新预发布」排在 v1.15.0-alpha.13 前面，
// 「预发布」分支默认选中的是一个已经过期的构建。
//
// 规则（与 semver 规范一致）：
//   - 按 . 分段逐段比较；
//   - 两段都是数字 → 按数值比（9 < 13）；
//   - 数字段 < 字母段（alpha.1 < alpha.beta）；
//   - 都是字母 → 按 ASCII 比；
//   - 前缀全等时，段数少的更新（alpha < alpha.1）。
func comparePrerelease(a, b string) int {
	if a == b {
		return 0
	}
	as := strings.Split(a, ".")
	bs := strings.Split(b, ".")
	for i := 0; i < len(as) && i < len(bs); i++ {
		x, y := as[i], bs[i]
		xn, xerr := strconv.Atoi(x)
		yn, yerr := strconv.Atoi(y)
		switch {
		case xerr == nil && yerr == nil:
			if xn != yn {
				if xn > yn {
					return 1
				}
				return -1
			}
		case xerr == nil: // 纯数字段优先级低于字母/数字混合段
			return -1
		case yerr == nil:
			return 1
		default:
			if x != y {
				if x > y {
					return 1
				}
				return -1
			}
		}
	}
	switch {
	case len(as) > len(bs):
		return 1
	case len(as) < len(bs):
		return -1
	}
	return 0
}

// newerThan 报告 a 是否应排在 b 前面（版本号降序）。
// 同一版本号下正式版优先于预发布（1.15.0 > 1.15.0-alpha.13）。
func newerThan(a, b Release) bool {
	an, ap, aok := parseSemver(a.Tag)
	bn, bp, bok := parseSemver(b.Tag)
	if aok && bok {
		for k := 0; k < 3; k++ {
			if an[k] != bn[k] {
				return an[k] > bn[k]
			}
		}
		if (ap == "") != (bp == "") {
			return ap == ""
		}
		if ap != bp {
			if c := comparePrerelease(ap, bp); c != 0 {
				return c > 0
			}
		}
	}
	if aok != bok {
		return aok
	}
	return a.stamp() > b.stamp()
}

// sortReleases 按版本号降序重排（认不出的 tag 退化为按发布时间）。
// GitHub 按创建时间返回，补丁回填（v1.14.5 晚于 v1.15.0 发布）会让
// 「第一条」不是最高版本。
func sortReleases(rels []Release) {
	sort.SliceStable(rels, func(i, j int) bool { return newerThan(rels[i], rels[j]) })
}

// ghReleases GitHub API 的 releases 响应子集。
type ghReleases []struct {
	TagName     string `json:"tag_name"`
	Body        string `json:"body"`
	Draft       bool   `json:"draft"`
	Prerelease  bool   `json:"prerelease"`
	PublishedAt string `json:"published_at"`
	// UpdatedAt 只对「滚动 tag」有意义：mihomo 的 Prerelease-Alpha 是一个
	// 固定的 tag，每次有新构建就替换资产，published_at 永远停在 2024-08，
	// 只有 updated_at 会跟着新构建走。排序兜底取两者较晚的一个。
	UpdatedAt string `json:"updated_at"`
	Assets    []struct {
		Name               string `json:"name"`
		BrowserDownloadURL string `json:"browser_download_url"`
		// ID 是 GitHub API 直连下载（/releases/assets/<id>）的唯一凭据；
		// 缺了它就没法构造兜底地址，见 ListVersions。
		ID int64 `json:"id"`
	} `json:"assets"`
}

// ListVersions 拉取某组件的可用版本列表（GitHub Releases）。
// apiBase 可替换为镜像；失败时返回错误（调用方决定如何提示）。
func ListVersions(apiBase, repo string) ([]Release, error) {
	return ListVersionsToken(apiBase, repo, "")
}

// ListVersionsToken 同 ListVersions，但可以带上 GitHub Token。
//
// 差别不是「快一点」：匿名是 60 次/小时且按**出口 IP** 算，一个 NAT 后面的
// 所有设备、以及机器上跑着的其它工具共用这一份；带 Token 是 5000 次/小时且
// 按账号算。同一个人多设备、或者顺手点了两次「检查更新」，就从「够用」变成
// 「一整天都拿不到列表」。
func ListVersionsToken(apiBase, repo, token string) ([]Release, error) {
	if repo == "" {
		return nil, fmt.Errorf("未配置仓库（owner/name）")
	}
	if apiBase == "" {
		apiBase = "https://api.github.com"
	}
	// 规范化：列表 URL 与 AssetAPIURLs 共用同一个 apiBase，去掉尾斜杠避免拼出 //。
	// 自定义 gh_api_base（镜像）时，兜底地址也跟着指向该域名，而不是硬编码 api.github.com。
	apiBase = strings.TrimRight(apiBase, "/")
	key := "api|" + apiBase + "|" + repo
	if rels, ok := versionsCacheGet(key); ok {
		return rels, nil
	}
	url := fmt.Sprintf("%s/repos/%s/releases?per_page=30", apiBase, repo)
	client := &http.Client{Timeout: 60 * time.Second}
	req, err := http.NewRequest("GET", url, nil)
	if err != nil {
		return nil, err
	}
	// GitHub API 强制要求 User-Agent，缺失会被 403/重置
	req.Header.Set("User-Agent", "triune-panel")
	req.Header.Set("Accept", "application/vnd.github+json")
	if token = strings.TrimSpace(token); token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("获取版本列表失败: %w（网络受限时可设置 gh_api_base 镜像，或直接用 URL 方式更新）", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, httpFail("获取版本列表失败", resp)
	}
	var gh ghReleases
	// 注意上限：sing-box 等仓库的 releases JSON 可达 10MB+，太小会截断报 unexpected EOF
	if err := json.NewDecoder(io.LimitReader(resp.Body, 64<<20)).Decode(&gh); err != nil {
		return nil, fmt.Errorf("解析版本列表失败: %w", err)
	}
	out := make([]Release, 0, len(gh))
	for _, r := range gh {
		if r.Draft {
			continue // 草稿对外不可下载，列出来只会让人点出一个 404
		}
		_, pre, ok := parseSemver(r.TagName)
		rel := Release{
			Tag:         r.TagName,
			Notes:       r.Body,
			Prerelease:  r.Prerelease || (ok && pre != ""),
			PublishedAt: r.PublishedAt,
			UpdatedAt:   r.UpdatedAt,
		}
		for _, a := range r.Assets {
			rel.Assets = append(rel.Assets, a.Name)
			if a.BrowserDownloadURL != "" {
				if rel.AssetURLs == nil {
					rel.AssetURLs = map[string]string{}
				}
				rel.AssetURLs[a.Name] = a.BrowserDownloadURL
			}
			// 生成 API asset 直连兜底地址。用规范化后的 apiBase（自定义 gh_api_base
			// 镜像同样正确），id<=0 时不生成。这里绝不套 gh_mirror 之类的第三方
			// 镜像前缀——那种前缀只拼在 browser_download_url 上，见 ApplyMirror。
			if a.ID > 0 {
				if rel.AssetAPIURLs == nil {
					rel.AssetAPIURLs = map[string]string{}
				}
				rel.AssetAPIURLs[a.Name] = fmt.Sprintf("%s/repos/%s/releases/assets/%d", apiBase, repo, a.ID)
			}
		}
		out = append(out, rel)
	}
	// GitHub 按创建时间排序，补丁版本回填（如 v1.14.5 晚于 v1.15.0 发布）
	// 会让「第一条」不是最高版本；这里按版本号重排，认不出的退化为按时间。
	sortReleases(out)
	// 成功才入缓存：失败也缓存的话，一次抖动会让「重试」在 5 分钟内反复撞同一堵墙。
	versionsCachePut(key, out)
	return out, nil
}

// ListIndexVersions 从自定义索引清单读取版本列表（面板任意版本更新的推荐方式）。
// 清单格式：[{"version":"v0.5.1","url":"https://...","sha256":"可选"}]
func ListIndexVersions(indexURL string) ([]Release, error) {
	client := &http.Client{Timeout: 30 * time.Second}
	resp, err := client.Get(indexURL)
	if err != nil {
		return nil, fmt.Errorf("获取版本索引失败: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("获取版本索引失败: HTTP %d", resp.StatusCode)
	}
	var idx []struct {
		Version string `json:"version"`
		URL     string `json:"url"`
		Sha256  string `json:"sha256"`
		Notes   string `json:"notes"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(&idx); err != nil {
		return nil, fmt.Errorf("解析版本索引失败: %w", err)
	}
	out := make([]Release, 0, len(idx))
	for _, it := range idx {
		_, pre, ok := parseSemver(it.Version)
		out = append(out, Release{Tag: it.Version, URL: it.URL, Sha256: it.Sha256, Notes: it.Notes,
			Prerelease: ok && pre != ""})
	}
	sortReleases(out)
	return out, nil
}

// AssetURL 按组件与版本号构造官方 Release 资源的下载地址（自动匹配本机 OS/架构）。
func AssetURL(component, tag string) (string, error) {
	goos, goarch := runtime.GOOS, runtime.GOARCH
	switch component {
	case "singbox":
		v := strings.TrimPrefix(tag, "v")
		return fmt.Sprintf("https://github.com/SagerNet/sing-box/releases/download/%s/sing-box-%s-%s-%s.tar.gz",
			tag, v, goos, goarch), nil
	case "xray":
		code, err := xrayCode(goos, goarch)
		if err != nil {
			return "", err
		}
		return fmt.Sprintf("https://github.com/XTLS/Xray-core/releases/download/%s/Xray-%s.zip", tag, code), nil
	case "mihomo":
		return fmt.Sprintf("https://github.com/MetaCubeX/mihomo/releases/download/%s/mihomo-%s-%s-%s.gz",
			tag, goos, goarch, tag), nil
	}
	return "", fmt.Errorf("未知组件: %s", component)
}

func xrayCode(goos, goarch string) (string, error) {
	switch {
	case goos == "darwin" && goarch == "amd64":
		return "macos-64", nil
	case goos == "darwin" && goarch == "arm64":
		return "macos-arm64-v8a", nil
	case goos == "linux" && goarch == "amd64":
		return "linux-64", nil
	case goos == "linux" && goarch == "arm64":
		return "linux-arm64-v8a", nil
	case goos == "linux" && goarch == "386":
		return "linux-32", nil
	case goos == "windows" && goarch == "amd64":
		return "windows-64", nil
	}
	return "", fmt.Errorf("xray 无预编译包: %s/%s", goos, goarch)
}

// ApplyMirror 把 GitHub 下载地址替换为镜像前缀（如 https://ghfast.top）。
// mirror 为空时原样返回。
func ApplyMirror(rawURL, mirror string) string {
	if mirror == "" {
		return rawURL
	}
	mirror = strings.TrimRight(mirror, "/")
	if strings.HasPrefix(rawURL, "https://github.com/") {
		return mirror + "/" + rawURL
	}
	return rawURL
}

// Download 下载 url 到 destDir 下的临时文件，返回 (文件路径, sha256, 错误)。
// wantSha256 非空时强校验。
func Download(url, wantSha256, destDir string) (string, string, error) {
	return download(url, wantSha256, destDir, "", urlExt(url))
}

// download 是 Download / DownloadWithFallback 共用的实现。
//   - ext：临时文件保留的扩展名（Extract 按后缀选解压算法）。主地址下载时由 URL
//     推导；API 兜底地址 /releases/assets/<id> 本身没有后缀，需由调用方按主地址补上。
//   - accept：非空时作为 Accept 头发送。GitHub API 的 asset 端点默认只回 JSON
//     元数据，必须带 Accept: application/octet-stream 才回二进制字节，否则兜底
//     下到的是一段 JSON，sha256 必然对不上。
func download(url, wantSha256, destDir, accept, ext string) (string, string, error) {
	if err := os.MkdirAll(destDir, 0o755); err != nil {
		return "", "", err
	}
	client := &http.Client{Timeout: 10 * time.Minute}
	req, err := http.NewRequest("GET", url, nil)
	if err != nil {
		return "", "", fmt.Errorf("下载失败: %w", err)
	}
	if accept != "" {
		req.Header.Set("Accept", accept)
		req.Header.Set("User-Agent", "triune-panel") // GitHub API 强制要求 User-Agent
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", "", fmt.Errorf("下载失败: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return "", "", fmt.Errorf("下载失败: HTTP %d (%s)", resp.StatusCode, url)
	}
	tmp := filepath.Join(destDir, fmt.Sprintf(".dl-%d%s", time.Now().UnixNano(), ext))
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return "", "", err
	}
	sum := sha256.New()
	n, err := io.Copy(io.MultiWriter(f, sum), io.LimitReader(resp.Body, 1<<30))
	if err != nil {
		f.Close()
		os.Remove(tmp)
		return "", "", fmt.Errorf("下载写入失败: %w", err)
	}
	f.Close()
	// 防截断：Content-Length 已知时必须完全一致，截断的包会解出坏二进制
	if resp.ContentLength > 0 && n != resp.ContentLength {
		os.Remove(tmp)
		return "", "", fmt.Errorf("下载不完整: 期望 %d 字节实际 %d 字节", resp.ContentLength, n)
	}
	got := hex.EncodeToString(sum.Sum(nil))
	if wantSha256 != "" && !strings.EqualFold(got, wantSha256) {
		os.Remove(tmp)
		return "", got, fmt.Errorf("sha256 不匹配: 期望 %s 实际 %s", wantSha256, got)
	}
	return tmp, got, nil
}

// DownloadWithFallback 先用主地址下载；主地址失败时才调用 resolveFallback 取得
// GitHub API asset 直连兜底地址，再试一次。调用方须保证该兜底地址**不套**第三方
// 镜像前缀（ApplyMirror 只能用在本函数之外的主地址上）。
//
// resolveFallback 惰性求值：正常更新不会平白多一次 releases API 往返（内核组件
// 更新要重新拉一次版本列表才能反查到资产 id）。返回 (路径, sha256, 是否走了兜底,
// 错误)；两次都失败时返回主地址原来的错，不让兜底把根因藏起来。
func DownloadWithFallback(primaryURL string, resolveFallback func() string, wantSha256, destDir string) (path string, sha string, usedFallback bool, err error) {
	path, sha, err = Download(primaryURL, wantSha256, destDir)
	if err == nil {
		return path, sha, false, nil
	}
	if resolveFallback == nil {
		return "", sha, false, err
	}
	apiURL := resolveFallback()
	if apiURL == "" {
		return "", sha, false, err
	}
	// 兜底地址是 /releases/assets/<id>，本身没有文件后缀；沿用主地址的后缀，
	// 让后续 Extract 仍能按 .tar.gz / .zip 选对解压算法。
	path2, sha2, err2 := download(apiURL, wantSha256, destDir, "application/octet-stream", urlExt(primaryURL))
	if err2 != nil {
		return "", sha, false, err // 两次都失败，报主地址原来的错
	}
	return path2, sha2, true, nil
}

// urlExt 从下载 URL 提取归档扩展名（.tar.gz / .tgz / .zip / .gz / 其他为空）。
// Extract 按扩展名选择解压算法，下载临时文件必须保留它。
func urlExt(rawURL string) string {
	p := strings.ToLower(rawURL)
	if i := strings.Index(p, "?"); i >= 0 {
		p = p[:i]
	}
	switch {
	case strings.HasSuffix(p, ".tar.gz"):
		return ".tar.gz"
	case strings.HasSuffix(p, ".tgz"):
		return ".tgz"
	case strings.HasSuffix(p, ".zip"):
		return ".zip"
	case strings.HasSuffix(p, ".gz"):
		return ".gz"
	}
	return ""
}

// Extract 从压缩包中提取组件二进制到 destDir/<name>。
// 支持 .tar.gz / .zip / 单文件 .gz / 裸二进制（按扩展名判断）。
func Extract(archivePath, name, destDir string) (string, error) {
	base := strings.ToLower(archivePath)
	out := filepath.Join(destDir, name+".new")
	switch {
	case strings.HasSuffix(base, ".tar.gz") || strings.HasSuffix(base, ".tgz"):
		if err := extractTarGz(archivePath, name, out); err != nil {
			return "", err
		}
	case strings.HasSuffix(base, ".zip"):
		if err := extractZip(archivePath, name, out); err != nil {
			return "", err
		}
	case strings.HasSuffix(base, ".gz"):
		if err := extractGz(archivePath, out); err != nil {
			return "", err
		}
	default: // 裸二进制
		if err := copyFile(archivePath, out); err != nil {
			return "", err
		}
	}
	if err := os.Chmod(out, 0o755); err != nil {
		return "", err
	}
	return out, nil
}

func matchMember(base, name string) bool {
	b := filepath.Base(base)
	if b == name || b == name+".exe" {
		return true
	}
	return false
}

func extractTarGz(path, name, out string) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	gz, err := gzip.NewReader(f)
	if err != nil {
		return err
	}
	defer gz.Close()
	tr := tar.NewReader(gz)
	for {
		hdr, err := tr.Next()
		if err == io.EOF {
			return fmt.Errorf("压缩包内未找到 %s", name)
		}
		if err != nil {
			return err
		}
		if hdr.Typeflag != tar.TypeReg || !matchMember(hdr.Name, name) {
			continue
		}
		return writeFile(tr, out)
	}
}

func extractZip(path, name, out string) error {
	zr, err := zip.OpenReader(path)
	if err != nil {
		return err
	}
	defer zr.Close()
	for _, f := range zr.File {
		if f.FileInfo().IsDir() || !matchMember(f.Name, name) {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return err
		}
		defer rc.Close()
		return writeFile(rc, out)
	}
	return fmt.Errorf("压缩包内未找到 %s", name)
}

func extractGz(path, out string) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	gz, err := gzip.NewReader(f)
	if err != nil {
		return err
	}
	defer gz.Close()
	return writeFile(gz, out)
}

func writeFile(r io.Reader, out string) error {
	f, err := os.OpenFile(out, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = io.Copy(f, r)
	return err
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	return writeFile(in, dst)
}

// CleanDownloads 清空更新下载目录，返回清理掉的文件数与释放的字节数。
//
// 这个目录只存「本次更新要用的压缩包、解出来的新二进制、校验临时文件」，
// 正常路径末尾会 defer 删掉；但进程被杀、机器重启、更新中途报错退出都会
// 留下整包（10–40 MB/次）。目录里没有任何需要跨重启保留的东西，
// 所以启动时整个清掉是最省事的收口点。
func CleanDownloads(dir string) (files int, freed int64, err error) {
	ents, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return 0, 0, nil
		}
		return 0, 0, err
	}
	for _, e := range ents {
		p := filepath.Join(dir, e.Name())
		if e.IsDir() {
			freed += treeSize(p)
			if rmErr := os.RemoveAll(p); rmErr != nil {
				return files, freed, rmErr
			}
			files++
			continue
		}
		if info, ierr := e.Info(); ierr == nil {
			freed += info.Size()
		}
		if rmErr := os.Remove(p); rmErr != nil && !os.IsNotExist(rmErr) {
			return files, freed, rmErr
		}
		files++
	}
	return files, freed, nil
}

// treeSize 递归统计目录占用；读不到的部分按 0 计，只影响提示数字。
func treeSize(dir string) (n int64) {
	_ = filepath.WalkDir(dir, func(_ string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		if info, ierr := d.Info(); ierr == nil {
			n += info.Size()
		}
		return nil
	})
	return n
}

// BinaryBackupKeep 每个组件保留的二进制备份份数。
//
// 与「数据目录备份」的 7 份是两个口径：这里每一份都是三十到八十兆的整份
// 二进制，留多了纯占盘；回滚真正需要的是「上一版」，留 3 份已经覆盖
// 「升上去发现不对、退回上一版、再退一版」的实际路径。
// 这个口径**不跟随** backup_auto_prune：那是用户对自己备份的策略开关，
// 而这份备份是更新流程自己产生的副产物，默认就该有上限。
const BinaryBackupKeep = 3

// backupStampRe 匹配备份文件名尾部的 YYYYMMDD-HHMMSS。
//
// 目录里会同时存在两种命名：内核与 CLI 更新是 `<ts>.bak`，面板自更新是
// `<版本>-<ts>.bak`。按整个文件名排序会把 `v2.6.9-…` 与 `20261210-…`
// 混在一起比字典序（`v` > 数字），裁出来的「最新三份」是错的。
var backupStampRe = regexp.MustCompile(`(\d{8}-\d{6})\.bak$`)

// PruneBinaryBackups 保留目录内时间戳最新的 keep 份 .bak，返回删除数与释放字节数。
// 名字里读不出时间戳的文件一律不动：不是本流程产生的，不替用户决定去留。
func PruneBinaryBackups(dir string, keep int) (removed int, freed int64) {
	if keep <= 0 {
		keep = BinaryBackupKeep
	}
	ents, err := os.ReadDir(dir)
	if err != nil {
		return 0, 0
	}
	type item struct {
		name string
		ts   string
		size int64
	}
	var items []item
	for _, e := range ents {
		if e.IsDir() {
			continue
		}
		m := backupStampRe.FindStringSubmatch(e.Name())
		if m == nil {
			continue
		}
		var size int64
		if info, ierr := e.Info(); ierr == nil {
			size = info.Size()
		}
		items = append(items, item{name: e.Name(), ts: m[1], size: size})
	}
	if len(items) <= keep {
		return 0, 0
	}
	// 时间戳定宽，字典序即时间序
	sort.Slice(items, func(i, j int) bool { return items[i].ts > items[j].ts })
	for _, it := range items[keep:] {
		if os.Remove(filepath.Join(dir, it.name)) == nil {
			removed++
			freed += it.size
		}
	}
	return removed, freed
}

// PruneBinaryBackupTree 对 <data>/backups/cores/<core>/ 与 <data>/backups/panel/
// 逐个目录套用保留口径。启动时跑一次，把历史堆积收掉——否则新旧口径交替期间
// 已经存在的几十份备份要等到下一次更新才动。
func PruneBinaryBackupTree(dataDir string, keep int) (removed int, freed int64) {
	dirs := []string{filepath.Join(dataDir, "backups", "panel")}
	if cores, err := os.ReadDir(filepath.Join(dataDir, "backups", "cores")); err == nil {
		for _, e := range cores {
			if e.IsDir() {
				dirs = append(dirs, filepath.Join(dataDir, "backups", "cores", e.Name()))
			}
		}
	}
	for _, d := range dirs {
		n, f := PruneBinaryBackups(d, keep)
		removed += n
		freed += f
	}
	return removed, freed
}

// VersionArgs 各组件的版本查询参数。
var VersionArgs = map[string][]string{
	"panel":   {"-version"},
	"singbox": {"version"},
	"xray":    {"version"},
	"mihomo":  {"-v"},
}

// BinaryNames 各组件压缩包内的二进制文件名（与组件标识可能不同）。
var BinaryNames = map[string]string{
	"panel":   "triune-panel",
	"singbox": "sing-box",
	"xray":    "xray",
	"mihomo":  "mihomo",
}

// verNumRe 是「这行像版本」的最小形态：至少出现 数字.数字。
// 没有它，启动日志、报错原文、横幅里的第一行都会被当成版本收下。
var verNumRe = regexp.MustCompile(`\d+\.\d+`)

// acceptVersionText 判一行是否像版本；像就返回该行（≤200 字）。
func acceptVersionText(line string) (string, bool) {
	line = strings.TrimSpace(strings.ReplaceAll(line, "\r", ""))
	if line == "" || !verNumRe.MatchString(line) {
		return "", false
	}
	if len(line) > 200 {
		line = line[:200]
	}
	return line, true
}

// BinaryVersion 运行二进制的版本命令，返回形如版本的那一行（每个候选 5 秒预算）。
//
// 这是更新前的可执行性验证：连 version 都跑不起来的二进制一律拒收。
// 口径走 extprobe（独立预算 + 形态校验 + 取不到就明说），错误里带上
// 「试过什么、每个候选怎么失败的」，不再是「无任何输出」一句结论。
func BinaryVersion(bin string, args []string) (string, error) {
	if len(args) == 0 {
		args = []string{"version"}
	}
	res := extprobe.Ask(bin, [][]string{args}, 5*time.Second, acceptVersionText)
	if !res.Got() {
		return "", fmt.Errorf("取不到 %s 的版本：%s", filepath.Base(bin), res.Why())
	}
	return res.Value, nil
}

// Replace 原子替换目标二进制：旧文件先备份到 backupDir，再同目录 rename。
// 返回备份文件路径。任一步失败都不影响旧文件。
func Replace(newBin, target, backupDir string) (string, error) {
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return "", fmt.Errorf("目标目录不可创建: %w", err)
	}
	backup := ""
	if _, err := os.Stat(target); err == nil {
		if err := os.MkdirAll(backupDir, 0o755); err != nil {
			return "", err
		}
		backup = filepath.Join(backupDir, fmt.Sprintf("%s.bak", time.Now().Format("20060102-150405")))
		if err := copyFile(target, backup); err != nil {
			return "", fmt.Errorf("备份旧二进制失败: %w", err)
		}
	}
	staged := target + ".update-new"
	if err := copyFile(newBin, staged); err != nil {
		return "", fmt.Errorf("写入目标目录失败: %w", err)
	}
	if err := os.Chmod(staged, 0o755); err != nil {
		os.Remove(staged)
		return "", err
	}
	if err := os.Rename(staged, target); err != nil {
		os.Remove(staged)
		return backup, fmt.Errorf("原子替换失败: %w", err)
	}
	// 替换成功后才裁剪：失败路径上一份都不能少，否则「回滚目标」跟着丢了
	PruneBinaryBackups(backupDir, BinaryBackupKeep)
	return backup, nil
}

// Restore 从备份恢复二进制（回滚）。
func Restore(backup, target string) error {
	if _, err := os.Stat(backup); err != nil {
		return fmt.Errorf("备份不存在: %s", backup)
	}
	staged := target + ".update-new"
	if err := copyFile(backup, staged); err != nil {
		return err
	}
	_ = os.Chmod(staged, 0o755)
	if err := os.Rename(staged, target); err != nil {
		os.Remove(staged)
		return err
	}
	return nil
}

// ListBackups 列出备份目录中的历史版本文件（按时间倒序）。
func ListBackups(dir string) ([]string, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return []string{}, nil
	}
	var out []string
	for i := len(entries) - 1; i >= 0; i-- {
		if !entries[i].IsDir() {
			out = append(out, entries[i].Name())
		}
	}
	return out, nil
}

// SameVersion 判断两个 tag 是否指向同一版本（忽略 v 前缀与首尾空白）。
// CLI 里比较「当前版本」与「目标版本」用，避免 v1.0.2 / 1.0.2 被判成两个版本。
func SameVersion(a, b string) bool {
	norm := func(s string) string {
		return strings.TrimPrefix(strings.TrimSpace(s), "v")
	}
	return norm(a) == norm(b)
}

// Newer 报告版本 a 是否比 b 新（语义化比较；预发布低于同号正式版）。
// 认不出的 tag 退化为「不比对方新」——宁可当成不新，也不要在升级判断上猜。
func Newer(a, b string) bool {
	_, _, aok := parseSemver(a)
	_, _, bok := parseSemver(b)
	if !aok || !bok {
		return false
	}
	return newerThan(Release{Tag: a}, Release{Tag: b})
}
