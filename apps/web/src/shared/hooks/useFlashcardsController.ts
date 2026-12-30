import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { deckTagIds, deckTree, flatRows, intervalLabel, isDue, reviewQueue, type DeckInput, type DeckSort, type Grade, type RawCard, type Rec } from '@nevis/core'
import { locale, t } from '../../i18n'
import { commandMatches } from '../../shortcutCommands'
import type { Workspace } from '../../workspace'

export const FLASHCARD_GRADES: { grade: Grade; name: string; tone: string }[] = [
  { grade: 0, name: 'Again', tone: 'again' },
  { grade: 1, name: 'Hard', tone: 'hard' },
  { grade: 2, name: 'Good', tone: 'good' },
  { grade: 3, name: 'Easy', tone: 'easy' },
]

export const ALL_DECKS_ID = 'all'
const DAY = 86_400_000
const CLOSED_KEY = 'nevis.flashcards.closed'
const SORT_KEY = 'nevis.flashcards.sort'

const dayKey = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

export function localizedFlashcardInterval(rec: Rec | undefined, grade: Grade, now: number): string {
  const value = intervalLabel(rec, grade, now)
  const match = /^(\d+)(m|d|mo)$/.exec(value)
  if (!match) return value
  const units = { m: 'minute', d: 'day', mo: 'month' } as const
  return new Intl.NumberFormat(locale(), { style: 'unit', unit: units[match[2] as keyof typeof units], unitDisplay: 'short' }).format(Number(match[1]))
}

function readClosed(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '[]')
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

function writeClosed(ids: Set<string>) {
  try { localStorage.setItem(CLOSED_KEY, JSON.stringify([...ids])) } catch { /* private mode */ }
}

function readSort(): DeckSort {
  try {
    const v = localStorage.getItem(SORT_KEY)
    return v === 'due' || v === 'recent' ? v : 'title'
  } catch {
    return 'title'
  }
}

function writeSort(v: DeckSort) {
  try { localStorage.setItem(SORT_KEY, v) } catch { /* private mode */ }
}

/**
 * Shared business logic controller for Flashcards across Browser Web and Installed PWA.
 * Owns spaced-repetition scheduling, review queue, rating persistence, deck filtering/sorting,
 * review statistics, and keyboard review shortcuts (supporting both desktop Web and hardware-keyboard PWA).
 */
export function useFlashcardsController(
  ws: Workspace,
  initial?: { query?: string; tagId?: string },
) {
  const [data, setData] = useState<{ recs: Map<string, Rec>; times: number[] } | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [deck, setDeck] = useState<string | null>(null)
  const [tagId, setTagId] = useState(initial?.tagId ?? '')
  const [query, setQuery] = useState(initial?.query ?? '')
  const [sort, setSortState] = useState<DeckSort>(() => readSort())
  const [closed, setClosed] = useState<Set<string>>(() => readClosed())
  const [queue, setQueue] = useState<RawCard[]>([])
  const [pos, setPos] = useState(0)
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

  const setSort = (v: DeckSort) => {
    setSortState(v)
    writeSort(v)
  }

  const toggleGroup = (id: string) => {
    setClosed(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      writeClosed(next)
      return next
    })
  }

  const tagName = (id: string) => ws.data.tags.find(x => x.id === id)?.name ?? ''

  const start = (id: string, group = false, practice = false) => {
    if (ratingRef.current || !data) return
    const own = cards.filter(c => c.pageId === id)
    const q = id === ALL_DECKS_ID
      ? reviewQueue(deckInput, null, activeTag)
      : group
        ? reviewQueue(deckInput, id, activeTag)
        : (practice ? [...own] : dueOf(own)).sort((a, b) => (recs.get(a.id)?.due ?? 0) - (recs.get(b.id)?.due ?? 0))
    setQueue(q)
    setPos(0)
    setDone(0)
    setShown(false)
    setDeck(id)
    started.current = Date.now()
  }

  const endSession = () => {
    if (!ratingRef.current) setDeck(null)
  }

  const card = deck !== null ? queue[pos] : undefined

  const rate = useCallback(async (grade: Grade) => {
    if (!card || ratingRef.current) return
    ratingRef.current = true
    setRating(true)
    try {
      await ws.rateCard(card.id, grade, Date.now() - started.current)
      setQueue(q => (grade === 0 ? [...q, card] : q))
      setPos(p => p + 1)
      setDone(d => d + 1)
      setShown(false)
      started.current = Date.now()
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
      if (deck === null) {
        if (due.length && commandMatches(e, 'Start review')) { e.preventDefault(); start(ALL_DECKS_ID) }
        return
      }
      if (commandMatches(e, 'End the session')) { e.preventDefault(); if (!ratingRef.current) setDeck(null); return }
      if (!card) return
      if (!shown && commandMatches(e, 'Show the answer')) { e.preventDefault(); setShown(true) }
      else if (shown) {
        const grade = FLASHCARD_GRADES.find(item => commandMatches(e, item.name))
        if (grade) { e.preventDefault(); void rate(grade.grade) }
      }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [deck, card, shown, rate, due, cards, recs]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows = data ? flatRows(deckTree(deckInput, { tagId: activeTag, query, sort }), query ? new Set() : closed) : []
  const next = due[0]
  const minutes = Math.max(1, Math.round((due.length * 8) / 60))
  const endOfTomorrow = new Date(new Date().setHours(23, 59, 59, 999)).getTime() + DAY
  const dueTomorrow = cards.filter(c => { const r = recs.get(c.id); return r && r.due > now && r.due <= endOfTomorrow }).length
  const upcoming = Math.min(...cards.map(c => recs.get(c.id)?.due ?? Infinity).filter(d => d > now), Infinity)
  const times = data?.times ?? []
  const perDay = new Map<string, number>()
  for (const ms of times) perDay.set(dayKey(ms), (perDay.get(dayKey(ms)) ?? 0) + 1)
  const reviewedToday = perDay.get(dayKey(now)) ?? 0
  const chart = Array.from({ length: 14 }, (_, i) => {
    const d = now - (13 - i) * DAY
    return { day: d, count: perDay.get(dayKey(d)) ?? 0 }
  })
  const chartMax = Math.max(1, ...chart.map(d => d.count))
  let streak = 0
  for (let off = perDay.has(dayKey(now)) ? 0 : 1; perDay.has(dayKey(now - off * DAY)); off++) streak++

  const left = Math.max(0, queue.length - pos)
  const total = done + left
  const pct = total ? Math.round((done / total) * 100) : 0
  const rec = card ? recs.get(card.id) : undefined
  const deckTitle = deck === ALL_DECKS_ID ? t('All decks') : deck ? (titleOf.get(deck) || t('Untitled')) : ''

  return {
    data,
    loadError,
    reload: () => void reload().catch(() => setLoadError(true)),
    deck,
    endSession,
    tagIds,
    activeTag,
    setTagId,
    tagName,
    query,
    setQuery,
    sort,
    setSort,
    closed,
    toggleGroup,
    rows,
    cards,
    due,
    next,
    minutes,
    dueTomorrow,
    upcoming,
    times,
    reviewedToday,
    chart,
    chartMax,
    streak,
    titleOf,
    titleDirOf,
    num,
    start,
    card,
    pos,
    done,
    total,
    pct,
    shown,
    setShown,
    rating,
    rate,
    rec,
    deckTitle,
    rootRef,
  }
}
