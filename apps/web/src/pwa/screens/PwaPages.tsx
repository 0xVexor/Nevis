import { useContext, useEffect, useMemo } from 'react'
import { useSettings } from '../../deviceSettings'
import { Button, Icon, SwipeDeleteRow } from '../../ds'
import { locale, t } from '../../i18n'
import { go } from '../../router'
import { usePagesController } from '../../shared/hooks/usePagesController'
import { ago } from '../../shell/ago'
import { pageExcerpt } from '../../shell/docNode'
import type { Page } from '../../shell/model'
import { PageContextMenu } from '../../shell/pageContextMenu'
import { PageIcon } from '../../shell/PageIcon'
import type { Workspace } from '../../workspace'
import { filterPwaSupportedPages } from '../featurePolicy'
import { getPwaWorkspaceContext } from '../navigation/pwaNavigation'

export interface PwaPagesProps {
  ws?: Workspace
  pages: Page[]
  tagFilter?: string
  onClearTagFilter?: () => void
  onOpen: (id: string) => void
  onDelete?: (id: string) => void
}

/**
 * Installed PWA Pages screen.
 * Renders a touch-first grouped list with search, sort toggle, swipe-to-delete,
 * tag filtering, and native-style page action sheets — never mounts a desktop HTML table.
 */
export function PwaPages({ ws, pages, tagFilter = '', onClearTagFilter, onOpen, onDelete }: PwaPagesProps) {
  const settings = useSettings()
  const pageMenu = useContext(PageContextMenu)
  const supported = useMemo(() => {
    const base = filterPwaSupportedPages(pages, ws)
    const needle = tagFilter.trim().toLocaleLowerCase()
    if (!needle) return base
    return base.filter(p => (p.tags ?? []).some(tag => tag.toLocaleLowerCase() === needle))
  }, [pages, ws, ws?.data, tagFilter]) // eslint-disable-line react-hooks/exhaustive-deps
  const saved = ws ? getPwaWorkspaceContext(ws.ws).pages : undefined
  const {
    q,
    setQ,
    cap,
    showMore,
    sort,
    setSort,
    rows,
    clear,
  } = usePagesController(supported, {
    excludeDatabases: true,
    initialQ: saved?.q,
    initialSort: saved?.sort,
    initialCap: saved?.cap,
  })

  useEffect(() => {
    if (!ws) return
    getPwaWorkspaceContext(ws.ws).pages = { q, sort, cap }
  }, [ws, q, sort, cap])

  const mobileSorted = sort.key === 'title' ? 'title' : 'updatedAt'
  const toggleMobileSort = () => setSort(s => (s.key === 'title' ? { key: 'updatedAt', dir: -1 } : { key: 'title', dir: 1 }))

  return (
    <div className="ios-pages-tab">
      <header className="ios-pages-head">
        <div className="ios-pages-title">
          <h1>{t('Pages')}</h1>
          <span className="ios-pages-count" dir="ltr">{new Intl.NumberFormat(locale()).format(rows.length)}</span>
        </div>
        <div className="ios-pages-head-acts">
          <button type="button" className="ios-trash-pill" aria-label={t('Sort')} onClick={toggleMobileSort}>
            <Icon name={mobileSorted === 'title' ? 'sort-asc' : 'sort'} size={14} />
            <span>{t(mobileSorted === 'title' ? 'Title' : 'Recent')}</span>
          </button>
          <button type="button" className="ios-trash-pill" onClick={() => go({ name: 'trash' })}>
            <Icon name="trash" size={14} />
            <span>{t('Trash')}</span>
          </button>
        </div>
      </header>

      <div className="ios-search-box">
        <Icon name="search" size={16} />
        <input
          type="search"
          value={q}
          dir="auto"
          enterKeyHint="search"
          placeholder={t('Search…')}
          aria-label={t('Search…')}
          onChange={e => setQ(e.target.value)}
        />
        {q && (
          <button type="button" className="ios-search-clear" aria-label={t('Clear')} onClick={() => setQ('')}>
            <Icon name="x" size={14} />
          </button>
        )}
      </div>

      {tagFilter.trim() && (
        <div className="ios-pages-active-tag" data-testid="pages-tag-filter">
          <span className="ios-fc-tag-pill is-active" dir="auto">#{tagFilter.trim()}</span>
          {onClearTagFilter && (
            <button type="button" className="ios-trash-pill" aria-label={t('Clear')} onClick={onClearTagFilter}>
              <Icon name="x" size={13} />
              <span>{t('Clear')}</span>
            </button>
          )}
        </div>
      )}

      <div
        className="pt-wrap ios-pages-list-wrap"
        onTouchStart={() => {
          if (document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'search') {
            document.activeElement.blur()
          }
        }}
      >
        {rows.length === 0 ? (
          <div className="ios-pages-empty-wrap">
            <p className="ios-pages-empty">{(q.trim() || tagFilter.trim()) ? t('No matching pages') : t('Create your first page below.')}</p>
            {(q.trim() || tagFilter.trim()) && (
              <button type="button" className="ios-trash-pill" onClick={() => { clear(); onClearTagFilter?.() }}>
                {t('Clear')}
              </button>
            )}
          </div>
        ) : (
          <div className="ios-grouped-card">
            {rows.slice(0, cap).map(({ p }) => {
              const excerpt = pageExcerpt(p.content)
              return (
                <SwipeDeleteRow
                  key={p.id}
                  onDelete={onDelete ? () => onDelete(p.id) : undefined}
                  onLongPress={pageMenu ? () => pageMenu(p.id, new DOMRect(0, 0, 0, 0)) : undefined}
                >
                  <div className="ios-page-row" data-testid="all-pages-row">
                    <button type="button" className="ios-page-row-main" onClick={() => onOpen(p.id)}>
                      <span className="ios-page-row-ic">
                        <PageIcon page={settings.showIcons ? p : { ...p, icon: undefined }} standardFolderIcon />
                      </span>
                      <span className="ios-page-row-body">
                        <span className="pt-title ios-page-row-title" dir={p.titleDir ?? 'auto'}>{p.title || t('Untitled')}</span>
                        <small className="ios-page-row-meta" dir={excerpt ? (p.excerptDir ?? 'auto') : undefined}>{excerpt || ago(p.updatedAt)}</small>
                      </span>
                      <Icon name="chevron-right" size={13} className="ds-flip ios-page-row-chev" />
                    </button>
                    {pageMenu && (
                      <button
                        type="button"
                        className="ios-page-row-more"
                        aria-label={t('Page actions')}
                        onClick={e => pageMenu(p.id, e.currentTarget.getBoundingClientRect())}
                      >
                        <Icon name="more-horizontal" size={16} />
                      </button>
                    )}
                  </div>
                </SwipeDeleteRow>
              )
            })}
          </div>
        )}
        {rows.length > cap && (
          <div className="pt-more">
            <Button variant="ghost" data-testid="pt-more" onClick={showMore}>
              {t('Show more')} ({rows.length - cap})
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
