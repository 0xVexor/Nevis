import './editor.css'
import { buildTree, createPage, DocHandle, isInside, loadDoc, movePage, readPages, renamePage, restorePage, setPageMeta, setSetting, trashPage } from '@nevis/core'
import { caretPosAtCoords, extractDocPreviewInfo, isEmptyDocJson } from '@nevis/editor'
import { uuidv7 } from '@nevis/protocol'
import { project } from '@nevis/schema'
import { IdbBlobStore, IdbStore } from '@nevis/store-idb'
import { apply as applyDeviceSettings, getSettings, updateSettings, type Settings } from '../../web/src/deviceSettings'
import { createWorkspaceEditor } from '../../web/src/editor/createWorkspaceEditor'
import { installTranslator, t } from '../../web/src/i18n'
import { SyncRuntime } from '../../web/src/runtime'
import { queryDeckQueue, queryDeckRows, setCardCache, type DeckQueueRequest, type DeckRowsRequest } from './decks'
import { closeMetaSheet, createMetaSheetController } from './metaSheet'
import {
  cloneTreeSubtree,
  hydrateDailyNoteDoc,
  hydrateTodoListDoc,
  importLegacyDraft,
  insertDataUrlMedia,
  mutateCardRate,
  mutateCardTag,
  mutateTaskAdd,
  mutateTaskDelete,
  mutateTaskToggle,
} from './mutations'
import { queryFlashcards, queryGraph, queryPagesList, queryTasks, queryTrashed, queryTree } from './queries'
import { toolbar } from './toolbar'
import { nativeFetch } from './transport'
import type { ConnectScope, LegacyDraft, OpenPageState, PageEntity, PageSummaryRow } from './types'

let rt: SyncRuntime | undefined
let remote: ConnectScope | null = null
let page: OpenPageState | null = null
let pages: PageEntity[] = []
let allPages: PageEntity[] = []
let refresh: Promise<void> = Promise.resolve()

const byId = (id: string | undefined): PageEntity | undefined => (id ? allPages.find(p => p.id === id) : undefined)
const status = (message: string): void => {
  const el = document.getElementById('status')
  if (el) el.textContent = message
}
const titleEl = (): HTMLElement => document.getElementById('title')!
const writable = (): boolean => !remote || remote.writable
const locked = (): boolean => !writable() || !!rt?.upgradeRequired || !!page?.handle.needsUpdate || !!page?.handle.diverged || !byId(page?.id)

function publishAccess(): { editable: boolean; editing: boolean } {
  const access = { editable: !locked(), editing: !!page?.editing }
  window.webkit?.messageHandlers?.editorAccess?.postMessage(access)
  return access
}

const { renderPageMeta, openMetaSheet, applyCoverImageDataUrl } = createMetaSheetController({
  getPage: () => page,
  getById: byId,
  getPages: () => pages,
  isLocked: locked,
  getRuntime: () => rt!,
  refreshList: list,
  onBeforeOpenPicker: () => toolbar.hide(),
})

async function list(): Promise<PageSummaryRow[]> {
  if (!rt) return []
  const res = await queryPagesList(rt)
  allPages = res.allPages
  pages = res.nonFolderPages
  return res.rows
}

async function start(scope: ConnectScope | null): Promise<void> {
  setCardCache(null)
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
  const runtime = new SyncRuntime({
    ws,
    token: null,
    platform: {
      store,
      blobs: new IdbBlobStore({ name: name + '-blobs' }),
      localOnly: !scope,
      readOnly: !writable(),
      device: scope?.device,
      fetch: nativeFetch,
    },
    onApplied: stats => {
      refresh = refresh.then(async () => {
        await list()
        for (const id of (stats.docs ?? []).slice(0, 12)) {
          const row = byId(id)
          if (!row) continue
          await store.run(async tx => {
            const doc = await loadDoc(tx, id)
            try {
              const old = JSON.parse((await tx.getMeta('recent:' + id)) || '{}') as { modified?: number }
              const info = extractDocPreviewInfo(project(doc))
              await tx.setMeta('recent:' + id, JSON.stringify({ modified: old.modified ?? row.createdAt, preview: info.text, ...(info.dir ? { previewDir: info.dir } : {}) }))
            } finally {
              doc.destroy()
            }
          })
        }
        const current = page
        if (current) {
          await current.handle.refresh()
          if (page === current) {
            if (locked()) {
              current.editor?.setEditable(false)
              titleEl().contentEditable = 'false'
              toolbar.hide()
              current.editing = false
              publishAccess()
            }
            if (!current.titleDirty && document.activeElement !== titleEl() && byId(current.id)) {
              const latest = byId(current.id)!
              titleEl().textContent = latest.title
              titleEl().dir = latest.titleDir || 'auto'
            }
            renderPageMeta()
          }
        }
        window.webkit?.messageHandlers?.syncApplied?.postMessage(true)
      }).catch(() => status(t('Could not refresh page')))
    },
    onChange: () => {
      if (page && rt?.lastError) status(rt.lastError)
    },
  })
  rt = runtime
  await runtime.start()
  installTranslator()
  applyDeviceSettings()
}

