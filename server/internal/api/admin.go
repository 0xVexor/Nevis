package api

import (
	"errors"
	"net/http"
	"strings"
	"time"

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
