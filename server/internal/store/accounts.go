package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

var (
	ErrUsernameTaken = errors.New("username_taken")
	ErrEmailTaken    = errors.New("email_taken")
	ErrBadInvite     = errors.New("bad_invite")
	ErrPowUsed       = errors.New("pow_used")
	ErrNotFound      = errors.New("not_found")
)

type Account struct {
	ID, Username, PassHash, RecoveryHash string
	CreatedAt, UsedBytes                 int64
	// Email is optional ("" = none). EmailVerified is when the owner proved the address (0 = not yet). Only a verified
	// address can sign in or receive a password reset link.
	Email         string
	EmailVerified int64
}

const accountCols = `id, username, pass_hash, recovery_hash, created_at, used_bytes, COALESCE(email, ''), COALESCE(email_verified_at, 0)`

func scanAccount(row interface{ Scan(...any) error }) (*Account, error) {
	var a Account
	err := row.Scan(&a.ID, &a.Username, &a.PassHash, &a.RecoveryHash, &a.CreatedAt, &a.UsedBytes, &a.Email, &a.EmailVerified)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &a, nil
}

type Device struct {
	ID, Account, Name, Kind string
	CreatedAt               int64
	LastSeen, RevokedAt     *int64
}

// Principal is who a request is.
type Principal struct {
	AccountID string
	Username  string
	DeviceID  string
	// Dev is the development token: no account, may create workspaces by pushing.
	Dev bool
}

const SessionTTL = 90 * 24 * time.Hour

func (s *Store) ms() int64 { return s.now().UnixMilli() }

// Invite is what a sign-up uses up. Waitlist is the hash of a waitlist invitation (one account). Code is the hash of an invite
// code that an admin made in Settings (one use of it). Both empty: nothing is used.
type Invite struct {
	Waitlist string
	Code     string
}

// CreateAccount stores a new account with its first device and session in one transaction. The invitation or invite code in
// `inv` is used up in the same transaction, so it never makes more accounts than it allows.
func (s *Store) CreateAccount(ctx context.Context, a Account, d Device, tokenHash string, inv Invite) error {
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	a.CreatedAt = s.ms()
	if inv.Waitlist != "" {
		res, err := tx.ExecContext(ctx, `UPDATE waitlist SET status = 'joined', joined_at = ?, account = ? WHERE invite_hash = ? AND status = 'accepted' AND invite_expires_at > ?`,
			a.CreatedAt, a.ID, inv.Waitlist, a.CreatedAt)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrBadInvite
		}
	}
	if inv.Code != "" {
		if err := useInviteCode(ctx, tx, inv.Code, a.ID, a.CreatedAt); err != nil {
			return err
		}
	}
	var email, verified any
	if a.Email != "" {
		email = a.Email
		if a.EmailVerified > 0 {
			verified = a.EmailVerified
		}
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO account (id, username, pass_hash, recovery_hash, created_at, email, email_verified_at) VALUES (?,?,?,?,?,?,?)`,
		a.ID, a.Username, a.PassHash, a.RecoveryHash, a.CreatedAt, email, verified); err != nil {
		if strings.Contains(err.Error(), "UNIQUE") && strings.Contains(err.Error(), "email") {
			return ErrEmailTaken
		}
		if strings.Contains(err.Error(), "UNIQUE") {
			return ErrUsernameTaken
		}
		return err
	}
	if err := s.addSession(ctx, tx, d, tokenHash); err != nil {
		return err
	}
	return tx.Commit()
}

type execer interface {
	ExecContext(ctx context.Context, q string, args ...any) (sql.Result, error)
}

func (s *Store) addSession(ctx context.Context, tx execer, d Device, tokenHash string) error {
	now := s.ms()
	if _, err := tx.ExecContext(ctx, `INSERT INTO device (id, account, name, kind, created_at, last_seen) VALUES (?,?,?,?,?,?)`, d.ID, d.Account, d.Name, d.Kind, now, now); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO session (token_hash, account, device, created_at, expires_at) VALUES (?,?,?,?,?)`, tokenHash, d.Account, d.ID, now, now+SessionTTL.Milliseconds())
	return err
}

// NewSession registers a device and its session (a sign-in).
func (s *Store) NewSession(ctx context.Context, d Device, tokenHash string) error {
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := s.addSession(ctx, tx, d, tokenHash); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) AccountByName(ctx context.Context, username string) (*Account, error) {
	return scanAccount(s.r.QueryRowContext(ctx, `SELECT `+accountCols+` FROM account WHERE username = ?`, username))
}

func (s *Store) AccountByID(ctx context.Context, id string) (*Account, error) {
	return scanAccount(s.r.QueryRowContext(ctx, `SELECT `+accountCols+` FROM account WHERE id = ?`, id))
}

