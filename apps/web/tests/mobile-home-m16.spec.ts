import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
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
  await expect(page.getByRole('dialog', { name: 'جست‌وجو' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('navigation', { name: 'ناوبری فضای کاری' }).getByRole('button', { name: /جدید/ }).click()
  await page.getByRole('menuitem', { name: /صفحه جدید/ }).click()
  await expect(page.getByTestId('title')).toBeVisible()
  await page.locator('.mobile-page-header').getByRole('button').last().click()
  await page.getByTestId('title').fill('سند نمونه')
  await page.waitForTimeout(800)
  await page.goto('/#/home')
  await expect(page.locator('.mhs-card')).toContainText('سند نمونه')
  await page.locator('.mhs-card').click()
  await expect(page.getByTestId('title')).toHaveValue('سند نمونه')
  await expect(page.getByTestId('title')).toHaveAttribute('readonly', '')
  await page.locator('.mobile-page-header').getByRole('button').last().click()
  const body = page.getByTestId('editor').locator('.ProseMirror')
  await body.click()
  await page.keyboard.insertText('سلام world')
  await page.getByRole('button', { name: /^نوع بلوک/ }).click()
  await page.getByRole('menuitemradio', { name: 'عنوان ۲' }).click()
  await expect(body.locator('h2')).toContainText('سلام world')
  await page.getByRole('button', { name: 'درج بلوک' }).click()
  await page.getByRole('menuitemradio', { name: 'متن', exact: true }).click()
  await page.keyboard.insertText('second line')
  await expect(body).toContainText('second line')
  await page.getByRole('button', { name: 'درشت', exact: true }).click()
  await page.keyboard.insertText(' bold')
  await expect(body.locator('strong')).toContainText('bold')
  await page.getByRole('button', { name: 'بازگردانی', exact: true }).click()
  await expect(body.locator('strong')).toHaveCount(0)
  await page.getByRole('button', { name: 'ازنو', exact: true }).click()
  await expect(body.locator('strong')).toContainText('bold')
  await page.getByTestId('title').focus()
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
  await page.locator('.mobile-page-header').getByRole('button').last().click()
  await expect(body).toHaveAttribute('contenteditable', 'false')
  await page.waitForTimeout(800)
  await page.reload()
  await expect(body).toContainText('second line')
})

test('tablet layout uses iOS dock and settings pills, and offline cold boot reopens workspace', async ({ context, page }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  await page.goto('/')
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
  await expect(page.locator('.ios-prefs-tabs')).toBeVisible()
  await page.locator('.ios-sub-header').getByRole('button', { name: 'عقب' }).click()
  await expect(page.getByTestId('mobile-home-study')).toBeVisible()

  // Create a note, wait for sync/persist, then verify offline cold reload opens directly without unreachable block.
  await page.locator('.mhs-tile').first().click()
  await expect(page.getByTestId('title')).toBeVisible()
  await page.locator('.mobile-page-header').getByRole('button').last().click()
  await page.getByTestId('title').fill('یادداشت آفلاین')
  await page.waitForTimeout(800)
  await page.goto('/#/home')
  await expect(page.locator('.mhs-card')).toContainText('یادداشت آفلاین')

  await page.route('**/v1/**', r => r.abort('internetdisconnected'))
  await page.reload()
  await expect(page.getByTestId('mobile-home-study')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.mhs-card')).toContainText('یادداشت آفلاین')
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
  await expect(page.locator('.ios-tk-chips')).toBeVisible()
  await page.getByTestId('task-add').fill('تست تسک موبایل')
  await page.getByTestId('task-add').press('Enter')
  await expect(page.getByTestId('task-row')).toContainText('تست تسک موبایل')

  await page.goto('/#/cards')
  await expect(page.locator('.ios-fc-screen')).toBeVisible()

  await page.goto('/#/trash')
  await expect(page.locator('.ios-trash-screen')).toBeVisible()
})
