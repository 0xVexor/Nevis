import './editor.css'
import { buildTree, Client, createPage, DocHandle, extractCards, foldSchedules, intervalLabel, isDue, isInside, loadDoc, movePage, readPages, renamePage, restorePage, reviewCard, reviewTimes, setPageMeta, setSetting, trashPage } from '@nevis/core'
import { SV, uuidv7 } from '@nevis/protocol'
import { project, writeBody } from '@nevis/schema'
import { IdbBlobStore, IdbStore } from '@nevis/store-idb'
import { SyncRuntime } from '../../web/src/runtime'
import { createWorkspaceEditor } from '../../web/src/editor/createWorkspaceEditor'
import { installTranslator, t } from '../../web/src/i18n'
import { apply as applyDeviceSettings, getSettings, updateSettings } from '../../web/src/deviceSettings'
import {
  appendDocTask,
  collectDocTasks,
  DAILY_NOTE_ICON,
  dailyNoteTemplate,
  extractDocPreview,
  insertBlock,
  isEmptyDocJson,
  removeDocTask,
  setDocTaskChecked,
} from '@nevis/editor'
import { closeMetaSheet, createMetaSheetController } from './metaSheet'
import { nativeFetch } from './transport'
import { toolbar } from './toolbar'
import * as Y from 'yjs'

let rt, remote, page, pages = [], allPages = [], refresh = Promise.resolve()
const byId = id => allPages.find(p => p.id === id)
const status = message => { document.getElementById('status').textContent = message }
const title = () => document.getElementById('title')
const writable = () => !remote || remote.writable
function publishAccess() {
  const access = { editable: !locked(), editing: !!page?.editing }
  window.webkit?.messageHandlers?.editorAccess?.postMessage(access)
  return access
}
const locked = () => !writable() || rt.upgradeRequired || page?.handle.needsUpdate || page?.handle.diverged || !byId(page?.id)
const { renderPageMeta, openMetaSheet } = createMetaSheetController({
  getPage: () => page,
  getById: byId,
  getPages: () => pages,
  isLocked: locked,
  getRuntime: () => rt,
  refreshList: list,
})

async function readInboxId(tx) {
  try { return JSON.parse((await tx.getField(rt.ws, 'inbox'))?.val ?? '""') || '' } catch { return '' }
}

async function readFolderFlag(tx, id) {
  try { return JSON.parse((await tx.getField(rt.ws, 'folder:' + id))?.val ?? 'false') === true } catch { return false }
}

async function list() {
  const nodes = buildTree(await readPages(rt.store)).byId
  const inbox = await rt.store.run(readInboxId)
  allPages = Array.from(nodes.values(), n => n.page).filter(p => p.type === 'page')
  const nonFolders = await rt.store.run(async tx => {
    const out = []
    for (const p of allPages) {
      if (p.id === inbox) continue
      if (await readFolderFlag(tx, p.id)) continue
      out.push(p)
    }
    return out
  })
  pages = nonFolders
  return rt.store.run(tx => Promise.all(pages.map(async p => {
    const recent = JSON.parse(await tx.getMeta('recent:' + p.id) || '{}')
    return { id: p.id, title: p.title, icon: p.icon || '', modified: recent.modified ?? p.createdAt, preview: recent.preview ?? '' }
  })))
}

async function tree() {
  const built = buildTree(await readPages(rt.store))
  const inbox = await rt.store.run(readInboxId)
  const all = Array.from(built.byId.values(), n => ({ page: n.page, children: n.children.length }))
    .filter(({ page: p }) => p.id !== inbox)
  return rt.store.run(tx => Promise.all(all.map(async ({ page: p, children }) => {
    const recent = JSON.parse(await tx.getMeta('recent:' + p.id) || '{}')
    const isFolder = await readFolderFlag(tx, p.id)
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
    }
  })))
}

