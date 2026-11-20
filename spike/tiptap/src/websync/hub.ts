// HTTP client of the sync server for the web app (see server/README.md, "Wire protocol"). Same-origin by default: the
// server serves the app (WEB_DIR), so no CORS. Nothing here touches storage; the engine owns that.
// Errors are `HubError`s whose `code` is the server's own code (`conflict`, `upgrade_required`, `since_too_old`...) or
// `network` when the request never got an answer.

export const API_VERSION = 2

export class HubError extends Error {
  readonly code: string
  readonly status: number
  readonly body: Record<string, unknown>
  constructor(code: string, status = 0, body: Record<string, unknown> = {}) {
    super(`HUB:${code}`)
    this.code = code
    this.status = status
    this.body = body
  }
}

export interface RemoteEntry {
  path: string
  rev: number
  sha256: string
  md5: string
  size: number
  deleted: boolean
  by_device?: string
}

export interface VaultState {
  epoch: string
  seq: number
  root: string
  files: number
}

export type CommitOp = { op: 'put'; path: string; base_rev: number; sha256: string } | { op: 'delete'; path: string; base_rev: number }

export interface CommitResult {
  ok: boolean
  error?: string
  rev?: number
  sha256?: string
  md5?: string
  noop?: boolean
  current?: RemoteEntry
  detail?: string
}

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b instanceof Uint8Array ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b)].map(x => x.toString(16).padStart(2, '0')).join('')
export const sha256Hex = async (bytes: Uint8Array) => hex(await crypto.subtle.digest('SHA-256', bytes as BufferSource))
const MAX_PIECE = 16 * 1024 * 1024

export interface HubOptions {
  /** the server's origin; empty = the page's own origin */
  base?: string
  token?: string
  fetch?: typeof fetch
}

export class Hub {
  readonly base: string
  token: string | undefined
  private readonly f: typeof fetch
  constructor(o: HubOptions = {}) {
    this.base = (o.base ?? '').replace(/\/+$/, '')
    this.token = o.token
    this.f = o.fetch ?? ((...a) => fetch(...a))
  }

  private async raw(method: string, path: string, init: { json?: unknown; body?: BodyInit; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<Response> {
    const headers: Record<string, string> = { 'X-Nevis-Api': String(API_VERSION), ...init.headers }
    if (this.token) headers.Authorization = `Bearer ${this.token}`
    let body = init.body
    if (init.json !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(init.json)
    }
    try {
      return await this.f(this.base + path, { method, headers, body, signal: init.signal, cache: 'no-store', credentials: 'omit' })
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') throw e
      throw new HubError('network')
    }
  }

  private async json<T>(method: string, path: string, init: Parameters<Hub['raw']>[2] = {}): Promise<T> {
    const r = await this.raw(method, path, init)
    const text = await r.text()
    let body: Record<string, unknown> = {}
    try {
      body = text ? JSON.parse(text) : {}
    } catch {
      /* not JSON: another program answered */
    }
    if (!r.ok) {
      const name = typeof body.error === 'string' && /^[a-z0-9_]+$/.test(body.error) ? body.error : `http_${r.status}`
      throw new HubError(r.status === 401 && this.token && name === 'unauthorized' ? 'unauthorized' : name, r.status, body)
    }
    return body as T
  }

  /** Any JSON endpoint of the server (account management, vault trash...). Errors are `HubError`s. */
  api<T = Record<string, unknown>>(method: string, path: string, json?: unknown): Promise<T> {
    return this.json<T>(method, path, json === undefined ? {} : { json })
  }

  health() {
    return this.json<{ name: string; api: number; min_api: number; registration: string; pow_bits: number; capabilities: string[]; server_time: number }>('GET', '/v1/health')
  }

  // ───── account ─────
  /** SHA-256("<challenge>:<counter>") must start with `bits` zero bits. Yields to the event loop so the page stays alive. */
  async solve(challenge: string, bits: number): Promise<number> {
    const enc = new TextEncoder()
    for (let counter = 0; ; counter++) {
      const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(`${challenge}:${counter}`)))
      let zeros = 0
      for (const b of d) {
        if (b === 0) zeros += 8
        else {
          zeros += Math.clz32(b) - 24
          break
        }
        if (zeros >= bits) break
      }
      if (zeros >= bits) return counter
      if (counter % 2000 === 1999) await new Promise(r => setTimeout(r, 0))
    }
  }

