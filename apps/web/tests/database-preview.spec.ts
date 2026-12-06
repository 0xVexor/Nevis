import { expect, test } from '@playwright/test'
import type { Workspace } from '../src/workspace'
import { appReady, createNew } from './shell-helpers'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'حساب ندارم' }).click()
  await page.locator('input[name=username]').fill(`p${Date.now().toString(36)}`)
  await page.locator('input[name=password]').fill('correct horse battery')
  await page.getByTestId('auth-submit').click()
  await page.getByTestId('ws-new').click()
  await appReady(page)
})

test('create consecutive databases from the directory and the rail', async ({ page }) => {
  await page.getByTestId('nav-databases').click()
  const create = page.getByTestId('databases').locator('.ds-screen-acts button')
  await create.click()
  await page.getByTestId('db-title').fill('First')
  const first = page.url()
  // Older MCP-created databases used a short hex timestamp as their order key.
  await page.evaluate(async () => {
    const ws = (window as unknown as { __ws: Workspace }).__ws
    const id = location.hash.split('/').at(-1)!
    await ws.mutate([id], client => client.setFields(id, { sortKey: 'm19abc123456' }))
  })
  await page.getByTestId('nav-databases').click()
  await create.click()
  await expect(page.getByTestId('db-title')).toHaveValue('')
  expect(page.url()).not.toBe(first)
  await createNew(page, 'new-database')
  await page.getByTestId('nav-databases').click()
  await expect(page.locator('[data-db-row]')).toHaveCount(3)
})

test('database preview shows live metadata and opens an exact row', async ({ page }) => {
  await createNew(page, 'new-database')
  await page.getByTestId('db-title').fill('Books')
  await page.getByTestId('nav-databases').click()
  const preview = page.getByTestId('database-preview')
  await expect(preview).toContainText('Books')
  await expect(preview).toContainText('هنوز موردی نیست')
  await expect(preview.locator('.dbs-chip')).toHaveCount(2)
  await preview.getByTestId('open-database').click()
  await page.getByTestId('db-add-row').click()
  await page.locator('[data-testid=cell][data-prop="نام"][data-row="0"] input').fill('The book')
  await page.locator('[data-testid=cell][data-prop="نام"][data-row="0"] input').blur()
  const ids = await page.evaluate(() => {
    const db = [...(window as any).__ws.data.databases.values()][0] as any
    return { db: db.id, row: db.rows[0].id }
  })
  await page.getByTestId('nav-databases').click()
  await expect(preview).toContainText('The book')
  await preview.getByRole('button', { name: 'The book' }).click()
  await expect(page).toHaveURL(new RegExp(`#/row/${ids.db}/${ids.row}$`))
})
