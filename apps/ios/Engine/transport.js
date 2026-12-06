// Security.framework owns the credential. Only workspace-scoped requests cross this bridge.
function base64(bytes) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}

export async function nativeFetch(path, init = {}) {
  const request = crypto.randomUUID()
  const transport = window.webkit.messageHandlers.transport
  const cancel = () => transport.postMessage({ cancel: request }).catch(() => {})
  if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  init.signal?.addEventListener('abort', cancel, { once: true })
  try {
    let body = init.body ?? ''
    if (body instanceof Blob) body = base64(new Uint8Array(await body.arrayBuffer()))
    const reply = await transport.postMessage({ request, path, method: init.method || 'GET', body,
      binary: init.body instanceof Blob, headers: Object.fromEntries(new Headers(init.headers)) })
    if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const data = reply.binary ? Uint8Array.from(atob(reply.body), ch => ch.charCodeAt(0)) : reply.body
    return new Response(init.method === 'HEAD' || reply.status === 204 ? null : data, { status: reply.status, headers: reply.headers })
  } finally { init.signal?.removeEventListener('abort', cancel) }
}
