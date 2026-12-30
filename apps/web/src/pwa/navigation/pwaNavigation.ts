import { useCallback, useEffect, useRef, useState } from 'react'
import { href, parse, type Route } from '../../router'
import type { PagesSortKey } from '../../shared/hooks/usePagesController'
import type { TaskSource, TaskStatusFilter } from '../../shared/hooks/useTasksController'
import type { Workspace } from '../../workspace'
import { getPwaUnsupportedRoute } from '../featurePolicy'

/**
 * Lightweight, workspace-scoped PWA screen context and navigation history manager.
 *
 * - Never stores documents, editor instances, or sensitive credentials.
 * - Scopes all history and restoration state strictly to the active workspace ID
 *   so switching workspaces or signing out never leaks stale entries or scroll positions.
 * - Avoids calling `history.replaceState` on ordinary forward/back transitions so
 *   iOS WebKit's 100-calls-per-30s History API quota is never exhausted during heavy use.
 * - Recognizes browser/system back transitions (e.g., `history.back()` or iOS edge back)
 *   using `history.length` + stack reconciliation so they are never pushed as forward entries.
 */

export interface PwaPagesContext {
  q: string
  sort: { key: PagesSortKey; dir: 1 | -1 }
  cap: number
}

export interface PwaFilesContext {
  folderId: string
  showAll: boolean
  query: string
}

export interface PwaTasksContext {
  source: TaskSource
  status: TaskStatusFilter
}

export interface PwaFlashcardsContext {
  query: string
  tagId: string
}

export interface PwaWorkspaceContext {
  scrollByKey: Map<string, number>
  pages: PwaPagesContext
  files: PwaFilesContext
  tasks: PwaTasksContext
  flashcards: PwaFlashcardsContext
}

const MAX_SCROLL_KEYS = 80
const MAX_STACK = 100
const workspaceContexts = new Map<string, PwaWorkspaceContext>()

function createEmptyContext(): PwaWorkspaceContext {
  return {
    scrollByKey: new Map(),
    pages: { q: '', sort: { key: 'updatedAt', dir: -1 }, cap: 100 },
    files: { folderId: '', showAll: false, query: '' },
    tasks: { source: { kind: 'all' }, status: 'all' },
    flashcards: { query: '', tagId: '' },
  }
}

export function getPwaWorkspaceContext(wsId: string): PwaWorkspaceContext {
  let ctx = workspaceContexts.get(wsId)
  if (!ctx) {
    ctx = createEmptyContext()
    workspaceContexts.set(wsId, ctx)
  }
  return ctx
}

export function clearPwaWorkspaceContext(wsId?: string) {
  if (wsId) workspaceContexts.delete(wsId)
  else workspaceContexts.clear()
}

export function pwaScrollKey(route: Route): string {
  if (route.name === 'page') return `page:${route.id}`
  if (route.name === 'files') return route.folder ? `files:${route.folder}` : 'files'
  if (route.name === 'settings') return route.tab ? `settings:${route.tab}` : 'settings'
  if (route.name === 'row') return `row:${route.db}:${route.id}`
  if (route.name === 'share') return `share:${route.token}`
  return route.name
}

export function savePwaScroll(wsId: string, route: Route, top: number) {
  const ctx = getPwaWorkspaceContext(wsId)
  const key = pwaScrollKey(route)
  const clamped = Math.max(0, Math.round(top))
  ctx.scrollByKey.delete(key)
  ctx.scrollByKey.set(key, clamped)
  if (ctx.scrollByKey.size > MAX_SCROLL_KEYS) {
    const oldest = ctx.scrollByKey.keys().next().value
    if (oldest !== undefined) ctx.scrollByKey.delete(oldest)
  }
}

export function readPwaScroll(wsId: string, route: Route): number | undefined {
  return getPwaWorkspaceContext(wsId).scrollByKey.get(pwaScrollKey(route))
}

function isPrimaryDockRoot(route: Route): boolean {
  return route.name === 'home' || route.name === 'all' || (route.name === 'files' && !route.folder)
}

function isValidBackDestination(ws: Workspace, hash: string): boolean {
  const r = parse(hash)
  if (getPwaUnsupportedRoute(ws, r)) return false
  if (r.name === 'page') {
    return ws.isLive(r.id)
  }
  if (r.name === 'files' && r.folder) {
    return ws.isLive(r.folder) && ws.isFolder(r.folder)
  }
  return true
}

function fallbackHashFor(ws: Workspace, current: Route): string {
  if (current.name === 'settings' && current.tab) return '#/settings'
  if (current.name === 'files' && current.folder) {
    const parent = ws.tree.parentOf.get(current.folder)
    if (parent && ws.isLive(parent) && ws.isFolder(parent)) {
      return href({ name: 'files', folder: parent })
    }
    return '#/files'
  }
  return '#/home'
}

interface StackEntry {
  hash: string
  /** True when this entry was pushed into browser history during this workspace session. */
  browserPushed: boolean
}

function replaceHashSilently(hash: string) {
  try {
    window.history.replaceState(window.history.state, '', hash)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } catch {
    location.replace(hash)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  }
}

