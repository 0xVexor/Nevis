export const MAX_ALL = 3000
export const LABEL_ZOOM = 1.25
export const MAX_LABELS = 250
export const MIN_Z = 0.35
export const MAX_Z = 12

export interface GraphNode {
  id: string
  title: string
  x: number
  y: number
  deg: number
}

export interface GraphScene {
  nodes: GraphNode[]
  edges: Int32Array
  byId: Map<string, number>
  w: number
  h: number
  gap: number
  adj: { off: Int32Array; nb: Int32Array }
}

export interface GraphViewState {
  x: number
  y: number
  k: number
}

export interface GraphPaintInput {
  scene: GraphScene | null
  focusIdx: number
  near: Set<number>
  matches: Set<number>
  topIdx: Set<number>
  curIdx: number
  q: string
}

const LINE_BUDGET = 1_500_000
let quiet = new Float32Array(0)
const VARS = ['--ds-accent', '--ds-line-strong', '--ds-text', '--ds-text-2', '--ds-text-3', '--ds-bg'] as const
let palette: { key: string; c: Record<(typeof VARS)[number], string>; font: string } | null = null

export function resolveGraphColors(host: HTMLElement) {
  const root = document.documentElement
  const key = `${root.dataset.theme ?? ''}|${root.style.cssText}|${matchMedia('(prefers-color-scheme: dark)').matches}`
  if (palette?.key === key) return palette
  const probe = document.createElement('i')
  host.append(probe)
  const c = {} as Record<(typeof VARS)[number], string>
  for (const v of VARS) {
    probe.style.color = `var(${v})`
    c[v] = getComputedStyle(probe).color
  }
  probe.remove()
  palette = { key, c, font: getComputedStyle(host).fontFamily }
  return palette
}

const LABEL_BASE = 17
const sprites = new Map<string, { cv: HTMLCanvasElement; w: number; h: number }>()
let measure: CanvasRenderingContext2D | null = null

function labelSprite(label: string, bold: boolean, text: string, halo: string, font: string, dpr: number) {
  const key = `${bold ? 1 : 0}|${dpr}|${text}|${halo}|${font}|${label}`
  const hit = sprites.get(key)
  if (hit) return hit
  const css = `${bold ? 600 : 500} 12px ${font}`
  measure ??= document.createElement('canvas').getContext('2d')!
  measure.font = css
  const w = Math.ceil(measure.measureText(label).width) + 10
  const h = 24
  const cv = document.createElement('canvas')
  cv.width = Math.ceil(w * dpr)
  cv.height = Math.ceil(h * dpr)
  const c = cv.getContext('2d')!
  c.scale(dpr, dpr)
  c.font = css
  c.textAlign = 'center'
  c.lineJoin = 'round'
  c.lineWidth = 4
  c.strokeStyle = halo
  c.strokeText(label, w / 2, LABEL_BASE)
  c.fillStyle = text
  c.fillText(label, w / 2, LABEL_BASE)
  const sp = { cv, w, h }
  sprites.set(key, sp)
  if (sprites.size > 800) sprites.delete(sprites.keys().next().value!)
  return sp
}

export const clampGraph = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const baseRadius = (deg: number) => 3.5 + Math.sqrt(Math.min(deg, 40)) * 1.6
export const radiusScale = (s: GraphScene, k: number) => clampGraph((s.gap * k) / 26, 0.3, 1.25)

