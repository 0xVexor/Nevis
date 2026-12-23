// Production PWA End-to-End Verification:
//   node tests/pwa-check.mjs [url] [chromium|webkit] [disposableDistDir]
// Verifies against a real production build served by nevis-server (WEB_DIR=<disposableDistDir>):
// 1. Manifest identity & icons, Service Worker control, precache graph (incl. fonts/CSS/icons), zero /v1 API caching.
// 2. Installed PWA (emulated standalone runtime) full offline cold boot (page close/reopen) + separated screens offline
//    (Home, Pages, Editor, Tasks, Flashcards, Settings) + observable durable IndexedDB/outbox persistence (no fixed sleeps).
// 3. REAL persistent browser profile full process-restart test (launchPersistentContext -> edit offline ->
//    wait durable persistence -> close ENTIRE browser process -> relaunch offline -> verify PWA + workspace + exact edits ->
//    reconnect -> verify sync & independent online session with 0 duplicates).
// 4. Service-worker-controlled Browser Web tab remains `data-app="web"` both online and offline.
// 5. Real multi-build Service Worker update test (distinct hashed asset filenames across v1 -> v2 -> v3 in disposable dist copy,
//    UpdatePrompt postpone & accept, multi-tab unsaved editor safety, KEEP=2 cache retention).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium, webkit } from '@playwright/test'

const base = process.argv[2] ?? 'http://127.0.0.1:8788'
const engine = process.argv[3] ?? 'chromium'
const distDirArg = process.argv[4] ?? ''
const engineType = engine === 'webkit' ? webkit : chromium
const launchOpts = engine === 'webkit'
  ? {}
  : { channel: process.env.NEVIS_BUNDLED_CHROMIUM ? 'chromium' : 'chrome' }

const ok = (cond, what) => {
  console.log(cond ? 'ok  ' : 'FAIL', what)
  if (!cond) process.exitCode = 1
}

/** Observable durable local persistence check (no arbitrary fixed sleeps). */
async function waitDurableOfflinePersist(page, expectOutboxGtZero = true) {
  await page.waitForFunction(async needOutbox => {
    const ws = window.__ws
    if (!ws) return false
    const st = await ws.status()
    return st.unsaved === 0 && (!needOutbox || st.outbox > 0)
  }, expectOutboxGtZero, { timeout: 20_000 })
}

async function waitOnlineSyncDrained(page) {
  await page.waitForFunction(async () => {
    const ws = window.__ws
    if (!ws) return false
    const st = await ws.status()
    return st.outbox === 0 && st.unsaved === 0 && st.lastSyncAt > 0
  }, null, { timeout: 25_000 })
}

const browser = await engineType.launch(launchOpts)
const persistentProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), `nevis-pwa-profile-${engine}-`))

