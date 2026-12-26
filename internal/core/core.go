// Package core 定义内核抽象与应用流水线。
//
// 核心思想：面板 DB 是唯一真相源（用户意图），
// 运行时配置文件只是“渲染产物”。产物必须先通过内核自带的
// 校验命令，再以原子替换方式落盘 —— 校验不过，运行中的配置
// 一个字节都不会被改动。
package core

import (
	"fmt"
	"os/exec"
	"strings"

	"triune/internal/model"
)

// InboundWithClients 渲染输入：一个入站及其关联用户。
type InboundWithClients struct {
	Inbound *model.Inbound
	Clients []*model.Client
}

// RenderOpts 全局渲染选项（由流水线从设置中读出注入）。
type RenderOpts struct {
	StatsEnabled bool   // 是否注入流量统计配置
	StatsSecret  string // 统计 API 鉴权密钥
	// DNSJSON / RouteJSON 是「随入站一起导入的全局段」，内核原生 JSON。
	// 空字符串表示没有导入过，渲染时保持面板默认（不写 dns / route）。
	DNSJSON   string
	RouteJSON string
	// LogLevel 是内核日志级别：debug / info / warn / error，空值按 warn。
	// 只暴露这四档：内核的 trace 之类会把日志放大一个数量级，不该作为选项。
	LogLevel string
	// BlockBitTorrent 让路由段在最前面放一条「嗅探出 bittorrent 就 reject」。
	//
	// 只有 sing-box 有能力这么做：它的 route 有 sniff 动作 + protocol 匹配，
	// 能认出加密 P2P 与 uTP，而 BT 早期那套「按端口判断」早就没用了
	// （现在随机端口，用户自己在客户端里改一下端口规则就漏了）。
	// mihomo 的 sniffer 只覆盖 http/tls/quic，没有 BT 协议匹配；xray 的
	// sniffing 是入站顶层字段、面板自建入站不写它。所以这个开关按内核分叉：
	// 别的内核渲染时**忽略**它，前端也照实写明「只对 sing-box 生效」。
	BlockBitTorrent bool
	// PortRemap 只在预检的「真起一下」里给：渲染时把入站端口换成它给的端口。
	//
	// 为什么必须有这一层：预检要在面板自己身上起一次内核，而正在运行的内核
	// 正占着同一批端口，照原样起必定 `address already in use`——那是假崩溃，
	// 会把一份好配置判成「未通过」。渲染时换端口比事后改配置文件可靠：
	// YAML / JSON 两种语法各写一套端口改写器，迟早漏掉某个字段。
	PortRemap func(port int) int
}

// NormalizeLogLevel 把设置里的原始值收敛到四档，认不出来的按 warn。
func NormalizeLogLevel(s string) string {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "debug":
		return "debug"
	case "info":
		return "info"
	case "error":
		return "error"
	default:
		return "warn"
	}
}

// LogLevelFor 把统一级别翻译成各内核的写法。
//
// 三家对 warn 的拼法不同：sing-box 是 warn，mihomo 与 xray 是 warning。
// 写错了内核会拒绝启动配置，所以这层映射不能省。
func LogLevelFor(coreName, level string) string {
	lv := NormalizeLogLevel(level)
	if lv == "warn" && (coreName == model.CoreMihomo || coreName == model.CoreXray) {
		return "warning"
	}
	return lv
}

// Core 内核适配器接口。
type Core interface {
	// Name 内核标识（singbox/xray/mihomo）。
	Name() string
	// Ext 配置文件扩展名（决定语法：json/yaml）。
	Ext() string
	// FileName 运行时配置文件名。
	FileName() string
	// Render 把入站意图渲染为完整配置文件内容。
	Render(ins []InboundWithClients, opts RenderOpts) ([]byte, error)
	// ValidateCmd 构造内核自带的配置校验命令。
	ValidateCmd(binPath, cfgPath string) *exec.Cmd
	// StartCmd 构造内核的启动命令（与运行时同一组参数，见 proc.RunArgs）。
	// 预检的「真起一下」用它：静态校验通过不等于起得来（KL-08）。
	StartCmd(binPath, cfgPath, workDir string) *exec.Cmd
}

var registry = map[string]Core{}

func Register(c Core) { registry[c.Name()] = c }

func Get(name string) (Core, error) {
	c, ok := registry[name]
	if !ok {
		return nil, fmt.Errorf("unknown core %q (supported: singbox, xray, mihomo)", name)
	}
	return c, nil
}

// All 返回已注册的内核，顺序固定为 sing-box → xray → mihomo。
// 未注册（未 import 对应实现包）的内核会被跳过而不是返回 nil 元素——
// 否则调用方 range 后直接 c.Name() 会空指针 panic（单测里尤其常见）。
func All() []Core {
	names := []string{model.CoreSingBox, model.CoreXray, model.CoreMihomo}
	out := make([]Core, 0, len(names))
	for _, n := range names {
		if c, ok := registry[n]; ok && c != nil {
			out = append(out, c)
		}
	}
	return out
}
