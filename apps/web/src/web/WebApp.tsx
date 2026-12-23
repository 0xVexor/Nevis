import { lazy, Suspense } from 'react'
import { Toast } from '../ds'
import { t } from '../i18n'
import { InstallBanner } from '../installation/InstallBanner'
import { InstallSheet } from '../installation/InstallSheet'
import { go } from '../router'
import { HomeRoute } from '../screens/HomeRoute'
import { PagesTable } from '../screens/PagesTable'
import { Tasks } from '../screens/Tasks'
import { Trash } from '../screens/Trash'
import { useWorkspaceController } from '../shared/hooks/useWorkspaceController'
import { projectWorkspacePages } from '../shell/adapt'
import { Files } from '../views/Files'
import type { Workspace } from '../workspace'
import { WebEditor } from './editor/WebEditor'
import { WebShell } from './shell/WebShell'
import './styles/web-responsive.css'

const DatabaseView = lazy(() => import('../DatabaseView').then(m => ({ default: m.DatabaseView })))
const DatabaseRowPeek = lazy(() => import('../DatabaseRowPeek').then(m => ({ default: m.DatabaseRowPeek })))
const Flashcards = lazy(() => import('../screens/Flashcards').then(m => ({ default: m.Flashcards })))
const History = lazy(() => import('../screens/History').then(m => ({ default: m.History })))
const Settings = lazy(() => import('../views/Settings').then(m => ({ default: m.Settings })))
const Graph = lazy(() => import('../views/Graph').then(m => ({ default: m.Graph })))
const Templates = lazy(() => import('../views/Templates').then(m => ({ default: m.Templates })))
const RowPage = lazy(() => import('../RowPage').then(m => ({ default: m.RowPage })))
const BoardPage = lazy(() => import('../BoardPage').then(m => ({ default: m.BoardPage })))
const Databases = lazy(() => import('../views/Databases').then(m => ({ default: m.Databases })))
const Drawings = lazy(() => import('../views/Databases').then(m => ({ default: m.Drawings })))

export interface WorkspaceAppProps {
  ws: Workspace
  onSignOut?: () => void
  onWorkspaces?: () => void
  onWorkspaceDeleted?: () => void
  workspaceName?: string
}

/**
 * Independent Browser Web & Tauri Desktop application root.
 * Renders the full responsive Web interface and (in mobile/tablet browsers)
 * offers the non-blocking PWA installation invitation.
 */
export function WebApp({ ws, onSignOut, onWorkspaces, onWorkspaceDeleted, workspaceName }: WorkspaceAppProps) {
  const ctrl = useWorkspaceController(ws, onWorkspaceDeleted)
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
      if (ws.isFolder(page.id)) return <Files ws={ws} initialFolder={page.id} />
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
          <PagesTable
            pages={projectWorkspacePages(ws).filter(p => !p.deletedAt)}
            onOpen={select}
            onStatus={(id, st) => void ws.setMeta(id, { status: st ?? '' })}
            onClose={() => undefined}
            onDelete={id => void ws.trash(id)}
          />
        </div>
      )
    }
    if (route.name === 'templates') return <Suspense fallback={routeLoading}><Templates ws={ws} /></Suspense>
    if (route.name === 'settings') return <Suspense fallback={routeLoading}><Settings ws={ws} initialTab={route.tab} onTabChange={tab => go({ name: 'settings', tab })} onWorkspaces={onWorkspaces} /></Suspense>
    if (route.name === 'row') return <Suspense fallback={routeLoading}><RowPage key={route.id} ws={ws} dbId={route.db} id={route.id} /></Suspense>
    if (route.name === 'databases') return <Suspense fallback={routeLoading}><Databases ws={ws} onNew={createDatabase} /></Suspense>
    if (route.name === 'drawings') return <Suspense fallback={routeLoading}><Drawings ws={ws} /></Suspense>
    if (route.name === 'files') return <Files ws={ws} />
    if (route.name === 'graph') return <Suspense fallback={routeLoading}><Graph ws={ws} currentId={lastPageId} /></Suspense>
    if (route.name === 'cards') return <Suspense fallback={routeLoading}><Flashcards ws={ws} /></Suspense>
    if (route.name === 'tasks') return <Tasks ws={ws} />
    if (route.name === 'trash') {
      return (
        <div data-testid="trash">
          <Trash
            items={projectWorkspacePages(ws).filter(p => p.deletedAt)}
            onRestore={id => void ws.restore(id)}
            onPurge={item => {
              const msg = t('Delete “{title}” permanently? This cannot be undone on any device.', { title: item.title || t('Untitled') })
              if (confirm(msg)) void ws.purge(item.id)
            }}
            onEmpty={() => {
              const msg = t('Delete everything in the trash permanently? This cannot be undone.')
              if (confirm(msg)) void ws.emptyTrash()
            }}
          />
        </div>
      )
    }
    return (
      <HomeRoute
        ws={ws}
        workspaceName={workspaceName}
        online={status?.online ?? navigator.onLine}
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
          <History ws={ws} id={page.id} title={page.title} onClose={() => setHistory(false)} />
        </Suspense>
      )}
      {toast && (
        <Toast
          key={toast.msg}
          msg={toast.msg}
          action={toast.undo ? t('Undo') : undefined}
          onAction={toast.undo}
          onClose={() => setToast(null)}
        />
      )}
      <InstallBanner />
      <InstallSheet />
    </WebShell>
  )
}
