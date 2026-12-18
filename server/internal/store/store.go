// Package store is the server's log: an append-only list of opaque envelopes per workspace with a server-assigned `seq`.
// All writes go through ONE connection and one transaction per push, so the order in which transactions commit is the order of
// `seq`, and a reader can never see a higher `seq` while a lower one is still to come (ADR-0005, ADR-0006). The package never
// looks inside an op's payload.
package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"github.com/nevis-app/nevis/server/internal/envelope"
	_ "modernc.org/sqlite"
)

const schema = `
CREATE TABLE IF NOT EXISTS workspace (id TEXT PRIMARY KEY, name TEXT NOT NULL, head INTEGER NOT NULL DEFAULT 0,
  min_sv INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS op (ws TEXT NOT NULL, seq INTEGER NOT NULL, op_id TEXT NOT NULL, doc TEXT NOT NULL, dev TEXT NOT NULL,
  by_account TEXT NOT NULL, sv INTEGER NOT NULL, kid INTEGER NOT NULL, size INTEGER NOT NULL,
  env_sha256 BLOB NOT NULL, env TEXT NOT NULL, received_at INTEGER NOT NULL,
  PRIMARY KEY (ws, seq), UNIQUE (ws, op_id));
CREATE INDEX IF NOT EXISTS op_doc ON op (ws, doc, seq);
CREATE TABLE IF NOT EXISTS purged (ws TEXT NOT NULL, doc TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (ws, doc));
CREATE TABLE IF NOT EXISTS account (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL,
  recovery_hash TEXT NOT NULL, created_at INTEGER NOT NULL, used_bytes INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS account_appearance (account TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  name TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (account, name)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS member (ws TEXT NOT NULL, account TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','editor','viewer')),
  PRIMARY KEY (ws, account));
CREATE INDEX IF NOT EXISTS member_account ON member (account);
CREATE TABLE IF NOT EXISTS device (id TEXT PRIMARY KEY, account TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
  created_at INTEGER NOT NULL, last_seen INTEGER, revoked_at INTEGER);
CREATE INDEX IF NOT EXISTS device_account ON device (account);
CREATE TABLE IF NOT EXISTS session (token_hash TEXT PRIMARY KEY, account TEXT NOT NULL, device TEXT NOT NULL,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS session_device ON session (device);
CREATE TABLE IF NOT EXISTS pow_used (nonce TEXT PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS blob (ws TEXT NOT NULL, hash TEXT NOT NULL, size INTEGER NOT NULL, account TEXT NOT NULL,
  created_at INTEGER NOT NULL, grace_from INTEGER, PRIMARY KEY (ws, hash)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS mcp_token (id TEXT PRIMARY KEY, account TEXT NOT NULL, name TEXT NOT NULL,
  prefix TEXT NOT NULL, token_hash BLOB NOT NULL UNIQUE, created_at INTEGER NOT NULL, last_used INTEGER, revoked_at INTEGER);
CREATE INDEX IF NOT EXISTS mcp_token_account ON mcp_token (account);
CREATE TABLE IF NOT EXISTS oauth_client (client_id TEXT PRIMARY KEY, client_name TEXT NOT NULL, redirect_uris TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_code (code_hash BLOB PRIMARY KEY, client_id TEXT NOT NULL, account TEXT NOT NULL,
  redirect_uri TEXT NOT NULL, code_challenge TEXT NOT NULL, scope TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_token (token_hash BLOB PRIMARY KEY, refresh_hash BLOB UNIQUE, client_id TEXT NOT NULL,
  account TEXT NOT NULL, scope TEXT NOT NULL, expires_at INTEGER NOT NULL, refresh_expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS page_share (token TEXT PRIMARY KEY, ws TEXT NOT NULL, page TEXT NOT NULL,
  created_by TEXT NOT NULL, pass_hash TEXT NOT NULL DEFAULT '', expires_at INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, UNIQUE(ws, page));
CREATE TABLE IF NOT EXISTS waitlist (email TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN ('pending','accepted','rejected','joined')),
  created_at INTEGER NOT NULL, decided_at INTEGER, invite_hash TEXT UNIQUE, invite_expires_at INTEGER, joined_at INTEGER, account TEXT);
CREATE INDEX IF NOT EXISTS waitlist_status ON waitlist (status, created_at);
CREATE TABLE IF NOT EXISTS invite_code (id TEXT PRIMARY KEY, code_hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  max_uses INTEGER NOT NULL DEFAULT 1, uses INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL, created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL DEFAULT 0, revoked_at INTEGER);
CREATE TABLE IF NOT EXISTS invite_use (code TEXT NOT NULL, account TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (code, account)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS email_token (token_hash TEXT PRIMARY KEY, purpose TEXT NOT NULL CHECK(purpose IN ('verify','reset')),
  account TEXT NOT NULL, email TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS email_token_account ON email_token (account, purpose);
`

