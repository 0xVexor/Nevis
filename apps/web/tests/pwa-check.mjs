// Production PWA End-to-End Verification:
//   node tests/pwa-check.mjs [url] [chromium|webkit]
// Verifies against a real production build served by nevis-server (WEB_DIR=apps/web/dist):
// 1. Manifest identity & icons, Service Worker control, precache graph, zero API caching.
// 2. Installed PWA (emulated standalone runtime) full offline cold boot:
//    sign up -> create workspace -> create note -> wait SW & sync -> OFFLINE -> close & reopen ->
//    verify PWA shell + workspace + exact note content -> edit offline -> close & reopen STILL OFFLINE ->
//    verify offline edits survived -> ONLINE -> wait sync -> verify in an independent online session with 0 duplicates.
// 3. Service-worker-controlled Browser Web tab remains `data-app="web"` both online and offline.
import fs from 'node:fs'
import path from 'node:path'
import { chromium, webkit } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:8788'
const engine = process.argv[3] ?? 'chromium'
const distDirArg = process.argv[4] ?? ''
const browser = engine === 'webkit'
  ? await webkit.launch()
  : await chromium.launch({ channel: process.env.NEVIS_BUNDLED_CHROMIUM ? 'chromium' : 'chrome' })

const ok = (cond, what) => {
  console.log(cond ? 'ok  ' : 'FAIL', what)
  if (!cond) process.exitCode = 1
}

