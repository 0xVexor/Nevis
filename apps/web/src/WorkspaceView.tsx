import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { isDue } from '@nevis/core'
import { MobileConfirmSheet, Toast } from './ds'
import { EditorPane } from './EditorPane'
import { useMobileLayout } from './useMobileLayout'
import { AppShell } from './shell/AppShell'
import { HomeRoute } from './screens/HomeRoute'
import { Trash } from './screens/Trash'
import { projectWorkspacePages } from './shell/adapt'
import { getTemplates, templateDoc } from './shell/oldTemplates'
import { t } from './i18n'
import { go, useRoute } from './router'
import { matches } from './shortcutBindings'
import type { Workspace, WsStatus } from './workspace'
import { PagesTable } from './screens/PagesTable'
import { Tasks } from './screens/Tasks'
import { Files } from './views/Files'
import { useReminders } from './reminders'

const DatabaseView = lazy(() => import('./DatabaseView').then(m => ({ default: m.DatabaseView })))
const DatabaseRowPeek = lazy(() => import('./DatabaseRowPeek').then(m => ({ default: m.DatabaseRowPeek })))
const Flashcards = lazy(() => import('./screens/Flashcards').then(m => ({ default: m.Flashcards })))
const History = lazy(() => import('./screens/History').then(m => ({ default: m.History })))
const Settings = lazy(() => import('./views/Settings').then(m => ({ default: m.Settings })))
const Graph = lazy(() => import('./views/Graph').then(m => ({ default: m.Graph })))
const Templates = lazy(() => import('./views/Templates').then(m => ({ default: m.Templates })))
const RowPage = lazy(() => import('./RowPage').then(m => ({ default: m.RowPage })))
const BoardPage = lazy(() => import('./BoardPage').then(m => ({ default: m.BoardPage })))
const Databases = lazy(() => import('./views/Databases').then(m => ({ default: m.Databases })))
const Drawings = lazy(() => import('./views/Databases').then(m => ({ default: m.Drawings })))

