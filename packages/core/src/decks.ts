// The Flashcards screen's deck list (a tag filter keeps the cards that have the tag on the card, its deck, or a group above), as a tree that follows the page tree: a deck is a page that holds cards, and the pages above it
// (folders, or ordinary pages with sub-pages) are its groups. A group shows the sum of the decks inside it, at any depth, and can be
// reviewed as one deck. Pure: no DOM, so it is tested in plain Node (test/decks.test.ts).
import { isDue, type RawCard, type Rec } from './cards'

export type DeckSort = 'due' | 'title' | 'recent'
export interface DeckCounts { total: number; due: number; learned: number; lastReview: number }
export interface DeckNode extends DeckCounts { kind: 'deck'; id: string; title: string; depth: number }
export interface GroupNode extends DeckCounts { kind: 'group'; id: string; title: string; depth: number; children: TreeNode[] }
export type TreeNode = DeckNode | GroupNode

export interface DeckInput {
  cards: readonly RawCard[]
  pages: readonly { id: string; title: string; parent: string; trashed?: boolean }[]
  pageTags: ReadonlyMap<string, readonly string[]>
  /** a card's own tags (card id -> tag ids); a card also has the tags of its page and of the pages above it */
  cardTags?: ReadonlyMap<string, readonly string[]>
  recs: ReadonlyMap<string, Rec>
  now: number
  untitled: string
}
export interface DeckView { tagId?: string; query?: string; sort?: DeckSort }

const fold = (s: string) => s.toLocaleLowerCase().replace(/\s+/g, ' ').trim()

/** Does the card have the tag: on the card itself, on its deck page, or on a page above the deck? */
export function cardHasTag(input: DeckInput, card: RawCard, tagId: string, byId = new Map(input.pages.map(p => [p.id, p]))): boolean {
  if (!tagId) return true
  if (input.cardTags?.get(card.id)?.includes(tagId)) return true
  for (let id = card.pageId, seen = new Set<string>(); id && !seen.has(id); seen.add(id), id = byId.get(id)?.parent ?? '') {
    if (input.pageTags.get(id)?.includes(tagId)) return true
  }
  return false
}

/** The cards that pass the tag filter. */
export function taggedCards(input: DeckInput, tagId = ''): RawCard[] {
  if (!tagId) return [...input.cards]
  const byId = new Map(input.pages.map(p => [p.id, p]))
  return input.cards.filter(c => cardHasTag(input, c, tagId, byId))
}

/** The decks (pages) that hold at least one card that passes the tag filter. */
export function visibleDeckIds(input: DeckInput, tagId = ''): Set<string> {
  return new Set(taggedCards(input, tagId).map(c => c.pageId))
}

/** The cards to review for a deck, a group (every deck inside it), or `null` = all visible decks. Due first, oldest due first. */
export function reviewQueue(input: DeckInput, scope: string | null, tagId = ''): RawCard[] {
  const byId = new Map(input.pages.map(p => [p.id, p]))
  const inScope = (pageId: string) => {
    if (scope === null) return true
    for (let id = pageId, seen = new Set<string>(); id && !seen.has(id); seen.add(id), id = byId.get(id)?.parent ?? '') if (id === scope) return true
    return false
  }
  return taggedCards(input, tagId)
    .filter(c => inScope(c.pageId) && isDue(input.recs.get(c.id), input.now))
    .sort((a, b) => (input.recs.get(a.id)?.due ?? 0) - (input.recs.get(b.id)?.due ?? 0))
}

