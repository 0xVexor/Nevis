package api

import (
	"context"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/nevis-app/nevis/server/internal/auth"
	nmail "github.com/nevis-app/nevis/server/internal/mail"
)

// outbox is a fake mail sender: it keeps every message.
type outbox struct {
	mu   sync.Mutex
	msgs []nmail.Message
	got  chan nmail.Message
}

func newOutbox() *outbox { return &outbox{got: make(chan nmail.Message, 32)} }

func (o *outbox) Enabled() bool { return true }
func (o *outbox) Send(_ context.Context, m nmail.Message) error {
	o.mu.Lock()
	o.msgs = append(o.msgs, m)
	o.mu.Unlock()
	o.got <- m
	return nil
}

// next waits for the next message.
func (o *outbox) next(t *testing.T) nmail.Message {
	t.Helper()
	select {
	case m := <-o.got:
		return m
	case <-time.After(5 * time.Second):
		t.Fatal("no e-mail was sent")
	}
	return nmail.Message{}
}

func (o *outbox) none(t *testing.T) {
	t.Helper()
	select {
	case m := <-o.got:
		t.Fatalf("an e-mail was sent: %+v", m)
	case <-time.After(200 * time.Millisecond):
	}
}

var fragToken = regexp.MustCompile(`#(invite|verify|reset)=([A-Za-z0-9_-]+)`)

func tokenIn(t *testing.T, m nmail.Message, kind string) string {
	t.Helper()
	got := fragToken.FindStringSubmatch(m.Text)
	if got == nil || got[1] != kind {
		t.Fatalf("no %s link in %q", kind, m.Text)
	}
	if !strings.Contains(m.Text, "https://nevis.example/#"+kind+"=") {
		t.Fatalf("the link must use PUBLIC_URL: %q", m.Text)
	}
	return got[2]
}

func (m *m4) pow(t *testing.T, body map[string]any) map[string]any {
	t.Helper()
	c := m.do(t, "GET", "/v1/auth/challenge", nil, nil)
	ch, _ := c.body["challenge"].(string)
	body["challenge"] = ch
	body["counter"] = auth.SolvePow(ch, int(c.body["bits"].(float64)))
	return body
}

func newMailM4(t *testing.T, reg string) (*m4, *outbox) {
	box := newOutbox()
	m := newM4(t, func(c *Config) {
		c.Registration = reg
		c.Mailer = box
		c.PublicURL = "https://nevis.example/"
	})
	return m, box
}

func TestWaitlistInvitationIsTheOnlyWayIn(t *testing.T) {
	m, box := newMailM4(t, "waitlist")
	if h := m.do(t, "GET", "/v1/health", nil, nil); h.body["registration"] != "waitlist" || h.body["email"] != true {
		t.Fatalf("health: %v", h.body)
	}
	if r := m.signup(t, "dave", "device"); r.code != 403 || code(r) != "waitlist_only" {
		t.Fatalf("sign-up without an invitation: %d %v", r.code, r.body)
	}
	if r := m.do(t, "POST", "/v1/waitlist", m.pow(t, map[string]any{"email": "not-an-address"}), nil); code(r) != "bad_email" {
		t.Fatalf("bad address: %v", r.body)
	}
	for i := 0; i < 2; i++ { // a known address gets the same answer as a new one
		if r := m.do(t, "POST", "/v1/waitlist", m.pow(t, map[string]any{"email": "  Dave@Example.COM "}), nil); r.code != 202 {
			t.Fatalf("join %d: %d %v", i, r.code, r.body)
		}
	}
	if r := m.do(t, "POST", "/v1/waitlist", map[string]any{"email": "eve@example.com"}, nil); r.code != 400 {
		t.Fatalf("join without proof of work: %d %v", r.code, r.body)
	}
	box.none(t) // joining sends nothing: the list cannot be used to mail strangers
	list, err := m.st.Waitlist(context.Background(), "pending")
	if err != nil || len(list) != 1 || list[0].Email != "dave@example.com" {
		t.Fatalf("pending list: %v %v", list, err)
	}

	link, sent, err := AcceptWaitlist(context.Background(), m.st, box, "https://nevis.example", "dave@example.com")
	if err != nil || !sent || !strings.HasPrefix(link, "https://nevis.example/#invite=") {
		t.Fatalf("accept: %q %v %v", link, sent, err)
	}
	mail := box.next(t)
	invite := tokenIn(t, mail, "invite")
	if mail.To != "dave@example.com" {
		t.Fatalf("to %q", mail.To)
	}
	if _, _, err := AcceptWaitlist(context.Background(), m.st, box, "https://nevis.example", "nobody@example.com"); err == nil {
		t.Fatal("an address that never joined was accepted")
	}

	signup := func(user, invite string) resp {
		return m.do(t, "POST", "/v1/auth/signup", m.pow(t, map[string]any{"username": user, "password": "correct horse battery", "client": "device", "invite": invite}), nil)
	}
	if r := signup("dave", "wrong-token"); code(r) != "bad_invite" {
		t.Fatalf("wrong invitation: %v", r.body)
	}
	r := signup("dave", invite)
	if r.code != 200 {
		t.Fatalf("sign-up with the invitation: %d %v", r.code, r.body)
	}
	me := m.do(t, "GET", "/v1/me", nil, bearer(r.body["token"].(string)))
	acct := me.body["account"].(map[string]any)
	if acct["email"] != "dave@example.com" || acct["emailVerified"] != true {
		t.Fatalf("the invitation proves the address: %v", acct)
	}
	if r := signup("dave2", invite); code(r) != "bad_invite" {
		t.Fatalf("an invitation was used twice: %v", r.body)
	}
	// the verified address signs in like the user name
	if in := m.do(t, "POST", "/v1/auth/signin", map[string]any{"username": "DAVE@example.com", "password": "correct horse battery", "client": "device"}, nil); in.code != 200 {
		t.Fatalf("sign-in with the address: %d %v", in.code, in.body)
	}
	if joined, _ := m.st.Waitlist(context.Background(), "joined"); len(joined) != 1 {
		t.Fatalf("joined: %v", joined)
	}
	if _, _, err := AcceptWaitlist(context.Background(), m.st, box, "https://nevis.example", "dave@example.com"); err == nil {
		t.Fatal("a joined address got a second invitation")
	}
}

