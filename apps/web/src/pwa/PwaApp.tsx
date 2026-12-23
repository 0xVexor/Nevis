import { lazy, Suspense, useState } from 'react'
import { useViewportLayout } from '../bootstrap/detectRuntime'
import { Toast } from '../ds'
import { t } from '../i18n'
import { go } from '../router'
import { PagesTable } from '../screens/PagesTable'
import { Tasks } from '../screens/Tasks'
import { useWorkspaceController } from '../shared/hooks/useWorkspaceController'
import { projectWorkspacePages } from '../shell/adapt'
import type { Workspace } from '../workspace'
import { PwaConfirmSheet } from './design-system'
import { PwaEditor } from './editor/PwaEditor'
import { PwaViewportProvider } from './platform/PwaViewportProvider'
import { PwaFiles } from './screens/PwaFiles'
import { PwaHome } from './screens/PwaHome'
import { PwaTrash } from './screens/PwaTrash'
import { PwaShell } from './shell/PwaShell'
import './styles/pwa.css'

const DatabaseView = lazy(() => import('../DatabaseView').then(m => ({ default: m.DatabaseView })))
const DatabaseRowPeek = lazy(() => import('../DatabaseRowPeek').then(m => ({ default: m.DatabaseRowPeek })))
const Flashcards = lazy(() => import('../screens/Flashcards').then(m => ({ default: m.Flashcards })))
const History = lazy(() => import('../screens/History').then(m => ({ default: m.History })))
const PwaSettings = lazy(() => import('./screens/PwaSettings').then(m => ({ default: m.PwaSettings })))
const Graph = lazy(() => import('../views/Graph').then(m => ({ default: m.Graph })))
const Templates = lazy(() => import('../views/Templates').then(m => ({ default: m.Templates })))
const RowPage = lazy(() => import('../RowPage').then(m => ({ default: m.RowPage })))
const BoardPage = lazy(() => import('../BoardPage').then(m => ({ default: m.BoardPage })))
const Databases = lazy(() => import('../views/Databases').then(m => ({ default: m.Databases })))
const Drawings = lazy(() => import('../views/Databases').then(m => ({ default: m.Drawings })))

export interface PwaAppProps {
  ws: Workspace
  onSignOut?: () => void
  onWorkspaces?: () => void
  onWorkspaceDeleted?: () => void
  workspaceName?: string
}

/**
 * Independent Installed PWA application root.
 * Wrapped in PwaViewportProvider; owns PwaShell, PwaEditor, and all PWA screen compositions.
 * Never mounts browser Web chrome or PWA installation invitations.
 */
