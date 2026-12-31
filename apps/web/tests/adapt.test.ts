import { describe, expect, it } from 'vitest'
import { projectWorkspacePages, projectWorkspaceTasks } from '../src/shell/adapt'
import type { Workspace } from '../src/workspace'

function mockWorkspace(): Workspace {
  const settings: Record<string, unknown> = {
    inbox: 'p-inbox',
    'folder:p-folder': true,
    'list:p-todo': true,
    'board:p-board': true,
  }
  return {
    data: {
      pages: [
        { id: 'p-inbox', parent: '', title: 'Inbox', sortKey: 'a0', createdAt: 10, trashed: false, type: 'page', kind: 'doc' },
        { id: 'p-second', parent: '', title: 'Second', sortKey: 'a2', createdAt: 300, trashed: false, type: 'page', kind: 'doc' },
        { id: 'p-folder', parent: '', title: 'Folder', sortKey: 'a1', createdAt: 100, trashed: false, type: 'page', kind: 'doc' },
        { id: 'p-todo', parent: 'p-folder', title: 'List', sortKey: 'a0', createdAt: 150, trashed: false, type: 'page', kind: 'doc' },
        { id: 'p-board', parent: '', title: 'Board', sortKey: 'a3', createdAt: 400, trashed: true, trashedAt: 500, type: 'page', kind: 'doc' },
        { id: 'p-db', parent: '', title: 'Database', sortKey: 'a4', createdAt: 425, trashed: false, type: 'database' },
        { id: 'p-under-board', parent: 'p-board', title: 'Under the trashed board', sortKey: 'a0', createdAt: 450, trashed: false, type: 'page', kind: 'doc' },
      ],
      tags: [{ id: 't1', name: 'architecture' }],
      pageTags: new Map([['p-second', ['t1']]]),
      settings,
      databases: new Map(),
    },
    isFolder: (id: string) => settings[`folder:${id}`] === true,
    isTodoList: (id: string) => settings[`list:${id}`] === true,
    isBoard: (id: string) => settings[`board:${id}`] === true,
    search: {
      cards: () => [{ pageId: 'p-second' }],
      excerptOf: (id: string) => (id === 'p-second' ? 'Clean architecture notes' : ''),
      wordsOf: (id: string) => (id === 'p-second' ? 3 : 0),
      touchedAt: (id: string) => (id === 'p-second' ? 350 : 0),
      tasks: () => [
        { page: 'p-second', task: { text: 'Later page task', checked: false, blockId: 'b2' } },
        { page: 'p-todo', task: { text: 'First task', checked: true, blockId: 'b1' } },
        { page: 'p-todo', task: { text: 'Second task', checked: false, blockId: 'b3' } },
      ],
    },
  } as unknown as Workspace
}

describe('workspace shell view-model projections (adapt)', () => {
  it('projects sibling sort ranks, special kinds, tags, trash timestamps and hides Inbox by default', () => {
    const ws = mockWorkspace()
    const visible = projectWorkspacePages(ws)
    expect(visible.map(p => p.id)).toEqual(['p-second', 'p-folder', 'p-todo', 'p-board', 'p-db'])

    const folder = visible.find(p => p.id === 'p-folder')!
    const second = visible.find(p => p.id === 'p-second')!
    const todo = visible.find(p => p.id === 'p-todo')!
    const board = visible.find(p => p.id === 'p-board')!

    expect(folder.kind).toBe('folder')
    expect(folder.sort).toBe(1) // p-inbox is rank 0 among root pages, p-folder (a1) is rank 1, p-second (a2) is rank 2
    expect(second.kind).toBe('deck')
    expect(visible.find(p => p.id === 'p-db')?.kind).toBe('database')
    expect(second.sort).toBe(2)
    expect(second.tags).toEqual(['architecture'])
    expect(second.updatedAt).toBe(350)
    expect(todo.kind).toBe('todo')
    expect(todo.parentId).toBe('p-folder')
    expect(board.kind).toBe('board')
    expect(board.deletedAt).toBe(500)

    const withInbox = projectWorkspacePages(ws, false)
    expect(withInbox.some(p => p.id === 'p-inbox')).toBe(true)
  })

  it('leaves out a page that is not trashed itself but sits under a trashed page (Home, All pages, Files must not show it)', () => {
    const ids = projectWorkspacePages(mockWorkspace()).map(p => p.id)
    expect(ids).not.toContain('p-under-board')
    expect(ids, 'the trashed page itself stays, for the trash screen').toContain('p-board')
  })

  it('orders projected tasks deterministically by page creation time and task index regardless of worker order', () => {
    const tasks = projectWorkspaceTasks(mockWorkspace())
    expect(tasks).toEqual([
      { pageId: 'p-todo', index: 0, text: 'First task', checked: true, depth: 0 },
      { pageId: 'p-todo', index: 1, text: 'Second task', checked: false, depth: 0 },
      { pageId: 'p-second', index: 0, text: 'Later page task', checked: false, depth: 0 },
    ])
  })
})
