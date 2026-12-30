import { expect, test, type Browser, type Page } from '@playwright/test'

const PW = 'correct horse battery'

// Valid 4x2 PNG image (base64) for cover upload tests
const TINY_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAYAAAB/qH1jAAAAEklEQVR4nGNwq7jzHxkzoAsAAFc9FMkdkInVAAAAAElFTkSuQmCC',
  'base64',
)

async function createPwaUser(browser: Browser, viewport = { width: 440, height: 956 }, opts: { lang?: 'en' | 'fa'; theme?: 'light' | 'dark' } = {}) {
  const browserName = browser.browserType().name()
  const lang = opts.lang ?? 'en'
  const theme = opts.theme ?? 'dark'
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: viewport.width === 440 ? 3 : 2,
    hasTouch: true,
    isMobile: browserName === 'chromium' ? true : undefined,
    storageState: {
      cookies: [],
      origins: [{ origin: 'http://localhost:5174', localStorage: [{ name: 'nevis.device', value: JSON.stringify({ lang, theme }) }] }],
    },
  })
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
  })
  const page = await ctx.newPage()
  const username = `ic${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  await page.goto('/')
  await page.getByRole('button', { name: lang === 'fa' ? 'حساب ندارم' : 'I have no account' }).click()
  await page.locator('input[name=username]').fill(username)
  await page.locator('input[name=password]').fill(PW)
  await page.getByTestId('auth-submit').click()
  await expect(page.getByTestId('recovery')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('ws-new').click()
  await expect(page.getByTestId('mobile-home-study')).toBeVisible({ timeout: 20_000 })
  return { ctx, page, username }
}

async function createWebUser(browser: Browser, loginAs?: { username: string }) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState: {
      cookies: [],
      origins: [{ origin: 'http://localhost:5174', localStorage: [{ name: 'nevis.device', value: JSON.stringify({ lang: 'en', theme: 'light' }) }] }],
    },
  })
  const page = await ctx.newPage()
  const username = loginAs?.username ?? `icw${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  await page.goto('/')
  if (!loginAs) {
    await page.getByRole('button', { name: 'I have no account' }).click()
  }
  await page.locator('input[name=username]').fill(username)
  await page.locator('input[name=password]').fill(PW)
  await page.getByTestId('auth-submit').click()
  if (!loginAs) {
    await expect(page.getByTestId('recovery')).toBeVisible({ timeout: 30_000 })
    await page.getByTestId('ws-new').click()
  } else {
    await expect(page.getByTestId('ws-list')).toBeVisible({ timeout: 25_000 })
    await page.getByTestId('ws-list').locator('li').first().getByRole('button').last().click()
  }
  await expect(page.getByTestId('new-menu')).toBeVisible({ timeout: 20_000 })
  return { ctx, page, username }
}

