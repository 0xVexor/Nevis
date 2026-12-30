import { useContext } from 'react'
import { getSettings } from '../deviceSettings'
import { Icon, SwipeDeleteRow } from '../ds'
import { t } from '../i18n'
import { go } from '../router'
import { useLongPress } from '../shared/hooks/useLongPress'
import { ago } from '../shell/ago'
import { BrandMark } from '../shell/BrandMark'
import { pageExcerpt } from '../shell/docNode'
import type { Page, Task } from '../shell/model'
import { PageContextMenu } from '../shell/pageContextMenu'
import { PageIcon } from '../shell/PageIcon'

function greetingLabel(now = new Date()): string {
  const hour = now.getHours()
  if (hour < 12) return t('Good morning')
  if (hour < 18) return t('Good afternoon')
  return t('Good evening')
}

function todayDateLabel(now = new Date()): string {
  const lang = getSettings().lang
  try {
    if (lang === 'fa') {
      return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }).format(now)
    }
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    }).format(now)
  } catch {
    return now.toLocaleDateString()
  }
}

export function MobileHomeStudy({
  pages,
  allCount,
  tasks = [],
  dueCards = null,
  totalCards = 0,
  reviewTimes = [],
  workspaceName,
  online = true,
  showIcons = true,
  onOpen,
  onNew,
  onAll,
  onDelete,
  onWorkspaces,
}: {
  pages: Page[]
  allCount?: number
  tasks?: Task[]
  dueCards?: number | null
  totalCards?: number
  reviewTimes?: number[]
  workspaceName?: string
  online?: boolean
  showIcons?: boolean
  onOpen: (id: string) => void
  onNew: () => void
  onAll: () => void
  onDelete?: (id: string) => void
  onWorkspaces?: () => void
}) {
  const pageMenu = useContext(PageContextMenu)
  const documents = pages
    .filter(p => !p.deletedAt && p.kind !== 'folder' && !p.database)
    .sort((a, b) => b.updatedAt - a.updatedAt)
  const latest = documents[0]
  const recents = documents.slice(1, 6)
  const heroLongPress = useLongPress(
    latest && pageMenu ? () => pageMenu(latest.id, new DOMRect(0, 0, 0, 0)) : undefined,
  )
  const now = new Date()
  const weekAgo = now.getTime() - 7 * 86_400_000
  const recentWeekCount = documents.filter(p => p.updatedAt >= weekAgo).length
  const openTasksCount = tasks.filter(task => !task.checked).length
  const itemCount = allCount ?? pages.filter(p => !p.deletedAt).length

  // 14-day activity buckets (matching iOS HomeActivityCard: page edits + flashcard reviews)
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const counts = Array.from({ length: 14 }, (_, idx) => {
    const startMs = todayStart - (13 - idx) * 86_400_000
    const endMs = startMs + 86_400_000
    const edited = documents.filter(p => p.updatedAt >= startMs && p.updatedAt < endMs).length
    const reviewed = reviewTimes.filter(ts => ts >= startMs && ts < endMs).length
    return edited + reviewed
  })
  const maxCount = Math.max(1, ...counts)
  const activeDays = counts.filter(c => c > 0).length

  return (
    <div className="mobile-home-study" data-testid="mobile-home-study">
      <div className="mhs-greet">
        <div className="mhs-greet-text">
          <time className="mhs-date">{todayDateLabel(now)}</time>
          <h1>{greetingLabel(now)}</h1>
        </div>
        <button
          type="button"
          className={'mhs-cloud-pill' + (online ? '' : ' is-offline')}
          onClick={onWorkspaces}
          disabled={!onWorkspaces}
        >
          <Icon name={online ? 'cloud' : 'cloud-off'} size={13} />
          <span dir="auto">{online ? (workspaceName || t('Notes')) : t('Offline')}</span>
        </button>
      </div>

      <section className="mhs-continue" aria-label={t('Continue writing')}>
        {latest ? (
          <button type="button" className="mhs-card" {...heroLongPress} onClick={() => onOpen(latest.id)}>
            <span className="mhs-card-watermark" aria-hidden="true"><BrandMark size={86} /></span>
            <span className="mhs-card-top">
              <span className="mhs-card-meta">
                <Icon name="bookmark" size={13} />
                {t('Continue writing')}
              </span>
              <time className="mhs-card-time">{ago(latest.updatedAt)}</time>
            </span>
            <span className="mhs-card-title-row">
              {showIcons && latest.icon && (
                <PageIcon page={latest} />
              )}
              <strong dir={latest.titleDir ?? 'auto'}>{latest.title || t('Untitled')}</strong>
            </span>
            <span className="mhs-excerpt" dir={latest.excerptDir ?? 'auto'}>
              {pageExcerpt(latest.content) || t('Your calm desk for notes, ideas, and structured thinking.')}
            </span>
            <span className="mhs-card-foot">
              {recentWeekCount > 0 ? (
                <span className="mhs-week-dot">
                  <i aria-hidden="true" />
                  {t('{n} active this week', { n: recentWeekCount })}
                </span>
              ) : <span />}
              <span className="mhs-keep-btn">
                {t('Keep writing')}
                <Icon name="arrow-right" size={14} className="ds-flip" />
              </span>
            </span>
          </button>
        ) : (
          <button type="button" className="mhs-card mhs-empty" onClick={onNew}>
            <span className="mhs-card-watermark" aria-hidden="true"><BrandMark size={86} /></span>
            <span className="mhs-card-top">
              <span className="mhs-card-meta">
                <Icon name="file" size={13} />
                {t('New page')}
              </span>
            </span>
            <span className="mhs-card-title-row">
              <strong>{t('Your first note')}</strong>
            </span>
            <span className="mhs-excerpt">{t('Your calm desk for notes, ideas, and structured thinking.')}</span>
            <span className="mhs-card-foot">
              <span />
              <span className="mhs-keep-btn">
                {t('New page')}
                <Icon name="plus" size={14} />
              </span>
            </span>
          </button>
        )}
      </section>

      <section className="mhs-tiles" aria-label={t('Quick actions')}>
        <button type="button" className="mhs-tile" onClick={onNew}>
          <span className="mhs-tile-ic mhs-tile-ic--accent"><Icon name="pencil" size={17} /></span>
          <span className="mhs-tile-text">
            <b>{t('Quick note')}</b>
            <small>{t('Start blank')}</small>
          </span>
        </button>

        <button type="button" className="mhs-tile" onClick={() => go({ name: 'tasks' })}>
          <span className="mhs-tile-ic mhs-tile-ic--green"><Icon name="checklist" size={17} /></span>
          <span className="mhs-tile-text">
            <b>{t('Tasks')}</b>
            <small>{openTasksCount > 0 ? t('{n} open', { n: openTasksCount }) : t('Inbox & lists')}</small>
          </span>
        </button>

        <button type="button" className="mhs-tile" onClick={() => go({ name: 'cards' })}>
          <span className="mhs-tile-ic mhs-tile-ic--purple"><Icon name="cards" size={17} /></span>
          <span className="mhs-tile-text">
            <b>{t('Flashcards')}</b>
            <small>
              {dueCards && dueCards > 0
                ? t('{n} due', { n: dueCards })
                : totalCards > 0
                  ? t('{n} cards', { n: totalCards })
                  : t('From toggles')}
            </small>
          </span>
        </button>

        <button type="button" className="mhs-tile" onClick={() => go({ name: 'files' })}>
          <span className="mhs-tile-ic mhs-tile-ic--orange"><Icon name="folder" size={17} /></span>
          <span className="mhs-tile-text">
            <b>{t('Files')}</b>
            <small>{t('{n} items', { n: itemCount })}</small>
          </span>
        </button>
      </section>

      <section className="mhs-activity" aria-label={t('14-day activity')}>
        <header>
          <span>
            <Icon name="chart-bar" size={14} />
            <b>{t('14-day activity')}</b>
          </span>
          <small>{t('{n} active days', { n: activeDays })}</small>
        </header>
        <div className="mhs-activity-bars" aria-hidden="true">
          {counts.map((count, idx) => {
            const isToday = idx === 13
            const pct = count === 0 ? 14 : Math.max(24, Math.round((count / maxCount) * 100))
            return (
              <span
                key={idx}
                className={'mhs-activity-bar' + (count > 0 ? ' is-active' : '') + (isToday && count > 0 ? ' is-today' : '')}
                style={{ height: `${pct}%`, opacity: count > 0 && !isToday ? 0.42 + 0.48 * (pct / 100) : undefined }}
              />
            )
          })}
        </div>
      </section>

      {recents.length > 0 && (
        <section className="mhs-recent" aria-labelledby="mhs-recent-title">
          <header>
            <h2 id="mhs-recent-title">{t('Recent pages')}</h2>
            <button type="button" className="mhs-see-all" onClick={onAll}>
              {t('See all')}
              <Icon name="chevron-right" size={13} className="ds-flip" />
            </button>
          </header>
          <div className="mhs-recent-card">
            {recents.map(page => {
              const excerpt = pageExcerpt(page.content)
              return (
                <SwipeDeleteRow
                  key={page.id}
                  onDelete={onDelete ? () => onDelete(page.id) : undefined}
                  onLongPress={pageMenu ? () => pageMenu(page.id, new DOMRect(0, 0, 0, 0)) : undefined}
                  className="mhs-row-swipe"
                >
                  <div className="mhs-row">
                    <button type="button" className="mhs-row-btn" onClick={() => onOpen(page.id)}>
                      <span className="mhs-row-ic">
                        <PageIcon page={showIcons ? page : { id: page.id, kind: page.kind }} />
                      </span>
                      <span className="mhs-row-main">
                        <strong dir={page.titleDir ?? 'auto'}>{page.title || t('Untitled')}</strong>
                        <small dir={page.excerptDir ?? 'auto'}>{excerpt || ago(page.updatedAt)}</small>
                      </span>
                      {excerpt && <time className="mhs-row-time">{ago(page.updatedAt)}</time>}
                    </button>
                    {pageMenu && (
                      <button
                        type="button"
                        className="ios-page-row-more"
                        aria-label={t('Page actions')}
                        onClick={(e) => pageMenu(page.id, e.currentTarget.getBoundingClientRect())}
                      >
                        <Icon name="more-horizontal" size={16} />
                      </button>
                    )}
                  </div>
                </SwipeDeleteRow>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