func TestRejectedOrExpiredInvitationDoesNotWork(t *testing.T) {
	m, box := newMailM4(t, "waitlist")
	ctx := context.Background()
	for _, e := range []string{"a@example.com", "b@example.com"} {
		if _, err := m.st.JoinWaitlist(ctx, e); err != nil {
			t.Fatal(err)
		}
	}
	AcceptWaitlist(ctx, m.st, box, "https://nevis.example", "a@example.com")
	invA := tokenIn(t, box.next(t), "invite")
	if err := m.st.RejectWaitlist(ctx, "a@example.com"); err != nil {
		t.Fatal(err)
	}
	if r := m.do(t, "POST", "/v1/auth/signup", m.pow(t, map[string]any{"username": "anna", "password": "correct horse battery", "client": "device", "invite": invA}), nil); code(r) != "bad_invite" {
		t.Fatalf("a rejected invitation worked: %v", r.body)
	}
	AcceptWaitlist(ctx, m.st, box, "https://nevis.example", "b@example.com")
	invB := tokenIn(t, box.next(t), "invite")
	m.st.SetClock(func() time.Time { return time.Now().Add(InviteTTL + time.Hour) })
	if r := m.do(t, "POST", "/v1/auth/signup", m.pow(t, map[string]any{"username": "bert", "password": "correct horse battery", "client": "device", "invite": invB}), nil); code(r) != "bad_invite" {
		t.Fatalf("an expired invitation worked: %v", r.body)
	}
}

