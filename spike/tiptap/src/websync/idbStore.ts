// The app's browser data seen as a sync vault: `SyncStore` over IndexedDB (`not.db`: pages, kv, db_records) plus a small
// database of its own (`not.sync`: page states, the sync bookkeeping, the trash).
//
//   pages-state/<uuid>.bin   a Yjs state per page. Local edits arrive as page JSON in `pages`; `prepare` folds them into the
//                            state (the same ingest the desktop does), and a state that arrives is projected back into `pages`.
//   pages/<id>.json          only pages that cannot be states (database pages, ids that are not uuids): the page itself.
//   kv/<name>.json           the settings-like values the vault syncs (a fixed list; nothing else in `kv` ever leaves).
//   databases/<dir>/<id>.json  database records (`db_records`).
//
// Everything is written the way the desktop writes it (compact JSON, `canonical_json` of the core), so a file that is only
// read and saved again is byte-identical and never looks edited.

import type { Core, LocalFile, SyncStore, Bookkeeping, SyncStateData } from './engine'

export const SYNC_DB = 'not.sync'
/** The `kv` entries that are part of a vault (the rest of `kv` is private to this browser). */
export const SYNCED_KV = ['settings', 'templates', 'tags', 'srs', 'reviewlog', 'savedSearches', 'tasksInbox', 'preferences', 'workspace'] as const
const KINDS: [string, string][] = [['container', 'containers'], ['source', 'sources'], ['property', 'properties'], ['view', 'views'], ['relation', 'relations'], ['edge', 'edges'], ['template', 'templates'], ['workflow', 'workflows'], ['comment', 'comments'], ['principal', 'principals'], ['grant', 'grants'], ['event', 'events'], ['allocator', 'allocators']]
const TRASH_KEEP_MS = 7 * 24 * 3600 * 1000

const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error) })
const done = (tx: IDBTransaction) => new Promise<void>((ok, bad) => { tx.oncomplete = () => ok(); tx.onerror = () => bad(tx.error); tx.onabort = () => bad(tx.error ?? new Error('aborted')) })

/** The file name of a record id, as the desktop encodes it (database/mod.rs `enc`). */
export function encodeRecordId(id: string): string {
  let out = ''
  for (const b of new TextEncoder().encode(id)) out += /[A-Za-z0-9_-]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : `~${b.toString(16).padStart(2, '0')}`
  return out
}
const dirOf = (kind: string) => KINDS.find(([k]) => k === kind)?.[1]
const kindOf = (dir: string) => KINDS.find(([, d]) => d === dir)?.[0]

/** `pending`: the state is saved but the page in `not.db` is not yet rewritten from it (two databases cannot share a transaction). */
interface StateRow { id: string; blob: Uint8Array; proj: string; mtime: number; pending?: boolean }

export function openSyncDb(): Promise<IDBDatabase> {
  return new Promise((ok, bad) => {
    const r = indexedDB.open(SYNC_DB, 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('states', { keyPath: 'id' })
      r.result.createObjectStore('meta')
      r.result.createObjectStore('trash', { autoIncrement: true })
    }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => bad(r.error)
  })
}

export class IdbBookkeeping implements Bookkeeping {
  private readonly open: () => Promise<IDBDatabase>
  private readonly key: string
  constructor(open: () => Promise<IDBDatabase>, vault: string) {
    this.open = open
    this.key = `state:${vault}`
  }
  async load() {
    return ((await req((await this.open()).transaction('meta').objectStore('meta').get(this.key))) as SyncStateData | undefined) ?? null
  }
  async save(s: SyncStateData) {
    const tx = (await this.open()).transaction('meta', 'readwrite')
    tx.objectStore('meta').put(s, this.key)
    await done(tx)
  }
}

export interface IdbStoreOptions {
  /** `not.db` of the app (`db()` in src/db.ts) */
  main: () => Promise<IDBDatabase>
  sync: () => Promise<IDBDatabase>
  core: Core & { page_state_migrate(id: string, page: string): [Uint8Array, string] | undefined; page_state_project(blob: Uint8Array): string; page_state_ingest(blob: Uint8Array, from: string, to: string): Uint8Array }
  /** told what changed in the app's data, so open screens reload (documents and databases publish on BroadcastChannels) */
  notify?: (what: { pages: boolean; kv: string[]; records: { kind: string; id: string }[] }) => void
  now?: () => number
}

