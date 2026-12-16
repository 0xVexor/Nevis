import { describe, expect, it } from 'vitest'
import type { RawCard, Rec } from '../src/cards'
import { deckTagIds, deckTree, flatRows, reviewQueue, type DeckInput, type GroupNode } from '../src/decks'

const NOW = 1_000_000_000
const card = (id: string, pageId: string): RawCard => ({ id, pageId, question: id, answer: 'a' })
const learned: Rec = { ease: 2.5, interval: 3, reps: 1, due: NOW + 1000, last: NOW - 500 }
const due: Rec = { ease: 2.5, interval: 1, reps: 1, due: NOW - 1000, last: NOW - 2000 }

// Java (folder) > Collections (deck, 2 cards) and Streams (page with cards AND a sub-page) > Advanced (deck); Spring (top deck)
const input = (): DeckInput => ({
  pages: [
    { id: 'java', title: 'Java', parent: '' },
    { id: 'coll', title: 'Collections', parent: 'java' },
    { id: 'streams', title: 'Streams', parent: 'java' },
    { id: 'adv', title: 'Advanced', parent: 'streams' },
    { id: 'spring', title: 'Spring', parent: '' },
  ],
  cards: [card('c1', 'coll'), card('c2', 'coll'), card('s1', 'streams'), card('a1', 'adv'), card('p1', 'spring')],
  pageTags: new Map([['java', ['t-java']], ['spring', ['t-web']]]),
  recs: new Map([['c1', learned], ['s1', due], ['p1', learned]]),
  now: NOW,
  untitled: 'Untitled',
})

describe('deck tree', () => {
  it('groups decks under the pages above them and sums the counts', () => {
    const tree = deckTree(input())
    expect(tree.map(n => n.id)).toEqual(['java', 'spring'])
    const java = tree[0] as GroupNode
    expect(java).toMatchObject({ kind: 'group', total: 4, due: 3, learned: 1 })
    expect(java.children.map(n => `${n.kind}:${n.id}`)).toEqual(['deck:coll', 'group:streams'])
    const streams = java.children[1] as GroupNode
    // a page that is a deck and a group: its own deck row first, then its sub-decks
    expect(streams.children.map(n => `${n.kind}:${n.id}:${n.depth}`)).toEqual(['deck:streams:2', 'deck:adv:2'])
    expect(streams).toMatchObject({ total: 2, due: 2 })
  })

  it('filters by a tag on the deck or on a group above it', () => {
    expect(deckTree(input(), { tagId: 't-java' }).map(n => n.id)).toEqual(['java'])
    expect(deckTree(input(), { tagId: 't-web' }).map(n => n.id)).toEqual(['spring'])
    expect(deckTagIds(input()).sort()).toEqual(['t-java', 't-web'])
  })

  it('finds a deck by its title or a group title, and keeps its groups', () => {
    const tree = deckTree(input(), { query: 'adv' })
    expect(flatRows(tree, new Set()).map(n => n.id)).toEqual(['java', 'streams', 'adv'])
    expect(flatRows(deckTree(input(), { query: 'java' }), new Set()).filter(n => n.kind === 'deck').length).toBe(3)
  })

  it('sorts by due cards, then by title', () => {
    expect(deckTree(input(), { sort: 'due' }).map(n => n.id)).toEqual(['java', 'spring'])
    expect(deckTree(input(), { sort: 'title' }).map(n => n.id)).toEqual(['java', 'spring'])
    const recent = deckTree(input(), { sort: 'recent' })
    expect(recent.map(n => n.id)).toEqual(['java', 'spring']) // java's last review (c1, NOW-500) equals spring's; title decides
  })

  it('hides the children of a closed group', () => {
    expect(flatRows(deckTree(input()), new Set(['java'])).map(n => n.id)).toEqual(['java', 'spring'])
  })

  it('reviews a group as one deck, due cards only, oldest due first', () => {
    expect(reviewQueue(input(), 'java').map(c => c.id)).toEqual(['c2', 'a1', 's1']) // new cards (due 0) before s1 (due NOW-1000)
    expect(reviewQueue(input(), 'streams').map(c => c.id).sort()).toEqual(['a1', 's1'])
    expect(reviewQueue(input(), null, 't-web').map(c => c.id)).toEqual([])
    expect(reviewQueue(input(), null).length).toBe(3)
  })

  it('filters by a tag on a single card, across decks', () => {
    const tagged = { ...input(), cardTags: new Map([['c2', ['t-sql']], ['p1', ['t-sql']]]) }
    expect(deckTagIds(tagged).sort()).toEqual(['t-java', 't-sql', 't-web'])
    const rows = flatRows(deckTree(tagged, { tagId: 't-sql' }), new Set())
    expect(rows.map(n => `${n.kind}:${n.id}:${n.total}`)).toEqual(['group:java:1', 'deck:coll:1', 'deck:spring:1'])
    expect(reviewQueue(tagged, null, 't-sql').map(c => c.id)).toEqual(['c2']) // p1 is learned, not due
    expect(reviewQueue(tagged, 'java', 't-sql').map(c => c.id)).toEqual(['c2'])
  })
})
