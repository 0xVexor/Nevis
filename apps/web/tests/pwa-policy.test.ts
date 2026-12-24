import { describe, expect, it } from 'vitest'
import {
  filterPwaSupportedPages,
  getPwaUnsupportedPageKind,
  getPwaUnsupportedRoute,
  isPwaUnsupportedPage,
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

const mkWs = (): Workspace => ({
  data: {
    pages: [
      { id: 'note1', type: 'page', title: 'Note' },
      { id: 'board1', type: 'page', title: 'Board' },
      { id: 'db1', type: 'database', title: 'Database' },
    ],
    databases: new Map([['db1', { id: 'db1' }]]),
  },
  isBoard: (id: string) => id === 'board1',
} as unknown as Workspace)

describe('PWA feature availability policy', () => {
  it('disables Boards and Databases in installed PWA release', () => {
    expect(PWA_FEATURES.boards).toBe(false)
    expect(PWA_FEATURES.databases).toBe(false)
  })

  it('classifies Boards and Databases as unsupported while keeping notes, folders, and todo lists supported', () => {
    const note = mkPage({ id: 'n1' })
    const folder = mkPage({ id: 'f1', kind: 'folder' })
    const todo = mkPage({ id: 't1', kind: 'todo' })
    const board = mkPage({ id: 'b1', kind: 'board' })
    const db = mkPage({ id: 'd1', database: { columns: [], rows: [], views: [] } as unknown as Page['database'] })

    expect(isPwaUnsupportedPage(note)).toBe(false)
    expect(isPwaUnsupportedPage(folder)).toBe(false)
    expect(isPwaUnsupportedPage(todo)).toBe(false)
    expect(isPwaUnsupportedPage(board)).toBe(true)
    expect(isPwaUnsupportedPage(db)).toBe(true)

    expect(filterPwaSupportedPages([note, folder, todo, board, db]).map(p => p.id)).toEqual(['n1', 'f1', 't1'])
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
})
