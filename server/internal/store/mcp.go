package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	guuid "github.com/google/uuid"
)

type MCPToken struct {
	ID        string
	Name      string
	Prefix    string
	CreatedAt int64
	LastUsed  int64
}

type OAuthClient struct {
	ClientID     string
	ClientName   string
	RedirectURIs []string
}

type OAuthCode struct {
	ClientID      string
	AccountID     string
	RedirectURI   string
	CodeChallenge string
	Scope         string
	ExpiresAt     int64
}

type MCPOpRow struct {
	Doc string
	Env string
}

func (s *Store) CreateMCPToken(ctx context.Context, account, id, name, prefix string, tokenHash []byte) (MCPToken, error) {
	now := s.ms()
	_, err := s.w.ExecContext(ctx,
		`INSERT INTO mcp_token (id, account, name, prefix, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		id, account, name, prefix, tokenHash, now,
	)
	if err != nil {
		return MCPToken{}, err
	}
	return MCPToken{ID: id, Name: name, Prefix: prefix, CreatedAt: now}, nil
}

func (s *Store) ListMCPTokens(ctx context.Context, account string) ([]MCPToken, error) {
	rows, err := s.r.QueryContext(ctx,
		`SELECT id, name, prefix, created_at, COALESCE(last_used, 0) FROM mcp_token WHERE account = ? AND revoked_at IS NULL ORDER BY created_at DESC`,
		account,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []MCPToken
	for rows.Next() {
		var t MCPToken
		if err := rows.Scan(&t.ID, &t.Name, &t.Prefix, &t.CreatedAt, &t.LastUsed); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *Store) RevokeMCPToken(ctx context.Context, account, id string) (bool, error) {
	res, err := s.w.ExecContext(ctx,
		`UPDATE mcp_token SET revoked_at = ? WHERE id = ? AND account = ? AND revoked_at IS NULL`,
		s.ms(), id, account,
	)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

func (s *Store) ResolveMCPToken(ctx context.Context, tokenHash []byte) (*Principal, error) {
	var id, accountID, username string
	err := s.r.QueryRowContext(ctx,
		`SELECT t.id, t.account, a.username FROM mcp_token t JOIN account a ON a.id = t.account WHERE t.token_hash = ? AND t.revoked_at IS NULL`,
		tokenHash,
	).Scan(&id, &accountID, &username)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	_, _ = s.w.ExecContext(ctx, `UPDATE mcp_token SET last_used = ? WHERE id = ?`, s.ms(), id)
	return &Principal{AccountID: accountID, Username: username}, nil
}

func (s *Store) RegisterOAuthClient(ctx context.Context, clientID, clientName string, redirectURIs []string) error {
	raw, err := json.Marshal(redirectURIs)
	if err != nil {
		return err
	}
	_, err = s.w.ExecContext(ctx,
		`INSERT INTO oauth_client (client_id, client_name, redirect_uris, created_at) VALUES (?, ?, ?, ?)
		 ON CONFLICT(client_id) DO UPDATE SET client_name = excluded.client_name, redirect_uris = excluded.redirect_uris`,
		clientID, clientName, string(raw), s.ms(),
	)
	return err
}

func (s *Store) GetOAuthClient(ctx context.Context, clientID string) (*OAuthClient, error) {
	var name, raw string
	err := s.r.QueryRowContext(ctx,
		`SELECT client_name, redirect_uris FROM oauth_client WHERE client_id = ?`,
		clientID,
	).Scan(&name, &raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var uris []string
	_ = json.Unmarshal([]byte(raw), &uris)
	return &OAuthClient{ClientID: clientID, ClientName: name, RedirectURIs: uris}, nil
}

func (s *Store) CreateOAuthCode(ctx context.Context, codeHash []byte, clientID, account, redirectURI, challenge, scope string, expiresAt int64) error {
	_, err := s.w.ExecContext(ctx,
		`INSERT INTO oauth_code (code_hash, client_id, account, redirect_uri, code_challenge, scope, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		codeHash, clientID, account, redirectURI, challenge, scope, expiresAt,
	)
	return err
}

func (s *Store) ConsumeOAuthCode(ctx context.Context, codeHash []byte) (*OAuthCode, error) {
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var c OAuthCode
	err = tx.QueryRowContext(ctx,
		`SELECT client_id, account, redirect_uri, code_challenge, scope, expires_at FROM oauth_code WHERE code_hash = ?`,
		codeHash,
	).Scan(&c.ClientID, &c.AccountID, &c.RedirectURI, &c.CodeChallenge, &c.Scope, &c.ExpiresAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM oauth_code WHERE code_hash = ?`, codeHash); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	if c.ExpiresAt <= s.ms() {
		return nil, nil
	}
	return &c, nil
}

func (s *Store) CreateOAuthTokens(ctx context.Context, accessHash, refreshHash []byte, clientID, account, scope string, accessExp, refreshExp int64) error {
	_, err := s.w.ExecContext(ctx,
		`INSERT INTO oauth_token (token_hash, refresh_hash, client_id, account, scope, expires_at, refresh_expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		accessHash, refreshHash, clientID, account, scope, accessExp, refreshExp, s.ms(),
	)
	return err
}

func (s *Store) RefreshOAuthTokens(ctx context.Context, oldRefreshHash, newAccessHash, newRefreshHash []byte, accessExp, refreshExp int64) (string, string, string, error) {
	tx, err := s.w.BeginTx(ctx, nil)
	if err != nil {
		return "", "", "", err
	}
	defer tx.Rollback()
	var clientID, account, scope string
	var refreshExpCur int64
	err = tx.QueryRowContext(ctx,
		`SELECT client_id, account, scope, refresh_expires_at FROM oauth_token WHERE refresh_hash = ?`,
		oldRefreshHash,
	).Scan(&clientID, &account, &scope, &refreshExpCur)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && refreshExpCur <= s.ms()) {
		return "", "", "", ErrNoWorkspace
	}
	if err != nil {
		return "", "", "", err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM oauth_token WHERE refresh_hash = ?`, oldRefreshHash); err != nil {
		return "", "", "", err
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO oauth_token (token_hash, refresh_hash, client_id, account, scope, expires_at, refresh_expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		newAccessHash, newRefreshHash, clientID, account, scope, accessExp, refreshExp, s.ms(),
	); err != nil {
		return "", "", "", err
	}
	if err := tx.Commit(); err != nil {
		return "", "", "", err
	}
	return clientID, account, scope, nil
}

func (s *Store) ResolveOAuthToken(ctx context.Context, accessHash []byte) (*Principal, error) {
	var accountID, username string
	var expiresAt int64
	err := s.r.QueryRowContext(ctx,
		`SELECT t.account, a.username, t.expires_at FROM oauth_token t JOIN account a ON a.id = t.account WHERE t.token_hash = ?`,
		accessHash,
	).Scan(&accountID, &username, &expiresAt)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && expiresAt <= s.ms()) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &Principal{AccountID: accountID, Username: username}, nil
}

func (s *Store) EnsureMCPDevice(ctx context.Context, account string) (string, error) {
	var id string
	err := s.r.QueryRowContext(ctx,
		`SELECT id FROM device WHERE account = ? AND kind = 'mcp' AND revoked_at IS NULL LIMIT 1`,
		account,
	).Scan(&id)
	if err == nil {
		return id, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	id = guuid.Must(guuid.NewV7()).String()
	_, err = s.w.ExecContext(ctx,
		`INSERT INTO device (id, account, name, kind, created_at) VALUES (?, ?, 'Nevis MCP', 'mcp', ?)`,
		id, account, s.ms(),
	)
	return id, err
}

func (s *Store) ListWorkspaceOps(ctx context.Context, ws string) ([]MCPOpRow, error) {
	rows, err := s.r.QueryContext(ctx,
		`SELECT doc, env FROM op WHERE ws = ? ORDER BY seq ASC`,
		ws,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []MCPOpRow
	for rows.Next() {
		var r MCPOpRow
		if err := rows.Scan(&r.Doc, &r.Env); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) ListDocOps(ctx context.Context, ws, doc string) ([]string, error) {
	rows, err := s.r.QueryContext(ctx,
		`SELECT env FROM op WHERE ws = ? AND doc = ? ORDER BY seq ASC`,
		ws, doc,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var env string
		if err := rows.Scan(&env); err != nil {
			return nil, err
		}
		out = append(out, env)
	}
	return out, rows.Err()
}
