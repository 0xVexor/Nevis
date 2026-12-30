import { expect, test, type Browser, type Page } from '@playwright/test'
import { createNew } from './shell-helpers'

const PW = 'correct horse battery'

async function signUpAndOpen(page: Page, expectTestId: 'home' | 'mobile-home-study' = 'home', user?: string) {
  const username = user ?? `par${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  await page.goto('/')
  await page.getByRole('button', { name: 'حساب ندارم' }).click()
  await page.locator('input[name=username]').fill(username)
  await page.locator('input[name=password]').fill(PW)
  await page.getByTestId('auth-submit').click()
  await expect(page.getByTestId('recovery')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('ws-new').click()
  await expect(page.getByTestId(expectTestId)).toBeVisible({ timeout: 20_000 })
  return username
}

async function signInAndOpen(page: Page, username: string, expectTestId: 'home' | 'mobile-home-study') {
  await page.goto('/')
  await page.locator('input[name=username]').fill(username)
  await page.locator('input[name=password]').fill(PW)
  await page.getByTestId('auth-submit').click()
  await expect(page.getByTestId('ws-list')).toBeVisible({ timeout: 20_000 })
  await page.getByTestId('ws-list').locator('li').first().getByRole('button').last().click()
  await expect(page.getByTestId(expectTestId)).toBeVisible({ timeout: 20_000 })
}

async function openPwaContext(browser: Browser, viewport: { width: number; height: number }, touch = true) {
  const browserName = browser.browserType().name()
  const ctx = await browser.newContext({
    viewport,
    hasTouch: touch,
    isMobile: touch && browserName === 'chromium' ? true : undefined,
    storageState: {
      cookies: [],
      origins: [{ origin: 'http://localhost:5174', localStorage: [{ name: 'nevis.device', value: '{"lang":"fa"}' }] }],
    },
  })
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
  })
  return ctx
}

test.describe('Phase 2.5 — Web & PWA Feature Parity, Touch Interactions, Database Rows & Installation Edge Cases', () => {
  test('realistic touch drag, distant tap selection & typing, early scroll before 320ms, viewport bursts, and early close in PWA editor', async ({ browser, browserName }) => {
    const ctx = await openPwaContext(browser, { width: 390, height: 844 }, true)
    const page = await ctx.newPage()
    const errors: string[] = []
    page.on('pageerror', err => errors.push(String(err)))

    // Expose a mutable simulated visualViewport so we can fire genuine keyboard geometry drops deterministically
    await page.addInitScript(() => {
      const listeners = new Map<string, Set<EventListener>>()
      const fakeVv = {
        width: 390,
        height: 844,
        offsetTop: 0,
        offsetLeft: 0,
        pageTop: 0,
        pageLeft: 0,
        scale: 1,
        addEventListener(type: string, fn: EventListener) {
          if (!listeners.has(type)) listeners.set(type, new Set())
          listeners.get(type)!.add(fn)
        },
        removeEventListener(type: string, fn: EventListener) {
          listeners.get(type)?.delete(fn)
        },
        dispatch(type: string) {
          for (const fn of listeners.get(type) ?? []) fn(new Event(type))
        },
      }
      ;(window as unknown as { __fakeVv: typeof fakeVv }).__fakeVv = fakeVv
      Object.defineProperty(window, 'visualViewport', { get: () => fakeVv, configurable: true })
    })

    await signUpAndOpen(page, 'mobile-home-study')
    await page.getByRole('navigation', { name: 'ناوبری فضای کاری' }).getByRole('button', { name: /جدید/ }).click()
    await page.getByRole('menuitem', { name: /صفحه جدید/ }).click()
    await expect(page.getByTestId('title')).toBeVisible()

    // Enter edit mode and populate 36 paragraphs
    await page.locator('.mobile-page-header').getByRole('button').last().tap()
    const body = page.getByTestId('editor').locator('.ProseMirror')
    await body.tap()
    await page.evaluate(() => {
      const ed = (window as unknown as { __editor?: { commands: { setContent: (html: string) => void } } }).__editor
      const paras = Array.from({ length: 36 }, (_, i) => `<p>پاراگراف شماره ${i + 1} — Paragraph ${i + 1}</p>`).join('')
      ed?.commands.setContent(paras)
    })
    await expect(body).toContainText('پاراگراف شماره 36')

    // Tap bottom paragraph to place caret near bottom
    const bottomP = body.locator('p').nth(34)
    await bottomP.scrollIntoViewIfNeeded()
    await bottomP.tap()

    // Trigger simulated software keyboard viewport reduction (844 -> 460)
    await page.evaluate(() => {
      const vv = (window as unknown as { __fakeVv: { height: number; dispatch: (t: string) => void } }).__fakeVv
      vv.height = 460
      vv.dispatch('resize')
    })
    await expect(page.locator('.app[data-mobile-page]')).toHaveAttribute('data-keyboard', '')

    // Immediately (BEFORE the 320ms settle timer finishes!) drag content toward the top
    const scroller = page.locator('.app[data-mobile-page] .scroller')
    if (browserName === 'chromium') {
      const cdp = await ctx.newCDPSession(page)
      // Touch swipe down (pulls content toward top, decreasing scrollTop)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 120 }] })
      for (const y of [170, 230, 290, 350, 410]) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y }] })
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      // Also scroll cleanly to the top region and send a touch drag burst
      await scroller.evaluate(el => { el.scrollTop = 20 })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 150 }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y: 210 }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else {
      await scroller.evaluate(el => {
        el.scrollTop = 20
        el.dispatchEvent(new Event('scroll'))
      })
    }

    // Fire multiple viewport resize events DURING/AFTER manual scroll to prove zero snap-back
    await page.evaluate(() => {
      const vv = (window as unknown as { __fakeVv: { height: number; dispatch: (t: string) => void } }).__fakeVv
      vv.height = 456; vv.dispatch('resize')
      vv.height = 460; vv.dispatch('resize')
    })

    // Wait beyond all 320ms settle timers and confirm document stayed near top
    await page.waitForTimeout(450)
    const scrollAfterDrag = await scroller.evaluate(el => el.scrollTop)
    expect(scrollAfterDrag).toBeLessThan(120)

    // Tap a distant paragraph near the top (Paragraph 2)
    const distantP = body.locator('p').nth(1)
    await distantP.tap()
    await page.waitForTimeout(100)

    // Verify ACTUAL ProseMirror editor selection moved to Paragraph 2 (not stuck at Paragraph 35!)
    const selectedBlockText = await page.evaluate(() => {
      const ed = (window as unknown as { __editor?: { state: { selection: { $from: { parent: { textContent: string } } } } } }).__editor
      return ed?.state.selection.$from.parent.textContent ?? ''
    })
    expect(selectedBlockText).toContain('پاراگراف شماره 2')

    // Type new text and verify it lands ONLY in Paragraph 2 while Paragraph 35 stays untouched
    await page.keyboard.insertText(' [TOUCH_INSERT]')
    await expect(body.locator('p').nth(1)).toContainText('[TOUCH_INSERT]')
    await expect(body.locator('p').nth(34)).not.toContainText('[TOUCH_INSERT]')

    // Verify block-type conversion via MobileEditorDock + MobilePickerSheet works across Text -> H1 -> Bulleted list -> Quote -> Code -> Text
    const kindBtn = page.locator('.mobile-tool-kind')
    await expect(kindBtn).toBeVisible()
    await kindBtn.click()
    await expect(page.locator('.mobile-block-menu.ios-picker')).toBeVisible()
    await page.locator('.ios-picker .ios-command-row').nth(1).click() // Heading 1
    await expect(body.locator('h1').filter({ hasText: 'پاراگراف شماره 2' })).toBeVisible()

    await kindBtn.click()
    await page.locator('.ios-picker-tabs [role="tab"]').nth(1).click() // Lists tab
    await page.locator('.ios-picker .ios-command-row').first().click() // Bulleted list
    await expect(body.locator('ul li').filter({ hasText: 'پاراگراف شماره 2' })).toBeVisible()

    await kindBtn.click()
    await page.locator('.ios-picker-tabs [role="tab"]').first().click() // Text tab
    await page.locator('.ios-picker .ios-command-row').first().click() // Back to plain Text
    await expect(body.locator('p').filter({ hasText: '[TOUCH_INSERT]' })).toBeVisible()
    await expect(body.locator('ul li').filter({ hasText: '[TOUCH_INSERT]' })).toHaveCount(0)

    // Verify literal closed [[...]] text does NOT pop up a floating Pages / No items found sheet
    await page.evaluate(() => {
      const ed = (window as unknown as { __editor?: { commands: { insertContent: (t: string) => void } } }).__editor
      ed?.commands.insertContent(' [[لینک بسته]]')
    })
    await page.waitForTimeout(150)
    await expect(page.locator('.slash-menu--sheet')).toHaveCount(0)

    // Trigger focus/viewport and IMMEDIATELY close editor before 320ms timer completes -> zero errors & clean state
    await page.evaluate(() => {
      const vv = (window as unknown as { __fakeVv: { height: number; dispatch: (t: string) => void } }).__fakeVv
      vv.height = 440; vv.dispatch('resize')
    })
    await page.locator('.mobile-page-header').getByRole('button').last().tap() // Done
    await page.locator('.mobile-page-header').getByRole('button').first().tap() // Back
    await page.waitForTimeout(420)
    expect(errors).toEqual([])
    await ctx.close()
  })

  test('desktop expanded PWA height-only window resize never triggers false keyboard state', async ({ browser }) => {
    const ctx = await openPwaContext(browser, { width: 1280, height: 800 }, false)
    const page = await ctx.newPage()
    await signUpAndOpen(page, 'mobile-home-study')
    await page.getByRole('navigation', { name: 'ناوبری فضای کاری' }).getByRole('button', { name: /جدید/ }).click()
    await page.getByRole('menuitem', { name: /صفحه جدید/ }).click()
    await expect(page.getByTestId('title')).toBeVisible()

    // Shrink height vertically by 260px (desktop window resize, non-touch, no visualViewport drop)
    await page.setViewportSize({ width: 1280, height: 540 })
    await page.waitForTimeout(400)
    await expect(page.locator('.app[data-mobile-page]')).not.toHaveAttribute('data-keyboard', '')
    await expect(page.locator('html')).toHaveAttribute('data-app', 'pwa')
    await ctx.close()
  })

  test('Tasks, Flashcards, Pages, Templates, and Graph maintain parity & independent presentation across Web and PWA', async ({ browser }) => {
    // 1. Web context: create pages, link them for Graph, add a toggle for Flashcards, add a Task, use a Template
    const webCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      storageState: {
        cookies: [],
        origins: [{ origin: 'http://localhost:5174', localStorage: [{ name: 'nevis.device', value: '{"lang":"fa"}' }] }],
      },
    })
    const web = await webCtx.newPage()
    const username = await signUpAndOpen(web, 'home')

    // Templates in Web -> creates meeting note
    await web.goto('/#/templates')
    await expect(web.locator('.tpl-preview')).toBeVisible()
    await web.getByTestId('template-meeting').click()
    await web.getByTestId('tpl-use').click()
    await expect(web.getByTestId('editor').locator('.ProseMirror')).toContainText('دستور جلسه', { timeout: 15_000 })

    // Create a page with a toggle flashcard + page link for Graph
    await createNew(web, 'new-page')
    await web.getByTestId('title').fill('صفحه هدف گراف')
    await web.waitForTimeout(500)
    const targetId = await web.evaluate(() => (window as unknown as { __ws: { data: { pages: { id: string; title: string }[] } } }).__ws.data.pages.find(p => p.title === 'صفحه هدف گراف')!.id)

    await createNew(web, 'new-page')
    await web.getByTestId('title').fill('صفحه مبدا و کارت')
    await web.waitForTimeout(500)
    await web.evaluate(dstId => {
      const ed = (window as unknown as { __editor: { commands: { setContent: (doc: unknown) => void } } }).__editor
      ed.commands.setContent({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'pageLink', attrs: { dstId, label: 'صفحه هدف گراف' } }] },
          { type: 'toggle', attrs: { open: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'پایتخت ایران؟' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'تهران' }] }] },
        ],
      })
    }, targetId)

    // Tasks in Web
    await web.goto('/#/tasks')
    await expect(web.getByTestId('tasks')).toBeVisible()
    await web.getByTestId('task-add').fill('کار مشترک وب')
    await web.getByTestId('task-add').press('Enter')
    await expect(web.getByTestId('task-row').filter({ hasText: 'کار مشترک وب' })).toBeVisible({ timeout: 10_000 })

    // Pages in Web renders desktop <table>
    await web.goto('/#/all')
    await expect(web.locator('table.ds-table.pt')).toBeVisible()
    await expect(web.locator('.ios-pages-tab')).toHaveCount(0)

    // Graph in Web renders desktop .gr-find & .gr-zoom
    await web.goto('/#/graph')
    await expect(web.locator('.gr-find')).toBeVisible({ timeout: 15_000 })
    await expect(web.locator('.gr-zoom')).toBeVisible()
    await expect(web.locator('.ios-gr-controls')).toHaveCount(0)

    // Wait for Web sync outbox to drain before opening independent PWA context
    await web.evaluate(() => (window as unknown as { __ws: { flushAll: () => Promise<void> } }).__ws.flushAll())
    await web.waitForFunction(async () => {
      const st = await (window as unknown as { __ws: { status: () => Promise<{ outbox: number; unsaved: number }> } }).__ws.status()
      return st.outbox === 0 && st.unsaved === 0
    }, null, { timeout: 20_000 })

    // 2. Independent Installed PWA context signing into the SAME user (verifies cross-runtime compatibility!)
    const pwaCtx = await openPwaContext(browser, { width: 390, height: 844 }, true)
    const pwa = await pwaCtx.newPage()
    await signInAndOpen(pwa, username, 'mobile-home-study')

    // Pages in PWA renders native touch list (.ios-pages-tab) and NEVER a Web <table>
    await pwa.goto('/#/all')
    await expect(pwa.locator('.ios-pages-tab')).toBeVisible()
    await expect(pwa.locator('table.ds-table.pt')).toHaveCount(0)
    await expect(pwa.getByTestId('all-pages-row').filter({ hasText: 'صفحه هدف گراف' })).toBeVisible({ timeout: 15_000 })

    // Tasks in PWA sees the Web-created task, completes it, and adds a new PWA task
    await pwa.goto('/#/tasks')
    await expect(pwa.locator('.ios-tasks-screen')).toBeVisible()
    const webTaskRow = pwa.getByTestId('task-row').filter({ hasText: 'کار مشترک وب' })
    await expect(webTaskRow).toBeVisible({ timeout: 15_000 })
    await webTaskRow.locator('.ios-tk-check').click()
    await pwa.getByTestId('task-add').fill('کار اضافه شده در PWA')
    await pwa.getByTestId('task-add').press('Enter')
    await expect(pwa.getByTestId('task-row').filter({ hasText: 'کار اضافه شده در PWA' })).toBeVisible({ timeout: 10_000 })

    // Flashcards in PWA sees the toggle card, starts review, reveals answer, and grades it
    await pwa.goto('/#/cards')
    await expect(pwa.locator('.ios-fc-screen')).toBeVisible()
    await expect(pwa.getByTestId('fc-start')).toBeVisible({ timeout: 15_000 })
    await pwa.getByTestId('fc-start').click()
    await expect(pwa.getByTestId('fc-question')).toContainText('پایتخت ایران؟')
    await pwa.getByTestId('fc-show').click()
    await expect(pwa.getByTestId('fc-answer')).toContainText('تهران')
    await pwa.getByTestId('fc-grade-2').click()
    await expect(pwa.getByTestId('fc-done')).toBeVisible({ timeout: 10_000 })

    // Templates in PWA uses bottom sheet presentation, hides Database & Board at all widths
    await pwa.goto('/#/templates')
    await expect(pwa.locator('.ios-tpl-screen')).toBeVisible()
    await expect(pwa.getByTestId('template-database')).toHaveCount(0)
    await expect(pwa.getByTestId('template-drawing')).toHaveCount(0)
    await pwa.getByTestId('template-meeting').click()
    await expect(pwa.getByTestId('tpl-use')).toBeVisible()

    // Graph in PWA renders .ios-gr-controls & .ios-gr-stats with ZERO desktop .gr-find/.gr-zoom
    await pwa.goto('/#/graph')
    await expect(pwa.locator('.ios-gr-controls')).toBeVisible({ timeout: 15_000 })
    await expect(pwa.locator('.gr-find')).toHaveCount(0)
    await expect(pwa.locator('.gr-zoom')).toHaveCount(0)

    // Wait for PWA sync outbox to drain, then verify Web sees PWA's changes with 0 duplicate workspaces
    await pwa.evaluate(() => (window as unknown as { __ws: { flushAll: () => Promise<void> } }).__ws.flushAll())
    await pwa.waitForFunction(async () => {
      const st = await (window as unknown as { __ws: { status: () => Promise<{ outbox: number; unsaved: number }> } }).__ws.status()
      return st.outbox === 0 && st.unsaved === 0
    }, null, { timeout: 20_000 })

    await web.goto('/#/tasks')
    await expect(web.getByTestId('task-row').filter({ hasText: 'کار اضافه شده در PWA' })).toBeVisible({ timeout: 20_000 })

    await pwaCtx.close()
    await webCtx.close()
  })

  test('Board and Database are unavailable across all PWA viewports while preserved intact in Web, and embedded drawing blocks work in PWA', async ({ browser }) => {
    // 1. Create a Database + row, a Board, and a regular Note with an embedded drawing block in Browser Web
    const webCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      storageState: {
        cookies: [],
        origins: [{ origin: 'http://localhost:5174', localStorage: [{ name: 'nevis.device', value: '{"lang":"fa"}' }] }],
      },
    })
    const web = await webCtx.newPage()
    const username = await signUpAndOpen(web, 'home')

    // Database + row in Web
    await createNew(web, 'new-database')
    await expect(web.getByTestId('db-view')).toBeVisible()
    const dbHash = await web.evaluate(() => location.hash)
    await web.getByTestId('db-add-row').click()
    await web.getByTestId('db-row').first().click()
    await expect(web.getByTestId('row-peek')).toBeVisible()
    await web.getByTestId('row-peek-full').click()
    await expect(web.getByTestId('row-page')).toBeVisible()
    await expect(web.locator('.toolbar')).toBeVisible()
    await web.getByTestId('row-title').fill('ردیف دیتابیس آزمایشی')
    const webBody = web.getByTestId('row-editor').locator('.ProseMirror')
    await webBody.click()
    await web.keyboard.insertText('متن ردیف از وب')
    const rowHash = await web.evaluate(() => location.hash)
    expect(rowHash).toMatch(/^#\/row\//)

    // Board in Web
    const boardId = await web.evaluate(async () => {
      const ws = (window as unknown as { __ws: { newBoard: () => Promise<string>; setTitle: (id: string, title: string) => void } }).__ws
      const id = await ws.newBoard()
      ws.setTitle(id, 'بوم آزمایشی وب')
      return id
    })
    await web.goto(`/#/page/${boardId}`)
    await expect(web.getByTestId('board')).toBeVisible({ timeout: 15_000 })

    // Ordinary Note containing an embedded Excalidraw drawing block
    await createNew(web, 'new-page')
    await expect(web.getByTestId('title')).toBeVisible()
    await web.getByTestId('title').fill('یادداشت با نقاشی توکار')
    await expect(web.getByTestId('editor').locator('.ProseMirror')).toBeVisible({ timeout: 15_000 })
    await web.waitForFunction(() => Boolean((window as unknown as { __editor?: { commands?: unknown } }).__editor?.commands))
    await web.evaluate(() => {
      const ed = (window as unknown as { __editor: { commands: { setContent: (doc: unknown) => void } } }).__editor
      ed.commands.setContent({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'متن عادی کنار نقاشی توکار' }] },
          { type: 'drawing', attrs: { scene: '', sceneBlob: '' } },
        ],
      })
    })
    const noteHash = await web.evaluate(() => location.hash)

    await web.evaluate(() => (window as unknown as { __ws: { flushAll: () => Promise<void> } }).__ws.flushAll())
    await web.waitForFunction(async () => {
      const st = await (window as unknown as { __ws: { status: () => Promise<{ outbox: number; unsaved: number }> } }).__ws.status()
      return st.outbox === 0 && st.unsaved === 0
    }, null, { timeout: 20_000 })

    // 2. Installed PWA (compact 390x844 AND expanded 1280x800): Boards & Databases completely unavailable
    const pwaCtx = await openPwaContext(browser, { width: 390, height: 844 }, true)
    const pwa = await pwaCtx.newPage()
    const pwaErrors: string[] = []
    pwa.on('pageerror', e => pwaErrors.push(String(e)))
    await signInAndOpen(pwa, username, 'mobile-home-study')

    // Ordinary note appears in Pages & Files; Board and Database do NOT
    await pwa.goto('/#/all')
    await expect(pwa.getByTestId('all-pages-row').filter({ hasText: 'یادداشت با نقاشی توکار' })).toBeVisible({ timeout: 15_000 })
    await expect(pwa.getByTestId('all-pages-row').filter({ hasText: 'بوم آزمایشی وب' })).toHaveCount(0)

    await pwa.goto('/#/files')
    await expect(pwa.locator('.ios-files-screen')).toBeVisible()
    await expect(pwa.locator('.ios-file-row').filter({ hasText: 'یادداشت با نقاشی توکار' })).toBeVisible({ timeout: 10_000 })
    await expect(pwa.locator('.ios-file-row').filter({ hasText: 'بوم آزمایشی وب' })).toHaveCount(0)

    // Verify both compact (390x844) and expanded (1280x800) enforce the policy uniformly
    for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      await pwa.setViewportSize(vp)

      // Templates never offer Database or Board starter
      await pwa.goto('/#/templates')
      await expect(pwa.locator('.ios-tpl-screen')).toBeVisible()
      await expect(pwa.getByTestId('template-database')).toHaveCount(0)
      await expect(pwa.getByTestId('template-drawing')).toHaveCount(0)

      // Direct routes to Databases, Rows, Drawings/Boards show graceful fallback without loading unsupported editors
      await pwa.goto('/#/databases')
      await expect(pwa.getByTestId('pwa-unsupported')).toHaveAttribute('data-unsupported-kind', 'databases-index')
      await expect(pwa.getByTestId('databases')).toHaveCount(0)

      await pwa.goto('/#/drawings')
      await expect(pwa.getByTestId('pwa-unsupported')).toHaveAttribute('data-unsupported-kind', 'boards-index')
      await expect(pwa.getByTestId('drawings')).toHaveCount(0)

      await pwa.goto(`/${dbHash}`)
      await expect(pwa.getByTestId('pwa-unsupported')).toHaveAttribute('data-unsupported-kind', 'database')
      await expect(pwa.getByTestId('db-view')).toHaveCount(0)

      await pwa.goto(`/${rowHash}`)
      await expect(pwa.getByTestId('pwa-unsupported')).toHaveAttribute('data-unsupported-kind', 'database-row')
      await expect(pwa.getByTestId('row-page')).toHaveCount(0)

      await pwa.goto(`/#/page/${boardId}`)
      await expect(pwa.getByTestId('pwa-unsupported')).toHaveAttribute('data-unsupported-kind', 'board')
      await expect(pwa.getByTestId('board')).toHaveCount(0)

      // Safe navigation back to Home works without redirect loops
      await pwa.getByTestId('pwa-unsupported-home').click()
      await expect(pwa.getByTestId('mobile-home-study')).toBeVisible({ timeout: 10_000 })
    }

    // Supported ordinary note with embedded Excalidraw drawing block remains fully accessible in PWA
    await pwa.setViewportSize({ width: 390, height: 844 })
    await pwa.goto(`/${noteHash}`)
    await expect(pwa.getByTestId('editor').locator('.ProseMirror')).toContainText('متن عادی کنار نقاشی توکار', { timeout: 15_000 })
    await expect(pwa.getByTestId('editor').locator('.drawing-block')).toBeVisible()
    expect(pwaErrors).toEqual([])
    await pwaCtx.close()

    // 3. Re-verify in Browser Web that Database, Row, and Board data remain 100% intact
    await web.goto(`/${rowHash}`)
    await expect(web.getByTestId('row-title')).toHaveValue('ردیف دیتابیس آزمایشی', { timeout: 15_000 })
    await expect(web.getByTestId('row-editor').locator('.ProseMirror')).toContainText('متن ردیف از وب')
    await web.goto(`/#/page/${boardId}`)
    await expect(web.getByTestId('board')).toBeVisible({ timeout: 15_000 })
    await webCtx.close()
  })

  test('Databases and Boards stay hidden across PWA Pages, Files, Home, and Trash, and PWA trash never purges hidden items or protected descendants', async ({ browser }) => {
    const webCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      storageState: {
        cookies: [],
        origins: [{ origin: 'http://localhost:5174', localStorage: [{ name: 'nevis.device', value: '{"lang":"fa"}' }] }],
      },
    })
    const web = await webCtx.newPage()
    const username = await signUpAndOpen(web, 'home')

    // Create real workspace data: regular notes, a named Database, a named Board,
    // a visible folder with a nested Board descendant, and a safe folder with only notes.
    const ids = await web.evaluate(async () => {
      const ws = (window as unknown as {
        __ws: {
          newPage: (parent?: string, title?: string) => Promise<string>
          newFolder: (parent?: string, title?: string) => Promise<string>
          newDatabase: (parent?: string) => Promise<string>
          newBoard: (parent?: string) => Promise<string>
          setTitle: (id: string, title: string) => void
          flushAll: () => Promise<void>
        }
      }).__ws
      const noteId = await ws.newPage('', 'QA-Note-123')
      const dbId = await ws.newDatabase('')
      ws.setTitle(dbId, 'QA-Database-123')
      const boardId = await ws.newBoard('')
      ws.setTitle(boardId, 'QA-Board-123')

      const protectedFolderId = await ws.newFolder('', 'QA-Folder-With-Board')
      const protectedChildNoteId = await ws.newPage(protectedFolderId, 'QA-Child-Note')
      const nestedBoardId = await ws.newBoard(protectedFolderId)
      ws.setTitle(nestedBoardId, 'QA-Nested-Board')

      const safeFolderId = await ws.newFolder('', 'QA-Safe-Folder')
      const safeChildNoteId = await ws.newPage(safeFolderId, 'QA-Safe-Child')

      const trashNoteAId = await ws.newPage('', 'QA-Trash-Note-A')
      const trashNoteBId = await ws.newPage('', 'QA-Trash-Note-B')
      await ws.flushAll()
      return {
        noteId,
        dbId,
        boardId,
        protectedFolderId,
        protectedChildNoteId,
        nestedBoardId,
        safeFolderId,
        safeChildNoteId,
        trashNoteAId,
        trashNoteBId,
      }
    })

    // Confirm Web retains normal Board and Database functionality
    await web.goto(`/#/page/${ids.dbId}`)
    await expect(web.getByTestId('db-view')).toBeVisible({ timeout: 15_000 })
    await web.getByTestId('db-add-row').click()
    await expect(web.getByTestId('db-row').first()).toBeVisible({ timeout: 10_000 })
    await web.goto(`/#/page/${ids.boardId}`)
    await expect(web.getByTestId('board')).toBeVisible({ timeout: 15_000 })

    await web.evaluate(() => (window as unknown as { __ws: { flushAll: () => Promise<void> } }).__ws.flushAll())
    await web.waitForFunction(async () => {
      const st = await (window as unknown as { __ws: { status: () => Promise<{ outbox: number; unsaved: number }> } }).__ws.status()
      return st.outbox === 0 && st.unsaved === 0
    }, null, { timeout: 20_000 })

    // Open an independent Installed PWA session for the same user
    const pwaCtx = await openPwaContext(browser, { width: 390, height: 844 }, true)
    const pwa = await pwaCtx.newPage()
    const pwaErrors: string[] = []
    pwa.on('pageerror', e => pwaErrors.push(String(e)))
    await signInAndOpen(pwa, username, 'mobile-home-study')

    // 1. Database and Board are hidden in PWA Home, Pages, and Files (at compact AND expanded viewports)
    for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      await pwa.setViewportSize(vp)

      await pwa.goto('/#/home')
      await expect(pwa.getByTestId('mobile-home-study')).toBeVisible({ timeout: 15_000 })
      await expect(pwa.getByTestId('mobile-home-study')).toContainText('QA-Note-123')
      await expect(pwa.getByTestId('mobile-home-study')).not.toContainText('QA-Database-123')
      await expect(pwa.getByTestId('mobile-home-study')).not.toContainText('QA-Board-123')

      await pwa.goto('/#/all')
      await expect(pwa.getByTestId('all-pages-row').filter({ hasText: 'QA-Note-123' })).toBeVisible({ timeout: 15_000 })
      await expect(pwa.getByTestId('all-pages-row').filter({ hasText: 'QA-Database-123' })).toHaveCount(0)
      await expect(pwa.getByTestId('all-pages-row').filter({ hasText: 'QA-Board-123' })).toHaveCount(0)
      await expect(pwa.getByTestId('all-pages-row').filter({ hasText: 'QA-Nested-Board' })).toHaveCount(0)

      await pwa.goto('/#/files')
      await expect(pwa.locator('.ios-files-screen')).toBeVisible({ timeout: 15_000 })
      await expect(pwa.locator('.ios-file-row').filter({ hasText: 'QA-Note-123' })).toBeVisible({ timeout: 10_000 })
      await expect(pwa.locator('.ios-file-row').filter({ hasText: 'QA-Database-123' })).toHaveCount(0)
      await expect(pwa.locator('.ios-file-row').filter({ hasText: 'QA-Board-123' })).toHaveCount(0)
    }

    await pwa.setViewportSize({ width: 390, height: 844 })

    // 2. Move mixed items to trash: safe notes, safe folder, folder-with-hidden-board, Board, and Database
    await pwa.evaluate(async targetIds => {
      const ws = (window as unknown as {
        __ws: {
          trash: (id: string) => Promise<void>
          purge: (id: string) => Promise<void>
          emptyTrash: () => Promise<void>
        }
      }).__ws
      await ws.trash(targetIds.trashNoteAId)
      await ws.trash(targetIds.trashNoteBId)
      await ws.trash(targetIds.safeFolderId)
      await ws.trash(targetIds.protectedFolderId)
      await ws.trash(targetIds.boardId)
      await ws.trash(targetIds.dbId)

      // Instrument ws.purge and ws.emptyTrash to assert exact purge targets in real execution
      const purged: string[] = []
      let emptyTrashCalled = 0
      const origPurge = ws.purge.bind(ws)
      const origEmptyTrash = ws.emptyTrash.bind(ws)
      ws.purge = async (id: string) => {
        purged.push(id)
        return origPurge(id)
      }
      ws.emptyTrash = async () => {
        emptyTrashCalled++
        return origEmptyTrash()
      }
      ;(window as unknown as { __qaPurged: string[]; __qaEmptyTrashCalls: () => number }).__qaPurged = purged
      ;(window as unknown as { __qaPurged: string[]; __qaEmptyTrashCalls: () => number }).__qaEmptyTrashCalls = () => emptyTrashCalled
    }, ids)

    await pwa.goto('/#/trash')
    const trash = pwa.getByTestId('trash')
    await expect(trash).toBeVisible({ timeout: 15_000 })

    // Board and Database are hidden in PWA Trash while supported items & visible parent folder are shown
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Board-123' })).toHaveCount(0)
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Database-123' })).toHaveCount(0)
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Nested-Board' })).toHaveCount(0)
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Trash-Note-A' })).toBeVisible()
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Trash-Note-B' })).toBeVisible()
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Safe-Folder' })).toBeVisible()
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Folder-With-Board' })).toBeVisible()

    // 3. Normal supported restore works
    await trash.locator('.ios-trash-row').filter({ hasText: 'QA-Trash-Note-B' }).locator('.is-restore').click()
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Trash-Note-B' })).toHaveCount(0, { timeout: 10_000 })
    const noteBLive = await pwa.evaluate(id => (window as unknown as { __ws: { isLive: (x: string) => boolean } }).__ws.isLive(id), ids.trashNoteBId)
    expect(noteBLive).toBe(true)

    // 4. Normal supported single-item permanent delete works on a safe folder without unsupported descendants
    await trash.locator('.ios-trash-row').filter({ hasText: 'QA-Safe-Folder' }).locator('.is-purge').click()
    await expect(pwa.locator('.ios-confirm-card')).toBeVisible({ timeout: 5_000 })
    await pwa.locator('.ios-confirm-actions .ios-btn-primary').click()
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Safe-Folder' })).toHaveCount(0, { timeout: 10_000 })

    // 5. Permanent delete of visible parent containing a hidden Board descendant is BLOCKED with localized explanation
    await trash.locator('.ios-trash-row').filter({ hasText: 'QA-Folder-With-Board' }).locator('.is-purge').click()
    await expect(pwa.locator('.ios-confirm-card')).toHaveCount(0)
    await expect(pwa.locator('.ds-toast[role="status"]')).toContainText('نسخهٔ وب یا دسکتاپ', { timeout: 5_000 })
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Folder-With-Board' })).toBeVisible()

    // 6. Empty Trash on mixed trash purges ONLY the safe note (QA-Trash-Note-A), NEVER hidden Board, Database, or protected folder
    await trash.locator('.ios-trash-empty-btn').click()
    await expect(pwa.locator('.ios-confirm-card')).toBeVisible({ timeout: 5_000 })
    await expect(pwa.locator('.ios-confirm-card')).toContainText('نسخهٔ وب یا دسکتاپ')
    await pwa.locator('.ios-confirm-actions .ios-btn-primary').click()
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Trash-Note-A' })).toHaveCount(0, { timeout: 10_000 })
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Folder-With-Board' })).toBeVisible()

    // 7. Empty Trash when only protected items remain is blocked with localized explanation and triggers zero purges
    await trash.locator('.ios-trash-empty-btn').click()
    await expect(pwa.locator('.ios-confirm-card')).toHaveCount(0)
    await expect(pwa.locator('.ds-toast[role="status"]')).toContainText('نسخهٔ وب یا دسکتاپ', { timeout: 5_000 })

    // Verify exact purge targets & zero ws.emptyTrash() invocations
    const audit = await pwa.evaluate(targetIds => {
      const w = window as unknown as {
        __qaPurged: string[]
        __qaEmptyTrashCalls: () => number
        __ws: { data: { pages: { id: string }[] } }
      }
      const existing = new Set(w.__ws.data.pages.map(p => p.id))
      return {
        purged: w.__qaPurged,
        emptyTrashCalls: w.__qaEmptyTrashCalls(),
        hasBoard: existing.has(targetIds.boardId),
        hasDb: existing.has(targetIds.dbId),
        hasProtectedFolder: existing.has(targetIds.protectedFolderId),
        hasNestedBoard: existing.has(targetIds.nestedBoardId),
        hasTrashNoteA: existing.has(targetIds.trashNoteAId),
        hasSafeFolder: existing.has(targetIds.safeFolderId),
      }
    }, ids)

    expect(audit.emptyTrashCalls).toBe(0)
    expect(audit.purged).toEqual([ids.safeFolderId, ids.trashNoteAId])
    expect(audit.hasBoard).toBe(true)
    expect(audit.hasDb).toBe(true)
    expect(audit.hasProtectedFolder).toBe(true)
    expect(audit.hasNestedBoard).toBe(true)
    expect(audit.hasTrashNoteA).toBe(false)
    expect(audit.hasSafeFolder).toBe(false)

    // Flush PWA sync outbox so Browser Web receives the exact post-trash state
    await pwa.evaluate(() => (window as unknown as { __ws: { flushAll: () => Promise<void> } }).__ws.flushAll())
    await pwa.waitForFunction(async () => {
      const st = await (window as unknown as { __ws: { status: () => Promise<{ outbox: number; unsaved: number }> } }).__ws.status()
      return st.outbox === 0 && st.unsaved === 0
    }, null, { timeout: 20_000 })
    expect(pwaErrors).toEqual([])
    await pwaCtx.close()

    // 8. Re-verify in Browser Web that hidden Board, Database, and protected folder + nested Board remain 100% intact & restorable
    await web.reload()
    await expect(web.getByTestId('board')).toBeVisible({ timeout: 20_000 }).catch(() => undefined)
    await web.goto('/#/trash')
    await expect(web.getByTestId('trash')).toBeVisible({ timeout: 15_000 })
    await expect(web.getByTestId('trash')).toContainText('QA-Board-123', { timeout: 15_000 })
    await expect(web.getByTestId('trash')).toContainText('QA-Database-123')
    await expect(web.getByTestId('trash')).toContainText('QA-Folder-With-Board')
    await expect(web.getByTestId('trash')).not.toContainText('QA-Trash-Note-A')

    await web.evaluate(async targetIds => {
      const ws = (window as unknown as { __ws: { restore: (id: string) => Promise<void> } }).__ws
      await ws.restore(targetIds.dbId)
      await ws.restore(targetIds.boardId)
      await ws.restore(targetIds.protectedFolderId)
    }, ids)

    await web.goto(`/#/page/${ids.dbId}`)
    await expect(web.getByTestId('db-view')).toBeVisible({ timeout: 15_000 })
    await expect(web.getByTestId('db-row').first()).toBeVisible({ timeout: 10_000 })

    await web.goto(`/#/page/${ids.boardId}`)
    await expect(web.getByTestId('board')).toBeVisible({ timeout: 15_000 })

    await web.goto(`/#/page/${ids.nestedBoardId}`)
    await expect(web.getByTestId('board')).toBeVisible({ timeout: 15_000 })

    await webCtx.close()
  })

  test('PWA trash confirmations reject stale restores, newly trashed items, subtree changes, and rapid duplicate clicks across real sync', async ({ browser }) => {
    const webCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      storageState: {
        cookies: [],
        origins: [{ origin: 'http://localhost:5174', localStorage: [{ name: 'nevis.device', value: '{"lang":"fa"}' }] }],
      },
    })
    const web = await webCtx.newPage()
    const username = await signUpAndOpen(web, 'home')

    const ids = await web.evaluate(async () => {
      const ws = (window as unknown as {
        __ws: {
          newPage: (parent?: string, title?: string) => Promise<string>
          newFolder: (parent?: string, title?: string) => Promise<string>
          newDatabase: (parent?: string) => Promise<string>
          newBoard: (parent?: string) => Promise<string>
          setTitle: (id: string, title: string) => void
          trash: (id: string) => Promise<void>
          flushAll: () => Promise<void>
        }
      }).__ws
      const restoreRaceId = await ws.newPage('', 'QA-Restore-Race')
      const emptyOldId = await ws.newPage('', 'QA-Empty-Old')
      const emptyNewId = await ws.newPage('', 'QA-Empty-New')
      const subtreeFolderId = await ws.newFolder('', 'QA-Subtree-Folder')
      const subtreeChildId = await ws.newPage(subtreeFolderId, 'QA-Subtree-Child')
      const movingNoteId = await ws.newPage('', 'QA-Moving-Note')
      const rapidNoteId = await ws.newPage('', 'QA-Rapid-Delete')
      const unaffectedId = await ws.newPage('', 'QA-Unaffected-Note')
      const hiddenBoardId = await ws.newBoard('')
      ws.setTitle(hiddenBoardId, 'QA-Race-Board')
      const hiddenDbId = await ws.newDatabase('')
      ws.setTitle(hiddenDbId, 'QA-Race-Database')

      await ws.trash(restoreRaceId)
      await ws.trash(emptyOldId)
      await ws.trash(subtreeFolderId)
      await ws.trash(rapidNoteId)
      await ws.trash(hiddenBoardId)
      await ws.trash(hiddenDbId)
      await ws.flushAll()
      return {
        restoreRaceId,
        emptyOldId,
        emptyNewId,
        subtreeFolderId,
        subtreeChildId,
        movingNoteId,
        rapidNoteId,
        unaffectedId,
        hiddenBoardId,
        hiddenDbId,
      }
    })

    await web.waitForFunction(async () => {
      const st = await (window as unknown as { __ws: { status: () => Promise<{ outbox: number; unsaved: number }> } }).__ws.status()
      return st.outbox === 0 && st.unsaved === 0
    }, null, { timeout: 20_000 })

    // Open Installed PWA in a separate browser context synced to the same account
    const pwaCtx = await openPwaContext(browser, { width: 390, height: 844 }, true)
    const pwa = await pwaCtx.newPage()
    const pwaErrors: string[] = []
    pwa.on('pageerror', e => pwaErrors.push(String(e)))
    await signInAndOpen(pwa, username, 'mobile-home-study')

    // Instrument ws.purge in PWA so we observe every actual purge attempt
    await pwa.evaluate(() => {
      const ws = (window as unknown as { __ws: { purge: (...args: unknown[]) => Promise<unknown> } }).__ws
      const calls: string[] = []
      const orig = ws.purge.bind(ws)
      ws.purge = async (...args: unknown[]) => {
        calls.push(String(args[0]))
        return orig(...args)
      }
      ;(window as unknown as { __racePurgeCalls: string[] }).__racePurgeCalls = calls
    })

    await pwa.goto('/#/trash')
    const trash = pwa.getByTestId('trash')
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Restore-Race' })).toBeVisible({ timeout: 15_000 })
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Empty-Old' })).toBeVisible()
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Subtree-Folder' })).toBeVisible()
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Rapid-Delete' })).toBeVisible()

    // 1. Scenario A: Open confirmation for QA-Restore-Race, then restore it from Browser Web via live sync BEFORE confirming
    await trash.locator('.ios-trash-row').filter({ hasText: 'QA-Restore-Race' }).locator('.is-purge').click()
    await expect(pwa.locator('.ios-confirm-card')).toBeVisible({ timeout: 5_000 })

    await web.evaluate(async id => {
      const ws = (window as unknown as { __ws: { restore: (x: string) => Promise<void>; flushAll: () => Promise<void> } }).__ws
      await ws.restore(id)
      await ws.flushAll()
    }, ids.restoreRaceId)
    await pwa.waitForFunction(id => {
      const ws = (window as unknown as { __ws: { isLive: (x: string) => boolean } }).__ws
      return ws.isLive(id)
    }, ids.restoreRaceId, { timeout: 20_000 })

    await pwa.locator('.ios-confirm-actions .ios-btn-primary').click()
    await expect(pwa.locator('.ds-toast[role="status"]')).toContainText('تغییر کرد', { timeout: 5_000 })
    const afterRestoreRace = await pwa.evaluate(id => ({
      calls: (window as unknown as { __racePurgeCalls: string[] }).__racePurgeCalls.slice(),
      live: (window as unknown as { __ws: { isLive: (x: string) => boolean } }).__ws.isLive(id),
    }), ids.restoreRaceId)
    expect(afterRestoreRace.calls).toEqual([])
    expect(afterRestoreRace.live).toBe(true)

    // 2. Scenario B: Open Empty Trash confirmation, then trash QA-Empty-New from Browser Web via live sync BEFORE confirming
    await trash.locator('.ios-trash-empty-btn').click()
    await expect(pwa.locator('.ios-confirm-card')).toBeVisible({ timeout: 5_000 })

    await web.evaluate(async id => {
      const ws = (window as unknown as { __ws: { trash: (x: string) => Promise<void>; flushAll: () => Promise<void> } }).__ws
      await ws.trash(id)
      await ws.flushAll()
    }, ids.emptyNewId)
    await pwa.waitForFunction(id => {
      const ws = (window as unknown as { __ws: { tree: { trash: { id: string }[] } } }).__ws
      return ws.tree.trash.some(r => r.id === id)
    }, ids.emptyNewId, { timeout: 20_000 })

    await pwa.locator('.ios-confirm-actions .ios-btn-primary').click()
    await expect(pwa.locator('.ds-toast[role="status"]')).toContainText('تغییر کرد', { timeout: 5_000 })
    const afterEmptyRace = await pwa.evaluate(targetIds => {
      const ws = (window as unknown as { __ws: { data: { pages: { id: string }[] } } }).__ws
      const existing = new Set(ws.data.pages.map(p => p.id))
      return {
        calls: (window as unknown as { __racePurgeCalls: string[] }).__racePurgeCalls.slice(),
        hasOld: existing.has(targetIds.emptyOldId),
        hasNew: existing.has(targetIds.emptyNewId),
      }
    }, ids)
    expect(afterEmptyRace.calls).toEqual([])
    expect(afterEmptyRace.hasOld).toBe(true)
    expect(afterEmptyRace.hasNew).toBe(true)

    // 3. Move a new descendant into pending deletion folder while confirmation is open -> cancelled and protected
    await trash.locator('.ios-trash-row').filter({ hasText: 'QA-Subtree-Folder' }).locator('.is-purge').click()
    await expect(pwa.locator('.ios-confirm-card')).toBeVisible({ timeout: 5_000 })
    await pwa.evaluate(async ({ noteId, folderId }) => {
      const ws = (window as unknown as { __ws: { moveTo: (id: string, parent: string, idx: number) => Promise<boolean> } }).__ws
      await ws.moveTo(noteId, folderId, 0)
    }, { noteId: ids.movingNoteId, folderId: ids.subtreeFolderId })
    await pwa.locator('.ios-confirm-actions .ios-btn-primary').click()
    await expect(pwa.locator('.ds-toast[role="status"]')).toContainText('تغییر کرد', { timeout: 5_000 })
    const afterMoveIn = await pwa.evaluate(targetIds => {
      const ws = (window as unknown as { __ws: { data: { pages: { id: string }[] } } }).__ws
      const existing = new Set(ws.data.pages.map(p => p.id))
      return {
        calls: (window as unknown as { __racePurgeCalls: string[] }).__racePurgeCalls.slice(),
        hasFolder: existing.has(targetIds.subtreeFolderId),
        hasMoved: existing.has(targetIds.movingNoteId),
      }
    }, ids)
    expect(afterMoveIn.calls).toEqual([])
    expect(afterMoveIn.hasFolder).toBe(true)
    expect(afterMoveIn.hasMoved).toBe(true)

    // 4. Move/restore a child OUT of pending deletion folder while confirmation is open -> cancelled and child stays live
    await trash.locator('.ios-trash-row').filter({ hasText: 'QA-Subtree-Folder' }).locator('.is-purge').click()
    await expect(pwa.locator('.ios-confirm-card')).toBeVisible({ timeout: 5_000 })
    await pwa.evaluate(async childId => {
      const ws = (window as unknown as { __ws: { moveTo: (id: string, parent: string, idx: number) => Promise<boolean> } }).__ws
      await ws.moveTo(childId, '', 0)
    }, ids.subtreeChildId)
    await pwa.locator('.ios-confirm-actions .ios-btn-primary').click()
    await expect(pwa.locator('.ds-toast[role="status"]')).toContainText('تغییر کرد', { timeout: 5_000 })
    const afterMoveOut = await pwa.evaluate(targetIds => ({
      calls: (window as unknown as { __racePurgeCalls: string[] }).__racePurgeCalls.slice(),
      childLive: (window as unknown as { __ws: { isLive: (x: string) => boolean } }).__ws.isLive(targetIds.subtreeChildId),
    }), ids)
    expect(afterMoveOut.calls).toEqual([])
    expect(afterMoveOut.childLive).toBe(true)

    // 5. Rapid double-click on Confirm Delete executes single permanent deletion exactly once
    await trash.locator('.ios-trash-row').filter({ hasText: 'QA-Rapid-Delete' }).locator('.is-purge').click()
    await expect(pwa.locator('.ios-confirm-card')).toBeVisible({ timeout: 5_000 })
    await pwa.evaluate(() => {
      const btn = document.querySelector<HTMLButtonElement>('.ios-confirm-actions .ios-btn-primary')
      btn?.click()
      btn?.click()
    })
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Rapid-Delete' })).toHaveCount(0, { timeout: 10_000 })

    // Move QA-Moving-Note back to root and restore QA-Subtree-Folder, then verify normal Empty Trash clears reviewed safe notes
    await pwa.evaluate(async targetIds => {
      const ws = (window as unknown as {
        __ws: {
          moveTo: (id: string, parent: string, idx: number) => Promise<boolean>
          restore: (id: string) => Promise<void>
        }
      }).__ws
      await ws.moveTo(targetIds.movingNoteId, '', 0)
      await ws.restore(targetIds.subtreeFolderId)
    }, ids)
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Empty-Old' })).toBeVisible()
    await expect(trash.locator('.ios-trash-row').filter({ hasText: 'QA-Empty-New' })).toBeVisible()

    // 6. Reviewed Empty Trash purges QA-Empty-Old & QA-Empty-New while preserving hidden Board, hidden Database, and all live notes
    await trash.locator('.ios-trash-empty-btn').click()
    await expect(pwa.locator('.ios-confirm-card')).toBeVisible({ timeout: 5_000 })
    await pwa.locator('.ios-confirm-actions .ios-btn-primary').click()
    await expect(trash.locator('.ios-trash-row')).toHaveCount(0, { timeout: 10_000 })

    const finalAudit = await pwa.evaluate(targetIds => {
      const w = window as unknown as {
        __racePurgeCalls: string[]
        __ws: { data: { pages: { id: string }[] }; isLive: (x: string) => boolean }
      }
      const existing = new Set(w.__ws.data.pages.map(p => p.id))
      return {
        calls: w.__racePurgeCalls.slice(),
        rapidCount: w.__racePurgeCalls.filter(id => id === targetIds.rapidNoteId).length,
        hasRapid: existing.has(targetIds.rapidNoteId),
        hasOld: existing.has(targetIds.emptyOldId),
        hasNew: existing.has(targetIds.emptyNewId),
        hasBoard: existing.has(targetIds.hiddenBoardId),
        hasDb: existing.has(targetIds.hiddenDbId),
        restoreLive: w.__ws.isLive(targetIds.restoreRaceId),
        movingLive: w.__ws.isLive(targetIds.movingNoteId),
        childLive: w.__ws.isLive(targetIds.subtreeChildId),
        unaffectedLive: w.__ws.isLive(targetIds.unaffectedId),
      }
    }, ids)

    expect(finalAudit.rapidCount).toBe(1)
    expect(finalAudit.calls.sort()).toEqual([ids.emptyNewId, ids.emptyOldId, ids.rapidNoteId].sort())
    expect(finalAudit.hasRapid).toBe(false)
    expect(finalAudit.hasOld).toBe(false)
    expect(finalAudit.hasNew).toBe(false)
    expect(finalAudit.hasBoard).toBe(true)
    expect(finalAudit.hasDb).toBe(true)
    expect(finalAudit.restoreLive).toBe(true)
    expect(finalAudit.movingLive).toBe(true)
    expect(finalAudit.childLive).toBe(true)
    expect(finalAudit.unaffectedLive).toBe(true)

    // Sync back to Browser Web and confirm persisted state matches
    await pwa.evaluate(() => (window as unknown as { __ws: { flushAll: () => Promise<void> } }).__ws.flushAll())
    await pwa.waitForFunction(async () => {
      const st = await (window as unknown as { __ws: { status: () => Promise<{ outbox: number; unsaved: number }> } }).__ws.status()
      return st.outbox === 0 && st.unsaved === 0
    }, null, { timeout: 20_000 })
    expect(pwaErrors).toEqual([])
    await pwaCtx.close()

    await web.goto('/#/all')
    await expect(web.getByTestId('all-pages')).toContainText('QA-Restore-Race', { timeout: 15_000 })
    await expect(web.getByTestId('all-pages')).toContainText('QA-Unaffected-Note')
    await web.goto('/#/trash')
    await expect(web.getByTestId('trash')).toContainText('QA-Race-Board', { timeout: 15_000 })
    await expect(web.getByTestId('trash')).toContainText('QA-Race-Database')
    await expect(web.getByTestId('trash')).not.toContainText('QA-Empty-Old')
    await expect(web.getByTestId('trash')).not.toContainText('QA-Empty-New')
    await webCtx.close()
  })

  test('Installation edge cases: cooldown expiry, prompt() exception fallback, storage unavailable, and Tauri suppression', async ({ browser }) => {
    // 1. Cooldown expiration (> 7 days) re-enables install banner
    const ctx1 = await browser.newContext({
      viewport: { width: 390, height: 844 },
      storageState: {
        cookies: [],
        origins: [{
          origin: 'http://localhost:5174',
          localStorage: [
            { name: 'nevis.device', value: '{"lang":"fa"}' },
            { name: 'nevis.install.dismissedAt', value: String(Date.now() - 8 * 24 * 60 * 60 * 1000) },
          ],
        }],
      },
    })
    await ctx1.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
        configurable: true,
      })
    })
    const p1 = await ctx1.newPage()
    await p1.goto('/')
    await expect(p1.getByTestId('install-banner')).toBeVisible({ timeout: 4_000 })

    // Trigger beforeinstallprompt whose prompt() throws an exception -> safe fallback to manual guide sheet, zero crash
    await p1.evaluate(() => {
      const evt = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
        platforms: string[]
        prompt: () => Promise<void>
        userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
      }
      evt.platforms = ['web']
      evt.prompt = async () => { throw new Error('Synthetic browser prompt failure') }
      evt.userChoice = Promise.resolve({ outcome: 'dismissed', platform: 'web' })
      window.dispatchEvent(evt)
    })
    await p1.getByTestId('install-banner-cta').click()
    await expect(p1.getByTestId('install-sheet')).toBeVisible({ timeout: 4_000 })
    await ctx1.close()

    // 2. Storage unavailable (window.localStorage throws SecurityError) -> banner still works and dismisses gracefully in-memory
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } })
    await ctx2.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        configurable: true,
      })
      Object.defineProperty(window, 'localStorage', {
        get() { throw new DOMException('Storage disabled', 'SecurityError') },
        configurable: true,
      })
    })
    const p2 = await ctx2.newPage()
    const errs2: string[] = []
    p2.on('pageerror', e => errs2.push(String(e)))
    await p2.goto('/')
    await expect(p2.getByTestId('install-banner')).toBeVisible({ timeout: 4_000 })
    await p2.getByTestId('install-banner-dismiss').click()
    await expect(p2.getByTestId('install-banner')).toHaveCount(0)
    expect(errs2).toEqual([])
    await ctx2.close()

    // 3. Tauri desktop runtime NEVER displays install banner
    const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 } })
    await ctx3.addInitScript(() => {
      ;(window as unknown as { __TAURI_INTERNALS__: Record<string, unknown> }).__TAURI_INTERNALS__ = {}
    })
    const p3 = await ctx3.newPage()
    await p3.goto('/')
    await p3.waitForTimeout(1200)
    await expect(p3.getByTestId('install-banner')).toHaveCount(0)
    await expect(p3.locator('html')).toHaveAttribute('data-app', 'tauri')
    await ctx3.close()
  })
})
