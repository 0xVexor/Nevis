// Databases and Drawings: the old app's two list screens (list on one side, the chosen item on the other), over this app's data.
import { useMemo } from 'react'
import { project } from '@nevis/schema'
import { Button, Icon, dirOf } from '../ds'
import { databasePresentation } from '../DatabasePresentations'
import { KIND_ICON } from '../DatabaseToolbar'
import { PageIcon } from '../shell/PageIcon'
import { go } from '../router'
import { t } from '../i18n'
import { projectWorkspacePages } from '../shell/adapt'
import { Databases as DatabaseList } from '../shell/Databases'
import { Drawings as DrawingList, type DrawingInfo } from '../shell/Drawings'
import type { Page } from '../shell/model'
import type { Workspace } from '../workspace'

export function Databases({ ws, onNew }: { ws: Workspace; onNew: () => void }) {
  const pages = useMemo(() => projectWorkspacePages(ws).filter(p => !p.deletedAt).map(p => (ws.data.databases.has(p.id) ? { ...p, dbHost: p.id } : p)), [ws.data, ws.search.ready, ws.search.progress.done]) // eslint-disable-line react-hooks/exhaustive-deps
  const preview = (page: Page) => {
    const db = ws.data.databases.get(page.id)
    if (!db) return null
    const live = db.rows.filter(r => !r.trashed)
    const views = db.views.filter(v => !v.trashed)
    const props = db.properties.filter(p => !p.trashed)
    const latest = [...live].sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id)).slice(0, 6)
    const count = (n: number) => n.toLocaleString()
    return (
      <div data-testid="database-preview">
        <header className="dbs-head" dir={dirOf(db.title)}>
          <span className="dbs-head-ic"><PageIcon page={page} /></span>
          <h2 dir="auto">{db.title || t('Untitled database')}</h2>
          <Button variant="primary" icon={<Icon name="arrow-up-right" size={16} className="ds-flip" />} data-testid="open-database" onClick={() => go({ name: 'page', id: db.id })}>{t('Open database')}</Button>
        </header>
        <p className="dbs-line">{t('{n} items', { n: count(live.length) })} · {t('{n} views', { n: count(views.length) })} · {t('{n} properties', { n: count(props.length) })}</p>
        <h3 className="dv-section-head">{t('Views')}</h3>
        <div className="dbs-chips">{views.map(v => <span className="dbs-chip" key={v.id} title={v.name}><Icon name={databasePresentation(v)} size={15} /><span dir="auto">{v.name || t('View')}</span></span>)}</div>
        <h3 className="dv-section-head">{t('Properties')}</h3>
        <div className="dbs-chips">{props.map(p => <span className="dbs-chip" key={p.id} title={p.name}><Icon name={KIND_ICON[p.type]} size={14} /><span dir="auto">{p.name}</span></span>)}</div>
        <h3 className="dv-section-head">{t('Recently created items')}</h3>
        {latest.length === 0 ? <div className="ds-empty ds-empty--framed dbs-empty"><span>{t('No items yet. Open the database to add the first one.')}</span></div> : (
          <div className="ds-list ds-list--framed">{latest.map(row => <button key={row.id} type="button" className="ds-list-row" dir={dirOf(row.title)} onClick={() => go({ name: 'row', db: db.id, id: row.id })}>
            <PageIcon page={{ id: row.id }} /><span className="ds-list-main"><b dir="auto">{row.title || t('Untitled')}</b></span>
          </button>)}</div>
        )}
      </div>
    )
  }
  return (
    <div data-testid="databases" style={{ display: 'contents' }}>
      <DatabaseList pages={pages} preview={preview} onOpen={id => go({ name: 'page', id })} onNew={onNew} onDelete={id => void ws.trash(id)} />
    </div>
  )
}

/** The scene text of one drawing block of a page: inline, or read from its attachment. */
async function sceneOf(ws: Workspace, page: string, blockId: string): Promise<string> {
  const h = await ws.openDoc(page)
  try {
    type N = { type: string; attrs?: Record<string, unknown>; content?: N[] }
    const find = (n: N): N | undefined => (n.type === 'drawing' && (n.attrs?.blockId === blockId || !blockId) ? n : n.content?.map(find).find(Boolean))
    const node = find(project(h.ydoc) as N)
    if (!node) return ''
    const inline = String(node.attrs?.scene ?? '')
    if (inline) return inline
    const hash = String(node.attrs?.sceneBlob ?? '')
    const blob = hash ? await ws.rt.attachments.open(hash, 'application/json').catch(() => null) : null
    return blob ? await blob.text() : ''
  } finally { await ws.closeDoc(page) }
}

export function Drawings({ ws }: { ws: Workspace }) {
  const all = useMemo<DrawingInfo[]>(() => {
    const pagesById = new Map(ws.data.pages.map(p => [p.id, p]))
    const items: DrawingInfo[] = []
    const seenBoards = new Set<string>()
    for (const { page, drawing } of ws.search.drawings()) {
      const p = pagesById.get(page)
      const board = ws.isBoard(page)
      if (board) seenBoards.add(page)
      items.push({
        key: `${page}:${drawing.blockId}`,
        pageId: page,
        title: p?.title ?? '',
        updatedAt: ws.search.touchedAt(page) || p?.createdAt || 0,
        source: board ? 'board' : 'inline',
        preview: '',
        loadScene: () => sceneOf(ws, page, drawing.blockId),
      })
    }
    for (const p of ws.data.pages) {
      if (p.trashed || !ws.isBoard(p.id) || seenBoards.has(p.id)) continue
      items.push({
        key: `${p.id}:board`,
        pageId: p.id,
        title: p.title,
        updatedAt: ws.search.touchedAt(p.id) || p.createdAt,
        source: 'board',
        preview: '',
        loadScene: () => sceneOf(ws, p.id, ''),
      })
    }
    return items.sort((a, b) => b.updatedAt - a.updatedAt)
  }, [ws.data, ws.search.ready, ws.search.revision, ws.search.progress.done]) // eslint-disable-line react-hooks/exhaustive-deps
  const open = (id: string) => go({ name: 'page', id })
  return (
    <div data-testid="drawings" style={{ display: 'contents' }}>
      <DrawingList all={all} onOpen={open} onNew={() => void ws.newBoard().then(open)} onDelete={d => (d.source === 'board' ? void ws.trash(d.pageId) : open(d.pageId))} />
    </div>
  )
}
