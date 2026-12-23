import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from 'react'
import { isDesktop } from '../desktop'

export type AppRuntime = 'web' | 'pwa' | 'tauri'
export type ViewportLayout = 'compact' | 'medium' | 'expanded'
export type PlatformOS = 'ios' | 'android' | 'macos' | 'windows' | 'linux' | 'other'
export type BrowserKind = 'safari' | 'chrome' | 'edge' | 'firefox' | 'samsung' | 'in-app' | 'other'

export interface InputCapabilities {
  coarsePointer: boolean
  hover: boolean
  touch: boolean
}

export interface PlatformCapabilities {
  os: PlatformOS
  isIPad: boolean
  isTablet: boolean
  browser: BrowserKind
  standalone: boolean
  displayMode: 'standalone' | 'minimal-ui' | 'window-controls-overlay' | 'browser'
}

export interface RuntimeContextValue {
  runtime: AppRuntime
  viewport: ViewportLayout
  input: InputCapabilities
  platform: PlatformCapabilities
}

declare global {
  interface Window {
    /** Dev/test-only runtime override; completely ignored in production builds. */
    __NEVIS_RUNTIME_OVERRIDE__?: AppRuntime
  }
}

function match(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches
}

/**
 * Detects whether the page is running in an installed PWA display mode.
 * Deliberately excludes `display-mode: fullscreen` so ordinary browser fullscreen
 * never switches the application shell from Web to PWA.
 */
export function detectDisplayMode(): PlatformCapabilities['displayMode'] {
  if (typeof window === 'undefined') return 'browser'
  const nav = navigator as Navigator & { standalone?: boolean }
  if (nav.standalone === true) return 'standalone'
  if (match('(display-mode: standalone)')) return 'standalone'
  if (match('(display-mode: window-controls-overlay)')) return 'window-controls-overlay'
  if (match('(display-mode: minimal-ui)')) return 'minimal-ui'
  return 'browser'
}

/**
 * Authoritative application runtime resolver.
 * 1. Tauri desktop (`__TAURI_INTERNALS__`) always resolves to `'tauri'`.
 * 2. Installed standalone / minimal-ui / window-controls-overlay resolves to `'pwa'`.
 * 3. Ordinary browser tabs (desktop, tablet, or phone) ALWAYS resolve to `'web'`.
 * Never uses viewport width, touch support, or mobile user-agent to select `'pwa'`.
 */
export function detectAppRuntime(): AppRuntime {
  if (isDesktop) return 'tauri'
  if ((import.meta as { env?: { DEV?: boolean } }).env?.DEV && typeof window !== 'undefined') {
    const devOverride = window.__NEVIS_RUNTIME_OVERRIDE__
    if (devOverride === 'pwa' || devOverride === 'web' || devOverride === 'tauri') return devOverride
    try {
      const stored = sessionStorage.getItem('nevis.dev.runtime')
      if (stored === 'pwa' || stored === 'web') return stored
    } catch { /* ignore */ }
  }
  return detectDisplayMode() !== 'browser' ? 'pwa' : 'web'
}

export function detectViewportLayout(): ViewportLayout {
  if (typeof window === 'undefined') return 'expanded'
  const w = window.innerWidth
  if (w < 768) return 'compact'
  if (w <= 1024) return 'medium'
  return 'expanded'
}

export function detectInputCapabilities(): InputCapabilities {
  if (typeof window === 'undefined') return { coarsePointer: false, hover: true, touch: false }
  return {
    coarsePointer: match('(pointer: coarse)'),
    hover: match('(hover: hover)'),
    touch: 'ontouchstart' in window || (navigator.maxTouchPoints ?? 0) > 0,
  }
}

