import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useInputCapabilities, usePlatformCapabilities, useViewportLayout, type PlatformCapabilities, type ViewportLayout } from '../../bootstrap/detectRuntime'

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

const NON_TEXT_INPUT_TYPES = new Set(['button', 'checkbox', 'radio', 'submit', 'reset', 'file', 'range', 'color', 'hidden'])

function isEditableElement(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.isContentEditable) return true
  if (el.tagName === 'TEXTAREA') return !(el as HTMLTextAreaElement).readOnly && !(el as HTMLTextAreaElement).disabled
  if (el.tagName === 'INPUT') {
    const input = el as HTMLInputElement
    return !input.readOnly && !input.disabled && !NON_TEXT_INPUT_TYPES.has(input.type.toLowerCase())
  }
  return false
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
 * Owns ALL `window.visualViewport` subscriptions, editable-aware keyboard detection,
 * `offsetTop` pinning, application-level CSS geometry variables (`--mobile-visible-height`,
 * `--mobile-visible-top`), and window scroll stabilization.
 */
export function PwaViewportProvider({ children, onPage = false }: { children: ReactNode; onPage?: boolean }) {
  const viewport = useViewportLayout()
  const input = useInputCapabilities()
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
    const canResizeLayoutForKeyboard = platform.os === 'ios' || platform.os === 'android' || input.coarsePointer || input.touch

    const sync = (forceResetBaseline = false) => {
      const lw = window.innerWidth
      const lh = window.innerHeight
      const vw = vv ? vv.width : lw
      const vh = vv ? vv.height : lh
      const scale = vv ? vv.scale : 1
      const offsetTop = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0
      const editableFocused = isEditableElement(document.activeElement)

      // Reset full-height baseline on width/orientation change, visibility resume,
      // or any height change while no editable field is focused (prevents false positives
      // during desktop PWA window resizing and tablet split-screen adjustments).
      if (forceResetBaseline || lw !== fullRef.current.width || !editableFocused) {
        fullRef.current = { width: lw, height: Math.max(vh, lh) }
      } else {
        fullRef.current.height = Math.max(fullRef.current.height, vh)
      }

      const visualDrop = Math.max(0, lh - vh)
      const layoutDrop = Math.max(0, fullRef.current.height - vh)
      const keyboardOpen =
        scale === 1 &&
        editableFocused &&
        (visualDrop > 40 || (canResizeLayoutForKeyboard && layoutDrop > 120))
      const keyboardHeight = keyboardOpen ? Math.max(0, Math.round(Math.max(visualDrop, layoutDrop))) : 0

      // Pin the PWA editor shell to visualViewport while the keyboard is open OR while
      // visualViewport is still contracted during keyboard dismissal (so tapping toolbar buttons
      // never teleports the bar away between mousedown/blur and click). When idle or on non-page
      // routes, remove all JS viewport overrides so CSS 100vh/100% owns full standalone height.
      const appRoot = document.querySelector<HTMLElement>('.app.pwa-app')
      const pageRoot = document.querySelector<HTMLElement>('.app[data-mobile-page]')
      const sheetOpen = Boolean(document.querySelector('.ios-sheet-backdrop'))
      const docEl = document.documentElement
      if (sheetOpen && scale === 1 && (keyboardOpen || visualDrop > 40)) {
        docEl.setAttribute('data-sheet-keyboard', '')
        docEl.style.setProperty('--sheet-visible-height', `${vh}px`)
        docEl.style.setProperty('--sheet-visible-top', `${offsetTop}px`)
      } else {
        docEl.removeAttribute('data-sheet-keyboard')
        docEl.style.removeProperty('--sheet-visible-height')
        docEl.style.removeProperty('--sheet-visible-top')
      }
      const viewportPinned = Boolean(pageRoot) && !sheetOpen && scale === 1 && (keyboardOpen || visualDrop > 40)
      if (pageRoot && viewportPinned) {
        pageRoot.toggleAttribute('data-keyboard', keyboardOpen)
        pageRoot.setAttribute('data-viewport-pinned', '')
        if (window.scrollX || window.scrollY) window.scrollTo(0, 0)
        pageRoot.style.setProperty('--mobile-visible-height', `${vh}px`)
        pageRoot.style.setProperty('--mobile-visible-top', `${offsetTop}px`)
      } else {
        const target = pageRoot ?? appRoot
        if (target) {
          target.removeAttribute('data-keyboard')
          target.removeAttribute('data-viewport-pinned')
          target.style.removeProperty('--mobile-visible-height')
          target.style.removeProperty('--mobile-visible-top')
        }
        if (!keyboardOpen && (window.scrollX || window.scrollY)) {
          window.scrollTo(0, 0)
        }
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

    const scheduleImmediate = () => {
      sync(false)
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => sync(false))
    }

    // Single cancellable iOS WebKit spring-keyboard settle check (~320ms),
    // triggered ONLY on focus transitions, orientation changes, and visualViewport resize.
    const scheduleWithSettle = () => {
      scheduleImmediate()
      window.clearTimeout(settleTimer)
      settleTimer = window.setTimeout(() => {
        settleTimer = 0
        sync(false)
      }, 320)
    }

    const onOrientation = () => {
      sync(true)
      scheduleWithSettle()
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        sync(!isEditableElement(document.activeElement))
        scheduleWithSettle()
      }
    }

    const onPageShow = () => {
      sync(!isEditableElement(document.activeElement))
      scheduleWithSettle()
    }

    vv?.addEventListener('resize', scheduleWithSettle)
    vv?.addEventListener('scroll', scheduleImmediate)
    window.addEventListener('resize', scheduleImmediate, { passive: true })
    window.addEventListener('scroll', scheduleImmediate, { passive: true })
    window.addEventListener('orientationchange', onOrientation, { passive: true })
    window.addEventListener('pageshow', onPageShow)
    document.addEventListener('focusin', scheduleWithSettle)
    document.addEventListener('focusout', scheduleWithSettle)
    document.addEventListener('visibilitychange', onVisibility)
    sync(true)
    // iOS Safari standalone cold-launch can establish final viewport geometry after first paint.
    scheduleWithSettle()

    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(settleTimer)
      vv?.removeEventListener('resize', scheduleWithSettle)
      vv?.removeEventListener('scroll', scheduleImmediate)
      window.removeEventListener('resize', scheduleImmediate)
      window.removeEventListener('scroll', scheduleImmediate)
      window.removeEventListener('orientationchange', onOrientation)
      window.removeEventListener('pageshow', onPageShow)
      document.removeEventListener('focusin', scheduleWithSettle)
      document.removeEventListener('focusout', scheduleWithSettle)
      document.removeEventListener('visibilitychange', onVisibility)
      const appRoot = document.querySelector<HTMLElement>('.app.pwa-app')
      if (appRoot) {
        appRoot.removeAttribute('data-keyboard')
        appRoot.removeAttribute('data-viewport-pinned')
        appRoot.style.removeProperty('--mobile-visible-height')
        appRoot.style.removeProperty('--mobile-visible-top')
      }
    }
  }, [onPage, viewport, platform, input.coarsePointer, input.touch])

  return (
    <PwaViewportHandleContext.Provider value={handle}>
      <PwaViewportContext.Provider value={state}>
        {children}
        <OptInViewportDiagnostics />
      </PwaViewportContext.Provider>
    </PwaViewportHandleContext.Provider>
  )
}

