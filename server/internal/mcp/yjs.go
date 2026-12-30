package mcp

import (
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
	"sync"

	"github.com/dop251/goja"
)

//go:embed yjs_bundle.js
var yjsBundle string

type OpInput struct {
	Doc string `json:"doc"`
	P   string `json:"p"`
	T   string `json:"t"`
	Pg  bool   `json:"pg,omitempty"`
}

type PageSummary struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Parent    string `json:"parent"`
	Kind      string `json:"kind"`
	Icon      string `json:"icon"`
	Locked    bool   `json:"locked,omitempty"`
	CreatedAt int64  `json:"createdAt"`
}

type TaskSummary struct {
	PageID    string `json:"pageId"`
	PageTitle string `json:"pageTitle"`
	IsInbox   bool   `json:"isInbox"`
	Index     int    `json:"index"`
	BlockID   string `json:"blockId"`
	Text      string `json:"text"`
	Checked   bool   `json:"checked"`
	Due       string `json:"due,omitempty"`
}

type WorkspaceSettingsInfo struct {
	Calendar  string `json:"calendar"`
	WeekStart string `json:"weekStart"`
	InboxID   string `json:"inboxId,omitempty"`
}

// FlashcardTag is one of a card's own tags.
type FlashcardTag struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type FlashcardSummary struct {
	CardID       string         `json:"cardId"`
	BlockID      string         `json:"blockId,omitempty"`
	PageID       string         `json:"pageId"`
	PageTitle    string         `json:"pageTitle"`
	Question     string         `json:"question"`
	Answer       string         `json:"answer"`
	Tags         []FlashcardTag `json:"tags"`
	IsNew        bool           `json:"isNew"`
	IsDue        bool           `json:"isDue"`
	Due          int64          `json:"due"`
	Reps         int            `json:"reps"`
	IntervalDays int            `json:"intervalDays"`
	Ease         float64        `json:"ease"`
}

type AttachmentSummary struct {
	PageID    string `json:"pageId,omitempty"`
	PageTitle string `json:"pageTitle,omitempty"`
	Blob      string `json:"blob"`
	Name      string `json:"name"`
	Mime      string `json:"mime"`
	Size      int64  `json:"size"`
	IsAudio   bool   `json:"isAudio"`
}

type PageDetail struct {
	ID          string              `json:"id"`
	Title       string              `json:"title"`
	Parent      string              `json:"parent"`
	Icon        string              `json:"icon"`
	Locked      bool                `json:"locked,omitempty"`
	Markdown    string              `json:"markdown"`
	Tasks       []TaskSummary       `json:"tasks"`
	Attachments []AttachmentSummary `json:"attachments,omitempty"`
}

type SearchHit struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Snippet string `json:"snippet"`
}

// Engine runs the bundled Yjs + @nevis/protocol runtime inside goja.
type Engine struct {
	mu  sync.Mutex
	vm  *goja.Runtime
	api *goja.Object
}

func NewEngine() (*Engine, error) {
	vm := goja.New()
	if err := setNatives(vm); err != nil {
		return nil, fmt.Errorf("init natives: %w", err)
	}
	if _, err := vm.RunString(yjsBundle); err != nil {
		return nil, fmt.Errorf("init yjs bundle: %w", err)
	}
	v := vm.Get("NevisMCP")
	if v == nil || goja.IsUndefined(v) || goja.IsNull(v) {
		return nil, fmt.Errorf("NevisMCP global not found")
	}
	return &Engine{vm: vm, api: v.ToObject(vm)}, nil
}

// setNatives gives the bundle Go versions of the byte work that is slow in goja (see native.ts).
func setNatives(vm *goja.Runtime) error {
	// The same rules as b64urlDecode in packages/protocol: no padding, no other characters, no non-zero trailing bits.
	if err := vm.Set("__nevisB64Decode", func(s string) (goja.ArrayBuffer, error) {
		if strings.ContainsAny(s, "\r\n") { // the Go decoder ignores them
			return goja.ArrayBuffer{}, fmt.Errorf("bad base64url")
		}
		b, err := base64.RawURLEncoding.Strict().DecodeString(s)
		if err != nil {
			return goja.ArrayBuffer{}, fmt.Errorf("bad base64url: %w", err)
		}
		return vm.NewArrayBuffer(b), nil
	}); err != nil {
		return err
	}
	return vm.Set("__nevisHash", func(s string) string {
		sum := sha256.Sum256([]byte(s))
		return base64.RawStdEncoding.EncodeToString(sum[:])
	})
}

func (e *Engine) callString(method string, args ...any) (string, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	fn, ok := goja.AssertFunction(e.api.Get(method))
	if !ok {
		return "", fmt.Errorf("method %s not found", method)
	}
	vals := make([]goja.Value, len(args))
	for i, a := range args {
		vals[i] = e.vm.ToValue(a)
	}
	res, err := fn(e.api, vals...)
	if err != nil {
		return "", err
	}
	return res.String(), nil
}

