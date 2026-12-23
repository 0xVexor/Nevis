import { AnimatePresence, motion } from 'motion/react'
import type { CSSProperties } from 'react'
import type { DeckSort } from '@nevis/core'
import { Button, ChipButton, Icon, Screen, SearchField, Stats, dirOf, useMenu, useUIMotion } from '../../ds'
import { locale, t } from '../../i18n'
import { go } from '../../router'
import { FlashcardTags } from '../../shared/components/FlashcardTags'
import { ALL_DECKS_ID, FLASHCARD_GRADES, localizedFlashcardInterval, useFlashcardsController } from '../../shared/hooks/useFlashcardsController'
import { commandHint } from '../../shortcutCommands'
import type { Workspace } from '../../workspace'

/**
 * Browser Web & Tauri Desktop Flashcards presentation.
 * Owns desktop card-stack overview, right-click deck menus, keyboard shortcut badges,
 * and desktop review stage animations.
 */
export function WebFlashcards({ ws }: { ws: Workspace }) {
  const motionOf = useUIMotion()
  const { open: openMenu, menu } = useMenu()
  const fc = useFlashcardsController(ws)

  if (!fc.data) {
    return (
      <Screen title={t('Flashcards')}>
        <div className="ds-empty" role="status">
          {fc.loadError ? (
            <>
              <span>{t('Could not complete the action. Please try again.')}</span>
              <Button onClick={fc.reload}>{t('Try again')}</Button>
            </>
          ) : t('Loading…')}
        </div>
      </Screen>
    )
  }

  if (fc.deck === null) {
    return (
      <Screen title={t('Flashcards')} description={t('Every toggle block is a card: its title asks, its content answers')}>
        <div ref={fc.rootRef} tabIndex={-1} style={{ outline: 'none' }} data-testid="flashcards">
          {fc.cards.length === 0 ? (
            <div className="ds-empty ds-empty--framed" data-testid="no-cards">
              <Icon name="toggle" />
              <b>{t('No cards yet')}</b>
              <span>{t('Add a toggle to any page with /toggle. Write the question as its title and the answer inside.')}</span>
            </div>
          ) : (
            <>
              <section className="fc-today" aria-labelledby="fc-today">
                <div className="fc-stack" data-empty={!fc.due.length || undefined} aria-hidden="true">
                  <span className="fc-stack-card" /><span className="fc-stack-card" />
                  <span className="fc-stack-card fc-stack-top">
                    {fc.due.length > 0 && fc.next ? (
                      <>
                        <small dir={fc.titleDirOf.get(fc.next.pageId) ?? 'auto'}>{fc.titleOf.get(fc.next.pageId) || t('Untitled')}</small>
                        <b dir={fc.next.questionDir ?? 'auto'}>{fc.next.question}</b>
                      </>
                    ) : <Icon name="check-circle" size={28} />}
                  </span>
                </div>
                <div className="fc-today-text">
                  <h2 id="fc-today" data-testid="fc-due">
                    {fc.due.length === 0 ? t('You are up to date') : fc.due.length === 1 ? t('1 card is waiting') : t('{n} cards are waiting', { n: fc.num(fc.due.length) })}
                  </h2>
                  <p>
                    {fc.due.length > 0
                      ? t('About {m} min. Cards you miss come back before the session ends.', { m: fc.num(fc.minutes) })
                      : Number.isFinite(fc.upcoming)
                        ? t('Next card is due {when}.', { when: new Date(fc.upcoming).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) })
                        : t('Nothing is scheduled yet')}
                  </p>
                  {fc.due.length > 0 && (
                    <Button variant="primary" className="fc-start" data-testid="fc-start" onClick={() => fc.start(ALL_DECKS_ID)}>
                      {t('Start review')}<kbd className="ds-kbd">{commandHint('Start review')}</kbd>
                    </Button>
                  )}
                  <Stats className="fc-facts" label={t('Statistics')} items={[
                    { label: t('reviewed today'), value: fc.num(fc.reviewedToday) },
                    { label: t('day streak'), value: fc.num(fc.streak) },
                    { label: t('due tomorrow'), value: fc.num(fc.dueTomorrow) },
                    { label: t('reviews in total'), value: fc.num(fc.times.length) },
                  ]} />
                </div>
              </section>
              <section className="fc-section" aria-labelledby="fc-decks">
                <h2 id="fc-decks">{t('Decks')}</h2>
                <div className="fc-deck-tools">
                  <SearchField className="fc-deck-search" value={fc.query} onChange={fc.setQuery} label={t('Find a deck')} placeholder={t('Find a deck')} clearLabel={t('Clear')} />
                  <select className="ds-command-select fc-deck-sort" aria-label={t('Sort decks')} data-testid="fc-sort" value={fc.sort} onChange={e => fc.setSort(e.target.value as DeckSort)}>
                    <option value="title">{t('By title')}</option>
                    <option value="due">{t('Most due first')}</option>
                    <option value="recent">{t('Last reviewed first')}</option>
                  </select>
                </div>
                {fc.tagIds.length > 0 && (
                  <div className="fc-deck-tags" role="group" aria-label={t('Filter decks by tag')}>
                    <ChipButton aria-pressed={!fc.activeTag} data-active={!fc.activeTag || undefined} onClick={() => fc.setTagId('')}>{t('All decks')}</ChipButton>
                    {fc.tagIds.map(id => (
                      <ChipButton key={id} dir="auto" aria-pressed={fc.activeTag === id} data-active={fc.activeTag === id || undefined} data-testid="fc-tag" onClick={() => fc.setTagId(fc.activeTag === id ? '' : id)}>
                        #{fc.tagName(id)}
                      </ChipButton>
                    ))}
                  </div>
                )}
                <div className="ds-list ds-list--framed" data-testid="fc-decks">
                  {fc.rows.length === 0 && <div className="ds-empty" role="status">{t('No deck matches')}</div>}
                  {fc.rows.map(d => {
                    const pct = d.total ? Math.round((d.learned / d.total) * 100) : 0
                    const group = d.kind === 'group'
                    const open = group && (fc.query !== '' || !fc.closed.has(d.id))
                    return (
                      <div
                        key={`${d.kind}:${d.id}`}
                        className="ds-list-row fc-deck"
                        data-kind={d.kind}
                        data-testid={group ? 'fc-group' : 'fc-deck'}
                        dir={dirOf(d.title)}
                        style={{ paddingInlineStart: `calc(var(--ds-s4) + ${d.depth * 24}px)` }}
                        onContextMenu={e => openMenu([
                          { label: 'Review', icon: <Icon name="cards" />, disabled: !d.due, onSelect: () => fc.start(d.id, group) },
                          { label: 'Open source page', icon: <Icon name="file" />, onSelect: () => go({ name: 'page', id: d.id }) },
                        ], e)}
                      >
                        {group ? (
                          <button type="button" className="fc-deck-ic fc-group-toggle" aria-expanded={open} aria-label={open ? t('Close') : t('Open')} onClick={() => fc.toggleGroup(d.id)}>
                            <Icon name={open ? 'folder-open' : 'folder'} />
                          </button>
                        ) : <span className="fc-deck-ic"><Icon name="cards" /></span>}
                        <span className="ds-list-main">
                          <b dir={fc.titleDirOf.get(d.id) ?? 'auto'}>{d.title}</b>
                          <small>{t(d.total === 1 ? '1 card, {m} learned' : '{n} cards, {m} learned', { n: fc.num(d.total), m: fc.num(d.learned) })}</small>
                        </span>
                        <span className="ds-progress fc-meter" role="progressbar" aria-label={t('Learned')} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                          <i style={{ inlineSize: pct + '%' }} />
                        </span>
                        <span className="fc-due" data-zero={!d.due || undefined}>{d.due ? t('{n} due', { n: fc.num(d.due) }) : t('Up to date')}</span>
                        <Button size="sm" variant={d.due ? 'default' : 'ghost'} disabled={!d.due} onClick={() => fc.start(d.id, group)}>{t('Review')}</Button>
                      </div>
                    )
                  })}
                </div>
              </section>
              <section className="fc-section" aria-labelledby="fc-days">
                <div className="fc-chart-head">
                  <h2 id="fc-days">{t('Last 14 days')}</h2>
                  <span>{t('{n} reviews in these 14 days', { n: fc.num(fc.chart.reduce((a, d) => a + d.count, 0)) })}</span>
                </div>
                <div className="fc-days" role="list" aria-label={t('Reviews per day')}>
                  {fc.chart.map((d, i) => (
                    <span
                      key={d.day}
                      role="listitem"
                      className="fc-day"
                      data-today={i === fc.chart.length - 1 || undefined}
                      style={{ '--level': d.count ? 0.25 + 0.75 * (d.count / fc.chartMax) : 0 } as CSSProperties}
                      aria-label={t('{n} reviews on {day}', { n: fc.num(d.count), day: new Date(d.day).toLocaleDateString(locale(), { weekday: 'long', month: 'short', day: 'numeric' }) })}
                    />
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
        {menu}
      </Screen>
    )
  }

  return (
    <div ref={fc.rootRef} tabIndex={-1} style={{ outline: 'none' }} className="fc-review" data-testid="fc-review">
      <div className="fc-top">
        <Button variant="ghost" size="sm" icon={<Icon name="arrow-left" size={16} className="ds-flip" />} disabled={fc.rating} onClick={fc.endSession}>{t('Decks')}</Button>
        <b className="fc-top-title" dir={fc.deck !== ALL_DECKS_ID ? (fc.titleDirOf.get(fc.deck) ?? 'auto') : 'auto'}>{fc.deckTitle}</b>
        {fc.card && <span className="fc-top-count">{t('{n} of {m}', { n: fc.num(fc.done + 1), m: fc.num(fc.total) })}</span>}
      </div>
      <div className="ds-progress fc-top-progress" role="progressbar" aria-label={t('Session progress')} aria-valuenow={fc.pct} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ inlineSize: fc.pct + '%' }} />
      </div>
      {!fc.card ? (
        <div className="ds-empty fc-done" data-testid="fc-done">
          <Icon name="check-circle" />
          <b>{t('All done for now')}</b>
          <span>{fc.done ? t(fc.done === 1 ? 'You reviewed 1 card.' : 'You reviewed {n} cards.', { n: fc.num(fc.done) }) : ''}</span>
          <Button variant="primary" disabled={fc.rating} onClick={fc.endSession}>{t('Back to decks')}</Button>
        </div>
      ) : (
        <div className="fc-stage">
          <motion.article
            key={`${fc.pos}`}
            className="fc-card"
            aria-live="polite"
            initial={motionOf.reduced ? false : { opacity: 0, x: document.documentElement.dir === 'rtl' ? -28 : 28 }}
            animate={{ opacity: 1, x: 0 }}
            transition={motionOf.spring}
          >
            <button type="button" className="fc-source" onClick={() => go({ name: 'page', id: fc.card!.pageId })} dir={fc.titleDirOf.get(fc.card.pageId) ?? 'auto'} title={t('Open the page')}>
              {fc.titleOf.get(fc.card.pageId) || t('Untitled')}
              <Icon name="arrow-up-right" size={13} className="ds-flip" />
            </button>
            <h2 className="fc-q" dir={fc.card.questionDir ?? 'auto'} data-testid="fc-question" data-long={fc.card.question.length > 90 || undefined}>{fc.card.question}</h2>
            <FlashcardTags ws={ws} cardId={fc.card.id} pageId={fc.card.pageId} />
            <AnimatePresence initial={false}>
              {fc.shown && (
                <motion.div
                  key="answer"
                  className="fc-a-wrap"
                  initial={motionOf.reduced ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={motionOf.reduced ? undefined : { opacity: 0, height: 0 }}
                  transition={motionOf.transition}
                >
                  <div className="fc-a tiptap" data-testid="fc-answer" dir={fc.card.answerDir ?? undefined}>
                    {fc.card.answer.split('\n').map((l, i) => <p key={i} dir={fc.card!.answerDirs?.[i] ?? fc.card!.answerDir ?? 'auto'}>{l}</p>)}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.article>
          {!fc.shown ? (
            <Button variant="primary" className="fc-show" data-testid="fc-show" onClick={() => fc.setShown(true)}>
              {t('Show answer')}<kbd className="ds-kbd">{commandHint('Show the answer')}</kbd>
            </Button>
          ) : (
            <div className="fc-grades" role="group" aria-label={t('How well did you know it?')}>
              {FLASHCARD_GRADES.map(({ grade, name, tone }) => (
                <button key={grade} type="button" className="fc-grade" data-tone={tone} data-testid={`fc-grade-${grade}`} disabled={fc.rating} onClick={() => void fc.rate(grade)}>
                  <span className="fc-grade-name"><i aria-hidden="true" />{t(name)}</span>
                  <small>{localizedFlashcardInterval(fc.rec, grade, Date.now())}</small>
                  <kbd className="ds-kbd">{commandHint(['Again', 'Hard', 'Good', 'Easy'][grade]!)}</kbd>
                </button>
              ))}
            </div>
          )}
          <p className="fc-keys">{t('End the session')} <kbd className="ds-kbd">{commandHint('End the session')}</kbd></p>
        </div>
      )}
    </div>
  )
}
