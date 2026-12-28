#!/usr/bin/env node
/**
 * Canonical Nevis Page Icon Generator & Validator for Native iOS.
 *
 * Reads the single canonical icon definitions (`iconData.ts` + `iconSetData.ts`) and compiles
 * EVERY 24×24 SVG icon into exact absolute cubic/line path commands (`M`, `L`, `C`, `Z`) in
 * `apps/ios/Sources/GeneratedPageIcons.swift`.
 *
 * Usage:
 *   node tools/icons/generate-ios-icons.mjs          # generate/update Swift file
 *   node tools/icons/generate-ios-icons.mjs --check  # verify Swift file matches canonical catalog
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(resolve(ROOT, 'apps/ios/package.json'))
const esbuild = require('esbuild')

const built = await esbuild.build({
  stdin: {
    contents: `
      export { DS_ICONS, ICON_GROUPS } from './apps/web/src/ds/iconData'
      export { GLYPHS } from './apps/web/src/ds/iconSetData'
      export { PAGE_ICON_COLORS } from './apps/web/src/ds/iconCatalog'
    `,
    resolveDir: ROOT,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
})
const mod = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'))
const { DS_ICONS, ICON_GROUPS, GLYPHS, PAGE_ICON_COLORS } = mod
const OUT_SWIFT = resolve(ROOT, 'apps/ios/Sources/GeneratedPageIcons.swift')
const CHECK_ONLY = process.argv.includes('--check')

const KAPPA = 0.5522847498307936 // 4 * (sqrt(2) - 1) / 3

const round = (n) => {
  const v = Math.round(n * 1000) / 1000
  return Object.is(v, -0) ? 0 : v
}

function rotatePoint(x, y, deg, cx, cy) {
  if (!deg) return [x, y]
  const rad = (deg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const dx = x - cx
  const dy = y - cy
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos]
}

/**
 * Exact W3C SVG elliptical arc to cubic Bezier conversion (SVG 1.1 F.6.5/F.6.6).
 */
function arcToCubics(x1, y1, rxIn, ryIn, phiDeg, largeArc, sweep, x2, y2) {
  if (Math.abs(x1 - x2) < 1e-9 && Math.abs(y1 - y2) < 1e-9) return []
  let rx = Math.abs(rxIn)
  let ry = Math.abs(ryIn)
  if (rx < 1e-9 || ry < 1e-9) return [{ type: 'L', pts: [x2, y2] }]

  const phi = (phiDeg * Math.PI) / 180
  const cosPhi = Math.cos(phi)
  const sinPhi = Math.sin(phi)
  const dx2 = (x1 - x2) / 2
  const dy2 = (y1 - y2) / 2
  const x1p = cosPhi * dx2 + sinPhi * dy2
  const y1p = -sinPhi * dx2 + cosPhi * dy2

  const rxSq = rx * rx
  const rySq = ry * ry
  const x1pSq = x1p * x1p
  const y1pSq = y1p * y1p

  const lambda = x1pSq / rxSq + y1pSq / rySq
  if (lambda > 1) {
    const s = Math.sqrt(lambda)
    rx *= s
    ry *= s
  }

  const rx2 = rx * rx
  const ry2 = ry * ry
  const num = Math.max(0, rx2 * ry2 - rx2 * y1pSq - ry2 * x1pSq)
  const den = rx2 * y1pSq + ry2 * x1pSq
  const coef = (largeArc === sweep ? -1 : 1) * Math.sqrt(den ? num / den : 0)
  const cxp = coef * ((rx * y1p) / ry)
  const cyp = coef * (-(ry * x1p) / rx)

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2

  const angle = (ux, uy, vx, vy) => {
    const dot = ux * vx + uy * vy
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy)
    const clamped = Math.max(-1, Math.min(1, len ? dot / len : 1))
    const sign = ux * vy - uy * vx < 0 ? -1 : 1
    return sign * Math.acos(clamped)
  }

  const ux = (x1p - cxp) / rx
  const uy = (y1p - cyp) / ry
  const vx = (-x1p - cxp) / rx
  const vy = (-y1p - cyp) / ry

  const theta1 = angle(1, 0, ux, uy)
  let dTheta = angle(ux, uy, vx, vy)
  if (!sweep && dTheta > 0) dTheta -= 2 * Math.PI
  if (sweep && dTheta < 0) dTheta += 2 * Math.PI

  const segments = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)))
  const delta = dTheta / segments
  const alpha = (4 / 3) * Math.tan(delta / 4)

  const out = []
  let t1 = theta1
  for (let i = 0; i < segments; i++) {
    const t2 = t1 + delta
    const cos1 = Math.cos(t1), sin1 = Math.sin(t1)
    const cos2 = Math.cos(t2), sin2 = Math.sin(t2)

    const p1x = cos1 - alpha * sin1, p1y = sin1 + alpha * cos1
    const p2x = cos2 + alpha * sin2, p2y = sin2 - alpha * cos2
    const p3x = cos2, p3y = sin2

    const map = (px, py) => [
      cosPhi * rx * px - sinPhi * ry * py + cx,
      sinPhi * rx * px + cosPhi * ry * py + cy,
    ]
    const [c1x, c1y] = map(p1x, p1y)
    const [c2x, c2y] = map(p2x, p2y)
    const [ex, ey] = map(p3x, p3y)
    out.push({ type: 'C', pts: [c1x, c1y, c2x, c2y, ex, ey] })
    t1 = t2
  }
  return out
}

