import { expect, test, type Browser, type Page } from '@playwright/test'

const PW = 'correct horse battery'

async function registerWorkspace(page: Page, isPwa: boolean) {
  await page.goto('/')
  await page.getByRole('button', { name: 'I have no account' }).click()
  await page.locator('input[name=username]').fill(`ro${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`)
  await page.locator('input[name=password]').fill(PW)
  await page.getByTestId('auth-submit').click()
  await expect(page.getByTestId('recovery')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('ws-new').click()
  if (isPwa) {
    await expect(page.getByTestId('mobile-home-study')).toBeVisible({ timeout: 20_000 })
  } else {
    await expect(page.getByTestId('new-menu')).toBeVisible({ timeout: 20_000 })
  }
}

async function openPwaContext(browser: Browser) {
  const browserName = browser.browserType().name()
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: browserName === 'chromium' ? true : undefined,
    storageState: {
      cookies: [],
      origins: [{ origin: 'http://localhost:5174', localStorage: [{ name: 'nevis.device', value: JSON.stringify({ lang: 'en' }) }] }],
    },
  })
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
  })
  const page = await ctx.newPage()
  await registerWorkspace(page, true)
  return { ctx, page }
}

async function openWebContext(browser: Browser) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    storageState: {
      cookies: [],
      origins: [{ origin: 'http://localhost:5174', localStorage: [{ name: 'nevis.device', value: JSON.stringify({ lang: 'en' }) }] }],
    },
  })
  const page = await ctx.newPage()
  await registerWorkspace(page, false)
  return { ctx, page }
}

async function createNoteAndGetId(page: Page, isPwa: boolean, title: string): Promise<string> {
  const prevHash = new URL(page.url()).hash
  if (isPwa) {
    await page.goto('/#/home')
    await expect(page.locator('.mhs-dock .mhs-primary')).toBeVisible({ timeout: 15_000 })
    await page.locator('.mhs-dock .mhs-primary').click()
    await page.getByRole('menuitem', { name: /New page/ }).click()
    await expect.poll(() => new URL(page.url()).hash).toMatch(/^#\/page\//)
    await expect.poll(() => new URL(page.url()).hash).not.toBe(prevHash)
    await expect(page.getByTestId('title')).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('[data-testid="editor"] .ProseMirror')).toBeVisible({ timeout: 15_000 })
    await page.locator('.mobile-page-header .ios-edit-pill').click()
    await page.getByTestId('title').fill(title)
    await page.locator('.mobile-page-header .ios-done-pill').click()
  } else {
    await page.getByTestId('new-menu').click()
    await page.getByTestId('new-page').click()
    await expect.poll(() => new URL(page.url()).hash).toMatch(/^#\/page\//)
    await expect.poll(() => new URL(page.url()).hash).not.toBe(prevHash)
    await expect(page.getByTestId('title')).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('[data-testid="editor"] .ProseMirror')).toBeVisible({ timeout: 15_000 })
    await page.getByTestId('title').fill(title)
  }
  return new URL(page.url()).hash.replace('#/page/', '')
}

async function seedToggleAndNestedTasks(page: Page, targetId: string, targetTitle: string) {
  await page.evaluate(({ dstId, label }) => {
    const ed = (window as unknown as { __editor?: { commands: { setContent: (doc: unknown) => void } } }).__editor
    ed?.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'toggle',
          attrs: { open: true },
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Outer title ' },
                { type: 'pageLink', attrs: { dstId, label } },
                { type: 'text', text: ' and ' },
                {
                  type: 'text',
                  text: 'External Link',
                  marks: [{ type: 'link', attrs: { href: 'https://example.com/toggle-link' } }],
                },
              ],
            },
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'Outer toggle body' }],
            },
            {
              type: 'toggle',
              attrs: { open: false },
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Nested title text' }] },
                { type: 'paragraph', content: [{ type: 'text', text: 'Nested body text' }] },
              ],
            },
          ],
        },
        {
          type: 'taskList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: false },
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Parent task' }] },
                {
                  type: 'taskList',
                  content: [
                    {
                      type: 'taskItem',
                      attrs: { checked: false },
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Child task' }] }],
                    },
                  ],
                },
              ],
            },
            {
              type: 'taskItem',
              attrs: { checked: true },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Sibling task' }] }],
            },
          ],
        },
      ],
    })
  }, { dstId: targetId, label: targetTitle })
}

