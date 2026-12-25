package api

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/nevis-app/nevis/server/internal/auth"
	"github.com/nevis-app/nevis/server/internal/envelope"
	"github.com/nevis-app/nevis/server/internal/mcp"
	"github.com/nevis-app/nevis/server/internal/store"
)

func (s *Server) mcpListTasks(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
	if err != nil {
		return "", err
	}
	filter := mcp.TaskFilter{PageID: strArg(args, "pageId"), Status: strArg(args, "status"), Due: strArg(args, "due"), Today: strArg(args, "today")}
	switch filter.Status {
	case "", "all", "open", "done":
	default:
		return "", fmt.Errorf("status must be all, open or done")
	}
	switch filter.Due {
	case "", "overdue", "today", "week", "none":
	default:
		return "", fmt.Errorf("due must be overdue, today, week or none")
	}
	if filter.Today == "" {
		filter.Today = s.Now().UTC().Format(time.DateOnly)
	} else if _, err := time.Parse(time.DateOnly, filter.Today); err != nil {
		return "", fmt.Errorf("today must be a date like 2026-12-03")
	}
	tasks, err := s.mcp.ListTasks(ops, wsID, filter)
	if err != nil {
		return "", err
	}
	b, _ := json.MarshalIndent(tasks, "", "  ")
	return string(b), nil
}

func (s *Server) mcpToggleTask(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	pageID := strArg(args, "pageId")
	blockID := strArg(args, "blockId")
	checked, _ := args["checked"].(bool)
	idxFloat, _ := args["index"].(float64)
	index := int(idxFloat)
	ops, err := s.loadPageOpsForMCP(ctx, p, wsID, pageID, true)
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
	if err := s.pushPageEdit(ctx, p, wsID, pageID, ops, yjsP, false); err != nil {
		return "", err
	}
	return `{"ok":true}`, nil
}

func (s *Server) mcpAddTask(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
	} else if ops, err = s.loadPageOpsForMCP(ctx, p, wsID, pageID, true); err != nil {
		return "", err
	}
	yjsP, err := s.mcp.EncodeAppendTask(pagePayloads(ops, pageID), text, due)
	if err != nil {
		return "", err
	}
	if err := s.pushPageEdit(ctx, p, wsID, pageID, ops, yjsP, false); err != nil {
		return "", err
	}
	out, _ := json.Marshal(map[string]any{"ok": true, "pageId": pageID, "due": due})
	return string(out), nil
}

func (s *Server) mcpSetTaskDue(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	pageID := strArg(args, "pageId")
	blockID := strArg(args, "blockId")
	due := strings.TrimSpace(strArg(args, "due"))
	idxFloat, _ := args["index"].(float64)
	index := int(idxFloat)
	ops, err := s.loadPageOpsForMCP(ctx, p, wsID, pageID, true)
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
	if err := s.pushPageEdit(ctx, p, wsID, pageID, ops, yjsP, false); err != nil {
		return "", err
	}
	return `{"ok":true}`, nil
}

func (s *Server) mcpListFlashcards(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	dueOnly, _ := args["dueOnly"].(bool)
	ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
	if err != nil {
		return "", err
	}
	status := strArg(args, "status")
	switch status {
	case "", "all", "new", "due", "learned":
	default:
		return "", fmt.Errorf("status must be all, new, due or learned")
	}
	cards, _, err := s.mcp.QueryFlashcards(ops, wsID, s.Now().UnixMilli(), mcp.FlashcardFilter{
		PageID: strArg(args, "pageId"), FolderID: strArg(args, "folderId"), TagID: strArg(args, "tagId"), Query: strArg(args, "query"),
		Status: status, DueOnly: dueOnly, Limit: intArg(args, "limit", 0), Offset: intArg(args, "offset", 0),
	})
	if err != nil {
		return "", err
	}
	b, _ := json.MarshalIndent(cards, "", "  ")
	return string(b), nil
}

func (s *Server) mcpReviewFlashcard(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpCreateFlashcard(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpListDatabases(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpReadDatabase(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpCreateDatabase(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpAddDatabaseProperty(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpAddDatabaseOption(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpCreateDatabaseRow(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpUpdateDatabaseRow(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpTrashDatabaseRow(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpCreateDatabaseView(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpRenameDatabase(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpTrashDatabase(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpListAttachments(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