// Errors the API turns into HTTP answers.
var (
	ErrOpConflict  = errors.New("op_conflict")
	ErrClockAhead  = errors.New("clock_ahead")
	ErrNoWorkspace = errors.New("no_such_workspace")
	ErrQuota       = errors.New("quota_exceeded")
	ErrSvTooOld    = errors.New("sv_too_old")
	ErrBadCov      = errors.New("bad_cov")
	ErrResync      = errors.New("resync_required")
)

const MaxSkew = 10 * time.Minute

// SvError is a push from a writer whose schema version is below the workspace's `min_sv`.
type SvError struct{ MinSV int }

func (e *SvError) Error() string   { return ErrSvTooOld.Error() }
func (e *SvError) Is(t error) bool { return t == ErrSvTooOld }

type Store struct {
	w   *sql.DB // the one writer
	r   *sql.DB // readers
	now func() time.Time
	waiters
}

// Open opens (creating it if needed) the database in dir.
func Open(dir string) (*Store, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	path := filepath.Join(dir, "nevis.db")
	dsn := func(extra ...string) string {
		q := url.Values{}
		q.Add("_pragma", "journal_mode(WAL)")
		q.Add("_pragma", "synchronous(NORMAL)")
		q.Add("_pragma", "busy_timeout(5000)")
		for _, e := range extra {
			q.Add("_pragma", e)
		}
		return "file:" + path + "?" + q.Encode()
	}
	w, err := sql.Open("sqlite", dsn()+"&_txlock=immediate")
	if err != nil {
		return nil, err
	}
	w.SetMaxOpenConns(1)
	if _, err := w.Exec(schema); err != nil {
		w.Close()
		return nil, fmt.Errorf("create schema: %w", err)
	}
	if err := migrate(w); err != nil {
		w.Close()
		return nil, fmt.Errorf("migrate: %w", err)
	}
	r, err := sql.Open("sqlite", dsn("query_only(1)"))
	if err != nil {
		w.Close()
		return nil, err
	}
	r.SetMaxOpenConns(8)
	return &Store{w: w, r: r, now: time.Now, waiters: waiters{m: map[string]map[chan struct{}]struct{}{}}}, nil
}

// SetClock replaces the clock (tests move it to prove the 30-day rules).
func (s *Store) SetClock(now func() time.Time) { s.now = now }

func (s *Store) Close() error { return errors.Join(s.w.Close(), s.r.Close()) }

// Status of one pushed op.
type Result struct {
	Op     string `json:"op"`
	Seq    int64  `json:"seq"`
	Status string `json:"status"`
}

// Push stores a batch atomically. `by` is the authenticated account. `create` lets an unknown workspace be created (dev mode).
// The whole batch is refused (nothing stored) on a clock too far ahead or on an op id that is already there with other bytes.
type PushOptions struct {
	// Create lets an unknown workspace be created by its first push (dev mode only).
	Create bool
	// AccountID and QuotaBytes: the pusher's account and its storage limit (0 = unlimited). The bytes of new ops are counted.
	AccountID  string
	QuotaBytes int64
}

