// Package privcap 把「这份配置要起，内核需要哪几条 capability」算出来，
// 并对着当前进程的有效位图给出「缺哪条、哪个入站起不来」。
//
// 存在的理由：TUN / redirect / tproxy 与绑 1024 以下的端口，非特权进程起不来。
// 这件事以前只在两个地方露面：内核自己打一句 `operation not permitted`，
// 以及登记册里一条「未验证」的 WARN——前者要用户自己猜是哪条能力，
// 后者放行次数多了就没人读。这里把两边接上：体检先算出需要什么，
// 缺了就点名，句子与内核的报错指的是同一件事。
package privcap

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"

	"gopkg.in/yaml.v3"
)

// capability 名（Linux 的 CAP_*，与 systemd 的 AmbientCapabilities 同名）。
const (
	CapNetAdmin       = "CAP_NET_ADMIN"
	CapNetBindService = "CAP_NET_BIND_SERVICE"
)

// 位图里的位置（linux/capability.h）。
const (
	bitNetBindService = 10
	bitNetAdmin       = 12
)

// Need 一条能力需求：哪个入站、为什么要它。
type Need struct {
	Cap  string // CAP_NET_ADMIN / CAP_NET_BIND_SERVICE
	For  string // 入站 tag 与类型，例如 tun-in（tun）
	What string // 为什么这条入站要它
}

// Report 一次体检结论。
//
// Judged=false 是一种结论，不是缺省值：读不到位图时必须走到这里，
// 否则「判不了」会被读成人人爱看的「没问题」。
type Report struct {
	Needs    []Need
	Missing  []string // 缺的 capability 名（去重、按 Needs 顺序）
	Judged   bool     // false = 这台机器上没有 capability 这一层，判不了
	JudgeWhy string   // 判不了时的原话
	Why      string   // 给人看的一句
}

// 每种特权入站「为什么要它」：写清它要动的是系统里哪一层，
// 用户据此判断该提权还是该换形态，而不是只看到一句「需要特权」。
var inboundWhy = map[string]string{
	"tun":      "要自己建虚拟网卡、按 auto_route 改路由表",
	"redirect": "要写 nftables/iptables 的 REDIRECT 规则来劫持流量",
	"tproxy":   "要写 nftables/iptables 的 TPROXY 规则并配策略路由",
}

// NeedsForDoc 从渲染好的产物里读出「起这份配置，内核要哪些特权」。
// ext 按内核配置的扩展名给（json / yaml），与每种内核写出来的语法一致——
// 只认 JSON 会让 mihomo 的主路由产物永远体检成「不需要能力」。
func NeedsForDoc(ext string, doc []byte) ([]Need, error) {
	switch strings.ToLower(strings.TrimPrefix(ext, ".")) {
	case "yaml", "yml":
		return needsFromYAML(doc)
	default:
		return needsFromJSON(doc)
	}
}

type sbInbound struct {
	Type       string `json:"type"`
	Tag        string `json:"tag"`
	ListenPort *int   `json:"listen_port"`
}

var privilegedTypes = map[string]bool{"tun": true, "redirect": true, "tproxy": true}

func needsFromJSON(doc []byte) ([]Need, error) {
	var root struct {
		Inbounds []sbInbound `json:"inbounds"`
	}
	if err := json.Unmarshal(bytes.TrimPrefix(doc, []byte("\xef\xbb\xbf")), &root); err != nil {
		return nil, fmt.Errorf("产物不是能读的 JSON：%w", err)
	}
	var needs []Need
	for _, in := range root.Inbounds {
		tag := strings.TrimSpace(in.Tag)
		if tag == "" {
			tag = in.Type
		}
		if privilegedTypes[in.Type] {
			needs = append(needs, Need{
				Cap:  CapNetAdmin,
				For:  tag + "（" + in.Type + "）",
				What: inboundWhy[in.Type],
			})
		}
		if in.ListenPort != nil && *in.ListenPort > 0 && *in.ListenPort < 1024 {
			needs = append(needs, Need{
				Cap:  CapNetBindService,
				For:  tag + "（" + in.Type + "，" + strconv.Itoa(*in.ListenPort) + " 端口）",
				What: "1024 以下的端口只有特权进程能绑",
			})
		}
	}
	return needs, nil
}

