import { useMemo } from 'react'
import { t } from '../../i18n'
import { projectWorkspacePages } from '../../shell/adapt'
import type { FileOps } from '../../shell/Explorer'
import type { Page } from '../../shell/model'
import type { Workspace } from '../../workspace'

/** Shared file-tree operations for both WebFiles and PwaFiles. */
export function useFilesOps(
  ws: Workspace,
  { excludeDatabases = false, excludeBoards = false }: { excludeDatabases?: boolean; excludeBoards?: boolean } = {},
) {
  const pages = useMemo(
    () => projectWorkspacePages(ws).filter(p =>
      !p.deletedAt &&
      (!excludeDatabases || !ws.data.databases.has(p.id)) &&
      (!excludeBoards || p.kind !== 'board'),
    ),
    [ws.data, ws.search.ready, ws.search.progress.done, excludeDatabases, excludeBoards], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const stub = (id: string, parent: string | null): Page => ({
    id,
    parentId: parent,
    title: '',
    favorite: false,
    sort: 0,
    content: null,
    updatedAt: Date.now(),
    deletedAt: null,
  })
  const ops: FileOps = {
    rename: (id, title) => ws.setTitle(id, title),
    create: async (parent, kind) => {
      const id = kind === 'folder' ? await ws.newFolder(parent ?? '', t('New folder')) : await ws.newPage(parent ?? '', '')
      return { ...stub(id, parent), kind }
    },
    remove: id => void ws.trash(id),
    restore: id => void ws.restore(id),
    move: (id, parent, before) => {
      const sibs = ws.children(parent ?? '').map(n => n.page.id).filter(x => x !== id)
      void ws.moveTo(id, parent ?? '', before ? Math.max(0, sibs.indexOf(before)) : sibs.length)
      return true
    },
    duplicate: (id, parent) => {
      const nid = ws.rt.client.newIdFor()
      void ws.duplicatePage(id, parent ?? '', nid)
      return stub(nid, parent)
    },
  }
  return { pages, ops }
}
