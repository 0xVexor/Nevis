import { useCallback, useEffect, useState } from 'react'
import { detectAppRuntime, detectPlatformCapabilities, detectViewportLayout, type PlatformCapabilities } from '../bootstrap/detectRuntime'

/** Standard Chromium/Android BeforeInstallPromptEvent interface. */
export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[]
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
  prompt(): Promise<void>
}

export type InstallGuideKind = 'ios-safari' | 'ios-other' | 'ios-inapp' | 'android-manual' | 'none'

const DISMISS_STORAGE_KEY = 'nevis.install.dismissedAt'
const DEFAULT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

let capturedPrompt: BeforeInstallPromptEvent | null = null
let installedInSession = false
let captureInitialized = false
const subscribers = new Set<() => void>()

function notifySubscribers() {
  for (const fn of subscribers) fn()
}

/**
 * Must be called as early as possible during app startup (before React renders)
 * so Chromium's `beforeinstallprompt` event is never missed.
 */
export function initInstallCapture(): void {
  if (captureInitialized || typeof window === 'undefined') return
  captureInitialized = true
  if (detectAppRuntime() !== 'web') return

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault()
    capturedPrompt = e as BeforeInstallPromptEvent
    notifySubscribers()
  })

  window.addEventListener('appinstalled', () => {
    capturedPrompt = null
    installedInSession = true
    notifySubscribers()
  })
}

export function resolveInstallGuideKind(platform: PlatformCapabilities): InstallGuideKind {
  if (platform.standalone) return 'none'
  if (platform.os === 'ios') {
    if (platform.browser === 'in-app') return 'ios-inapp'
    if (platform.browser === 'safari') return 'ios-safari'
    // iOS 16.4+ Chrome/Edge/Firefox support Share -> Add to Home Screen, though Safari is primary.
    return 'ios-other'
  }
  if (platform.os === 'android') {
    return 'android-manual'
  }
  return 'none'
}

export function isDismissedWithinCooldown(cooldownMs = DEFAULT_COOLDOWN_MS): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_STORAGE_KEY)
    if (!raw) return false
    const at = Number(raw)
    if (!Number.isFinite(at)) return false
    return Date.now() - at < cooldownMs
  } catch {
    return false
  }
}

export function persistInstallDismissal(): void {
  try {
    localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()))
  } catch { /* private window */ }
}

export function clearInstallDismissal(): void {
  try {
    localStorage.removeItem(DISMISS_STORAGE_KEY)
  } catch { /* private window */ }
}

export interface InstallPromptState {
  /** Native browser prompt is ready to invoke on user tap. */
  canPromptNative: boolean
  /** Platform-specific manual guide to show when native prompt is unavailable. */
  guideKind: InstallGuideKind
  /** True if either native prompt or a reliable manual guide is available on this browser. */
  canOfferInstall: boolean
  /** True if the user is on a mobile or tablet Web browser and eligible for the floating invitation. */
  shouldShowInvitation: boolean
  /** True if `appinstalled` fired during this session. */
  installed: boolean
  /** Whether the user dismissed the invitation within the cooldown window. */
  dismissed: boolean
  /** Trigger the real browser install prompt (returns outcome, or 'unavailable'). */
  promptNativeInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>
  /** Dismiss the floating invitation and persist the cooldown. */
  dismissInvitation: () => void
}

export function useInstallPrompt(cooldownMs = DEFAULT_COOLDOWN_MS): InstallPromptState {
  const [, setTick] = useState(0)
  const [dismissed, setDismissed] = useState(() => isDismissedWithinCooldown(cooldownMs))

  useEffect(() => {
    initInstallCapture()
    const sub = () => setTick(n => n + 1)
    subscribers.add(sub)
    return () => { subscribers.delete(sub) }
  }, [])

  const runtime = detectAppRuntime()
  const platform = detectPlatformCapabilities()
  const viewport = detectViewportLayout()
  const canPromptNative = runtime === 'web' && !installedInSession && capturedPrompt !== null
  const guideKind: InstallGuideKind = runtime === 'web' && !installedInSession ? resolveInstallGuideKind(platform) : 'none'
  const canOfferInstall = runtime === 'web' && !installedInSession && (canPromptNative || guideKind !== 'none')

  const isMobileOrTabletBrowser =
    runtime === 'web' &&
    (platform.os === 'ios' || platform.os === 'android' || (viewport !== 'expanded' && typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches))

  const shouldShowInvitation =
    isMobileOrTabletBrowser &&
    canOfferInstall &&
    !dismissed &&
    !installedInSession

  const promptNativeInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const evt = capturedPrompt
    if (!evt) return 'unavailable'
    // Clear the stored event before awaiting so it cannot be re-invoked if consumed.
    capturedPrompt = null
    notifySubscribers()
    try {
      await evt.prompt()
      const choice = await evt.userChoice
      if (choice.outcome === 'accepted') {
        notifySubscribers()
        return 'accepted'
      }
      return 'dismissed'
    } catch {
      return 'unavailable'
    }
  }, [])

  const dismissInvitation = useCallback(() => {
    persistInstallDismissal()
    setDismissed(true)
  }, [])

  return {
    canPromptNative,
    guideKind,
    canOfferInstall,
    shouldShowInvitation,
    installed: installedInSession,
    dismissed,
    promptNativeInstall,
    dismissInvitation,
  }
}
