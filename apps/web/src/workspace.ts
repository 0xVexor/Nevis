// The notes app's state for one workspace in one tab: the page tree, the open documents, and the actions on them.
// All writes go through the core client (one committed transaction each); this class only decides WHAT to write.
import { appendDocTask, normalizeFa, removeDocTask, setDocTaskChecked, taskListTemplate } from '@nevis/editor'
import { AUTO_AFTER_MS, DocHandle, addVersion, foldSchedules, loadDoc, readVersions, thinVersions, type Version, reviewCard, reviewTimes, type Grade, type Rec, type BlobStatus, buildTree, createDatabase, livePageIds, createPage, isInside, movePage, readStructured, renamePage, restorePage, setPageMeta, createTag, tagCard, tagPage, trashPage, setSetting, type Client, type PageNode, type PageRow, type PageTree, type Structured } from '@nevis/core'
import { exportBundle, importBundle, mdFileName, toMarkdown, type ImportResult } from '@nevis/bundle'
import * as Y from 'yjs'
import { project, writeBody, type PMJson } from '@nevis/schema'
import { SV } from '@nevis/protocol'
import { zipSync, strToU8, type Zippable } from 'fflate'
import { Mirror, mirrorFolder } from './mirror'
import { isDesktop } from './desktop'
import { SyncRuntime } from './runtime'
import { SearchService } from './search/service'
import { t } from './i18n'

export interface WsStatus {
  leader: boolean
  /** the browser reports a network and the last sync round did not fail */
  online: boolean
  /** local changes the server has not confirmed yet */
  outbox: number
  /** keystrokes not yet written to the local database (at most ~300 ms of typing) */
  unsaved: number
  lastSyncAt: number
  persisted: boolean | null
  lastError: string
  /** this app is too old for the workspace: it must be reloaded/updated (HTTP 426) */
  upgradeRequired: boolean
  /** attachments: files waiting to upload, progress, and why uploading stopped */
  files: BlobStatus
}

const TITLE_THROTTLE_MS = 400

export class Workspace {
  readonly rt: SyncRuntime
  readonly search: SearchService
  /** the Markdown mirror (desktop only; set from Settings) */
  mirror: Mirror | null = null
  tree: PageTree = buildTree([])
  /** everything structured (databases, rows, tags...) as of the last reload */
  data: Structured = { pages: [], databases: new Map(), tags: [], savedSearches: [], settings: {}, pageTags: new Map(), cardTags: new Map() }
  private readonly handles = new Map<string, DocHandle>()
  private readonly opening = new Map<string, Promise<DocHandle>>()
  private readonly closing = new Map<string, Promise<void>>()
  private readonly docRefs = new Map<string, number>()
  /** documents whose last edit was too large to save: read-only until reopened from the store (what came after it was never saved) */
  readonly diverged = new Set<string>()
  /** a short message for the person (from the editor: an image placeholder, a drawing that was too large) */
  notice = ''
  /** the view that shows pages sets this: a page link was clicked */
  onOpenPage: ((id: string) => void) | null = null
  private readonly templates = new Map<string, unknown>()
  private noticeTimer: ReturnType<typeof setTimeout> | null = null
  private readonly reopens = new Map<string, number>()
  private readonly titles = new Map<string, { value: string; timer: ReturnType<typeof setTimeout> | null }>()
  private readonly listeners = new Set<() => void>()
  private reloading: Promise<void> | null = null
  private again = false

  constructor(ws: string, token: string | null) {
    this.rt = new SyncRuntime({
      ws, token,
      onChange: () => this.emit(),
      onApplied: s => { this.search.dirty(s.docs ?? []); this.mirror?.touch(s.docs ?? []); void this.afterRemote() },
      onRemoteChange: m => void this.afterRemote(m.docs),
    })
    this.search = new SearchService(this.rt.store)
    this.search.onChange = () => this.emit()
  }

  get ws() { return this.rt.ws }

