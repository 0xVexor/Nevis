import { describe, expect, it, vi } from 'vitest'
import {
  COVER_GALLERY_GROUPS,
  COVER_GALLERY_PRESETS,
  coverObjectPosition,
  formatCustomGradient,
  normalizeCoverPos,
  parseCustomGradient,
  parseStoredCover,
  resolveCoverGradient,
  serializeStoredCover,
} from '../src/shell/coverCatalog'
import { putFile, setCoverFiles, validateCoverImage, validateCoverImageBytes } from '../src/shell/coverFiles'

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

    // Serialized cover JSON must contain ZERO floats (strict @nevis/protocol integer JSON) and round-trip cleanly
    const serialized = serializeStoredCover({ kind: 'image', file: 'c'.repeat(64), pos: { x: 0.234, y: 0.789 } })
    expect(serialized).not.toMatch(/\d\.\d/)
    expect(parseStoredCover(serialized)).toEqual({
      kind: 'image',
      file: 'c'.repeat(64),
      pos: { x: 0.234, y: 0.789 },
    })

    // Invalid JSON returns undefined without throwing
    expect(parseStoredCover('{bad json')).toBeUndefined()
  })

  it('validates cover image files including HEIC and rejects unsupported formats', () => {
    const png = new File([new Uint8Array([137, 80, 78, 71])], 'banner.png', { type: 'image/png' })
    const heic = new File([new Uint8Array([0, 0, 0, 24])], 'photo.HEIC', { type: '' })
    const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], 'vector.svg', { type: 'image/svg+xml' })
    const txt = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    const empty = new File([], 'empty.png', { type: 'image/png' })

    expect(validateCoverImage(png)).toBeNull()
    expect(validateCoverImage(heic)).toBeNull()
    expect(validateCoverImage(svg)).toContain('Unsupported image format')
    expect(validateCoverImage(txt)).toContain('Unsupported image format')
    expect(validateCoverImage(empty)).toContain('valid image file')
  })

  it('rejects invalid PNG bytes, truncated JPEGs, disguised SVGs, and never writes invalid files to attachment storage', async () => {
    const validPng = new File(
      [Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAYAAAB/qH1jAAAAD0lEQVR4nGP4z8DwH4cBAA0AA/9W3g5ZAAAAAElFTkSuQmCC', 'base64')],
      'valid.png',
      { type: 'image/png' },
    )
    const invalidPng = new File(['not a real png'], 'invalid.png', { type: 'image/png' })
    const truncatedPng = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])], 'trunc.png', { type: 'image/png' })
    const truncatedJpeg = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00])], 'trunc.jpg', { type: 'image/jpeg' })
    const disguisedSvg = new File(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], 'fake.png', { type: 'image/png' })

    expect(await validateCoverImageBytes(validPng)).toBeNull()
    expect(await validateCoverImageBytes(invalidPng)).toContain('corrupted or unsupported')
    expect(await validateCoverImageBytes(truncatedPng)).toContain('corrupted or unsupported')
    expect(await validateCoverImageBytes(truncatedJpeg)).toContain('corrupted or unsupported')
    expect(await validateCoverImageBytes(disguisedSvg)).toContain('Unsupported image format')

    const putSpy = vi.fn(async () => 'should-not-be-written')
    setCoverFiles({ put: putSpy, open: async () => null })
    try {
      await expect(putFile(invalidPng)).rejects.toThrow(/corrupted or unsupported/i)
      await expect(putFile(truncatedJpeg)).rejects.toThrow(/corrupted or unsupported/i)
      expect(putSpy).not.toHaveBeenCalled()
    } finally {
      setCoverFiles(null)
    }
  })
})
