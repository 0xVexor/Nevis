package api

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/nevis-app/nevis/server/internal/auth"
	"github.com/nevis-app/nevis/server/internal/envelope"
	"github.com/nevis-app/nevis/server/internal/mcp"
	"github.com/nevis-app/nevis/server/internal/store"
)

// Flashcard organisation tools. A card is a toggle block (title = question, body = answer) and a deck is the page that holds it.
// A card's id comes from its page and its question, so moving a card or changing its question starts its schedule again: those
// tools need an explicit flag (acceptScheduleReset / resetSchedule).

func jsonText(v any) string {
	b, _ := json.MarshalIndent(v, "", "  ")
	return string(b)
}

func stringList(args map[string]any, key string) []string {
	raw, _ := args[key].([]any)
	out := []string{}
	for _, r := range raw {
		if s, ok := r.(string); ok && strings.TrimSpace(s) != "" {
			out = append(out, strings.TrimSpace(s))
		}
	}
	return out
}

func (s *Server) mcpListFlashcardDecks(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, false)
	if err != nil {
		return "", err
	}
	decks, err := s.mcp.ListFlashcardDecks(ops, wsID, s.Now().UnixMilli(), strArg(args, "folderId"))
	if err != nil {
		return "", err
	}
	var v any
	_ = json.Unmarshal(decks, &v)
	return jsonText(v), nil
}

// cardPage finds the page of a card when the caller did not give one.
func (s *Server) cardPage(ops []mcp.OpInput, wsID, cardID string) (string, error) {
	cards, _, err := s.mcp.QueryFlashcards(ops, wsID, s.Now().UnixMilli(), mcp.FlashcardFilter{})
	if err != nil {
		return "", err
	}
	for _, c := range cards {
		if c.CardID == cardID {
			return c.PageID, nil
		}
	}
	return "", fmt.Errorf("card not found")
}

func (s *Server) mcpCreateFlashcards(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	pageID := strArg(args, "pageId")
	deckTitle := strArg(args, "newDeckTitle")
	rawCards, _ := args["cards"].([]any)
	if len(rawCards) == 0 {
		return "", fmt.Errorf("cards is required: [{question, answer}, ...]")
	}
	if len(rawCards) > 100 {
		return "", fmt.Errorf("at most 100 cards per call")
	}
	if (pageID == "") == (deckTitle == "") {
		return "", fmt.Errorf("give exactly one of pageId (an existing deck) or newDeckTitle (a new deck page)")
	}
	cards := make([]mcp.CardInput, 0, len(rawCards))
	tagNames := make([][]string, 0, len(rawCards))
	for _, rc := range rawCards {
		m, _ := rc.(map[string]any)
		q, _ := m["question"].(string)
		a, _ := m["answer"].(string)
		cards = append(cards, mcp.CardInput{Question: q, Answer: a})
		tagNames = append(tagNames, stringList(m, "tags"))
	}
	var ops []mcp.OpInput
	var err error
	created := false
	if pageID != "" {
		if ops, err = s.loadPageOpsForMCP(ctx, p, wsID, pageID, true); err != nil {
			return "", err
		}
	} else {
		if ops, err = s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true); err != nil {
			return "", err
		}
		pageID = auth.NewID()
		hlc, err := s.nextHLC(ctx, p.AccountID)
		if err != nil {
			return "", err
		}
		recP, err := s.mcp.EncodeRec("page", hlc, map[string]any{
			"title": deckTitle, "parent": strArg(args, "parentId"), "sortKey": mcpPageSortKey(s.Now().UnixMilli()),
			"trashed": false, "kind": "doc", "createdAt": s.Now().UnixMilli(),
		})
		if err != nil {
			return "", err
		}
		if err := s.pushMCPOp(ctx, p.AccountID, wsID, pageID, recP); err != nil {
			return "", err
		}
		created = true
	}
	w, err := s.mcp.EncodeAppendFlashcards(pagePayloads(ops, pageID), pageID, cards)
	if err != nil {
		return "", err
	}
	if w.Payload != "" {
		if err := s.pushPageEdit(ctx, p, wsID, pageID, ops, w.Payload, false); err != nil {
			return "", err
		}
	}
	// tags of the added cards (matched by question: skipped cards are not tagged)
	if added, ok := w.Report["added"].([]any); ok {
		ids := map[string]string{}
		for _, a := range added {
			am, _ := a.(map[string]any)
			q, _ := am["question"].(string)
			id, _ := am["cardId"].(string)
			ids[strings.Join(strings.Fields(q), " ")] = id
		}
		tagIDs := map[string]string{}
		for i, c := range cards {
			id := ids[strings.Join(strings.Fields(c.Question), " ")]
			if id == "" {
				continue
			}
			for _, name := range tagNames[i] {
				key := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(name), "#"))
				tid, seen := tagIDs[key]
				if !seen {
					if tid, err = s.resolveTag(ctx, p, ops, wsID, "", name, true); err != nil {
						return "", err
					}
					tagIDs[key] = tid
				}
				if tid != "" {
					if err := s.setCardTag(ctx, p, wsID, id, tid, true); err != nil {
						return "", err
					}
				}
			}
		}
	}
	w.Report["deckId"] = pageID
	w.Report["deckCreated"] = created
	return jsonText(w.Report), nil
}