export function PwaApp({ ws, onSignOut, onWorkspaces, onWorkspaceDeleted, workspaceName }: PwaAppProps) {
  const viewport = useViewportLayout()
  const ctrl = useWorkspaceController(ws, onWorkspaceDeleted)
  const { route, selected, page, status, lastPageId, palette, setPalette, history, setHistory, peek, setPeek, toast, setToast, select, createPage, createDatabase } = ctrl
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; label: string; onConfirm: () => void } | null>(null)
  const allowLargeScreenDb = viewport === 'expanded'
  const onPage = route.name === 'page' && !!page && !ws.isFolder(page.id)

  const routeLoading = (
    <div className="ios-route-loading" role="status" aria-live="polite">
      <span className="ios-spinner" aria-hidden="true" />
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
      if (ws.isFolder(page.id)) return <PwaFiles ws={ws} initialFolder={page.id} />
      return (
        <Suspense fallback={routeLoading}>
          {ws.isBoard(page.id)
            ? <BoardPage key={page.id} ws={ws} id={page.id} title={page.title} />
            : page.type === 'database'
              ? (allowLargeScreenDb
                ? <DatabaseView key={page.id} ws={ws} id={page.id} onPeek={row => setPeek({ db: page.id, row })} />
                : <p className="small screen">{t('Databases are available on desktop and web.')}</p>)
              : <PwaEditor key={`${page.id}:${ws.reopenCount(page.id)}`} ws={ws} id={page.id} title={page.title} />}
        </Suspense>
      )
    }
    if (route.name === 'all') {
      return (
        <div data-testid="all-pages">
          <PagesTable
            mode="pwa"
            pages={projectWorkspacePages(ws).filter(p => !p.deletedAt)}
            onOpen={select}
            onStatus={(id, st) => void ws.setMeta(id, { status: st ?? '' })}
            onClose={() => undefined}
            onDelete={id => void ws.trash(id)}
          />
        </div>
      )
    }
    if (route.name === 'templates') return <Suspense fallback={routeLoading}><Templates mode="pwa" ws={ws} /></Suspense>
    if (route.name === 'settings') return <Suspense fallback={routeLoading}><PwaSettings ws={ws} onWorkspaces={onWorkspaces} /></Suspense>
    if (route.name === 'row') return <Suspense fallback={routeLoading}><RowPage key={route.id} ws={ws} dbId={route.db} id={route.id} /></Suspense>
    if (route.name === 'databases') {
      return allowLargeScreenDb
        ? <Suspense fallback={routeLoading}><Databases ws={ws} onNew={createDatabase} /></Suspense>
        : <p className="small screen">{t('Databases are available on desktop and web.')}</p>
    }
    if (route.name === 'drawings') return <Suspense fallback={routeLoading}><Drawings ws={ws} /></Suspense>
    if (route.name === 'files') return <PwaFiles ws={ws} />
    if (route.name === 'graph') return <Suspense fallback={routeLoading}><Graph mode="pwa" ws={ws} currentId={lastPageId} /></Suspense>
    if (route.name === 'cards') return <Suspense fallback={routeLoading}><Flashcards mode="pwa" ws={ws} /></Suspense>
    if (route.name === 'tasks') return <Tasks mode="pwa" ws={ws} />
    if (route.name === 'trash') {
      return (
        <div data-testid="trash">
          <PwaTrash
            items={projectWorkspacePages(ws).filter(p => p.deletedAt)}
            onRestore={id => void ws.restore(id)}
            onPurge={item => {
              const msg = t('Delete “{title}” permanently? This cannot be undone on any device.', { title: item.title || t('Untitled') })
              setConfirmState({ title: t('Delete permanently'), message: msg, label: t('Delete'), onConfirm: () => void ws.purge(item.id) })
            }}
            onEmpty={() => {
              const msg = t('Delete everything in the trash permanently? This cannot be undone.')
              setConfirmState({ title: t('Empty trash'), message: msg, label: t('Delete'), onConfirm: () => void ws.emptyTrash() })
            }}
          />
        </div>
      )
    }
    return (
      <PwaHome
        ws={ws}
        workspaceName={workspaceName}
        online={status?.online ?? navigator.onLine}
        onOpen={select}
        onNewPage={() => void createPage('')}
        onWorkspaces={onWorkspaces}
      />
    )
  })()

  return (
    <PwaViewportProvider onPage={onPage}>
      <PwaShell
        ws={ws}
        route={route}
        status={status}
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
              ws={ws}
              dbId={peek.db}
              rowId={peek.row}
              onClose={() => setPeek(null)}
              onFullPage={() => { const p = peek; setPeek(null); go({ name: 'row', db: p.db, id: p.row }) }}
            />
          </Suspense>
        )}
        {history && page && (
          <Suspense fallback={null}>
            <History ws={ws} id={page.id} title={page.title} presentation="sheet" onClose={() => setHistory(false)} />
          </Suspense>
        )}
        {ws.notice && <Toast msg={ws.notice} onClose={() => ws.notify('')} />}
        {toast && (
          <Toast
            key={toast.msg}
            msg={toast.msg}
            action={toast.undo ? t('Undo') : undefined}
            onAction={toast.undo}
            onClose={() => setToast(null)}
          />
        )}
        <PwaConfirmSheet
          open={!!confirmState}
          title={confirmState?.title ?? ''}
          message={confirmState?.message ?? ''}
          confirmLabel={confirmState?.label ?? t('Delete')}
          onConfirm={() => confirmState?.onConfirm()}
          onClose={() => setConfirmState(null)}
        />
      </PwaShell>
    </PwaViewportProvider>
  )
}
