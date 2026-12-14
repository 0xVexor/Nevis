import { buildTree, extractCards, foldSchedules, intervalLabel, isDue, loadDoc, readPages, readStructured, reviewTimes, type Grade, type RawCard, type Tx } from '@nevis/core'
import { project, type PMJson } from '@nevis/schema'
import { collectDocTasks } from '@nevis/editor'
import type { SyncRuntime } from '../../web/src/runtime'
import { setCardCache } from './decks'
import type { OpenPageState, PageEntity, PageSummaryRow, TreeRow } from './types'

export async function readInboxId(tx: Tx, ws: string): Promise<string> {
  try {
    return JSON.parse((await tx.getField(ws, 'inbox'))?.val ?? '""') || ''
  } catch {
    return ''
  }
}

export async function readFolderFlag(tx: Tx, ws: string, id: string): Promise<boolean> {
  try {
    return JSON.parse((await tx.getField(ws, 'folder:' + id))?.val ?? 'false') === true
  } catch {
    return false
  }
}

export async function queryPagesList(
  rt: SyncRuntime,
): Promise<{ rows: PageSummaryRow[]; nonFolderPages: PageEntity[]; allPages: PageEntity[] }> {
  const nodes = buildTree(await readPages(rt.store)).byId
  const inbox = await rt.store.run(tx => readInboxId(tx, rt.ws))
  const allPages = Array.from(nodes.values(), n => n.page).filter(p => p.type === 'page')
  const nonFolderPages = await rt.store.run(async tx => {
    const out: PageEntity[] = []
    for (const p of allPages) {
      if (p.id === inbox) continue
      if (await readFolderFlag(tx, rt.ws, p.id)) continue
      out.push(p)
    }
    return out
  })
  const rows = await rt.store.run(tx =>
    Promise.all(
      nonFolderPages.map(async p => {
        const recent = JSON.parse((await tx.getMeta('recent:' + p.id)) || '{}') as { modified?: number; preview?: string; previewDir?: string }
        return {
          id: p.id,
          title: p.title,
          icon: p.icon || '',
          modified: recent.modified ?? p.createdAt,
          preview: recent.preview ?? '',
          titleDir: p.titleDir || '',
          previewDir: recent.previewDir || '',
        }
      }),
    ),
  )
  return { rows, nonFolderPages, allPages }
}

export async function queryTree(rt: SyncRuntime): Promise<TreeRow[]> {
  const built = buildTree(await readPages(rt.store))
  const inbox = await rt.store.run(tx => readInboxId(tx, rt.ws))
  const all = Array.from(built.byId.values(), n => ({ page: n.page, children: n.children.length }))
    .filter(({ page: p }) => p.id !== inbox)
  return rt.store.run(tx =>
    Promise.all(
      all.map(async ({ page: p, children }) => {
        const recent = JSON.parse((await tx.getMeta('recent:' + p.id)) || '{}') as { modified?: number; preview?: string; previewDir?: string }
        const isFolder = await readFolderFlag(tx, rt.ws, p.id)
        return {
          id: p.id,
          parent: built.parentOf.get(p.id) ?? '',
          title: p.title,
          icon: p.icon || '',
          kind: p.kind || 'doc',
          type: p.type || 'page',
          isFolder,
          children,
          modified: recent.modified ?? p.createdAt,
          preview: recent.preview ?? '',
          titleDir: p.titleDir || '',
          previewDir: recent.previewDir || '',
        }
      }),
    ),
  )
}

export async function queryTasks(rt: SyncRuntime) {
  const built = buildTree(await readPages(rt.store))
  const docs = Array.from(built.byId.values(), n => n.page).filter(p => p.type === 'page' && p.kind === 'doc')
  return rt.store.run(async tx => {
    const inboxId = await readInboxId(tx, rt.ws)
    const items: {
      id: string
      pageId: string
      pageTitle: string
      pageTitleDir: string
      pageIcon: string
      blockId: string
      ordinal: number
      text: string
      dir: string
      checked: boolean
      isInbox: boolean
      isList: boolean
      modified: number
    }[] = []
    for (const p of docs) {
      let rawList = false
      try {
        rawList = JSON.parse((await tx.getField(rt.ws, 'list:' + p.id))?.val ?? 'false') === true
      } catch {}
      const recent = JSON.parse((await tx.getMeta('recent:' + p.id)) || '{}') as { modified?: number }
      const doc = await loadDoc(tx, p.id)
      try {
        const found = collectDocTasks(project(doc))
        found.forEach((task, ordinal) => {
          items.push({
            id: p.id + ':' + (task.blockId || ordinal),
            pageId: p.id,
            pageTitle: p.title,
            pageTitleDir: p.titleDir || '',
            pageIcon: p.icon || '',
            blockId: task.blockId,
            ordinal,
            text: task.text,
            dir: task.dir || '',
            checked: task.checked,
            isInbox: p.id === inboxId,
            isList: rawList,
            modified: recent.modified ?? p.createdAt,
          })
        })
      } finally {
        doc.destroy()
      }
    }
    return { inboxId, items }
  })
}

