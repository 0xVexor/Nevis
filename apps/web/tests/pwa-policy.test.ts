import { describe, expect, it } from 'vitest'
import {
  collectSubtreeIds,
  filterPwaSupportedPages,
  getPwaUnsupportedIds,
  getPwaUnsupportedPageKind,
  getPwaUnsupportedRoute,
  isPwaUnsupportedId,
  isPwaUnsupportedPage,
  planPwaSafeEmptyTrash,
  planPwaSafePurge,
  PWA_FEATURES,
} from '../src/pwa/featurePolicy'
import type { Page } from '../src/shell/model'
import type { Workspace } from '../src/workspace'

const mkPage = (overrides: Partial<Page> = {}): Page => ({
  id: 'p1',
  parentId: null,
  title: 'Note',
  favorite: false,
  sort: 0,
  content: null,
  updatedAt: 1,
  deletedAt: null,
  ...overrides,
})

interface RawPageStub {
  id: string
  parent?: string
  type?: string
  title?: string
  trashed?: boolean
}

const mkWs = (opts?: {
  pages?: RawPageStub[]
  databaseIds?: string[]
  boardIds?: string[]
  trashRootIds?: string[]
}): Workspace => {
  const pages = (opts?.pages ?? [
    { id: 'note1', parent: '', type: 'page', title: 'Note' },
    { id: 'board1', parent: '', type: 'page', title: 'Board' },
    { id: 'db1', parent: '', type: 'database', title: 'Database' },
  ]).map(p => ({ parent: '', type: 'page', title: p.id, trashed: false, ...p }))
  const boardSet = new Set(opts?.boardIds ?? ['board1'])
  const dbIds = opts?.databaseIds ?? ['db1']
  const settings: Record<string, unknown> = {}
  for (const id of boardSet) settings[`board:${id}`] = true
  const byId = new Map(pages.map(p => [p.id, p]))
  const trash = (opts?.trashRootIds ?? []).map(id => byId.get(id)).filter((p): p is NonNullable<typeof p> => Boolean(p))
  return {
    data: {
      pages,
      databases: new Map(dbIds.map(id => [id, { id }])),
      settings,
    },
    tree: { trash },
    isBoard: (id: string) => boardSet.has(id),
  } as unknown as Workspace
}

