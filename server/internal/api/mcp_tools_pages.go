package api

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/nevis-app/nevis/server/internal/auth"
	"github.com/nevis-app/nevis/server/internal/envelope"
	"github.com/nevis-app/nevis/server/internal/mcp"
	"github.com/nevis-app/nevis/server/internal/store"
)

func (s *Server) mcpSearch(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	query := strArg(args, "query")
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
				URL:     mcpPublicPageURL(ws.ID, hit.ID),
				Snippet: hit.Snippet,
			})
		}
	}
	return mcpMarshalJSON(map[string]any{"results": results}, true), nil
}

func (s *Server) mcpFetch(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	rawID := strArg(args, "id")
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
	return mcpMarshalJSON(map[string]any{
		"id":    targetWsID + ":" + detail.ID,
		"title": detail.Title,
		"text":  detail.Markdown,
		"url":   mcpPublicPageURL(targetWsID, detail.ID),
		"metadata": map[string]any{
			"workspaceId": targetWsID,
			"tasks":       detail.Tasks,
		},
	}, true), nil
}

func (s *Server) mcpListWorkspaces(ctx context.Context, p *store.Principal, _ map[string]any) (string, error) {
	list, err := s.st.Workspaces(ctx, p.AccountID)
	if err != nil {
		return "", err
	}
	b, _ := json.MarshalIndent(list, "", "  ")
	return string(b), nil
}