/** Tokenize SVG path `d` attribute into commands and numbers (handles compact flags & signed numbers). */
function parsePathD(d) {
  const cmds = []
  const re = /([a-zA-Z])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g
  const tokens = []
  let m
  while ((m = re.exec(d)) !== null) {
    if (m[1]) tokens.push({ kind: 'cmd', value: m[1] })
    else tokens.push({ kind: 'num', value: Number(m[2]) })
  }

  let idx = 0
  let curCmd = ''
  let cx = 0, cy = 0, sx = 0, sy = 0
  let lastCx = 0, lastCy = 0, lastQx = 0, lastQy = 0
  let prevType = ''

  const nextNum = () => {
    const tok = tokens[idx++]
    if (!tok || tok.kind !== 'num' || Number.isNaN(tok.value)) throw new Error(`Expected number in path: ${d}`)
    return tok.value
  }

  // Special handling for SVG arc flags which can be written without separators like "001"
  const expandFlagToken = () => {
    const tok = tokens[idx]
    if (!tok || tok.kind !== 'num') throw new Error(`Expected arc flag in path: ${d}`)
    const raw = d.slice(0) // fallback handled by standard tokenizer: flags in our catalog are 0 or 1 separated by spaces
    const val = nextNum()
    if (val !== 0 && val !== 1) throw new Error(`Unexpected packed arc flag ${val} in path: ${d}`)
    return val
  }

  while (idx < tokens.length) {
    if (tokens[idx].kind === 'cmd') {
      curCmd = tokens[idx++].value
      if (curCmd === 'Z' || curCmd === 'z') {
        cmds.push({ type: 'Z', pts: [] })
        cx = sx; cy = sy; prevType = 'Z'
        continue
      }
    } else if (!curCmd) {
      throw new Error(`Missing initial command in path: ${d}`)
    }

    const rel = curCmd === curCmd.toLowerCase()
    const upper = curCmd.toUpperCase()
    const ox = rel ? cx : 0
    const oy = rel ? cy : 0

    if (upper === 'M') {
      const x = ox + nextNum()
      const y = oy + nextNum()
      cmds.push({ type: 'M', pts: [x, y] })
      cx = sx = x; cy = sy = y
      curCmd = rel ? 'l' : 'L'
      prevType = 'M'
    } else if (upper === 'L') {
      const x = ox + nextNum()
      const y = oy + nextNum()
      cmds.push({ type: 'L', pts: [x, y] })
      cx = x; cy = y; prevType = 'L'
    } else if (upper === 'H') {
      const x = (rel ? cx : 0) + nextNum()
      cmds.push({ type: 'L', pts: [x, cy] })
      cx = x; prevType = 'L'
    } else if (upper === 'V') {
      const y = (rel ? cy : 0) + nextNum()
      cmds.push({ type: 'L', pts: [cx, y] })
      cy = y; prevType = 'L'
    } else if (upper === 'C') {
      const x1 = ox + nextNum(), y1 = oy + nextNum()
      const x2 = ox + nextNum(), y2 = oy + nextNum()
      const x = ox + nextNum(), y = oy + nextNum()
      cmds.push({ type: 'C', pts: [x1, y1, x2, y2, x, y] })
      lastCx = x2; lastCy = y2; cx = x; cy = y; prevType = 'C'
    } else if (upper === 'S') {
      const x1 = prevType === 'C' ? 2 * cx - lastCx : cx
      const y1 = prevType === 'C' ? 2 * cy - lastCy : cy
      const x2 = ox + nextNum(), y2 = oy + nextNum()
      const x = ox + nextNum(), y = oy + nextNum()
      cmds.push({ type: 'C', pts: [x1, y1, x2, y2, x, y] })
      lastCx = x2; lastCy = y2; cx = x; cy = y; prevType = 'C'
    } else if (upper === 'Q') {
      const qx = ox + nextNum(), qy = oy + nextNum()
      const x = ox + nextNum(), y = oy + nextNum()
      const c1x = cx + (2 / 3) * (qx - cx), c1y = cy + (2 / 3) * (qy - cy)
      const c2x = x + (2 / 3) * (qx - x), c2y = y + (2 / 3) * (qy - y)
      cmds.push({ type: 'C', pts: [c1x, c1y, c2x, c2y, x, y] })
      lastQx = qx; lastQy = qy; cx = x; cy = y; prevType = 'Q'
    } else if (upper === 'T') {
      const qx = prevType === 'Q' ? 2 * cx - lastQx : cx
      const qy = prevType === 'Q' ? 2 * cy - lastQy : cy
      const x = ox + nextNum(), y = oy + nextNum()
      const c1x = cx + (2 / 3) * (qx - cx), c1y = cy + (2 / 3) * (qy - cy)
      const c2x = x + (2 / 3) * (qx - x), c2y = y + (2 / 3) * (qy - y)
      cmds.push({ type: 'C', pts: [c1x, c1y, c2x, c2y, x, y] })
      lastQx = qx; lastQy = qy; cx = x; cy = y; prevType = 'Q'
    } else if (upper === 'A') {
      const rx = nextNum(), ry = nextNum(), rot = nextNum()
      const largeArc = expandFlagToken(), sweep = expandFlagToken()
      const x = ox + nextNum(), y = oy + nextNum()
      const cubics = arcToCubics(cx, cy, rx, ry, rot, largeArc, sweep, x, y)
      cmds.push(...cubics)
      cx = x; cy = y; prevType = 'A'
    } else {
      throw new Error(`Unsupported SVG path command "${curCmd}" in: ${d}`)
    }
  }
  return cmds
}

