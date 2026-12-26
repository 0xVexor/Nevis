// Flashcards for the MCP server: list, filter, group into decks, and change cards. A card is a toggle block (first child = question,
// the rest = answer); a deck is the page that holds the cards. A card's id is cardId(pageId, question) (packages/core/src/cards.ts), so
// moving a card to another page or changing its question gives it a new id, and its review history stays with the old id. The tools that
// do this ask for an explicit flag.
import * as Y from 'yjs'
import { b64urlEncode, decodeFrame, decodeSnap, encodeYUpdate, FRAME } from '../../../packages/protocol/src/index'
import { cardId as computeCardId, foldSchedules, isDue as isCardDue, type Rec } from '../../../packages/core/src/cards'
import { BODY_FRAGMENT, type FieldStore, type OpInput, type PageState, applyAllOps, definePageReader, getWorkspaceSettings, readPages } from './ops'
import { decodeB64 } from './native'
import { appendLinesToFragment, makeParagraph, renderFragment } from './markdown'
import { newBlockId } from './blocks'

export const MAX_CARDS_PER_CALL = 100

export interface CardInfo {
  cardId: string
  blockId: string
  pageId: string
  pageTitle: string
  question: string
  answer: string
  /** the card's own tags (not the tags of its deck page) */
  tags: { id: string; name: string }[]
  isNew: boolean
  isDue: boolean
  due: number
  reps: number
  intervalDays: number
  ease: number
}

export type CardStatus = 'all' | 'new' | 'due' | 'learned'

export interface CardFilter {
  pageId?: string
  folderId?: string
  tagId?: string
  query?: string
  status?: CardStatus
  dueOnly?: boolean
  limit?: number
  offset?: number
}

/** The question and answer of a toggle, or null when the toggle is not a card (no question or no answer). */
export function readToggleCard(toggle: Y.XmlElement): { question: string; answer: string } | null {
  const first = toggle.get(0)
  const question = first instanceof Y.XmlElement ? renderFragment({ length: 1, get: () => first } as unknown as Y.XmlFragment).text.trim() : ''
  const rest: Y.XmlElement[] = []
  for (let j = 1; j < toggle.length; j++) {
    const c = toggle.get(j)
    if (c instanceof Y.XmlElement) rest.push(c)
  }
  const answer = renderFragment({ length: rest.length, get: (i: number) => rest[i]! } as unknown as Y.XmlFragment).markdown.trim()
  return question && answer ? { question, answer } : null
}

/** Calls `visit` for every card toggle in the body, in document order, with its parent and index (to remove or replace it). */
export function walkCardToggles(
  frag: Y.XmlFragment,
  pageId: string,
  visit: (toggle: Y.XmlElement, card: { cardId: string; question: string; answer: string }, parent: Y.XmlFragment | Y.XmlElement, index: number) => void,
) {
  const walk = (node: Y.XmlFragment | Y.XmlElement) => {
    for (let i = 0; i < node.length; i++) {
      const c = node.get(i)
      if (!(c instanceof Y.XmlElement)) continue
      if (c.nodeName === 'toggle') {
        const card = readToggleCard(c)
        if (card) visit(c, { cardId: computeCardId(pageId, card.question), ...card }, node, i)
      }
      walk(c)
    }
  }
  walk(frag)
}

/** The cards of one page, without their schedule. */
const cardsOfPage = definePageReader('cards', (frag, pageId) => {
  const out: { cardId: string; blockId: string; question: string; answer: string }[] = []
  walkCardToggles(frag, pageId, (toggle, card) => out.push({ ...card, blockId: String(toggle.getAttribute('blockId') ?? '') }))
  return out
})

/** Every card of every live page (the Inbox included only when it has cards, as before), with its schedule. */
export function collectCards(ops: OpInput[], wsId: string, nowMs: number): { cards: CardInfo[]; pages: PageState[]; fields: FieldStore; recs: Map<string, Rec> } {
  const { fields, readReviews } = applyAllOps(ops)
  const { inboxId } = getWorkspaceSettings(fields, wsId)
  const pages = readPages(ops, wsId).filter(p => !p.trashed && p.id !== inboxId)
  const recs = foldSchedules(readReviews() as never)
  const cards: CardInfo[] = []
  const seen = new Set<string>()
  for (const p of pages) {
    for (const card of cardsOfPage(p)) {
      if (seen.has(card.cardId)) continue
      seen.add(card.cardId)
      const rec = recs.get(card.cardId)
      cards.push({
        tags: pageTags(fields, card.cardId).map(id => ({ id, name: tagNameOf(fields, id) })),
        cardId: card.cardId,
        blockId: card.blockId,
        pageId: p.id,
        pageTitle: p.title || 'Untitled',
        question: card.question,
        answer: card.answer,
        isNew: !rec,
        isDue: isCardDue(rec, nowMs),
        due: rec?.due ?? 0,
        reps: rec?.reps ?? 0,
        intervalDays: rec?.interval ?? 0,
        ease: rec?.ease ?? 2.5,
      })
    }
  }
  return { cards, pages, fields, recs }
}

