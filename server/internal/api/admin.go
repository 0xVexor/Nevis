package api

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/nevis-app/nevis/server/internal/auth"
	"github.com/nevis-app/nevis/server/internal/store"
)

// Admin routes: the waitlist, for the user names in ADMIN_USERS. There is no admin role in the database: the list lives in
// the server's settings, so that a stolen database copy or a bug in sign-up can never make someone an admin.

func (s *Server) isAdmin(p *store.Principal) bool {
	return p != nil && !p.Dev && s.AdminUsers[p.Username]
}

// admin is authed plus the admin check. A non-admin gets 403, the same answer for every admin route.
func (s *Server) admin(next authedFunc) http.HandlerFunc {
	return s.authed(func(w http.ResponseWriter, r *http.Request, p *store.Principal) {
		if !s.isAdmin(p) {
			fail(w, 403, "forbidden", "this account is not an admin of this server", false)
			return
		}
		next(w, r, p)
	})
}

// adminWaitlist: GET /v1/admin/waitlist?status=pending|accepted|rejected|joined|all
func (s *Server) adminWaitlist(w http.ResponseWriter, r *http.Request, _ *store.Principal) {
	status := r.URL.Query().Get("status")
	switch status {
	case "":
		status = "pending"
	case "all":
		status = ""
	case "pending", "accepted", "rejected", "joined":
	default:
		fail(w, 400, "bad_request", "status must be pending, accepted, rejected, joined or all", false)
		return
	}
	list, err := s.st.Waitlist(r.Context(), status)
	if err != nil {
		fail(w, 500, "internal", "could not read the waitlist", true)
		return
	}
	out := make([]map[string]any, 0, len(list))
	for _, e := range list {
		out = append(out, map[string]any{"email": e.Email, "status": e.Status, "createdAt": e.CreatedAt, "decidedAt": e.DecidedAt})
	}
	writeJSON(w, 200, map[string]any{"entries": out, "registration": s.registration(), "email": s.mailer().Enabled()})
}

// adminWaitlistAccept: POST /v1/admin/waitlist/accept {email}. Without SMTP (or when the e-mail fails) the answer holds the
// link, so that the admin can send it by hand.
func (s *Server) adminWaitlistAccept(w http.ResponseWriter, r *http.Request, p *store.Principal) {
	var in credentials
	if !readJSON(w, r, &in) {
		return
	}
	base := strings.TrimSuffix(s.link(r, ""), "/#")
	if base == "" {
		fail(w, 500, "internal", "PUBLIC_URL is not set: the invitation link needs it", false)
		return
	}
	link, sent, err := AcceptWaitlist(r.Context(), s.st, s.mailer(), base, in.Email)
	if err != nil && link == "" {
		fail(w, 404, "not_found", "this address is not on the waitlist, or already has an account", false)
		return
	}
	s.Log.Info("waitlist: accepted", "by", p.Username, "sent", sent)
	out := map[string]any{"ok": true, "sent": sent, "decidedAt": time.Now().UnixMilli()}
	if !sent {
		out["link"] = link
		if err != nil {
			s.Log.Error("waitlist: invitation e-mail", "err", err)
			out["mailError"] = true
		}
	}
	writeJSON(w, 200, out)
}

// adminWaitlistReject: POST /v1/admin/waitlist/reject {email}.
func (s *Server) adminWaitlistReject(w http.ResponseWriter, r *http.Request, p *store.Principal) {
	var in credentials
	if !readJSON(w, r, &in) {
		return
	}
	if err := s.st.RejectWaitlist(r.Context(), NormalizeEmail(in.Email)); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			fail(w, 404, "not_found", "this address is not on the waitlist, or already has an account", false)
			return
		}
		fail(w, 500, "internal", "could not reject the address", true)
		return
	}
	s.Log.Info("waitlist: rejected", "by", p.Username)
	writeJSON(w, 200, map[string]any{"ok": true})
}

// Invite codes made in Settings. The full code is in the answer of the create call only; the database keeps its hash.

const (
	maxInviteUses = 1000
	maxInviteDays = 365
	inviteTTLDay  = 24 * time.Hour
)

func inviteJSON(c store.InviteCode, now int64) map[string]any {
	return map[string]any{"id": c.ID, "prefix": c.Prefix, "note": c.Note, "maxUses": c.MaxUses, "uses": c.Uses, "createdBy": c.CreatedBy,
		"createdAt": c.CreatedAt, "expiresAt": c.ExpiresAt, "revokedAt": c.RevokedAt, "active": c.Active(now), "usedBy": c.UsedBy}
}

// adminInvites: GET /v1/admin/invites, newest first.
func (s *Server) adminInvites(w http.ResponseWriter, r *http.Request, _ *store.Principal) {
	list, err := s.st.InviteCodes(r.Context())
	if err != nil {
		fail(w, 500, "internal", "could not read the invite codes", true)
		return
	}
	now := s.Now().UnixMilli()
	out := make([]map[string]any, 0, len(list))
	for _, c := range list {
		out = append(out, inviteJSON(c, now))
	}
	writeJSON(w, 200, map[string]any{"codes": out, "registration": s.registration()})
}

// adminInviteCreate: POST /v1/admin/invites {note, maxUses (0 = no limit), expiresInDays (0 = never)}. The answer holds the
// code and a sign-up link with it (when PUBLIC_URL is known).
func (s *Server) adminInviteCreate(w http.ResponseWriter, r *http.Request, p *store.Principal) {
	var in struct {
		Note          string `json:"note"`
		MaxUses       int    `json:"maxUses"`
		ExpiresInDays int    `json:"expiresInDays"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	if in.MaxUses < 0 || in.MaxUses > maxInviteUses || in.ExpiresInDays < 0 || in.ExpiresInDays > maxInviteDays {
		fail(w, 400, "bad_request", "maxUses must be 0 to 1000 and expiresInDays 0 to 365", false)
		return
	}
	code := auth.NewInviteCode()
	c := store.InviteCode{ID: auth.NewID(), Prefix: code[:4], Note: strings.TrimSpace(clip(in.Note, 80)), MaxUses: in.MaxUses, CreatedBy: p.Username}
	if in.ExpiresInDays > 0 {
		c.ExpiresAt = s.Now().Add(time.Duration(in.ExpiresInDays) * inviteTTLDay).UnixMilli()
	}
	if err := s.st.CreateInviteCode(r.Context(), &c, auth.InviteCodeHash(code)); err != nil {
		s.Log.Error("invite code", "err", err)
		fail(w, 500, "internal", "could not make the invite code", true)
		return
	}
	s.Log.Info("invite code: made", "by", p.Username, "id", c.ID, "maxUses", c.MaxUses)
	c.UsedBy = []string{}
	out := map[string]any{"code": code, "invite": inviteJSON(c, s.Now().UnixMilli())}
	if base := strings.TrimSuffix(s.link(r, ""), "/#"); base != "" {
		out["link"] = base + "/#invite=" + code
	}
	writeJSON(w, 200, out)
}

// adminInviteRevoke: POST /v1/admin/invites/revoke {id}. Accounts made with the code stay.
func (s *Server) adminInviteRevoke(w http.ResponseWriter, r *http.Request, p *store.Principal) {
	var in struct {
		ID string `json:"id"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	if err := s.st.RevokeInviteCode(r.Context(), in.ID); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			fail(w, 404, "not_found", "no active invite code has this id", false)
			return
		}
		fail(w, 500, "internal", "could not revoke the invite code", true)
		return
	}
	s.Log.Info("invite code: revoked", "by", p.Username, "id", in.ID)
	writeJSON(w, 200, map[string]any{"ok": true})
}
