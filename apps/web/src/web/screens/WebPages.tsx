import { useContext, useEffect } from 'react'
import { Button, ChipButton, Dropdown, Icon, Screen, SearchField, Tag, contextMenuAnchor, useMenu, type MenuItem } from '../../ds'
import { iconNode } from '../../ds/iconSet'
import { locale, t } from '../../i18n'
import { usePagesController, type PagesSortKey, type PagesStatusFilter } from '../../shared/hooks/usePagesController'
import { ago } from '../../shell/ago'
import { STATUS } from '../../shell/meta'
import type { Page, PageStatus } from '../../shell/model'
import { PageContextMenu } from '../../shell/pageContextMenu'
import { PageStatusChip } from '../../shell/PageStatusChip'

const SHOWN_TAGS = 2

export interface WebPagesProps {
  pages: Page[]
  onOpen: (id: string) => void
  onStatus: (id: string, s: PageStatus | undefined) => void
  onClose: () => void
}

/**
 * Browser Web & Tauri Desktop All Pages table screen.
 * Owns sortable columns, status dropdown, tag chip bar, keyboard Escape handling,
 * and right-click context menus.
 */
export function WebPages({ pages, onOpen, onStatus, onClose }: WebPagesProps) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && e.key === 'Escape' && !document.querySelector('[role="dialog"], .ds-pop, .ds-menu')) onClose()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  const pageMenu = useContext(PageContextMenu)
  const { open: openMenu, menu } = useMenu()
  const {
    q,
    setQ,
    status,
    setStatus,
    cap,
    showMore,
    sort,
    toggleSort,
    real,
    rows,
    tagList,
    chipTags,
    moreTags,
    isOn,
    toggleTag,
    filtered,
    clear,
    shortPath,
  } = usePagesController(pages)

  const tagMenu = (list: string[]): MenuItem[] => list.map(tag => ({ label: '#' + tag, raw: true, checked: isOn(tag), onSelect: () => toggleTag(tag) }))
  const open = (id: string) => { onOpen(id); onClose() }

  const head = (key: PagesSortKey, label: string, className?: string) => (
    <th className={className} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="pt-sort" data-on={sort.key === key || undefined} onClick={() => toggleSort(key)}>
        {label}
        <Icon name={sort.key === key && sort.dir === -1 ? 'arrow-down' : 'arrow-up'} size={13} />
      </button>
    </th>
  )

  return (
    <Screen width="wide" title={t('All pages')} description={filtered ? t('{n} of {total} pages', { n: rows.length, total: real.length }) : t('{n} pages', { n: real.length })}>
      <div className="pt-filters">
        <SearchField className="pt-search" value={q} onChange={setQ} label={t('Filter pages')} placeholder={t('Filter by title, tag or path…')} clearLabel={t('Clear')} autoFocus />
        <Dropdown<PagesStatusFilter>
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'All statuses' },
            { value: 'none', label: 'No status' },
            ...(Object.keys(STATUS) as PageStatus[]).map(s => ({ value: s, label: STATUS[s].label })),
          ]}
        />
        {filtered && (
          <Button variant="ghost" icon={<Icon name="x" size={15} />} onClick={clear}>
            {t('Clear filters')}
          </Button>
        )}
      </div>
      {tagList.length > 0 && (
        <div className="pt-tags" role="group" aria-label={t('Filter by tag')}>
          {chipTags.map(tag => (
            <ChipButton key={tag} aria-pressed={isOn(tag)} icon={<Icon name="hash" size={13} />} onClick={() => toggleTag(tag)}>
              <span dir="auto">{tag}</span>
            </ChipButton>
          ))}
          {moreTags.length > 0 && (
            <ChipButton aria-haspopup="menu" onClick={e => openMenu(tagMenu(moreTags), e.currentTarget)}>
              {t('{n} more', { n: moreTags.length })}
              <Icon name="chevron-down" size={14} />
            </ChipButton>
          )}
        </div>
      )}

      <div className="ds-table-wrap pt-wrap">
        <table className="ds-table pt">
          <thead>
            <tr>
              {head('title', t('Page'))}
              {head('path', t('Path'), 'pt-col-path')}
              <th className="pt-col-tags">{t('Tags')}</th>
              {head('status', t('Status'))}
              {head('words', t('Words'), 'pt-num pt-col-words')}
              {head('updatedAt', t('Updated'), 'pt-num')}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="pt-none">
                  <div className="ds-empty">
                    <Icon name="search" />
                    <b>{t('No pages match these filters')}</b>
                    <Button size="sm" onClick={clear}>
                      {t('Clear filters')}
                    </Button>
                  </div>
                </td>
              </tr>
            )}
            {rows.slice(0, cap).map(({ p, path, words }) => (
              <tr key={p.id} data-testid="all-pages-row" onClick={() => open(p.id)} onContextMenu={pageMenu ? e => pageMenu(p.id, contextMenuAnchor(e)) : undefined}>
                <td>
                  <button type="button" className="pt-title" onClick={e => { e.stopPropagation(); open(p.id) }}>
                    <span className="pt-ic">{iconNode(p.icon, 16, <Icon name="file-text" size={16} />)}</span>
                    <span dir={p.titleDir ?? 'auto'}>{p.title || t('Untitled')}</span>
                  </button>
                </td>
                <td className="pt-path pt-col-path" dir="auto" title={path || undefined}>
                  {path ? shortPath(path) : '—'}
                </td>
                <td className="pt-col-tags" onClick={e => e.stopPropagation()}>
                  <span className="pt-tag-list">
                    {(p.tags ?? []).slice(0, SHOWN_TAGS).map(tag => (
                      <Tag key={tag} label={tag} onOpen={() => toggleTag(tag)} openLabel={t('Show pages with this tag')} />
                    ))}
                    {(p.tags?.length ?? 0) > SHOWN_TAGS && (
                      <ChipButton
                        className="pt-tag-more"
                        aria-haspopup="menu"
                        aria-label={t('{n} more tags', { n: p.tags!.length - SHOWN_TAGS })}
                        title={p.tags!.slice(SHOWN_TAGS).join(', ')}
                        onClick={e => openMenu(tagMenu(p.tags!.slice(SHOWN_TAGS)), e.currentTarget)}
                      >
                        +{(p.tags!.length - SHOWN_TAGS).toLocaleString(locale())}
                      </ChipButton>
                    )}
                  </span>
                </td>
                <td onClick={e => e.stopPropagation()}>
                  <PageStatusChip status={p.status} onChange={s => onStatus(p.id, s)} />
                </td>
                <td className="pt-num pt-col-words">{words.toLocaleString(locale())}</td>
                <td className="pt-num">{ago(p.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > cap && (
          <div className="pt-more">
            <Button variant="ghost" data-testid="pt-more" onClick={showMore}>
              {t('Show more')} ({rows.length - cap})
            </Button>
          </div>
        )}
      </div>
      {menu}
    </Screen>
  )
}
