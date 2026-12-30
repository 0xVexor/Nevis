import { useEffect, useRef, useState } from 'react'
import { isDue } from '@nevis/core'
import { t } from '../../i18n'
import { useReminders } from '../../reminders'
import { go, useRoute, type Route } from '../../router'
import { matches } from '../../shortcutBindings'
import { getTemplates, templateDoc } from '../../shell/oldTemplates'
import { setCoverFiles } from '../../shell/coverFiles'
import type { Workspace, WsStatus } from '../../workspace'

export interface WorkspaceController {
  route: Route
  selected: string
  page: ReturnType<Workspace['tree']['byId']['get']> extends infer T ? T extends { page: infer P } ? P | undefined : undefined : never
  status: WsStatus | null
  due: number
  lastPageId: string | undefined
  palette: boolean
  setPalette: (open: boolean | ((prev: boolean) => boolean)) => void
  history: boolean
  setHistory: (open: boolean) => void
  peek: { db: string; row: string } | null
  setPeek: (next: { db: string; row: string } | null) => void
  toast: { msg: string; undo?: () => void } | null
  setToast: (next: { msg: string; undo?: () => void } | null) => void
  select: (id: string) => void
  createPage: (parent: string) => Promise<void>
  createDatabase: () => Promise<void>
  createFromTemplate: (templateId: string) => void
}

/**
 * Shared business logic controller for both Browser Web and Installed PWA workspace roots.
 * Owns sync status polling, reminders, due flashcard counts, page/database/template creation,
 * toast notifications, visibility flushes, and global keyboard shortcuts.
 */
