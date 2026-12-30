package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"
	"sync/atomic"

	"github.com/nevis-app/nevis/server/internal/auth"
	"github.com/nevis-app/nevis/server/internal/envelope"
	"github.com/nevis-app/nevis/server/internal/mcp"
	"github.com/nevis-app/nevis/server/internal/store"
)

var mcpHlcCounter atomic.Uint32

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type mcpToolFunc func(s *Server, ctx context.Context, p *store.Principal, args map[string]any) (string, error)

// mcpToolRegistry decouples JSON-RPC dispatch from individual tool handlers (Open/Closed Principle).
var mcpToolRegistry = map[string]mcpToolFunc{
	// Workspace, search, pages, daily notes, tags & public shares
	"search":                 (*Server).mcpSearch,
	"fetch":                  (*Server).mcpFetch,
	"list_workspaces":        (*Server).mcpListWorkspaces,
	"workspace_overview":     (*Server).mcpWorkspaceOverview,
	"get_workspace_settings": (*Server).mcpGetWorkspaceSettings,
	"set_workspace_setting":  (*Server).mcpSetWorkspaceSetting,
	"list_pages":             (*Server).mcpListPages,
	"search_pages":           (*Server).mcpSearchPages,
	"read_page":              (*Server).mcpReadPage,
	"create_page":            (*Server).mcpCreatePage,
	"append_to_page":         (*Server).mcpAppendToPage,
	"replace_page_content":   (*Server).mcpReplacePageContent,
	"update_page_title":      (*Server).mcpUpdatePageTitle,
	"update_page_meta":       (*Server).mcpUpdatePageMeta,
	"trash_page":             (*Server).mcpTrashPage,
	"get_daily_note":         (*Server).mcpGetDailyNote,
	"list_tags":              (*Server).mcpListTags,
	"create_tag":             (*Server).mcpCreateTag,
	"tag_page":               (*Server).mcpTagPage,
	"update_tag":             (*Server).mcpUpdateTag,
	"get_page_share":         (*Server).mcpGetPageShare,
	"share_page":             (*Server).mcpSharePage,
	"unshare_page":           (*Server).mcpUnsharePage,
	"get_page_blocks":        (*Server).mcpGetPageBlocks,
	"create_block":           (*Server).mcpCreateBlock,
	"update_block":           (*Server).mcpUpdateBlock,
	"create_page_link":       (*Server).mcpCreatePageLink,
	"delete_block":           (*Server).mcpDeleteBlock,
	"move_block":             (*Server).mcpMoveBlock,
	"list_page_versions":     (*Server).mcpListPageVersions,
	"read_page_version":      (*Server).mcpReadPageVersion,
	"restore_page_version":   (*Server).mcpRestorePageVersion,
	"list_trash":             (*Server).mcpListTrash,
	"get_page_links":         (*Server).mcpGetPageLinks,
	"get_page_backlinks":     (*Server).mcpGetPageBacklinks,

	// Tasks, flashcards, databases & attachments
	"list_tasks":            (*Server).mcpListTasks,
	"toggle_task":           (*Server).mcpToggleTask,
	"add_task":              (*Server).mcpAddTask,
	"set_task_due":          (*Server).mcpSetTaskDue,
	"list_flashcards":       (*Server).mcpListFlashcards,
	"review_flashcard":      (*Server).mcpReviewFlashcard,
	"create_flashcard":      (*Server).mcpCreateFlashcard,
	"list_flashcard_decks":  (*Server).mcpListFlashcardDecks,
	"create_flashcards":     (*Server).mcpCreateFlashcards,
	"update_flashcard":      (*Server).mcpUpdateFlashcard,
	"move_flashcards":       (*Server).mcpMoveFlashcards,
	"delete_flashcards":     (*Server).mcpDeleteFlashcards,
	"tag_flashcards":        (*Server).mcpTagFlashcards,
	"list_databases":        (*Server).mcpListDatabases,
	"read_database":         (*Server).mcpReadDatabase,
	"create_database":       (*Server).mcpCreateDatabase,
	"add_database_property": (*Server).mcpAddDatabaseProperty,
	"add_database_option":   (*Server).mcpAddDatabaseOption,
	"create_database_row":   (*Server).mcpCreateDatabaseRow,
	"update_database_row":   (*Server).mcpUpdateDatabaseRow,
	"trash_database_row":    (*Server).mcpTrashDatabaseRow,
	"create_database_view":  (*Server).mcpCreateDatabaseView,
	"rename_database":       (*Server).mcpRenameDatabase,
	"trash_database":        (*Server).mcpTrashDatabase,
	"list_attachments":      (*Server).mcpListAttachments,
}

