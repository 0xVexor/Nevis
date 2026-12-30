import { expect, test, type Browser, type Page } from '@playwright/test'

const PW = 'correct horse battery'

async function openStandalonePwa(
  browser: Browser,
  opts: { width?: number; height?: number; dpr?: number; lang?: 'fa' | 'en'; theme?: 'dark' | 'light' } = {},
) {
  const { width = 390, height = 844, dpr = 3, lang = 'en', theme = 'dark' } = opts
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    hasTouch: true,
    storageState: {
      cookies: [],
      origins: [{ origin: 'http://localhost:5174', localStorage: [{ name: 'nevis.device', value: JSON.stringify({ lang, theme }) }] }],
    },
  })
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
  })
  const page = await ctx.newPage()
  const consoleErrors: string[] = []
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()) })
  page.on('pageerror', err => consoleErrors.push(String(err)))

  await page.goto('/')
  await page.getByRole('button', { name: lang === 'fa' ? 'حساب ندارم' : 'I have no account' }).click()
  await page.locator('input[name=username]').fill(`nav${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`)
  await page.locator('input[name=password]').fill(PW)
  await page.getByTestId('auth-submit').click()
  await expect(page.getByTestId('recovery')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('ws-new').click()
  await expect(page.getByTestId('mobile-home-study')).toBeVisible({ timeout: 20_000 })
  // Ignore any pre-login 401 from initial /v1/me probe before registration completes.
  consoleErrors.length = 0
  return { ctx, page, consoleErrors }
}

async function seedNavWorkspace(page: Page) {
  return page.evaluate(async () => {
    const ws = (window as unknown as {
      __ws: {
        newFolder: (parent: string, title: string) => Promise<string>
        newPage: (parent: string, title: string) => Promise<string>
        writeBody: (id: string, json: unknown) => Promise<void>
        flushAll: () => Promise<unknown>
        ws: string
      }
    }).__ws

    const folderA = await ws.newFolder('', 'Folder Alpha')
    const folderB = await ws.newFolder(folderA, 'Folder Beta')
    const deepNote = await ws.newPage(folderB, 'Deep Note Beta')
    await ws.writeBody(deepNote, {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'UNIQUE-BODY-DEEP-BETA-9001' }] },
        {
          type: 'taskList',
          content: [{
            type: 'taskItem',
            attrs: { checked: false, blockId: 'tsk-nav-1' },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Inspect swipe-back navigation' }] }],
          }],
        },
        {
          type: 'toggle',
          attrs: { open: false, blockId: 'card-nav-1' },
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'What owns PWA history?' }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'usePwaNavigation with history.state keys' }] },
          ],
        },
      ],
    })

    const pageC = await ws.newPage('', 'Page Gamma')
    await ws.writeBody(pageC, {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'UNIQUE-BODY-GAMMA-3003' }] }],
    })

    const pageB = await ws.newPage('', 'Page Bravo')
    await ws.writeBody(pageB, {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'UNIQUE-BODY-BRAVO-2002 ' }, { type: 'pageLink', attrs: { dstId: pageC, label: 'Page Gamma' } }] },
      ],
    })

    const pageA = await ws.newPage('', 'Page Alpha')
    await ws.writeBody(pageA, {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'UNIQUE-BODY-ALPHA-1001 ' }, { type: 'pageLink', attrs: { dstId: pageB, label: 'Page Bravo' } }] },
        ...Array.from({ length: 24 }, (_, i) => ({
          type: 'paragraph',
          content: [{ type: 'text', text: `Scroll filler line ${i + 1} for Page Alpha reading position restoration.` }],
        })),
      ],
    })

    // Seed extra pages so lists have real scroll height
    for (let i = 1; i <= 14; i++) {
      await ws.newPage('', `List Note ${String(i).padStart(2, '0')}`)
    }
    await ws.flushAll()
    return { wsId: ws.ws, folderA, folderB, deepNote, pageA, pageB, pageC }
  })
}

