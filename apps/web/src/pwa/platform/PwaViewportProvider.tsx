import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePlatformCapabilities, useViewportLayout, type PlatformCapabilities, type ViewportLayout } from '../../bootstrap/detectRuntime'

export interface PwaViewportState {
  layoutWidth: number
  layoutHeight: number
  visibleWidth: number
  visibleHeight: number
  offsetTop: number
  scale: number
  keyboardOpen: boolean
  keyboardHeight: number
  orientation: 'portrait' | 'landscape'
  viewport: ViewportLayout
  platform: PlatformCapabilities
}

/**
 * Imperative subscription handle so high-frequency geometry consumers (e.g., caret reveal)
 * receive authoritative visualViewport measurements on the exact animation frame
 * without triggering React tree rerenders.
 */
export interface PwaViewportHandle {
  getSnapshot: () => PwaViewportState
  subscribe: (listener: (state: PwaViewportState) => void) => () => void
}

const initialState = (viewport: ViewportLayout, platform: PlatformCapabilities): PwaViewportState => {
  const w = typeof window !== 'undefined' ? window.innerWidth : 390
  const h = typeof window !== 'undefined' ? window.innerHeight : 844
  const vv = typeof window !== 'undefined' ? window.visualViewport : null
  const vh = vv ? vv.height : h
  const vw = vv ? vv.width : w
  return {
    layoutWidth: w,
    layoutHeight: h,
    visibleWidth: vw,
    visibleHeight: vh,
    offsetTop: vv ? Math.max(0, Math.round(vv.offsetTop)) : 0,
    scale: vv ? vv.scale : 1,
    keyboardOpen: false,
    keyboardHeight: 0,
    orientation: w > h ? 'landscape' : 'portrait',
    viewport,
    platform,
  }
}

const PwaViewportContext = createContext<PwaViewportState | null>(null)
const PwaViewportHandleContext = createContext<PwaViewportHandle | null>(null)

/**
 * Single authoritative viewport & keyboard manager for the installed PWA.
 * Owns ALL `window.visualViewport` subscriptions, keyboard detection, `offsetTop` pinning,
 * application-level CSS geometry variables (`--mobile-visible-height`, `--mobile-visible-top`),
 * and window scroll stabilization.
 */
