// Nevis service worker (the installable web app). The build fills in VERSION and SHELL (pwa/plugin.ts) and writes it to /sw.js.
//
// What it does:
// - Keeps the app shell (index.html, the scripts, styles and icons the start screen needs) in a cache, so the app opens without the
//   network and opens fast on a slow one.
// - Never touches the server's own routes: the API (/v1/...), MCP (/mcp), its OAuth pages (/oauth/...) and /.well-known/.
//   Notes, sync and sign-in always go to the server; the app keeps its own data in IndexedDB.
// - Does not take over by itself. A new version waits until the app asks for it (the "Update" button), so a page never runs a mix
//   of old and new files.
/* global self, caches, fetch, URL, Response */
const VERSION = __NEVIS_VERSION__
const SHELL = __NEVIS_SHELL__
const SHELL_SET = new Set(SHELL)
const PREFIX = 'nevis-app-'
// Caches of the first worker (public/sw.js on feat/mobile-tablet-pwa). Deleted on activation.
const OLD_PREFIX = 'nevis-shell-'
const CACHE = PREFIX + VERSION
// How many shell caches stay. The previous one stays, so a tab that still runs the old version can load its lazy parts.
const KEEP = 2

const sameOrigin = url => url.origin === self.location.origin
// Routes the Go server answers itself (server/internal/api/api.go). A navigation to /oauth/authorize must reach the server, not
// get the app's index.html.
const SERVER_ROUTES = ['/v1', '/mcp', '/oauth', '/.well-known']
const isServerRoute = url => SERVER_ROUTES.some(r => url.pathname === r || url.pathname.startsWith(r + '/'))
// Hashed build files never change: a cached copy is always right.
const isHashed = url => url.pathname.startsWith('/assets/')

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    // Bounded concurrency avoids saturating mobile HTTP/2 streams during first install.
    let i = 0
    const worker = async () => {
      while (i < SHELL.length) {
        const path = SHELL[i++]
        // Hashed files that an older version already has are copied, not downloaded again (users on slow or metered networks).
        const old = path.startsWith('/assets/') ? await caches.match(path) : undefined
        if (old) { await cache.put(path, old); continue }
        const res = await fetch(path, { cache: 'no-cache' })
        if (!res.ok) throw new Error(`precache ${path}: HTTP ${res.status}`)
        await cache.put(path, res)
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, SHELL.length) }, worker))
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    const names = keys.filter(n => n.startsWith(PREFIX) && n !== CACHE).sort()
    // VERSION sorts by build time, so the oldest come first.
    const old = [...names.slice(0, Math.max(0, names.length - (KEEP - 1))), ...keys.filter(n => n.startsWith(OLD_PREFIX))]
    await Promise.all(old.map(n => caches.delete(n)))
    await self.clients.claim()
  })())
})

self.addEventListener('message', event => {
  if (event.data?.type === 'nevis-sw-activate') self.skipWaiting()
})

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (!sameOrigin(url) || isServerRoute(url)) return // the browser handles it as if there were no worker

  // The app itself (/ with its #/ routes, share links #/share/..., deep links /?ws=...&page=...): the cached index.html at once;
  // the network only when it is not cached yet.
  // Other HTML files (test pages such as bench.html) pass through.
  if (req.mode === 'navigate') {
    const ext = url.pathname.split('/').pop().includes('.')
    if (ext && !url.pathname.endsWith('/index.html')) return
    event.respondWith((async () => {
      const cache = await caches.open(CACHE)
      const shell = await cache.match('/index.html')
      if (shell) return shell
      return fetch(req)
    })())
    return
  }

  // The shell's other files (first-paint.js, splash.js, the manifest, the icons) come from this version's cache, so a slow or
  // stalled network never holds the start screen.
  if (SHELL_SET.has(url.pathname) && !url.search) {
    event.respondWith(caches.open(CACHE).then(c => c.match(url.pathname)).then(hit => hit ?? fetch(req)))
    return
  }

  if (isHashed(url)) {
    // Cache first. A file that is not in the shell (a font for another language, a lazy part) is kept after its first use.
    event.respondWith((async () => {
      const hit = await caches.match(req, { ignoreSearch: true })
      if (hit) return hit
      const res = await fetch(req)
      if (res.ok) {
        const copy = res.clone()
        event.waitUntil(caches.open(CACHE).then(c => c.put(req, copy)))
      }
      return res
    })())
    return
  }

  // Other files (Excalidraw fonts and anything not listed above): the network first, the cache when offline.
  event.respondWith((async () => {
    try {
      const res = await fetch(req)
      if (res.ok && !url.search) {
        const copy = res.clone()
        event.waitUntil(caches.open(CACHE).then(c => c.put(req, copy)))
      }
      return res
    } catch (error) {
      const hit = await caches.match(req, { ignoreSearch: true })
      if (hit) return hit
      throw error
    }
  })())
})