async function cachePreview(current: OpenPageState): Promise<void> {
  if (!rt) return
  const info = extractDocPreviewInfo(current.editor?.getJSON())
  await rt.store.run(tx => tx.setMeta('recent:' + current.id, JSON.stringify({ modified: Date.now(), preview: info.text, ...(info.dir ? { previewDir: info.dir } : {}) })))
}

const titleDirectionController = {
  isActive: () => document.activeElement === titleEl(),
  getDir: (): 'auto' | 'rtl' | 'ltr' => {
    const d = titleEl().dir
    return d === 'rtl' || d === 'ltr' ? d : 'auto'
  },
  setDir: (dir: 'auto' | 'rtl' | 'ltr') => {
    const current = page
    if (!current || !current.editing || locked() || !rt) return
    const runtime = rt
    titleEl().dir = dir
    const row = byId(current.id)
    const stored = dir === 'auto' ? undefined : dir
    if (row) row.titleDir = stored
    current.writes = current.writes.catch(() => {}).then(async () => {
      if (locked()) return
      await setPageMeta(runtime.client, current.id, { titleDir: dir === 'auto' ? '' : dir })
      runtime.written({ ents: [current.id] })
    })
  },
}

async function flushTitle(current: OpenPageState): Promise<void> {
  if (!rt) return
  const runtime = rt
  if (current.timer) clearTimeout(current.timer)
  current.timer = null
  current.writes = current.writes.catch(() => {}).then(async () => {
    while (current.titleDirty) {
      if (locked()) throw Error(t('Read-only page'))
      const value = current.pendingTitle ?? ''
      await renamePage(runtime.client, current.id, value)
      current.titleDirty = value !== current.pendingTitle
      runtime.written({ ents: [current.id] })
    }
  })
  await current.writes
}

async function flush(): Promise<void> {
  const current = page
  if (!current) return
  await flushTitle(current)
  await current.handle.flush()
  if (current.handle.diverged || current.handle.unsaved) throw Error(t('Could not save your changes'))
  if (current.changed) {
    await cachePreview(current)
    current.changed = false
  }
}

window.addEventListener('pick-page-link', (e: Event) => {
  const detail = (e as CustomEvent<{ from: number; to: number } | undefined>).detail
  if (detail && typeof detail.from === 'number') openMetaSheet('link', detail)
})

window.addEventListener('nevis:done-editing', () => {
  if (!page?.editing) return
  void execute('done', null)
})

function ensureTrailingLine(current: OpenPageState | null): void {
  if (!current?.editor || locked()) return
  const { doc, schema } = current.editor.state
  const last = doc.lastChild
  const para = schema.nodes.paragraph
  if (!para || (last && last.type === para && last.content.size === 0)) return
  current.editor.view.dispatch(current.editor.state.tr.insert(doc.content.size, para.create()))
  current.autoTrailing = true
}

function trimAutoTrailing(current: OpenPageState | null): void {
  if (!current?.autoTrailing || !current.editor || locked()) { if (current) current.autoTrailing = false; return }
  current.autoTrailing = false
  const { doc, schema } = current.editor.state
  const last = doc.lastChild
  if (doc.childCount > 1 && last && last.type === schema.nodes.paragraph && last.content.size === 0) {
    const from = doc.content.size - last.nodeSize
    current.editor.view.dispatch(current.editor.state.tr.delete(from, doc.content.size))
  }
}

