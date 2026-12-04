package api

import (
	"net/http"
	"time"

	"triune/internal/core"
)

// handleDrift 回答一个问题：「列表里这些改动，内核里真的跑的是它吗？」
//
// 判据不新造状态：apply / rollback / switch 成功时都会落一条 status=applied 的
// config_revisions（带渲染结果的 hash）。这里把「现在的库渲染一遍」得到的 hash
// 和「上次真正应用的那份」比，不同就是有未应用的改动——不依赖时间戳，也不怕
// 只改了一个字段又改回去。
//
// 两个刻意沉默的情况：
//   - 这个内核下一条入站都没有：没参与，不算脏；
//   - 当前渲染失败（字段缺失等）：无法判断，宁可不说，也不误报「有改动」。
func (a *Server) handleDrift(w http.ResponseWriter, r *http.Request) {
	type coreDrift struct {
		Core        string     `json:"core"`
		Dirty       bool       `json:"dirty"`
		AppliedAt   *time.Time `json:"applied_at"`
		AppliedHash string     `json:"applied_hash"`
		CurrentHash string     `json:"current_hash"`
		Reason      string     `json:"reason,omitempty"`
	}
	out := []coreDrift{}
	anyDirty := false
	for _, c := range core.All() {
		name := c.Name()
		ins, err := a.Store.ListInbounds(name)
		if err != nil || len(ins) == 0 {
			continue
		}
		last, lerr := a.Store.LastAppliedRevision(name)
		if lerr != nil {
			continue
		}
		input, berr := a.buildRenderInput(name)
		if berr != nil {
			out = append(out, coreDrift{Core: name, Dirty: true, Reason: "render_failed"})
			anyDirty = true
			continue
		}
		content, rerr := c.Render(input, a.Pipe.RenderOptsFor(name))
		if rerr != nil {
			// 渲染不出来 = 一定没应用过这一版，算脏；但不能说「和上次不同」，
			// 所以只给原因不给 hash 对比。
			out = append(out, coreDrift{Core: name, Dirty: true, Reason: "render_failed"})
			anyDirty = true
			continue
		}
		cur := shortHash(content)
		d := coreDrift{Core: name, CurrentHash: cur}
		if last == nil {
			d.Dirty = true
			d.Reason = "never_applied"
		} else {
			d.AppliedHash = last.Hash
			at := last.CreatedAt
			d.AppliedAt = &at
			d.Dirty = cur != last.Hash
		}
		anyDirty = anyDirty || d.Dirty
		out = append(out, d)
	}
	writeJSON(w, 200, map[string]any{"cores": out, "dirty": anyDirty})
}