func (e *Engine) ListPages(ops []OpInput, wsID string) ([]PageSummary, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("listPages", string(b), wsID)
	if err != nil {
		return nil, err
	}
	var out []PageSummary
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (e *Engine) ReadPage(ops []OpInput, wsID, pageID string) (*PageDetail, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("readPage", string(b), wsID, pageID)
	if err != nil {
		return nil, err
	}
	if raw == "null" {
		return nil, nil
	}
	var out PageDetail
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (e *Engine) SearchPages(ops []OpInput, wsID, query string) ([]SearchHit, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("searchPages", string(b), wsID, query)
	if err != nil {
		return nil, err
	}
	var out []SearchHit
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	return out, nil
}

// TaskFilter narrows ListTasks. Status is open or done; Due is overdue, today, week or none, seen from the day Today (YYYY-MM-DD).
type TaskFilter struct {
	PageID string `json:"pageId,omitempty"`
	Status string `json:"status,omitempty"`
	Due    string `json:"due,omitempty"`
	Today  string `json:"today,omitempty"`
}

func (e *Engine) ListTasks(ops []OpInput, wsID string, filter TaskFilter) ([]TaskSummary, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	fb, err := json.Marshal(filter)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("listTasks", string(b), wsID, string(fb))
	if err != nil {
		return nil, err
	}
	var out []TaskSummary
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (e *Engine) ListAttachments(ops []OpInput, wsID, pageID string) ([]AttachmentSummary, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("listAttachments", string(b), wsID, pageID)
	if err != nil {
		return nil, err
	}
	var out []AttachmentSummary
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (e *Engine) EncodeRec(kind, hlc string, fields map[string]any) (string, error) {
	b, err := json.Marshal(fields)
	if err != nil {
		return "", err
	}
	var k any
	if kind != "" {
		k = kind
	}
	return e.callString("encodeRec", k, hlc, string(b))
}

func (e *Engine) EncodeAppendYjs(existingPayloads []string, content string) (string, error) {
	return e.EncodeAppendYjsWithLinks(existingPayloads, content, nil, "")
}

func (e *Engine) EncodeAppendYjsWithLinks(existingPayloads []string, content string, ops []OpInput, wsID string) (string, error) {
	b, err := json.Marshal(existingPayloads)
	if err != nil {
		return "", err
	}
	opsJSON := ""
	if len(ops) > 0 && wsID != "" {
		if ob, err := json.Marshal(ops); err == nil {
			opsJSON = string(ob)
		}
	}
	return e.callString("encodeAppendYjs", string(b), content, opsJSON, wsID)
}

type ReplaceResult struct {
	Update string `json:"update"`
	// Missing has the markdown lines of the drawings, files and images that the new text leaves out. Then Update is empty.
	Missing []string `json:"missing"`
}

func (e *Engine) EncodeReplaceYjs(existingPayloads []string, content string, ops []OpInput, wsID string, removeMedia bool) (*ReplaceResult, error) {
	b, err := json.Marshal(existingPayloads)
	if err != nil {
		return nil, err
	}
	ob, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("encodeReplaceYjs", string(b), content, string(ob), wsID, removeMedia)
	if err != nil {
		return nil, err
	}
	var out ReplaceResult
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (e *Engine) ListTags(ops []OpInput, wsID string) (json.RawMessage, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("listTags", string(b), wsID)
	if err != nil {
		return nil, err
	}
	return json.RawMessage(raw), nil
}

func (e *Engine) ResolvePropertyID(ops []OpInput, dbID, propRef string) (string, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return "", err
	}
	return e.callString("resolvePropertyId", string(b), dbID, propRef)
}

func (e *Engine) WorkspaceOverview(ops []OpInput, wsID string, nowMs int64) (json.RawMessage, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("workspaceOverview", string(b), wsID, nowMs)
	if err != nil {
		return nil, err
	}
	return json.RawMessage(raw), nil
}

func (e *Engine) EncodeToggleTask(existingPayloads []string, blockID string, index int, checked bool) (string, error) {
	b, err := json.Marshal(existingPayloads)
	if err != nil {
		return "", err
	}
	return e.callString("encodeToggleTask", string(b), blockID, index, checked)
}

func (e *Engine) GetWorkspaceSettings(ops []OpInput, wsID string) (*WorkspaceSettingsInfo, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("getWorkspaceSettingsInfo", string(b), wsID)
	if err != nil {
		return nil, err
	}
	var out WorkspaceSettingsInfo
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (e *Engine) ListFlashcards(ops []OpInput, wsID string, nowMs int64, dueOnly bool) ([]FlashcardSummary, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("listFlashcards", string(b), wsID, nowMs, dueOnly)
	if err != nil {
		return nil, err
	}
	var out []FlashcardSummary
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (e *Engine) EncodeReviewEvt(id, hlc, cardID string, rating int, reviewedAt, durationMs int64) (string, error) {
	return e.callString("encodeReviewEvt", id, hlc, cardID, rating, reviewedAt, durationMs)
}

func (e *Engine) EncodeAppendTask(existingPayloads []string, text, due string) (string, error) {
	b, err := json.Marshal(existingPayloads)
	if err != nil {
		return "", err
	}
	return e.callString("encodeAppendTask", string(b), text, due)
}

func (e *Engine) EncodeSetTaskDue(existingPayloads []string, blockID string, index int, due string) (string, error) {
	b, err := json.Marshal(existingPayloads)
	if err != nil {
		return "", err
	}
	return e.callString("encodeSetTaskDue", string(b), blockID, index, due)
}

func (e *Engine) ListDatabases(ops []OpInput, wsID string) (json.RawMessage, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("listDatabases", string(b), wsID)
	if err != nil {
		return nil, err
	}
	return json.RawMessage(raw), nil
}

func (e *Engine) ReadDatabase(ops []OpInput, wsID, dbID string) (json.RawMessage, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("readDatabase", string(b), wsID, dbID)
	if err != nil {
		return nil, err
	}
	if raw == "null" {
		return nil, nil
	}
	return json.RawMessage(raw), nil
}

func (e *Engine) NextSortKey(ops []OpInput, kind, dbID, propID string) (string, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return "", err
	}
	return e.callString("nextSortKey", string(b), kind, dbID, propID)
}

func (e *Engine) ResolveDatabaseCells(ops []OpInput, dbID, rowID string, cells map[string]any) (map[string]any, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	cb, err := json.Marshal(cells)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("resolveDatabaseCells", string(b), dbID, rowID, string(cb))
	if err != nil {
		return nil, err
	}
	var out map[string]any
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (e *Engine) GetPageBlocks(ops []OpInput, wsID, pageID string) (json.RawMessage, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("getPageBlocks", string(b), wsID, pageID)
	if err != nil {
		return nil, err
	}
	if raw == "null" {
		return nil, nil
	}
	return json.RawMessage(raw), nil
}

type BlockMutationResult struct {
	Update  string `json:"update"`
	BlockID string `json:"blockId"`
	Index   int    `json:"index,omitempty"`
	Type    string `json:"type,omitempty"`
}

func (e *Engine) EncodeCreateBlock(existingPayloads []string, block map[string]any, index int, ops []OpInput, wsID string) (*BlockMutationResult, error) {
	pb, err := json.Marshal(existingPayloads)
	if err != nil {
		return nil, err
	}
	bb, err := json.Marshal(block)
	if err != nil {
		return nil, err
	}
	ob, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("encodeCreateBlock", string(pb), string(bb), index, string(ob), wsID)
	if err != nil {
		return nil, err
	}
	var res BlockMutationResult
	if err := json.Unmarshal([]byte(raw), &res); err != nil {
		return nil, err
	}
	return &res, nil
}

func (e *Engine) EncodeUpdateBlock(existingPayloads []string, blockID string, index int, patch map[string]any, ops []OpInput, wsID string) (*BlockMutationResult, error) {
	pb, err := json.Marshal(existingPayloads)
	if err != nil {
		return nil, err
	}
	patchB, err := json.Marshal(patch)
	if err != nil {
		return nil, err
	}
	ob, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("encodeUpdateBlock", string(pb), blockID, index, string(patchB), string(ob), wsID)
	if err != nil {
		return nil, err
	}
	var res BlockMutationResult
	if err := json.Unmarshal([]byte(raw), &res); err != nil {
		return nil, err
	}
	return &res, nil
}

type PageLinkMutationResult struct {
	Update       string `json:"update"`
	TargetPageID string `json:"targetPageId"`
	Label        string `json:"label"`
	BlockID      string `json:"blockId"`
}

func (e *Engine) EncodeCreatePageLink(existingPayloads []string, targetPageID, label, blockID string, index int, ops []OpInput, wsID string) (*PageLinkMutationResult, error) {
	pb, err := json.Marshal(existingPayloads)
	if err != nil {
		return nil, err
	}
	ob, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("encodeCreatePageLink", string(pb), targetPageID, label, blockID, index, string(ob), wsID)
	if err != nil {
		return nil, err
	}
	var res PageLinkMutationResult
	if err := json.Unmarshal([]byte(raw), &res); err != nil {
		return nil, err
	}
	return &res, nil
}

func (e *Engine) GetPageLinks(ops []OpInput, wsID, pageID string) (json.RawMessage, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("getPageLinks", string(b), wsID, pageID)
	if err != nil {
		return nil, err
	}
	if raw == "null" {
		return nil, nil
	}
	return json.RawMessage(raw), nil
}

func (e *Engine) GetPageBacklinks(ops []OpInput, wsID, targetPageID string) (json.RawMessage, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("getPageBacklinks", string(b), wsID, targetPageID)
	if err != nil {
		return nil, err
	}
	if raw == "null" {
		return nil, nil
	}
	return json.RawMessage(raw), nil
}
