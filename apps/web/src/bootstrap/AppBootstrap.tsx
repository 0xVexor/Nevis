import { PwaApp } from '../pwa/PwaApp'
import { WebApp, type WorkspaceAppProps } from '../web/WebApp'
import { useAppRuntime } from './detectRuntime'

/**
 * Resolves and mounts ONLY the active application shell based on centralized runtime detection:
 * - Installed PWA (`runtime === 'pwa'`) -> `<PwaApp />`
 * - Browser Web (`runtime === 'web'`) or Tauri Desktop (`runtime === 'tauri'`) -> `<WebApp />`
 *
 * Both shells are statically linked into the precached shell graph so offline startup works
 * immediately after service worker installation without missing dynamically imported chunks.
 * Only the active shell is ever mounted — never both at once.
 */
export function AppBootstrap(props: WorkspaceAppProps) {
  const runtime = useAppRuntime()
  if (runtime === 'pwa') return <PwaApp {...props} />
  return <WebApp {...props} />
}
