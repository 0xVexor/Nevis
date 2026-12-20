// Flashcards, drawn as the old app drew them (same markup and classes: fc-today, fc-section, fc-review, fc-card...). The cards are the toggle
// blocks of the pages; the schedule is a fold over the review events (packages/core/src/cards.ts), so a review on another device counts here.
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { intervalLabel, isDue, type Grade, type RawCard, type Rec } from '@nevis/core'
import { Button, ChipButton, Icon, SearchField, Screen, Stats, Tag, dirOf, useMenu, useUIMotion } from '../ds'
import { deckTagIds, deckTree, flatRows, reviewQueue, type DeckInput, type DeckSort } from '@nevis/core'
import { commandHint, commandMatches } from '../shortcutCommands'
import { locale, t } from '../i18n'
import { go } from '../router'
import { useMobileLayout } from '../useMobileLayout'
import type { Workspace } from '../workspace'

const GRADES: { grade: Grade; name: string; tone: string }[] = [
  { grade: 0, name: 'Again', tone: 'again' }, { grade: 1, name: 'Hard', tone: 'hard' }, { grade: 2, name: 'Good', tone: 'good' }, { grade: 3, name: 'Easy', tone: 'easy' },
]
const DAY = 86_400_000
const dayKey = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` }
const ALL = 'all'
const localizedInterval = (rec: Rec | undefined, grade: Grade, now: number) => {
  const value = intervalLabel(rec, grade, now)
  const match = /^(\d+)(m|d|mo)$/.exec(value)
  if (!match) return value
  const units = { m: 'minute', d: 'day', mo: 'month' } as const
  return new Intl.NumberFormat(locale(), { style: 'unit', unit: units[match[2] as keyof typeof units], unitDisplay: 'short' }).format(Number(match[1]))
}

export function Flashcards({ ws }: { ws: Workspace }) {
  const mobile = useMobileLayout()
  const [data, setData] = useState<{ recs: Map<string, Rec>; times: number[] } | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [deck, setDeck] = useState<string | null>(null)
  const [tagId, setTagId] = useState('')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<DeckSort>(() => readSort())
  const [closed, setClosed] = useState<Set<string>>(() => readClosed())
  const [queue, setQueue] = useState<RawCard[]>([])
  const [pos, setPos] = useState(0)
  const motionOf = useUIMotion()
  const { open: openMenu, menu } = useMenu()
  const [done, setDone] = useState(0)
  const [shown, setShown] = useState(false)
  const [rating, setRating] = useState(false)
  const ratingRef = useRef(false)
  const started = useRef(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const reload = useCallback(() => ws.reviewData().then(result => { setData(result); setLoadError(false) }), [ws])
  useEffect(() => { void reload().catch(() => setLoadError(true)) }, [reload, ws.data])
  const cards = ws.search.cards()
  const titleOf = useMemo(() => new Map(ws.data.pages.map(p => [p.id, p.title])), [ws.data])
  const titleDirOf = useMemo(() => new Map(ws.data.pages.map(p => [p.id, p.titleDir])), [ws.data])
  const now = Date.now()
  const recs = data?.recs ?? new Map<string, Rec>()
  const dueOf = (list: RawCard[]) => list.filter(c => isDue(recs.get(c.id), now))
  const deckInput: DeckInput = { cards, pages: ws.data.pages, pageTags: ws.data.pageTags, cardTags: ws.data.cardTags, recs, now, untitled: t('Untitled') }
  const tagIds = deckTagIds(deckInput)
  const activeTag = tagIds.includes(tagId) ? tagId : ''
  const due = reviewQueue(deckInput, null, activeTag)
  const num = (n: number) => n.toLocaleString(locale())

  /** A deck reviews its own cards; a group reviews every deck inside it; ALL reviews the decks the tag filter shows. With practice, a deck reviews all its cards, also the ones not due. */
  const start = (id: string, group = false, practice = false) => {
    if (ratingRef.current || !data) return
    const own = cards.filter(c => c.pageId === id)
    const q = id === ALL ? reviewQueue(deckInput, null, activeTag) : group ? reviewQueue(deckInput, id, activeTag)
      : (practice ? [...own] : dueOf(own)).sort((a, b) => (recs.get(a.id)?.due ?? 0) - (recs.get(b.id)?.due ?? 0))
    setQueue(q); setPos(0); setDone(0); setShown(false); setDeck(id); started.current = Date.now()
  }
  const card = deck !== null ? queue[pos] : undefined
  const rate = useCallback(async (grade: Grade) => {
    if (!card || ratingRef.current) return
    ratingRef.current = true
    setRating(true)
    try {
      await ws.rateCard(card.id, grade, Date.now() - started.current)
      setQueue(q => (grade === 0 ? [...q, card] : q)) // a card you missed comes back before the session ends
      setPos(p => p + 1); setDone(d => d + 1); setShown(false); started.current = Date.now()
      await reload().catch(() => ws.notify(t('Could not complete the action. Please try again.')))
    } catch {
      ws.notify(t('Could not complete the action. Please try again.'))
    } finally {
      ratingRef.current = false
      setRating(false)
    }
  }, [card, ws, reload])
  useEffect(() => {
    const active = document.activeElement as HTMLElement | null
    if (!active || active === document.body || !rootRef.current?.contains(active)) {
      if (!active?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"], .ds-pop, .ds-menu')) {
        rootRef.current?.focus({ preventScroll: true })
      }
    }
  }, [data !== null, deck, pos, shown])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"], .ds-pop, .palette-overlay, .ds-menu')) return
      if ((e.key === 'Enter' || e.key === ' ') && !e.ctrlKey && !e.metaKey && !e.altKey && target?.closest?.('.fc-source, .fc-deck button, .fc-top button, .fc-done button')) return
      if (deck === null) { if (due.length && commandMatches(e, 'Start review')) { e.preventDefault(); start(ALL) }; return }
      if (commandMatches(e, 'End the session')) { e.preventDefault(); if (!ratingRef.current) setDeck(null); return }
      if (!card) return
      if (!shown && commandMatches(e, 'Show the answer')) { e.preventDefault(); setShown(true) }
      else if (shown) { const grade = GRADES.find(item => commandMatches(e, item.name)); if (grade) { e.preventDefault(); void rate(grade.grade) } }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [deck, card, shown, rate, due, cards, recs])

  if (!data) {
    if (mobile) {
      return (
        <div className="ios-fc-screen" data-testid="flashcards">
          {loadError ? (
            <div className="ios-empty-card" role="alert">
              <span className="ios-empty-ic"><Icon name="cloud-off" size={24} /></span>
              <p>{t('Could not complete the action. Please try again.')}</p>
              <Button onClick={() => void reload().catch(() => setLoadError(true))}>{t('Try again')}</Button>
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
    return <Screen title={t('Flashcards')}><div className="ds-empty" role="status">{loadError ? <><span>{t('Could not complete the action. Please try again.')}</span><Button onClick={() => void reload().catch(() => setLoadError(true))}>{t('Try again')}</Button></> : t('Loading…')}</div></Screen>
  }

  if (deck === null) {
    const rows = flatRows(deckTree(deckInput, { tagId: activeTag, query, sort }), query ? new Set() : closed)
    const toggleGroup = (id: string) => setClosed(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); writeClosed(next); return next })
    const tagName = (id: string) => ws.data.tags.find(x => x.id === id)?.name ?? ''
    const next = due[0]
    const minutes = Math.max(1, Math.round((due.length * 8) / 60))
    const endOfTomorrow = new Date(new Date().setHours(23, 59, 59, 999)).getTime() + DAY
    const dueTomorrow = cards.filter(c => { const r = recs.get(c.id); return r && r.due > now && r.due <= endOfTomorrow }).length
    const upcoming = Math.min(...cards.map(c => recs.get(c.id)?.due ?? Infinity).filter(d => d > now), Infinity)
    const times = data?.times ?? []
    const perDay = new Map<string, number>()
    for (const ms of times) perDay.set(dayKey(ms), (perDay.get(dayKey(ms)) ?? 0) + 1)
    const chart = Array.from({ length: 14 }, (_, i) => { const d = now - (13 - i) * DAY; return { day: d, count: perDay.get(dayKey(d)) ?? 0 } })
    const chartMax = Math.max(1, ...chart.map(d => d.count))
    let streak = 0
    for (let off = perDay.has(dayKey(now)) ? 0 : 1; perDay.has(dayKey(now - off * DAY)); off++) streak++
    if (mobile) {
      return (
        <div ref={rootRef} tabIndex={-1} className="ios-fc-screen" data-testid="flashcards">
          <div className="ios-fc-head">
            <h1>{t('Flashcards')}</h1>
            <p>{t('Every toggle block is a card: its title asks, its content answers')}</p>
          </div>
          {cards.length === 0 ? (
            <div className="ios-empty-card" data-testid="no-cards">
              <span className="ios-empty-ic"><Icon name="cards" size={26} /></span>
              <b>{t('No cards yet')}</b>
              <p>{t('Add a toggle to any page with /toggle. Write the question as its title and the answer inside.')}</p>
            </div>
          ) : (
            <>
              <section className="ios-fc-hero">
                <div className="ios-fc-hero-top">
                  <span className={'ios-fc-badge' + (due.length === 0 ? ' is-done' : '')}>
                    <Icon name={due.length > 0 ? 'cards' : 'check-circle'} size={13} />
                    {t(due.length > 0 ? 'Ready to study' : 'You are up to date')}
                  </span>
                  {due.length > 0 && <small>{t('About {m} min. Cards you miss come back before the session ends.', { m: num(minutes) }).split('.')[0]}</small>}
                </div>
                <h2 data-testid="fc-due">{due.length === 0 ? t('You are up to date') : due.length === 1 ? t('1 card is waiting') : t('{n} cards are waiting', { n: num(due.length) })}</h2>
                {next && <p className="ios-fc-preview" dir={next.questionDir ?? 'auto'}>{next.question}</p>}
                {due.length > 0 ? (
                  <button type="button" className="ios-fc-start-btn" data-testid="fc-start" onClick={() => start(ALL)}>
                    <span>{t('Start review')}</span>
                    <Icon name="arrow-right" size={16} className="ds-flip" />
                  </button>
                ) : (
                  <p className="ios-fc-upcoming">{Number.isFinite(upcoming) ? t('Next card is due {when}.', { when: new Date(upcoming).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) }) : t('Nothing is scheduled yet')}</p>
                )}
              </section>

              <div className="ios-fc-stats">
                <div className="ios-fc-stat is-orange"><b>{num(perDay.get(dayKey(now)) ?? 0)}</b><small>{t('reviewed today')}</small></div>
                <div className="ios-fc-stat is-red"><b>{num(streak)}</b><small>{t('day streak')}</small></div>
                <div className="ios-fc-stat is-blue"><b>{num(dueTomorrow)}</b><small>{t('due tomorrow')}</small></div>
                <div className="ios-fc-stat is-accent"><b>{num(times.length)}</b><small>{t('reviews in total')}</small></div>
              </div>

              <section className="ios-fc-activity">
                <header>
                  <b>{t('Last 14 days')}</b>
                  <small>{t('{n} reviews in these 14 days', { n: num(chart.reduce((a, d) => a + d.count, 0)) })}</small>
                </header>
                <div className="mhs-activity-bars">
                  {chart.map((d, i) => {
                    const isToday = i === chart.length - 1
                    const pct = d.count === 0 ? 14 : Math.max(24, Math.round((d.count / chartMax) * 100))
                    return (
                      <span key={d.day} className={'mhs-activity-bar' + (d.count > 0 ? ' is-active' : '') + (isToday && d.count > 0 ? ' is-today' : '')} style={{ height: `${pct}%` }} />
                    )
                  })}
                </div>
              </section>

              <section className="ios-fc-decks">
                <h3>{t('Decks')}</h3>
                <div className="fc-deck-tools">
                  <SearchField className="fc-deck-search" value={query} onChange={setQuery} label={t('Find a deck')} placeholder={t('Find a deck')} clearLabel={t('Clear')} />
                  <select className="ds-command-select fc-deck-sort" aria-label={t('Sort decks')} data-testid="fc-sort" value={sort} onChange={e => { const v = e.target.value as DeckSort; setSort(v); writeSort(v) }}>
                    <option value="title">{t('By title')}</option>
                    <option value="due">{t('Most due first')}</option>
                    <option value="recent">{t('Last reviewed first')}</option>
                  </select>
                </div>
                {tagIds.length > 0 && (
                  <div className="fc-deck-tags" role="group" aria-label={t('Filter decks by tag')}>
                    <ChipButton aria-pressed={!activeTag} data-active={!activeTag || undefined} onClick={() => setTagId('')}>{t('All decks')}</ChipButton>
                    {tagIds.map(id => <ChipButton key={id} dir="auto" aria-pressed={activeTag === id} data-active={activeTag === id || undefined} data-testid="fc-tag" onClick={() => setTagId(activeTag === id ? '' : id)}>#{tagName(id)}</ChipButton>)}
                  </div>
                )}
                <div className="ios-grouped-card" data-testid="fc-decks">
                  {rows.length === 0 && <div className="ds-empty" role="status">{t('No deck matches')}</div>}
                  {rows.map(d => {
                    const pct = d.total ? Math.round((d.learned / d.total) * 100) : 0
                    const group = d.kind === 'group'
                    const open = group && (query !== '' || !closed.has(d.id))
                    const practice = !group && d.due === 0
                    return (
                      <div key={`${d.kind}:${d.id}`} className="ios-fc-deck" data-kind={d.kind} data-testid={group ? 'fc-group' : 'fc-deck'} style={{ paddingInlineStart: `${d.depth * 20}px` }}>
                        {group && <button type="button" className="ios-ds-icon-btn fc-group-toggle" aria-expanded={open} aria-label={open ? t('Close') : t('Open')} onClick={() => toggleGroup(d.id)}><Icon name={open ? 'folder-open' : 'folder'} size={16} /></button>}
                        <button type="button" className="ios-fc-deck-main" disabled={group && !d.due} onClick={() => start(d.id, group, practice)}>
                          {!group && <span className="ios-page-row-ic"><Icon name="cards" size={16} /></span>}
                          <span className="ios-fc-deck-info">
                            <b dir={titleDirOf.get(d.id) ?? 'auto'}>{d.title}</b>
                            <small>{t(d.total === 1 ? '1 card, {m} learned' : '{n} cards, {m} learned', { n: num(d.total), m: num(d.learned) })}</small>
                            <span className="ios-fc-deck-bar"><i style={{ width: `${pct}%` }} /></span>
                          </span>
                          <span className={'ios-fc-due-pill' + (d.due === 0 ? ' is-practice' : '')}>
                            {d.due ? t('{n} due', { n: num(d.due) }) : group ? t('Up to date') : t('Practice')}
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
      <Screen title={t('Flashcards')} description={t('Every toggle block is a card: its title asks, its content answers')}>
        <div ref={rootRef} tabIndex={-1} style={{ outline: 'none' }} data-testid="flashcards">
          {cards.length === 0 ? (
            <div className="ds-empty ds-empty--framed" data-testid="no-cards"><Icon name="toggle" /><b>{t('No cards yet')}</b><span>{t('Add a toggle to any page with /toggle. Write the question as its title and the answer inside.')}</span></div>
          ) : (
            <>
              <section className="fc-today" aria-labelledby="fc-today">
                <div className="fc-stack" data-empty={!due.length || undefined} aria-hidden="true">
                  <span className="fc-stack-card" /><span className="fc-stack-card" />
                  <span className="fc-stack-card fc-stack-top">{due.length > 0 && next ? <><small dir={titleDirOf.get(next.pageId) ?? 'auto'}>{titleOf.get(next.pageId) || t('Untitled')}</small><b dir={next.questionDir ?? 'auto'}>{next.question}</b></> : <Icon name="check-circle" size={28} />}</span>
                </div>
                <div className="fc-today-text">
                  <h2 id="fc-today" data-testid="fc-due">{due.length === 0 ? t('You are up to date') : due.length === 1 ? t('1 card is waiting') : t('{n} cards are waiting', { n: num(due.length) })}</h2>
                  <p>{due.length > 0 ? t('About {m} min. Cards you miss come back before the session ends.', { m: num(minutes) }) : Number.isFinite(upcoming) ? t('Next card is due {when}.', { when: new Date(upcoming).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) }) : t('Nothing is scheduled yet')}</p>
                  {due.length > 0 && <Button variant="primary" className="fc-start" data-testid="fc-start" onClick={() => start(ALL)}>{t('Start review')}<kbd className="ds-kbd">{commandHint('Start review')}</kbd></Button>}
                  <Stats className="fc-facts" label={t('Statistics')} items={[
                    { label: t('reviewed today'), value: num(perDay.get(dayKey(now)) ?? 0) }, { label: t('day streak'), value: num(streak) },
                    { label: t('due tomorrow'), value: num(dueTomorrow) }, { label: t('reviews in total'), value: num(times.length) },
                  ]} />
                </div>
              </section>
              <section className="fc-section" aria-labelledby="fc-decks">
                <h2 id="fc-decks">{t('Decks')}</h2>
                <div className="fc-deck-tools">
                  <SearchField className="fc-deck-search" value={query} onChange={setQuery} label={t('Find a deck')} placeholder={t('Find a deck')} clearLabel={t('Clear')} />
                  <select className="ds-command-select fc-deck-sort" aria-label={t('Sort decks')} data-testid="fc-sort" value={sort} onChange={e => { const v = e.target.value as DeckSort; setSort(v); writeSort(v) }}>
                    <option value="title">{t('By title')}</option>
                    <option value="due">{t('Most due first')}</option>
                    <option value="recent">{t('Last reviewed first')}</option>
                  </select>
                </div>
                {tagIds.length > 0 && (
                  <div className="fc-deck-tags" role="group" aria-label={t('Filter decks by tag')}>
                    <ChipButton aria-pressed={!activeTag} data-active={!activeTag || undefined} onClick={() => setTagId('')}>{t('All decks')}</ChipButton>
                    {tagIds.map(id => <ChipButton key={id} dir="auto" aria-pressed={activeTag === id} data-active={activeTag === id || undefined} data-testid="fc-tag" onClick={() => setTagId(activeTag === id ? '' : id)}>#{tagName(id)}</ChipButton>)}
                  </div>
                )}
                <div className="ds-list ds-list--framed" data-testid="fc-decks">
                  {rows.length === 0 && <div className="ds-empty" role="status">{t('No deck matches')}</div>}
                  {rows.map(d => {
                    const pct = d.total ? Math.round((d.learned / d.total) * 100) : 0
                    const group = d.kind === 'group'
                    const open = group && (query !== '' || !closed.has(d.id))
                    return (
                      <div key={`${d.kind}:${d.id}`} className="ds-list-row fc-deck" data-kind={d.kind} data-testid={group ? 'fc-group' : 'fc-deck'} dir={dirOf(d.title)} style={{ paddingInlineStart: `calc(var(--ds-s4) + ${d.depth * 24}px)` }} onContextMenu={e => openMenu([
                        { label: 'Review', icon: <Icon name="cards" />, disabled: !d.due, onSelect: () => start(d.id, group) },
                        { label: 'Open source page', icon: <Icon name="file" />, onSelect: () => go({ name: 'page', id: d.id }) },
                      ], e)}>
                        {group
                          ? <button type="button" className="fc-deck-ic fc-group-toggle" aria-expanded={open} aria-label={open ? t('Close') : t('Open')} onClick={() => toggleGroup(d.id)}><Icon name={open ? 'folder-open' : 'folder'} /></button>
                          : <span className="fc-deck-ic"><Icon name="cards" /></span>}
                        <span className="ds-list-main"><b dir={titleDirOf.get(d.id) ?? 'auto'}>{d.title}</b><small>{t(d.total === 1 ? '1 card, {m} learned' : '{n} cards, {m} learned', { n: num(d.total), m: num(d.learned) })}</small></span>
                        <span className="ds-progress fc-meter" role="progressbar" aria-label={t('Learned')} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ inlineSize: pct + '%' }} /></span>
                        <span className="fc-due" data-zero={!d.due || undefined}>{d.due ? t('{n} due', { n: num(d.due) }) : t('Up to date')}</span>
                        <Button size="sm" variant={d.due ? 'default' : 'ghost'} disabled={!d.due} onClick={() => start(d.id, group)}>{t('Review')}</Button>
                      </div>
                    )
                  })}
                </div>
              </section>
              <section className="fc-section" aria-labelledby="fc-days">
                <div className="fc-chart-head"><h2 id="fc-days">{t('Last 14 days')}</h2><span>{t('{n} reviews in these 14 days', { n: num(chart.reduce((a, d) => a + d.count, 0)) })}</span></div>
                <div className="fc-days" role="list" aria-label={t('Reviews per day')}>
                  {chart.map((d, i) => <span key={d.day} role="listitem" className="fc-day" data-today={i === chart.length - 1 || undefined} style={{ '--level': d.count ? 0.25 + 0.75 * (d.count / chartMax) : 0 } as CSSProperties} aria-label={t('{n} reviews on {day}', { n: num(d.count), day: new Date(d.day).toLocaleDateString(locale(), { weekday: 'long', month: 'short', day: 'numeric' }) })} />)}
                </div>
              </section>
            </>
          )}
        </div>
        {menu}
      </Screen>
    )
  }

  const left = Math.max(0, queue.length - pos)
  const total = done + left
  const pct = total ? Math.round((done / total) * 100) : 0
  const rec = card ? recs.get(card.id) : undefined
  const deckTitle = deck === ALL ? t('All decks') : titleOf.get(deck) || t('Untitled')
  if (mobile) {
    return (
      <div ref={rootRef} tabIndex={-1} className="ios-fc-review" data-testid="fc-review">
        <header className="ios-fc-review-top">
          <button type="button" className="ios-ds-icon-btn" aria-label={t('Close')} disabled={rating} onClick={() => setDeck(null)}>
            <Icon name="x" size={16} />
          </button>
          <b dir={deck !== ALL ? (titleDirOf.get(deck) ?? 'auto') : 'auto'}>{deckTitle}</b>
          {card ? <span className="ios-fc-counter">{t('{n} of {m}', { n: num(done + 1), m: num(total) })}</span> : <span className="ios-sub-header-end" />}
        </header>
        <div className="ios-fc-review-progress"><i style={{ width: `${pct}%` }} /></div>
        {!card ? (
          <div className="ios-empty-card ios-fc-done" data-testid="fc-done">
            <span className="ios-empty-ic"><Icon name="check-circle" size={28} /></span>
            <b>{t('All done for now')}</b>
            <p>{done ? t(done === 1 ? 'You reviewed 1 card.' : 'You reviewed {n} cards.', { n: num(done) }) : ''}</p>
            <Button variant="primary" disabled={rating} onClick={() => setDeck(null)}>{t('Back to decks')}</Button>
          </div>
        ) : (
          <div className="ios-fc-stage">
            <article className="ios-fc-card" onClick={() => { if (!shown) setShown(true) }}>
              <button type="button" className="fc-source" onClick={(e) => { e.stopPropagation(); go({ name: 'page', id: card.pageId }) }} dir={titleDirOf.get(card.pageId) ?? 'auto'}>
                {titleOf.get(card.pageId) || t('Untitled')}
                <Icon name="arrow-up-right" size={13} className="ds-flip" />
              </button>
              <h2 className="fc-q" dir={card.questionDir ?? 'auto'} data-testid="fc-question" data-long={card.question.length > 90 || undefined}>{card.question}</h2>
              <div onClick={e => e.stopPropagation()}><CardTags ws={ws} cardId={card.id} pageId={card.pageId} /></div>
              {!shown && <p className="ios-fc-tap-hint">{t('Tap card or button to reveal answer')}</p>}
              {shown && (
                <div className="ios-fc-answer tiptap" data-testid="fc-answer" dir={card.answerDir ?? undefined}>
                  {card.answer.split('\n').map((l, i) => <p key={i} dir={card.answerDirs?.[i] ?? card.answerDir ?? 'auto'}>{l}</p>)}
                </div>
              )}
            </article>
            {!shown ? (
              <button type="button" className="ios-fc-show-btn" data-testid="fc-show" onClick={() => setShown(true)}>
                {t('Show answer')}
              </button>
            ) : (
              <div className="ios-fc-grades" role="group" aria-label={t('How well did you know it?')}>
                {GRADES.map(({ grade, name, tone }) => (
                  <button key={grade} type="button" className="ios-fc-grade" data-tone={tone} data-testid={`fc-grade-${grade}`} disabled={rating} onClick={() => void rate(grade)}>
                    <b>{t(name)}</b>
                    <small>{localizedInterval(rec, grade, Date.now())}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    )
  }
  return (
    <div ref={rootRef} tabIndex={-1} style={{ outline: 'none' }} className="fc-review" data-testid="fc-review">
      <div className="fc-top">
        <Button variant="ghost" size="sm" icon={<Icon name="arrow-left" size={16} className="ds-flip" />} disabled={rating} onClick={() => setDeck(null)}>{t('Decks')}</Button>
        <b className="fc-top-title" dir={deck !== ALL ? (titleDirOf.get(deck) ?? 'auto') : 'auto'}>{deckTitle}</b>
        {card && <span className="fc-top-count">{t('{n} of {m}', { n: num(done + 1), m: num(total) })}</span>}
      </div>
      <div className="ds-progress fc-top-progress" role="progressbar" aria-label={t('Session progress')} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ inlineSize: pct + '%' }} /></div>
      {!card ? (
        <div className="ds-empty fc-done" data-testid="fc-done">
          <Icon name="check-circle" /><b>{t('All done for now')}</b>
          <span>{done ? t(done === 1 ? 'You reviewed 1 card.' : 'You reviewed {n} cards.', { n: num(done) }) : ''}</span>
          <Button variant="primary" disabled={rating} onClick={() => setDeck(null)}>{t('Back to decks')}</Button>
        </div>
      ) : (
        <div className="fc-stage">
          <motion.article key={`${pos}`} className="fc-card" aria-live="polite" initial={motionOf.reduced ? false : { opacity: 0, x: document.documentElement.dir === 'rtl' ? -28 : 28 }} animate={{ opacity: 1, x: 0 }} transition={motionOf.spring}>
            <button type="button" className="fc-source" onClick={() => go({ name: 'page', id: card.pageId })} dir={titleDirOf.get(card.pageId) ?? 'auto'} title={t('Open the page')}>{titleOf.get(card.pageId) || t('Untitled')}<Icon name="arrow-up-right" size={13} className="ds-flip" /></button>
            <h2 className="fc-q" dir={card.questionDir ?? 'auto'} data-testid="fc-question" data-long={card.question.length > 90 || undefined}>{card.question}</h2>
            <CardTags ws={ws} cardId={card.id} pageId={card.pageId} />
            <AnimatePresence initial={false}>{shown && <motion.div key="answer" className="fc-a-wrap" initial={motionOf.reduced ? false : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={motionOf.reduced ? undefined : { opacity: 0, height: 0 }} transition={motionOf.transition}><div className="fc-a tiptap" data-testid="fc-answer" dir={card.answerDir ?? undefined}>{card.answer.split('\n').map((l, i) => <p key={i} dir={card.answerDirs?.[i] ?? card.answerDir ?? 'auto'}>{l}</p>)}</div></motion.div>}</AnimatePresence>
          </motion.article>
          {!shown ? (
            <Button variant="primary" className="fc-show" data-testid="fc-show" onClick={() => setShown(true)}>{t('Show answer')}<kbd className="ds-kbd">{commandHint('Show the answer')}</kbd></Button>
          ) : (
            <div className="fc-grades" role="group" aria-label={t('How well did you know it?')}>
              {GRADES.map(({ grade, name, tone }) => (
                <button key={grade} type="button" className="fc-grade" data-tone={tone} data-testid={`fc-grade-${grade}`} disabled={rating} onClick={() => void rate(grade)}>
                  <span className="fc-grade-name"><i aria-hidden="true" />{t(name)}</span><small>{localizedInterval(rec, grade, Date.now())}</small><kbd className="ds-kbd">{commandHint(['Again', 'Hard', 'Good', 'Easy'][grade]!)}</kbd>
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

// Device-local choices of the deck list: which groups are closed, and the sort order.
const CLOSED_KEY = 'nevis.flashcards.closed', SORT_KEY = 'nevis.flashcards.sort'
function readClosed(): Set<string> {
  try { const v = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '[]'); return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []) } catch { return new Set() }
}
function writeClosed(ids: Set<string>) { try { localStorage.setItem(CLOSED_KEY, JSON.stringify([...ids])) } catch { /* private mode: keep it for this session */ } }
function readSort(): DeckSort { try { const v = localStorage.getItem(SORT_KEY); return v === 'due' || v === 'recent' ? v : 'title' } catch { return 'title' } }
function writeSort(v: DeckSort) { try { localStorage.setItem(SORT_KEY, v) } catch { /* keep it for this session */ } }

/** A card's own tags (removable) and the tags it gets from its deck and the pages above (shown, not removable here), with a field to add one. */
function CardTags({ ws, cardId, pageId }: { ws: Workspace; cardId: string; pageId: string }) {
  const [draft, setDraft] = useState('')
  const nameOf = (id: string) => ws.data.tags.find(x => x.id === id)?.name ?? ''
  const own = (ws.data.cardTags.get(cardId) ?? []).map(nameOf).filter(Boolean)
  const inherited: string[] = []
  const byId = new Map(ws.data.pages.map(p => [p.id, p]))
  for (let id = pageId, seen = new Set<string>(); id && !seen.has(id); seen.add(id), id = byId.get(id)?.parent ?? '') for (const tg of ws.data.pageTags.get(id) ?? []) { const n = nameOf(tg); if (n && !own.includes(n) && !inherited.includes(n)) inherited.push(n) }
  const add = () => { const name = draft.trim().replace(/^#/, ''); setDraft(''); if (name) void ws.tagCardByName(cardId, name, true).catch(() => ws.notify(t('Could not complete the action. Please try again.'))) }
  return (
    <div className="fc-card-tags" data-testid="fc-card-tags" onKeyDown={e => e.stopPropagation()}>
      {own.map(n => <Tag key={'own:' + n} label={n} onRemove={() => void ws.tagCardByName(cardId, n, false)} removeLabel={t('Remove tag')} />)}
      {inherited.map(n => <span key={'deck:' + n} className="fc-card-tag-inherited" dir="auto" title={t('Tag of the deck')}>#{n}</span>)}
      <input className="fc-card-tag-input" dir="auto" list="fc-tag-names" value={draft} placeholder={t('Add a tag')} aria-label={t('Add a tag to this card')} data-testid="fc-card-tag-input"
        onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } else if (e.key === 'Escape') setDraft('') }} onBlur={add} />
      <datalist id="fc-tag-names">{ws.data.tags.map(x => <option key={x.id} value={x.name} />)}</datalist>
    </div>
  )
}
