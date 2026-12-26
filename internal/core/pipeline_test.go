package core

import (
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"triune/internal/model"
	"triune/internal/proc"
)

// fakeCore 测试用内核：渲染内容可控，校验命令可指定成功或失败。
type fakeCore struct {
	name    string
	content string
	badCmd  string // "true" / "false"
}

func (f *fakeCore) Name() string     { return f.name }
func (f *fakeCore) Ext() string      { return "json" }
func (f *fakeCore) FileName() string { return "config.json" }
func (f *fakeCore) Render(_ []InboundWithClients, _ RenderOpts) ([]byte, error) {
	return []byte(f.content), nil
}
func (f *fakeCore) ValidateCmd(_, _ string) *exec.Cmd {
	return exec.Command(f.badCmd)
}

// StartCmd 起一个立刻退出的进程：DryRun 现在会试跑，假内核不许真占端口。
func (f *fakeCore) StartCmd(_, _, _ string) *exec.Cmd {
	return exec.Command("true")
}

// mapSettings 测试用设置源。
type mapSettings map[string]string

func (m mapSettings) Get(k string) (string, error) { return m[k], nil }

// newPipeline 注册一个假内核并返回流水线。名字唯一，避免测试间互相覆盖 registry。
func newPipeline(t *testing.T, name, content, bin string, validate bool) (*PipelineManager, string) {
	t.Helper()
	cmd := "true"
	if !validate {
		cmd = "false"
	}
	Register(&fakeCore{name: name, content: content, badCmd: cmd})

	dir := t.TempDir()
	settings := mapSettings{}
	if bin != "" {
		settings["bin_"+name] = bin
	}
	return &PipelineManager{DataDir: dir, Settings: settings}, dir
}

