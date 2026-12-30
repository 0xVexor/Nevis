import { expect, test, type Page } from '@playwright/test'

async function signUpAndOpenWorkspace(page: Page, skipGoto = false) {
  if (!skipGoto) await page.goto('/')
  await page.getByRole('button', { name: 'حساب ندارم' }).click()
  await page.locator('input[name=username]').fill(`sep${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`)
  await page.locator('input[name=password]').fill('correct horse battery')
  await page.getByTestId('auth-submit').click()
  await expect(page.getByTestId('recovery')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('ws-new').click()
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 15_000 })
}

test.describe('Web vs Installed PWA architectural separation', () => {
  test('narrow browser stays Web across all breakpoints, has zero overflow, and isolates CSS from PWA', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await signUpAndOpenWorkspace(page)

    await expect(page.locator('html')).toHaveAttribute('data-app', 'web')
    await expect(page.locator('[data-shell="web"]')).toBeVisible()
    await expect(page.locator('[data-shell="pwa"]')).toHaveCount(0)
    await expect(page.locator('.ios-dock')).toHaveCount(0)
    // CSS isolation check: body must NOT receive PWA fixed-position page lock in Browser Web.
    const bodyPos = await page.evaluate(() => getComputedStyle(document.body).position)
    expect(bodyPos).not.toBe('fixed')

    for (const [w, h] of [[320, 568], [375, 667], [390, 844], [430, 932], [768, 1024], [820, 1180], [1024, 768], [1280, 800], [1440, 900]] as const) {
      await page.setViewportSize({ width: w, height: h })
      await expect(page.locator('html')).toHaveAttribute('data-app', 'web')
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
    await expect(page.locator('html')).toHaveAttribute('data-app', 'web')
    await expect(page.locator('[data-shell="web"]')).toBeVisible()
  })

  test('fresh unauthenticated mobile visitor sees full-screen install screen BEFORE login and can continue in browser with cooldown', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        configurable: true,
      })
    })
    await page.goto('/')
    // Available immediately BEFORE login as a full-screen installation experience
    const screen = page.getByTestId('install-banner')
    await expect(screen).toBeVisible({ timeout: 3_000 })
    await expect(screen).toHaveAttribute('data-install-fullscreen', 'true')
    const box = (await screen.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(388)
    expect(box.height).toBeGreaterThanOrEqual(840)

    // Tapping "Continue in browser" dismisses with 7-day cooldown and reveals the login form cleanly
    await page.getByTestId('install-banner-dismiss').click()
    await expect(screen).toHaveCount(0)
    await expect(page.getByTestId('auth-form')).toBeVisible()
    const dismissedAt = await page.evaluate(() => Number(localStorage.getItem('nevis.install.dismissedAt')))
    expect(dismissedAt).toBeGreaterThan(0)

    // Sensitive auth flow (forgot/recover) stays clean without re-showing installation
    await page.getByTestId('auth-forgot').click()
    await expect(screen).toHaveCount(0)
  })

  test('Android native prompt dismissal persists 7-day cooldown, blocks rapid double-clicks, and keeps Settings install available', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
        configurable: true,
      })
    })
    await page.goto('/')
    await expect(page.getByTestId('install-banner')).toBeVisible({ timeout: 5_000 })

    await page.evaluate(() => {
      const win = window as unknown as { __promptCalls: number; __resolveChoice?: (v: { outcome: 'accepted' | 'dismissed'; platform: string }) => void }
      win.__promptCalls = 0
      const evt = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
        platforms: string[]
        prompt: () => Promise<void>
        userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
      }
      evt.platforms = ['web']
      evt.prompt = async () => { win.__promptCalls++ }
      evt.userChoice = new Promise(resolve => { win.__resolveChoice = resolve })
      window.dispatchEvent(evt)
    })

    // Rapid double click must invoke prompt() at most once
    await page.getByTestId('install-banner-cta').click()
    await page.getByTestId('install-banner-cta').click({ force: true }).catch(() => undefined)
    expect(await page.evaluate(() => (window as unknown as { __promptCalls: number }).__promptCalls)).toBe(1)

    // User dismisses native browser prompt -> persists cooldown & reveals Web app
    await page.evaluate(() => (window as unknown as { __resolveChoice: (v: { outcome: 'dismissed'; platform: string }) => void }).__resolveChoice({ outcome: 'dismissed', platform: 'web' }))
    await expect(page.getByTestId('install-banner')).toHaveCount(0)
    const dismissedAt = await page.evaluate(() => Number(localStorage.getItem('nevis.install.dismissedAt')))
    expect(dismissedAt).toBeGreaterThan(0)

    // Sign up and enter Web workspace while cooldown stays respected
    await signUpAndOpenWorkspace(page)

    // Survives reload during cooldown
    await page.reload()
    await expect(page.getByTestId('home')).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(600)
    await expect(page.getByTestId('install-banner')).toHaveCount(0)

    // Manual install remains available in Web Settings -> General
    await page.goto('/#/settings/general')
    await expect(page.getByTestId('settings-install-app')).toBeVisible({ timeout: 10_000 })
  })

  test('Android appinstalled hides full-screen invite and removes manual install offer', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
        configurable: true,
      })
    })
    await page.goto('/')
    await expect(page.getByTestId('install-banner')).toBeVisible({ timeout: 4_000 })

    await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
    await expect(page.getByTestId('install-banner')).toHaveCount(0)
    await signUpAndOpenWorkspace(page, true)
    await page.goto('/#/settings/general')
    await expect(page.getByTestId('settings-install-app')).toHaveCount(0)
  })

  test('Android in-app WebView shows Open in Chrome guide instead of fake browser menu steps', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36 Instagram 330.0',
        configurable: true,
      })
    })
    await page.goto('/')
    await expect(page.getByTestId('install-banner')).toBeVisible({ timeout: 4_000 })
    await page.getByTestId('install-banner-cta').click()
    await expect(page.getByTestId('android-inapp-guide')).toBeVisible()
  })

  test('iOS Safari and iOS in-app browsers show appropriate guides and stay Web', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        configurable: true,
      })
    })
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('data-app', 'web')
    await expect(page.getByTestId('install-banner')).toBeVisible({ timeout: 5_000 })
    await page.getByTestId('install-banner-cta').click()
    await expect(page.getByTestId('ios-install-guide')).toBeVisible()
    await page.getByRole('button', { name: 'متوجه شدم' }).click()
    await expect(page.getByTestId('install-sheet')).toHaveCount(0)
    await page.getByTestId('install-banner-dismiss').click()
    await signUpAndOpenWorkspace(page)
    await expect(page.locator('html')).toHaveAttribute('data-app', 'web')
  })

  test('installed PWA opens PwaApp, hides install prompts, survives resize/rotation, and respects manual scroll + distant taps in editor', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
    })
    await signUpAndOpenWorkspace(page)

    await expect(page.locator('html')).toHaveAttribute('data-app', 'pwa')
    await expect(page.locator('[data-shell="pwa"]')).toBeVisible()
    await expect(page.locator('[data-shell="web"]')).toHaveCount(0)
    await expect(page.locator('nav.side')).toHaveCount(0)
    await expect(page.locator('header.topbar')).toHaveCount(0)
    await page.waitForTimeout(1200)
    await expect(page.getByTestId('install-banner')).toHaveCount(0)

    // Create a long note with mixed Persian/English paragraphs
    await page.getByRole('navigation', { name: 'ناوبری فضای کاری' }).getByRole('button', { name: /جدید/ }).click()
    await page.getByRole('menuitem', { name: /صفحه جدید/ }).click()
    await expect(page.getByTestId('title')).toBeVisible()
    await page.locator('.mobile-page-header').getByRole('button').last().click()
    const body = page.getByTestId('editor').locator('.ProseMirror')
    await body.click()
    await page.evaluate(() => {
      const ed = (window as unknown as { __editor?: { commands: { setContent: (html: string) => void } } }).__editor
      const paras = Array.from({ length: 35 }, (_, i) => `<p>پاراگراف شماره ${i + 1} — Nevis paragraph ${i + 1}</p>`).join('')
      ed?.commands.setContent(paras)
    })
    await expect(body).toContainText('پاراگراف شماره 35')

    // Focus bottom paragraph, then manually scroll to top and verify scroll is NOT snapped back after settle window (> 400ms)
    const scroller = page.locator('.app[data-mobile-page] .scroller')
    await body.locator('p').last().click()
    await page.waitForTimeout(450)
    const scrollAfterBottom = await scroller.evaluate(el => el.scrollTop)
    expect(scrollAfterBottom).toBeGreaterThan(100)

    await scroller.evaluate(el => { el.scrollTop = 0 })
    await scroller.dispatchEvent('wheel', { deltaY: -200 })
    await page.waitForTimeout(500)
    const scrollAfterManualUp = await scroller.evaluate(el => el.scrollTop)
    expect(scrollAfterManualUp).toBeLessThan(80)

    // Tap distant top paragraph -> caret moves to top paragraph and does NOT snap back to bottom
    await body.locator('p').first().click()
    await page.waitForTimeout(500)
    const scrollAfterTopTap = await scroller.evaluate(el => el.scrollTop)
    expect(scrollAfterTopTap).toBeLessThan(80)

    // Rotate (844x390) and resize to large installed desktop PWA (1280x800): runtime MUST stay 'pwa' and preserve text
    await page.setViewportSize({ width: 844, height: 390 })
    await expect(page.locator('html')).toHaveAttribute('data-app', 'pwa')
    await expect(page.locator('html')).toHaveAttribute('data-viewport', 'medium')
    await expect(body).toContainText('پاراگراف شماره 1')

    await page.setViewportSize({ width: 1280, height: 800 })
    await expect(page.locator('html')).toHaveAttribute('data-app', 'pwa')
    await expect(page.locator('html')).toHaveAttribute('data-viewport', 'expanded')
    await expect(page.locator('[data-shell="pwa"]')).toBeVisible()
    await expect(body).toContainText('پاراگراف شماره 35')
  })
})
