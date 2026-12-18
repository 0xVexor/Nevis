package api

import (
	"strings"
	"testing"
	"time"
)

func TestAdminInviteCodes(t *testing.T) {
	m := newM4(t, func(c *Config) {
		c.Registration = "waitlist"
		c.PublicURL = "https://nevis.example"
		c.InviteCodes = map[string]bool{"env-code": true}
		c.AdminUsers = map[string]bool{"boss": true}
	})
	signup := func(user, invite string) resp {
		return m.do(t, "POST", "/v1/auth/signup", m.pow(t, map[string]any{"username": user, "password": "correct horse battery", "client": "device", "invite": invite}), nil)
	}
	boss := signup("boss", "env-code").body["token"].(string)
	kim := signup("kim", "env-code").body["token"].(string)

	for _, r := range []resp{
		m.do(t, "GET", "/v1/admin/invites", nil, bearer(kim)),
		m.do(t, "POST", "/v1/admin/invites", map[string]any{"maxUses": 1}, bearer(kim)),
		m.do(t, "POST", "/v1/admin/invites/revoke", map[string]any{"id": "x"}, bearer(kim)),
	} {
		if r.code != 403 || code(r) != "forbidden" {
			t.Fatalf("a non-admin reached an invite route: %d %v", r.code, r.body)
		}
	}
	if bad := m.do(t, "POST", "/v1/admin/invites", map[string]any{"maxUses": -1}, bearer(boss)); code(bad) != "bad_request" {
		t.Fatalf("negative uses: %v", bad.body)
	}
	if bad := m.do(t, "POST", "/v1/admin/invites", map[string]any{"expiresInDays": 400}, bearer(boss)); code(bad) != "bad_request" {
		t.Fatalf("too long: %v", bad.body)
	}

	made := m.do(t, "POST", "/v1/admin/invites", map[string]any{"note": "  friends  ", "maxUses": 2, "expiresInDays": 7}, bearer(boss))
	if made.code != 200 {
		t.Fatalf("create: %d %v", made.code, made.body)
	}
	c := made.body["code"].(string)
	inv := made.body["invite"].(map[string]any)
	if len(c) != 14 || made.body["link"] != "https://nevis.example/#invite="+c || inv["note"] != "friends" || inv["prefix"] != c[:4] || inv["active"] != true || inv["createdBy"] != "boss" {
		t.Fatalf("create answer: %v", made.body)
	}
	if h := m.do(t, "GET", "/v1/health", nil, nil); h.body["inviteCodes"] != true {
		t.Fatalf("health: %v", h.body)
	}

	if r := signup("ann", c); r.code != 200 {
		t.Fatalf("sign-up with the code: %d %v", r.code, r.body)
	}
	// letter case, spaces and dashes do not matter
	if r := signup("bob", " "+strings.ToLower(strings.ReplaceAll(c, "-", ""))+" "); r.code != 200 {
		t.Fatalf("sign-up with the typed code: %d %v", r.code, r.body)
	}
	if r := signup("cyd", c); code(r) != "bad_invite" {
		t.Fatalf("a used-up code made a third account: %d %v", r.code, r.body)
	}

	list := m.do(t, "GET", "/v1/admin/invites", nil, bearer(boss)).body["codes"].([]any)
	got := list[0].(map[string]any)
	if len(list) != 1 || got["uses"] != float64(2) || got["active"] != false || len(got["usedBy"].([]any)) != 2 || got["usedBy"].([]any)[0] != "ann" {
		t.Fatalf("list: %v", list)
	}
	if strings.Contains(string(m.do(t, "GET", "/v1/admin/invites", nil, bearer(boss)).raw), c[5:]) {
		t.Fatalf("the list shows the full code")
	}

	open := m.do(t, "POST", "/v1/admin/invites", map[string]any{"maxUses": 0}, bearer(boss))
	oc := open.body["code"].(string)
	if open.body["invite"].(map[string]any)["expiresAt"] != float64(0) {
		t.Fatalf("no expiry: %v", open.body)
	}
	if r := signup("dee", oc); r.code != 200 {
		t.Fatalf("unlimited code: %d %v", r.code, r.body)
	}
	id := open.body["invite"].(map[string]any)["id"].(string)
	if r := m.do(t, "POST", "/v1/admin/invites/revoke", map[string]any{"id": id}, bearer(boss)); r.code != 200 {
		t.Fatalf("revoke: %d %v", r.code, r.body)
	}
	if r := m.do(t, "POST", "/v1/admin/invites/revoke", map[string]any{"id": id}, bearer(boss)); code(r) != "not_found" {
		t.Fatalf("revoke twice: %v", r.body)
	}
	if r := signup("eve", oc); code(r) != "bad_invite" {
		t.Fatalf("a revoked code made an account: %d %v", r.code, r.body)
	}
	if h := m.do(t, "GET", "/v1/health", nil, nil); h.body["inviteCodes"] != true {
		t.Fatalf("health keeps the env code: %v", h.body)
	}
}

func TestInviteModeTakesSettingsCodes(t *testing.T) {
	m := newM4(t, func(c *Config) {
		c.Registration = "invite"
		c.InviteCodes = map[string]bool{"first": true}
		c.AdminUsers = map[string]bool{"boss": true}
	})
	signup := func(user, invite string) resp {
		return m.do(t, "POST", "/v1/auth/signup", m.pow(t, map[string]any{"username": user, "password": "correct horse battery", "client": "device", "invite": invite}), nil)
	}
	boss := signup("boss", "first").body["token"].(string)
	made := m.do(t, "POST", "/v1/admin/invites", map[string]any{"maxUses": 1, "expiresInDays": 1}, bearer(boss))
	if _, ok := made.body["link"]; ok {
		t.Fatalf("a link without PUBLIC_URL: %v", made.body)
	}
	c := made.body["code"].(string)
	if r := signup("kim", "WRONG-CODE-0000"); code(r) != "bad_invite" {
		t.Fatalf("wrong code: %v", r.body)
	}
	if r := signup("kim", c); r.code != 200 {
		t.Fatalf("settings code in invite mode: %d %v", r.code, r.body)
	}
	if r := signup("lee", c); code(r) != "bad_invite" {
		t.Fatalf("one-use code twice: %v", r.body)
	}
}

func TestSettingsCodeExpires(t *testing.T) {
	m := newM4(t, func(c *Config) {
		c.Registration = "waitlist"
		c.PublicURL = "https://nevis.example"
		c.InviteCodes = map[string]bool{"first": true}
		c.AdminUsers = map[string]bool{"boss": true}
	})
	boss := m.do(t, "POST", "/v1/auth/signup", m.pow(t, map[string]any{"username": "boss", "password": "correct horse battery", "client": "device", "invite": "first"}), nil).body["token"].(string)
	c := m.do(t, "POST", "/v1/admin/invites", map[string]any{"maxUses": 0, "expiresInDays": 1}, bearer(boss)).body["code"].(string)
	m.st.SetClock(func() time.Time { return time.Now().Add(25 * time.Hour) })
	if r := m.do(t, "POST", "/v1/auth/signup", m.pow(t, map[string]any{"username": "kim", "password": "correct horse battery", "client": "device", "invite": c}), nil); code(r) != "bad_invite" {
		t.Fatalf("an expired code made an account: %d %v", r.code, r.body)
	}
}