export function PwaViewportProvider({ children, onPage = false }: { children: ReactNode; onPage?: boolean }) {
  const viewport = useViewportLayout()
  const platform = usePlatformCapabilities()
  const [state, setState] = useState<PwaViewportState>(() => initialState(viewport, platform))
  const snapshotRef = useRef<PwaViewportState>(state)
  const listenersRef = useRef(new Set<(s: PwaViewportState) => void>())
  const fullRef = useRef({
    width: typeof window !== 'undefined' ? window.innerWidth : 390,
    height: typeof window !== 'undefined' ? Math.max(window.visualViewport?.height ?? window.innerHeight, window.innerHeight) : 844,
  })

  const handle = useMemo<PwaViewportHandle>(() => ({
    getSnapshot: () => snapshotRef.current,
    subscribe: listener => {
      listenersRef.current.add(listener)
      return () => { listenersRef.current.delete(listener) }
    },
  }), [])

  useEffect(() => {
    snapshotRef.current = { ...snapshotRef.current, viewport }
    setState(prev => (prev.viewport === viewport ? prev : { ...prev, viewport }))
  }, [viewport])

  useEffect(() => {
    const vv = window.visualViewport
    let frame = 0
    let settleTimer = 0

    const sync = () => {
      const lw = window.innerWidth
      const lh = window.innerHeight
      const vw = vv ? vv.width : lw
      const vh = vv ? vv.height : lh
      const scale = vv ? vv.scale : 1
      const offsetTop = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0

      if (lw !== fullRef.current.width) {
        fullRef.current = { width: lw, height: Math.max(vh, lh) }
      } else {
        fullRef.current.height = Math.max(fullRef.current.height, vh)
      }

      const rawDrop = Math.max(fullRef.current.height - vh, lh - vh)
      const keyboardOpen = scale === 1 && (fullRef.current.height - vh > 100 || lh - vh > 40)
      const keyboardHeight = keyboardOpen ? Math.max(0, Math.round(rawDrop)) : 0

      // Keep the PWA page shell pinned to the visual viewport so opening the iOS keyboard
      // never pushes the editor header or viewport off-screen.
      const pageRoot = document.querySelector<HTMLElement>('.app[data-mobile-page]')
      if (pageRoot) {
        pageRoot.toggleAttribute('data-keyboard', keyboardOpen)
        if (scale !== 1) {
          pageRoot.style.removeProperty('--mobile-visible-height')
          pageRoot.style.removeProperty('--mobile-visible-top')
        } else {
          if (window.scrollX || window.scrollY) window.scrollTo(0, 0)
          pageRoot.style.setProperty('--mobile-visible-height', `${vh}px`)
          pageRoot.style.setProperty('--mobile-visible-top', `${offsetTop}px`)
        }
      } else if ((window.scrollX || window.scrollY) && lh - vh < 120) {
        window.scrollTo(0, 0)
      }

      const orientation: 'portrait' | 'landscape' = lw > lh ? 'landscape' : 'portrait'
      const prev = snapshotRef.current
      const changed =
        prev.layoutWidth !== lw ||
        prev.layoutHeight !== lh ||
        Math.abs(prev.visibleHeight - vh) >= 1 ||
        Math.abs(prev.visibleWidth - vw) >= 1 ||
        prev.offsetTop !== offsetTop ||
        prev.scale !== scale ||
        prev.keyboardOpen !== keyboardOpen ||
        prev.keyboardHeight !== keyboardHeight ||
        prev.orientation !== orientation

      if (!changed) return

      const next: PwaViewportState = {
        layoutWidth: lw,
        layoutHeight: lh,
        visibleWidth: vw,
        visibleHeight: vh,
        offsetTop,
        scale,
        keyboardOpen,
        keyboardHeight,
        orientation,
        viewport,
        platform,
      }
      snapshotRef.current = next

      // Notify imperative geometry listeners immediately (zero React rerender overhead).
      for (const listener of listenersRef.current) listener(next)

      // Update React context only on discrete structural changes (avoid frame-by-frame tree rerenders).
      const discreteChange =
        prev.keyboardOpen !== keyboardOpen ||
        prev.orientation !== orientation ||
        prev.viewport !== viewport ||
        Math.abs(prev.keyboardHeight - keyboardHeight) >= 12 ||
        prev.layoutWidth !== lw
      if (discreteChange) setState(next)
    }

    const schedule = () => {
      sync()
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(sync)
      // Single cancellable iOS WebKit spring-keyboard settle check (~320ms).
      window.clearTimeout(settleTimer)
      settleTimer = window.setTimeout(sync, 320)
    }

    vv?.addEventListener('resize', schedule)
    vv?.addEventListener('scroll', schedule)
    window.addEventListener('resize', schedule, { passive: true })
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('orientationchange', schedule, { passive: true })
    document.addEventListener('focusin', schedule)
    document.addEventListener('focusout', schedule)
    sync()

    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(settleTimer)
      vv?.removeEventListener('resize', schedule)
      vv?.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('orientationchange', schedule)
      document.removeEventListener('focusin', schedule)
      document.removeEventListener('focusout', schedule)
      const pageRoot = document.querySelector<HTMLElement>('.app[data-mobile-page]')
      if (pageRoot) {
        pageRoot.removeAttribute('data-keyboard')
        pageRoot.style.removeProperty('--mobile-visible-height')
        pageRoot.style.removeProperty('--mobile-visible-top')
      }
    }
  }, [onPage, viewport, platform])

  return (
    <PwaViewportHandleContext.Provider value={handle}>
      <PwaViewportContext.Provider value={state}>{children}</PwaViewportContext.Provider>
    </PwaViewportHandleContext.Provider>
  )
}

export function usePwaViewport(): PwaViewportState {
  const ctx = useContext(PwaViewportContext)
  const viewport = useViewportLayout()
  const platform = usePlatformCapabilities()
  return ctx ?? initialState(viewport, platform)
}

export function usePwaViewportHandle(): PwaViewportHandle | null {
  return useContext(PwaViewportHandleContext)
}

export function useKeyboard(): { open: boolean; height: number } {
  const { keyboardOpen, keyboardHeight } = usePwaViewport()
  return { open: keyboardOpen, height: keyboardHeight }
}

export function useSafeArea(): { top: string; bottom: string } {
  return {
    top: 'env(safe-area-inset-top, 0px)',
    bottom: 'env(safe-area-inset-bottom, 0px)',
  }
}

export { usePlatformCapabilities }
