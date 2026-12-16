import { buildTree, Client, createPage, createTag, DocHandle, isInside, loadDoc, readPages, readStructured, reviewCard, setPageMeta, setSetting, tagCard, type Grade } from '@nevis/core'
import { SV } from '@nevis/protocol'
import { project, writeBody, type PMJson } from '@nevis/schema'
import {
  appendDocTask,
  DAILY_NOTE_ICON,
  dailyNoteTemplate,
  extractDocPreviewInfo,
  insertBlock,
  removeDocTask,
  setDocTaskChecked,
  taskListTemplate,
} from '@nevis/editor'
import * as Y from 'yjs'
import { t } from '../../web/src/i18n'
import type { SyncRuntime } from '../../web/src/runtime'
import { readFolderFlag, readInboxId } from './queries'
import type { LegacyDraft, WorkspaceEditor } from './types'

export async function writeDocWithPreview(rt: SyncRuntime, id: string, docJson: PMJson): Promise<void> {
  const ydoc = new Y.Doc()
  try {
    if (docJson?.content?.length) writeBody(ydoc, docJson)
    await rt.client.writeYUpdate(id, Y.encodeStateAsUpdate(ydoc))
    const info = extractDocPreviewInfo(docJson)
    await rt.store.run(tx => tx.setMeta('recent:' + id, JSON.stringify({ modified: Date.now(), preview: info.text, ...(info.dir ? { previewDir: info.dir } : {}) })))
  } finally {
    ydoc.destroy()
  }
}

export async function hydrateDailyNoteDoc(
  rt: SyncRuntime,
  id: string,
  titleText: string,
  refreshList: () => Promise<unknown>,
): Promise<void> {
  await setPageMeta(rt.client, id, { icon: DAILY_NOTE_ICON })
  const docJson = dailyNoteTemplate(titleText, {
    focus: t("Today's focus"),
    plan: t("Today's plan"),
    notes: t('Notes'),
    review: t('End-of-day review'),
  }) as PMJson
  await writeDocWithPreview(rt, id, docJson)
  rt.written({ ents: [id], docs: [id] })
  await refreshList()
}

export async function hydrateTodoListDoc(
  rt: SyncRuntime,
  id: string,
  refreshList: () => Promise<unknown>,
): Promise<void> {
  await setPageMeta(rt.client, id, { icon: 'i:list' })
  await setSetting(rt.client, 'list:' + id, true)
  const docJson = taskListTemplate({
    today: t('Today'),
    week: t('This week'),
    later: t('Later'),
  }) as PMJson
  await writeDocWithPreview(rt, id, docJson)
  rt.written({ ents: [rt.ws, id], docs: [id] })
  await refreshList()
}

export async function mutateTaskToggle(
  rt: SyncRuntime,
  { pageId, blockId, checked, ordinal }: { pageId: string; blockId: string; checked: boolean; ordinal: number },
): Promise<boolean> {
  const h = await DocHandle.open({ client: rt.client, doc: pageId })
  try {
    setDocTaskChecked(h.ydoc, { blockId, ordinal }, checked)
    await h.flush()
    rt.written({ docs: [pageId] })
    return true
  } finally {
    await h.close()
  }
}

export async function mutateTaskAdd(rt: SyncRuntime, { text, pageId }: { text: string; pageId?: string }): Promise<boolean> {
  const label = String(text ?? '').trim()
  if (!label) return false
  let targetId = pageId ? String(pageId) : await rt.store.run(tx => readInboxId(tx, rt.ws))
  let createdInbox = false
  if (!targetId) {
    targetId = await createPage(rt.client, { parent: '', title: t('Inbox') })
    await setSetting(rt.client, 'inbox', targetId)
    createdInbox = true
  }
  const h = await DocHandle.open({ client: rt.client, doc: targetId })
  try {
    appendDocTask(h.ydoc, label)
    await h.flush()
    rt.written(createdInbox ? { docs: [targetId], ents: [rt.ws, targetId] } : { docs: [targetId] })
    return true
  } finally {
    await h.close()
  }
}

export async function mutateTaskDelete(
  rt: SyncRuntime,
  { pageId, blockId, ordinal }: { pageId: string; blockId: string; ordinal: number },
): Promise<boolean> {
  const h = await DocHandle.open({ client: rt.client, doc: pageId })
  try {
    removeDocTask(h.ydoc, { blockId, ordinal })
    await h.flush()
    rt.written({ docs: [pageId] })
    return true
  } finally {
    await h.close()
  }
}

export async function mutateCardRate(
  rt: SyncRuntime,
  { cardId, grade, durationMs }: { cardId: string; grade: number; durationMs?: number },
): Promise<void> {
  const validGrade = (Math.max(0, Math.min(3, Math.round(Number(grade)))) as Grade)
  await reviewCard(rt.client, String(cardId), validGrade, Date.now(), Number(durationMs || 0))
  rt.written({ ents: [String(cardId)] })
}