const tagNameOf = (fields: FieldStore, id: string) => {
  const v = fields.get(id)?.get('name')?.val
  return typeof v === 'string' ? v : ''
}

/** Tag ids set on an entity: a page, or a card (fields `tag:<id>` = true on its record) (fields `tag:<id>` = true on the page record). */
export function pageTags(fields: FieldStore, pageId: string): string[] {
  const m = fields.get(pageId)
  if (!m) return []
  const out: string[] = []
  for (const [k, rec] of m) if (k.startsWith('tag:') && rec.val === true) out.push(k.slice(4))
  return out
}

/** The folder path of a page, from the top: [{id, title}, ...]. Stops on a cycle. */
export function folderPath(pages: PageState[], pageId: string): { id: string; title: string }[] {
  const byId = new Map(pages.map(p => [p.id, p]))
  const out: { id: string; title: string }[] = []
  const seen = new Set<string>([pageId])
  let cur = byId.get(pageId)?.parent ?? ''
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    const p = byId.get(cur)
    if (!p) break
    out.unshift({ id: p.id, title: p.title || 'Untitled' })
    cur = p.parent
  }
  return out
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

/** The cards that pass the filter, then `limit`/`offset` applied. `total` is the count before paging. */
export function filterCards(all: ReturnType<typeof collectCards>, f: CardFilter): { total: number; cards: CardInfo[] } {
  const status: CardStatus = f.status ?? (f.dueOnly ? 'due' : 'all')
  const q = f.query ? norm(f.query) : ''
  const inFolder = (pageId: string) => !f.folderId || folderPath(all.pages, pageId).some(x => x.id === f.folderId)
  // a card has a tag when the card itself, its deck page, or a page above the deck has it
  const tagged = (c: CardInfo) => !f.tagId || c.tags.some(t => t.id === f.tagId) || [c.pageId, ...folderPath(all.pages, c.pageId).map(x => x.id)].some(id => pageTags(all.fields, id).includes(f.tagId!))
  const list = all.cards.filter(c =>
    (!f.pageId || c.pageId === f.pageId) && inFolder(c.pageId) && tagged(c) &&
    (!q || norm(c.question).includes(q) || norm(c.answer).includes(q)) &&
    (status === 'all' || (status === 'new' && c.isNew) || (status === 'due' && c.isDue) || (status === 'learned' && !c.isNew && !c.isDue)),
  )
  const offset = Math.max(0, Math.floor(f.offset ?? 0))
  const limit = f.limit && f.limit > 0 ? Math.floor(f.limit) : list.length
  return { total: list.length, cards: list.slice(offset, offset + limit) }
}

export interface DeckInfo {
  deckId: string
  title: string
  folder: { id: string; title: string }[]
  tags: { id: string; name: string }[]
  /** tags that are on at least one card of the deck */
  cardTags: { id: string; name: string }[]
  total: number
  new: number
  due: number
  learned: number
  nextDue: number
}

/** One row per page that holds cards, sorted by folder path and title. `folderId` keeps only decks inside that folder (any depth). */
export function listDecks(all: ReturnType<typeof collectCards>, folderId = ''): DeckInfo[] {
  const tagName = (id: string) => {
    const v = all.fields.get(id)?.get('name')?.val
    return typeof v === 'string' ? v : ''
  }
  const byPage = new Map<string, CardInfo[]>()
  for (const c of all.cards) {
    const l = byPage.get(c.pageId)
    if (l) l.push(c)
    else byPage.set(c.pageId, [c])
  }
  const out: DeckInfo[] = []
  for (const [pageId, list] of byPage) {
    const folder = folderPath(all.pages, pageId)
    if (folderId && !folder.some(x => x.id === folderId)) continue
    const future = list.filter(c => !c.isDue).map(c => c.due)
    out.push({
      deckId: pageId,
      title: list[0]!.pageTitle,
      folder,
      tags: pageTags(all.fields, pageId).map(id => ({ id, name: tagName(id) })),
      cardTags: [...new Map(list.flatMap(c => c.tags).map(t => [t.id, t])).values()],
      total: list.length,
      new: list.filter(c => c.isNew).length,
      due: list.filter(c => c.isDue).length,
      learned: list.filter(c => !c.isNew && !c.isDue).length,
      nextDue: future.length ? Math.min(...future) : 0,
    })
  }
  const key = (d: DeckInfo) => [...d.folder.map(x => x.title), d.title].join('\u0000').toLowerCase()
  return out.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
}

