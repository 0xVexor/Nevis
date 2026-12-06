package api

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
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
			"instructions": "Nevis formatting rules: Use ONLY features supported by Nevis. Headings: ONLY # (H1), ## (H2), ### (H3) — NEVER use #### (H4-H6). Inline: **bold**, *italic*, `code`, ~~strike~~, [label](https://url), [[Page Title]] internal page links. Lists: - bullet, 1. numbered, - [ ] / - [x] tasks (nested indentation supported). Blocks: Markdown tables (| Col | Col |), fenced code blocks (```lang), ```mermaid diagrams, callouts (> [!NOTE] or :::callout bulb ... :::), toggles (:::toggle Title ... ::: or <details><summary>Title</summary>...</details>), 2-3 column layouts (:::columns / :::column), blockquotes (>), horizontal rules (---), and $$ math $$. Use replace_page_content to rewrite an existing page instead of deleting/recreating it. Do NOT use raw HTML tags (other than <details>), footnotes, or H4-H6.",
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

func (s *Server) callMCPTool(ctx context.Context, p *store.Principal, name string, args map[string]any) (string, error) {
	if args == nil {
		args = map[string]any{}
	}
	switch name {
	case "search":
		query, _ := args["query"].(string)
		query = strings.TrimSpace(query)
		if query == "" {
			return "", fmt.Errorf("query is required")
		}
		workspaces, err := s.st.Workspaces(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		type searchResult struct {
			ID      string `json:"id"`
			Title   string `json:"title"`
			URL     string `json:"url"`
			Snippet string `json:"snippet,omitempty"`
		}
		results := make([]searchResult, 0)
		for _, ws := range workspaces {
			ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, ws.ID, false)
			if err != nil {
				continue
			}
			hits, err := s.mcp.SearchPages(ops, ws.ID, query)
			if err != nil {
				continue
			}
			for _, hit := range hits {
				results = append(results, searchResult{
					ID:      ws.ID + ":" + hit.ID,
					Title:   hit.Title,
					URL:     "https://nevis.manaz.pro/?ws=" + ws.ID + "&page=" + hit.ID,
					Snippet: hit.Snippet,
				})
			}
		}
		b, _ := json.MarshalIndent(map[string]any{"results": results}, "", "  ")
		return string(b), nil
	case "fetch":
		rawID, _ := args["id"].(string)
		rawID = strings.TrimSpace(rawID)
		if rawID == "" {
			return "", fmt.Errorf("id is required")
		}
		var targetWsID, targetPageID string
		if parts := strings.SplitN(rawID, ":", 2); len(parts) == 2 {
			targetWsID, targetPageID = parts[0], parts[1]
		} else {
			targetPageID = rawID
			workspaces, err := s.st.Workspaces(ctx, p.AccountID)
			if err != nil {
				return "", err
			}
			for _, ws := range workspaces {
				ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, ws.ID, false)
				if err != nil {
					continue
				}
				if detail, err := s.mcp.ReadPage(ops, ws.ID, targetPageID); err == nil && detail != nil {
					targetWsID = ws.ID
					break
				}
			}
			if targetWsID == "" {
				return "", fmt.Errorf("page not found: %s", rawID)
			}
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, targetWsID, false)
		if err != nil {
			return "", err
		}
		detail, err := s.mcp.ReadPage(ops, targetWsID, targetPageID)
		if err != nil {
			return "", err
		}
		b, _ := json.MarshalIndent(map[string]any{
			"id":    targetWsID + ":" + detail.ID,
			"title": detail.Title,
			"text":  detail.Markdown,
			"url":   "https://nevis.manaz.pro/?ws=" + targetWsID + "&page=" + detail.ID,
			"metadata": map[string]any{
				"workspaceId": targetWsID,
				"tasks":       detail.Tasks,
			},
		}, "", "  ")
		return string(b), nil
	case "list_workspaces":
		list, err := s.st.Workspaces(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		b, _ := json.MarshalIndent(list, "", "  ")
		return string(b), nil

	case "list_pages":
		wsID := strArg(args, "workspaceId")
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
		if err != nil {
			return "", err
		}
		pages, err := s.mcp.ListPages(ops, wsID)
		if err != nil {
			return "", err
		}
		b, _ := json.MarshalIndent(pages, "", "  ")
		return string(b), nil

	case "search_pages":
		wsID := strArg(args, "workspaceId")
		query := strArg(args, "query")
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
		if err != nil {
			return "", err
		}
		hits, err := s.mcp.SearchPages(ops, wsID, query)
		if err != nil {
			return "", err
		}
		b, _ := json.MarshalIndent(hits, "", "  ")
		return string(b), nil

	case "read_page":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		if !envelope.ValidWorkspace(pageID) {
			return "", fmt.Errorf("invalid pageId")
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
		if err != nil {
			return "", err
		}
		detail, err := s.mcp.ReadPage(ops, wsID, pageID)
		if err != nil {
			return "", err
		}
		if detail == nil {
			return "", fmt.Errorf("page not found")
		}
		b, _ := json.MarshalIndent(detail, "", "  ")
		return string(b), nil

	case "create_page":
		wsID := strArg(args, "workspaceId")
		title := strArg(args, "title")
		parentID := strArg(args, "parentId")
		content, _ := args["content"].(string)
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		pageID := auth.NewID()
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		recP, err := s.mcp.EncodeRec("page", hlc, map[string]any{
			"title":     title,
			"parent":    parentID,
			"sortKey":   mcpPageSortKey(s.Now().UnixMilli()),
			"trashed":   false,
			"kind":      "doc",
			"createdAt": s.Now().UnixMilli(),
		})
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, recP); err != nil {
			return "", err
		}
		if strings.TrimSpace(content) != "" {
			yjsP, err := s.mcp.EncodeAppendYjsWithLinks([]string{}, content, ops, wsID)
			if err != nil {
				return "", err
			}
			if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, yjsP); err != nil {
				return "", err
			}
		}
		out, _ := json.Marshal(map[string]any{"id": pageID, "title": title, "workspaceId": wsID})
		return string(out), nil

	case "append_to_page":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		content, _ := args["content"].(string)
		if !envelope.ValidWorkspace(pageID) || strings.TrimSpace(content) == "" {
			return "", fmt.Errorf("invalid pageId or empty content")
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		page, err := s.mcp.ReadPage(ops, wsID, pageID)
		if err != nil {
			return "", err
		}
		if page == nil {
			return "", fmt.Errorf("page not found")
		}
		yjsP, err := s.mcp.EncodeAppendYjsWithLinks(pagePayloads(ops, pageID), content, ops, wsID)
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, yjsP); err != nil {
			return "", err
		}
		return `{"ok":true}`, nil

	case "replace_page_content":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		content, _ := args["content"].(string)
		if !envelope.ValidWorkspace(pageID) {
			return "", fmt.Errorf("invalid pageId")
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		page, err := s.mcp.ReadPage(ops, wsID, pageID)
		if err != nil {
			return "", err
		}
		if page == nil {
			return "", fmt.Errorf("page not found")
		}
		yjsP, err := s.mcp.EncodeReplaceYjs(pagePayloads(ops, pageID), content, ops, wsID)
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, yjsP); err != nil {
			return "", err
		}
		return `{"ok":true}`, nil

	case "update_page_title":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		title := strArg(args, "title")
		if !envelope.ValidWorkspace(pageID) || title == "" {
			return "", fmt.Errorf("invalid pageId or empty title")
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		page, err := s.mcp.ReadPage(ops, wsID, pageID)
		if err != nil || page == nil {
			return "", fmt.Errorf("page not found")
		}
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		recP, err := s.mcp.EncodeRec("", hlc, map[string]any{"title": title})
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, recP); err != nil {
			return "", err
		}
		return `{"ok":true}`, nil

	case "list_tasks":
		wsID := strArg(args, "workspaceId")
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
		if err != nil {
			return "", err
		}
		tasks, err := s.mcp.ListTasks(ops, wsID)
		if err != nil {
			return "", err
		}
		b, _ := json.MarshalIndent(tasks, "", "  ")
		return string(b), nil

	case "toggle_task":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		blockID := strArg(args, "blockId")
		checked, _ := args["checked"].(bool)
		idxFloat, _ := args["index"].(float64)
		index := int(idxFloat)
		if !envelope.ValidWorkspace(pageID) {
			return "", fmt.Errorf("invalid pageId")
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		yjsP, err := s.mcp.EncodeToggleTask(pagePayloads(ops, pageID), blockID, index, checked)
		if err != nil {
			return "", err
		}
		if yjsP == "" {
			return "", fmt.Errorf("task not found")
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, yjsP); err != nil {
			return "", err
		}
		return `{"ok":true}`, nil

	case "add_task":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		text := strings.TrimSpace(strArg(args, "text"))
		due := strings.TrimSpace(strArg(args, "due"))
		if text == "" {
			return "", fmt.Errorf("text is required")
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		if pageID == "" {
			pageID, err = s.ensureMCPInbox(ctx, p.AccountID, wsID, ops)
			if err != nil {
				return "", err
			}
		} else if !envelope.ValidWorkspace(pageID) {
			return "", fmt.Errorf("invalid pageId")
		}
		yjsP, err := s.mcp.EncodeAppendTask(pagePayloads(ops, pageID), text, due)
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, yjsP); err != nil {
			return "", err
		}
		out, _ := json.Marshal(map[string]any{"ok": true, "pageId": pageID, "due": due})
		return string(out), nil

	case "set_task_due":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		blockID := strArg(args, "blockId")
		due := strings.TrimSpace(strArg(args, "due"))
		idxFloat, _ := args["index"].(float64)
		index := int(idxFloat)
		if !envelope.ValidWorkspace(pageID) {
			return "", fmt.Errorf("invalid pageId")
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		yjsP, err := s.mcp.EncodeSetTaskDue(pagePayloads(ops, pageID), blockID, index, due)
		if err != nil {
			return "", err
		}
		if yjsP == "" {
			return "", fmt.Errorf("task not found")
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, yjsP); err != nil {
			return "", err
		}
		return `{"ok":true}`, nil

	case "get_workspace_settings":
		wsID := strArg(args, "workspaceId")
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
		if err != nil {
			return "", err
		}
		info, err := s.mcp.GetWorkspaceSettings(ops, wsID)
		if err != nil {
			return "", err
		}
		b, _ := json.MarshalIndent(info, "", "  ")
		return string(b), nil

	case "set_workspace_setting":
		wsID := strArg(args, "workspaceId")
		key := strArg(args, "key")
		val := strArg(args, "value")
		switch key {
		case "calendar":
			if val != "jalali" && val != "gregorian" {
				return "", fmt.Errorf("calendar must be 'jalali' or 'gregorian'")
			}
		case "weekStart":
			if val != "sat" && val != "sun" && val != "mon" {
				return "", fmt.Errorf("weekStart must be 'sat', 'sun', or 'mon'")
			}
		default:
			return "", fmt.Errorf("unsupported setting key %q (supported: calendar, weekStart)", key)
		}
		if _, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true); err != nil {
			return "", err
		}
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		recP, err := s.mcp.EncodeRec("", hlc, map[string]any{key: val})
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, wsID, recP); err != nil {
			return "", err
		}
		return `{"ok":true}`, nil

	case "update_page_meta":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		if !envelope.ValidWorkspace(pageID) {
			return "", fmt.Errorf("invalid pageId")
		}
		if _, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true); err != nil {
			return "", err
		}
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		pageFields := map[string]any{}
		if v, ok := args["icon"].(string); ok {
			pageFields["icon"] = v
		}
		if v, ok := args["parentId"].(string); ok {
			pageFields["parent"] = v
		}
		if len(pageFields) > 0 {
			recP, err := s.mcp.EncodeRec("", hlc, pageFields)
			if err != nil {
				return "", err
			}
			if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, recP); err != nil {
				return "", err
			}
		}
		if kind, ok := args["kind"].(string); ok && kind != "" {
			if kind != "doc" && kind != "folder" && kind != "todo" && kind != "board" {
				return "", fmt.Errorf("kind must be doc, folder, todo, or board")
			}
			wsRec, err := s.mcp.EncodeRec("", hlc, map[string]any{
				"folder:" + pageID: kind == "folder",
				"list:" + pageID:   kind == "todo",
				"board:" + pageID:  kind == "board",
			})
			if err != nil {
				return "", err
			}
			if err := s.pushMCPOp(ctx, p.AccountID, wsID, wsID, wsRec); err != nil {
				return "", err
			}
		}
		return `{"ok":true}`, nil

	case "list_flashcards":
		wsID := strArg(args, "workspaceId")
		dueOnly, _ := args["dueOnly"].(bool)
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
		if err != nil {
			return "", err
		}
		cards, err := s.mcp.ListFlashcards(ops, wsID, s.Now().UnixMilli(), dueOnly)
		if err != nil {
			return "", err
		}
		b, _ := json.MarshalIndent(cards, "", "  ")
		return string(b), nil

	case "review_flashcard":
		wsID := strArg(args, "workspaceId")
		cardID := strArg(args, "cardId")
		ratingFloat, ok := args["rating"].(float64)
		rating := int(ratingFloat)
		if !envelope.ValidWorkspace(cardID) || !ok || rating < 0 || rating > 3 {
			return "", fmt.Errorf("valid cardId and rating (0=Again, 1=Hard, 2=Good, 3=Easy) are required")
		}
		if _, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true); err != nil {
			return "", err
		}
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		evtP, err := s.mcp.EncodeReviewEvt(auth.NewID(), hlc, cardID, rating, s.Now().UnixMilli(), 0)
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, cardID, evtP); err != nil {
			return "", err
		}
		return `{"ok":true}`, nil

	case "create_flashcard":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		question := strings.TrimSpace(strArg(args, "question"))
		answer := strings.TrimSpace(strArg(args, "answer"))
		if !envelope.ValidWorkspace(pageID) || question == "" || answer == "" {
			return "", fmt.Errorf("pageId, question, and answer are required")
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		yjsP, err := s.mcp.EncodeAppendYjs(pagePayloads(ops, pageID), ":::toggle "+question+"\n"+answer+"\n:::")
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, yjsP); err != nil {
			return "", err
		}
		return `{"ok":true}`, nil

	case "list_databases":
		wsID := strArg(args, "workspaceId")
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
		if err != nil {
			return "", err
		}
		raw, err := s.mcp.ListDatabases(ops, wsID)
		if err != nil {
			return "", err
		}
		return string(raw), nil

	case "read_database":
		wsID := strArg(args, "workspaceId")
		dbID := strArg(args, "databaseId")
		if !envelope.ValidWorkspace(dbID) {
			return "", fmt.Errorf("invalid databaseId")
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
		if err != nil {
			return "", err
		}
		raw, err := s.mcp.ReadDatabase(ops, wsID, dbID)
		if err != nil {
			return "", err
		}
		if raw == nil {
			return "", fmt.Errorf("database not found")
		}
		return string(raw), nil

	case "create_database":
		wsID := strArg(args, "workspaceId")
		title := strArg(args, "title")
		parentID := strArg(args, "parentId")
		titlePropName := strArg(args, "titlePropertyName")
		if titlePropName == "" {
			titlePropName = "نام"
		}
		if _, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true); err != nil {
			return "", err
		}
		dbID, titlePropID, viewID := auth.NewID(), auth.NewID(), auth.NewID()
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		now := s.Now().UnixMilli()
		dbRec, err := s.mcp.EncodeRec("database", hlc, map[string]any{
			"title":     title,
			"parent":    parentID,
			"sortKey":   mcpPageSortKey(now),
			"trashed":   false,
			"kind":      "doc",
			"createdAt": now,
		})
		if err != nil {
			return "", err
		}
		propRec, err := s.mcp.EncodeRec("property", hlc, map[string]any{
			"db":        dbID,
			"name":      titlePropName,
			"type":      "text",
			"config":    map[string]any{"title": true},
			"sortKey":   "a0",
			"trashed":   false,
			"createdAt": now,
		})
		if err != nil {
			return "", err
		}
		viewRec, err := s.mcp.EncodeRec("view", hlc, map[string]any{
			"db":        dbID,
			"name":      "جدول",
			"type":      "table",
			"config":    map[string]any{},
			"sortKey":   "a0",
			"trashed":   false,
			"createdAt": now,
		})
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, dbID, dbRec); err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, titlePropID, propRec); err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, viewID, viewRec); err != nil {
			return "", err
		}
		out, _ := json.Marshal(map[string]any{"databaseId": dbID, "titlePropertyId": titlePropID, "viewId": viewID, "title": title})
		return string(out), nil

	case "add_database_property":
		wsID := strArg(args, "workspaceId")
		dbID := strArg(args, "databaseId")
		propName := strings.TrimSpace(strArg(args, "name"))
		propType := strArg(args, "type")
		if !envelope.ValidWorkspace(dbID) || propName == "" {
			return "", fmt.Errorf("valid databaseId and name are required")
		}
		switch propType {
		case "text", "number", "date", "select", "multiSelect", "relation", "checkbox", "url":
		default:
			return "", fmt.Errorf("invalid property type: %s", propType)
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		sk, err := s.mcp.NextSortKey(ops, "property", dbID, "")
		if err != nil {
			return "", err
		}
		propID := auth.NewID()
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		cfg := map[string]any{}
		if propType == "relation" {
			cfg["target"] = strArg(args, "targetDatabaseId")
		}
		fields := map[string]any{
			"db":        dbID,
			"name":      propName,
			"type":      propType,
			"config":    cfg,
			"sortKey":   sk,
			"trashed":   false,
			"createdAt": s.Now().UnixMilli(),
		}
		createdOpts := []map[string]any{}
		if rawOpts, ok := args["options"].([]any); ok {
			for idx, rawOpt := range rawOpts {
				var optName, optColor string
				optColor = "gray"
				switch v := rawOpt.(type) {
				case string:
					optName = strings.TrimSpace(v)
				case map[string]any:
					optName, _ = v["name"].(string)
					if c, ok := v["color"].(string); ok && c != "" {
						optColor = c
					}
				}
				if optName == "" {
					continue
				}
				optID := auth.NewID()
				optSK := fmt.Sprintf("a%04d1", idx) // Fractional digits cannot end in zero.
				fields["opt:"+optID] = map[string]any{"name": optName, "color": optColor, "sortKey": optSK}
				createdOpts = append(createdOpts, map[string]any{"id": optID, "name": optName, "color": optColor})
			}
		}
		recP, err := s.mcp.EncodeRec("property", hlc, fields)
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, propID, recP); err != nil {
			return "", err
		}
		out, _ := json.Marshal(map[string]any{"propertyId": propID, "name": propName, "type": propType, "options": createdOpts})
		return string(out), nil

	case "add_database_option":
		wsID := strArg(args, "workspaceId")
		propID := strArg(args, "propertyId")
		optName := strings.TrimSpace(strArg(args, "name"))
		optColor := strArg(args, "color")
		if optColor == "" {
			optColor = "gray"
		}
		if !envelope.ValidWorkspace(propID) || optName == "" {
			return "", fmt.Errorf("valid propertyId and name are required")
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		sk, err := s.mcp.NextSortKey(ops, "property", "", propID)
		if err != nil {
			return "", err
		}
		optID := auth.NewID()
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		recP, err := s.mcp.EncodeRec("", hlc, map[string]any{
			"opt:" + optID: map[string]any{"name": optName, "color": optColor, "sortKey": sk},
		})
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, propID, recP); err != nil {
			return "", err
		}
		out, _ := json.Marshal(map[string]any{"optionId": optID, "name": optName, "color": optColor})
		return string(out), nil

	case "create_database_row":
		wsID := strArg(args, "workspaceId")
		dbID := strArg(args, "databaseId")
		body, _ := args["body"].(string)
		if !envelope.ValidWorkspace(dbID) {
			return "", fmt.Errorf("invalid databaseId")
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		sk, err := s.mcp.NextSortKey(ops, "row", dbID, "")
		if err != nil {
			return "", err
		}
		fields := map[string]any{
			"db":        dbID,
			"sortKey":   sk,
			"trashed":   false,
			"createdAt": s.Now().UnixMilli(),
		}
		if cells, ok := args["cells"].(map[string]any); ok && len(cells) > 0 {
			resolved, err := s.mcp.ResolveDatabaseCells(ops, dbID, "", cells)
			if err != nil {
				return "", err
			}
			for k, v := range resolved {
				fields[k] = v
			}
		}
		rowID := auth.NewID()
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		recP, err := s.mcp.EncodeRec("row", hlc, fields)
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, rowID, recP); err != nil {
			return "", err
		}
		if strings.TrimSpace(body) != "" {
			yjsP, err := s.mcp.EncodeAppendYjs([]string{}, body)
			if err != nil {
				return "", err
			}
			if err := s.pushMCPOp(ctx, p.AccountID, wsID, rowID, yjsP); err != nil {
				return "", err
			}
		}
		out, _ := json.Marshal(map[string]any{"rowId": rowID, "databaseId": dbID})
		return string(out), nil

	case "update_database_row":
		wsID := strArg(args, "workspaceId")
		dbID := strArg(args, "databaseId")
		rowID := strArg(args, "rowId")
		cells, _ := args["cells"].(map[string]any)
		if !envelope.ValidWorkspace(dbID) || !envelope.ValidWorkspace(rowID) || len(cells) == 0 {
			return "", fmt.Errorf("valid databaseId, rowId, and cells are required")
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		resolved, err := s.mcp.ResolveDatabaseCells(ops, dbID, rowID, cells)
		if err != nil {
			return "", err
		}
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		recP, err := s.mcp.EncodeRec("", hlc, resolved)
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, rowID, recP); err != nil {
			return "", err
		}
		return `{"ok":true}`, nil

	case "trash_database_row":
		wsID := strArg(args, "workspaceId")
		rowID := strArg(args, "rowId")
		trashed := true
		if v, ok := args["trashed"].(bool); ok {
			trashed = v
		}
		if !envelope.ValidWorkspace(rowID) {
			return "", fmt.Errorf("invalid rowId")
		}
		if _, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true); err != nil {
			return "", err
		}
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		recP, err := s.mcp.EncodeRec("", hlc, map[string]any{"trashed": trashed})
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, rowID, recP); err != nil {
			return "", err
		}
		return `{"ok":true}`, nil

	case "workspace_overview":
		wsID := strArg(args, "workspaceId")
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
		if err != nil {
			return "", err
		}
		raw, err := s.mcp.WorkspaceOverview(ops, wsID, s.Now().UnixMilli())
		if err != nil {
			return "", err
		}
		return string(raw), nil

	case "list_tags":
		wsID := strArg(args, "workspaceId")
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
		if err != nil {
			return "", err
		}
		raw, err := s.mcp.ListTags(ops, wsID)
		if err != nil {
			return "", err
		}
		return string(raw), nil

	case "create_tag":
		wsID := strArg(args, "workspaceId")
		tagName := strings.TrimSpace(strArg(args, "name"))
		color := strArg(args, "color")
		if color == "" {
			color = "gray"
		}
		if tagName == "" {
			return "", fmt.Errorf("name is required")
		}
		if _, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true); err != nil {
			return "", err
		}
		tagID := auth.NewID()
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		recP, err := s.mcp.EncodeRec("tag", hlc, map[string]any{
			"name":      tagName,
			"color":     color,
			"createdAt": s.Now().UnixMilli(),
		})
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, tagID, recP); err != nil {
			return "", err
		}
		out, _ := json.Marshal(map[string]any{"tagId": tagID, "name": tagName, "color": color})
		return string(out), nil

	case "tag_page":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		tagID := strArg(args, "tagId")
		on := true
		if v, ok := args["on"].(bool); ok {
			on = v
		}
		if !envelope.ValidWorkspace(pageID) || !envelope.ValidWorkspace(tagID) {
			return "", fmt.Errorf("valid pageId and tagId are required")
		}
		if _, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true); err != nil {
			return "", err
		}
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		recP, err := s.mcp.EncodeRec("", hlc, map[string]any{"tag:" + tagID: on})
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, recP); err != nil {
			return "", err
		}
		return `{"ok":true}`, nil

	case "create_database_view":
		wsID := strArg(args, "workspaceId")
		dbID := strArg(args, "databaseId")
		viewName := strings.TrimSpace(strArg(args, "name"))
		viewType := strArg(args, "type")
		groupBy := strings.TrimSpace(strArg(args, "groupByProperty"))
		if viewType == "" {
			viewType = "table"
		}
		if !envelope.ValidWorkspace(dbID) || viewName == "" || (viewType != "table" && viewType != "board") {
			return "", fmt.Errorf("valid databaseId, name, and type ('table' or 'board') are required")
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		sk, err := s.mcp.NextSortKey(ops, "view", dbID, "")
		if err != nil {
			return "", err
		}
		cfg := map[string]any{}
		if groupBy != "" {
			propID, err := s.mcp.ResolvePropertyID(ops, dbID, groupBy)
			if err != nil || propID == "" {
				return "", fmt.Errorf("groupByProperty not found: %s", groupBy)
			}
			cfg["groupBy"] = propID
		}
		viewID := auth.NewID()
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		recP, err := s.mcp.EncodeRec("view", hlc, map[string]any{
			"db":        dbID,
			"name":      viewName,
			"type":      viewType,
			"config":    cfg,
			"sortKey":   sk,
			"trashed":   false,
			"createdAt": s.Now().UnixMilli(),
		})
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, viewID, recP); err != nil {
			return "", err
		}
		out, _ := json.Marshal(map[string]any{"viewId": viewID, "name": viewName, "type": viewType})
		return string(out), nil

	case "rename_database":
		wsID := strArg(args, "workspaceId")
		dbID := strArg(args, "databaseId")
		title := strArg(args, "title")
		if !envelope.ValidWorkspace(dbID) || strings.TrimSpace(title) == "" {
			return "", fmt.Errorf("valid databaseId and title are required")
		}
		if _, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true); err != nil {
			return "", err
		}
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		recP, err := s.mcp.EncodeRec("", hlc, map[string]any{"title": title})
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, dbID, recP); err != nil {
			return "", err
		}
		return `{"ok":true}`, nil

	case "trash_database":
		wsID := strArg(args, "workspaceId")
		dbID := strArg(args, "databaseId")
		trashed := true
		if v, ok := args["trashed"].(bool); ok {
			trashed = v
		}
		if !envelope.ValidWorkspace(dbID) {
			return "", fmt.Errorf("invalid databaseId")
		}
		if _, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true); err != nil {
			return "", err
		}
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		recP, err := s.mcp.EncodeRec("", hlc, map[string]any{"trashed": trashed})
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, dbID, recP); err != nil {
			return "", err
		}
		return `{"ok":true}`, nil

	case "trash_page":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		trashed := true
		if v, ok := args["trashed"].(bool); ok {
			trashed = v
		}
		if !envelope.ValidWorkspace(pageID) {
			return "", fmt.Errorf("invalid pageId")
		}
		if _, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true); err != nil {
			return "", err
		}
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		fields := map[string]any{"trashed": trashed}
		if trashed {
			fields["trashedAt"] = s.Now().UnixMilli()
		}
		recP, err := s.mcp.EncodeRec("", hlc, fields)
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, recP); err != nil {
			return "", err
		}
		return `{"ok":true}`, nil

	case "list_attachments":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		if pageID != "" && !envelope.ValidWorkspace(pageID) {
			return "", fmt.Errorf("invalid pageId")
		}
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
		if err != nil {
			return "", err
		}
		items, err := s.mcp.ListAttachments(ops, wsID, pageID)
		if err != nil {
			return "", err
		}
		b, _ := json.Marshal(items)
		return string(b), nil

	case "get_daily_note":
		wsID := strArg(args, "workspaceId")
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		settings, err := s.mcp.GetWorkspaceSettings(ops, wsID)
		if err != nil {
			return "", err
		}
		now := s.Now()
		ymd := now.Format("2006-01-02")
		title := ymd
		if settings.Calendar == "jalali" {
			title = formatJalaliFa(now.Year(), int(now.Month()), now.Day())
		}
		pages, err := s.mcp.ListPages(ops, wsID)
		if err != nil {
			return "", err
		}
		for _, pg := range pages {
			if pg.Kind != "folder" && (strings.TrimSpace(pg.Title) == title || strings.TrimSpace(pg.Title) == ymd) {
				detail, err := s.mcp.ReadPage(ops, wsID, pg.ID)
				if err != nil {
					return "", err
				}
				b, _ := json.MarshalIndent(detail, "", "  ")
				return string(b), nil
			}
		}
		folderID := ""
		for _, pg := range pages {
			if pg.Kind == "folder" && (pg.Title == "یادداشت‌های روزانه" || pg.Title == "Daily notes") {
				folderID = pg.ID
				break
			}
		}
		if folderID == "" {
			folderID = auth.NewID()
			hlcF, err := s.nextHLC(ctx, p.AccountID)
			if err != nil {
				return "", err
			}
			folderTitle := "Daily notes"
			if settings.Calendar == "jalali" {
				folderTitle = "یادداشت‌های روزانه"
			}
			recF, err := s.mcp.EncodeRec("page", hlcF, map[string]any{
				"title":     folderTitle,
				"parent":    "",
				"sortKey":   mcpPageSortKey(now.UnixMilli()),
				"trashed":   false,
				"kind":      "folder",
				"createdAt": now.UnixMilli(),
			})
			if err != nil {
				return "", err
			}
			if err := s.pushMCPOp(ctx, p.AccountID, wsID, folderID, recF); err != nil {
				return "", err
			}
			wsF, err := s.mcp.EncodeRec("", hlcF, map[string]any{"folder:" + folderID: true})
			if err != nil {
				return "", err
			}
			if err := s.pushMCPOp(ctx, p.AccountID, wsID, wsID, wsF); err != nil {
				return "", err
			}
		}
		pageID := auth.NewID()
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		recP, err := s.mcp.EncodeRec("page", hlc, map[string]any{
			"title":     title,
			"parent":    folderID,
			"sortKey":   mcpPageSortKey(now.UnixMilli()),
			"trashed":   false,
			"kind":      "doc",
			"createdAt": now.UnixMilli(),
		})
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, recP); err != nil {
			return "", err
		}
		tpl := "# " + title + "\n\n## برنامهٔ امروز\n\n- [ ] \n\n## یادداشت‌ها\n"
		if settings.Calendar != "jalali" {
			tpl = "# " + title + "\n\n## Today's plan\n\n- [ ] \n\n## Notes\n"
		}
		yjsP, err := s.mcp.EncodeAppendYjsWithLinks([]string{}, tpl, ops, wsID)
		if err == nil {
			_ = s.pushMCPOp(ctx, p.AccountID, wsID, pageID, yjsP)
		}
		return fmt.Sprintf(`{"id":%q,"title":%q,"parent":%q,"created":true}`, pageID, title, folderID), nil

	case "get_page_share":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		if !envelope.ValidWorkspace(pageID) {
			return "", fmt.Errorf("invalid pageId")
		}
		if _, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false); err != nil {
			return "", err
		}
		sh, err := s.st.GetPageShare(ctx, wsID, pageID)
		if err != nil {
			return "", err
		}
		if sh == nil {
			return `{"shared":false}`, nil
		}
		b, _ := json.Marshal(map[string]any{"shared": true, "token": sh.Token, "url": "/#/share/" + sh.Token, "hasPassword": sh.HasPassword, "expiresAt": sh.ExpiresAt})
		return string(b), nil

	case "share_page":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		if !envelope.ValidWorkspace(pageID) {
			return "", fmt.Errorf("invalid pageId")
		}
		if _, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true); err != nil {
			return "", err
		}
		pass := strArg(args, "password")
		var passHash string
		if pass != "" {
			h, err := auth.HashPassword(pass, auth.DefaultCost)
			if err != nil {
				return "", err
			}
			passHash = h
		}
		var expiresAt int64
		if hrs, ok := args["expiresInHours"].(float64); ok && hrs > 0 {
			expiresAt = s.Now().UnixMilli() + int64(hrs)*3600*1000
		}
		sh, err := s.st.UpsertPageShare(ctx, wsID, pageID, p.AccountID, auth.NewToken(), passHash, expiresAt, s.Now().UnixMilli())
		if err != nil {
			return "", err
		}
		b, _ := json.Marshal(map[string]any{"shared": true, "token": sh.Token, "url": "/#/share/" + sh.Token, "hasPassword": sh.HasPassword, "expiresAt": sh.ExpiresAt})
		return string(b), nil

	case "unshare_page":
		wsID := strArg(args, "workspaceId")
		pageID := strArg(args, "pageId")
		if !envelope.ValidWorkspace(pageID) {
			return "", fmt.Errorf("invalid pageId")
		}
		if _, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true); err != nil {
			return "", err
		}
		if err := s.st.DeletePageShare(ctx, wsID, pageID); err != nil {
			return "", err
		}
		return `{"shared":false}`, nil

	default:
		return "", fmt.Errorf("unknown tool: %s", name)
	}
}

