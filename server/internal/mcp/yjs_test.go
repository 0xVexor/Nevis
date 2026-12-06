package mcp

import (
	"strings"
	"testing"
)

func containsStr(s, sub string) bool { return strings.Contains(s, sub) }

func TestYjsEngineRoundTrip(t *testing.T) {
	eng, err := NewEngine()
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}

	wsID := "01930000-0000-7000-8000-000000000001"
	pageID := "01930000-0000-7000-8000-000000000002"
	devID := "01930000-0000-7000-8000-000000000003"
	hlc := "019300000000-0000-" + devID

	recP, err := eng.EncodeRec("page", hlc, map[string]any{
		"title":     "سلام دنیا",
		"parent":    "",
		"sortKey":   "a0",
		"trashed":   false,
		"kind":      "doc",
		"createdAt": 1700000000000,
	})
	if err != nil {
		t.Fatalf("EncodeRec: %v", err)
	}

	yjsP, err := eng.EncodeAppendYjs([]string{}, "# تیتر آزمایشی\n\n#### تیتر چهار\n\nاین یک **متن مهم** با `کد` است.\n\n| ستون ۱ | ستون ۲ |\n| --- | --- |\n| الف | ب |\n\n:::columns\n:::column\nستون چپ\n:::\n:::column\nستون راست\n:::\n:::\n\n:::callout bulb\nنکته مهم\n:::\n\n<details>\n<summary>جزئیات بیشتر</summary>\nمتن داخل تاگل\n</details>\n\n```java\nConnection c = null;\n```\n```mermaid\ngraph TD;\nA-->B;\n```\n- [ ] کار اول")
	if err != nil {
		t.Fatalf("EncodeAppendYjs: %v", err)
	}

	ops := []OpInput{
		{Doc: pageID, P: recP, T: hlc},
		{Doc: pageID, P: yjsP, T: hlc},
	}

	pages, err := eng.ListPages(ops, wsID)
	if err != nil || len(pages) != 1 || pages[0].Title != "سلام دنیا" {
		t.Fatalf("ListPages = %+v, err=%v", pages, err)
	}

	detail, err := eng.ReadPage(ops, wsID, pageID)
	if err != nil || detail == nil || len(detail.Tasks) != 1 || detail.Tasks[0].Checked {
		t.Fatalf("ReadPage = %+v, err=%v", detail, err)
	}
	for _, want := range []string{"### تیتر چهار", "| ستون ۱ | ستون ۲ |", ":::columns", ":::toggle جزئیات بیشتر"} {
		if !containsStr(detail.Markdown, want) {
			t.Fatalf("expected %q in markdown, got:\n%s", want, detail.Markdown)
		}
	}

	toggleP, err := eng.EncodeToggleTask([]string{yjsP}, "", 0, true)
	if err != nil || toggleP == "" {
		t.Fatalf("EncodeToggleTask = %q, err=%v", toggleP, err)
	}
	ops = append(ops, OpInput{Doc: pageID, P: toggleP, T: hlc})

	detail2, err := eng.ReadPage(ops, wsID, pageID)
	if err != nil || !detail2.Tasks[0].Checked {
		t.Fatalf("ReadPage after toggle = %+v, err=%v", detail2, err)
	}
}