func cfgPathOf(t *testing.T, m *PipelineManager, name string) string {
	t.Helper()
	p, err := m.ConfigPath(name)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

// TestApplyWithoutBinary 未配置内核二进制时跳过校验，但仍应落盘。
func TestApplyWithoutBinary(t *testing.T) {
	m, _ := newPipeline(t, "fake-nobin", `{"a":1}`, "", true)

	res, err := m.Apply("fake-nobin", nil, "test")
	if err != nil {
		t.Fatalf("Apply: %v", err)
	}
	if res.Validated {
		t.Fatal("未配置二进制时 Validated 应为 false")
	}
	if res.Hash == "" {
		t.Fatal("应返回内容哈希")
	}
	data, err := os.ReadFile(cfgPathOf(t, m, "fake-nobin"))
	if err != nil {
		t.Fatalf("配置未落盘: %v", err)
	}
	if string(data) != `{"a":1}` {
		t.Fatalf("配置内容不对: %q", data)
	}
}

// TestApplyValidateFailKeepsRunningConfig 是本系统最核心的安全保证：
// 校验失败时，运行中的配置文件必须一个字节都不变。
func TestApplyValidateFailKeepsRunningConfig(t *testing.T) {
	const oldCfg = `{"old":true}`
	m, _ := newPipeline(t, "fake-bad", `{"new":true}`, "/bin/echo", false)
	cfg := cfgPathOf(t, m, "fake-bad")

	if err := os.MkdirAll(filepath.Dir(cfg), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(cfg, []byte(oldCfg), 0o600); err != nil {
		t.Fatal(err)
	}

	if _, err := m.Apply("fake-bad", nil, "test"); err == nil {
		t.Fatal("校验失败时必须返回错误")
	}

	data, err := os.ReadFile(cfg)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != oldCfg {
		t.Fatalf("运行中配置被改动了！want %q, got %q", oldCfg, data)
	}
	// 临时文件不能残留（残留会被内核误读或下次 apply 干扰）
	if _, err := os.Stat(cfg + ".tmp"); !os.IsNotExist(err) {
		t.Fatalf("失败后不应残留 .tmp 文件")
	}
	if _, err := os.Stat(filepath.Join(m.coreDir("fake-bad"), ".validate.json")); !os.IsNotExist(err) {
		t.Fatal("失败后不应残留校验临时文件")
	}
}

// TestApplyBacksUpPrevious 第二次应用前应把旧配置备份下来，可被 Rollback 取回。
func TestApplyBacksUpPrevious(t *testing.T) {
	m, _ := newPipeline(t, "fake-ok", `{"v":1}`, "/bin/echo", true)

	if _, err := m.Apply("fake-ok", nil, "first"); err != nil {
		t.Fatalf("第一次 apply: %v", err)
	}
	cfg := cfgPathOf(t, m, "fake-ok")
	if data, _ := os.ReadFile(cfg); string(data) != `{"v":1}` {
		t.Fatalf("第一次内容不对: %q", data)
	}

	// 换内容再应用一次
	Register(&fakeCore{name: "fake-ok", content: `{"v":2}`, badCmd: "true"})
	res, err := m.Apply("fake-ok", nil, "second")
	if err != nil {
		t.Fatalf("第二次 apply: %v", err)
	}
	if !res.Validated {
		t.Fatal("配置了二进制且校验通过，Validated 应为 true")
	}
	if data, _ := os.ReadFile(cfg); string(data) != `{"v":2}` {
		t.Fatalf("第二次内容不对: %q", data)
	}

	// 备份目录里应能找到上一次的内容
	entries, err := os.ReadDir(m.backupDir("fake-ok"))
	if err != nil || len(entries) == 0 {
		t.Fatalf("没有生成备份: %v", err)
	}
	found := false
	for _, e := range entries {
		if !strings.HasSuffix(e.Name(), ".json.bak") {
			t.Fatalf("备份文件名格式不对: %s", e.Name())
		}
		data, _ := os.ReadFile(filepath.Join(m.backupDir("fake-ok"), e.Name()))
		if string(data) == `{"v":1}` {
			found = true
		}
	}
	if !found {
		t.Fatal("备份里没有上一次的配置内容")
	}
}

// TestDryRunWritesNothing 预检不得落盘。
func TestDryRunWritesNothing(t *testing.T) {
	m, _ := newPipeline(t, "fake-dry", `{"dry":1}`, "/bin/echo", true)

	res, content, err := m.DryRun("fake-dry", nil)
	if err != nil {
		t.Fatalf("DryRun: %v", err)
	}
	if content != `{"dry":1}` {
		t.Fatalf("DryRun 内容不对: %q", content)
	}
	if res == nil || !res.Validated {
		t.Fatalf("DryRun 结果不对: %+v", res)
	}
	if _, err := os.Stat(cfgPathOf(t, m, "fake-dry")); !os.IsNotExist(err) {
		t.Fatal("DryRun 不应写出运行时配置文件")
	}
}

func TestRollback(t *testing.T) {
	m, _ := newPipeline(t, "fake-rb", `{"v":1}`, "/bin/echo", true)
	if _, err := m.Apply("fake-rb", nil, "first"); err != nil {
		t.Fatal(err)
	}
	Register(&fakeCore{name: "fake-rb", content: `{"v":2}`, badCmd: "true"})
	if _, err := m.Apply("fake-rb", nil, "second"); err != nil {
		t.Fatal(err)
	}

	cfg := cfgPathOf(t, m, "fake-rb")
	if data, _ := os.ReadFile(cfg); string(data) != `{"v":2}` {
		t.Fatalf("回滚前应为 v2, got %q", data)
	}

	from, err := m.Rollback("fake-rb")
	if err != nil {
		t.Fatalf("Rollback: %v", err)
	}
	if from == "" {
		t.Fatal("应返回备份路径")
	}
	if data, _ := os.ReadFile(cfg); string(data) != `{"v":1}` {
		t.Fatalf("回滚后应为 v1, got %q", data)
	}
}

func TestRollbackWithoutBackups(t *testing.T) {
	m, _ := newPipeline(t, "fake-nobak", `{}`, "", true)
	if _, err := m.Rollback("fake-nobak"); err == nil {
		t.Fatal("没有备份时应报错，而不是静默成功")
	}
}

// TestApplyWritesRenderStamp 每次落盘都要记下「这份配置是哪一版渲染的」，
// 启动流程靠它判断要不要重新渲染（见 api.healStaleRender）。
func TestApplyWritesRenderStamp(t *testing.T) {
	m, _ := newPipeline(t, "fake-stamp", `{"s":1}`, "", true)
	m.Version = "v9.9.9"

	res, err := m.Apply("fake-stamp", nil, "test")
	if err != nil {
		t.Fatal(err)
	}
	st := m.RenderStamp("fake-stamp")
	if st.Version != "v9.9.9" {
		t.Fatalf("渲染戳版本不对: %+v", st)
	}
	if st.Hash != res.Hash {
		t.Fatalf("渲染戳哈希应与 ApplyResult.Hash 一致: stamp=%q res=%q", st.Hash, res.Hash)
	}
	if st.At == "" {
		t.Fatal("渲染戳应带时间，排障时能对上是哪次升级")
	}
}

// TestRollbackStampsCurrentVersion 回滚后戳要标成当前版本，
// 否则下次启动的自愈会把用户刚回滚掉的配置又渲染回来，等于回滚无效。
func TestRollbackStampsCurrentVersion(t *testing.T) {
	m, _ := newPipeline(t, "fake-rbstamp", `{"v":1}`, "", true)
	m.Version = "v9.9.9"
	if _, err := m.Apply("fake-rbstamp", nil, "first"); err != nil {
		t.Fatal(err)
	}
	Register(&fakeCore{name: "fake-rbstamp", content: `{"v":2}`, badCmd: "true"})
	if _, err := m.Apply("fake-rbstamp", nil, "second"); err != nil {
		t.Fatal(err)
	}

	// 模拟「升级之后回滚」：戳先变成旧版本，回滚必须把它拉回当前版本
	m.Version = "v9.9.9"
	if _, err := m.Rollback("fake-rbstamp"); err != nil {
		t.Fatal(err)
	}
	if st := m.RenderStamp("fake-rbstamp"); st.Version != "v9.9.9" {
		t.Fatalf("回滚后戳应标成当前版本: %+v", st)
	}
}

// TestRenderStampMissingIsNotCurrent 没有戳 / 戳读坏了都算「来历不明」，
// 必须与任何真实版本都不等——这是安全的默认方向：宁可多渲染一次。
func TestRenderStampMissingIsNotCurrent(t *testing.T) {
	m, dir := newPipeline(t, "fake-nostamp", `{}`, "", true)
	if st := m.RenderStamp("fake-nostamp"); st.Version != "" {
		t.Fatalf("没有戳时应返回零值: %+v", st)
	}
	p := filepath.Join(dir, "cores", "fake-nostamp", ".rendered.json")
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte("not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	if st := m.RenderStamp("fake-nostamp"); st.Version != "" {
		t.Fatalf("戳损坏时应按零值处理: %+v", st)
	}
}

func TestApplyUnknownCore(t *testing.T) {
	m := &PipelineManager{DataDir: t.TempDir(), Settings: mapSettings{}}
	if _, err := m.Apply("no-such-core", nil, "x"); err == nil {
		t.Fatal("未知内核应报错")
	}
	if _, _, err := m.DryRun("no-such-core", nil); err == nil {
		t.Fatal("未知内核 DryRun 应报错")
	}
}

// TestAllSkipsUnregistered 未注册内核不应以 nil 元素出现在 All() 里
// （否则调用方 range 后取 Name() 会空指针 panic）。
func TestAllSkipsUnregistered(t *testing.T) {
	for _, c := range All() {
		if c == nil {
			t.Fatal("All() 返回了 nil 元素")
		}
		if c.Name() == "" {
			t.Fatal("内核 Name() 为空")
		}
	}
	// 本包测试里没有 import 任何实现包，registry 里只有本测试注册的假内核，
	// 所以固定顺序的三内核都不应出现。
	for _, c := range All() {
		switch c.Name() {
		case model.CoreSingBox, model.CoreXray, model.CoreMihomo:
			t.Fatalf("未 import 实现包却出现了 %s", c.Name())
		}
	}
}

// stubBin 写一个「只有配置里出现 \"bad\":true 才退出」的假内核脚本。
// 用来复现「check 通过、run 启动即退出」——这是 sing-box check 不 bind
// socket 时最典型的失败形态（端口被占、证书运行期加载失败等）。
func stubBin(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	p := filepath.Join(dir, "fake-core")
	script := "#!/bin/sh\n" +
		"cfg=\"\"\nfor a in \"$@\"; do cfg=\"$a\"; done\n" +
		"if grep -q '\"bad\":true' \"$cfg\" 2>/dev/null; then\n" +
		"  echo 'FATAL[0000] simulate startup failure' >&2\n" +
		"  exit 1\n" +
		"fi\n" +
		"exec sleep 30\n"
	if err := os.WriteFile(p, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	return p
}

// TestApplyStartFailureRollsBack 是整个修复的核心回归：
//
// 新配置通过 check、但内核启动即退出时，必须把磁盘配置恢复成上一份并
// 重启旧内核——否则一次「应用」会把该内核下的所有节点一起停掉。
func TestApplyStartFailureRollsBack(t *testing.T) {
	const name = "fake-rollback"
	const good = `{"good":true}`
	const bad = `{"bad":true}`

	Register(&fakeCore{name: name, content: good, badCmd: "true"})
	dir := t.TempDir()
	pm := proc.NewManager()
	defer pm.StopAll()
	m := &PipelineManager{
		DataDir:    dir,
		ProcMgr:    pm,
		Settings:   mapSettings{"bin_" + name: stubBin(t)},
		StartGrace: 1200 * time.Millisecond,
	}

	if _, err := m.Apply(name, nil, "first"); err != nil {
		t.Fatalf("首次 apply 应成功: %v", err)
	}
	if alive, _ := pm.Status(name); !alive {
		t.Fatal("首次 apply 后内核应处于运行状态")
	}

	// 换成「启动即退出」的配置
	Register(&fakeCore{name: name, content: bad, badCmd: "true"})
	_, err := m.Apply(name, nil, "second")
	if err == nil {
		// 这条在负载下偶发（机器一忙，判活窗口内没认出来），失败时必须能自证：
		// 内核日志里有没有那句 FATAL、进程还报不报存活。
		alive, _ := pm.Status(name)
		t.Fatalf("启动即退出时必须返回错误（Status 仍报存活=%v）；最近日志：\n%s",
			alive, m.logTail(name, 10))
	}
	if !strings.Contains(err.Error(), "已自动回滚") {
		t.Fatalf("错误里应说明已回滚，实际: %v", err)
	}
	data, rerr := os.ReadFile(cfgPathOf(t, m, name))
	if rerr != nil {
		t.Fatal(rerr)
	}
	if string(data) != good {
		t.Fatalf("失败后磁盘配置应恢复为上一份 %q，实际 %q", good, data)
	}
	if alive, _ := pm.Status(name); !alive {
		t.Fatal("回滚后旧内核必须重新跑起来，不能停着")
	}
}

// TestApplyPortBusyKeepsRunningConfig 端口预检移到替换之前：
// 预检失败时磁盘配置一个字节都不该动，且旧内核要重新拉起。
func TestApplyPortBusyKeepsRunningConfig(t *testing.T) {
	const name = "fake-portbusy"
	const good = `{"good":true}`

	Register(&fakeCore{name: name, content: good, badCmd: "true"})
	dir := t.TempDir()
	pm := proc.NewManager()
	defer pm.StopAll()
	m := &PipelineManager{
		DataDir:    dir,
		ProcMgr:    pm,
		Settings:   mapSettings{"bin_" + name: stubBin(t)},
		StartGrace: 1200 * time.Millisecond,
	}
	if _, err := m.Apply(name, nil, "first"); err != nil {
		t.Fatalf("首次 apply: %v", err)
	}

	// 占住一个端口，再拿同一个端口渲染。
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	port := ln.Addr().(*net.TCPAddr).Port

	Register(&fakeCore{name: name, content: `{"next":true}`, badCmd: "true"})
	ins := []InboundWithClients{{Inbound: &model.Inbound{
		Core: name, Protocol: "vless", Port: port, Listen: "127.0.0.1", TLS: "none",
	}}}
	if _, err := m.Apply(name, ins, "busy"); err == nil {
		t.Fatal("端口被占时必须报错")
	}
	data, _ := os.ReadFile(cfgPathOf(t, m, name))
	if string(data) != good {
		t.Fatalf("端口预检失败不应替换配置：want %q, got %q", good, data)
	}
	if alive, _ := pm.Status(name); !alive {
		t.Fatal("端口预检失败后旧内核应仍在运行")
	}
}

// 修订备份目录只增不删的话，一天调十次配置就是十份完整配置。
func TestPruneRevisionBackupsKeepsNewest(t *testing.T) {
	dir := t.TempDir()
	names := []string{
		"20260101-000000.yaml.bak",
		"20260102-000000.yaml.bak",
		"20260103-000000.yaml.bak",
		"20260104-000000.yaml.bak",
		"20260105-000000.yaml.bak",
	}
	for _, n := range names {
		if err := os.WriteFile(filepath.Join(dir, n), []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	// 非 .bak 的同目录文件不许误删（比如用户自己丢进来的东西）
	if err := os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("keep me"), 0o600); err != nil {
		t.Fatal(err)
	}

	if removed := pruneRevisionBackups(dir, 2); removed != 3 {
		t.Fatalf("want 3 removed, got %d", removed)
	}

	ents, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	left := map[string]bool{}
	for _, e := range ents {
		left[e.Name()] = true
	}
	for _, want := range []string{"20260104-000000.yaml.bak", "20260105-000000.yaml.bak", "notes.txt"} {
		if !left[want] {
			t.Fatalf("%s 不该被删，实际目录: %v", want, left)
		}
	}
	if len(left) != 3 {
		t.Fatalf("目录应只剩 3 个文件，实际: %v", left)
	}
}

// 目录里本来就不超限时必须零删除，不能把仅有的备份也裁掉。
func TestPruneRevisionBackupsNoopWhenUnderLimit(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "20260101-000000.yaml.bak"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	if removed := pruneRevisionBackups(dir, 50); removed != 0 {
		t.Fatalf("want 0 removed, got %d", removed)
	}
	// 目录不存在也不能报错
	if removed := pruneRevisionBackups(filepath.Join(dir, "missing"), 50); removed != 0 {
		t.Fatalf("missing dir: want 0 removed, got %d", removed)
	}
}

// 设置里的开关要真的走到渲染选项：库里存了 "1"，RenderOptsFor 就得带
// BlockBitTorrent=true；存别的值（历史脏值、手改库）一律当关——
// 这个开关会改变流量，宁可少屏蔽也不要「以为开着其实没生效」。
func TestRenderOptsCarriesBlockBitTorrent(t *testing.T) {
	m := &PipelineManager{DataDir: t.TempDir(), Settings: mapSettings{"block_bittorrent": "1"}}
	if o := m.RenderOptsFor("singbox"); !o.BlockBitTorrent {
		t.Error("设置 block_bittorrent=1 时渲染选项应为真")
	}
	m.Settings = mapSettings{"block_bittorrent": "true"}
	if o := m.RenderOptsFor("singbox"); o.BlockBitTorrent {
		t.Error("非 1/0 的值应视作关闭")
	}
	m.Settings = mapSettings{}
	if o := m.RenderOptsFor("singbox"); o.BlockBitTorrent {
		t.Error("未设置时应为关闭（默认什么都不做）")
	}
}

// 「未验」有两种原因，界面要能分开说：没配路径（unset）与配了但文件不在（missing）。
// 后者原来落在红线「内核拒绝这份配置」上——内核根本没跑起来，那句话是假话，
// 用户会去改配置，而该改的是路径。
func TestDryRunUnverifiedReasons(t *testing.T) {
	m1, _ := newPipeline(t, "fake-unset", `{"a":1}`, "", true)
	res1, _, err := m1.DryRun("fake-unset", nil)
	if err != nil {
		t.Fatalf("DryRun（没配二进制）: %v", err)
	}
	if res1.Validated || res1.Skip != "unset" {
		t.Fatalf("没配二进制应是 unset 未验，got validated=%v skip=%q", res1.Validated, res1.Skip)
	}

	m2, _ := newPipeline(t, "fake-missing", `{"a":1}`, "/nonexistent/tp-bin", true)
	res2, _, err := m2.DryRun("fake-missing", nil)
	if err != nil {
		t.Fatalf("路径写错不该算「校验失败」（那是未验）: %v", err)
	}
	if res2.Validated || res2.Skip != "missing" {
		t.Fatalf("路径写错应是 missing 未验，got validated=%v skip=%q", res2.Validated, res2.Skip)
	}

	// 存在但不可执行同样是「跑不起来」，不是「配置被拒绝」。
	plain := filepath.Join(t.TempDir(), "not-exec")
	if err := os.WriteFile(plain, []byte("#!/bin/sh\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	m3, _ := newPipeline(t, "fake-noexec", `{"a":1}`, plain, true)
	res3, _, err := m3.DryRun("fake-noexec", nil)
	if err != nil {
		t.Fatalf("不可执行的二进制不该算校验失败: %v", err)
	}
	if res3.Validated || res3.Skip != "missing" {
		t.Fatalf("不可执行应是 missing 未验，got validated=%v skip=%q", res3.Validated, res3.Skip)
	}
}

// 预检可以只说「未验」，应用不行：配置换上去内核一定起不来，那时节点已经全断。
// 所以二进制不在时必须停在替换之前，并把要修的路径写进错误。
func TestApplyMissingBinaryStopsBeforeReplace(t *testing.T) {
	const oldCfg = `{"old":true}`
	m, _ := newPipeline(t, "fake-apply-missing", `{"new":true}`, "/nonexistent/tp-bin", true)
	cfg := cfgPathOf(t, m, "fake-apply-missing")
	if err := os.MkdirAll(filepath.Dir(cfg), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(cfg, []byte(oldCfg), 0o600); err != nil {
		t.Fatal(err)
	}

	_, err := m.Apply("fake-apply-missing", nil, "test")
	if err == nil {
		t.Fatal("二进制不在时应用必须失败，不能当「没配」静默放行")
	}
	if !strings.Contains(err.Error(), "/nonexistent/tp-bin") {
		t.Fatalf("错误里要给要修的那个路径: %v", err)
	}
	if data, _ := os.ReadFile(cfg); string(data) != oldCfg {
		t.Fatalf("运行中配置被改动了！want %q, got %q", oldCfg, data)
	}
	if _, err := os.Stat(cfg + ".tmp"); !os.IsNotExist(err) {
		t.Fatal("失败后不应残留 .tmp 文件")
	}
}