async function tasks() {
  const built = buildTree(await readPages(rt.store))
  const docs = Array.from(built.byId.values(), n => n.page).filter(p => p.type === 'page' && p.kind === 'doc')
  return rt.store.run(async tx => {
    const inboxId = await readInboxId(tx)
    const items = []
    for (const p of docs) {
      let rawList = false
      try { rawList = JSON.parse((await tx.getField(rt.ws, 'list:' + p.id))?.val ?? 'false') === true } catch {}
      const recent = JSON.parse((await tx.getMeta('recent:' + p.id)) || '{}')
      const doc = await loadDoc(tx, p.id)
      try {
        const found = collectDocTasks(project(doc))
        found.forEach((task, ordinal) => {
          items.push({
            id: p.id + ':' + (task.blockId || ordinal),
            pageId: p.id,
            pageTitle: p.title,
            pageIcon: p.icon || '',
            blockId: task.blockId,
            ordinal,
            text: task.text,
            checked: task.checked,
            isInbox: p.id === inboxId,
            isList: rawList,
            modified: recent.modified ?? p.createdAt,
          })
        })
      } finally { doc.destroy() }
    }
    return { inboxId, items }
  })
}

async function toggleTask({ pageId, blockId, checked, ordinal }) {
  if (!writable() || rt.upgradeRequired) throw Error(t('Read-only page'))
  const h = await DocHandle.open({ client: rt.client, doc: pageId })
  try {
    setDocTaskChecked(h.ydoc, { blockId, ordinal }, checked)
    await h.flush()
    rt.written({ docs: [pageId] })
    return true
  } finally { await h.close() }
}

async function addTask({ text, pageId }) {
  if (!writable() || rt.upgradeRequired) throw Error(t('Read-only page'))
  const label = String(text ?? '').trim()
  if (!label) return false
  let targetId = pageId ? String(pageId) : await rt.store.run(readInboxId)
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
  } finally { await h.close() }
}

async function deleteTask({ pageId, blockId, ordinal }) {
  if (!writable() || rt.upgradeRequired) throw Error(t('Read-only page'))
  const h = await DocHandle.open({ client: rt.client, doc: pageId })
  try {
    removeDocTask(h.ydoc, { blockId, ordinal })
    await h.flush()
    rt.written({ docs: [pageId] })
    return true
  } finally { await h.close() }
}

async function flashcards() {
  const built = buildTree(await readPages(rt.store))
  const docs = Array.from(built.byId.values(), n => n.page).filter(p => p.type === 'page' && p.kind === 'doc')
  const now = Date.now()
  return rt.store.run(async tx => {
    const events = await tx.allEvents()
    const recs = foldSchedules(events)
    const times = reviewTimes(events)
    const cards = []
    for (const p of docs) {
      const doc = await loadDoc(tx, p.id)
      try {
        for (const c of extractCards(p.id, project(doc))) {
          const rec = recs.get(c.id)
          cards.push({
            id: c.id,
            pageId: p.id,
            pageTitle: p.title,
            pageIcon: p.icon || '',
            question: c.question,
            answer: c.answer,
            due: isDue(rec, now),
            dueAt: rec?.due ?? 0,
            learned: Boolean(rec && !isDue(rec, now)),
            intervals: [0, 1, 2, 3].map(g => intervalLabel(rec, g, now)),
          })
        }
      } finally { doc.destroy() }
    }
    return { cards, times }
  })
}

async function rateCard({ cardId, grade, durationMs }) {
  if (!writable() || rt.upgradeRequired) throw Error(t('Read-only page'))
  await reviewCard(rt.client, String(cardId), Number(grade), Date.now(), Number(durationMs || 0))
  rt.written({ ents: [String(cardId)] })
  return flashcards()
}

async function start(scope) {
  const name = scope ? 'nevis-native-' + scope.account + '-' + scope.ws : 'nevis-native-local-v1'
  const store = new IdbStore({ name })
  const ws = scope?.ws ?? await store.run(async tx => {
    const existing = await tx.getMeta('workspace')
    if (existing) return existing
    const id = uuidv7()
    await tx.setMeta('workspace', id)
    return id
  })
  remote = scope
  rt = new SyncRuntime({ ws, token: null, platform: { store, blobs: new IdbBlobStore({ name: name + '-blobs' }),
    localOnly: !scope, readOnly: !writable(), device: scope?.device, fetch: nativeFetch },
    onApplied: stats => {
      refresh = refresh.then(async () => {
        await list()
        for (const id of (stats.docs ?? []).slice(0, 12)) {
          const row = byId(id)
          if (!row) continue
          await store.run(async tx => {
            const doc = await loadDoc(tx, id)
            try {
              const old = JSON.parse(await tx.getMeta('recent:' + id) || '{}')
              const preview = extractDocPreview(project(doc))
              await tx.setMeta('recent:' + id, JSON.stringify({ modified: old.modified ?? row.createdAt, preview }))
            } finally { doc.destroy() }
          })
        }
        const current = page
        if (current) {
          await current.handle.refresh()
          if (page === current) {
            if (locked()) { current.editor?.setEditable(false); title().contentEditable = 'false'; toolbar.hide(); current.editing = false; publishAccess() }
            if (!current.titleDirty && document.activeElement !== title() && byId(current.id)) title().textContent = byId(current.id).title
            renderPageMeta()
          }
        }
        window.webkit?.messageHandlers?.syncApplied?.postMessage(true)
      }).catch(() => status(t('Could not refresh page')))
    },
    onChange: () => { if (page && rt.lastError) status(rt.lastError) },
  })
  await rt.start()
  installTranslator()
  applyDeviceSettings()
}

