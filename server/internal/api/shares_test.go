package api

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPublicShareLifecycleAndForwardedOrigin(t *testing.T) {
	m := newM4(t)
	ownerTok := m.signup(t, "shareowner", "laptop").body["token"].(string)
	wsID := m.do(t, "POST", "/v1/ws", map[string]any{"name": "Share WS"}, bearer(ownerTok)).body["id"].(string)

	// Create a page with callout, toggle, and task via MCP so ReadPage renders Markdown for the public share.
	tokRes := m.do(t, "POST", "/v1/mcp/tokens", map[string]any{"name": "ShareTest"}, bearer(ownerTok))
	if tokRes.code != 201 {
		t.Fatalf("token = %d %v", tokRes.code, tokRes.body)
	}
	mcpTok := tokRes.body["token"].(string)

	body, _ := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  "tools/call",
		"params": map[string]any{
			"name": "create_page",
			"arguments": map[string]any{
				"workspaceId": wsID,
				"title":       "Public Lesson",
				"content":     "# Intro\n> 💡 Key takeaway\n- [x] Done task\n\n$$\na^2 + b^2 = c^2\n$$",
			},
		},
	})
	mcpReq := httptest.NewRequest("POST", "/mcp", strings.NewReader(string(body)))
	mcpReq.Header.Set("Authorization", "Bearer "+mcpTok)
	mcpReq.Header.Set("Content-Type", "application/json")
	mcpW := httptest.NewRecorder()
	m.srv.Config.Handler.ServeHTTP(mcpW, mcpReq)
	if mcpW.Code != 200 {
		t.Fatalf("create_page = %d %s", mcpW.Code, mcpW.Body.String())
	}
	var rpcRes map[string]any
	_ = json.Unmarshal(mcpW.Body.Bytes(), &rpcRes)
	txt := rpcRes["result"].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	var created map[string]any
	_ = json.Unmarshal([]byte(txt), &created)
	pageID := created["id"].(string)

	// Publish share with password + reverse proxy headers.
	pubBody := `{"password":"secret123","expiresInHours":24}`
	pubReq := httptest.NewRequest("POST", "/v1/ws/"+wsID+"/pages/"+pageID+"/share", strings.NewReader(pubBody))
	pubReq.Header.Set("Authorization", "Bearer "+ownerTok)
	pubReq.Header.Set("Content-Type", "application/json")
	pubReq.Header.Set("Nevis-Proto", "1")
	pubReq.Header.Set("X-Forwarded-Proto", "https")
	pubReq.Header.Set("X-Forwarded-Host", "notes.example.org")
	pubW := httptest.NewRecorder()
	m.srv.Config.Handler.ServeHTTP(pubW, pubReq)
	if pubW.Code != 200 {
		t.Fatalf("publish = %d %s", pubW.Code, pubW.Body.String())
	}
	var pub map[string]any
	_ = json.Unmarshal(pubW.Body.Bytes(), &pub)
	if !strings.HasPrefix(pub["url"].(string), "https://notes.example.org/#/share/") {
		t.Fatalf("unexpected share url: %v", pub["url"])
	}
	shareToken := pub["token"].(string)

	// Public GET returns locked: true when password-protected.
	getPub := m.do(t, "GET", "/v1/public/share/"+shareToken, nil, nil)
	if getPub.code != 200 || getPub.body["locked"] != true {
		t.Fatalf("public locked get = %d %v", getPub.code, getPub.body)
	}

	// Wrong password returns 403.
	badUnlock := m.do(t, "POST", "/v1/public/share/"+shareToken+"/unlock", map[string]any{"password": "wrong"}, nil)
	if badUnlock.code != 403 {
		t.Fatalf("wrong password = %d %v", badUnlock.code, badUnlock.body)
	}

	// Correct password unlocks markdown content.
	okUnlock := m.do(t, "POST", "/v1/public/share/"+shareToken+"/unlock", map[string]any{"password": "secret123"}, nil)
	if okUnlock.code != 200 || okUnlock.body["locked"] != false || okUnlock.body["title"] != "Public Lesson" {
		t.Fatalf("unlock = %d %v", okUnlock.code, okUnlock.body)
	}
	if !strings.Contains(okUnlock.body["markdown"].(string), "Key takeaway") {
		t.Fatalf("missing markdown content: %v", okUnlock.body["markdown"])
	}

	// Unpublish removes the share.
	delRes := m.do(t, "DELETE", "/v1/ws/"+wsID+"/pages/"+pageID+"/share", nil, bearer(ownerTok))
	if delRes.code != 200 || delRes.body["shared"] != false {
		t.Fatalf("delete share = %d %v", delRes.code, delRes.body)
	}
	afterDel := m.do(t, "GET", "/v1/public/share/"+shareToken, nil, nil)
	if afterDel.code != 404 {
		t.Fatalf("expected 404 after delete, got %d", afterDel.code)
	}
}
