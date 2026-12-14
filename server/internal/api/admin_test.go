package api

import (
	"strings"
	"testing"
)

func TestAdminWaitlistPage(t *testing.T) {
	box := newOutbox()
	m := newM4(t, func(c *Config) {
		c.Registration = "waitlist"
		c.Mailer = box
		c.PublicURL = "https://nevis.example"
		c.AdminUsers = map[string]bool{"boss": true}
	})
	// the admin account itself comes in through the waitlist
	m.do(t, "POST", "/v1/waitlist", m.pow(t, map[string]any{"email": "boss@example.com"}), nil)
	AcceptWaitlist(t.Context(), m.st, box, "https://nevis.example", "boss@example.com")
	inv := tokenIn(t, box.next(t), "invite")
	boss := m.do(t, "POST", "/v1/auth/signup", m.pow(t, map[string]any{"username": "boss", "password": "correct horse battery", "client": "device", "invite": inv}), nil).body["token"].(string)
	m.do(t, "POST", "/v1/waitlist", m.pow(t, map[string]any{"email": "kim@example.com"}), nil)
	AcceptWaitlist(t.Context(), m.st, box, "https://nevis.example", "kim@example.com")
	kim := m.do(t, "POST", "/v1/auth/signup", m.pow(t, map[string]any{"username": "kim", "password": "correct horse battery", "client": "device", "invite": tokenIn(t, box.next(t), "invite")}), nil).body["token"].(string)

	if me := m.do(t, "GET", "/v1/me", nil, bearer(boss)); me.body["account"].(map[string]any)["admin"] != true {
		t.Fatalf("boss is an admin: %v", me.body)
	}
	if me := m.do(t, "GET", "/v1/me", nil, bearer(kim)); me.body["account"].(map[string]any)["admin"] != false {
		t.Fatalf("kim is not an admin: %v", me.body)
	}
	for _, r := range []resp{
		m.do(t, "GET", "/v1/admin/waitlist", nil, bearer(kim)),
		m.do(t, "POST", "/v1/admin/waitlist/accept", map[string]any{"email": "x@example.com"}, bearer(kim)),
		m.do(t, "POST", "/v1/admin/waitlist/reject", map[string]any{"email": "x@example.com"}, bearer(kim)),
	} {
		if r.code != 403 || code(r) != "forbidden" {
			t.Fatalf("a non-admin reached an admin route: %d %v", r.code, r.body)
		}
	}
	if r := m.do(t, "GET", "/v1/admin/waitlist", nil, nil); r.code != 401 {
		t.Fatalf("no session: %d", r.code)
	}

	for _, e := range []string{"a@example.com", "b@example.com"} {
		m.do(t, "POST", "/v1/waitlist", m.pow(t, map[string]any{"email": e}), nil)
	}
	list := m.do(t, "GET", "/v1/admin/waitlist", nil, bearer(boss))
	if entries := list.body["entries"].([]any); len(entries) != 2 || entries[0].(map[string]any)["email"] != "a@example.com" {
		t.Fatalf("pending list: %v", list.body)
	}
	if all := m.do(t, "GET", "/v1/admin/waitlist?status=all", nil, bearer(boss)); len(all.body["entries"].([]any)) != 4 {
		t.Fatalf("all: %v", all.body)
	}
	if bad := m.do(t, "GET", "/v1/admin/waitlist?status=nope", nil, bearer(boss)); code(bad) != "bad_request" {
		t.Fatalf("bad status: %v", bad.body)
	}

	acc := m.do(t, "POST", "/v1/admin/waitlist/accept", map[string]any{"email": "A@example.com"}, bearer(boss))
	if acc.code != 200 || acc.body["sent"] != true || acc.body["link"] != nil {
		t.Fatalf("accept: %d %v", acc.code, acc.body)
	}
	if mail := box.next(t); mail.To != "a@example.com" || !strings.Contains(mail.Text, "https://nevis.example/#invite=") {
		t.Fatalf("invitation: %+v", mail)
	}
	if rej := m.do(t, "POST", "/v1/admin/waitlist/reject", map[string]any{"email": "b@example.com"}, bearer(boss)); rej.code != 200 {
		t.Fatalf("reject: %d %v", rej.code, rej.body)
	}
	if nf := m.do(t, "POST", "/v1/admin/waitlist/accept", map[string]any{"email": "nobody@example.com"}, bearer(boss)); nf.code != 404 || code(nf) != "not_found" {
		t.Fatalf("unknown: %d %v", nf.code, nf.body)
	}
	if nf := m.do(t, "POST", "/v1/admin/waitlist/reject", map[string]any{"email": "kim@example.com"}, bearer(boss)); code(nf) != "not_found" {
		t.Fatalf("a joined address was rejected: %v", nf.body)
	}
	if pending := m.do(t, "GET", "/v1/admin/waitlist", nil, bearer(boss)); len(pending.body["entries"].([]any)) != 0 {
		t.Fatalf("pending after decisions: %v", pending.body)
	}
}

func TestAdminAcceptWithoutSMTPReturnsTheLink(t *testing.T) {
	m := newM4(t, func(c *Config) {
		c.Registration = "open"
		c.PublicURL = "https://nevis.example"
		c.AdminUsers = map[string]bool{"root": true}
	})
	tok := m.signup(t, "root", "device").body["token"].(string)
	m.st.JoinWaitlist(t.Context(), "c@example.com")
	acc := m.do(t, "POST", "/v1/admin/waitlist/accept", map[string]any{"email": "c@example.com"}, bearer(tok))
	if acc.code != 200 || acc.body["sent"] != false || !strings.HasPrefix(acc.body["link"].(string), "https://nevis.example/#invite=") {
		t.Fatalf("accept without SMTP: %d %v", acc.code, acc.body)
	}
}