func (s *Store) Push(ctx context.Context, ws, by string, envs []*envelope.Envelope, o PushOptions) ([]Result, int64, error) {
	create := o.Create
	limit := s.now().Add(MaxSkew).UnixMilli()
	for _, e := range envs {
		if e.HLCMs > limit {
			return nil, 0, ErrClockAhead
		}
	}
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return nil, 0, err
	}
	defer tx.Rollback()
	var head int64
	var minSV int
	err = tx.QueryRowContext(ctx, `SELECT head, min_sv FROM workspace WHERE id = ?`, ws).Scan(&head, &minSV)
	if errors.Is(err, sql.ErrNoRows) {
		if !create {
			return nil, 0, ErrNoWorkspace
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO workspace (id, name, head, created_at) VALUES (?, ?, 0, ?)`, ws, ws, s.now().UnixMilli()); err != nil {
			return nil, 0, err
		}
		head, minSV = 0, 1
	} else if err != nil {
		return nil, 0, err
	}
	for _, e := range envs {
		if e.SV < minSV {
			return nil, 0, &SvError{MinSV: minSV}
		}
	}
	out := make([]Result, 0, len(envs))
	var added int64
	for _, e := range envs {
		var seq int64
		var sum []byte
		err := tx.QueryRowContext(ctx, `SELECT seq, env_sha256 FROM op WHERE ws = ? AND op_id = ?`, ws, e.Op).Scan(&seq, &sum)
		switch {
		case err == nil:
			if string(sum) != string(e.SHA256[:]) {
				return nil, 0, ErrOpConflict // the same op id with other bytes: a bug in the client, never accepted silently
			}
			out = append(out, Result{Op: e.Op, Seq: seq, Status: "dup"})
			continue
		case !errors.Is(err, sql.ErrNoRows):
			return nil, 0, err
		}
		var gone int
		if err := tx.QueryRowContext(ctx, `SELECT 1 FROM purged WHERE ws = ? AND doc = ?`, ws, e.Doc).Scan(&gone); err == nil {
			out = append(out, Result{Op: e.Op, Seq: 0, Status: "purged"})
			continue
		}
		if e.Cov != nil && int64(*e.Cov) > head {
			return nil, 0, ErrBadCov // a snapshot cannot cover ops the server has not got
		}
		head++
		var cov any
		if e.Cov != nil {
			cov = *e.Cov
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO op (ws, seq, op_id, doc, dev, by_account, sv, kid, size, env_sha256, env, received_at, cov) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			ws, head, e.Op, e.Doc, e.Dev, by, e.SV, e.KID, len(e.P), e.SHA256[:], string(e.Raw), s.now().UnixMilli(), cov); err != nil {
			return nil, 0, err
		}
		if e.Pg { // permanent deletion: every other op of the document goes, and the document stays gone for late writers (status purged)
			if _, err := tx.ExecContext(ctx, `DELETE FROM op WHERE ws = ? AND doc = ? AND seq <> ?`, ws, e.Doc, head); err != nil {
				return nil, 0, err
			}
			if _, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO purged (ws, doc, at) VALUES (?,?,?)`, ws, e.Doc, s.now().UnixMilli()); err != nil {
				return nil, 0, err
			}
		}
		added += int64(len(e.P))
		out = append(out, Result{Op: e.Op, Seq: head, Status: "ok"})
	}
	if o.AccountID != "" && added > 0 {
		var used int64
		if err := tx.QueryRowContext(ctx, `SELECT used_bytes FROM account WHERE id = ?`, o.AccountID).Scan(&used); err != nil {
			return nil, 0, err
		}
		if o.QuotaBytes > 0 && used+added > o.QuotaBytes {
			return nil, 0, ErrQuota
		}
		if _, err := tx.ExecContext(ctx, `UPDATE account SET used_bytes = used_bytes + ? WHERE id = ?`, added, o.AccountID); err != nil {
			return nil, 0, err
		}
	}
	if _, err := tx.ExecContext(ctx, `UPDATE workspace SET head = ? WHERE id = ?`, head, ws); err != nil {
		return nil, 0, err
	}
	if err := tx.Commit(); err != nil {
		return nil, 0, err
	}
	if head > 0 && len(out) > 0 {
		s.notify(ws)
	}
	return out, head, nil
}

