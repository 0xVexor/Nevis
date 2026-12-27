import { useCallback } from 'react'
import { go } from '../../router'
import { useFilesOps } from '../../shared/hooks/useFilesOps'
import { showToast } from '../../toast'
import { MobileFilesScreen } from '../../views/MobileFilesScreen'
import type { Workspace } from '../../workspace'
import { PWA_FEATURES } from '../featurePolicy'
import { getPwaWorkspaceContext } from '../navigation/pwaNavigation'

export function PwaFiles({
  ws,
  initialFolder = '',
  routeMode = 'files',
}: {
  ws: Workspace
  initialFolder?: string
  routeMode?: 'files' | 'page'
}) {
  const { pages, ops } = useFilesOps(ws, {
    excludeDatabases: !PWA_FEATURES.databases,
    excludeBoards: !PWA_FEATURES.boards,
  })
  const saved = getPwaWorkspaceContext(ws.ws).files

  const onNavigateFolder = useCallback((nextFolderId: string) => {
    if (routeMode === 'page') {
      if (nextFolderId) go({ name: 'page', id: nextFolderId })
      else go({ name: 'files' })
    } else {
      if (nextFolderId) go({ name: 'files', folder: nextFolderId })
      else go({ name: 'files' })
    }
  }, [routeMode])

  const onStateChange = useCallback((state: { folderId: string; showAll: boolean; query: string }) => {
    const ctx = getPwaWorkspaceContext(ws.ws)
    ctx.files = { ...state }
  }, [ws.ws])

  return (
    <div data-testid="files" style={{ display: 'contents' }}>
      <MobileFilesScreen
        key={ws.ws}
        initialFolder={initialFolder}
        initialShowAll={initialFolder ? false : saved.showAll}
        initialQuery={initialFolder ? '' : saved.query}
        pages={pages}
        ops={ops}
        onOpen={id => go({ name: 'page', id })}
        onNavigateFolder={onNavigateFolder}
        onStateChange={onStateChange}
        onToast={(msg, undo) => showToast(msg, undo)}
      />
    </div>
  )
}
