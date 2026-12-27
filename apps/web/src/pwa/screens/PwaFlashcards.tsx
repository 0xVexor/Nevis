import { useEffect, useState } from 'react'
import type { DeckSort } from '@nevis/core'
import { Button, Icon } from '../../ds'
import { locale, t } from '../../i18n'
import { go } from '../../router'
import { FlashcardTags } from '../../shared/components/FlashcardTags'
import { ALL_DECKS_ID, FLASHCARD_GRADES, localizedFlashcardInterval, useFlashcardsController } from '../../shared/hooks/useFlashcardsController'
import type { Workspace } from '../../workspace'
import { PwaBottomSheet } from '../design-system'
import { getPwaWorkspaceContext } from '../navigation/pwaNavigation'

const DECK_SORT_OPTIONS: { value: DeckSort; label: string; icon: string }[] = [
  { value: 'title', label: 'By title', icon: 'sort-asc' },
  { value: 'due', label: 'Most due first', icon: 'clock' },
  { value: 'recent', label: 'Last reviewed first', icon: 'history' },
]

/**
 * Installed PWA Flashcards presentation.
 * Owns touch-first hero study card, compact stat tiles, 14-day activity bars,
 * native-style sort sheet, capsule tag pills, grouped deck list, and review stage.
 */
export function PwaFlashcards({ ws }: { ws: Workspace }) {
  const saved = getPwaWorkspaceContext(ws.ws).flashcards
  const fc = useFlashcardsController(ws, { query: saved.query, tagId: saved.tagId })
  const [sortOpen, setSortOpen] = useState(false)
  const activeSortOption = DECK_SORT_OPTIONS.find(o => o.value === fc.sort) ?? DECK_SORT_OPTIONS[0]!

  useEffect(() => {
    getPwaWorkspaceContext(ws.ws).flashcards = { query: fc.query, tagId: fc.activeTag }
  }, [ws.ws, fc.query, fc.activeTag])

  if (!fc.data) {
    return (
      <div className="ios-fc-screen" data-testid="flashcards">
        {fc.loadError ? (
          <div className="ios-empty-card" role="alert">
            <span className="ios-empty-ic"><Icon name="cloud-off" size={24} /></span>
            <p>{t('Could not complete the action. Please try again.')}</p>
            <Button onClick={fc.reload}>{t('Try again')}</Button>
          </div>
        ) : (
          <div className="ios-route-loading" role="status">
            <span className="ios-spinner" aria-hidden="true" />
            <span>{t('Loading…')}</span>
          </div>
        )}
      </div>
    )
  }

  if (fc.deck === null) {
    return (
      <div ref={fc.rootRef} tabIndex={-1} className="ios-fc-screen" data-testid="flashcards">
        <div className="ios-fc-head">
          <h1>{t('Flashcards')}</h1>
          <p>{t('Every toggle block is a card: its title asks, its content answers')}</p>
        </div>
        {fc.cards.length === 0 ? (
          <div className="ios-empty-card" data-testid="no-cards">
            <span className="ios-empty-ic"><Icon name="cards" size={26} /></span>
            <b>{t('No cards yet')}</b>
            <p>{t('Add a toggle to any page with /toggle. Write the question as its title and the answer inside.')}</p>
          </div>
        ) : (
          <>
            <section className="ios-fc-hero">
              <div className="ios-fc-hero-top">
                <span className={'ios-fc-badge' + (fc.due.length === 0 ? ' is-done' : '')}>
                  <Icon name={fc.due.length > 0 ? 'cards' : 'check-circle'} size={13} />
                  {t(fc.due.length > 0 ? 'Ready to study' : 'You are up to date')}
                </span>
                {fc.due.length > 0 && <small>{t('About {m} min. Cards you miss come back before the session ends.', { m: fc.num(fc.minutes) }).split('.')[0]}</small>}
              </div>
              <h2 data-testid="fc-due">
                {fc.due.length === 0 ? t('You are up to date') : fc.due.length === 1 ? t('1 card is waiting') : t('{n} cards are waiting', { n: fc.num(fc.due.length) })}
              </h2>
              {fc.next && <p className="ios-fc-preview" dir={fc.next.questionDir ?? 'auto'}>{fc.next.question}</p>}
              {fc.due.length > 0 ? (
                <button type="button" className="ios-fc-start-btn" data-testid="fc-start" onClick={() => fc.start(ALL_DECKS_ID)}>
                  <span>{t('Start review')}</span>
                  <Icon name="arrow-right" size={16} className="ds-flip" />
                </button>
              ) : (
                <p className="ios-fc-upcoming">
                  {Number.isFinite(fc.upcoming)
                    ? t('Next card is due {when}.', { when: new Date(fc.upcoming).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) })
                    : t('Nothing is scheduled yet')}
                </p>
              )}
            </section>

            <div className="ios-fc-stats">
              <div className="ios-fc-stat is-orange"><b>{fc.num(fc.reviewedToday)}</b><small>{t('reviewed today')}</small></div>
              <div className="ios-fc-stat is-red"><b>{fc.num(fc.streak)}</b><small>{t('day streak')}</small></div>
              <div className="ios-fc-stat is-blue"><b>{fc.num(fc.dueTomorrow)}</b><small>{t('due tomorrow')}</small></div>
              <div className="ios-fc-stat is-accent"><b>{fc.num(fc.times.length)}</b><small>{t('reviews in total')}</small></div>
            </div>

            <section className="ios-fc-activity">
              <header>
                <b>{t('Last 14 days')}</b>
                <small>{t('{n} reviews in these 14 days', { n: fc.num(fc.chart.reduce((a, d) => a + d.count, 0)) })}</small>
              </header>
              <div className="mhs-activity-bars">
                {fc.chart.map((d, i) => {
                  const isToday = i === fc.chart.length - 1
                  const pct = d.count === 0 ? 14 : Math.max(24, Math.round((d.count / fc.chartMax) * 100))
                  return (
                    <span
                      key={d.day}
                      className={'mhs-activity-bar' + (d.count > 0 ? ' is-active' : '') + (isToday && d.count > 0 ? ' is-today' : '')}
                      style={{ height: `${pct}%` }}
                    />
                  )
                })}
              </div>
            </section>

            <section className="ios-fc-decks">
              <div className="ios-fc-decks-head">
                <h3>{t('Decks')}</h3>
                <button
                  type="button"
                  className="ios-fc-sort-btn"
                  aria-label={t('Sort decks')}
                  aria-haspopup="dialog"
                  aria-expanded={sortOpen}
                  data-testid="fc-sort"
                  data-sort-value={fc.sort}
                  onClick={() => setSortOpen(true)}
                >
                  <Icon name="sort" size={14} />
                  <span>{t(activeSortOption.label)}</span>
                  <Icon name="chevron-down" size={13} />
                </button>
              </div>
              <div className="ios-search-box ios-fc-search">
                <Icon name="search" size={16} />
                <input
                  type="search"
                  dir="auto"
                  enterKeyHint="search"
                  value={fc.query}
                  placeholder={t('Find a deck')}
                  aria-label={t('Find a deck')}
                  onChange={e => fc.setQuery(e.target.value)}
                />
                {fc.query && (
                  <button type="button" className="ios-search-clear" aria-label={t('Clear')} onClick={() => fc.setQuery('')}>
                    <Icon name="x" size={14} />
                  </button>
                )}
              </div>
              {fc.tagIds.length > 0 && (
                <div className="ios-fc-tags" role="group" aria-label={t('Filter decks by tag')}>
                  <button
                    type="button"
                    className={'ios-fc-tag-pill' + (!fc.activeTag ? ' is-active' : '')}
                    aria-pressed={!fc.activeTag}
                    data-active={!fc.activeTag || undefined}
                    onClick={() => fc.setTagId('')}
                  >
                    {t('All decks')}
                  </button>
                  {fc.tagIds.map(id => {
                    const active = fc.activeTag === id
                    return (
                      <button
                        key={id}
                        type="button"
                        className={'ios-fc-tag-pill' + (active ? ' is-active' : '')}
                        dir="auto"
                        aria-pressed={active}
                        data-active={active || undefined}
                        data-testid="fc-tag"
                        onClick={() => fc.setTagId(active ? '' : id)}
                      >
                        #{fc.tagName(id)}
                      </button>
                    )
                  })}
                </div>
              )}
              <PwaBottomSheet open={sortOpen} title={t('Sort decks')} onClose={() => setSortOpen(false)}>
                <div className="ios-sheet-group" role="menu" aria-label={t('Sort decks')}>
                  {DECK_SORT_OPTIONS.map(opt => {
                    const selected = fc.sort === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        data-testid={`fc-sort-opt-${opt.value}`}
                        className={'ios-sheet-row' + (selected ? ' is-selected' : '')}
                        onClick={() => {
                          fc.setSort(opt.value)
                          setSortOpen(false)
                        }}
                      >
                        <span className="ios-sheet-row-icon" aria-hidden="true">
                          <Icon name={opt.icon} size={17} />
                        </span>
                        <span className="ios-sheet-row-text">
                          <b>{t(opt.label)}</b>
                        </span>
                        {selected && (
                          <span className="ios-sheet-row-check" aria-hidden="true">
                            <Icon name="check" size={16} />
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </PwaBottomSheet>
              <div className="ios-grouped-card" data-testid="fc-decks">
                {fc.rows.length === 0 && <div className="ds-empty" role="status">{t('No deck matches')}</div>}
                {fc.rows.map(d => {
                  const pct = d.total ? Math.round((d.learned / d.total) * 100) : 0
                  const group = d.kind === 'group'
                  const open = group && (fc.query !== '' || !fc.closed.has(d.id))
                  const practice = !group && d.due === 0
                  return (
                    <div key={`${d.kind}:${d.id}`} className="ios-fc-deck" data-kind={d.kind} data-testid={group ? 'fc-group' : 'fc-deck'} style={{ paddingInlineStart: `${d.depth * 20}px` }}>
                      {group && (
                        <button type="button" className="ios-ds-icon-btn fc-group-toggle" aria-expanded={open} aria-label={open ? t('Close') : t('Open')} onClick={() => fc.toggleGroup(d.id)}>
                          <Icon name={open ? 'folder-open' : 'folder'} size={16} />
                        </button>
                      )}
                      <button type="button" className="ios-fc-deck-main" disabled={group && !d.due} onClick={() => fc.start(d.id, group, practice)}>
                        {!group && <span className="ios-page-row-ic"><Icon name="cards" size={16} /></span>}
                        <span className="ios-fc-deck-info">
                          <b dir={fc.titleDirOf.get(d.id) ?? 'auto'}>{d.title}</b>
                          <small>{t(d.total === 1 ? '1 card, {m} learned' : '{n} cards, {m} learned', { n: fc.num(d.total), m: fc.num(d.learned) })}</small>
                          <span className="ios-fc-deck-bar"><i style={{ width: `${pct}%` }} /></span>
                        </span>
                        <span className={'ios-fc-due-pill' + (d.due === 0 ? ' is-practice' : '')}>
                          {d.due ? t('{n} due', { n: fc.num(d.due) }) : group ? t('Up to date') : t('Practice')}
                        </span>
                      </button>
                    </div>
                  )
                })}
              </div>
            </section>
          </>
        )}
      </div>
    )
  }

  return (
    <div ref={fc.rootRef} tabIndex={-1} className="ios-fc-review" data-testid="fc-review">
      <header className="ios-fc-review-top">
        <button type="button" className="ios-ds-icon-btn" aria-label={t('Close')} disabled={fc.rating} onClick={fc.endSession}>
          <Icon name="x" size={16} />
        </button>
        <b dir={fc.deck !== ALL_DECKS_ID ? (fc.titleDirOf.get(fc.deck) ?? 'auto') : 'auto'}>{fc.deckTitle}</b>
        {fc.card ? <span className="ios-fc-counter">{t('{n} of {m}', { n: fc.num(fc.done + 1), m: fc.num(fc.total) })}</span> : <span className="ios-sub-header-end" />}
      </header>
      <div className="ios-fc-review-progress"><i style={{ width: `${fc.pct}%` }} /></div>
      {!fc.card ? (
        <div className="ios-empty-card ios-fc-done" data-testid="fc-done">
          <span className="ios-empty-ic"><Icon name="check-circle" size={28} /></span>
          <b>{t('All done for now')}</b>
          <p>{fc.done ? t(fc.done === 1 ? 'You reviewed 1 card.' : 'You reviewed {n} cards.', { n: fc.num(fc.done) }) : ''}</p>
          <Button variant="primary" disabled={fc.rating} onClick={fc.endSession}>{t('Back to decks')}</Button>
        </div>
      ) : (
        <div className="ios-fc-stage">
          <article className="ios-fc-card" onClick={() => { if (!fc.shown) fc.setShown(true) }}>
            <button type="button" className="fc-source" onClick={e => { e.stopPropagation(); go({ name: 'page', id: fc.card!.pageId }) }} dir={fc.titleDirOf.get(fc.card.pageId) ?? 'auto'}>
              {fc.titleOf.get(fc.card.pageId) || t('Untitled')}
              <Icon name="arrow-up-right" size={13} className="ds-flip" />
            </button>
            <h2 className="fc-q" dir={fc.card.questionDir ?? 'auto'} data-testid="fc-question" data-long={fc.card.question.length > 90 || undefined}>{fc.card.question}</h2>
            <div onClick={e => e.stopPropagation()}><FlashcardTags ws={ws} cardId={fc.card.id} pageId={fc.card.pageId} /></div>
            {!fc.shown && <p className="ios-fc-tap-hint">{t('Tap card or button to reveal answer')}</p>}
            {fc.shown && (
              <div className="ios-fc-answer tiptap" data-testid="fc-answer" dir={fc.card.answerDir ?? undefined}>
                {fc.card.answer.split('\n').map((l, i) => <p key={i} dir={fc.card!.answerDirs?.[i] ?? fc.card!.answerDir ?? 'auto'}>{l}</p>)}
              </div>
            )}
          </article>
          {!fc.shown ? (
            <button type="button" className="ios-fc-show-btn" data-testid="fc-show" onClick={() => fc.setShown(true)}>
              {t('Show answer')}
            </button>
          ) : (
            <div className="ios-fc-grades" role="group" aria-label={t('How well did you know it?')}>
              {FLASHCARD_GRADES.map(({ grade, name, tone }) => (
                <button key={grade} type="button" className="ios-fc-grade" data-tone={tone} data-testid={`fc-grade-${grade}`} disabled={fc.rating} onClick={() => void fc.rate(grade)}>
                  <b>{t(name)}</b>
                  <small>{localizedFlashcardInterval(fc.rec, grade, Date.now())}</small>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