try {
  // ── 1. Installed PWA (emulated standalone runtime) full offline E2E + separated screens offline ──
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
  ok(cached.some(u => u.endsWith('.woff2')) && cached.some(u => u.endsWith('.css')) && cached.includes('/icon-192.png'), 'essential fonts (.woff2), CSS, and icons are precached')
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

  // Visit lazy separated screens once online so SW runtime cache holds their chunks (Tasks, Flashcards, Settings)
  for (const [hash, testId] of [['#/tasks', 'tasks'], ['#/cards', 'flashcards'], ['#/settings', 'settings']]) {
    await page.goto(`${base}/${hash}`)
    await page.getByTestId(testId).waitFor({ state: 'visible', timeout: 15_000 })
  }
  await page.goto(`${base}/#/home`)
  await page.getByTestId('mobile-home-study').waitFor({ state: 'visible', timeout: 15_000 })

  // Create note with mixed Persian & English content
  await page.getByRole('navigation', { name: 'ناوبری فضای کاری' }).getByRole('button', { name: /جدید/ }).click()
  await page.getByRole('menuitem', { name: /صفحه جدید/ }).click()
  await page.getByTestId('title').waitFor({ state: 'visible', timeout: 10_000 })
  await page.locator('.mobile-page-header').getByRole('button').last().click()
  await page.getByTestId('title').fill(noteTitle)
  const editor = page.getByTestId('editor').locator('.ProseMirror')
  await editor.click()
  await page.keyboard.insertText(initialBody)
  await page.locator('.mobile-page-header').getByRole('button').last().click()
  await waitOnlineSyncDrained(page)

  // ── Go OFFLINE & perform page-reopen restart (within same context) + verify separated screens offline ──
  await pwaCtx.setOffline(true)
  await page.close()

  const offlinePage = await pwaCtx.newPage()
  offlinePage.on('pageerror', e => pageErrors.push(String(e)))
  await offlinePage.goto(base + '/#/home')
  await offlinePage.getByTestId('mobile-home-study').waitFor({ state: 'visible', timeout: 15_000 })
  ok(
    await offlinePage.evaluate(() => document.documentElement.dataset.app === 'pwa'),
    'offline page-reopen preserves data-app="pwa" (no login/error fallback)',
  )
  const cardText = await offlinePage.locator('.mhs-card').textContent()
  ok(Boolean(cardText && cardText.includes(noteTitle)), `offline cold boot shows persisted note "${noteTitle}"`)

  // Verify separated screens work OFFLINE (Pages, Tasks, Flashcards, Settings)
  await offlinePage.goto(base + '/#/all')
  await offlinePage.getByTestId('all-pages').waitFor({ state: 'visible', timeout: 10_000 })
  await offlinePage.goto(base + '/#/tasks')
  await offlinePage.getByTestId('tasks').waitFor({ state: 'visible', timeout: 10_000 })
  await offlinePage.goto(base + '/#/cards')
  await offlinePage.getByTestId('flashcards').waitFor({ state: 'visible', timeout: 10_000 })
  await offlinePage.goto(base + '/#/settings')
  await offlinePage.getByTestId('settings').waitFor({ state: 'visible', timeout: 10_000 })
  ok(true, 'separated PWA screens (Home, Pages, Tasks, Flashcards, Settings) load offline')

  // Open note offline & verify exact persisted content
  await offlinePage.goto(base + '/#/home')
  await offlinePage.locator('.mhs-card').click()
  await offlinePage.getByTestId('editor').locator('.ProseMirror').waitFor({ state: 'visible', timeout: 10_000 })
  const offlineBody1 = await offlinePage.getByTestId('editor').locator('.ProseMirror').textContent()
  ok(Boolean(offlineBody1 && offlineBody1.includes(initialBody)), 'offline note opens with exact persisted Persian/English content')

  // Edit note while OFFLINE, wait for observable durable IndexedDB persistence (no fixed sleep), close & reopen STILL OFFLINE
  await offlinePage.locator('.mobile-page-header').getByRole('button').last().click()
  const offEditor = offlinePage.getByTestId('editor').locator('.ProseMirror')
  await offEditor.click()
  await offlinePage.keyboard.press('End')
  await offlinePage.keyboard.insertText(offlineAddition)
  await offlinePage.locator('.mobile-page-header').getByRole('button').last().click()
  await waitDurableOfflinePersist(offlinePage, true)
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
    'offline edits survive page-reopen restart with durable IndexedDB persistence',
  )

  // Restore ONLINE and wait for sync recovery
  await pwaCtx.setOffline(false)
  await offlinePage2.evaluate(() => window.dispatchEvent(new Event('online')))
  await waitOnlineSyncDrained(offlinePage2)
  ok(true, 'offline outbox synchronized cleanly after reconnection')

  // ── 2. Verify synced state from an independent clean Browser Web context (also tests SW Web isolation) ──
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

  // ── 3. Service Worker Version A -> Version B -> Version C REAL CHANGED-ASSET update & multi-tab safety test ──
  if (distDirArg) {
    const swPath = path.join(distDirArg, 'sw.js')
    const assetsDir = path.join(distDirArg, 'assets')
    const swOrig = fs.readFileSync(swPath, 'utf8')
    let bumpCount = 0
    const publishNewBuild = suffix => {
      bumpCount++
      const markerAsset = `pwa-build-${suffix}-${bumpCount}.js`
      fs.writeFileSync(path.join(assetsDir, markerAsset), `export const NEVIS_BUILD_MARKER = "${suffix}-${bumpCount}";\n`, 'utf8')
      let next = swOrig.replace(/const VERSION = "([^"]+)"/, (_, v) => `const VERSION = "${v}-${suffix}"`)
      next = next.replace(/const SHELL = \[([^\]]+)\]/, (_, items) => `const SHELL = [${items},"/assets/${markerAsset}"]`)
      if (next === swOrig) throw new Error('Could not update VERSION/SHELL in disposable sw.js')
      fs.writeFileSync(swPath, `${next}\n// build-${suffix}-${bumpCount}\n`, 'utf8')
      const future = new Date(Date.now() + bumpCount * 5000)
      fs.utimesSync(swPath, future, future)
      return `/assets/${markerAsset}`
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

    // Publish Build v2 (distinct hashed asset) -> waiting SW -> UpdatePrompt -> postpone with "Later"
    const v2Asset = publishNewBuild('v2')
    await offlinePage2.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); await reg?.update() })
    await offlinePage2.getByTestId('pwa-update').waitFor({ state: 'visible', timeout: 15_000 })
    ok(true, `waiting Service Worker build v2 (new asset ${v2Asset}) displays non-intrusive UpdatePrompt`)
    await offlinePage2.getByTestId('pwa-update').getByRole('button', { name: 'بعداً' }).click()
    await offlinePage2.getByTestId('pwa-update').waitFor({ state: 'hidden', timeout: 5_000 })
    ok(await tab2.evaluate(() => window.__tab2Token === 'alive'), 'postponing update leaves editing Tab 2 untouched')

    // Publish Build v3 (distinct hashed asset) -> accept "Update" -> Tab 1 reloads cleanly, Tab 2 stays alive, KEEP=2 caches, new asset cached
    const v3Asset = publishNewBuild('v3')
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
    const { appCaches, hasV3Asset } = await offlinePage2.evaluate(async assetPath => {
      const keys = (await caches.keys()).filter(k => k.startsWith('nevis-app-'))
      const hit = await caches.match(assetPath)
      return { appCaches: keys, hasV3Asset: !!hit }
    }, v3Asset)
    ok(hasV3Asset, `new production build hashed asset (${v3Asset}) is cached and served by activated SW`)
    ok(appCaches.length === 2, `SW retains 2 shell caches during transition (got ${appCaches.length}: ${appCaches.join(', ')})`)
    await tab2.close()
  }

  await pwaCtx.close()
  await webCtx.close()

  // ── 4. REAL Persistent Browser Profile Process-Restart Test (Section 13.1) ──
  // Launches a disposable persistent profile, edits offline, shuts down the ENTIRE browser process cleanly,
  // relaunches a brand-new browser process on the SAME profile with network offline BEFORE navigation,
  // verifies PWA shell + workspace + exact offline-edited document, then reconnects & verifies independent online sync.
  const procUser = `proc${Date.now().toString(36)}`
  const procTitle = `ری‌استارت کامل ${Date.now().toString(36)}`
  const procBody1 = 'Persistent process restart initial متن فارسی'
  const procBody2 = ' + ویرایش پس از قطع شبکه و ری‌استارت کامل مرورگر'

  const persistCtx1 = await engineType.launchPersistentContext(persistentProfileDir, {
    ...launchOpts,
    serviceWorkers: 'allow',
    viewport: { width: 390, height: 844 },
    isMobile: engine !== 'webkit' ? true : undefined,
    hasTouch: true,
  })
  await persistCtx1.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
    try {
      if (!localStorage.getItem('nevis.device')) localStorage.setItem('nevis.device', JSON.stringify({ lang: 'fa' }))
    } catch { /* ignore */ }
  })
  const p1 = persistCtx1.pages()[0] ?? await persistCtx1.newPage()
  p1.on('pageerror', e => pageErrors.push(String(e)))
  await p1.goto(base)
  await p1.evaluate(() => navigator.serviceWorker.ready)
  await p1.reload()
  ok(await p1.evaluate(() => !!navigator.serviceWorker.controller), `[process-restart:${engine}] SW controls persistent profile`)

  await p1.getByRole('button', { name: 'حساب ندارم' }).click()
  await p1.locator('input[name=username]').fill(procUser)
  await p1.locator('input[name=password]').fill(password)
  await p1.getByTestId('auth-submit').click()
  await p1.getByTestId('recovery').waitFor({ state: 'visible', timeout: 30_000 })
  await p1.getByTestId('ws-new').click()
  await p1.getByTestId('mobile-home-study').waitFor({ state: 'visible', timeout: 15_000 })

  await p1.getByRole('navigation', { name: 'ناوبری فضای کاری' }).getByRole('button', { name: /جدید/ }).click()
  await p1.getByRole('menuitem', { name: /صفحه جدید/ }).click()
  await p1.getByTestId('title').waitFor({ state: 'visible', timeout: 10_000 })
  await p1.locator('.mobile-page-header').getByRole('button').last().click()
  await p1.getByTestId('title').fill(procTitle)
  await p1.getByTestId('editor').locator('.ProseMirror').click()
  await p1.keyboard.insertText(procBody1)
  await p1.locator('.mobile-page-header').getByRole('button').last().click()
  await waitOnlineSyncDrained(p1)

  // Go offline, edit note, wait for observable durable persistence, then CLOSE ENTIRE BROWSER PROCESS
  await persistCtx1.setOffline(true)
  await p1.locator('.mobile-page-header').getByRole('button').last().click()
  await p1.getByTestId('editor').locator('.ProseMirror').click()
  await p1.keyboard.press('End')
  await p1.keyboard.insertText(procBody2)
  await p1.locator('.mobile-page-header').getByRole('button').last().click()
  await waitDurableOfflinePersist(p1, true)
  await persistCtx1.close() // Full browser process shutdown!

  // Relaunch brand-new browser process against same disposable profile with network disabled BEFORE navigation
  const persistCtx2 = await engineType.launchPersistentContext(persistentProfileDir, {
    ...launchOpts,
    serviceWorkers: 'allow',
    offline: true,
    viewport: { width: 390, height: 844 },
    isMobile: engine !== 'webkit' ? true : undefined,
    hasTouch: true,
  })
  await persistCtx2.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
  })
  const p2 = persistCtx2.pages()[0] ?? await persistCtx2.newPage()
  p2.on('pageerror', e => pageErrors.push(String(e)))
  await p2.goto(base + '/#/home')
  await p2.getByTestId('mobile-home-study').waitFor({ state: 'visible', timeout: 20_000 })
  ok(
    await p2.evaluate(() => document.documentElement.dataset.app === 'pwa' && !!document.querySelector('[data-shell="pwa"]')),
    `[process-restart:${engine}] offline relaunch after full browser shutdown boots into data-app="pwa"`,
  )
  await p2.locator('.mhs-card').click()
  await p2.getByTestId('editor').locator('.ProseMirror').waitFor({ state: 'visible', timeout: 15_000 })
  const afterRestartText = await p2.getByTestId('editor').locator('.ProseMirror').textContent()
  ok(
    Boolean(afterRestartText && afterRestartText.includes(procBody1) && afterRestartText.includes(procBody2)),
    `[process-restart:${engine}] exact Persian+English offline edits survived full browser process restart`,
  )

  // Reconnect & verify synchronization
  await persistCtx2.setOffline(false)
  await p2.evaluate(() => window.dispatchEvent(new Event('online')))
  await waitOnlineSyncDrained(p2)
  await persistCtx2.close()

  // Independent clean online session verification for the process-restart user
  const verifyCtx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    storageState: {
      cookies: [],
      origins: [{ origin: base, localStorage: [{ name: 'nevis.device', value: '{"lang":"fa"}' }] }],
    },
  })
  const vp = await verifyCtx.newPage()
  vp.on('pageerror', e => pageErrors.push(String(e)))
  await vp.goto(base)
  await vp.locator('input[name=username]').fill(procUser)
  await vp.locator('input[name=password]').fill(password)
  await vp.getByTestId('auth-submit').click()
  await vp.getByTestId('ws-list').waitFor({ state: 'visible', timeout: 15_000 })
  await vp.getByTestId('ws-list').locator('li').first().getByRole('button').last().click()
  await vp.getByTestId('home').waitFor({ state: 'visible', timeout: 15_000 })
  await vp.goto(base + '/#/all')
  await vp.getByTestId('all-pages-row').first().waitFor({ state: 'visible', timeout: 15_000 })
  const procCount = await vp.getByTestId('all-pages-row').count()
  ok(procCount === 1, `[process-restart:${engine}] independent online session has 1 synced note (0 duplicates, got ${procCount})`)
  await vp.getByTestId('all-pages-row').first().locator('.pt-title').click()
  await vp.getByTestId('editor').locator('.ProseMirror').waitFor({ state: 'visible', timeout: 15_000 })
  const procSynced = await vp.getByTestId('editor').locator('.ProseMirror').textContent()
  ok(
    Boolean(procSynced && procSynced.includes(procBody1) && procSynced.includes(procBody2)),
    `[process-restart:${engine}] independent online session verified exact synchronized content`,
  )
  await verifyCtx.close()

  ok(pageErrors.length === 0, pageErrors.length ? `page errors: ${pageErrors.join(' | ')}` : 'zero uncaught page errors across entire offline & process-restart E2E')
} finally {
  await browser.close()
  fs.rmSync(persistentProfileDir, { recursive: true, force: true })
}