try {
  // ── 1. Installed PWA (emulated standalone runtime) full offline E2E ──
  const pwaCtx = await browser.newContext({
    serviceWorkers: 'allow',
    viewport: { width: 390, height: 844 },
    isMobile: engine !== 'webkit' ? true : undefined,
    hasTouch: true,
    storageState: {
      cookies: [],
      origins: [{ origin: base, localStorage: [{ name: 'nevis.device', value: '{"lang":"fa"}' }] }],
    },
  })
  await pwaCtx.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
  })

  const page = await pwaCtx.newPage()
  const pageErrors = []
  page.on('pageerror', e => pageErrors.push(String(e)))

  await page.goto(base)
  const manifest = await page.evaluate(async () => {
    const href = document.querySelector('link[rel=manifest]')?.getAttribute('href')
    if (!href) return null
    const r = await fetch(href)
    return r.ok ? r.json() : null
  })
  ok(
    manifest?.id === '/' && manifest?.display === 'standalone' && manifest.icons?.some(i => i.sizes === '512x512'),
    'manifest: id="/", standalone, 512px icon',
  )

  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'production Service Worker controls the page')

  const cached = await page.evaluate(async () => {
    const urls = []
    for (const n of await caches.keys()) {
      for (const r of await (await caches.open(n)).keys()) urls.push(new URL(r.url).pathname)
    }
    return urls
  })
  ok(cached.includes('/index.html') && cached.some(u => u.startsWith('/assets/')), `production shell precached (${cached.length} files)`)
  ok(!cached.some(u => u.startsWith('/v1')), 'no /v1 API response is cached by Service Worker')

  // Register disposable test user & create workspace + note
  const username = `pwaoff${Date.now().toString(36)}`
  const password = 'correct horse battery'
  const noteTitle = `سند آفلاین ${Date.now().toString(36)}`
  const initialBody = 'متن اولیه Nevis offline E2E'
  const offlineAddition = ' + ویرایش آفلاین ماندگار'

  await page.getByRole('button', { name: 'حساب ندارم' }).click()
  await page.locator('input[name=username]').fill(username)
  await page.locator('input[name=password]').fill(password)
  await page.getByTestId('auth-submit').click()
  await page.getByTestId('recovery').waitFor({ state: 'visible', timeout: 30_000 })
  await page.getByTestId('ws-new').click()
  await page.getByTestId('mobile-home-study').waitFor({ state: 'visible', timeout: 15_000 })

  ok(await page.evaluate(() => document.documentElement.dataset.app === 'pwa'), 'emulated standalone boots into data-app="pwa"')
  ok(await page.locator('[data-shell="pwa"]').isVisible(), 'PWA shell mounted')
  ok((await page.getByTestId('install-banner').count()) === 0, 'no install banner inside installed PWA')

  // Create note with mixed Persian & English content
  await page.getByRole('navigation', { name: 'ناوبری فضای کاری' }).getByRole('button', { name: /جدید/ }).click()
  await page.getByRole('menuitem', { name: /صفحه جدید/ }).click()
  await page.getByTestId('title').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('.mobile-page-header').getByRole('button').last().click()
  await page.getByTestId('title').fill(noteTitle)
  const editor = page.getByTestId('editor').locator('.ProseMirror')
  await editor.click()
  await page.keyboard.insertText(initialBody)
  // Exit edit mode (flushes Yjs -> IndexedDB -> outbox)
  await page.locator('.mobile-page-header').getByRole('button').last().click()
  // Wait for online sync outbox to drain to 0
  await page.waitForFunction(async () => {
    const ws = window.__ws
    if (!ws) return false
    const st = await ws.status()
    return st.outbox === 0 && st.unsaved === 0 && st.lastSyncAt > 0
  }, null, { timeout: 20_000 })

  // ── Go OFFLINE & perform true cold restart (close page, open fresh page in same persisted context) ──
  await pwaCtx.setOffline(true)
  await page.close()

  const offlinePage = await pwaCtx.newPage()
  offlinePage.on('pageerror', e => pageErrors.push(String(e)))
  await offlinePage.goto(base + '/#/home')
  await offlinePage.getByTestId('mobile-home-study').waitFor({ state: 'visible', timeout: 15_000 })
  ok(
    await offlinePage.evaluate(() => document.documentElement.dataset.app === 'pwa'),
    'offline cold boot preserves data-app="pwa" (no login/error fallback)',
  )
  const cardText = await offlinePage.locator('.mhs-card').textContent()
  ok(Boolean(cardText && cardText.includes(noteTitle)), `offline cold boot shows persisted note "${noteTitle}"`)

  // Open note offline & verify exact persisted content
  await offlinePage.locator('.mhs-card').click()
  await offlinePage.getByTestId('editor').locator('.ProseMirror').waitFor({ state: 'visible', timeout: 10_000 })
  const offlineBody1 = await offlinePage.getByTestId('editor').locator('.ProseMirror').textContent()
  ok(Boolean(offlineBody1 && offlineBody1.includes(initialBody)), 'offline note opens with exact persisted Persian/English content')

  // Edit note while OFFLINE, flush, close & reopen STILL OFFLINE
  await offlinePage.locator('.mobile-page-header').getByRole('button').last().click()
  const offEditor = offlinePage.getByTestId('editor').locator('.ProseMirror')
  await offEditor.click()
  await offlinePage.keyboard.press('End')
  await offlinePage.keyboard.insertText(offlineAddition)
  await offlinePage.locator('.mobile-page-header').getByRole('button').last().click()
  await offlinePage.waitForTimeout(800)
  await offlinePage.close()

  const offlinePage2 = await pwaCtx.newPage()
  offlinePage2.on('pageerror', e => pageErrors.push(String(e)))
  await offlinePage2.goto(base + '/#/home')
  await offlinePage2.getByTestId('mobile-home-study').waitFor({ state: 'visible', timeout: 15_000 })
  await offlinePage2.locator('.mhs-card').click()
  await offlinePage2.getByTestId('editor').locator('.ProseMirror').waitFor({ state: 'visible', timeout: 10_000 })
  const offlineBody2 = await offlinePage2.getByTestId('editor').locator('.ProseMirror').textContent()
  ok(
    Boolean(offlineBody2 && offlineBody2.includes(initialBody) && offlineBody2.includes(offlineAddition)),
    'offline edits survive second offline cold restart',
  )

  // ── Restore ONLINE and wait for sync recovery ──
  await pwaCtx.setOffline(false)
  await offlinePage2.evaluate(() => window.dispatchEvent(new Event('online')))
  await offlinePage2.waitForFunction(async () => {
    const ws = window.__ws
    if (!ws) return false
    const st = await ws.status()
    return st.outbox === 0 && st.unsaved === 0
  }, null, { timeout: 25_000 })
  ok(true, 'offline outbox synchronized cleanly after reconnection')

  // ── Verify synced state from an independent clean Browser Web context (also tests SW Web isolation) ──
  const webCtx = await browser.newContext({
    serviceWorkers: 'allow',
    viewport: { width: 1280, height: 800 },
    storageState: {
      cookies: [],
      origins: [{ origin: base, localStorage: [{ name: 'nevis.device', value: '{"lang":"fa"}' }] }],
    },
  })
  const webPage = await webCtx.newPage()
  webPage.on('pageerror', e => pageErrors.push(String(e)))
  await webPage.goto(base)
  await webPage.evaluate(() => navigator.serviceWorker.ready)
  await webPage.reload()
  ok(await webPage.evaluate(() => !!navigator.serviceWorker.controller && document.documentElement.dataset.app === 'web'), 'SW-controlled Browser Web tab remains data-app="web"')

  await webPage.locator('input[name=username]').fill(username)
  await webPage.locator('input[name=password]').fill(password)
  await webPage.getByTestId('auth-submit').click()
  await webPage.getByTestId('ws-list').waitFor({ state: 'visible', timeout: 15_000 })
  await webPage.getByTestId('ws-list').locator('li').first().getByRole('button').last().click()
  await webPage.getByTestId('home').waitFor({ state: 'visible', timeout: 15_000 })
  await webPage.goto(base + '/#/all')
  await webPage.getByTestId('all-pages-row').first().waitFor({ state: 'visible', timeout: 15_000 })
  const rowCount = await webPage.getByTestId('all-pages-row').count()
  ok(rowCount === 1, `independent online session sees exactly 1 synced note (no duplicates, got ${rowCount})`)
  await webPage.getByTestId('all-pages-row').first().locator('.pt-title').click()
  await webPage.getByTestId('editor').locator('.ProseMirror').waitFor({ state: 'visible', timeout: 15_000 })
  const syncedText = await webPage.getByTestId('editor').locator('.ProseMirror').textContent()
  ok(
    Boolean(syncedText && syncedText.includes(initialBody) && syncedText.includes(offlineAddition)),
    'independent online session received full offline-edited content',
  )

  // Verify Browser Web tab stays Web offline as well
  await webCtx.setOffline(true)
  await webPage.reload()
  await webPage.getByTestId('editor').locator('.ProseMirror').waitFor({ state: 'visible', timeout: 15_000 })
  ok(
    await webPage.evaluate(() => document.documentElement.dataset.app === 'web' && !!document.querySelector('[data-shell="web"]')),
    'SW-controlled Browser Web remains data-app="web" after offline reload',
  )
  await webCtx.setOffline(false)

  // ── Optional Service Worker Version A -> Version B update & multi-tab safety test ──
  if (distDirArg) {
    const swPath = path.join(distDirArg, 'sw.js')
    const swOrig = fs.readFileSync(swPath, 'utf8')
    let bumpCount = 0
    const bumpSw = suffix => {
      bumpCount++
      const next = swOrig.replace(/const VERSION = "([^"]+)"/, (_, v) => `const VERSION = "${v}-${suffix}"`)
      if (next === swOrig) throw new Error('Could not find VERSION constant in sw.js')
      fs.writeFileSync(swPath, `${next}\n// build-${suffix}-${bumpCount}\n`, 'utf8')
      const future = new Date(Date.now() + bumpCount * 5000)
      fs.utimesSync(swPath, future, future)
    }

    // Keep Tab 2 open in edit mode with unsaved text to prove multi-tab update never reloads another tab
    const tab2 = await pwaCtx.newPage()
    tab2.on('pageerror', e => pageErrors.push(String(e)))
    await tab2.goto(base + '/#/home')
    await tab2.getByTestId('mobile-home-study').waitFor({ state: 'visible', timeout: 15_000 })
    await tab2.locator('.mhs-card').click()
    await tab2.getByTestId('editor').locator('.ProseMirror').waitFor({ state: 'visible', timeout: 10_000 })
    await tab2.locator('.mobile-page-header').getByRole('button').last().click()
    await tab2.getByTestId('editor').locator('.ProseMirror').click()
    await tab2.keyboard.insertText(' TAB2_UNSAVED_GUARD ')
    await tab2.evaluate(() => { window.__tab2Token = 'alive' })

    // Publish Version B -> waiting SW -> UpdatePrompt shown -> postpone with "Later"
    bumpSw('v2')
    await offlinePage2.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); await reg?.update() })
    await offlinePage2.getByTestId('pwa-update').waitFor({ state: 'visible', timeout: 15_000 })
    ok(true, 'waiting Service Worker v2 displays non-intrusive UpdatePrompt')
    await offlinePage2.getByTestId('pwa-update').getByRole('button', { name: 'بعداً' }).click()
    await offlinePage2.getByTestId('pwa-update').waitFor({ state: 'hidden', timeout: 5_000 })
    ok(await tab2.evaluate(() => window.__tab2Token === 'alive'), 'postponing update leaves editing Tab 2 untouched')

    // Publish Version C -> accept "Update" -> Tab 1 reloads cleanly, Tab 2 is NOT forcibly reloaded & KEEP=2 retains previous cache
    bumpSw('v3')
    await offlinePage2.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); await reg?.update() })
    await offlinePage2.getByTestId('pwa-update').waitFor({ state: 'visible', timeout: 15_000 })
    const reloadPromise = offlinePage2.waitForNavigation({ waitUntil: 'load', timeout: 15_000 })
    await offlinePage2.getByTestId('pwa-update').getByRole('button', { name: 'به‌روزرسانی' }).click()
    await reloadPromise
    await offlinePage2.getByTestId('editor').locator('.ProseMirror').waitFor({ state: 'visible', timeout: 15_000 })
    ok(true, 'accepting Update activates waiting SW and reloads only the requesting tab')
    ok(
      await tab2.evaluate(() => window.__tab2Token === 'alive' && (document.querySelector('.ProseMirror')?.textContent ?? '').includes('TAB2_UNSAVED_GUARD')),
      'multi-tab update preserves unsaved work in other open tabs without forced reload',
    )
    const cacheKeys = await offlinePage2.evaluate(() => caches.keys())
    const appCaches = cacheKeys.filter(k => k.startsWith('nevis-app-'))
    ok(appCaches.length === 2, `SW retains 2 shell caches during transition (got ${appCaches.length}: ${appCaches.join(', ')})`)
    await tab2.close()
  }

  ok(pageErrors.length === 0, pageErrors.length ? `page errors: ${pageErrors.join(' | ')}` : 'zero uncaught page errors across entire offline E2E')

  await pwaCtx.close()
  await webCtx.close()
} finally {
  await browser.close()
}