async function verifyToggleAndTaskInteractions(page: Page, targetId: string, hostId: string) {
  const outerToggle = page.locator('[data-testid="editor"] .tiptap > .toggle').first()
  const nestedToggle = outerToggle.locator('.toggle').first()
  await expect(outerToggle).toHaveClass(/\bopen\b/)
  await expect(nestedToggle).not.toHaveClass(/\bopen\b/)

  // 1. Ordinary hyperlink inside Toggle title must NOT collapse the Toggle and must NOT be intercepted
  await page.evaluate(() => {
    const w = window as unknown as { __linkClicks?: Array<{ href: string; defaultPrevented: boolean }> }
    w.__linkClicks = []
    window.addEventListener('click', ev => {
      const a = (ev.target as Element | null)?.closest('a[href]') as HTMLAnchorElement | null
      if (a && a.href.includes('example.com/toggle-link')) {
        w.__linkClicks!.push({ href: a.href, defaultPrevented: ev.defaultPrevented })
        ev.preventDefault()
      }
    })
  })
  await outerToggle.locator('a[href="https://example.com/toggle-link"]').click()
  await expect(outerToggle).toHaveClass(/\bopen\b/)
  const linkClicks = await page.evaluate(() => (window as unknown as { __linkClicks?: Array<{ href: string; defaultPrevented: boolean }> }).__linkClicks ?? [])
  expect(linkClicks).toHaveLength(1)
  expect(linkClicks[0]!.defaultPrevented).toBe(false)

  // 2. Normal Toggle expand/collapse via dedicated button (zero duplicate execution)
  await outerToggle.locator(':scope > .toggle-btn').click()
  await expect(outerToggle).not.toHaveClass(/\bopen\b/)
  await outerToggle.locator(':scope > .toggle-btn').click()
  await expect(outerToggle).toHaveClass(/\bopen\b/)

  // 3. Normal Toggle expand/collapse via non-interactive title text
  const titlePara = outerToggle.locator(':scope > .toggle-body > :first-child')
  await titlePara.click({ position: { x: 10, y: 10 } })
  await expect(outerToggle).not.toHaveClass(/\bopen\b/)
  await titlePara.click({ position: { x: 10, y: 10 } })
  await expect(outerToggle).toHaveClass(/\bopen\b/)

  // 4. Nested Toggle expands/collapses independently without toggling outer Toggle
  await nestedToggle.locator(':scope > .toggle-btn').click()
  await expect(nestedToggle).toHaveClass(/\bopen\b/)
  await expect(outerToggle).toHaveClass(/\bopen\b/)
  await nestedToggle.locator(':scope > .toggle-body > :first-child').click({ position: { x: 10, y: 10 } })
  await expect(nestedToggle).not.toHaveClass(/\bopen\b/)
  await expect(outerToggle).toHaveClass(/\bopen\b/)

  // 5. Nested task checkboxes mutate ONLY the intended task
  const parentItem = page.locator('[data-testid="editor"] .tiptap > ul[data-type="taskList"] > li').nth(0)
  const siblingItem = page.locator('[data-testid="editor"] .tiptap > ul[data-type="taskList"] > li').nth(1)
  const childItem = parentItem.locator(':scope > div > ul[data-type="taskList"] > li').nth(0)

  await expect(parentItem).toHaveAttribute('data-checked', 'false')
  await expect(childItem).toHaveAttribute('data-checked', 'false')
  await expect(siblingItem).toHaveAttribute('data-checked', 'true')

  // Toggle child only -> parent & sibling stay unchanged
  await childItem.locator(':scope > label input[type="checkbox"]').click()
  await expect(childItem).toHaveAttribute('data-checked', 'true')
  await expect(parentItem).toHaveAttribute('data-checked', 'false')
  await expect(siblingItem).toHaveAttribute('data-checked', 'true')

  // Toggle parent only -> child stays true, sibling stays true
  await parentItem.locator(':scope > label').click()
  await expect(parentItem).toHaveAttribute('data-checked', 'true')
  await expect(childItem).toHaveAttribute('data-checked', 'true')
  await expect(siblingItem).toHaveAttribute('data-checked', 'true')

  // Toggle sibling only -> parent & child stay true
  await siblingItem.locator(':scope > label input[type="checkbox"]').click()
  await expect(siblingItem).toHaveAttribute('data-checked', 'false')
  await expect(parentItem).toHaveAttribute('data-checked', 'true')
  await expect(childItem).toHaveAttribute('data-checked', 'true')

  // 6. Page link inside Toggle title opens the linked document instead of collapsing Toggle
  await outerToggle.locator('.page-link').click()
  await expect.poll(() => new URL(page.url()).hash, { timeout: 5_000 }).toBe(`#/page/${targetId}`)

  // 7. Reopen host page and verify checkbox persistence
  await page.goto(`/#/page/${hostId}`)
  await expect(page.getByTestId('title')).toBeVisible({ timeout: 15_000 })
  const reopenedParent = page.locator('[data-testid="editor"] .tiptap > ul[data-type="taskList"] > li').nth(0)
  const reopenedSibling = page.locator('[data-testid="editor"] .tiptap > ul[data-type="taskList"] > li').nth(1)
  const reopenedChild = reopenedParent.locator(':scope > div > ul[data-type="taskList"] > li').nth(0)
  await expect(reopenedParent).toHaveAttribute('data-checked', 'true')
  await expect(reopenedChild).toHaveAttribute('data-checked', 'true')
  await expect(reopenedSibling).toHaveAttribute('data-checked', 'false')
}