  async register(username: string, password: string, deviceName: string, invite?: string) {
    const c = await this.json<{ challenge: string; bits: number }>('GET', '/v1/auth/challenge')
    const counter = await this.solve(c.challenge, c.bits)
    const r = await this.json<{ token: string; user: { id: string; username: string }; device: { id: string }; recovery_key: string }>('POST', '/v1/auth/register', {
      json: { username, password, device_name: deviceName, invite, challenge: c.challenge, counter },
    })
    this.token = r.token
    return r
  }

  async login(username: string, password: string, deviceName: string) {
    const r = await this.json<{ token: string; user: { id: string; username: string }; device: { id: string } }>('POST', '/v1/auth/login', { json: { username, password, device_name: deviceName } })
    this.token = r.token
    return r
  }

  logout() {
    return this.json<{ ok: boolean }>('POST', '/v1/auth/logout')
  }

  // ───── vaults ─────
  vaults() {
    return this.json<{ vaults: { id: string; name: string; seq: number; min_api?: number }[] }>('GET', '/v1/vaults')
  }
  createVault(name: string) {
    return this.json<{ id: string; name: string; epoch: string }>('POST', '/v1/vaults', { json: { name } })
  }
  state(vault: string, since?: number, wait?: number, signal?: AbortSignal) {
    const q = since === undefined ? '' : `?since=${since}&wait=${wait ?? 0}`
    return this.json<VaultState>('GET', `/v1/vaults/${vault}/state${q}`, { signal })
  }

  /** Every live file of the vault, in path order. Also returns the seq of the first page (the cursor to continue from). */
  async snapshot(vault: string, deleted = false): Promise<{ epoch: string; seq: number; files: RemoteEntry[] }> {
    const files: RemoteEntry[] = []
    let after = ''
    let first: { epoch: string; seq: number } | undefined
    for (;;) {
      const page = await this.json<{ epoch: string; seq: number; has_more: boolean; next_after: string; files: RemoteEntry[] }>(
        'GET',
        `/v1/vaults/${vault}/changes?snapshot=1&limit=1000&after=${encodeURIComponent(after)}${deleted ? '&deleted=1' : ''}`,
      )
      first ??= { epoch: page.epoch, seq: page.seq }
      files.push(...page.files)
      if (!page.has_more) return { ...first, files }
      after = page.next_after
    }
  }

  // ───── content ─────
  async putBlob(vault: string, bytes: Uint8Array, sha256?: string): Promise<string> {
    const sha = sha256 ?? (await sha256Hex(bytes))
    const path = `/v1/vaults/${vault}/blobs/${sha}`
    const head = await this.raw('HEAD', path)
    if (head.status === 200) return sha
    for (let at = 0; at < bytes.length || at === 0; at += MAX_PIECE) {
      const piece = bytes.subarray(at, Math.min(at + MAX_PIECE, bytes.length))
      const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' }
      if (bytes.length > MAX_PIECE) headers['Content-Range'] = `bytes ${at}-${at + piece.length - 1}/${bytes.length}`
      await this.json('PUT', path, { body: piece as BodyInit, headers })
      if (piece.length === 0) break
    }
    return sha
  }

  async getBlob(vault: string, sha256: string): Promise<Uint8Array> {
    const r = await this.raw('GET', `/v1/vaults/${vault}/blobs/${sha256}`)
    if (!r.ok) throw new HubError(`http_${r.status}`, r.status)
    const bytes = new Uint8Array(await r.arrayBuffer())
    if ((await sha256Hex(bytes)) !== sha256) throw new HubError('hash_mismatch', 200)
    return bytes
  }

  /** One batch of writes. The results come back in the order of `ops`. */
  async commit(vault: string, opId: string, ops: CommitOp[], opts: { atomic?: boolean; confirmBulk?: boolean } = {}): Promise<{ results: CommitResult[]; seq: number }> {
    return this.json('POST', `/v1/vaults/${vault}/commit`, { json: { op_id: opId, ops, atomic: opts.atomic, confirm_bulk: opts.confirmBulk } })
  }
}

export const opId = () => `web-${crypto.randomUUID()}`
