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

interface WorkspacePolicyIndex {
  databaseIds: ReadonlySet<string>
  boardIds: ReadonlySet<string>
  unsupportedIds: ReadonlySet<string>
  childrenByParent: ReadonlyMap<string, readonly string[]>
}

const policyIndexCache = new WeakMap<Workspace['data'], WorkspacePolicyIndex>()

/**
 * Builds and caches O(1) classification sets and the parent -> children adjacency map
 * once per immutable `ws.data` snapshot, avoiding repeated linear scans across large workspaces.
 */
function getWorkspacePolicyIndex(ws: Workspace): WorkspacePolicyIndex {
  const cached = policyIndexCache.get(ws.data)
  if (cached) return cached

  const databaseIds = new Set<string>()
  const boardIds = new Set<string>()
  const childrenByParent = new Map<string, string[]>()

  if (ws.data.databases) {
    for (const id of ws.data.databases.keys()) databaseIds.add(id)
  }
  if (ws.data.settings) {
    for (const [key, value] of Object.entries(ws.data.settings)) {
      if (value === true && key.startsWith('board:')) {
        boardIds.add(key.slice('board:'.length))
      }
    }
  }
  for (const p of ws.data.pages) {
    if (p.type === 'database') databaseIds.add(p.id)
    if (ws.isBoard(p.id)) boardIds.add(p.id)
    const parent = p.parent ?? ''
    const kids = childrenByParent.get(parent)
    if (kids) kids.push(p.id)
    else childrenByParent.set(parent, [p.id])
  }

  const unsupportedIds = new Set<string>()
  if (!PWA_FEATURES.databases) for (const id of databaseIds) unsupportedIds.add(id)
  if (!PWA_FEATURES.boards) for (const id of boardIds) unsupportedIds.add(id)

  const index: WorkspacePolicyIndex = { databaseIds, boardIds, unsupportedIds, childrenByParent }
  policyIndexCache.set(ws.data, index)
  return index
}

/** O(1)-lookup set of all Board and Database IDs unavailable in the installed PWA. */
export function getPwaUnsupportedIds(ws: Workspace): ReadonlySet<string> {
  return getWorkspacePolicyIndex(ws).unsupportedIds
}

/** True when a workspace page id represents a Board or Database unavailable in PWA (O(1) per lookup). */
export function isPwaUnsupportedId(ws: Workspace, id: string): boolean {
  return getWorkspacePolicyIndex(ws).unsupportedIds.has(id)
}

/** True when a projected UI Page represents a feature unavailable in the installed PWA. */
export function isPwaUnsupportedPage(page: Pick<Page, 'id' | 'kind' | 'database'>, ws?: Workspace): boolean {
  if (ws && getWorkspacePolicyIndex(ws).unsupportedIds.has(page.id)) return true
  if (!PWA_FEATURES.databases && page.database) return true
  if (!PWA_FEATURES.boards && page.kind === 'board') return true
  return false
}

/** True when a workspace page id represents a Board or Database unavailable in PWA. */
export function getPwaUnsupportedPageKind(ws: Workspace, id: string): 'board' | 'database' | null {
  const index = getWorkspacePolicyIndex(ws)
  if (!PWA_FEATURES.databases && index.databaseIds.has(id)) return 'database'
  if (!PWA_FEATURES.boards && index.boardIds.has(id)) return 'board'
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

/** Filters projected pages down to items supported in the installed PWA in O(N) time. */
export function filterPwaSupportedPages<T extends Pick<Page, 'id' | 'kind' | 'database'>>(
  pages: readonly T[],
  ws?: Workspace,
): T[] {
  const unsupportedIds = ws ? getWorkspacePolicyIndex(ws).unsupportedIds : null
  return pages.filter(p => {
    if (unsupportedIds?.has(p.id)) return false
    if (!PWA_FEATURES.databases && p.database) return false
    if (!PWA_FEATURES.boards && p.kind === 'board') return false
    return true
  })
}

/**
 * Collects `rootId` and all descendant IDs using the same parent -> child graph traversed
 * by `Workspace.purge()`, cycle-safe and bounded to depth 200.
 */
export function collectSubtreeIds(ws: Workspace, rootId: string): string[] {
  const { childrenByParent } = getWorkspacePolicyIndex(ws)
  const all: string[] = []
  const visited = new Set<string>()
  const walk = (id: string, depth: number) => {
    if (visited.has(id)) return
    visited.add(id)
    all.push(id)
    if (depth >= 200) return
    for (const child of childrenByParent.get(id) ?? []) walk(child, depth + 1)
  }
  walk(rootId, 0)
  return all
}

export interface PwaSafePurgePlan {
  allowed: boolean
  blockedIds: string[]
  subtreeIds: string[]
}

/**
 * Checks whether permanently deleting `targetId` from the installed PWA is safe.
 * Blocks when `targetId` itself or any descendant (live or trashed) is a hidden Board or Database.
 */
export function planPwaSafePurge(ws: Workspace, targetId: string): PwaSafePurgePlan {
  const { unsupportedIds } = getWorkspacePolicyIndex(ws)
  const subtreeIds = collectSubtreeIds(ws, targetId)
  const blockedIds = subtreeIds.filter(id => unsupportedIds.has(id))
  return {
    allowed: blockedIds.length === 0,
    blockedIds,
    subtreeIds,
  }
}

export interface PwaSafeEmptyTrashPlan {
  /** Trashed roots whose entire subtree contains only PWA-supported items. */
  safeRootIds: string[]
  /** Trashed roots that are hidden unsupported items or contain unsupported descendants. */
  protectedRootIds: string[]
  /** Trashed roots that are themselves hidden Boards or Databases. */
  hiddenUnsupportedRootIds: string[]
  /** Visible trashed roots blocked because they contain hidden Board or Database descendants. */
  protectedVisibleRootIds: string[]
}

/**
 * Partitions `ws.tree.trash` into roots that can be safely purged from PWA and roots
 * that must be preserved so hidden Boards, Databases, or unsupported descendants are
 * never permanently deleted by PWA trash actions.
 */
export function planPwaSafeEmptyTrash(ws: Workspace): PwaSafeEmptyTrashPlan {
  const { unsupportedIds } = getWorkspacePolicyIndex(ws)
  const safeRootIds: string[] = []
  const protectedRootIds: string[] = []
  const hiddenUnsupportedRootIds: string[] = []
  const protectedVisibleRootIds: string[] = []

  for (const root of ws.tree.trash) {
    const plan = planPwaSafePurge(ws, root.id)
    if (plan.allowed) {
      safeRootIds.push(root.id)
    } else {
      protectedRootIds.push(root.id)
      if (unsupportedIds.has(root.id)) hiddenUnsupportedRootIds.push(root.id)
      else protectedVisibleRootIds.push(root.id)
    }
  }

  return {
    safeRootIds,
    protectedRootIds,
    hiddenUnsupportedRootIds,
    protectedVisibleRootIds,
  }
}
