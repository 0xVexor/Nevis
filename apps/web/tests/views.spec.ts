import { addOptions, addProp, choose } from './db-helpers'
import { expect, test, type Page } from '@playwright/test'
import { createNew, appReady, reopenWorkspace } from './shell-helpers'

// ROADMAP M8b: the database views on the M7 model: tabs, sort, hidden columns, a board whose cards are moved by dragging (one op), the view config saved.
const pw = 'correct horse battery'
test.setTimeout(120_000)

async function open(page: Page) {
  const name = `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  await page.goto('/')
  await page.getByRole('button', { name: 'حساب ندارم' }).click()
  await page.locator('input[name=username]').fill(name)
  await page.locator('input[name=password]').fill(pw)
  await page.getByTestId('auth-submit').click()
  await expect(page.getByTestId('recovery')).toBeVisible()
  await page.getByTestId('ws-new').click()
  await createNew(page, 'new-database')
  await expect(page.getByTestId('db-view')).toBeVisible()
}
const cell = (page: Page, prop: string, row: number) => page.locator(`[data-testid=cell][data-prop="${prop}"][data-row="${row}"]`)
type W = { __ws: { status: () => Promise<{ outbox: number; unsaved: number }>; ws: string } }
const settled = (page: Page) => expect.poll(() => page.evaluate(async () => { const s = await (window as unknown as W).__ws.status(); return s.outbox === 0 && s.unsaved === 0 }), { timeout: 30_000 }).toBe(true)
const head = (page: Page) => page.evaluate(async () => { const r = await fetch(`/v1/ws/${(window as unknown as W).__ws.ws}/ops?after=0&limit=1`); return ((await r.json()) as { head: number }).head })

async function seed(page: Page) {
  for (const [n, t] of [['وضعیت', 'select'], ['قیمت', 'number']] as const) {
    await addProp(page, n, t)
    await page.locator(`th[data-prop="${n}"]`).waitFor()
  }
  await addOptions(page, 'وضعیت', ['در انتظار', 'در حال انجام', 'تمام'])
  for (const [i, [name, price]] of ([['الف', '30'], ['ب', '5'], ['ج', '12.5']] as [string, string][]).entries()) {
    await page.getByTestId('db-add-row').click()
    await expect(page.getByTestId('db-row')).toHaveCount(i + 1)
    await cell(page, 'نام', i).locator('input').fill(name); await cell(page, 'نام', i).locator('input').blur()
    await cell(page, 'قیمت', i).locator('input').fill(price); await cell(page, 'قیمت', i).locator('input').blur()
  }
  await choose(page, cell(page, 'وضعیت', 0).locator('.ds-dd-btn'), { label: 'در انتظار' })
  await choose(page, cell(page, 'وضعیت', 1).locator('.ds-dd-btn'), { label: 'در انتظار' })
}

test('table view: sort by a number (exact), hide a column, and the view config survives a reload', async ({ page }) => {
  await open(page)
  await seed(page)
  await page.getByTestId('chip-sort').click()
  await choose(page, page.getByTestId('sort-prop'), { label: 'قیمت' })
  await expect.poll(async () => (await page.locator('[data-testid=cell][data-prop="نام"] input').evaluateAll(els => els.map(e => (e as HTMLInputElement).value)))).toEqual(['ب', 'ج', 'الف']) // 5, 12.5, 30
  await page.getByTestId('sort-dir').click()
  await expect.poll(async () => (await page.locator('[data-testid=cell][data-prop="نام"] input').evaluateAll(els => els.map(e => (e as HTMLInputElement).value)))).toEqual(['الف', 'ج', 'ب'])
  await page.keyboard.press('Escape')
  await page.locator('.ds-pop').first().waitFor({ state: 'detached' })
  await page.getByTestId('chip-props').click()
  await page.getByTestId('col-toggle').nth(1).uncheck() // the status column
  await page.keyboard.press('Escape')
  await page.locator('.ds-pop').first().waitFor({ state: 'detached' })
  await expect(page.locator('th[data-prop="وضعیت"]')).toHaveCount(0)
  await settled(page)
  await page.reload()
  await reopenWorkspace(page)
  await page.getByTestId('page-row').first().dblclick()
  await expect(page.locator('th[data-prop="وضعیت"]')).toHaveCount(0)
  await expect(page.locator('.dv-conditions')).toContainText('نزولی')
})

test('board view: columns are the options; dragging a card moves it as ONE op; the table shows the same data', async ({ page, browserName }) => {
  await open(page)
  await seed(page)
  await page.getByTestId('add-view').click()
  await page.getByTestId('new-view-board').click()
  await expect(page.getByTestId('board')).toBeVisible()
  await expect(page.getByTestId('board-col')).toHaveCount(4) // no value + three options
  const col = (name: string) => page.getByTestId('board-col').filter({ has: page.getByRole('heading', { name }) })
  await expect(col('در انتظار').getByTestId('board-card')).toHaveCount(2)
  await expect(col('بدون مقدار').getByTestId('board-card')).toHaveCount(1)
  await col('در انتظار').getByTestId('board-card').first().click({ button: 'right' })
  await page.getByTestId('db-menu-peek').click()
  await expect(page.getByTestId('row-peek')).toBeVisible()
  await page.keyboard.press('Escape')
  await settled(page)
  const h0 = await head(page)

  // the "move to" menu (touch, and every engine)
  const cardToMove = col('در انتظار').getByTestId('board-card').filter({ has: page.getByRole('button', { name: 'ب', exact: true }) })
  await expect(cardToMove.locator('.db-board-value')).toHaveText('5')
  await cardToMove.getByTestId('board-move').click()
  await page.getByRole('menuitem', { name: 'تمام', exact: true }).click()
  await expect(col('تمام').getByTestId('board-card')).toHaveCount(1)
  await settled(page)
  await expect.poll(() => head(page)).toBe(h0 + 1) // the option and the position: ONE op

  // real drag and drop (Chromium: scripted HTML5 drag is not reliable in the other engines)
  if (browserName === 'chromium') {
    const card = col('در انتظار').getByTestId('board-card').first()
    const target = col('در حال انجام')
    const [a, b] = [(await card.boundingBox())!, (await target.boundingBox())!]
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2, b.y + 60, { steps: 12 })
    await page.mouse.up()
    await expect(col('در حال انجام').getByTestId('board-card')).toHaveCount(1)
    await expect(col('در انتظار').getByTestId('board-card')).toHaveCount(0)
  }
  await settled(page)
  // the table view of the SAME database shows the moved cards
  await page.getByTestId('view-tab').first().click()
  const shown = await page.locator('[data-testid=cell][data-prop="وضعیت"] .ds-dd-btn').allTextContents()
  expect(shown).toContain('تمام')
  if (browserName === 'chromium') expect(shown).toContain('در حال انجام')
  // a card can be added in a column
  await page.getByTestId('view-tab').nth(1).click()
  await col('تمام').getByTestId('board-add').click()
  await expect(col('تمام').getByTestId('board-card')).toHaveCount(2)
  await expect(page.getByTestId('row-peek')).toBeVisible()
})

test('board scrolls long columns independently and keeps the page and headers fixed', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await open(page)
  await seed(page)
  await page.getByTestId('add-view').click()
  await page.getByTestId('new-view-board').click()
  const lane = page.getByTestId('board-col').filter({ has: page.getByRole('heading', { name: /در انتظار/ }) })
  const other = page.getByTestId('board-col').filter({ has: page.getByRole('heading', { name: /در حال انجام/ }) })
  await lane.getByTestId('board-add').click()
  await expect(page.getByTestId('row-peek')).toBeVisible()
  await page.keyboard.press('Escape')

  // Reproduce a long column in the real renderer without filling it through 60 dialogs.
  await page.evaluate(async () => {
    const { __ws: ws } = window as unknown as { __ws: import('../src/workspace').Workspace }
    const db = [...ws.data.databases.values()][0]!
    const status = db.properties.find(prop => prop.name === 'وضعیت')!
    const title = db.properties.find(prop => prop.isTitle)!
    const amount = db.properties.find(prop => prop.name === 'قیمت')!
    const option = status.options.find(item => item.name === 'در انتظار')!
    await ws.mutate([], client => client.setFieldsMany(Array.from({ length: 64 }, (_, i) => ({
      ent: client.newIdFor(),
      kind: 'row',
      set: {
        db: db.id, sortKey: 'b' + String(100 + i), trashed: false, createdAt: client.nowMs(),
        [`c:${status.id}`]: option.id,
        [`c:${amount.id}`]: '123.45',
        [`c:${title.id}`]: `${i + 1} — بررسی و اصلاح پیام‌های سامانه و تکمیل مستندات برای انتشار نسخهٔ تازه`,
      },
    }))))
  })

  const body = lane.getByRole('region').last()
  const heading = lane.getByRole('heading')
  const board = page.getByTestId('board')
  const viewbar = page.getByTestId('viewbar')
  await expect(lane.getByTestId('board-card')).toHaveCount(67)
  for (const width of [1280, 430]) {
    await page.setViewportSize({ width, height: 720 })
    if (width === 430) await expect(page.locator('html')).toHaveAttribute('data-app', 'web')
    await lane.evaluate(el => el.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
    const before = { heading: await heading.boundingBox(), viewbar: await viewbar.boundingBox() }
    const boardBox = (await board.boundingBox())!
    expect(boardBox.y + boardBox.height).toBeLessThanOrEqual(721)
    const longCard = lane.getByTestId('board-card').last()
    await expect(longCard.locator('.db-board-value')).toHaveText('123.45')
    expect(await longCard.evaluate(card => {
      const limits = card.getBoundingClientRect()
      return [...card.querySelectorAll('.dv-card-title, .dv-card-props')].every(part => {
        const rect = part.getBoundingClientRect()
        return rect.top >= limits.top && rect.bottom <= limits.bottom
      })
    })).toBe(true)
    await expect(board).toHaveCSS('scrollbar-width', 'none')
    await expect(body).toHaveCSS('scrollbar-width', 'none')
    await body.evaluate(el => { el.scrollTop = el.scrollHeight })
    await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
    await expect(lane.getByTestId('board-card').last()).toBeInViewport()
    const afterHeading = (await heading.boundingBox())!
    expect(Math.abs(afterHeading.x - before.heading!.x)).toBeLessThanOrEqual(2)
    expect({ y: afterHeading.y, width: afterHeading.width, height: afterHeading.height }).toEqual({
      y: before.heading!.y,
      width: before.heading!.width,
      height: before.heading!.height,
    })
    expect(await viewbar.boundingBox()).toEqual(before.viewbar)
    expect(await other.getByRole('region').last().evaluate(el => el.scrollTop)).toBe(0)
    expect(await board.evaluate(el => ({ board: el.scrollTop, page: el.closest('.scroller')?.scrollTop }))).toEqual({ board: 0, page: 0 })
  }
})


test('search finds the displayed name of a choice', async ({ page }) => {
  await open(page)
  await seed(page)
  await page.getByTestId('viewbar').getByRole('button', { name: /جست/ }).click()
  const search = page.getByTestId('viewbar').getByRole('searchbox')
  await search.fill('در انتظار')
  await expect(page.getByTestId('db-row')).toHaveCount(2)
  await expect(cell(page, 'وضعیت', 0)).toContainText('در انتظار')
  await search.fill('بدون نتیجه در این جستجو')
  await expect(page.getByTestId('db-view')).toContainText('موردی پیدا نشد')
  await expect(page.getByTestId('db-empty-add')).toHaveCount(0)
})

test('board cards keep properties to three pills in two lines and reveal the rest', async ({ page }) => {
  await open(page)
  await seed(page)
  for (const [name, value] of [
    ['Module', 'یک عنوان بسیار طولانی برای تست نمایش برچسب'],
    ['Owner', 'Team Operations'],
    ['Priority', 'High'],
    ['Type', 'Bug'],
  ] as const) {
    await addProp(page, name, 'text')
    const field = cell(page, name, 0).locator('input')
    await field.fill(value)
    await field.blur()
  }
  await page.getByTestId('add-view').click()
  await page.getByTestId('new-view-board').click()
  const card = page.getByTestId('board-card').filter({ has: page.getByRole('button', { name: 'الف', exact: true }) })
  await expect(card.locator('.db-board-value')).toHaveCount(3)
  await expect(card.locator('.db-board-value-row')).toHaveCount(2)
  await expect(card.getByText('High')).toHaveCount(0)
  const more = card.getByTestId('board-more-values')
  await more.focus()
  await page.keyboard.press('Enter')
  const panel = page.getByRole('dialog', { name: 'ویژگی‌های بیشتر' })
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('یک عنوان بسیار طولانی برای تست نمایش برچسب')
  await expect(panel).toContainText('High')
  await expect(panel).toContainText('Bug')
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(more).toBeFocused()
  await more.click()
  await expect(panel).toBeVisible()
  await expect(page.getByTestId('row-peek')).toHaveCount(0)
})