func TestEmailVerifyAndPasswordReset(t *testing.T) {
	m, box := newMailM4(t, "open")
	r := m.do(t, "POST", "/v1/auth/signup", m.pow(t, map[string]any{"username": "erin", "password": "correct horse battery", "client": "device", "email": "Erin@Example.com"}), nil)
	if r.code != 200 {
		t.Fatalf("signup: %d %v", r.code, r.body)
	}
	tok := r.body["token"].(string)
	verify := tokenIn(t, box.next(t), "verify")

	// an address that is not verified cannot sign in or get a reset link
	if in := m.do(t, "POST", "/v1/auth/signin", map[string]any{"username": "erin@example.com", "password": "correct horse battery", "client": "device"}, nil); in.code != 401 {
		t.Fatalf("an unverified address signed in: %d", in.code)
	}
	if f := m.do(t, "POST", "/v1/auth/password/forgot", m.pow(t, map[string]any{"email": "erin@example.com"}), nil); f.code != 202 {
		t.Fatalf("forgot: %d %v", f.code, f.body)
	}
	box.none(t)

	if v := m.do(t, "POST", "/v1/auth/email/verify", map[string]any{"token": verify}, nil); v.code != 200 {
		t.Fatalf("verify: %d %v", v.code, v.body)
	}
	if v := m.do(t, "POST", "/v1/auth/email/verify", map[string]any{"token": verify}, nil); code(v) != "bad_token" {
		t.Fatalf("a verify link worked twice: %v", v.body)
	}

	// another account cannot verify the same address
	r2 := m.do(t, "POST", "/v1/auth/signup", m.pow(t, map[string]any{"username": "mallory", "password": "correct horse battery", "client": "device", "email": "erin@example.com"}), nil)
	if r2.code != 200 {
		t.Fatalf("an unverified copy of an address is allowed: %d %v", r2.code, r2.body)
	}
	if v := m.do(t, "POST", "/v1/auth/email/verify", map[string]any{"token": tokenIn(t, box.next(t), "verify")}, nil); code(v) != "email_taken" {
		t.Fatalf("a second account verified a taken address: %v", v.body)
	}

	// forgot: the same answer for a known and an unknown address; only the known one gets a link
	if f := m.do(t, "POST", "/v1/auth/password/forgot", m.pow(t, map[string]any{"email": "nobody@example.com"}), nil); f.code != 202 {
		t.Fatalf("forgot unknown: %d", f.code)
	}
	box.none(t)
	if f := m.do(t, "POST", "/v1/auth/password/forgot", m.pow(t, map[string]any{"email": "erin@example.com"}), nil); f.code != 202 {
		t.Fatalf("forgot: %d", f.code)
	}
	mail := box.next(t)
	reset := tokenIn(t, mail, "reset")
	if !strings.Contains(mail.Text, "erin") {
		t.Fatalf("the reset mail names the user name: %q", mail.Text)
	}
	if x := m.do(t, "POST", "/v1/auth/password/reset", map[string]any{"token": reset, "newPassword": "short"}, nil); code(x) != "weak_password" {
		t.Fatalf("weak: %v", x.body)
	}
	if x := m.do(t, "POST", "/v1/auth/password/reset", map[string]any{"token": reset, "newPassword": "a brand new password"}, nil); x.code != 200 {
		t.Fatalf("reset: %d %v", x.code, x.body)
	}
	if x := m.do(t, "POST", "/v1/auth/password/reset", map[string]any{"token": reset, "newPassword": "another new password"}, nil); code(x) != "bad_token" {
		t.Fatalf("a reset link worked twice: %v", x.body)
	}
	if old := m.do(t, "GET", "/v1/me", nil, bearer(tok)); old.code != 401 {
		t.Fatalf("a session survived the reset: %d", old.code)
	}
	if in := m.do(t, "POST", "/v1/auth/signin", map[string]any{"username": "erin@example.com", "password": "a brand new password", "client": "device"}, nil); in.code != 200 {
		t.Fatalf("sign-in with the new password: %d %v", in.code, in.body)
	}
}

func TestResetLinkExpires(t *testing.T) {
	m, box := newMailM4(t, "open")
	r := m.do(t, "POST", "/v1/auth/signup", m.pow(t, map[string]any{"username": "fay", "password": "correct horse battery", "client": "device", "email": "fay@example.com"}), nil)
	m.do(t, "POST", "/v1/auth/email/verify", map[string]any{"token": tokenIn(t, box.next(t), "verify")}, nil)
	_ = r
	m.do(t, "POST", "/v1/auth/password/forgot", m.pow(t, map[string]any{"email": "fay@example.com"}), nil)
	reset := tokenIn(t, box.next(t), "reset")
	m.st.SetClock(func() time.Time { return time.Now().Add(resetTTL + time.Minute) })
	if x := m.do(t, "POST", "/v1/auth/password/reset", map[string]any{"token": reset, "newPassword": "a brand new password"}, nil); code(x) != "bad_token" {
		t.Fatalf("an expired reset link worked: %v", x.body)
	}
}

