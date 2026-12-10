import { project } from '@nevis/schema'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import {
  appendDocTask,
  collectDocTasks,
  extractDocPreview,
  removeDocTask,
  setDocTaskChecked,
} from '../src'

describe('shared Yjs document task & preview operations (docTasks)', () => {
  it('appends tasks into a single trailing taskList, toggles by blockId or ordinal, and removes cleanly', () => {
    const doc = new Y.Doc()
    const id1 = appendDocTask(doc, 'معماری تمیز', 'task-1')
    const id2 = appendDocTask(doc, 'تست واحد', 'task-2')
    expect(id1).toBe('task-1')
    expect(id2).toBe('task-2')

    // Both tasks share the single trailing taskList
    expect(doc.getXmlFragment('body').length).toBe(1)

    let projected = project(doc)
    expect(collectDocTasks(projected)).toEqual([
      { blockId: 'task-1', text: 'معماری تمیز', checked: false },
      { blockId: 'task-2', text: 'تست واحد', checked: false },
    ])
    expect(extractDocPreview(projected)).toContain('معماری تمیز')

    // Toggle by blockId
    expect(setDocTaskChecked(doc, { blockId: 'task-1' }, true)).toBe(true)
    // Toggle by ordinal fallback when blockId is omitted
    expect(setDocTaskChecked(doc, { ordinal: 1 }, true)).toBe(true)

    projected = project(doc)
    expect(collectDocTasks(projected).map(t => t.checked)).toEqual([true, true])

    // Remove first task by blockId
    expect(removeDocTask(doc, { blockId: 'task-1' })).toBe(true)
    expect(collectDocTasks(project(doc))).toEqual([
      { blockId: 'task-2', text: 'تست واحد', checked: true },
    ])
    doc.destroy()
  })
})