export interface PwaNavigationHandle {
  canBack: boolean
  back: () => void
  /** Whether the latest transition moved backward (triggers scroll restoration). */
  isBackTransition: boolean
  /** Current logical stack depth (for diagnostics and testing). */
  depth: number
}

export function usePwaNavigation(ws: Workspace, route: Route): PwaNavigationHandle {
  const currentHash = href(route)
  const wsId = ws.ws

  const stackRef = useRef<StackEntry[]>([])
  const posRef = useRef(0)
  const wsIdRef = useRef(wsId)
  const lastDirRef = useRef<'forward' | 'back' | 'replace'>('replace')
  const lastHistoryLenRef = useRef(typeof window !== 'undefined' ? window.history.length : 1)
  const pendingBackRef = useRef<{ expectedHash: string } | null>(null)
  const [, redraw] = useState(0)

  // Initialize or reset stack whenever workspace changes (workspace boundary isolation).
  if (stackRef.current.length === 0 || wsIdRef.current !== wsId) {
    wsIdRef.current = wsId
    stackRef.current = [{ hash: currentHash, browserPushed: false }]
    posRef.current = 0
    lastDirRef.current = 'replace'
    lastHistoryLenRef.current = typeof window !== 'undefined' ? window.history.length : 1
    pendingBackRef.current = null
  }

  // Reconcile route changes synchronously during render so direction & depth are immediately accurate.
  const top = stackRef.current[posRef.current]
  if (top && top.hash !== currentHash) {
    const pending = pendingBackRef.current
    const curHistLen = typeof window !== 'undefined' ? window.history.length : 1
    const histDidNotGrow = curHistLen <= lastHistoryLenRef.current
    lastHistoryLenRef.current = curHistLen

    if (pending && currentHash === pending.expectedHash) {
      // Expected completion of our own programmatic Back.
      pendingBackRef.current = null
      lastDirRef.current = 'back'
    } else if (histDidNotGrow && posRef.current > 0 && stackRef.current[posRef.current - 1]?.hash === currentHash) {
      // Browser/system Back (e.g. hardware/iOS back or history.back()): move cursor back without pushing!
      pendingBackRef.current = null
      posRef.current -= 1
      stackRef.current = stackRef.current.slice(0, posRef.current + 1)
      lastDirRef.current = 'back'
    } else {
      // Forward navigation (link click, list row open, deep link, or dock tab switch).
      pendingBackRef.current = null
      const prevRoute = parse(top.hash)
      if (isPrimaryDockRoot(prevRoute) && isPrimaryDockRoot(route)) {
        // Switching primary dock tabs resets to the active dock root rather than creating Back loops.
        stackRef.current = [{ hash: currentHash, browserPushed: false }]
        posRef.current = 0
        lastDirRef.current = 'replace'
      } else {
        const next = [...stackRef.current.slice(0, posRef.current + 1), { hash: currentHash, browserPushed: true }].slice(-MAX_STACK)
        stackRef.current = next
        posRef.current = next.length - 1
        lastDirRef.current = 'forward'
      }
    }
  } else {
    lastHistoryLenRef.current = typeof window !== 'undefined' ? window.history.length : 1
  }

  useEffect(() => {
    pendingBackRef.current = null
  }, [currentHash])

  const back = useCallback(() => {
    const stack = stackRef.current
    const curPos = posRef.current
    const activeHash = stack[curPos]?.hash ?? href(parse(location.hash))
    const activeRoute = parse(activeHash)

    // Find the nearest valid prior entry on the stack.
    let targetIdx = curPos - 1
    while (targetIdx >= 0) {
      const candidate = stack[targetIdx]!
      if (candidate.hash !== activeHash && isValidBackDestination(ws, candidate.hash)) break
      targetIdx--
    }

    if (targetIdx >= 0) {
      const target = stack[targetIdx]!
      const steps = curPos - targetIdx
      const curEntry = stack[curPos]!
      // Pop 1 step via browser history when directly behind us and no rapid back is in flight.
      const canUseBrowserBack = steps === 1 && curEntry.browserPushed && !pendingBackRef.current

      posRef.current = targetIdx
      stackRef.current = stack.slice(0, targetIdx + 1)
      lastDirRef.current = 'back'
      pendingBackRef.current = { expectedHash: target.hash }
      redraw(n => n + 1)

      if (canUseBrowserBack) {
        window.history.back()
      } else {
        pendingBackRef.current = null
        replaceHashSilently(target.hash)
      }
      return
    }

    // Empty stack (e.g. cold launch into a deep link or settings detail): deterministic fallback.
    const fb = fallbackHashFor(ws, activeRoute)
    if (fb === activeHash) return
    stackRef.current = [{ hash: fb, browserPushed: false }]
    posRef.current = 0
    lastDirRef.current = 'back'
    pendingBackRef.current = null
    redraw(n => n + 1)
    replaceHashSilently(fb)
  }, [ws])

  const canBack = posRef.current > 0 || (route.name !== 'home' && !isPrimaryDockRoot(route))

  return {
    canBack,
    back,
    isBackTransition: lastDirRef.current === 'back',
    depth: posRef.current + 1,
  }
}
