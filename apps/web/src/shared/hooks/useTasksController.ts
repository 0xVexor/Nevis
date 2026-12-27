import { useEffect, useMemo, useRef, useState } from 'react'
import { locale, t } from '../../i18n'
import { go } from '../../router'
import { projectWorkspacePages } from '../../shell/adapt'
import type { Page } from '../../shell/model'
import type { Workspace } from '../../workspace'

export type TaskSource = { kind: 'all' } | { kind: 'inbox' } | { kind: 'page'; id: string }
export type TaskStatusFilter = 'active' | 'done' | 'all'

export interface TaskItem {
  key: string
  text: string
  checked: boolean
  dir?: 'rtl' | 'ltr'
  page?: Page
  blockId: string
  pageId: string
  index: number
}

export const ALL_TASKS_SOURCE: TaskSource = { kind: 'all' }
const SETTLE_MS = 700

/**
 * Shared business logic controller for Tasks across Browser Web and Installed PWA.
 * Owns checklist derivation, inbox/page filtering, completion settling, task creation,
 * deletion, and new to-do list creation without duplicating persistence logic.
 */
export function useTasksController(
  ws: Workspace,
  initial?: { source?: TaskSource; status?: TaskStatusFilter },
) {
  const [source, setSource] = useState<TaskSource>(initial?.source ?? ALL_TASKS_SOURCE)
  const [status, setStatus] = useState<TaskStatusFilter>(initial?.status ?? 'all')
  const [settling, setSettling] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const addingRef = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const timersRef = useRef<Set<number>>(new Set())

  useEffect(() => () => {
    for (const id of timersRef.current) window.clearTimeout(id)
    timersRef.current.clear()
  }, [])

  const pages = useMemo(
    () => new Map(projectWorkspacePages(ws, false).map(p => [p.id, p])),
    [ws.data, ws.search.ready, ws.search.revision, ws.search.progress.done], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const raw = ws.search.tasks()
  const inboxId = ws.inboxId() ?? ''
  const pageIndexes = new Map<string, number>()
  const createdAt = new Map(ws.data.pages.map(page => [page.id, page.createdAt]))

  const items: TaskItem[] = raw
    .map(({ page: pageId, task }) => {
      const index = pageIndexes.get(pageId) ?? 0
      pageIndexes.set(pageId, index + 1)
      return {
        key: `${pageId}:${task.blockId || index}`,
        text: task.text,
        checked: task.checked,
        dir: task.dir,
        page: pages.get(pageId),
        blockId: task.blockId ?? '',
        pageId,
        index,
      }
    })
    .filter(item => item.text)
    .sort((a, b) => (createdAt.get(a.pageId) ?? 0) - (createdAt.get(b.pageId) ?? 0) || a.pageId.localeCompare(b.pageId) || a.index - b.index)

  const num = (n: number) => n.toLocaleString(locale())
  const counts = new Map<string, number>()
  for (const x of items) if (!x.checked) counts.set(x.pageId, (counts.get(x.pageId) ?? 0) + 1)

  const withTasks = [...new Set(items.map(x => x.pageId))]
    .filter(id => id !== inboxId)
    .map(id => pages.get(id))
    .filter((p): p is Page => !!p)
  const lists = [...pages.values()].filter(p => p.kind === 'todo' && !p.deletedAt)
  const sources = withTasks.filter(p => p.kind !== 'todo')
  const page = source.kind === 'page' ? pages.get(source.id) : undefined
  const current: TaskSource = source.kind === 'page' && !page ? ALL_TASKS_SOURCE : source
  const shown = items.filter(x => current.kind === 'all' || (current.kind === 'inbox' ? x.pageId === inboxId : x.pageId === current.id))

  const add = () => {
    const text = draft.trim()
    if (!text || addingRef.current) return
    addingRef.current = true
    const targetPromise = current.kind === 'page' ? Promise.resolve(current.id) : ws.ensureInbox()
    void targetPromise
      .then(id => ws.appendTask(id, text))
      .then(() => {
        setDraft(currentDraft => (currentDraft.trim() === text ? '' : currentDraft))
      })
      .catch(() => ws.notify(t('Could not complete the action. Please try again.')))
      .finally(() => { addingRef.current = false })
    inputRef.current?.focus()
  }

  const newList = () => {
    void ws.newTodoList(t('New list')).then(id => go({ name: 'page', id })).catch(() => ws.notify(t('Could not complete the action. Please try again.')))
  }

  const toggle = (x: TaskItem, next: boolean) => {
    if (next) {
      setSettling(s => [...s, x.key])
      const timerId = window.setTimeout(() => {
        timersRef.current.delete(timerId)
        setSettling(s => s.filter(k => k !== x.key))
      }, SETTLE_MS)
      timersRef.current.add(timerId)
    }
    void ws.setTaskChecked(x.pageId, x.blockId, next, x.index)
  }

  const removeTask = (x: TaskItem) => {
    void ws.removeTask(x.pageId, x.blockId)
  }

  const open = shown.filter(x => !x.checked || settling.includes(x.key))
  const done = shown.filter(x => x.checked && !settling.includes(x.key))
  const total = shown.length
  const doneCount = shown.filter(x => x.checked).length
  const pct = total ? Math.round((doneCount / total) * 100) : 0
  const allOpen = items.filter(x => !x.checked).length
  const title = current.kind === 'all' ? t('All tasks') : current.kind === 'inbox' ? t('Inbox') : page?.title || t('Untitled')

  return {
    source,
    setSource,
    status,
    setStatus,
    draft,
    setDraft,
    inputRef,
    inboxId,
    items,
    counts,
    lists,
    sources,
    page,
    current,
    shown,
    open,
    done,
    total,
    doneCount,
    pct,
    allOpen,
    title,
    num,
    add,
    newList,
    toggle,
    removeTask,
  }
}
