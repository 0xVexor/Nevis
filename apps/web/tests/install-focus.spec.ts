import { expect, test, type Page } from '@playwright/test'

const IOS_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

const ANDROID_CHROME_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'

async function setupMobileBrowser(page: Page, ua = IOS_SAFARI_UA) {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript((userAgent: string) => {
    Object.defineProperty(navigator, 'userAgent', { value: userAgent, configurable: true })
  }, ua)
}

async function activeFocusInfo(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    const banner = document.querySelector('[data-testid="install-banner"]')
    const sheet = document.querySelector('[data-testid="install-sheet"]')
    const root = document.getElementById('root')
    return {
      tag: el?.tagName ?? null,
      name: el?.getAttribute('name') ?? null,
      testId: el?.getAttribute('data-testid') ?? null,
      ariaLabel: el?.getAttribute('aria-label') ?? null,
      text: el?.textContent?.trim() ?? null,
      inBanner: Boolean(el && banner && banner.contains(el)),
      inSheet: Boolean(el && sheet && sheet.contains(el)),
      inRoot: Boolean(el && root && root.contains(el)),
      rootInert: Boolean(root && (root as HTMLElement).inert),
      rootAriaHidden: root?.getAttribute('aria-hidden') ?? null,
      bannerInert: Boolean(banner && (banner as HTMLElement).inert),
    }
  })
}

