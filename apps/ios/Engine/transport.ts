import type { TransportReply } from './types'

// Security.framework owns the credential. Only workspace-scoped requests cross this bridge.
function base64(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) {
    text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  }
  return btoa(text)
}

export async function nativeFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const path = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  const request = crypto.randomUUID()
  const transport = window.webkit?.messageHandlers?.transport
  if (!transport) throw Error('Native transport unavailable')
  const cancel = () => {
    void Promise.resolve(transport.postMessage({ cancel: request })).catch(() => {})
  }
  if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  init.signal?.addEventListener('abort', cancel, { once: true })
  try {
    let body = typeof init.body === 'string' ? init.body : ''
    const isBlob = init.body instanceof Blob
    if (isBlob && init.body instanceof Blob) {
      body = base64(new Uint8Array(await init.body.arrayBuffer()))
    }
    const headers: Record<string, string> = {}
    new Headers(init.headers).forEach((value, key) => { headers[key] = value })
    const reply = await transport.postMessage({
      request,
      path,
      method: init.method || 'GET',
      body,
      binary: isBlob,
      headers,
    }) as TransportReply
    if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const data = reply.binary ? Uint8Array.from(atob(reply.body), ch => ch.charCodeAt(0)) : reply.body
    return new Response(init.method === 'HEAD' || reply.status === 204 ? null : data, {
      status: reply.status,
      headers: reply.headers,
    })
  } finally {
    init.signal?.removeEventListener('abort', cancel)
  }
}
