import './polyfills'
import * as Y from 'yjs'
import { b64urlEncode, encodeEvt, encodeRec } from '../../../packages/protocol/src/index'
import { REVIEW_KIND, type Grade } from '../../../packages/core/src/cards'
import {
  type OpInput,
  applyAllOps,
  definePageReader,
  getWorkspaceSettings,
  mutateYDoc,
  readPages,
  updateTaskItemInFragment,
} from './ops'
import { encodeRestorePoint, encodeRestoreVersion, listPageVersions, readPageVersion } from './history'
import {
  type PageLinkResolver,
  type RenderedAttachment,
  appendLinesToFragment,
  buildPageLinkResolver,
  collectMedia,
  hasRTL,
  makeParagraph,
  mediaLine,
  renderFragment,
} from './markdown'
import {
  listDatabases,
  nextSortKey,
  readDatabase,
  resolveDatabaseCells,
  resolvePropertyId,
} from './databases'
import { type CardFilter, collectCards, encodeAppendFlashcards, encodeDeleteFlashcards, encodeMoveFlashcards, encodeUpdateFlashcard, filterCards, listDecks } from './flashcards'
import {
  encodeCreateBlock,
  encodeCreatePageLink,
  encodeDeleteBlock,
  encodeMoveBlock,
  encodeUpdateBlock,
  getPageBacklinks,
  getPageBlocks,
  getPageLinks,
} from './blocks'

const renderPage = definePageReader('render', renderFragment)

