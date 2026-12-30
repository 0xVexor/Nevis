import { expect, test } from '@playwright/test'

// ADR-0013 / ROADMAP M8b: responsive and touch. The main paths at phone width in WebKit with an iPhone-sized touch viewport: the dock opens a
// creation sheet, nothing overflows sideways, a page can be made and written, and Settings works.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 })
test.skip(({ browserName }) => browserName !== 'webkit', 'the iPhone profile (touch + mobile viewport) is run in WebKit')
test.setTimeout(90_000)

test.beforeEach(async ({ page }) => {
  // Emulate installed iPhone Home Screen PWA launch.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
  })
})

test('at phone width: the creation menu, a new page, writing Persian, Settings, no sideways overflow', async ({ page }) => {
  const name = `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  await page.goto('/')
  await page.getByRole('button', { name: 'حساب ندارم' }).tap()
  await page.locator('input[name=username]').fill(name)
  await page.locator('input[name=password]').fill('correct horse battery')
  await page.getByTestId('auth-submit').tap()
  await expect(page.getByTestId('recovery')).toBeVisible()
  await page.getByTestId('ws-new').tap()
  await expect(page.getByTestId('home')).toBeVisible()

  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(await overflow(), 'the page scrolls sideways at 390 px').toBeLessThanOrEqual(1)

  const dock = page.getByRole('navigation', { name: 'ناوبری فضای کاری' })
  await expect(dock).toBeInViewport()
  await dock.getByRole('button', { name: /جدید/ }).tap()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('menuitem', { name: /صفحه جدید/ }).tap()
  await expect(page.getByTestId('title')).toBeVisible()
  await page.locator('.mobile-page-header').getByRole('button').last().tap()
  await page.getByTestId('title').fill('یادداشت موبایل')
  await page.getByTestId('editor').locator('.ProseMirror').tap()
  await page.keyboard.type('سلام از آیفون')
  await expect(page.getByTestId('editor').locator('.ProseMirror')).toContainText('سلام از آیفون')
  expect(await overflow()).toBeLessThanOrEqual(1)

  await page.goto('/#/home')
  await expect(page.locator('.mhs-card')).toContainText('یادداشت موبایل')
  await page.locator('.mhs-top-actions').getByRole('button', { name: 'تنظیمات' }).tap()
  await expect(page.getByTestId('settings')).toBeVisible()
  expect(await overflow()).toBeLessThanOrEqual(1)
  await page.locator('.ios-sub-header').getByRole('button', { name: 'عقب' }).tap()
  await dock.getByTestId('nav-all').tap()
  await expect(page.getByTestId('all-pages-row')).toHaveCount(1)
  await expect(page.getByTestId('all-pages-row')).toContainText('یادداشت موبایل')
  expect(await overflow()).toBeLessThanOrEqual(1)
  // every button a thumb must hit is at least 24 px tall
  const small = await page.evaluate(() => [...document.querySelectorAll('button')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 24 }).map(b => `${b.textContent?.trim().slice(0, 20)} (${b.className})`))
  expect(small, 'buttons shorter than 24 px').toEqual([])
})
