package api

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/nevis-app/nevis/server/internal/auth"
	"github.com/nevis-app/nevis/server/internal/store"
)

func (s *Server) publicOrigin(r *http.Request) string {
	scheme := "https"
	if proto := r.Header.Get("X-Forwarded-Proto"); proto != "" {
		scheme = strings.TrimSpace(strings.Split(proto, ",")[0])
	} else if r.TLS == nil && (strings.HasPrefix(r.Host, "127.0.0.1") || strings.HasPrefix(r.Host, "localhost")) {
		scheme = "http"
	}
	host := r.Host
	if fh := strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-Host"), ",")[0]); fh != "" {
		host = fh
	}
	return scheme + "://" + host
}

func randomHex(nBytes int) string {
	b := make([]byte, nBytes)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func sha256Bytes(s string) []byte {
	h := sha256.Sum256([]byte(s))
	return h[:]
}

func (s *Server) oauthProtectedResource(w http.ResponseWriter, r *http.Request) {
	origin := s.publicOrigin(r)
	w.Header().Set("Access-Control-Allow-Origin", "*")
	writeJSON(w, 200, map[string]any{
		"resource":                 origin + "/mcp",
		"authorization_servers":    []string{origin},
		"bearer_methods_supported": []string{"header"},
		"scopes_supported":         []string{"mcp:read", "mcp:write"},
	})
}

func (s *Server) oauthAuthorizationServer(w http.ResponseWriter, r *http.Request) {
	origin := s.publicOrigin(r)
	w.Header().Set("Access-Control-Allow-Origin", "*")
	writeJSON(w, 200, map[string]any{
		"issuer":                                origin,
		"authorization_endpoint":                origin + "/oauth/authorize",
		"token_endpoint":                        origin + "/oauth/token",
		"registration_endpoint":                 origin + "/oauth/register",
		"response_types_supported":              []string{"code"},
		"grant_types_supported":                 []string{"authorization_code", "refresh_token"},
		"code_challenge_methods_supported":      []string{"S256"},
		"token_endpoint_auth_methods_supported": []string{"none"},
		"scopes_supported":                      []string{"mcp:read", "mcp:write"},
	})
}

func (s *Server) oauthRegister(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	var in struct {
		ClientName   string   `json:"client_name"`
		RedirectURIs []string `json:"redirect_uris"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(&in); err != nil {
		fail(w, 400, "invalid_client_metadata", "invalid JSON", false)
		return
	}
	if len(in.RedirectURIs) == 0 {
		fail(w, 400, "invalid_redirect_uri", "redirect_uris is required", false)
		return
	}
	for _, raw := range in.RedirectURIs {
		u, err := url.Parse(raw)
		if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
			fail(w, 400, "invalid_redirect_uri", "invalid redirect_uri", false)
			return
		}
	}
	name := strings.TrimSpace(clip(in.ClientName, 80))
	if name == "" {
		name = "MCP Client"
	}
	clientID := "nevis_client_" + randomHex(12)
	if err := s.st.RegisterOAuthClient(r.Context(), clientID, name, in.RedirectURIs); err != nil {
		fail(w, 500, "server_error", "could not register client", true)
		return
	}
	writeJSON(w, 201, map[string]any{
		"client_id":                  clientID,
		"client_name":                name,
		"redirect_uris":              in.RedirectURIs,
		"token_endpoint_auth_method": "none",
		"grant_types":                []string{"authorization_code", "refresh_token"},
		"response_types":             []string{"code"},
	})
}

func (s *Server) oauthAuthorize(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		q := r.URL.Query()
		clientID := q.Get("client_id")
		redirectURI := q.Get("redirect_uri")
		state := q.Get("state")
		challenge := q.Get("code_challenge")
		method := q.Get("code_challenge_method")
		scope := q.Get("scope")
		if scope == "" {
			scope = "mcp:read mcp:write"
		}
		if clientID == "" || redirectURI == "" || challenge == "" || (method != "" && method != "S256") {
			http.Error(w, "Invalid OAuth authorization request", http.StatusBadRequest)
			return
		}
		client, err := s.st.GetOAuthClient(r.Context(), clientID)
		if err != nil || client == nil || !slices.Contains(client.RedirectURIs, redirectURI) {
			http.Error(w, "Unknown OAuth client or redirect_uri", http.StatusBadRequest)
			return
		}
		s.renderOAuthAuthorizePage(w, client.ClientName, clientID, redirectURI, state, challenge, scope, "")
		return
	}

	if err := r.ParseForm(); err != nil {
		http.Error(w, "Invalid form", http.StatusBadRequest)
		return
	}
	clientID := r.FormValue("client_id")
	redirectURI := r.FormValue("redirect_uri")
	state := r.FormValue("state")
	challenge := r.FormValue("code_challenge")
	scope := r.FormValue("scope")
	action := r.FormValue("action")
	username := strings.TrimSpace(r.FormValue("username"))
	password := r.FormValue("password")

	client, err := s.st.GetOAuthClient(r.Context(), clientID)
	if err != nil || client == nil || !slices.Contains(client.RedirectURIs, redirectURI) {
		http.Error(w, "Unknown OAuth client or redirect_uri", http.StatusBadRequest)
		return
	}

	if action == "deny" {
		target, _ := url.Parse(redirectURI)
		vq := target.Query()
		vq.Set("error", "access_denied")
		if state != "" {
			vq.Set("state", state)
		}
		target.RawQuery = vq.Encode()
		http.Redirect(w, r, target.String(), http.StatusFound)
		return
	}

	acct, err := s.st.AccountByName(r.Context(), username)
	if err != nil || acct == nil || !auth.VerifyPassword(password, acct.PassHash) {
		s.renderOAuthAuthorizePage(w, client.ClientName, clientID, redirectURI, state, challenge, scope, "Incorrect username or password.")
		return
	}

	rawCode := "nevis_code_" + randomHex(24)
	exp := s.Now().Add(5 * time.Minute).UnixMilli()
	if err := s.st.CreateOAuthCode(r.Context(), sha256Bytes(rawCode), clientID, acct.ID, redirectURI, challenge, scope, exp); err != nil {
		http.Error(w, "Could not issue authorization code", http.StatusInternalServerError)
		return
	}

	target, _ := url.Parse(redirectURI)
	vq := target.Query()
	vq.Set("code", rawCode)
	if state != "" {
		vq.Set("state", state)
	}
	target.RawQuery = vq.Encode()
	http.Redirect(w, r, target.String(), http.StatusFound)
}

func (s *Server) renderOAuthAuthorizePage(w http.ResponseWriter, clientName, clientID, redirectURI, state, challenge, scope, errMsg string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	errBlock := ""
	if errMsg != "" {
		errBlock = fmt.Sprintf(`<div class="err">%s</div>`, html.EscapeString(errMsg))
	}
	page := fmt.Sprintf(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Connect %s · Nevis</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: light-dark(#f6f4ef, #131619);
      --card: light-dark(#ffffff, #202429);
      --line: light-dark(#e4e7e2, #30363c);
      --text: light-dark(#222923, #e9eee9);
      --text2: light-dark(#58625b, #b1bbb5);
      --accent: light-dark(#087f74, #4cc7b8);
      --accent-soft: color-mix(in srgb, var(--accent) 13%%, transparent);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 20px;
      background: var(--bg); color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    .card {
      width: 100%%; max-width: 400px; background: var(--card); border: 1px solid var(--line);
      border-radius: 18px; padding: 24px; box-shadow: 0 12px 32px rgba(0,0,0,.08);
    }
    .brand { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; }
    .badge {
      width: 44px; height: 44px; border-radius: 12px; display: grid; place-items: center;
      background: var(--accent-soft); color: var(--accent);
    }
    h1 { margin: 0; font-size: 19px; line-height: 1.3; }
    p { margin: 4px 0 0; font-size: 13.5px; color: var(--text2); line-height: 1.5; }
    .perms {
      margin: 16px 0; padding: 12px 14px; border-radius: 12px; background: var(--bg);
      border: 1px solid var(--line); font-size: 13px; color: var(--text2);
    }
    .perms b { color: var(--text); }
    label { display: block; font-size: 12.5px; font-weight: 600; margin: 12px 0 6px; color: var(--text2); }
    input[type="text"], input[type="password"] {
      width: 100%%; padding: 11px 12px; border-radius: 10px; border: 1px solid var(--line);
      background: var(--bg); color: var(--text); font-size: 15px; outline: none;
    }
    input:focus { border-color: var(--accent); }
    .err {
      margin: 12px 0 4px; padding: 10px 12px; border-radius: 10px;
      background: rgba(220,38,38,.12); color: #ef4444; font-size: 13px;
    }
    .actions { display: flex; gap: 10px; margin-top: 18px; }
    button {
      flex: 1; padding: 11px 14px; border-radius: 10px; border: 0; font-size: 14px; font-weight: 600; cursor: pointer;
    }
    .btn-primary { background: var(--accent); color: #fff; }
    .btn-ghost { background: var(--bg); color: var(--text2); border: 1px solid var(--line); }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">
      <div class="badge">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.67 19a2 2 0 0 0 1.416-.588l6.154-6.172a6 6 0 0 0-8.49-8.49L5.586 9.914A2 2 0 0 0 5 11.328V18a1 1 0 0 0 1 1z"/><path d="M16 8 2 22M17.5 15H9"/></svg>
      </div>
      <div>
        <h1>Connect %s</h1>
        <p>Sign in with your Nevis account to authorize MCP access.</p>
      </div>
    </div>
    <div class="perms">
      <b>%s</b> will be able to read, search, create, and update pages and checklists in your Nevis workspaces.
    </div>
    %s
    <form method="POST" action="/oauth/authorize">
      <input type="hidden" name="client_id" value="%s" />
      <input type="hidden" name="redirect_uri" value="%s" />
      <input type="hidden" name="state" value="%s" />
      <input type="hidden" name="code_challenge" value="%s" />
      <input type="hidden" name="scope" value="%s" />
      <label for="u">Nevis Username</label>
      <input id="u" name="username" type="text" autocomplete="username" required />
      <label for="p">Password</label>
      <input id="p" name="password" type="password" autocomplete="current-password" required />
      <div class="actions">
        <button class="btn-ghost" type="submit" name="action" value="deny" formnovalidate>Deny</button>
        <button class="btn-primary" type="submit" name="action" value="allow">Allow</button>
      </div>
    </form>
  </main>
</body>
</html>`,
		html.EscapeString(clientName),
		html.EscapeString(clientName),
		html.EscapeString(clientName),
		errBlock,
		html.EscapeString(clientID),
		html.EscapeString(redirectURI),
		html.EscapeString(state),
		html.EscapeString(challenge),
		html.EscapeString(scope),
	)
	_, _ = w.Write([]byte(page))
}

func (s *Server) oauthToken(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Cache-Control", "no-store")
	if err := r.ParseForm(); err != nil {
		writeJSON(w, 400, map[string]any{"error": "invalid_request"})
		return
	}
	grantType := r.FormValue("grant_type")
	switch grantType {
	case "authorization_code":
		code := r.FormValue("code")
		clientID := r.FormValue("client_id")
		if clientID == "" {
			if u, _, ok := r.BasicAuth(); ok {
				clientID = u
			}
		}
		redirectURI := r.FormValue("redirect_uri")
		verifier := r.FormValue("code_verifier")
		if code == "" || clientID == "" || redirectURI == "" || verifier == "" {
			writeJSON(w, 400, map[string]any{"error": "invalid_request"})
			return
		}
		rec, err := s.st.ConsumeOAuthCode(r.Context(), sha256Bytes(code))
		if err != nil || rec == nil || rec.ClientID != clientID || rec.RedirectURI != redirectURI {
			writeJSON(w, 400, map[string]any{"error": "invalid_grant"})
			return
		}
		sum := sha256.Sum256([]byte(verifier))
		computed := base64.RawURLEncoding.EncodeToString(sum[:])
		if computed != rec.CodeChallenge {
			writeJSON(w, 400, map[string]any{"error": "invalid_grant", "error_description": "PKCE verification failed"})
			return
		}
		access := "nevis_oat_" + randomHex(24)
		refresh := "nevis_ort_" + randomHex(24)
		now := s.Now()
		if err := s.st.CreateOAuthTokens(r.Context(), sha256Bytes(access), sha256Bytes(refresh), clientID, rec.AccountID, rec.Scope,
			now.Add(24*time.Hour).UnixMilli(), now.Add(90*24*time.Hour).UnixMilli()); err != nil {
			writeJSON(w, 500, map[string]any{"error": "server_error"})
			return
		}
		writeJSON(w, 200, map[string]any{
			"access_token":  access,
			"token_type":    "Bearer",
			"expires_in":    86400,
			"refresh_token": refresh,
			"scope":         rec.Scope,
		})

	case "refresh_token":
		refreshTok := r.FormValue("refresh_token")
		if refreshTok == "" {
			writeJSON(w, 400, map[string]any{"error": "invalid_request"})
			return
		}
		newAccess := "nevis_oat_" + randomHex(24)
		newRefresh := "nevis_ort_" + randomHex(24)
		now := s.Now()
		_, _, scope, err := s.st.RefreshOAuthTokens(r.Context(), sha256Bytes(refreshTok), sha256Bytes(newAccess), sha256Bytes(newRefresh),
			now.Add(24*time.Hour).UnixMilli(), now.Add(90*24*time.Hour).UnixMilli())
		if err != nil {
			writeJSON(w, 400, map[string]any{"error": "invalid_grant"})
			return
		}
		writeJSON(w, 200, map[string]any{
			"access_token":  newAccess,
			"token_type":    "Bearer",
			"expires_in":    86400,
			"refresh_token": newRefresh,
			"scope":         scope,
		})

	default:
		writeJSON(w, 400, map[string]any{"error": "unsupported_grant_type"})
	}
}

func (s *Server) listMCPTokens(w http.ResponseWriter, r *http.Request, p *store.Principal) {
	if p.Dev {
		writeJSON(w, 200, map[string]any{"tokens": []any{}})
		return
	}
	list, err := s.st.ListMCPTokens(r.Context(), p.AccountID)
	if err != nil {
		fail(w, 500, "internal", "could not list MCP tokens", true)
		return
	}
	out := make([]map[string]any, 0, len(list))
	for _, t := range list {
		out = append(out, map[string]any{
			"id":        t.ID,
			"name":      t.Name,
			"prefix":    t.Prefix,
			"createdAt": t.CreatedAt,
			"lastUsed":  t.LastUsed,
		})
	}
	writeJSON(w, 200, map[string]any{"tokens": out})
}

func (s *Server) createMCPToken(w http.ResponseWriter, r *http.Request, p *store.Principal) {
	if p.Dev {
		fail(w, 400, "bad_request", "the development token has no account", false)
		return
	}
	var in struct {
		Name string `json:"name"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	name := strings.TrimSpace(clip(in.Name, 60))
	if name == "" {
		name = "MCP Client"
	}
	id := auth.NewID()
	raw := "nevis_mcp_" + randomHex(24)
	prefix := raw[:16] + "…"
	tok, err := s.st.CreateMCPToken(r.Context(), p.AccountID, id, name, prefix, sha256Bytes(raw))
	if err != nil {
		fail(w, 500, "internal", "could not create MCP token", true)
		return
	}
	writeJSON(w, 201, map[string]any{
		"id":        tok.ID,
		"name":      tok.Name,
		"prefix":    tok.Prefix,
		"createdAt": tok.CreatedAt,
		"token":     raw,
	})
}

func (s *Server) revokeMCPToken(w http.ResponseWriter, r *http.Request, p *store.Principal) {
	if p.Dev {
		fail(w, 400, "bad_request", "the development token has no MCP tokens", false)
		return
	}
	ok, err := s.st.RevokeMCPToken(r.Context(), p.AccountID, r.PathValue("id"))
	if err != nil {
		fail(w, 500, "internal", "could not revoke MCP token", true)
		return
	}
	if !ok {
		fail(w, 404, "no_such_token", "no such MCP token", false)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}
