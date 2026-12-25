// AI drawings: a short list of shapes <-> an Excalidraw scene (the JSON text in the `scene` attribute of a drawing block). Pure data, no
// Excalidraw library: the app fills in the attributes that are left out when it loads a scene (`restore`).

/** The same limit as MAX_DRAWING_SCENE in packages/schema/src/blocks.ts, which cannot be imported here: it needs Tiptap. */
const MAX_SCENE_CHARS = 256 * 1024

export interface DrawingShape {
  id?: string
  type: string
  x?: number
  y?: number
  w?: number
  h?: number
  label?: string
  color?: string
  size?: number
  from?: string
  to?: string
}

type El = Record<string, any>
interface Box { type: string; x: number; y: number; w: number; h: number }

const FILLS: Record<string, string> = { blue: '#a5d8ff', green: '#b2f2bb', red: '#ffc9c9', yellow: '#ffec99', orange: '#ffd8a8', purple: '#d0bfff', pink: '#fcc2d7', teal: '#99e9f2', gray: '#e9ecef' }
const STROKES: Record<string, string> = { blue: '#1971c2', green: '#2f9e44', red: '#e03131', yellow: '#f08c00', orange: '#e8590c', purple: '#6741d9', pink: '#c2255c', teal: '#0c8599', gray: '#868e96' }
const INK = '#1e1e1e'
const BOXES = new Set(['rectangle', 'diamond', 'ellipse'])
const LINES = new Set(['arrow', 'line'])
const LINE_HEIGHT = 1.25
const GAP = 6
const MAX_SHAPES = 500
/** The part of the box width a centred label can use. */
const INNER: Record<string, number> = { rectangle: 1, ellipse: 0.7, diamond: 0.5 }

const random = () => Math.floor(Math.random() * 2 ** 31)
const lineWidth = (line: string, size: number) => [...line].length * size * 0.6

function pickColor(name: unknown, table: Record<string, string>, fallback: string): string {
  if (name === undefined || name === null || name === '') return fallback
  const c = String(name).trim().toLowerCase()
  if (table[c]) return table[c]!
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(c)) return c
  throw new Error(`Unknown color "${c}": use a hex color or one of ${Object.keys(table).join(', ')}`)
}

function wrap(label: string, size: number, max: number): string {
  return label.split('\n').map(par => {
    const lines: string[] = []
    let cur = ''
    for (const word of par.split(' ')) {
      const next = cur ? `${cur} ${word}` : word
      if (cur && lineWidth(next, size) > max) { lines.push(cur); cur = word } else cur = next
    }
    lines.push(cur)
    return lines.join('\n')
  }).join('\n')
}

function measure(text: string, size: number) {
  const lines = text.split('\n')
  return { w: Math.max(...lines.map(l => lineWidth(l, size)), size), h: lines.length * size * LINE_HEIGHT }
}

const element = (type: string, id: string, x: number, y: number, w: number, h: number, extra: El): El => ({
  id, type, x, y, width: w, height: h, angle: 0, strokeColor: INK, backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2,
  strokeStyle: 'solid', roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: random(), version: 1,
  versionNonce: random(), isDeleted: false, boundElements: [], updated: 1, link: null, locked: false, ...extra,
})

const textElement = (id: string, x: number, y: number, text: string, original: string, size: number, color: string, containerId: string | null): El => {
  const m = measure(text, size)
  return element('text', id, x, y, m.w, m.h, {
    strokeColor: color, fontSize: size, fontFamily: 5, text, originalText: original, textAlign: containerId ? 'center' : 'left',
    verticalAlign: containerId ? 'middle' : 'top', containerId, autoResize: true, lineHeight: LINE_HEIGHT,
  })
}

/** The point on the edge of `b` on the way from its centre to (tx, ty), a little outside. */
function edgePoint(b: Box, tx: number, ty: number): [number, number] {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2
  const dx = tx - cx, dy = ty - cy
  const len = Math.hypot(dx, dy)
  if (!len) return [cx, cy]
  const hw = b.w / 2 || 1, hh = b.h / 2 || 1
  const t = b.type === 'ellipse' ? 1 / Math.hypot(dx / hw, dy / hh)
    : b.type === 'diamond' ? 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh)
      : 1 / Math.max(Math.abs(dx) / hw, Math.abs(dy) / hh)
  const k = Math.min(t + GAP / len, 1)
  return [cx + dx * k, cy + dy * k]
}