// ---- writing --------------------------------------------------------------------------------------------------------------------

/** Loads encoded frames of one page into a new Y.Doc (as mutateYDoc does). */
function loadDoc(updatesJson: string): Y.Doc {
  const ydoc = new Y.Doc()
  for (const p of (JSON.parse(updatesJson) as string[]).map(decodeB64)) {
    const f = decodeFrame(p)
    if (f.kind === FRAME.yupd) Y.applyUpdate(ydoc, f.data)
    else if (f.kind === FRAME.snap) {
      const s = decodeSnap(f.data)
      if (s.state.length) Y.applyUpdate(ydoc, s.state)
    }
  }
  return ydoc
}

const diffOf = (ydoc: Y.Doc, before: Uint8Array) => b64urlEncode(encodeYUpdate(Y.encodeStateAsUpdate(ydoc, before)))

/** A question is one line of text. */
export const cleanQuestion = (q: string) => q.replace(/\s+/g, ' ').trim()

function buildCardToggle(question: string, answer: string): Y.XmlElement {
  const toggle = new Y.XmlElement('toggle')
  toggle.setAttribute('blockId', newBlockId())
  toggle.setAttribute('open', true as unknown as string)
  toggle.insert(0, [makeParagraph(question)])
  appendLinesToFragment(toggle as unknown as Y.XmlFragment, answer)
  return toggle
}

/** Appends cards to a page. A card whose question is already on the page (or twice in the input) is skipped. */
export function encodeAppendFlashcards(updatesJson: string, pageId: string, cardsJson: string): string {
  const input = JSON.parse(cardsJson) as { question?: unknown; answer?: unknown }[]
  const ydoc = loadDoc(updatesJson)
  try {
    const frag = ydoc.getXmlFragment(BODY_FRAGMENT)
    const have = new Set<string>()
    walkCardToggles(frag, pageId, (_t, c) => have.add(c.cardId))
    const added: { cardId: string; question: string }[] = []
    const skipped: { question: string; reason: string }[] = []
    const before = Y.encodeStateVector(ydoc)
    ydoc.transact(() => {
      for (const c of input) {
        const question = cleanQuestion(String(c.question ?? ''))
        const answer = String(c.answer ?? '').trim()
        if (!question || !answer) { skipped.push({ question, reason: 'question and answer are required' }); continue }
        const id = computeCardId(pageId, question)
        if (have.has(id)) { skipped.push({ question, reason: 'a card with this question is already in the deck' }); continue }
        const toggle = buildCardToggle(question, answer)
        frag.insert(frag.length, [toggle])
        // the card id comes from the question as the page will read it back
        const read = readToggleCard(toggle)
        const realId = read ? computeCardId(pageId, read.question) : id
        have.add(id); have.add(realId)
        added.push({ cardId: realId, question })
      }
    }, 'mcp')
    return JSON.stringify({ payload: added.length ? diffOf(ydoc, before) : '', added, skipped })
  } finally {
    ydoc.destroy()
  }
}

/** Changes the question and/or the answer of one card. A new question gives a new card id (the schedule starts again). */
export function encodeUpdateFlashcard(updatesJson: string, pageId: string, cardId: string, question: string | null, answer: string | null): string {
  const ydoc = loadDoc(updatesJson)
  try {
    const frag = ydoc.getXmlFragment(BODY_FRAGMENT)
    let target: Y.XmlElement | null = null
    let oldQuestion = ''
    walkCardToggles(frag, pageId, (t, c) => { if (!target && c.cardId === cardId) { target = t; oldQuestion = c.question } })
    if (!target) return JSON.stringify({ error: 'card not found on this page' })
    const toggle = target as Y.XmlElement
    const q = question === null ? null : cleanQuestion(question)
    if (q !== null && !q) return JSON.stringify({ error: 'question must not be empty' })
    if (answer !== null && !answer.trim()) return JSON.stringify({ error: 'answer must not be empty' })
    const newId = q !== null ? computeCardId(pageId, q) : cardId
    if (newId !== cardId) {
      let clash = false
      walkCardToggles(frag, pageId, (_t, c) => { if (c.cardId === newId) clash = true })
      if (clash) return JSON.stringify({ error: 'another card on this page has this question' })
    }
    const before = Y.encodeStateVector(ydoc)
    ydoc.transact(() => {
      if (q !== null && q !== oldQuestion) {
        toggle.delete(0, 1)
        toggle.insert(0, [makeParagraph(q)])
      }
      if (answer !== null) {
        if (toggle.length > 1) toggle.delete(1, toggle.length - 1)
        appendLinesToFragment(toggle as unknown as Y.XmlFragment, answer.trim())
      }
    }, 'mcp')
    const read = readToggleCard(toggle)
    const finalId = read ? computeCardId(pageId, read.question) : newId
    return JSON.stringify({ payload: diffOf(ydoc, before), cardId: finalId, previousCardId: cardId, scheduleReset: finalId !== cardId })
  } finally {
    ydoc.destroy()
  }
}

