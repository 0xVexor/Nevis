// Package api is the HTTP surface of the server (ADR-0005, ADR-0006): accounts and sessions, workspaces and devices, the log
// (push, pull with long-poll), and the web app itself from the same origin.
package api

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/netip"
	"time"

	"github.com/nevis-app/nevis/server/internal/apierr"
	"github.com/nevis-app/nevis/server/internal/auth"
	"github.com/nevis-app/nevis/server/internal/blobs"
	"github.com/nevis-app/nevis/server/internal/mail"
	"github.com/nevis-app/nevis/server/internal/mcp"
	"github.com/nevis-app/nevis/server/internal/store"
)

const (
	// MinProto is the lowest `Nevis-Proto` this server speaks; Proto is the one it answers with.
	MinProto = 1
	Proto    = 1

	maxBatchOps   = 500
	maxBatchBytes = 4 << 20
	maxPullLimit  = 1000
	maxWait       = 25
)

type Config struct {
	// TrustedProxies lists direct peers that append the client address to X-Forwarded-For.
	TrustedProxies []netip.Prefix
	Version        string
	// DevMode turns on the development bearer token (DevToken) and the creation of a workspace by its first push. Never in production.
	DevMode  bool
	DevToken string

	// Secret signs the sign-up challenges.
	Secret string
	// Registration: "open", "invite", "waitlist" or "closed". InviteCodes are the accepted codes when "invite". With
	// "waitlist", people leave an e-mail address; an admin accepts it (Settings > Waitlist or `nevis-server waitlist
	// accept`) and the e-mailed invitation lets them sign up. An invite code from InviteCodes also works in this mode. In
	// both modes, an admin can also make invite codes in Settings > Invites (stored in the database, see store.InviteCode).
	Registration string
	InviteCodes  map[string]bool
	// PowBits is the difficulty of the sign-up proof of work (0 = off).
	PowBits int
	// SignupsPerHour limits sign-ups from one address (0 = the default, 30). Raised only for automated test runs.
	SignupsPerHour int
	// QuotaBytes is the storage limit per account (0 = none).
	QuotaBytes int64
	// DataDir holds the blob files (DATA_DIR/blobs, DATA_DIR/staging). Empty = the blob endpoints answer 501 (some unit tests).
	DataDir string
	// MaxBlobBytes is the largest single attachment (0 = the default, 100 MB).
	MaxBlobBytes int64
	// WebDir, when set, is the built web app, served from this origin under a strict Content-Security-Policy.
	WebDir string
	// InsecureCookies lets the session cookie travel over plain http (development on localhost only).
	InsecureCookies bool
	// Mailer sends e-mail (nil = only logged). PublicURL is the address of the web app in e-mailed links (https://...).
	Mailer    mail.Sender
	PublicURL string
	// AdminUsers are the user names (lower case) that may manage the waitlist (ADMIN_USERS).
	AdminUsers map[string]bool
	// Cost is the scrypt cost of password hashes (tests use a cheap one).
	Cost auth.Cost

	Now func() time.Time
	Log *slog.Logger
}

type Server struct {
	Config
	st      *store.Store
	mux     *http.ServeMux
	limiter *auth.Limiter
	blobs   *blobs.Store
	mcp     *mcp.Engine
}