describe('PWA feature availability policy', () => {
  it('disables Boards and Databases in installed PWA release', () => {
    expect(PWA_FEATURES.boards).toBe(false)
    expect(PWA_FEATURES.databases).toBe(false)
  })

  it('classifies Boards and Databases as unsupported even when projected Page.database is undefined', () => {
    const ws = mkWs({
      pages: [
        { id: 'n1', type: 'page', title: 'QA-Note-123' },
        { id: 'f1', type: 'page', title: 'Folder' },
        { id: 't1', type: 'page', title: 'Todo' },
        { id: 'b1', type: 'page', title: 'QA-Board-123' },
        { id: 'd1', type: 'database', title: 'QA-Database-123' },
        { id: 'd2', type: 'database', title: 'Unloaded-Database' },
      ],
      databaseIds: ['d1'],
      boardIds: ['b1'],
    })
    // Mirrors projectWorkspacePages(), which does NOT populate Page.database.
    const note = mkPage({ id: 'n1', title: 'QA-Note-123' })
    const folder = mkPage({ id: 'f1', kind: 'folder' })
    const todo = mkPage({ id: 't1', kind: 'todo' })
    const board = mkPage({ id: 'b1', kind: 'board', title: 'QA-Board-123' })
    const dbFromStore = mkPage({ id: 'd1', title: 'QA-Database-123' })
    const dbFromRowType = mkPage({ id: 'd2', title: 'Unloaded-Database' })

    expect(isPwaUnsupportedPage(note, ws)).toBe(false)
    expect(isPwaUnsupportedPage(folder, ws)).toBe(false)
    expect(isPwaUnsupportedPage(todo, ws)).toBe(false)
    expect(isPwaUnsupportedPage(board, ws)).toBe(true)
    expect(isPwaUnsupportedPage(dbFromStore, ws)).toBe(true)
    expect(isPwaUnsupportedPage(dbFromRowType, ws)).toBe(true)
    expect(isPwaUnsupportedId(ws, 'd1')).toBe(true)
    expect(isPwaUnsupportedId(ws, 'd2')).toBe(true)
    expect(isPwaUnsupportedId(ws, 'b1')).toBe(true)
    expect(isPwaUnsupportedId(ws, 'n1')).toBe(false)

    expect(filterPwaSupportedPages([note, folder, todo, board, dbFromStore, dbFromRowType], ws).map(p => p.id)).toEqual(['n1', 'f1', 't1'])
  })

  it('caches the O(1) unsupported ID index per immutable ws.data snapshot', () => {
    const ws = mkWs()
    const first = getPwaUnsupportedIds(ws)
    const second = getPwaUnsupportedIds(ws)
    expect(first).toBe(second)
    expect(first.has('board1')).toBe(true)
    expect(first.has('db1')).toBe(true)
    expect(first.has('note1')).toBe(false)

    const nextWs = mkWs({
      pages: [
        { id: 'note1', type: 'page' },
        { id: 'db2', type: 'database' },
      ],
      databaseIds: ['db2'],
      boardIds: [],
    })
    const third = getPwaUnsupportedIds(nextWs)
    expect(third).not.toBe(first)
    expect(third.has('db2')).toBe(true)
    expect(third.has('board1')).toBe(false)
  })

  it('routes direct Board, Database, and Row links to graceful unsupported kinds', () => {
    const ws = mkWs()
    expect(getPwaUnsupportedPageKind(ws, 'note1')).toBeNull()
    expect(getPwaUnsupportedPageKind(ws, 'board1')).toBe('board')
    expect(getPwaUnsupportedPageKind(ws, 'db1')).toBe('database')

    expect(getPwaUnsupportedRoute(ws, { name: 'home' })).toBeNull()
    expect(getPwaUnsupportedRoute(ws, { name: 'page', id: 'note1' })).toBeNull()
    expect(getPwaUnsupportedRoute(ws, { name: 'page', id: 'board1' })).toBe('board')
    expect(getPwaUnsupportedRoute(ws, { name: 'page', id: 'db1' })).toBe('database')
    expect(getPwaUnsupportedRoute(ws, { name: 'databases' })).toBe('databases-index')
    expect(getPwaUnsupportedRoute(ws, { name: 'row', db: 'db1', id: 'r1' })).toBe('database-row')
    expect(getPwaUnsupportedRoute(ws, { name: 'drawings' })).toBe('boards-index')
  })

  it('protects hidden Boards, Databases, and nested unsupported descendants during PWA trash planning', () => {
    const ws = mkWs({
      pages: [
        { id: 'safe-note', parent: '', type: 'page', trashed: true },
        { id: 'safe-folder', parent: '', type: 'page', trashed: true },
        { id: 'safe-child', parent: 'safe-folder', type: 'page', trashed: false },
        { id: 'hidden-board', parent: '', type: 'page', trashed: true },
        { id: 'hidden-db', parent: '', type: 'database', trashed: true },
        { id: 'parent-with-board', parent: '', type: 'page', trashed: true },
        { id: 'mid-folder', parent: 'parent-with-board', type: 'page', trashed: false },
        { id: 'deep-board', parent: 'mid-folder', type: 'page', trashed: false },
        { id: 'parent-with-db', parent: '', type: 'page', trashed: true },
        { id: 'nested-db', parent: 'parent-with-db', type: 'database', trashed: true },
      ],
      databaseIds: ['hidden-db', 'nested-db'],
      boardIds: ['hidden-board', 'deep-board'],
      trashRootIds: ['safe-note', 'safe-folder', 'hidden-board', 'hidden-db', 'parent-with-board', 'parent-with-db'],
    })

    expect(collectSubtreeIds(ws, 'parent-with-board')).toEqual(['parent-with-board', 'mid-folder', 'deep-board'])

    // Safe single-item purges allowed
    expect(planPwaSafePurge(ws, 'safe-note')).toEqual({ allowed: true, blockedIds: [], subtreeIds: ['safe-note'] })
    expect(planPwaSafePurge(ws, 'safe-folder')).toEqual({ allowed: true, blockedIds: [], subtreeIds: ['safe-folder', 'safe-child'] })

    // Direct hidden items and parents containing nested hidden descendants are blocked
    expect(planPwaSafePurge(ws, 'hidden-board').allowed).toBe(false)
    expect(planPwaSafePurge(ws, 'hidden-db').allowed).toBe(false)
    expect(planPwaSafePurge(ws, 'parent-with-board')).toEqual({
      allowed: false,
      blockedIds: ['deep-board'],
      subtreeIds: ['parent-with-board', 'mid-folder', 'deep-board'],
    })
    expect(planPwaSafePurge(ws, 'parent-with-db')).toEqual({
      allowed: false,
      blockedIds: ['nested-db'],
      subtreeIds: ['parent-with-db', 'nested-db'],
    })

    // Mixed Empty Trash partitions safe roots away from hidden and protected roots
    const emptyPlan = planPwaSafeEmptyTrash(ws)
    expect(emptyPlan.safeRootIds).toEqual(['safe-note', 'safe-folder'])
    expect(emptyPlan.protectedRootIds).toEqual(['hidden-board', 'hidden-db', 'parent-with-board', 'parent-with-db'])
    expect(emptyPlan.hiddenUnsupportedRootIds).toEqual(['hidden-board', 'hidden-db'])
    expect(emptyPlan.protectedVisibleRootIds).toEqual(['parent-with-board', 'parent-with-db'])
  })

  it('handles parent cycles safely without infinite recursion', () => {
    const ws = mkWs({
      pages: [
        { id: 'a', parent: 'b', type: 'page', trashed: true },
        { id: 'b', parent: 'a', type: 'database', trashed: true },
      ],
      databaseIds: ['b'],
      boardIds: [],
      trashRootIds: ['a'],
    })
    expect(collectSubtreeIds(ws, 'a')).toEqual(['a', 'b'])
    expect(planPwaSafePurge(ws, 'a').allowed).toBe(false)
  })
})
