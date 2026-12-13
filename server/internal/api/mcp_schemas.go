package api

import (
	"fmt"
	"strings"
)

func mcpToolSchemas() []map[string]any {
	obj := func(props map[string]any, req ...string) map[string]any {
		if req == nil {
			req = []string{}
		}
		return map[string]any{
			"type":                 "object",
			"properties":           props,
			"required":             req,
			"additionalProperties": false,
		}
	}
	ann := func(readOnly, destructive bool) map[string]any {
		return map[string]any{
			"readOnlyHint":    readOnly,
			"destructiveHint": destructive,
			"openWorldHint":   false,
		}
	}
	str := func(desc string) map[string]any { return map[string]any{"type": "string", "description": desc} }
	boolProp := func(desc string) map[string]any { return map[string]any{"type": "boolean", "description": desc} }
	numProp := func(desc string) map[string]any { return map[string]any{"type": "integer", "description": desc} }
	return []map[string]any{
		{"name": "search", "description": "Search pages across all accessible Nevis workspaces.", "inputSchema": obj(map[string]any{"query": str("Search query")}, "query"), "annotations": ann(true, false)},
		{"name": "fetch", "description": "Fetch full markdown content and tasks for a Nevis page by id.", "inputSchema": obj(map[string]any{"id": str("Page id returned by search (workspaceId:pageId or pageId)")}, "id"), "annotations": ann(true, false)},
		{"name": "list_workspaces", "description": "List all Nevis workspaces accessible to your account.", "inputSchema": obj(map[string]any{}), "annotations": ann(true, false)},
		{"name": "list_pages", "description": "List all active pages and folders in a workspace.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "search_pages", "description": "Search pages by title or text content in a workspace.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "query": str("Search query")}, "workspaceId", "query"), "annotations": ann(true, false)},
		{"name": "read_page", "description": "Read a page's title, markdown content, and checklist tasks.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID")}, "workspaceId", "pageId"), "annotations": ann(true, false)},
		{"name": "create_page", "description": "Create a new page in a workspace with optional rich Nevis markdown content. STRICTLY use only Nevis-supported syntax: headings ONLY #/##/### (never #### H4-H6), **bold**, *italic*, `code`, ~~strike~~, [links](url), bullet/numbered/task (- [ ]) lists, | tables |, ```lang code blocks, ```mermaid diagrams, > [!NOTE] or :::callout bulb ... :::, :::toggle Title ... :::, :::columns / :::column (2-3 columns), and $$ math $$.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "title": str("Page title"), "content": str("Optional rich markdown body"), "parentId": str("Optional parent page/folder UUID")}, "workspaceId", "title"), "annotations": ann(false, false)},
		{"name": "append_to_page", "description": "Append rich Nevis markdown to an existing page. STRICTLY use only Nevis-supported syntax: headings ONLY #/##/### (never #### H4-H6); **bold**, *italic*, `code`, ~~strike~~, [links](url); bullet/numbered/checklist (- [ ]) lists; Markdown tables (| Col | Col |); fenced ```lang code blocks and ```mermaid diagrams; callouts (> [!NOTE] or :::callout bulb\\n...\\n:::); toggles (:::toggle Title\\n...\\n:::); 2-3 column layouts (:::columns\\n:::column\\n...\\n:::column\\n...\\n:::); blockquotes (>); horizontal rules (---); and $$ math $$.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "content": str("Rich markdown content to append")}, "workspaceId", "pageId", "content"), "annotations": ann(false, false)},
		{"name": "update_page_title", "description": "Rename an existing page.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "title": str("New page title")}, "workspaceId", "pageId", "title"), "annotations": ann(false, false)},
		{"name": "list_tasks", "description": "List all checklist tasks (including due reminders and Inbox tasks) across a workspace.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "add_task", "description": "Add a checklist task (with optional due date/time reminder) to a page or to the workspace Inbox (omit pageId for Inbox).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "text": str("Task text"), "pageId": str("Optional target page UUID (omit for Inbox)"), "due": str("Optional reminder/due date-time, e.g. 2026-12-03 or 2026-12-03T09:00")}, "workspaceId", "text"), "annotations": ann(false, false)},
		{"name": "toggle_task", "description": "Check or uncheck a checklist task inside a page.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "blockId": str("Task blockId if present"), "index": numProp("0-based task index inside the page"), "checked": boolProp("Target checked state")}, "workspaceId", "pageId", "checked"), "annotations": ann(false, false)},
		{"name": "set_task_due", "description": "Set or clear the due date/time reminder on an existing checklist task.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "blockId": str("Task blockId if present"), "index": numProp("0-based task index inside the page"), "due": str("Due date/time string (e.g. 2026-12-03T09:00) or empty string to clear")}, "workspaceId", "pageId", "due"), "annotations": ann(false, false)},
		{"name": "get_workspace_settings", "description": "Read synced workspace settings (calendar: jalali/gregorian, weekStart: sat/sun/mon).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "set_workspace_setting", "description": "Update a synced workspace setting (calendar: 'jalali'|'gregorian', or weekStart: 'sat'|'sun'|'mon').", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "key": str("Setting key: calendar or weekStart"), "value": str("Setting value")}, "workspaceId", "key", "value"), "annotations": ann(false, false)},
		{"name": "update_page_meta", "description": "Update page metadata: icon, parentId (move into folder), or kind ('doc', 'folder', 'todo', 'board').", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "icon": str("Optional emoji or icon name"), "parentId": str("Optional parent page/folder UUID (empty for root)"), "kind": str("Optional kind: doc, folder, todo, or board")}, "workspaceId", "pageId"), "annotations": ann(false, false)},
		{"name": "list_flashcards", "description": "List flashcards (toggle blocks: title = question, body = answer) with their spaced-repetition schedule. Filter by deck (pageId), folder (any depth), tag, text, or status. A deck is the page that holds the cards; use list_flashcard_decks for counts per deck.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "dueOnly": boolProp("true to return only cards due for review now (same as status: due)"), "pageId": str("Optional deck (page) UUID"), "folderId": str("Optional folder UUID: only decks inside this folder, at any depth"), "tagId": str("Optional tag UUID: only decks (pages) with this tag"), "query": str("Optional text to find in the question or answer"), "status": str("Optional: all (default), new (never reviewed), due (new or due now), learned (reviewed and not due)"), "limit": numProp("Optional maximum number of cards to return"), "offset": numProp("Optional number of cards to skip (for paging)")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "list_flashcard_decks", "description": "List flashcard decks: one row per page that holds cards, with its folder path, tags, and counts (total, new, due, learned) and the next due time. Optional folderId keeps only decks inside that folder.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "folderId": str("Optional folder UUID")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "create_flashcards", "description": "Add up to 100 flashcards in one call, to an existing deck page (pageId) or to a new deck page (newDeckTitle, optional parentId folder). The question is one line of text; the answer is Nevis markdown. A question already in the deck is skipped and reported.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Existing deck (page) UUID; omit when newDeckTitle is given"), "newDeckTitle": str("Title of a new deck page; omit when pageId is given"), "parentId": str("Optional folder UUID for the new deck page"), "cards": map[string]any{"type": "array", "description": "Cards to add", "items": map[string]any{"type": "object", "properties": map[string]any{"question": str("Question (one line)"), "answer": str("Answer (Nevis markdown)")}, "required": []string{"question", "answer"}}}}, "workspaceId", "cards"), "annotations": ann(false, false)},
		{"name": "update_flashcard", "description": "Change the answer and/or the question of a flashcard. A new answer keeps the review schedule. A new question gives the card a new id and its schedule starts again: this needs resetSchedule: true.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "cardId": str("Flashcard id from list_flashcards"), "pageId": str("Optional deck (page) UUID of the card"), "question": str("Optional new question (one line)"), "answer": str("Optional new answer (Nevis markdown)"), "resetSchedule": boolProp("Must be true to change the question (the schedule starts again)")}, "workspaceId", "cardId"), "annotations": ann(false, true)},
		{"name": "move_flashcards", "description": "Move flashcards (with their full content) to another deck page. WARNING: a moved card gets a new id and its review schedule starts again, so acceptScheduleReset: true is required. A card whose question is already in the target deck is not moved.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "cardIds": map[string]any{"type": "array", "description": "Flashcard ids from list_flashcards (all from the same deck)", "items": map[string]any{"type": "string"}}, "pageId": str("Optional source deck (page) UUID"), "targetPageId": str("Target deck (page) UUID"), "acceptScheduleReset": boolProp("Must be true: the moved cards start their schedule again")}, "workspaceId", "cardIds", "targetPageId", "acceptScheduleReset"), "annotations": ann(false, true)},
		{"name": "delete_flashcards", "description": "Delete flashcards: removes their toggle blocks (question and answer) from the deck page.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "cardIds": map[string]any{"type": "array", "description": "Flashcard ids from list_flashcards (all from the same deck)", "items": map[string]any{"type": "string"}}, "pageId": str("Optional deck (page) UUID")}, "workspaceId", "cardIds"), "annotations": ann(false, true)},
		{"name": "review_flashcard", "description": "Record a spaced-repetition flashcard review (rating: 0=Again, 1=Hard, 2=Good, 3=Easy).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "cardId": str("Flashcard UUID from list_flashcards"), "rating": numProp("Review rating: 0=Again, 1=Hard, 2=Good, 3=Easy")}, "workspaceId", "cardId", "rating"), "annotations": ann(false, false)},
		{"name": "create_flashcard", "description": "Create a new flashcard (toggle block with question and answer) inside a page.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "question": str("Front / question text"), "answer": str("Back / answer markdown")}, "workspaceId", "pageId", "question", "answer"), "annotations": ann(false, false)},
		{"name": "list_databases", "description": "List all active databases in a workspace.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "read_database", "description": "Read a database's properties (columns), select options, views, and all rows.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "databaseId": str("Database UUID")}, "workspaceId", "databaseId"), "annotations": ann(true, false)},
		{"name": "create_database", "description": "Create a new database with a title column and default table view.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "title": str("Database title"), "parentId": str("Optional parent page/folder UUID"), "titlePropertyName": str("Optional title column name (default: نام)")}, "workspaceId", "title"), "annotations": ann(false, false)},
		{"name": "add_database_property", "description": "Add a column/property to a database (types: text, number, date, select, multiSelect, relation, checkbox, url).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "databaseId": str("Database UUID"), "name": str("Column name"), "type": str("Property type: text, number, date, select, multiSelect, relation, checkbox, or url"), "targetDatabaseId": str("Target database UUID when type is relation"), "options": map[string]any{"type": "array", "description": "Optional select/multiSelect options (strings or {name, color})", "items": map[string]any{"type": "string"}}}, "workspaceId", "databaseId", "name", "type"), "annotations": ann(false, false)},
		{"name": "add_database_option", "description": "Add a select/multiSelect option to an existing database property.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "propertyId": str("Property UUID"), "name": str("Option label"), "color": str("Optional color name (default: gray)")}, "workspaceId", "propertyId", "name"), "annotations": ann(false, false)},
		{"name": "create_database_row", "description": "Add a new row to a database. Cells may be keyed by property name or property ID; select/multiSelect values may be option names or IDs.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "databaseId": str("Database UUID"), "cells": map[string]any{"type": "object", "description": "Map of property name/id -> value", "additionalProperties": true}, "body": str("Optional rich markdown body for the row page")}, "workspaceId", "databaseId"), "annotations": ann(false, false)},
		{"name": "update_database_row", "description": "Update cells on an existing database row (cells keyed by property name or ID).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "databaseId": str("Database UUID"), "rowId": str("Row UUID"), "cells": map[string]any{"type": "object", "description": "Map of property name/id -> new value", "additionalProperties": true}}, "workspaceId", "databaseId", "rowId", "cells"), "annotations": ann(false, false)},
		{"name": "trash_database_row", "description": "Move a database row to Trash (or restore with trashed: false).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "rowId": str("Row UUID"), "trashed": boolProp("true to trash, false to restore")}, "workspaceId", "rowId"), "annotations": ann(false, true)},
		{"name": "workspace_overview", "description": "Get a complete single-call overview of a workspace: settings, pages, databases, tags, open tasks, and due flashcards.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "replace_page_content", "description": "Replace the entire body of an existing page with new Nevis markdown (preserving page ID, title, tags, and links). Same strict Nevis syntax as create_page (H1-H3 only, [[Page Title]] internal links, tables, columns, toggles, callouts, mermaid).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "content": str("New markdown body")}, "workspaceId", "pageId", "content"), "annotations": ann(false, false)},
		{"name": "list_tags", "description": "List all tags in a workspace and how many pages use each tag.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "create_tag", "description": "Create a new tag in a workspace.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "name": str("Tag name"), "color": str("Optional color name (default: gray)")}, "workspaceId", "name"), "annotations": ann(false, false)},
		{"name": "tag_page", "description": "Add or remove a tag on a page.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "tagId": str("Tag UUID"), "on": boolProp("true to add tag (default), false to remove")}, "workspaceId", "pageId", "tagId"), "annotations": ann(false, false)},
		{"name": "create_database_view", "description": "Add a table or Kanban board view to an existing database.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "databaseId": str("Database UUID"), "name": str("View name"), "type": str("View type: table or board"), "groupByProperty": str("Optional select property name or ID to group board columns by")}, "workspaceId", "databaseId", "name", "type"), "annotations": ann(false, false)},
		{"name": "rename_database", "description": "Rename an existing database.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "databaseId": str("Database UUID"), "title": str("New database title")}, "workspaceId", "databaseId", "title"), "annotations": ann(false, false)},
		{"name": "trash_database", "description": "Move a database to Trash (or restore with trashed: false).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "databaseId": str("Database UUID"), "trashed": boolProp("true to trash, false to restore")}, "workspaceId", "databaseId"), "annotations": ann(false, true)},
		{"name": "trash_page", "description": "Move a page to Trash (or restore it with trashed: false).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "trashed": boolProp("true to trash, false to restore")}, "workspaceId", "pageId"), "annotations": ann(false, true)},
		{"name": "list_attachments", "description": "List file and voice/audio attachments on a page or across all pages in a workspace.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Optional page UUID to filter by")}, "workspaceId"), "annotations": ann(true, false)},
		{"name": "get_attachment", "description": "Fetch a file or voice/audio attachment by its blob SHA (returns MCP audio/image content or text so you can transcribe voice notes and append_to_page).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "blob": str("Blob SHA from list_attachments or read_page")}, "workspaceId", "blob"), "annotations": ann(true, false)},
		{"name": "get_daily_note", "description": "Find or create today's daily note (respecting the workspace's jalali/gregorian calendar setting) and return its page content.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID")}, "workspaceId"), "annotations": ann(false, false)},
		{"name": "get_page_share", "description": "Check whether a page has an active public read-only share link.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID")}, "workspaceId", "pageId"), "annotations": ann(true, false)},
		{"name": "share_page", "description": "Create or update a public read-only share link for a page (with optional password and expiry in hours).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "password": str("Optional password to protect the public link"), "expiresInHours": numProp("Optional expiration in hours (0 or omit for no expiry)")}, "workspaceId", "pageId"), "annotations": ann(false, false)},
		{"name": "unshare_page", "description": "Revoke the public share link for a page.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID")}, "workspaceId", "pageId"), "annotations": ann(false, true)},
		{"name": "get_page_blocks", "description": "Read a page's body blocks as structured JSON (preserving exact code block text like generics, blockIds, inline marks, and real internal pageLink targetPageId values).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID")}, "workspaceId", "pageId"), "annotations": ann(true, false)},
		{"name": "create_block", "description": "Append or insert a structured block into a page without Markdown mangling (e.g. {\"type\":\"code\",\"language\":\"java\",\"content\":\"List<Student> students = new ArrayList<>();\"}, paragraph, heading, pageLink, callout, toggle, taskItem, bulletList, orderedList, blockquote, mermaid, mathBlock, columns, horizontalRule).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "block": map[string]any{"type": "object", "description": "Structured block specification (type, content/text/inline, language, level, targetPageId, label, items, etc.)", "additionalProperties": true}, "index": numProp("Optional 0-based insertion index (omit or -1 to append at end)")}, "workspaceId", "pageId", "block"), "annotations": ann(false, false)},
		{"name": "update_block", "description": "Update an existing block on a page by blockId or top-level 0-based index (code content/language, paragraph/heading text or inline nodes, task checked/due, callout/toggle/mermaid/mathBlock).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID"), "blockId": str("Target block UUID (from get_page_blocks)"), "index": numProp("Optional top-level 0-based block index when blockId is omitted"), "patch": map[string]any{"type": "object", "description": "Fields to update (content, text, inline, language, level, checked, due, icon, open, title, type)", "additionalProperties": true}}, "workspaceId", "pageId", "patch"), "annotations": ann(false, false)},
		{"name": "create_page_link", "description": "Insert a real internal Nevis pageLink node targeting targetPageId into a page (either appended to a specific blockId/index or as a new paragraph).", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Source page UUID"), "targetPageId": str("Destination page UUID"), "label": str("Optional link display label (defaults to target page title)"), "blockId": str("Optional target paragraph/heading/taskItem blockId to append into"), "index": numProp("Optional top-level block index to append into")}, "workspaceId", "pageId", "targetPageId"), "annotations": ann(false, false)},
		{"name": "get_page_links", "description": "List all internal pageLink nodes (with targetPageId verification) and external URL links inside a page.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Page UUID")}, "workspaceId", "pageId"), "annotations": ann(true, false)},
		{"name": "get_page_backlinks", "description": "List all active pages in the workspace that contain an internal pageLink (or Nevis page URL) pointing to pageId.", "inputSchema": obj(map[string]any{"workspaceId": str("Workspace UUID"), "pageId": str("Target page UUID")}, "workspaceId", "pageId"), "annotations": ann(true, false)},
	}
}

func formatJalaliFa(gy, gm, gd int) string {
	gdm := [12]int{0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334}
	gy2 := gy
	if gm > 2 {
		gy2++
	}
	days := 355666 + (365 * gy) + ((gy2 + 3) / 4) - ((gy2 + 99) / 100) + ((gy2 + 399) / 400) + gd + gdm[gm-1]
	jy := -1595 + (33 * (days / 12053))
	days %= 12053
	jy += 4 * (days / 1461)
	days %= 1461
	if days > 365 {
		jy += (days - 1) / 365
		days = (days - 1) % 365
	}
	var jm, jd int
	if days < 186 {
		jm = 1 + (days / 31)
		jd = 1 + (days % 31)
	} else {
		jm = 7 + ((days - 186) / 30)
		jd = 1 + ((days - 186) % 30)
	}
	fa := func(n, width int) string {
		s := fmt.Sprintf("%0*d", width, n)
		var b strings.Builder
		for _, r := range s {
			if r >= '0' && r <= '9' {
				b.WriteRune('۰' + (r - '0'))
			} else {
				b.WriteRune(r)
			}
		}
		return b.String()
	}
	return fa(jy, 1) + "/" + fa(jm, 2) + "/" + fa(jd, 2)
}