const api = {
  listPages(opsJson: string, wsId: string): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields } = applyAllOps(ops)
    const { inboxId } = getWorkspaceSettings(fields, wsId)
    const pages = readPages(ops, wsId).filter(p => !p.trashed && p.id !== inboxId)
    return JSON.stringify(pages.map(p => ({
      id: p.id,
      title: p.title,
      parent: p.parent,
      kind: p.isFolder ? 'folder' : p.isList ? 'todo' : p.isBoard ? 'board' : p.kind,
      icon: p.icon,
      locked: p.locked || undefined,
      createdAt: p.createdAt,
    })))
  },

  readPage(opsJson: string, wsId: string, pageId: string): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const page = readPages(ops, wsId).find(p => p.id === pageId && !p.trashed)
    if (!page) return JSON.stringify(null)
    if (page.locked) {
      return JSON.stringify({
        id: page.id,
        title: page.title,
        parent: page.parent,
        icon: page.icon,
        locked: true,
        markdown: '[Locked page — unlock in Nevis app to read contents]',
        tasks: [],
        attachments: [],
      })
    }
    const rendered = renderPage(page)
    return JSON.stringify({
      id: page.id,
      title: page.title,
      parent: page.parent,
      icon: page.icon,
      markdown: rendered.markdown,
      tasks: rendered.tasks,
      attachments: rendered.attachments,
    })
  },

  listAttachments(opsJson: string, wsId: string, pageId = ''): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const pages = readPages(ops, wsId).filter(p => !p.trashed && !p.locked && (!pageId || p.id === pageId))
    const out: (RenderedAttachment & { pageId: string; pageTitle: string })[] = []
    for (const p of pages) {
      const rendered = renderPage(p)
      for (const a of rendered.attachments) {
        out.push({ pageId: p.id, pageTitle: p.title, ...a })
      }
    }
    return JSON.stringify(out)
  },

  searchPages(opsJson: string, wsId: string, query: string): string {
    const q = query.trim().toLowerCase()
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields } = applyAllOps(ops)
    const { inboxId } = getWorkspaceSettings(fields, wsId)
    const pages = readPages(ops, wsId).filter(p => !p.trashed && p.id !== inboxId)
    const hits: { id: string; title: string; snippet: string }[] = []
    for (const p of pages) {
      const text = p.locked ? '' : renderPage(p).text // a locked page is found by its title only
      const haystack = (p.title + ' ' + text).toLowerCase()
      if (!q || haystack.includes(q)) {
        hits.push({ id: p.id, title: p.title, snippet: text.slice(0, 180) })
      }
    }
    return JSON.stringify(hits)
  },

  /** Tasks of every page that is not locked. Due dates are compared as text: they start with YYYY-MM-DD. */
  listTasks(opsJson: string, wsId: string, filterJson = '{}'): string {
    const filter = JSON.parse(filterJson) as { pageId?: string; status?: string; due?: string; today?: string }
    const today = filter.today ?? ''
    const inAWeek = today ? new Date(Date.parse(`${today}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10) : ''
    const matches = (task: { checked: boolean; due: string }): boolean => {
      if (filter.status === 'open' && task.checked) return false
      if (filter.status === 'done' && !task.checked) return false
      const day = task.due.slice(0, 10)
      switch (filter.due) {
        case 'overdue': return !!day && day < today
        case 'today': return day === today
        case 'week': return day >= today && day <= inAWeek
        case 'none': return !day
        default: return true
      }
    }
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields } = applyAllOps(ops)
    const { inboxId } = getWorkspaceSettings(fields, wsId)
    const pages = readPages(ops, wsId).filter(p => !p.trashed && !p.locked && (!filter.pageId || p.id === filter.pageId))
    const out: { pageId: string; pageTitle: string; isInbox: boolean; index: number; blockId: string; text: string; checked: boolean; due: string }[] = []
    for (const p of pages) {
      const rendered = renderPage(p)
      for (const task of rendered.tasks) {
        if (!matches(task)) continue
        out.push({
          pageId: p.id,
          pageTitle: p.id === inboxId ? 'Inbox' : (p.title || 'Untitled'),
          isInbox: p.id === inboxId,
          index: task.index,
          blockId: task.blockId,
          text: task.text,
          checked: task.checked,
          due: task.due,
        })
      }
    }
    return JSON.stringify(out)
  },

  getWorkspaceSettingsInfo(opsJson: string, wsId: string): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields } = applyAllOps(ops)
    const wsMap = fields.get(wsId)
    const cal = wsMap?.get('calendar')?.val
    const wsStart = wsMap?.get('weekStart')?.val
    const inbox = wsMap?.get('inbox')?.val
    return JSON.stringify({
      calendar: cal === 'gregorian' ? 'gregorian' : 'jalali',
      weekStart: wsStart === 'sun' || wsStart === 'mon' ? wsStart : 'sat',
      inboxId: typeof inbox === 'string' ? inbox : '',
    })
  },

  listFlashcards(opsJson: string, wsId: string, nowMs: number, dueOnly: boolean): string {
    const all = collectCards(JSON.parse(opsJson) as OpInput[], wsId, nowMs)
    return JSON.stringify(filterCards(all, { dueOnly }).cards)
  },

  /** Cards with filters and paging: {total, offset, cards}. */
  queryFlashcards(opsJson: string, wsId: string, nowMs: number, filterJson: string): string {
    const f = JSON.parse(filterJson) as CardFilter
    const all = collectCards(JSON.parse(opsJson) as OpInput[], wsId, nowMs)
    const r = filterCards(all, f)
    return JSON.stringify({ total: r.total, offset: Math.max(0, Math.floor(f.offset ?? 0)), cards: r.cards })
  },

  listFlashcardDecks(opsJson: string, wsId: string, nowMs: number, folderId: string): string {
    return JSON.stringify(listDecks(collectCards(JSON.parse(opsJson) as OpInput[], wsId, nowMs), folderId))
  },

  encodeAppendFlashcards,
  encodeUpdateFlashcard(updatesJson: string, pageId: string, cardId: string, question: string, hasQuestion: boolean, answer: string, hasAnswer: boolean): string {
    return encodeUpdateFlashcard(updatesJson, pageId, cardId, hasQuestion ? question : null, hasAnswer ? answer : null)
  },
  encodeDeleteFlashcards,
  encodeMoveFlashcards,

  encodeReviewEvt(id: string, hlc: string, cardId: string, rating: number, reviewedAt: number, durationMs: number): string {
    const payload = encodeEvt({
      id,
      kind: REVIEW_KIND,
      h: hlc,
      body: { card: cardId, rating: rating as Grade, reviewedAt, durationMs },
    })
    return b64urlEncode(payload)
  },

  encodeRec(kind: string | null, hlc: string, fieldsJson: string): string {
    const set = JSON.parse(fieldsJson) as Record<string, unknown>
    const payload = encodeRec({ ...(kind ? { kind } : {}), h: hlc, set: set as any })
    return b64urlEncode(payload)
  },

  encodeAppendTask(updatesJson: string, text: string, due: string): string {
    return mutateYDoc(updatesJson, (_ydoc, frag) => {
      const dir = hasRTL(text) ? 'rtl' : undefined
      const tl = new Y.XmlElement('taskList')
      const item = new Y.XmlElement('taskItem')
      item.setAttribute('checked', false as unknown as string)
      if (due) item.setAttribute('due', due)
      if (dir) item.setAttribute('dir', dir)
      item.insert(0, [makeParagraph(text.trim(), dir)])
      tl.insert(0, [item])
      frag.insert(frag.length, [tl])
    })
  },

  encodeSetTaskDue(updatesJson: string, blockId: string, index: number, due: string): string {
    return mutateYDoc(updatesJson, (_ydoc, frag) =>
      updateTaskItemInFragment(frag, blockId, index, node => node.setAttribute('due', due)),
    )
  },

  encodeToggleTask(updatesJson: string, blockId: string, index: number, checked: boolean): string {
    return mutateYDoc(updatesJson, (_ydoc, frag) =>
      updateTaskItemInFragment(frag, blockId, index, node => node.setAttribute('checked', checked as unknown as string)),
    )
  },

  encodeAppendYjs(updatesJson: string, content: string, opsJson = '', wsId = ''): string {
    const resolveLink = buildPageLinkResolver(opsJson, wsId)
    return mutateYDoc(updatesJson, (_ydoc, frag) => {
      appendLinesToFragment(frag, content, undefined, resolveLink)
    })
  },

  /** {update, missing}. Markdown can only point at a drawing, file or image: a line that points at one of this page puts the block back.
   *  When the new text leaves some of them out, nothing is changed and `missing` has their lines, unless `removeMedia` is set. */
  encodeReplaceYjs(updatesJson: string, content: string, opsJson = '', wsId = '', removeMedia = false): string {
    const links = buildPageLinkResolver(opsJson, wsId)
    let missing: string[] = []
    const update = mutateYDoc(updatesJson, (_ydoc, frag) => {
      const old = collectMedia(frag)
      const used = new Set<string>()
      const resolver: PageLinkResolver = Object.assign((ref: string) => links?.(ref) ?? null, {
        media: (ref: string) => {
          const block = old.get(ref)
          if (!block) return null
          const copy = block.clone()
          if (used.has(ref)) copy.setAttribute('blockId', '')
          used.add(ref)
          return copy
        },
      })
      const count = frag.length
      if (content.trim()) appendLinesToFragment(frag, content, undefined, resolver)
      if (!removeMedia) missing = [...old].filter(([ref]) => !used.has(ref)).map(([, block]) => mediaLine(block))
      if (missing.length) return false
      if (count > 0) frag.delete(0, count)
    })
    return JSON.stringify({ update, missing })
  },

  listTrash(opsJson: string, wsId: string): string {
    const pages = readPages(JSON.parse(opsJson) as OpInput[], wsId)
    const titles = new Map(pages.map(p => [p.id, p.title]))
    return JSON.stringify(pages.filter(p => p.trashed).sort((a, b) => b.trashedAt - a.trashedAt).map(p => ({
      id: p.id,
      title: p.title || 'Untitled',
      kind: p.isFolder ? 'folder' : p.isList ? 'todo' : p.isBoard ? 'board' : p.kind,
      ...(p.trashedAt ? { trashedAt: new Date(p.trashedAt).toISOString() } : {}),
      ...(titles.has(p.parent) ? { parentId: p.parent, parentTitle: titles.get(p.parent) } : {}),
    })))
  },

  listTags(opsJson: string, wsId: string): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields } = applyAllOps(ops)
    const pages = readPages(ops, wsId).filter(p => !p.trashed)
    const counts = new Map<string, number>()
    for (const p of pages) {
      const m = fields.get(p.id)
      if (!m) continue
      for (const [k, rec] of m) {
        if (k.startsWith('tag:') && rec.val === true) {
          const tid = k.slice(4)
          counts.set(tid, (counts.get(tid) ?? 0) + 1)
        }
      }
    }
    const tags: { id: string; name: string; color: string; pageCount: number }[] = []
    for (const [id, m] of fields) {
      if (m.get('$kind')?.val !== 'tag') continue
      tags.push({
        id,
        name: typeof m.get('name')?.val === 'string' ? (m.get('name')!.val as string) : '',
        color: typeof m.get('color')?.val === 'string' ? (m.get('color')!.val as string) : 'gray',
        pageCount: counts.get(id) ?? 0,
      })
    }
    return JSON.stringify(tags)
  },

  workspaceOverview(opsJson: string, wsId: string, nowMs: number): string {
    const settings = JSON.parse(api.getWorkspaceSettingsInfo(opsJson, wsId))
    const pages = JSON.parse(api.listPages(opsJson, wsId))
    const databases = JSON.parse(listDatabases(opsJson, wsId))
    const tasks = JSON.parse(api.listTasks(opsJson, wsId)) as { checked: boolean; due?: string }[]
    const flashcards = JSON.parse(api.listFlashcards(opsJson, wsId, nowMs, false)) as { isDue: boolean }[]
    const tags = JSON.parse(api.listTags(opsJson, wsId))
    return JSON.stringify({
      settings,
      pages,
      databases,
      tags,
      stats: {
        totalPages: pages.length,
        totalDatabases: databases.length,
        openTasks: tasks.filter(t => !t.checked).length,
        tasksWithDue: tasks.filter(t => !t.checked && t.due).length,
        totalFlashcards: flashcards.length,
        dueFlashcards: flashcards.filter(c => c.isDue).length,
      },
    })
  },

  listDatabases,
  readDatabase,
  nextSortKey,
  resolvePropertyId,
  resolveDatabaseCells,
  getPageBlocks,
  encodeCreateBlock,
  encodeUpdateBlock,
  encodeDeleteBlock,
  encodeMoveBlock,
  encodeCreatePageLink,
  listPageVersions,
  readPageVersion,
  encodeRestoreVersion,
  encodeRestorePoint,
  getPageLinks,
  getPageBacklinks,
}

;(globalThis as any).NevisMCP = api
