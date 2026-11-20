package api

import (
	"io"
	"io/fs"
	"mime"
	"net/http"
	"os"
	"path"
	"strings"
	"time"

	"github.com/0xVexor/Nevis/server/internal/apierr"
)

func init() {
	// not every system's mime table knows these, and a browser refuses to compile WebAssembly served as anything else
	_ = mime.AddExtensionType(".wasm", "application/wasm")
	_ = mime.AddExtensionType(".webmanifest", "application/manifest+json")
	_ = mime.AddExtensionType(".mjs", "text/javascript; charset=utf-8")
}

// contentSecurityPolicy is what the web app runs under (the desktop app's policy, except that it may only talk to this
// server: `connect-src 'self'`; images and media from https pages are shown, never fetched by script). A script injected into the page (pasted HTML, a diagram,
// a drawing) would hold the account's token, so nothing may load from or talk to another origin, and no inline script
// may run. 'wasm-unsafe-eval' is only for compiling the WebAssembly core; style-src keeps 'unsafe-inline' because the
// editor and KaTeX set inline styles.
const contentSecurityPolicy = "default-src 'self'; " +
	"script-src 'self' 'wasm-unsafe-eval'; " +
	"style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' data: blob: https:; " +
	"media-src 'self' data: blob: https:; " +
	"font-src 'self' data: https://esm.sh; " +
	"connect-src 'self'; " +
	"worker-src 'self' blob:; " +
	"manifest-src 'self'; " +
	"object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

// webApp serves the built web app from dir: a file when there is one, index.html for the app's own routes (a path
// with no file extension), a 404 for anything else. Dot files and anything outside dir are never served.
func (s *Server) webApp(w http.ResponseWriter, r *http.Request) error {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		return apierr.New(http.StatusMethodNotAllowed, "method_not_allowed")
	}
	// the API owns /v1: a wrong API path is a JSON 404, never the app's page
	if r.URL.Path == "/v1" || strings.HasPrefix(r.URL.Path, "/v1/") {
		return apierr.New(http.StatusNotFound, "not_found")
	}
	name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
	for _, part := range strings.Split(name, "/") {
		if strings.HasPrefix(part, ".") {
			return apierr.New(http.StatusNotFound, "not_found")
		}
	}
	root := os.DirFS(s.Cfg.WebDir)
	if name == "" {
		name = "index.html"
	}
	f, info, err := openFile(root, name)
	if err != nil {
		if path.Ext(name) != "" {
			return apierr.New(http.StatusNotFound, "not_found")
		}
		name = "index.html"
		if f, info, err = openFile(root, name); err != nil {
			return apierr.New(http.StatusNotFound, "not_found")
		}
	}
	defer f.Close()

	h := w.Header()
	h.Set("Content-Security-Policy", contentSecurityPolicy)
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Cross-Origin-Opener-Policy", "same-origin")
	h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
	// Files under /assets/ carry a content hash in their name and never change; everything else (the page, the service
	// worker, the manifest) must be asked for again, or an update would never arrive.
	if strings.HasPrefix(name, "assets/") {
		h.Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		h.Set("Cache-Control", "no-cache")
	}
	rs, ok := f.(io.ReadSeeker)
	if !ok {
		return apierr.New(http.StatusInternalServerError, "failed")
	}
	http.ServeContent(w, r, name, info.ModTime().Truncate(time.Second), rs)
	return nil
}

func openFile(root fs.FS, name string) (fs.File, fs.FileInfo, error) {
	f, err := root.Open(name)
	if err != nil {
		return nil, nil, err
	}
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		f.Close()
		return nil, nil, fs.ErrNotExist
	}
	return f, info, nil
}