export class IdbSyncStore implements SyncStore {
  private readonly o: IdbStoreOptions
  /** pages that could not become states (database pages, ids that are not uuids): synced as `pages/<id>.json` */
  private plain = new Map<string, unknown>()
  constructor(o: IdbStoreOptions) {
    this.o = o
  }
  private now() { return (this.o.now ?? Date.now)() }

  async prepare() {
    const { core } = this.o
    const main = await this.o.main(), sync = await this.o.sync()
    const states = new Map(((await req(sync.transaction('states').objectStore('states').getAll())) as StateRow[]).map(s => [s.id, s]))

    // a state whose page was not rewritten yet (the tab closed between the two databases): finish that first, from the state
    for (const row of states.values()) {
      if (!row.pending) continue
      const tx = main.transaction('pages', 'readwrite')
      tx.objectStore('pages').put(JSON.parse(row.proj))
      await done(tx)
      row.pending = false
      const stx = sync.transaction('states', 'readwrite')
      stx.objectStore('states').put(row)
      await done(stx)
    }
    // read the pages only now: the repair above may have just written some
    const pages = (await req(main.transaction('pages').objectStore('pages').getAll())) as { id: string }[]
    const out: StateRow[] = []
    const rewrite: unknown[] = []
    const gone: string[] = []
    this.plain = new Map()
    for (const page of pages) {
      const text = JSON.stringify(page)
      const row = states.get(page.id)
      try {
        if (!row) {
          // the desktop's own decision (core): ordinary pages only, block ids made unique
          const m = core.page_state_migrate(page.id, text)
          if (!m) { this.plain.set(page.id, page); continue }
          out.push({ id: page.id, blob: m[0], proj: m[1], mtime: this.now(), pending: true })
          rewrite.push(JSON.parse(m[1]))
        } else if (!sameJson(core, text, row.proj)) {
          const blob = core.page_state_ingest(row.blob, row.proj, text)
          if (!equalBytes(blob, row.blob)) out.push({ id: page.id, blob, proj: core.page_state_project(blob), mtime: this.now() })
        }
      } catch {
        if (!row) this.plain.set(page.id, page) // cannot be a state (e.g. an id that is not a uuid): synced as the page itself
        // a page that already is a state stays one; the edit it could not take in is retried next round
      }
    }
    const seen = new Set(pages.map(p => p.id))
    for (const [id, row] of states) if (!seen.has(id) && !row.pending) gone.push(id)
    if (out.length) {
      const tx = sync.transaction('states', 'readwrite')
      for (const r of out) tx.objectStore('states').put(r)
      await done(tx)
    }
    if (rewrite.length) {
      const tx = main.transaction('pages', 'readwrite')
      for (const p of rewrite) tx.objectStore('pages').put(p)
      await done(tx)
      const stx = sync.transaction('states', 'readwrite')
      for (const r of out) if (r.pending) stx.objectStore('states').put({ ...r, pending: false })
      await done(stx)
    }
    if (gone.length) {
      const tx = sync.transaction('states', 'readwrite')
      for (const id of gone) tx.objectStore('states').delete(id)
      await done(tx)
    }
    await this.pruneTrash(sync)
  }

  /** What this store keeps. Anything else on the server (attachments, unknown settings, other record kinds) is not ours to touch. */
  accepts(path: string): boolean {
    if (/^pages-state\/[0-9a-f-]{36}\.bin$/.test(path) || /^pages\/[A-Za-z0-9_-]{1,80}\.json$/.test(path)) return true
    const kv = /^kv\/(.+)\.json$/.exec(path)
    if (kv) return (SYNCED_KV as readonly string[]).includes(kv[1])
    return this.recordKey(path) !== null
  }