// AccountByEmail finds the account with this VERIFIED address. An address that nobody verified is not found.
func (s *Store) AccountByEmail(ctx context.Context, email string) (*Account, error) {
	return scanAccount(s.r.QueryRowContext(ctx, `SELECT `+accountCols+` FROM account WHERE email = ? AND email_verified_at IS NOT NULL`, email))
}

// Authenticate finds the principal of a session token hash. A revoked device or an expired session is not found. The expiry
// slides, but is written at most once an hour.
func (s *Store) Authenticate(ctx context.Context, tokenHash string) (*Principal, error) {
	var p Principal
	var expires int64
	err := s.r.QueryRowContext(ctx, `SELECT a.id, a.username, d.id, s.expires_at FROM session s
		JOIN device d ON d.id = s.device JOIN account a ON a.id = s.account
		WHERE s.token_hash = ? AND d.revoked_at IS NULL`, tokenHash).Scan(&p.AccountID, &p.Username, &p.DeviceID, &expires)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	now := s.ms()
	if expires <= now {
		return nil, ErrNotFound
	}
	if expires-now < SessionTTL.Milliseconds()-time.Hour.Milliseconds() {
		_, _ = s.w.ExecContext(ctx, `UPDATE session SET expires_at = ? WHERE token_hash = ?`, now+SessionTTL.Milliseconds(), tokenHash)
		_, _ = s.w.ExecContext(ctx, `UPDATE device SET last_seen = ? WHERE id = ?`, now, p.DeviceID)
	}
	return &p, nil
}

// EndSession signs out one session: its token stops working and its device is marked revoked.
func (s *Store) EndSession(ctx context.Context, tokenHash string) error {
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var dev string
	if err := tx.QueryRowContext(ctx, `SELECT device FROM session WHERE token_hash = ?`, tokenHash).Scan(&dev); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM session WHERE device = ?`, dev); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE device SET revoked_at = ? WHERE id = ?`, s.ms(), dev); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) Devices(ctx context.Context, account string) ([]Device, error) {
	rows, err := s.r.QueryContext(ctx, `SELECT id, account, name, kind, created_at, last_seen, revoked_at FROM device WHERE account = ? AND revoked_at IS NULL ORDER BY created_at`, account)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Device
	for rows.Next() {
		var d Device
		var ls, rv sql.NullInt64
		if err := rows.Scan(&d.ID, &d.Account, &d.Name, &d.Kind, &d.CreatedAt, &ls, &rv); err != nil {
			return nil, err
		}
		if ls.Valid {
			d.LastSeen = &ls.Int64
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// RevokeDevice signs a device out for good. It reports whether the account had such a device.
func (s *Store) RevokeDevice(ctx context.Context, account, device string) (bool, error) {
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	res, err := tx.ExecContext(ctx, `UPDATE device SET revoked_at = ? WHERE id = ? AND account = ? AND revoked_at IS NULL`, s.ms(), device, account)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return false, nil
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM session WHERE device = ?`, device); err != nil {
		return false, err
	}
	return true, tx.Commit()
}

// ResetCredentials sets a new password and recovery key and signs every device out (a password recovery).
func (s *Store) ResetCredentials(ctx context.Context, account, passHash, recoveryHash string) error {
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `UPDATE account SET pass_hash = ?, recovery_hash = ? WHERE id = ?`, passHash, recoveryHash, account); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM session WHERE account = ?`, account); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE device SET revoked_at = ? WHERE account = ? AND revoked_at IS NULL`, s.ms(), account); err != nil {
		return err
	}
	return tx.Commit()
}

// UsePow records a proof-of-work nonce; a nonce can be used once.
func (s *Store) UsePow(ctx context.Context, nonce string) error {
	_, _ = s.w.ExecContext(ctx, `DELETE FROM pow_used WHERE at < ?`, s.ms()-int64((20*time.Minute)/time.Millisecond))
	if _, err := s.w.ExecContext(ctx, `INSERT INTO pow_used (nonce, at) VALUES (?, ?)`, nonce, s.ms()); err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return ErrPowUsed
		}
		return err
	}
	return nil
}

// ---- workspaces and members ----

type WorkspaceInfo struct {
	ID, Name, Role string
	Head           int64
	MinSV          int
	CreatedAt      int64
}

const MaxWorkspacesPerAccount = 20

var ErrTooManyWorkspaces = errors.New("too_many_workspaces")
var ErrWorkspaceExists = errors.New("workspace_exists")
var ErrForbidden = errors.New("forbidden")

func (s *Store) CreateWorkspace(ctx context.Context, account, id, name string) error {
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var n int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM member WHERE account = ? AND role = 'owner'`, account).Scan(&n); err != nil {
		return err
	}
	if n >= MaxWorkspacesPerAccount {
		return ErrTooManyWorkspaces
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO workspace (id, name, head, created_at) VALUES (?, ?, 0, ?)`, id, name, s.ms()); err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return ErrWorkspaceExists
		}
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO member (ws, account, role) VALUES (?, ?, 'owner')`, id, account); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Store) Workspaces(ctx context.Context, account string) ([]WorkspaceInfo, error) {
	rows, err := s.r.QueryContext(ctx, `SELECT w.id, w.name, m.role, w.head, w.min_sv, w.created_at FROM member m JOIN workspace w ON w.id = m.ws WHERE m.account = ? ORDER BY w.created_at`, account)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []WorkspaceInfo
	for rows.Next() {
		var w WorkspaceInfo
		if err := rows.Scan(&w.ID, &w.Name, &w.Role, &w.Head, &w.MinSV, &w.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, w)
	}
	return out, rows.Err()
}

// Role is the account's role in a workspace ("" when it is not a member).
func (s *Store) Role(ctx context.Context, account, ws string) (string, error) {
	var role string
	err := s.r.QueryRowContext(ctx, `SELECT role FROM member WHERE ws = ? AND account = ?`, ws, account).Scan(&role)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return role, err
}

// RaiseMinSV only ever raises the schema version a workspace's writers must have.
func (s *Store) RaiseMinSV(ctx context.Context, ws string, sv int) error {
	_, err := s.w.ExecContext(ctx, `UPDATE workspace SET min_sv = MAX(min_sv, ?) WHERE id = ?`, sv, ws)
	return err
}

// AddMember gives an account a role in a workspace (sharing comes later; tests and the owner's tools use it).
func (s *Store) AddMember(ctx context.Context, ws, account, role string) error {
	_, err := s.w.ExecContext(ctx, `INSERT INTO member (ws, account, role) VALUES (?, ?, ?) ON CONFLICT(ws, account) DO UPDATE SET role = excluded.role`, ws, account, role)
	return err
}

func (s *Store) RenameWorkspace(ctx context.Context, account, ws, name string) error {
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var role string
	err = tx.QueryRowContext(ctx, `SELECT role FROM member WHERE ws = ? AND account = ?`, ws, account).Scan(&role)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNoWorkspace
	}
	if err != nil {
		return err
	}
	if role != "owner" {
		return ErrForbidden
	}
	if _, err := tx.ExecContext(ctx, `UPDATE workspace SET name = ? WHERE id = ?`, name, ws); err != nil {
		return err
	}
	return tx.Commit()
}

