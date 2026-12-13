package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/nevis-app/nevis/server/internal/auth"
	nmail "github.com/nevis-app/nevis/server/internal/mail"
	"github.com/nevis-app/nevis/server/internal/store"
)

// E-mail flows: the waitlist, the address check (verify) and the password reset by e-mail. Every link holds a one-time
// random token; the database keeps only its SHA-256. Links use the fragment (`/#reset=...`): a browser never sends the
// fragment to a server, so the token is not in any access log.

const (
	InviteTTL = 7 * 24 * time.Hour
	verifyTTL = 48 * time.Hour
	resetTTL  = 30 * time.Minute

	waitlistPerIPHour = 10
	forgotPerIPHour   = 10
	forgotPerMailHour = 3
	emailPerAcctHour  = 5
)

// NormalizeEmail returns the lower-case address, or "" when it is not one plain address.
func NormalizeEmail(v string) string {
	v = strings.ToLower(strings.TrimSpace(v))
	if v == "" || len(v) > 254 {
		return ""
	}
	a, err := mail.ParseAddress(v)
	if err != nil || a.Address != v || a.Name != "" {
		return ""
	}
	at := strings.LastIndexByte(v, '@')
	if at < 1 || !strings.Contains(v[at+1:], ".") || strings.HasSuffix(v, ".") {
		return ""
	}
	return v
}

func (s *Server) mailer() nmail.Sender {
	if s.Mailer != nil {
		return s.Mailer
	}
	return nmail.Log{L: s.Log, ShowText: s.DevMode}
}

// link is an absolute link into the web app. PUBLIC_URL is the only source in production: a link built from the request's
// Host header could point a reset e-mail at a host an attacker chose.
func (s *Server) link(r *http.Request, fragment string) string {
	base := strings.TrimRight(s.PublicURL, "/")
	if base == "" && s.DevMode && r != nil {
		scheme := "http"
		if r.TLS != nil {
			scheme = "https"
		}
		base = scheme + "://" + r.Host
	}
	return base + "/#" + fragment
}

// sendLater sends in the background, so that the answer takes the same time whether or not a message goes out.
func (s *Server) sendLater(m nmail.Message) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
		defer cancel()
		if err := s.mailer().Send(ctx, m); err != nil {
			s.Log.Error("mail", "to", m.To, "subject", m.Subject, "err", err)
		}
	}()
}

// joinWaitlist: POST /v1/waitlist {email, challenge, counter}. The answer is the same for a new and a known address.
func (s *Server) joinWaitlist(w http.ResponseWriter, r *http.Request) {
	var in credentials
	if !readJSON(w, r, &in) {
		return
	}
	if s.registration() != "waitlist" {
		fail(w, 403, "registration_closed", "this server has no waitlist", false)
		return
	}
	email := NormalizeEmail(in.Email)
	if email == "" {
		fail(w, 400, "bad_email", "the e-mail address is not valid", false)
		return
	}
	if ok, retry := s.limiter.Hit("waitlist:"+clientIP(r), waitlistPerIPHour, time.Hour); !ok {
		failErr(w, rateLimited(retry))
		return
	}
	if e := s.takePow(r.Context(), in); e != nil {
		failErr(w, e)
		return
	}
	added, err := s.st.JoinWaitlist(r.Context(), email)
	if err != nil {
		s.Log.Error("waitlist", "err", err)
		fail(w, 500, "internal", "could not save the address", true)
		return
	}
	if added {
		s.Log.Info("waitlist: new address", "pending", true)
	}
	writeJSON(w, 202, map[string]any{"ok": true})
}