export function shapesToScene(input: unknown): string {
  if (!Array.isArray(input) || !input.length) throw new Error('A drawing needs a "shapes" list')
  if (input.length > MAX_SHAPES) throw new Error(`A drawing can have at most ${MAX_SHAPES} shapes`)
  const shapes = input as DrawingShape[]
  const elements: El[] = []
  const byId = new Map<string, El>()
  const ids = new Set<string>()
  const idOf = (s: DrawingShape, i: number) => {
    const id = String(s?.id ?? '').trim() || `shape-${i + 1}`
    if (ids.has(id)) throw new Error(`Two shapes have the id "${id}"`)
    ids.add(id)
    return id
  }
  const num = (v: unknown, what: string): number => {
    if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 100_000) throw new Error(`${what} must be a number`)
    return v
  }
  const withIds = shapes.map((s, i) => ({ s, id: idOf(s, i) }))

  for (const { s, id } of withIds) {
    const type = String(s.type ?? '')
    if (LINES.has(type)) continue
    const label = String(s.label ?? '').trim()
    const size = Math.min(200, Math.max(8, Number(s.size) || 20))
    const x = num(s.x, `x of shape "${id}"`), y = num(s.y, `y of shape "${id}"`)
    if (type === 'text') {
      if (!label) throw new Error(`Text shape "${id}" needs a label`)
      const el = textElement(id, x, y, label, label, size, pickColor(s.color, STROKES, INK), null)
      elements.push(el); byId.set(id, el)
      continue
    }
    if (!BOXES.has(type)) throw new Error(`Unknown shape type "${type}": use rectangle, diamond, ellipse, text, arrow or line`)
    const inner = INNER[type]!
    const w = s.w === undefined ? Math.max(160, Math.min(320, measure(label, size).w / inner + 24)) : Math.max(10, num(s.w, `w of shape "${id}"`))
    const text = wrap(label, size, Math.max(size, w * inner - 16))
    const m = measure(text, size)
    const h = Math.max(s.h === undefined ? 80 : Math.max(10, num(s.h, `h of shape "${id}"`)), label ? m.h / inner + 16 : 0)
    const el = element(type, id, x, y, w, h, { backgroundColor: pickColor(s.color, FILLS, 'transparent'), roundness: type === 'ellipse' ? null : { type: type === 'rectangle' ? 3 : 2 } })
    elements.push(el); byId.set(id, el)
    if (label) {
      el.boundElements.push({ id: `${id}-label`, type: 'text' })
      elements.push(textElement(`${id}-label`, x + (w - m.w) / 2, y + (h - m.h) / 2, text, label, size, INK, id))
    }
  }

  for (const { s, id } of withIds) {
    const type = String(s.type ?? '')
    if (!LINES.has(type)) continue
    const end = (ref: unknown, name: string): El | null => {
      if (ref === undefined || ref === null || ref === '') return null
      const el = byId.get(String(ref))
      if (!el) throw new Error(`${name} of "${id}" is not the id of a shape: "${String(ref)}"`)
      return el
    }
    const from = end(s.from, 'from'), to = end(s.to, 'to')
    if (from && from === to) throw new Error(`"${id}" starts and ends at the same shape`)
    if (!(from && to) && (s.x === undefined || s.y === undefined)) throw new Error(`"${id}" needs from and to, or x, y, w and h`)
    const box = (el: El): Box => ({ type: el.type, x: el.x, y: el.y, w: el.width, h: el.height })
    const centre = (el: El): [number, number] => [el.x + el.width / 2, el.y + el.height / 2]
    // A free end is (x, y) for the start and (x + w, y + h) for the end.
    const free: [number, number] = from && to ? [0, 0] : [num(s.x, `x of "${id}"`), num(s.y, `y of "${id}"`)]
    const freeEnd: [number, number] = [free[0] + (Number(s.w) || 0), free[1] + (Number(s.h) || 0)]
    const target = to ? centre(to) : from && !to ? free : freeEnd
    const source = from ? centre(from) : free
    const a = from ? edgePoint(box(from), ...target) : source
    const b = to ? edgePoint(box(to), ...source) : target
    const dx = b[0] - a[0], dy = b[1] - a[1]
    const color = pickColor(s.color, STROKES, INK)
    const bind = (el: El | null) => (el ? { elementId: el.id, focus: 0, gap: GAP } : null)
    const line = element(type, id, a[0], a[1], Math.abs(dx), Math.abs(dy), {
      strokeColor: color, roundness: { type: 2 }, points: [[0, 0], [dx, dy]], lastCommittedPoint: null, startBinding: bind(from), endBinding: bind(to),
      startArrowhead: null, endArrowhead: type === 'arrow' ? 'arrow' : null, ...(type === 'arrow' ? { elbowed: false } : {}),
    })
    elements.push(line)
    for (const el of [from, to]) el?.boundElements.push({ id, type })
    const label = String(s.label ?? '').trim()
    if (!label) continue
    const size = Math.min(200, Math.max(8, Number(s.size) || 16))
    const m = measure(label, size)
    const mid: [number, number] = [a[0] + dx / 2 - m.w / 2, a[1] + dy / 2 - m.h / 2]
    if (type === 'arrow') line.boundElements.push({ id: `${id}-label`, type: 'text' })
    elements.push(textElement(`${id}-label`, mid[0], type === 'arrow' ? mid[1] : mid[1] - m.h, label, label, size, INK, type === 'arrow' ? id : null))
  }

  for (const { id } of withIds) if (ids.has(`${id}-label`)) throw new Error(`The id "${id}-label" is reserved for the label of "${id}"`)
  const scene = JSON.stringify({ type: 'excalidraw', version: 2, source: 'nevis', elements, appState: { viewBackgroundColor: '#ffffff' } })
  if (scene.length > MAX_SCENE_CHARS) throw new Error('The drawing is too large: use fewer shapes')
  return scene
}

