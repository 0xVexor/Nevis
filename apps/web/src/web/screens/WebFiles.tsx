import { go } from '../../router'
import { useFilesOps } from '../../shared/hooks/useFilesOps'
import { Explorer } from '../../shell/Explorer'
import { showToast } from '../../toast'
import type { Workspace } from '../../workspace'

export function WebFiles({ ws, initialFolder }: { ws: Workspace; initialFolder?: string }) {
  const { pages, ops } = useFilesOps(ws)
  return (
    <div data-testid="files" style={{ display: 'contents' }}>
      <Explorer
        key={initialFolder ?? 'root'}
        initialFolder={initialFolder}
        pages={pages}
        ops={ops}
        onOpen={id => go({ name: 'page', id })}
        onChange={() => undefined}
        onToast={(msg, undo) => showToast(msg, undo)}
      />
    </div>
  )
}
