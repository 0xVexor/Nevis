import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
test.beforeEach(async ({ page }) => {
  // Emulate installed iOS PWA standalone launch (runtime is independent of viewport width).
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
  })
})
test('phone home uses workspace pages and working navigation', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'حساب ندارم' }).click()
  await page.locator('input[name=username]').fill(`m${Date.now().toString(36)}`)
  await page.locator('input[name=password]').fill('correct horse battery')
  await page.getByTestId('auth-submit').click()
  await expect(page.getByTestId('recovery')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('ws-new').click()
  await expect(page.getByTestId('mobile-home-study')).toBeVisible()
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await page.getByRole('button', { name: 'جست‌وجو', exact: true }).click()
  await expect(page.getByTestId('all-pages')).toBeVisible()
  await page.goto('/#/home')
  await page.getByRole('navigation', { name: 'ناوبری فضای کاری' }).getByRole('button', { name: /جدید/ }).click()
  await page.getByRole('menuitem', { name: /صفحه جدید/ }).click()
  await expect(page.getByTestId('title')).toBeVisible()
  await page.locator('.mobile-page-header').getByRole('button').last().click()
  await expect(page.getByTestId('title')).not.toHaveAttribute('readonly', '')
  await page.getByTestId('title').fill('سند نمونه')
  await page.waitForTimeout(800)
  await page.goto('/#/home')
  await expect(page.locator('.mhs-card-title-row strong')).toHaveText('سند نمونه')
  await page.locator('.mhs-card').click()
  await expect(page.getByTestId('title')).toHaveValue('سند نمونه')
  await expect(page.getByTestId('title')).toHaveAttribute('readonly', '')
  await page.locator('.mobile-page-header').getByRole('button').last().click()
  const body = page.getByTestId('editor').locator('.ProseMirror')
  await body.click()
  await expect(page.locator('.mobile-tool-add')).toBeVisible()
  await expect(page.locator('.mobile-tool-kind .mobile-kind-badge')).toHaveText('T')
  await expect(page.locator('.mobile-tool-kind .mobile-kind-label')).toHaveText('متن')
  await expect(page.getByRole('button', { name: 'خط بالا', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'خط پایین', exact: true })).toBeVisible()
  await expect(page.locator('.mobile-hide-kb')).toBeVisible()
  expect(await page.locator('.mobile-page-header').evaluate(el => getComputedStyle(el).backdropFilter)).toBe('none')
  await expect(body).toBeFocused()
  await page.keyboard.insertText('سلام world')
  await page.getByRole('button', { name: /^نوع بلوک/ }).click()
  await page.getByRole('menuitemradio', { name: 'عنوان ۲' }).click()
  await expect(body.locator('h2')).toContainText('سلام world')
  await page.getByRole('button', { name: 'درج بلوک' }).click()
  await page.getByRole('menuitemradio', { name: 'متن', exact: true }).click()
  await expect(body).toBeFocused()
  await page.keyboard.insertText('second line')
  await expect(body).toContainText('second line')
  await page.getByRole('button', { name: 'درشت', exact: true }).click()
  await expect(body).toBeFocused()
  await page.keyboard.insertText(' bold')
  await expect(body.locator('strong')).toContainText('bold')
  // Undo / Redo live inside More tools (exact iOS parity with apps/ios/Engine/toolbar.ts:408-409, 583).
  await page.getByRole('button', { name: 'ابزارهای بیشتر' }).click()
  await page.getByRole('button', { name: 'بازگردانی' }).click()
  await expect(body.locator('strong')).toHaveCount(0)
  await page.getByRole('button', { name: 'ابزارهای بیشتر' }).click()
  await page.getByRole('button', { name: 'ازنو' }).click()
  await expect(body.locator('strong')).toContainText('bold')
  await page.getByRole('button', { name: 'لینک', exact: true }).click()
  await expect(page.locator('.mobile-link-form')).toBeVisible()
  const linkFontSize = await page.locator('.mobile-link-form input').evaluate(el => parseFloat(getComputedStyle(el).fontSize))
  expect(linkFontSize).toBeGreaterThanOrEqual(16)
  await page.locator('.mobile-link-form input').fill('example.com')
  await page.locator('.mobile-link-form button[type="submit"]').click()
  await expect(page.locator('.mobile-link-form')).toBeHidden()
  // Anti-zoom viewport meta matches native iOS WebView.
  const vp = await page.locator('meta[name="viewport"]').getAttribute('content')
  expect(vp).toContain('maximum-scale=1.0')
  expect(vp).toContain('user-scalable=no')
  // Insert -> Blocks tab shows real distinct icons (no empty SVGs).
  await page.getByRole('button', { name: 'درج بلوک' }).click()
  await page.getByRole('tab', { name: 'بلوک‌ها' }).click()
  const emptyBlockIcons = await page.locator('.ios-picker-scroll .ios-command-ic svg').evaluateAll(svgs => svgs.filter(s => !s.innerHTML.trim()).length)
  expect(emptyBlockIcons).toBe(0)
  await page.locator('.ios-picker-close').click()
  // More tools opens with keyboard dismissed (matching iOS), shows real icons, and applies Underline while closing sheet.
  await page.getByRole('button', { name: 'ابزارهای بیشتر' }).click()
  await expect(page.locator('.ios-picker[data-sheet="more"]')).toBeVisible()
  await expect(page.locator('.ProseMirror')).not.toBeFocused()
  await expect(page.locator('.ios-picker-close')).toHaveCSS('width', '36px')
  await expect(page.locator('.ios-picker-close')).toHaveCSS('height', '36px')
  await page.getByRole('button', { name: 'زیرخط' }).click()
  await expect(page.locator('.ios-picker')).toBeHidden()
  await expect(page.locator('.ProseMirror')).toBeFocused()
  // Checklist button creates a taskItem that can be toggled in View mode without entering Edit mode.
  await page.getByRole('button', { name: 'چک‌لیست', exact: true }).click()
  await page.keyboard.insertText('check item')
  await page.getByTestId('title').focus()
  await expect(page.getByRole('button', { name: 'درشت', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'درج بلوک' })).toBeDisabled()
  await expect(page.getByRole('button', { name: /^نوع بلوک/ })).toBeDisabled()
  await page.getByRole('button', { name: 'جهت خط: راست‌به‌چپ' }).click()
  await expect(page.getByTestId('title')).toHaveAttribute('dir', 'rtl')
  await expect(page.getByTestId('title')).toBeFocused()
  await page.getByRole('button', { name: 'جهت خط: چپ‌به‌راست' }).click()
  await expect(page.getByTestId('title')).toHaveAttribute('dir', 'ltr')
  await expect(page.getByTestId('title')).toBeFocused()
  await page.getByRole('button', { name: 'بستن صفحه‌کلید' }).click()
  await expect(page.getByTestId('title')).not.toBeFocused()
  await body.click()
  for (let i = 0; i < 12; i++) { await page.keyboard.press('Enter'); await page.keyboard.insertText(`line ${i}`) }
  // Simulate the visible viewport shrinking when the phone keyboard appears.
  await page.evaluate(() => {
    const viewport = window.visualViewport!
    Object.defineProperty(viewport, 'height', { configurable: true, value: 430 })
    Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 0 })
    viewport.dispatchEvent(new Event('resize'))
  })
  await expect.poll(() => page.locator('.app[data-mobile-page]').evaluate(el => Math.round(el.getBoundingClientRect().height))).toBe(430)
  const barBottom = await page.locator('.mobile-block-wrap').evaluate(el => el.getBoundingClientRect().bottom)
  expect(barBottom).toBeLessThanOrEqual(431)
  await expect.poll(() => page.evaluate(() => {
    const selection = getSelection()
    const toolbar = document.querySelector('.mobile-block-wrap')
    if (!selection?.rangeCount || !toolbar) return false
    return selection.getRangeAt(0).getBoundingClientRect().bottom <= toolbar.getBoundingClientRect().top
  })).toBe(true)
  await page.evaluate(() => { delete (window.visualViewport as unknown as Record<string, unknown>).height; delete (window.visualViewport as unknown as Record<string, unknown>).offsetTop; window.visualViewport!.dispatchEvent(new Event('resize')) })
  // Exiting Edit mode and re-entering Edit at the top of a long page must NOT jump to the bottom.
  await page.locator('.mobile-page-header .ios-done-pill').click()
  await expect(body).toHaveAttribute('contenteditable', 'false')
  await page.locator('.app[data-mobile-page] .scroller').evaluate(el => { el.scrollTop = 0 })
  await page.locator('.mobile-page-header .ios-edit-pill').click()
  expect(await page.locator('.app[data-mobile-page] .scroller').evaluate(el => el.scrollTop)).toBeLessThan(80)
  await page.locator('.mobile-page-header .ios-done-pill').click()
  await expect(body).toHaveAttribute('contenteditable', 'false')
  await page.waitForTimeout(800)
  await page.reload()
  await expect(body).toContainText('second line')
})

