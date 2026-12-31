import { lazy, Suspense } from 'react'
import { confirmDialog } from '../dialog'
import { Toast } from '../ds'
import { t } from '../i18n'
import { go } from '../router'
import { useWorkspaceController } from '../shared/hooks/useWorkspaceController'
import {
  captureEmptyTrashPurgeSnapshot,
  captureSingleTrashPurgeSnapshot,
  executeValidatedTrashPurge,
} from '../shared/trashPurge'
import { projectWorkspacePages } from '../shell/adapt'
import type { Workspace } from '../workspace'
import { WebEditor } from './editor/WebEditor'
import { WebFiles } from './screens/WebFiles'
import { WebHome } from './screens/WebHome'
import { WebPages } from './screens/WebPages'
import { WebTasks } from './screens/WebTasks'
import { WebTrash } from './screens/WebTrash'
import { WebShell } from './shell/WebShell'
import './styles/web-responsive.css'

const DatabaseView = lazy(() => import('../DatabaseView').then(m => ({ default: m.DatabaseView })))
const DatabaseRowPeek = lazy(() => import('../DatabaseRowPeek').then(m => ({ default: m.DatabaseRowPeek })))
const WebFlashcards = lazy(() => import('./screens/WebFlashcards').then(m => ({ default: m.WebFlashcards })))
const History = lazy(() => import('../screens/History').then(m => ({ default: m.History })))
const WebSettings = lazy(() => import('./screens/WebSettings').then(m => ({ default: m.WebSettings })))
const WebGraph = lazy(() => import('./screens/WebGraph').then(m => ({ default: m.WebGraph })))
const WebTemplates = lazy(() => import('./screens/WebTemplates').then(m => ({ default: m.WebTemplates })))
const WebRowPage = lazy(() => import('./screens/WebRowPage').then(m => ({ default: m.WebRowPage })))
const BoardPage = lazy(() => import('../BoardPage').then(m => ({ default: m.BoardPage })))
const Databases = lazy(() => import('../views/Databases').then(m => ({ default: m.Databases })))
const Drawings = lazy(() => import('../views/Databases').then(m => ({ default: m.Drawings })))

const prewarmWebChunks = () => [
  import('./screens/WebFlashcards').catch(() => undefined),
  import('./screens/WebSettings').catch(() => undefined),
  import('./screens/WebGraph').catch(() => undefined),
  import('./screens/WebTemplates').catch(() => undefined),
  import('./screens/WebRowPage').catch(() => undefined),
]

export interface WorkspaceAppProps {
  ws: Workspace
  onSignOut?: () => void
  onWorkspaces?: () => void
  onWorkspaceDeleted?: () => void
  workspaceName?: string
}

/**
 * Independent Browser Web & Tauri Desktop application root.
 * Owns WebShell, WebEditor, and all Web-specific screen compositions.
 * Root installation UI is coordinated at the Web root in main.tsx.
 */