async function cachePreview(current) {
  const preview = current.editor?.getText({ blockSeparator: ' ' }).trim().slice(0, 180) ?? ''
  await rt.store.run(tx => tx.setMeta('recent:' + current.id, JSON.stringify({ modified: Date.now(), preview })))
}

async function flushTitle(current) {
  // A body edit never submits a cached title. Serial writes keep later keystrokes newer.
  clearTimeout(current.timer)
  current.timer = null
  current.writes = current.writes.catch(() => {}).then(async () => {
    while (current.titleDirty) {
      if (locked()) throw Error(t('Read-only page'))
      const value = current.pendingTitle
      await renamePage(rt.client, current.id, value)
      current.titleDirty = value !== current.pendingTitle
      rt.written({ ents: [current.id] })
    }
  })
  await current.writes
}

async function flush() {
  const current = page
  if (!current) return
  await flushTitle(current)
  await current.handle.flush()
  if (current.handle.diverged || current.handle.unsaved) throw Error(t('Could not save your changes'))
  if (current.changed) { await cachePreview(current); current.changed = false }
}

window.addEventListener('pick-page-link', e => {
  if (e.detail && typeof e.detail.from === 'number') openMetaSheet('link', e.detail)
})

window.addEventListener('nevis:done-editing', () => {
  if (!page?.editing) return
  void call('done')
})

