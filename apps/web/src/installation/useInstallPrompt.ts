import { useCallback, useEffect, useState } from 'react'
import { detectAppRuntime, detectPlatformCapabilities, detectViewportLayout, type PlatformCapabilities } from '../bootstrap/detectRuntime'

/** Standard Chromium/Android BeforeInstallPromptEvent interface. */
export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[]
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
  prompt(): Promise<void>
}

export type InstallGuideKind =
  | 'ios-safari'
  | 'ios-other'
  | 'ios-inapp'
  | 'android-chrome'
  | 'android-firefox'
  | 'android-samsung'
  | 'android-inapp'
  | 'none'

export const INSTALL_DISMISS_STORAGE_KEY = 'nevis.install.dismissedAt'
export const DEFAULT_INSTALL_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

let capturedPrompt: BeforeInstallPromptEvent | null = null
let promptInFlight = false
let promptAcceptedInSession = false
let installedInSession = false
let dismissedInMemoryAt: number | null = null
let captureInitialized = false
const subscribers = new Set<() => void>()

function notifySubscribers() {
  for (const fn of subscribers) fn()
}

/**
 * Must be called at earliest startup (before React renders) so Chromium's
 * `beforeinstallprompt` event is never missed. Safe to call multiple times (idempotent).
 */
export function initInstallCapture(): void {
  if (captureInitialized || typeof window === 'undefined') return
  captureInitialized = true
  if (detectAppRuntime() !== 'web') return

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault()
    capturedPrompt = e as BeforeInstallPromptEvent
    // If the browser re-offers installation later (e.g. user uninstalled), allow prompting again.
    promptAcceptedInSession = false
    installedInSession = false
    notifySubscribers()
  })

  window.addEventListener('appinstalled', () => {
    capturedPrompt = null
    promptInFlight = false
    promptAcceptedInSession = true
    installedInSession = true
    notifySubscribers()
  })
}

export function resolveInstallGuideKind(platform: PlatformCapabilities): InstallGuideKind {
  if (platform.standalone) return 'none'
  if (platform.os === 'ios') {
    if (platform.browser === 'in-app') return 'ios-inapp'
    if (platform.browser === 'safari') return 'ios-safari'
    return 'ios-other'
  }
  if (platform.os === 'android') {
    if (platform.browser === 'in-app') return 'android-inapp'
    if (platform.browser === 'chrome' || platform.browser === 'edge') return 'android-chrome'
    if (platform.browser === 'firefox') return 'android-firefox'
    if (platform.browser === 'samsung') return 'android-samsung'
    return 'none'
  }
  return 'none'
}

export function readDismissedAt(): number | null {
  try {
    const raw = localStorage.getItem(INSTALL_DISMISS_STORAGE_KEY)
    if (raw) {
      const at = Number(raw)
      if (Number.isFinite(at)) return at
    }
  } catch {
    /* storage unavailable — fall back to in-memory dismissal */
  }
  return dismissedInMemoryAt
}

export function isDismissedWithinCooldown(cooldownMs = DEFAULT_INSTALL_COOLDOWN_MS): boolean {
  const at = readDismissedAt()
  if (at === null) return false
  return Date.now() - at < cooldownMs
}

export function persistInstallDismissal(): void {
  const now = Date.now()
  dismissedInMemoryAt = now
  try {
    localStorage.setItem(INSTALL_DISMISS_STORAGE_KEY, String(now))
  } catch {
    /* private mode / disabled storage: in-memory fallback already set */
  }
  notifySubscribers()
}

export function clearInstallDismissal(): void {
  dismissedInMemoryAt = null
  try {
    localStorage.removeItem(INSTALL_DISMISS_STORAGE_KEY)
  } catch { /* ignore */ }
  notifySubscribers()
}

export interface InstallPromptState {
  /** Native browser prompt is captured and ready to invoke on user tap. */
  canPromptNative: boolean
  /** True while the native browser prompt dialog is open/awaiting userChoice. */
  prompting: boolean
  /** Platform-specific manual guide when native prompt is unavailable. */
  guideKind: InstallGuideKind
  /** True if either native prompt or a reliable manual guide is supported in this browser. */
  canOfferInstall: boolean
  /** True if the user is on a mobile or tablet Web browser and eligible for the floating invitation. */
  shouldShowInvitation: boolean
  /** True only after `appinstalled` actually fired during this session. */
  installed: boolean
  /** Whether the user dismissed the invitation or native prompt within the cooldown window. */
  dismissed: boolean
  /** Trigger the real browser install prompt (returns outcome, 'busy', or 'unavailable'). */
  promptNativeInstall: () => Promise<'accepted' | 'dismissed' | 'busy' | 'unavailable'>
  /** Dismiss the floating invitation and persist the cooldown. */
  dismissInvitation: () => void
}

export function useInstallPrompt(cooldownMs = DEFAULT_INSTALL_COOLDOWN_MS): InstallPromptState {
  const [, setTick] = useState(0)

  useEffect(() => {
    initInstallCapture()
    const sub = () => setTick(n => n + 1)
    subscribers.add(sub)
    return () => { subscribers.delete(sub) }
  }, [])

  const runtime = detectAppRuntime()
  const platform = detectPlatformCapabilities()
  const viewport = detectViewportLayout()
  const dismissed = isDismissedWithinCooldown(cooldownMs)
  const canPromptNative = runtime === 'web' && !installedInSession && !promptAcceptedInSession && capturedPrompt !== null
  const guideKind: InstallGuideKind = runtime === 'web' && !installedInSession ? resolveInstallGuideKind(platform) : 'none'
  const canOfferInstall = runtime === 'web' && !installedInSession && (canPromptNative || guideKind !== 'none')

  const isMobileOrTabletBrowser =
    runtime === 'web' &&
    (platform.os === 'ios' || platform.os === 'android' || (viewport !== 'expanded' && typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches))

  const shouldShowInvitation =
    isMobileOrTabletBrowser &&
    canOfferInstall &&
    !dismissed &&
    !promptAcceptedInSession &&
    !installedInSession

  const promptNativeInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'busy' | 'unavailable'> => {
    if (promptInFlight) return 'busy'
    const evt = capturedPrompt
    if (!evt) return 'unavailable'
    // Consume the event immediately so it can never be reused or double-invoked.
    capturedPrompt = null
    promptInFlight = true
    notifySubscribers()
    try {
      await evt.prompt()
      const choice = await evt.userChoice
      if (choice.outcome === 'accepted') {
        promptAcceptedInSession = true
        return 'accepted'
      }
      // Respect user dismissal of the native browser prompt with the same cooldown.
      persistInstallDismissal()
      return 'dismissed'
    } catch {
      return 'unavailable'
    } finally {
      promptInFlight = false
      notifySubscribers()
    }
  }, [])

  const dismissInvitation = useCallback(() => {
    persistInstallDismissal()
  }, [])

  return {
    canPromptNative,
    prompting: promptInFlight,
    guideKind,
    canOfferInstall,
    shouldShowInvitation,
    installed: installedInSession,
    dismissed,
    promptNativeInstall,
    dismissInvitation,
  }
}