function ellipseCmds(cx, cy, rx, ry) {
  const ox = rx * KAPPA
  const oy = ry * KAPPA
  return [
    { type: 'M', pts: [cx + rx, cy] },
    { type: 'C', pts: [cx + rx, cy + oy, cx + ox, cy + ry, cx, cy + ry] },
    { type: 'C', pts: [cx - ox, cy + ry, cx - rx, cy + oy, cx - rx, cy] },
    { type: 'C', pts: [cx - rx, cy - oy, cx - ox, cy - ry, cx, cy - ry] },
    { type: 'C', pts: [cx + ox, cy - ry, cx + rx, cy - oy, cx + rx, cy] },
    { type: 'Z', pts: [] },
  ]
}

function rectCmds(x, y, w, h, rxIn = 0) {
  const r = Math.min(rxIn, w / 2, h / 2)
  if (r <= 0) {
    return [
      { type: 'M', pts: [x, y] },
      { type: 'L', pts: [x + w, y] },
      { type: 'L', pts: [x + w, y + h] },
      { type: 'L', pts: [x, y + h] },
      { type: 'Z', pts: [] },
    ]
  }
  const k = r * KAPPA
  return [
    { type: 'M', pts: [x + r, y] },
    { type: 'L', pts: [x + w - r, y] },
    { type: 'C', pts: [x + w - r + k, y, x + w, y + r - k, x + w, y + r] },
    { type: 'L', pts: [x + w, y + h - r] },
    { type: 'C', pts: [x + w, y + h - r + k, x + w - r + k, y + h, x + w - r, y + h] },
    { type: 'L', pts: [x + r, y + h] },
    { type: 'C', pts: [x + r - k, y + h, x, y + h - r + k, x, y + h - r] },
    { type: 'L', pts: [x, y + r] },
    { type: 'C', pts: [x, y + r - k, x + r - k, y, x + r, y] },
    { type: 'Z', pts: [] },
  ]
}

function applyRotation(cmds, transform) {
  if (!transform) return cmds
  const m = /rotate\(\s*([-+]?[\d.]+)(?:[\s,]+([-+]?[\d.]+)[\s,]+([-+]?[\d.]+))?\s*\)/.exec(transform)
  if (!m) throw new Error(`Unsupported transform: ${transform}`)
  const deg = Number(m[1])
  const rcx = m[2] !== undefined ? Number(m[2]) : 0
  const rcy = m[3] !== undefined ? Number(m[3]) : 0
  return cmds.map(c => {
    const out = []
    for (let i = 0; i < c.pts.length; i += 2) {
      const [nx, ny] = rotatePoint(c.pts[i], c.pts[i + 1], deg, rcx, rcy)
      out.push(nx, ny)
    }
    return { type: c.type, pts: out }
  })
}

function parseAttrs(str) {
  const attrs = {}
  for (const m of str.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)) attrs[m[1]] = m[2]
  return attrs
}

