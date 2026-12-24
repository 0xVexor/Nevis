import type { PageRow } from '@nevis/core'
import type { Workspace } from '../workspace'

/** Immutable snapshot of a single trashed root and its entire subtree when confirmation opens. */
export interface TrashRootSnapshot {
  rootId: string
  /** Sorted deterministic IDs in this root's subtree at capture time (includes rootId). */
  subtreeIds: readonly string[]
  /** Parent ID of every node in subtreeIds at capture time (detects moves/reparenting). */
  parents: Readonly<Record<string, string>>
  /** Trashed flag of every node in subtreeIds at capture time (detects child restore/re-trash). */
  trashedState: Readonly<Record<string, boolean>>
}

/** Immutable snapshot of the confirmed permanent-deletion scope captured when confirmation opens. */
export interface TrashPurgeSnapshot {
  kind: 'single' | 'empty'
  /** Exact roots intended to be permanently deleted. */
  roots: readonly TrashRootSnapshot[]
  /** Sorted IDs of all `ws.tree.trash` roots at capture time (detects newly trashed items). */
  allTrashRootIds: readonly string[]
  /** Trashed roots intentionally excluded by caller policy (e.g., PWA Board/Database protection). */
  protectedRootIds: readonly string[]
}

export type TrashValidationFailure =
  | 'root-not-trashed'
  | 'subtree-changed'
  | 'trash-changed'
  | 'protected-content'

export interface TrashValidationResult {
  valid: boolean
  reason?: TrashValidationFailure
  changedRootId?: string
}

export interface TrashPurgeExecutionResult {
  status: 'purged' | 'changed' | 'partial-changed' | 'blocked' | 'busy' | 'error'
  purgedRootIds: string[]
  skippedRootIds: string[]
  protectedRootIds: string[]
  reason?: TrashValidationFailure
}

const activeTrashPurges = new WeakSet<Workspace>()

/** Collects `rootId` and every descendant ID using the exact parent -> children graph of `Workspace.purge()`. */
export function collectPageSubtreeIds(pages: readonly PageRow[], rootId: string): string[] {
  const kids = new Map<string, string[]>()
  for (const p of pages) {
    const parent = p.parent ?? ''
    const list = kids.get(parent)
    if (list) list.push(p.id)
    else kids.set(parent, [p.id])
  }
  const all: string[] = []
  const visited = new Set<string>()
  const walk = (id: string, depth: number) => {
    if (visited.has(id)) return
    visited.add(id)
    all.push(id)
    if (depth >= 200) return
    for (const child of kids.get(id) ?? []) walk(child, depth + 1)
  }
  walk(rootId, 0)
  return all
}

/** Captures an immutable subtree snapshot for a currently trashed root page, or null if not trashed. */
export function captureTrashRootSnapshot(ws: Workspace, rootId: string): TrashRootSnapshot | null {
  const byId = new Map(ws.data.pages.map(p => [p.id, p]))
  const root = byId.get(rootId)
  if (!root || !root.trashed) return null

  const subtreeIds = collectPageSubtreeIds(ws.data.pages, rootId).sort()
  const parents: Record<string, string> = {}
  const trashedState: Record<string, boolean> = {}
  for (const id of subtreeIds) {
    const row = byId.get(id)
    if (!row) continue
    parents[id] = row.parent ?? ''
    trashedState[id] = Boolean(row.trashed)
  }

  return { rootId, subtreeIds, parents, trashedState }
}

/** Captures confirmation scope for permanently deleting a single trashed item. */
export function captureSingleTrashPurgeSnapshot(
  ws: Workspace,
  rootId: string,
  unsupportedIds?: ReadonlySet<string>,
): { ok: true; snapshot: TrashPurgeSnapshot } | { ok: false; reason: 'root-not-trashed' | 'protected-content' } {
  const rootSnap = captureTrashRootSnapshot(ws, rootId)
  if (!rootSnap) return { ok: false, reason: 'root-not-trashed' }
  if (unsupportedIds && rootSnap.subtreeIds.some(id => unsupportedIds.has(id))) {
    return { ok: false, reason: 'protected-content' }
  }
  return {
    ok: true,
    snapshot: {
      kind: 'single',
      roots: [rootSnap],
      allTrashRootIds: ws.tree.trash.map(p => p.id).sort(),
      protectedRootIds: [],
    },
  }
}

/** Captures confirmation scope for Emptying Trash, separating safe roots from policy-protected roots. */
export function captureEmptyTrashPurgeSnapshot(
  ws: Workspace,
  unsupportedIds?: ReadonlySet<string>,
): TrashPurgeSnapshot {
  const allTrashRootIds = ws.tree.trash.map(p => p.id).sort()
  const roots: TrashRootSnapshot[] = []
  const protectedRootIds: string[] = []

  for (const root of ws.tree.trash) {
    const snap = captureTrashRootSnapshot(ws, root.id)
    if (!snap) continue
    if (unsupportedIds && snap.subtreeIds.some(id => unsupportedIds.has(id))) {
      protectedRootIds.push(root.id)
    } else {
      roots.push(snap)
    }
  }

  return {
    kind: 'empty',
    roots,
    allTrashRootIds,
    protectedRootIds,
  }
}

