import type { Route } from '../router'
import type { Page } from '../shell/model'
import type { Workspace } from '../workspace'

/**
 * Centralized feature availability policy for the installed PWA release.
 *
 * Approved product decision:
 * - Boards and Databases are NOT offered in the installed PWA at any viewport size
 *   (compact, medium, or expanded).
 * - Ordinary notes, folders, to-do lists, tasks, flashcards, templates, graph,
 *   files, trash, and embedded Excalidraw drawing blocks inside notes remain supported.
 * - Existing Board and Database data is never deleted or excluded from sync;
 *   it remains fully functional in Browser Web and Tauri desktop environments.
 */
export const PWA_FEATURES = {
  boards: false,
  databases: false,
} as const

export type PwaUnsupportedKind =
  | 'board'
  | 'database'
  | 'database-row'
  | 'databases-index'
  | 'boards-index'

/** True when a projected UI Page represents a feature unavailable in the installed PWA. */
export function isPwaUnsupportedPage(page: Pick<Page, 'kind' | 'database'>): boolean {
  if (!PWA_FEATURES.databases && page.database) return true
  if (!PWA_FEATURES.boards && page.kind === 'board') return true
  return false
}

/** True when a workspace page id represents a Board or Database unavailable in PWA. */
export function getPwaUnsupportedPageKind(ws: Workspace, id: string): 'board' | 'database' | null {
  if (!PWA_FEATURES.databases) {
    const raw = ws.data.pages.find(p => p.id === id)
    if (raw?.type === 'database' || ws.data.databases.has(id)) return 'database'
  }
  if (!PWA_FEATURES.boards && ws.isBoard(id)) return 'board'
  return null
}

/** Returns the unsupported feature kind when a direct route targets Board/Database content in PWA. */
export function getPwaUnsupportedRoute(ws: Workspace, route: Route): PwaUnsupportedKind | null {
  if (!PWA_FEATURES.databases) {
    if (route.name === 'databases') return 'databases-index'
    if (route.name === 'row') return 'database-row'
  }
  if (!PWA_FEATURES.boards && route.name === 'drawings') {
    return 'boards-index'
  }
  if (route.name === 'page') {
    return getPwaUnsupportedPageKind(ws, route.id)
  }
  return null
}

/** Filters projected pages down to items supported in the installed PWA. */
export function filterPwaSupportedPages<T extends Pick<Page, 'kind' | 'database'>>(pages: readonly T[]): T[] {
  return pages.filter(p => !isPwaUnsupportedPage(p))
}