func (s *Server) callMCPAttachment(ctx context.Context, p *store.Principal, args map[string]any) ([]map[string]any, error) {
	if args == nil {
		args = map[string]any{}
	}
	wsID := strArg(args, "workspaceId")
	blob := strArg(args, "blob")
	if blob == "" {
		return nil, fmt.Errorf("blob is required")
	}
	ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
	if err != nil {
		return nil, err
	}
	if s.blobs == nil {
		return nil, fmt.Errorf("blob storage not configured")
	}
	items, err := s.mcp.ListAttachments(ops, wsID, "")
	if err != nil {
		return nil, err
	}
	var meta *mcp.AttachmentSummary
	for i := range items {
		if items[i].Blob == blob {
			meta = &items[i]
			break
		}
	}
	if meta == nil {
		return nil, fmt.Errorf("attachment not found in workspace")
	}
	f, err := s.blobs.Open(wsID, blob)
	if err != nil {
		return nil, fmt.Errorf("attachment bytes not uploaded yet: %w", err)
	}
	defer f.Close()
	const maxMCPAttachmentBytes = 20 << 20
	raw, err := io.ReadAll(io.LimitReader(f, maxMCPAttachmentBytes+1))
	if err != nil {
		return nil, err
	}
	if len(raw) > maxMCPAttachmentBytes {
		return nil, fmt.Errorf("attachment exceeds 20 MiB MCP transfer limit")
	}
	metaBytes, _ := json.Marshal(meta)
	mime := strings.TrimSpace(meta.Mime)
	if strings.HasPrefix(mime, "audio/") {
		return []map[string]any{
			{"type": "audio", "data": base64.StdEncoding.EncodeToString(raw), "mimeType": mime},
			{"type": "text", "text": string(metaBytes)},
		}, nil
	}
	if strings.HasPrefix(mime, "image/") {
		return []map[string]any{
			{"type": "image", "data": base64.StdEncoding.EncodeToString(raw), "mimeType": mime},
			{"type": "text", "text": string(metaBytes)},
		}, nil
	}
	if strings.HasPrefix(mime, "text/") || mime == "application/json" || mime == "application/xml" {
		return []map[string]any{
			{"type": "text", "text": string(metaBytes) + "\n\n" + string(raw)},
		}, nil
	}
	return []map[string]any{
		{"type": "text", "text": string(metaBytes) + "\nbase64:" + base64.StdEncoding.EncodeToString(raw)},
	}, nil
}

