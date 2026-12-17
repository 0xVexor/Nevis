// nevis-server: accounts, workspaces and the sync log.
//
//	DEV_MODE=1 DEV_TOKEN=dev REGISTRATION=open POW_BITS=8 PORT=8787 DATA_DIR=./data go run ./cmd/nevis-server
//	SESSION_SECRET=<32+ chars> REGISTRATION=invite INVITE_CODES=abc,def WEB_DIR=./web-dist ./nevis-server
//	SESSION_SECRET=<32+ chars> REGISTRATION=waitlist PUBLIC_URL=https://nevis.example SMTP_HOST=smtp.example.com SMTP_FROM=no-reply@nevis.example ./nevis-server
//
// E-mail (optional): SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM, SMTP_SECURITY (starttls | tls | none) and
// PUBLIC_URL (the web app's address, used in e-mailed links). Without SMTP_HOST, e-mail is only written to the log.
// ADMIN_USERS: comma-separated user names that see the admin page in Settings (waitlist and invite codes, /v1/admin routes).
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/nevis-app/nevis/server/internal/api"
	"github.com/nevis-app/nevis/server/internal/mail"
	"github.com/nevis-app/nevis/server/internal/store"
)

// backupKeep is how many daily backups of the database stay in DATA_DIR/backup (older ones are removed).
const backupKeep = 14

var version = "dev" // Set by the release build.

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

const usage = `usage:
  nevis-server               run the server (settings come from the environment, see the top of main.go)
  nevis-server backup [dir]  write a consistent copy of the database now (safe while the server runs)
  nevis-server waitlist [pending|accepted|rejected|joined|all]
                             list the waitlist (default: pending)
  nevis-server waitlist accept EMAIL...
                             invite these addresses: each gets an e-mail with a one-time sign-up link (7 days)
  nevis-server waitlist reject EMAIL...
                             reject these addresses (an open invitation stops working)
  nevis-server help          show this text
`

// command returns what the arguments ask for: "serve", "backup", "help", or "" for arguments it does not know. An unknown
// argument must never start a server: a second server in a running container opens the live database and starts its
// background jobs (on 2026-12-08 `nevis-server --help` left an empty copy in backup/ that way).
func command(args []string) string {
	if len(args) == 0 {
		return "serve"
	}
	switch args[0] {
	case "backup":
		if len(args) <= 2 {
			return "backup"
		}
	case "waitlist":
		if len(args) == 1 || (len(args) == 2 && waitlistStatus[args[1]]) || (len(args) >= 3 && (args[1] == "accept" || args[1] == "reject")) {
			return "waitlist"
		}
	case "help", "-h", "-help", "--help":
		return "help"
	}
	return ""
}

var waitlistStatus = map[string]bool{"pending": true, "accepted": true, "rejected": true, "joined": true, "all": true}

// mailer reads the SMTP settings. It returns nil when SMTP_HOST is empty, and ends the process on a bad setting.
func mailer(log *slog.Logger) mail.Sender {
	m, err := mail.Config(os.Getenv)
	if err != nil {
		log.Error("e-mail settings", "err", err)
		os.Exit(1)
	}
	if m == nil {
		return nil
	}
	return m
}

func parseTrustedProxies(value string) ([]netip.Prefix, error) {
	if strings.TrimSpace(value) == "" {
		return nil, nil
	}
	var prefixes []netip.Prefix
	for _, raw := range strings.Split(value, ",") {
		prefix, err := netip.ParsePrefix(strings.TrimSpace(raw))
		if err != nil || prefix.Bits() == 0 || prefix != prefix.Masked() || prefix.Addr().Is4In6() {
			return nil, fmt.Errorf("TRUSTED_PROXIES requires explicit canonical CIDRs, got %q", raw)
		}
		prefixes = append(prefixes, prefix)
	}
	return prefixes, nil
}

