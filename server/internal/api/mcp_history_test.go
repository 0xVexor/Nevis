package api

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/nevis-app/nevis/server/internal/mcp"
)

type mcpClient struct {
	t    *testing.T
	m    *m4
	tok  string
	wsID string
}

func newMCPClient(t *testing.T) *mcpClient {
	m := newM4(t)
	owner := m.signup(t, "historyowner", "laptop").body["token"].(string)
	wsID := m.do(t, "POST", "/v1/ws", map[string]any{"name": "Notes"}, bearer(owner)).body["id"].(string)
	tok := m.do(t, "POST", "/v1/mcp/tokens", map[string]any{"name": "Agent"}, bearer(owner)).body["token"].(string)
	return &mcpClient{t: t, m: m, tok: tok, wsID: wsID}
}

func (c *mcpClient) call(name string, args map[string]any) (string, bool) {
	c.t.Helper()
	args["workspaceId"] = c.wsID
	body, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": map[string]any{"name": name, "arguments": args}})
	req := httptest.NewRequest("POST", "/mcp", strings.NewReader(string(body)))
	req.Header.Set("Authorization", "Bearer "+c.tok)
	w := httptest.NewRecorder()
	c.m.srv.Config.Handler.ServeHTTP(w, req)
	var resp struct {
		Result struct {
			IsError bool `json:"isError"`
			Content []struct {
				Text string `json:"text"`
			} `json:"content"`
		} `json:"result"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil || len(resp.Result.Content) == 0 {
		c.t.Fatalf("%s: %d %s", name, w.Code, w.Body.String())
	}
	return resp.Result.Content[0].Text, resp.Result.IsError
}

func (c *mcpClient) ok(name string, args map[string]any, out any) string {
	c.t.Helper()
	text, isErr := c.call(name, args)
	if isErr {
		c.t.Fatalf("%s: %s", name, text)
	}
	if out != nil {
		if err := json.Unmarshal([]byte(text), out); err != nil {
			c.t.Fatalf("%s: %v in %s", name, err, text)
		}
	}
	return text
}

func (c *mcpClient) fails(name string, args map[string]any, want string) {
	c.t.Helper()
	if text, isErr := c.call(name, args); !isErr || !strings.Contains(text, want) {
		c.t.Fatalf("%s: want an error with %q, got %v %s", name, want, isErr, text)
	}
}

func (c *mcpClient) page(title, content string) string {
	c.t.Helper()
	var out struct {
		PageID string `json:"id"`
	}
	c.ok("create_page", map[string]any{"title": title, "content": content}, &out)
	if out.PageID == "" {
		c.t.Fatal("create_page gave no pageId")
	}
	return out.PageID
}

func (c *mcpClient) markdown(pageID string) string {
	c.t.Helper()
	var out struct {
		Markdown string `json:"markdown"`
	}
	c.ok("read_page", map[string]any{"pageId": pageID}, &out)
	return out.Markdown
}

// lock locks a page the way the app does: a workspace setting. No MCP tool can do it.
func (c *mcpClient) lock(pageID string) {
	c.t.Helper()
	ctx := context.Background()
	p, err := c.m.st.ResolveMCPToken(ctx, sha256Bytes(c.tok))
	if err != nil || p == nil {
		c.t.Fatalf("token: %v", err)
	}
	engine, err := mcp.NewEngine()
	if err != nil {
		c.t.Fatal(err)
	}
	s := &Server{st: c.m.st, mcp: engine, Config: Config{Now: time.Now}}
	hlc, err := s.nextHLC(ctx, p.AccountID)
	if err != nil {
		c.t.Fatal(err)
	}
	rec, err := s.mcp.EncodeRec("", hlc, map[string]any{"lock:" + pageID: true})
	if err != nil {
		c.t.Fatal(err)
	}
	if err := s.pushMCPOp(ctx, p.AccountID, c.wsID, c.wsID, rec); err != nil {
		c.t.Fatal(err)
	}
}

type pageVersion struct {
	VersionID string `json:"versionId"`
	Manual    bool   `json:"manual"`
	Label     string `json:"label"`
	Words     int    `json:"words"`
}

func (c *mcpClient) versions(pageID string) []pageVersion {
	c.t.Helper()
	var out struct {
		Versions []pageVersion `json:"versions"`
	}
	c.ok("list_page_versions", map[string]any{"pageId": pageID}, &out)
	return out.Versions
}

type pageBlock struct {
	BlockID string           `json:"blockId"`
	Type    string           `json:"type"`
	Text    string           `json:"text"`
	Shapes  []map[string]any `json:"shapes"`
}

func (c *mcpClient) blocks(pageID string) []pageBlock {
	c.t.Helper()
	var out struct {
		Blocks []pageBlock `json:"blocks"`
	}
	c.ok("get_page_blocks", map[string]any{"pageId": pageID}, &out)
	return out.Blocks
}

func TestMCPRestorePoints(t *testing.T) {
	c := newMCPClient(t)
	pg := c.page("Plan", "one two three")
	c.ok("replace_page_content", map[string]any{"pageId": pg, "content": "rewritten"}, nil)
	vs := c.versions(pg)
	if len(vs) != 1 || vs[0].Words != 3 || vs[0].Label != labelBeforeAIEdit || !vs[0].Manual {
		t.Fatalf("versions after replace = %+v", vs)
	}
	if got := c.ok("read_page_version", map[string]any{"pageId": pg, "versionId": vs[0].VersionID}, nil); !strings.Contains(got, "one two three") {
		t.Fatalf("version = %s", got)
	}

	// Small edits after each other share the restore point.
	for range 3 {
		c.ok("append_to_page", map[string]any{"pageId": pg, "content": "more"}, nil)
	}
	if n := len(c.versions(pg)); n != 1 {
		t.Fatalf("%d versions after three appends, want 1", n)
	}

	c.ok("restore_page_version", map[string]any{"pageId": pg, "versionId": vs[0].VersionID}, nil)
	if got := c.markdown(pg); got != "one two three" {
		t.Fatalf("restored page = %q", got)
	}
	// The restore can be undone too.
	vs = c.versions(pg)
	i := slices.IndexFunc(vs, func(v pageVersion) bool { return v.Label == labelBeforeRestore })
	if i < 0 {
		t.Fatalf("no version from before the restore: %+v", vs)
	}
	c.ok("restore_page_version", map[string]any{"pageId": pg, "versionId": vs[i].VersionID}, nil)
	if got := c.markdown(pg); got != "rewritten\n\nmore\n\nmore\n\nmore" {
		t.Fatalf("undone restore = %q", got)
	}
	c.fails("restore_page_version", map[string]any{"pageId": pg, "versionId": pg}, "version not found")
}

func TestMCPDeleteAndMoveBlock(t *testing.T) {
	c := newMCPClient(t)
	src, dst := c.page("From", ""), c.page("To", "last")
	ids := map[string]string{}
	for _, text := range []string{"a", "b", "c"} {
		var out struct {
			BlockID string `json:"blockId"`
		}
		c.ok("create_block", map[string]any{"pageId": src, "block": map[string]any{"type": "paragraph", "text": text}}, &out)
		ids[text] = out.BlockID
	}
	c.ok("move_block", map[string]any{"pageId": src, "blockId": ids["c"], "toIndex": 0}, nil)
	if got := c.markdown(src); got != "c\n\na\n\nb" {
		t.Fatalf("after move up = %q", got)
	}
	c.ok("move_block", map[string]any{"pageId": src, "blockId": ids["c"], "afterBlockId": ids["a"]}, nil)
	if got := c.markdown(src); got != "a\n\nc\n\nb" {
		t.Fatalf("after move behind a = %q", got)
	}
	c.ok("move_block", map[string]any{"pageId": src, "blockId": ids["a"], "toPageId": dst}, nil)
	if a, b := c.markdown(src), c.markdown(dst); a != "c\n\nb" || b != "last\n\na" {
		t.Fatalf("after move to a page = %q, %q", a, b)
	}
	c.fails("move_block", map[string]any{"pageId": src, "blockId": ids["b"], "afterBlockId": ids["b"]}, "after itself")
	c.fails("move_block", map[string]any{"pageId": src, "blockId": ids["b"]}, "give toIndex")

	if got := c.ok("delete_block", map[string]any{"pageId": src, "blockId": ids["b"]}, nil); !strings.Contains(got, `"deletedText":"b"`) {
		t.Fatalf("delete_block = %s", got)
	}
	if got := c.markdown(src); got != "c" {
		t.Fatalf("after delete = %q", got)
	}
	c.fails("delete_block", map[string]any{"pageId": src, "blockId": ids["b"]}, "block not found")
	if vs := c.versions(src); len(vs) == 0 || vs[0].Words != 2 {
		t.Fatalf("no restore point before the delete: %+v", vs)
	}
}

func TestMCPDrawingSurvivesReplace(t *testing.T) {
	c := newMCPClient(t)
	pg := c.page("Design", "intro")
	c.ok("create_block", map[string]any{"pageId": pg, "block": map[string]any{"type": "drawing", "shapes": []any{
		map[string]any{"id": "u", "type": "rectangle", "x": 0, "y": 0, "label": "User"},
		map[string]any{"id": "a", "type": "ellipse", "x": 300, "y": 0, "label": "API"},
		map[string]any{"type": "arrow", "from": "u", "to": "a"},
	}}}, nil)
	line := strings.Split(c.markdown(pg), "\n\n")[1]
	if !strings.HasPrefix(line, `[Drawing: 3 shapes — "User", "API"](nevis-drawing://`) {
		t.Fatalf("drawing line = %q", line)
	}
	c.fails("replace_page_content", map[string]any{"pageId": pg, "content": "new"}, line)
	if !strings.HasPrefix(c.markdown(pg), "intro") {
		t.Fatal("a refused replace changed the page")
	}
	c.ok("replace_page_content", map[string]any{"pageId": pg, "content": line + "\n\nnew"}, nil)
	if bs := c.blocks(pg); len(bs) != 2 || bs[0].Type != "drawing" || len(bs[0].Shapes) != 3 {
		t.Fatalf("blocks after replace = %+v", bs)
	}
	if got := c.ok("search_pages", map[string]any{"query": "api"}, nil); !strings.Contains(got, pg) {
		t.Fatal("the text in a drawing is not found")
	}
	c.ok("replace_page_content", map[string]any{"pageId": pg, "content": "new", "removeMedia": true}, nil)
	if got := c.markdown(pg); got != "new" {
		t.Fatalf("after removeMedia = %q", got)
	}
}

func TestMCPLockedPagesStayClosed(t *testing.T) {
	c := newMCPClient(t)
	pg := c.page("Secret plan", "hidden words\n\n- [ ] hidden task")
	c.ok("replace_page_content", map[string]any{"pageId": pg, "content": "hidden words\n\n- [ ] hidden task"}, nil)
	c.lock(pg)
	for _, name := range []string{"append_to_page", "replace_page_content"} {
		c.fails(name, map[string]any{"pageId": pg, "content": "x"}, "locked")
	}
	c.fails("add_task", map[string]any{"pageId": pg, "text": "x"}, "locked")
	c.fails("toggle_task", map[string]any{"pageId": pg, "index": 0, "checked": true}, "locked")
	for name, args := range map[string]map[string]any{
		"search_pages": {"query": "plan"}, "list_tasks": {}, "list_page_versions": {"pageId": pg},
		"read_page_version": {"pageId": pg, "versionId": "x"},
	} {
		if got := c.ok(name, args, nil); strings.Contains(got, "hidden") {
			t.Fatalf("%s shows text of a locked page: %s", name, got)
		}
	}
}

func TestMCPTaskFilters(t *testing.T) {
	c := newMCPClient(t)
	pg := c.page("Tasks", "")
	for text, due := range map[string]string{"late": "2026-12-01", "now": "2026-12-03T09:00", "soon": "2026-12-09", "far": "2026-12-10", "free": ""} {
		c.ok("add_task", map[string]any{"pageId": pg, "text": text, "due": due}, nil)
	}
	get := func(args map[string]any) string {
		args["today"] = "2026-12-03"
		var tasks []struct {
			Text string `json:"text"`
		}
		c.ok("list_tasks", args, &tasks)
		names := []string{}
		for _, x := range tasks {
			names = append(names, x.Text)
		}
		slices.Sort(names)
		return strings.Join(names, ",")
	}
	for due, want := range map[string]string{"overdue": "late", "today": "now", "week": "now,soon", "none": "free", "": "far,free,late,now,soon"} {
		if got := get(map[string]any{"due": due}); got != want {
			t.Fatalf("due %q = %s, want %s", due, got, want)
		}
	}
	if got := get(map[string]any{"status": "done"}); got != "" {
		t.Fatalf("done = %s", got)
	}
	c.fails("list_tasks", map[string]any{"due": "someday"}, "due must be")
	c.fails("list_tasks", map[string]any{"today": "tomorrow"}, "today must be")
}

func TestMCPTrashTagsAndPageMeta(t *testing.T) {
	c := newMCPClient(t)
	pg := c.page("Old", "x")
	c.ok("trash_page", map[string]any{"pageId": pg}, nil)
	var trash []struct{ ID, Title, TrashedAt string }
	c.ok("list_trash", map[string]any{}, &trash)
	if len(trash) != 1 || trash[0].ID != pg || trash[0].TrashedAt == "" {
		t.Fatalf("trash = %+v", trash)
	}
	if _, err := time.Parse(time.RFC3339, trash[0].TrashedAt); err != nil {
		t.Fatal(err)
	}
	c.fails("update_page_meta", map[string]any{"pageId": pg, "favorite": true}, "page not found")
	c.fails("fetch", map[string]any{"id": c.wsID + ":" + pg}, "page not found")
	c.ok("trash_page", map[string]any{"pageId": pg, "trashed": false}, nil)
	if got := c.ok("list_trash", map[string]any{}, nil); got != "[]" {
		t.Fatalf("trash after restore = %s", got)
	}

	c.ok("update_page_meta", map[string]any{"pageId": pg, "status": "doing", "favorite": true, "cover": "aurora"}, nil)
	c.fails("update_page_meta", map[string]any{"pageId": pg, "status": "later"}, "status must be")
	c.fails("update_page_meta", map[string]any{"pageId": pg, "cover": "https://example.com/x.png"}, "cover must be")

	var a, b struct {
		TagID string `json:"tagId"`
	}
	c.ok("create_tag", map[string]any{"name": "work"}, &a)
	c.ok("create_tag", map[string]any{"name": "home"}, &b)
	c.ok("update_tag", map[string]any{"tagId": a.TagID, "name": "#office"}, nil)
	if got := c.ok("list_tags", map[string]any{}, nil); !strings.Contains(got, `"office"`) || strings.Contains(got, `"work"`) {
		t.Fatalf("tags = %s", got)
	}
	c.fails("update_tag", map[string]any{"tagId": b.TagID, "name": "Office"}, "already has the name")
	c.fails("update_tag", map[string]any{"tagId": pg, "name": "x"}, "tag not found")
}

func TestMCPCoversMatchTheApp(t *testing.T) {
	src, err := os.ReadFile("../../../apps/web/src/shell/coverCatalog.ts")
	if err != nil {
		t.Fatal(err)
	}
	text := string(src)
	start := strings.Index(text, "const LEGACY_ENTRIES")
	end := strings.Index(text, "const LEGACY_ALIASES")
	if start < 0 || end <= start {
		t.Fatal("LEGACY_ENTRIES block not found in coverCatalog.ts")
	}
	var ids []string
	for _, m := range regexp.MustCompile(`\bid: '([a-z0-9-]+)'`).FindAllStringSubmatch(text[start:end], -1) {
		ids = append(ids, m[1])
	}
	if !slices.Equal(ids, mcpCovers) {
		t.Fatalf("mcpCovers is not the list of coverCatalog.ts:\n%v\n%v", ids, mcpCovers)
	}
}