/** Removes cards (their whole toggle blocks) from a page. Returns the removed toggles' content for a move. */
function removeCards(ydoc: Y.Doc, pageId: string, ids: Set<string>): { cardId: string; question: string; toggle: Y.XmlElement }[] {
  const frag = ydoc.getXmlFragment(BODY_FRAGMENT)
  const hits: { cardId: string; question: string; toggle: Y.XmlElement; parent: Y.XmlFragment | Y.XmlElement }[] = []
  const done = new Set<string>()
  walkCardToggles(frag, pageId, (t, c, parent) => {
    if (ids.has(c.cardId) && !done.has(c.cardId)) { done.add(c.cardId); hits.push({ cardId: c.cardId, question: c.question, toggle: t, parent }) }
  })
  // a card inside another removed card goes with its parent: skip it
  const inside = (t: Y.XmlElement) => { for (let p = t.parent; p; p = (p as Y.XmlElement).parent) if (hits.some(h => h.toggle === p)) return true; return false }
  const top = hits.filter(h => !inside(h.toggle))
  const out = top.map(h => ({ cardId: h.cardId, question: h.question, toggle: h.toggle.clone() as Y.XmlElement }))
  for (const h of top) {
    const parent = h.parent
    for (let i = 0; i < parent.length; i++) if (parent.get(i) === h.toggle) { parent.delete(i, 1); break }
  }
  return out
}

export function encodeDeleteFlashcards(updatesJson: string, pageId: string, cardIdsJson: string): string {
  const ids = new Set(JSON.parse(cardIdsJson) as string[])
  const ydoc = loadDoc(updatesJson)
  try {
    const before = Y.encodeStateVector(ydoc)
    let removed: { cardId: string; question: string }[] = []
    ydoc.transact(() => { removed = removeCards(ydoc, pageId, ids).map(r => ({ cardId: r.cardId, question: r.question })) }, 'mcp')
    const notFound = [...ids].filter(id => !removed.some(r => r.cardId === id))
    return JSON.stringify({ payload: removed.length ? diffOf(ydoc, before) : '', removed, notFound })
  } finally {
    ydoc.destroy()
  }
}

/** Moves cards from one page to another, with their rich content. A card whose question is already in the target deck stays where it is. */
export function encodeMoveFlashcards(srcUpdatesJson: string, dstUpdatesJson: string, srcPageId: string, dstPageId: string, cardIdsJson: string): string {
  const ids = new Set(JSON.parse(cardIdsJson) as string[])
  const src = loadDoc(srcUpdatesJson)
  const dst = loadDoc(dstUpdatesJson)
  try {
    const dstFrag = dst.getXmlFragment(BODY_FRAGMENT)
    const inDst = new Set<string>()
    walkCardToggles(dstFrag, dstPageId, (_t, c) => inDst.add(c.cardId))
    // decide first, so a card that cannot move is not removed
    const skipped: { cardId: string; question: string; reason: string }[] = []
    const movable = new Set<string>()
    const found = new Set<string>()
    walkCardToggles(src.getXmlFragment(BODY_FRAGMENT), srcPageId, (_t, c) => {
      if (!ids.has(c.cardId) || found.has(c.cardId)) return
      found.add(c.cardId)
      if (inDst.has(computeCardId(dstPageId, c.question))) skipped.push({ cardId: c.cardId, question: c.question, reason: 'a card with this question is already in the target deck' })
      else movable.add(c.cardId)
    })
    const notFound = [...ids].filter(id => !found.has(id))
    const srcBefore = Y.encodeStateVector(src)
    const dstBefore = Y.encodeStateVector(dst)
    let moved: { previousCardId: string; cardId: string; question: string }[] = []
    if (movable.size) {
      let taken: { cardId: string; question: string; toggle: Y.XmlElement }[] = []
      src.transact(() => { taken = removeCards(src, srcPageId, movable) }, 'mcp')
      dst.transact(() => { for (const t of taken) dstFrag.insert(dstFrag.length, [t.toggle]) }, 'mcp')
      moved = taken.map(t => ({ previousCardId: t.cardId, cardId: computeCardId(dstPageId, t.question), question: t.question }))
    }
    return JSON.stringify({
      srcPayload: moved.length ? diffOf(src, srcBefore) : '',
      dstPayload: moved.length ? diffOf(dst, dstBefore) : '',
      moved, skipped, notFound,
    })
  } finally {
    src.destroy(); dst.destroy()
  }
}