async function dispatchEdgeSwipe(
  page: Page,
  selector: string,
  opts: { startX: number; endX: number; startY?: number; endY?: number; cancel?: boolean; multiTouch?: boolean },
) {
  await page.locator(selector).first().evaluate((el, o) => {
    const mk = (x: number, y: number, id = 1) => ({ clientX: x, clientY: y, identifier: id, target: el })
    const start = new Event('touchstart', { bubbles: true, cancelable: true })
    Object.defineProperty(start, 'touches', { value: [mk(o.startX, o.startY ?? 360)] })
    el.dispatchEvent(start)

    const midX = o.startX + (o.endX - o.startX) * 0.5
    const midY = (o.startY ?? 360) + ((o.endY ?? 360) - (o.startY ?? 360)) * 0.5
    const move1 = new Event('touchmove', { bubbles: true, cancelable: true })
    Object.defineProperty(move1, 'touches', {
      value: o.multiTouch ? [mk(midX, midY, 1), mk(midX + 30, midY + 10, 2)] : [mk(midX, midY, 1)],
    })
    el.dispatchEvent(move1)

    if (!o.multiTouch) {
      const move2 = new Event('touchmove', { bubbles: true, cancelable: true })
      Object.defineProperty(move2, 'touches', { value: [mk(o.endX, o.endY ?? 360, 1)] })
      el.dispatchEvent(move2)
    }

    const end = new Event(o.cancel ? 'touchcancel' : 'touchend', { bubbles: true, cancelable: true })
    Object.defineProperty(end, 'touches', { value: [] })
    el.dispatchEvent(end)
  }, opts)
}

