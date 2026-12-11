import './polyfills'
import * as Y from 'yjs'
import { b64urlEncode, encodeEvt, encodeRec } from '../../../packages/protocol/src/index'
import { REVIEW_KIND, cardId as computeCardId, foldSchedules, isDue as isCardDue, type Grade } from '../../../packages/core/src/cards'
import {
  BODY_FRAGMENT,
  type OpInput,
  applyAllOps,
  getWorkspaceSettings,
  mutateYDoc,
  readPages,
  updateTaskItemInFragment,
} from './ops'
import {
  type RenderedAttachment,
  appendLinesToFragment,
  buildPageLinkResolver,
  hasRTL,
  makeParagraph,
  renderFragment,
} from './markdown'
import {
  listDatabases,
  nextSortKey,
  readDatabase,
  resolveDatabaseCells,
  resolvePropertyId,
} from './databases'
import {
  encodeCreateBlock,
  encodeCreatePageLink,
  encodeUpdateBlock,
  getPageBacklinks,
  getPageBlocks,
  getPageLinks,
} from './blocks'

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
    const ydoc = new Y.Doc()
    try {
      for (const u of page.updates) Y.applyUpdate(ydoc, u)
      const rendered = renderFragment(ydoc.getXmlFragment(BODY_FRAGMENT))
      return JSON.stringify({
        id: page.id,
        title: page.title,
        parent: page.parent,
        icon: page.icon,
        markdown: rendered.markdown,
        tasks: rendered.tasks,
        attachments: rendered.attachments,
      })
    } finally {
      ydoc.destroy()
    }
  },

  listAttachments(opsJson: string, wsId: string, pageId = ''): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const pages = readPages(ops, wsId).filter(p => !p.trashed && (!pageId || p.id === pageId))
    const out: (RenderedAttachment & { pageId: string; pageTitle: string })[] = []
    for (const p of pages) {
      const ydoc = new Y.Doc()
      try {
        for (const u of p.updates) Y.applyUpdate(ydoc, u)
        const rendered = renderFragment(ydoc.getXmlFragment(BODY_FRAGMENT))
        for (const a of rendered.attachments) {
          out.push({ pageId: p.id, pageTitle: p.title, ...a })
        }
      } finally {
        ydoc.destroy()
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
      const ydoc = new Y.Doc()
      try {
        for (const u of p.updates) Y.applyUpdate(ydoc, u)
        const rendered = renderFragment(ydoc.getXmlFragment(BODY_FRAGMENT))
        const haystack = (p.title + ' ' + rendered.text).toLowerCase()
        if (!q || haystack.includes(q)) {
          hits.push({ id: p.id, title: p.title, snippet: rendered.text.slice(0, 180) })
        }
      } finally {
        ydoc.destroy()
      }
    }
    return JSON.stringify(hits)
  },

  listTasks(opsJson: string, wsId: string): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields } = applyAllOps(ops)
    const { inboxId } = getWorkspaceSettings(fields, wsId)
    const pages = readPages(ops, wsId).filter(p => !p.trashed)
    const out: { pageId: string; pageTitle: string; isInbox: boolean; index: number; blockId: string; text: string; checked: boolean; due: string }[] = []
    for (const p of pages) {
      const ydoc = new Y.Doc()
      try {
        for (const u of p.updates) Y.applyUpdate(ydoc, u)
        const rendered = renderFragment(ydoc.getXmlFragment(BODY_FRAGMENT))
        for (const task of rendered.tasks) {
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
      } finally {
        ydoc.destroy()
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
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields, events } = applyAllOps(ops)
    const { inboxId } = getWorkspaceSettings(fields, wsId)
    const pages = readPages(ops, wsId).filter(p => !p.trashed && p.id !== inboxId)
    const recs = foldSchedules(events as any)
    const cards: { cardId: string; pageId: string; pageTitle: string; question: string; answer: string; isDue: boolean; due: number; reps: number; intervalDays: number; ease: number }[] = []
    const seenIds = new Set<string>()
    for (const p of pages) {
      const ydoc = new Y.Doc()
      try {
        for (const u of p.updates) Y.applyUpdate(ydoc, u)
        const frag = ydoc.getXmlFragment(BODY_FRAGMENT)
        const walkCards = (node: Y.XmlElement | Y.XmlFragment) => {
          for (let i = 0; i < node.length; i++) {
            const c = node.get(i)
            if (!(c instanceof Y.XmlElement)) continue
            if (c.nodeName === 'toggle') {
              const first = c.get(0)
              const q = first instanceof Y.XmlElement ? renderFragment({ length: 1, get: () => first } as unknown as Y.XmlFragment).text.trim() : ''
              const restNodes: Y.XmlElement[] = []
              for (let j = 1; j < c.length; j++) {
                const rc = c.get(j)
                if (rc instanceof Y.XmlElement) restNodes.push(rc)
              }
              const ans = renderFragment({ length: restNodes.length, get: (idx: number) => restNodes[idx]! } as unknown as Y.XmlFragment).markdown.trim()
              if (q && ans) {
                const cid = computeCardId(p.id, q)
                if (!seenIds.has(cid)) {
                  seenIds.add(cid)
                  const rec = recs.get(cid)
                  const due = isCardDue(rec, nowMs)
                  if (!dueOnly || due) {
                    cards.push({
                      cardId: cid,
                      pageId: p.id,
                      pageTitle: p.title || 'Untitled',
                      question: q,
                      answer: ans,
                      isDue: due,
                      due: rec?.due ?? 0,
                      reps: rec?.reps ?? 0,
                      intervalDays: rec?.interval ?? 0,
                      ease: rec?.ease ?? 2.5,
                    })
                  }
                }
              }
            }
            walkCards(c)
          }
        }
        walkCards(frag)
      } finally {
        ydoc.destroy()
      }
    }
    return JSON.stringify(cards)
  },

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

  encodeReplaceYjs(updatesJson: string, content: string, opsJson = '', wsId = ''): string {
    const resolveLink = buildPageLinkResolver(opsJson, wsId)
    return mutateYDoc(updatesJson, (_ydoc, frag) => {
      if (frag.length > 0) frag.delete(0, frag.length)
      if (content.trim()) appendLinesToFragment(frag, content, undefined, resolveLink)
    })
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
  encodeCreatePageLink,
  getPageLinks,
  getPageBacklinks,
}

;(globalThis as any).NevisMCP = api