func (s *Server) mcpUpdateFlashcard(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	cardID := strArg(args, "cardId")
	if !envelope.ValidWorkspace(cardID) {
		return "", fmt.Errorf("valid cardId is required")
	}
	var question, answer *string
	if v, ok := args["question"].(string); ok {
		question = &v
	}
	if v, ok := args["answer"].(string); ok {
		answer = &v
	}
	if question == nil && answer == nil {
		return "", fmt.Errorf("give question and/or answer")
	}
	pageID := strArg(args, "pageId")
	if pageID == "" {
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		if pageID, err = s.cardPage(ops, wsID, cardID); err != nil {
			return "", err
		}
	}
	ops, err := s.loadPageOpsForMCP(ctx, p, wsID, pageID, true)
	if err != nil {
		return "", err
	}
	w, err := s.mcp.EncodeUpdateFlashcard(pagePayloads(ops, pageID), pageID, cardID, question, answer)
	if err != nil {
		return "", err
	}
	if reset, _ := w.Report["scheduleReset"].(bool); reset {
		if ok, _ := args["resetSchedule"].(bool); !ok {
			return "", fmt.Errorf("changing the question gives the card a new id and its review schedule starts again; call again with resetSchedule: true to accept this")
		}
	}
	if w.Payload != "" {
		if err := s.pushPageEdit(ctx, p, wsID, pageID, ops, w.Payload, false); err != nil {
			return "", err
		}
	}
	// a new question gives a new id: keep the card's own tags
	if newID, _ := w.Report["cardId"].(string); newID != "" && newID != cardID {
		if all, _, err := s.mcp.QueryFlashcards(ops, wsID, s.Now().UnixMilli(), mcp.FlashcardFilter{PageID: pageID}); err == nil {
			for _, c := range all {
				if c.CardID != cardID {
					continue
				}
				for _, t := range c.Tags {
					if err := s.setCardTag(ctx, p, wsID, newID, t.ID, true); err != nil {
						return "", err
					}
				}
			}
		}
	}
	w.Report["ok"] = true
	return jsonText(w.Report), nil
}

func (s *Server) mcpDeleteFlashcards(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	ids := stringList(args, "cardIds")
	if len(ids) == 0 {
		return "", fmt.Errorf("cardIds is required")
	}
	pageID := strArg(args, "pageId")
	if pageID == "" {
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		if pageID, err = s.cardPage(ops, wsID, ids[0]); err != nil {
			return "", err
		}
	}
	ops, err := s.loadPageOpsForMCP(ctx, p, wsID, pageID, true)
	if err != nil {
		return "", err
	}
	w, err := s.mcp.EncodeDeleteFlashcards(pagePayloads(ops, pageID), pageID, ids)
	if err != nil {
		return "", err
	}
	if w.Payload != "" {
		if err := s.pushPageEdit(ctx, p, wsID, pageID, ops, w.Payload, true); err != nil {
			return "", err
		}
	}
	w.Report["deckId"] = pageID
	return jsonText(w.Report), nil
}

func (s *Server) mcpMoveFlashcards(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	ids := stringList(args, "cardIds")
	dstID := strArg(args, "targetPageId")
	if len(ids) == 0 || !envelope.ValidWorkspace(dstID) {
		return "", fmt.Errorf("cardIds and targetPageId are required")
	}
	if ok, _ := args["acceptScheduleReset"].(bool); !ok {
		return "", fmt.Errorf("a moved card gets a new id and its review schedule starts again; call again with acceptScheduleReset: true to accept this")
	}
	srcID := strArg(args, "pageId")
	if srcID == "" {
		ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
		if err != nil {
			return "", err
		}
		if srcID, err = s.cardPage(ops, wsID, ids[0]); err != nil {
			return "", err
		}
	}
	if srcID == dstID {
		return "", fmt.Errorf("the cards are already in this deck")
	}
	ops, err := s.loadPageOpsForMCP(ctx, p, wsID, srcID, true)
	if err != nil {
		return "", err
	}
	if _, err := s.loadPageOpsForMCP(ctx, p, wsID, dstID, true); err != nil {
		return "", fmt.Errorf("target page: %w", err)
	}
	srcP, dstP, report, err := s.mcp.EncodeMoveFlashcards(pagePayloads(ops, srcID), pagePayloads(ops, dstID), srcID, dstID, ids)
	if err != nil {
		return "", err
	}
	// the target first: if the second push fails, a card is in both decks (visible, fixable), never in none
	if dstP != "" {
		if err := s.pushPageEdit(ctx, p, wsID, dstID, ops, dstP, false); err != nil {
			return "", err
		}
	}
	if srcP != "" {
		if err := s.pushPageEdit(ctx, p, wsID, srcID, ops, srcP, true); err != nil {
			return "", err
		}
	}
	// a moved card has a new id: give it the tags of the old one
	tagsOf := map[string][]mcp.FlashcardTag{}
	if all, _, err := s.mcp.QueryFlashcards(ops, wsID, s.Now().UnixMilli(), mcp.FlashcardFilter{PageID: srcID}); err == nil {
		for _, c := range all {
			tagsOf[c.CardID] = c.Tags
		}
	}
	if moved, ok := report["moved"].([]any); ok {
		for _, m := range moved {
			mm, _ := m.(map[string]any)
			oldID, _ := mm["previousCardId"].(string)
			newID, _ := mm["cardId"].(string)
			for _, t := range tagsOf[oldID] {
				if err := s.setCardTag(ctx, p, wsID, newID, t.ID, true); err != nil {
					return "", err
				}
			}
		}
	}
	report["fromDeckId"] = srcID
	report["toDeckId"] = dstID
	return jsonText(report), nil
}