// AcceptWaitlist gives an address an invitation and e-mails it. It returns the link, so that an admin can send it by hand
// when SMTP is not set up. The CLI (`nevis-server waitlist accept`) calls it.
func AcceptWaitlist(ctx context.Context, st *store.Store, sender nmail.Sender, publicURL, email string) (link string, sent bool, err error) {
	email = NormalizeEmail(email)
	if email == "" {
		return "", false, errors.New("not a valid e-mail address")
	}
	token := auth.NewSecret()
	if err := st.AcceptWaitlist(ctx, email, auth.SHA256Hex(token), InviteTTL); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return "", false, fmt.Errorf("%s is not on the waitlist, or already has an account", email)
		}
		return "", false, err
	}
	link = strings.TrimRight(publicURL, "/") + "/#invite=" + token
	if sender == nil || !sender.Enabled() {
		return link, false, nil
	}
	err = sender.Send(ctx, nmail.Message{To: email, Subject: "Your Nevis account is ready · حساب Nevis شما آماده است", Text: fmt.Sprintf(
		"Hello,\n\nYou are off the Nevis waitlist. Open this link to choose a user name and a password:\n\n%s\n\nThe link works once and for 7 days.\n\n"+
			"سلام،\n\nنوبت شما در فهرست انتظار Nevis رسید. برای انتخاب نام کاربری و گذرواژه این پیوند را باز کنید:\n\n%s\n\nاین پیوند یک بار و تا ۷ روز کار می‌کند.\n", link, link)})
	if err != nil {
		return link, false, err
	}
	return link, true, nil
}

func (s *Server) sendVerify(r *http.Request, accountID, email string) error {
	token := auth.NewSecret()
	if err := s.st.NewEmailToken(r.Context(), auth.SHA256Hex(token), "verify", accountID, email, verifyTTL); err != nil {
		return err
	}
	link := s.link(r, "verify="+token)
	s.sendLater(nmail.Message{To: email, Subject: "Confirm your e-mail for Nevis · تأیید ایمیل در Nevis", Text: fmt.Sprintf(
		"Hello,\n\nOpen this link to confirm this address for your Nevis account:\n\n%s\n\nThe link works once and for 48 hours. If you did not ask for this, ignore this e-mail.\n\n"+
			"سلام،\n\nبرای تأیید این نشانی برای حساب Nevis خود این پیوند را باز کنید:\n\n%s\n\nاین پیوند یک بار و تا ۴۸ ساعت کار می‌کند. اگر شما این را نخواسته‌اید، این ایمیل را نادیده بگیرید.\n", link, link)})
	return nil
}

// setEmail: PUT /v1/me/email {email}. A new (or the same) address gets a new verify link; "" removes the address.
func (s *Server) setEmail(w http.ResponseWriter, r *http.Request, p *store.Principal) {
	if p.Dev {
		fail(w, 403, "forbidden", "the development token has no account", false)
		return
	}
	var in credentials
	if !readJSON(w, r, &in) {
		return
	}
	email := ""
	if strings.TrimSpace(in.Email) != "" {
		if email = NormalizeEmail(in.Email); email == "" {
			fail(w, 400, "bad_email", "the e-mail address is not valid", false)
			return
		}
	}
	if ok, retry := s.limiter.Hit("email:"+p.AccountID, emailPerAcctHour, time.Hour); !ok {
		failErr(w, rateLimited(retry))
		return
	}
	if err := s.st.SetEmail(r.Context(), p.AccountID, email); err != nil {
		if errors.Is(err, store.ErrEmailTaken) {
			fail(w, 409, "email_taken", "another account uses this e-mail address", false)
			return
		}
		fail(w, 500, "internal", "could not save the address", true)
		return
	}
	if email != "" {
		if err := s.sendVerify(r, p.AccountID, email); err != nil {
			fail(w, 500, "internal", "could not make the confirmation link", true)
			return
		}
	}
	writeJSON(w, 200, map[string]any{"ok": true, "email": email, "emailVerified": false})
}