  async start() {
    await this.rt.start()
    await this.reload()
    void this.search.start(this.data.pages)
    if (isDesktop && mirrorFolder(this.ws)) this.startMirror(mirrorFolder(this.ws))
  }

  subscribe(fn: () => void) { this.listeners.add(fn); return () => void this.listeners.delete(fn) }
  private emit() { for (const f of this.listeners) f() }

  /** Re-reads the page list (one bulk read) and rebuilds the tree. Overlapping calls collapse into one more run. */
  reload(): Promise<void> {
    if (this.reloading) { this.again = true; return this.reloading }
    this.reloading = (async () => {
      do {
        this.again = false
        this.data = await readStructured(this.rt.store)
        this.tree = buildTree(this.data.pages)
        this.search.setPages(this.data.pages)
        this.mirror?.touch()
        this.emit()
      } while (this.again)
    })().finally(() => { this.reloading = null })
    return this.reloading
  }

  /** What arrived from the server or from another tab: reload the list and the open documents. */
  private async afterRemote(docs?: string[]) {
    await this.reload()
    for (const [id, h] of [...this.handles.entries()]) {
      if (h.isClosed) continue
      if (!docs || docs.includes(id)) await h.refresh().catch(e => this.fail(e))
    }
    this.emit()
  }

  private fail(e: unknown) { this.rt.lastError = String((e as Error).message ?? e); this.emit() }
  async wrote(id: string) { this.rt.written({ ents: [id] }); await this.reload() }

  /** Runs a write on the client (a domain function of the core), tells the other tabs and refreshes the view. */
  async mutate<T>(ents: string[], fn: (c: Client) => Promise<T>): Promise<T> {
    const out = await fn(this.rt.client)
    this.rt.written({ ents })
    await this.reload()
    return out
  }

  async newDatabase(parent = ''): Promise<string> {
    const sibs = this.children(parent)
    const { id } = await this.mutate([], c => createDatabase(c, { parent, before: sibs.length ? sibs[sibs.length - 1]!.page.sortKey : null, titlePropertyName: t('Name'), viewName: t('Table') }))
    return id
  }

  // ---- pages ----
  /** Not trashed and not under a trashed page (a node of the tree). Lists, search and export show only these. */
  isLive(id: string): boolean { return livePageIds(this.data.pages).has(id) }
  children(parent: string): PageNode[] { return parent === '' ? this.tree.roots : (this.tree.byId.get(parent)?.children ?? []) }

  async newPage(parent = '', title = ''): Promise<string> {
    const sibs = this.children(parent)
    const id = await createPage(this.rt.client, { parent, title, before: sibs.length ? sibs[sibs.length - 1]!.page.sortKey : null })
    await this.wrote(id)
    return id
  }