func TestChangeEmailSendsANewLink(t *testing.T) {
	m, box := newMailM4(t, "open")
	r := m.signup(t, "gus", "device")
	tok := r.body["token"].(string)
	if x := m.do(t, "PUT", "/v1/me/email", map[string]any{"email": "bad"}, bearer(tok)); code(x) != "bad_email" {
		t.Fatalf("bad: %v", x.body)
	}
	if x := m.do(t, "PUT", "/v1/me/email", map[string]any{"email": "gus@example.com"}, bearer(tok)); x.code != 200 {
		t.Fatalf("set: %d %v", x.code, x.body)
	}
	first := tokenIn(t, box.next(t), "verify")
	m.do(t, "PUT", "/v1/me/email", map[string]any{"email": "gus@example.org"}, bearer(tok))
	second := tokenIn(t, box.next(t), "verify")
	if x := m.do(t, "POST", "/v1/auth/email/verify", map[string]any{"token": first}, nil); code(x) != "bad_token" {
		t.Fatalf("the link for the old address still works: %v", x.body)
	}
	if x := m.do(t, "POST", "/v1/auth/email/verify", map[string]any{"token": second}, nil); x.code != 200 {
		t.Fatalf("verify: %d %v", x.code, x.body)
	}
	me := m.do(t, "GET", "/v1/me", nil, bearer(tok))
	if a := me.body["account"].(map[string]any); a["email"] != "gus@example.org" || a["emailVerified"] != true {
		t.Fatalf("me: %v", a)
	}
}

func TestWaitlistIsClosedInOtherModes(t *testing.T) {
	m, _ := newMailM4(t, "invite")
	if r := m.do(t, "POST", "/v1/waitlist", m.pow(t, map[string]any{"email": "x@example.com"}), nil); r.code != 403 || code(r) != "registration_closed" {
		t.Fatalf("waitlist in invite mode: %d %v", r.code, r.body)
	}
}

func TestNormalizeEmail(t *testing.T) {
	for in, want := range map[string]string{
		" A@B.CO ": "a@b.co", "a@b": "", "Name <a@b.co>": "", "a@b.co.": "", "@b.co": "", "a b@c.co": "", "": "",
	} {
		if got := NormalizeEmail(in); got != want {
			t.Errorf("NormalizeEmail(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestWaitlistModeAlsoTakesInviteCodes(t *testing.T) {
	m := newM4(t, func(c *Config) {
		c.Registration = "waitlist"
		c.InviteCodes = map[string]bool{"friend-code": true}
		c.PublicURL = "https://nevis.example"
	})
	if h := m.do(t, "GET", "/v1/health", nil, nil); h.body["inviteCodes"] != true {
		t.Fatalf("health: %v", h.body)
	}
	if r := m.do(t, "POST", "/v1/auth/signup", m.pow(t, map[string]any{"username": "hana", "password": "correct horse battery", "client": "device", "invite": "friend-code"}), nil); r.code != 200 {
		t.Fatalf("invite code on a waitlist server: %d %v", r.code, r.body)
	}
	if r := m.do(t, "POST", "/v1/auth/signup", m.pow(t, map[string]any{"username": "ivan", "password": "correct horse battery", "client": "device", "invite": "wrong-code"}), nil); code(r) != "bad_invite" {
		t.Fatalf("a wrong code: %v", r.body)
	}
	if r := m.do(t, "POST", "/v1/waitlist", m.pow(t, map[string]any{"email": "jo@example.com"}), nil); r.code != 202 {
		t.Fatalf("the waitlist still works: %d", r.code)
	}
	plain := newM4(t, func(c *Config) { c.Registration = "waitlist"; c.PublicURL = "https://nevis.example" })
	if h := plain.do(t, "GET", "/v1/health", nil, nil); h.body["inviteCodes"] != false {
		t.Fatalf("no codes: %v", h.body)
	}
}

func TestMailsHaveRTLHTMLAndText(t *testing.T) {
	for _, kind := range []string{"invite", "verify", "reset"} {
		m, err := composeMail(kind, "a@example.com", "https://nevis.example/#reset=abc_DEF-1", "sara")
		if err != nil {
			t.Fatal(err)
		}
		for _, want := range []string{`<html lang="fa" dir="rtl">`, `dir="rtl" align="right"`, `dir="ltr" align="left"`, `href="https://nevis.example/#reset=abc_DEF-1"`, "nevis.example</p>"} {
			if !strings.Contains(m.HTML, want) {
				t.Errorf("%s: no %q in the HTML", kind, want)
			}
		}
		if !strings.Contains(m.Text, "https://nevis.example/#reset=abc_DEF-1") || !strings.Contains(m.Subject, " · ") {
			t.Errorf("%s: text %q subject %q", kind, m.Text, m.Subject)
		}
		if kind == "reset" && (!strings.Contains(m.HTML, "sara") || strings.Contains(m.HTML, "{name}")) {
			t.Errorf("reset: the user name is not filled in")
		}
	}
	if m, _ := composeMail("reset", "a@example.com", "https://x.example/#reset=t", `<b>x</b>`); strings.Contains(m.HTML, "<b>x</b>") {
		t.Error("the user name must be escaped in the HTML")
	}
}