// mihomo 产物是 YAML：tun 是一个开关段，端口是几个顶层键。
func needsFromYAML(doc []byte) ([]Need, error) {
	var root map[string]any
	if err := yaml.Unmarshal(doc, &root); err != nil {
		return nil, fmt.Errorf("产物不是能读的 YAML：%w", err)
	}
	var needs []Need
	// 写了 tun 段却没 enable 就不算：不起 TUN 的配置不该因为出现过这个词被要能力。
	if tun, ok := root["tun"].(map[string]any); ok && truthy(tun["enable"]) {
		needs = append(needs, Need{
			Cap:  CapNetAdmin,
			For:  "tun（mihomo 的 tun 段）",
			What: "要自己建虚拟网卡与路由表",
		})
	}
	for _, key := range []string{"mixed-port", "port", "socks-port", "redir-port", "tproxy-port"} {
		if port, ok := intOf(root[key]); ok && port > 0 && port < 1024 {
			needs = append(needs, Need{
				Cap:  CapNetBindService,
				For:  key + "（" + strconv.Itoa(port) + " 端口）",
				What: "1024 以下的端口只有特权进程能绑",
			})
		}
	}
	return needs, nil
}

func truthy(v any) bool {
	switch t := v.(type) {
	case bool:
		return t
	case string:
		return t == "true" || t == "1"
	case int:
		return t == 1
	}
	return false
}

func intOf(v any) (int, bool) {
	switch t := v.(type) {
	case int:
		return t, true
	case int64:
		return int(t), true
	case float64:
		return int(t), true
	case string:
		if n, err := strconv.Atoi(strings.TrimSpace(t)); err == nil {
			return n, true
		}
	}
	return 0, false
}

// ReadCapEff 读当前进程的有效 capability 位图。测试替换它构造「缺哪条」。
var ReadCapEff = readCapEffDefault

func hasCap(bits uint64, cap string) bool {
	switch cap {
	case CapNetAdmin:
		return bits&(1<<bitNetAdmin) != 0
	case CapNetBindService:
		return bits&(1<<bitNetBindService) != 0
	}
	return false
}

// Check 对着当前进程的位图判一遍。
//
// 没有需求就闭嘴：全是用户态入站的产物不该挂一条假警告。
// 读不到位图说「判不了」，并把「需要什么」一并写出来——那是目标机上唯一能核对的东西。
func Check(needs []Need) Report {
	rep := Report{Needs: needs}
	if len(needs) == 0 {
		rep.Judged = true
		return rep
	}
	bits, err := ReadCapEff()
	if err != nil {
		rep.JudgeWhy = err.Error()
		rep.Why = "判不了这台机器能不能起这些入站（" + err.Error() + "）；要起它们需要 " +
			capNames(needs) + "，等能在目标机上跑一次再定"
		return rep
	}
	rep.Judged = true
	seen := map[string]bool{}
	var missing []string
	for _, n := range needs {
		if !hasCap(bits, n.Cap) && !seen[n.Cap] {
			seen[n.Cap] = true
			missing = append(missing, n.Cap)
		}
	}
	rep.Missing = missing
	if len(missing) == 0 {
		return rep
	}
	rep.Why = missingSentence(needs, missing)
	return rep
}

// missingSentence 一句话说清：缺哪条、谁起不来、怎么补。
func missingSentence(needs []Need, missing []string) string {
	segs := make([]string, 0, len(missing))
	fixes := make([]string, 0, len(missing))
	for _, cap := range missing {
		var forWhat []string
		for _, n := range needs {
			if n.Cap == cap {
				forWhat = append(forWhat, n.For+n.What)
			}
		}
		segs = append(segs, "缺 "+cap+"："+strings.Join(forWhat, "、")+"，这个入站起不来")
		fixes = append(fixes, fixFor(cap))
	}
	return strings.Join(segs, "；") + "。改法：" + strings.Join(fixes, "；")
}

func fixFor(cap string) string {
	switch cap {
	case CapNetAdmin:
		return "用 root 跑面板，或给服务加 AmbientCapabilities=" + CapNetAdmin
	case CapNetBindService:
		return "把端口换到 1024 以上，或给服务加 AmbientCapabilities=" + CapNetBindService
	}
	return "给面板相应的 capability"
}

func capNames(needs []Need) string {
	seen := map[string]bool{}
	var out []string
	for _, n := range needs {
		if !seen[n.Cap] {
			seen[n.Cap] = true
			out = append(out, n.Cap)
		}
	}
	return strings.Join(out, " + ")
}

// NeedsForPort 单条入站的端口需求：保存前体检走这条路，不经过产物文档。
//
// forDesc 是能让人认出入站的那句描述（tag + 类型），与产物侧同一种写法。
func NeedsForPort(forDesc string, port int) []Need {
	if port <= 0 || port >= 1024 {
		return nil
	}
	return []Need{{
		Cap:  CapNetBindService,
		For:  forDesc + "（" + strconv.Itoa(port) + " 端口）",
		What: "1024 以下的端口只有特权进程能绑",
	}}
}

// CapList 把一组需求里用到 capability 名去重列出（给人看的一句里的那串）。
func CapList(needs []Need) string { return capNames(needs) }
