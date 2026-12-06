package store

import (
	"context"
	"database/sql"
	"errors"
)

type PageShare struct {
	Token       string `json:"token"`
	WorkspaceID string `json:"workspaceId"`
	PageID      string `json:"pageId"`
	CreatedBy   string `json:"createdBy"`
	PassHash    string `json:"-"`
	HasPassword bool   `json:"hasPassword"`
	ExpiresAt   int64  `json:"expiresAt"`
	CreatedAt   int64  `json:"createdAt"`
}

func (s *Store) UpsertPageShare(ctx context.Context, ws, page, createdBy, token, passHash string, expiresAt, now int64) (*PageShare, error) {
	_, err := s.w.ExecContext(ctx, `
		INSERT INTO page_share (token, ws, page, created_by, pass_hash, expires_at, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(ws, page) DO UPDATE SET
			pass_hash = excluded.pass_hash,
			expires_at = excluded.expires_at,
			created_by = excluded.created_by
	`, token, ws, page, createdBy, passHash, expiresAt, now)
	if err != nil {
		return nil, err
	}
	return s.GetPageShare(ctx, ws, page)
}

func (s *Store) GetPageShare(ctx context.Context, ws, page string) (*PageShare, error) {
	var out PageShare
	err := s.r.QueryRowContext(ctx, `
		SELECT token, ws, page, created_by, pass_hash, expires_at, created_at
		FROM page_share WHERE ws = ? AND page = ?
	`, ws, page).Scan(&out.Token, &out.WorkspaceID, &out.PageID, &out.CreatedBy, &out.PassHash, &out.ExpiresAt, &out.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	out.HasPassword = out.PassHash != ""
	return &out, nil
}

func (s *Store) GetPageShareByToken(ctx context.Context, token string) (*PageShare, error) {
	var out PageShare
	err := s.r.QueryRowContext(ctx, `
		SELECT token, ws, page, created_by, pass_hash, expires_at, created_at
		FROM page_share WHERE token = ?
	`, token).Scan(&out.Token, &out.WorkspaceID, &out.PageID, &out.CreatedBy, &out.PassHash, &out.ExpiresAt, &out.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	out.HasPassword = out.PassHash != ""
	return &out, nil
}

func (s *Store) DeletePageShare(ctx context.Context, ws, page string) error {
	_, err := s.w.ExecContext(ctx, `DELETE FROM page_share WHERE ws = ? AND page = ?`, ws, page)
	return err
}