  /** A new page whose body starts from a template (a NEW id: building a document from JSON is allowed only for those, ADR-0003 §7). */
  async newTemplatePage(title: string, content: unknown): Promise<string> {
    const id = await this.newPage('', title)
    this.templates.set(id, content)
    return id
  }
  /** Replaces the body of a page with `json` (the Home note: a draft that becomes a page on its first words, then keeps being saved). */
  async writeBody(id: string, json: PMJson): Promise<void> {
    const h = await this.openDoc(id)
    try { writeBody(h.ydoc, json); await h.flush() } finally { await this.closeDoc(id) }
  }
  /** The schedule of every reviewed card and the times of all reviews (a fold over the review events). */
  async reviewData(): Promise<{ recs: Map<string, Rec>; times: number[] }> {
    const events = await this.rt.store.run(tx => tx.allEvents())
    return { recs: foldSchedules(events), times: reviewTimes(events) }
  }
  async rateCard(card: string, grade: Grade, durationMs: number) {
    await reviewCard(this.rt.client, card, grade, Date.now(), durationMs)
    this.rt.written({ ents: [card] })
  }
  // ---- export and import (ADR-0009): the person's data, in open formats ----
  private async attachment(hash: string) {
    const data = await this.rt.blobSync.fetch(hash)
    return data ? { data, mime: (await this.rt.blobs.meta(hash))?.mime ?? '' } : undefined
  }
  /** The lossless bundle (`*.nevis.zip`). */
  async exportBundle(): Promise<Uint8Array> {
    await Promise.all([...this.handles.values()].map(h => h.flush()))
    for (const id of [...this.titles.keys()]) await this.flushTitle(id)
    return exportBundle({ store: this.rt.store, workspace: { id: this.ws, name: '' }, sv: SV, blob: h => this.attachment(h) })
  }
  /** The Markdown file of one page: its path in the tree (folders are the parents' file names) and its text. `refs` collects the attachments it names. */
  async markdownOf(id: string, refs: Set<string> = new Set()): Promise<{ path: string; text: string }> {
    await this.handles.get(id)?.flush()
    await this.flushTitle(id)
    const byId = new Map(this.data.pages.map(p => [p.id, p]))
    const dirOf = (pid: string, guard = 0): string => { const p = byId.get(pid); return p && p.parent && byId.has(p.parent) && guard < 50 ? `${dirOf(p.parent, guard + 1)}${mdFileName(byId.get(p.parent)!.title, p.parent).replace(/\.md$/, '')}/` : '' }
    const p = byId.get(id)!
    const folder = dirOf(id)
    const json = project(await this.rt.store.run(tx => loadDoc(tx, id)))
    const up = '../'.repeat(folder.split('/').filter(Boolean).length)
    const text = toMarkdown(json, { titleOf: x => byId.get(x)?.title ?? '', attachment: h => { refs.add(h); return `${up}attachments/${h}` } }, { id, title: p.title, parent: p.parent, created: p.createdAt })
    return { path: `${folder}${mdFileName(p.title, id)}`, text }
  }
  /** A zip of Markdown files laid out as the page tree, with the attachments next to them. */
  async exportMarkdown(): Promise<Uint8Array> {
    await this.flushAll()
    const files: Zippable = {}
    const refs = new Set<string>()
    const titles = new Map([...this.data.databases.values()].flatMap(db => db.rows.map(row => [row.id, row.title] as const)))
    const escape = (value: string) => value.replace(/[\\`*_\[\]<>]/g, '\\$&').replace(/\r?\n/g, ' ')
    for (const page of this.data.pages.filter(item => this.isLive(item.id))) {
      const { path, text } = await this.markdownOf(page.id, refs)
      files[path] = strToU8(text)
      const database = this.data.databases.get(page.id)
      if (!database || database.trashed) continue
      const folder = path.replace(/\.md$/, '') + '/'
      const up = '../'.repeat(folder.split('/').filter(Boolean).length)
      const fields = database.properties.filter(prop => !prop.trashed && !prop.isTitle)
      for (const row of database.rows.filter(row => !row.trashed)) {
        const properties = fields.map(prop => {
          const cell = row.cells[prop.id]
          const display = (value: string) => prop.type === 'relation' ? titles.get(value) ?? value : prop.options.find(option => option.id === value)?.name ?? value
          const value = Array.isArray(cell) ? cell.map(display).join(', ') : typeof cell === 'string' ? display(cell) : cell == null ? '' : String(cell)
          return `- **${escape(prop.name)}**: ${escape(value)}`
        })
        const body = project(await this.rt.store.run(tx => loadDoc(tx, row.id)))
        const note = toMarkdown(body, { attachment: hash => { refs.add(hash); return `${up}attachments/${hash}` } }, { id: row.id, title: row.title, parent: database.id, created: row.createdAt })
        files[folder + mdFileName(row.title, row.id)] = strToU8(note + (properties.length ? `\n${properties.join('\n')}\n` : ''))
      }
    }
    for (const h of refs) { const a = await this.attachment(h); if (a) files[`attachments/${h}`] = [new Uint8Array(await a.data.arrayBuffer()), { level: 0 }] }
    return zipSync(files)
  }
  startMirror(dir: string) { this.mirror?.stop(); this.mirror = dir ? new Mirror(this, dir) : null; this.mirror?.touch() }
  /** Imports a bundle into THIS (new) workspace. */
  async importBundle(zip: Uint8Array): Promise<ImportResult> {
    const r = await importBundle(zip, { client: this.rt.client, store: this.rt.store, blobs: this.rt.blobs })
    this.rt.written({})
    await this.reload()
    return r
  }

  // ---- page history (versions are events about the page; see packages/core/src/versions.ts) ----
  private readonly versionTimers = new Map<string, ReturnType<typeof setTimeout>>()
  /** The page as it is stored now, as JSON text. */
  private async bodyJson(id: string): Promise<string> { return JSON.stringify(project(await this.rt.store.run(tx => loadDoc(tx, id)))) }
  /** The versions to show: thinned by the rule of ROADMAP M11, newest first. */
  async versions(id: string): Promise<Version[]> {
    return thinVersions(readVersions(await this.rt.store.run(tx => tx.allEvents()), id), Date.now())
  }
  /** Saves the page's current state as a version (a manual one is kept for ever). Nothing is written if it equals the newest version. */
  async saveVersion(id: string, manual = false, label = ''): Promise<boolean> {
    const json = await this.bodyJson(id)
    const last = readVersions(await this.rt.store.run(tx => tx.allEvents()), id)[0]
    if (!manual && last?.json === json) return false
    if (!(await addVersion(this.rt.client, id, json, { at: Date.now(), manual, label }))) return false
    this.rt.written({ ents: [id] })
    return true
  }
  /** Restoring is an ordinary edit: the current state is saved as a version first, then the old body is written in one transaction. */
  async restoreVersion(id: string, version: Version) {
    await this.saveVersion(id, true, 'قبل از بازگردانی')
    await this.writeBody(id, JSON.parse(version.json) as PMJson)
  }
  /** A version 5 minutes after the last edit of a page. */
  private scheduleVersion(id: string) {
    clearTimeout(this.versionTimers.get(id))
    this.versionTimers.set(id, setTimeout(() => { this.versionTimers.delete(id); void this.saveVersion(id).catch(() => undefined) }, AUTO_AFTER_MS))
  }
  takeTemplate(id: string): unknown { const c = this.templates.get(id); this.templates.delete(id); return c }

  /** The title is written at most every 400 ms while it is being typed. */
  setTitle(id: string, value: string) {
    const cur = this.titles.get(id)
    if (cur) { cur.value = value; return }
    const entry = { value, timer: setTimeout(() => void this.flushTitle(id), TITLE_THROTTLE_MS) as ReturnType<typeof setTimeout> | null }
    this.titles.set(id, entry)
  }
  /** Dialog actions commit immediately, replacing any title still waiting from the editor. */
  async rename(id: string, value: string) {
    this.setTitle(id, value)
    await this.flushTitle(id)
  }
  private async flushTitle(id: string) {
    const t = this.titles.get(id)
    if (!t) return
    if (t.timer) clearTimeout(t.timer)
    this.titles.delete(id)
    await renamePage(this.rt.client, id, t.value)
    await this.wrote(id)
  }

  /** Puts a page at `index` among the children of `parent`. Refuses a move into itself or its own subtree. */
  async moveTo(id: string, parent: string, index: number): Promise<boolean> {
    if (parent === id || (parent !== '' && isInside(this.tree, id, parent))) return false
    const sibs = this.children(parent).filter(n => n.page.id !== id)
    const i = Math.max(0, Math.min(index, sibs.length))
    await movePage(this.rt.client, id, parent, sibs[i - 1]?.page.sortKey ?? null, sibs[i]?.page.sortKey ?? null)
    await this.wrote(id)
    return true
  }
  private place(id: string) {
    const parent = this.tree.parentOf.get(id) ?? ''
    const sibs = this.children(parent)
    return { parent, sibs, index: sibs.findIndex(n => n.page.id === id) }
  }
  moveUp(id: string) { const p = this.place(id); return p.index > 0 ? this.moveTo(id, p.parent, p.index - 1) : Promise.resolve(false) }
  moveDown(id: string) { const p = this.place(id); return p.index >= 0 && p.index < p.sibs.length - 1 ? this.moveTo(id, p.parent, p.index + 1) : Promise.resolve(false) }
  /** Becomes the last child of the previous sibling. */
  indent(id: string) { const p = this.place(id); const prev = p.sibs[p.index - 1]; return prev ? this.moveTo(id, prev.page.id, this.children(prev.page.id).length) : Promise.resolve(false) }
  /** Becomes the next sibling of its parent. */
  outdent(id: string) {
    const parent = this.tree.parentOf.get(id) ?? ''
    if (parent === '') return Promise.resolve(false)
    const gp = this.place(parent)
    return this.moveTo(id, gp.parent, gp.index + 1)
  }
  /** Permanent deletion of a page and everything under it (the trash's "Delete permanently"). Cannot be undone, on any device. */
  async purge(
    id: string,
    opts?: {
      requireTrashed?: boolean
      expectedSubtree?: readonly string[]
      expectedParents?: Readonly<Record<string, string>>
      expectedTrashed?: Readonly<Record<string, boolean>>
    },
  ): Promise<boolean> {
    const fresh = opts ? await readStructured(this.rt.store) : this.data
    const pages = fresh.pages
    const byId = new Map(pages.map(p => [p.id, p]))
    const root = byId.get(id)
    if (opts?.requireTrashed && (!root || !root.trashed)) {
      await this.reload()
      return false
    }
    const kids = new Map<string, string[]>()
    for (const p of pages) { const l = kids.get(p.parent) ?? []; l.push(p.id); kids.set(p.parent, l) }
    const all: string[] = []
    const seen = new Set<string>()
    const walk = (x: string, depth = 0) => {
      if (seen.has(x)) return
      seen.add(x)
      all.push(x)
      if (depth < 200) for (const c of kids.get(x) ?? []) walk(c, depth + 1)
    }
    walk(id)
    if (opts?.expectedSubtree) {
      const sorted = [...all].sort()
      if (
        sorted.length !== opts.expectedSubtree.length ||
        sorted.some((x, idx) => x !== opts.expectedSubtree![idx])
      ) {
        await this.reload()
        return false
      }
      if (opts.expectedParents || opts.expectedTrashed) {
        for (const x of sorted) {
          const row = byId.get(x)
          if (!row) { await this.reload(); return false }
          if (opts.expectedParents && (row.parent ?? '') !== opts.expectedParents[x]) { await this.reload(); return false }
          if (opts.expectedTrashed && Boolean(row.trashed) !== opts.expectedTrashed[x]) { await this.reload(); return false }
        }
      }
    }
    const done: string[] = []
    try {
      for (const x of all) {
        await this.rt.client.purge(x)
        done.push(x)
      }
    } finally {
      if (done.length > 0) this.rt.written({ ents: done })
      await this.reload().catch(() => undefined)
    }
    return true
  }
  async emptyTrash(): Promise<void> { for (const p of [...this.tree.trash]) await this.purge(p.id) }
  /** Ticks (or unticks) a checklist item of a page, found by its block id, in one Yjs transaction: the page itself changes. */
  /** `ordinal` (the item's place among the page's checklist items) is used only for an item that has no block id yet: a page written before it was ever edited. */
  async setTaskChecked(page: string, blockId: string, checked: boolean, ordinal = -1): Promise<void> {
    const h = await this.openDoc(page)
    try {
      setDocTaskChecked(h.ydoc, { blockId, ordinal }, checked)
      await h.flush()
    } finally { await this.closeDoc(page) }
  }
  /** The Inbox of the Tasks screen: an ordinary page (so it merges, syncs and exports like any other) that the settings name and the tree hides. */
  inboxId(): string | undefined { const v = this.data.settings.inbox; return typeof v === 'string' && this.data.pages.some(p => p.id === v) ? v : undefined }
  async ensureInbox(): Promise<string> {
    const have = this.inboxId(); if (have) return have
    const id = await createPage(this.rt.client, { parent: '', title: t('Inbox') })
    await this.mutate([this.ws], c => setSetting(c, 'inbox', id))
    await this.wrote(id)
    return id
  }
  /** A board: a page that is one whole drawing (the settings mark it; one register per board, so two devices never overwrite each other). */
  isBoard(id: string): boolean { return this.data.settings[`board:${id}`] === true }
  async newBoard(parent = ''): Promise<string> {
    const id = await this.newPage(parent, '')
    await this.mutate([this.ws], c => setSetting(c, `board:${id}`, true))
    return id
  }
  isFolder(id: string): boolean { return this.data.settings[`folder:${id}`] === true }
  async newFolder(parent = '', title = ''): Promise<string> {
    const id = await this.newPage(parent, title)
    await this.mutate([this.ws], c => setSetting(c, `folder:${id}`, true))
    return id
  }
  /** A to-do list: a page the settings mark as a list (one register per list, so two devices never overwrite each other). */
  isTodoList(id: string): boolean { return this.data.settings[`list:${id}`] === true }
  async newTodoList(title: string): Promise<string> {
    const content = taskListTemplate({ today: t('Today'), week: t('This week'), later: t('Later') })
    const id = await this.newTemplatePage(title, content)
    await setPageMeta(this.rt.client, id, { icon: 'i:list' })
    await this.mutate([this.ws], c => setSetting(c, `list:${id}`, true))
    await this.wrote(id)
    return id
  }
  /** Adds a checklist item at the end of a page: into its last checklist, or a new one. One Yjs transaction. */
  async appendTask(page: string, text: string): Promise<void> {
    const h = await this.openDoc(page)
    try {
      appendDocTask(h.ydoc, text)
      await h.flush()
    } finally { await this.closeDoc(page) }
  }
  /** Removes a checklist item (found by its block id) from a page. */
  async removeTask(page: string, blockId: string): Promise<void> {
    const h = await this.openDoc(page)
    try {
      removeDocTask(h.ydoc, { blockId })
      await h.flush()
    } finally { await this.closeDoc(page) }
  }
  /** A copy of a page (title, look and body) under `parent`, with the id the caller already handed out. */
  async duplicatePage(id: string, parent: string, newId: string): Promise<void> {
    await this.flushTitle(id)
    const src = this.data.pages.find(p => p.id === id); if (!src) return
    if (src.type === 'database') throw new Error('Database duplication requires its structured data')
    const h = await this.openDoc(id); let json: PMJson
    try { json = project(h.ydoc) } finally { await this.closeDoc(id) }
    const siblings = this.children(parent)
    await createPage(this.rt.client, { parent, title: src.title, before: siblings.at(-1)?.page.sortKey ?? null }, newId)
    await this.setMeta(newId, { icon: src.icon ?? '', cover: src.cover || null, status: src.status ?? '' })
    for (const kind of ['board', 'list', 'folder']) {
      if (this.data.settings[`${kind}:${id}`] === true) await this.mutate([this.ws], c => setSetting(c, `${kind}:${newId}`, true))
    }
    for (const tid of this.data.pageTags.get(id) ?? []) await tagPage(this.rt.client, newId, tid, true)
    await this.writeBody(newId, json)
    await this.wrote(newId)
  }
  /** Adds a tag to a page (creating the tag the first time its name is used) or removes it. */
  async tagPageByName(id: string, name: string, on: boolean) {
    const key = normalizeFa(name.trim())
    if (!key) return
    let tag = this.data.tags.find(x => normalizeFa(x.name) === key)
    let tagId = tag?.id
    if (!tagId && on) tagId = await createTag(this.rt.client, { name: name.trim() })
    if (!tagId) return
    await tagPage(this.rt.client, id, tagId, on)
    this.rt.written({ ents: [id, tagId] })
    await this.reload()
  }
  /** Adds a tag to one flashcard (creating the tag the first time its name is used) or removes it. */
  async tagCardByName(cardId: string, name: string, on: boolean) {
    const key = normalizeFa(name.trim())
    if (!key) return
    let tagId = this.data.tags.find(x => normalizeFa(x.name) === key)?.id
    if (!tagId && on) tagId = await createTag(this.rt.client, { name: name.trim() })
    if (!tagId) return
    await tagCard(this.rt.client, cardId, tagId, on)
    this.rt.written({ ents: [cardId, tagId] })
    await this.reload()
  }
  /** Page metadata (status, icon, favorite): one register each. */
  async setMeta(id: string, patch: Parameters<typeof setPageMeta>[2]) { await setPageMeta(this.rt.client, id, patch); await this.wrote(id) }
  async trash(id: string) { await trashPage(this.rt.client, id); await this.wrote(id) }
  async restore(id: string) { await restorePage(this.rt.client, id); await this.wrote(id) }

  // ---- documents ----
  async openDoc(id: string): Promise<DocHandle> {
    this.docRefs.set(id, (this.docRefs.get(id) ?? 0) + 1)
    try {
      // A fast page switch may return while the previous handle is still flushing/closing.
      // Loop until all in-flight closes settle so we never attach an editor to a destroyed Y.Doc.
      while (this.closing.has(id)) await this.closing.get(id)
      const have = this.handles.get(id)
      if (have && !have.isClosed) return have
      if (have?.isClosed) this.handles.delete(id)
      let pending = this.opening.get(id)
      if (!pending) {
        pending = DocHandle.open({
          client: this.rt.client,
          doc: id,
          onLocalWrite: d => {
            this.rt.written({ docs: [d] })
            this.search.dirty([d])
            this.scheduleVersion(d)
            this.mirror?.touch([d])
          },
          onError: e => this.fail(e),
          onTooLarge: () => { this.diverged.add(id); this.emit() },
        })
          .then(h => {
            if (!h.isClosed) this.handles.set(id, h)
            return h
          })
          .finally(() => this.opening.delete(id))
        this.opening.set(id, pending)
      }
      const handle = await pending
      if (handle.isClosed) {
        this.handles.delete(id)
        const reopened = await DocHandle.open({
          client: this.rt.client,
          doc: id,
          onLocalWrite: d => {
            this.rt.written({ docs: [d] })
            this.search.dirty([d])
            this.scheduleVersion(d)
            this.mirror?.touch([d])
          },
          onError: e => this.fail(e),
          onTooLarge: () => { this.diverged.add(id); this.emit() },
        })
        this.handles.set(id, reopened)
        return reopened
      }
      return handle
    } catch (e) {
      const left = Math.max(0, (this.docRefs.get(id) ?? 1) - 1)
      if (left > 0) this.docRefs.set(id, left)
      else this.docRefs.delete(id)
      throw e
    }
  }
  /** The newest pages and databases (live: not trashed, not under a trashed page), without sorting the whole list: one pass keeping the best `n`. */
  recent(n: number): PageRow[] {
    const top: PageRow[] = []
    for (const p of this.data.pages) {
      if (!this.isLive(p.id)) continue
      if (top.length < n || p.createdAt > top[top.length - 1]!.createdAt) {
        let i = top.length
        while (i > 0 && top[i - 1]!.createdAt < p.createdAt) i--
        top.splice(i, 0, p)
        if (top.length > n) top.pop()
      }
    }
    return top
  }
  /** Pages and databases whose title contains `query` (Persian-aware), at most `limit`; one pass, no index (search is M10). */
  searchTitles(query: string, limit: number): PageRow[] {
    const q = normalizeFa(query).trim()
    const out: PageRow[] = []
    for (const p of this.data.pages) {
      if (!this.isLive(p.id)) continue
      if (!q || normalizeFa(p.title).includes(q)) { out.push(p); if (out.length >= limit) break }
    }
    return out
  }
  /** One screenful of the "all pages" table: filtered, newest first, `size` rows from `offset`; `total` is the number of matches. */
  pageSlice(query: string, offset: number, size: number): { rows: PageRow[]; total: number } {
    const q = normalizeFa(query).trim()
    const rows = this.data.pages.filter(p => this.isLive(p.id) && (!q || normalizeFa(p.title).includes(q)))
    rows.sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
    return { rows: rows.slice(offset, offset + size), total: rows.length }
  }

  /** Pages and databases a link may point to. */
  pageList(): { id: string; title: string }[] { return this.data.pages.filter(p => this.isLive(p.id) && !this.isFolder(p.id)).map(p => ({ id: p.id, title: p.title })) }
  notify(message: string) {
    this.notice = message
    this.emit()
    if (this.noticeTimer) clearTimeout(this.noticeTimer)
    this.noticeTimer = setTimeout(() => { this.notice = ''; this.emit() }, 6000)
  }

  /** A new count for the editor's `key`, so that it is rebuilt from what the store holds. */
  reopenCount(id: string): number { return this.reopens.get(id) ?? 0 }
  async reopenDoc(id: string) {
    await this.closeDoc(id, true)
    this.diverged.delete(id)
    this.reopens.set(id, this.reopenCount(id) + 1)
    this.rt.lastError = ''
    this.emit()
  }
  async closeDoc(id: string, force = false) {
    if (!force) {
      const next = Math.max(0, (this.docRefs.get(id) ?? 1) - 1)
      if (next > 0) {
        this.docRefs.set(id, next)
        const live = this.handles.get(id) ?? await this.opening.get(id)?.catch(() => undefined)
        if (live && !live.isClosed) await live.flush()
        return
      }
    }
    this.docRefs.delete(id)
    const pending = this.closing.get(id)
    if (pending) return pending
    const closing = (async () => {
      const h = this.handles.get(id) ?? await this.opening.get(id)?.catch(() => undefined)
      if (!h) return
      // Re-check ref count after awaiting an in-flight open: if a rapid return reopened this doc,
      // flush local edits and abort closing so the new editor keeps a live Y.Doc.
      if (!force && (this.docRefs.get(id) ?? 0) > 0) {
        if (!h.isClosed) await h.flush()
        return
      }
      const hadUnsaved = h.unsaved > 0
      this.handles.delete(id)
      await h.close()
      if (hadUnsaved) this.search.dirty([id], true)
    })().finally(() => this.closing.delete(id))
    this.closing.set(id, closing)
    return closing
  }

  /** On `visibilitychange` (hidden), `pagehide`, navigation back, and close: persist all pending local writes. Never throws. */
  flushAll(): Promise<unknown> {
    const flushedDocIds: string[] = []
    const jobs: Promise<unknown>[] = []
    for (const [id, h] of this.handles) {
      if (h.isClosed) continue
      if (h.unsaved > 0) flushedDocIds.push(id)
      jobs.push(h.flush())
    }
    for (const id of [...this.titles.keys()]) {
      flushedDocIds.push(id)
      jobs.push(this.flushTitle(id))
    }
    for (const pendingClose of this.closing.values()) jobs.push(pendingClose)
    return Promise.allSettled(jobs).finally(() => {
      if (flushedDocIds.length > 0) this.search.dirty(flushedDocIds, true)
    })
  }

  async status(): Promise<WsStatus> {
    const outbox = await this.rt.store.run(async tx => (await tx.listOutbox(1_000_000)).length)
    return {
      leader: this.rt.coord?.isLeader ?? false,
      online: navigator.onLine && !this.rt.offline && !this.rt.lastError,
      outbox,
      unsaved: [...this.handles.values()].reduce((n, h) => n + h.unsaved, 0) + this.titles.size,
      lastSyncAt: this.rt.lastSyncAt,
      persisted: this.rt.persisted,
      lastError: this.rt.lastError,
      upgradeRequired: this.rt.upgradeRequired,
      files: { ...this.rt.blobStatus(), pending: (await this.rt.blobs.pending()).length },
    }
  }

  async stop() {
    await this.flushAll()
    this.search.stop()
    this.mirror?.stop()
    this.rt.stop()
    for (const id of [...this.handles.keys()]) await this.closeDoc(id, true)
  }
}
