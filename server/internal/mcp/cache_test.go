package mcp

import (
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

const (
	cacheWS  = "01930000-0000-7000-8000-000000000001"
	cacheDev = "01930000-0000-7000-8000-000000000003"
)

func cachePage(i int) string { return fmt.Sprintf("01930000-0000-7000-8000-%012d", 100+i) }
func cacheHLC(i int) string  { return fmt.Sprintf("019300000000-%04x-%s", i, cacheDev) }

func newTestEngine(t testing.TB) *Engine {
	t.Helper()
	e, err := NewEngine()
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	return e
}

type opLog struct {
	t   testing.TB
	e   *Engine
	n   int
	ops []OpInput
}

func (l *opLog) add(doc, payload string) {
	l.n++
	l.ops = append(l.ops, OpInput{Doc: doc, P: payload, T: cacheHLC(l.n)})
}

func (l *opLog) rec(doc, kind string, fields map[string]any) {
	l.t.Helper()
	p, err := l.e.EncodeRec(kind, cacheHLC(l.n+1), fields)
	if err != nil {
		l.t.Fatalf("EncodeRec: %v", err)
	}
	l.add(doc, p)
}

func (l *opLog) page(i int, title string) string {
	l.t.Helper()
	l.rec(cachePage(i), "page", map[string]any{"title": title, "parent": "", "sortKey": "a0", "trashed": false, "kind": "doc", "createdAt": 1700000000000})
	return cachePage(i)
}

func (l *opLog) payloads(doc string) []string {
	out := []string{}
	for _, o := range l.ops {
		if o.Doc == doc && !o.Pg {
			out = append(out, o.P)
		}
	}
	return out
}

func (l *opLog) write(doc, markdown string) {
	l.t.Helper()
	p, err := l.e.EncodeAppendYjsWithLinks(l.payloads(doc), markdown, l.ops, cacheWS)
	if err != nil {
		l.t.Fatalf("append: %v", err)
	}
	l.add(doc, p)
}

// readAll is the output of every tool that reads the workspace.
func readAll(t testing.TB, e *Engine, ops []OpInput, pages ...string) string {
	t.Helper()
	var b strings.Builder
	put := func(name string, v any, err error) {
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		j, _ := json.Marshal(v)
		fmt.Fprintf(&b, "%s %s\n", name, j)
	}
	const now = 1800000000000
	v1, err := e.ListPages(ops, cacheWS)
	put("pages", v1, err)
	v2, err := e.SearchPages(ops, cacheWS, "")
	put("search", v2, err)
	v3, err := e.ListTasks(ops, cacheWS, TaskFilter{})
	put("tasks", v3, err)
	v4, err := e.ListFlashcards(ops, cacheWS, now, false)
	put("cards", v4, err)
	v5, err := e.ListAttachments(ops, cacheWS, "")
	put("files", v5, err)
	v6, err := e.WorkspaceOverview(ops, cacheWS, now)
	put("overview", v6, err)
	for _, id := range pages {
		r, err := e.ReadPage(ops, cacheWS, id)
		put("read", r, err)
		bl, err := e.GetPageBlocks(ops, cacheWS, id)
		put("blocks", bl, err)
		ln, err := e.GetPageLinks(ops, cacheWS, id)
		put("links", ln, err)
		bk, err := e.GetPageBacklinks(ops, cacheWS, id)
		put("backlinks", bk, err)
	}
	return b.String()
}

// A server keeps one engine for its whole life. After every change, that engine must answer exactly like a new one with empty caches.
func TestCachedReadsMatchAFreshEngine(t *testing.T) {
	l := &opLog{t: t, e: newTestEngine(t)}
	a, b := cachePage(0), cachePage(1)
	check := func(step string) string {
		t.Helper()
		warm := readAll(t, l.e, l.ops, a, b)
		if again := readAll(t, l.e, l.ops, a, b); again != warm {
			t.Fatalf("%s: a second read differs\nfirst:\n%s\nsecond:\n%s", step, warm, again)
		}
		if fresh := readAll(t, newTestEngine(t), l.ops, a, b); fresh != warm {
			t.Fatalf("%s: the cached engine differs\ncached:\n%s\nfresh:\n%s", step, warm, fresh)
		}
		return warm
	}

	l.page(0, "Alpha")
	l.page(1, "Beta")
	l.write(a, "First text\n\n- [ ] a task\n\n:::toggle What is it?\nAn answer\n:::\n\nSee [[Beta]]")
	check("first content")

	l.write(a, "Second text سلام")
	if out := check("append"); !strings.Contains(out, "Second text سلام") {
		t.Fatalf("the new text is missing:\n%s", out)
	}

	toggle, err := l.e.EncodeToggleTask(l.payloads(a), "", 0, true)
	if err != nil {
		t.Fatal(err)
	}
	l.add(a, toggle)
	check("toggle task")

	// Page a does not change here, but its links show the title and state of page b.
	l.rec(b, "", map[string]any{"title": "Beta renamed"})
	if out := check("rename target"); !strings.Contains(out, `"targetTitle":"Beta renamed"`) {
		t.Fatalf("the link shows an old title:\n%s", out)
	}
	l.rec(b, "", map[string]any{"trashed": true})
	if out := check("trash target"); !strings.Contains(out, `"targetExists":false`) {
		t.Fatalf("the link shows a trashed page as live:\n%s", out)
	}

	review, err := l.e.EncodeReviewEvt("01930000-0000-7000-8000-000000000009", cacheHLC(l.n+1), "no-such-card", 2, 1750000000000, 10)
	if err != nil {
		t.Fatal(err)
	}
	l.add("no-such-card", review)
	check("review")

	l.ops = append(l.ops, OpInput{Doc: a, Pg: true})
	if out := check("purge"); strings.Contains(out, "First text") {
		t.Fatalf("a purged page is still readable:\n%s", out)
	}
}

// A snapshot replaces the ops of a page. Its fields and body must read the same as the ops before it.
func TestSnapshotFrameReadsLikeItsOps(t *testing.T) {
	l := &opLog{t: t, e: newTestEngine(t)}
	id := l.page(0, "Alpha")
	l.write(id, "Snapshot body")
	before, err := l.e.ReadPage(l.ops, cacheWS, id)
	if err != nil || before == nil {
		t.Fatalf("ReadPage = %v, %v", before, err)
	}

	yupd, err := base64.RawURLEncoding.DecodeString(l.ops[1].P)
	if err != nil {
		t.Fatal(err)
	}
	h := cacheHLC(1)
	head, _ := json.Marshal(map[string]any{
		"fields": map[string]any{"$kind": []string{`"page"`, h}, "title": []string{`"Alpha"`, h}},
		"events": []any{},
	})
	frame := append([]byte{4}, binary.BigEndian.AppendUint32(nil, uint32(len(head)))...)
	frame = append(append(frame, head...), yupd[1:]...)
	snap := []OpInput{{Doc: id, P: base64.RawURLEncoding.EncodeToString(frame), T: h}}

	after, err := l.e.ReadPage(snap, cacheWS, id)
	if err != nil || after == nil || after.Title != before.Title || after.Markdown != before.Markdown {
		t.Fatalf("snapshot reads as %+v (err %v), want %+v", after, err, before)
	}
}

// One damaged op must not hide the other ops of the page.
func TestDamagedOpsAreSkipped(t *testing.T) {
	l := &opLog{t: t, e: newTestEngine(t)}
	id := l.page(0, "Alpha")
	l.write(id, "Good text")
	for _, bad := range []string{"", "!", "Ag*", "Ag\n", "AgB", "_w"} {
		l.add(id, bad)
	}
	got, err := l.e.ReadPage(l.ops, cacheWS, id)
	if err != nil || got == nil || !strings.Contains(got.Markdown, "Good text") {
		t.Fatalf("ReadPage = %+v, %v", got, err)
	}
}

func benchLog(b *testing.B, pages int) (*opLog, string) {
	l := &opLog{t: b, e: newTestEngine(b)}
	body := strings.Repeat(strings.Repeat("Some note text with **bold** and `code`. ", 8)+"\n\n", 12)
	first := l.page(0, "Page 0")
	l.write(first, body)
	payload := l.ops[1].P
	for i := 1; i < pages; i++ {
		l.add(l.page(i, fmt.Sprintf("Page %d", i)), payload)
	}
	return l, first
}

func BenchmarkAppend800Pages(b *testing.B) {
	l, id := benchLog(b, 800)
	for b.Loop() {
		if _, err := l.e.ReadPage(l.ops, cacheWS, id); err != nil {
			b.Fatal(err)
		}
		if _, err := l.e.EncodeAppendYjsWithLinks(l.payloads(id), "one more line", l.ops, cacheWS); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkSearch800Pages(b *testing.B) {
	l, _ := benchLog(b, 800)
	for b.Loop() {
		if _, err := l.e.SearchPages(l.ops, cacheWS, "nothing"); err != nil {
			b.Fatal(err)
		}
	}
}
