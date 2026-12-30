import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type TouchEvent } from 'react'
import { normalizeFa } from '@nevis/editor'
import { locale, t } from '../../i18n'
import { commandMatches } from '../../shortcutCommands'
import type { Page } from '../model'
import {
  MAX_ALL,
  MAX_Z,
  MIN_Z,
  baseRadius,
  clampGraph,
  paintGraphScene,
  radiusScale,
  resolveGraphColors,
  type GraphNode as N,
  type GraphPaintInput,
  type GraphScene as Scene,
  type GraphViewState as View,
} from './graphCanvas'
import { layoutAsync } from './graphLayout'

const NO_NODES: N[] = []
const NO_SET = new Set<number>()

export type { N as GraphNode }

export interface GraphEngineOptions {
  currentId?: string
  pages: Page[]
  edges: [string, string][]
  relationPages: Page[]
  relationEdges: [string, string][]
  onClose: () => void
  onNodeContextMenu?: (id: string, event: MouseEvent) => void
  onCanvasContextMenu?: (event: MouseEvent) => void
}

/**
 * Shared canvas rendering, layout worker, pan/zoom/pinch, hit-testing, and node selection engine
 * for both Browser Web and Installed PWA graph screens.
 * Owns zero presentation panels or runtime-specific controls.
 */
