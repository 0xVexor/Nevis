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
| `apps/web/public/icons/` | 192 and 512 px icons (the 512 one is also the Android "maskable" icon) and the 180 px iPhone icon. Drawn from `apps/web/pwa/icon.svg` with `node pwa/render-icons.mjs`. |
| `apps/web/index.html` | Links the manifest and has the `apple-*` tags that iPhone Safari reads. |
| `apps/web/pwa/sw.js` | The service worker. The build adds the version and the file list and writes it to `dist/sw.js`. |
| `apps/web/pwa/plugin.ts` | The Vite plugin that writes `dist/sw.js`. |
| `apps/web/src/pwa.ts` | Registers the worker and finds a waiting new version. |
| `apps/web/src/UpdatePrompt.tsx` | "A new version of Nevis is ready" with **Update** and **Later**. |

## Rules of the worker

- **The API is never cached.** A request to `/v1/...` goes to the server as if there were no worker. The app keeps its data in
  IndexedDB, not in the worker's cache.
- **The shell is cached at install.** The shell is `index.html`, the chunks that the `index` entry imports statically, their CSS,
  their `.woff2` fonts and the icons (about 3.6 MB before compression). Lazy chunks (Mermaid, Excalidraw...) are cached after their
  first use. With all lazy chunks the first download would be about 17 MB.
- **A new version waits.** The worker never calls `skipWaiting()` by itself. The app shows the update prompt. **Update** moves the
  tab to the new version and reloads it. Other open tabs do not reload; they show the prompt too.
- **Two versions stay.** On activation the worker deletes all shell caches but the new one and the one before it, so a tab that
  still runs the old version can load its lazy chunks.
- **Not in the desktop app, the dev server or test pages.** `registerServiceWorker()` returns at once in Tauri, in `vite dev` and with
  `?ws=`.

## Server

`server/internal/api/web.go` already serves the right headers: `sw.js` and `manifest.webmanifest` get `Cache-Control: no-cache`
(the browser checks for a new worker on every start), `assets/` files are immutable, and the CSP allows `worker-src 'self'` and
`manifest-src 'self'`. A reverse proxy in front of the server must not add a long cache time to `sw.js`.

## Check

With a server that serves a production build (`WEB_DIR=apps/web/dist`):

```sh
cd apps/web && node tests/pwa-check.mjs http://localhost:8787
```

## Not done yet

- **Offline start shows "The server is not reachable".** The shell opens offline, but `Root` asks `/v1/me` first and stops there when
  it fails. A signed-in person should go on to their local workspaces.
- **Web push.** iOS allows it only for an installed app (iOS 16.4 and later). Not started.