// resolveTag returns the id of a tag given by id or by name. A name that does not exist yet creates the tag when create is true.
func (s *Server) resolveTag(ctx context.Context, p *store.Principal, ops []mcp.OpInput, wsID, tagID, tagName string, create bool) (string, error) {
	if tagID != "" {
		if !envelope.ValidWorkspace(tagID) {
			return "", fmt.Errorf("invalid tagId")
		}
		return tagID, nil
	}
	tagName = strings.TrimPrefix(strings.TrimSpace(tagName), "#")
	if tagName == "" {
		return "", fmt.Errorf("tagId or tagName is required")
	}
	raw, err := s.mcp.ListTags(ops, wsID)
	if err != nil {
		return "", err
	}
	var tags []struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	_ = json.Unmarshal(raw, &tags)
	for _, t := range tags {
		if strings.EqualFold(strings.TrimSpace(t.Name), tagName) {
			return t.ID, nil
		}
	}
	if !create {
		return "", nil
	}
	id := auth.NewID()
	hlc, err := s.nextHLC(ctx, p.AccountID)
	if err != nil {
		return "", err
	}
	recP, err := s.mcp.EncodeRec("tag", hlc, map[string]any{"name": tagName, "color": "gray", "createdAt": s.Now().UnixMilli()})
	if err != nil {
		return "", err
	}
	if err := s.pushMCPOp(ctx, p.AccountID, wsID, id, recP); err != nil {
		return "", err
	}
	return id, nil
}

// setCardTag writes one tag of one card (a `card` record holds only the card's tags).
func (s *Server) setCardTag(ctx context.Context, p *store.Principal, wsID, cardID, tagID string, on bool) error {
	hlc, err := s.nextHLC(ctx, p.AccountID)
	if err != nil {
		return err
	}
	recP, err := s.mcp.EncodeRec("card", hlc, map[string]any{"tag:" + tagID: on})
	if err != nil {
		return err
	}
	return s.pushMCPOp(ctx, p.AccountID, wsID, cardID, recP)
}

func (s *Server) mcpTagFlashcards(ctx context.Context, p *store.Principal, args map[string]any) (string, error) {
	wsID := strArg(args, "workspaceId")
	ids := stringList(args, "cardIds")
	if len(ids) == 0 {
		return "", fmt.Errorf("cardIds is required")
	}
	on := true
	if v, ok := args["on"].(bool); ok {
		on = v
	}
	ops, err := s.loadWorkspaceOpsForMCP(ctx, p.AccountID, wsID, true)
	if err != nil {
		return "", err
	}
	cards, _, err := s.mcp.QueryFlashcards(ops, wsID, s.Now().UnixMilli(), mcp.FlashcardFilter{})
	if err != nil {
		return "", err
	}
	known := map[string]bool{}
	for _, c := range cards {
		known[c.CardID] = true
	}
	tagID, err := s.resolveTag(ctx, p, ops, wsID, strArg(args, "tagId"), strArg(args, "tagName"), on)
	if err != nil {
		return "", err
	}
	if tagID == "" {
		return jsonText(map[string]any{"ok": true, "changed": []string{}, "note": "no tag with this name"}), nil
	}
	changed, notFound := []string{}, []string{}
	for _, id := range ids {
		if !known[id] {
			notFound = append(notFound, id)
			continue
		}
		if err := s.setCardTag(ctx, p, wsID, id, tagID, on); err != nil {
			return "", err
		}
		changed = append(changed, id)
	}
	return jsonText(map[string]any{"ok": true, "tagId": tagID, "on": on, "changed": changed, "notFound": notFound}), nil
}
