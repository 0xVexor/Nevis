package api

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/0xVexor/Nevis/server/internal/config"
)

func webEnv(t *testing.T) *env {
	dir := t.TempDir()
	for name, body := range map[string]string{
		"index.html":           "<!doctype html><title>Nevis</title>",
		"assets/app-1a2b.js":   "console.log(1)",
		"assets/core-9f.wasm":  "\x00asm",
		"sw.js":                "self.skipWaiting()",
		"manifest.webmanifest": "{}",
		".env":                 "SECRET=1",
	} {
		p := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	// something next to the app folder that must stay out of reach
	if err := os.WriteFile(filepath.Join(filepath.Dir(dir), "outside.txt"), []byte("no"), 0o644); err != nil {
		t.Fatal(err)
	}
	return newEnv(t, func(c *config.Config) { c.WebDir = dir })
}

func TestWebAppIsServedFromTheAPIsOrigin(t *testing.T) {
	e := webEnv(t)

	r := e.call("GET", "/")
	if r.status != 200 || !strings.Contains(string(r.raw), "<title>Nevis</title>") {
		t.Fatalf("/: %d %q", r.status, r.raw)
	}
	csp := r.header.Get("Content-Security-Policy")
	for _, want := range []string{"default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "connect-src 'self'", "object-src 'none'", "frame-ancestors 'none'"} {
		if !strings.Contains(csp, want) {
			t.Errorf("CSP lacks %q: %s", want, csp)
		}
	}
	if strings.Contains(csp, "script-src 'self' 'unsafe-inline'") || strings.Contains(csp, "unsafe-eval'") && !strings.Contains(csp, "wasm-unsafe-eval") {
		t.Errorf("scripts must not allow inline code or eval: %s", csp)
	}
	if r.header.Get("Cache-Control") != "no-cache" || r.header.Get("X-Content-Type-Options") != "nosniff" {
		t.Errorf("headers: %v", r.header)
	}

	// the app's own routes get the page (the router in the browser takes over)
	if r := e.call("GET", "/page/abc-123"); r.status != 200 || !strings.Contains(string(r.raw), "<title>Nevis</title>") {
		t.Errorf("app route: %d %q", r.status, r.raw)
	}

	// hashed assets are cached for good; the service worker and the page are not
	js := e.call("GET", "/assets/app-1a2b.js")
	if js.status != 200 || !strings.HasPrefix(js.header.Get("Content-Type"), "text/javascript") || !strings.Contains(js.header.Get("Cache-Control"), "immutable") {
		t.Errorf("asset: %d %v", js.status, js.header)
	}
	if w := e.call("GET", "/assets/core-9f.wasm"); w.status != 200 || w.header.Get("Content-Type") != "application/wasm" {
		t.Errorf("wasm: %d %v", w.status, w.header.Get("Content-Type"))
	}
	if sw := e.call("GET", "/sw.js"); sw.status != 200 || sw.header.Get("Cache-Control") != "no-cache" {
		t.Errorf("service worker: %d %v", sw.status, sw.header)
	}
	if h := e.call("HEAD", "/"); h.status != 200 || len(h.raw) != 0 {
		t.Errorf("HEAD: %d %d bytes", h.status, len(h.raw))
	}
}

func TestWebAppNeverServesWhatIsNotTheApp(t *testing.T) {
	e := webEnv(t)
	for _, c := range []struct{ target string }{
		{"/.env"}, {"/assets/../.env"}, {"/%2e%2e/outside.txt"}, {"/../outside.txt"}, {"/assets/%2e%2e/%2e%2e/outside.txt"},
		{"/missing.js"}, {"/assets/"}, {"/assets"},
	} {
		r := e.call("GET", c.target)
		if strings.Contains(string(r.raw), "SECRET") || string(r.raw) == "no" {
			t.Errorf("%s leaked %q", c.target, r.raw)
		}
		if c.target == "/.env" || c.target == "/missing.js" {
			if r.status != 404 {
				t.Errorf("%s: %d", c.target, r.status)
			}
		}
	}
	if r := e.call("POST", "/"); r.status != 405 {
		t.Errorf("POST /: %d", r.status)
	}
	// the API keeps its own answers: a wrong API path is a JSON 404, not the app
	if r := e.call("GET", "/v1/nothing-here"); r.status != 404 || r.body.str("error") != "not_found" {
		t.Errorf("/v1/nothing-here: %d %q", r.status, r.raw)
	}
	if r := e.call("GET", "/v1/health"); r.status != 200 || !r.body.flag("ok") {
		t.Errorf("health: %d %q", r.status, r.raw)
	}
	if r := e.call("GET", "/v1/health"); r.header.Get("Content-Security-Policy") != "" {
		t.Errorf("API answers carry no page policy: %v", r.header)
	}
}

func TestWebDirMustHoldAnApp(t *testing.T) {
	_, bad := config.Load(func(k string) string {
		return map[string]string{"SESSION_SECRET": strings.Repeat("x", 40), "REGISTRATION": "open", "WEB_DIR": t.TempDir()}[k]
	})
	if len(bad) != 1 || !strings.Contains(bad[0], "WEB_DIR") {
		t.Fatalf("problems: %v", bad)
	}
}
