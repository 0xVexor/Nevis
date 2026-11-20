// What runs in the browser: the signed-in account, the workspace this browser is linked to, and the sync loop. One tab
// at a time runs the loop (a Web Lock); the others stay quiet. The loop syncs, then waits for news from the server (a long
// poll), for a local change (the app's BroadcastChannels), or for a timer, whichever comes first.

import { Hub, HubError, type RemoteEntry } from './hub'
import { syncOnce, freshState, type Core, type Report, type HeldDelete, type SyncStateData } from './engine'
import { IdbBookkeeping, IdbSyncStore, openSyncDb } from './idbStore'

export type SyncStatusState = 'off' | 'idle' | 'pending' | 'syncing' | 'paused' | 'error' | 'offline'
export interface Status {
  signedIn: boolean
  username: string | null
  server: string
  defaultServer: string
  syncOn: boolean
  state: SyncStatusState
  lastAt: number
  error: string
  reason: string
  vaultId: string | null
}

interface AccountRow { server: string; username: string; token: string; deviceId: string }
interface LinkRow { id: string; name: string; on: boolean }

const POLL_S = 25
const TIMER_MS = 60_000
const RETRY_MS = [2_000, 5_000, 15_000, 60_000]
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>(r => { const t = setTimeout(r, ms); signal?.addEventListener('abort', () => { clearTimeout(t); r() }, { once: true }) })
const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error) })

export interface RuntimeOptions {
  core: Core & Record<string, never> | Core
  /** `not.db` of the app */
  main: () => Promise<IDBDatabase>
  origin: string
  deviceName?: string
  /** called after a round brought changes into the app's data (reload what is open) */
  onApplied?: (what: { pages: boolean; kv: string[]; records: { kind: string; id: string }[] }) => void
}

export class WebSync {
  private readonly o: RuntimeOptions
  private syncDb: Promise<IDBDatabase> | null = null
  private hub: Hub | null = null
  private account: AccountRow | null = null
  private link: LinkRow | null = null
  private status: Status
  private listeners = new Set<(s: Status) => void>()
  private abort: AbortController | null = null
  private kicked: (() => void) | null = null
  private running = false
  private lastReport: Report | null = null
  private channels: BroadcastChannel[] = []
  ready: Promise<void>

  constructor(o: RuntimeOptions) {
    this.o = o
    this.status = { signedIn: false, username: null, server: o.origin, defaultServer: o.origin, syncOn: false, state: 'off', lastAt: 0, error: '', reason: '', vaultId: null }
    this.ready = this.restore()
  }

  private db() { return (this.syncDb ??= openSyncDb()) }
  private async meta<T>(key: string): Promise<T | undefined> { return (await req((await this.db()).transaction('meta').objectStore('meta').get(key))) as T | undefined }
  private async setMeta(key: string, v: unknown) {
    const tx = (await this.db()).transaction('meta', 'readwrite')
    if (v === undefined) tx.objectStore('meta').delete(key)
    else tx.objectStore('meta').put(v, key)
    await new Promise<void>((ok, bad) => { tx.oncomplete = () => ok(); tx.onerror = () => bad(tx.error) })
  }

  private async restore() {
    this.account = (await this.meta<AccountRow>('account')) ?? null
    this.link = (await this.meta<LinkRow>('link')) ?? null
    if (this.account) this.hub = new Hub({ base: this.account.server === this.o.origin ? '' : this.account.server, token: this.account.token })
    this.publish({ signedIn: !!this.account, username: this.account?.username ?? null, server: this.account?.server ?? this.o.origin, syncOn: !!this.link?.on, vaultId: this.link?.id ?? null, state: this.link?.on ? 'pending' : 'off' })
    if (this.link?.on && this.account) this.start()
  }

  // ───── status ─────
  current(): Status { return this.status }
  subscribe(fn: (s: Status) => void) { this.listeners.add(fn); return () => void this.listeners.delete(fn) }
  private publish(p: Partial<Status>) {
    this.status = { ...this.status, ...p }
    for (const f of this.listeners) f(this.status)
  }
  heldDeletes(): Promise<HeldDelete[]> { return this.state().then(s => s?.held ?? []) }
  private async state(): Promise<SyncStateData | null> { return this.link ? new IdbBookkeeping(() => this.db(), this.link.id).load() : null }

  // ───── account ─────
  private client(server: string): Hub { return new Hub({ base: server === this.o.origin ? '' : server.replace(/\/+$/, '') }) }
  serverHealth(server: string) { return this.client(server || this.o.origin).health().then(h => { if (h.name !== 'nevis-sync') throw new HubError('not_nevis'); return h }) }

