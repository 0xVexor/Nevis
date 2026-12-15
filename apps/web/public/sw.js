// Nevis offline-first Service Worker: keeps the application shell, bundles, fonts and Excalidraw assets cached locally.
// API, sync, attachment blobs (/v1/*) and public shares (/s/*) stay untouched so IndexedDB + SyncRuntime own data sync.

const CACHE_PREFIX = 'nevis-shell-'
const FALLBACK_CACHE = CACHE_PREFIX + 'runtime'

const isBypassedPath = (pathname) =>
  pathname === '/sw.js' ||
  pathname === '/sw-precache.json' ||
  pathname === '/v1' ||
  pathname.startsWith('/v1/') ||
  pathname === '/s' ||
  pathname.startsWith('/s/') ||
  pathname === '/mcp' ||
  pathname.startsWith('/mcp/')

const isImmutableAsset = (pathname) =>
  pathname.startsWith('/assets/') || pathname.startsWith('/excalidraw-assets/')

async function readManifest() {
  try {
    const res = await fetch('/sw-precache.json', { cache: 'no-store' })
    if (!res.ok) return null
    const data = await res.json()
    if (!data || !Array.isArray(data.urls) || !data.version) return null
    return data
  } catch {
    return null
  }
}

async function precacheBounded(cache, urls, concurrency = 4) {
  let cursor = 0
  const workers = Array.from({ length: Math.min(concurrency, urls.length) }, async () => {
    while (cursor < urls.length) {
      const url = urls[cursor++]
      try {
        const res = await fetch(new Request(url, { cache: 'default' }))
        if (res.ok) await cache.put(url, res)
      } catch {
        // Keep installing even if an optional asset fails transiently.
      }
    }
  })
  await Promise.all(workers)
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const manifest = await readManifest()
    if (manifest) {
      const cache = await caches.open(CACHE_PREFIX + manifest.version)
      const unique = [...new Set(['/', '/index.html', ...manifest.urls])]
      await precacheBounded(cache, unique, 4)
    }
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const manifest = await readManifest()
    const keep = new Set([FALLBACK_CACHE])
    if (manifest?.version) keep.add(CACHE_PREFIX + manifest.version)
    const keys = await caches.keys()
    await Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && !keep.has(k)).map((k) => caches.delete(k)))
    await self.clients.claim()
  })())
})

async function putInActiveCache(request, response) {
  if (!response || !response.ok || response.type === 'opaque') return
  const keys = await caches.keys()
  const active = keys.find((k) => k.startsWith(CACHE_PREFIX) && k !== FALLBACK_CACHE) ?? FALLBACK_CACHE
  const cache = await caches.open(active)
  await cache.put(request, response)
}

async function networkWithTimeout(request, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(request, { signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (isBypassedPath(url.pathname)) return

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await networkWithTimeout(request, 3000)
        if (res.ok) void putInActiveCache('/index.html', res.clone())
        return res
      } catch {
        const cached = (await caches.match('/index.html')) || (await caches.match('/'))
        if (cached) return cached
        return fetch(request)
      }
    })())
    return
  }

  if (isImmutableAsset(url.pathname)) {
    event.respondWith((async () => {
      const cached = await caches.match(request, { ignoreSearch: false })
      if (cached) return cached
      const res = await fetch(request)
      if (res.ok) void putInActiveCache(request, res.clone())
      return res
    })())
    return
  }

  event.respondWith((async () => {
    const cached = await caches.match(request)
    const network = fetch(request).then((res) => {
      if (res.ok) void putInActiveCache(request, res.clone())
      return res
    }).catch(() => cached)
    return cached ?? network
  })())
})