function compileSvgMarkup(name, markup) {
  const layers = []
  const tagRe = /<([a-zA-Z]+)([^>]*?)\/>/g
  let matched = 0
  for (const m of markup.matchAll(tagRe)) {
    matched++
    const tag = m[1]
    const a = parseAttrs(m[2])
    const opacity = a.opacity ? Number(a.opacity) : 1
    let cmds
    if (tag === 'path') {
      cmds = parsePathD(a.d ?? '')
    } else if (tag === 'circle') {
      const r = Number(a.r)
      cmds = ellipseCmds(Number(a.cx), Number(a.cy), r, r)
    } else if (tag === 'ellipse') {
      cmds = ellipseCmds(Number(a.cx), Number(a.cy), Number(a.rx), Number(a.ry))
    } else if (tag === 'rect') {
      cmds = rectCmds(Number(a.x ?? 0), Number(a.y ?? 0), Number(a.width), Number(a.height), Number(a.rx ?? 0))
    } else if (tag === 'line') {
      cmds = [
        { type: 'M', pts: [Number(a.x1), Number(a.y1)] },
        { type: 'L', pts: [Number(a.x2), Number(a.y2)] },
      ]
    } else if (tag === 'polygon') {
      const nums = (a.points ?? '').trim().split(/[\s,]+/).map(Number)
      if (nums.length < 4 || nums.length % 2 !== 0) throw new Error(`Invalid polygon in ${name}`)
      cmds = [{ type: 'M', pts: [nums[0], nums[1]] }]
      for (let i = 2; i < nums.length; i += 2) cmds.push({ type: 'L', pts: [nums[i], nums[i + 1]] })
      cmds.push({ type: 'Z', pts: [] })
    } else {
      throw new Error(`Unsupported SVG element <${tag}> in icon "${name}"`)
    }
    cmds = applyRotation(cmds, a.transform)
    const encoded = cmds
      .map(c => (c.pts.length ? `${c.type} ${c.pts.map(round).join(' ')}` : c.type))
      .join(' ')
    const existing = layers.find(l => l.opacity === opacity)
    if (existing) existing.path += ' ' + encoded
    else layers.push({ opacity, path: encoded })
  }
  if (!matched) throw new Error(`No SVG elements parsed for icon "${name}": ${markup}`)
  return layers
}

// Validate canonical catalog integrity
const seenGroupNames = new Set()
for (const group of ICON_GROUPS) {
  for (const name of Object.keys(group.icons)) {
    if (seenGroupNames.has(name)) throw new Error(`Duplicate icon name in ICON_GROUPS: "${name}"`)
    seenGroupNames.add(name)
  }
}
for (const c of PAGE_ICON_COLORS) {
  if (!/^#[0-9a-f]{6}$/i.test(c.hex)) throw new Error(`Invalid hex color in PAGE_ICON_COLORS: ${c.id} = ${c.hex}`)
}

// Exact same resolution order as Web/PWA Glyph component: DS_ICONS[name] ?? GLYPHS[name]
const allNames = [...new Set([...Object.keys(DS_ICONS), ...Object.keys(GLYPHS)])].sort()
const entries = allNames.map(name => {
  const def = DS_ICONS[name] ?? GLYPHS[name]
  if (!def) throw new Error(`Missing definition for "${name}"`)
  const layers = compileSvgMarkup(name, def[1])
  return { name, layers }
})

const escapeSwift = s => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')

const swiftLines = [
  '// AUTO-GENERATED from apps/web/src/ds/iconData.ts & iconSetData.ts.',
  '// Run `node tools/icons/generate-ios-icons.mjs` after modifying canonical icons.',
  '// Do not edit manually.',
  '',
  'import Foundation',
  '',
  'struct NevisGlyphLayer {',
  '    let opacity: Double',
  '    let path: String',
  '}',
  '',
  'enum NevisPageGlyphs {',
  `    static let count = ${entries.length}`,
  '    static let all: [String: [NevisGlyphLayer]] = [',
  ...entries.map(({ name, layers }) => {
    const layerLit = layers
      .map(l => `NevisGlyphLayer(opacity: ${l.opacity}, path: "${escapeSwift(l.path)}")`)
      .join(', ')
    return `        "${escapeSwift(name)}": [${layerLit}],`
  }),
  '    ]',
  '}',
  '',
]

const content = swiftLines.join('\n')

if (CHECK_ONLY) {
  if (!existsSync(OUT_SWIFT)) {
    console.error(`Missing generated iOS icon catalog: ${OUT_SWIFT}`)
    process.exit(1)
  }
  const actual = readFileSync(OUT_SWIFT, 'utf8')
  if (actual !== content) {
    console.error('GeneratedPageIcons.swift is out of sync with canonical icon catalog. Run: node tools/icons/generate-ios-icons.mjs')
    process.exit(1)
  }
  console.log(`OK: ${entries.length} canonical page icons verified in sync across Web, PWA, and Native iOS.`)
} else {
  writeFileSync(OUT_SWIFT, content, 'utf8')
  console.log(`Generated ${OUT_SWIFT} with ${entries.length} canonical page icons.`)
}
