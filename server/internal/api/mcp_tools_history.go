package api

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/nevis-app/nevis/server/internal/auth"
	"github.com/nevis-app/nevis/server/internal/envelope"
	"github.com/nevis-app/nevis/server/internal/mcp"
	"github.com/nevis-app/nevis/server/internal/store"
)

// The labels show in the app's page history, next to the label the app itself writes before a restore.
const (
	labelBeforeAIEdit  = "قبل از ویرایش هوش مصنوعی"
	labelBeforeRestore = "قبل از بازگردانی"
)

// saveRestorePoint saves the page as a version before the AI changes it. ops must be the workspace before the change. With force it always
// saves the current state (for edits that remove content) and fails if it cannot; otherwise a row of edits shares one version.
func (s *Server) saveRestorePoint(ctx context.Context, p *store.Principal, wsID, pageID string, ops []mcp.OpInput, label string, force bool) error {
	devID, err := s.st.EnsureMCPDevice(ctx, p.AccountID)
	if err != nil {
		return err
	}
	hlc, err := s.nextHLC(ctx, p.AccountID)
	if err != nil {
		return err
	}
	rp, err := s.mcp.EncodeRestorePoint(ops, wsID, pageID, mcp.RestorePointOptions{
		ID: auth.NewID(), HLC: hlc, NowMs: s.Now().UnixMilli(), Device: devID, Label: label, Force: force,
	})
	if err != nil {
		return err
	}
	if rp.Skipped == "too_large" || len(rp.Payload) > envelope.MaxPChars {
		if force {
			return fmt.Errorf("the page is too large to save a restore point, so nothing was changed; edit it in the Nevis app")
		}
		return nil
	}
	if rp.Payload == "" {
		return nil
	}
	return s.pushMCPOp(ctx, p.AccountID, wsID, pageID, rp.Payload)
}

// pushPageEdit stores a change of a page body, with a restore point before it.
func (s *Server) pushPageEdit(ctx context.Context, p *store.Principal, wsID, pageID string, ops []mcp.OpInput, payload string, removesContent bool) error {
	if err := s.saveRestorePoint(ctx, p, wsID, pageID, ops, labelBeforeAIEdit, removesContent); err != nil {
		return err
	}
	return s.pushMCPOp(ctx, p.AccountID, wsID, pageID, payload)
}

func (s *Server) mcpListPageVersions(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID, pageID := strArg(args, "workspaceId"), strArg(args, "pageId")
	if !envelope.ValidWorkspace(pageID) {
		return "", fmt.Errorf("invalid pageId")
	}
	ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
	if err != nil {
		return "", err
	}
	raw, err := s.mcp.ListPageVersions(ops, wsID, pageID, s.Now().UnixMilli())
	if err != nil {
		return "", err
	}
	if raw == nil {
		return "", fmt.Errorf("page not found")
	}
	return string(raw), nil
}

func (s *Server) mcpReadPageVersion(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID, pageID := strArg(args, "workspaceId"), strArg(args, "pageId")
	if !envelope.ValidWorkspace(pageID) {
		return "", fmt.Errorf("invalid pageId")
	}
	ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
	if err != nil {
		return "", err
	}
	raw, err := s.mcp.ReadPageVersion(ops, wsID, pageID, strArg(args, "versionId"))
	if err != nil {
		return "", err
	}
	if raw == nil {
		return "", fmt.Errorf("page or version not found")
	}
	return string(raw), nil
}

func (s *Server) mcpRestorePageVersion(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID, pageID := strArg(args, "workspaceId"), strArg(args, "pageId")
	ops, err := s.loadPageOpsForMCP(ctx, p, wsID, pageID, true)
	if err != nil {
		return "", err
	}
	yjsP, err := s.mcp.EncodeRestoreVersion(pagePayloads(ops, pageID), ops, pageID, strArg(args, "versionId"))
	if err != nil {
		return "", err
	}
	if yjsP == "" {
		return "", fmt.Errorf("version not found")
	}
	if err := s.saveRestorePoint(ctx, p, wsID, pageID, ops, labelBeforeRestore, true); err != nil {
		return "", err
	}
	if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, yjsP); err != nil {
		return "", err
	}
	return `{"ok":true}`, nil
}

func (s *Server) mcpDeleteBlock(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID, pageID := strArg(args, "workspaceId"), strArg(args, "pageId")
	blockID, index := strArg(args, "blockId"), intArg(args, "index", -1)
	if blockID == "" && index < 0 {
		return "", fmt.Errorf("blockId or index is required")
	}
	ops, err := s.loadPageOpsForMCP(ctx, p, wsID, pageID, true)
	if err != nil {
		return "", err
	}
	res, err := s.mcp.EncodeDeleteBlock(pagePayloads(ops, pageID), blockID, index)
	if err != nil {
		return "", err
	}
	if res.Update == "" {
		return "", fmt.Errorf("block not found")
	}
	if err := s.pushPageEdit(ctx, p, wsID, pageID, ops, res.Update, true); err != nil {
		return "", err
	}
	return mcpMarshalJSON(map[string]any{"ok": true, "deletedType": res.Type, "deletedText": res.Text}, false), nil
}

func (s *Server) mcpMoveBlock(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID, pageID := strArg(args, "workspaceId"), strArg(args, "pageId")
	blockID, index := strArg(args, "blockId"), intArg(args, "index", -1)
	if blockID == "" && index < 0 {
		return "", fmt.Errorf("blockId or index is required")
	}
	to := mcp.MoveTarget{AfterBlockID: strArg(args, "afterBlockId"), ToIndex: intArg(args, "toIndex", -1)}
	targetID := strArg(args, "toPageId")
	if targetID == "" {
		targetID = pageID
	}
	if targetID == pageID && to.AfterBlockID == "" && to.ToIndex < 0 {
		return "", fmt.Errorf("give toIndex, afterBlockId or toPageId")
	}
	ops, err := s.loadPageOpsForMCP(ctx, p, wsID, pageID, true)
	if err != nil {
		return "", err
	}
	var targetPayloads []string
	if targetID != pageID {
		if _, err := s.loadPageOpsForMCP(ctx, p, wsID, targetID, true); err != nil {
			return "", fmt.Errorf("target page: %w", err)
		}
		targetPayloads = pagePayloads(ops, targetID)
	}
	res, err := s.mcp.EncodeMoveBlock(pagePayloads(ops, pageID), blockID, index, to, targetPayloads)
	if err != nil {
		return "", err
	}
	if res.Update == "" {
		return "", fmt.Errorf("block not found")
	}
	// The copy goes in first: if the second write fails, the block is there twice and not lost.
	if res.TargetUpdate != "" {
		if err := s.pushPageEdit(ctx, p, wsID, targetID, ops, res.TargetUpdate, false); err != nil {
			return "", err
		}
	}
	if err := s.pushPageEdit(ctx, p, wsID, pageID, ops, res.Update, targetID != pageID); err != nil {
		return "", err
	}
	b, _ := json.Marshal(map[string]any{"ok": true, "blockId": res.BlockID, "type": res.Type, "pageId": targetID})
	return string(b), nil
}

func (s *Server) mcpListTrash(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
	if err != nil {
		return "", err
	}
	raw, err := s.mcp.ListTrash(ops, wsID)
	if err != nil {
		return "", err
	}
	return string(raw), nil
}