export function useWorkspaceController(
  ws: Workspace,
  onWorkspaceDeleted?: () => void,
  prewarmChunks?: () => Promise<unknown>[],
): WorkspaceController {
  useReminders(ws)
  useEffect(() => {
    const attachments = ws.rt.attachments
    setCoverFiles({
      put: async file => {
        const mime = file.type || 'image/jpeg'
        const saved = await attachments.add(file, file.name || 'cover.jpg', mime)
        return saved.blob
      },
      open: id => attachments.open(id, ''),
      subscribe: cb => attachments.subscribe?.(cb) ?? (() => {}),
      maxBytes: attachments.maxBytes,
    })
    return () => setCoverFiles(null)
  }, [ws])
  const route = useRoute()
  const [, redraw] = useState(0)
  const [status, setStatus] = useState<WsStatus | null>(null)
  const [palette, setPalette] = useState(false)
  const [peek, setPeek] = useState<{ db: string; row: string } | null>(null)
  const [history, setHistory] = useState(false)
  const [toast, setToast] = useState<{ msg: string; undo?: () => void } | null>(null)
  const toastRef = useRef(toast)
  toastRef.current = toast
  const prewarmRef = useRef(prewarmChunks)
  prewarmRef.current = prewarmChunks

  // Idle prewarming of lazy route chunks so offline navigation works reliably.
  useEffect(() => {
    const prewarm = () => {
      if (!navigator.onLine) return
      const active = document.activeElement
      if (active instanceof HTMLElement && active.closest('input, textarea, [contenteditable="true"]')) return
      const extra = prewarmRef.current ? prewarmRef.current() : []
      void Promise.allSettled([
        import('../../DatabaseView').catch(() => undefined),
        import('../../DatabaseRowPeek').catch(() => undefined),
        import('../../screens/History').catch(() => undefined),
        import('../../BoardPage').catch(() => undefined),
        import('../../views/Databases').catch(() => undefined),
        ...extra,
      ])
    }
    const timer = window.setTimeout(() => {
      if ('requestIdleCallback' in window) {
        (window as Window & { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback(prewarm, { timeout: 2000 })
      } else prewarm()
    }, 4000)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    const f = (e: Event) => setToast((e as CustomEvent<{ msg: string; undo?: () => void }>).detail)
    window.addEventListener('app-toast', f)
    return () => window.removeEventListener('app-toast', f)
  }, [])

  const selected = route.name === 'page' ? route.id : ''
  const activePeek = peek?.db === selected ? peek : null
  useEffect(() => { if (!activePeek) setPeek(null) }, [activePeek])

  const [due, setDue] = useState(0)
  useEffect(() => {
    let live = true
    const count = () => void ws.reviewData().then(d => { if (live) setDue(ws.search.cards().filter(c => isDue(d.recs.get(c.id), Date.now())).length) })
    count()
    const off = ws.subscribe(count)
    const timer = setInterval(count, 60_000)
    return () => { live = false; off(); clearInterval(timer) }
  }, [ws])

  const lastPage = useRef('')
  if (selected) lastPage.current = selected
  const select = (id: string) => { go({ name: 'page', id }) }

  const createPage = async (parent: string) => {
    const id = await ws.newPage(parent)
    select(id)
  }

  const createDatabase = async () => {
    try { select(await ws.newDatabase('')) }
    catch { ws.notify(t('Could not complete the action. Please try again.')) }
  }

  const createFromTemplate = (templateId: string) => {
    if (templateId === 'todo') {
      void ws.newTodoList(t('To-do')).then(select).catch(() => ws.notify(t('Could not complete the action. Please try again.')))
      return
    }
    const template = getTemplates().find(item => item.id === templateId)
    if (!template) return
    void ws.newTemplatePage(template.pageTitle, templateDoc(template)).then(async id => {
      await ws.setMeta(id, { icon: template.icon })
      select(id)
    }).catch(() => ws.notify(t('Could not complete the action. Please try again.')))
  }

  const handledDelete = useRef(false)
  useEffect(() => {
    ws.onOpenPage = id => { if (ws.tree.byId.has(id)) select(id); else ws.notify(t('Page not found')) }
    const statusKey = (s: WsStatus) => `${s.leader}|${s.online}|${s.outbox}|${s.unsaved}|${s.lastSyncAt}|${s.persisted}|${s.lastError}|${s.upgradeRequired}|${JSON.stringify(s.files)}`
    let lastStatusKey = ''
    const pollStatus = () => {
      if (ws.rt.workspaceDeleted && !handledDelete.current) {
        handledDelete.current = true
        onWorkspaceDeleted?.()
        return
      }
      void ws.status().then(s => {
        const key = statusKey(s)
        if (key === lastStatusKey) return
        lastStatusKey = key
        setStatus(s)
      })
    }
    const refresh = () => {
      if (ws.rt.workspaceDeleted && !handledDelete.current) {
        handledDelete.current = true
        onWorkspaceDeleted?.()
        return
      }
      redraw(n => n + 1)
      pollStatus()
    }
    const off = ws.subscribe(refresh)
    const timer = setInterval(pollStatus, 1000)
    refresh()

    const hide = () => { if (document.visibilityState === 'hidden') void ws.flushAll() }
    const pagehide = () => void ws.flushAll()
    document.addEventListener('visibilitychange', hide)
    addEventListener('pagehide', pagehide)

    const keys = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('.dv-peek-layer, .lightbox, .ds-pop, .ds-menu')) return
      if (matches(e, 'search')) {
        if (document.querySelector('[role="dialog"]:not(.ds-command-dialog)')) return
        e.preventDefault(); setPalette(p => !p); return
      }
      if (document.querySelector('[role="dialog"]')) return
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyN') { e.preventDefault(); void createPage('') }
      else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyH') { e.preventDefault(); go({ name: 'home' }) }
    }
    const undo = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && !document.querySelector('.dv-peek-layer, [role="dialog"], .ds-pop') && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ' && toastRef.current?.undo && !(e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable=true]')) {
        e.preventDefault()
        toastRef.current.undo()
        setToast(null)
      }
    }
    addEventListener('keydown', undo)
    addEventListener('keydown', keys)
    return () => {
      off()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', hide)
      removeEventListener('pagehide', pagehide)
      removeEventListener('keydown', keys)
      removeEventListener('keydown', undo)
    }
  }, [ws]) // eslint-disable-line react-hooks/exhaustive-deps

  const page = selected ? ws.tree.byId.get(selected)?.page : undefined
  return {
    route,
    selected,
    page,
    status,
    due,
    lastPageId: lastPage.current || undefined,
    palette,
    setPalette,
    history,
    setHistory,
    peek: activePeek,
    setPeek,
    toast,
    setToast,
    select,
    createPage,
    createDatabase,
    createFromTemplate,
  }
}
