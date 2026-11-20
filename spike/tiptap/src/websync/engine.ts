// The web sync engine. It decides with the same Rust core the desktop uses (WASM: `sync_plan`, the merges, md5, the JSON
// serializer) and does only I/O itself: the server through `Hub`, local data through a `SyncStore`.
//
// The web syncs vaults whose pages are Yjs states (`pages-state/<uuid>.bin`, server `min_api` >= 2). A page that cannot
// be a state (a database page, an id that is not a uuid) is still a plain `pages/<id>.json` there, and the web syncs that
// too, merging database pages cell by cell. Conflict copies (`pages/<id> (cloud).json`), `history/` and `.trash/` are not
// its business: it neither downloads nor deletes them.
//
// A round: ask the store to fold local edits into its states (`prepare`), read the server's files and the local ones, let
// `sync_plan` say what to do per path, then do it: downloads and merges first, deletions (held when there are many),
// uploads last. Nothing is ever dropped without a copy: the losing side of a conflict and every file a deletion removes
// go to `store.trash`.

import { Hub, HubError, opId, sha256Hex, type CommitOp, type RemoteEntry } from './hub'

/** The functions of the WASM core the engine uses (the built `nevis_wasm.js`). */
export interface Core {
  sync_plan(input: string): string
  md5_hex(bytes: Uint8Array): string
  canonical_json(text: string): Uint8Array
  merge_db_records(a: string, b: string): string
  merge_db_pages(a: string, b: string): string
  page_state_merge(local: Uint8Array, remote: Uint8Array): Uint8Array
  page_state_same_genesis(a: Uint8Array, b: Uint8Array): boolean
  page_state_check(pageId: string, blob: Uint8Array): void
  /** the merge of a kv file (flashcard schedules, review counters); undefined when that file has none */
  merge_kv(path: string, local: Uint8Array, remote: Uint8Array): Uint8Array | undefined
}

export interface LocalFile {
  md5: string
  size: number
  mtime: number
}

/** Where the synced files live on this device. Paths are the vault paths (`pages-state/<uuid>.bin`, `kv/x.json`, ...). */
export interface SyncStore {
  /** Whether this store can hold `path`. A path it cannot hold is left alone on both sides: not downloaded, and never
   * mistaken for "deleted here" later (a file that was never stored locally must not delete the server's copy). */
  accepts?(path: string): boolean
  /** Folds edits made since the last round into the files (a page edited as JSON becomes a new state). Optional. */
  prepare?(): Promise<void>
  list(): Promise<Map<string, LocalFile>>
  read(path: string): Promise<Uint8Array | null>
  write(path: string, bytes: Uint8Array): Promise<void>
  remove(path: string): Promise<void>
  /** Keeps a copy of bytes the sync is about to replace or remove. Optional, but a store without it loses the loser. */
  trash?(path: string, bytes: Uint8Array, why: 'conflict' | 'deleted-elsewhere'): Promise<void>
}

export interface Entry {
  base: string
  remote_id: string
  seen: string[]
}

export interface HeldDelete {
  path: string
  side: 'local' | 'remote'
  base_md5: string
}

export interface SyncStateData {
  v: 1
  /** `user@server`: another account is another cloud */
  account: string
  vault: string
  epoch: string
  files: Record<string, Entry>
  held: HeldDelete[]
  /** the person confirmed the held deletions; used up by the next round */
  allowDeletesOnce: boolean
}

export interface Bookkeeping {
  load(): Promise<SyncStateData | null>
  save(state: SyncStateData): Promise<void>
}

export interface Report {
  uploaded: string[]
  downloaded: string[]
  merged: string[]
  /** local copies replaced by the other side in a conflict that cannot be merged */
  conflicts: string[]
  deleted: string[]
  held: HeldDelete[]
  errors: { path: string; code: string }[]
}

export interface EngineConfig {
  hub: Hub
  vault: string
  /** `user@server` */
  account: string
  core: Core
  store: SyncStore
  bookkeeping: Bookkeeping
}

const SYNCED = ['pages-state/', 'databases/', 'kv/']
const PAGE_JSON = /^pages\/([A-Za-z0-9_-]{1,80})\.json$/
export const isSynced = (p: string) => PAGE_JSON.test(p) || (SYNCED.some(r => p.startsWith(r)) && (!p.startsWith('pages-state/') || /^pages-state\/[0-9a-f-]{36}\.bin$/.test(p)))
/** `pages/<id>.json` of a page that has a state (here or on the server) is derived from it and is not synced. */
const stateOf = (p: string) => PAGE_JSON.exec(p)?.[1]
const SEEN_MAX = 8
const BULK_MIN = 5
const BATCH = 50
const dec = new TextDecoder()
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

type Action = { action: 'upload' | 'download' | 'delete_local' | 'delete_remote' | 'record' | 'conflict' | 'forget'; path: string }

export const freshState = (account: string, vault: string): SyncStateData => ({ v: 1, account, vault, epoch: '', files: {}, held: [], allowDeletesOnce: false })