function mount(editing) {
  const current = page
  current.editor?.destroy()
  const host = document.getElementById('body')
  host.replaceChildren()
  if (!host.dataset.linkBound) {
    host.dataset.linkBound = '1'
    const externalHref = target => {
      const a = target instanceof Element ? target.closest('a[href]') : null
      const href = a?.getAttribute('href')?.trim() ?? ''
      return /^(https?:|mailto:|tel:)/i.test(href) ? href : ''
    }
    const isInteractiveControl = target =>
      target instanceof Element &&
      target.closest('a[href], .toggle-btn, ul[data-type="taskList"] label, ul[data-type="taskList"] input[type="checkbox"], .file-audio-card, .file-card, .file-remove, button') !== null

    host.addEventListener('mousedown', e => {
      if (isInteractiveControl(e.target)) e.preventDefault()
    }, true)

    host.addEventListener('click', e => {
      const href = externalHref(e.target)
      if (href) {
        e.preventDefault()
        e.stopPropagation()
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        window.webkit?.messageHandlers?.openUrl?.postMessage(href)
        return
      }
      if (!page?.editing && e.target instanceof Element) {
        const label = e.target.closest('ul[data-type="taskList"] li > label')
        const li = label?.closest('li')
        if (label && li && page.editor) {
          e.preventDefault()
          e.stopPropagation()
          if (writable() && !locked()) {
            try {
              const view = page.editor.view
              const contentEl = li.querySelector(':scope > div') ?? li
              const pos = view.posAtDOM(contentEl, 0)
              const resolved = view.state.doc.resolve(pos)
              let nodePos = -1
              let targetNode = null
              if (resolved.nodeAfter?.type.name === 'taskItem') {
                nodePos = pos
                targetNode = resolved.nodeAfter
              } else {
                for (let d = resolved.depth; d >= 0; d--) {
                  const n = resolved.node(d)
                  if (n.type.name === 'taskItem') {
                    nodePos = resolved.before(d)
                    targetNode = n
                    break
                  }
                }
              }
              if (nodePos >= 0 && targetNode) {
                const nextChecked = !targetNode.attrs.checked
                view.dispatch(view.state.tr.setNodeMarkup(nodePos, undefined, { ...targetNode.attrs, checked: nextChecked }))
                const syncBox = () => {
                  const box = li.querySelector('input[type="checkbox"]')
                  if (box) box.checked = nextChecked
                }
                syncBox()
                queueMicrotask(syncBox)
                requestAnimationFrame(syncBox)
              }
            } catch { /* ignore */ }
          }
          return
        }
        const toggle = e.target.closest('.toggle')
        if (toggle && (e.target.closest('.toggle-btn') || e.target.closest('.toggle-body > :first-child'))) {
          e.preventDefault()
          e.stopPropagation()
          toggle.classList.toggle('open')
          return
        }
      }
    }, true)

    host.addEventListener('dblclick', e => {
      if (page?.editing || !writable() || locked() || isInteractiveControl(e.target)) return
      page.editing = true
      page.editor.setEditable(true)
      title().contentEditable = 'plaintext-only'
      toolbar.attach(page.editor, true)
      renderPageMeta()
      page.editor.commands.focus()
      publishAccess()
    })
  }
  current.editor = createWorkspaceEditor({
    rt, pageList: () => pages, notify: status,
    newPage: async (parent, name) => { if (locked()) throw Error(t('Read-only page')); const id = await createPage(rt.client, { parent, title: name }); rt.written({ ents: [id] }); await list(); return id },
    onOpenPage: id => {
      if (byId(id)) void open({ id, editing: writable() && !rt.upgradeRequired, lang: document.documentElement.lang }).catch(() => status(t('Page unavailable')))
    },
  }, current.handle.ydoc, host)
  current.editor.setEditable(editing)
  current.editor.view.dom.setAttribute('aria-label', t('Page content'))
  title().contentEditable = editing ? 'plaintext-only' : 'false'
  toolbar.attach(current.editor, editing)
  current.editing = editing
  renderPageMeta()
}

async function open({ id, editing, lang }) {
  if (page) await close()
  document.documentElement.lang = lang
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr'
  if (getSettings().lang !== lang) updateSettings({ lang })
  await list()
  if (!byId(id)) throw Error(t('Page unavailable'))
  const handle = await DocHandle.open({ client: rt.client, doc: id, onLocalWrite: () => { if (page?.id === id) page.changed = true; rt.written({ docs: [id] }) }, onError: () => status(t('Could not save your changes')) })
  page = { id, handle, changed: false, writes: Promise.resolve() }
  title().textContent = byId(id).title
  title().dataset.placeholder = t('Untitled')
  title().setAttribute('aria-label', t('Page title'))
  title().oninput = () => {
    if (!page?.editing || locked()) return
    const raw = (title().textContent ?? '').replace(/\r?\n/g, ' ')
    if (!raw && title().innerHTML) title().innerHTML = ''
    page.pendingTitle = raw
    page.titleDirty = page.changed = true
    if (!page.timer) page.timer = setTimeout(() => { page.timer = null; void flushTitle(page).catch(() => status(t('Could not save your changes'))) }, 250)
  }
  title().onkeydown = event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); page.editor.commands.focus('start') } }
  status(handle.needsUpdate || rt.upgradeRequired ? t('This page was made with a newer version of the app; an update is needed.') :
    !writable() ? (lang === 'fa' ? 'دسترسی شما به این فضای کاری فقط برای خواندن است.' : 'You have viewer access to this workspace.') : '')
  mount(editing && !locked())
  const main = document.querySelector('main')
  if (main) main.scrollTop = 0
  if (remote && page.editor.isEmpty) void rt.synchronize().catch(() => {})
  return publishAccess()
}

async function finishEditing() {
  if (!page) return
  const editing = page.editing
  document.activeElement?.blur()
  page.editor.setEditable(false)
  title().contentEditable = 'false'
  // Let WebKit deliver the final composition transaction before draining the DocHandle.
  await new Promise(resolve => setTimeout(resolve, 0))
  try { await flush() }
  catch (error) {
    if (editing && !locked()) { page.editor.setEditable(true); title().contentEditable = 'plaintext-only' }
    throw error
  }
}

