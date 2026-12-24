import { describe, expect, it } from 'vitest'
import type { PageRow } from '@nevis/core'
import {
  captureEmptyTrashPurgeSnapshot,
  captureSingleTrashPurgeSnapshot,
  executeValidatedTrashPurge,
} from '../src/shared/trashPurge'
import { getPwaUnsupportedIds } from '../src/pwa/featurePolicy'
import type { Workspace } from '../src/workspace'

interface RowInput {
  id: string
  parent?: string
  trashed?: boolean
  type?: 'page' | 'database'
  title?: string
}

function createMockWorkspace(
  initialPages: RowInput[],
  opts?: {
    databaseIds?: string[]
    boardIds?: string[]
    onBeforePurge?: (id: string, mutate: (fn: (rows: PageRow[]) => void) => void) => void | Promise<void>
    failOnPurgeId?: string
  },
) {
  const boardSet = new Set(opts?.boardIds ?? [])
  const dbIds = new Set(opts?.databaseIds ?? [])
  let rows: PageRow[] = initialPages.map((p, i) => ({
    id: p.id,
    title: p.title ?? p.id,
    parent: p.parent ?? '',
    sortKey: String(i),
    trashed: Boolean(p.trashed),
    trashedAt: p.trashed ? 1000 + i : undefined,
    kind: '',
    createdAt: 1000 + i,
    parentHlc: '',
    type: p.type ?? 'page',
  }))

  const purgedCalls: string[] = []
  const settings: Record<string, unknown> = {}
  for (const id of boardSet) settings[`board:${id}`] = true

  const rebuildData = () => {
    const dbs = new Map<string, { id: string }>()
    for (const id of dbIds) dbs.set(id, { id })
    return {
      pages: rows.map(r => ({ ...r })),
      databases: dbs,
      settings: { ...settings },
    }
  }
  const rebuildTree = () => ({
    trash: rows.filter(r => r.trashed).map(r => ({ ...r })),
  })

  const ws = {
    data: rebuildData(),
    tree: rebuildTree(),
    isBoard: (id: string) => boardSet.has(id),
    reload: async () => {
      ws.data = rebuildData()
      ws.tree = rebuildTree()
    },
    purge: async (
      id: string,
      purgeOpts?: {
        requireTrashed?: boolean
        expectedSubtree?: readonly string[]
        expectedParents?: Readonly<Record<string, string>>
        expectedTrashed?: Readonly<Record<string, boolean>>
      },
    ): Promise<boolean> => {
      if (opts?.failOnPurgeId === id) throw new Error('Simulated storage failure')
      if (opts?.onBeforePurge) {
        await opts.onBeforePurge(id, fn => {
          fn(rows)
          ws.data = rebuildData()
          ws.tree = rebuildTree()
        })
      }
      const byId = new Map(rows.map(r => [r.id, r]))
      const root = byId.get(id)
      if (purgeOpts?.requireTrashed && (!root || !root.trashed)) {
        await ws.reload()
        return false
      }
      const kids = new Map<string, string[]>()
      for (const r of rows) {
        const list = kids.get(r.parent) ?? []
        list.push(r.id)
        kids.set(r.parent, list)
      }
      const subtree: string[] = []
      const seen = new Set<string>()
      const walk = (cur: string) => {
        if (seen.has(cur)) return
        seen.add(cur)
        subtree.push(cur)
        for (const c of kids.get(cur) ?? []) walk(c)
      }
      walk(id)
      if (purgeOpts?.expectedSubtree) {
        const sorted = [...subtree].sort()
        if (
          sorted.length !== purgeOpts.expectedSubtree.length ||
          sorted.some((x, idx) => x !== purgeOpts.expectedSubtree![idx])
        ) {
          await ws.reload()
          return false
        }
      }
      purgedCalls.push(id)
      const drop = new Set(subtree)
      rows = rows.filter(r => !drop.has(r.id))
      await ws.reload()
      return true
    },
  }

  const mutate = (fn: (current: PageRow[]) => void) => {
    fn(rows)
    ws.data = rebuildData()
    ws.tree = rebuildTree()
  }

  return {
    ws: ws as unknown as Workspace,
    purgedCalls,
    mutate,
    remainingIds: () => rows.map(r => r.id),
    getRow: (id: string) => rows.find(r => r.id === id),
    addBoard: (id: string) => {
      boardSet.add(id)
      settings[`board:${id}`] = true
      ws.data = rebuildData()
      ws.tree = rebuildTree()
    },
  }
}