export function paintGraphScene(
  ctx: CanvasRenderingContext2D,
  host: HTMLElement,
  input: GraphPaintInput,
  moving: boolean,
  overlay: boolean,
  v: GraphViewState,
  baseK: number,
  W: number,
  H: number,
) {
  const { scene, focusIdx, near, matches, topIdx, curIdx, q } = input
  if (!scene) return
  const dpr = window.devicePixelRatio || 1
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  if (!overlay) ctx.clearRect(0, 0, W, H)
  const pal = resolveGraphColors(host)
  const accent = pal.c['--ds-accent']
  const line = pal.c['--ds-line-strong']
  const text = pal.c['--ds-text']
  const ink = pal.c['--ds-text-2']
  const quietInk = pal.c['--ds-text-3']
  const halo = pal.c['--ds-bg']
  const z = v.k / baseK
  const grow = radiusScale(scene, v.k)
  const { nodes, edges } = scene
  const sx = (n: GraphNode) => v.x + n.x * v.k
  const sy = (n: GraphNode) => v.y + n.y * v.k
  const inView = (x: number, y: number, pad = 40) => x > -pad && y > -pad && x < W + pad && y < H + pad
  const dimming = focusIdx >= 0 || !!q
  const lit = (i: number) => (focusIdx >= 0 ? i === focusIdx || near.has(i) : !q || matches.has(i))

  const straight = edges.length / 2 > 2500
  const seg = [0, 0, 0, 0]
  const clip = (ax: number, ay: number, bx: number, by: number) => {
    const pad = 20
    const dx = bx - ax,
      dy = by - ay
    let t0 = 0,
      t1 = 1
    const P = [-dx, dx, -dy, dy]
    const Q = [ax + pad, W + pad - ax, ay + pad, H + pad - ay]
    for (let i = 0; i < 4; i++) {
      const p = P[i]!
      const qVal = Q[i]!
      if (p === 0) {
        if (qVal < 0) return false
      } else {
        const r = qVal / p
        if (p < 0) {
          if (r > t1) return false
          if (r > t0) t0 = r
        } else {
          if (r < t0) return false
          if (r < t1) t1 = r
        }
      }
    }
    seg[0] = ax + t0 * dx
    seg[1] = ay + t0 * dy
    seg[2] = ax + t1 * dx
    seg[3] = ay + t1 * dy
    return true
  }
  const link = (ax: number, ay: number, bx: number, by: number, curved: boolean) => {
    if (inView(ax, ay, 20) && inView(bx, by, 20)) {
      ctx.moveTo(ax, ay)
      if (curved) ctx.quadraticCurveTo((ax + bx) / 2 - (by - ay) * 0.12, (ay + by) / 2 + (bx - ax) * 0.12, bx, by)
      else ctx.lineTo(bx, by)
    } else if (clip(ax, ay, bx, by)) {
      ctx.moveTo(seg[0]!, seg[1]!)
      ctx.lineTo(seg[2]!, seg[3]!)
    }
  }

  const hot: number[] = []
  const need = (edges.length / 2) * 5
  if (quiet.length < need) quiet = new Float32Array(need)
  let nq = 0
  let drawn = 0
  for (let e = 0; e < edges.length; e += 2) {
    const ei = edges[e]!
    const ej = edges[e + 1]!
    const a = nodes[ei]!
    const b = nodes[ej]!
    const ax = sx(a),
      ay = sy(a),
      bx = sx(b),
      by = sy(b)
    const on = focusIdx >= 0 ? ei === focusIdx || ej === focusIdx : q ? matches.has(ei) || matches.has(ej) : false
    if (overlay && !on) continue
    if (on) {
      hot.push(e)
      continue
    }
    const o = nq * 5
    if (inView(ax, ay, 20) && inView(bx, by, 20)) {
      quiet[o] = ax
      quiet[o + 1] = ay
      quiet[o + 2] = bx
      quiet[o + 3] = by
      quiet[o + 4] = 1
    } else if (clip(ax, ay, bx, by)) {
      quiet[o] = seg[0]!
      quiet[o + 1] = seg[1]!
      quiet[o + 2] = seg[2]!
      quiet[o + 3] = seg[3]!
      quiet[o + 4] = 0
    } else continue
    drawn += Math.abs(quiet[o + 2]! - quiet[o]!) + Math.abs(quiet[o + 3]! - quiet[o + 1]!)
    nq++
  }

  const stride = drawn > LINE_BUDGET ? Math.ceil(drawn / LINE_BUDGET) : 1
  ctx.beginPath()
  for (let i = 0; i < nq; i += stride) {
    const o = i * 5
    ctx.moveTo(quiet[o]!, quiet[o + 1]!)
    ctx.lineTo(quiet[o + 2]!, quiet[o + 3]!)
  }
  ctx.strokeStyle = line
  ctx.lineWidth = straight ? 0.8 : 1
  ctx.lineCap = 'butt'
  ctx.globalAlpha = dimming ? 0.12 : 0.9
  ctx.stroke()
  if (hot.length) {
    ctx.beginPath()
    for (const e of hot) {
      const a = nodes[edges[e]!]!
      const b = nodes[edges[e + 1]!]!
      link(sx(a), sy(a), sx(b), sy(b), false)
    }
    ctx.strokeStyle = accent
    ctx.lineWidth = 1.5
    ctx.globalAlpha = 1
    ctx.stroke()
    if (focusIdx >= 0) {
      ctx.beginPath()
      for (const e of hot) {
        const a = nodes[edges[e]!]!
        const b = nodes[edges[e + 1]!]!
        const ax = sx(a),
          ay = sy(a),
          bx = sx(b),
          by = sy(b)
        const len = Math.hypot(bx - ax, by - ay)
        if (len < 24 || !inView(bx, by)) continue
        const ux = (bx - ax) / len,
          uy = (by - ay) / len
        const tip = baseRadius(b.deg) * grow + 3
        const px = bx - ux * tip,
          py = by - uy * tip
        ctx.moveTo(px, py)
        ctx.lineTo(px - ux * 7 - uy * 3.5, py - uy * 7 + ux * 3.5)
        ctx.lineTo(px - ux * 7 + uy * 3.5, py - uy * 7 - ux * 3.5)
        ctx.closePath()
      }
      ctx.fillStyle = accent
      ctx.fill()
    }
  }

  const labels: number[] = []
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!
    const x = sx(n),
      y = sy(n)
    if (!inView(x, y)) continue
    if (overlay && i !== focusIdx && !near.has(i)) continue
    const cur = i === curIdx
    const focus = i === focusIdx
    const r = baseRadius(n.deg) * grow
    const bright = lit(i)
    ctx.globalAlpha = dimming && !bright ? 0.18 : 1
    ctx.beginPath()
    ctx.arc(x, y, r + 2, 0, 6.2832)
    ctx.fillStyle = halo
    ctx.fill()
    ctx.beginPath()
    ctx.arc(x, y, r, 0, 6.2832)
    ctx.fillStyle = cur || focus || (matches.has(i) && dimming) ? accent : near.has(i) ? text : topIdx.has(i) ? ink : quietInk
    ctx.fill()
    if ((focus || cur) && !moving) {
      ctx.beginPath()
      ctx.arc(x, y, r + 5, 0, 6.2832)
      ctx.strokeStyle = accent
      ctx.lineWidth = 1.5
      ctx.stroke()
    }
    if (cur || matches.has(i) || i === focusIdx || near.has(i) || topIdx.has(i)) labels.push(i)
    else if (z >= LABEL_ZOOM && !moving && labels.length < MAX_LABELS) labels.push(i)
  }

  for (const i of labels) {
    const n = nodes[i]!
    const bold = i === curIdx || i === focusIdx
    ctx.globalAlpha = dimming && !lit(i) ? 0.18 : 1
    const label = n.title.length > 28 ? n.title.slice(0, 27) + '…' : n.title
    const sp = labelSprite(label, bold, bold || topIdx.has(i) || near.has(i) ? text : ink, halo, pal.font, dpr)
    ctx.drawImage(sp.cv, sx(n) - sp.w / 2, sy(n) + baseRadius(n.deg) * grow + 17 - LABEL_BASE, sp.w, sp.h)
  }
  ctx.globalAlpha = 1
}