async function close() {
  if (!page) return
  closeMetaSheet()
  await finishEditing()
  toolbar.hide()
  page.editor.destroy()
  await page.handle.close()
  page = null
  renderPageMeta()
  title().textContent = ''
  title().innerHTML = ''
  status('')
  document.getElementById('body').replaceChildren()
}

// Only the one-time local prototype import may synthesize a complete body, and only for a new ID.
async function importLegacy(draft) {
  if (remote) throw Error('Local import only')
  await rt.store.run(async tx => {
    if (await tx.getField(draft.id, 'title')) return
    const client = new Client({ store: { run: fn => fn(tx) }, ws: rt.ws, device: rt.device, sv: SV })
    await createPage(client, { title: draft.title }, draft.id)
    const doc = new Y.Doc()
    try {
      writeBody(doc, { type: 'doc', content: draft.blocks.map(b => ({ type: 'paragraph', attrs: { blockId: b.id },
        content: (b.runs || [{ text: b.text }]).filter(r => r.text).map(r => ({ type: 'text', text: r.text, marks: r.bold ? [{ type: 'bold' }] : [] })) })) })
      await client.writeYUpdate(draft.id, Y.encodeStateAsUpdate(doc))
      await tx.setMeta('recent:' + draft.id, JSON.stringify({ modified: draft.modified, preview: draft.blocks[0]?.text.slice(0, 180) || '' }))
    } finally { doc.destroy() }
  })
}

async function graph() {
  const built = buildTree(await readPages(rt.store))
  const inbox = await rt.store.run(readInboxId)
  const docs = Array.from(built.byId.values(), n => n.page).filter(p => p.type === 'page' && p.kind === 'doc' && p.id !== inbox)
  const idSet = new Set(docs.map(d => d.id))
  const nodes = []
  const edges = []
  const edgeKeys = new Set()
  await rt.store.run(async tx => {
    for (const p of docs) {
      const isFolder = await readFolderFlag(tx, p.id)
      nodes.push({ id: p.id, title: p.title, icon: p.icon || '', isFolder })
      const walk = n => {
        if (!n) return
        if (n.type === 'pageLink' && typeof n.attrs?.dstId === 'string') {
          const dst = n.attrs.dstId
          if (idSet.has(dst) && dst !== p.id) {
            const key = p.id + '>' + dst
            if (!edgeKeys.has(key)) { edgeKeys.add(key); edges.push([p.id, dst]) }
          }
        }
        for (const c of n.content ?? []) walk(c)
      }
      if (p.id === page?.id && page?.editor) {
        walk(page.editor.getJSON())
      } else {
        const doc = await loadDoc(tx, p.id)
        try { walk(project(doc)) } finally { doc.destroy() }
      }
    }
  })
  return { nodes, edges }
}

async function writeDocWithPreview(id, docJson) {
  const ydoc = new Y.Doc()
  try {
    if (docJson?.content?.length) writeBody(ydoc, docJson)
    await rt.client.writeYUpdate(id, Y.encodeStateAsUpdate(ydoc))
    const preview = extractDocPreview(docJson)
    await rt.store.run(tx => tx.setMeta('recent:' + id, JSON.stringify({ modified: Date.now(), preview })))
  } finally {
    ydoc.destroy()
  }
}

async function hydrateDailyNoteDoc(id, titleText) {
  await setPageMeta(rt.client, id, { icon: DAILY_NOTE_ICON })
  const docJson = dailyNoteTemplate(titleText, {
    focus: t("Today's focus"),
    plan: t("Today's plan"),
    notes: t('Notes'),
    review: t('End-of-day review'),
  })
  await writeDocWithPreview(id, docJson)
  rt.written({ ents: [id], docs: [id] })
  await list()
}

