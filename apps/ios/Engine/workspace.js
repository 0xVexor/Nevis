import './editor.css'
import { buildTree, Client, createPage, DocHandle, extractCards, foldSchedules, intervalLabel, isDue, isInside, loadDoc, movePage, readPages, renamePage, restorePage, reviewCard, reviewTimes, setPageMeta, setSetting, trashPage } from '@nevis/core'
import { SV, uuidv7 } from '@nevis/protocol'
import { project, schema, writeBody } from '@nevis/schema'
import { IdbBlobStore, IdbStore } from '@nevis/store-idb'
import { SyncRuntime } from '../../web/src/runtime'
import { createWorkspaceEditor } from '../../web/src/editor/createWorkspaceEditor'
import { installTranslator, t } from '../../web/src/i18n'
import { apply as applyDeviceSettings, getSettings, updateSettings } from '../../web/src/deviceSettings'
import { COVER_SCENES } from '../../web/src/ds/scenery'
import { DS_ICONS, ICON_GROUPS } from '../../web/src/ds/iconData'
import { GLYPHS, ICON_PREFIX, isGlyph, parseIcon } from '../../web/src/ds/iconSet'
import { dailyNoteTemplate, insertBlock, insertPageLink } from '@nevis/editor'
import { nativeFetch } from './transport'
import { toolbar } from './toolbar'
import * as Y from 'yjs'

const COVERS = [
  { id: 'ds-lilac', label: 'Lilac', css: 'linear-gradient(120deg, #e7d6f7, #bcd7f7 55%, #c8f0e4)' },
  { id: 'ds-periwinkle', label: 'Periwinkle', css: 'linear-gradient(120deg, #d9e6ff, #e4d9ff)' },
  { id: 'ds-mint', label: 'Mint', css: 'linear-gradient(120deg, #cdeee8, #dff3c9)' },
  { id: 'ds-peach', label: 'Peach', css: 'linear-gradient(120deg, #ffe3c7, #ffd3dc)' },
  { id: 'ds-rose', label: 'Rose', css: 'linear-gradient(120deg, #ffd9e2, #ffe9cf)' },
  { id: 'ds-sage', label: 'Sage', css: 'linear-gradient(120deg, #cfe3d4, #e6efd2)' },
  { id: 'ds-sand', label: 'Sand', css: 'linear-gradient(120deg, #f1e5e3, #e6edf2)' },
  { id: 'ds-slate', label: 'Slate', css: 'linear-gradient(120deg, #d9e4ea, #b9c7d6)' },
  { id: 'ds-dusk', label: 'Dusk', css: 'linear-gradient(120deg, #3b3f6e, #6d7fa8)' },
  { id: 'ds-ink', label: 'Ink', css: 'linear-gradient(120deg, #2a2d4a, #0d0e14)' },
  ...COVER_SCENES,
]
const ICON_COLORS = ['#6a5cff', '#3b82f6', '#06b6d4', '#10b981', '#84cc16', '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#64748b']
const ORDERED_ICON_GROUPS = [...ICON_GROUPS.filter(g => g.id === 'subjects'), ...ICON_GROUPS.filter(g => g.id !== 'subjects')]

const coverCss = raw => {
  if (!raw) return ''
  try {
    const c = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (c?.kind === 'gradient' || c?.kind === 'scene') return COVERS.find(x => x.id === c.id)?.css ?? ''
  } catch {}
  return ''
}

