// Manual check of the installable app (PWA) against a server that serves a production build (WEB_DIR):
//   node tests/pwa-check.mjs [url] [chromium|webkit]
// It checks: the manifest, the worker controls the page, the API is never cached, and the app opens with the network off.
import { chromium, webkit } from '@playwright/test'
const base = process.argv[2] ?? 'http://localhost:8788'
const engine = process.argv[3] ?? 'chromium'
const b = engine === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome' })
const ctx = await b.newContext({ serviceWorkers: 'allow' })
const p = await ctx.newPage()
const errors = []
p.on('pageerror', e => errors.push(String(e)))
p.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
const ok = (cond, what) => { console.log(cond ? 'ok  ' : 'FAIL', what); if (!cond) process.exitCode = 1 }

await p.goto(base)
const manifest = await p.evaluate(async () => { const r = await fetch(document.querySelector('link[rel=manifest]').href); return r.ok ? r.json() : null })
ok(manifest?.display === 'standalone' && manifest.icons?.some(i => i.sizes === '512x512'), 'manifest: standalone, 512 px icon')
await p.evaluate(() => navigator.serviceWorker.ready)
await p.reload() // the first load was not controlled yet
ok(await p.evaluate(() => !!navigator.serviceWorker.controller), 'the worker controls the page')
const cached = await p.evaluate(async () => {
  const urls = []
  for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) urls.push(new URL(r.url).pathname)
  return urls
})
ok(cached.includes('/index.html') && cached.some(u => u.startsWith('/assets/')), `the shell is cached (${cached.length} files)`)
ok(!cached.some(u => u.startsWith('/v1')), 'no API response is cached')

await ctx.setOffline(true)
await p.reload()
await p.waitForFunction(() => document.getElementById('root')?.childElementCount > 0, null, { timeout: 15000 }).catch(() => {})
ok(await p.evaluate(() => document.getElementById('root')?.childElementCount > 0), 'the app opens with the network off')
await ctx.setOffline(false)

console.log(errors.length ? 'console errors:\n' + errors.join('\n') : 'no console errors')
await b.close()