export function useGraphEngine({
  currentId,
  pages,
  edges,
  relationPages,
  relationEdges,
  onClose,
  onNodeContextMenu,
  onCanvasContextMenu,
}: GraphEngineOptions) {
  const [showRelations, setShowRelations] = useState(false)
  const allPages = useMemo(() => (showRelations ? [...pages, ...relationPages] : pages), [pages, relationPages, showRelations])
  const allEdges = useMemo(() => (showRelations ? [...edges, ...relationEdges] : edges), [edges, relationEdges, showRelations])
  const pageById = useMemo(() => new Map(allPages.map(p => [p.id, p])), [allPages])
  const g = useMemo(() => {
    const ok = allEdges.filter(([a, b]) => pageById.has(a) && pageById.has(b))
    const ids = new Set(ok.flat())
    return { nodes: allPages.filter(p => ids.has(p.id)), edges: ok }
  }, [allPages, allEdges, pageById])

  const [scope, setScope] = useState<'local' | 'all'>(currentId && g.edges.some(([a, b]) => a === currentId || b === currentId) ? 'local' : 'all')
  const [root, setRoot] = useState<string | null>(currentId ?? null)
  const [depth, setDepth] = useState<1 | 2 | 3>(2)
  const [tag, setTag] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [pct, setPct] = useState(100)
  const [scene, setScene] = useState<Scene | null>(null)

  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const view = useRef<View>({ x: 0, y: 0, k: 1 })
  const base = useRef(1)
  const size = useRef({ w: 1, h: 1 })
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const pinch = useRef<{ dist: number } | null>(null)
  const moved = useRef(false)
  const target = useRef<View>({ x: 0, y: 0, k: 1 })
  const glideFrame = useRef(0)
  const touchedAt = useRef(0)
  const settle = useRef(0)
  const hoverRef = useRef<{ idx: number; near: Set<number> } | null>(null)

  const keys = useRef<{ fit: () => void; zoom: (f: number) => void }>({ fit: () => {}, zoom: () => {} })
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (commandMatches(e, 'Close graph')) {
        e.preventDefault()
        return sel ? setSel(null) : onClose()
      }
      const el = e.target as HTMLElement
      if (el instanceof HTMLElement && (el.isContentEditable || el.matches('input, textarea, select'))) return
      if (commandMatches(e, 'Fit graph')) { e.preventDefault(); keys.current.fit() }
      else if (commandMatches(e, 'Zoom graph in')) { e.preventDefault(); keys.current.zoom(1.3) }
      else if (commandMatches(e, 'Zoom graph out')) { e.preventDefault(); keys.current.zoom(1 / 1.3) }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose, sel])

  const picked = useMemo(() => {
    const deg = new Map<string, number>()
    const adj = new Map<string, Set<string>>()
    for (const [a, b] of g.edges) {
      deg.set(a, (deg.get(a) ?? 0) + 1)
      deg.set(b, (deg.get(b) ?? 0) + 1)
      ;(adj.get(a) ?? adj.set(a, new Set()).get(a)!).add(b)
      ;(adj.get(b) ?? adj.set(b, new Set()).get(b)!).add(a)
    }
    let keep: Set<string>
    const from = root ?? currentId
    if (scope === 'local' && from) {
      keep = new Set([from])
      let frontier = [from]
      for (let hop = 0; hop < depth; hop++) {
        const next: string[] = []
        for (const id of frontier) for (const n of adj.get(id) ?? []) if (!keep.has(n)) { keep.add(n); next.push(n) }
        frontier = next
      }
    } else {
      const linked = g.nodes.filter(p => deg.has(p.id)).sort((a, b) => deg.get(b.id)! - deg.get(a.id)!)
      keep = new Set(linked.slice(0, MAX_ALL).map(p => p.id))
    }
    return {
      pages: g.nodes.filter(p => keep.has(p.id)),
      edges: g.edges.filter(([a, b]) => keep.has(a) && keep.has(b)),
      deg,
      unlinked: g.nodes.length - deg.size,
    }
  }, [g, scope, currentId, root, depth])

  useEffect(() => {
    let live = true
    setScene(null)
    hoverRef.current = null
    const { edges: pickedEdges, deg } = picked
    const sortedPages = [...picked.pages].sort((a, b) => (a.id < b.id ? -1 : 1))
    const byId = new Map(sortedPages.map((p, i) => [p.id, i]))
    const idx = pickedEdges.map(([a, b]) => [byId.get(a)!, byId.get(b)!] as const).sort((p, q) => p[0] - q[0] || p[1] - q[1])
    const pairs = new Int32Array(idx.length * 2)
    idx.forEach(([a, b], i) => { pairs[i * 2] = a; pairs[i * 2 + 1] = b })
    void layoutAsync(sortedPages.length, pairs).then(l => {
      if (!live) return
      const nodes = sortedPages.map((p, i): N => ({ id: p.id, title: p.title || t('Untitled'), x: l.xy[i * 2]!, y: l.xy[i * 2 + 1]!, deg: deg.get(p.id) ?? 0 }))
      const off = new Int32Array(sortedPages.length + 1)
      for (let e = 0; e < pairs.length; e++) off[pairs[e]! + 1]!++
      for (let i = 0; i < sortedPages.length; i++) off[i + 1]! += off[i]!
      const at = off.slice(0, sortedPages.length)
      const nb = new Int32Array(pairs.length)
      for (let e = 0; e < pairs.length; e += 2) {
        nb[at[pairs[e]!]!++] = pairs[e + 1]!
        nb[at[pairs[e + 1]!]!++] = pairs[e]!
      }
      setScene({ nodes, edges: pairs, byId, w: l.w, h: l.h, gap: Math.sqrt((l.w * l.h) / Math.max(sortedPages.length, 1)) * 0.9, adj: { off, nb } })
    })
    return () => { live = false }
  }, [picked])

  const nodes = scene?.nodes ?? NO_NODES
  const q = normalizeFa(query.trim())
  const tagged = useMemo(
    () => (tag ? new Set(nodes.flatMap((n, i) => ((pageById.get(n.id)?.tags ?? []).some(x => normalizeFa(x) === normalizeFa(tag)) ? [i] : []))) : null),
    [nodes, tag, pageById],
  )
  const matches = useMemo(
    () => new Set(q || tagged ? nodes.flatMap((n, i) => ((!q || normalizeFa(n.title).includes(q)) && (!tagged || tagged.has(i)) ? [i] : [])) : []),
    [nodes, q, tagged],
  )
  const filtering = q || (tag ? '#' + tag : '')
  const focusIdx = hover != null || sel != null ? (scene?.byId.get((hover ?? sel)!) ?? -1) : -1
  const near = useMemo(() => {
    const s = new Set<number>()
    if (!scene || focusIdx < 0) return s
    for (let k = scene.adj.off[focusIdx]!; k < scene.adj.off[focusIdx + 1]!; k++) s.add(scene.adj.nb[k]!)
    return s
  }, [scene, focusIdx])
  const tags = useMemo(() => {
    const count = new Map<string, number>()
    for (const n of nodes) for (const x of pageById.get(n.id)?.tags ?? []) count.set(x, (count.get(x) ?? 0) + 1)
    return [...count].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([x]) => x)
  }, [nodes, pageById])
  const top = useMemo(() => [...nodes].sort((a, b) => b.deg - a.deg).slice(0, 8), [nodes])
  const topIdx = useMemo(() => new Set(top.slice(0, 5).map(n => scene?.byId.get(n.id) ?? -1)), [top, scene])
  const curIdx = currentId && scene ? (scene.byId.get(currentId) ?? -1) : -1
  const hovered = focusIdx >= 0 ? nodes[focusIdx] : undefined
  const selIdx = sel != null ? (scene?.byId.get(sel) ?? -1) : -1
  const selNode = selIdx >= 0 ? nodes[selIdx] : undefined
  const selPage = selNode ? pageById.get(selNode.id) : undefined

  const conn = useMemo(() => {
    const to: N[] = []
    const from: N[] = []
    if (!scene || selIdx < 0) return { to, from }
    const e = scene.edges
    for (let i = 0; i < e.length; i += 2) {
      if (e[i] === selIdx && e[i + 1] !== selIdx) to.push(scene.nodes[e[i + 1]!]!)
      else if (e[i + 1] === selIdx) from.push(scene.nodes[e[i]!]!)
    }
    const byTitle = (a: N, b: N) => a.title.localeCompare(b.title)
    return { to: to.sort(byTitle), from: from.sort(byTitle) }
  }, [scene, selIdx])

  const paintInput = useRef({ scene, focusIdx, near, matches, topIdx, curIdx, q: filtering })
  paintInput.current = { scene, focusIdx, near, matches, topIdx, curIdx, q: filtering }

  const layer = useRef<{ cv: HTMLCanvasElement; key: string; scene: Scene; lv: View; mx: number; my: number; dpr: number } | null>(null)

  const drawScene = useCallback((ctx: CanvasRenderingContext2D, input: GraphPaintInput, moving: boolean, overlay: boolean, frame?: { v: View; W: number; H: number }) => {
    const cv = canvas.current
    if (!cv?.parentElement) return
    paintGraphScene(
      ctx,
      cv.parentElement,
      input,
      moving,
      overlay,
      frame?.v ?? view.current,
      base.current,
      frame?.W ?? size.current.w,
      frame?.H ?? size.current.h,
    )
  }, [])

  const draw = useCallback(() => {
    const cv = canvas.current
    const out = cv?.getContext('2d')
    const baseInput = paintInput.current
    const h = hoverRef.current
    const input = h && h.idx >= 0 ? { ...baseInput, focusIdx: h.idx, near: h.near } : baseInput
    const s = input.scene
    if (!cv || !out || !s) return
    const dpr = window.devicePixelRatio || 1
    const { w: W, h: H } = size.current
    const moving = performance.now() - touchedAt.current < 160
    const have = layer.current
    if (input.q) return drawScene(out, input, moving, false)
    if (moving) {
      if (have && have.scene === s && have.dpr === dpr) {
        const v = view.current
        const scale = v.k / have.lv.k
        out.setTransform(1, 0, 0, 1, 0, 0)
        out.clearRect(0, 0, cv.width, cv.height)
        out.imageSmoothingQuality = 'low'
        out.drawImage(have.cv, (v.x + (-have.mx - have.lv.x) * scale) * dpr, (v.y + (-have.my - have.lv.y) * scale) * dpr, have.cv.width * scale, have.cv.height * scale)
        return
      }
      return drawScene(out, input, true, false)
    }
    const pal = resolveGraphColors(cv.parentElement!)
    const v = view.current
    const key = `${cv.width}x${cv.height}|${v.x},${v.y},${v.k}|${input.curIdx}|${pal.key}`
    if (!have || have.key !== key || have.scene !== s) {
      const mx = Math.round(W * 0.5)
      const my = Math.round(H * 0.5)
      const lc = have?.cv ?? document.createElement('canvas')
      lc.width = Math.round((W + 2 * mx) * dpr)
      lc.height = Math.round((H + 2 * my) * dpr)
      const frame = { v: { x: v.x + mx, y: v.y + my, k: v.k }, W: W + 2 * mx, H: H + 2 * my }
      drawScene(lc.getContext('2d')!, { ...input, focusIdx: -1, near: NO_SET, matches: NO_SET, q: '' }, false, false, frame)
      layer.current = { cv: lc, key, scene: s, lv: { ...v }, mx, my, dpr }
    }
    const L = layer.current!
    out.setTransform(1, 0, 0, 1, 0, 0)
    out.clearRect(0, 0, cv.width, cv.height)
    out.drawImage(L.cv, -L.mx * dpr, -L.my * dpr)
    if (input.focusIdx < 0) return
    out.globalCompositeOperation = 'destination-out'
    out.fillStyle = 'rgba(0,0,0,0.8)'
    out.fillRect(0, 0, cv.width, cv.height)
    out.globalCompositeOperation = 'source-over'
    drawScene(out, input, false, true)
  }, [drawScene])

  const paint = useCallback(() => {
    try {
      draw()
    } catch (e) {
      console.error('graph view: could not draw the map', e)
    }
  }, [draw])

  const frame = useRef(0)
  const redraw = useCallback(() => {
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      paint()
    })
  }, [paint])

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current)
      cancelAnimationFrame(glideFrame.current)
      window.clearTimeout(settle.current)
      frame.current = 0
      glideFrame.current = 0
    },
    [],
  )

  const pctAt = useRef(0)
  const syncPct = useCallback((force?: boolean) => {
    const now = performance.now()
    if (!force && now - pctAt.current < 100) return
    pctAt.current = now
    setPct(Math.round((view.current.k / base.current) * 100))
  }, [])

  const touch = useCallback(() => {
    touchedAt.current = performance.now()
    window.clearTimeout(settle.current)
    settle.current = window.setTimeout(() => {
      syncPct(true)
      redraw()
    }, 180)
  }, [redraw, syncPct])

  const glide = useCallback(
    function run() {
      glideFrame.current = 0
      const v = view.current
      const tgt = target.current
      const f = 0.3
      const ratio = tgt.k / v.k
      const k = Math.abs(ratio - 1) < 0.002 ? tgt.k : v.k * Math.pow(ratio, f)
      const x = Math.abs(tgt.x - v.x) < 0.3 ? tgt.x : v.x + (tgt.x - v.x) * f
      const y = Math.abs(tgt.y - v.y) < 0.3 ? tgt.y : v.y + (tgt.y - v.y) * f
      view.current = { k, x, y }
      syncPct()
      touch()
      paint()
      if (k !== tgt.k || x !== tgt.x || y !== tgt.y) glideFrame.current = requestAnimationFrame(run)
    },
    [paint, syncPct, touch],
  )

  const moveTo = useCallback(
    (next: View) => {
      target.current = next
      moved.current = true
      if (!glideFrame.current) glideFrame.current = requestAnimationFrame(glide)
    },
    [glide],
  )

  const fit = useCallback(
    (smooth?: boolean) => {
      const s = paintInput.current.scene
      const el = stage.current
      if (el && el.clientWidth > 1 && el.clientHeight > 1) size.current = { w: el.clientWidth, h: el.clientHeight }
      const { w, h } = size.current
      if (!s || !s.nodes.length) return
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
      for (const n of s.nodes) {
        x0 = Math.min(x0, n.x)
        y0 = Math.min(y0, n.y)
        x1 = Math.max(x1, n.x)
        y1 = Math.max(y1, n.y)
      }
      const pad = 70
      const k = Math.max(Math.min((w - pad * 2) / Math.max(x1 - x0, 1), (h - pad * 2) / Math.max(y1 - y0, 1), 3), 0.001)
      base.current = k
      const next = { k, x: w / 2 - ((x0 + x1) / 2) * k, y: h / 2 - ((y0 + y1) / 2) * k }
      if (smooth) {
        moveTo(next)
        moved.current = false
        return
      }
      moved.current = false
      cancelAnimationFrame(glideFrame.current)
      glideFrame.current = 0
      view.current = next
      target.current = next
      syncPct(true)
      redraw()
    },
    [redraw, syncPct, moveTo],
  )

  useEffect(() => {
    const el = stage.current
    const cv = canvas.current
    if (!el || !cv) return
    const resize = () => {
      const dpr = window.devicePixelRatio || 1
      const w = el.clientWidth
      const h = el.clientHeight
      const changed = size.current.w !== w || size.current.h !== h
      size.current = { w, h }
      cv.width = Math.round(w * dpr)
      cv.height = Math.round(h * dpr)
      cv.style.width = w + 'px'
      cv.style.height = h + 'px'
      if (changed && !moved.current && w > 1 && h > 1) fit()
      else redraw()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    return () => ro.disconnect()
  }, [redraw, scene, fit])

  useEffect(() => {
    const mo = new MutationObserver(redraw)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] })
    return () => mo.disconnect()
  }, [redraw])

  useEffect(fit, [scene, fit])
  useEffect(redraw, [redraw, scene, focusIdx, near, matches, curIdx, filtering])

  const zoomAt = useCallback(
    (factor: number, cx = size.current.w / 2, cy = size.current.h / 2) => {
      const tgt = target.current
      const k = clampGraph(tgt.k * factor, base.current * MIN_Z, base.current * MAX_Z)
      const r = k / tgt.k
      moveTo({ k, x: cx - (cx - tgt.x) * r, y: cy - (cy - tgt.y) * r })
    },
    [moveTo],
  )
  keys.current = { fit: () => fit(true), zoom: f => zoomAt(f) }

  const goTo = (id: string) => {
    setSel(id)
    const i = scene?.byId.get(id) ?? -1
    if (i < 0 || !scene) return
    const n = scene.nodes[i]
    if (!n) return
    const k = Math.max(target.current.k, base.current * 1.8)
    moveTo({ k, x: size.current.w / 2 - n.x * k, y: size.current.h / 2 - n.y * k })
    moved.current = true
  }

  const exploreFrom = (id: string) => {
    setRoot(id)
    setScope('local')
    setSel(id)
  }

  useEffect(() => {
    const cv = canvas.current
    if (!cv) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = cv.getBoundingClientRect()
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY
      zoomAt(clampGraph(Math.exp(-dy * 0.0018), 0.7, 1.4), e.clientX - r.left, e.clientY - r.top)
    }
    cv.addEventListener('wheel', wheel, { passive: false })
    return () => cv.removeEventListener('wheel', wheel)
  }, [zoomAt, scene])

  const nodeAt = (mx: number, my: number): number => {
    const s = paintInput.current.scene
    if (!s) return -1
    const v = view.current
    const grow = radiusScale(s, v.k)
    let best = -1
    let bestD = Infinity
    for (let i = 0; i < s.nodes.length; i++) {
      const n = s.nodes[i]!
      const d = Math.hypot(v.x + n.x * v.k - mx, v.y + n.y * v.k - my)
      if (d <= baseRadius(n.deg) * grow + 4 && d < bestD) { best = i; bestD = d }
    }
    return best
  }

  const rootPage = (root ?? currentId) ? pageById.get((root ?? currentId)!) : undefined
  const found = q ? [...matches].slice(0, 6).map(i => nodes[i]).filter((n): n is N => n !== undefined) : []
  const num = (n: number) => n.toLocaleString(locale())

  const canvasHandlers = {
    onTouchStart: (e: TouchEvent<HTMLCanvasElement>) => {
      if (e.touches.length === 2) {
        drag.current = null
        const [a, b] = [e.touches[0]!, e.touches[1]!]
        pinch.current = { dist: Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY) }
      }
    },
    onTouchMove: (e: TouchEvent<HTMLCanvasElement>) => {
      if (e.touches.length === 2 && pinch.current) {
        const [a, b] = [e.touches[0]!, e.touches[1]!]
        const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)
        if (pinch.current.dist > 10 && dist > 10) {
          const rect = e.currentTarget.getBoundingClientRect()
          zoomAt(dist / pinch.current.dist, (a.clientX + b.clientX) / 2 - rect.left, (a.clientY + b.clientY) / 2 - rect.top)
        }
        pinch.current = { dist }
      }
    },
    onTouchEnd: () => { pinch.current = null },
    onContextMenu: (e: MouseEvent<HTMLCanvasElement>) => {
      const node = scene?.nodes[nodeAt(e.nativeEvent.offsetX, e.nativeEvent.offsetY)]
      if (node) { onNodeContextMenu?.(node.id, e); return }
      onCanvasContextMenu?.(e)
    },
    onPointerDown: (e: PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0) return
      try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* synthetic events */ }
      drag.current = { x: e.clientX, y: e.clientY, moved: false }
    },
    onPointerMove: (e: PointerEvent<HTMLCanvasElement>) => {
      const d = drag.current
      if (!d) {
        const i = nodeAt(e.nativeEvent.offsetX, e.nativeEvent.offsetY)
        if (hoverRef.current ? hoverRef.current.idx === i : i < 0 && !hover) return
        const nearSet = new Set<number>()
        if (i >= 0 && scene) for (let k = scene.adj.off[i]!; k < scene.adj.off[i + 1]!; k++) nearSet.add(scene.adj.nb[k]!)
        hoverRef.current = { idx: i, near: nearSet }
        redraw()
        setHover(i >= 0 ? scene!.nodes[i]!.id : null)
        return
      }
      const dx = e.clientX - d.x
      const dy = e.clientY - d.y
      if (!d.moved && Math.hypot(dx, dy) < 4) return
      d.moved = true
      drag.current = { x: e.clientX, y: e.clientY, moved: true }
      view.current = { ...view.current, x: view.current.x + dx, y: view.current.y + dy }
      target.current = view.current
      moved.current = true
      touch()
      redraw()
    },
    onPointerUp: (e: PointerEvent<HTMLCanvasElement>) => {
      const d = drag.current
      drag.current = null
      if (d && !d.moved) {
        const i = nodeAt(e.nativeEvent.offsetX, e.nativeEvent.offsetY)
        setSel(i >= 0 ? scene!.nodes[i]!.id : null)
      }
    },
    onPointerLeave: () => {
      drag.current = null
      hoverRef.current = { idx: -1, near: NO_SET }
      redraw()
      setHover(null)
    },
    onDoubleClick: () => fit(true),
  }

  return {
    stage,
    canvas,
    scene,
    picked,
    pageById,
    scope,
    setScope,
    root,
    rootPage,
    depth,
    setDepth,
    tag,
    setTag,
    tags,
    hover,
    setHover,
    hoverRef,
    hovered,
    sel,
    setSel,
    selNode,
    selPage,
    query,
    setQuery,
    q,
    matches,
    found,
    pct,
    top,
    conn,
    showRelations,
    setShowRelations,
    fit,
    zoomAt,
    goTo,
    exploreFrom,
    num,
    dragging: !!drag.current?.moved,
    canvasHandlers,
  }
}
