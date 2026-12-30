package mcp

import "encoding/json"

// callWithOps calls a script function whose first argument is the workspace ops as JSON.
func (e *Engine) callWithOps(fn string, ops []OpInput, args ...any) (string, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return "", err
	}
	return e.callString(fn, append([]any{string(b)}, args...)...)
}

func rawOrNil(raw string, err error) (json.RawMessage, error) {
	if err != nil || raw == "null" {
		return nil, err
	}
	return json.RawMessage(raw), nil
}

// ListPageVersions returns the page history as the app shows it, or nil when the page does not exist.
func (e *Engine) ListPageVersions(ops []OpInput, wsID, pageID string, nowMs int64) (json.RawMessage, error) {
	return rawOrNil(e.callWithOps("listPageVersions", ops, wsID, pageID, nowMs))
}

// ReadPageVersion returns one version as markdown, or nil when the page or the version does not exist.
func (e *Engine) ReadPageVersion(ops []OpInput, wsID, pageID, versionID string) (json.RawMessage, error) {
	return rawOrNil(e.callWithOps("readPageVersion", ops, wsID, pageID, versionID))
}

// EncodeRestoreVersion returns the update that puts a version back, or "" when it does not exist.
func (e *Engine) EncodeRestoreVersion(existingPayloads []string, ops []OpInput, pageID, versionID string) (string, error) {
	pb, err := json.Marshal(existingPayloads)
	if err != nil {
		return "", err
	}
	ob, err := json.Marshal(ops)
	if err != nil {
		return "", err
	}
	return e.callString("encodeRestoreVersion", string(pb), string(ob), pageID, versionID)
}

type RestorePointOptions struct {
	ID     string `json:"id"`
	HLC    string `json:"hlc"`
	NowMs  int64  `json:"now"`
	Device string `json:"device"`
	Label  string `json:"label"`
	// Force saves a version even if the server's last restore point still covers the page.
	Force bool `json:"force"`
}

// RestorePoint has the payload of a version event, or the reason why there is none: empty, covered, same or too_large.
type RestorePoint struct {
	Payload string `json:"payload"`
	Skipped string `json:"skipped"`
}

func (e *Engine) EncodeRestorePoint(ops []OpInput, wsID, pageID string, o RestorePointOptions) (*RestorePoint, error) {
	ob, err := json.Marshal(o)
	if err != nil {
		return nil, err
	}
	raw, err := e.callWithOps("encodeRestorePoint", ops, wsID, pageID, string(ob))
	if err != nil {
		return nil, err
	}
	var out RestorePoint
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// ListTrash returns the pages and databases in the trash, newest first.
func (e *Engine) ListTrash(ops []OpInput, wsID string) (json.RawMessage, error) {
	return rawOrNil(e.callWithOps("listTrash", ops, wsID))
}

type DeleteBlockResult struct {
	Update string `json:"update"`
	Type   string `json:"type"`
	Text   string `json:"text"`
}

func (e *Engine) EncodeDeleteBlock(existingPayloads []string, blockID string, index int) (*DeleteBlockResult, error) {
	pb, err := json.Marshal(existingPayloads)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("encodeDeleteBlock", string(pb), blockID, index)
	if err != nil {
		return nil, err
	}
	var out DeleteBlockResult
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	return &out, nil
}

type MoveTarget struct {
	AfterBlockID string `json:"afterBlockId,omitempty"`
	ToIndex      int    `json:"toIndex"`
}

type MoveBlockResult struct {
	Update       string `json:"update"`
	TargetUpdate string `json:"targetUpdate"`
	BlockID      string `json:"blockId"`
	Type         string `json:"type"`
}

// EncodeMoveBlock moves a block. targetPayloads is nil when the block stays on its page.
func (e *Engine) EncodeMoveBlock(existingPayloads []string, blockID string, index int, to MoveTarget, targetPayloads []string) (*MoveBlockResult, error) {
	pb, err := json.Marshal(existingPayloads)
	if err != nil {
		return nil, err
	}
	tb, err := json.Marshal(to)
	if err != nil {
		return nil, err
	}
	var target any
	if targetPayloads != nil {
		b, err := json.Marshal(targetPayloads)
		if err != nil {
			return nil, err
		}
		target = string(b)
	}
	raw, err := e.callString("encodeMoveBlock", string(pb), blockID, index, string(tb), target)
	if err != nil {
		return nil, err
	}
	var out MoveBlockResult
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	return &out, nil
}
