import type { CSSProperties, MouseEvent } from 'react'
import { formatDateFa, type PropertyModel, type RowModel, type ViewModel } from '@nevis/core'
import { Button, Icon, IconButton } from './ds'
import { t } from './i18n'
import type { Workspace } from './workspace'
import { readSynced } from './workspaceSettings'

export type DatabasePresentation = 'table' | 'board' | 'list' | 'gallery'

/** List and gallery are additive table presentations, so older clients can still open the view. */
export function databasePresentation(view: ViewModel): DatabasePresentation {
  if (view.type === 'board') return 'board'
  const config = view.config
  if (config && typeof config === 'object' && !Array.isArray(config) && (config.presentation === 'list' || config.presentation === 'gallery')) return config.presentation
  return 'table'
}

type Group = { id: string; name: string; rows: RowModel[] }

export function databaseValueText(ws: Workspace, prop: PropertyModel, row: RowModel): string {
  const value = row.cells[prop.id]
  if (prop.type === 'checkbox') return value === true ? '☑' : '☐'
  if (prop.type === 'select') return prop.options.find(option => option.id === value)?.name ?? ''
  if (prop.type === 'multiSelect' && Array.isArray(value)) return value.map(id => prop.options.find(option => option.id === id)?.name).filter(Boolean).join('، ')
  if (prop.type === 'relation' && Array.isArray(value)) {
    const config = prop.config
    const target = config && typeof config === 'object' && !Array.isArray(config) && typeof config.target === 'string' ? config.target : row.db
    const rows = ws.data.databases.get(target)?.rows ?? []
    return value.map(id => rows.find(r => r.id === id && !r.trashed)?.title).filter(Boolean).join('، ')
  }
  if (typeof value !== 'string') return ''
  return prop.type === 'date' && readSynced(ws).calendar === 'jalali' ? formatDateFa(value) : value
}

type RecordItemProps = {
  ws: Workspace
  row: RowModel
  properties: PropertyModel[]
  onPeek: (id: string) => void
  onItemMenu: (id: string, event: MouseEvent) => void
  onActions: (id: string, trigger: HTMLElement) => void
  gallery: boolean
}

function RecordItem({ ws, row, properties, onPeek, onItemMenu, onActions, gallery }: RecordItemProps) {
  const title = row.title.trim() || t('Untitled')
  const values = properties.map(prop => ({ prop, text: databaseValueText(ws, prop, row) }))
  const shown = gallery ? values.filter(({ text }) => text).slice(0, 3) : values
  return (
    <li className={gallery ? 'db-gallery-card dv-stretch' : 'db-list-item dv-stretch'}
      data-testid={gallery ? 'db-gallery-card' : 'db-list-row'} onContextMenu={e => onItemMenu(row.id, e)}>
      <button type="button" className="dv-stretch-hit" aria-label={title} title={title} onClick={() => onPeek(row.id)} />
      <div className="db-record-title">
        <Icon name="file" size={17} />
        <bdi>{title}</bdi>
      </div>
      {gallery ? (
        <dl className="db-gallery-fields">
          {shown.map(({ prop, text }) => <div key={prop.id}>
            <dt dir="auto"><bdi>{prop.name}</bdi></dt>
            <dd dir="auto" title={text}><bdi>{text}</bdi></dd>
          </div>)}
        </dl>
      ) : shown.map(({ prop, text }) => (
        <div className="db-list-value" key={prop.id} data-empty={!text || undefined} title={text ? `${prop.name} · ${text}` : prop.name}>
          <span className="db-list-property"><bdi>{prop.name}</bdi></span>
          <bdi>{text || '—'}</bdi>
        </div>
      ))}
      <IconButton className="db-record-actions" label={t('Item actions')} aria-haspopup="menu" data-testid="db-presentation-actions"
        onClick={e => onActions(row.id, e.currentTarget)}><Icon name="more-horizontal" size={16} /></IconButton>
    </li>
  )
}

/** Shared rows, sorting, filters, grouping and property visibility come from the database view. */
export function DatabasePresentations({ ws, presentation, groups, grouped, narrowed, props, onPeek, onItemMenu, onActions, onNew }: {
  ws: Workspace
  presentation: 'list' | 'gallery'
  groups: Group[]
  grouped: boolean
  narrowed: boolean
  props: PropertyModel[]
  onPeek: (id: string) => void
  onItemMenu: (id: string, event: MouseEvent) => void
  onActions: (id: string, trigger: HTMLElement) => void
  onNew: () => void
}) {
  const gallery = presentation === 'gallery'
  const properties = props.filter(prop => !prop.isTitle).slice(0, 4)
  const titleProperty = props.find(prop => prop.isTitle)?.name || t('Name')
  const empty = groups.every(group => group.rows.length === 0)
  const add = <Button size="sm" variant={empty ? 'primary' : 'ghost'} icon={<Icon name="plus" size={15} />}
    data-testid="db-presentation-add" onClick={onNew}>{t('New item')}</Button>

  return (
    <div className="db-presentation" data-testid={`db-${presentation}`}>
      {empty ? (
        <div className="ds-empty ds-empty--framed">
          <Icon name={gallery ? 'gallery' : 'list'} size={22} />
          <b>{t(narrowed ? 'No items found' : 'Nothing here yet')}</b>
          <span>{t(narrowed ? 'No items match the filters of this view.' : 'Add the first item.')}</span>
          {!narrowed && add}
        </div>
      ) : (
        <>
          {groups.map(group => (
            <section key={group.id} className="db-presentation-group">
              {grouped && <h3 className="db-presentation-group-title"><bdi>{group.name || t('No value')}</bdi><span className="ds-badge">{group.rows.length.toLocaleString()}</span></h3>}
              <div className={gallery ? undefined : 'db-list-frame'} style={gallery ? undefined : {
                '--db-list-columns': `minmax(0, 2fr) ${properties.map(() => 'minmax(0, 1fr)').join(' ')} 32px`,
              } as CSSProperties}>
                {!gallery && <div className="db-list-head" aria-hidden="true">
                  <bdi>{titleProperty}</bdi>
                  {properties.map(prop => <bdi key={prop.id} title={prop.name}>{prop.name}</bdi>)}
                </div>}
                <ul role="list" className={gallery ? 'db-gallery-grid' : 'db-list-items'}>
                  {group.rows.map(row => <RecordItem key={row.id} ws={ws} row={row} properties={properties} gallery={gallery}
                    onPeek={onPeek} onItemMenu={onItemMenu} onActions={onActions} />)}
                </ul>
              </div>
            </section>
          ))}
          <div className="db-presentation-add">{add}</div>
        </>
      )}
    </div>
  )
}
