// Writes /sw.js at build time: pwa/sw.js with this build's version and the list of files of the app shell.
// No Workbox: the worker is one small file we can read, it loads nothing from a CDN, and it runs under the server's CSP as it is.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin, Rollup } from 'vite'

type OutputBundle = Rollup.OutputBundle
type OutputChunk = Rollup.OutputChunk

/** Files of `public/` that the start screen needs (index.html loads them, or the browser asks for them when the app is installed). */
const PUBLIC_SHELL = ['/index.html', '/first-paint.js', '/splash.js', '/favicon.svg', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png']

/**
 * The files the start screen needs: the `index` entry chunk, the chunks it imports statically, their CSS and the fonts that CSS uses.
 * Lazy chunks (`import()`: Mermaid, Excalidraw, KaTeX...) are NOT in it: with them the shell is about 17 MB, a heavy first download on a
 * slow or metered network. The worker still keeps every lazy chunk after its first use, so a part that was opened once works offline.
 * Fonts: only `.woff2`. Every browser that runs a service worker reads it, so the `.woff` and `.ttf` copies would never be used.
 */
export function shellFiles(bundle: OutputBundle): string[] {
  const entry = Object.values(bundle).find((f): f is OutputChunk => f.type === 'chunk' && f.isEntry && f.name === 'index')
  if (!entry) throw new Error('nevis-pwa: no "index" entry chunk in the bundle')
  const seen = new Set<string>()
  const walk = (name: string) => {
    if (seen.has(name)) return
    const f = bundle[name]
    if (!f) return
    seen.add(name)
    if (f.type !== 'chunk') return
    for (const n of f.imports) walk(n)
    for (const n of f.viteMetadata?.importedCss ?? []) walk(n)
    for (const n of f.viteMetadata?.importedAssets ?? []) walk(n)
  }
  walk(entry.fileName)
  return [...seen].filter(n => !/\.(woff|ttf|eot)$/.test(n)).map(n => '/' + n).sort()
}

export function serviceWorker(): Plugin {
  return {
    name: 'nevis-service-worker',
    apply: 'build',
    enforce: 'post', // after Vite drops the chunks that only held CSS
    generateBundle(_options, bundle) {
      // Build time first: the worker keeps the newest caches by sorting their names.
      const version = new Date().toISOString().replace(/[-:.]/g, '').slice(0, 15) + '-' + Math.random().toString(36).slice(2, 8)
      const shell = [...PUBLIC_SHELL, ...shellFiles(bundle)]
      const source = readFileSync(join(import.meta.dirname, 'sw.js'), 'utf8')
        .replace('__NEVIS_VERSION__', JSON.stringify(version))
        .replace('__NEVIS_SHELL__', JSON.stringify(shell))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}