/** The app: a header with the sync status, a sidebar (navigation, new, tree, trash) and the screen of the current route. */
export function WorkspaceView({ ws, onSignOut, onWorkspaces, onWorkspaceDeleted, workspaceName }: { ws: Workspace; onSignOut?: () => void; onWorkspaces?: () => void; onWorkspaceDeleted?: () => void; workspaceName?: string }) {
  const mobile = useMobileLayout()
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; label: string; onConfirm: () => void } | null>(null)
  useEffect(() => {
    // Delay prewarming lazy chunks until idle and after initial workspace & open document traffic settles.
    const prewarm = () => {
      if (!navigator.onLine) return
      const active = document.activeElement
      if (active instanceof HTMLElement && active.closest('input, textarea, [contenteditable="true"]')) return
      void Promise.allSettled([
        import('./DatabaseView').catch(() => undefined),
        import('./DatabaseRowPeek').catch(() => undefined),
        import('./screens/Flashcards').catch(() => undefined),
        import('./screens/History').catch(() => undefined),
        import('./views/Settings').catch(() => undefined),
        import('./views/Graph').catch(() => undefined),
        import('./views/Templates').catch(() => undefined),
        import('./RowPage').catch(() => undefined),
        import('./BoardPage').catch(() => undefined),
        import('./views/Databases').catch(() => undefined),
      ])
    }
    const timer = window.setTimeout(() => {
      if ('requestIdleCallback' in window) {
        (window as Window & { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback(prewarm, { timeout: 2000 })
      } else prewarm()
    }, 4000)
    return () => window.clearTimeout(timer)
  }, [])
  useReminders(ws)
  const route = useRoute()
  const [, redraw] = useState(0)
  const [status, setStatus] = useState<WsStatus | null>(null)
  const [showTrash, setShowTrash] = useState(false)
  const [palette, setPalette] = useState(false)
  const [peek, setPeek] = useState<{ db: string; row: string } | null>(null)
  const [history, setHistory] = useState(false)
  const [navOpen, setNavOpen] = useState(false)
  const [toast, setToast] = useState<{ msg: string; undo?: () => void } | null>(null)
  const toastRef = useRef(toast)
  toastRef.current = toast
  useEffect(() => { const f = (e: Event) => setToast((e as CustomEvent<{ msg: string; undo?: () => void }>).detail); window.addEventListener('app-toast', f); return () => window.removeEventListener('app-toast', f) }, [])
  const selected = route.name === 'page' ? route.id : ''
  const activePeek = peek?.db === selected ? peek : null
  useEffect(() => { if (!activePeek) setPeek(null) }, [activePeek])
  // flashcards due now (the badge on the rail): a fold over the reviews, refreshed when the data changes and now and then (cards fall due with time)
  const [due, setDue] = useState(0)
  useEffect(() => {
    let live = true
    const count = () => void ws.reviewData().then(d => { if (live) setDue(ws.search.cards().filter(c => isDue(d.recs.get(c.id), Date.now())).length) })
    count(); const off = ws.subscribe(count); const timer = setInterval(count, 60_000)
    return () => { live = false; off(); clearInterval(timer) }
  }, [ws])
  const lastPage = useRef('') // the page the graph centres on when it is opened from elsewhere
  if (selected) lastPage.current = selected
  const select = (id: string) => { go({ name: 'page', id }); setShowTrash(false); setNavOpen(false) }

  const create = async (parent: string) => { const id = await ws.newPage(parent); select(id) }
  const createDb = async () => {
    try { select(await ws.newDatabase('')) }
    catch { ws.notify(t('Could not complete the action. Please try again.')) }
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
      redraw(n => n + 1); pollStatus()
    }
    const off = ws.subscribe(refresh)
    const timer = setInterval(pollStatus, 1000)
    refresh()
    // the last chance to save: the tab is hidden or closing (the 300 ms throttle must not lose the last words)
    const hide = () => { if (document.visibilityState === 'hidden') void ws.flushAll() }
    const pagehide = () => void ws.flushAll()
    document.addEventListener('visibilitychange', hide)
    addEventListener('pagehide', pagehide)
    // Shortcuts use PHYSICAL keys (event.code), so they work with any keyboard language: Ctrl/⌘ K, Alt N, Alt H
    const keys = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('.dv-peek-layer, .lightbox, .ds-pop, .ds-menu')) return
      if (matches(e, 'search')) {
        if (document.querySelector('[role="dialog"]:not(.ds-command-dialog)')) return
        e.preventDefault(); setPalette(p => !p); return
      }
      if (document.querySelector('[role="dialog"]')) return
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyN') { e.preventDefault(); void create('') }
      else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyH') { e.preventDefault(); go({ name: 'home' }) }
    }
    // Ctrl/⌘ Z right after a toast that offers Undo runs it (outside text fields, where Z undoes typing)
    const undo = (e: KeyboardEvent) => { if (!e.defaultPrevented && !document.querySelector('.dv-peek-layer, [role="dialog"], .ds-pop') && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ' && toastRef.current?.undo && !(e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable=true]')) { e.preventDefault(); toastRef.current.undo(); setToast(null) } }
    addEventListener('keydown', undo)
    addEventListener('keydown', keys)
    return () => { off(); clearInterval(timer); document.removeEventListener('visibilitychange', hide); removeEventListener('pagehide', pagehide); removeEventListener('keydown', keys); removeEventListener('keydown', undo) }
  }, [ws]) // eslint-disable-line react-hooks/exhaustive-deps

  const routeLoading = (
    <div className="ios-route-loading" role="status" aria-live="polite">
      <span className="ios-spinner" aria-hidden="true" />
      <span>{t('Opening…')}</span>
    </div>
  )
  const page = selected ? ws.tree.byId.get(selected)?.page : undefined
  const screen = (() => {
    if (route.name === 'page') {
      if (!page) {
        const trashed = ws.data.pages.some(p => p.id === selected)
        if (!trashed && (!status || (status.online && !status.lastSyncAt))) return routeLoading
        return <p className="small screen">{trashed ? t('This page is in the trash (restore it from the trash screen).') : t('Page not found.')}</p>
      }
      if (ws.isFolder(page.id)) return <Files ws={ws} initialFolder={page.id} />
      return (
        <Suspense fallback={routeLoading}>
          {ws.isBoard(page.id) ? <BoardPage key={page.id} ws={ws} id={page.id} title={page.title} /> : page.type === 'database' ? (mobile ? <p className="small screen">{t('Databases are available on desktop and web.')}</p> : <DatabaseView key={page.id} ws={ws} id={page.id} onPeek={row => setPeek({ db: page.id, row })} />) : <EditorPane key={`${page.id}:${ws.reopenCount(page.id)}`} ws={ws} id={page.id} title={page.title} />}
        </Suspense>
      )
    }
    if (route.name === 'all') return <div data-testid="all-pages"><PagesTable pages={projectWorkspacePages(ws).filter(p => !p.deletedAt)} onOpen={select} onStatus={(id, st) => void ws.setMeta(id, { status: st ?? '' })} onClose={() => undefined} onDelete={id => void ws.trash(id)} /></div>
    if (route.name === 'templates') return <Suspense fallback={routeLoading}><Templates ws={ws} /></Suspense>
    if (route.name === 'settings') return <Suspense fallback={routeLoading}><Settings ws={ws} initialTab={route.tab} onTabChange={tab => go({ name: 'settings', tab })} onWorkspaces={onWorkspaces} /></Suspense>
    if (route.name === 'row') return <Suspense fallback={routeLoading}><RowPage key={route.id} ws={ws} dbId={route.db} id={route.id} /></Suspense>
    if (route.name === 'databases') return mobile ? <p className="small screen">{t('Databases are available on desktop and web.')}</p> : <Suspense fallback={routeLoading}><Databases ws={ws} onNew={createDb} /></Suspense>
    if (route.name === 'drawings') return <Suspense fallback={routeLoading}><Drawings ws={ws} /></Suspense>
    if (route.name === 'files') return <Files ws={ws} />
    if (route.name === 'graph') return <Suspense fallback={routeLoading}><Graph ws={ws} currentId={lastPage.current || undefined} /></Suspense>
    if (route.name === 'cards') return <Suspense fallback={routeLoading}><Flashcards ws={ws} /></Suspense>
    if (route.name === 'tasks') return <Tasks ws={ws} />
    if (route.name === 'trash') return <div data-testid="trash"><Trash items={projectWorkspacePages(ws).filter(p => p.deletedAt)} onRestore={id => void ws.restore(id)} onPurge={item => {
      const msg = t('Delete “{title}” permanently? This cannot be undone on any device.', { title: item.title || t('Untitled') })
      if (mobile) setConfirmState({ title: t('Delete permanently'), message: msg, label: t('Delete'), onConfirm: () => void ws.purge(item.id) })
      else if (confirm(msg)) void ws.purge(item.id)
    }} onEmpty={() => {
      const msg = t('Delete everything in the trash permanently? This cannot be undone.')
      if (mobile) setConfirmState({ title: t('Empty trash'), message: msg, label: t('Delete'), onConfirm: () => void ws.emptyTrash() })
      else if (confirm(msg)) void ws.emptyTrash()
    }} /></div>
    return <HomeRoute ws={ws} workspaceName={workspaceName} online={status?.online ?? navigator.onLine} onOpen={select} onNewPage={() => void create('')} onTemplate={templateId => {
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
    }} onWorkspaces={onWorkspaces} />
  })()

  return (
    <>
      <AppShell
        ws={ws} route={route} status={status} onSearch={() => setPalette(true)} searchOpen={palette && !activePeek} onCloseSearch={() => setPalette(false)} onNewPage={p => void create(p)} onNewDatabase={() => void createDb()}
        onOpen={select} onSignOut={onSignOut} onWorkspaces={onWorkspaces} workspaceName={workspaceName} dueCards={due} onHistory={() => setHistory(true)}
      >
        {screen}
      </AppShell>
      {activePeek && <Suspense fallback={null}><DatabaseRowPeek key={activePeek.row} ws={ws} dbId={activePeek.db} rowId={activePeek.row}
        onClose={() => setPeek(null)} onFullPage={() => { setPeek(null); go({ name: 'row', db: activePeek.db, id: activePeek.row }) }} /></Suspense>}
      {history && route.name === 'page' && <Suspense fallback={routeLoading}><History ws={ws} id={route.id} title={ws.tree.byId.get(route.id)?.page.title ?? ''} onClose={() => setHistory(false)} /></Suspense>}
      {confirmState && (
        <MobileConfirmSheet
          open
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.label}
          onConfirm={confirmState.onConfirm}
          onClose={() => setConfirmState(null)}
        />
      )}
      {ws.notice && <Toast msg={ws.notice} onClose={() => ws.notify('')} />}
      {toast && <Toast msg={toast.msg} action={toast.undo ? t('Undo') : undefined} actionHint="Ctrl+Z" onAction={toast.undo} onClose={() => setToast(null)} />}
    </>
  )
}