func (s *Server) mcpWorkspaceOverview(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpGetWorkspaceSettings(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpSetWorkspaceSetting(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpListPages(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpSearchPages(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
	return mcpMarshalJSON(hits, true), nil
}

func (s *Server) mcpReadPage(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
	return mcpMarshalJSON(detail, true), nil
}

func (s *Server) mcpCreatePage(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpAppendToPage(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpReplacePageContent(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpUpdatePageTitle(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpUpdatePageMeta(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	pageID := strArg(args, "pageId")
	if !envelope.ValidWorkspace(pageID) {
		return "", fmt.Errorf("invalid pageId")
	}
	kind, hasKind := args["kind"].(string)
	if hasKind && kind != "" && kind != "doc" && kind != "folder" && kind != "todo" && kind != "board" {
		return "", fmt.Errorf("kind must be doc, folder, todo, or board")
	}
	ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
	if err != nil {
		return "", err
	}

	// Evaluate the effective resulting entity kind before writing anything so custom icons
	// cannot be assigned to existing folders OR smuggled in alongside kind="folder".
	iconVal, hasIcon := args["icon"].(string)
	if hasIcon && strings.TrimSpace(iconVal) != "" {
		effectiveKind := ""
		if hasKind && kind != "" {
			effectiveKind = kind
		} else {
			pages, err := s.mcp.ListPages(ops, wsID)
			if err != nil {
				return "", err
			}
			for _, pg := range pages {
				if pg.ID == pageID {
					effectiveKind = pg.Kind
					break
				}
			}
		}
		if effectiveKind == "folder" {
			return "", fmt.Errorf("folders always use the standard folder icon and cannot be assigned a custom icon")
		}
	}

	hlc, err := s.nextHLC(ctx, p.AccountID)
	if err != nil {
		return "", err
	}
	pageFields := map[string]any{}
	if hasIcon {
		pageFields["icon"] = iconVal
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
	if hasKind && kind != "" {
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
}

func (s *Server) mcpTrashPage(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func buildMCPDailyNoteMarkdown(title string, jalali bool) string {
	if jalali {
		return fmt.Sprintf(
			"# %s\n\n:::callout bulb\n**تمرکز امروز:** \n:::\n\n## برنامهٔ امروز\n\n- [ ] \n- [ ] \n- [ ] \n\n## یادداشت‌ها\n\n- \n- \n\n## جمع‌بندی پایان روز\n\n- \n",
			title,
		)
	}
	return fmt.Sprintf(
		"# %s\n\n:::callout bulb\n**Today's focus:** \n:::\n\n## Today's plan\n\n- [ ] \n- [ ] \n- [ ] \n\n## Notes\n\n- \n- \n\n## End-of-day review\n\n- \n",
		title,
	)
}

func (s *Server) mcpGetDailyNote(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
	isJalali := settings.Calendar == "jalali"
	title := ymd
	if isJalali {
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
			return mcpMarshalJSON(detail, true), nil
		}
	}
	folderID := ""
	for _, pg := range pages {
		trimmed := strings.TrimSpace(pg.Title)
		if pg.Kind == "folder" && (trimmed == "یادداشت‌های روزانه" || trimmed == "Daily notes") {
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
		if isJalali {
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
		"icon":      "i:calendar",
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
	tpl := buildMCPDailyNoteMarkdown(title, isJalali)
	yjsP, err := s.mcp.EncodeAppendYjsWithLinks([]string{}, tpl, ops, wsID)
	if err == nil {
		_ = s.pushMCPOp(ctx, p.AccountID, wsID, pageID, yjsP)
	}
	return fmt.Sprintf(`{"id":%q,"title":%q,"parent":%q,"created":true}`, pageID, title, folderID), nil
}

func (s *Server) mcpListTags(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpCreateTag(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpTagPage(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) mcpGetPageShare(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
	b, _ := json.Marshal(map[string]any{
		"shared":      true,
		"token":       sh.Token,
		"url":         "/#/share/" + sh.Token,
		"hasPassword": sh.HasPassword,
		"expiresAt":   sh.ExpiresAt,
	})
	return string(b), nil
}

func (s *Server) mcpSharePage(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
	b, _ := json.Marshal(map[string]any{
		"shared":      true,
		"token":       sh.Token,
		"url":         "/#/share/" + sh.Token,
		"hasPassword": sh.HasPassword,
		"expiresAt":   sh.ExpiresAt,
	})
	return string(b), nil
}

func (s *Server) mcpUnsharePage(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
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
}

func (s *Server) loadPageOpsForMCP(ctx context.Context, p *store.Principal, wsID, pageID string, needWrite bool) ([]mcp.OpInput, error) {
	if !envelope.ValidWorkspace(pageID) {
		return nil, fmt.Errorf("invalid pageId")
	}
	ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, needWrite)
	if err != nil {
		return nil, err
	}
	page, err := s.mcp.ReadPage(ops, wsID, pageID)
	if err != nil {
		return nil, err
	}
	if page == nil {
		return nil, fmt.Errorf("page not found")
	}
	if needWrite && page.Locked {
		return nil, fmt.Errorf("page is locked")
	}
	return ops, nil
}

func intArg(args map[string]any, key string, fallback int) int {
	switch v := args[key].(type) {
	case float64:
		return int(v)
	case int:
		return v
	default:
		return fallback
	}
}

func (s *Server) mcpGetPageBlocks(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	pageID := strArg(args, "pageId")
	if !envelope.ValidWorkspace(pageID) {
		return "", fmt.Errorf("invalid pageId")
	}
	ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
	if err != nil {
		return "", err
	}
	raw, err := s.mcp.GetPageBlocks(ops, wsID, pageID)
	if err != nil {
		return "", err
	}
	if raw == nil {
		return "", fmt.Errorf("page not found")
	}
	return string(raw), nil
}

func (s *Server) mcpCreateBlock(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	pageID := strArg(args, "pageId")
	block, _ := args["block"].(map[string]any)
	if len(block) == 0 {
		return "", fmt.Errorf("block object is required")
	}
	ops, err := s.loadPageOpsForMCP(ctx, p, wsID, pageID, true)
	if err != nil {
		return "", err
	}
	res, err := s.mcp.EncodeCreateBlock(pagePayloads(ops, pageID), block, intArg(args, "index", -1), ops, wsID)
	if err != nil {
		return "", err
	}
	if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, res.Update); err != nil {
		return "", err
	}
	b, _ := json.Marshal(map[string]any{"ok": true, "blockId": res.BlockID, "index": res.Index})
	return string(b), nil
}

func (s *Server) mcpUpdateBlock(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	pageID := strArg(args, "pageId")
	blockID := strArg(args, "blockId")
	index := intArg(args, "index", -1)
	if blockID == "" && index < 0 {
		return "", fmt.Errorf("blockId or index is required")
	}
	patch, _ := args["patch"].(map[string]any)
	if len(patch) == 0 {
		return "", fmt.Errorf("patch object is required")
	}
	ops, err := s.loadPageOpsForMCP(ctx, p, wsID, pageID, true)
	if err != nil {
		return "", err
	}
	res, err := s.mcp.EncodeUpdateBlock(pagePayloads(ops, pageID), blockID, index, patch, ops, wsID)
	if err != nil {
		return "", err
	}
	if res.Update == "" {
		return "", fmt.Errorf("block not found")
	}
	if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, res.Update); err != nil {
		return "", err
	}
	b, _ := json.Marshal(map[string]any{"ok": true, "blockId": res.BlockID, "type": res.Type})
	return string(b), nil
}

func (s *Server) mcpCreatePageLink(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	pageID := strArg(args, "pageId")
	targetPageID := strArg(args, "targetPageId")
	if !envelope.ValidWorkspace(targetPageID) {
		return "", fmt.Errorf("invalid targetPageId")
	}
	ops, err := s.loadPageOpsForMCP(ctx, p, wsID, pageID, true)
	if err != nil {
		return "", err
	}
	res, err := s.mcp.EncodeCreatePageLink(
		pagePayloads(ops, pageID),
		targetPageID,
		strArg(args, "label"),
		strArg(args, "blockId"),
		intArg(args, "index", -1),
		ops,
		wsID,
	)
	if err != nil {
		return "", err
	}
	if res.Update == "" {
		return "", fmt.Errorf("target block not found")
	}
	if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, res.Update); err != nil {
		return "", err
	}
	b, _ := json.Marshal(map[string]any{
		"ok":           true,
		"pageId":       pageID,
		"targetPageId": res.TargetPageID,
		"label":        res.Label,
		"blockId":      res.BlockID,
	})
	return string(b), nil
}

func (s *Server) mcpGetPageLinks(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	pageID := strArg(args, "pageId")
	if !envelope.ValidWorkspace(pageID) {
		return "", fmt.Errorf("invalid pageId")
	}
	ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
	if err != nil {
		return "", err
	}
	raw, err := s.mcp.GetPageLinks(ops, wsID, pageID)
	if err != nil {
		return "", err
	}
	if raw == nil {
		return "", fmt.Errorf("page not found")
	}
	return string(raw), nil
}

func (s *Server) mcpGetPageBacklinks(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	pageID := strArg(args, "pageId")
	if !envelope.ValidWorkspace(pageID) {
		return "", fmt.Errorf("invalid pageId")
	}
	ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
	if err != nil {
		return "", err
	}
	raw, err := s.mcp.GetPageBacklinks(ops, wsID, pageID)
	if err != nil {
		return "", err
	}
	if raw == nil {
		return "", fmt.Errorf("page not found")
	}
	return string(raw), nil
}