export async function queryFlashcards(rt: SyncRuntime) {
  const built = buildTree(await readPages(rt.store))
  const st = await readStructured(rt.store)
  const tagName = new Map(st.tags.map(x => [x.id, x.name]))
  const names = (ids: readonly string[] | undefined): string[] => (ids ?? []).flatMap(id => tagName.get(id) ?? [])
  /** tags of the deck page and the pages above it */
  const deckTags = (pageId: string): string[] => {
    const out: string[] = []
    const seen = new Set<string>()
    for (let id = pageId; id && !seen.has(id); id = built.byId.get(id)?.page.parent ?? '') {
      seen.add(id)
      for (const n of names(st.pageTags.get(id))) if (!out.includes(n)) out.push(n)
    }
    return out
  }
  const docs = Array.from(built.byId.values(), n => n.page).filter(p => p.type === 'page' && p.kind === 'doc')
  const now = Date.now()
  return rt.store.run(async tx => {
    const events = await tx.allEvents()
    const recs = foldSchedules(events)
    const times = reviewTimes(events)
    const cards: {
      id: string
      pageId: string
      pageTitle: string
      pageTitleDir: string
      pageIcon: string
      question: string
      questionDir: string
      answer: string
      answerDir: string
      answerDirs: (string | null)[]
      due: boolean
      dueAt: number
      learned: boolean
      intervals: string[]
      tags: string[]
      deckTags: string[]
    }[] = []
    const raw: RawCard[] = []
    for (const p of docs) {
      const doc = await loadDoc(tx, p.id)
      try {
        for (const c of extractCards(p.id, project(doc))) {
          const rec = recs.get(c.id)
          raw.push(c)
          cards.push({
            id: c.id,
            pageId: p.id,
            pageTitle: p.title,
            pageTitleDir: p.titleDir || '',
            pageIcon: p.icon || '',
            question: c.question,
            questionDir: c.questionDir || '',
            answer: c.answer,
            answerDir: c.answerDir || '',
            answerDirs: c.answerDirs ?? [],
            due: isDue(rec, now),
            dueAt: rec?.due ?? 0,
            learned: Boolean(rec && !isDue(rec, now)),
            intervals: ([0, 1, 2, 3] as const satisfies readonly Grade[]).map(g => intervalLabel(rec, g, now)),
            tags: names(st.cardTags.get(c.id)),
            deckTags: deckTags(p.id),
          })
        }
      } finally {
        doc.destroy()
      }
    }
    setCardCache({ cards: raw, recs })
    return { cards, times }
  })
}

export async function queryGraph(rt: SyncRuntime, currentPage: OpenPageState | null) {
  const built = buildTree(await readPages(rt.store))
  const inbox = await rt.store.run(tx => readInboxId(tx, rt.ws))
  const docs = Array.from(built.byId.values(), n => n.page).filter(p => p.type === 'page' && p.kind === 'doc' && p.id !== inbox)
  const idSet = new Set(docs.map(d => d.id))
  const nodes: { id: string; title: string; titleDir: string; icon: string; isFolder: boolean }[] = []
  const edges: [string, string][] = []
  const edgeKeys = new Set<string>()
  await rt.store.run(async tx => {
    for (const p of docs) {
      const isFolder = await readFolderFlag(tx, rt.ws, p.id)
      nodes.push({ id: p.id, title: p.title, titleDir: p.titleDir || '', icon: p.icon || '', isFolder })
      const walk = (n: PMJson | null | undefined) => {
        if (!n) return
        if (n.type === 'pageLink' && typeof n.attrs?.dstId === 'string') {
          const dst = n.attrs.dstId
          if (idSet.has(dst) && dst !== p.id) {
            const key = p.id + '>' + dst
            if (!edgeKeys.has(key)) {
              edgeKeys.add(key)
              edges.push([p.id, dst])
            }
          }
        }
        for (const c of n.content ?? []) walk(c)
      }
      if (p.id === currentPage?.id && currentPage.editor) {
        walk(currentPage.editor.getJSON() as PMJson)
      } else {
        const doc = await loadDoc(tx, p.id)
        try {
          walk(project(doc))
        } finally {
          doc.destroy()
        }
      }
    }
  })
  return { nodes, edges }
}

export async function queryTrashed(rt: SyncRuntime) {
  const all = await readPages(rt.store)
  const inbox = await rt.store.run(tx => readInboxId(tx, rt.ws))
  return all
    .filter(p => p.trashed && p.type === 'page' && p.kind === 'doc' && p.id !== inbox)
    .sort((a, b) => (b.trashedAt || 0) - (a.trashedAt || 0))
    .map(p => ({ id: p.id, title: p.title, titleDir: p.titleDir || '', icon: p.icon || '', trashedAt: p.trashedAt || 0 }))
}