func main() {
	log := slog.New(slog.NewTextHandler(os.Stderr, nil))
	dataDir := env("DATA_DIR", "./data")
	switch command(os.Args[1:]) {
	case "waitlist":
		os.Exit(waitlistCommand(log, dataDir, os.Args[2:]))
	case "help":
		fmt.Print(usage)
		return
	case "":
		fmt.Fprintf(os.Stderr, "nevis-server: unknown arguments %q\n%s", os.Args[1:], usage)
		os.Exit(2)
	case "backup": // nevis-server backup [dir]: a consistent copy of the database NOW (safe while the server runs)
		dir := filepath.Join(dataDir, "backup")
		if len(os.Args) > 2 {
			dir = os.Args[2]
		}
		st, err := store.Open(dataDir)
		if err != nil {
			log.Error("open store", "err", err)
			os.Exit(1)
		}
		defer st.Close()
		path, err := st.Backup(context.Background(), dir)
		if err != nil {
			log.Error("backup", "err", err)
			os.Exit(1)
		}
		_, _ = store.PruneBackups(dir, backupKeep)
		fmt.Println(path)
		return
	}
	devMode := os.Getenv("DEV_MODE") == "1"
	secret := os.Getenv("SESSION_SECRET")
	if !devMode && len(secret) < 32 {
		log.Error("SESSION_SECRET must be a random string of at least 32 characters (it signs the sign-up challenges)")
		os.Exit(1)
	}
	invites := map[string]bool{}
	for _, c := range strings.Split(os.Getenv("INVITE_CODES"), ",") {
		if c = strings.TrimSpace(c); c != "" {
			invites[c] = true
		}
	}
	reg := env("REGISTRATION", "invite")
	switch reg {
	case "open", "invite", "waitlist", "closed":
	default:
		log.Error("REGISTRATION must be open, invite, waitlist or closed", "got", reg)
		os.Exit(1)
	}
	admins := map[string]bool{}
	for _, u := range strings.Split(os.Getenv("ADMIN_USERS"), ",") {
		if u = strings.ToLower(strings.TrimSpace(u)); u != "" {
			admins[u] = true
		}
	}
	if reg == "invite" && len(invites) == 0 && len(admins) == 0 && !devMode {
		log.Error("REGISTRATION=invite needs INVITE_CODES (comma separated), or ADMIN_USERS who make codes in Settings")
		os.Exit(1)
	}
	sender := mailer(log)
	publicURL := strings.TrimRight(os.Getenv("PUBLIC_URL"), "/")
	if publicURL == "" && !devMode && (sender != nil || reg == "waitlist") {
		log.Error("PUBLIC_URL is required with SMTP_HOST or REGISTRATION=waitlist: e-mailed links need the address of the web app (https://...)")
		os.Exit(1)
	}
	if reg == "waitlist" && sender == nil {
		log.Warn("REGISTRATION=waitlist without SMTP_HOST: invitations are not e-mailed; `nevis-server waitlist accept` prints the link")
	}
	if devMode && secret == "" {
		secret = "development-secret-development-secret"
	}
	// Safari (and iOS) refuse a Secure cookie on plain http, even on localhost: a local demo needs this switch; never set it on a real server.
	insecure := devMode || os.Getenv("INSECURE_COOKIES") == "1"
	if insecure && !devMode {
		log.Warn("INSECURE_COOKIES=1: the session cookie is sent over plain http; use only for a local demo")
	}
	bits, _ := strconv.Atoi(env("POW_BITS", "18"))
	quota, _ := strconv.Atoi(env("QUOTA_MB", "1024"))
	maxBlob, _ := strconv.Atoi(env("MAX_BLOB_MB", "100"))
	// Take the port BEFORE the database is opened and before any background job starts: when the port is in use (another
	// server runs, for example in the same container) this process ends here and has written nothing.
	addr := net.JoinHostPort(env("LISTEN_HOST", "127.0.0.1"), env("PORT", "8787"))
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		log.Error("listen", "addr", addr, "err", err)
		os.Exit(1)
	}
	st, err := store.Open(dataDir)
	if err != nil {
		ln.Close()
		log.Error("open store", "err", err)
		os.Exit(1)
	}
	defer st.Close()
	trusted, err := parseTrustedProxies(os.Getenv("TRUSTED_PROXIES"))
	if err != nil {
		log.Error("proxy settings", "err", err)
		os.Exit(1)
	}
	handler := api.New(st, api.Config{
		TrustedProxies: trusted,
		Version:        version,
		DevMode:        devMode, DevToken: os.Getenv("DEV_TOKEN"), Secret: secret, Registration: reg, InviteCodes: invites, PowBits: bits, SignupsPerHour: envInt("SIGNUPS_PER_HOUR"),
		Mailer: sender, PublicURL: publicURL, AdminUsers: admins,
		QuotaBytes: int64(quota) << 20, DataDir: dataDir, MaxBlobBytes: int64(maxBlob) << 20, WebDir: os.Getenv("WEB_DIR"), InsecureCookies: insecure, Log: log,
	})
	go func() { // covered ops older than 30 days are removed; a backup of the database is taken first (once a day at most)
		pruneCtx := context.Background()
		var lastBackup time.Time
		for first := true; ; time.Sleep(time.Hour) { // the first round runs at once: a new server has a backup in its first minutes
			_ = first
			first = false
			if time.Since(lastBackup) > 24*time.Hour {
				if path, err := st.Backup(pruneCtx, filepath.Join(dataDir, "backup")); err != nil {
					log.Error("backup before pruning failed: nothing is pruned", "err", err)
					continue
				} else {
					lastBackup = time.Now()
					log.Info("backup", "path", path)
					if n, err := store.PruneBackups(filepath.Join(dataDir, "backup"), backupKeep); err != nil {
						log.Error("old backups", "err", err)
					} else if n > 0 {
						log.Info("old backups removed", "n", n, "kept", backupKeep)
					}
				}
			}
			if n, err := st.Prune(pruneCtx); err != nil {
				log.Error("prune", "err", err)
			} else if n > 0 {
				log.Info("prune", "removed", n)
			}
		}
	}()
	gcCtx, stopGC := context.WithCancel(context.Background())
	defer stopGC()
	go func() { // attachments nobody refers to for 30 days (store.BlobGraceMs) are removed; a referenced one never is
		t := time.NewTicker(time.Hour)
		defer t.Stop()
		for {
			if n, err := api.CollectBlobs(gcCtx, st, dataDir); err != nil {
				log.Error("blob gc", "err", err)
			} else if n > 0 {
				log.Info("blob gc", "removed", n)
			}
			select {
			case <-t.C:
			case <-gcCtx.Done():
				return
			}
		}
	}()
	srv := &http.Server{Addr: addr, Handler: handler, ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 60 * time.Second, WriteTimeout: 60 * time.Second}
	serveErr := make(chan error, 1)
	go func() {
		log.Info("listening", "addr", addr, "devMode", devMode)
		serveErr <- srv.Serve(ln)
	}()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	// A serve error ends the process through the normal path below (deferred Close runs), never through os.Exit in a goroutine,
	// which would kill a running backup in the middle.
	failed := false
	select {
	case <-ctx.Done():
	case err := <-serveErr:
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("serve", "err", err)
			failed = true
		}
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdown)
	if failed {
		stopGC()
		cancel()
		stop()
		st.Close()
		os.Exit(1)
	}
}

