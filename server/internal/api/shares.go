package api

import (
	"encoding/json"
	"net/http"
	"strings"

	"github.com/nevis-app/nevis/server/internal/auth"
	"github.com/nevis-app/nevis/server/internal/envelope"
	"github.com/nevis-app/nevis/server/internal/mcp"
	"github.com/nevis-app/nevis/server/internal/store"
)

func (s *Server) getPageShare(w http.ResponseWriter, r *http.Request, p *store.Principal) {
	ws := r.PathValue("ws")
	page := r.PathValue("page")
	if !envelope.ValidWorkspace(ws) || !envelope.ValidWorkspace(page) {
		fail(w, 400, "bad_request", "invalid workspace or page id", false)
		return
	}
	role, err := s.st.Role(r.Context(), p.AccountID, ws)
	if err != nil {
		fail(w, 500, "internal", "could not verify access", true)
		return
	}
	if role == "" {
		fail(w, 403, "forbidden", "no access to workspace", false)
		return
	}
	sh, err := s.st.GetPageShare(r.Context(), ws, page)
	if err != nil {
		fail(w, 500, "internal", "could not read share", true)
		return
	}
	if sh == nil {
		writeJSON(w, 200, map[string]any{"shared": false})
		return
	}
	writeJSON(w, 200, map[string]any{
		"shared":      true,
		"token":       sh.Token,
		"url":         s.publicOrigin(r) + "/#/share/" + sh.Token,
		"hasPassword": sh.HasPassword,
		"expiresAt":   sh.ExpiresAt,
	})
}

func (s *Server) upsertPageShare(w http.ResponseWriter, r *http.Request, p *store.Principal) {
	ws := r.PathValue("ws")
	page := r.PathValue("page")
	if !envelope.ValidWorkspace(ws) || !envelope.ValidWorkspace(page) {
		fail(w, 400, "bad_request", "invalid workspace or page id", false)
		return
	}
	role, err := s.st.Role(r.Context(), p.AccountID, ws)
	if err != nil {
		fail(w, 500, "internal", "could not verify access", true)
		return
	}
	if role != "owner" && role != "editor" {
		fail(w, 403, "forbidden", "editor access required", false)
		return
	}
	var body struct {
		Password       string `json:"password"`
		ExpiresInHours int64  `json:"expiresInHours"`
	}
	_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body)
	var passHash string
	if strings.TrimSpace(body.Password) != "" {
		h, err := auth.HashPassword(strings.TrimSpace(body.Password), auth.DefaultCost)
		if err != nil {
			fail(w, 500, "internal", "could not hash password", true)
			return
		}
		passHash = h
	}
	now := s.Now().UnixMilli()
	var expiresAt int64
	if body.ExpiresInHours > 0 {
		expiresAt = now + body.ExpiresInHours*3600*1000
	}
	sh, err := s.st.UpsertPageShare(r.Context(), ws, page, p.AccountID, auth.NewToken(), passHash, expiresAt, now)
	if err != nil {
		fail(w, 500, "internal", "could not save share", true)
		return
	}
	writeJSON(w, 200, map[string]any{
		"shared":      true,
		"token":       sh.Token,
		"url":         s.publicOrigin(r) + "/#/share/" + sh.Token,
		"hasPassword": sh.HasPassword,
		"expiresAt":   sh.ExpiresAt,
	})
}

func (s *Server) deletePageShare(w http.ResponseWriter, r *http.Request, p *store.Principal) {
	ws := r.PathValue("ws")
	page := r.PathValue("page")
	if !envelope.ValidWorkspace(ws) || !envelope.ValidWorkspace(page) {
		fail(w, 400, "bad_request", "invalid workspace or page id", false)
		return
	}
	role, err := s.st.Role(r.Context(), p.AccountID, ws)
	if err != nil {
		fail(w, 500, "internal", "could not verify access", true)
		return
	}
	if role != "owner" && role != "editor" {
		fail(w, 403, "forbidden", "editor access required", false)
		return
	}
	if err := s.st.DeletePageShare(r.Context(), ws, page); err != nil {
		fail(w, 500, "internal", "could not delete share", true)
		return
	}
	writeJSON(w, 200, map[string]any{"shared": false})
}

func (s *Server) renderPublicShare(w http.ResponseWriter, r *http.Request, sh *store.PageShare) {
	rows, err := s.st.ListWorkspaceOps(r.Context(), sh.WorkspaceID)
	if err != nil {
		fail(w, 500, "internal", "could not load page", true)
		return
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
	detail, err := s.mcp.ReadPage(ops, sh.WorkspaceID, sh.PageID)
	if err != nil {
		fail(w, 500, "internal", "could not render page", true)
		return
	}
	if detail == nil {
		fail(w, 404, "not_found", "shared page not found", false)
		return
	}
	writeJSON(w, 200, map[string]any{
		"token":     sh.Token,
		"locked":    false,
		"title":     detail.Title,
		"icon":      detail.Icon,
		"markdown":  detail.Markdown,
		"expiresAt": sh.ExpiresAt,
	})
}

func (s *Server) getPublicShare(w http.ResponseWriter, r *http.Request) {
	token := strings.TrimSpace(r.PathValue("token"))
	if token == "" {
		fail(w, 404, "not_found", "share not found", false)
		return
	}
	sh, err := s.st.GetPageShareByToken(r.Context(), token)
	if err != nil {
		fail(w, 500, "internal", "could not load share", true)
		return
	}
	if sh == nil || (sh.ExpiresAt > 0 && s.Now().UnixMilli() > sh.ExpiresAt) {
		fail(w, 404, "not_found", "share link expired or not found", false)
		return
	}
	if sh.HasPassword {
		writeJSON(w, 200, map[string]any{
			"token":     sh.Token,
			"locked":    true,
			"expiresAt": sh.ExpiresAt,
		})
		return
	}
	s.renderPublicShare(w, r, sh)
}

func (s *Server) unlockPublicShare(w http.ResponseWriter, r *http.Request) {
	token := strings.TrimSpace(r.PathValue("token"))
	sh, err := s.st.GetPageShareByToken(r.Context(), token)
	if err != nil {
		fail(w, 500, "internal", "could not load share", true)
		return
	}
	if sh == nil || (sh.ExpiresAt > 0 && s.Now().UnixMilli() > sh.ExpiresAt) {
		fail(w, 404, "not_found", "share link expired or not found", false)
		return
	}
	var body struct {
		Password string `json:"password"`
	}
	_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&body)
	if sh.HasPassword && !auth.VerifyPassword(strings.TrimSpace(body.Password), sh.PassHash) {
		fail(w, 403, "invalid_password", "incorrect password", false)
		return
	}
	s.renderPublicShare(w, r, sh)
}