  async list(): Promise<Map<string, LocalFile>> {
    const { core } = this.o
    const out = new Map<string, LocalFile>()
    const sync = await this.o.sync(), main = await this.o.main()
    for (const s of (await req(sync.transaction('states').objectStore('states').getAll())) as StateRow[]) out.set(`pages-state/${s.id}.bin`, { md5: core.md5_hex(s.blob), size: s.blob.length, mtime: s.mtime })
    for (const [id, page] of this.plain) {
      const b = core.canonical_json(JSON.stringify(page))
      out.set(`pages/${id}.json`, { md5: core.md5_hex(b), size: b.length, mtime: 0 })
    }
    for (const key of SYNCED_KV) {
      const v = await req(main.transaction('kv').objectStore('kv').get(key))
      if (v === undefined) continue
      const b = core.canonical_json(JSON.stringify(v))
      out.set(`kv/${key}.json`, { md5: core.md5_hex(b), size: b.length, mtime: 0 })
    }
    const store = main.transaction('db_records').objectStore('db_records')
    const [keys, rows] = [(await req(store.getAllKeys())) as string[], (await req(store.getAll())) as { id?: string }[]]
    keys.forEach((k, i) => {
      const [kind, ...rest] = String(k).split('/')
      const dir = dirOf(kind)
      if (!dir || !rest.length) return
      const b = core.canonical_json(JSON.stringify(rows[i]))
      out.set(`databases/${dir}/${encodeRecordId(rest.join('/'))}.json`, { md5: core.md5_hex(b), size: b.length, mtime: 0 })
    })
    return out
  }

  async read(path: string): Promise<Uint8Array | null> {
    const { core } = this.o
    const main = await this.o.main()
    if (path.startsWith('pages-state/')) {
      const row = (await req((await this.o.sync()).transaction('states').objectStore('states').get(path.slice(12, 48)))) as StateRow | undefined
      return row?.blob ?? null
    }
    const page = /^pages\/(.+)\.json$/.exec(path)
    if (page) return this.plain.has(page[1]) ? core.canonical_json(JSON.stringify(this.plain.get(page[1]))) : null
    const kv = /^kv\/(.+)\.json$/.exec(path)
    if (kv) {
      const v = await req(main.transaction('kv').objectStore('kv').get(kv[1]))
      return v === undefined ? null : core.canonical_json(JSON.stringify(v))
    }
    const rec = this.recordKey(path)
    if (rec) {
      const v = await req(main.transaction('db_records').objectStore('db_records').get(rec))
      return v === undefined ? null : core.canonical_json(JSON.stringify(v))
    }
    return null
  }

  private recordKey(path: string): string | null {
    const m = /^databases\/([a-z]+)\/(.+)\.json$/.exec(path)
    const kind = m && kindOf(m[1])
    if (!m || !kind) return null
    return `${kind}/${decodeRecordId(m[2])}`
  }

  async write(path: string, bytes: Uint8Array) {
    const { core } = this.o
    const main = await this.o.main()
    const change = { pages: false, kv: [] as string[], records: [] as { kind: string; id: string }[] }
    if (path.startsWith('pages-state/')) {
      const id = path.slice(12, 48)
      const proj = core.page_state_project(bytes)
      const row: StateRow = { id, blob: bytes, proj, mtime: this.now(), pending: true }
      const tx = (await this.o.sync()).transaction('states', 'readwrite')
      tx.objectStore('states').put(row)
      await done(tx)
      const ptx = main.transaction('pages', 'readwrite')
      ptx.objectStore('pages').put(JSON.parse(proj))
      await done(ptx)
      const dtx = (await this.o.sync()).transaction('states', 'readwrite')
      dtx.objectStore('states').put({ ...row, pending: false })
      await done(dtx)
      change.pages = true
    } else if (/^pages\/(.+)\.json$/.test(path)) {
      const ptx = main.transaction('pages', 'readwrite')
      ptx.objectStore('pages').put(JSON.parse(new TextDecoder().decode(bytes)))
      await done(ptx)
      change.pages = true
    } else if (/^kv\/(.+)\.json$/.test(path)) {
      const key = /^kv\/(.+)\.json$/.exec(path)![1]
      if (!(SYNCED_KV as readonly string[]).includes(key)) throw new Error(`unsupported path ${path}`)
      const tx = main.transaction('kv', 'readwrite')
      tx.objectStore('kv').put(JSON.parse(new TextDecoder().decode(bytes)), key)
      await done(tx)
      change.kv.push(key)
    } else {
      const key = this.recordKey(path)
      if (!key) throw new Error(`unsupported path ${path}`)
      const tx = main.transaction('db_records', 'readwrite')
      tx.objectStore('db_records').put(JSON.parse(new TextDecoder().decode(bytes)), key)
      await done(tx)
      const [kind, ...id] = key.split('/')
      change.records.push({ kind, id: id.join('/') })
    }
    this.o.notify?.(change)
  }