func (s *Server) resolveMCPPrincipal(r *http.Request) (*store.Principal, error) {
	h := r.Header.Get("Authorization")
	if !strings.HasPrefix(h, "Bearer ") {
		return nil, nil
	}
	tok := strings.TrimSpace(strings.TrimPrefix(h, "Bearer "))
	if tok == "" {
		return nil, nil
	}
	if strings.HasPrefix(tok, "nevis_mcp_") {
		return s.st.ResolveMCPToken(r.Context(), sha256Bytes(tok))
	}
	if strings.HasPrefix(tok, "nevis_oat_") {
		return s.st.ResolveOAuthToken(r.Context(), sha256Bytes(tok))
	}
	return s.st.Authenticate(r.Context(), auth.SHA256Hex(tok))
}

func (s *Server) handleMCP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version")
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
	w.Header().Set("Access-Control-Expose-Headers", "Mcp-Session-Id")
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	p, err := s.resolveMCPPrincipal(r)
	if err != nil {
		fail(w, 500, "internal", "could not verify token", true)
		return
	}
	if p == nil || p.Dev {
		origin := s.publicOrigin(r)
		w.Header().Set("WWW-Authenticate", fmt.Sprintf(`Bearer resource_metadata="%s/.well-known/oauth-protected-resource"`, origin))
		fail(w, 401, "unauthorized", "authentication required", false)
		return
	}

	if r.Method == http.MethodDelete {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if r.Method == http.MethodGet {
		writeJSON(w, 200, map[string]any{
			"name":    "nevis-mcp",
			"version": s.Version,
			"account": p.Username,
		})
		return
	}

	var req rpcRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&req); err != nil {
		writeJSON(w, 400, map[string]any{
			"jsonrpc": "2.0",
			"error":   map[string]any{"code": -32700, "message": "Parse error"},
		})
		return
	}

	if len(req.ID) == 0 || string(req.ID) == "null" {
		// JSON-RPC notification (e.g. notifications/initialized)
		w.WriteHeader(http.StatusAccepted)
		return
	}

	if req.Method == "initialize" {
		sid := r.Header.Get("Mcp-Session-Id")
		if sid == "" {
			sid = auth.NewID()
		}
		w.Header().Set("Mcp-Session-Id", sid)
	}
	resp := s.dispatchMCP(r.Context(), p, req)
	s.Log.Info("mcp", "method", req.Method, "user", p.Username)
	writeJSON(w, 200, resp)
}

func mcpResult(id json.RawMessage, result any) map[string]any {
	return map[string]any{"jsonrpc": "2.0", "id": id, "result": result}
}

func mcpError(id json.RawMessage, code int, msg string) map[string]any {
	return map[string]any{"jsonrpc": "2.0", "id": id, "error": map[string]any{"code": code, "message": msg}}
}

func mcpTextResult(id json.RawMessage, text string, isError bool) map[string]any {
	return mcpResult(id, map[string]any{
		"content": []map[string]any{{"type": "text", "text": text}},
		"isError": isError,
	})
}