func New(st *store.Store, cfg Config) http.Handler {
	if cfg.Log == nil {
		cfg.Log = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	if cfg.Cost == (auth.Cost{}) {
		cfg.Cost = auth.DefaultCost
	}
	if cfg.MaxBlobBytes == 0 {
		cfg.MaxBlobBytes = 100 << 20
	}
	mcpEng, err := mcp.NewEngine()
	if err != nil {
		panic("mcp engine: " + err.Error())
	}
	s := &Server{Config: cfg, st: st, mux: http.NewServeMux(), limiter: auth.NewLimiter(cfg.Now), mcp: mcpEng}
	if cfg.DataDir != "" {
		b, err := blobs.New(cfg.DataDir)
		if err != nil {
			panic("blob store: " + err.Error())
		}
		s.blobs = b
	}
	s.routes()
	return s.middleware(s.mux)
}

func (s *Server) routes() {
	s.mux.HandleFunc("GET /v1/health", s.health)
	s.mux.HandleFunc("GET /v1/auth/challenge", s.challenge)
	s.mux.HandleFunc("POST /v1/auth/signup", s.signup)
	s.mux.HandleFunc("POST /v1/auth/signin", s.signin)
	s.mux.HandleFunc("POST /v1/auth/recover", s.recoverAccount)
	s.mux.HandleFunc("POST /v1/auth/signout", s.authed(s.signout))
	s.mux.HandleFunc("POST /v1/waitlist", s.joinWaitlist)
	s.mux.HandleFunc("POST /v1/auth/email/verify", s.verifyEmail)
	s.mux.HandleFunc("POST /v1/auth/password/forgot", s.forgotPassword)
	s.mux.HandleFunc("POST /v1/auth/password/reset", s.resetPassword)
	s.mux.HandleFunc("PUT /v1/me/email", s.authed(s.setEmail))
	s.mux.HandleFunc("GET /v1/admin/waitlist", s.admin(s.adminWaitlist))
	s.mux.HandleFunc("POST /v1/admin/waitlist/accept", s.admin(s.adminWaitlistAccept))
	s.mux.HandleFunc("POST /v1/admin/waitlist/reject", s.admin(s.adminWaitlistReject))
	s.mux.HandleFunc("GET /v1/admin/invites", s.admin(s.adminInvites))
	s.mux.HandleFunc("POST /v1/admin/invites", s.admin(s.adminInviteCreate))
	s.mux.HandleFunc("POST /v1/admin/invites/revoke", s.admin(s.adminInviteRevoke))
	s.mux.HandleFunc("GET /v1/me", s.authed(s.me))
	s.mux.HandleFunc("GET /v1/me/appearance", s.authed(s.appearance))
	s.mux.HandleFunc("PATCH /v1/me/appearance", s.authed(s.appearance))
	s.mux.HandleFunc("GET /v1/ws", s.authed(s.listWorkspaces))
	s.mux.HandleFunc("POST /v1/ws", s.authed(s.createWorkspace))
	s.mux.HandleFunc("PATCH /v1/ws/{ws}", s.authed(s.renameWorkspace))
	s.mux.HandleFunc("DELETE /v1/ws/{ws}", s.authed(s.deleteWorkspace))
	s.mux.HandleFunc("GET /v1/devices", s.authed(s.listDevices))
	s.mux.HandleFunc("DELETE /v1/devices/{id}", s.authed(s.revokeDevice))
	s.mux.HandleFunc("GET /v1/mcp/tokens", s.authed(s.listMCPTokens))
	s.mux.HandleFunc("POST /v1/mcp/tokens", s.authed(s.createMCPToken))
	s.mux.HandleFunc("DELETE /v1/mcp/tokens/{id}", s.authed(s.revokeMCPToken))
	s.mux.HandleFunc("GET /.well-known/oauth-protected-resource", s.oauthProtectedResource)
	s.mux.HandleFunc("GET /.well-known/oauth-protected-resource/mcp", s.oauthProtectedResource)
	s.mux.HandleFunc("GET /.well-known/oauth-authorization-server", s.oauthAuthorizationServer)
	s.mux.HandleFunc("POST /oauth/register", s.oauthRegister)
	s.mux.HandleFunc("GET /oauth/authorize", s.oauthAuthorize)
	s.mux.HandleFunc("POST /oauth/authorize", s.oauthAuthorize)
	s.mux.HandleFunc("POST /oauth/token", s.oauthToken)
	s.mux.HandleFunc("/mcp", s.handleMCP)
	s.mux.HandleFunc("POST /v1/ws/{ws}/ops", s.authed(s.push))
	s.mux.HandleFunc("GET /v1/ws/{ws}/ops", s.authed(s.pull))
	s.mux.HandleFunc("GET /v1/ws/{ws}/snapshots/candidates", s.authed(s.snapshotCandidates))
	s.mux.HandleFunc("PUT /v1/ws/{ws}/blobs/{sha}", s.authed(s.putBlob))
	s.mux.HandleFunc("HEAD /v1/ws/{ws}/blobs/{sha}", s.authed(s.headBlob))
	s.mux.HandleFunc("GET /v1/ws/{ws}/blobs/{sha}", s.authed(s.getBlob))
	s.mux.HandleFunc("POST /v1/ws/{ws}/blobs/refs", s.authed(s.blobRefs))
	s.mux.HandleFunc("GET /v1/ws/{ws}/pages/{page}/share", s.authed(s.getPageShare))
	s.mux.HandleFunc("POST /v1/ws/{ws}/pages/{page}/share", s.authed(s.upsertPageShare))
	s.mux.HandleFunc("DELETE /v1/ws/{ws}/pages/{page}/share", s.authed(s.deletePageShare))
	s.mux.HandleFunc("GET /v1/public/share/{token}", s.getPublicShare)
	s.mux.HandleFunc("POST /v1/public/share/{token}/unlock", s.unlockPublicShare)
	if s.WebDir != "" {
		s.mux.HandleFunc("/", s.webApp)
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	b, err := json.Marshal(v)
	if err != nil {
		status, b = 500, []byte(`{"error":{"code":"internal","message":"encoding failed","retryable":true}}`)
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_, _ = w.Write(b)
}

type apiError struct {
	Code      string         `json:"code"`
	Message   string         `json:"message"`
	Retryable bool           `json:"retryable"`
	Extra     map[string]any `json:"-"`
}

// fail answers `{"error":{"code","message","retryable", ...extra}}` (ADR-0005).
func fail(w http.ResponseWriter, status int, code, msg string, retryable bool, extra ...map[string]any) {
	body := map[string]any{"code": code, "message": msg, "retryable": retryable}
	for _, e := range extra {
		for k, v := range e {
			body[k] = v
		}
	}
	if status == 429 {
		if r, ok := body["retry"].(int); ok {
			w.Header().Set("Retry-After", itoa(r))
		}
	}
	writeJSON(w, status, map[string]any{"error": body})
}

func failErr(w http.ResponseWriter, e *apierr.Error) {
	extra := map[string]any{}
	for k, v := range e.Extra {
		extra[k] = v
	}
	fail(w, e.Status, e.Code, e.Code, e.Status == 429 || e.Status >= 500, extra)
}

func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]any{"ok": true, "name": "nevis", "version": s.Version, "proto": Proto, "minProto": MinProto, "registration": s.registration(), "powBits": s.PowBits, "email": s.mailer().Enabled(),
		"inviteCodes": s.registration() == "invite" || (s.registration() == "waitlist" && (len(s.InviteCodes) > 0 || s.hasInviteCodes(r.Context())))})
}

// hasInviteCodes is true when an admin made an invite code in Settings that still makes accounts.
func (s *Server) hasInviteCodes(ctx context.Context) bool {
	ok, err := s.st.HasInviteCodes(ctx)
	return err == nil && ok
}

func (s *Server) registration() string {
	if s.Registration == "" {
		return "closed"
	}
	return s.Registration
}
