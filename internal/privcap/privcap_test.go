package privcap

import (
	"errors"
	"strings"
	"testing"
)

// allCaps 全 1 的位图（root + 全套 ambient 的现实形状）
const allCaps uint64 = ^uint64(0)

const sbTunDoc = `{"inbounds":[
  {"type":"tun","tag":"tun-in","auto_route":true,"strict_route":true},
  {"type":"mixed","tag":"mixed-in","listen":"0.0.0.0","listen_port":7890}
]}`

const sbMomoDoc = `{"inbounds":[
  {"type":"tun","tag":"tun-in","auto_route":false},
  {"type":"redirect","tag":"redirect-in","listen":"::","listen_port":7890},
  {"type":"tproxy","tag":"tproxy-in","listen":"::","listen_port":7891},
  {"type":"mixed","tag":"mixed-in","listen":"::","listen_port":7892}
]}`

const sbPortDoc = `{"inbounds":[
  {"type":"vless","tag":"vless-in","listen_port":443},
  {"type":"mixed","tag":"mixed-in","listen_port":8443}
]}`

const mihomoTunYAML = `mode: rule
mixed-port: 7890
tun:
  enable: true
  auto-route: true
  stack: mixed
`

func needsOf(t *testing.T, ext string, doc string) []Need {
	t.Helper()
	needs, err := NeedsForDoc(ext, []byte(doc))
	if err != nil {
		t.Fatalf("NeedsForDoc(%s) 报错: %v", ext, err)
	}
	return needs
}

// 一份主路由产物（TUN 入站）必须算出 CAP_NET_ADMIN，并且点名是哪条入站。
func TestTunDocWantsNetAdmin(t *testing.T) {
	needs := needsOf(t, "json", sbTunDoc)
	if len(needs) != 1 {
		t.Fatalf("主路由产物只该有一条需求（TUN），实得 %d 条: %+v", len(needs), needs)
	}
	if needs[0].Cap != CapNetAdmin {
		t.Fatalf("TUN 入站要的是 %s，实得 %q", CapNetAdmin, needs[0].Cap)
	}
	if !strings.Contains(needs[0].For, "tun-in") {
		t.Fatalf("需求没点名是哪条入站：%q", needs[0].For)
	}
	if needs[0].What == "" {
		t.Fatal("需求没有「为什么要它」这一句，用户看不懂该不该给")
	}
}

// momo 产物里 redirect / tproxy / tun 三条各自点名，不能合并成一句。
func TestEachPrivilegedInboundNamed(t *testing.T) {
	needs := needsOf(t, "json", sbMomoDoc)
	got := map[string]string{}
	for _, n := range needs {
		if n.Cap != CapNetAdmin {
			t.Fatalf("momo 的三个入站都只要 %s，实得 %q（For=%s）", CapNetAdmin, n.Cap, n.For)
		}
		got[n.For] = n.What
	}
	for _, tag := range []string{"tun-in", "redirect-in", "tproxy-in"} {
		found := false
		for forWhat := range got {
			if strings.Contains(forWhat, tag) {
				found = true
			}
		}
		if !found {
			t.Fatalf("产物里有 %s，需求里却没这一条：%+v", tag, got)
		}
	}
	if len(got) != 3 {
		t.Fatalf("三条特权入站该是三条需求，实得 %d 条: %+v", len(got), got)
	}
}

// 缺了就得直说「缺 CAP_X，这个入站起不来」，还要给出改法。
func TestMissingCapSaysInboundCannotStart(t *testing.T) {
	old := ReadCapEff
	defer func() { ReadCapEff = old }()
	// CapEff=0：一个能力都没有（非 root、无 ambient capabilities 的现实形状）
	ReadCapEff = func() (uint64, error) { return 0, nil }

	rep := Check(needsOf(t, "json", sbTunDoc))
	if !rep.Judged {
		t.Fatal("读到了位图却判成「判不了」")
	}
	if len(rep.Missing) != 1 || rep.Missing[0] != CapNetAdmin {
		t.Fatalf("该判缺 %s，实得 %v", CapNetAdmin, rep.Missing)
	}
	for _, want := range []string{"缺 " + CapNetAdmin, "起不来", "AmbientCapabilities"} {
		if !strings.Contains(rep.Why, want) {
			t.Fatalf("句子里缺 %q：%s", want, rep.Why)
		}
	}
}