  async remove(path: string) {
    const main = await this.o.main()
    const change = { pages: false, kv: [] as string[], records: [] as { kind: string; id: string }[] }
    if (path.startsWith('pages-state/')) {
      const id = path.slice(12, 48)
      // the page first: if the tab closes in between, the state is left without a page, which reads as "deleted here" and
      // is sent as the deletion that was already meant; the other order would leave a page that gets a new state and returns
      const ptx = main.transaction('pages', 'readwrite')
      ptx.objectStore('pages').delete(id)
      await done(ptx)
      const tx = (await this.o.sync()).transaction('states', 'readwrite')
      tx.objectStore('states').delete(id)
      await done(tx)
      change.pages = true
    } else if (/^pages\/(.+)\.json$/.test(path)) {
      const ptx = main.transaction('pages', 'readwrite')
      ptx.objectStore('pages').delete(/^pages\/(.+)\.json$/.exec(path)![1])
      await done(ptx)
      change.pages = true
    } else if (/^kv\/(.+)\.json$/.test(path)) {
      const key = /^kv\/(.+)\.json$/.exec(path)![1]
      if (!(SYNCED_KV as readonly string[]).includes(key)) throw new Error(`unsupported path ${path}`)
      const tx = main.transaction('kv', 'readwrite')
      tx.objectStore('kv').delete(key)
      await done(tx)
      change.kv.push(key)
    } else {
      const key = this.recordKey(path)
      if (!key) throw new Error(`unsupported path ${path}`)
      const tx = main.transaction('db_records', 'readwrite')
      tx.objectStore('db_records').delete(key)
      await done(tx)
      const [kind, ...id] = key.split('/')
      change.records.push({ kind, id: id.join('/') })
    }
    this.o.notify?.(change)
  }

  async trash(path: string, bytes: Uint8Array, why: 'conflict' | 'deleted-elsewhere') {
    const tx = (await this.o.sync()).transaction('trash', 'readwrite')
    tx.objectStore('trash').add({ path, bytes, why, at: this.now() })
    await done(tx)
  }

  /** What the sync set aside, newest first (for a "recently replaced" screen). */
  async trashed() {
    const tx = (await this.o.sync()).transaction('trash')
    return ((await req(tx.objectStore('trash').getAll())) as { path: string; bytes: Uint8Array; why: string; at: number }[]).sort((a, b) => b.at - a.at)
  }

  private async pruneTrash(sync: IDBDatabase) {
    const tx = sync.transaction('trash', 'readwrite')
    const cur = tx.objectStore('trash').openCursor()
    cur.onsuccess = () => {
      const c = cur.result
      if (!c) return
      if (this.now() - (c.value as { at: number }).at > TRASH_KEEP_MS) c.delete()
      c.continue()
    }
    await done(tx)
  }
}

export function decodeRecordId(enc: string): string {
  const bytes: number[] = []
  for (let i = 0; i < enc.length; i++) {
    if (enc[i] === '~' && /^[0-9a-f]{2}$/.test(enc.slice(i + 1, i + 3))) {
      bytes.push(parseInt(enc.slice(i + 1, i + 3), 16))
      i += 2
    } else bytes.push(enc.charCodeAt(i))
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

const equalBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])
/** The same JSON value, whatever the spelling (key order, spacing): both sides go through the core's serializer. */
const sameJson = (core: Pick<Core, 'canonical_json'>, a: string, b: string) => equalBytes(core.canonical_json(a), core.canonical_json(b))