const renderIconMarkup = (icon, size = 24) => {
  if (!icon) return ''
  if (!isGlyph(icon)) return ''
  const { name, color } = parseIcon(icon)
  const g = DS_ICONS[name] ?? GLYPHS[name]
  if (!g) return ''
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color || 'currentColor'}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${g[1]}</svg>`
}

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

const pmTextOf = n => {
  if (!n) return ''
  if (n.type === 'text') return n.text ?? ''
  if (n.type === 'pageLink') return String(n.attrs?.label ?? '')
  if (n.type === 'mathInline') return String(n.attrs?.latex ?? '')
  return (n.content ?? []).map(pmTextOf).join('')
}

function collectTasks(docNode) {
  const out = []
  const walk = n => {
    if (!n) return
    if (n.type === 'taskItem') {
      const text = (n.content ?? []).filter(c => c.type === 'paragraph').map(pmTextOf).join(' ').trim()
      if (text) out.push({ blockId: typeof n.attrs?.blockId === 'string' ? n.attrs.blockId : '', text, checked: n.attrs?.checked === true })
      return
    }
    for (const c of n.content ?? []) walk(c)
  }
  walk(docNode)
  return out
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
        const found = collectTasks(project(doc))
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
    h.ydoc.transact(() => {
      let seen = 0
      const walk = n => {
        for (const c of n.toArray()) {
          if (!('nodeName' in c)) continue
          if (c.nodeName === 'taskItem') {
            const mine = blockId ? c.getAttribute('blockId') === blockId : seen === ordinal
            seen++
            if (mine) { c.setAttribute('checked', !!checked); return true }
          }
          if (walk(c)) return true
        }
        return false
      }
      walk(h.ydoc.getXmlFragment('body'))
    })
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
    h.ydoc.transact(() => {
      const frag = h.ydoc.getXmlFragment('body')
      const last = frag.length ? frag.get(frag.length - 1) : null
      const item = new Y.XmlElement('taskItem')
      item.setAttribute('checked', false)
      item.setAttribute('blockId', uuidv7())
      const para = new Y.XmlElement('paragraph')
      para.insert(0, [new Y.XmlText(label)])
      item.insert(0, [para])
      if (last && 'nodeName' in last && last.nodeName === 'taskList') last.insert(last.length, [item])
      else { const listNode = new Y.XmlElement('taskList'); listNode.insert(0, [item]); frag.insert(frag.length, [listNode]) }
    })
    await h.flush()
    rt.written(createdInbox ? { docs: [targetId], ents: [rt.ws, targetId] } : { docs: [targetId] })
    return true
  } finally { await h.close() }
}

async function deleteTask({ pageId, blockId, ordinal }) {
  if (!writable() || rt.upgradeRequired) throw Error(t('Read-only page'))
  const h = await DocHandle.open({ client: rt.client, doc: pageId })
  try {
    h.ydoc.transact(() => {
      let seen = 0
      const walk = n => {
        const kids = n.toArray()
        for (let i = 0; i < kids.length; i++) {
          const c = kids[i]
          if (!('nodeName' in c)) continue
          if (c.nodeName === 'taskItem') {
            const mine = blockId ? c.getAttribute('blockId') === blockId : seen === ordinal
            seen++
            if (mine) { n.delete(i, 1); return true }
          }
          if (walk(c)) return true
        }
        return false
      }
      walk(h.ydoc.getXmlFragment('body'))
    })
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
              const root = schema.nodeFromJSON(project(doc))
              const preview = root.textBetween(0, Math.min(220, root.content.size), ' ').slice(0, 180)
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

function closeMetaSheet() { document.getElementById('meta-sheet')?.remove() }

function renderPageMeta() {
  const row = page ? byId(page.id) : null
  const coverEl = document.getElementById('cover')
  const coverBtn = document.getElementById('cover-edit')
  const iconBtn = document.getElementById('page-icon')
  const actionsEl = document.getElementById('pg-actions')
  const addIconBtn = document.getElementById('add-icon')
  const addCoverBtn = document.getElementById('add-cover')
  if (!row) {
    coverEl.hidden = iconBtn.hidden = actionsEl.hidden = true
    return
  }
  const canEdit = !!page?.editing && !locked()
  const css = coverCss(row.cover)
  coverEl.hidden = !css
  coverEl.style.background = css || ''
  coverBtn.hidden = !canEdit || !css
  coverBtn.textContent = t('Change cover')
  coverBtn.onclick = () => openMetaSheet('cover')

  const svg = renderIconMarkup(row.icon, 24)
  iconBtn.hidden = !row.icon
  if (svg) iconBtn.innerHTML = svg
  else iconBtn.textContent = row.icon || ''
  iconBtn.onclick = () => { if (canEdit) openMetaSheet('icon') }

  addIconBtn.textContent = '+ ' + t('Add icon')
  addCoverBtn.textContent = '+ ' + t('Add cover')
  addIconBtn.hidden = !!row.icon
  addCoverBtn.hidden = !!css
  addIconBtn.onclick = () => openMetaSheet('icon')
  addCoverBtn.onclick = () => openMetaSheet('cover')
  actionsEl.hidden = !canEdit || (!!row.icon && !!css)
}

async function applyPageMeta(patch, close = true) {
  if (!page || locked()) return
  await setPageMeta(rt.client, page.id, patch)
  rt.written({ ents: [page.id] })
  await list()
  renderPageMeta()
  if (close) closeMetaSheet()
}

function openMetaSheet(kind, linkRange = null) {
  closeMetaSheet()
  if (!page?.editing || locked()) return
  document.activeElement?.blur()
  const sheet = document.createElement('section')
  sheet.id = 'meta-sheet'
  sheet.className = 'meta-sheet'
  const head = document.createElement('header')
  head.className = 'meta-sheet-head'
  const titleSpan = document.createElement('span')
  titleSpan.textContent = kind === 'icon' ? t('Add icon') : kind === 'link' ? t('Link to page') : t('Add cover')
  const btns = document.createElement('div')
  btns.style.display = 'flex'
  btns.style.gap = '6px'
  const row = byId(page.id)
  if ((kind === 'icon' && row?.icon) || (kind === 'cover' && coverCss(row?.cover))) {
    const rm = document.createElement('button')
    rm.type = 'button'
    rm.textContent = t('Remove')
    rm.onclick = () => void applyPageMeta(kind === 'icon' ? { icon: '' } : { cover: null })
    btns.append(rm)
  }
  const cl = document.createElement('button')
  cl.type = 'button'
  cl.textContent = t('Close')
  cl.onclick = closeMetaSheet
  btns.append(cl)
  head.append(titleSpan, btns)
  sheet.append(head)

  if (kind === 'icon') {
    const cur = row?.icon && isGlyph(row.icon) ? parseIcon(row.icon) : null
    const currentName = cur?.name
    const search = document.createElement('input')
    search.className = 'meta-search'
    search.dir = 'auto'
    search.placeholder = t('Search icons…')
    const scroll = document.createElement('div')
    scroll.className = 'meta-icon-scroll'

    const openColorVariantPopup = (iconName, svgBody) => {
      sheet.querySelector('.meta-color-pop')?.remove()
      const pop = document.createElement('div')
      pop.className = 'meta-color-pop'
      pop.setAttribute('role', 'dialog')
      const choices = [undefined, ...ICON_COLORS]
      for (const c of choices) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'meta-color-choice'
        btn.setAttribute('aria-label', c || t('Automatic'))
        btn.style.color = c || 'var(--ds-accent)'
        btn.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${svgBody}</svg>`
        btn.onclick = () => {
          void applyPageMeta({ icon: ICON_PREFIX + iconName + (c ? '@' + c : '') }, true)
        }
        pop.append(btn)
      }
      sheet.append(pop)
    }

    const paintGroups = () => {
      const q = search.value.trim().toLowerCase()
      scroll.replaceChildren()
      let count = 0
      for (const g of ORDERED_ICON_GROUPS) {
        const names = Object.keys(g.icons).filter(n => !q || n.includes(q) || g.icons[n][0].includes(q))
        if (!names.length) continue
        count += names.length
        const label = document.createElement('h4')
        label.className = 'meta-group-title'
        label.textContent = t(g.label)
        const grid = document.createElement('div')
        grid.className = 'meta-grid-icon'
        for (const n of names) {
          const b = document.createElement('button')
          b.type = 'button'
          b.className = 'meta-icon-btn'
          b.setAttribute('aria-label', n)
          b.setAttribute('aria-pressed', String(currentName === n))
          b.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${g.icons[n][1]}</svg>`
          b.onclick = () => openColorVariantPopup(n, g.icons[n][1])
          grid.append(b)
        }
        scroll.append(label, grid)
      }
      if (!count) {
        const empty = document.createElement('p')
        empty.style.color = 'var(--ds-text-2)'
        empty.style.fontSize = '13px'
        empty.textContent = t('No icon found')
        scroll.append(empty)
      }
    }
    search.oninput = paintGroups
    paintGroups()
    sheet.append(search, scroll)
  } else if (kind === 'link') {
    const scroll = document.createElement('div')
    scroll.className = 'meta-icon-scroll'
    const others = pages.filter(p => p.id !== page.id)
    if (!others.length) {
      const empty = document.createElement('p')
      empty.style.cssText = 'color:var(--ds-text-2);font-size:13px;margin:8px 4px'
      empty.textContent = document.documentElement.lang === 'fa' ? 'صفحه دیگری برای پیوند وجود ندارد.' : 'No other pages to link.'
      scroll.append(empty)
    } else {
      for (const p of others) {
        const rowBtn = document.createElement('button')
        rowBtn.type = 'button'
        rowBtn.className = 'command-row'
        rowBtn.textContent = p.title || t('Untitled')
        rowBtn.onclick = () => {
          if (linkRange && page?.editor) {
            const chain = page.editor.chain().focus()
            if (linkRange.to > linkRange.from) chain.deleteRange(linkRange)
            else chain.setTextSelection(linkRange.from)
            chain.run()
            insertPageLink(page.editor, p.id, p.title || t('Untitled'))
          }
          closeMetaSheet()
        }
        scroll.append(rowBtn)
      }
    }
    sheet.append(scroll)
  } else {
    const grid = document.createElement('div')
    grid.className = 'meta-grid-cover'
    for (const c of COVERS) {
      const b = document.createElement('button')
      b.type = 'button'
      b.style.background = c.css
      b.textContent = t(c.label)
      b.onclick = () => void applyPageMeta({ cover: JSON.stringify({ kind: 'gradient', id: c.id }) })
      grid.append(b)
    }
    sheet.append(grid)
  }
  document.body.append(sheet)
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
      await setPageMeta(rt.client, id, { icon: 'i:calendar' })
      const docJson = dailyNoteTemplate(titleText, {
        focus: t("Today's focus"),
        plan: t("Today's plan"),
        notes: t('Notes'),
        review: t('End-of-day review'),
      })
      const dailyDoc = new Y.Doc()
      try {
        writeBody(dailyDoc, docJson)
        await rt.client.writeYUpdate(id, Y.encodeStateAsUpdate(dailyDoc))
        const rootPm = schema.nodeFromJSON(docJson)
        const preview = rootPm.textBetween(0, Math.min(220, rootPm.content.size), ' ').slice(0, 180)
        await rt.store.run(tx => tx.setMeta('recent:' + id, JSON.stringify({ modified: Date.now(), preview })))
      } finally { dailyDoc.destroy() }
      rt.written({ ents: [id], docs: [id] })
      await list()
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
      const content = projected?.content ?? []
      const empty = content.length === 0 || (content.length === 1 && content[0]?.type === 'paragraph' && !(content[0]?.content?.length))
      if (!empty) return false
      const docJson = dailyNoteTemplate(titleText, {
        focus: t("Today's focus"),
        plan: t("Today's plan"),
        notes: t('Notes'),
        review: t('End-of-day review'),
      })
      const dailyDoc = new Y.Doc()
      try {
        writeBody(dailyDoc, docJson)
        await rt.client.writeYUpdate(id, Y.encodeStateAsUpdate(dailyDoc))
        const rootPm = schema.nodeFromJSON(docJson)
        const preview = rootPm.textBetween(0, Math.min(220, rootPm.content.size), ' ').slice(0, 180)
        await rt.store.run(tx => tx.setMeta('recent:' + id, JSON.stringify({ modified: Date.now(), preview })))
      } finally { dailyDoc.destroy() }
      await setPageMeta(rt.client, id, { icon: 'i:calendar' })
      rt.written({ ents: [id], docs: [id] })
      await list()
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
          const copyDoc = new Y.Doc()
          try {
            if (projected?.content?.length) writeBody(copyDoc, projected)
            await rt.client.writeYUpdate(newId, Y.encodeStateAsUpdate(copyDoc))
            const rootPm = schema.nodeFromJSON(projected)
            const preview = rootPm.textBetween(0, Math.min(220, rootPm.content.size), ' ').slice(0, 180)
            await rt.store.run(tx => tx.setMeta('recent:' + newId, JSON.stringify({ modified: Date.now(), preview })))
            touchedDocs.push(newId)
          } finally { copyDoc.destroy() }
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