/** Revalidates a single captured root snapshot against the workspace's current state. */
export function validateTrashRootSnapshot(
  ws: Workspace,
  expected: TrashRootSnapshot,
  unsupportedIds?: ReadonlySet<string>,
): TrashValidationResult {
  const byId = new Map(ws.data.pages.map(p => [p.id, p]))
  const root = byId.get(expected.rootId)
  if (!root || !root.trashed) {
    return { valid: false, reason: 'root-not-trashed', changedRootId: expected.rootId }
  }

  const currentSubtree = collectPageSubtreeIds(ws.data.pages, expected.rootId).sort()
  if (unsupportedIds && currentSubtree.some(id => unsupportedIds.has(id))) {
    return { valid: false, reason: 'protected-content', changedRootId: expected.rootId }
  }
  if (
    currentSubtree.length !== expected.subtreeIds.length ||
    currentSubtree.some((id, idx) => id !== expected.subtreeIds[idx])
  ) {
    return { valid: false, reason: 'subtree-changed', changedRootId: expected.rootId }
  }
  for (const id of currentSubtree) {
    const row = byId.get(id)
    if (!row || (row.parent ?? '') !== expected.parents[id] || Boolean(row.trashed) !== expected.trashedState[id]) {
      return { valid: false, reason: 'subtree-changed', changedRootId: expected.rootId }
    }
  }
  return { valid: true }
}

/** Revalidates a captured confirmation snapshot against the workspace's current state. */
export function validateTrashPurgeSnapshot(
  ws: Workspace,
  snapshot: TrashPurgeSnapshot,
  unsupportedIds?: ReadonlySet<string>,
): TrashValidationResult {
  if (snapshot.roots.length === 0) {
    return { valid: false, reason: 'trash-changed' }
  }

  if (snapshot.kind === 'empty') {
    const capturedTrash = new Set(snapshot.allTrashRootIds)
    for (const root of ws.tree.trash) {
      if (!capturedTrash.has(root.id)) {
        return { valid: false, reason: 'trash-changed', changedRootId: root.id }
      }
    }
  }

  for (const rootSnap of snapshot.roots) {
    const res = validateTrashRootSnapshot(ws, rootSnap, unsupportedIds)
    if (!res.valid) return res
  }

  return { valid: true }
}

/**
 * Executes a previously confirmed trash purge safely:
 * - Guards against rapid duplicate confirmation clicks per workspace.
 * - Reloads workspace state from storage before validating the captured snapshot.
 * - Refuses to purge restored items, newly trashed items, or subtrees whose descendants changed.
 * - Revalidates each target sequentially during batch Empty Trash operations.
 * - Passes expected subtree invariants into `ws.purge()` to narrow TOCTOU races.
 */
export async function executeValidatedTrashPurge(
  ws: Workspace,
  snapshot: TrashPurgeSnapshot,
  getUnsupportedIds?: (ws: Workspace) => ReadonlySet<string>,
): Promise<TrashPurgeExecutionResult> {
  if (activeTrashPurges.has(ws)) {
    return {
      status: 'busy',
      purgedRootIds: [],
      skippedRootIds: [],
      protectedRootIds: [...snapshot.protectedRootIds],
    }
  }
  activeTrashPurges.add(ws)

  const purgedRootIds: string[] = []
  const skippedRootIds: string[] = []

  try {
    if (typeof ws.reload === 'function') await ws.reload()
    const initial = validateTrashPurgeSnapshot(ws, snapshot, getUnsupportedIds?.(ws))
    if (!initial.valid) {
      return {
        status: initial.reason === 'protected-content' ? 'blocked' : 'changed',
        purgedRootIds,
        skippedRootIds: snapshot.roots.map(r => r.rootId),
        protectedRootIds: [...snapshot.protectedRootIds],
        reason: initial.reason,
      }
    }

    let midBatchReason: TrashValidationFailure | undefined
    const capturedTrash = new Set(snapshot.allTrashRootIds)

    for (let i = 0; i < snapshot.roots.length; i++) {
      const rootSnap = snapshot.roots[i]!
      if (i > 0) {
        const stepCheck = validateTrashRootSnapshot(ws, rootSnap, getUnsupportedIds?.(ws))
        if (!stepCheck.valid) {
          midBatchReason = stepCheck.reason
          skippedRootIds.push(rootSnap.rootId)
          continue
        }
        if (snapshot.kind === 'empty' && ws.tree.trash.some(r => !capturedTrash.has(r.id))) {
          midBatchReason = 'trash-changed'
          skippedRootIds.push(...snapshot.roots.slice(i).map(r => r.rootId))
          break
        }
      }

      const purged = await ws.purge(rootSnap.rootId, {
        requireTrashed: true,
        expectedSubtree: rootSnap.subtreeIds,
        expectedParents: rootSnap.parents,
        expectedTrashed: rootSnap.trashedState,
      })
      if (purged === false) {
        midBatchReason = 'subtree-changed'
        skippedRootIds.push(rootSnap.rootId)
        continue
      }
      purgedRootIds.push(rootSnap.rootId)
    }

    if (skippedRootIds.length > 0) {
      return {
        status: purgedRootIds.length > 0
          ? 'partial-changed'
          : (midBatchReason === 'protected-content' ? 'blocked' : 'changed'),
        purgedRootIds,
        skippedRootIds,
        protectedRootIds: [...snapshot.protectedRootIds],
        reason: midBatchReason,
      }
    }

    return {
      status: 'purged',
      purgedRootIds,
      skippedRootIds,
      protectedRootIds: [...snapshot.protectedRootIds],
    }
  } catch {
    return {
      status: 'error',
      purgedRootIds,
      skippedRootIds: snapshot.roots.map(r => r.rootId).filter(id => !purgedRootIds.includes(id)),
      protectedRootIds: [...snapshot.protectedRootIds],
    }
  } finally {
    activeTrashPurges.delete(ws)
  }
}
