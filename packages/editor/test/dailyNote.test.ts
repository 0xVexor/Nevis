import { schema } from '@nevis/schema'
import { describe, expect, it } from 'vitest'
import {
  DAILY_NOTE_FOLDER_NAMES,
  DAILY_NOTE_ICON,
  dailyNoteTemplate,
  formatLocalYmd,
  isDailyNoteFolderName,
  isEmptyDocJson,
} from '../src'

describe('dailyNote domain primitives', () => {
  it('formats local dates into zero-padded YYYY-MM-DD', () => {
    expect(formatLocalYmd(new Date(2026, 0, 5, 9, 30))).toBe('2026-01-05')
    expect(formatLocalYmd(new Date(2026, 11, 19, 23, 59))).toBe('2026-12-19')
  })

  it('recognizes localized Daily Notes folder names with whitespace', () => {
    expect(DAILY_NOTE_ICON).toBe('i:calendar')
    for (const name of DAILY_NOTE_FOLDER_NAMES) {
      expect(isDailyNoteFolderName(name)).toBe(true)
      expect(isDailyNoteFolderName(`  ${name}  `)).toBe(true)
    }
    expect(isDailyNoteFolderName('Projects')).toBe(false)
  })

  it('detects empty vs populated ProseMirror document JSON', () => {
    expect(isEmptyDocJson(null)).toBe(true)
    expect(isEmptyDocJson(undefined)).toBe(true)
    expect(isEmptyDocJson({})).toBe(true)
    expect(isEmptyDocJson({ content: [] })).toBe(true)
    expect(isEmptyDocJson({ content: [{ type: 'paragraph' }] })).toBe(true)
    expect(isEmptyDocJson({ content: [{ type: 'paragraph', content: [] }] })).toBe(true)
    expect(
      isEmptyDocJson({
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }],
      }),
    ).toBe(false)
    expect(
      isEmptyDocJson({
        content: [{ type: 'heading' }],
      }),
    ).toBe(false)
  })

  it('builds a valid schema-compliant dailyNoteTemplate with localized sections', () => {
    const doc = dailyNoteTemplate('۱۴۰۵/۰۹/۱۸', {
      focus: "Today's focus",
      plan: "Today's plan",
      notes: 'Notes',
      review: 'End-of-day review',
    })
    const node = schema.nodeFromJSON(doc)
    expect(node.type.name).toBe('doc')
    const text = node.textBetween(0, node.content.size, '\n')
    expect(text).toContain('۱۴۰۵/۰۹/۱۸')
    expect(text).toContain("Today's focus: ")
    expect(text).toContain("Today's plan")
    expect(text).toContain('Notes')
    expect(text).toContain('End-of-day review')
  })
})
