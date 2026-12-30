import type { ReactNode } from 'react'
import { DS_ICONS } from './iconData'
import { GLYPHS, GLYPH_NAMES, ICON_PREFIX, isGlyph, normalizeHexColor, parseIcon } from './iconSetData'

export { GLYPHS, GLYPH_NAMES, ICON_PREFIX, isGlyph, normalizeHexColor, parseIcon }

export function Glyph({ name, size = 18, color }: { name: string; size?: number; color?: string }) {
  // the design-system icon first; names only the older set had keep rendering
  const g = DS_ICONS[name] ?? GLYPHS[name]
  if (!g) return null
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={color ? { color } : undefined}
      dangerouslySetInnerHTML={{ __html: g[1] }}
    />
  )
}

/** A page icon as something renderable: an emoji as text, an `i:name` glyph as an SVG. */
export function iconNode(icon: string | undefined, size = 18, fallback?: ReactNode): ReactNode {
  if (!icon) return fallback ?? null
  if (!isGlyph(icon)) return icon
  const g = parseIcon(icon)
  if (!g.name || !(DS_ICONS[g.name] ?? GLYPHS[g.name])) return fallback ?? null
  return <Glyph name={g.name} size={size} color={g.color ?? 'currentColor'} />
}

/** Plain-text stand-in for places that can only show text (a glyph becomes a page emoji). */
export const plainIcon = (icon: string | undefined, fallback = '📄') => (!icon ? fallback : isGlyph(icon) ? fallback : icon)
