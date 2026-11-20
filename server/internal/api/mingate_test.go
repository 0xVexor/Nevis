package api

import (
	"testing"

	"github.com/0xVexor/Nevis/server/internal/config"
)

func api(n string) opts { return opts{headers: map[string]string{"X-Nevis-Api": n}} }

// A vault that holds data an older client would misread can require a newer protocol: the old client is refused with a
// clear 426 instead of silently writing files the others no longer read.
func TestVaultMinAPIRefusesOlderClients(t *testing.T) {
	f := newFixture(t)
	tok := f.a.token
	with := func(n string) opts { o := api(n); o.token = tok; return o }
	base := "/v1/vaults/" + f.v

	// nothing required yet: a client that sends no version and one that sends 1 both sync
	if r := f.call("GET", base+"/state", opts{token: tok}); r.status != 200 {
		t.Fatalf("no requirement, no header: %d %v", r.status, r.body)
	}

	// raise it to the current protocol
	patch := with("2")
	patch.json = J{"min_api": config.API}
	if r := f.call("PATCH", base, patch); r.status != 200 {
		t.Fatalf("raise: %d %v", r.status, r.body)
	}

	for _, c := range []struct{ name, method, path string }{
		{"state", "GET", "/state"}, {"changes", "GET", "/changes?since=0"}, {"file", "GET", "/file?path=pages/x.json"},
		{"revisions", "GET", "/revisions?path=pages/x.json"}, {"commit", "POST", "/commit"}, {"restore", "POST", "/restore"},
		{"put blob", "PUT", "/blobs/" + sha("x")}, {"head blob", "HEAD", "/blobs/" + sha("x")}, {"get blob", "GET", "/blobs/" + sha("x")}, {"get revision", "GET", "/rev/1"},
	} {
		for hdr, o := range map[string]opts{"no header": {token: tok}, "version 1": with("1")} {
			r := f.call(c.method, base+c.path, o)
			if r.status != 426 || r.body.str("error") != "upgrade_required" || r.body.num("min") != int64(config.API) {
				t.Errorf("%s with %s: want 426 upgrade_required min=%d, got %d %v", c.name, hdr, config.API, r.status, r.body)
			}
		}
	}

	// the current protocol syncs as before
	if r := f.call("GET", base+"/state", with("2")); r.status != 200 {
		t.Fatalf("version 2: %d %v", r.status, r.body)
	}
	post := with("2")
	post.json = J{"op_id": "abc", "ops": []J{}}
	if r := f.call("POST", base+"/commit", post); r.status == 426 {
		t.Fatalf("commit with the current protocol must not be refused for its version: %d %v", r.status, r.body)
	}

	// managing the vault is not syncing it: an old client can still rename or trash it
	rename := with("1")
	rename.json = J{"name": "renamed"}
	if r := f.call("PATCH", base, rename); r.status != 200 {
		t.Fatalf("rename by an old client: %d %v", r.status, r.body)
	}
}

func TestVaultMinAPIOnlyGoesUpAndIsBounded(t *testing.T) {
	f := newFixture(t)
	tok := f.a.token
	set := func(n int) reply {
		o := api("2")
		o.token, o.json = tok, J{"min_api": n}
		return f.call("PATCH", "/v1/vaults/"+f.v, o)
	}
	if r := set(config.API + 1); r.status != 400 || r.body.str("error") != "bad_min_api" {
		t.Errorf("more than the server speaks: %d %v", r.status, r.body)
	}
	if r := set(-1); r.status != 400 {
		t.Errorf("negative: %d %v", r.status, r.body)
	}
	if r := set(config.API); r.status != 200 {
		t.Fatalf("raise: %d %v", r.status, r.body)
	}
	if r := set(0); r.status != 200 {
		t.Fatalf("lowering is accepted but ignored: %d %v", r.status, r.body)
	}
	if r := f.call("GET", "/v1/vaults/"+f.v+"/state", opts{token: tok}); r.status != 426 {
		t.Errorf("the requirement was lowered: %d", r.status)
	}
}

func TestVaultMinAPIIsTheOwnersToSet(t *testing.T) {
	f := newFixture(t)
	bob := f.register("bob")
	o := api("2")
	o.token, o.json = bob.token, J{"min_api": config.API}
	if r := f.call("PATCH", "/v1/vaults/"+f.v, o); r.status != 404 {
		t.Errorf("another user: %d %v", r.status, r.body)
	}
	if r := f.call("GET", "/v1/vaults/"+f.v+"/state", opts{token: f.a.token}); r.status != 200 {
		t.Errorf("the vault must be untouched: %d", r.status)
	}
}

// The vault list says what each vault needs, so a client can tell the vaults it understands before it syncs one.
func TestVaultListShowsMinAPI(t *testing.T) {
	f := newFixture(t)
	list := func() J {
		o := api("2")
		o.token = f.a.token
		return f.call("GET", "/v1/vaults", o).body.list("vaults")[0]
	}
	if got := list().num("min_api"); got != 0 {
		t.Fatalf("a new vault needs nothing: %d", got)
	}
	o := api("2")
	o.token, o.json = f.a.token, J{"min_api": config.API}
	f.call("PATCH", "/v1/vaults/"+f.v, o)
	if got := list().num("min_api"); got != int64(config.API) {
		t.Fatalf("after raising: %d", got)
	}
}
