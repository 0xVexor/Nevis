// The installable web app (PWA): registers the service worker (pwa/sw.js) and tells the app when a new version is ready.
// The worker never takes over by itself: the person presses "Update", then the page reloads once on the new version.
import { useSyncExternalStore } from 'react'
import { isDesktop } from './desktop'

let waiting: ServiceWorker | null = null
/** this tab pressed "Update" */
let applying = false
const listeners = new Set<() => void>()
const changed = () => { for (const l of listeners) l() }

/** How often an open app asks the server for a new version. An installed app on a phone can stay open for days. */
const CHECK_EVERY_MS = 60 * 60 * 1000

/**
 * Only the real web app gets a worker: not the desktop app (Tauri serves its own files), not the dev server (Vite changes files all the
 * time), not the test pages (`?ws=`, `bench.html`...).
 */
export function registerServiceWorker() {
  if (isDesktop || !import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext) return
  if (new URLSearchParams(location.search).has('ws')) return
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Only the tab that pressed "Update" reloads. Another open tab keeps its page (and what is typed in it); it is on the new version
    // after its next reload.
    if (!applying || reloading) return
    reloading = true
    location.reload()
  })
  const start = async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      const track = (w: ServiceWorker | null) => {
        if (!w) return
        const check = () => {
          // "installed" with a controller = a NEW version waits. Without a controller this is the first install: nothing to update.
          if (w.state === 'installed' && navigator.serviceWorker.controller) { waiting = w; changed() }
        }
        check()
        w.addEventListener('statechange', check)
      }
      track(reg.waiting)
      reg.addEventListener('updatefound', () => track(reg.installing))
      const update = () => { if (navigator.onLine && document.visibilityState === 'visible') reg.update().catch(() => {}) }
      setInterval(update, CHECK_EVERY_MS)
      document.addEventListener('visibilitychange', update) // an app brought back from the background
    } catch (error) {
      console.warn('Service worker: registration failed', error)
    }
  }
  // After the page has loaded: the worker's first download must not slow the app's own start.
  if (document.readyState === 'complete') void start()
  else addEventListener('load', () => void start(), { once: true })
}

/** Moves this tab to the new version: the waiting worker takes over, then the page reloads (controllerchange above). */
export function applyUpdate() {
  if (!waiting) return
  // Another tab already moved to the new version (the worker no longer waits): this tab only reloads.
  if (waiting.state === 'activating' || waiting.state === 'activated') { location.reload(); return }
  applying = true
  waiting.postMessage({ type: 'nevis-sw-activate' })
}

export function dismissUpdate() { waiting = null; changed() }

/** True while a new version waits for the person to press "Update". */
export function useUpdateReady(): boolean {
  return useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l) }, () => waiting !== null, () => false)
}