// verifyEmail: POST /v1/auth/email/verify {token}.
func (s *Server) verifyEmail(w http.ResponseWriter, r *http.Request) {
	var in credentials
	if !readJSON(w, r, &in) {
		return
	}
	if _, err := s.st.VerifyEmail(r.Context(), auth.SHA256Hex(strings.TrimSpace(in.Token))); err != nil {
		if errors.Is(err, store.ErrTokenUsed) {
			fail(w, 400, "bad_token", "the link is wrong, used or expired", false)
			return
		}
		if errors.Is(err, store.ErrEmailTaken) {
			fail(w, 409, "email_taken", "another account uses this e-mail address", false)
			return
		}
		fail(w, 500, "internal", "could not confirm the address", true)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

// forgotPassword: POST /v1/auth/password/forgot {email, challenge, counter}. The answer never tells whether the address has an account.
func (s *Server) forgotPassword(w http.ResponseWriter, r *http.Request) {
	var in credentials
	if !readJSON(w, r, &in) {
		return
	}
	email := NormalizeEmail(in.Email)
	if email == "" {
		fail(w, 400, "bad_email", "the e-mail address is not valid", false)
		return
	}
	if ok, retry := s.limiter.Hit("forgot:"+clientIP(r), forgotPerIPHour, time.Hour); !ok {
		failErr(w, rateLimited(retry))
		return
	}
	if e := s.takePow(r.Context(), in); e != nil {
		failErr(w, e)
		return
	}
	// The per-address limit is silent: an answer that changed here would tell that the address is known. The lookup runs
	// after the answer, so the response time does not tell it either.
	if ok, _ := s.limiter.Hit("forgot:m:"+email, forgotPerMailHour, time.Hour); ok {
		base := s.link(r, "reset=")
		go s.sendReset(email, base)
	}
	writeJSON(w, 202, map[string]any{"ok": true})
}

func (s *Server) sendReset(email, base string) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	a, err := s.st.AccountByEmail(ctx, email)
	if err != nil {
		return // unknown or not confirmed: nothing is sent
	}
	token := auth.NewSecret()
	if err := s.st.NewEmailToken(ctx, auth.SHA256Hex(token), "reset", a.ID, email, resetTTL); err != nil {
		s.Log.Error("reset token", "err", err)
		return
	}
	link := base + token
	m := nmail.Message{To: email, Subject: "Reset your Nevis password · بازنشانی گذرواژهٔ Nevis", Text: fmt.Sprintf(
		"Hello %s,\n\nOpen this link to choose a new password:\n\n%s\n\nThe link works once and for 30 minutes. All your devices will be signed out. If you did not ask for this, ignore this e-mail: your password stays the same.\n\n"+
			"سلام %s،\n\nبرای انتخاب گذرواژهٔ تازه این پیوند را باز کنید:\n\n%s\n\nاین پیوند یک بار و تا ۳۰ دقیقه کار می‌کند. همهٔ دستگاه‌های شما از حساب خارج می‌شوند. اگر شما این را نخواسته‌اید، این ایمیل را نادیده بگیرید؛ گذرواژهٔ شما تغییر نمی‌کند.\n",
		a.Username, link, a.Username, link)}
	if err := s.mailer().Send(ctx, m); err != nil {
		s.Log.Error("mail", "to", email, "subject", m.Subject, "err", err)
	}
}

// resetPassword: POST /v1/auth/password/reset {token, newPassword}. It gives no session: the user signs in again.
func (s *Server) resetPassword(w http.ResponseWriter, r *http.Request) {
	var in credentials
	if !readJSON(w, r, &in) {
		return
	}
	if len([]rune(in.NewPassword)) < 8 {
		fail(w, 400, "weak_password", "the password needs at least 8 characters", false)
		return
	}
	hash, err := auth.HashPassword(in.NewPassword, s.Cost)
	if err != nil {
		fail(w, 500, "internal", "could not hash the password", true)
		return
	}
	if _, err := s.st.ResetPasswordWithToken(r.Context(), auth.SHA256Hex(strings.TrimSpace(in.Token)), hash); err != nil {
		if errors.Is(err, store.ErrTokenUsed) {
			fail(w, 400, "bad_token", "the link is wrong, used or expired", false)
			return
		}
		fail(w, 500, "internal", "could not reset the password", true)
		return
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}
