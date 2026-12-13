package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

// The waitlist: an address waits as "pending" until an admin accepts it ("accepted", with a one-time invitation) or
// rejects it. Sign-up with the invitation makes it "joined". Only the SHA-256 of an invitation or of an e-mail token is
// stored: a copy of the database cannot be used to sign up or to reset a password.

var ErrTokenUsed = errors.New("token_used_or_expired")

type WaitlistEntry struct {
	Email     string
	Status    string
	CreatedAt int64
	DecidedAt int64
	Account   string
}

// JoinWaitlist adds a pending address. It returns false when the address is already on the list (in any state).
func (s *Store) JoinWaitlist(ctx context.Context, email string) (bool, error) {
	res, err := s.w.ExecContext(ctx, `INSERT INTO waitlist (email, status, created_at) VALUES (?, 'pending', ?) ON CONFLICT (email) DO NOTHING`, email, s.ms())
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n == 1, nil
}

// Waitlist lists the entries in one status ("" = all), oldest first.
func (s *Store) Waitlist(ctx context.Context, status string) ([]WaitlistEntry, error) {
	rows, err := s.r.QueryContext(ctx, `SELECT email, status, created_at, COALESCE(decided_at, 0), COALESCE(account, '') FROM waitlist
		WHERE ? = '' OR status = ? ORDER BY created_at, email`, status, status)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []WaitlistEntry
	for rows.Next() {
		var e WaitlistEntry
		if err := rows.Scan(&e.Email, &e.Status, &e.CreatedAt, &e.DecidedAt, &e.Account); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// AcceptWaitlist gives a pending, rejected or accepted (a new link) address a new invitation. A joined address is not changed.
func (s *Store) AcceptWaitlist(ctx context.Context, email, inviteHash string, ttl time.Duration) error {
	now := s.ms()
	res, err := s.w.ExecContext(ctx, `UPDATE waitlist SET status = 'accepted', decided_at = ?, invite_hash = ?, invite_expires_at = ?
		WHERE email = ? AND status != 'joined'`, now, inviteHash, now+ttl.Milliseconds(), email)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return ErrNotFound
	}
	return nil
}

// RejectWaitlist marks an address as rejected and cancels its invitation. A joined address is not changed.
func (s *Store) RejectWaitlist(ctx context.Context, email string) error {
	res, err := s.w.ExecContext(ctx, `UPDATE waitlist SET status = 'rejected', decided_at = ?, invite_hash = NULL, invite_expires_at = NULL
		WHERE email = ? AND status != 'joined'`, s.ms(), email)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return ErrNotFound
	}
	return nil
}

// InvitationEmail returns the address of a valid (accepted, not expired, not used) invitation.
func (s *Store) InvitationEmail(ctx context.Context, inviteHash string) (string, error) {
	var email string
	err := s.r.QueryRowContext(ctx, `SELECT email FROM waitlist WHERE invite_hash = ? AND status = 'accepted' AND invite_expires_at > ?`, inviteHash, s.ms()).Scan(&email)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrBadInvite
	}
	return email, err
}

// NewEmailToken stores a one-time token for an account. A new token of the same purpose replaces the old ones.
func (s *Store) NewEmailToken(ctx context.Context, tokenHash, purpose, account, email string, ttl time.Duration) error {
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := s.ms()
	if _, err := tx.ExecContext(ctx, `DELETE FROM email_token WHERE (account = ? AND purpose = ?) OR expires_at < ?`, account, purpose, now); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO email_token (token_hash, purpose, account, email, created_at, expires_at) VALUES (?,?,?,?,?,?)`,
		tokenHash, purpose, account, email, now, now+ttl.Milliseconds()); err != nil {
		return err
	}
	return tx.Commit()
}

// SetEmail gives an account a new, not yet verified address ("" removes it). Old tokens stop working.
func (s *Store) SetEmail(ctx context.Context, account, email string) error {
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var v any
	if email != "" {
		v = email
	}
	if _, err := tx.ExecContext(ctx, `UPDATE account SET email = ?, email_verified_at = NULL WHERE id = ?`, v, account); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM email_token WHERE account = ?`, account); err != nil {
		return err
	}
	return tx.Commit()
}

// VerifyEmail uses a "verify" token. The token must name the address the account still has.
func (s *Store) VerifyEmail(ctx context.Context, tokenHash string) (account string, err error) {
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	now := s.ms()
	var email string
	err = tx.QueryRowContext(ctx, `DELETE FROM email_token WHERE token_hash = ? AND purpose = 'verify' AND expires_at > ? RETURNING account, email`, tokenHash, now).Scan(&account, &email)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrTokenUsed
	}
	if err != nil {
		return "", err
	}
	res, err := tx.ExecContext(ctx, `UPDATE account SET email_verified_at = ? WHERE id = ? AND email = ?`, now, account, email)
	if isUnique(err) {
		return "", ErrEmailTaken
	}
	if err != nil {
		return "", err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return "", ErrTokenUsed
	}
	return account, tx.Commit()
}

// ResetPasswordWithToken uses a "reset" token: a new password hash, and every session of the account ends.
// The recovery key does not change.
func (s *Store) ResetPasswordWithToken(ctx context.Context, tokenHash, passHash string) (account string, err error) {
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	now := s.ms()
	var email string
	err = tx.QueryRowContext(ctx, `DELETE FROM email_token WHERE token_hash = ? AND purpose = 'reset' AND expires_at > ? RETURNING account, email`, tokenHash, now).Scan(&account, &email)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrTokenUsed
	}
	if err != nil {
		return "", err
	}
	res, err := tx.ExecContext(ctx, `UPDATE account SET pass_hash = ? WHERE id = ? AND email = ? AND email_verified_at IS NOT NULL`, passHash, account, email)
	if err != nil {
		return "", err
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return "", ErrTokenUsed
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM session WHERE account = ?`, account); err != nil {
		return "", err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE device SET revoked_at = ? WHERE account = ? AND revoked_at IS NULL`, now, account); err != nil {
		return "", err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM email_token WHERE account = ? AND purpose = 'reset'`, account); err != nil {
		return "", err
	}
	return account, tx.Commit()
}

func isUnique(err error) bool { return err != nil && strings.Contains(err.Error(), "UNIQUE") }