function bindHostInteractions(host: HTMLElement): void {
  const mainHost = (document.querySelector('main') as HTMLElement | null) ?? host
  if (mainHost.dataset.linkBound) return
  mainHost.dataset.linkBound = '1'
  const externalHref = (target: EventTarget | null) => {
    const a = target instanceof Element ? target.closest('a[href]') : null
    const href = a?.getAttribute('href')?.trim() ?? ''
    return /^(https?:|mailto:|tel:)/i.test(href) ? href : ''
  }
  const isInteractiveControl = (target: EventTarget | null) =>
    target instanceof Element &&
    target.closest(
      'a[href], .page-link, [role="link"], .toggle-btn, ul[data-type="taskList"] label, ul[data-type="taskList"] input[type="checkbox"], .file-audio-card, .file-card, .file-remove, .drawing-block, .code-lang-btn, .code-lang, button, summary, input, select, textarea',
    ) !== null
  const isToggleTrigger = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return false
    const toggle = target.closest('.toggle')
    return !!toggle && (target.closest('.toggle-btn') !== null || target.closest('.toggle-body > :first-child') !== null)
  }

  const placeCaretInTitle = (title: HTMLElement, x: number, y: number) => {
    title.focus()
    try {
      const range = document.caretRangeFromPoint?.(x, y)
      const sel = window.getSelection()
      if (range && title.contains(range.startContainer) && sel) {
        sel.removeAllRanges()
        sel.addRange(range)
        return
      }
      if (sel) {
        const end = document.createRange()
        end.selectNodeContents(title)
        end.collapse(false)
        sel.removeAllRanges()
        sel.addRange(end)
      }
    } catch {}
  }

  const enterEditAtPoint = (target: EventTarget | null, clientX: number, clientY: number) => {
    if (!page || page.editing || !writable() || locked() || !page.editor) return
    if (isInteractiveControl(target) || isToggleTrigger(target)) return
    if (target instanceof Element && target.closest('.dock, .picker, #pg-actions, #cover, #status, .ds-modal-layer')) return

    const savedScroll = mainHost.scrollTop
    const actionsEl = document.getElementById('pg-actions')
    const actionsBefore = actionsEl && !actionsEl.hidden ? actionsEl.offsetHeight : 0
    const onTitle = target instanceof Element && target.closest('#title') !== null
    const view = page.editor.view
    const lastBlockEl = view.dom.lastElementChild
    const tappedBelowLast = !onTitle && !!lastBlockEl && clientY > lastBlockEl.getBoundingClientRect().bottom + 4
    const targetPos = onTitle || tappedBelowLast ? null : caretPosAtCoords(view, clientX, clientY)

    page.editing = true
    page.editor.setEditable(true)
    titleEl().contentEditable = 'plaintext-only'
    ensureTrailingLine(page)
    renderPageMeta()
    const actionsAfter = actionsEl && !actionsEl.hidden ? actionsEl.offsetHeight : 0
    const anchorScroll = savedScroll + Math.max(0, actionsAfter - actionsBefore)

    if (onTitle) {
      toolbar.attach(page.editor, true, titleDirectionController)
      publishAccess()
      placeCaretInTitle(titleEl(), clientX, clientY)
      window.scrollTo(0, 0)
      mainHost.scrollTop = anchorScroll
      return
    }

    if (tappedBelowLast) {
      page.editor.commands.setTextSelection(Math.max(1, page.editor.state.doc.content.size - 1))
    } else if (typeof targetPos === 'number') {
      page.editor.commands.setTextSelection(targetPos)
    } else {
      page.editor.commands.setTextSelection(Math.max(1, page.editor.state.doc.content.size - 1))
    }

    toolbar.attach(page.editor, true, titleDirectionController)
    publishAccess()
    ;(view.dom as HTMLElement).focus({ preventScroll: true })
    window.scrollTo(0, 0)
    mainHost.scrollTop = anchorScroll
    requestAnimationFrame(() => {
      window.scrollTo(0, 0)
      if (Math.abs(mainHost.scrollTop - anchorScroll) > 120) mainHost.scrollTop = anchorScroll
    })
  }

  const isTappedBelowLast = (clientY: number) => {
    const lastBlockEl = page?.editor?.view.dom.lastElementChild
    return !!lastBlockEl && clientY > lastBlockEl.getBoundingClientRect().bottom + 4
  }

  mainHost.addEventListener('mousedown', e => {
    if (isInteractiveControl(e.target)) {
      e.preventDefault()
      return
    }
    if (page?.editing && !locked() && page.editor && (e.target === mainHost || e.target === host) && isTappedBelowLast(e.clientY)) {
      e.preventDefault()
    }
  }, true)

  mainHost.addEventListener('click', e => {
    const href = externalHref(e.target)
    if (href) {
      e.preventDefault()
      e.stopPropagation()
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      window.webkit?.messageHandlers?.openUrl?.postMessage(href)
      return
    }
    if (page?.editing && !locked() && page.editor && e.target instanceof Element) {
      if (!e.target.closest('.dock, .picker, #pg-actions, #cover, #status, #title, .ds-modal-layer') && !isInteractiveControl(e.target)) {
        if (isTappedBelowLast(e.clientY)) {
          ensureTrailingLine(page)
          const endPos = Math.max(1, page.editor.state.doc.content.size - 1)
          page.editor.commands.setTextSelection(endPos)
          ;(page.editor.view.dom as HTMLElement).focus({ preventScroll: true })
          return
        }
        if (e.target === mainHost || e.target === host) {
          const view = page.editor.view
          const targetPos = caretPosAtCoords(view, e.clientX, e.clientY)
          if (typeof targetPos === 'number') {
            page.editor.commands.setTextSelection(targetPos)
            ;(view.dom as HTMLElement).focus({ preventScroll: true })
            return
          }
        }
      }
    }
    if (!page?.editing && e.target instanceof Element) {
      const label = e.target.closest('ul[data-type="taskList"] li > label')
      const li = label?.closest('li')
      if (label && li && page?.editor) {
        e.preventDefault()
        e.stopPropagation()
        if (writable() && !locked()) {
          try {
            const view = page.editor.view
            const contentEl = li.querySelector(':scope > div') ?? li
            const pos = view.posAtDOM(contentEl, 0)
            const resolved = view.state.doc.resolve(pos)
            let nodePos = -1
            let targetNode = resolved.nodeAfter
            if (targetNode?.type.name === 'taskItem') {
              nodePos = pos
            } else {
              targetNode = null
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
                const box = li.querySelector('input[type="checkbox"]') as HTMLInputElement | null
                if (box) box.checked = nextChecked
              }
              syncBox()
              queueMicrotask(syncBox)
              requestAnimationFrame(syncBox)
            }
          } catch {}
        }
        return
      }
      const toggle = e.target.closest('.toggle')
      if (toggle && (e.target.closest('.toggle-btn') || e.target.closest('.toggle-body > :first-child'))) {
        e.preventDefault()
        e.stopPropagation()
        toggle.classList.toggle('open')
      }
    }
  }, true)

  let touchStart: { x: number; y: number } | null = null
  let lastTap: { x: number; y: number; time: number } | null = null
  let lastDblAt = 0

  mainHost.addEventListener('touchstart', e => {
    const touch = e.touches.length === 1 ? e.touches[0] : undefined
    if (!touch) { touchStart = null; return }
    touchStart = { x: touch.clientX, y: touch.clientY }
  }, { passive: true, capture: true })

  mainHost.addEventListener('touchend', e => {
    const start = touchStart
    touchStart = null
    if (!page || page.editing || !writable() || locked()) { lastTap = null; return }
    const touch = e.changedTouches.length === 1 ? e.changedTouches[0] : undefined
    if (!touch) { lastTap = null; return }
    const x = touch.clientX
    const y = touch.clientY
    if (start && Math.hypot(x - start.x, y - start.y) > 14) { lastTap = null; return }
    if (isInteractiveControl(e.target) || isToggleTrigger(e.target)) {
      lastTap = null
      return
    }
    const now = Date.now()
    if (lastTap && now - lastTap.time <= 320 && Math.hypot(x - lastTap.x, y - lastTap.y) <= 32) {
      lastTap = null
      lastDblAt = now
      e.preventDefault()
      enterEditAtPoint(e.target, x, y)
    } else {
      lastTap = { x, y, time: now }
    }
  }, { passive: false, capture: true })

  mainHost.addEventListener('dblclick', e => {
    if (Date.now() - lastDblAt < 400) return
    enterEditAtPoint(e.target, e.clientX, e.clientY)
  })
}

