import { useMemo } from 'react'
import { go } from '../../router'
import { projectWorkspacePages } from '../../shell/adapt'
import type { Page } from '../../shell/model'
import type { Workspace } from '../../workspace'

export interface WorkspaceGraphData {
  pages: Page[]
  edges: [string, string][]
  relationPages: Page[]
  relationEdges: [string, string][]
  openNode: (id: string) => void
  closeGraph: () => void
}

/**
 * Shared graph data derivation from Workspace links and database relations.
 * Used identically by WebGraph and PwaGraph without duplicating relation traversal.
 */
export function useGraphData(
  ws: Workspace,
  options?: { includeDatabases?: boolean; includeBoards?: boolean },
): WorkspaceGraphData {
  const includeDatabases = options?.includeDatabases ?? true
  const includeBoards = options?.includeBoards ?? true
  const pages = useMemo(() => {
    const databaseIds = includeDatabases ? null : new Set<string>(ws.data.databases.keys())
    if (databaseIds) {
      for (const raw of ws.data.pages) if (raw.type === 'database') databaseIds.add(raw.id)
    }
    return projectWorkspacePages(ws).filter(p =>
      !p.deletedAt &&
      (!databaseIds || (!databaseIds.has(p.id) && !p.database)) &&
      (includeBoards || (p.kind !== 'board' && !ws.isBoard(p.id))),
    )
  }, [ws, ws.data, ws.search.ready, ws.search.progress.done, includeDatabases, includeBoards]) // eslint-disable-line react-hooks/exhaustive-deps
  const visibleIds = useMemo(() => new Set(pages.map(p => p.id)), [pages])
  const edges = useMemo(
    () => ws.search.edges()
      .filter(e => visibleIds.has(e.from) && visibleIds.has(e.to))
      .map(e => [e.from, e.to] as [string, string]),
    [ws.data, ws.search.ready, ws.search.progress.done, visibleIds], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const relations = useMemo(() => {
    const rows = new Map<string, { db: string; page: Page }>()
    if (!includeDatabases) return { rows, edges: [] as [string, string][] }
    for (const db of ws.data.databases.values()) {
      if (db.trashed) continue
      for (const row of db.rows) {
        if (!row.trashed) {
          rows.set(row.id, {
            db: db.id,
            page: {
              id: row.id,
              title: row.title,
              parentId: db.id,
              favorite: false,
              sort: 0,
              content: null,
              updatedAt: row.createdAt,
              deletedAt: null,
            },
          })
        }
      }
    }
    const relEdges: [string, string][] = []
    for (const db of ws.data.databases.values()) {
      if (db.trashed) continue
      for (const prop of db.properties) {
        if (prop.trashed || prop.type !== 'relation') continue
        const target = prop.config && typeof prop.config === 'object' && !Array.isArray(prop.config) && typeof prop.config.target === 'string' ? prop.config.target : db.id
        for (const row of db.rows) {
          if (row.trashed) continue
          const value = row.cells[prop.id]
          if (!Array.isArray(value)) continue
          for (const id of value) if (rows.get(id)?.db === target) relEdges.push([row.id, id])
        }
      }
    }
    return { rows, edges: relEdges }
  }, [ws.data, includeDatabases])

  return {
    pages,
    edges,
    relationPages: [...relations.rows.values()].map(r => r.page),
    relationEdges: relations.edges,
    openNode: (id: string) => {
      const row = relations.rows.get(id)
      go(row ? { name: 'row', db: row.db, id } : { name: 'page', id })
    },
    closeGraph: () => go({ name: 'home' }),
  }
}