describe('Snapshot-validated trash permanent deletion concurrency', () => {
  it('Scenario A: never purges a note restored while its deletion confirmation is open', async () => {
    const mock = createMockWorkspace([
      { id: 'note1', trashed: true },
      { id: 'unaffected', trashed: false },
    ])
    const captured = captureSingleTrashPurgeSnapshot(mock.ws, 'note1', getPwaUnsupportedIds(mock.ws))
    expect(captured.ok).toBe(true)
    if (!captured.ok) return

    // Another session restores note1 before the user clicks confirm
    mock.mutate(rows => { rows.find(r => r.id === 'note1')!.trashed = false })

    const res = await executeValidatedTrashPurge(mock.ws, captured.snapshot, getPwaUnsupportedIds)
    expect(res.status).toBe('changed')
    expect(res.reason).toBe('root-not-trashed')
    expect(mock.purgedCalls).toEqual([])
    expect(mock.getRow('note1')?.trashed).toBe(false)
    expect(mock.getRow('unaffected')).toBeTruthy()
  })

  it('Scenario B: cancels Empty Trash and protects newly trashed items added while confirmation is open', async () => {
    const mock = createMockWorkspace([
      { id: 'old-trash', trashed: true },
      { id: 'live-note', trashed: false },
    ])
    const snapshot = captureEmptyTrashPurgeSnapshot(mock.ws, getPwaUnsupportedIds(mock.ws))
    expect(snapshot.roots.map(r => r.rootId)).toEqual(['old-trash'])

    // A second note enters trash before the user confirms
    mock.mutate(rows => { rows.find(r => r.id === 'live-note')!.trashed = true })

    const res = await executeValidatedTrashPurge(mock.ws, snapshot, getPwaUnsupportedIds)
    expect(res.status).toBe('changed')
    expect(res.reason).toBe('trash-changed')
    expect(mock.purgedCalls).toEqual([])
    expect(mock.remainingIds()).toEqual(['old-trash', 'live-note'])
  })

  it('aborts deletion when a new descendant is moved into a pending deletion subtree', async () => {
    const mock = createMockWorkspace([
      { id: 'folder', trashed: true },
      { id: 'child1', parent: 'folder', trashed: false },
      { id: 'moved-in', parent: '', trashed: false },
    ])
    const captured = captureSingleTrashPurgeSnapshot(mock.ws, 'folder', getPwaUnsupportedIds(mock.ws))
    expect(captured.ok).toBe(true)
    if (!captured.ok) return

    // Another device moves 'moved-in' under 'folder' before confirmation
    mock.mutate(rows => { rows.find(r => r.id === 'moved-in')!.parent = 'folder' })

    const res = await executeValidatedTrashPurge(mock.ws, captured.snapshot, getPwaUnsupportedIds)
    expect(res.status).toBe('changed')
    expect(res.reason).toBe('subtree-changed')
    expect(mock.purgedCalls).toEqual([])
    expect(mock.remainingIds()).toEqual(['folder', 'child1', 'moved-in'])
  })

  it('blocks deletion when a hidden Board or Database is moved into a pending deletion subtree in PWA', async () => {
    const mock = createMockWorkspace(
      [
        { id: 'folder', trashed: true },
        { id: 'board1', parent: '', trashed: false },
      ],
      { boardIds: ['board1'] },
    )
    const captured = captureSingleTrashPurgeSnapshot(mock.ws, 'folder', getPwaUnsupportedIds(mock.ws))
    expect(captured.ok).toBe(true)
    if (!captured.ok) return

    // Sync moves hidden board1 under folder before user confirms
    mock.mutate(rows => { rows.find(r => r.id === 'board1')!.parent = 'folder' })

    const res = await executeValidatedTrashPurge(mock.ws, captured.snapshot, getPwaUnsupportedIds)
    expect(res.status).toBe('blocked')
    expect(res.reason).toBe('protected-content')
    expect(mock.purgedCalls).toEqual([])
    expect(mock.remainingIds()).toEqual(['folder', 'board1'])
  })

  it('aborts deletion when a child inside the pending subtree is restored or moved out during confirmation', async () => {
    const mock = createMockWorkspace([
      { id: 'folder', trashed: true },
      { id: 'child-trashed', parent: 'folder', trashed: true },
    ])
    const captured = captureSingleTrashPurgeSnapshot(mock.ws, 'folder', getPwaUnsupportedIds(mock.ws))
    expect(captured.ok).toBe(true)
    if (!captured.ok) return

    // Child's trashed state flips (restored) while confirmation is open
    mock.mutate(rows => { rows.find(r => r.id === 'child-trashed')!.trashed = false })

    const res = await executeValidatedTrashPurge(mock.ws, captured.snapshot, getPwaUnsupportedIds)
    expect(res.status).toBe('changed')
    expect(res.reason).toBe('subtree-changed')
    expect(mock.purgedCalls).toEqual([])
    expect(mock.remainingIds()).toEqual(['folder', 'child-trashed'])
  })

  it('revalidates every target mid-batch and protects items changed by sync during Empty Trash', async () => {
    const mock = createMockWorkspace(
      [
        { id: 'root-a', trashed: true },
        { id: 'root-b', trashed: true },
        { id: 'live-c', trashed: false },
      ],
      {
        onBeforePurge: (id, mutate) => {
          if (id === 'root-a') {
            // While root-a is purging, sync restores root-b!
            mutate(rows => {
              const b = rows.find(r => r.id === 'root-b')
              if (b) b.trashed = false
            })
          }
        },
      },
    )
    const snapshot = captureEmptyTrashPurgeSnapshot(mock.ws)
    expect(snapshot.roots.map(r => r.rootId)).toEqual(['root-a', 'root-b'])

    const res = await executeValidatedTrashPurge(mock.ws, snapshot)
    expect(res.status).toBe('partial-changed')
    expect(res.purgedRootIds).toEqual(['root-a'])
    expect(res.skippedRootIds).toEqual(['root-b'])
    expect(mock.purgedCalls).toEqual(['root-a'])
    expect(mock.remainingIds()).toEqual(['root-b', 'live-c'])
    expect(mock.getRow('root-b')?.trashed).toBe(false)
  })

  it('prevents duplicate execution on rapid simultaneous confirmation clicks', async () => {
    const mock = createMockWorkspace([
      { id: 'note1', trashed: true },
      { id: 'unaffected', trashed: false },
    ])
    const captured = captureSingleTrashPurgeSnapshot(mock.ws, 'note1')
    expect(captured.ok).toBe(true)
    if (!captured.ok) return

    const [first, second, third] = await Promise.all([
      executeValidatedTrashPurge(mock.ws, captured.snapshot),
      executeValidatedTrashPurge(mock.ws, captured.snapshot),
      executeValidatedTrashPurge(mock.ws, captured.snapshot),
    ])

    expect(first.status).toBe('purged')
    expect(second.status).toBe('busy')
    expect(third.status).toBe('busy')
    expect(mock.purgedCalls).toEqual(['note1'])
    expect(mock.remainingIds()).toEqual(['unaffected'])
  })

  it('handles storage errors safely, releases the execution lock, and keeps unaffected items intact', async () => {
    const mock = createMockWorkspace(
      [
        { id: 'note1', trashed: true },
        { id: 'note2', trashed: true },
        { id: 'live', trashed: false },
      ],
      { failOnPurgeId: 'note2' },
    )
    const snapshot = captureEmptyTrashPurgeSnapshot(mock.ws)
    const res = await executeValidatedTrashPurge(mock.ws, snapshot)

    expect(res.status).toBe('error')
    expect(res.purgedRootIds).toEqual(['note1'])
    expect(res.skippedRootIds).toEqual(['note2'])
    expect(mock.remainingIds()).toEqual(['note2', 'live'])

    // Lock was released in finally; a fresh confirmation can execute cleanly
    const retrySnap = captureSingleTrashPurgeSnapshot(mock.ws, 'note2')
    expect(retrySnap.ok).toBe(true)
    if (!retrySnap.ok) return
    const retry = await executeValidatedTrashPurge(mock.ws, retrySnap.snapshot)
    expect(retry.status).toBe('error') // still simulated error, NOT 'busy'
  })

  it('executes normal single permanent deletion and mixed PWA Empty Trash while preserving hidden Boards/Databases', async () => {
    const mock = createMockWorkspace(
      [
        { id: 'safe-1', trashed: true },
        { id: 'safe-2', trashed: true },
        { id: 'hidden-board', trashed: true },
        { id: 'hidden-db', type: 'database', trashed: true },
        { id: 'folder-with-db', trashed: true },
        { id: 'nested-db', parent: 'folder-with-db', type: 'database', trashed: false },
        { id: 'live-note', trashed: false },
      ],
      { boardIds: ['hidden-board'], databaseIds: ['hidden-db', 'nested-db'] },
    )

    const single = captureSingleTrashPurgeSnapshot(mock.ws, 'safe-1', getPwaUnsupportedIds(mock.ws))
    expect(single.ok).toBe(true)
    if (!single.ok) return
    const singleRes = await executeValidatedTrashPurge(mock.ws, single.snapshot, getPwaUnsupportedIds)
    expect(singleRes.status).toBe('purged')
    expect(singleRes.purgedRootIds).toEqual(['safe-1'])

    const empty = captureEmptyTrashPurgeSnapshot(mock.ws, getPwaUnsupportedIds(mock.ws))
    expect(empty.roots.map(r => r.rootId)).toEqual(['safe-2'])
    expect(empty.protectedRootIds).toEqual(['hidden-board', 'hidden-db', 'folder-with-db'])

    const emptyRes = await executeValidatedTrashPurge(mock.ws, empty, getPwaUnsupportedIds)
    expect(emptyRes.status).toBe('purged')
    expect(emptyRes.purgedRootIds).toEqual(['safe-2'])
    expect(emptyRes.protectedRootIds).toEqual(['hidden-board', 'hidden-db', 'folder-with-db'])
    expect(mock.remainingIds()).toEqual(['hidden-board', 'hidden-db', 'folder-with-db', 'nested-db', 'live-note'])
  })
})
