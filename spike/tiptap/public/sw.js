// Service worker: keeps the app shell available offline. It never touches the sync API (`/v1/`), never caches an
// answer that is not a plain 200 from this origin, and replaces its cache when the app is updated.
const CACHE = 'nevis-shell-1'
const SHELL = ['./', './manifest.webmanifest', './favicon.svg']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/v1/')) return
  // hashed build files never change: cache first. Everything else (the page, the worker's own file): network first, so an update arrives.
  if (url.pathname.includes('/assets/')) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            // clone before the response goes to the page: a body that is already being read cannot be cloned afterwards
            if (res.ok && res.type === 'basic') {
              const copy = res.clone()
              caches.open(CACHE).then((c) => c.put(req, copy))
            }
            return res
          }),
      ),
    )
    return
  }
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === 'basic' && (req.mode === 'navigate' || SHELL.some((s) => new URL(s, location.href).pathname === url.pathname))) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(req.mode === 'navigate' ? './' : req, copy))
        }
        return res
      })
      .catch(() => caches.match(req.mode === 'navigate' ? './' : req).then((hit) => hit || Response.error())),
  )
})