// PulledOp is one row of a pull.
type PulledOp struct {
	Seq int64
	By  string
	RT  int64
	Env string
}

// Pull returns the ops after `after`, at most `limit`, and the head, both read from ONE snapshot: `more` is exact and a
// reader never sees a gap that a later commit fills. An unknown workspace is empty when `create` is set (dev mode).
func (s *Store) Pull(ctx context.Context, ws string, after int64, limit int, create bool, compact ...bool) ([]PulledOp, int64, bool, error) {
	tx, err := s.r.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, 0, false, err
	}
	defer tx.Rollback()
	var head, pruned int64
	if err := tx.QueryRowContext(ctx, `SELECT head, pruned_through FROM workspace WHERE id = ?`, ws).Scan(&head, &pruned); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			if create {
				return nil, 0, false, nil
			}
			return nil, 0, false, ErrNoWorkspace
		}
		return nil, 0, false, err
	}
	// ops below `pruned` were physically removed after a snapshot covered them: a device that stopped before that point cannot be brought
	// up to date by the log alone; it starts again from a compact pull (snapshots and what no snapshot covers)
	if after > 0 && after < pruned {
		return nil, head, false, ErrResync
	}
	q := `SELECT seq, by_account, received_at, env FROM op o WHERE ws = ? AND seq > ?`
	if len(compact) > 0 && compact[0] {
		// an op a snapshot covers is skipped, but only when the snapshot is of the same schema version or newer: an op written under a
		// NEWER schema than the snapshot is never hidden behind it
		q += ` AND NOT EXISTS (SELECT 1 FROM op s WHERE s.ws = o.ws AND s.doc = o.doc AND s.cov IS NOT NULL AND s.cov >= o.seq AND s.seq <> o.seq AND s.sv >= o.sv)`
	}
	rows, err := tx.QueryContext(ctx, q+` ORDER BY seq LIMIT ?`, ws, after, limit)
	if err != nil {
		return nil, 0, false, err
	}
	defer rows.Close()
	var ops []PulledOp
	for rows.Next() {
		var o PulledOp
		if err := rows.Scan(&o.Seq, &o.By, &o.RT, &o.Env); err != nil {
			return nil, 0, false, err
		}
		ops = append(ops, o)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, false, err
	}
	more := len(ops) > 0 && ops[len(ops)-1].Seq < head
	return ops, head, more, nil
}

// migrate adds the columns of later milestones to a database made before them (M13: snapshots and pruning).
func migrate(db *sql.DB) error {
	has := func(table, col string) (bool, error) {
		rows, err := db.Query(`SELECT name FROM pragma_table_info('` + table + `')`)
		if err != nil {
			return false, err
		}
		defer rows.Close()
		for rows.Next() {
			var n string
			if err := rows.Scan(&n); err != nil {
				return false, err
			}
			if n == col {
				return true, nil
			}
		}
		return false, rows.Err()
	}
	for _, c := range []struct{ table, col, ddl string }{
		{"op", "cov", `ALTER TABLE op ADD COLUMN cov INTEGER`},
		{"workspace", "pruned_through", `ALTER TABLE workspace ADD COLUMN pruned_through INTEGER NOT NULL DEFAULT 0`},
		{"account", "email", `ALTER TABLE account ADD COLUMN email TEXT`},
		{"account", "email_verified_at", `ALTER TABLE account ADD COLUMN email_verified_at INTEGER`},
	} {
		ok, err := has(c.table, c.col)
		if err != nil {
			return err
		}
		if !ok {
			if _, err := db.Exec(c.ddl); err != nil {
				return err
			}
		}
	}
	// Made here, not in `schema`: on an old database the columns exist only after the ALTER above. Only a VERIFIED address
	// is unique: an address that somebody typed but never confirmed must not block its real owner.
	_, err := db.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS account_email ON account (email) WHERE email_verified_at IS NOT NULL`)
	return err
}
