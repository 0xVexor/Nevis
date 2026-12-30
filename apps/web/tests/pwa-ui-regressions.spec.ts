import { expect, test, type Browser, type Page } from '@playwright/test'
import { pressMod } from './shell-helpers'

const PW = 'correct horse battery'

async function openPwa(
  browser: Browser,
  viewport = { width: 390, height: 844 },
  opts: { deviceScaleFactor?: number; lang?: 'fa' | 'en'; theme?: 'light' | 'dark' } = {},
) {
  const browserName = browser.browserType().name()
  const lang = opts.lang ?? 'fa'
  const settings: Record<string, string> = { lang }
  if (opts.theme) settings.theme = opts.theme
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: opts.deviceScaleFactor,
    hasTouch: true,
    isMobile: browserName === 'chromium' ? true : undefined,
    storageState: {
      cookies: [],
      origins: [{ origin: 'http://localhost:5174', localStorage: [{ name: 'nevis.device', value: JSON.stringify(settings) }] }],
    },
  })
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
  })
  const page = await ctx.newPage()
  await page.goto('/')
  await page.getByRole('button', { name: lang === 'fa' ? 'حساب ندارم' : 'I have no account' }).click()
  await page.locator('input[name=username]').fill(`reg${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`)
  await page.locator('input[name=password]').fill(PW)
  await page.getByTestId('auth-submit').click()
  await expect(page.getByTestId('recovery')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('ws-new').click()
  await expect(page.getByTestId('mobile-home-study')).toBeVisible({ timeout: 20_000 })
  return { ctx, page }
}

