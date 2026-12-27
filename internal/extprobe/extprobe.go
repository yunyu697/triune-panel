// Package extprobe 统一「跑一个外部命令、从输出里取一个值」这件事。
//
// 为什么单独成包：面板有六七处要问外部命令要一个值（内核版本、面板自身版本、
// 防火墙状态……）。每处各写一遍，就会各自缺一样——有人忘了给候选各自的时间预算，
// 上一个候选吃满超时、下一个拿着同一个过期截止时间必然失败；有人把整段输出当值
// 收下，启动日志里的时间戳被当成了版本；最常见的是第三种：取不到就返回空串，
// 调用方只剩「校验没通过」一句话，说不出「试过什么、为什么取不到」。
//
// 三条口径写死在这里，调用点不再自己长：
//  1. **每次试探一份独立预算**：候选之间不共享截止时间，前一个超时不影响后一个；
//  2. **只认形态对得上的行**：调用方给一个 accept 逐行判定「这行是不是我要的值」；
//  3. **取不到就明说**：Result.Why() 带上逐个候选的结论（超时 / 退出码 / 输出里没有像值的行）。
package extprobe

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os/exec"
	"strings"
	"time"
)

// Attempt 是一次候选试探的结论，供 Why() 拼「为什么没取到」。
type Attempt struct {
	Args    string // 参数形态，例如 "-v"；无参数时是 "(无参数)"
	Outcome string // 通过 / 超时 / 退出码非 0 / 无法执行 / 没有输出 / 输出里没有像值的行
	// Out 是这个候选**实际打出来的字**（尾部，≤200 字）。
	// 只记结论不够：同是「退出码非 0」，「permission denied」与「不支持这个参数」
	// 是两种处置，调用方要能读到原文自己分辨（防火墙探测就靠这个）。
	Out string
}

// Result 是一次「要一个值」的完整结论。
//
// 取到与没取到是两种事，不能都表示成空串：
//   - Got() 为真时 Value/Line 是 accept 认下的那一行；
//   - Got() 为假时 Why() 说得清试过哪些参数、每个候选是怎么失败的。
type Result struct {
	Value    string    // accept 归一化后的值
	Line     string    // accept 认下的原始行（已去首尾空白）
	Attempts []Attempt // 每个候选的结论，按尝试顺序
}

// Got 报告是否真的取到了值。
func (r Result) Got() bool { return r.Value != "" }

// Why 把「为什么没取到」写成人话，例如：
//
//	试过 -v（3s 超时）/ version（输出里没有像值的行）
func (r Result) Why() string {
	if len(r.Attempts) == 0 {
		return "没有可试的候选参数"
	}
	parts := make([]string, 0, len(r.Attempts))
	for _, a := range r.Attempts {
		parts = append(parts, a.Args+"（"+a.Outcome+"）")
	}
	return "试过 " + strings.Join(parts, " / ")
}

// LastOut 返回最后一个候选打出来的字（没有就说空串），给需要引用原文的调用方。
func (r Result) LastOut() string {
	if len(r.Attempts) == 0 {
		return ""
	}
	return r.Attempts[len(r.Attempts)-1].Out
}

// BudgetLabel 把预算写成「3s」这样的人话，调用方拼文案时用。
func BudgetLabel(d time.Duration) string {
	if d%time.Second == 0 {
		return fmt.Sprintf("%ds", int(d/time.Second))
	}
	return d.String()
}

// Ask 依次用候选参数问同一个二进制要一个值。
//
// accept 负责形态校验：它收到**一行**原文，返回「这行是不是我要的值 + 归一化后的值」。
// Ask 逐行问，第一行被 accept 认下的就是结果；不认就换下一个候选。全部候选都不认时，
// Result.Why() 会说明是超时、是退出码非 0、是没输出，还是「有输出但不像值」。
//
// stdout 与 stderr 合流后再判：有些内核把版本打到 stderr 并用非 0 退出，
// 只要输出里真有像值的行，就认为这个二进制可执行、版本可读。
func Ask(bin string, cands [][]string, budget time.Duration, accept func(line string) (string, bool)) Result {
	var res Result
	for _, args := range cands {
		label := strings.Join(args, " ")
		if label == "" {
			label = "(无参数)"
		}
		// 每个候选一份独立预算：上一个候选吃满超时不能拖累下一个。
		ctx, cancel := context.WithTimeout(context.Background(), budget)
		var buf bytes.Buffer
		cmd := exec.CommandContext(ctx, bin, args...)
		cmd.Stdout = &buf
		cmd.Stderr = &buf
		// 杀进程不等于收工：`sh -c 'sleep 10'` 被 kill 后，孙进程还握着管道，
		// Run 会一直等 IO 复制结束——WaitDelay 到点就放弃等，这才是「独立预算」。
		cmd.WaitDelay = waitDelay(budget)
		runErr := cmd.Run()
		timedOut := ctx.Err() == context.DeadlineExceeded
		cancel()

		out := buf.String()
		if v, line, ok := pickLine(out, accept); ok {
			res.Value, res.Line = v, line
			res.Attempts = append(res.Attempts, Attempt{Args: label, Outcome: "通过"})
			return res
		}
		switch {
		case timedOut:
			res.Attempts = append(res.Attempts, Attempt{Args: label, Outcome: BudgetLabel(budget) + " 超时", Out: tail(out)})
		case runErr != nil:
			// 分清「跑起来了但以非 0 退出」与「根本跑不起来」：前者是内核自己拒绝，
			// 后者是路径/权限/架构不对，人要看的是两种不同的处置。
			var exitErr *exec.ExitError
			if errors.As(runErr, &exitErr) {
				res.Attempts = append(res.Attempts, Attempt{Args: label, Outcome: "退出码非 0（" + runErr.Error() + "）", Out: tail(out)})
			} else {
				res.Attempts = append(res.Attempts, Attempt{Args: label, Outcome: "无法执行（" + runErr.Error() + "）", Out: tail(out)})
			}
		case strings.TrimSpace(out) == "":
			res.Attempts = append(res.Attempts, Attempt{Args: label, Outcome: "没有输出"})
		default:
			res.Attempts = append(res.Attempts, Attempt{Args: label, Outcome: "输出里没有像值的行", Out: tail(out)})
		}
	}
	return res
}

// tail 截一段输出原文（尾部，≤200 字）：报错的因由通常在最后一行。
func tail(out string) string {
	out = strings.TrimSpace(strings.ReplaceAll(out, "\r", ""))
	if len(out) <= 200 {
		return out
	}
	return "…" + out[len(out)-200:]
}

// waitDelay 等待管道收尾的上限：给预算的一半，至少 100ms。
func waitDelay(budget time.Duration) time.Duration {
	d := budget / 2
	if d < 100*time.Millisecond {
		d = 100 * time.Millisecond
	}
	return d
}

// pickLine 逐行问 accept，返回第一个被认下的行（原文）与归一化后的值。
func pickLine(out string, accept func(line string) (string, bool)) (value, line string, ok bool) {
	for _, ln := range strings.Split(out, "\n") {
		ln = strings.TrimSpace(strings.ReplaceAll(ln, "\r", ""))
		if ln == "" {
			continue
		}
		if v, ok := accept(ln); ok && v != "" {
			return v, ln, true
		}
	}
	return "", "", false
}