async function createPwaPage(page: Page, title: string) {
  await page.goto('/#/home')
  await page.locator('.mhs-dock .mhs-primary').click()
  await page.getByRole('menuitem', { name: /New page/ }).click()
  await expect(page.getByTestId('title')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('[data-testid="editor"] .ProseMirror')).toBeVisible({ timeout: 15_000 })
  await page.locator('.mobile-page-header .ios-edit-pill').click()
  await page.getByTestId('title').fill(title)
  await expect.poll(() => new URL(page.url()).hash).toMatch(/^#\/page\//)
  return new URL(page.url()).hash.replace('#/page/', '')
}

test.describe('Page Icon & Cover Redesign, Keyboard Safety, Reposition & Sync', () => {
  test.setTimeout(120_000)

  test('PWA (440x956): redesigned Icon Picker, keyboard dismissal, search keyboard, explicit colors, Cover Gallery/Colors/Upload/Reposition, and 10x stress cycle', async ({ browser }) => {
    const { ctx, page } = await createPwaUser(browser, { width: 440, height: 956 }, { lang: 'en', theme: 'dark' })
    const pageErrors: string[] = []
    const unexpectedErrors: string[] = []
    const unexpected404s: string[] = []
    page.on('pageerror', err => pageErrors.push(String(err)))
    page.on('response', res => {
      if (res.status() === 404) {
        const req = res.request()
        // BlobSync probes new attachments with HEAD /blobs/<hash> before uploading (expected 404)
        if (!(req.method() === 'HEAD' && req.url().includes('/blobs/'))) {
          unexpected404s.push(`${req.method()} ${res.url()}`)
        }
      }
    })
    page.on('console', msg => {
      if (msg.type() === 'error') {
        const txt = msg.text()
        if (!txt.includes('status of 404')) unexpectedErrors.push(txt)
      }
    })

    const pageId = await createPwaPage(page, 'Icon & Cover Stress Note')
    const body = page.locator('[data-testid="editor"] .ProseMirror')
    await body.click()
    await page.keyboard.type('First paragraph with active cursor.')

    // 1. Open Icon Picker from focused editor paragraph:
    //    - editor & title lose focus (keyboard dismissed)
    //    - search input is NOT auto-focused
    //    - formatting toolbar hides
    //    - sheet fills mobile width cleanly with max height <= 82% viewport and no horizontal overflow
    await expect(body).toBeFocused()
    await page.getByTestId('add-icon').click()
    await expect(page.getByTestId('icon-picker')).toBeVisible()
    const iconOpenDiag = await page.evaluate(() => {
      const active = document.activeElement
      const sheet = document.querySelector('.ios-sheet')?.getBoundingClientRect()
      return {
        editorFocused: Boolean(active?.closest('.ProseMirror')),
        titleFocused: Boolean(active?.classList.contains('pg-title')),
        searchAutoFocused: active?.getAttribute('data-testid') === 'icon-picker-search',
        toolbarVisible: document.querySelectorAll('.mobile-block-wrap').length,
        sheetWidth: sheet?.width ?? 0,
        sheetHeight: sheet?.height ?? 0,
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
      }
    })
    expect(iconOpenDiag.editorFocused).toBe(false)
    expect(iconOpenDiag.titleFocused).toBe(false)
    expect(iconOpenDiag.searchAutoFocused).toBe(false)
    expect(iconOpenDiag.toolbarVisible).toBe(0)
    expect(iconOpenDiag.sheetWidth).toBeGreaterThanOrEqual(420)
    expect(iconOpenDiag.sheetHeight).toBeLessThanOrEqual(956 * 0.82 + 2)
    expect(iconOpenDiag.overflowX).toBe(false)

    // 2. Tap search explicitly -> focus search -> type Persian/English -> dismiss keyboard with Done -> query preserved & picker stays open
    const search = page.getByTestId('icon-picker-search')
    await search.click()
    await expect(search).toBeFocused()
    await search.fill('rocket')
    await expect(page.locator('[data-icon-name="rocket"]')).toBeVisible()
    await page.getByTestId('icon-search-done').click()
    await expect(search).not.toBeFocused()
    await expect(page.getByTestId('icon-picker')).toBeVisible()
    await expect(search).toHaveValue('rocket')

    // 3. Pick explicit red color (#ef4444) and select rocket icon -> applies without reopening keyboard
    await page.locator('[data-color-id="red"]').click()
    await page.locator('[data-icon-name="rocket"]').click()
    await expect(page.getByTestId('icon-picker')).toHaveCount(0)
    await expect(page.getByTestId('page-icon')).toBeVisible()
    await expect(body).not.toBeFocused()
    await expect(page.getByTestId('title')).not.toBeFocused()

    // Reopen Icon Picker -> Recently used appears, rocket is selected, switch to Emoji tab and pick ZWJ/selector emoji
    await page.getByTestId('page-icon').click()
    await expect(page.getByTestId('icon-picker')).toBeVisible()
    await expect(page.getByTestId('icon-recent-section')).toBeVisible()
    await expect(page.locator('[data-icon-name="rocket"]')).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('icon-tab-emoji').click()
    await page.locator('[data-emoji="⚙️"]').click()
    await expect(page.getByTestId('page-icon')).toContainText('⚙️')

    // Switch back to colored rocket icon so we verify explicit color preservation in Pages list
    await page.getByTestId('page-icon').click()
    await page.getByTestId('icon-tab-icons').click()
    await page.locator('[data-color-id="red"]').click()
    await page.locator('[data-icon-name="rocket"]').click()
    await expect(page.getByTestId('page-icon')).toHaveAttribute('data-icon-color', 'explicit')

    // 4. Open Cover Picker from focused page title -> keyboard dismissed, wide landscape thumbnails (width > height), no visible raw color inputs
    await page.getByTestId('title').focus()
    await expect(page.getByTestId('title')).toBeFocused()
    await page.getByTestId('add-cover').click()
    await expect(page.getByTestId('cover-picker')).toBeVisible()
    await expect(page.getByTestId('title')).not.toBeFocused()
    const thumbBox = (await page.locator('.cover-gallery-grid .cover-thumb').first().boundingBox())!
    expect(thumbBox.width).toBeGreaterThan(thumbBox.height * 1.6)

    // Switch to Colors tab -> verify no unstyled visible color input, apply custom gradient
    await page.getByTestId('cover-tab-colors').click()
    await expect(page.getByTestId('cover-colors-panel')).toBeVisible()
    const rawVisibleColorInputs = await page.evaluate(() =>
      [...document.querySelectorAll('.cover-pop input[type="color"]')].filter(el => getComputedStyle(el).opacity !== '0').length,
    )
    expect(rawVisibleColorInputs).toBe(0)
    await page.getByTestId('cover-apply-gradient').click()
    await expect(page.getByTestId('cover-picker')).toHaveCount(0)
    await expect(page.getByTestId('page-cover')).toBeVisible()

    // Verify icon does NOT overlap title when both cover and icon exist
    const headerGeom = await page.evaluate(() => {
      const icon = document.querySelector('[data-testid="page-icon"]')?.getBoundingClientRect()
      const title = document.querySelector('[data-testid="title"]')?.getBoundingClientRect()
      return { iconBottom: icon?.bottom ?? 0, titleTop: title?.top ?? 0 }
    })
    expect(headerGeom.iconBottom).toBeLessThanOrEqual(headerGeom.titleTop + 2)

    // 5. Upload an image cover via compact mobile Cover menu -> Change cover -> Upload tab -> real PNG file
    await page.getByTestId('cover-mobile-menu').click()
    await page.getByRole('menuitem', { name: 'Change cover' }).click()
    await expect(page.getByTestId('cover-picker')).toBeVisible()
    await page.getByTestId('cover-tab-upload').click()

    // First verify unsupported file shows error without removing existing cover
    const [badChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByTestId('cover-upload-btn').click(),
    ])
    await badChooser.setFiles({ name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') })
    await expect(page.getByTestId('cover-upload-err')).toBeVisible()
    await expect(page.getByTestId('page-cover')).toBeVisible()

    // Now upload a valid PNG -> renders decoded <img> cover with non-zero dimensions
    const [goodChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByTestId('cover-upload-btn').click(),
    ])
    await goodChooser.setFiles({ name: 'cover.png', mimeType: 'image/png', buffer: TINY_PNG_BYTES })
    await expect(page.getByTestId('cover-picker')).toHaveCount(0)
    await expect(page.locator('[data-testid="page-cover"] img.cover-img')).toBeVisible({ timeout: 10_000 })
    const decodedDims = await page.locator('[data-testid="page-cover"] img.cover-img').evaluate((img: HTMLImageElement) => ({
      complete: img.complete,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
    }))
    expect(decodedDims.complete).toBe(true)
    expect(decodedDims.naturalWidth).toBeGreaterThan(0)
    expect(decodedDims.naturalHeight).toBeGreaterThan(0)

    // 6. Reposition uploaded image cover -> drag -> Save -> persists across reload!
    await page.getByTestId('cover-mobile-menu').click()
    await page.getByRole('menuitem', { name: 'Reposition' }).click()
    await expect(page.getByTestId('cover-reposition-bar')).toBeVisible()
    const coverBox = (await page.getByTestId('page-cover').boundingBox())!
    await page.mouse.move(coverBox.x + coverBox.width / 2, coverBox.y + coverBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(coverBox.x + coverBox.width / 2 - 40, coverBox.y + coverBox.height / 2 - 45, { steps: 5 })
    await page.mouse.up()
    await page.getByTestId('cover-reposition-save').click()
    await expect(page.getByTestId('cover-reposition-bar')).toHaveCount(0)
    await expect.poll(() => page.locator('[data-testid="page-cover"] img.cover-img').evaluate(el => getComputedStyle(el).objectPosition)).not.toBe('50% 50%')
    const savedObjPos = await page.locator('[data-testid="page-cover"] img.cover-img').evaluate(el => getComputedStyle(el).objectPosition)
    await page.waitForTimeout(300)

    // Reload and verify icon, image cover, AND focal position all persisted!
    await page.locator('.mobile-page-header .ios-done-pill').click()
    // Verify Reader Mode blocks icon/cover mutation controls
    await expect(page.getByTestId('cover-mobile-menu')).toHaveCount(0)
    await expect(page.getByTestId('page-icon')).toBeDisabled()
    await expect(page.getByTestId('icon-picker')).toHaveCount(0)

    await page.reload()
    await expect(page.getByTestId('page-icon')).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('[data-testid="page-cover"] img.cover-img')).toBeVisible({ timeout: 15_000 })
    const reloadedObjPos = await page.locator('[data-testid="page-cover"] img.cover-img').evaluate(el => getComputedStyle(el).objectPosition)
    expect(reloadedObjPos).toBe(savedObjPos)

    // 7. Verify explicit red icon color is preserved in Pages list with ZERO nested icon background
    await page.goto('/#/all')
    await expect(page.getByTestId('all-pages')).toBeVisible()
    const listCheck = await page.evaluate(() => {
      const tile = document.querySelector('.ios-page-row-ic .pg-ic.tile[data-icon-color="explicit"]') as HTMLElement | null
      return {
        found: Boolean(tile),
        color: tile ? getComputedStyle(tile).color : null,
        bg: tile ? getComputedStyle(tile).backgroundColor : null,
      }
    })
    expect(listCheck.found).toBe(true)
    expect(listCheck.color).toBe('rgb(239, 68, 68)')
    expect(listCheck.bg).toBe('rgba(0, 0, 0, 0)')

    // 8. 10x open/close stress cycle on both pickers
    await page.goto(`/#/page/${pageId}`)
    await expect(page.getByTestId('title')).toBeVisible()
    await page.locator('.mobile-page-header .ios-edit-pill').click()
    for (let i = 0; i < 10; i++) {
      await page.getByTestId('page-icon').click()
      await expect(page.getByTestId('icon-picker')).toBeVisible()
      await page.locator('.ios-sheet-head .ios-ds-icon-btn').click()
      await expect(page.getByTestId('icon-picker')).toHaveCount(0)

      await page.getByTestId('cover-mobile-menu').click()
      await page.getByRole('menuitem', { name: 'Change cover' }).click()
      await expect(page.getByTestId('cover-picker')).toBeVisible()
      await page.locator('.ios-sheet-head .ios-ds-icon-btn').click()
      await expect(page.getByTestId('cover-picker')).toHaveCount(0)
    }
    const postStress = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      sheets: document.querySelectorAll('.ios-sheet-backdrop').length,
      pinned: document.querySelector('.app[data-mobile-page]')?.hasAttribute('data-viewport-pinned') ?? false,
    }))
    expect(postStress.overflowX).toBe(false)
    expect(postStress.sheets).toBe(0)
    expect(postStress.pinned).toBe(false)
    expect(pageErrors).toEqual([])
    expect(unexpected404s).toEqual([])
    expect(unexpectedErrors).toEqual([])

    await ctx.close()
  })

  test('Desktop Web <-> Installed PWA synchronization: icon, explicit color, cover, offline edit reconnect, and removal sync across clients', async ({ browser }) => {
    const pwa = await createPwaUser(browser, { width: 390, height: 844 }, { lang: 'en', theme: 'light' })
    const web = await createWebUser(browser, { username: pwa.username })

    // Create page on Desktop Web, pick canonical colored icon + landscape cover
    await web.page.getByTestId('new-menu').click()
    await web.page.getByTestId('new-page').click()
    await expect(web.page.getByTestId('title')).toBeVisible({ timeout: 15_000 })
    await web.page.getByTestId('title').fill('Cross-Device Sync Note')
    await expect.poll(() => new URL(web.page.url()).hash).toMatch(/^#\/page\//)
    const pageId = new URL(web.page.url()).hash.replace('#/page/', '')

    await web.page.locator('.pg-head').hover()
    await web.page.getByTestId('add-icon').click()
    await expect(web.page.getByTestId('icon-picker')).toBeVisible()
    await web.page.locator('[data-color-id="indigo"]').click()
    await web.page.locator('[data-icon-name="star"]').click()
    await expect(web.page.getByTestId('page-icon')).toBeVisible()

    await web.page.locator('.pg-head').hover()
    await web.page.getByTestId('add-cover').click()
    await expect(web.page.getByTestId('cover-picker')).toBeVisible()
    await web.page.locator('[data-cover-group="vivid"]').click()
    await web.page.locator('[data-cover-id="aurora"]').click()
    await expect(web.page.getByTestId('page-cover')).toBeVisible()

    // Verify synced icon + cover appear on Installed PWA
    await pwa.page.goto(`/#/page/${pageId}`)
    await expect(pwa.page.getByTestId('title')).toHaveValue('Cross-Device Sync Note', { timeout: 25_000 })
    await expect(pwa.page.getByTestId('page-icon')).toBeVisible({ timeout: 15_000 })
    await expect(pwa.page.getByTestId('page-icon')).toHaveAttribute('data-icon-color', 'explicit')
    await expect(pwa.page.getByTestId('page-cover')).toBeVisible({ timeout: 15_000 })

    // Offline icon selection on PWA -> persists locally -> reconnects and syncs to Desktop Web
    await pwa.page.locator('.mobile-page-header .ios-edit-pill').click()
    await pwa.ctx.setOffline(true)
    await pwa.page.getByTestId('page-icon').click()
    await pwa.page.getByTestId('icon-tab-emoji').click()
    await pwa.page.locator('[data-emoji="🔥"]').click()
    await expect(pwa.page.getByTestId('page-icon')).toContainText('🔥')
    await pwa.ctx.setOffline(false)
    await expect(web.page.getByTestId('page-icon')).toContainText('🔥', { timeout: 25_000 })

    // Remove icon on PWA and verify removal syncs back to Desktop Web
    await pwa.page.getByTestId('page-icon').click()
    await pwa.page.getByTestId('icon-picker-remove').click()
    await expect(pwa.page.getByTestId('page-icon')).toHaveCount(0)
    await expect(web.page.getByTestId('page-icon')).toHaveCount(0, { timeout: 20_000 })

    // Remove cover on Desktop Web and verify removal syncs to PWA
    await web.page.getByTestId('page-cover').hover()
    await web.page.locator('.cover-acts').getByRole('button', { name: 'Remove' }).click()
    await expect(web.page.getByTestId('page-cover')).toHaveCount(0)
    await expect(pwa.page.getByTestId('page-cover')).toHaveCount(0, { timeout: 20_000 })

    await web.ctx.close()
    await pwa.ctx.close()
  })

  test('Cover upload decodability validation: invalid PNG, truncated JPEG, empty file, unsupported image preserve existing cover, survive reload, never propagate broken cover to synced client, and allow valid retry', async ({ browser }) => {
    const pwa = await createPwaUser(browser, { width: 440, height: 956 }, { lang: 'en', theme: 'dark' })
    const web = await createWebUser(browser, { username: pwa.username })

    const pageId = await createPwaPage(pwa.page, 'Cover Validation Safety Note')

    // Select a valid gallery cover first and confirm it syncs to Desktop Web
    await pwa.page.getByTestId('add-cover').click()
    await expect(pwa.page.getByTestId('cover-picker')).toBeVisible()
    await pwa.page.locator('[data-cover-group="vivid"]').click()
    await pwa.page.locator('[data-cover-id="aurora"]').click()
    await expect(pwa.page.getByTestId('page-cover')).toHaveAttribute('data-cover-kind', 'gradient')

    await web.page.goto(`/#/page/${pageId}`)
    await expect(web.page.getByTestId('title')).toHaveValue('Cover Validation Safety Note', { timeout: 25_000 })
    await expect(web.page.getByTestId('page-cover')).toHaveAttribute('data-cover-kind', 'gradient', { timeout: 15_000 })

    // Open Cover Picker -> Upload tab
    await pwa.page.getByTestId('cover-mobile-menu').click()
    await pwa.page.getByRole('menuitem', { name: 'Change cover' }).click()
    await expect(pwa.page.getByTestId('cover-picker')).toBeVisible()
    await pwa.page.getByTestId('cover-tab-upload').click()

    // Helper to attempt an invalid upload and assert picker stays open, error shows, and valid gradient cover is untouched
    const expectRejectedUpload = async (file: { name: string; mimeType: string; buffer: Buffer }) => {
      const [chooser] = await Promise.all([
        pwa.page.waitForEvent('filechooser'),
        pwa.page.getByTestId('cover-upload-btn').click(),
      ])
      await chooser.setFiles(file)
      await expect(pwa.page.getByTestId('cover-upload-err')).toBeVisible({ timeout: 10_000 })
      await expect(pwa.page.getByTestId('cover-picker')).toBeVisible()
      await expect(pwa.page.getByTestId('page-cover')).toHaveAttribute('data-cover-kind', 'gradient')
      await expect(pwa.page.locator('[data-testid="page-cover"] img.cover-img')).toHaveCount(0)
    }

    // 1. Invalid PNG bytes with valid .png filename and image/png MIME type
    await expectRejectedUpload({
      name: 'invalid.png',
      mimeType: 'image/png',
      buffer: Buffer.from('not-actually-a-png-file-at-all'),
    })

    // 2. Truncated JPEG (valid SOI/APP0/SOF header bytes but truncated before EOI/valid image payload)
    await expectRejectedUpload({
      name: 'truncated.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x04]),
    })

    // 3. Empty file with valid PNG name and MIME
    await expectRejectedUpload({
      name: 'empty.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(0),
    })

    // 4. Unsupported image (invalid/unsupported HEIC payload & unsupported SVG disguised or MIME)
    await expectRejectedUpload({
      name: 'unsupported.heic',
      mimeType: 'image/heic',
      buffer: Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0x00, 0x00, 0x00, 0x00]),
    })
    await expectRejectedUpload({
      name: 'vector.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>'),
    })

    // 5. Verify failed replacements did NOT propagate broken cover metadata to synchronized Desktop Web client
    await pwa.page.waitForTimeout(800)
    await expect(web.page.getByTestId('page-cover')).toHaveAttribute('data-cover-kind', 'gradient')
    await expect(web.page.locator('[data-testid="page-cover"] img.cover-img')).toHaveCount(0)

    // 6. Close picker, reload PWA, and verify valid gradient cover is STILL preserved after reload
    await pwa.page.locator('.ios-sheet-head .ios-ds-icon-btn').click()
    await expect(pwa.page.getByTestId('cover-picker')).toHaveCount(0)
    await pwa.page.reload()
    await expect(pwa.page.getByTestId('page-cover')).toHaveAttribute('data-cover-kind', 'gradient', { timeout: 15_000 })
    await expect(pwa.page.locator('[data-testid="page-cover"] img.cover-img')).toHaveCount(0)

    // 7. Re-enter edit mode, fail once with invalid.png, then RETRY in the same open picker with a valid PNG
    await pwa.page.locator('.mobile-page-header .ios-edit-pill').click()
    await pwa.page.getByTestId('cover-mobile-menu').click()
    await pwa.page.getByRole('menuitem', { name: 'Change cover' }).click()
    await pwa.page.getByTestId('cover-tab-upload').click()
    await expectRejectedUpload({
      name: 'invalid-retry.png',
      mimeType: 'image/png',
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00]),
    })

    const [validChooser] = await Promise.all([
      pwa.page.waitForEvent('filechooser'),
      pwa.page.getByTestId('cover-upload-btn').click(),
    ])
    await validChooser.setFiles({ name: 'valid-retry.png', mimeType: 'image/png', buffer: TINY_PNG_BYTES })
    await expect(pwa.page.getByTestId('cover-picker')).toHaveCount(0)
    await expect(pwa.page.getByTestId('page-cover')).toHaveAttribute('data-cover-kind', 'image')
    const pwaImg = pwa.page.locator('[data-testid="page-cover"] img.cover-img')
    await expect(pwaImg).toBeVisible({ timeout: 10_000 })
    await expect.poll(() => pwaImg.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0 && el.naturalHeight > 0)).toBe(true)

    // Verify valid image cover syncs and decodes cleanly on Desktop Web too (non-zero naturalWidth/Height)
    const webImg = web.page.locator('[data-testid="page-cover"] img.cover-img')
    await expect(webImg).toBeVisible({ timeout: 25_000 })
    await expect.poll(() => webImg.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0 && el.naturalHeight > 0), { timeout: 15_000 }).toBe(true)

    // Reload PWA and confirm the valid replacement image STILL decodes cleanly
    await pwa.page.reload()
    const pwaReloadedImg = pwa.page.locator('[data-testid="page-cover"] img.cover-img')
    await expect(pwaReloadedImg).toBeVisible({ timeout: 15_000 })
    await expect.poll(() => pwaReloadedImg.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0 && el.naturalHeight > 0)).toBe(true)

    await web.ctx.close()
    await pwa.ctx.close()
  })
})
