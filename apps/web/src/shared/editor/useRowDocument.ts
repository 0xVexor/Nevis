import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { setCell, titleProperty, type DocHandle } from '@nevis/core'
import { closeCommandPalette } from '../../editor/commandPalette'
import { createWorkspaceEditor } from '../../editor/createWorkspaceEditor'
import { usePageFind } from '../../editor/usePageFind'
import { t } from '../../i18n'
import type { Workspace } from '../../workspace'

export const ROW_KIND_ICON: Record<string, string> = {
  text: 'type',
  number: 'hash',
  date: 'calendar',
  select: 'list',
  multiSelect: 'list',
  relation: 'link',
  checkbox: 'check',
  url: 'link',
}

/**
 * Shared database row document lifecycle controller for WebRowPage and PwaRowPage.
 * Opens a single Yjs/TipTap editor instance for the row body, syncs the title property,
 * auto-resizes the title textarea, and provides page-find state.
 */
export function useRowDocument(ws: Workspace, dbId: string, id: string) {
  const db = ws.data.databases.get(dbId)
  const row = db?.rows.find(r => r.id === id && !r.trashed)
  const tp = db ? titleProperty(db.properties) : undefined
  const ready = !!(db && row && tp)

  const hostRef = useRef<HTMLDivElement>(null)
  const titleBoxRef = useRef<HTMLTextAreaElement>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [title, setTitle] = useState(row?.title ?? '')
  const { open: findOpen, bar: findBar } = usePageFind(editor)

  // Follow synced/remote title updates unless the user is currently typing in the title box.
  useEffect(() => {
    if (document.activeElement !== titleBoxRef.current) setTitle(row?.title ?? '')
  }, [id, row?.title])

  useLayoutEffect(() => {
    const input = titleBoxRef.current
    if (!input) return
    const resize = () => {
      input.style.height = 'auto'
      input.style.height = input.scrollHeight + 'px'
    }
    resize()
    let width = input.clientWidth
    const observer = new ResizeObserver(() => {
      if (width === input.clientWidth) return
      width = input.clientWidth
      resize()
    })
    observer.observe(input)
    return () => observer.disconnect()
  }, [ready, title])

  useEffect(() => {
    if (!ready) return
    let ed: Editor | null = null
    let handle: DocHandle | null = null
    let dead = false
    setEditor(null)
    void ws.openDoc(id).then(h => {
      if (dead) { void ws.closeDoc(id); return }
      handle = h
      if (h.needsUpdate || !hostRef.current) return
      ed = createWorkspaceEditor(ws, h.ydoc, hostRef.current)
      setEditor(ed)
    }).catch(() => {
      if (!dead) ws.notify(t('Could not complete the action. Please try again.'))
    })
    return () => {
      dead = true
      if (ed) { closeCommandPalette(ed); ed.destroy() }
      if (handle) void ws.closeDoc(id)
    }
  }, [ws, id, ready])

  const updateTitle = (raw: string) => {
    if (!row || !tp) return
    const v = raw.replace(/\n/g, ' ')
    setTitle(v)
    void ws.mutate([row.id], c => setCell(c, row.id, tp, v)).catch(() => ws.notify(t('Could not complete the action. Please try again.')))
  }

  const props = db ? db.properties.filter(p => !p.trashed && !p.isTitle) : []

  return {
    db,
    row,
    tp,
    ready,
    props,
    hostRef,
    titleBoxRef,
    editor,
    title,
    updateTitle,
    findOpen,
    findBar,
  }
}