// envInt reads a non-negative integer setting; unset or invalid means 0 (the default).
func envInt(name string) int {
	n, err := strconv.Atoi(os.Getenv(name))
	if err != nil || n < 0 {
		return 0
	}
	return n
}

// waitlistCommand lists, accepts or rejects waitlist addresses. It opens the database like `backup` does and starts no
// server and no background job, so it is safe next to the running server (`docker exec CONTAINER /nevis-server waitlist`).
func waitlistCommand(log *slog.Logger, dataDir string, args []string) int {
	st, err := store.Open(dataDir)
	if err != nil {
		log.Error("open store", "err", err)
		return 1
	}
	defer st.Close()
	ctx := context.Background()
	if len(args) <= 1 {
		status := "pending"
		if len(args) == 1 {
			status = args[0]
		}
		if status == "all" {
			status = ""
		}
		list, err := st.Waitlist(ctx, status)
		if err != nil {
			log.Error("waitlist", "err", err)
			return 1
		}
		for _, e := range list {
			fmt.Printf("%-40s %-9s joined the list %s\n", e.Email, e.Status, time.UnixMilli(e.CreatedAt).UTC().Format("2006-01-02 15:04 UTC"))
		}
		fmt.Fprintf(os.Stderr, "%d address(es)\n", len(list))
		return 0
	}
	failed := 0
	switch args[0] {
	case "accept":
		publicURL := strings.TrimRight(os.Getenv("PUBLIC_URL"), "/")
		if publicURL == "" {
			log.Error("PUBLIC_URL is not set: the invitation link needs the address of the web app")
			return 1
		}
		sender := mailer(log)
		for _, email := range args[1:] {
			link, sent, err := api.AcceptWaitlist(ctx, st, sender, publicURL, email)
			switch {
			case err != nil && link == "":
				failed++
				fmt.Fprintf(os.Stderr, "%s: %v\n", email, err)
			case err != nil:
				failed++
				fmt.Printf("%s: accepted, but the e-mail failed (%v). Send this link by hand:\n  %s\n", email, err, link)
			case sent:
				fmt.Printf("%s: accepted, invitation e-mailed\n", email)
			default:
				fmt.Printf("%s: accepted. SMTP is not set up: send this link by hand:\n  %s\n", email, link)
			}
		}
	case "reject":
		for _, email := range args[1:] {
			if err := st.RejectWaitlist(ctx, api.NormalizeEmail(email)); err != nil {
				failed++
				fmt.Fprintf(os.Stderr, "%s: not on the waitlist, or already has an account\n", email)
				continue
			}
			fmt.Printf("%s: rejected\n", email)
		}
	}
	if failed > 0 {
		return 1
	}
	return 0
}
