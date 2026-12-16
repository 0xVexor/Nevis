# Installable web app (PWA)

The web app can be installed on a phone or a computer. It then opens in its own window, without the browser bar, and it opens
without the network.

## How to install

- **iPhone and iPad:** open the site in Safari. Tap Share, then **Add to Home Screen**.
- **Android:** open the site in Chrome. Tap the menu, then **Install app** (Chrome can also show its own prompt).
- **Desktop Chrome or Edge:** click the install icon in the address bar.

## The parts

| File | What it does |
| --- | --- |
| `apps/web/public/manifest.webmanifest` | Name, colors, `display: standalone`, icons. |
| `apps/web/public/icon-192.png`, `icon-512.png`, `apple-touch-icon.png` | The icons. The 512 px one is also the Android "maskable" icon; the 180 px one is the iPhone icon. |
| `apps/web/index.html` | Links the manifest and has the `apple-*` tags that iPhone Safari reads. |
| `apps/web/pwa/sw.js` | The service worker. The build adds the version and the file list and writes it to `dist/sw.js`. |
| `apps/web/pwa/plugin.ts` | The Vite plugin that writes `dist/sw.js`. |
| `apps/web/src/pwa.ts` | Registers the worker and finds a waiting new version. |
| `apps/web/src/UpdatePrompt.tsx` | "A new version of Nevis is ready" with **Update** and **Later**. At the top on phones and tablets (the dock is at the bottom). |
| `apps/web/src/offlineSession.ts` | Keeps the last account and workspace list in `localStorage`, so a signed-in person gets their local workspaces when the server cannot be reached. |

## Rules of the worker

- **The server's own routes are never touched.** A request to `/v1/...` (API), `/mcp`, `/oauth/...` (MCP sign-in pages) or
  `/.well-known/...` goes to the server as if there were no worker. The app keeps its data in IndexedDB, not in the worker's cache.
- **The shell is cached at install.** The shell is `index.html`, the chunks that the `index` entry imports statically, their CSS,
  their `.woff2` fonts and the icons (about 3.9 MB before compression). Lazy chunks (Mermaid, Excalidraw...) are cached after their
  first use. With all lazy chunks the first download would be about 17 MB.
- **A new version waits.** The worker never calls `skipWaiting()` by itself. The app shows the update prompt. **Update** moves the
  tab to the new version and reloads it. Other open tabs do not reload; they show the prompt too.
- **Two versions stay.** On activation the worker deletes all shell caches but the new one and the one before it, so a tab that
  still runs the old version can load its lazy chunks.
- **Not in the desktop app or the dev server.** `registerServiceWorker()` returns at once in Tauri and in `vite dev`.
- **The version is in `sw.js` itself.** Every build writes a new `sw.js`, so the browser sees the change (it compares the bytes of
  `sw.js`, not of other files).

## Server

`server/internal/api/web.go` already serves the right headers: `sw.js` and `manifest.webmanifest` get `Cache-Control: no-cache`
(the browser checks for a new worker on every start), `assets/` files are immutable, and the CSP allows `worker-src 'self'` and
`manifest-src 'self'`. A reverse proxy in front of the server must not add a long cache time to `sw.js`.

## The first worker (0.2.3 and 0.2.4)

Production 0.2.3 and 0.2.4 have an older worker (`public/sw.js` with `sw-precache.json`). It calls `skipWaiting()` at once, and its
`sw.js` is the same in every build, so the browser never sees a new version of it. The new worker replaces it:

1. The browser finds the new `sw.js` and installs it. It waits.
2. The old page has no update prompt. At its next start, the old worker still answers, and it gets `index.html` from the network:
   the new app starts and shows the prompt.
3. **Update** activates the new worker. It deletes the old `nevis-shell-*` caches.

## Check

With a server that serves a production build (`WEB_DIR=apps/web/dist`):

```sh
cd apps/web && node tests/pwa-check.mjs http://localhost:8787
```

## Not done yet

- **Web push.** iOS allows it only for an installed app (iOS 16.4 and later). Not started.