/** Adds a tag to one card by name (a new name creates the tag) or removes it. */
export async function mutateCardTag(
  rt: SyncRuntime,
  { cardId, name, on = true }: { cardId: string; name: string; on?: boolean },
): Promise<void> {
  const clean = String(name ?? '').trim().replace(/^#/, '')
  if (!clean) return
  const st = await readStructured(rt.store)
  let tagId = st.tags.find(x => x.name.trim().toLocaleLowerCase() === clean.toLocaleLowerCase())?.id
  if (!tagId && on) tagId = await createTag(rt.client, { name: clean })
  if (!tagId) return
  await tagCard(rt.client, String(cardId), tagId, Boolean(on))
  rt.written({ ents: [String(cardId), tagId] })
}

// Only the one-time local prototype import may synthesize a complete body, and only for a new ID.
export async function importLegacyDraft(rt: SyncRuntime, draft: LegacyDraft): Promise<void> {
  await rt.store.run(async tx => {
    if (await tx.getField(draft.id, 'title')) return
    const client = new Client({ store: { run: fn => fn(tx) }, ws: rt.ws, device: rt.device, sv: SV })
    await createPage(client, { title: draft.title }, draft.id)
    const doc = new Y.Doc()
    try {
      const content = draft.blocks.map(b => ({
        type: 'paragraph',
        attrs: { blockId: b.id },
        content: (b.runs || [{ text: b.text }])
          .filter(r => r.text)
          .map(r => ({ type: 'text', text: r.text, marks: r.bold ? [{ type: 'bold' }] : [] })),
      }))
      writeBody(doc, { type: 'doc', content } as PMJson)
      await client.writeYUpdate(draft.id, Y.encodeStateAsUpdate(doc))
      await tx.setMeta('recent:' + draft.id, JSON.stringify({ modified: draft.modified, preview: draft.blocks[0]?.text.slice(0, 180) || '' }))
    } finally {
      doc.destroy()
    }
  })
}

export async function cloneTreeSubtree(
  rt: SyncRuntime,
  id: string,
  parent: string,
  refreshList: () => Promise<unknown>,
): Promise<string> {
  const built = buildTree(await readPages(rt.store))
  const rootNode = built.byId.get(id)
  if (!rootNode) return ''
  if (parent === id || (parent && isInside(built, id, parent))) return ''
  const lang = document.documentElement.lang
  const suffix = lang === 'fa' ? ' (کپی)' : ' (Copy)'
  const touchedEnts = [rt.ws]
  const touchedDocs: string[] = []
  type TreeNode = NonNullable<typeof rootNode>
  const cloneNode = async (node: TreeNode, dstParent: string, renameSelf: boolean): Promise<string> => {
    const src = node.page
    const baseTitle = src.title || (lang === 'fa' ? 'بدون عنوان' : 'Untitled')
    const nextTitle = renameSelf ? baseTitle + suffix : src.title
    const newId = await createPage(rt.client, { parent: dstParent, title: nextTitle })
    touchedEnts.push(newId)
    const meta: { icon?: string; cover?: string } = {}
    if (src.icon) meta.icon = src.icon
    if (src.cover) meta.cover = typeof src.cover === 'string' ? src.cover : JSON.stringify(src.cover)
    if (Object.keys(meta).length) await setPageMeta(rt.client, newId, meta)
    const isFolder = await rt.store.run(tx => readFolderFlag(tx, rt.ws, src.id))
    if (isFolder) {
      await setSetting(rt.client, 'folder:' + newId, true)
    } else {
      const projected = await rt.store.run(async tx => {
        const srcDoc = await loadDoc(tx, src.id)
        try {
          return project(srcDoc)
        } finally {
          srcDoc.destroy()
        }
      })
      await writeDocWithPreview(rt, newId, projected)
      touchedDocs.push(newId)
    }
    for (const child of node.children) await cloneNode(child, newId, false)
    return newId
  }
  const createdId = await cloneNode(rootNode, parent, (built.parentOf.get(id) ?? '') === parent)
  rt.written({ ents: touchedEnts, docs: touchedDocs })
  await refreshList()
  return createdId
}

export async function insertDataUrlMedia(
  rt: SyncRuntime,
  editor: WorkspaceEditor,
  kind: 'image' | 'audio',
  dataUrl: string,
  name?: string,
): Promise<boolean> {
  const src = String(dataUrl ?? '').trim()
  const comma = src.indexOf(',')
  if (!src.startsWith('data:') || comma < 0) return false
  const mime = src.slice(5, comma).split(';')[0] || (kind === 'image' ? 'image/jpeg' : 'audio/mp4')
  const raw = atob(src.slice(comma + 1))
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  const fname = kind === 'image' ? 'image.jpg' : String(name || `voice-note-${Date.now()}.m4a`)
  const ref = await rt.attachments.add(new Blob([bytes], { type: mime }), fname, mime)
  if (kind === 'image') {
    insertBlock(editor, { type: 'image', attrs: { blob: ref.blob, mime: ref.mime, size: ref.size } })
  } else {
    insertBlock(editor, { type: 'file', attrs: { blob: ref.blob, mime: ref.mime, size: ref.size, name: fname } })
  }
  return true
}