/** The shapes of a scene in the format that `shapesToScene` takes; null when the text is not a scene. */
export function sceneToShapes(scene: string): DrawingShape[] | null {
  let elements: El[]
  try {
    const parsed = JSON.parse(scene)
    if (!Array.isArray(parsed?.elements)) return null
    elements = parsed.elements.filter((e: El) => e && typeof e === 'object' && !e.isDeleted)
  } catch {
    return null
  }
  const labels = new Map<string, string>()
  const ids = new Set(elements.map(e => e.id))
  for (const e of elements) if (e.type === 'text' && e.containerId && ids.has(e.containerId)) labels.set(e.containerId, String(e.originalText ?? e.text ?? ''))
  const colorName = (hex: unknown, table: Record<string, string>) => Object.keys(table).find(k => table[k] === hex) ?? (typeof hex === 'string' ? hex : undefined)
  const round = (n: unknown) => Math.round(Number(n) || 0)
  const out: DrawingShape[] = []
  for (const e of elements) {
    if (e.type === 'text' && e.containerId && ids.has(e.containerId)) continue
    const isLine = LINES.has(e.type)
    const end = isLine && Array.isArray(e.points) ? e.points[e.points.length - 1] : null
    const s: DrawingShape = { id: String(e.id ?? ''), type: String(e.type ?? ''), x: round(e.x), y: round(e.y), w: round(end ? end[0] : e.width), h: round(end ? end[1] : e.height) }
    const label = e.type === 'text' ? String(e.originalText ?? e.text ?? '') : labels.get(e.id)
    if (label) s.label = label
    if (e.type === 'text' && e.fontSize) s.size = round(e.fontSize)
    if (BOXES.has(e.type)) { if (e.backgroundColor && e.backgroundColor !== 'transparent') s.color = colorName(e.backgroundColor, FILLS) }
    else if (e.strokeColor && e.strokeColor !== INK) s.color = colorName(e.strokeColor, STROKES)
    if (e.startBinding?.elementId) s.from = String(e.startBinding.elementId)
    if (e.endBinding?.elementId) s.to = String(e.endBinding.elementId)
    out.push(s)
  }
  return out
}

/** One line about a drawing, for markdown. */
export function describeDrawing(scene: string, inAttachment: boolean): { title: string; labels: string[] } {
  if (inAttachment) return { title: 'Drawing (attachment)', labels: [] }
  if (!scene) return { title: 'Drawing: empty', labels: [] }
  const shapes = sceneToShapes(scene)
  if (!shapes) return { title: 'Drawing (cannot be read)', labels: [] }
  const labels = shapes.map(s => (s.label ?? '').replace(/[\[\]()"\s]+/g, ' ').trim()).filter(Boolean)
  const shown = labels.slice(0, 10).map(l => `"${l}"`).join(', ') + (labels.length > 10 ? ', …' : '')
  return { title: `Drawing: ${shapes.length} ${shapes.length === 1 ? 'shape' : 'shapes'}${shown ? ` — ${shown}` : ''}`, labels }
}
