import { expect, test, type Browser, type Page } from '@playwright/test'

const PW = 'correct horse battery'

async function openPwa(
  browser: Browser,
  viewport = { width: 440, height: 956 },
  opts: { deviceScaleFactor?: number; lang?: 'fa' | 'en'; theme?: 'light' | 'dark' } = {},
) {
  const browserName = browser.browserType().name()
  const lang = opts.lang ?? 'en'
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
  await page.locator('input[name=username]').fill(`stab${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`)
  await page.locator('input[name=password]').fill(PW)
  await page.getByTestId('auth-submit').click()
  await expect(page.getByTestId('recovery')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('ws-new').click()
  await expect(page.getByTestId('mobile-home-study')).toBeVisible({ timeout: 20_000 })
  return { ctx, page }
}

async function seedEditorWorkspace(page: Page) {
  return page.evaluate(async () => {
    const ws = (window as unknown as {
      __ws: {
        newFolder: (parent: string, title?: string) => Promise<string>
        newPage: (parent: string, title?: string) => Promise<string>
        setMeta: (id: string, meta: Record<string, unknown>) => Promise<void>
        flushAll: () => Promise<void>
      }
    }).__ws

    const f1 = await ws.newFolder('', 'Java Core — دوره جامع')
    await ws.newFolder('', 'Architecture Notes')
    const titles = [
      'Stream 01 — Introduction and Pipeline Basics (مقدمه)',
      'Stream 02 — Filter and Map Operations (فیلتر و تبدیل)',
      'Stream 03 — Collectors, Grouping & Downstream Pipelines',
      'Stream 04 — Parallel Streams & Performance Tradeoffs',
      'Stream 05 — Optional, Primitive Streams & Custom Spliterators Very Long Mixed Title فارسی و انگلیسی',
      'JDBC 01 — Connection Pool & Transactions (تراکنش)',
      'پاسخ تشریحی Stream API — گزارش کامل کتابخانه و تمرین‌ها',
    ]
    let mainId = ''
    for (let i = 0; i < titles.length; i++) {
      const id = await ws.newPage(i < 2 ? f1 : '', titles[i])
      if (i === 0) mainId = id
      if (i === titles.length - 1) {
        // Give the newest page (Hero Continue card) a glyph icon to verify standalone tile styling
        await ws.setMeta(id, { icon: 'i:book' })
      }
    }
    await ws.flushAll()
    return mainId
  })
}

async function setVisualViewportHeight(page: Page, height: number | null) {
  await page.evaluate((h) => {
    const vv = window.visualViewport as unknown as Record<string, unknown> | undefined
    if (!vv) return
    if (h === null) {
      delete vv.height
      delete vv.offsetTop
    } else {
      Object.defineProperty(vv, 'height', { configurable: true, value: h })
      Object.defineProperty(vv, 'offsetTop', { configurable: true, value: 0 })
    }
    window.visualViewport?.dispatchEvent(new Event('resize'))
  }, height)
}

test.describe('Mobile Editor & UI Stabilization (PWA)', () => {
  test('compact [[ and / suggestions, preserved keyboard dismissal state, selection & undo/redo', async ({ browser }) => {
    const { ctx, page } = await openPwa(
      browser,
      { width: 440, height: 956 },
      { deviceScaleFactor: 3, lang: 'en', theme: 'dark' },
    )
    const docId = await seedEditorWorkspace(page)
    await page.waitForTimeout(300)

    await page.goto(`/#/page/${docId}`)
    await expect(page.getByTestId('title')).toBeVisible()
    await page.locator('.mobile-page-header .ios-edit-pill').click()

    await page.evaluate(() => {
      const ed = (window as unknown as { __editor?: { commands: { setContent: (c: unknown) => void } } }).__editor
      ed?.commands.setContent({
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'مسیر یادگیری — Stream API' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Prerequisite: ' }] },
        ],
      })
    })
    await setVisualViewportHeight(page, 600)

    const body = page.getByTestId('editor').locator('.ProseMirror')
    await body.locator('p').last().click()
    await page.keyboard.press('End')
    await page.keyboard.type('[[Stream')

    const menu = page.locator('.slash-menu.slash-menu--compact')
    await expect(menu).toBeVisible()

    // 1. Compact geometry: no oversized Pages heading, max 3 visible 44px rows (~132–150px), internally scrollable, zero horizontal overflow
    const compactGeom = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.slash-menu.slash-menu--compact')
      const list = el?.querySelector<HTMLElement>('.ds-menu-list')
      const items = [...(el?.querySelectorAll<HTMLElement>('.ds-menu-item') ?? [])]
      const bar = document.querySelector<HTMLElement>('.mobile-block-wrap')
      const head = el?.querySelector(':scope > .ds-menu-head')
      const lastItemSvg = items[items.length - 1]?.querySelector('.ds-menu-ic svg')
      const ed = (window as unknown as { __editor?: { view: { coordsAtPos: (p: number) => { top: number; bottom: number } }; state: { selection: { head: number } } } }).__editor
      const caret = ed ? ed.view.coordsAtPos(ed.state.selection.head) : null
      return {
        height: el ? Math.round(el.getBoundingClientRect().height) : 0,
        bottom: el ? Math.round(el.getBoundingClientRect().bottom) : 0,
        top: el ? Math.round(el.getBoundingClientRect().top) : 0,
        barTop: bar ? Math.round(bar.getBoundingClientRect().top) : 0,
        hasHead: Boolean(head),
        itemCount: items.length,
        rowHeight: items[0] ? Math.round(items[0].getBoundingClientRect().height) : 0,
        scrollable: Boolean(list && list.scrollHeight > list.clientHeight + 2),
        horizontalOverflow: Boolean(el && el.scrollWidth > el.clientWidth + 1),
        createIconPresent: Boolean(lastItemSvg && lastItemSvg.innerHTML.trim().length > 0),
        caretBottom: caret ? Math.round(caret.bottom) : 0,
      }
    })
    expect(compactGeom.hasHead).toBe(false)
    expect(compactGeom.rowHeight).toBeGreaterThanOrEqual(42)
    expect(compactGeom.rowHeight).toBeLessThanOrEqual(46)
    expect(compactGeom.height).toBeGreaterThanOrEqual(132)
    expect(compactGeom.height).toBeLessThanOrEqual(150)
    expect(Math.abs(compactGeom.bottom - compactGeom.barTop)).toBeLessThanOrEqual(2)
    expect(compactGeom.scrollable).toBe(true)
    expect(compactGeom.horizontalOverflow).toBe(false)
    expect(compactGeom.createIconPresent).toBe(true)
    expect(compactGeom.caretBottom).toBeLessThanOrEqual(compactGeom.top)

    // Highlighted item changes with ArrowDown and scrolls into view
    await page.keyboard.press('ArrowDown')
    await expect(menu.locator('.ds-menu-item').nth(1)).toHaveClass(/\bhot\b/)

    // 2. Keyboard-dismiss control stays accessible; hiding keyboard preserves session, query, and highlighted item
    const hideKb = page.locator('.mobile-hide-kb')
    await expect(hideKb).toBeVisible()
    await hideKb.click()
    await setVisualViewportHeight(page, null)
    await page.waitForTimeout(100)

    await expect(menu).toBeVisible()
    await expect(menu).toHaveAttribute('data-kb-hidden', '')
    await expect(body).not.toBeFocused()
    await expect(menu.locator('.ds-menu-item').nth(1)).toHaveClass(/\bhot\b/)

    const expandedGeom = await menu.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { height: Math.round(r.height), bottom: Math.round(r.bottom), top: Math.round(r.top) }
    })
    expect(expandedGeom.height).toBeGreaterThan(compactGeom.height)
    expect(expandedGeom.height).toBeLessThanOrEqual(Math.round(956 * 0.62))
    expect(Math.abs(expandedGeom.bottom - 956)).toBeLessThanOrEqual(2)
    expect(expandedGeom.top).toBeGreaterThan(200)

    // 3. Tapping back into the active writing position restores compact mode & preserves suggestion session
    await setVisualViewportHeight(page, 600)
    await body.locator('.suggestion').click()
    await expect(menu).toBeVisible()
    await expect(menu).not.toHaveAttribute('data-kb-hidden', '')
    const reCompactH = await menu.evaluate((el) => Math.round(el.getBoundingClientRect().height))
    expect(reCompactH).toBeLessThanOrEqual(150)

    // 4. Hide keyboard again, then pick a suggestion WITHOUT unexpectedly reopening keyboard
    await hideKb.click()
    await setVisualViewportHeight(page, null)
    await expect(menu).toHaveAttribute('data-kb-hidden', '')
    await menu.locator('.ds-menu-item').first().click()

    await expect(menu).toHaveCount(0)
    await expect(body.locator('.page-link')).toHaveCount(1)
    await expect(body.locator('.page-link').first()).toContainText('Stream')
    await expect(body).not.toBeFocused()

    // 5. Undo / Redo works cleanly after link insertion
    await page.evaluate(() => {
      const ed = (window as unknown as { __editor?: { commands: { undo: () => boolean } } }).__editor
      ed?.commands.undo()
    })
    await expect(body.locator('.page-link')).toHaveCount(0)
    await page.evaluate(() => {
      const ed = (window as unknown as { __editor?: { commands: { redo: () => boolean } } }).__editor
      ed?.commands.redo()
    })
    await expect(body.locator('.page-link')).toHaveCount(1)

    // 6. Empty results display compactly; Escape dismisses without corrupting text
    await setVisualViewportHeight(page, 600)
    await body.locator('p').last().click()
    await page.keyboard.press('End')
    await page.keyboard.type('[[zzzz_no_match_]]')
    await expect(menu).toHaveCount(0) // closed brackets never open suggestions

    await page.keyboard.press('Enter')
    await page.keyboard.type('[[NoSuchPageXYZ')
    await expect(menu).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(body).toContainText('[[NoSuchPageXYZ')

    // 7. Backspace removing trigger closes suggestions cleanly
    await page.keyboard.press('Enter')
    await page.keyboard.type('[[')
    await expect(menu).toBeVisible()
    await page.keyboard.press('Backspace')
    await expect(menu).toHaveCount(0)

    // 8. Outside tap dismisses suggestions cleanly
    await page.keyboard.type('[')
    await expect(menu).toBeVisible()
    await page.locator('.mobile-page-header').click({ position: { x: 220, y: 20 } })
    await expect(menu).toHaveCount(0)

    // 9. Slash command / uses the same compact pattern, while Insert block opens full action sheet with keyboard dismissed
    await body.locator('p').last().click()
    await page.keyboard.press('Enter')
    await page.keyboard.type('/head')
    await expect(menu).toBeVisible()
    const slashH = await menu.evaluate((el) => Math.round(el.getBoundingClientRect().height))
    expect(slashH).toBeLessThanOrEqual(150)
    await menu.locator('.ds-menu-item').first().click()
    await expect(menu).toHaveCount(0)
    await expect(body.locator('h1')).toBeVisible()

    // Explicit Insert block button opens full action sheet and dismisses keyboard
    await page.getByRole('button', { name: 'Insert block' }).click()
    await expect(page.locator('.mobile-block-menu.ios-picker[data-sheet="insert"]')).toBeVisible()
    await expect(body).not.toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.locator('.mobile-block-menu.ios-picker')).toHaveCount(0)

    await ctx.close()
  })

  test('Table actions sheet displays all 8 rows unclipped on 440x956, scrolls cleanly on small/landscape viewports, and preserves document scroll & selection', async ({ browser }) => {
    const { ctx, page } = await openPwa(
      browser,
      { width: 440, height: 956 },
      { deviceScaleFactor: 3, lang: 'en', theme: 'dark' },
    )
    const docId = await seedEditorWorkspace(page)
    await page.waitForTimeout(300)

    await page.goto(`/#/page/${docId}`)
    await expect(page.getByTestId('title')).toBeVisible()
    await page.locator('.mobile-page-header .ios-edit-pill').click()

    await page.evaluate(() => {
      const ed = (window as unknown as { __editor?: { commands: { setContent: (c: unknown) => void } } }).__editor
      ed?.commands.setContent({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Intro paragraph before table.' }] },
          {
            type: 'table',
            content: [
              { type: 'tableRow', content: [{ type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Col A' }] }] }, { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Col B' }] }] }] },
              { type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cell 1' }] }] }, { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cell 2' }] }] }] },
            ],
          },
          { type: 'paragraph', content: [{ type: 'text', text: 'Outro paragraph.' }] },
        ],
      })
    })
    await page.waitForTimeout(200)

    const body = page.getByTestId('editor').locator('.ProseMirror')
    await body.locator('td p').first().click()
    const pill = page.locator('.table-action-pill')
    await expect(pill).toBeVisible()
    await pill.click()

    const sheet = page.locator('.mobile-block-menu.ios-picker[data-sheet="table"]')
    await expect(sheet).toBeVisible()
    // Keyboard dismissed and formatting toolbar hidden while sheet owns interaction
    await expect(body).not.toBeFocused()
    await expect(page.locator('.mobile-block-bar')).toBeHidden()

    // Verify all 8 actions exist and fit completely without clipping at 440x956
    const expectedLabels = [
      'Add row above',
      'Add row below',
      'Add column before',
      'Add column after',
      'Toggle header row',
      'Delete row',
      'Delete column',
      'Delete table',
    ]
    const rows = sheet.locator('.ios-command-row')
    await expect(rows).toHaveCount(8)
    for (let i = 0; i < expectedLabels.length; i++) {
      await expect(rows.nth(i)).toContainText(expectedLabels[i]!)
    }

    const geom440 = await sheet.evaluate((el) => {
      const scroll = el.querySelector<HTMLElement>('.ios-picker-scroll')!
      const header = el.querySelector<HTMLElement>('.ios-picker-head')!
      const closeBtn = el.querySelector<HTMLElement>('.ios-picker-close')!
      const allRows = [...el.querySelectorAll<HTMLElement>('.ios-command-row')]
      const last = allRows[allRows.length - 1]!
      const sr = el.getBoundingClientRect()
      const lr = last.getBoundingClientRect()
      const hr = header.getBoundingClientRect()
      const cr = closeBtn.getBoundingClientRect()
      return {
        sheetHeight: Math.round(sr.height),
        sheetBottom: Math.round(sr.bottom),
        scrollHeight: scroll.scrollHeight,
        clientHeight: scroll.clientHeight,
        headerVisible: hr.height > 20 && hr.top >= sr.top,
        closeVisible: cr.width >= 30 && cr.height >= 30,
        lastRowBottom: Math.round(lr.bottom),
        lastRowTop: Math.round(lr.top),
        lastRowDanger: last.classList.contains('is-danger'),
      }
    })
    expect(geom440.headerVisible).toBe(true)
    expect(geom440.closeVisible).toBe(true)
    expect(geom440.lastRowDanger).toBe(true)
    expect(geom440.scrollHeight).toBeLessThanOrEqual(geom440.clientHeight + 1)
    expect(geom440.lastRowBottom).toBeLessThanOrEqual(geom440.sheetBottom)
    expect(geom440.lastRowBottom).toBeLessThanOrEqual(956)

    // Verify internal scrolling reaches Delete table on small portrait (320x568) and landscape (956x440)
    for (const [w, h] of [[320, 568], [956, 440]] as const) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForTimeout(80)
      const smallGeom = await sheet.evaluate((el, vh) => {
        const scroll = el.querySelector<HTMLElement>('.ios-picker-scroll')!
        scroll.scrollTop = scroll.scrollHeight
        const head = el.querySelector<HTMLElement>('.ios-picker-head')!.getBoundingClientRect()
        const last = el.querySelectorAll<HTMLElement>('.ios-command-row')[7]!.getBoundingClientRect()
        const sr = el.getBoundingClientRect()
        return {
          sheetHeight: Math.round(sr.height),
          maxExpected: Math.round(vh * 0.82),
          headerStillVisible: head.top >= sr.top && head.bottom <= sr.bottom,
          lastReachable: last.bottom <= sr.bottom + 1 && last.top >= head.bottom - 1,
        }
      }, h)
      expect(smallGeom.sheetHeight).toBeLessThanOrEqual(smallGeom.maxExpected)
      expect(smallGeom.headerStillVisible).toBe(true)
      expect(smallGeom.lastReachable).toBe(true)
    }

    // Restore 440x956 and execute Add row below on the original cell without unexpectedly forcing keyboard open
    await page.setViewportSize({ width: 440, height: 956 })
    await page.waitForTimeout(80)
    expect(await body.locator('table tr').count()).toBe(2)
    await rows.nth(1).click() // Add row below
    await expect(sheet).toHaveCount(0)
    await expect(body.locator('table tr')).toHaveCount(3)
    await expect(body).not.toBeFocused()

    // Execute Delete table and verify Undo restores it
    await body.locator('td p').first().click()
    await expect(pill).toBeVisible()
    await pill.click()
    await expect(sheet).toBeVisible()
    await sheet.locator('.ios-command-row.is-danger').click()
    await expect(sheet).toHaveCount(0)
    await expect(body.locator('table')).toHaveCount(0)
    await page.evaluate(() => {
      const ed = (window as unknown as { __editor?: { commands: { undo: () => boolean } } }).__editor
      ed?.commands.undo()
    })
    await expect(body.locator('table')).toHaveCount(1)

    // Returning to Home preserves full standalone viewport framing (commit e64c3d3 invariant)
    await page.locator('.mobile-page-header').getByRole('button', { name: 'Back' }).click()
    await expect(page.getByTestId('mobile-home-study')).toBeVisible()
    const homeBottom = await page.locator('.app.pwa-app').evaluate((el) => Math.round(el.getBoundingClientRect().bottom))
    expect(Math.abs(homeBottom - 956)).toBeLessThanOrEqual(2)

    await ctx.close()
  })

  test('nested icon tiles never render duplicate backgrounds while standalone tiles keep styling across dark and light themes', async ({ browser }) => {
    for (const theme of ['dark', 'light'] as const) {
      const { ctx, page } = await openPwa(
        browser,
        { width: 440, height: 956 },
        { deviceScaleFactor: 3, lang: theme === 'dark' ? 'en' : 'fa', theme },
      )
      await seedEditorWorkspace(page)
      await page.waitForTimeout(300)

      // 1. Home: Recent pages nested .pg-ic.tile must be transparent; Continue hero standalone .pg-ic.tile retains single tinted tile
      await page.goto('/#/home')
      await expect(page.getByTestId('mobile-home-study')).toBeVisible()
      const homeIcons = await page.evaluate(() => {
        const read = (sel: string) => {
          const el = document.querySelector<HTMLElement>(sel)
          if (!el) return null
          const cs = getComputedStyle(el)
          return { bg: cs.backgroundColor, border: cs.borderTopWidth, shadow: cs.boxShadow }
        }
        return {
          recentOuter: read('.mhs-row-ic'),
          recentInner: read('.mhs-row-ic > .pg-ic.tile'),
          heroStandalone: read('.mhs-card-title-row > .pg-ic.tile'),
        }
      })
      expect(homeIcons.recentOuter).not.toBeNull()
      expect(homeIcons.recentOuter!.bg).not.toBe('rgba(0, 0, 0, 0)')
      expect(homeIcons.recentInner).not.toBeNull()
      expect(homeIcons.recentInner!.bg).toBe('rgba(0, 0, 0, 0)')
      expect(homeIcons.recentInner!.shadow).toBe('none')
      expect(homeIcons.heroStandalone).not.toBeNull()
      expect(homeIcons.heroStandalone!.bg).not.toBe('rgba(0, 0, 0, 0)')

      // 2. Pages: row icon outer has tint, inner .pg-ic.tile is transparent
      await page.getByTestId('nav-all').click()
      await expect(page.getByTestId('all-pages')).toBeVisible()
      const pagesIcons = await page.evaluate(() => {
        const outer = document.querySelector<HTMLElement>('.ios-page-row-ic')
        const inner = document.querySelector<HTMLElement>('.ios-page-row-ic > .pg-ic.tile')
        return {
          outerBg: outer ? getComputedStyle(outer).backgroundColor : null,
          innerBg: inner ? getComputedStyle(inner).backgroundColor : null,
          innerBorder: inner ? getComputedStyle(inner).borderTopWidth : null,
          innerShadow: inner ? getComputedStyle(inner).boxShadow : null,
        }
      })
      expect(pagesIcons.outerBg).not.toBe('rgba(0, 0, 0, 0)')
      expect(pagesIcons.innerBg).toBe('rgba(0, 0, 0, 0)')
      expect(pagesIcons.innerBorder).toBe('0px')
      expect(pagesIcons.innerShadow).toBe('none')

      // 3. Files: both folder tiles and file rows have single outer tint and transparent inner .pg-ic.tile
      await page.getByTestId('nav-files').click()
      await expect(page.getByTestId('files')).toBeVisible()
      const filesIcons = await page.evaluate(() => {
        const fOuter = document.querySelector<HTMLElement>('.ios-folder-tile-ic')
        const fInner = document.querySelector<HTMLElement>('.ios-folder-tile-ic > .pg-ic.tile')
        const rOuter = document.querySelector<HTMLElement>('.ios-file-row .ios-page-row-ic')
        const rInner = document.querySelector<HTMLElement>('.ios-file-row .ios-page-row-ic > .pg-ic.tile')
        return {
          folderOuterBg: fOuter ? getComputedStyle(fOuter).backgroundColor : null,
          folderInnerBg: fInner ? getComputedStyle(fInner).backgroundColor : null,
          rowOuterBg: rOuter ? getComputedStyle(rOuter).backgroundColor : null,
          rowInnerBg: rInner ? getComputedStyle(rInner).backgroundColor : null,
        }
      })
      expect(filesIcons.folderOuterBg).not.toBe('rgba(0, 0, 0, 0)')
      expect(filesIcons.folderInnerBg).toBe('rgba(0, 0, 0, 0)')
      expect(filesIcons.rowOuterBg).not.toBe('rgba(0, 0, 0, 0)')
      expect(filesIcons.rowInnerBg).toBe('rgba(0, 0, 0, 0)')

      await ctx.close()
    }
  })
})