func (s *Server) dispatchMCP(ctx context.Context, p *store.Principal, req rpcRequest) map[string]any {
	switch req.Method {
	case "initialize":
		var initParams struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		_ = json.Unmarshal(req.Params, &initParams)
		protoVer := "2025-03-26"
		switch initParams.ProtocolVersion {
		case "2024-11-05", "2025-03-26", "2025-06-18":
			protoVer = initParams.ProtocolVersion
		}
		return mcpResult(req.ID, map[string]any{
			"protocolVersion": protoVer,
			"capabilities": map[string]any{
				"tools": map[string]any{"listChanged": false},
			},
			"serverInfo": map[string]any{
				"name":    "nevis-mcp",
				"version": s.Version,
			},
			"instructions": "Nevis formatting rules: Use ONLY features supported by Nevis. Headings: ONLY # (H1), ## (H2), ### (H3) — NEVER use #### (H4-H6). Inline: **bold**, *italic*, `code`, ~~strike~~, [label](https://url), [[Page Title]] internal page links. Lists: - bullet, 1. numbered, - [ ] / - [x] tasks (nested indentation supported). Blocks: Markdown tables (| Col | Col |), fenced code blocks (```lang), ```mermaid diagrams, callouts (> [!NOTE] or :::callout bulb ... :::), toggles (:::toggle Title ... ::: or <details><summary>Title</summary>...</details>), 2-3 column layouts (:::columns / :::column), blockquotes (>), horizontal rules (---), and $$ math $$. For exact verbatim blocks (e.g. Java generics) or verifying internal links/backlinks, use get_page_blocks, create_block, update_block, create_page_link, get_page_links, and get_page_backlinks. Use replace_page_content to rewrite an existing page instead of deleting/recreating it. A drawing, file or image of a page shows in its markdown as a link line such as [Drawing: 2 shapes](nevis-drawing://id): keep that line when you rewrite the page. Drawings: for a flowchart or a sequence a ```mermaid block is simplest, for example ```mermaid\nflowchart LR\n  User --> API --> DB\n```; for a free layout that the user can edit by hand, use create_block with type drawing. Every edit has a restore point: use list_page_versions and restore_page_version to undo. Do NOT use raw HTML tags (other than <details>), footnotes, or H4-H6.",
		})
	case "ping":
		return mcpResult(req.ID, map[string]any{})
	case "tools/list":
		return mcpResult(req.ID, map[string]any{"tools": mcpToolSchemas()})
	case "resources/list":
		return mcpResult(req.ID, map[string]any{"resources": []any{}})
	case "resources/templates/list":
		return mcpResult(req.ID, map[string]any{"resourceTemplates": []any{}})
	case "prompts/list":
		return mcpResult(req.ID, map[string]any{"prompts": []any{}})
	case "tools/call":
		var call struct {
			Name      string         `json:"name"`
			Arguments map[string]any `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &call); err != nil {
			return mcpError(req.ID, -32602, "invalid params")
		}
		if call.Name == "get_attachment" {
			content, err := s.callMCPAttachment(ctx, p, call.Arguments)
			if err != nil {
				return mcpTextResult(req.ID, err.Error(), true)
			}
			return mcpResult(req.ID, map[string]any{
				"content": content,
				"isError": false,
			})
		}
		out, err := s.callMCPTool(ctx, p, call.Name, call.Arguments)
		if err != nil {
			return mcpTextResult(req.ID, err.Error(), true)
		}
		return mcpTextResult(req.ID, out, false)
	default:
		return mcpError(req.ID, -32601, "Method not found: "+req.Method)
	}
}

func (s *Server) callMCPTool(ctx context.Context, p *store.Principal, name string, args map[string]any) (string, error) {
	if args == nil {
		args = map[string]any{}
	}
	handler, ok := mcpToolRegistry[name]
	if !ok {
		return "", fmt.Errorf("unknown tool: %s", name)
	}
	return handler(s, ctx, p, args)
}

func mcpMarshalJSON(v any, indent bool) string {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if indent {
		enc.SetIndent("", "  ")
	}
	_ = enc.Encode(v)
	return strings.TrimRight(buf.String(), "\n")
}

func mcpPublicPageURL(wsID, pageID string) string {
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("NEVIS_PUBLIC_URL")), "/")
	if base == "" {
		base = "https://nevis.manaz.pro"
	}
	return base + "/?ws=" + wsID + "&page=" + pageID
}

func strArg(args map[string]any, key string) string {
	v, _ := args[key].(string)
	return strings.TrimSpace(v)
}

func (s *Server) loadWorkspaceOpsForMCP(ctx context.Context, accountID, wsID string, needWrite bool) ([]mcp.OpInput, error) {
	if !envelope.ValidWorkspace(wsID) {
		return nil, fmt.Errorf("invalid workspaceId")
	}
	role, err := s.st.Role(ctx, accountID, wsID)
	if err != nil {
		return nil, err
	}
	if role == "" {
		return nil, fmt.Errorf("ACCESS_DENIED: workspace not found or not a member")
	}
	if needWrite && role != "owner" && role != "editor" {
		return nil, fmt.Errorf("ACCESS_DENIED: read-only workspace")
	}
	rows, err := s.st.ListWorkspaceOps(ctx, wsID)
	if err != nil {
		return nil, err
	}
	ops := make([]mcp.OpInput, 0, len(rows))
	for _, row := range rows {
		var parsed struct {
			P  string `json:"p"`
			T  string `json:"t"`
			Pg bool   `json:"pg"`
		}
		if err := json.Unmarshal([]byte(row.Env), &parsed); err != nil {
			continue
		}
		ops = append(ops, mcp.OpInput{Doc: row.Doc, P: parsed.P, T: parsed.T, Pg: parsed.Pg})
	}
	return ops, nil
}

func (s *Server) pushMCPOp(ctx context.Context, accountID, wsID, docID, payload string) error {
	devID, err := s.st.EnsureMCPDevice(ctx, accountID)
	if err != nil {
		return err
	}
	cnt := mcpHlcCounter.Add(1) & 0xffff
	hlc := fmt.Sprintf("%012x-%04x-%s", s.Now().UnixMilli(), cnt, devID)
	raw, err := json.Marshal(map[string]any{
		"v":   1,
		"op":  auth.NewID(),
		"ws":  wsID,
		"doc": docID,
		"dev": devID,
		"t":   hlc,
		"sv":  1,
		"kid": 1,
		"n":   "",
		"p":   payload,
	})
	if err != nil {
		return err
	}
	env, err := envelope.Parse(raw)
	if err != nil {
		return err
	}
	_, _, err = s.st.Push(ctx, wsID, accountID, []*envelope.Envelope{env}, store.PushOptions{
		AccountID:  accountID,
		QuotaBytes: s.QuotaBytes,
	})
	return err
}

func (s *Server) nextHLC(ctx context.Context, accountID string) (string, error) {
	devID, err := s.st.EnsureMCPDevice(ctx, accountID)
	if err != nil {
		return "", err
	}
	cnt := mcpHlcCounter.Add(1) & 0xffff
	return fmt.Sprintf("%012x-%04x-%s", s.Now().UnixMilli(), cnt, devID), nil
}

func pagePayloads(ops []mcp.OpInput, pageID string) []string {
	out := []string{}
	for _, o := range ops {
		if o.Doc == pageID && !o.Pg {
			out = append(out, o.P)
		}
	}
	return out
}

func (s *Server) ensureMCPInbox(ctx context.Context, accountID, wsID string, ops []mcp.OpInput) (string, error) {
	info, err := s.mcp.GetWorkspaceSettings(ops, wsID)
	if err != nil {
		return "", err
	}
	if info.InboxID != "" {
		return info.InboxID, nil
	}
	inboxID := auth.NewID()
	hlc, err := s.nextHLC(ctx, accountID)
	if err != nil {
		return "", err
	}
	recP, err := s.mcp.EncodeRec("page", hlc, map[string]any{
		"title":     "Inbox",
		"parent":    "",
		"sortKey":   "00",
		"trashed":   false,
		"kind":      "doc",
		"createdAt": s.Now().UnixMilli(),
	})
	if err != nil {
		return "", err
	}
	if err := s.pushMCPOp(ctx, accountID, wsID, inboxID, recP); err != nil {
		return "", err
	}
	wsRec, err := s.mcp.EncodeRec("", hlc, map[string]any{"inbox": inboxID})
	if err != nil {
		return "", err
	}
	if err := s.pushMCPOp(ctx, accountID, wsID, wsID, wsRec); err != nil {
		return "", err
	}
	return inboxID, nil
}

// The fractional index prefix m requires 13 digits. Keep the timestamp at
// the front so new pages sort alongside older MCP timestamp keys.
func mcpPageSortKey(ms int64) string {
	return fmt.Sprintf("m%011x00", ms)
}