  private async signedIn(server: string, hub: Hub, username: string, deviceId: string) {
    this.hub = hub
    this.account = { server: server || this.o.origin, username, token: hub.token!, deviceId }
    await this.setMeta('account', this.account)
    this.publish({ signedIn: true, username, server: this.account.server, error: '', reason: '' })
  }
  async register(server: string, username: string, password: string, invite: string): Promise<string> {
    const hub = this.client(server || this.o.origin)
    const r = await hub.register(username, password, this.o.deviceName ?? 'Browser', invite || undefined)
    await this.signedIn(server, hub, r.user.username ?? username, r.device.id)
    return r.recovery_key
  }
  async login(server: string, username: string, password: string) {
    const hub = this.client(server || this.o.origin)
    const r = await hub.login(username, password, this.o.deviceName ?? 'Browser')
    await this.signedIn(server, hub, r.user.username ?? username, r.device.id)
  }
  async recover(server: string, username: string, recoveryKey: string, newPassword: string): Promise<string> {
    const hub = this.client(server || this.o.origin)
    const c = await hub.api<{ challenge: string; bits: number }>('GET', '/v1/auth/challenge')
    const counter = await hub.solve(c.challenge, c.bits)
    const r = await hub.api<{ token: string; user: { username: string }; device: { id: string }; recovery_key: string }>('POST', '/v1/auth/recover', { username, recovery_key: recoveryKey, new_password: newPassword, device_name: this.o.deviceName ?? 'Browser', challenge: c.challenge, counter })
    hub.token = r.token
    await this.signedIn(server, hub, r.user?.username ?? username, r.device?.id ?? '')
    return r.recovery_key
  }
  async logout() {
    this.stop()
    try { await this.hub?.logout() } catch { /* the token is dropped here either way */ }
    this.hub = null; this.account = null
    await this.setMeta('account', undefined)
    this.publish({ signedIn: false, username: null, syncOn: false, state: 'off', error: '', reason: '' })
  }
  private need(): Hub { if (!this.hub) throw new HubError('unauthorized'); return this.hub }
  info() { return this.need().api('GET', '/v1/account') }
  revokeDevice(id: string) { return this.need().api('DELETE', `/v1/devices/${encodeURIComponent(id)}`) }
  changePassword(oldPassword: string, newPassword: string) { return this.need().api('POST', '/v1/auth/password', { old_password: oldPassword, new_password: newPassword }) }
  async newRecoveryKey(password: string): Promise<string> { return (await this.need().api<{ recovery_key: string }>('POST', '/v1/auth/recovery-key', { password })).recovery_key }
  async deleteAccount(password: string): Promise<number> {
    const r = await this.need().api<{ retention_days?: number }>('DELETE', '/v1/account', { password })
    await this.logout()
    return r.retention_days ?? 30
  }

  // ───── workspaces ─────
  async vaults(trashed = false) {
    const r = await this.need().api<{ vaults: { id: string; name: string; files: number; bytes: number; deleted_at?: number | null; min_api?: number }[] }>('GET', `/v1/vaults${trashed ? '?trashed=1' : ''}`)
    return r.vaults
  }
  restoreVault(id: string) { return this.need().api('POST', `/v1/vaults/${id}/undelete`) }
  async deleteVault(id: string): Promise<boolean> { await this.need().api('DELETE', `/v1/vaults/${id}`); return this.unlinkIf(id) }
  async purgeVault(id: string): Promise<boolean> { await this.need().api('POST', `/v1/vaults/${id}/purge`, {}); return this.unlinkIf(id) }
  private async unlinkIf(id: string) {
    if (this.link?.id !== id) return false
    await this.setSync(false)
    return true
  }

  /** Links this browser to a cloud workspace and starts syncing. Only vaults of Yjs page states (or an empty one) are taken. */
  async connect(id: string, name: string) {
    const hub = this.need()
    const v = (await this.vaults()).find(x => x.id === id)
    if (!v) throw new HubError('no_such_vault')
    if ((v.min_api ?? 0) < 2) {
      if (v.files > 0) throw new HubError('vault_not_migrated') // an older workspace: its pages are JSON files the web does not read
      await hub.api('PATCH', `/v1/vaults/${id}`, { min_api: 2 }) // empty: nothing for an older client to misread yet
    }
    this.link = { id, name, on: true }
    await this.setMeta('link', this.link)
    this.publish({ vaultId: id, syncOn: true, state: 'pending', error: '', reason: '' })
    this.start()
  }

  async setSync(on: boolean) {
    if (!on) {
      this.stop()
      if (this.link) { this.link = { ...this.link, on: false }; await this.setMeta('link', this.link) }
      this.publish({ syncOn: false, state: 'off', error: '', reason: '' })
      return
    }
    if (this.link) {
      this.link = { ...this.link, on: true }
      await this.setMeta('link', this.link)
      this.publish({ syncOn: true, state: 'pending', error: '', reason: '' })
      this.start()
      return
    }
    // a workspace of this browser that is not in the cloud yet: make it one (born with page states, so it needs protocol 2)
    const hub = this.need()
    const created = await hub.createVault('Nevis')
    await hub.api('PATCH', `/v1/vaults/${created.id}`, { min_api: 2 })
    await this.connect(created.id, created.name)
  }