function mount(editing: boolean): void {
  const current = page
  if (!current || !rt) return
  const runtime = rt
  current.editor?.destroy()
  const host = document.getElementById('body')!
  host.replaceChildren()
  bindHostInteractions(host)

  current.editor = createWorkspaceEditor(
    {
      rt: runtime,
      pageList: () => pages,
      notify: status,
      newPage: async (parent, name) => {
        if (locked()) throw Error(t('Read-only page'))
        const id = await createPage(runtime.client, { parent, title: name })
        runtime.written({ ents: [id] })
        await list()
        return id
      },
      onOpenPage: id => {
        if (byId(id)) void open({ id, editing: !!page?.editing && writable() && !runtime.upgradeRequired, lang: document.documentElement.lang }).catch(() => status(t('Page unavailable')))
      },
    },
    current.handle.ydoc,
    host,
  )
  current.editor.setEditable(editing)
  current.editor.view.dom.setAttribute('aria-label', t('Page content'))
  titleEl().contentEditable = editing ? 'plaintext-only' : 'false'
  if (editing && !locked()) ensureTrailingLine(current)
  toolbar.attach(current.editor, editing, titleDirectionController)
  current.editing = editing
  renderPageMeta()
}

async function open({ id, editing, lang }: { id: string; editing: boolean; lang: string }) {
  if (!rt) throw Error('Workspace not ready')
  if (page) await close()
  document.documentElement.lang = lang
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr'
  if (getSettings().lang !== lang) updateSettings({ lang: lang === 'fa' ? 'fa' : 'en' })
  await list()
  const target = byId(id)
  if (!target) throw Error(t('Page unavailable'))
  const handle = await DocHandle.open({
    client: rt.client,
    doc: id,
    onLocalWrite: () => {
      if (page?.id === id) page.changed = true
      rt?.written({ docs: [id] })
    },
    onError: () => status(t('Could not save your changes')),
  })
  page = { id, handle, changed: false, writes: Promise.resolve() }
  const title = titleEl()
  title.textContent = target.title
  title.dir = target.titleDir || 'auto'
  title.dataset.placeholder = t('Untitled')
  title.setAttribute('aria-label', t('Page title'))
  title.oninput = () => {
    if (!page?.editing || locked()) return
    const raw = (title.textContent ?? '').replace(/\r?\n/g, ' ')
    if (!raw && title.innerHTML) title.innerHTML = ''
    page.pendingTitle = raw
    page.titleDirty = page.changed = true
    if (!page.timer) {
      page.timer = setTimeout(() => {
        if (!page) return
        page.timer = null
        void flushTitle(page).catch(() => status(t('Could not save your changes')))
      }, 250)
    }
  }
  title.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault()
      page?.editor?.commands.focus('start')
      return
    }
    if ((event.metaKey || event.ctrlKey) && event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault()
      titleDirectionController.setDir(event.key === 'ArrowLeft' ? 'rtl' : 'ltr')
    }
  }
  status(
    handle.needsUpdate || rt.upgradeRequired
      ? t('This page was made with a newer version of the app; an update is needed.')
      : !writable()
        ? (lang === 'fa' ? 'دسترسی شما به این فضای کاری فقط برای خواندن است.' : 'You have viewer access to this workspace.')
        : '',
  )
  mount(editing && !locked())
  const main = document.querySelector('main')
  if (main) main.scrollTop = 0
  if (remote && page.editor?.isEmpty) void rt.synchronize().catch(() => {})
  return publishAccess()
}

