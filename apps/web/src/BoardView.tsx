import { useId, useRef, useState, type MouseEvent } from 'react'
import { t } from './i18n'
import { boardColumns, createRow, moveCard, type DatabaseModel, type PropertyModel, type RowModel, type ViewConfig } from '@nevis/core'
import { Icon, IconButton, Popover, useMenu } from './ds'
import { databaseValueText } from './DatabasePresentations'
import type { Workspace } from './workspace'

const COLORS: Record<string, string> = { red: '#d04f4c', blue: '#4c86d0', green: '#419770', yellow: '#b88a24', orange: '#ca7636', purple: '#9265c6', pink: '#c76a9c' }

type BoardValue = { prop: PropertyModel; value: string }

function BoardCardValues({ values }: { values: BoardValue[] }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const label = t('More properties')
  const pill = ({ prop, value }: BoardValue) => (
    <span className="db-board-value" key={prop.id}><bdi>{value}</bdi></span>
  )
  const close = () => {
    setAnchor(null)
    trigger.current?.focus({ preventScroll: true })
  }

  return (
    <div className="dv-card-props db-board-values">
      <div className="db-board-value-row">{values.slice(0, 2).map(pill)}</div>
      {values.length >= 3 && <div className="db-board-value-row">
        {pill(values[2]!)}
        {values.length > 3 && <IconButton ref={trigger} className="db-board-more-values" data-testid="board-more-values"
          label={label} aria-haspopup="dialog" aria-expanded={!!anchor}
          onMouseDown={event => { if (anchor) event.stopPropagation() }}
          onClick={event => setAnchor(anchor ? null : event.currentTarget.getBoundingClientRect())}>
          <Icon name="more-horizontal" size={15} />
        </IconButton>}
      </div>}
      {anchor && <Popover anchor={anchor} onClose={close}>
        <section className="db-board-values-panel" role="dialog" aria-label={label} tabIndex={-1}
          ref={element => { element?.focus({ preventScroll: true }) }}>
          <b>{t('Properties')}</b>
          <dl>
            {values.map(({ prop, value }) => <div key={prop.id}>
              <dt dir="auto">{prop.name}</dt>
              <dd dir="auto">{value}</dd>
            </div>)}
          </dl>
        </section>
      </Popover>}
    </div>
  )
}

export function BoardView({ ws, db, config, rows, properties, onPeek, onItemMenu }: {
  ws: Workspace; db: DatabaseModel; config: ViewConfig; rows: RowModel[]; properties: PropertyModel[]
  onPeek: (id: string) => void; onItemMenu: (id: string, event: MouseEvent) => void
}) {
  const group = db.properties.find(p => p.id === config.groupBy && !p.trashed && p.type === 'select')
  const boardId = useId()
  const dragged = useRef<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const { open, menu } = useMenu()

  if (!group) return <div className="ds-empty ds-empty--framed" data-testid="board-needs-group"><Icon name="columns" /><span>{t('For a board, pick a Select column to group by.')}</span></div>

  const groupId = group.id
  const cols = boardColumns(rows, db.properties, config)
  const labels = cols.map(col => col.id ? col.name : t('No value'))
  const details = properties.filter(p => !p.isTitle && p.id !== groupId && !config.hidden.includes(p.id))
  const reportFailure = () => ws.notify(t('Could not complete the action. Please try again.'))

  const move = async (rowId: string, option: string) => {
    const current = ws.data.databases.get(db.id) ?? db
    let last: string | null = null
    for (const row of current.rows) {
      if (row.trashed || row.id === rowId || (row.cells[groupId] ?? '') !== option) continue
      if (last === null || row.sortKey > last) last = row.sortKey
    }
    try { await ws.mutate([rowId], c => moveCard(c, rowId, groupId, option, last, null)) }
    catch { reportFailure() }
  }

  const add = async (option: string) => {
    if (adding !== null) return
    setAdding(option)
    try {
      const row = await ws.mutate([], c => createRow(c, db, { cells: { [`c:${groupId}`]: option || null } }))
      onPeek(row)
    } catch { reportFailure() }
    finally { setAdding(null) }
  }

  return (
    <div className="db-board" data-testid="board" aria-label={t('Board')} tabIndex={0}>
      {cols.map((col, index) => {
        const heading = `${boardId}-${index}`
        return (
          <section key={col.id} className="dv-column db-board-col" data-over={over === col.id || undefined} data-testid="board-col" data-option={col.id} aria-labelledby={heading}
            onDragOver={e => {
              if (dragged.current === null) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              setOver(col.id)
            }}
            onDragLeave={e => {
              if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return
              setOver(value => value === col.id ? null : value)
            }}
            onDrop={e => {
              const row = dragged.current
              if (row === null) return
              e.preventDefault()
              setOver(null)
              dragged.current = null
              void move(row, col.id)
            }}>
            <header className="db-board-head">
              <h3 id={heading}>
                <span className="db-board-dot" style={{ backgroundColor: COLORS[col.color] }} aria-hidden="true" />
                <span dir="auto">{labels[index]}</span>
                <span className="ds-badge">{col.rows.length.toLocaleString()}</span>
              </h3>
              <IconButton data-testid="board-add" label={t('New item')} disabled={adding !== null} onClick={() => void add(col.id)}><Icon name="plus" size={16} /></IconButton>
            </header>
            <div className="dv-column-body" role="region" aria-labelledby={heading} tabIndex={col.rows.length ? 0 : undefined}>
              {col.rows.length === 0 && <div className="dv-column-empty">{t('No items')}</div>}
              {col.rows.map(row => {
                const title = row.title || t('Untitled')
                const values = details.flatMap(prop => {
                  const value = databaseValueText(ws, prop, row)
                  return value && (prop.type !== 'checkbox' || row.cells[prop.id] === true) ? [{ prop, value }] : []
                })
                return (
                  <article key={row.id} className="dv-card dv-stretch db-board-card" draggable data-testid="board-card" data-id={row.id} onContextMenu={e => onItemMenu(row.id, e)}
                    onDragStart={e => {
                      dragged.current = row.id
                      e.dataTransfer.setData('text/plain', row.id)
                      e.dataTransfer.effectAllowed = 'move'
                    }}
                    onDragEnd={() => { dragged.current = null; setOver(null) }}>
                    <button type="button" className="dv-stretch-hit" aria-label={title} onClick={() => onPeek(row.id)} />
                    <div className="dv-card-title"><Icon name="file" size={16} /><span dir="auto">{title}</span></div>
                    {values.length > 0 && <BoardCardValues values={values} />}
                    <IconButton className="db-board-move" data-testid="board-move" label={t('Move to')} aria-haspopup="menu" onClick={e => open(
                      cols.flatMap((target, i) => target.id === col.id ? [] : [{ label: labels[i]!, raw: true, onSelect: () => void move(row.id, target.id) }]),
                      e.currentTarget,
                    )}><Icon name="more-horizontal" size={16} /></IconButton>
                  </article>
                )
              })}
            </div>
          </section>
        )
      })}
      {menu}
    </div>
  )
}