export function detectPlatformCapabilities(): PlatformCapabilities {
  const displayMode = detectDisplayMode()
  if (typeof navigator === 'undefined') {
    return { os: 'other', isIPad: false, isTablet: false, browser: 'other', standalone: false, displayMode }
  }
  const ua = navigator.userAgent || ''
  const maxTouch = navigator.maxTouchPoints ?? 0
  const isIPad = /iPad/i.test(ua) || (/Macintosh/i.test(ua) && maxTouch > 1)
  const isIPhone = /iPhone|iPod/i.test(ua)
  const isIOS = isIPhone || isIPad
  const isAndroid = /Android/i.test(ua)

  let os: PlatformOS = 'other'
  if (isIOS) os = 'ios'
  else if (isAndroid) os = 'android'
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'macos'
  else if (/Windows/i.test(ua)) os = 'windows'
  else if (/Linux/i.test(ua)) os = 'linux'

  const isTablet = isIPad || (isAndroid && !/Mobile/i.test(ua))

  // Detect common in-app webviews (Instagram, Facebook, Telegram, WhatsApp, Line, LinkedIn, X/Twitter, WebView)
  const isInApp =
    /FBAN|FBAV|Instagram|Line\/|Twitter|LinkedInApp|MicroMessenger|Snapchat|TikTok|WhatsApp/i.test(ua) ||
    (isIOS && !/Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua)) ||
    (isAndroid && /; wv\)/i.test(ua))

  let browser: BrowserKind = 'other'
  if (isInApp) browser = 'in-app'
  else if (/SamsungBrowser/i.test(ua)) browser = 'samsung'
  else if (/Edg|EdgiOS|EdgA/i.test(ua)) browser = 'edge'
  else if (/Firefox|FxiOS/i.test(ua)) browser = 'firefox'
  else if (/CriOS|Chrome/i.test(ua)) browser = 'chrome'
  else if (/Safari/i.test(ua)) browser = 'safari'

  return {
    os,
    isIPad,
    isTablet,
    browser,
    standalone: displayMode !== 'browser',
    displayMode,
  }
}

/**
 * Synchronously stamps `data-app` and `data-viewport` on `<html>` before React mounts
 * so CSS isolation (`html[data-app="pwa"]` vs `html[data-app="web"]`) applies on first paint.
 */
export function applyRuntimeAttributes(runtime: AppRuntime, viewport: ViewportLayout): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.dataset.app = runtime
  root.dataset.viewport = viewport
}

const initialRuntime = detectAppRuntime()
const initialViewport = detectViewportLayout()
applyRuntimeAttributes(initialRuntime, initialViewport)

const RuntimeContext = createContext<RuntimeContextValue>({
  runtime: initialRuntime,
  viewport: initialViewport,
  input: detectInputCapabilities(),
  platform: detectPlatformCapabilities(),
})

export function RuntimeProvider({ children }: { children: ReactNode }) {
  // Runtime is locked at startup so resizing, rotating, or attaching a keyboard
  // NEVER switches between Web and PWA shells mid-session.
  const [runtime] = useState<AppRuntime>(() => {
    const r = detectAppRuntime()
    applyRuntimeAttributes(r, detectViewportLayout())
    return r
  })
  const [viewport, setViewport] = useState<ViewportLayout>(detectViewportLayout)
  const [input, setInput] = useState<InputCapabilities>(detectInputCapabilities)
  const [platform] = useState<PlatformCapabilities>(detectPlatformCapabilities)

  useEffect(() => {
    applyRuntimeAttributes(runtime, viewport)
  }, [runtime, viewport])

  useEffect(() => {
    const onResize = () => {
      const next = detectViewportLayout()
      applyRuntimeAttributes(runtime, next)
      setViewport(prev => (prev === next ? prev : next))
      setInput(detectInputCapabilities())
    }
    window.addEventListener('resize', onResize, { passive: true })
    window.addEventListener('orientationchange', onResize, { passive: true })
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('orientationchange', onResize)
    }
  }, [runtime])

  return createElement(
    RuntimeContext.Provider,
    { value: { runtime, viewport, input, platform } },
    children,
  )
}

export function useAppRuntime(): AppRuntime {
  return useContext(RuntimeContext).runtime
}

export function useIsPwa(): boolean {
  return useContext(RuntimeContext).runtime === 'pwa'
}

export function useViewportLayout(): ViewportLayout {
  return useContext(RuntimeContext).viewport
}

export function useInputCapabilities(): InputCapabilities {
  return useContext(RuntimeContext).input
}

export function usePlatformCapabilities(): PlatformCapabilities {
  return useContext(RuntimeContext).platform
}

export function useRuntimeInfo(): RuntimeContextValue {
  return useContext(RuntimeContext)
}