async function finishEditing(): Promise<void> {
  if (!page) return
  const editing = !!page.editing
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  page.editor?.setEditable(false)
  titleEl().contentEditable = 'false'
  await new Promise(resolve => setTimeout(resolve, 0))
  try {
    await flush()
  } catch (error) {
    if (editing && !locked()) {
      page.editor?.setEditable(true)
      titleEl().contentEditable = 'plaintext-only'
    }
    throw error
  }
}

async function close(): Promise<void> {
  if (!page) return
  closeMetaSheet()
  trimAutoTrailing(page)
  await finishEditing()
  toolbar.hide()
  page.editor?.destroy()
  await page.handle.close()
  page = null
  renderPageMeta()
  const title = titleEl()
  title.textContent = ''
  title.innerHTML = ''
  title.dir = 'auto'
  status('')
  document.getElementById('body')?.replaceChildren()
}

function assertWritable(runtime: SyncRuntime): void {
  if (!writable() || runtime.upgradeRequired) throw Error(t('Read-only page'))
}

export async function execute(command: string, data: unknown): Promise<unknown> {
  if (!rt) await start(command === 'connect' ? (data as ConnectScope) : null)
  const runtime = rt!
  switch (command) {
    case 'connect': {
      const scope = data as ConnectScope
      if (remote?.ws !== scope.ws || remote?.account !== scope.account) throw Error('Workspace changed')
      return true
    }
    case 'stop':
      await close()
      runtime.stop()
      return true
    case 'sync':
      if (remote) {
        await runtime.synchronize()
        await refresh
      }
      return true
    case 'import':
      if (remote) throw Error('Local import only')
      for (const draft of data as LegacyDraft[]) await importLegacyDraft(runtime, draft)
      return true
    case 'list': return list()
    case 'tree': return queryTree(runtime)
    case 'tasks': return queryTasks(runtime)
    case 'toggleTask':
      assertWritable(runtime)
      return mutateTaskToggle(runtime, data as { pageId: string; blockId: string; checked: boolean; ordinal: number })
    case 'addTask':
      assertWritable(runtime)
      return mutateTaskAdd(runtime, data as { text: string; pageId?: string })
    case 'deleteTask':
      assertWritable(runtime)
      return mutateTaskDelete(runtime, data as { pageId: string; blockId: string; ordinal: number })
    case 'flashcards': return queryFlashcards(runtime)
    case 'rateCard':
      assertWritable(runtime)
      await mutateCardRate(runtime, data as { cardId: string; grade: number; durationMs?: number })
      return queryFlashcards(runtime)
    case 'tagCard':
      assertWritable(runtime)
      await mutateCardTag(runtime, data as { cardId: string; name: string; on?: boolean })
      return queryFlashcards(runtime)
    case 'deckRows': return queryDeckRows(runtime, (data || {}) as DeckRowsRequest)
    case 'deckQueue': return queryDeckQueue(runtime, (data || {}) as DeckQueueRequest)
    case 'graph': return queryGraph(runtime, page)
    case 'insertImage': {
      if (!page?.editing || locked() || !page.editor) throw Error(t('Read-only page'))
      return insertDataUrlMedia(runtime, page.editor, 'image', String((data as { dataUrl?: string })?.dataUrl ?? ''))
    }
    case 'insertAudio': {
      if (!page?.editing || locked() || !page.editor) throw Error(t('Read-only page'))
      const d = (data || {}) as { dataUrl?: string; name?: string }
      return insertDataUrlMedia(runtime, page.editor, 'audio', String(d.dataUrl ?? ''), d.name)
    }
    case 'settings':
      updateSettings((data || {}) as Partial<Settings>)
      applyDeviceSettings()
      return true
    case 'create': {
      assertWritable(runtime)
      const d = (typeof data === 'object' && data ? data : {}) as { parent?: string; title?: string }
      const id = await createPage(runtime.client, { parent: d.parent ? String(d.parent) : '', title: d.title ? String(d.title) : '' })
      runtime.written({ ents: [id] })
      await list()
      return id
    }
    case 'createDailyNote': {
      assertWritable(runtime)
      const d = (typeof data === 'object' && data ? data : {}) as { parent?: string; title?: string }
      const titleText = d.title ? String(d.title) : ''
      const id = await createPage(runtime.client, { parent: d.parent ? String(d.parent) : '', title: titleText })
      await hydrateDailyNoteDoc(runtime, id, titleText, list)
      return id
    }
    case 'createTodoList': {
      assertWritable(runtime)
      const d = (typeof data === 'object' && data ? data : {}) as { parent?: string; title?: string }
      const titleText = d.title ? String(d.title) : t('New list')
      const id = await createPage(runtime.client, { parent: d.parent ? String(d.parent) : '', title: titleText })
      await hydrateTodoListDoc(runtime, id, list)
      return id
    }
    case 'ensureDailyTemplate': {
      if (!writable() || runtime.upgradeRequired) return false
      const d = (data || {}) as { id?: string; title?: string }
      const id = String(d.id ?? '')
      if (!id) return false
      const projected = await runtime.store.run(async tx => {
        const doc = await loadDoc(tx, id)
        try { return project(doc) } finally { doc.destroy() }
      })
      if (!isEmptyDocJson(projected)) return false
      await hydrateDailyNoteDoc(runtime, id, String(d.title ?? ''), list)
      return true
    }
    case 'createFolder': {
      assertWritable(runtime)
      const d = (typeof data === 'object' && data ? data : {}) as { parent?: string; title?: string }
      const id = await createPage(runtime.client, { parent: d.parent ? String(d.parent) : '', title: d.title ? String(d.title) : '' })
      await setSetting(runtime.client, 'folder:' + id, true)
      runtime.written({ ents: [runtime.ws, id] })
      await list()
      return id
    }
    case 'setCoverImage': {
      assertWritable(runtime)
      const dataUrl = String((data as { dataUrl?: string })?.dataUrl ?? '')
      if (!dataUrl) return false
      return applyCoverImageDataUrl(dataUrl)
    }
    case 'rename': {
      assertWritable(runtime)
      const d = (data || {}) as { id?: string; title?: string }
      const id = String(d.id ?? '')
      await renamePage(runtime.client, id, String(d.title ?? ''))
      runtime.written({ ents: [id] })
      await list()
      return true
    }
    case 'move': {
      assertWritable(runtime)
      const d = (data || {}) as { id?: string; parent?: string }
      const id = String(d.id ?? '')
      const parent = String(d.parent ?? '')
      const built = buildTree(await readPages(runtime.store))
      if (parent === id || (parent && isInside(built, id, parent))) return false
      const sibs = (parent ? built.byId.get(parent)?.children : built.roots) ?? []
      const filtered = sibs.filter(n => n.page.id !== id)
      const before = filtered.at(-1)?.page.sortKey ?? null
      await movePage(runtime.client, id, parent, before, null)
      runtime.written({ ents: [id] })
      await list()
      return true
    }
    case 'trash': {
      assertWritable(runtime)
      const id = String((data as { id?: string })?.id ?? '')
      if (page?.id === id) await close()
      await trashPage(runtime.client, id)
      runtime.written({ ents: [id] })
      await list()
      return true
    }
    case 'trashed': return queryTrashed(runtime)
    case 'restore': {
      assertWritable(runtime)
      const id = String((data as { id?: string })?.id ?? '')
      await restorePage(runtime.client, id)
      runtime.written({ ents: [id] })
      await list()
      return true
    }
    case 'purge': {
      assertWritable(runtime)
      const id = String((data as { id?: string })?.id ?? '')
      if (page?.id === id) await close()
      await runtime.client.purge(id)
      runtime.written({ ents: [id] })
      await list()
      return true
    }
    case 'copy': {
      assertWritable(runtime)
      const d = (data || {}) as { id?: string; parent?: string }
      return cloneTreeSubtree(runtime, String(d.id ?? ''), String(d.parent ?? ''), list)
    }
    case 'open':
      return open(data as { id: string; editing: boolean; lang: string })
    case 'edit': {
      if (!page || locked() || !page.editor) throw Error(t('Read-only page'))
      const mainEl = document.querySelector('main')
      const savedScroll = mainEl ? mainEl.scrollTop : 0
      const rect = mainEl?.getBoundingClientRect()
      const hitPos = rect
        ? caretPosAtCoords(page.editor.view, rect.left + rect.width / 2, rect.top + Math.min(180, rect.height * 0.35))
        : null
      page.editing = true
      page.editor.setEditable(true)
      titleEl().contentEditable = 'plaintext-only'
      ensureTrailingLine(page)
      toolbar.attach(page.editor, true, titleDirectionController)
      renderPageMeta()
      const fallbackPos = Math.max(1, page.editor.state.doc.content.size - 1)
      page.editor.commands.setTextSelection(hitPos ?? fallbackPos)
      ;(page.editor.view.dom as HTMLElement).focus({ preventScroll: true })
      window.scrollTo(0, 0)
      if (mainEl) mainEl.scrollTop = savedScroll
      publishAccess()
      return true
    }
    case 'done':
      closeMetaSheet()
      trimAutoTrailing(page)
      await finishEditing()
      if (page) {
        page.editing = false
        page.editor?.setEditable(false)
        titleEl().contentEditable = 'false'
        toolbar.hide()
        renderPageMeta()
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        publishAccess()
      }
      return true
    case 'flush':
      await flush()
      return true
    case 'close':
      await close()
      return true
    default:
      throw Error('Unknown workspace command')
  }
}