async function assertStrictFullViewport(page: Page, label: string, expectedH: number) {
  const metrics = await page.evaluate(() => {
    const html = document.documentElement
    const body = document.body
    const root = document.getElementById('root')
    const app = document.querySelector<HTMLElement>('.app.pwa-app')
    const main = document.querySelector<HTMLElement>('.app.pwa-app .main')
    const scroller = document.querySelector<HTMLElement>('.app.pwa-app .scroller')
    const nav = document.querySelector<HTMLElement>('.mhs-navigation')
    const dock = document.querySelector<HTMLElement>('.mhs-dock')
    const navStyle = nav ? getComputedStyle(nav) : null
    const dockStyle = dock ? getComputedStyle(dock) : null
    const htmlStyle = getComputedStyle(html)
    const bodyStyle = getComputedStyle(body)
    const rootStyle = root ? getComputedStyle(root) : null
    const appStyle = app ? getComputedStyle(app) : null
    const probe = document.createElement('div')
    probe.style.cssText = 'position:fixed;visibility:hidden;padding-bottom:env(safe-area-inset-bottom,0px)'
    document.body.appendChild(probe)
    const safeBottom = parseFloat(getComputedStyle(probe).paddingBottom) || 0
    probe.remove()

    return {
      innerW: window.innerWidth,
      innerH: window.innerHeight,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      scrollW: html.scrollWidth,
      docScrollH: html.scrollHeight,
      safeBottom,
      htmlRect: html.getBoundingClientRect().toJSON(),
      htmlPos: htmlStyle.position,
      bodyRect: body.getBoundingClientRect().toJSON(),
      bodyPos: bodyStyle.position,
      rootRect: root?.getBoundingClientRect().toJSON() ?? null,
      rootPos: rootStyle?.position ?? null,
      appRect: app?.getBoundingClientRect().toJSON() ?? null,
      appPos: appStyle?.position ?? null,
      mainRect: main?.getBoundingClientRect().toJSON() ?? null,
      scrollerRect: scroller?.getBoundingClientRect().toJSON() ?? null,
      hasKb: app?.hasAttribute('data-keyboard') ?? false,
      visH: app?.style.getPropertyValue('--mobile-visible-height') ?? '',
      visTop: app?.style.getPropertyValue('--mobile-visible-top') ?? '',
      navRect: nav?.getBoundingClientRect().toJSON() ?? null,
      navPos: navStyle?.position ?? null,
      navPadBottom: navStyle ? parseFloat(navStyle.paddingBottom) || 0 : 0,
      dockRect: dock?.getBoundingClientRect().toJSON() ?? null,
      dockMarginBottom: dockStyle ? parseFloat(dockStyle.marginBottom) || 0 : 0,
    }
  })

  // 1-4. Root, body, #root, .app, .main, and .scroller geometry (both top & bottom bounds)
  expect(metrics.scrollX, `${label}: unintended horizontal window scroll`).toBe(0)
  expect(metrics.scrollY, `${label}: unintended vertical window scroll`).toBe(0)
  expect(metrics.scrollW, `${label}: horizontal overflow`).toBeLessThanOrEqual(metrics.innerW + 1)
  expect(metrics.docScrollH, `${label}: document vertical overflow`).toBeLessThanOrEqual(expectedH + 2)
  expect(metrics.htmlPos, `${label}: html must not be position:fixed`).not.toBe('fixed')
  expect(metrics.bodyPos, `${label}: body must not be position:fixed`).not.toBe('fixed')
  expect(metrics.rootPos, `${label}: #root must not be position:fixed`).not.toBe('fixed')
  expect(Math.abs(metrics.htmlRect.height - expectedH), `${label}: html height ${metrics.htmlRect.height} vs ${expectedH}`).toBeLessThanOrEqual(2)
  expect(Math.abs(metrics.htmlRect.bottom - expectedH), `${label}: html bottom ${metrics.htmlRect.bottom} vs ${expectedH}`).toBeLessThanOrEqual(2)
  expect(metrics.rootRect, `${label}: #root missing`).not.toBeNull()
  expect(Math.abs(metrics.rootRect!.height - expectedH), `${label}: #root height ${metrics.rootRect!.height} vs ${expectedH}`).toBeLessThanOrEqual(2)
  expect(Math.abs(metrics.rootRect!.bottom - expectedH), `${label}: #root bottom ${metrics.rootRect!.bottom} vs ${expectedH}`).toBeLessThanOrEqual(2)

  expect(metrics.appRect, `${label}: .app missing`).not.toBeNull()
  expect(metrics.appPos, `${label}: .app must not be position:fixed while keyboard is closed`).not.toBe('fixed')
  expect(Math.abs(metrics.appRect!.top), `${label}: .app top ${metrics.appRect!.top}`).toBeLessThanOrEqual(1)
  expect(Math.abs(metrics.appRect!.height - expectedH), `${label}: .app height ${metrics.appRect!.height} vs ${expectedH}`).toBeLessThanOrEqual(2)
  expect(Math.abs(metrics.appRect!.bottom - expectedH), `${label}: .app bottom ${metrics.appRect!.bottom} vs ${expectedH}`).toBeLessThanOrEqual(2)

  expect(metrics.mainRect, `${label}: .main missing`).not.toBeNull()
  expect(Math.abs(metrics.mainRect!.bottom - expectedH), `${label}: .main bottom ${metrics.mainRect!.bottom} vs ${expectedH}`).toBeLessThanOrEqual(2)
  expect(metrics.scrollerRect, `${label}: .scroller missing`).not.toBeNull()
  expect(Math.abs(metrics.scrollerRect!.bottom - expectedH), `${label}: .scroller bottom ${metrics.scrollerRect!.bottom} vs ${expectedH}`).toBeLessThanOrEqual(2)
  expect(metrics.scrollerRect!.height, `${label}: .scroller collapsed`).toBeGreaterThan(200)

  // 9. No stale keyboard attributes or viewport variables
  expect(metrics.hasKb, `${label}: stale data-keyboard`).toBe(false)
  expect(metrics.visH, `${label}: stale --mobile-visible-height`).toBe('')
  expect(metrics.visTop, `${label}: stale --mobile-visible-top`).toBe('')

  // 5-7 & 11. Outer navigation wrapper anchored to exact bottom; inner visible dock has exact safe-area clearance (no double safe-area, no elevated bottom gap)
  if (metrics.navRect && metrics.dockRect) {
    expect(metrics.navPos, `${label}: .mhs-navigation must anchor to .app (absolute)`).toBe('absolute')
    expect(Math.abs(metrics.navRect.bottom - expectedH), `${label}: .mhs-navigation bottom ${metrics.navRect.bottom} drifted from ${expectedH}`).toBeLessThanOrEqual(2)
    expect(Math.abs(metrics.navRect.bottom - metrics.appRect!.bottom), `${label}: .mhs-navigation detached from .app bottom`).toBeLessThanOrEqual(1.5)
    const expectedClearance = Math.max(10, metrics.safeBottom)
    expect(Math.abs(metrics.navPadBottom - expectedClearance), `${label}: double or invalid safe-area padding ${metrics.navPadBottom} vs ${expectedClearance}`).toBeLessThanOrEqual(1.5)
    const actualDockGap = expectedH - metrics.dockRect.bottom
    expect(Math.abs(actualDockGap - (expectedClearance + metrics.dockMarginBottom)), `${label}: visible dock gap ${actualDockGap}px deviates from expected clearance ${expectedClearance}px`).toBeLessThanOrEqual(2)
  }
}

