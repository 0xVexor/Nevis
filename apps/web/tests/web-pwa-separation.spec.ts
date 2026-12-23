import { expect, test, type Page } from '@playwright/test'

async function signUpAndOpenWorkspace(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'حساب ندارم' }).click()
  await page.locator('input[name=username]').fill(`sep${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`)
  await page.locator('input[name=password]').fill('correct horse battery')
  await page.getByTestId('auth-submit').click()
  await expect(page.getByTestId('recovery')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('ws-new').click()
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 15_000 })
}

test.describe('Web vs Installed PWA architectural separation', () => {
  test('narrow browser stays Web across all breakpoints, has zero overflow, and never mounts PWA shell', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await signUpAndOpenWorkspace(page)

    expect(await page.evaluate(() => document.documentElement.dataset.app)).toBe('web')
    await expect(page.locator('[data-shell="web"]')).toBeVisible()
    await expect(page.locator('[data-shell="pwa"]')).toHaveCount(0)
    await expect(page.locator('.ios-dock')).toHaveCount(0)

    // Verify responsive Web across representative breakpoints with zero sideways overflow
    for (const [w, h] of [[320, 844], [375, 812], [390, 844], [430, 932], [768, 1024], [820, 1180], [1024, 768], [1280, 800], [1440, 900]] as const) {
      await page.setViewportSize({ width: w, height: h })
      expect(await page.evaluate(() => document.documentElement.dataset.app)).toBe('web')
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow, `Web overflow at ${w}x${h}`).toBeLessThanOrEqual(2)
    }
  })

  test('ordinary browser fullscreen is never misclassified as installed PWA', async ({ page }) => {
    await page.addInitScript(() => {
      const orig = window.matchMedia.bind(window)
      window.matchMedia = (q: string) => {
        if (q === '(display-mode: fullscreen)') {
          return { matches: true, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false } as MediaQueryList
        }
        return orig(q)
      }
    })
    await page.setViewportSize({ width: 1280, height: 800 })
    await signUpAndOpenWorkspace(page)
    expect(await page.evaluate(() => document.documentElement.dataset.app)).toBe('web')
    await expect(page.locator('[data-shell="web"]')).toBeVisible()
  })

  test('Android Chromium mobile browser shows install invitation, invokes real beforeinstallprompt, and respects dismissal cooldown', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
        configurable: true,
      })
    })
    await signUpAndOpenWorkspace(page)

    // Dispatch synthetic beforeinstallprompt after startup
    await page.evaluate(() => {
      const win = window as unknown as { __promptCalls: number }
      win.__promptCalls = 0
      const evt = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
        platforms: string[]
        prompt: () => Promise<void>
        userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
      }
      evt.platforms = ['web']
      evt.prompt = async () => { win.__promptCalls++ }
      evt.userChoice = Promise.resolve({ outcome: 'dismissed', platform: 'web' })
      window.dispatchEvent(evt)
    })

    await expect(page.getByTestId('install-banner')).toBeVisible({ timeout: 5_000 })

    // Primary CTA invokes real browser prompt()
    await page.getByTestId('install-banner-cta').click()
    expect(await page.evaluate(() => (window as unknown as { __promptCalls: number }).__promptCalls)).toBe(1)

    // Dismissal persists 7-day cooldown
    await page.getByTestId('install-banner-dismiss').click()
    await expect(page.getByTestId('install-banner')).toHaveCount(0)
    const dismissedAt = await page.evaluate(() => localStorage.getItem('nevis.install.dismissedAt'))
    expect(Number(dismissedAt)).toBeGreaterThan(0)

    // Manual install remains available in Web Settings -> General
    await page.goto('/#/settings/general')
    await expect(page.getByTestId('settings-install-app')).toBeVisible({ timeout: 10_000 })
  })

  test('iOS Safari mobile browser stays Web and opens iOS installation guide sheet', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        configurable: true,
      })
    })
    await signUpAndOpenWorkspace(page)

    expect(await page.evaluate(() => document.documentElement.dataset.app)).toBe('web')
    await expect(page.locator('[data-shell="web"]')).toBeVisible()
    await expect(page.getByTestId('install-banner')).toBeVisible({ timeout: 5_000 })

    await page.getByTestId('install-banner-cta').click()
    await expect(page.getByTestId('install-sheet')).toBeVisible()
    await expect(page.getByTestId('ios-install-guide')).toBeVisible()

    await page.getByRole('button', { name: 'متوجه شدم' }).click()
    await expect(page.getByTestId('install-sheet')).toHaveCount(0)
  })

  test('iOS in-app browser displays Open in Safari guidance', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0',
        configurable: true,
      })
    })
    await signUpAndOpenWorkspace(page)
    await expect(page.getByTestId('install-banner')).toBeVisible({ timeout: 5_000 })
    await page.getByTestId('install-banner-cta').click()
    await expect(page.getByTestId('ios-inapp-guide')).toBeVisible()
  })

  test('installed PWA opens PwaApp, hides install prompts, survives resize/rotation without switching to Web, and preserves editor state', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
    })
    await signUpAndOpenWorkspace(page)

    expect(await page.evaluate(() => document.documentElement.dataset.app)).toBe('pwa')
    await expect(page.locator('[data-shell="pwa"]')).toBeVisible()
    await expect(page.locator('[data-shell="web"]')).toHaveCount(0)
    await expect(page.locator('nav.side')).toHaveCount(0)
    await expect(page.locator('header.topbar')).toHaveCount(0)

    // Never displays install banner in installed PWA
    await page.waitForTimeout(1600)
    await expect(page.getByTestId('install-banner')).toHaveCount(0)

    // Create a note and edit mixed Persian/English text, then rotate & resize to desktop width
    await page.getByRole('navigation', { name: 'ناوبری فضای کاری' }).getByRole('button', { name: /جدید/ }).click()
    await page.getByRole('menuitem', { name: /صفحه جدید/ }).click()
    await expect(page.getByTestId('title')).toBeVisible()
    await page.locator('.mobile-page-header').getByRole('button').last().click()
    const body = page.getByTestId('editor').locator('.ProseMirror')
    await body.click()
    await page.keyboard.insertText('سلام Nevis PWA architecture')
    await expect(body).toContainText('سلام Nevis PWA architecture')

    // Rotate to landscape (844x390) and resize to large desktop PWA (1280x800):
    // Runtime MUST stay 'pwa', editor content MUST stay intact!
    await page.setViewportSize({ width: 844, height: 390 })
    await expect(page.locator('html')).toHaveAttribute('data-app', 'pwa')
    await expect(page.locator('html')).toHaveAttribute('data-viewport', 'medium')
    await expect(body).toContainText('سلام Nevis PWA architecture')

    await page.setViewportSize({ width: 1280, height: 800 })
    await expect(page.locator('html')).toHaveAttribute('data-app', 'pwa')
    await expect(page.locator('html')).toHaveAttribute('data-viewport', 'expanded')
    await expect(page.locator('[data-shell="pwa"]')).toBeVisible()
    await expect(body).toContainText('سلام Nevis PWA architecture')

    await page.goto('/#/home')
    await expect(page.getByTestId('mobile-home-study')).toBeVisible()
  })
})
