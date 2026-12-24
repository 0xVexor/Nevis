import { lazy, Suspense, useState } from 'react'
import { Toast } from '../ds'
import { t } from '../i18n'
import { go } from '../router'
import { useWorkspaceController } from '../shared/hooks/useWorkspaceController'
import { projectWorkspacePages } from '../shell/adapt'
import type { Workspace } from '../workspace'
import { PwaConfirmSheet } from './design-system'
import { PwaEditor } from './editor/PwaEditor'
import { filterPwaSupportedPages, getPwaUnsupportedRoute } from './featurePolicy'
import { PwaViewportProvider } from './platform/PwaViewportProvider'
import { PwaFiles } from './screens/PwaFiles'
import { PwaHome } from './screens/PwaHome'
import { PwaPages } from './screens/PwaPages'
import { PwaTasks } from './screens/PwaTasks'
import { PwaTrash } from './screens/PwaTrash'
import { PwaUnsupportedScreen } from './screens/PwaUnsupportedScreen'
import { PwaShell } from './shell/PwaShell'
import './styles/pwa.css'

const PwaFlashcards = lazy(() => import('./screens/PwaFlashcards').then(m => ({ default: m.PwaFlashcards })))
const History = lazy(() => import('../screens/History').then(m => ({ default: m.History })))
const PwaSettings = lazy(() => import('./screens/PwaSettings').then(m => ({ default: m.PwaSettings })))
const PwaGraph = lazy(() => import('./screens/PwaGraph').then(m => ({ default: m.PwaGraph })))
const PwaTemplates = lazy(() => import('./screens/PwaTemplates').then(m => ({ default: m.PwaTemplates })))

const prewarmPwaChunks = () => [
  import('./screens/PwaFlashcards').catch(() => undefined),
  import('./screens/PwaSettings').catch(() => undefined),
  import('./screens/PwaGraph').catch(() => undefined),
  import('./screens/PwaTemplates').catch(() => undefined),
]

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
 * Enforces the centralized PWA feature availability policy uniformly across all viewport sizes
 * (Boards and Databases are unavailable in installed PWA while data stays intact and synced).
 * Never mounts browser Web chrome or PWA installation invitations.
 */
export function PwaApp({ ws, onSignOut, onWorkspaces, onWorkspaceDeleted, workspaceName }: PwaAppProps) {
  const ctrl = useWorkspaceController(ws, onWorkspaceDeleted, prewarmPwaChunks)
  const { route, selected, page, status, lastPageId, palette, setPalette, history, setHistory, toast, setToast, select, createPage } = ctrl
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; label: string; onConfirm: () => void } | null>(null)
  const unsupported = getPwaUnsupportedRoute(ws, route)
  const onPage = route.name === 'page' && !!page && !ws.isFolder(page.id) && !unsupported

  const routeLoading = (
    <div className="ios-route-loading" role="status" aria-live="polite">
      <span className="ios-spinner" aria-hidden="true" />
      <span>{t('Opening…')}</span>
    </div>
  )

  const screen = (() => {
    if (unsupported) {
      return (
        <PwaUnsupportedScreen
          kind={unsupported}
          title={route.name === 'page' ? page?.title : undefined}
          onBack={() => window.dispatchEvent(new Event('nevis:mobile-back'))}
          onHome={() => go({ name: 'home' })}
        />
      )
    }
    if (route.name === 'page') {
      if (!page) {
        const trashed = ws.data.pages.some(p => p.id === selected)
        if (!trashed && (!status || (status.online && !status.lastSyncAt))) return routeLoading
        return <p className="small screen">{trashed ? t('This page is in the trash (restore it from the trash screen).') : t('Page not found.')}</p>
      }
      if (ws.isFolder(page.id)) return <PwaFiles ws={ws} initialFolder={page.id} />
      return (
        <Suspense fallback={routeLoading}>
          <PwaEditor key={`${page.id}:${ws.reopenCount(page.id)}`} ws={ws} id={page.id} title={page.title} />
        </Suspense>
      )
    }
    if (route.name === 'all') {
      return (
        <div data-testid="all-pages">
          <PwaPages
            pages={filterPwaSupportedPages(projectWorkspacePages(ws).filter(p => !p.deletedAt))}
            onOpen={select}
            onDelete={id => void ws.trash(id)}
          />
        </div>
      )
    }
    if (route.name === 'templates') return <Suspense fallback={routeLoading}><PwaTemplates ws={ws} /></Suspense>
    if (route.name === 'settings') return <Suspense fallback={routeLoading}><PwaSettings ws={ws} onWorkspaces={onWorkspaces} /></Suspense>
    if (route.name === 'files') return <PwaFiles ws={ws} />
    if (route.name === 'graph') return <Suspense fallback={routeLoading}><PwaGraph ws={ws} currentId={lastPageId} /></Suspense>
    if (route.name === 'cards') return <Suspense fallback={routeLoading}><PwaFlashcards ws={ws} /></Suspense>
    if (route.name === 'tasks') return <PwaTasks ws={ws} />
    if (route.name === 'trash') {
      return (
        <div data-testid="trash">
          <PwaTrash
            items={filterPwaSupportedPages(projectWorkspacePages(ws).filter(p => p.deletedAt))}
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
        onNewTodo={() => void ws.newTodoList(t('To-do')).then(select).catch(() => ws.notify(t('Could not complete the action. Please try again.')))}
        onOpen={select}
        onSignOut={onSignOut}
        onWorkspaces={onWorkspaces}
        workspaceName={workspaceName}
        onHistory={onPage && page ? () => setHistory(true) : undefined}
      >
        {status?.upgradeRequired && (
          <p className="err screen" role="alert">
            {t('This app version is too old for this workspace; ')}
            <button onClick={() => location.reload()}>{t('Reload')}</button>.
          </p>
        )}
        {screen}
        {history && onPage && page && (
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