export async function syncOnce(cfg: EngineConfig): Promise<Report> {
  const { hub, vault, core, store, bookkeeping } = cfg
  const rep: Report = { uploaded: [], downloaded: [], merged: [], conflicts: [], deleted: [], held: [], errors: [] }
  let state = (await bookkeeping.load()) ?? freshState(cfg.account, vault)
  if (state.account && state.account !== cfg.account) throw new HubError('account_changed')
  if (state.vault && state.vault !== vault) throw new HubError('vault_mismatch')
  state.account = cfg.account
  state.vault = vault

  await store.prepare?.()
  const snap = await hub.snapshot(vault)
  // another epoch = the server was restored from a backup: start over from what both sides hold (only adds, never deletes)
  if (state.epoch && state.epoch !== snap.epoch) state = { ...freshState(cfg.account, vault) }
  state.epoch = snap.epoch

  const holds = (p: string) => isSynced(p) && (store.accepts?.(p) ?? true)
  const listed = new Map([...(await store.list())].filter(([p]) => holds(p)))
  const withState = new Set<string>()
  for (const f of snap.files) if (!f.deleted && f.path.startsWith('pages-state/')) withState.add(f.path.slice(12, 48))
  for (const p of listed.keys()) if (p.startsWith('pages-state/')) withState.add(p.slice(12, 48))
  const derived = (p: string) => {
    const id = stateOf(p)
    return id !== undefined && withState.has(id)
  }
  const remote = new Map<string, RemoteEntry>(snap.files.filter(f => !f.deleted && holds(f.path) && !derived(f.path)).map(f => [f.path, f]))
  const local = new Map([...listed].filter(([p]) => !derived(p)))
  for (const p of Object.keys(state.files)) if (derived(p)) delete state.files[p] // it became a state: the JSON is no longer synced
  const entry = (p: string) => state.files[p]
  const record = (p: string, md5: string, rev: number) => {
    const seen = [...(entry(p)?.seen ?? []).filter(m => m !== md5), md5].slice(-SEEN_MAX)
    state.files[p] = { base: md5, remote_id: String(rev), seen }
  }

  const plan: Action[] = JSON.parse(
    core.sync_plan(
      JSON.stringify({
        local: Object.fromEntries(local),
        remote: Object.fromEntries([...remote].map(([p, f]) => [p, { id: String(f.rev), path: p, md5: f.md5, modified_ms: 0 }])),
        base: state.files,
      }),
    ),
  )
  const by = (a: Action['action']) => plan.filter(x => x.action === a).map(x => x.path)

  const guard = async (path: string, fn: () => Promise<void>) => {
    try {
      await fn()
    } catch (e) {
      if (e instanceof HubError && (e.code === 'network' || e.code === 'unauthorized' || e.code === 'upgrade_required')) throw e
      rep.errors.push({ path, code: e instanceof HubError ? e.code : e instanceof Error ? e.message : 'failed' })
    }
  }

  for (const p of by('forget')) delete state.files[p]
  for (const p of by('record')) record(p, local.get(p)!.md5, remote.get(p)!.rev)

  for (const p of by('download'))
    await guard(p, async () => {
      const r = remote.get(p)!
      const bytes = await hub.getBlob(vault, r.sha256)
      if (core.md5_hex(bytes) !== r.md5) throw new HubError('hash_mismatch')
      if (p.startsWith('pages-state/')) core.page_state_check(p.slice(12, 48), bytes)
      await store.write(p, bytes)
      record(p, r.md5, r.rev)
      rep.downloaded.push(p)
    })

  const writes: { path: string; bytes: Uint8Array; baseRev: number; md5: string }[] = []
  for (const p of by('conflict'))
    await guard(p, async () => {
      const out = await resolve(cfg, p, remote.get(p)!, rep)
      if (out?.kind === 'upload') writes.push(out)
      else if (out?.kind === 'adopt') record(p, out.md5, out.rev) // the merge came out as the server's copy: nothing to send
    })

  // deletions: many at once wait for the person
  const dels: HeldDelete[] = [
    ...by('delete_local').map(p => ({ path: p, side: 'local' as const, base_md5: entry(p)?.base ?? local.get(p)!.md5 })),
    ...by('delete_remote').map(p => ({ path: p, side: 'remote' as const, base_md5: entry(p)?.base ?? remote.get(p)!.md5 })),
  ]
  const known = Math.max(local.size, remote.size)
  const confirmed = state.allowDeletesOnce
  const hold = dels.length > Math.max(BULK_MIN, Math.floor(known / 5)) && !confirmed
  state.allowDeletesOnce = false
  state.held = hold ? dels : []
  rep.held = state.held
  if (!hold) {
    const remoteDeletes: CommitOp[] = []
    for (const d of dels)
      if (d.side === 'local')
        await guard(d.path, async () => {
          const bytes = await store.read(d.path)
          if (bytes) await store.trash?.(d.path, bytes, 'deleted-elsewhere')
          await store.remove(d.path)
          delete state.files[d.path]
          rep.deleted.push(d.path)
        })
      else remoteDeletes.push({ op: 'delete', path: d.path, base_rev: remote.get(d.path)!.rev })
    for (let i = 0; i < remoteDeletes.length; i += BATCH) {
      const ops = remoteDeletes.slice(i, i + BATCH)
      // the server's own limit on mass deletions is a second guard behind the hold above: it is lifted only for deletions
      // the person has just confirmed
      const res = await hub.commit(vault, opId(), ops, { confirmBulk: confirmed })
      res.results.forEach((r, j) => {
        if (r.ok) {
          delete state.files[ops[j].path]
          rep.deleted.push(ops[j].path)
        } else rep.errors.push({ path: ops[j].path, code: r.error ?? 'failed' })
      })
    }
  }

  // uploads (and the merged results of conflicts)
  for (const p of by('upload'))
    await guard(p, async () => {
      const bytes = await store.read(p)
      if (!bytes) return
      writes.push({ path: p, bytes, baseRev: Number(entry(p)?.remote_id ?? remote.get(p)?.rev ?? 0), md5: core.md5_hex(bytes) })
    })
  for (let i = 0; i < writes.length; i += BATCH) {
    const batch = writes.slice(i, i + BATCH)
    const ops: CommitOp[] = []
    for (const w of batch) ops.push({ op: 'put', path: w.path, base_rev: w.baseRev, sha256: await hub.putBlob(vault, w.bytes, await sha256Hex(w.bytes)) })
    const res = await hub.commit(vault, opId(), ops)
    res.results.forEach((r, j) => {
      const w = batch[j]
      if (r.ok && r.rev !== undefined) {
        record(w.path, w.md5, r.rev)
        if (!rep.merged.includes(w.path)) rep.uploaded.push(w.path)
      } else if (r.error !== 'conflict') rep.errors.push({ path: w.path, code: r.error ?? 'failed' }) // a conflict is decided next round
    })
  }

  await bookkeeping.save(state)
  return rep
}

