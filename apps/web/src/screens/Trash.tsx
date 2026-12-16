import { useState } from 'react'
import { Button, Icon, IconButton, Screen, dirOf, useMenu } from '../ds'
import { iconNode } from '../ds/iconSet'
import type { Page } from '../shell/model'
import { ago } from '../shell/ago'
import { t } from '../i18n'
import { useMobileLayout } from '../useMobileLayout'

/** Deleted pages, kept until the person restores them or deletes them for good (nothing here deletes by itself). Restoring puts a page back where it was. */
export function Trash({ items, onRestore, onPurge, onEmpty }: { items: Page[]; onRestore: (id: string) => void; onPurge: (page: Page) => void; onEmpty: () => void }) {
  const { open, menu } = useMenu()
  const mobile = useMobileLayout()
  const [query, setQuery] = useState('')

  if (mobile) {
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
                <span className="ios-page-row-ic">{iconNode(page.icon, 18, <Icon name={page.kind === 'folder' ? 'folder' : 'file'} />)}</span>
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

  return (
    <Screen
      title={t('Trash')}
      description={t('Deleted pages stay here until you restore them or delete them permanently.')}
      actions={
        items.length > 0 && (
          <Button variant="danger" icon={<Icon name="trash" size={16} />} onClick={onEmpty}>
            {t('Empty trash')}
          </Button>
        )
      }
    >
      {items.length === 0 ? (
        <div className="ds-empty ds-empty--framed">
          <Icon name="trash" />
          <span>{t('The trash is empty')}</span>
        </div>
      ) : (
        <div className="ds-list ds-list--framed">
          {items.map((page) => (
            <div key={page.id} dir={dirOf(page.title)} className="ds-list-row" onContextMenu={e => open([
              { label: 'Restore', icon: <Icon name="undo" size={16} />, onSelect: () => onRestore(page.id) },
              { label: 'Delete permanently', icon: <Icon name="trash" size={16} />, danger: true, onSelect: () => onPurge(page) },
            ], e)}>
              <span className="ds-list-ic">{iconNode(page.icon, 18, <Icon name={page.kind === 'folder' ? 'folder' : 'file'} />)}</span>
              <span className="ds-list-main">
                <b dir="auto">{page.title || (page.kind === 'folder' ? t('Untitled folder') : t('Untitled'))}</b>
                <small>
                  {t('Deleted {when}', { when: ago(page.deletedAt!) })}
                </small>
              </span>
              <span className="ds-list-acts">
                <Button size="sm" variant="ghost" icon={<Icon name="undo" size={16} />} onClick={() => onRestore(page.id)}>
                  {t('Restore')}
                </Button>
                <IconButton label={t('Delete permanently')} onClick={() => onPurge(page)}>
                  <Icon name="trash" size={16} />
                </IconButton>
              </span>
            </div>
          ))}
        </div>
      )}
      {menu}
    </Screen>
  )
}
