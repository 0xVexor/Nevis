import { useEffect, useRef, useState, type RefObject } from 'react'

const MODAL_OPEN_SELECTOR =
  '.ios-sheet-backdrop, .mobile-sheet-backdrop, .mobile-block-menu, .slash-menu--sheet, .palette-overlay, .ds-modal-layer, .lightbox, .drawing-modal, [role="dialog"]'

const IGNORE_SWIPE_TARGET_SELECTOR =
  'input, textarea, select, [data-swiping], [data-cover-repositioning], .ios-tk-chips, .ios-files-crumbs, .ios-set-swatches, .ios-fc-tags, .tableWrapper, pre, .mermaid-view'

const EDGE_ZONE_PX = 40
const COMMIT_RATIO = 0.26
const COMMIT_FLICK_MIN_PX = 34
const COMMIT_FLICK_VX = 380

function canScrollHorizontallyInDirection(target: Element | null, container: Element, swipeDir: 1 | -1): boolean {
  for (let el: Element | null = target; el && el !== container; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth + 2) continue
    const ov = getComputedStyle(el).overflowX
    if (ov !== 'auto' && ov !== 'scroll') continue
    // Swiping right (swipeDir === 1) scrolls content toward scrollLeft === 0;
    // swiping left (swipeDir === -1) scrolls content toward maxScroll.
    if (swipeDir === 1 && el.scrollLeft > 2) return true
    if (swipeDir === -1 && el.scrollLeft < el.scrollWidth - el.clientWidth - 2) return true
  }
  return false
}

function hasActiveTextSelection(): boolean {
  const sel = window.getSelection()
  return Boolean(sel && !sel.isCollapsed && sel.toString().length > 0)
}

function prefersReducedMotion(): boolean {
  return document.documentElement.dataset.motion === 'reduce'
    || Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

export interface EdgeSwipeBackState {
  dragX: number
  dragging: boolean
  fraction: number
  reducedMotion: boolean
}

/**
 * Direction-aware leading-edge swipe-back gesture for PWA pages and sub-screens.
 *
 * - LTR: starts from left edge (x <= 40), swiping right.
 * - RTL: starts from right edge (x >= innerWidth - 40), swiping left.
 * - Cancels cleanly on touchcancel, multi-touch, vertical scroll, open modals,
 *   horizontal scroll regions, active text selection, or route change.
 * - Fires `onBack` at most once per completed gesture and skips if native hashchange already occurred.
 */
export function useEdgeSwipeBack(
  containerRef: RefObject<HTMLElement | null>,
  options: {
    enabled: boolean
    resetKey: string
    editing?: boolean
    onBack: () => void
  },
): EdgeSwipeBackState {
  const { enabled, resetKey, editing = false, onBack } = options
  const [dragX, setDragX] = useState(0)
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef(0)
  const onBackRef = useRef(onBack)
  onBackRef.current = onBack
  const editingRef = useRef(editing)
  editingRef.current = editing

  const gestureRef = useRef<{
    x: number
    y: number
    lastX: number
    lastT: number
    vx: number
    dir: 1 | -1
    active: boolean
    committed: boolean
    startHash: string
  } | null>(null)

  const reset = () => {
    gestureRef.current = null
    dragRef.current = 0
    setDragging(false)
    setDragX(0)
  }

  // Always clear any residual transform or drag state when route or enabled state changes.
  useEffect(() => {
    reset()
  }, [resetKey, enabled])

  useEffect(() => {
    const el = containerRef.current
    if (!el || !enabled) return

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        if (gestureRef.current) reset()
        return
      }
      if (document.querySelector(MODAL_OPEN_SELECTOR)) return
      if (editingRef.current && hasActiveTextSelection()) return
      const target = e.target instanceof Element ? e.target : null
      if (target?.closest(IGNORE_SWIPE_TARGET_SELECTOR)) return

      const touch = e.touches[0]!
      const x = touch.clientX
      const rtl = document.documentElement.dir === 'rtl'
      const inEdge = rtl ? x >= window.innerWidth - EDGE_ZONE_PX : x <= EDGE_ZONE_PX
      if (!inEdge) return
      const dir: 1 | -1 = rtl ? -1 : 1
      if (canScrollHorizontallyInDirection(target, el, dir)) return

      gestureRef.current = {
        x,
        y: touch.clientY,
        lastX: x,
        lastT: performance.now(),
        vx: 0,
        dir,
        active: false,
        committed: false,
        startHash: location.hash,
      }
      setDragging(true)
    }

    const onMove = (e: TouchEvent) => {
      const g = gestureRef.current
      if (!g) return
      if (e.touches.length !== 1 || document.querySelector(MODAL_OPEN_SELECTOR)) {
        reset()
        return
      }
      if (editingRef.current && hasActiveTextSelection()) {
        reset()
        return
      }
      const touch = e.touches[0]!
      const dx = touch.clientX - g.x
      const dy = touch.clientY - g.y
      if (!g.active) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
        // Cancel if vertical scrolling dominates OR gesture moves away from Back direction.
        if (Math.abs(dx) < Math.abs(dy) * 1.15 || Math.sign(dx) !== g.dir) {
          reset()
          return
        }
        g.active = true
      }
      if (e.cancelable) e.preventDefault()
      const now = performance.now()
      const dt = Math.max(1, now - g.lastT)
      g.vx = ((touch.clientX - g.lastX) / dt) * 1000
      g.lastX = touch.clientX
      g.lastT = now
      const raw = g.dir === 1 ? Math.max(0, dx) : Math.min(0, dx)
      dragRef.current = raw
      setDragX(prefersReducedMotion() ? 0 : raw)
    }

    const onEnd = () => {
      const g = gestureRef.current
      if (!g) return
      const raw = dragRef.current
      const dist = Math.abs(raw)
      const fast = Math.abs(g.vx) > COMMIT_FLICK_VX && Math.sign(g.vx) === g.dir
      const shouldCommit = g.active
        && !g.committed
        && g.startHash === location.hash
        && !document.querySelector(MODAL_OPEN_SELECTOR)
        && (dist > window.innerWidth * COMMIT_RATIO || (dist > COMMIT_FLICK_MIN_PX && fast))
      g.committed = true
      reset()
      if (shouldCommit) onBackRef.current()
    }

    const onCancel = () => {
      // touchcancel MUST clean up without ever committing navigation.
      if (gestureRef.current || dragRef.current !== 0) reset()
    }

    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd, { passive: true })
    el.addEventListener('touchcancel', onCancel, { passive: true })
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onCancel)
    }
  }, [containerRef, enabled])

  const width = typeof window !== 'undefined' ? Math.max(window.innerWidth, 320) : 390
  const fraction = dragX ? Math.min(1, Math.abs(dragX) / width) : 1
  return { dragX, dragging, fraction, reducedMotion: prefersReducedMotion() }
}
