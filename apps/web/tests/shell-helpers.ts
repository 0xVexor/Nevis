import { expect, type Page } from '@playwright/test'

const textNode = (text: string, marks?: { type: string; attrs?: Record<string, unknown> }[]) => ({
  type: 'text',
  text,
  ...(marks ? { marks } : {}),
})
const p = (...c: (ReturnType<typeof textNode> | string | Record<string, unknown>)[]) => {
  const content = c.filter(x => x !== '').map(x => (typeof x === 'string' ? textNode(x) : x))
  return content.length ? { type: 'paragraph', content } : { type: 'paragraph' }
}
const li = (s: string) => ({ type: 'listItem', content: [p(s)] })
const cell = (s: string, header = false) => ({ type: header ? 'tableHeader' : 'tableCell', content: [p(s)] })

const ALL_BLOCKS_DOC = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [textNode('همهٔ بلوک‌ها')] },
    p(
      'متن فارسی با ',
      textNode('پررنگ', [{ type: 'bold' }]),
      ' و ',
      textNode('کج', [{ type: 'italic' }]),
      ' و ',
      textNode('خط‌خورده', [{ type: 'strike' }]),
      ' و ',
      textNode('زیرخط', [{ type: 'underline' }]),
      ' و ',
      textNode('کد', [{ type: 'code' }]),
      ' و ',
      textNode('پیوند', [{ type: 'link', attrs: { href: 'https://example.com' } }]),
      '. English text, mixed 123 ۱۲۳.',
    ),
    { type: 'paragraph', attrs: { dir: 'ltr' }, content: [textNode('A paragraph forced left-to-right.')] },
    { type: 'heading', attrs: { level: 2 }, content: [textNode('فهرست‌ها')] },
    { type: 'bulletList', content: [li('یک'), li('دو')] },
    { type: 'orderedList', content: [li('اول'), li('دوم')] },
    { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p('انجام شده')] }, { type: 'taskItem', content: [p('هنوز نه')] }] },
    { type: 'blockquote', content: [p('نقل قول')] },
    { type: 'heading', attrs: { level: 2 }, content: [textNode('کادر نکته و بازشو')] },
    { type: 'callout', attrs: { icon: 'bulb' }, content: [p('این یک کادر نکته است.')] },
    { type: 'toggle', attrs: { open: true }, content: [p('عنوان بازشو'), p('محتوای پنهان‌شدنی.')] },
    { type: 'heading', attrs: { level: 2 }, content: [textNode('چیدمان دو ستونه')] },
    { type: 'layoutGroup', content: [{ type: 'layoutColumn', content: [p('ستون یک')] }, { type: 'layoutColumn', content: [p('ستون دو')] }] },
    { type: 'heading', attrs: { level: 2 }, content: [textNode('جدول')] },
    { type: 'table', attrs: { dir: 'rtl' }, content: [{ type: 'tableRow', content: [cell('الف', true), cell('ب', true)] }, { type: 'tableRow', content: [cell('۱'), cell('۲')] }] },
    { type: 'heading', attrs: { level: 2 }, content: [textNode('فرمول و نمودار')] },
    { type: 'mathBlock', attrs: { latex: 'E = mc^2 \\quad \\int_0^1 x^2\\,dx = \\tfrac{1}{3}' } },
    p('فرمول درون‌خطی: ', { type: 'mathInline', attrs: { latex: 'a^2 + b^2 = c^2' } }, ' تمام.'),
    { type: 'mermaid', attrs: { code: 'graph TD\n  A[شروع] --> B{تصمیم}\n  B -->|بله| C[ادامه]\n  B -->|خیر| D[پایان]' } },
    { type: 'heading', attrs: { level: 2 }, content: [textNode('کد')] },
    { type: 'codeBlock', attrs: { language: 'typescript' }, content: [textNode('const greet = (name: string) => `سلام ${name}`\nconsole.log(greet("Nevis"))')] },
    { type: 'heading', attrs: { level: 2 }, content: [textNode('نقاشی و تصویر')] },
    { type: 'drawing', attrs: { scene: JSON.stringify({ type: 'excalidraw', version: 2, source: 'nevis', elements: [], appState: { viewBackgroundColor: '#ffffff' } }) } },
    { type: 'image', attrs: { src: '', alt: 'جای تصویر' } },
  ],
}

/** Creates something from the rail's "New" menu (or populates a test all-blocks page on demand). */
export async function createNew(page: Page, kind: 'new-page' | 'new-database' | 'new-all-blocks') {
  const before = await page.evaluate(() => location.hash)
  if (kind === 'new-all-blocks') {
    await page.getByTestId('new-menu').click()
    await page.getByTestId('new-page').click()
    await page.waitForFunction(h => location.hash !== h && location.hash.startsWith('#/page/'), before)
    await page.waitForFunction(() => !!(window as unknown as { __editor?: { isDestroyed?: boolean } }).__editor && !(window as unknown as { __editor: { isDestroyed?: boolean } }).__editor.isDestroyed)
    await page.evaluate(doc => {
      ;(window as unknown as { __editor: { commands: { setContent: (d: unknown) => void } } }).__editor.commands.setContent(doc)
    }, ALL_BLOCKS_DOC)
    const title = page.getByTestId('title')
    if (await title.isVisible()) await title.fill('همهٔ بلوک‌ها')
    return
  }
  await page.getByTestId('new-menu').click()
  await page.getByTestId(kind).click()
  await page.waitForFunction(h => location.hash !== h && location.hash.startsWith('#/page/'), before)
}
export const appReady = (page: Page) => expect(page.getByTestId('new-menu')).toBeVisible()

/** Opens one of the secondary sections tucked under the rail's `...` More menu. */
export async function openRailMore(page: Page, testid: 'nav-tasks' | 'nav-cards' | 'nav-databases' | 'nav-drawings') {
  await page.getByTestId('nav-more').click()
  await page.getByTestId(testid).click()
}

/** The remembered workspace opens automatically. Fresh browser profiles still choose one. */
export async function reopenWorkspace(page: Page) {
  const choose = page.getByTestId('ws-list').getByRole('listitem').first().getByRole('button').last()
  const ready = page.getByTestId('new-menu')
  await ready.or(choose).first().waitFor({ state: 'visible' })
  if (await choose.isVisible()) await choose.click()
  await appReady(page)
}

// Playwright's Desktop Chrome emulates Windows even on a Mac host; mirror apps/web/src/shortcuts.ts isMac().
export const shortcutModifier = (page: Page) => page.evaluate(() => {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
  return /Mac|iPhone|iPad|iPod/i.test(nav.userAgentData?.platform || nav.platform || nav.userAgent) ? 'Meta' : 'Control'
})

/** Press the platform-resolved primary shortcut modifier (`Meta` on Apple platforms, `Control` otherwise) + key. */
export async function pressMod(page: Page, key: string) {
  const mod = await shortcutModifier(page)
  await page.keyboard.press(`${mod}+${key}`)
}