  /** Forget the bookkeeping: the next round only adds (uploads what is only here, downloads what is only there). */
  async resetBookkeeping() {
    if (!this.link || !this.account) return
    await new IdbBookkeeping(() => this.db(), this.link.id).save(freshState(`${this.account.username}@${this.account.server}`, this.link.id))
    this.kick()
  }
  async confirmHeld() {
    if (!this.link) return
    const bk = new IdbBookkeeping(() => this.db(), this.link.id)
    const s = await bk.load()
    if (s) { s.allowDeletesOnce = true; await bk.save(s) }
    this.kick()
  }

  // ───── the loop ─────
  kick() { this.kicked?.() }
  now() { this.kick(); return this.nextRound() }
  private nextRound(): Promise<void> { return new Promise(r => { const off = this.subscribe(s => { if (s.state === 'idle' || s.state === 'error' || s.state === 'paused' || s.state === 'offline') { off(); r() } }) }) }

  private start() {
    if (this.running) return
    this.running = true
    this.abort = new AbortController()
    const signal = this.abort.signal
    this.listen()
    const run = async () => { try { await this.loop(signal) } finally { this.running = false } }
    if (typeof navigator !== 'undefined' && navigator.locks) void navigator.locks.request('nevis-sync-loop', { signal }, run).catch(() => { this.running = false })
    else void run()
  }
  private stop() {
    this.abort?.abort()
    this.abort = null
    for (const c of this.channels) c.close()
    this.channels = []
  }
  private listen() {
    for (const name of ['nevis-documents', 'nevis-database']) {
      if (typeof BroadcastChannel === 'undefined') break
      const c = new BroadcastChannel(name)
      c.onmessage = () => this.kick()
      this.channels.push(c)
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.kick())
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.kick() })
    }
  }

  private async loop(signal: AbortSignal) {
    let failures = 0
    let since = -1
    while (!signal.aborted && this.link?.on && this.account && this.hub) {
      this.publish({ state: 'syncing' })
      try {
        const applied = { pages: false, kv: [] as string[], records: [] as { kind: string; id: string }[] }
        const store = new IdbSyncStore({
          main: this.o.main, sync: () => this.db(), core: this.o.core as never,
          notify: w => { applied.pages ||= w.pages; applied.kv.push(...w.kv); applied.records.push(...w.records) },
        })
        const report = await syncOnce({ hub: this.hub, vault: this.link.id, account: `${this.account.username}@${this.account.server}`, core: this.o.core as Core, store, bookkeeping: new IdbBookkeeping(() => this.db(), this.link.id) })
        this.lastReport = report
        if (applied.pages || applied.kv.length || applied.records.length) this.o.onApplied?.(applied)
        failures = 0
        const held = report.held.length
        this.publish({ state: held ? 'paused' : report.errors.length ? 'error' : 'idle', lastAt: Date.now(), error: held ? String(held) : report.errors[0]?.code ? `HUB:${report.errors[0].code}` : '', reason: held ? 'NEEDS_CONFIRM' : '' })
        since = (await this.hub.state(this.link.id)).seq
      } catch (e) {
        if (signal.aborted) return
        failures++
        const code = e instanceof HubError ? e.code : 'failed'
        if (code === 'unauthorized') { this.publish({ state: 'paused', error: 'AUTH:unauthorized', reason: 'SIGNED_OUT' }); return }
        if (code === 'account_changed') { this.publish({ state: 'paused', error: `${this.account.username}@${this.account.server}`, reason: 'ACCOUNT_CHANGED' }); return }
        if (code === 'no_such_vault') { this.publish({ state: 'paused', error: 'HUB:no_such_vault', reason: 'CLOUD_GONE' }); return }
        this.publish({ state: code === 'network' ? 'offline' : 'error', error: code === 'network' ? 'NETWORK:offline' : `HUB:${code}` })
        await this.wait(signal, RETRY_MS[Math.min(failures - 1, RETRY_MS.length - 1)])
        continue
      }
      await this.waitForNews(signal, since)
    }
  }

  /** Until the server has news, something changed here, or a minute passed. */
  private async waitForNews(signal: AbortSignal, since: number) {
    const stop = new AbortController()
    const local = new Promise<void>(r => { this.kicked = r })
    const poll = this.hub!.state(this.link!.id, since, POLL_S, stop.signal).then(() => undefined, () => sleep(5_000, stop.signal))
    await Promise.race([local, poll, sleep(TIMER_MS, signal), new Promise<void>(r => signal.addEventListener('abort', () => r(), { once: true }))])
    stop.abort()
    this.kicked = null
  }
  private wait(signal: AbortSignal, ms: number) {
    const local = new Promise<void>(r => { this.kicked = r })
    return Promise.race([local, sleep(ms, signal)]).then(() => { this.kicked = null })
  }
  report() { return this.lastReport }
}

export type { RemoteEntry }
