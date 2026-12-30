import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DS_ICONS, ICON_GROUPS } from '../src/ds/iconData'
import { GLYPHS, isGlyph, normalizeHexColor, parseIcon } from '../src/ds/iconSetData'
import {
  EMOJI_GROUPS,
  PAGE_ICON_COLORS,
  PAGE_ICON_GROUPS,
  formatPageIcon,
  isKnownPageGlyph,
  matchesIconQuery,
  readRecentIcons,
  recordRecentIcon,
} from '../src/ds/iconCatalog'

describe('Canonical Page Icon Catalog', () => {
  it('has unique canonical identifiers across all selectable groups and valid color hexes', () => {
    const seen = new Set<string>()
    for (const g of ICON_GROUPS) {
      for (const name of Object.keys(g.icons)) {
        expect(seen.has(name)).toBe(false)
        seen.add(name)
        expect(isKnownPageGlyph(name)).toBe(true)
        expect(DS_ICONS[name] ?? GLYPHS[name]).toBeTruthy()
      }
    }
    expect(PAGE_ICON_GROUPS[0]?.id).toBe('subjects')
    for (const c of PAGE_ICON_COLORS) {
      expect(normalizeHexColor(c.hex)).toBe(c.hex.toLowerCase())
    }
  })

  it('serializes and parses canonical icons, explicit colors, legacy names, and invalid fallbacks non-destructively', () => {
    expect(formatPageIcon('book')).toBe('i:book')
    expect(formatPageIcon('book', '#EF4444')).toBe('i:book@#ef4444')
    expect(formatPageIcon('book', 'not-a-color')).toBe('i:book')

    expect(parseIcon('i:rocket@#6a5cff')).toEqual({ name: 'rocket', color: '#6a5cff' })
    expect(parseIcon('i:rocket@invalid')).toEqual({ name: 'rocket', color: undefined })
    expect(parseIcon('i:legacy-unknown-glyph')).toEqual({ name: 'legacy-unknown-glyph', color: undefined })
    expect(isKnownPageGlyph('legacy-unknown-glyph')).toBe(false)

    // Legacy glyphs from iconSetMore/iconSetExtra remain supported
    expect(isKnownPageGlyph('bolt')).toBe(true)
    expect(isKnownPageGlyph('flame')).toBe(true)
  })

  it('preserves exact Unicode emoji sequences including ZWJ and variation selectors', () => {
    const complex = ['👨‍👩‍👧‍👦', '⚙️', '🗂️', '🏋️', '🏽', '❤️‍🔥']
    for (const seq of complex) {
      expect(isGlyph(seq)).toBe(false)
    }
    expect(EMOJI_GROUPS.flatMap(g => g.items).some(e => e.emoji === '⚙️')).toBe(true)
    expect(matchesIconQuery('book', 'book read', 'کتاب')).toBe(true)
    expect(matchesIconQuery('rocket', 'rocket launch', 'موشک')).toBe(true)
  })

  it('isolates recently used icons per scope/workspace in localStorage', () => {
    const mem = new Map<string, string>()
    const orig = globalThis.localStorage
    globalThis.localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v) },
      removeItem: (k: string) => { mem.delete(k) },
      clear: () => { mem.clear() },
      key: (i: number) => [...mem.keys()][i] ?? null,
      get length() { return mem.size },
    } as Storage
    try {
      recordRecentIcon('i:rocket@#ef4444', 'ws-a')
      recordRecentIcon('🚀', 'ws-a')
      recordRecentIcon('i:book', 'ws-b')
      expect(readRecentIcons('ws-a')).toEqual(['🚀', 'i:rocket@#ef4444'])
      expect(readRecentIcons('ws-b')).toEqual(['i:book'])
    } finally {
      globalThis.localStorage = orig
    }
  })

  it('keeps apps/ios/Sources/GeneratedPageIcons.swift strictly in sync with canonical Web/PWA icons', () => {
    const script = resolve(process.cwd(), '../../tools/icons/generate-ios-icons.mjs')
    const output = execFileSync(process.execPath, [script, '--check'], { encoding: 'utf8' })
    expect(output).toContain('canonical page icons verified in sync')
  })
})