test.describe('Installed PWA Navigation, Document Loading & Settings Redesign', () => {
  test('navigation history, nested folders, context restoration, gesture guards, trashed fallback, and RTL/LTR edge swipe', async ({ browser }) => {
    test.setTimeout(120_000)
    const { ctx, page } = await openStandalonePwa(browser, { width: 390, height: 844, lang: 'en', theme: 'dark' })
    const seeded = await seedNavWorkspace(page)
    await page.waitForTimeout(300)

    // 1. Home -> Page A -> Back -> Home
    await page.goto('/#/home')
    await expect(page.getByTestId('mobile-home-study')).toBeVisible()
    await page.evaluate(id => { location.hash = `#/page/${id}` }, seeded.pageA)
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001', { timeout: 10_000 })
    await page.locator('.mobile-page-header').getByRole('button', { name: 'Back' }).click()
    await expect(page.getByTestId('mobile-home-study')).toBeVisible()

    // 2. Browser/system Back does NOT push forward ping-pong entry
    await page.evaluate(id => { location.hash = `#/page/${id}` }, seeded.pageA)
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001')
    await page.goBack()
    await expect(page.getByTestId('mobile-home-study')).toBeVisible()
    await page.evaluate(() => window.dispatchEvent(new Event('nevis:mobile-back')))
    await page.waitForTimeout(150)
    await expect(page.getByTestId('mobile-home-study')).toBeVisible()

    // 3. Primary dock tab switching does NOT create endless Back loops
    await page.getByTestId('nav-all').click()
    await expect(page.getByTestId('all-pages')).toBeVisible()
    await page.getByTestId('nav-files').click()
    await expect(page.getByTestId('files')).toBeVisible()
    await page.getByTestId('nav-home').click()
    await expect(page.getByTestId('mobile-home-study')).toBeVisible()
    await page.evaluate(() => window.dispatchEvent(new Event('nevis:mobile-back')))
    await page.waitForTimeout(120)
    expect(await page.evaluate(() => location.hash)).toBe('#/home')

    // 4. Pages context restoration (search query + sort + scroll)
    await page.getByTestId('nav-all').click()
    await expect(page.getByTestId('all-pages')).toBeVisible()
    await page.locator('.ios-pages-tab .ios-search-box input').fill('List Note')
    await page.locator('.ios-pages-head-acts').getByRole('button', { name: 'Sort' }).click()
    const scroller = page.locator('.scroller')
    await scroller.evaluate(el => { el.scrollTop = 220 })
    await page.getByTestId('all-pages-row').filter({ has: page.locator('.ios-page-row-title', { hasText: 'List Note 10' }) }).locator('.ios-page-row-main').click()
    await expect(page.getByTestId('title')).toHaveValue('List Note 10', { timeout: 10_000 })
    await dispatchEdgeSwipe(page, '.page-cols', { startX: 16, endX: 220 })
    await expect(page.getByTestId('all-pages')).toBeVisible()
    await expect(page.locator('.ios-pages-tab .ios-search-box input')).toHaveValue('List Note')
    await expect(page.locator('.ios-pages-head-acts').getByRole('button', { name: 'Sort' })).toContainText('Title')
    await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(150)
    await page.locator('.ios-pages-tab .ios-search-box input').fill('')

    // 5. Files -> Folder Alpha -> Folder Beta -> Deep Note Beta -> Back -> Folder Beta -> Back -> Folder Alpha -> Back -> Files
    await page.getByTestId('nav-files').click()
    await expect(page.getByTestId('files')).toBeVisible()
    await page.getByTestId('folder-tile').filter({ hasText: 'Folder Alpha' }).locator('.ios-folder-tile-main').click()
    await expect(page.locator('.ios-files-title h1')).toHaveText('Folder Alpha')
    await page.getByTestId('folder-tile').filter({ hasText: 'Folder Beta' }).locator('.ios-folder-tile-main').click()
    await expect(page.locator('.ios-files-title h1')).toHaveText('Folder Beta')
    await page.locator('.ios-file-row').filter({ hasText: 'Deep Note Beta' }).locator('.ios-file-row-main').click()
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-DEEP-BETA-9001', { timeout: 10_000 })

    // Edge-swipe back -> Folder Beta
    await dispatchEdgeSwipe(page, '.page-cols', { startX: 14, endX: 230 })
    await expect(page.locator('.ios-files-title h1')).toHaveText('Folder Beta')
    // Edge-swipe back -> Folder Alpha
    await dispatchEdgeSwipe(page, '.main', { startX: 14, endX: 230 })
    await expect(page.locator('.ios-files-title h1')).toHaveText('Folder Alpha')
    // Edge-swipe back -> Files root
    await dispatchEdgeSwipe(page, '.main', { startX: 14, endX: 230 })
    await expect(page.locator('.ios-files-title h1')).toHaveText('Files')

    // 6. Linked Page A -> Page B -> Page C -> Back -> Page B -> Back -> Page A (verifying actual rendered body + scroll restoration!)
    await page.goto(`/#/page/${seeded.pageA}`)
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001', { timeout: 10_000 })
    await scroller.evaluate(el => { el.scrollTop = 180 })
    await page.locator('.ProseMirror .page-link').filter({ hasText: 'Page Bravo' }).first().click()
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-BRAVO-2002', { timeout: 10_000 })
    await page.locator('.ProseMirror .page-link').filter({ hasText: 'Page Gamma' }).first().click()
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-GAMMA-3003', { timeout: 10_000 })

    await dispatchEdgeSwipe(page, '.page-cols', { startX: 14, endX: 240 })
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-BRAVO-2002', { timeout: 10_000 })
    await dispatchEdgeSwipe(page, '.page-cols', { startX: 14, endX: 240 })
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001', { timeout: 10_000 })

    // 7. Gesture safety: touchcancel, short swipe, multi-touch, vertical scroll near edge, modal open -> NONE navigate & zero residual transform
    await dispatchEdgeSwipe(page, '.page-cols', { startX: 14, endX: 240, cancel: true })
    await dispatchEdgeSwipe(page, '.page-cols', { startX: 14, endX: 45 }) // too short
    await dispatchEdgeSwipe(page, '.page-cols', { startX: 14, endX: 220, multiTouch: true })
    await dispatchEdgeSwipe(page, '.page-cols', { startX: 14, endX: 40, startY: 300, endY: 520 }) // vertical scroll
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001')
    expect(await page.locator('.page-cols').evaluate(el => getComputedStyle(el).transform)).toBe('none')

    // Edge-swipe while a bottom sheet is open must NOT navigate underlying page
    await page.locator('.mobile-page-header').getByRole('button', { name: 'Share & options' }).click()
    await expect(page.locator('.ios-sheet')).toBeVisible()
    await dispatchEdgeSwipe(page, '.page-cols', { startX: 14, endX: 260 })
    await expect(page.locator('.ios-sheet')).toBeVisible()
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001')
    await page.keyboard.press('Escape')
    await expect(page.locator('.ios-sheet')).toHaveCount(0)

    // 8. touchcancel on dock tab swipe NEVER switches tab
    await page.goto('/#/home')
    await expect(page.getByTestId('mobile-home-study')).toBeVisible()
    await dispatchEdgeSwipe(page, '.scroller', { startX: 300, endX: 90, cancel: true })
    await page.waitForTimeout(120)
    expect(await page.evaluate(() => location.hash)).toBe('#/home')
    expect(await page.locator('.ios-tab-stage').evaluate(el => getComputedStyle(el).transform)).toBe('none')

    // 9. Tasks context preservation when opening source page & returning
    await page.goto('/#/tasks')
    await expect(page.getByTestId('tasks')).toBeVisible()
    await page.locator('.ios-tk-status-pill', { hasText: 'Active' }).click()
    await expect(page.locator('.ios-tk-status-pill', { hasText: 'Active' })).toHaveAttribute('aria-selected', 'true')
    await page.locator('.ios-tk-chip').filter({ hasText: 'Deep Note Beta' }).click()
    await page.locator('.ios-tk-open-pill').click()
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-DEEP-BETA-9001', { timeout: 10_000 })
    await dispatchEdgeSwipe(page, '.page-cols', { startX: 14, endX: 240 })
    await expect(page.getByTestId('tasks')).toBeVisible()
    await expect(page.locator('.ios-tk-status-pill', { hasText: 'Active' })).toHaveAttribute('aria-selected', 'true')

    // 10. Trashed destination skipped on Back & direct trashed route shows clean recoverable fallback
    await page.goto('/#/home')
    await page.evaluate(id => { location.hash = `#/page/${id}` }, seeded.pageB)
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-BRAVO-2002')
    await page.evaluate(id => { location.hash = `#/page/${id}` }, seeded.pageC)
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-GAMMA-3003')
    await page.evaluate(async id => {
      const ws = (window as unknown as { __ws: { trash: (x: string) => Promise<void> } }).__ws
      await ws.trash(id)
    }, seeded.pageB)
    await dispatchEdgeSwipe(page, '.page-cols', { startX: 14, endX: 240 })
    // Page B is trashed -> skipped directly back to Home!
    await expect(page.getByTestId('mobile-home-study')).toBeVisible()
    // Direct route to trashed Page B shows recoverable fallback card
    await page.goto(`/#/page/${seeded.pageB}`)
    await expect(page.getByTestId('page-trashed-fallback')).toBeVisible()

    // 11. Cold launch directly into #/settings/appearance falls back cleanly to #/settings then #/home
    const coldCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      hasTouch: true,
      storageState: await ctx.storageState(),
    })
    await coldCtx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true, configurable: true }))
    const coldPage = await coldCtx.newPage()
    await coldPage.goto('/#/settings/appearance')
    await expect(coldPage.getByTestId('settings-device')).toBeVisible({ timeout: 20_000 })
    await coldPage.locator('.ios-sub-header').getByRole('button', { name: 'Back' }).click()
    await expect(coldPage.locator('[data-settings-section="index"]')).toBeVisible()
    await coldPage.locator('.ios-sub-header').getByRole('button', { name: 'Back' }).click()
    await expect(coldPage.getByTestId('mobile-home-study')).toBeVisible()
    await coldCtx.close()

    // 12. RTL leading edge (right edge -> swipe left) navigates back cleanly
    await page.evaluate(async () => {
      const path = '/src/deviceSettings.ts'
      const mod = await import(path)
      mod.updateSettings({ lang: 'fa', dir: 'rtl' })
    })
    await page.goto('/#/home')
    await page.evaluate(id => { location.hash = `#/page/${id}` }, seeded.pageA)
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001')
    // Left edge in RTL must NOT navigate back
    await dispatchEdgeSwipe(page, '.page-cols', { startX: 14, endX: 240 })
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001')
    // Right edge (leading edge in RTL) swiping left navigates back!
    await dispatchEdgeSwipe(page, '.page-cols', { startX: 376, endX: 130 })
    await expect(page.getByTestId('mobile-home-study')).toBeVisible()

    await ctx.close()
  })

  test('rapid navigation, delayed document load, edit-and-immediate-back persistence, offline reopen, and error retry', async ({ browser }) => {
    test.setTimeout(120_000)
    const { ctx, page } = await openStandalonePwa(browser, { width: 390, height: 844, lang: 'en', theme: 'dark' })
    const seeded = await seedNavWorkspace(page)

    // 1. Edit content & title, IMMEDIATELY swipe Back inside throttle window, then reopen -> edits preserved!
    await page.goto('/#/all')
    await page.getByTestId('all-pages-row').filter({ hasText: 'Page Alpha' }).locator('.ios-page-row-main').click()
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001', { timeout: 10_000 })
    await page.locator('.mobile-page-header .ios-edit-pill').click()
    await page.getByTestId('title').fill('Page Alpha Edited')
    const pm = page.locator('.ProseMirror')
    await pm.click()
    await page.keyboard.type(' INSTANT-BACK-EDIT-777')
    // Immediately swipe back without waiting for 300ms/400ms throttle timers!
    await dispatchEdgeSwipe(page, '.page-cols', { startX: 12, endX: 240 })
    await expect(page.getByTestId('all-pages')).toBeVisible()
    await expect(page.getByTestId('all-pages-row').filter({ hasText: 'Page Alpha Edited' })).toBeVisible({ timeout: 10_000 })
    await page.getByTestId('all-pages-row').filter({ hasText: 'Page Alpha Edited' }).locator('.ios-page-row-main').click()
    await expect(page.locator('.ProseMirror')).toContainText('INSTANT-BACK-EDIT-777', { timeout: 10_000 })
    await expect(page.getByTestId('title')).toHaveValue('Page Alpha Edited')

    // 2. Delayed openDoc for Page B -> immediately Back to Page A before B finishes -> B cannot overwrite A!
    await page.evaluate((slowId) => {
      const ws = (window as unknown as { __ws: { openDoc: (id: string) => Promise<unknown> } }).__ws
      const orig = ws.openDoc.bind(ws)
      ;(window as unknown as { __origOpenDoc?: typeof orig }).__origOpenDoc = orig
      ws.openDoc = (id: string) => {
        if (id === slowId) {
          return new Promise((resolve, reject) => {
            setTimeout(() => { orig(id).then(resolve, reject) }, 450)
          })
        }
        return orig(id)
      }
    }, seeded.pageB)

    await page.evaluate(id => { location.hash = `#/page/${id}` }, seeded.pageB)
    await page.waitForTimeout(80) // Still loading Page B!
    await page.evaluate(() => window.dispatchEvent(new Event('nevis:mobile-back')))
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001', { timeout: 10_000 })
    // Wait past the 450ms delayed Page B resolution and verify Page A is NOT overwritten!
    await page.waitForTimeout(600)
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001')
    await expect(page.locator('.ProseMirror')).not.toContainText('UNIQUE-BODY-BRAVO-2002')

    // Restore original openDoc
    await page.evaluate(() => {
      const w = window as unknown as { __ws: { openDoc: unknown }; __origOpenDoc?: unknown }
      if (w.__origOpenDoc) w.__ws.openDoc = w.__origOpenDoc
    })

    // 3. Transient openDoc failure -> recoverable error card -> Try again succeeds!
    await page.evaluate((failId) => {
      const w = window as unknown as { __ws: { openDoc: (id: string) => Promise<unknown> }; __failPageC?: boolean }
      const orig = w.__ws.openDoc.bind(w.__ws)
      w.__failPageC = true
      w.__ws.openDoc = (id: string) => {
        if (id === failId && w.__failPageC) {
          return Promise.reject(new Error('Simulated IDB read failure'))
        }
        return orig(id)
      }
    }, seeded.pageC)
    await page.evaluate(id => { location.hash = `#/page/${id}` }, seeded.pageC)
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 10_000 })
    await page.evaluate(() => { (window as unknown as { __failPageC?: boolean }).__failPageC = false })
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-GAMMA-3003', { timeout: 10_000 })

    // 4. Offline navigation: open cached page -> Back -> reopen cached page offline
    await page.route('**/v1/**', r => r.abort('internetdisconnected'))
    await page.evaluate(() => window.dispatchEvent(new Event('nevis:mobile-back')))
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001', { timeout: 10_000 })
    await page.evaluate(id => { location.hash = `#/page/${id}` }, seeded.pageC)
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-GAMMA-3003', { timeout: 10_000 })
    await page.unroute('**/v1/**')

    await ctx.close()
  })

  test('navigation stress test: 30 list-page cycles, 20 nested doc cycles, 20 Settings cycles, 10 edit-back-reopen cycles, 10 canceled swipes', async ({ browser }) => {
    test.setTimeout(120_000)
    const { ctx, page, consoleErrors } = await openStandalonePwa(browser, { width: 390, height: 844, lang: 'en', theme: 'dark' })
    const seeded = await seedNavWorkspace(page)

    const assertHealthyViewport = async () => {
      const geom = await page.evaluate(() => {
        const app = document.querySelector('.app.pwa-app')
        const rect = app?.getBoundingClientRect()
        const pc = document.querySelector('.page-cols')
        return {
          hasApp: Boolean(app),
          bottom: rect ? Math.round(rect.bottom) : 0,
          pcTransform: pc ? getComputedStyle(pc).transform : 'none',
        }
      })
      expect(geom.hasApp).toBe(true)
      expect(Math.abs(geom.bottom - 844)).toBeLessThanOrEqual(2)
      expect(geom.pcTransform).toBe('none')
    }

    // 30 cycles: Pages list -> open Page -> Back to Pages
    await page.goto('/#/all')
    await expect(page.getByTestId('all-pages')).toBeVisible()
    for (let i = 0; i < 30; i++) {
      const target = i % 2 === 0 ? 'Page Alpha' : 'Page Gamma'
      const bodyMarker = i % 2 === 0 ? 'UNIQUE-BODY-ALPHA-1001' : 'UNIQUE-BODY-GAMMA-3003'
      await page.getByTestId('all-pages-row').filter({ has: page.locator('.ios-page-row-title', { hasText: target }) }).first().locator('.ios-page-row-main').click()
      await expect(page.locator('.ProseMirror')).toContainText(bodyMarker, { timeout: 10_000 })
      if (i % 3 === 0) await dispatchEdgeSwipe(page, '.page-cols', { startX: 12, endX: 230 })
      else await page.locator('.mobile-page-header').getByRole('button', { name: 'Back' }).click()
      await expect(page.getByTestId('all-pages')).toBeVisible()
    }
    await assertHealthyViewport()

    // 20 cycles: nested doc A -> B -> Back -> A
    await page.goto(`/#/page/${seeded.pageA}`)
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001')
    for (let i = 0; i < 20; i++) {
      await page.locator('.ProseMirror .page-link').filter({ hasText: 'Page Bravo' }).first().click()
      await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-BRAVO-2002', { timeout: 10_000 })
      await dispatchEdgeSwipe(page, '.page-cols', { startX: 14, endX: 230 })
      await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001', { timeout: 10_000 })
    }
    await assertHealthyViewport()

    // 20 cycles: Settings directory -> detail -> Back
    await page.goto('/#/settings')
    await expect(page.locator('[data-settings-section="index"]')).toBeVisible()
    const tabs = ['appearance', 'editor', 'language', 'sync', 'data', 'connections'] as const
    for (let i = 0; i < 20; i++) {
      const tab = tabs[i % tabs.length]!
      await page.getByTestId(`settings-nav-${tab}`).click()
      await expect(page.locator(`[data-settings-section="${tab}"]`)).toBeVisible()
      if (i % 2 === 0) await dispatchEdgeSwipe(page, '.main', { startX: 14, endX: 230 })
      else await page.locator('.ios-sub-header').getByRole('button', { name: 'Back' }).click()
      await expect(page.locator('[data-settings-section="index"]')).toBeVisible()
    }
    await assertHealthyViewport()

    // 10 cycles: edit -> immediate swipe Back -> reopen same page
    await page.goto('/#/all')
    for (let i = 0; i < 10; i++) {
      const marker = `STRESS-${i}`
      const gammaRow = page.getByTestId('all-pages-row').filter({ has: page.locator('.ios-page-row-title', { hasText: 'Page Gamma' }) }).first().locator('.ios-page-row-main')
      await gammaRow.click()
      await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-GAMMA-3003', { timeout: 10_000 })
      await page.locator('.mobile-page-header .ios-edit-pill').click()
      await page.locator('.ProseMirror').click()
      await page.keyboard.type(` ${marker}`)
      await dispatchEdgeSwipe(page, '.page-cols', { startX: 14, endX: 230 })
      await expect(page.getByTestId('all-pages')).toBeVisible()
      await gammaRow.click()
      await expect(page.locator('.ProseMirror')).toContainText(marker, { timeout: 10_000 })
      await page.locator('.mobile-page-header').getByRole('button', { name: 'Back' }).click()
      await expect(page.getByTestId('all-pages')).toBeVisible()
    }

    // 10 interrupted / canceled edge swipes + simulated background/foreground resume
    await page.goto(`/#/page/${seeded.pageA}`)
    await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001')
    for (let i = 0; i < 10; i++) {
      await dispatchEdgeSwipe(page, '.page-cols', { startX: 14, endX: 220, cancel: i % 2 === 0, multiTouch: i % 2 === 1 })
      await expect(page.locator('.ProseMirror')).toContainText('UNIQUE-BODY-ALPHA-1001')
    }
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('pageshow'))
    })
    await assertHealthyViewport()
    expect(consoleErrors).toEqual([])
    await ctx.close()
  })

  test('redesigned PWA Settings directory, detail screens, deep links, auth guards, responsive matrix, and Desktop Web intact', async ({ browser }) => {
    test.setTimeout(120_000)
    const { ctx, page } = await openStandalonePwa(browser, { width: 440, height: 956, dpr: 3, lang: 'en', theme: 'dark' })

    // 1. Open Settings via Home header gear -> opens compact grouped directory (#/settings)
    await page.getByTestId('nav-settings').click()
    await expect(page).toHaveURL(/#\/settings$/)
    await expect(page.locator('[data-settings-section="index"]')).toBeVisible()
    await expect(page.getByTestId('settings-account-summary')).toBeVisible()

    // Non-admin user must NOT see Administration group
    await expect(page.getByTestId('settings-nav-admin')).toHaveCount(0)

    // Real trailing values rendered on main directory
    await expect(page.getByTestId('settings-nav-appearance')).toContainText('Dark')
    await expect(page.getByTestId('settings-nav-language')).toContainText('English')

    // Unauthorized deep link #/settings/admin safely falls back to main Settings directory
    await page.goto('/#/settings/admin')
    await expect(page.locator('[data-settings-section="index"]')).toBeVisible({ timeout: 10_000 })
    await expect(page.getByTestId('invite-admin')).toHaveCount(0)

    // Invalid deep link #/settings/unknown safely falls back to main Settings directory
    await page.goto('/#/settings/unknown-section')
    await expect(page.locator('[data-settings-section="index"]')).toBeVisible()

    // 2. Responsive & RTL/LTR + Light/Dark overflow & icon-background checks across viewport matrix
    const viewports = [
      { width: 320, height: 568 },
      { width: 375, height: 812 },
      { width: 390, height: 844 },
      { width: 430, height: 932 },
      { width: 440, height: 956 },
      { width: 956, height: 440 },
      { width: 820, height: 1180 },
    ]
    for (const vp of viewports) {
      await page.setViewportSize(vp)
      const check = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        nestedIconBg: [...document.querySelectorAll('.ios-set-badge .pg-ic.tile')].some(el => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)'),
      }))
      expect(check.overflow, `overflow at ${vp.width}x${vp.height}`).toBe(false)
      expect(check.nestedIconBg).toBe(false)
    }
    await page.setViewportSize({ width: 440, height: 956 })

    // 3. Appearance detail: theme switch updates live & reflects in directory trailing value
    await page.getByTestId('settings-nav-appearance').click()
    await expect(page).toHaveURL(/#\/settings\/appearance$/)
    await expect(page.getByTestId('settings-device')).toBeVisible()
    await page.getByTestId('settings-device').getByRole('button', { name: 'Light' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await page.locator('.ios-sub-header').getByRole('button', { name: 'Back' }).click()
    await expect(page.locator('[data-settings-section="index"]')).toBeVisible()
    await expect(page.getByTestId('settings-nav-appearance')).toContainText('Light')

    // 4. Editor & Typography detail: text size slider + sample text
    await page.getByTestId('settings-nav-editor').click()
    await expect(page).toHaveURL(/#\/settings\/editor$/)
    await expect(page.locator('.ios-set-sample')).toBeVisible()
    await page.locator('.ios-sub-header').getByRole('button', { name: 'Back' }).click()

    // 5. Language & Layout detail: switch to Persian RTL and verify zero overflow
    await page.getByTestId('settings-nav-language').click()
    await expect(page).toHaveURL(/#\/settings\/language$/)
    await expect(page.getByTestId('settings-synced')).toBeVisible()
    await page.getByRole('button', { name: 'فارسی' }).click()
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
    await page.getByRole('button', { name: 'English' }).click()
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
    await page.locator('.ios-sub-header').getByRole('button', { name: 'Back' }).click()

    // 6. Sync & Storage detail: live status, storage quota, and account email form
    await page.getByTestId('settings-nav-sync').click()
    await expect(page).toHaveURL(/#\/settings\/sync$/)
    await expect(page.getByTestId('settings-sync')).toBeVisible()
    await expect(page.getByTestId('settings-storage')).toBeVisible()
    await expect(page.getByTestId('account-email')).toBeVisible()
    await page.locator('.ios-sub-header').getByRole('button', { name: 'Back' }).click()

    // 7. Data & Backup deep link + reload persistence
    await page.goto('/#/settings/data')
    await expect(page.getByTestId('settings-data')).toBeVisible()
    await expect(page.getByTestId('export-bundle')).toBeVisible()
    await expect(page.getByTestId('export-markdown')).toBeVisible()
    await expect(page.getByTestId('import-markdown')).toBeVisible()
    await page.reload()
    await expect(page.getByTestId('settings-data')).toBeVisible({ timeout: 20_000 })

    // 8. AI & MCP detail screen: native cards, zero overflow at 320px, token create + revoke, snippet toggle
    await page.goto('/#/settings/connections')
    await expect(page.getByTestId('settings-connections')).toBeVisible()
    await page.setViewportSize({ width: 320, height: 568 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
    await page.getByLabel('Create token').fill('QA Mobile Client')
    await page.getByRole('button', { name: 'Create' }).click()
    await expect(page.getByText('QA Mobile Client')).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole('button', { name: 'Copy token' })).toBeVisible()
    await page.getByRole('button', { name: 'Revoke' }).first().click()
    await expect(page.getByText('QA Mobile Client')).toHaveCount(0, { timeout: 10_000 })
    await page.getByRole('button', { name: 'MCP JSON snippet' }).click()
    await expect(page.locator('.ios-set-pre')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)

    // 9. Reset requires confirmation sheet (first tap NEVER resets directly)
    await page.setViewportSize({ width: 440, height: 956 })
    await page.goto('/#/settings')
    await page.getByTestId('settings-nav-reset').click()
    await expect(page.locator('.ios-sheet')).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await page.locator('.ios-sheet').getByRole('button', { name: 'Cancel' }).click()
    await expect(page.locator('.ios-sheet')).toHaveCount(0)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

    await ctx.close()

    // 10. Desktop Web Settings regression check (1280x800, NOT standalone)
    const webCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      storageState: {
        cookies: [],
        origins: [{ origin: 'http://localhost:5174', localStorage: [{ name: 'nevis.device', value: JSON.stringify({ lang: 'en', theme: 'light' }) }] }],
      },
    })
    const webPage = await webCtx.newPage()
    await webPage.goto('/')
    await webPage.getByRole('button', { name: 'I have no account' }).click()
    await webPage.locator('input[name=username]').fill(`webset${Date.now().toString(36)}`)
    await webPage.locator('input[name=password]').fill(PW)
    await webPage.getByTestId('auth-submit').click()
    await expect(webPage.getByTestId('recovery')).toBeVisible({ timeout: 30_000 })
    await webPage.getByTestId('ws-new').click()
    await expect(webPage.getByTestId('nav-settings')).toBeVisible({ timeout: 20_000 })
    await webPage.getByTestId('nav-settings').click()
    await expect(webPage.getByTestId('settings-tab-appearance')).toBeVisible()
    await webPage.getByTestId('settings-tab-connections').click()
    await expect(webPage.getByTestId('settings-connections')).toBeVisible()
    await webCtx.close()
  })
})
