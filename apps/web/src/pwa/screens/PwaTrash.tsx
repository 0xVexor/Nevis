import { useState } from 'react'
import { dirOf, Icon } from '../../ds'
import { iconNode } from '../../ds/iconSet'
import { t } from '../../i18n'
import { ago } from '../../shell/ago'
import type { Page } from '../../shell/model'

export function PwaTrash({
  items,
  onRestore,
  onPurge,
  onEmpty,
}: {
  items: Page[]
  onRestore: (id: string) => void
  onPurge: (page: Page) => void
  onEmpty: () => void
}) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLocaleLowerCase()
  const filtered = q ? items.filter(p => (p.title || '').toLocaleLowerCase().includes(q)) : items

  return (
    <div className="ios-trash-screen">
      <header className="ios-trash-head">
        <div className="ios-trash-title">
          <span className="ios-trash-badge" aria-hidden="true"><Icon name="trash" size={16} /></span>
          <h1>{t('Trash')}</h1>
        </div>
        {items.length > 0 && (
          <button type="button" className="ios-trash-empty-btn" onClick={onEmpty}>
            <Icon name="trash" size={13} />
            <span>{t('Empty trash')}</span>
          </button>
        )}
      </header>
      <div className="ios-search-box">
        <Icon name="search" size={16} />
        <input type="search" dir="auto" value={query} placeholder={t('Search trash…')} aria-label={t('Search trash…')} onChange={e => setQuery(e.target.value)} />
        {query && <button type="button" className="ios-search-clear" aria-label={t('Clear')} onClick={() => setQuery('')}><Icon name="x" size={14} /></button>}
      </div>
      {filtered.length === 0 ? (
        <div className="ios-empty-card">
          <span className="ios-empty-ic"><Icon name="trash" size={26} /></span>
          <b>{query.trim() ? t('No matching pages') : t('The trash is empty')}</b>
          <p>{t('Deleted pages stay here until you restore them or delete them permanently.')}</p>
        </div>
      ) : (
        <div className="ios-grouped-card">
          {filtered.map(page => (
            <div key={page.id} className="ios-trash-row" dir={dirOf(page.title)}>
              <span className="ios-page-row-ic">
                {page.kind === 'folder' ? <Icon name="folder" size={16} /> : iconNode(page.icon, 18, <Icon name="file" />)}
              </span>
              <span className="ios-page-row-body">
                <span className="ios-page-row-title" dir="auto">{page.title || (page.kind === 'folder' ? t('Untitled folder') : t('Untitled'))}</span>
                <small className="ios-page-row-meta">{t('Deleted {when}', { when: ago(page.deletedAt!) })}</small>
              </span>
              <div className="ios-trash-acts">
                <button type="button" className="ios-trash-act is-restore" aria-label={t('Restore')} onClick={() => onRestore(page.id)}>
                  <Icon name="undo" size={15} />
                </button>
                <button type="button" className="ios-trash-act is-purge" aria-label={t('Delete permanently')} onClick={() => onPurge(page)}>
                  <Icon name="trash" size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
