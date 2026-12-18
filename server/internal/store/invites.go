package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

// Invite codes that an admin makes in Settings (the INVITE_CODES setting stays as well). A code works for MaxUses accounts
// (0 = no limit) until ExpiresAt (0 = never) or until an admin revokes it. Only the SHA-256 of a code is stored, as with
// the waitlist invitations: a copy of the database cannot be used to sign up. The admin sees the full code once, when it
// is made; later only its first characters (Prefix).

type InviteCode struct {
	ID        string
	Prefix    string
	Note      string
	MaxUses   int
	Uses      int
	CreatedBy string
	CreatedAt int64
	ExpiresAt int64
	RevokedAt int64
	UsedBy    []string // user names, oldest first
}

// Active is true when the code still makes accounts at time now (ms).
func (c InviteCode) Active(now int64) bool {
	return c.RevokedAt == 0 && (c.ExpiresAt == 0 || c.ExpiresAt > now) && (c.MaxUses == 0 || c.Uses < c.MaxUses)
}

// CreateInviteCode stores a new code. CreatedAt is set here.
func (s *Store) CreateInviteCode(ctx context.Context, c *InviteCode, codeHash string) error {
	c.CreatedAt = s.ms()
	_, err := s.w.ExecContext(ctx, `INSERT INTO invite_code (id, code_hash, prefix, note, max_uses, created_by, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?)`,
		c.ID, codeHash, c.Prefix, c.Note, c.MaxUses, c.CreatedBy, c.CreatedAt, c.ExpiresAt)
	return err
}

// InviteCodes lists all codes, newest first, with the user names that signed up with each.
func (s *Store) InviteCodes(ctx context.Context) ([]InviteCode, error) {
	rows, err := s.r.QueryContext(ctx, `SELECT c.id, c.prefix, c.note, c.max_uses, c.uses, c.created_by, c.created_at, c.expires_at, COALESCE(c.revoked_at, 0),
		COALESCE((SELECT group_concat(username, ',') FROM (SELECT a.username FROM invite_use u JOIN account a ON a.id = u.account WHERE u.code = c.id ORDER BY u.at)), '')
		FROM invite_code c ORDER BY c.created_at DESC, c.id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []InviteCode{}
	for rows.Next() {
		var c InviteCode
		var used string
		if err := rows.Scan(&c.ID, &c.Prefix, &c.Note, &c.MaxUses, &c.Uses, &c.CreatedBy, &c.CreatedAt, &c.ExpiresAt, &c.RevokedAt, &used); err != nil {
			return nil, err
		}
		c.UsedBy = []string{}
		if used != "" {
			c.UsedBy = strings.Split(used, ",")
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// RevokeInviteCode stops a code. Accounts made with it stay. A revoked or unknown code is ErrNotFound.
func (s *Store) RevokeInviteCode(ctx context.Context, id string) error {
	res, err := s.w.ExecContext(ctx, `UPDATE invite_code SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`, s.ms(), id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return ErrNotFound
	}
	return nil
}

// HasInviteCodes is true when at least one code still makes accounts (the sign-up page then offers the code path).
func (s *Store) HasInviteCodes(ctx context.Context) (bool, error) {
	var n int
	now := s.ms()
	err := s.r.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM invite_code WHERE revoked_at IS NULL AND (expires_at = 0 OR expires_at > ?)
		AND (max_uses = 0 OR uses < max_uses))`, now).Scan(&n)
	return n == 1, err
}

// IsInviteCode is true when the hash is a code that still makes accounts. CreateAccount checks it again, in its transaction.
func (s *Store) IsInviteCode(ctx context.Context, codeHash string) (bool, error) {
	var id string
	err := s.r.QueryRowContext(ctx, `SELECT id FROM invite_code WHERE code_hash = ? AND revoked_at IS NULL AND (expires_at = 0 OR expires_at > ?)
		AND (max_uses = 0 OR uses < max_uses)`, codeHash, s.ms()).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return err == nil, err
}

// useInviteCode takes one use of a code inside the sign-up transaction, so that a code with N uses makes at most N accounts.
func useInviteCode(ctx context.Context, tx *sql.Tx, codeHash, account string, now int64) error {
	var id string
	err := tx.QueryRowContext(ctx, `UPDATE invite_code SET uses = uses + 1 WHERE code_hash = ? AND revoked_at IS NULL AND (expires_at = 0 OR expires_at > ?)
		AND (max_uses = 0 OR uses < max_uses) RETURNING id`, codeHash, now).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrBadInvite
	}
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO invite_use (code, account, at) VALUES (?,?,?)`, id, account, now)
	return err
}