async function seedRichWorkspace(page: Page) {
  await page.evaluate(async () => {
    const ws = (window as unknown as {
      __ws: {
        newFolder: (parent: string, title?: string) => Promise<string>
        newPage: (parent: string, title?: string) => Promise<string>
        setTitle: (id: string, title: string) => void
        setMeta: (id: string, meta: Record<string, unknown>) => Promise<void>
        tagPageByName: (id: string, name: string, on: boolean) => Promise<void>
        ensureInbox: () => Promise<string>
        appendTask: (page: string, text: string) => Promise<void>
        flushAll: () => Promise<void>
      }
    }).__ws

    const f1 = await ws.newFolder('', 'پروژه‌های مهندسی نرم‌افزار و معماری سیستم')
    await ws.setMeta(f1, { icon: '🚀' }) // Legacy custom folder icon metadata (must still render standard folder icon in PWA)
    await ws.newFolder('', 'Study Guides & Technical Architecture')
    for (let i = 1; i <= 14; i++) {
      const id = await ws.newPage(i <= 3 ? f1 : '', `یادداشت شماره ${i} — راهنمای کامل معماری و ساختار داده برای آزمون`)
      if (i === 4) {
        await ws.tagPageByName(id, 'جاوا', true)
        await ws.tagPageByName(id, 'معماری', true)
      }
    }
    const inboxId = await ws.ensureInbox()
    for (let i = 1; i <= 12; i++) {
      await ws.appendTask(inboxId, `کار شماره ${i} — بررسی دقیق چیدمان صفحه کارها و عدم تداخل عنوان بسیار طولانی با دکمه سه‌نقطه`)
    }
    await ws.flushAll()
  })
  await page.waitForTimeout(400)
}