type Resolved = { kind: 'upload'; path: string; bytes: Uint8Array; baseRev: number; md5: string } | { kind: 'adopt'; md5: string; rev: number } | null

/** Both sides changed `p`: merge when the kind of file has a merge, else the server's copy stays and ours is kept aside. */
async function resolve(cfg: EngineConfig, p: string, r: RemoteEntry, rep: Report): Promise<Resolved> {
  const { hub, vault, core, store } = cfg
  const theirs = await hub.getBlob(vault, r.sha256)
  if (core.md5_hex(theirs) !== r.md5) throw new HubError('hash_mismatch')
  const mine = await store.read(p)
  if (!mine) throw new HubError('local_missing')
  let merged: Uint8Array | null = null

  if (p.startsWith('pages-state/')) {
    // unrelated documents (different genesis) are never merged: every block would appear twice
    if (core.page_state_same_genesis(mine, theirs)) merged = core.page_state_merge(mine, theirs)
  } else if (PAGE_JSON.test(p)) {
    const [a, b] = [JSON.parse(dec.decode(mine)), JSON.parse(dec.decode(theirs))]
    if (a?.database && b?.database) {
      // database rows merge cell by cell; the complete version that was not kept stays recoverable
      const out = JSON.parse(core.merge_db_pages(dec.decode(mine), dec.decode(theirs))) as { merged: unknown; losers: unknown[] }
      merged = core.canonical_json(JSON.stringify(out.merged))
      for (const loser of out.losers) await store.trash?.(p, core.canonical_json(JSON.stringify(loser)), 'conflict')
    } else if (Number(a?.updatedAt ?? 0) > Number(b?.updatedAt ?? 0)) {
      merged = mine // the newer edit wins, the other version is kept aside
      await store.trash?.(p, theirs, 'conflict')
    }
  } else if (p.startsWith('kv/')) {
    merged = core.merge_kv(p, mine, theirs) ?? null // the schedules and counters of two devices are combined, not replaced
  } else if (p.startsWith('databases/') && p.endsWith('.json')) {
    const out = JSON.parse(core.merge_db_records(dec.decode(mine), dec.decode(theirs))) as { merged: unknown; losers: unknown[] }
    merged = core.canonical_json(JSON.stringify(out.merged))
    // the complete versions the merge did not keep stay recoverable
    for (const loser of out.losers) await store.trash?.(p, core.canonical_json(JSON.stringify(loser)), 'conflict')
  }

  if (!merged) {
    await store.trash?.(p, mine, 'conflict')
    await store.write(p, theirs)
    rep.conflicts.push(p)
    return { kind: 'adopt', md5: r.md5, rev: r.rev }
  }
  await store.write(p, merged)
  rep.merged.push(p)
  if (same(merged, theirs)) return { kind: 'adopt', md5: r.md5, rev: r.rev }
  return { kind: 'upload', path: p, bytes: merged, baseRev: r.rev, md5: core.md5_hex(merged) }
}

/** The person confirmed the deletions listed in `held`: the next round carries them out. */
export async function allowHeldDeletes(bookkeeping: Bookkeeping) {
  const s = await bookkeeping.load()
  if (!s) return
  s.allowDeletesOnce = true
  await bookkeeping.save(s)
}
