// The Net port over HTTP (fetch). Same-origin in the browser; a base URL elsewhere. Network trouble is a retryable NetError.
import type { BlobNet } from './blobSync'
import { NetError, type Net, type PullResult, type PushResult } from './engine'

export interface HttpNetOptions {
  /** '' = same origin */
  base?: string
  /** development bearer token (M2-M3); real sessions come in M4 */
  token?: string
  fetch?: typeof fetch
  /** lets a test or a "network off" switch refuse requests */
  offline?: () => boolean
}

interface ServerErrorPayload {
  error?: { code?: string; message?: string; retryable?: boolean; [k: string]: unknown }
}

interface PullOpPayload {
  seq: number
  by: string
  rt: number
  env: unknown
}

interface PullResponsePayload {
  head: number
  more: boolean
  ops: PullOpPayload[]
}

function buildHeaders(token?: string, extra?: Record<string, string>): Record<string, string> {
  return { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Nevis-Proto': '1', ...extra }
}

export function httpNet(o: HttpNetOptions = {}): Net {
  const base = (o.base ?? '').replace(/\/+$/, '')
  const f = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a))
  const call = async <T>(method: string, path: string, body?: string, signal?: AbortSignal): Promise<T> => {
    if (o.offline?.()) throw new NetError(0, 'offline', true)
    let res: Response
    try {
      const timeout = AbortSignal.timeout(signal ? 40_000 : 20_000)
      res = await f(base + path, {
        method,
        headers: buildHeaders(o.token, body ? { 'Content-Type': 'application/json' } : undefined),
        body,
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })
    } catch (e) {
      if (signal?.aborted) throw e
      throw new NetError(0, 'unreachable', true)
    }
    const text = await res.text()
    let json: (T & ServerErrorPayload) | null = null
    try { json = JSON.parse(text) as T & ServerErrorPayload } catch { /* not JSON */ }
    if (!res.ok) {
      const e = json?.error
      throw new NetError(res.status, e?.code ?? `http_${res.status}`, e?.retryable ?? res.status >= 500, e?.message ?? text.slice(0, 200))
    }
    return json as T
  }
  return {
    async push(ws, envs): Promise<PushResult> {
      return call<PushResult>('POST', `/v1/ws/${ws}/ops`, `{"ops":[${envs.join(',')}]}`)
    },
    async candidates(ws, min) {
      const res = await call<{ docs: { doc: string }[] }>('GET', `/v1/ws/${ws}/snapshots/candidates?min=${min}`)
      return res.docs.map(d => d.doc)
    },
    async pull(ws, after, limit, opts): Promise<PullResult> {
      const j = await call<PullResponsePayload>('GET', `/v1/ws/${ws}/ops?after=${after}&limit=${limit}${opts?.wait ? `&wait=${opts.wait}` : ''}${opts?.compact ? '&compact=1' : ''}`, undefined, opts?.signal)
      return { head: j.head, more: j.more, ops: j.ops.map(op => ({ seq: op.seq, by: op.by, rt: op.rt, env: JSON.stringify(op.env) })) }
    },
  }
}

/** The Net of attachments over HTTP (same options as `httpNet`). Pieces go as raw bytes; nothing here is JSON except the answers. */
export function httpBlobNet(o: HttpNetOptions = {}): BlobNet {
  const base = (o.base ?? '').replace(/\/+$/, '')
  const f = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a))
  const send = async (method: string, path: string, init: { body?: Blob; headers?: Record<string, string> } = {}): Promise<Response> => {
    if (o.offline?.()) throw new NetError(0, 'offline', true)
    try {
      return await f(base + path, { method, body: init.body, headers: buildHeaders(o.token, init.headers) })
    } catch {
      throw new NetError(0, 'unreachable', true)
    }
  }
  const failure = async (res: Response): Promise<NetError> => {
    let e: ServerErrorPayload['error']
    try { e = ((await res.json()) as ServerErrorPayload)?.error } catch { /* not JSON */ }
    const { code, message, retryable, ...details } = e ?? {}
    return new NetError(res.status, code ?? `http_${res.status}`, retryable ?? res.status >= 500, message ?? `HTTP ${res.status}`, details)
  }
  return {
    async head(ws, hash) {
      const res = await send('HEAD', `/v1/ws/${ws}/blobs/${hash}`)
      if (res.status === 200) return { stored: true, size: Number(res.headers.get('Nevis-Size') ?? 0) }
      if (res.status === 404 && res.headers.has('Nevis-Received')) return { stored: false, received: Number(res.headers.get('Nevis-Received')) }
      throw await failure(res)
    },
    async put(ws, hash, piece, offset, total) {
      const res = await send('PUT', `/v1/ws/${ws}/blobs/${hash}?offset=${offset}&total=${total}`, { body: piece, headers: { 'Content-Type': 'application/octet-stream' } })
      if (!res.ok) throw await failure(res)
      const j = (await res.json()) as { complete?: boolean; received?: number }
      return { complete: !!j.complete, received: Number(j.received) }
    },
    async get(ws, hash, start, end) {
      const res = await send('GET', `/v1/ws/${ws}/blobs/${hash}`, { headers: { Range: `bytes=${start}-${end}` } })
      if (res.status === 416) return { data: new Blob([]), total: start } // the file ended before `start`: nothing more
      if (!res.ok) throw await failure(res)
      const data = await res.blob()
      const range = res.headers.get('Content-Range') // "bytes 0-9/100"
      const total = range ? Number(range.split('/')[1]) : data.size
      return { data, total }
    },
    async reportRefs(ws, cursor, refs) {
      const res = await send('POST', `/v1/ws/${ws}/blobs/refs`, { body: new Blob([JSON.stringify({ cursor, refs })]), headers: { 'Content-Type': 'application/json' } })
      if (!res.ok) throw await failure(res)
      const j = (await res.json()) as { applied?: boolean }
      return { applied: !!j.applied }
    },
  }
}
