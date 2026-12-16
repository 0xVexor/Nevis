// The deck list as a tree (packages/core/src/decks.ts, the same code as the web screen). The cards come from the last
// queryFlashcards() call, so typing in the search field does not read every page again.
import { deckTagIds, deckTree, flatRows, isDue, readStructured, reviewQueue, type DeckInput, type DeckSort, type PageRow, type RawCard, type Rec } from '@nevis/core'
import { t } from '../../web/src/i18n'
import type { SyncRuntime } from '../../web/src/runtime'
import { queryFlashcards } from './queries'

interface CardCache { cards: RawCard[]; recs: Map<string, Rec> }
let cardCache: CardCache | null = null

export function setCardCache(cache: CardCache | null): void {
  cardCache = cache
}

interface DeckInputWithTags extends DeckInput {
  pages: readonly PageRow[]
  tags: { id: string; name: string }[]
  titleDirs: Map<string, string>
}

async function deckInput(rt: SyncRuntime): Promise<DeckInputWithTags> {
  if (!cardCache) await queryFlashcards(rt)
  const cache = cardCache ?? { cards: [], recs: new Map<string, Rec>() }
  const s = await readStructured(rt.store)
  return {
    cards: cache.cards,
    pages: s.pages,
    pageTags: s.pageTags,
    cardTags: s.cardTags,
    recs: cache.recs,
    now: Date.now(),
    untitled: t('Untitled'),
    tags: s.tags,
    titleDirs: new Map(s.pages.map(p => [p.id, p.titleDir || ''])),
  }
}

export interface DeckRowsRequest { tagId?: string; query?: string; sort?: DeckSort; closed?: string[] }

export async function queryDeckRows(rt: SyncRuntime, { tagId = '', query = '', sort = 'title', closed = [] }: DeckRowsRequest = {}) {
  const input = await deckInput(rt)
  const tagIds = deckTagIds(input)
  const tag = tagIds.includes(tagId) ? tagId : ''
  const icons = new Map(input.pages.map(p => [p.id, p.icon || '']))
  const rows = flatRows(deckTree(input, { tagId: tag, query, sort }), query ? new Set() : new Set(closed)).map(n => ({
    kind: n.kind,
    id: n.id,
    title: n.title,
    titleDir: input.titleDirs.get(n.id) || null,
    icon: icons.get(n.id) ?? '',
    depth: n.depth,
    total: n.total,
    due: n.due,
    learned: n.learned,
    open: n.kind === 'group' && (Boolean(query) || !closed.includes(n.id)),
  }))
  const tags = tagIds.map(id => ({ id, name: input.tags.find(x => x.id === id)?.name ?? '' })).filter(x => x.name)
  return { rows, tags, tagId: tag, dueCount: reviewQueue(input, null, tag).length }
}

export interface DeckQueueRequest { scope?: string; group?: boolean; tagId?: string }

/** Card ids to review, due first: a deck's own cards, every deck inside a group, or (no scope) all decks that the tag filter shows. */
export async function queryDeckQueue(rt: SyncRuntime, { scope = '', group = false, tagId = '' }: DeckQueueRequest = {}): Promise<string[]> {
  const input = await deckInput(rt)
  const now = input.now
  if (scope && !group) {
    return input.cards
      .filter(c => c.pageId === scope && isDue(input.recs.get(c.id), now))
      .sort((a, b) => (input.recs.get(a.id)?.due ?? 0) - (input.recs.get(b.id)?.due ?? 0))
      .map(c => c.id)
  }
  return reviewQueue(input, scope || null, tagId).map(c => c.id)
}
