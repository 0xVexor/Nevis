import { go } from '../../router'
import { useFilesOps } from '../../shared/hooks/useFilesOps'
import { showToast } from '../../toast'
import { MobileFilesScreen } from '../../views/MobileFilesScreen'
import type { Workspace } from '../../workspace'
import { PWA_FEATURES } from '../featurePolicy'

export function PwaFiles({ ws, initialFolder }: { ws: Workspace; initialFolder?: string }) {
  const { pages, ops } = useFilesOps(ws, {
    excludeDatabases: !PWA_FEATURES.databases,
    excludeBoards: !PWA_FEATURES.boards,
  })
  return (
    <div data-testid="files" style={{ display: 'contents' }}>
      <MobileFilesScreen
        key={initialFolder ?? 'root'}
        initialFolder={initialFolder}
        pages={pages}
        ops={ops}
        onOpen={id => go({ name: 'page', id })}
        onToast={(msg, undo) => showToast(msg, undo)}
      />
    </div>
  )
}
