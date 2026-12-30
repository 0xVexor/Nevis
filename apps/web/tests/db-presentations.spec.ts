import { expect, test } from '@playwright/test'
import { addProp } from './db-helpers'
import { appReady, createNew, reopenWorkspace } from './shell-helpers'

test('list and gallery preserve view settings and open rows in side peek', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'حساب ندارم' }).click()
  await page.locator('input[name=username]').fill(`v${Date.now().toString(36)}`)
  await page.locator('input[name=password]').fill('correct horse battery')
  await page.getByTestId('auth-submit').click()
  await page.getByTestId('ws-new').click()
  await appReady(page)
  await createNew(page, 'new-database')
  await addProp(page, 'Details', 'text')
  await page.getByTestId('db-add-row').click()
  await page.locator('[data-testid=cell][data-prop="نام"][data-row="0"] input').fill('First item')
  await page.locator('[data-testid=cell][data-prop="نام"][data-row="0"] input').blur()
  await page.locator('[data-testid=cell][data-prop="Details"][data-row="0"] input').fill('Useful detail')
  await page.locator('[data-testid=cell][data-prop="Details"][data-row="0"] input').blur()
  await page.getByTestId('col-head').first().click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'تغییر نام', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.getByTestId('db-row').locator('.dbcell-file').click({ button: 'right' })
  await page.getByTestId('db-menu-peek').click()
  await expect(page.getByTestId('row-peek')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByTestId('add-view').click()
  await page.getByTestId('new-view-list').click()
  const list = page.getByTestId('db-list')
  await expect(list).toContainText('First item')
  await expect(list).toContainText('Useful detail')
  await list.getByRole('button', { name: 'First item' }).click({ button: 'right' })
  await page.getByTestId('db-menu-peek').click()
  await expect(page.getByTestId('row-peek')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByTestId('chip-props').click()
  await page.locator('.dv-proprow').filter({ hasText: 'Details' }).getByTestId('col-toggle').uncheck({ force: true })
  await page.keyboard.press('Escape')
  await expect(list).not.toContainText('Useful detail')
  await page.getByTestId('add-view').click()
  await page.getByTestId('new-view-gallery').click()
  const gallery = page.getByTestId('db-gallery')
  await expect(gallery).toContainText('First item')
  await expect(gallery).toContainText('Useful detail')
  await gallery.getByRole('button', { name: 'First item' }).click()
  const recordTitle = page.getByTestId('row-title')
  const originalHeight = (await recordTitle.boundingBox())!.height
  const longTitle = 'عنوان طولانی برای بررسی نمایش صفحهٔ رکورد و خواندن تمام متن در پنل'.repeat(4)
  await recordTitle.fill(longTitle)
  await page.getByTestId('row-peek-close').click()
  await gallery.getByRole('button', { name: longTitle, exact: true }).click()
  await expect.poll(async () => (await recordTitle.boundingBox())!.height).toBeGreaterThan(originalHeight)
  await recordTitle.fill('First item')
  await page.getByTestId('row-peek-close').click()
  await gallery.getByTestId('db-presentation-add').click()
  await expect(page.getByTestId('row-peek')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.reload()
  await reopenWorkspace(page)
  await page.getByTestId('page-row').first().dblclick()
  await page.getByTestId('view-tab').filter({ hasText: 'گالری' }).click()
  await expect(gallery).toContainText('First item')
  await page.getByTestId('view-tab').filter({ hasText: 'فهرست' }).click()
  await expect(list).toContainText('First item')
  await expect(list).not.toContainText('Useful detail')
})

test('list aligns values with their property and gallery keeps mixed titles and fields in the card', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/')
  await page.getByRole('button', { name: 'حساب ندارم' }).click()
  await page.locator('input[name=username]').fill(`layout${Date.now().toString(36)}`)
  await page.locator('input[name=password]').fill('correct horse battery')
  await page.getByTestId('auth-submit').click()
  await page.getByTestId('ws-new').click()
  await appReady(page)
  await createNew(page, 'new-database')
  await addProp(page, 'ماژول', 'text')
  await addProp(page, 'Priority', 'text')
  await page.evaluate(async () => {
    const { __ws: ws } = window as unknown as { __ws: import('../src/workspace').Workspace }
    const db = [...ws.data.databases.values()][0]!
    const fields = Object.fromEntries(db.properties.map(prop => [prop.isTitle ? 'title' : prop.name, `c:${prop.id}`]))
    await ws.mutate([], client => client.setFieldsMany([
      { title: 'Release notes', module: 'Docs', priority: 'Normal' },
      { title: 'هماهنگ‌سازی داشبورد و به‌روزرسانی مستندات پروژه برای انتشار نسخهٔ تازه', module: '', priority: 'High' },
    ].map(({ title, module, priority }, i) => ({
      ent: client.newIdFor(), kind: 'row', set: {
        db: db.id, sortKey: `a${i + 1}`, trashed: false, createdAt: client.nowMs(),
        [fields.title!]: title, [fields['ماژول']!]: module, [fields.Priority!]: priority,
      },
    }))))
  })
  await page.getByTestId('add-view').click()
  await page.getByTestId('new-view-list').click()
  const list = page.getByTestId('db-list')
  const rows = list.getByTestId('db-list-row')
  await expect(rows).toHaveCount(2)
  const aligned = await list.evaluate(root => {
    const header = [...root.querySelectorAll('.db-list-head > bdi')].at(-1)!.getBoundingClientRect()
    return [...root.querySelectorAll('.db-list-item')].every(row => {
      const field = [...row.querySelectorAll('.db-list-value')].at(-1)!.getBoundingClientRect()
      return Math.abs(header.x - field.x) < 1 && Math.abs(header.width - field.width) < 1
    })
  })
  expect(aligned).toBe(true)
  await rows.last().getByTestId('db-presentation-actions').click()
  await page.getByTestId('db-menu-peek').click()
  await expect(page.getByTestId('row-peek')).toBeVisible()
  await page.getByTestId('row-peek-close').click()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('html')).toHaveAttribute('data-viewport', 'compact')
  await expect(list.locator('.db-list-head')).toBeHidden()
  await expect(rows.last().locator('.db-list-property').last()).toBeVisible()
  await expect.poll(() => rows.last().evaluate(row => {
    const title = row.querySelector('.db-record-title')!.getBoundingClientRect()
    const value = row.querySelector('.db-list-value:not([data-empty]) > bdi')!.getBoundingClientRect()
    return value.top >= title.bottom
  })).toBe(true)

  await page.getByTestId('add-view').click()
  await page.getByTestId('new-view-gallery').click()
  const cards = page.getByTestId('db-gallery-card')
  await expect(cards).toHaveCount(2)
  await expect(cards.last().locator('dt')).toHaveText(['Priority'])
  await expect(cards.last().locator('dd')).toHaveText(['High'])
  await page.setViewportSize({ width: 1280, height: 900 })
  await expect.poll(async () => (await cards.first().boundingBox())!.y).toBe((await cards.last().boundingBox())!.y)
  const first = (await cards.first().boundingBox())!
  const last = (await cards.last().boundingBox())!
  expect(first.height).toBeCloseTo(last.height, 0)
  const firstFields = (await cards.first().locator('.db-gallery-fields').boundingBox())!
  const lastFields = (await cards.last().locator('.db-gallery-fields').boundingBox())!
  expect(firstFields.y).toBeCloseTo(lastFields.y, 0)
})
