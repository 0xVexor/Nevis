package mcp

import (
	"encoding/json"
	"fmt"
)

// FlashcardFilter selects cards for QueryFlashcards. Empty fields do not filter.
type FlashcardFilter struct {
	PageID   string `json:"pageId,omitempty"`
	FolderID string `json:"folderId,omitempty"`
	TagID    string `json:"tagId,omitempty"`
	Query    string `json:"query,omitempty"`
	Status   string `json:"status,omitempty"`
	DueOnly  bool   `json:"dueOnly,omitempty"`
	Limit    int    `json:"limit,omitempty"`
	Offset   int    `json:"offset,omitempty"`
}

// QueryFlashcards returns the cards that pass the filter, after limit and offset, and the count before paging.
func (e *Engine) QueryFlashcards(ops []OpInput, wsID string, nowMs int64, f FlashcardFilter) ([]FlashcardSummary, int, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, 0, err
	}
	fb, err := json.Marshal(f)
	if err != nil {
		return nil, 0, err
	}
	raw, err := e.callString("queryFlashcards", string(b), wsID, nowMs, string(fb))
	if err != nil {
		return nil, 0, err
	}
	var out struct {
		Total int                `json:"total"`
		Cards []FlashcardSummary `json:"cards"`
	}
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, 0, err
	}
	if out.Cards == nil {
		out.Cards = []FlashcardSummary{}
	}
	return out.Cards, out.Total, nil
}

// ListFlashcardDecks returns one row per page that holds cards (JSON array). folderID keeps only decks inside that folder.
func (e *Engine) ListFlashcardDecks(ops []OpInput, wsID string, nowMs int64, folderID string) (json.RawMessage, error) {
	b, err := json.Marshal(ops)
	if err != nil {
		return nil, err
	}
	raw, err := e.callString("listFlashcardDecks", string(b), wsID, nowMs, folderID)
	if err != nil {
		return nil, err
	}
	return json.RawMessage(raw), nil
}

// FlashcardWrite is the result of a card change: the Yjs payload to push ("" = nothing changed) and a JSON report for the caller.
type FlashcardWrite struct {
	Payload string
	Report  map[string]any
}

func decodeWrite(raw string, payloadKey string) (*FlashcardWrite, error) {
	var m map[string]any
	if err := json.Unmarshal([]byte(raw), &m); err != nil {
		return nil, err
	}
	if msg, ok := m["error"].(string); ok && msg != "" {
		return nil, fmt.Errorf("%s", msg)
	}
	p, _ := m[payloadKey].(string)
	delete(m, payloadKey)
	return &FlashcardWrite{Payload: p, Report: m}, nil
}

// CardInput is one card for EncodeAppendFlashcards.
type CardInput struct {
	Question string `json:"question"`
	Answer   string `json:"answer"`
}

func (e *Engine) EncodeAppendFlashcards(existingPayloads []string, pageID string, cards []CardInput) (*FlashcardWrite, error) {
	b, _ := json.Marshal(existingPayloads)
	cb, _ := json.Marshal(cards)
	raw, err := e.callString("encodeAppendFlashcards", string(b), pageID, string(cb))
	if err != nil {
		return nil, err
	}
	return decodeWrite(raw, "payload")
}

// EncodeUpdateFlashcard changes the question (when question != nil) and/or the answer (when answer != nil) of one card.
func (e *Engine) EncodeUpdateFlashcard(existingPayloads []string, pageID, cardID string, question, answer *string) (*FlashcardWrite, error) {
	b, _ := json.Marshal(existingPayloads)
	q, a := "", ""
	if question != nil {
		q = *question
	}
	if answer != nil {
		a = *answer
	}
	raw, err := e.callString("encodeUpdateFlashcard", string(b), pageID, cardID, q, question != nil, a, answer != nil)
	if err != nil {
		return nil, err
	}
	return decodeWrite(raw, "payload")
}

func (e *Engine) EncodeDeleteFlashcards(existingPayloads []string, pageID string, cardIDs []string) (*FlashcardWrite, error) {
	b, _ := json.Marshal(existingPayloads)
	ib, _ := json.Marshal(cardIDs)
	raw, err := e.callString("encodeDeleteFlashcards", string(b), pageID, string(ib))
	if err != nil {
		return nil, err
	}
	return decodeWrite(raw, "payload")
}

// EncodeMoveFlashcards returns the payloads for the source and the target page, and a report.
func (e *Engine) EncodeMoveFlashcards(srcPayloads, dstPayloads []string, srcPageID, dstPageID string, cardIDs []string) (src string, dst string, report map[string]any, err error) {
	sb, _ := json.Marshal(srcPayloads)
	db, _ := json.Marshal(dstPayloads)
	ib, _ := json.Marshal(cardIDs)
	raw, err := e.callString("encodeMoveFlashcards", string(sb), string(db), srcPageID, dstPageID, string(ib))
	if err != nil {
		return "", "", nil, err
	}
	w, err := decodeWrite(raw, "srcPayload")
	if err != nil {
		return "", "", nil, err
	}
	dst, _ = w.Report["dstPayload"].(string)
	delete(w.Report, "dstPayload")
	return w.Payload, dst, w.Report, nil
}
