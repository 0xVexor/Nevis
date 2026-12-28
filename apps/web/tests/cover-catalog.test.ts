import { describe, expect, it } from 'vitest'
import {
  COVER_GALLERY_GROUPS,
  COVER_GALLERY_PRESETS,
  coverObjectPosition,
  formatCustomGradient,
  normalizeCoverPos,
  parseCustomGradient,
  parseStoredCover,
  resolveCoverGradient,
} from '../src/shell/coverCatalog'
import { validateCoverImage } from '../src/shell/coverFiles'

describe('Canonical Cover Catalog & Metadata Compatibility', () => {
  it('resolves all selectable gallery presets, legacy ids, and custom gradients deterministically', () => {
    expect(COVER_GALLERY_GROUPS.length).toBeGreaterThanOrEqual(6)
    expect(COVER_GALLERY_PRESETS.length).toBeGreaterThan(40)
    for (const preset of COVER_GALLERY_PRESETS) {
      const resolved = resolveCoverGradient(preset.id)
      expect(resolved.id).toBe(preset.id)
      expect(resolved.css.length).toBeGreaterThan(10)
    }

    // Legacy ids map cleanly without throwing
    expect(resolveCoverGradient('sunset').id).toBe('liquid')
    expect(resolveCoverGradient('ds-lilac').id).toBe('ds-lilac')
    expect(resolveCoverGradient('unknown-legacy-cover').id).toBe('aurora')

    // Custom two-color gradient round-trips
    const customId = formatCustomGradient('#AABBCC', '#112233')
    expect(customId).toBe('custom:#aabbcc,#112233')
    expect(parseCustomGradient(customId)).toEqual({ a: '#aabbcc', b: '#112233' })
    expect(resolveCoverGradient(customId).css).toContain('#aabbcc')
  })

  it('normalizes focal-point coordinates and preserves backward compatibility for covers without pos', () => {
    expect(normalizeCoverPos(undefined)).toEqual({ x: 0.5, y: 0.5 })
    expect(normalizeCoverPos({ x: -2, y: 5 })).toEqual({ x: 0, y: 1 })
    expect(normalizeCoverPos({ x: 0.25, y: 0.75 })).toEqual({ x: 0.25, y: 0.75 })
    expect(coverObjectPosition({ x: 0.25, y: 0.75 })).toBe('25% 75%')

    // Old image cover without pos still parses cleanly
    expect(parseStoredCover(JSON.stringify({ kind: 'image', file: 'a'.repeat(64) }))).toEqual({
      kind: 'image',
      file: 'a'.repeat(64),
    })

    // Image cover with pos preserves normalized coordinates
    expect(parseStoredCover(JSON.stringify({ kind: 'image', file: 'b'.repeat(64), pos: { x: 0.2, y: 0.8 } }))).toEqual({
      kind: 'image',
      file: 'b'.repeat(64),
      pos: { x: 0.2, y: 0.8 },
    })

    // Invalid JSON returns undefined without throwing
    expect(parseStoredCover('{bad json')).toBeUndefined()
  })

  it('validates cover image files including HEIC and rejects unsupported formats', () => {
    const png = new File([new Uint8Array([137, 80, 78, 71])], 'banner.png', { type: 'image/png' })
    const heic = new File([new Uint8Array([0, 0, 0, 24])], 'photo.HEIC', { type: '' })
    const txt = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    const empty = new File([], 'empty.png', { type: 'image/png' })

    expect(validateCoverImage(png)).toBeNull()
    expect(validateCoverImage(heic)).toBeNull()
    expect(validateCoverImage(txt)).toContain('Unsupported image format')
    expect(validateCoverImage(empty)).toContain('valid image file')
  })
})