test.describe('PWA Physical-Device Regression Suite (Sections 4–16)', () => {
  test('20-cycle navigation, 10-cycle editor/keyboard/sheet, orientation, and resume strict framing stress test', async ({ browser }) => {
    const { ctx, page } = await openPwa(browser, { width: 390, height: 844 })
    await seedRichWorkspace(page)

    // Cold launch & reload verification
    await assertStrictFullViewport(page, 'cold-home', 844)
    await page.reload()
    await expect(page.getByTestId('mobile-home-study')).toBeVisible({ timeout: 15_000 })
    await assertStrictFullViewport(page, 'reloaded-home', 844)

    // 20 complete navigation cycles: Home -> Pages -> Files -> Home (plus sub-screens & 10 editor/keyboard/sheet cycles)
    for (let iter = 0; iter < 20; iter++) {
      await page.goto('/#/home')
      await expect(page.getByTestId('mobile-home-study')).toBeVisible()
      await assertStrictFullViewport(page, `iter-${iter}-home`, 844)

      await page.getByTestId('nav-all').click()
      await expect(page.getByTestId('all-pages')).toBeVisible()
      await assertStrictFullViewport(page, `iter-${iter}-pages`, 844)

      await page.getByTestId('nav-files').click()
      await expect(page.getByTestId('files')).toBeVisible()
      await assertStrictFullViewport(page, `iter-${iter}-files`, 844)

      await page.getByTestId('nav-home').click()
      await expect(page.getByTestId('mobile-home-study')).toBeVisible()
      await assertStrictFullViewport(page, `iter-${iter}-home-return`, 844)

      if (iter % 6 === 0) {
        await page.goto('/#/tasks')
        await expect(page.getByTestId('tasks')).toBeVisible()
        await assertStrictFullViewport(page, `iter-${iter}-tasks`, 844)
        await page.locator('.ios-sub-header').getByRole('button', { name: 'عقب' }).click()
      } else if (iter % 6 === 2) {
        await page.goto('/#/cards')
        await expect(page.getByTestId('flashcards')).toBeVisible()
        await assertStrictFullViewport(page, `iter-${iter}-cards`, 844)
      } else if (iter % 6 === 4) {
        await page.goto('/#/settings/sync')
        await expect(page.getByTestId('settings')).toBeVisible()
        await assertStrictFullViewport(page, `iter-${iter}-settings`, 844)
      }

      // 10 complete Editor -> Edit -> Keyboard shrink -> Sheet open/close -> Blur -> Home cycles
      if (iter < 10) {
        await page.goto('/#/home')
        await expect(page.getByTestId('mobile-home-study')).toBeVisible()
        await page.locator('.mhs-card').click()
        await expect(page.getByTestId('title')).toBeVisible()
        await page.locator('.mobile-page-header .ios-edit-pill').click()
        await page.getByTestId('editor').locator('.ProseMirror').click()
        await page.evaluate(() => {
          const vv = window.visualViewport
          if (!vv) return
          Object.defineProperty(vv, 'height', { configurable: true, value: 440 })
          vv.dispatchEvent(new Event('resize'))
        })
        await expect(page.locator('.app[data-mobile-page]')).toHaveAttribute('data-keyboard', '')
        // Open and close editor Insert sheet while keyboard was active
        const insertBtn = page.locator('.mobile-block-bar button').first()
        if (await insertBtn.isVisible()) {
          await insertBtn.click()
          await page.waitForTimeout(60)
          await page.keyboard.press('Escape')
        }
        await page.evaluate(() => {
          const vv = window.visualViewport as unknown as Record<string, unknown> | undefined
          if (vv) { delete vv.height; window.visualViewport?.dispatchEvent(new Event('resize')) }
        })
        await page.locator('.mobile-page-header').getByRole('button', { name: 'عقب' }).click()
        await expect(page.getByTestId('mobile-home-study')).toBeVisible()
        await assertStrictFullViewport(page, `iter-${iter}-post-editor-home`, 844)
      }
    }

    // Last Home content item must remain completely reachable above the floating dock
    const scroller = page.locator('.app[data-mobile-dock] .scroller')
    await scroller.evaluate(el => { el.scrollTop = el.scrollHeight })
    const lastRowReachable = await page.evaluate(() => {
      const rows = document.querySelectorAll<HTMLElement>('.mhs-row')
      const last = rows[rows.length - 1]
      const dock = document.querySelector<HTMLElement>('.mhs-dock')
      if (!last || !dock) return false
      return last.getBoundingClientRect().bottom <= dock.getBoundingClientRect().top + 2
    })
    expect(lastRowReachable, 'Last Recent pages row must be reachable above the floating dock').toBe(true)

    // Orientation switch Portrait -> Landscape -> Portrait + visibilitychange & pageshow resume
    await page.setViewportSize({ width: 844, height: 390 })
    await page.waitForTimeout(100)
    await assertStrictFullViewport(page, 'landscape-home', 390)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })
    await page.waitForTimeout(100)
    await assertStrictFullViewport(page, 'portrait-resumed-home', 844)

    await ctx.close()
  })

  test('primary physical iPhone 16 Pro Max profile (440x956 DPR 3 dark EN) and full viewport matrix maintain exact bottom dock anchoring', async ({ browser }) => {
    const { ctx, page } = await openPwa(
      browser,
      { width: 440, height: 956 },
      { deviceScaleFactor: 3, lang: 'en', theme: 'dark' },
    )
    await seedRichWorkspace(page)

    // Primary reported profile: 440x956 DPR 3 dark English standalone Home + scrolled bottom
    await assertStrictFullViewport(page, 'iphone16pm-440x956-top', 956)
    await page.locator('.app[data-mobile-dock] .scroller').evaluate(el => { el.scrollTop = el.scrollHeight })
    await assertStrictFullViewport(page, 'iphone16pm-440x956-bottom', 956)
    const lastVisibleAboveDock = await page.evaluate(() => {
      const rows = document.querySelectorAll<HTMLElement>('.mhs-row')
      const last = rows[rows.length - 1]
      const dock = document.querySelector<HTMLElement>('.mhs-dock')
      if (!last || !dock) return false
      return last.getBoundingClientRect().bottom <= dock.getBoundingClientRect().top + 2
    })
    expect(lastVisibleAboveDock, 'Last Recent row must clear the dock at 440x956').toBe(true)

    // Full required CSS viewport matrix
    const matrix: [number, number][] = [
      [320, 568],
      [375, 812],
      [390, 844],
      [393, 852],
      [402, 874],
      [430, 932],
      [440, 956],
      [956, 440],
      [844, 390],
      [820, 1180],
    ]
    for (const [w, h] of matrix) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(60)
      await assertStrictFullViewport(page, `matrix-${w}x${h}`, h)
    }

    await ctx.close()
  })

  test('voice recorder scrolls Home to top and activates reliably from Home, Pages, and Files', async ({ browser }) => {
    const { ctx, page } = await openPwa(browser, { width: 390, height: 844 })
    // Mock getUserMedia + MediaRecorder so VoiceRecorder stays visibly open during verification
    await page.addInitScript(() => {
      const fakeStream = { getTracks: () => [{ stop() {} }], clone: () => ({ getTracks: () => [{ stop() {} }] }) }
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: async () => fakeStream },
      })
      class FakeRecorder {
        state = 'inactive'
        mimeType = 'audio/webm'
        ondataavailable: ((e: { data: Blob }) => void) | null = null
        onstop: (() => void) | null = null
        onerror: (() => void) | null = null
        static isTypeSupported() { return true }
        start() { this.state = 'recording' }
        pause() { this.state = 'paused' }
        resume() { this.state = 'recording' }
        stop() { this.state = 'inactive'; this.onstop?.() }
      }
      ;(window as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeRecorder
    })
    await page.reload()
    await expect(page.getByTestId('mobile-home-study')).toBeVisible({ timeout: 15_000 })
    await seedRichWorkspace(page)

    // 1. Scroll Home down, tap mic -> scrolls back to top and VoiceRecorder is visible inside viewport
    const scroller = page.locator('.app[data-mobile-dock] .scroller')
    await scroller.evaluate(el => { el.scrollTop = 320 })
    await page.locator('.mhs-top-actions').getByRole('button', { name: 'یادداشت صوتی' }).click()
    const voiceWrap = page.getByTestId('home-voice-wrap')
    await expect(voiceWrap).toBeVisible()
    await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBeLessThan(10)
    const box = (await voiceWrap.boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(48)
    expect(box.y + box.height).toBeLessThanOrEqual(844)

    // Repeated tap does NOT mount a duplicate recorder
    await page.locator('.mhs-top-actions').getByRole('button', { name: 'یادداشت صوتی' }).click()
    await expect(page.getByTestId('home-voice-wrap')).toHaveCount(1)

    // Close recorder cleanly
    await voiceWrap.getByRole('button', { name: 'انصراف' }).click()
    await expect(voiceWrap).toHaveCount(0)

    // 2. Activate Voice Recorder from Pages tab -> navigates to Home, opens once, visible
    await page.getByTestId('nav-all').click()
    await expect(page.getByTestId('all-pages')).toBeVisible()
    await page.locator('.mhs-top-actions').getByRole('button', { name: 'یادداشت صوتی' }).click()
    await expect(page.getByTestId('mobile-home-study')).toBeVisible()
    await expect(page.getByTestId('home-voice-wrap')).toBeVisible()
    await page.getByTestId('home-voice-wrap').getByRole('button', { name: 'انصراف' }).click()
    await expect(page.getByTestId('home-voice-wrap')).toHaveCount(0)

    // 3. Navigating to Files and back to Home normally must NOT reopen VoiceRecorder
    await page.getByTestId('nav-files').click()
    await expect(page.getByTestId('files')).toBeVisible()
    await page.getByTestId('nav-home').click()
    await expect(page.getByTestId('mobile-home-study')).toBeVisible()
    await expect(page.getByTestId('home-voice-wrap')).toHaveCount(0)

    // 4. Activate Voice Recorder from Files tab -> navigates to Home and opens once
    await page.getByTestId('nav-files').click()
    await expect(page.getByTestId('files')).toBeVisible()
    await page.locator('.mhs-top-actions').getByRole('button', { name: 'یادداشت صوتی' }).click()
    await expect(page.getByTestId('mobile-home-study')).toBeVisible()
    await expect(page.getByTestId('home-voice-wrap')).toBeVisible()

    await ctx.close()
  })

  test('scoped selection prevention, folder tile long press & move cancellation, active tab reselect, and Files spacing/icons', async ({ browser }) => {
    const { ctx, page } = await openPwa(browser, { width: 390, height: 844 })
    await seedRichWorkspace(page)

    // 1. Scoped text selection: interactive chrome disables selection, editor preserves selection
    const homeSelect = await page.evaluate(() => {
      const pick = (sel: string) => {
        const el = document.querySelector(sel)
        if (!el) return null
        const cs = getComputedStyle(el)
        return cs.userSelect || (cs as unknown as { webkitUserSelect?: string }).webkitUserSelect || ''
      }
      return {
        html: pick('html'),
        body: pick('body'),
        card: pick('.mhs-card'),
        tile: pick('.mhs-tile'),
        dock: pick('.mhs-dock'),
      }
    })
    expect(homeSelect.html).not.toBe('none')
    expect(homeSelect.body).not.toBe('none')
    expect(homeSelect.card).toBe('none')
    expect(homeSelect.tile).toBe('none')
    expect(homeSelect.dock).toBe('none')

    // 2. Active tab reselection on Pages scrolls back to top while preserving search text
    await page.getByTestId('nav-all').click()
    await expect(page.getByTestId('all-pages')).toBeVisible()
    const searchInput = page.locator('.ios-pages-tab .ios-search-box input')
    await searchInput.fill('یادداشت')
    const scroller = page.locator('.app[data-mobile-dock] .scroller')
    await scroller.evaluate(el => { el.scrollTop = 260 })
    expect(await scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(150)
    await page.getByTestId('nav-all').click()
    await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBeLessThan(5)
    await expect(searchInput).toHaveValue('یادداشت')

    // 3. Files screen: legacy folder icon metadata still renders standard folder icon, three-dot spacing is inset, long-press works
    await page.getByTestId('nav-files').click()
    await expect(page.getByTestId('files')).toBeVisible()
    const folderTile = page.getByTestId('folder-tile').first()
    await expect(folderTile).toBeVisible()
    await expect(folderTile.locator('[data-folder-icon="standard"]')).toBeVisible()
    await expect(folderTile).not.toContainText('🚀')

    // Three-dot spacing geometry check (not flush against card edge, no collision with text)
    const filesGeom = await page.evaluate(() => {
      const card = document.querySelector('.ios-files-screen .ios-grouped-card')?.getBoundingClientRect()
      const rowMore = document.querySelector('.ios-file-row .ios-page-row-more')?.getBoundingClientRect()
      const tile = document.querySelector('.ios-folder-tile')?.getBoundingClientRect()
      const tileMore = document.querySelector('.ios-folder-tile-more')?.getBoundingClientRect()
      const rtl = document.documentElement.dir === 'rtl'
      return {
        rowEdgeGap: card && rowMore ? (rtl ? rowMore.left - card.left : card.right - rowMore.right) : -1,
        tileEdgeGap: tile && tileMore ? (rtl ? tileMore.left - tile.left : tile.right - tileMore.right) : -1,
      }
    })
    expect(filesGeom.rowEdgeGap).toBeGreaterThanOrEqual(6)
    expect(filesGeom.tileEdgeGap).toBeGreaterThanOrEqual(8)

    // Long-press on folder tile opens action sheet without navigating into folder; vertical move cancels long-press
    await folderTile.evaluate(el => {
      const mkTouch = (x: number, y: number) => ({ clientX: x, clientY: y, identifier: 1, target: el })
      const start = new Event('touchstart', { bubbles: true, cancelable: true })
      Object.defineProperty(start, 'touches', { value: [mkTouch(100, 300)] })
      el.dispatchEvent(start)
      const move = new Event('touchmove', { bubbles: true, cancelable: true })
      Object.defineProperty(move, 'touches', { value: [mkTouch(100, 330)] })
      el.dispatchEvent(move)
    })
    await page.waitForTimeout(480)
    await expect(page.locator('.ios-sheet')).toHaveCount(0)

    await folderTile.evaluate(el => {
      const mkTouch = (x: number, y: number) => ({ clientX: x, clientY: y, identifier: 1, target: el })
      const start = new Event('touchstart', { bubbles: true, cancelable: true })
      Object.defineProperty(start, 'touches', { value: [mkTouch(100, 300)] })
      el.dispatchEvent(start)
    })
    await page.waitForTimeout(460)
    await expect(page.locator('.ios-sheet')).toBeVisible()
    // Files screen chrome, row descendants, and portaled bottom sheet must all suppress text selection while inputs remain selectable
    const filesSelect = await page.evaluate(() => {
      const pick = (sel: string) => {
        const el = document.querySelector(sel)
        if (!el) return null
        const cs = getComputedStyle(el)
        return cs.userSelect || (cs as unknown as { webkitUserSelect?: string }).webkitUserSelect || ''
      }
      return {
        heading: pick('.ios-files-screen h1'),
        secHead: pick('.ios-files-sec-head'),
        rowTitle: pick('.ios-file-row .ios-page-row-title'),
        sheet: pick('.ios-sheet'),
        sheetTitle: pick('.ios-sheet-head h2'),
        searchInput: pick('.ios-files-screen .ios-search-box input'),
        activeSelection: window.getSelection()?.toString() ?? '',
      }
    })
    expect(filesSelect.heading).toBe('none')
    expect(filesSelect.secHead).toBe('none')
    expect(filesSelect.rowTitle).toBe('none')
    expect(filesSelect.sheet).toBe('none')
    expect(filesSelect.sheetTitle).toBe('none')
    expect(filesSelect.searchInput).not.toBe('none')
    expect(filesSelect.activeSelection).toBe('')
    await page.locator('.ios-sheet-backdrop').click({ position: { x: 10, y: 10 } })
    await expect(page.locator('.ios-sheet')).toHaveCount(0)

    await ctx.close()
  })

  test('Flashcards header geometry, iOS sort sheet, capsule tags, and Tasks populated header geometry', async ({ browser }) => {
    const { ctx, page } = await openPwa(browser, { width: 390, height: 844 })
    await seedRichWorkspace(page)

    // Create two tagged decks with toggle flashcards via editor API
    await page.locator('.mhs-card').click()
    await expect(page.getByTestId('title')).toBeVisible()
    await page.locator('.mobile-page-header .ios-edit-pill').click()
    await page.evaluate(() => {
      const ed = (window as unknown as { __editor?: { commands: { setContent: (doc: unknown) => void } } }).__editor
      ed?.commands.setContent({
        type: 'doc',
        content: [
          { type: 'toggle', attrs: { open: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'تفاوت Stream و Collection چیست؟' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'Stream تنبل است و داده ذخیره نمی‌کند.' }] }] },
        ],
      })
    })
    await page.waitForTimeout(500)
    await page.evaluate(async () => {
      const ws = (window as unknown as { __ws: any }).__ws
      const openId = location.hash.match(/#\/page\/([^/?]+)/)?.[1]
      if (openId) {
        await ws.tagPageByName(openId, 'جاوا', true)
        await ws.tagPageByName(openId, 'معماری-پیشرفته', true)
      }
      await ws.flushAll()
    })

    // 1. Flashcards: header never overlaps Back button, sort is iOS bottom sheet (NOT <select>), tags are capsules
    await page.goto('/#/cards')
    await expect(page.getByTestId('flashcards')).toBeVisible()
    await expect(page.getByTestId('fc-sort')).toBeVisible()
    const fcGeom = await page.evaluate(() => {
      const sub = document.querySelector('.ios-sub-header')?.getBoundingClientRect()
      const head = document.querySelector('.ios-fc-head')?.getBoundingClientRect()
      const sortEl = document.querySelector('[data-testid="fc-sort"]')
      const tagEl = document.querySelector('.ios-fc-tag-pill')
      return {
        subBottom: sub?.bottom ?? 0,
        headTop: head?.top ?? 0,
        sortTag: sortEl?.tagName ?? '',
        tagRadius: tagEl ? parseFloat(getComputedStyle(tagEl).borderRadius) : 0,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      }
    })
    expect(fcGeom.headTop).toBeGreaterThanOrEqual(fcGeom.subBottom - 1)
    expect(fcGeom.sortTag).toBe('BUTTON')
    expect(fcGeom.tagRadius).toBeGreaterThanOrEqual(100)
    expect(fcGeom.overflow).toBeLessThanOrEqual(1)

    // Open iOS sort bottom sheet and switch sort to "Most due first"
    await page.getByTestId('fc-sort').click()
    await expect(page.getByTestId('fc-sort-opt-due')).toBeVisible()
    await page.getByTestId('fc-sort-opt-due').click()
    await expect(page.getByTestId('fc-sort')).toHaveAttribute('data-sort-value', 'due')

    // 2. Tasks: populated screen has zero header overlap, zero overflow, and clean row spacing
    await page.goto('/#/tasks')
    await expect(page.getByTestId('tasks')).toBeVisible()
    await expect(page.getByTestId('task-row').first()).toBeVisible()
    const tkGeom = await page.evaluate(() => {
      const sub = document.querySelector('.ios-sub-header')?.getBoundingClientRect()
      const head = document.querySelector('.ios-tk-header')?.getBoundingClientRect()
      const row = document.querySelector('.ios-tk-row')
      const text = row?.querySelector('.ios-tk-text-btn')?.getBoundingClientRect()
      const more = row?.querySelector('.ios-page-row-more')?.getBoundingClientRect()
      const check = row?.querySelector('.ios-tk-check')?.getBoundingClientRect()
      const overlaps = (a?: DOMRect, b?: DOMRect) =>
        Boolean(a && b && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1)
      return {
        subBottom: sub?.bottom ?? 0,
        headTop: head?.top ?? 0,
        textHitsMore: overlaps(text, more),
        textHitsCheck: overlaps(text, check),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      }
    })
    expect(tkGeom.headTop).toBeGreaterThanOrEqual(tkGeom.subBottom - 1)
    expect(tkGeom.textHitsMore).toBe(false)
    expect(tkGeom.textHitsCheck).toBe(false)
    expect(tkGeom.overflow).toBeLessThanOrEqual(1)

    await ctx.close()
  })

  test('Editor sheet keyboard dismissal, edit-mode delayed scroll guard, Reader Mode, Tag navigation, Mod+, shortcut, and tablet widths', async ({ browser }) => {
    const { ctx, page } = await openPwa(browser, { width: 390, height: 844 })
    await seedRichWorkspace(page)

    // Open a tagged page
    await page.goto('/#/all')
    await page.getByTestId('all-pages-row').filter({ hasText: 'یادداشت شماره 4' }).locator('.ios-page-row-main').click()
    await expect(page.getByTestId('title')).toBeVisible()

    // Verify text selection IS preserved inside editor body
    const editorSelect = await page.locator('.ProseMirror').evaluate(el => getComputedStyle(el).userSelect)
    expect(editorSelect).not.toBe('none')

    // 1. Reader Mode: toggle via event, hides Edit button, Escape or Leave button exits cleanly
    await page.evaluate(() => window.dispatchEvent(new Event('toggle-reader')))
    await expect(page.getByTestId('leave-reader')).toBeVisible()
    await expect(page.locator('.mobile-page-header .ios-edit-pill')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('leave-reader')).toHaveCount(0)
    await expect(page.locator('.mobile-page-header .ios-edit-pill')).toBeVisible()

    // 1b. Todo checkboxes toggle cleanly in BOTH default reading view (!editing) and explicit Reader Mode
    await page.locator('.mobile-page-header .ios-edit-pill').click()
    await page.evaluate(() => {
      const ed = (window as unknown as { __editor?: { commands: { setContent: (html: string) => void } } }).__editor
      ed?.commands.setContent(
        '<ul data-type="taskList">' +
          '<li data-type="taskItem" data-checked="false"><p>کار اول</p></li>' +
          '<li data-type="taskItem" data-checked="true"><p>کار دوم</p></li>' +
        '</ul>',
      )
    })
    await page.locator('.mobile-page-header .ios-done-pill').click()
    const taskItems = page.locator('[data-testid="editor"] ul[data-type="taskList"] > li')
    await expect(taskItems).toHaveCount(2)
    await expect(taskItems.nth(0)).toHaveAttribute('data-checked', 'false')
    await expect(taskItems.nth(1)).toHaveAttribute('data-checked', 'true')

    // Click checkbox in default non-editing reading view -> toggles without entering edit mode
    await taskItems.nth(0).locator('input[type="checkbox"]').click()
    await expect(taskItems.nth(0)).toHaveAttribute('data-checked', 'true')
    await expect(taskItems.nth(0).locator('input[type="checkbox"]')).toBeChecked()
    await expect(page.locator('.mobile-page-header .ios-edit-pill')).toBeVisible()

    // Click label in explicit Reader Mode -> toggles second item to unchecked
    await page.evaluate(() => window.dispatchEvent(new Event('toggle-reader')))
    await expect(page.getByTestId('leave-reader')).toBeVisible()
    await taskItems.nth(1).locator(':scope > label').click()
    await expect(taskItems.nth(1)).toHaveAttribute('data-checked', 'false')
    await expect(taskItems.nth(1).locator('input[type="checkbox"]')).not.toBeChecked()

    // Reload and verify both read-only toggles persisted to storage
    await page.waitForTimeout(400)
    await page.reload()
    await expect(page.getByTestId('title')).toBeVisible()
    await expect(taskItems.nth(0)).toHaveAttribute('data-checked', 'true')
    await expect(taskItems.nth(1)).toHaveAttribute('data-checked', 'false')

    // 2. Edit-mode delayed scroll protection: enter Edit at scrollTop 0, simulate delayed browser jump to 370 -> restored to 0
    await page.locator('.mobile-page-header .ios-edit-pill').click()
    const body = page.getByTestId('editor').locator('.ProseMirror')
    await page.evaluate(() => {
      const ed = (window as unknown as { __editor?: { commands: { setContent: (html: string) => void } } }).__editor
      ed?.commands.setContent(Array.from({ length: 30 }, (_, i) => `<p>خط شماره ${i + 1}</p>`).join(''))
    })
    await page.locator('.mobile-page-header .ios-done-pill').click()
    const scroller = page.locator('.app[data-mobile-page] .scroller')
    await scroller.evaluate(el => { el.scrollTop = 0 })
    await page.locator('.mobile-page-header .ios-edit-pill').click()
    // Simulate delayed browser jump at 120ms while unfocused
    await page.waitForTimeout(120)
    await scroller.evaluate(el => { el.scrollTop = 370 })
    await page.waitForTimeout(300)
    expect(await scroller.evaluate(el => el.scrollTop)).toBeLessThan(20)

    // 3. Keyboard dismissal when opening editor sheets from body AND from title
    await body.click()
    await expect(body).toBeFocused()
    await page.getByRole('button', { name: 'درج بلوک' }).click()
    await expect(page.locator('.ios-picker[data-sheet="insert"]')).toBeVisible()
    await expect(body).not.toBeFocused()
    await page.locator('.ios-picker-close').click()
    await expect(page.locator('.ios-picker')).toHaveCount(0)

    await page.getByTestId('title').click()
    await expect(page.getByTestId('title')).toBeFocused()
    await page.getByRole('button', { name: 'ابزارهای بیشتر' }).click()
    await expect(page.locator('.ios-picker[data-sheet="more"]')).toBeVisible()
    await expect(page.getByTestId('title')).not.toBeFocused()
    await page.locator('.ios-picker-close').click()

    await page.locator('.mobile-page-header .ios-done-pill').click()

    // 4. Tag interaction (nevis:show-tag): tapping a tag opens Pages filtered by that tag (no desktop sidebar)
    await page.locator('.pg-props').getByRole('button', { name: /جاوا/ }).first().click()
    await expect(page.getByTestId('all-pages')).toBeVisible()
    await expect(page.getByTestId('pages-tag-filter')).toBeVisible()
    await expect(page.getByTestId('pages-tag-filter')).toContainText('#جاوا')
    await expect(page.locator('nav.side')).toHaveCount(0)
    await expect(page.getByTestId('all-pages-row')).toHaveCount(1)

    // 5. Hardware keyboard shortcut Mod+, opens Settings in PWA (respecting browser platform modifier)
    await pressMod(page, ',')
    await expect(page.getByTestId('settings')).toBeVisible({ timeout: 10_000 })

    // 6. Tablet screen widths (820x1180) preserve per-screen max-widths (Settings 680, Home 720, Files 780)
    await page.setViewportSize({ width: 820, height: 1180 })
    await page.waitForTimeout(100)
    const setMaxW = await page.locator('.ios-set-screen').evaluate(el => getComputedStyle(el).maxWidth)
    expect(setMaxW).toBe('680px')
    await page.goto('/#/home')
    await expect(page.getByTestId('mobile-home-study')).toBeVisible()
    const homeMaxW = await page.locator('.mobile-home-study').evaluate(el => getComputedStyle(el).maxWidth)
    expect(homeMaxW).toBe('720px')
    await page.goto('/#/files')
    await expect(page.getByTestId('files')).toBeVisible()
    const filesMaxW = await page.locator('.ios-files-screen').evaluate(el => getComputedStyle(el).maxWidth)
    expect(filesMaxW).toBe('780px')

    await ctx.close()
  })
})