export async function execute(command, data) {
  if (!rt) await start(command === 'connect' ? data : null)
  switch (command) {
    case 'connect':
      if (remote?.ws !== data.ws || remote?.account !== data.account) throw Error('Workspace changed')
      return true
    case 'stop': await close(); rt.stop(); return true
    case 'sync': if (remote) { await rt.synchronize(); await refresh }; return true
    case 'import': for (const draft of data) await importLegacy(draft); return true
    case 'list': return list()
    case 'tree': return tree()
    case 'tasks': return tasks()
    case 'toggleTask': return toggleTask(data || {})
    case 'addTask': return addTask(data || {})
    case 'deleteTask': return deleteTask(data || {})
    case 'flashcards': return flashcards()
    case 'rateCard': return rateCard(data || {})
    case 'graph': return graph()
    case 'insertImage': {
      if (!page?.editing || locked()) throw Error(t('Read-only page'))
      const src = String(data?.dataUrl ?? '').trim()
      const comma = src.indexOf(',')
      if (!src.startsWith('data:') || comma < 0) return false
      const mime = src.slice(5, comma).split(';')[0] || 'image/jpeg'
      const raw = atob(src.slice(comma + 1))
      const bytes = new Uint8Array(raw.length)
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
      const ref = await rt.attachments.add(new Blob([bytes], { type: mime }), 'image.jpg', mime)
      insertBlock(page.editor, { type: 'image', attrs: { blob: ref.blob, mime: ref.mime, size: ref.size } })
      return true
    }
    case 'insertAudio': {
      if (!page?.editing || locked()) throw Error(t('Read-only page'))
      const src = String(data?.dataUrl ?? '').trim()
      const comma = src.indexOf(',')
      if (!src.startsWith('data:') || comma < 0) return false
      const mime = src.slice(5, comma).split(';')[0] || 'audio/mp4'
      const raw = atob(src.slice(comma + 1))
      const bytes = new Uint8Array(raw.length)
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
      const fname = String(data?.name || `voice-note-${Date.now()}.m4a`)
      const ref = await rt.attachments.add(new Blob([bytes], { type: mime }), fname, mime)
      insertBlock(page.editor, { type: 'file', attrs: { blob: ref.blob, mime: ref.mime, size: ref.size, name: fname } })
      return true
    }
    case 'settings': updateSettings(data || {}); applyDeviceSettings(); return true
    case 'create': {
      if (!writable() || rt.upgradeRequired) throw Error(t('Read-only page'))
      const parent = typeof data === 'object' && data?.parent ? String(data.parent) : ''
      const titleText = typeof data === 'object' && data?.title ? String(data.title) : ''
      const id = await createPage(rt.client, { parent, title: titleText })
      rt.written({ ents: [id] })
      await list()
      return id
    }
    case 'createDailyNote': {
      if (!writable() || rt.upgradeRequired) throw Error(t('Read-only page'))
      const parent = typeof data === 'object' && data?.parent ? String(data.parent) : ''
      const titleText = typeof data === 'object' && data?.title ? String(data.title) : ''
      const id = await createPage(rt.client, { parent, title: titleText })
      await hydrateDailyNoteDoc(id, titleText)
      return id
    }
    case 'ensureDailyTemplate': {
      if (!writable() || rt.upgradeRequired) return false
      const id = String(data?.id ?? '')
      const titleText = String(data?.title ?? '')
      if (!id) return false
      const projected = await rt.store.run(async tx => {
        const d = await loadDoc(tx, id)
        try { return project(d) } finally { d.destroy() }
      })
      if (!isEmptyDocJson(projected)) return false
      await hydrateDailyNoteDoc(id, titleText)
      return true
    }
    case 'createFolder': {
      if (!writable() || rt.upgradeRequired) throw Error(t('Read-only page'))
      const parent = typeof data === 'object' && data?.parent ? String(data.parent) : ''
      const titleText = typeof data === 'object' && data?.title ? String(data.title) : ''
      const id = await createPage(rt.client, { parent, title: titleText })
      await setSetting(rt.client, 'folder:' + id, true)
      rt.written({ ents: [rt.ws, id] })
      await list()
      return id
    }
    case 'rename': {
      if (!writable() || rt.upgradeRequired) throw Error(t('Read-only page'))
      const id = String(data?.id ?? '')
      const titleText = String(data?.title ?? '')
      await renamePage(rt.client, id, titleText)
      rt.written({ ents: [id] })
      await list()
      return true
    }
    case 'move': {
      if (!writable() || rt.upgradeRequired) throw Error(t('Read-only page'))
      const id = String(data?.id ?? '')
      const parent = String(data?.parent ?? '')
      const built = buildTree(await readPages(rt.store))
      if (parent === id || (parent && isInside(built, id, parent))) return false
      const sibs = (parent ? built.byId.get(parent)?.children : built.roots) ?? []
      const filtered = sibs.filter(n => n.page.id !== id)
      const before = filtered.at(-1)?.page.sortKey ?? null
      await movePage(rt.client, id, parent, before, null)
      rt.written({ ents: [id] })
      await list()
      return true
    }
    case 'trash': {
      if (!writable() || rt.upgradeRequired) throw Error(t('Read-only page'))
      const id = String(data?.id ?? '')
      if (page?.id === id) await close()
      await trashPage(rt.client, id)
      rt.written({ ents: [id] })
      await list()
      return true
    }
    case 'trashed': {
      const all = await readPages(rt.store)
      const inbox = await rt.store.run(readInboxId)
      return all
        .filter(p => p.trashed && p.type === 'page' && p.kind === 'doc' && p.id !== inbox)
        .sort((a, b) => (b.trashedAt || 0) - (a.trashedAt || 0))
        .map(p => ({ id: p.id, title: p.title, icon: p.icon || '', trashedAt: p.trashedAt || 0 }))
    }
    case 'restore': {
      if (!writable() || rt.upgradeRequired) throw Error(t('Read-only page'))
      const id = String(data?.id ?? '')
      await restorePage(rt.client, id)
      rt.written({ ents: [id] })
      await list()
      return true
    }
    case 'purge': {
      if (!writable() || rt.upgradeRequired) throw Error(t('Read-only page'))
      const id = String(data?.id ?? '')
      if (page?.id === id) await close()
      await rt.client.purge(id)
      rt.written({ ents: [id] })
      await list()
      return true
    }
    case 'copy': {
      if (!writable() || rt.upgradeRequired) throw Error(t('Read-only page'))
      const id = String(data?.id ?? '')
      const parent = String(data?.parent ?? '')
      const built = buildTree(await readPages(rt.store))
      const rootNode = built.byId.get(id)
      if (!rootNode) return ''
      if (parent === id || (parent && isInside(built, id, parent))) return ''
      const lang = document.documentElement.lang
      const suffix = lang === 'fa' ? ' (کپی)' : ' (Copy)'
      const touchedEnts = [rt.ws]
      const touchedDocs = []
      const cloneNode = async (node, dstParent, renameSelf) => {
        const src = node.page
        const baseTitle = src.title || (lang === 'fa' ? 'بدون عنوان' : 'Untitled')
        const nextTitle = renameSelf ? baseTitle + suffix : src.title
        const newId = await createPage(rt.client, { parent: dstParent, title: nextTitle })
        touchedEnts.push(newId)
        const meta = {}
        if (src.icon) meta.icon = src.icon
        if (src.cover) meta.cover = typeof src.cover === 'string' ? src.cover : JSON.stringify(src.cover)
        if (Object.keys(meta).length) await setPageMeta(rt.client, newId, meta)
        const isFolder = await rt.store.run(tx => readFolderFlag(tx, src.id))
        if (isFolder) {
          await setSetting(rt.client, 'folder:' + newId, true)
        } else {
          const projected = await rt.store.run(async tx => {
            const srcDoc = await loadDoc(tx, src.id)
            try { return project(srcDoc) } finally { srcDoc.destroy() }
          })
          await writeDocWithPreview(newId, projected)
          touchedDocs.push(newId)
        }
        for (const child of node.children) await cloneNode(child, newId, false)
        return newId
      }
      const createdId = await cloneNode(rootNode, parent, (built.parentOf.get(id) ?? '') === parent)
      rt.written({ ents: touchedEnts, docs: touchedDocs })
      await list()
      return createdId
    }
    case 'open': return open(data)
    case 'edit':
      if (!page || locked()) throw Error(t('Read-only page'))
      page.editing = true
      page.editor.setEditable(true)
      title().contentEditable = 'plaintext-only'
      toolbar.attach(page.editor, true)
      renderPageMeta()
      page.editor.commands.focus('end')
      publishAccess()
      return true
    case 'done':
      closeMetaSheet()
      await finishEditing()
      page.editing = false
      page.editor.setEditable(false)
      title().contentEditable = 'false'
      toolbar.hide()
      renderPageMeta()
      document.activeElement?.blur()
      publishAccess()
      return true
    case 'flush': await flush(); return true
    case 'close': await close(); return true
    default: throw Error('Unknown workspace command')
  }
}