export function WebApp({ ws, onSignOut, onWorkspaces, onWorkspaceDeleted, workspaceName }: WorkspaceAppProps) {
  const ctrl = useWorkspaceController(ws, onWorkspaceDeleted, prewarmWebChunks)
  const { route, selected, page, status, due, lastPageId, palette, setPalette, history, setHistory, peek, setPeek, toast, setToast, select, createPage, createDatabase, createFromTemplate } = ctrl

  const routeLoading = (
    <div className="web-route-loading" role="status" aria-live="polite">
      <span>{t('Opening…')}</span>
    </div>
  )

  const screen = (() => {
    if (route.name === 'page') {
      if (!page) {
        const trashed = ws.data.pages.some(p => p.id === selected)
        if (!trashed && (!status || (status.online && !status.lastSyncAt))) return routeLoading
        return <p className="small screen">{trashed ? t('This page is in the trash (restore it from the trash screen).') : t('Page not found.')}</p>
      }
      if (ws.isFolder(page.id)) return <WebFiles ws={ws} initialFolder={page.id} />
      return (
        <Suspense fallback={routeLoading}>
          {ws.isBoard(page.id)
            ? <BoardPage key={page.id} ws={ws} id={page.id} title={page.title} />
            : page.type === 'database'
              ? <DatabaseView key={page.id} ws={ws} id={page.id} onPeek={row => setPeek({ db: page.id, row })} />
              : <WebEditor key={`${page.id}:${ws.reopenCount(page.id)}`} ws={ws} id={page.id} title={page.title} />}
        </Suspense>
      )
    }
    if (route.name === 'all') {
      return (
        <div data-testid="all-pages">
          <WebPages
            pages={projectWorkspacePages(ws).filter(p => !p.deletedAt)}
            onOpen={select}
            onStatus={(id, st) => void ws.setMeta(id, { status: st ?? '' })}
            onClose={() => undefined}
          />
        </div>
      )
    }
    if (route.name === 'templates') return <Suspense fallback={routeLoading}><WebTemplates ws={ws} /></Suspense>
    if (route.name === 'settings') return <Suspense fallback={routeLoading}><WebSettings ws={ws} initialTab={route.tab} onTabChange={tab => go({ name: 'settings', tab })} onWorkspaces={onWorkspaces} /></Suspense>
    if (route.name === 'row') return <Suspense fallback={routeLoading}><WebRowPage key={route.id} ws={ws} dbId={route.db} id={route.id} /></Suspense>
    if (route.name === 'databases') return <Suspense fallback={routeLoading}><Databases ws={ws} onNew={createDatabase} /></Suspense>
    if (route.name === 'drawings') return <Suspense fallback={routeLoading}><Drawings ws={ws} /></Suspense>
    if (route.name === 'files') return <WebFiles ws={ws} />
    if (route.name === 'graph') return <Suspense fallback={routeLoading}><WebGraph ws={ws} currentId={lastPageId} /></Suspense>
    if (route.name === 'cards') return <Suspense fallback={routeLoading}><WebFlashcards ws={ws} /></Suspense>
    if (route.name === 'tasks') return <WebTasks ws={ws} />
    if (route.name === 'trash') {
      const trashChangedMsg = t('Trash contents changed while confirmation was open. Please review the updated trash and try again.')
      const partialChangedMsg = t('Some items were deleted, but trash contents changed before completion. Please review the remaining items.')
      const notifyWebPurgeResult = (res: Awaited<ReturnType<typeof executeValidatedTrashPurge>>) => {
        if (res.status === 'changed') ws.notify(trashChangedMsg)
        else if (res.status === 'partial-changed') ws.notify(partialChangedMsg)
        else if (res.status === 'error') ws.notify(t('Could not complete the action. Please try again.'))
      }

      return (
        <div data-testid="trash">
          <WebTrash
            items={projectWorkspacePages(ws).filter(p => p.deletedAt)}
            onRestore={id => void ws.restore(id)}
            onPurge={async item => {
              const captured = captureSingleTrashPurgeSnapshot(ws, item.id)
              if (!captured.ok) {
                ws.notify(trashChangedMsg)
                return
              }
              const msg = t('Delete “{title}” permanently? This cannot be undone on any device.', { title: item.title || t('Untitled') })
              if (await confirmDialog({ title: t('Delete permanently'), message: msg, confirmLabel: t('Delete'), danger: true })) {
                notifyWebPurgeResult(await executeValidatedTrashPurge(ws, captured.snapshot))
              }
            }}
            onEmpty={async () => {
              const snapshot = captureEmptyTrashPurgeSnapshot(ws)
              if (snapshot.roots.length === 0) return
              const msg = t('Delete everything in the trash permanently? This cannot be undone.')
              if (await confirmDialog({ title: t('Empty trash'), message: msg, confirmLabel: t('Empty trash'), danger: true })) {
                notifyWebPurgeResult(await executeValidatedTrashPurge(ws, snapshot))
              }
            }}
          />
        </div>
      )
    }
    return (
      <WebHome
        ws={ws}
        onOpen={select}
        onNewPage={() => void createPage('')}
        onTemplate={createFromTemplate}
        onWorkspaces={onWorkspaces}
      />
    )
  })()

  return (
    <WebShell
      ws={ws}
      route={route}
      status={status}
      dueCards={due}
      searchOpen={palette}
      onSearch={() => setPalette(true)}
      onCloseSearch={() => setPalette(false)}
      onNewPage={parent => void createPage(parent)}
      onNewDatabase={() => void createDatabase()}
      onNewTodo={() => void ws.newTodoList(t('To-do')).then(select).catch(() => ws.notify(t('Could not complete the action. Please try again.')))}
      onOpen={select}
      onSignOut={onSignOut}
      onWorkspaces={onWorkspaces}
      workspaceName={workspaceName}
      onHistory={page ? () => setHistory(true) : undefined}
    >
      {status?.upgradeRequired && (
        <p className="err screen" role="alert">
          {t('This app version is too old for this workspace; ')}
          <button onClick={() => location.reload()}>{t('Reload')}</button>.
        </p>
      )}
      {screen}
      {peek && (
        <Suspense fallback={null}>
          <DatabaseRowPeek
            onClose={() => setPeek(null)}
            onFullPage={() => { const p = peek; setPeek(null); go({ name: 'row', db: p.db, id: p.row }) }}
          >
            <WebRowPage ws={ws} dbId={peek.db} id={peek.row} peek />
          </DatabaseRowPeek>
        </Suspense>
      )}
      {history && page && (
        <Suspense fallback={null}>
          <History ws={ws} id={page.id} title={page.title} presentation="dialog" onClose={() => setHistory(false)} />
        </Suspense>
      )}
      {ws.notice && <Toast msg={ws.notice} onClose={() => ws.notify('')} />}
      {toast && (
        <Toast
          key={toast.msg}
          msg={toast.msg}
          action={toast.undo ? t('Undo') : undefined}
          actionHint="Ctrl+Z"
          onAction={toast.undo}
          onClose={() => setToast(null)}
        />
      )}
    </WebShell>
  )
}