func mcpToolSchemas() []map[string]any {
	obj := func(props map[string]any, req ...string) map[string]any {
		if req == nil {
			req = []string{}
		}
		return map[string]any{
			"type":                 "object",
			"properties":           props,
			"required":             req,
			"additionalProperties": false,
		}
	}
	ann := func(readOnly, destructive bool) map[string]any {
		return map[string]any{
			"readOnlyHint":    readOnly,
			"destructiveHint": destructive,
			"openWorldHint":   false,
		}
	}
	str := func(desc string) map[string]any { return map[string]any{"type": "string", "description": desc} }
	boolProp := func(desc string) map[string]any { return map[string]any{"type": "boolean", "description": desc} }
	numProp := func(desc string) map[string]any { return map[string]any{"type": "integer", "description": desc} }
	return []map[string]any{
		{"name": "search", "description": "Search pages across all accessible Nevis workspaces.", "inputSchema": obj(map[string]any{"query": str("Search query")}, "query"), "annotations": ann(true, false)},
		{"name": "fetch", "description": "Fetch full markdown content and tasks for a Nevis page by id.", "inputSchema": obj(map[string]any{"id": str("Page id returned by search (workspaceId:pageId or pageId)")}, "id"), "annotations": ann(true, false)},
		{"name": "list_workspaces", "description": "List all Nevis workspaces accessible to your account.", "inputSchema": obj(map[string]any{}), "annotations": ann(true, false)},
		{"name": "list_pages", "description": "List all active pages and folders in a workspace.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "search_pages", "description": "Search pages by title or text content in a workspace.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "query": str("Search query")}, "workspaceId", "query"), "annotations": ann(true, false)},
		{"name": "read_page", "description": "Read a page's title, markdown content, and checklist tasks.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID")}, "workspaceId", "pageId"), "annotations": ann(true, false)},
		{"name": "create_page", "description": "Create a new page in a workspace with optional rich Nevis markdown content. STRICTLY use only Nevis-supported syntax: headings ONLY #/##/### (never #### H4-H6), **bold**, *italic*, `code`, ~~strike~~, [links](url), bullet/numbered/task (- [ ]) lists, | tables |, ```lang code blocks, ```mermaid diagrams, > [!NOTE] or :::callout bulb ... :::, :::toggle Title ... :::, :::columns / :::column (2-3 columns), and $$ math $$.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "title": str("Page title"), "content": str("Optional rich markdown body"), "parentId": str("Optional parent page/folder UUID")}, "workspaceId", "title"), "annotations": ann(false, false)},
		{"name": "append_to_page", "description": "Append rich Nevis markdown to an existing page. STRICTLY use only Nevis-supported syntax: headings ONLY #/##/### (never #### H4-H6); **bold**, *italic*, `code`, ~~strike~~, [links](url); bullet/numbered/checklist (- [ ]) lists; Markdown tables (| Col | Col |); fenced ```lang code blocks and ```mermaid diagrams; callouts (> [!NOTE] or :::callout bulb\\n...\\n:::); toggles (:::toggle Title\\n...\\n:::); 2-3 column layouts (:::columns\\n:::column\\n...\\n:::column\\n...\\n:::); blockquotes (>); horizontal rules (---); and $$ math $$.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "content": str("Rich markdown content to append")}, "workspaceId", "pageId", "content"), "annotations": ann(false, false)},
		{"name": "update_page_title", "description": "Rename an existing page.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "title": str("New page title")}, "workspaceId", "pageId", "title"), "annotations": ann(false, false)},
		{"name": "list_tasks", "description": "List all checklist tasks (including due reminders and Inbox tasks) across a workspace.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "add_task", "description": "Add a checklist task (with optional due date/time reminder) to a page or to the workspace Inbox (omit pageId for Inbox).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "text": str("Task text"), "pageId": str("Optional target page UUID (omit for Inbox)"), "due": str("Optional reminder/due date-time, e.g. 2026-12-03 or 2026-12-03T09:00")}, "workspaceId", "text"), "annotations": ann(false, false)},
		{"name": "toggle_task", "description": "Check or uncheck a checklist task inside a page.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "blockId": str("Task blockId if present"), "index": numProp("0-based task index inside the page"), "checked": boolProp("Target checked state")}, "workspaceId", "pageId", "checked"), "annotations": ann(false, false)},
		{"name": "set_task_due", "description": "Set or clear the due date/time reminder on an existing checklist task.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "blockId": str("Task blockId if present"), "index": numProp("0-based task index inside the page"), "due": str("Due date/time string (e.g. 2026-12-03T09:00) or empty string to clear")}, "workspaceId", "pageId", "due"), "annotations": ann(false, false)},
		{"name": "get_workspace_settings", "description": "Read synced workspace settings (calendar: jalali/gregorian, weekStart: sat/sun/mon).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "set_workspace_setting", "description": "Update a synced workspace setting (calendar: 'jalali'|'gregorian', or weekStart: 'sat'|'sun'|'mon').", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "key": str("Setting key: calendar or weekStart"), "value": str("Setting value")}, "workspaceId", "key", "value"), "annotations": ann(false, false)},
		{"name": "update_page_meta", "description": "Update page metadata: icon, parentId (move into folder), or kind ('doc', 'folder', 'todo', 'board').", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "icon": str("Optional emoji or icon name"), "parentId": str("Optional parent page/folder UUID (empty for root)"), "kind": str("Optional kind: doc, folder, todo, or board")}, "workspaceId", "pageId"), "annotations": ann(false, false)},
		{"name": "list_flashcards", "description": "List flashcards (extracted from toggle blocks) and their spaced-repetition schedule across a workspace.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "dueOnly": boolProp("true to return only cards due for review now")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "review_flashcard", "description": "Record a spaced-repetition flashcard review (rating: 0=Again, 1=Hard, 2=Good, 3=Easy).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "cardId": str("Flashcard UUID from list_flashcards"), "rating": numProp("Review rating: 0=Again, 1=Hard, 2=Good, 3=Easy")}, "workspaceId", "cardId", "rating"), "annotations": ann(false, false)},
		{"name": "create_flashcard", "description": "Create a new flashcard (toggle block with question and answer) inside a page.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "question": str("Front / question text"), "answer": str("Back / answer markdown")}, "workspaceId", "pageId", "question", "answer"), "annotations": ann(false, false)},
		{"name": "list_databases", "description": "List all active databases in a workspace.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "read_database", "description": "Read a database's properties (columns), select options, views, and all rows.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "databaseId": str("Database UUID")}, "workspaceId", "databaseId"), "annotations": ann(true, false)},
		{"name": "create_database", "description": "Create a new database with a title column and default table view.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "title": str("Database title"), "parentId": str("Optional parent page/folder UUID"), "titlePropertyName": str("Optional title column name (default: نام)")}, "workspaceId", "title"), "annotations": ann(false, false)},
		{"name": "add_database_property", "description": "Add a column/property to a database (types: text, number, date, select, multiSelect, relation, checkbox, url).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "databaseId": str("Database UUID"), "name": str("Column name"), "type": str("Property type: text, number, date, select, multiSelect, relation, checkbox, or url"), "targetDatabaseId": str("Target database UUID when type is relation"), "options": map[string]any{"type": "array", "description": "Optional select/multiSelect options (strings or {name, color})", "items": map[string]any{"type": "string"}}}, "workspaceId", "databaseId", "name", "type"), "annotations": ann(false, false)},
		{"name": "add_database_option", "description": "Add a select/multiSelect option to an existing database property.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "propertyId": str("Property UUID"), "name": str("Option label"), "color": str("Optional color name (default: gray)")}, "workspaceId", "propertyId", "name"), "annotations": ann(false, false)},
		{"name": "create_database_row", "description": "Add a new row to a database. Cells may be keyed by property name or property ID; select/multiSelect values may be option names or IDs.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "databaseId": str("Database UUID"), "cells": map[string]any{"type": "object", "description": "Map of property name/id -> value", "additionalProperties": true}, "body": str("Optional rich markdown body for the row page")}, "workspaceId", "databaseId"), "annotations": ann(false, false)},
		{"name": "update_database_row", "description": "Update cells on an existing database row (cells keyed by property name or ID).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "databaseId": str("Database UUID"), "rowId": str("Row UUID"), "cells": map[string]any{"type": "object", "description": "Map of property name/id -> new value", "additionalProperties": true}}, "workspaceId", "databaseId", "rowId", "cells"), "annotations": ann(false, false)},
		{"name": "trash_database_row", "description": "Move a database row to Trash (or restore with trashed: false).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "rowId": str("Row UUID"), "trashed": boolProp("true to trash, false to restore")}, "workspaceId", "rowId"), "annotations": ann(false, true)},
		{"name": "workspace_overview", "description": "Get a complete single-call overview of a workspace: settings, pages, databases, tags, open tasks, and due flashcards.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "replace_page_content", "description": "Replace the entire body of an existing page with new Nevis markdown (preserving page ID, title, tags, and links). Same strict Nevis syntax as create_page (H1-H3 only, [[Page Title]] internal links, tables, columns, toggles, callouts, mermaid).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "content": str("New markdown body")}, "workspaceId", "pageId", "content"), "annotations": ann(false, false)},
		{"name": "list_tags", "description": "List all tags in a workspace and how many pages use each tag.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "create_tag", "description": "Create a new tag in a workspace.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "name": str("Tag name"), "color": str("Optional color name (default: gray)")}, "workspaceId", "name"), "annotations": ann(false, false)},
		{"name": "tag_page", "description": "Add or remove a tag on a page.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "tagId": str("Tag UUID"), "on": boolProp("true to add tag (default), false to remove")}, "workspaceId", "pageId", "tagId"), "annotations": ann(false, false)},
		{"name": "create_database_view", "description": "Add a table or Kanban board view to an existing database.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "databaseId": str("Database UUID"), "name": str("View name"), "type": str("View type: table or board"), "groupByProperty": str("Optional select property name or ID to group board columns by")}, "workspaceId", "databaseId", "name", "type"), "annotations": ann(false, false)},
		{"name": "rename_database", "description": "Rename an existing database.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "databaseId": str("Database UUID"), "title": str("New database title")}, "workspaceId", "databaseId", "title"), "annotations": ann(false, false)},
		{"name": "trash_database", "description": "Move a database to Trash (or restore with trashed: false).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "databaseId": str("Database UUID"), "trashed": boolProp("true to trash, false to restore")}, "workspaceId", "databaseId"), "annotations": ann(false, true)},
		{"name": "trash_page", "description": "Move a page to Trash (or restore it with trashed: false).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "trashed": boolProp("true to trash, false to restore")}, "workspaceId", "pageId"), "annotations": ann(false, true)},
		{"name": "list_attachments", "description": "List file and voice/audio attachments on a page or across all pages in a workspace.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Optional page UUID to filter by")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "get_attachment", "description": "Fetch a file or voice/audio attachment by its blob SHA (returns MCP audio/image content or text so you can transcribe voice notes and append_to_page).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "blob": str("Blob SHA from list_attachments or read_page")}, "workspaceId", "blob"), "annotations": ann(true, false)},
		{"name": "get_daily_note", "description": "Find or create today's daily note (respecting the workspace's jalali/gregorian calendar setting) and return its page content.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID")}, "workspaceId"), "annotations": ann(false, false)},
		{"name": "get_page_share", "description": "Check whether a page has an active public read-only share link.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID")}, "workspaceId", "pageId"), "annotations": ann(true, false)},
		{"name": "share_page", "description": "Create or update a public read-only share link for a page (with optional password and expiry in hours).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "password": str("Optional password to protect the public link"), "expiresInHours": numProp("Optional expiration in hours (0 or omit for no expiry)")}, "workspaceId", "pageId"), "annotations": ann(false, false)},
		{"name": "unshare_page", "description": "Revoke the public share link for a page.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID")}, "workspaceId", "pageId"), "annotations": ann(false, true)},
	}
}

func formatJalaliFa(gy, gm, gd int) string {
	gdm := [12]int{0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334}
	gy2 := gy
	if gm > 2 {
		gy2++
	}
	days := 355666 + (365 * gy) + ((gy2 + 3) / 4) - ((gy2 + 99) / 100) + ((gy2 + 399) / 400) + gd + gdm[gm-1]
	jy := -1595 + (33 * (days / 12053))
	days %= 12053
	jy += 4 * (days / 1461)
	days %= 1461
	if days > 365 {
		jy += (days - 1) / 365
		days = (days - 1) % 365
	}
	var jm, jd int
	if days < 186 {
		jm = 1 + (days / 31)
		jd = 1 + (days % 31)
	} else {
		jm = 7 + ((days - 186) / 30)
		jd = 1 + ((days - 186) % 30)
	}
	fa := func(n, width int) string {
		s := fmt.Sprintf("%0*d", width, n)
		var b strings.Builder
		for _, r := range s {
			if r >= '0' && r <= '9' {
				b.WriteRune('۰' + (r - '0'))
			} else {
				b.WriteRune(r)
			}
		}
		return b.String()
	}
	return fa(jy, 1) + "/" + fa(jm, 2) + "/" + fa(jd, 2)
}