function isViewportDiagEnabled(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const params = new URLSearchParams(window.location.search)
    if (params.get('vpdiag') === '1') return true
    if (window.location.hash.includes('vpdiag=1')) return true
    return localStorage.getItem('nevis.vp.diag') === '1'
  } catch {
    return false
  }
}

function readViewportDiagnostics() {
  const rect = (sel: string | Element | null) => {
    const el = typeof sel === 'string' ? document.querySelector(sel) : sel
    if (!el) return null
    const r = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    return { t: Math.round(r.top), b: Math.round(r.bottom), h: Math.round(r.height), pos: cs.position, pb: cs.paddingBottom }
  }
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)'
  document.body.appendChild(probe)
  const pStyle = getComputedStyle(probe)
  const safeTop = pStyle.paddingTop
  const safeBottom = pStyle.paddingBottom
  probe.remove()
  const vv = window.visualViewport
  const app = document.querySelector<HTMLElement>('.app.pwa-app')
  return {
    inner: [window.innerWidth, window.innerHeight],
    screen: [screen.width, screen.height, window.devicePixelRatio],
    doc: [document.documentElement.clientHeight, document.documentElement.scrollHeight, document.body.clientHeight],
    scroll: [window.scrollX, window.scrollY],
    vv: vv ? [Math.round(vv.width), Math.round(vv.height), Math.round(vv.offsetTop), vv.scale] : null,
    safe: [safeTop, safeBottom],
    kb: app?.hasAttribute('data-keyboard') ?? false,
    visH: app?.style.getPropertyValue('--mobile-visible-height') ?? '',
    html: rect(document.documentElement),
    app: rect('.app.pwa-app'),
    main: rect('.app.pwa-app .main'),
    scroller: rect('.app.pwa-app .scroller'),
    nav: rect('.mhs-navigation'),
    dock: rect('.mhs-dock'),
    mode: window.matchMedia('(display-mode: standalone)').matches ? 'standalone' : ((navigator as Navigator & { standalone?: boolean }).standalone ? 'ios-standalone' : 'browser'),
  }
}

/**
 * Disabled-by-default, read-only viewport diagnostic badge for physical iPhone troubleshooting.
 * Activated ONLY when `?vpdiag=1` or `localStorage['nevis.vp.diag']='1'` is explicitly set.
 * Never alters viewport sizing, never logs document/account data, and renders null by default.
 */
function OptInViewportDiagnostics() {
  const [enabled] = useState(isViewportDiagEnabled)
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!enabled) return
    const update = () => setText(JSON.stringify(readViewportDiagnostics()))
    update()
    window.addEventListener('resize', update, { passive: true })
    window.addEventListener('orientationchange', update, { passive: true })
    window.addEventListener('hashchange', update)
    window.visualViewport?.addEventListener('resize', update)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
      window.removeEventListener('hashchange', update)
      window.visualViewport?.removeEventListener('resize', update)
    }
  }, [enabled])

  if (!enabled || typeof document === 'undefined') return null

  return createPortal(
    <div
      data-testid="vp-diag"
      style={{
        position: 'fixed',
        top: 'calc(env(safe-area-inset-top, 0px) + 56px)',
        left: 8,
        right: 8,
        zIndex: 9999,
        padding: '6px 8px',
        borderRadius: 8,
        background: 'rgba(0,0,0,0.82)',
        color: '#86efac',
        font: '11px/1.35 ui-monospace, Menlo, monospace',
        wordBreak: 'break-all',
        pointerEvents: 'auto',
      }}
    >
      <div>{text}</div>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }).catch(() => undefined)
        }}
        style={{ marginTop: 4, padding: '2px 8px', borderRadius: 6, border: '1px solid #86efac', background: 'transparent', color: '#86efac', font: 'inherit' }}
      >
        {copied ? 'Copied' : 'Copy viewport JSON'}
      </button>
    </div>,
    document.body,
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