/** The deck tree. A query keeps the decks whose title (or a group title above them) matches, with their groups. */
export function deckTree(input: DeckInput, view: DeckView = {}): TreeNode[] {
  const byId = new Map(input.pages.filter(p => !p.trashed).map(p => [p.id, p]))
  const q = view.query ? fold(view.query) : ''
  const counts = new Map<string, DeckCounts>()
  for (const c of taggedCards(input, view.tagId)) {
    const rec = input.recs.get(c.id)
    const k = counts.get(c.pageId) ?? { total: 0, due: 0, learned: 0, lastReview: 0 }
    k.total++
    if (isDue(rec, input.now)) k.due++
    else if (rec) k.learned++
    if (rec?.last && rec.last > k.lastReview) k.lastReview = rec.last
    counts.set(c.pageId, k)
  }
  const titleOf = (id: string) => byId.get(id)?.title || input.untitled
  const chainOf = (id: string): string[] => { // the groups above a deck, from the top
    const out: string[] = []
    for (let p = byId.get(id)?.parent ?? '', seen = new Set<string>([id]); p && byId.has(p) && !seen.has(p); seen.add(p), p = byId.get(p)!.parent) out.unshift(p)
    return out
  }
  const included = [...counts.keys()].filter(id => !q || [id, ...chainOf(id)].some(x => fold(titleOf(x)).includes(q)))
  // 1. the groups: every page above an included deck
  const roots: TreeNode[] = []
  const groups = new Map<string, GroupNode>()
  for (const id of included) {
    let level = roots
    chainOf(id).forEach((gid, depth) => {
      let g = groups.get(gid)
      if (!g) { g = { kind: 'group', id: gid, title: titleOf(gid), depth, children: [], total: 0, due: 0, learned: 0, lastReview: 0 }; groups.set(gid, g); level.push(g) }
      level = g.children
    })
  }
  // 2. the decks: in their parent group (or at the top). A page that is a deck AND a group (cards in a page with sub-pages) has its
  //    deck row inside its own group, first.
  for (const id of included) {
    const k = counts.get(id)!
    const chain = chainOf(id)
    const own = groups.get(id)
    const parent = chain.length ? groups.get(chain[chain.length - 1]!)! : null
    const deck: DeckNode = { kind: 'deck', id, title: titleOf(id), depth: own ? own.depth + 1 : chain.length, ...k }
    if (own) own.children.push(deck)
    else (parent ? parent.children : roots).push(deck)
    for (const gid of own ? [...chain, id] : chain) {
      const g = groups.get(gid)!
      g.total += k.total; g.due += k.due; g.learned += k.learned; g.lastReview = Math.max(g.lastReview, k.lastReview)
    }
  }
  const cmp = (a: TreeNode, b: TreeNode) => {
    if (view.sort === 'due' && a.due !== b.due) return b.due - a.due
    if (view.sort === 'recent' && a.lastReview !== b.lastReview) return b.lastReview - a.lastReview
    return a.title.localeCompare(b.title)
  }
  const sortAll = (list: TreeNode[], groupId = '') => {
    list.sort((a, b) => (a.kind === 'deck' && a.id === groupId ? -1 : b.kind === 'deck' && b.id === groupId ? 1 : cmp(a, b)))
    for (const n of list) if (n.kind === 'group') sortAll(n.children, n.id)
  }
  sortAll(roots)
  return roots
}

/** The rows to draw: the tree in order, without the children of closed groups. */
export function flatRows(tree: readonly TreeNode[], closed: ReadonlySet<string>): TreeNode[] {
  const out: TreeNode[] = []
  const walk = (list: readonly TreeNode[]) => { for (const n of list) { out.push(n); if (n.kind === 'group' && !closed.has(n.id)) walk(n.children) } }
  walk(tree)
  return out
}

/** The tags that are on at least one card, deck, or group above a deck (the filter chips). */
export function deckTagIds(input: DeckInput): string[] {
  const byId = new Map(input.pages.map(p => [p.id, p]))
  const out = new Set<string>()
  for (const c of input.cards) for (const tg of input.cardTags?.get(c.id) ?? []) out.add(tg)
  for (const id of new Set(input.cards.map(c => c.pageId))) {
    for (let p = id, seen = new Set<string>(); p && !seen.has(p); seen.add(p), p = byId.get(p)?.parent ?? '') for (const tg of input.pageTags.get(p) ?? []) out.add(tg)
  }
  return [...out]
}