test('tablet layout uses iOS dock and settings pills, and offline cold boot reopens workspace', async ({ context, page }) => {
  await page.goto('/')
  await page.setViewportSize({ width: 820, height: 1180 })
  await page.getByRole('button', { name: 'حساب ندارم' }).click()
  await page.locator('input[name=username]').fill(`tab${Date.now().toString(36)}`)
  await page.locator('input[name=password]').fill('correct horse battery')
  await page.getByTestId('auth-submit').click()
  await expect(page.getByTestId('recovery')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('ws-new').click()
  await expect(page.getByTestId('mobile-home-study')).toBeVisible()
  await expect(page.locator('.app')).toHaveAttribute('data-mobile-dock', '')
  await expect(page.locator('.mhs-activity')).toBeVisible()
  await expect(page.locator('.mhs-tile')).toHaveCount(4)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  // Settings on tablet/phone shows iOS sub-header and horizontal category pills.
  await page.locator('.mhs-top-actions').getByRole('button', { name: 'تنظیمات' }).click()
  await expect(page.getByTestId('settings')).toBeVisible()
  await expect(page.locator('.ios-sub-header')).toBeVisible()
  await expect(page.locator('.ios-set-screen')).toBeVisible()
  await page.locator('.ios-sub-header').getByRole('button', { name: 'عقب' }).click()
  await expect(page.getByTestId('mobile-home-study')).toBeVisible()

  // Create a note, wait for sync/persist, then verify offline cold reload opens directly without unreachable block.
  await page.locator('.mhs-tile').first().click()
  await expect(page.getByTestId('title')).toBeVisible()
  await page.locator('.mobile-page-header').getByRole('button').last().click()
  await expect(page.getByTestId('title')).not.toHaveAttribute('readonly', '')
  await page.getByTestId('title').fill('یادداشت آفلاین')
  await page.waitForTimeout(800)
  await page.goto('/#/home')
  await expect(page.locator('.mhs-card-title-row strong')).toHaveText('یادداشت آفلاین')

  await page.route('**/v1/**', r => r.abort('internetdisconnected'))
  await page.reload()
  await expect(page.getByTestId('mobile-home-study')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.mhs-card-title-row strong')).toHaveText('یادداشت آفلاین')
  await page.unroute('**/v1/**')

  // Deep link `/?ws=<id>&page=<id>` (e.g. MCP/web links) opens the real page rather than the M3 dev lab.
  await page.locator('.mhs-card').click()
  await expect(page.getByTestId('title')).toHaveValue('یادداشت آفلاین')
  const deepTarget = await page.evaluate(() => ({
    ws: (window as unknown as { __ws?: { ws: string } }).__ws?.ws ?? '',
    page: location.hash.replace(/^#\/page\//, ''),
  }))
  await page.goto(`/?ws=${deepTarget.ws}&page=${deepTarget.page}`)
  await expect(page.getByTestId('title')).toHaveValue('یادداشت آفلاین', { timeout: 15_000 })

  // Verify iOS-parity Files, Tasks, Flashcards, and Trash screens at mobile viewport.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/files')
  await expect(page.locator('.ios-files-screen')).toBeVisible()
  await page.getByRole('tab', { name: /همه/ }).click()
  await expect(page.locator('.fx-item')).toContainText('یادداشت آفلاین')

  await page.goto('/#/tasks')
  await expect(page.locator('.ios-tasks-screen')).toBeVisible()
  expect(await page.locator('.ios-sub-header').evaluate(el => getComputedStyle(el).backdropFilter)).toBe('none')
  await expect(page.locator('.ios-tk-header h1')).toBeVisible()
  await expect(page.locator('.ios-tk-status-pills')).toBeVisible()
  await expect(page.locator('.ios-tk-chips')).toBeVisible()
  await page.getByTestId('task-add').fill('تست تسک موبایل')
  await expect(page.locator('.ios-tk-add-up')).toBeVisible()
  await page.getByTestId('task-add').press('Enter')
  await expect(page.getByTestId('task-row')).toContainText('تست تسک موبایل')

  await page.goto('/#/cards')
  await expect(page.locator('.ios-fc-screen')).toBeVisible()

  await page.goto('/#/trash')
  await expect(page.locator('.ios-trash-screen')).toBeVisible()

  // Verify iOS-parity Settings directory and Editor detail in both Light & Dark mode (Persian sample, zero overflow).
  await page.goto('/#/settings')
  await expect(page.getByTestId('settings')).toBeVisible()
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t
      document.documentElement.style.colorScheme = t
    }, theme)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await page.getByTestId('settings-nav-editor').click()
  await expect(page.locator('.ios-set-sample')).toContainText('متن نمونه')
  await page.goto('/#/settings/appearance')
  const segWidths = await page.locator('.ios-set-stack .prefs-choice').first().locator('button').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().width)))
  expect(segWidths.length).toBe(3)
  expect(Math.max(...segWidths) - Math.min(...segWidths)).toBeLessThanOrEqual(4)
  expect(segWidths[0]!).toBeGreaterThan(80)

  // Verify Graph mobile screen renders with zero horizontal overflow.
  await page.goto('/#/graph')
  await expect(page.locator('.gr')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
