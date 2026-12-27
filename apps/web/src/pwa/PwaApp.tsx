import { lazy, Suspense, useEffect, useState } from 'react'
import { Button, Icon, Toast } from '../ds'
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
import { PwaConfirmSheet } from './design-system'
import { PwaEditor } from './editor/PwaEditor'
import {
  filterPwaSupportedPages,
  getPwaUnsupportedIds,
  getPwaUnsupportedRoute,
} from './featurePolicy'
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
  const [pendingVoice, setPendingVoice] = useState(0)
  const [tagFilter, setTagFilter] = useState('')
  const unsupported = getPwaUnsupportedRoute(ws, route)
  const onPage = route.name === 'page' && !!page && !ws.isFolder(page.id) && !unsupported

  useEffect(() => {
    const onShowTag = (e: Event) => {
      const tag = String((e as CustomEvent<string>).detail ?? '').trim()
      if (!tag) return
      setTagFilter(tag)
      go({ name: 'all' })
    }
    window.addEventListener('nevis:show-tag', onShowTag)
    return () => window.removeEventListener('nevis:show-tag', onShowTag)
  }, [])

  useEffect(() => {
    if (route.name !== 'all' && tagFilter) setTagFilter('')
  }, [route.name, tagFilter])

  const requestQuickVoice = () => {
    setPendingVoice(seq => seq + 1)
    if (route.name !== 'home') go({ name: 'home' })
  }
  const consumeQuickVoice = () => setPendingVoice(0)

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
        return (
          <div className="ios-unsupported-screen" data-testid={trashed ? 'page-trashed-fallback' : 'page-missing-fallback'}>
            <div className="ios-empty-card" role="status">
              <span className="ios-empty-ic"><Icon name={trashed ? 'trash' : 'file'} size={26} /></span>
              <b>{trashed ? t('This page is in the trash') : t('Page not found')}</b>
              <p>{trashed ? t('This page is in the trash (restore it from the trash screen).') : t('Page not found.')}</p>
              <div className="ios-unsupported-acts">
                <Button size="sm" variant="primary" onClick={() => window.dispatchEvent(new Event('nevis:mobile-back'))}>{t('Back')}</Button>
                {trashed ? (
                  <Button size="sm" onClick={() => go({ name: 'trash' })}>{t('Trash')}</Button>
                ) : (
                  <Button size="sm" onClick={() => go({ name: 'home' })}>{t('Home')}</Button>
                )}
              </div>
            </div>
          </div>
        )
      }
      if (ws.isFolder(page.id)) return <PwaFiles ws={ws} initialFolder={page.id} routeMode="page" />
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
            ws={ws}
            pages={filterPwaSupportedPages(projectWorkspacePages(ws).filter(p => !p.deletedAt), ws)}
            tagFilter={tagFilter}
            onClearTagFilter={() => setTagFilter('')}
            onOpen={select}
            onDelete={id => void ws.trash(id)}
          />
        </div>
      )
    }
    if (route.name === 'templates') return <Suspense fallback={routeLoading}><PwaTemplates ws={ws} /></Suspense>
    if (route.name === 'settings') {
      return (
        <Suspense fallback={routeLoading}>
          <PwaSettings
            ws={ws}
            tab={route.tab}
            workspaceName={workspaceName}
            online={status?.online ?? navigator.onLine}
            syncing={(status?.unsaved ?? 0) > 0 || (status?.outbox ?? 0) > 0}
            onWorkspaces={onWorkspaces}
          />
        </Suspense>
      )
    }
    if (route.name === 'files') return <PwaFiles ws={ws} initialFolder={route.folder ?? ''} routeMode="files" />
    if (route.name === 'graph') return <Suspense fallback={routeLoading}><PwaGraph ws={ws} currentId={lastPageId} /></Suspense>
    if (route.name === 'cards') return <Suspense fallback={routeLoading}><PwaFlashcards ws={ws} /></Suspense>
    if (route.name === 'tasks') return <PwaTasks ws={ws} />
    if (route.name === 'trash') {
      const blockedItemMsg = t('This item contains a board or database and can only be permanently deleted on web or desktop.')
      const blockedEmptyMsg = t('Remaining trash items contain boards or databases and can only be permanently deleted on web or desktop.')
      const mixedEmptyConfirmMsg = t('Delete supported items in the trash permanently? Boards, databases, and folders containing them will be kept and can only be permanently deleted on web or desktop.')
      const mixedEmptyDoneMsg = t('Supported items were deleted. Boards and databases were kept and can be managed on web or desktop.')
      const trashChangedMsg = t('Trash contents changed while confirmation was open. Please review the updated trash and try again.')
      const partialChangedMsg = t('Some items were deleted, but trash contents changed before completion. Please review the remaining items.')

      const openSingleConfirm = (title: string, message: string, label: string, run: () => void) => {
        let handled = false
        setConfirmState({
          title,
          message,
          label,
          onConfirm: () => {
            if (handled) return
            handled = true
            run()
          },
        })
      }

      const handlePurgeResult = (res: Awaited<ReturnType<typeof executeValidatedTrashPurge>>, kind: 'single' | 'empty') => {
        if (res.status === 'busy') return
        if (res.status === 'blocked') {
          ws.notify(kind === 'single' ? blockedItemMsg : blockedEmptyMsg)
        } else if (res.status === 'changed') {
          ws.notify(trashChangedMsg)
        } else if (res.status === 'partial-changed') {
          ws.notify(partialChangedMsg)
        } else if (res.status === 'error') {
          ws.notify(t('Could not complete the action. Please try again.'))
        } else if (res.status === 'purged' && res.protectedRootIds.length > 0) {
          ws.notify(mixedEmptyDoneMsg)
        }
      }

      return (
        <div data-testid="trash">
          <PwaTrash
            items={filterPwaSupportedPages(projectWorkspacePages(ws).filter(p => p.deletedAt), ws)}
            onRestore={id => void ws.restore(id)}
            onPurge={item => {
              const captured = captureSingleTrashPurgeSnapshot(ws, item.id, getPwaUnsupportedIds(ws))
              if (!captured.ok) {
                ws.notify(captured.reason === 'protected-content' ? blockedItemMsg : trashChangedMsg)
                return
              }
              const msg = t('Delete “{title}” permanently? This cannot be undone on any device.', { title: item.title || t('Untitled') })
              openSingleConfirm(t('Delete permanently'), msg, t('Delete'), () => {
                void executeValidatedTrashPurge(ws, captured.snapshot, getPwaUnsupportedIds)
                  .then(res => handlePurgeResult(res, 'single'))
              })
            }}
            onEmpty={() => {
              const snapshot = captureEmptyTrashPurgeSnapshot(ws, getPwaUnsupportedIds(ws))
              if (snapshot.roots.length === 0) {
                if (snapshot.protectedRootIds.length > 0) ws.notify(blockedEmptyMsg)
                return
              }
              const hasProtected = snapshot.protectedRootIds.length > 0
              const msg = hasProtected
                ? mixedEmptyConfirmMsg
                : t('Delete everything in the trash permanently? This cannot be undone.')
              openSingleConfirm(t('Empty trash'), msg, t('Delete'), () => {
                void executeValidatedTrashPurge(ws, snapshot, getPwaUnsupportedIds)
                  .then(res => handlePurgeResult(res, 'empty'))
              })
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
        pendingVoice={pendingVoice}
        onConsumeVoice={consumeQuickVoice}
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
        onQuickVoice={requestQuickVoice}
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