async function signUpAndOpenWorkspace(page: Page) {
  await page.getByRole('button', { name: 'حساب ندارم' }).click()
  await page.locator('input[name=username]').fill(`foc${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`)
  await page.locator('input[name=password]').fill('correct horse battery')
  await page.getByTestId('auth-submit').click()
  await expect(page.getByTestId('recovery')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('ws-new').click()
  await expect(page.getByTestId('home')).toBeVisible({ timeout: 15_000 })
}

test.describe('Fullscreen installation dialog focus management', () => {
  test('traps initial focus, Tab, Shift+Tab, and programmatic focus inside install screen, handles nested instructions & Escape, and restores interaction cleanly', async ({ page }) => {
    await setupMobileBrowser(page, IOS_SAFARI_UA)
    await page.goto('/')

    // 1. Fullscreen installation screen appears for a fresh unauthenticated mobile browser.
    const banner = page.getByTestId('install-banner')
    await expect(banner).toBeVisible({ timeout: 5_000 })
    await expect(banner).toHaveAttribute('role', 'dialog')
    await expect(banner).toHaveAttribute('aria-modal', 'true')

    // Wait for underlying auth form to finish mounting behind the install screen so inputs exist in DOM.
    await expect(page.locator('input[name="username"]')).toBeAttached({ timeout: 10_000 })
    await expect(page.locator('input[name="password"]')).toBeAttached()

    // 2. Initial focus is inside the installation dialog and background #root is inert.
    await expect.poll(async () => (await activeFocusInfo(page)).inBanner).toBe(true)
    const initial = await activeFocusInfo(page)
    expect(initial.inRoot).toBe(false)
    expect(initial.rootInert).toBe(true)
    expect(initial.rootAriaHidden).toBe('true')

    // 3. Repeated Tab navigation cycles inside install-banner and NEVER focuses background controls.
    const seenForward = new Set<string>()
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab')
      const info = await activeFocusInfo(page)
      expect(info.inBanner, `Tab step ${i + 1} escaped banner to ${JSON.stringify(info)}`).toBe(true)
      expect(info.inRoot, `Tab step ${i + 1} reached #root (${JSON.stringify(info)})`).toBe(false)
      if (info.testId) seenForward.add(info.testId)
    }
    expect(seenForward.has('install-banner-cta')).toBe(true)
    expect(seenForward.has('install-banner-dismiss')).toBe(true)

    // 4. Repeated Shift+Tab navigation stays inside install-banner and NEVER focuses background controls.
    const seenBackward = new Set<string>()
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Shift+Tab')
      const info = await activeFocusInfo(page)
      expect(info.inBanner, `Shift+Tab step ${i + 1} escaped banner to ${JSON.stringify(info)}`).toBe(true)
      expect(info.inRoot, `Shift+Tab step ${i + 1} reached #root (${JSON.stringify(info)})`).toBe(false)
      if (info.testId) seenBackward.add(info.testId)
    }
    expect(seenBackward.has('install-banner-cta')).toBe(true)
    expect(seenBackward.has('install-banner-dismiss')).toBe(true)

    // 5 & 6. Background username, password, and submit controls cannot receive programmatic focus.
    await page.evaluate(() => {
      ;(document.querySelector('input[name="username"]') as HTMLElement | null)?.focus()
      ;(document.querySelector('input[name="password"]') as HTMLElement | null)?.focus()
      ;(document.querySelector('[data-testid="auth-submit"]') as HTMLElement | null)?.focus()
    })
    await expect.poll(async () => {
      const info = await activeFocusInfo(page)
      return info.inBanner && !info.inRoot
    }).toBe(true)

    // 7. Installation CTA is keyboard accessible via Enter and opens nested instructions sheet.
    // Move focus to install-banner-cta via Tab cycling (observable keyboard navigation).
    for (let i = 0; i < 4; i++) {
      const cur = await activeFocusInfo(page)
      if (cur.testId === 'install-banner-cta') break
      await page.keyboard.press('Tab')
    }
    expect((await activeFocusInfo(page)).testId).toBe('install-banner-cta')
    await page.keyboard.press('Enter')

    // 8. Nested InstallSheet traps initial focus, Tab, Shift+Tab, and programmatic focus.
    const sheet = page.getByTestId('install-sheet')
    await expect(sheet).toBeVisible()
    await expect.poll(async () => (await activeFocusInfo(page)).inSheet).toBe(true)
    const sheetInit = await activeFocusInfo(page)
    expect(sheetInit.bannerInert).toBe(true)
    expect(sheetInit.rootInert).toBe(true)

    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab')
      const info = await activeFocusInfo(page)
      expect(info.inSheet, `Sheet Tab step ${i + 1} escaped to ${JSON.stringify(info)}`).toBe(true)
    }
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Shift+Tab')
      const info = await activeFocusInfo(page)
      expect(info.inSheet, `Sheet Shift+Tab step ${i + 1} escaped to ${JSON.stringify(info)}`).toBe(true)
    }

    // Programmatic focus attempts to parent banner or background root stay contained in sheet.
    await page.evaluate(() => {
      ;(document.querySelector('[data-testid="install-banner-dismiss"]') as HTMLElement | null)?.focus()
      ;(document.querySelector('input[name="username"]') as HTMLElement | null)?.focus()
    })
    await expect.poll(async () => (await activeFocusInfo(page)).inSheet).toBe(true)

    // 9. Pressing Escape closes ONLY the nested sheet and restores focus to parent CTA inside install-banner.
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    await expect(banner).toBeVisible()
    await expect.poll(async () => {
      const info = await activeFocusInfo(page)
      return info.inBanner && info.testId === 'install-banner-cta' && !info.bannerInert && info.rootInert
    }).toBe(true)

    // 10 & 11. Pressing Escape on install-banner dismisses it, restores #root interaction, and does NOT auto-focus auth inputs.
    await page.keyboard.press('Escape')
    await expect(banner).toHaveCount(0)
    const afterDismiss = await activeFocusInfo(page)
    expect(afterDismiss.rootInert).toBe(false)
    expect(afterDismiss.rootAriaHidden).toBeNull()
    expect(afterDismiss.tag).not.toBe('INPUT')
    expect(afterDismiss.tag).not.toBe('TEXTAREA')

    // Underlying auth form is now fully interactive and focusable.
    const userInput = page.locator('input[name="username"]')
    await userInput.click()
    await userInput.fill('focus_ok')
    await expect(userInput).toHaveValue('focus_ok')
    const afterFocus = await activeFocusInfo(page)
    expect(afterFocus.name).toBe('username')
    expect(afterFocus.inRoot).toBe(true)
  })

  test('reopening and closing install dialogs across Web Settings and Android native prompt never leaks inert state or listeners', async ({ page }) => {
    await setupMobileBrowser(page, ANDROID_CHROME_UA)
    await page.goto('/')

    const banner = page.getByTestId('install-banner')
    await expect(banner).toBeVisible({ timeout: 5_000 })
    await expect.poll(async () => (await activeFocusInfo(page)).inBanner).toBe(true)

    // Dismiss via Continue in browser button.
    await page.getByTestId('install-banner-dismiss').click()
    await expect(banner).toHaveCount(0)
    expect((await activeFocusInfo(page)).rootInert).toBe(false)
    expect((await activeFocusInfo(page)).tag).not.toBe('INPUT')

    // Sign up and open Web workspace, then navigate to Web Settings -> General.
    await signUpAndOpenWorkspace(page)
    await page.goto('/#/settings/general')
    const settingsBtn = page.getByTestId('settings-install-app')
    await expect(settingsBtn).toBeVisible({ timeout: 10_000 })

    // 12. Repeatedly open & close InstallSheet from Web Settings: focus traps inside sheet, restores to settings button, and never leaves #root inert.
    for (let cycle = 0; cycle < 3; cycle++) {
      await settingsBtn.focus()
      await settingsBtn.click()
      const sheet = page.getByTestId('install-sheet')
      await expect(sheet).toBeVisible()
      await expect.poll(async () => (await activeFocusInfo(page)).inSheet).toBe(true)
      expect((await activeFocusInfo(page)).rootInert).toBe(true)

      await page.keyboard.press('Tab')
      expect((await activeFocusInfo(page)).inSheet).toBe(true)

      if (cycle % 2 === 0) {
        await page.keyboard.press('Escape')
      } else {
        await sheet.getByRole('button', { name: 'متوجه شدم' }).click()
      }
      await expect(sheet).toHaveCount(0)
      await expect.poll(async () => {
        const info = await activeFocusInfo(page)
        return !info.rootInert && info.rootAriaHidden === null && info.testId === 'settings-install-app'
      }).toBe(true)
    }

    // Verify native beforeinstallprompt CTA also remains keyboard accessible when invitation reopens after cooldown expires.
    await page.evaluate(() => {
      localStorage.setItem('nevis.install.dismissedAt', String(Date.now() - 8 * 24 * 60 * 60 * 1000))
      const win = window as unknown as { __prompted?: boolean; __resolveChoice?: (v: { outcome: 'dismissed'; platform: string }) => void }
      win.__prompted = false
      const evt = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
        platforms: string[]
        prompt: () => Promise<void>
        userChoice: Promise<{ outcome: 'dismissed'; platform: string }>
      }
      evt.platforms = ['web']
      evt.prompt = async () => { win.__prompted = true }
      evt.userChoice = new Promise(resolve => { win.__resolveChoice = resolve })
      window.dispatchEvent(evt)
    })

    await expect(banner).toBeVisible({ timeout: 5_000 })
    await expect.poll(async () => (await activeFocusInfo(page)).inBanner).toBe(true)
    for (let i = 0; i < 4; i++) {
      if ((await activeFocusInfo(page)).testId === 'install-banner-cta') break
      await page.keyboard.press('Tab')
    }
    await page.keyboard.press('Enter')
    expect(await page.evaluate(() => (window as unknown as { __prompted?: boolean }).__prompted)).toBe(true)

    await page.evaluate(() => (window as unknown as { __resolveChoice?: (v: { outcome: 'dismissed'; platform: string }) => void }).__resolveChoice?.({ outcome: 'dismissed', platform: 'web' }))
    await expect(banner).toHaveCount(0)
    expect((await activeFocusInfo(page)).rootInert).toBe(false)
  })

  test('installed standalone PWA does not activate installation focus management', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript((userAgent: string) => {
      Object.defineProperty(navigator, 'userAgent', { value: userAgent, configurable: true })
      Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
    }, IOS_SAFARI_UA)
    await page.goto('/')

    await expect(page.locator('input[name="username"]')).toBeVisible({ timeout: 10_000 })
    await expect(page.getByTestId('install-banner')).toHaveCount(0)
    const info = await activeFocusInfo(page)
    expect(info.rootInert).toBe(false)
    expect(info.rootAriaHidden).toBeNull()

    await page.locator('input[name="username"]').click()
    await page.locator('input[name="username"]').fill('pwa_user')
    await expect(page.locator('input[name="username"]')).toHaveValue('pwa_user')
  })

  test('desktop Web behavior remains completely unaffected', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')

    await expect(page.locator('input[name="username"]')).toBeVisible({ timeout: 10_000 })
    await expect(page.getByTestId('install-banner')).toHaveCount(0)
    const info = await activeFocusInfo(page)
    expect(info.rootInert).toBe(false)
    expect(info.rootAriaHidden).toBeNull()

    await page.locator('input[name="username"]').focus()
    expect((await activeFocusInfo(page)).name).toBe('username')
    await page.keyboard.press('Tab')
    expect((await activeFocusInfo(page)).name).toBe('password')
  })
})