// 能力齐了就闭嘴：不能为了「有话说」硬编一句警告。
func TestAllCapsPresentSilent(t *testing.T) {
	old := ReadCapEff
	defer func() { ReadCapEff = old }()
	ReadCapEff = func() (uint64, error) { return allCaps, nil }

	rep := Check(needsOf(t, "json", sbMomoDoc))
	if !rep.Judged {
		t.Fatal("判成「判不了」")
	}
	if len(rep.Missing) != 0 {
		t.Fatalf("能力齐全却判缺 %v", rep.Missing)
	}
	if strings.Contains(rep.Why, "缺 ") {
		t.Fatalf("能力齐全还报缺：%s", rep.Why)
	}
}

// 读不到位图（非 Linux / 容器里没有 /proc）必须说「判不了」，
// 不许把「不知道」说成「没问题」——这正是 KL-07 原来那条 WARN 的病。
func TestUnreadableCapsCannotJudge(t *testing.T) {
	old := ReadCapEff
	defer func() { ReadCapEff = old }()
	ReadCapEff = func() (uint64, error) { return 0, errors.New("本机不是 Linux，没有 capability 这一层") }

	rep := Check(needsOf(t, "json", sbTunDoc))
	if rep.Judged {
		t.Fatal("读不到位图却判成「判过了」")
	}
	if !strings.Contains(rep.Why, "判不了") {
		t.Fatalf("没写清「判不了」：%s", rep.Why)
	}
	for _, bad := range []string{"具备", "齐全", "无需"} {
		if strings.Contains(rep.Why, bad) {
			t.Fatalf("「判不了」里出现了「%s」，会让人以为没问题：%s", bad, rep.Why)
		}
	}
	if len(rep.Missing) != 0 {
		t.Fatalf("判不了时不该给出「缺」的结论：%v", rep.Missing)
	}
}

// 绑 1024 以下的端口要 CAP_NET_BIND_SERVICE；8443 不要。
func TestPrivilegedPortWantsBindService(t *testing.T) {
	needs := needsOf(t, "json", sbPortDoc)
	if len(needs) != 1 {
		t.Fatalf("只有 443 那条该要能力，实得 %d 条: %+v", len(needs), needs)
	}
	if needs[0].Cap != CapNetBindService {
		t.Fatalf("绑 443 要的是 %s，实得 %q", CapNetBindService, needs[0].Cap)
	}
	if !strings.Contains(needs[0].For, "vless-in") {
		t.Fatalf("没点名是哪条入站在占 443：%q", needs[0].For)
	}
}

// mihomo 的产物是 YAML，tun 段开着也要算出来——不同内核不同语法，
// 不能只认 JSON，否则 mihomo 主路由产物永远体检成「不需要能力」。
func TestMihomoTunSectionWantsNetAdmin(t *testing.T) {
	needs := needsOf(t, "yaml", mihomoTunYAML)
	if len(needs) != 1 || needs[0].Cap != CapNetAdmin {
		t.Fatalf("mihomo YAML 里的 tun 该算出一条 %s，实得 %+v", CapNetAdmin, needs)
	}
	if !strings.Contains(needs[0].For, "tun") {
		t.Fatalf("没点名 tun：%q", needs[0].For)
	}
}

// 全是用户态入站的产物不该凭空要能力（否则每个面板都挂着一条假警告）。
func TestUserlandDocNeedsNothing(t *testing.T) {
	doc := `{"inbounds":[{"type":"vless","tag":"vless-in","listen_port":8443},{"type":"socks","tag":"socks-in","listen_port":1080}]}`
	if needs := needsOf(t, "json", doc); len(needs) != 0 {
		t.Fatalf("用户态入站却算出需求: %+v", needs)
	}
	rep := Check(nil)
	if !rep.Judged || rep.Why != "" {
		t.Fatalf("没有需求时该闭嘴，实得 Judged=%v Why=%q", rep.Judged, rep.Why)
	}
}