// DeleteWorkspace removes a workspace owned by account along with its ops, blobs, and memberships, reclaiming quota.
func (s *Store) DeleteWorkspace(ctx context.Context, account, ws string) ([]string, error) {
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var role string
	err = tx.QueryRowContext(ctx, `SELECT role FROM member WHERE ws = ? AND account = ?`, ws, account).Scan(&role)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNoWorkspace
	}
	if err != nil {
		return nil, err
	}
	if role != "owner" {
		return nil, ErrForbidden
	}

	reclaim := func(query string) error {
		rows, err := tx.QueryContext(ctx, query, ws)
		if err != nil {
			return err
		}
		defer rows.Close()
		var updates []struct {
			acct  string
			bytes int64
		}
		for rows.Next() {
			var acct string
			var bytes int64
			if err := rows.Scan(&acct, &bytes); err != nil {
				return err
			}
			if acct != "" && bytes > 0 {
				updates = append(updates, struct {
					acct  string
					bytes int64
				}{acct, bytes})
			}
		}
		if err := rows.Err(); err != nil {
			return err
		}
		for _, u := range updates {
			if _, err := tx.ExecContext(ctx, `UPDATE account SET used_bytes = MAX(0, used_bytes - ?) WHERE id = ?`, u.bytes, u.acct); err != nil {
				return err
			}
		}
		return nil
	}

	if err := reclaim(`SELECT by_account, COALESCE(SUM(size), 0) FROM op WHERE ws = ? GROUP BY by_account`); err != nil {
		return nil, err
	}
	if err := reclaim(`SELECT account, COALESCE(SUM(size), 0) FROM blob WHERE ws = ? GROUP BY account`); err != nil {
		return nil, err
	}

	var blobHashes []string
	bRows, err := tx.QueryContext(ctx, `SELECT hash FROM blob WHERE ws = ?`, ws)
	if err != nil {
		return nil, err
	}
	for bRows.Next() {
		var h string
		if err := bRows.Scan(&h); err != nil {
			bRows.Close()
			return nil, err
		}
		blobHashes = append(blobHashes, h)
	}
	if err := bRows.Err(); err != nil {
		bRows.Close()
		return nil, err
	}
	bRows.Close()

	for _, q := range []string{
		`DELETE FROM op WHERE ws = ?`,
		`DELETE FROM purged WHERE ws = ?`,
		`DELETE FROM blob WHERE ws = ?`,
		`DELETE FROM member WHERE ws = ?`,
		`DELETE FROM workspace WHERE id = ?`,
	} {
		if _, err := tx.ExecContext(ctx, q, ws); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return blobHashes, nil
}