test.describe('Read-only editor interactions (Toggle links & nested tasks)', () => {
  test.setTimeout(90_000)

  test('installed PWA: page links & ordinary links in Toggle titles navigate cleanly while Toggle and nested task checkboxes work and persist', async ({ browser }) => {
    const { ctx, page } = await openPwaContext(browser)

    const targetId = await createNoteAndGetId(page, true, 'PWA Target Note')
    const hostId = await createNoteAndGetId(page, true, 'PWA Host Note')

    await page.locator('.mobile-page-header .ios-edit-pill').click()
    await seedToggleAndNestedTasks(page, targetId, 'PWA Target Note')
    await page.locator('.mobile-page-header .ios-done-pill').click()

    // Verify in default PWA reading mode (!editing)
    await verifyToggleAndTaskInteractions(page, targetId, hostId)

    // Also verify page link inside Toggle title in explicit PWA Reader Mode
    await page.evaluate(() => window.dispatchEvent(new Event('toggle-reader')))
    await expect(page.getByTestId('leave-reader')).toBeVisible()
    const outerToggle = page.locator('[data-testid="editor"] .tiptap > .toggle').first()
    await expect(outerToggle).toHaveClass(/\bopen\b/)
    await outerToggle.locator('.page-link').click()
    await expect.poll(() => new URL(page.url()).hash, { timeout: 5_000 }).toBe(`#/page/${targetId}`)

    await ctx.close()
  })

  test('desktop Web Reader Mode: page links & ordinary links in Toggle titles navigate cleanly while Toggle and nested task checkboxes work and persist', async ({ browser }) => {
    const { ctx, page } = await openWebContext(browser)

    const targetId = await createNoteAndGetId(page, false, 'Web Target Note')
    const hostId = await createNoteAndGetId(page, false, 'Web Host Note')

    await seedToggleAndNestedTasks(page, targetId, 'Web Target Note')
    await page.waitForTimeout(450)

    // Enter desktop Web Reader Mode
    await page.evaluate(() => window.dispatchEvent(new Event('toggle-reader')))
    await expect(page.locator('[data-testid="editor"] .ProseMirror')).toHaveAttribute('contenteditable', 'false')

    await verifyToggleAndTaskInteractions(page, targetId, hostId)

    await ctx.close()
  })
})
