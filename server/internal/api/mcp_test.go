package api

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestRemoteMCPAndOAuthFlow(t *testing.T) {
	m := newM4(t)
	ownerTok := m.signup(t, "mcpowner", "laptop").body["token"].(string)
	otherTok := m.signup(t, "mcpother", "phone").body["token"].(string)
	wsID := m.do(t, "POST", "/v1/ws", map[string]any{"name": "AI Notes"}, bearer(ownerTok)).body["id"].(string)

	// 1. Unauthenticated /mcp returns 401 + WWW-Authenticate metadata
	req401 := httptest.NewRequest("POST", "/mcp", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"initialize"}`))
	w401 := httptest.NewRecorder()
	m.srv.Config.Handler.ServeHTTP(w401, req401)
	if w401.Code != 401 || !strings.Contains(w401.Header().Get("WWW-Authenticate"), "oauth-protected-resource") {
		t.Fatalf("expected 401 with WWW-Authenticate, got %d %q", w401.Code, w401.Header().Get("WWW-Authenticate"))
	}

	// 2. OAuth discovery + Dynamic Client Registration + PKCE S256
	reg := m.do(t, "POST", "/oauth/register", map[string]any{
		"client_name":   "ChatGPT",
		"redirect_uris": []string{"https://chatgpt.com/connector_platform_oauth_redirect"},
	}, nil)
	if reg.code != 201 {
		t.Fatalf("register = %d %v", reg.code, reg.body)
	}
	clientID := reg.body["client_id"].(string)

	verifier := "test-pkce-verifier-0123456789abcdef"
	sum := sha256.Sum256([]byte(verifier))
	challenge := base64.RawURLEncoding.EncodeToString(sum[:])

	form := url.Values{
		"client_id":      {clientID},
		"redirect_uri":   {"https://chatgpt.com/connector_platform_oauth_redirect"},
		"state":          {"st123"},
		"code_challenge": {challenge},
		"scope":          {"mcp:read mcp:write"},
		"action":         {"allow"},
		"username":       {"mcpowner"},
		"password":       {"correct horse battery"},
	}
	authReq := httptest.NewRequest("POST", "/oauth/authorize", strings.NewReader(form.Encode()))
	authReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	authW := httptest.NewRecorder()
	m.srv.Config.Handler.ServeHTTP(authW, authReq)
	if authW.Code != http.StatusFound {
		t.Fatalf("authorize = %d", authW.Code)
	}
	loc, _ := url.Parse(authW.Header().Get("Location"))
	code := loc.Query().Get("code")
	if code == "" || loc.Query().Get("state") != "st123" {
		t.Fatalf("unexpected redirect %q", authW.Header().Get("Location"))
	}

	tokForm := url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"client_id":     {clientID},
		"redirect_uri":  {"https://chatgpt.com/connector_platform_oauth_redirect"},
		"code_verifier": {verifier},
	}
	tokReq := httptest.NewRequest("POST", "/oauth/token", strings.NewReader(tokForm.Encode()))
	tokReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	tokW := httptest.NewRecorder()
	m.srv.Config.Handler.ServeHTTP(tokW, tokReq)
	if tokW.Code != 200 {
		t.Fatalf("token = %d %s", tokW.Code, tokW.Body.String())
	}
	var tokJSON map[string]any
	_ = json.Unmarshal(tokW.Body.Bytes(), &tokJSON)
	oauthAccess := tokJSON["access_token"].(string)

	// 3. Personal MCP Token CRUD
	createdTok := m.do(t, "POST", "/v1/mcp/tokens", map[string]any{"name": "Claude"}, bearer(ownerTok))
	if createdTok.code != 201 {
		t.Fatalf("create mcp token = %d %v", createdTok.code, createdTok.body)
	}
	personalToken := createdTok.body["token"].(string)
	personalID := createdTok.body["id"].(string)

	callMCP := func(tok string, id int, method string, params any) map[string]any {
		body, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": id, "method": method, "params": params})
		req := httptest.NewRequest("POST", "/mcp", strings.NewReader(string(body)))
		req.Header.Set("Authorization", "Bearer "+tok)
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		m.srv.Config.Handler.ServeHTTP(w, req)
		if w.Code != 200 {
			t.Fatalf("mcp %s = %d %s", method, w.Code, w.Body.String())
		}
		var out map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &out)
		return out
	}

	// Initialize + list tools via OAuth token
	initRes := callMCP(oauthAccess, 1, "initialize", map[string]any{})
	if initRes["result"] == nil {
		t.Fatalf("initRes = %v", initRes)
	}
	toolsRes := callMCP(oauthAccess, 2, "tools/list", map[string]any{})
	tools := toolsRes["result"].(map[string]any)["tools"].([]any)
	if len(tools) < 10 {
		t.Fatalf("expected >=10 tools, got %d", len(tools))
	}
	seenTools := map[string]bool{}
	for _, rawTool := range tools {
		tool := rawTool.(map[string]any)
		name := tool["name"].(string)
		seenTools[name] = true
		schema := tool["inputSchema"].(map[string]any)
		req, ok := schema["required"].([]any)
		if !ok || req == nil {
			t.Fatalf("tool %s has nil or invalid required field: %#v", name, schema["required"])
		}
		if tool["annotations"] == nil {
			t.Fatalf("tool %s missing annotations", name)
		}
	}
	if !seenTools["search"] || !seenTools["fetch"] {
		t.Fatalf("expected search and fetch tools in tools/list, got %v", seenTools)
	}

	// Create page via Personal Token
	createRes := callMCP(personalToken, 3, "tools/call", map[string]any{
		"name": "create_page",
		"arguments": map[string]any{
			"workspaceId": wsID,
			"title":       "یادداشت هوش مصنوعی",
			"content":     "# برنامه\n- [ ] تست تسک",
		},
	})
	txt := createRes["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	var createdPage map[string]any
	_ = json.Unmarshal([]byte(txt), &createdPage)
	pageID := createdPage["id"].(string)

	// Toggle task + read page
	_ = callMCP(oauthAccess, 4, "tools/call", map[string]any{
		"name": "toggle_task",
		"arguments": map[string]any{
			"workspaceId": wsID,
			"pageId":      pageID,
			"index":       0,
			"checked":     true,
		},
	})
	readRes := callMCP(oauthAccess, 5, "tools/call", map[string]any{
		"name": "read_page",
		"arguments": map[string]any{
			"workspaceId": wsID,
			"pageId":      pageID,
		},
	})
	readText := readRes["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	if !strings.Contains(readText, "[x] تست تسک") {
		t.Fatalf("expected checked Persian task in read_page, got %s", readText)
	}

	// ChatGPT Connector search + fetch tools
	searchRes := callMCP(oauthAccess, 50, "tools/call", map[string]any{
		"name":      "search",
		"arguments": map[string]any{"query": "هوش مصنوعی"},
	})
	searchText := searchRes["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	if !strings.Contains(searchText, wsID+":"+pageID) {
		t.Fatalf("expected workspaceId:pageId in search result, got %s", searchText)
	}
	fetchRes := callMCP(oauthAccess, 51, "tools/call", map[string]any{
		"name":      "fetch",
		"arguments": map[string]any{"id": wsID + ":" + pageID},
	})
	fetchText := fetchRes["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	if !strings.Contains(fetchText, "[x] تست تسک") {
		t.Fatalf("expected checked task in fetch result, got %s", fetchText)
	}

	// Workspace settings
	setCalRes := callMCP(oauthAccess, 52, "tools/call", map[string]any{
		"name":      "set_workspace_setting",
		"arguments": map[string]any{"workspaceId": wsID, "key": "calendar", "value": "gregorian"},
	})
	if setCalRes["result"].(map[string]any)["isError"] == true {
		t.Fatalf("set_workspace_setting failed: %v", setCalRes)
	}
	getSetRes := callMCP(oauthAccess, 53, "tools/call", map[string]any{
		"name":      "get_workspace_settings",
		"arguments": map[string]any{"workspaceId": wsID},
	})
	getSetText := getSetRes["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	if !strings.Contains(getSetText, `"gregorian"`) {
		t.Fatalf("expected gregorian in workspace settings, got %s", getSetText)
	}

	// Add Inbox task with due reminder + set_task_due
	addTaskRes := callMCP(oauthAccess, 54, "tools/call", map[string]any{
		"name":      "add_task",
		"arguments": map[string]any{"workspaceId": wsID, "text": "مرور جزوه JDBC", "due": "2026-12-05T09:00"},
	})
	if addTaskRes["result"].(map[string]any)["isError"] == true {
		t.Fatalf("add_task failed: %v", addTaskRes)
	}
	tasksRes := callMCP(oauthAccess, 55, "tools/call", map[string]any{
		"name":      "list_tasks",
		"arguments": map[string]any{"workspaceId": wsID},
	})
	tasksText := tasksRes["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	if !strings.Contains(tasksText, "2026-12-05T09:00") || !strings.Contains(tasksText, `"isInbox": true`) {
		t.Fatalf("expected Inbox task with due in list_tasks, got %s", tasksText)
	}

	// Flashcards: create, list, review
	createCardRes := callMCP(oauthAccess, 56, "tools/call", map[string]any{
		"name":      "create_flashcard",
		"arguments": map[string]any{"workspaceId": wsID, "pageId": pageID, "question": "PreparedStatement چیست؟", "answer": "برای جلوگیری از SQL Injection استفاده می‌شود."},
	})
	if createCardRes["result"].(map[string]any)["isError"] == true {
		t.Fatalf("create_flashcard failed: %v", createCardRes)
	}
	listCardsRes := callMCP(oauthAccess, 57, "tools/call", map[string]any{
		"name":      "list_flashcards",
		"arguments": map[string]any{"workspaceId": wsID, "dueOnly": true},
	})
	cardsText := listCardsRes["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	var cards []map[string]any
	_ = json.Unmarshal([]byte(cardsText), &cards)
	if len(cards) != 1 {
		t.Fatalf("expected 1 flashcard, got %s", cardsText)
	}
	cardID := cards[0]["cardId"].(string)
	revCardRes := callMCP(oauthAccess, 58, "tools/call", map[string]any{
		"name":      "review_flashcard",
		"arguments": map[string]any{"workspaceId": wsID, "cardId": cardID, "rating": 2},
	})
	if revCardRes["result"].(map[string]any)["isError"] == true {
		t.Fatalf("review_flashcard failed: %v", revCardRes)
	}
	listDueAfter := callMCP(oauthAccess, 59, "tools/call", map[string]any{
		"name":      "list_flashcards",
		"arguments": map[string]any{"workspaceId": wsID, "dueOnly": true},
	})
	dueAfterText := listDueAfter["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	if strings.TrimSpace(dueAfterText) != "[]" {
		t.Fatalf("expected 0 due flashcards after Good review, got %s", dueAfterText)
	}

	// Databases: create_database, add_database_property, create_database_row, update_database_row, read_database, list_databases
	createDBRes := callMCP(oauthAccess, 60, "tools/call", map[string]any{
		"name":      "create_database",
		"arguments": map[string]any{"workspaceId": wsID, "title": "دانشجویان", "titlePropertyName": "نام"},
	})
	var dbCreated map[string]any
	_ = json.Unmarshal([]byte(createDBRes["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)), &dbCreated)
	dbID := dbCreated["databaseId"].(string)

	_ = callMCP(oauthAccess, 61, "tools/call", map[string]any{
		"name":      "add_database_property",
		"arguments": map[string]any{"workspaceId": wsID, "databaseId": dbID, "name": "وضعیت", "type": "select", "options": []string{"در حال تحصیل", "فارغ‌التحصیل"}},
	})
	_ = callMCP(oauthAccess, 62, "tools/call", map[string]any{
		"name":      "add_database_property",
		"arguments": map[string]any{"workspaceId": wsID, "databaseId": dbID, "name": "نمره", "type": "number"},
	})
	createRowRes := callMCP(oauthAccess, 63, "tools/call", map[string]any{
		"name": "create_database_row",
		"arguments": map[string]any{
			"workspaceId": wsID,
			"databaseId":  dbID,
			"cells":       map[string]any{"نام": "علی رضایی", "وضعیت": "در حال تحصیل", "نمره": 18.5},
		},
	})
	var rowCreated map[string]any
	_ = json.Unmarshal([]byte(createRowRes["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)), &rowCreated)
	rowID := rowCreated["rowId"].(string)

	_ = callMCP(oauthAccess, 64, "tools/call", map[string]any{
		"name": "update_database_row",
		"arguments": map[string]any{
			"workspaceId": wsID,
			"databaseId":  dbID,
			"rowId":       rowID,
			"cells":       map[string]any{"نمره": 19.75},
		},
	})
	readDBRes := callMCP(oauthAccess, 65, "tools/call", map[string]any{
		"name":      "read_database",
		"arguments": map[string]any{"workspaceId": wsID, "databaseId": dbID},
	})
	readDBText := readDBRes["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	if !strings.Contains(readDBText, "علی رضایی") || !strings.Contains(readDBText, "19.75") || !strings.Contains(readDBText, "در حال تحصیل") {
		t.Fatalf("unexpected read_database output: %s", readDBText)
	}

	// Board view + rename_database
	boardRes := callMCP(oauthAccess, 66, "tools/call", map[string]any{
		"name":      "create_database_view",
		"arguments": map[string]any{"workspaceId": wsID, "databaseId": dbID, "name": "بورد وضعیت", "type": "board", "groupByProperty": "وضعیت"},
	})
	if boardRes["result"].(map[string]any)["isError"] == true {
		t.Fatalf("create_database_view failed: %v", boardRes)
	}

	// Tags + replace_page_content with [[pageLink]] + workspace_overview
	tagRes := callMCP(oauthAccess, 67, "tools/call", map[string]any{
		"name":      "create_tag",
		"arguments": map[string]any{"workspaceId": wsID, "name": "آموزش", "color": "teal"},
	})
	var tagObj map[string]any
	_ = json.Unmarshal([]byte(tagRes["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)), &tagObj)
	tagID := tagObj["tagId"].(string)
	_ = callMCP(oauthAccess, 68, "tools/call", map[string]any{
		"name":      "tag_page",
		"arguments": map[string]any{"workspaceId": wsID, "pageId": pageID, "tagId": tagID},
	})

	otherPageRes := callMCP(oauthAccess, 69, "tools/call", map[string]any{
		"name":      "create_page",
		"arguments": map[string]any{"workspaceId": wsID, "title": "صفحه مقصد", "content": "لینک به [[یادداشت هوش مصنوعی]]"},
	})
	var otherPage map[string]any
	_ = json.Unmarshal([]byte(otherPageRes["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)), &otherPage)
	otherPageID := otherPage["id"].(string)

	_ = callMCP(oauthAccess, 70, "tools/call", map[string]any{
		"name":      "replace_page_content",
		"arguments": map[string]any{"workspaceId": wsID, "pageId": otherPageID, "content": "# جایگزین\nارجاع به [[یادداشت هوش مصنوعی]]"},
	})
	readOther := callMCP(oauthAccess, 71, "tools/call", map[string]any{
		"name":      "read_page",
		"arguments": map[string]any{"workspaceId": wsID, "pageId": otherPageID},
	})
	readOtherText := readOther["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	if !strings.Contains(readOtherText, "[[یادداشت هوش مصنوعی]]") || !strings.Contains(readOtherText, "# جایگزین") {
		t.Fatalf("unexpected replace_page_content output: %s", readOtherText)
	}

	overviewRes := callMCP(oauthAccess, 72, "tools/call", map[string]any{
		"name":      "workspace_overview",
		"arguments": map[string]any{"workspaceId": wsID},
	})
	overviewText := overviewRes["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	if !strings.Contains(overviewText, `"totalDatabases":1`) || !strings.Contains(overviewText, `"آموزش"`) {
		t.Fatalf("unexpected workspace_overview: %s", overviewText)
	}

	// Stranger gets ACCESS_DENIED
	otherMCPTok := m.do(t, "POST", "/v1/mcp/tokens", map[string]any{"name": "Stranger"}, bearer(otherTok)).body["token"].(string)
	deniedRes := callMCP(otherMCPTok, 6, "tools/call", map[string]any{
		"name":      "list_pages",
		"arguments": map[string]any{"workspaceId": wsID},
	})
	if deniedRes["result"].(map[string]any)["isError"] != true {
		t.Fatalf("expected isError for stranger, got %v", deniedRes)
	}

	// Revoke personal token -> 401
	if r := m.do(t, "DELETE", "/v1/mcp/tokens/"+personalID, nil, bearer(ownerTok)); r.code != 200 {
		t.Fatalf("revoke = %d", r.code)
	}
	revReq := httptest.NewRequest("POST", "/mcp", strings.NewReader(`{"jsonrpc":"2.0","id":7,"method":"tools/list"}`))
	revReq.Header.Set("Authorization", "Bearer "+personalToken)
	revW := httptest.NewRecorder()
	m.srv.Config.Handler.ServeHTTP(revW, revReq)
	if revW.Code != 401 {
		t.Fatalf("expected 401 after revoke, got %d", revW.Code)
	}
}

func TestMCPToolRegistryMatchesSchemas(t *testing.T) {
	schemas := mcpToolSchemas()
	schemaNames := make(map[string]bool, len(schemas))
	for _, s := range schemas {
		name, _ := s["name"].(string)
		if name == "" {
			t.Fatalf("found schema with empty name: %#v", s)
		}
		if schemaNames[name] {
			t.Fatalf("duplicate schema definition for tool %q", name)
		}
		schemaNames[name] = true
		if name == "get_attachment" {
			continue // dispatched via structured attachment response path
		}
		if _, ok := mcpToolRegistry[name]; !ok {
			t.Fatalf("tool %q is declared in mcpToolSchemas() but missing from mcpToolRegistry", name)
		}
	}
	for name := range mcpToolRegistry {
		if !schemaNames[name] {
			t.Fatalf("tool %q is registered in mcpToolRegistry but missing from mcpToolSchemas()", name)
		}
	}
}

func TestMCPDailyNoteRichTemplate(t *testing.T) {
	m := newM4(t)
	ownerTok := m.signup(t, "dailyowner", "laptop").body["token"].(string)
	wsID := m.do(t, "POST", "/v1/ws", map[string]any{"name": "Daily"}, bearer(ownerTok)).body["id"].(string)
	mcpTok := m.do(t, "POST", "/v1/mcp/tokens", map[string]any{"name": "DailyAgent"}, bearer(ownerTok)).body["token"].(string)

	callTool := func(id int, name string, args map[string]any) string {
		body, _ := json.Marshal(map[string]any{
			"jsonrpc": "2.0",
			"id":      id,
			"method":  "tools/call",
			"params":  map[string]any{"name": name, "arguments": args},
		})
		req := httptest.NewRequest("POST", "/mcp", strings.NewReader(string(body)))
		req.Header.Set("Authorization", "Bearer "+mcpTok)
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		m.srv.Config.Handler.ServeHTTP(w, req)
		if w.Code != 200 {
			t.Fatalf("mcp %s = %d %s", name, w.Code, w.Body.String())
		}
		var resp map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &resp)
		res := resp["result"].(map[string]any)
		if res["isError"] == true {
			t.Fatalf("tool %s returned error: %v", name, res)
		}
		return res["content"].([]any)[0].(map[string]any)["text"].(string)
	}

	createdRaw := callTool(1, "get_daily_note", map[string]any{"workspaceId": wsID})
	var created map[string]any
	if err := json.Unmarshal([]byte(createdRaw), &created); err != nil {
		t.Fatalf("unmarshal get_daily_note: %v (%s)", err, createdRaw)
	}
	if created["created"] != true {
		t.Fatalf("expected created=true on first get_daily_note, got %v", created)
	}
	readBack := callTool(2, "get_daily_note", map[string]any{"workspaceId": wsID})
	for _, want := range []string{"تمرکز امروز", "برنامهٔ امروز", "یادداشت‌ها", "جمع‌بندی پایان روز"} {
		if !strings.Contains(readBack, want) {
			t.Fatalf("expected %q in daily note markdown, got %s", want, readBack)
		}
	}
}

func TestMCPStructuredBlocksGenericsAndLinks(t *testing.T) {
	m := newM4(t)
	ownerTok := m.signup(t, "blockowner", "laptop").body["token"].(string)
	wsID := m.do(t, "POST", "/v1/ws", map[string]any{"name": "JavaNotes"}, bearer(ownerTok)).body["id"].(string)
	mcpTok := m.do(t, "POST", "/v1/mcp/tokens", map[string]any{"name": "JavaAgent"}, bearer(ownerTok)).body["token"].(string)

	callTool := func(id int, name string, args map[string]any) string {
		body, _ := json.Marshal(map[string]any{
			"jsonrpc": "2.0",
			"id":      id,
			"method":  "tools/call",
			"params":  map[string]any{"name": name, "arguments": args},
		})
		req := httptest.NewRequest("POST", "/mcp", strings.NewReader(string(body)))
		req.Header.Set("Authorization", "Bearer "+mcpTok)
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		m.srv.Config.Handler.ServeHTTP(w, req)
		if w.Code != 200 {
			t.Fatalf("mcp %s = %d %s", name, w.Code, w.Body.String())
		}
		var resp map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &resp)
		res := resp["result"].(map[string]any)
		if res["isError"] == true {
			t.Fatalf("tool %s returned error: %v", name, res)
		}
		return res["content"].([]any)[0].(map[string]any)["text"].(string)
	}

	// Create target session page first
	session1Raw := callTool(1, "create_page", map[string]any{
		"workspaceId": wsID,
		"title":       "جلسهٔ اول: نصب و راه‌اندازی درایور JDBC",
		"content":     "```java\nList<Student> students = new ArrayList<>();\n```",
	})
	var session1 map[string]any
	_ = json.Unmarshal([]byte(session1Raw), &session1)
	session1ID := session1["id"].(string)

	// Verify Java generics survive Markdown round-trip without <Student> stripping
	readS1 := callTool(2, "read_page", map[string]any{"workspaceId": wsID, "pageId": session1ID})
	if !strings.Contains(readS1, "List<Student> students = new ArrayList<>();") {
		t.Fatalf("expected verbatim generics in read_page, got %s", readS1)
	}

	// Create overview page with both URL link, wiki link, and structured blocks
	extURL := "https://nevis.manaz.pro/?ws=" + wsID + "&page=" + session1ID
	overviewRaw := callTool(3, "create_page", map[string]any{
		"workspaceId": wsID,
		"title":       "سرفصل جاوا",
		"content":     "ببینید: [جلسه اول](" + extURL + ") و [[جلسهٔ اول: نصب و راهاندازی درایور JDBC]]",
	})
	var overview map[string]any
	_ = json.Unmarshal([]byte(overviewRaw), &overview)
	overviewID := overview["id"].(string)

	readOv := callTool(4, "read_page", map[string]any{"workspaceId": wsID, "pageId": overviewID})
	if !strings.Contains(readOv, "[جلسه اول]("+extURL+")") {
		t.Fatalf("expected markdown link with URL preserved on read_page, got %s", readOv)
	}

	// Create structured Java code block with generics & update it via update_block
	createdCodeRaw := callTool(5, "create_block", map[string]any{
		"workspaceId": wsID,
		"pageId":      overviewID,
		"block": map[string]any{
			"type":     "code",
			"language": "java",
			"content":  "Map<String, List<Student>> byName = new HashMap<>();",
		},
	})
	var createdCode map[string]any
	_ = json.Unmarshal([]byte(createdCodeRaw), &createdCode)
	codeBlockID := createdCode["blockId"].(string)
	if codeBlockID == "" {
		t.Fatalf("expected non-empty blockId from create_block, got %s", createdCodeRaw)
	}

	_ = callTool(6, "update_block", map[string]any{
		"workspaceId": wsID,
		"pageId":      overviewID,
		"blockId":     codeBlockID,
		"patch": map[string]any{
			"content": "List<Student> students = new ArrayList<>();\n// updated",
		},
	})

	// Explicit create_page_link tool
	_ = callTool(7, "create_page_link", map[string]any{
		"workspaceId":  wsID,
		"pageId":       overviewID,
		"targetPageId": session1ID,
		"label":        "لینک مستقیم جلسه اول",
	})

	// Verify get_page_blocks returns exact generics + structured pageLink
	blocksRaw := callTool(8, "get_page_blocks", map[string]any{"workspaceId": wsID, "pageId": overviewID})
	if !strings.Contains(blocksRaw, "List<Student> students = new ArrayList<>();") {
		t.Fatalf("expected updated verbatim generics in get_page_blocks, got %s", blocksRaw)
	}
	if !strings.Contains(blocksRaw, `"targetPageId": "`+session1ID+`"`) && !strings.Contains(blocksRaw, `"targetPageId":"`+session1ID+`"`) {
		t.Fatalf("expected structured pageLink targetPageId in get_page_blocks, got %s", blocksRaw)
	}

	// Verify get_page_links and get_page_backlinks
	linksRaw := callTool(9, "get_page_links", map[string]any{"workspaceId": wsID, "pageId": overviewID})
	if !strings.Contains(linksRaw, `"targetExists": true`) && !strings.Contains(linksRaw, `"targetExists":true`) {
		t.Fatalf("expected resolved targetExists in get_page_links, got %s", linksRaw)
	}
	if !strings.Contains(linksRaw, extURL) {
		t.Fatalf("expected external URL in get_page_links, got %s", linksRaw)
	}

	backlinksRaw := callTool(10, "get_page_backlinks", map[string]any{"workspaceId": wsID, "pageId": session1ID})
	if !strings.Contains(backlinksRaw, overviewID) || !strings.Contains(backlinksRaw, "سرفصل جاوا") {
		t.Fatalf("expected backlink from overview page in get_page_backlinks, got %s", backlinksRaw)
	}
}

func TestMCPFlashcardOrganization(t *testing.T) {
	m := newM4(t)
	ownerTok := m.signup(t, "cardowner", "laptop").body["token"].(string)
	wsID := m.do(t, "POST", "/v1/ws", map[string]any{"name": "Study"}, bearer(ownerTok)).body["id"].(string)
	mcpTok := m.do(t, "POST", "/v1/mcp/tokens", map[string]any{"name": "CardAgent"}, bearer(ownerTok)).body["token"].(string)

	call := func(id int, name string, args map[string]any) (string, bool) {
		body, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": id, "method": "tools/call", "params": map[string]any{"name": name, "arguments": args}})
		req := httptest.NewRequest("POST", "/mcp", strings.NewReader(string(body)))
		req.Header.Set("Authorization", "Bearer "+mcpTok)
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		m.srv.Config.Handler.ServeHTTP(w, req)
		if w.Code != 200 {
			t.Fatalf("mcp %s = %d %s", name, w.Code, w.Body.String())
		}
		var resp map[string]any
		_ = json.Unmarshal(w.Body.Bytes(), &resp)
		res := resp["result"].(map[string]any)
		return res["content"].([]any)[0].(map[string]any)["text"].(string), res["isError"] == true
	}
	must := func(id int, name string, args map[string]any) map[string]any {
		text, isErr := call(id, name, args)
		if isErr {
			t.Fatalf("%s failed: %s", name, text)
		}
		var out map[string]any
		_ = json.Unmarshal([]byte(text), &out)
		return out
	}
	list := func(id int, args map[string]any) []map[string]any {
		args["workspaceId"] = wsID
		text, isErr := call(id, "list_flashcards", args)
		if isErr {
			t.Fatalf("list_flashcards failed: %s", text)
		}
		var out []map[string]any
		_ = json.Unmarshal([]byte(text), &out)
		return out
	}

	// a folder with a deck inside, made by create_flashcards with newDeckTitle
	folder := must(1, "create_page", map[string]any{"workspaceId": wsID, "title": "Java"})
	folderID := folder["id"].(string)
	must(2, "update_page_meta", map[string]any{"workspaceId": wsID, "pageId": folderID, "kind": "folder"})
	made := must(3, "create_flashcards", map[string]any{"workspaceId": wsID, "newDeckTitle": "Collections", "parentId": folderID, "cards": []any{
		map[string]any{"question": "What is a List?", "answer": "An **ordered** collection."},
		map[string]any{"question": "What is a Set?", "answer": "A collection with no duplicates."},
		map[string]any{"question": "What is a List?", "answer": "duplicate in the same call"},
		map[string]any{"question": "هش‌مپ چیست؟", "answer": "نگاشت کلید به مقدار."},
	}})
	deckA := made["deckId"].(string)
	if made["deckCreated"] != true || len(made["added"].([]any)) != 3 || len(made["skipped"].([]any)) != 1 {
		t.Fatalf("create_flashcards report: %v", made)
	}
	other := must(4, "create_flashcards", map[string]any{"workspaceId": wsID, "newDeckTitle": "Spring", "cards": []any{
		map[string]any{"question": "What is a bean?", "answer": "An object that Spring manages."},
	}})
	deckB := other["deckId"].(string)

	// exactly one of pageId / newDeckTitle
	if _, isErr := call(5, "create_flashcards", map[string]any{"workspaceId": wsID, "cards": []any{map[string]any{"question": "q", "answer": "a"}}}); !isErr {
		t.Fatalf("create_flashcards without a deck must fail")
	}

	// decks, filtered by folder
	text, _ := call(6, "list_flashcard_decks", map[string]any{"workspaceId": wsID})
	var decks []map[string]any
	_ = json.Unmarshal([]byte(text), &decks)
	if len(decks) != 2 {
		t.Fatalf("expected 2 decks, got %s", text)
	}
	text, _ = call(7, "list_flashcard_decks", map[string]any{"workspaceId": wsID, "folderId": folderID})
	decks = nil
	_ = json.Unmarshal([]byte(text), &decks)
	if len(decks) != 1 || decks[0]["deckId"] != deckA || decks[0]["total"].(float64) != 3 || decks[0]["new"].(float64) != 3 {
		t.Fatalf("expected the Collections deck in the folder, got %s", text)
	}
	if path := decks[0]["folder"].([]any); len(path) != 1 || path[0].(map[string]any)["id"] != folderID {
		t.Fatalf("expected folder path [Java], got %v", decks[0]["folder"])
	}

	// list filters: folder, deck, query, status, paging
	if got := list(8, map[string]any{"folderId": folderID}); len(got) != 3 {
		t.Fatalf("folder filter: %v", got)
	}
	if got := list(9, map[string]any{"pageId": deckB}); len(got) != 1 {
		t.Fatalf("deck filter: %v", got)
	}
	setCards := list(10, map[string]any{"query": "duplicates"})
	if len(setCards) != 1 || setCards[0]["question"] != "What is a Set?" {
		t.Fatalf("query filter: %v", setCards)
	}
	if got := list(11, map[string]any{"limit": 2, "offset": 2}); len(got) != 2 {
		t.Fatalf("paging: %v", got)
	}
	setID := setCards[0]["cardId"].(string)
	must(12, "review_flashcard", map[string]any{"workspaceId": wsID, "cardId": setID, "rating": 2})
	if got := list(13, map[string]any{"status": "learned"}); len(got) != 1 || got[0]["cardId"] != setID {
		t.Fatalf("status learned: %v", got)
	}
	if got := list(14, map[string]any{"status": "new"}); len(got) != 3 {
		t.Fatalf("status new: %v", got)
	}

	// update: a new answer keeps the id; a new question needs resetSchedule
	up := must(15, "update_flashcard", map[string]any{"workspaceId": wsID, "cardId": setID, "answer": "A collection of **unique** items."})
	if up["cardId"] != setID || up["scheduleReset"] != false {
		t.Fatalf("answer update: %v", up)
	}
	if _, isErr := call(16, "update_flashcard", map[string]any{"workspaceId": wsID, "cardId": setID, "question": "What is a HashSet?"}); !isErr {
		t.Fatalf("question change without resetSchedule must fail")
	}
	up = must(17, "update_flashcard", map[string]any{"workspaceId": wsID, "cardId": setID, "question": "What is a HashSet?", "resetSchedule": true})
	newSetID := up["cardId"].(string)
	if newSetID == setID || up["scheduleReset"] != true {
		t.Fatalf("question update: %v", up)
	}
	if got := list(18, map[string]any{"query": "unique"}); len(got) != 1 || got[0]["question"] != "What is a HashSet?" {
		t.Fatalf("after update: %v", got)
	}

	// move needs the flag, then moves the card with its content
	if _, isErr := call(19, "move_flashcards", map[string]any{"workspaceId": wsID, "cardIds": []any{newSetID}, "targetPageId": deckB, "acceptScheduleReset": false}); !isErr {
		t.Fatalf("move without acceptScheduleReset must fail")
	}
	mv := must(20, "move_flashcards", map[string]any{"workspaceId": wsID, "cardIds": []any{newSetID}, "targetPageId": deckB, "acceptScheduleReset": true})
	if len(mv["moved"].([]any)) != 1 || mv["fromDeckId"] != deckA {
		t.Fatalf("move report: %v", mv)
	}
	inB := list(21, map[string]any{"pageId": deckB})
	if len(inB) != 2 || !strings.Contains(inB[1]["answer"].(string), "**unique**") {
		t.Fatalf("after move, deck B: %v", inB)
	}
	if got := list(22, map[string]any{"pageId": deckA}); len(got) != 2 {
		t.Fatalf("after move, deck A: %v", got)
	}

	// card tags: by name (creates the tag), filter across decks, kept through a move
	hashSetID := mv["moved"].([]any)[0].(map[string]any)["cardId"].(string)
	tg := must(30, "tag_flashcards", map[string]any{"workspaceId": wsID, "cardIds": []any{hashSetID}, "tagName": "Data structures"})
	tagID := tg["tagId"].(string)
	if len(tg["changed"].([]any)) != 1 {
		t.Fatalf("tag_flashcards report: %v", tg)
	}
	bean := list(31, map[string]any{"query": "bean"})[0]["cardId"].(string)
	must(32, "tag_flashcards", map[string]any{"workspaceId": wsID, "cardIds": []any{bean}, "tagId": tagID})
	if got := list(33, map[string]any{"tagId": tagID}); len(got) != 2 {
		t.Fatalf("tag filter across decks: %v", got)
	}
	tagged := list(34, map[string]any{"query": "unique"})
	if tags, _ := tagged[0]["tags"].([]any); len(tags) != 1 || tags[0].(map[string]any)["name"] != "Data structures" {
		t.Fatalf("card tags in list_flashcards: %v", tagged)
	}
	mv2 := must(35, "move_flashcards", map[string]any{"workspaceId": wsID, "cardIds": []any{bean}, "targetPageId": deckA, "acceptScheduleReset": true})
	movedBean := mv2["moved"].([]any)[0].(map[string]any)["cardId"].(string)
	if got := list(36, map[string]any{"tagId": tagID, "pageId": deckA}); len(got) != 1 || got[0]["cardId"] != movedBean {
		t.Fatalf("moved card keeps its tag: %v", got)
	}
	must(37, "tag_flashcards", map[string]any{"workspaceId": wsID, "cardIds": []any{movedBean}, "tagId": tagID, "on": false})
	if got := list(38, map[string]any{"tagId": tagID}); len(got) != 1 {
		t.Fatalf("after untag: %v", got)
	}
	made2 := must(39, "create_flashcards", map[string]any{"workspaceId": wsID, "pageId": deckB, "cards": []any{
		map[string]any{"question": "What is a Map?", "answer": "Keys to values.", "tags": []any{"data structures", "#Maps"}},
	}})
	if len(made2["added"].([]any)) != 1 {
		t.Fatalf("create with tags: %v", made2)
	}
	if got := list(40, map[string]any{"query": "Keys to values"}); len(got[0]["tags"].([]any)) != 2 {
		t.Fatalf("created card tags: %v", got)
	}
	if got := list(41, map[string]any{"tagId": tagID}); len(got) != 2 {
		t.Fatalf("existing tag reused by name (case-insensitive): %v", got)
	}

	// delete removes the toggle block
	listID := list(23, map[string]any{"query": "ordered"})[0]["cardId"].(string)
	del := must(24, "delete_flashcards", map[string]any{"workspaceId": wsID, "cardIds": []any{listID}})
	if len(del["removed"].([]any)) != 1 {
		t.Fatalf("delete report: %v", del)
	}
	if got := list(25, map[string]any{"pageId": deckA}); len(got) != 2 {
		t.Fatalf("after delete, deck A: %v", got)
	}
	page := must(26, "read_page", map[string]any{"workspaceId": wsID, "pageId": deckA})
	if body, _ := json.Marshal(page); strings.Contains(string(body), "What is a List?") {
		t.Fatalf("deleted card still on the page: %s", body)
	}
}

func TestMCPFolderIconRestriction(t *testing.T) {
	m := newM4(t)
	ownerTok := m.signup(t, "mcpfoldericon", "laptop").body["token"].(string)
	wsID := m.do(t, "POST", "/v1/ws", map[string]any{"name": "FolderIconWS"}, bearer(ownerTok)).body["id"].(string)
	mcpToken := m.do(t, "POST", "/v1/mcp/tokens", map[string]any{"name": "agent"}, bearer(ownerTok)).body["token"].(string)

	call := func(id int, name string, args map[string]any) (string, bool) {
		body, _ := json.Marshal(map[string]any{
			"jsonrpc": "2.0", "id": id, "method": "tools/call",
			"params": map[string]any{"name": name, "arguments": args},
		})
		req := httptest.NewRequest(http.MethodPost, "/mcp", strings.NewReader(string(body)))
		req.Header.Set("Authorization", "Bearer "+mcpToken)
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		m.srv.Config.Handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("mcp %s HTTP %d: %s", name, rec.Code, rec.Body.String())
		}
		var resp map[string]any
		_ = json.Unmarshal(rec.Body.Bytes(), &resp)
		res := resp["result"].(map[string]any)
		return res["content"].([]any)[0].(map[string]any)["text"].(string), res["isError"] == true
	}

	// 1. Create a folder and a document.
	rawFolder, isErr := call(1, "create_page", map[string]any{"workspaceId": wsID, "title": "Projects"})
	if isErr {
		t.Fatalf("create folder page: %s", rawFolder)
	}
	var folderObj map[string]any
	_ = json.Unmarshal([]byte(rawFolder), &folderObj)
	folderID := folderObj["id"].(string)

	if text, isErr := call(2, "update_page_meta", map[string]any{"workspaceId": wsID, "pageId": folderID, "kind": "folder"}); isErr {
		t.Fatalf("convert to folder failed: %s", text)
	}

	// 2. Existing folder MUST reject a custom icon via update_page_meta.
	if text, isErr := call(3, "update_page_meta", map[string]any{"workspaceId": wsID, "pageId": folderID, "icon": "🚀"}); !isErr {
		t.Fatalf("expected custom icon on existing folder to be rejected, got: %s", text)
	} else if !strings.Contains(strings.ToLower(text), "folder") {
		t.Fatalf("expected clear folder validation message, got: %s", text)
	}

	// 3. Combined kind="folder" + custom icon in a single call MUST be rejected without mutating kind or icon.
	rawDoc, isErr := call(4, "create_page", map[string]any{"workspaceId": wsID, "title": "DocToConvert"})
	if isErr {
		t.Fatalf("create doc: %s", rawDoc)
	}
	var docObj map[string]any
	_ = json.Unmarshal([]byte(rawDoc), &docObj)
	docID := docObj["id"].(string)

	if text, isErr := call(5, "update_page_meta", map[string]any{"workspaceId": wsID, "pageId": docID, "kind": "folder", "icon": "i:rocket"}); !isErr {
		t.Fatalf("expected combined kind=folder + icon to be rejected, got: %s", text)
	}

	// Verify docID stayed a doc with no icon, and folderID kept no icon.
	listRaw, isErr := call(6, "list_pages", map[string]any{"workspaceId": wsID})
	if isErr {
		t.Fatalf("list_pages: %s", listRaw)
	}
	var listed []map[string]any
	_ = json.Unmarshal([]byte(listRaw), &listed)
	byID := map[string]map[string]any{}
	for _, p := range listed {
		byID[p["id"].(string)] = p
	}
	if byID[docID]["kind"] != "page" {
		t.Fatalf("rejected combined request must not convert kind to folder: %v", byID[docID])
	}
	if icon, _ := byID[folderID]["icon"].(string); icon != "" {
		t.Fatalf("folder icon must remain empty, got %q", icon)
	}

	// 4. Ordinary document custom icons MUST still work.
	if text, isErr := call(7, "update_page_meta", map[string]any{"workspaceId": wsID, "pageId": docID, "icon": "📚"}); isErr {
		t.Fatalf("ordinary document custom icon should succeed: %s", text)
	}
	readDocRaw, isErr := call(8, "read_page", map[string]any{"workspaceId": wsID, "pageId": docID})
	if isErr {
		t.Fatalf("read_page: %s", readDocRaw)
	}
	var readDoc map[string]any
	_ = json.Unmarshal([]byte(readDocRaw), &readDoc)
	if readDoc["icon"] != "📚" {
		t.Fatalf("expected doc icon 📚, got %v", readDoc["icon"])
	}

	// 5. Updating unrelated metadata (parentId) on a folder MUST still work and preserve folder kind.
	rawParent, _ := call(9, "create_page", map[string]any{"workspaceId": wsID, "title": "ParentFolder"})
	var parentObj map[string]any
	_ = json.Unmarshal([]byte(rawParent), &parentObj)
	parentID := parentObj["id"].(string)
	_, _ = call(10, "update_page_meta", map[string]any{"workspaceId": wsID, "pageId": parentID, "kind": "folder"})
	if text, isErr := call(11, "update_page_meta", map[string]any{"workspaceId": wsID, "pageId": folderID, "parentId": parentID}); isErr {
		t.Fatalf("moving folder should succeed: %s", text)
	}

	// 6. Schema description must document folder icon restriction.
	foundSchema := false
	for _, tool := range mcpToolSchemas() {
		if tool["name"] == "update_page_meta" {
			foundSchema = true
			desc, _ := tool["description"].(string)
			if !strings.Contains(strings.ToLower(desc), "folder") || !strings.Contains(strings.ToLower(desc), "icon") {
				t.Fatalf("update_page_meta schema description should mention folder icon restriction: %s", desc)
			}
		}
	}
	if !foundSchema {
		t.Fatalf("update_page_meta schema missing")
	}
}
