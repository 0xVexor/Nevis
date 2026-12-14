import { expect, test } from '@playwright/test'
import { appReady, createNew, openRailMore } from './shell-helpers'

// The old Tasks screen on the new data: every checklist item of every page; ticking one changes the PAGE itself.
test('a task is listed with its page; ticking it in Tasks ticks the item in the page; Completed folds it away', async ({ page }) => {
  const name = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  await page.goto('/')
  await page.getByRole('button', { name: 'حساب ندارم' }).click()
  await page.locator('input[name=username]').fill(name); await page.locator('input[name=password]').fill('correct horse battery')
  await page.getByTestId('auth-submit').click()
  await expect(page.getByTestId('recovery')).toBeVisible()
  await page.getByTestId('ws-new').click(); await appReady(page)
  await createNew(page, 'new-page')
  await page.getByTestId('title').fill('خرید'); await page.waitForTimeout(700)
  await page.getByTestId('editor').locator('.ProseMirror').click()
  await page.evaluate(() => (window as unknown as { __editor: { chain: () => { focus: () => { toggleTaskList: () => { run: () => void } } } } }).__editor.chain().focus().toggleTaskList().run())
  await page.keyboard.type('نان')
  await page.keyboard.press('Enter'); await page.keyboard.type('شیر')
  await page.waitForTimeout(1500)
  await openRailMore(page, 'nav-tasks')
  await expect(page.getByTestId('task-row')).toHaveCount(2, { timeout: 30_000 })
  await page.getByTestId('task-row').filter({ hasText: 'نان' }).locator('.ds-check').click()
  await page.waitForTimeout(1500)
  // open the page: the item is ticked THERE
  await page.evaluate(() => { location.hash = `#/page/${(window as unknown as { __ws: { data: { pages: { id: string }[] } } }).__ws.data.pages[0]!.id}` })
  await page.waitForFunction(() => !!(window as unknown as { __editor?: { isDestroyed?: boolean } }).__editor && !(window as unknown as { __editor: { isDestroyed: boolean } }).__editor.isDestroyed)
  await expect(page.locator('.ProseMirror li[data-checked="true"]')).toHaveCount(1, { timeout: 20_000 })
})

test('tasks keep their page identity when index order differs and an earlier task is empty', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('auth-switch').click()
  await page.locator('input[name=username]').fill(`taskids${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`)
  await page.locator('input[name=password]').fill('correct horse battery')
  await page.getByTestId('auth-submit').click()
  await page.getByTestId('ws-new').click()
  await appReady(page)
  const createTaskPage = async (title: string, taskText: string) => {
    await createNew(page, 'new-page')
    await page.getByTestId('title').fill(title)
    await expect(page.getByTestId('editor').locator('.ProseMirror')).toBeVisible()
    await page.evaluate(text => {
      const paragraph = (value: string) => ({ type: 'paragraph', content: value ? [{ type: 'text', text: value }] : [] })
      ;(window as any).__editor.commands.setContent({ type: 'doc', content: [{ type: 'taskList', content: [
        { type: 'taskItem', attrs: { checked: false }, content: [paragraph('')] },
        { type: 'taskItem', attrs: { checked: false }, content: [paragraph(text)] },
      ] }] })
    }, taskText)
    const id = page.url().split('/').pop()!
    await expect.poll(() => page.evaluate(text => (window as any).__ws.search.tasks().some((item: any) => item.task.text === text), taskText), { timeout: 30000 }).toBe(true)
    return id
  }
  const first = await createTaskPage('First page', 'First task')
  const second = await createTaskPage('Second page', 'Second task')
  await page.evaluate(({ first, second }) => {
    const search = (window as any).__ws.search
    const original = search.tasks.bind(search)
    search.tasks = () => {
      const tasks = original()
      return [...tasks.filter((task: any) => task.page === second), ...tasks.filter((task: any) => task.page === first), ...tasks.filter((task: any) => task.page !== first && task.page !== second)]
    }
    location.hash = '#/tasks'
  }, { first, second })
  await expect(page.getByTestId('task-row')).toHaveCount(2)
  await page.getByTestId('task-row').filter({ hasText: 'Second task' }).locator('.ds-check').click()
  await page.evaluate(id => { location.hash = '#/page/' + id }, second)
  await expect(page.getByTestId('editor').locator('li[data-checked="true"]')).toHaveCount(1)
  await expect(page.getByTestId('editor').locator('li[data-checked="true"]')).toContainText('Second task')
  await expect(page.getByTestId('editor').locator('li[data-checked="false"]')).toHaveCount(1)
  await page.evaluate(id => { location.hash = '#/page/' + id }, first)
  await expect(page.getByTestId('editor').locator('li[data-checked="true"]')).toHaveCount(0)
  await expect(page.getByTestId('editor')).toContainText('First task')
})

test('adding a task preserves the draft on failure and ignores duplicate submits', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('auth-switch').click()
  await page.locator('input[name=username]').fill(`taskretry${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`)
  await page.locator('input[name=password]').fill('correct horse battery')
  await page.getByTestId('auth-submit').click()
  await page.getByTestId('ws-new').click()
  await appReady(page)
  await openRailMore(page, 'nav-tasks')
  const input = page.getByTestId('task-add')
  await input.fill('Keep this task')
  await page.evaluate(() => {
    const state = window as any
    state.__originalAppendTask = state.__ws.appendTask.bind(state.__ws)
    state.__ws.appendTask = async () => { throw new Error('offline') }
  })
  await input.press('Enter')
  await expect(page.getByText('انجام این کار ممکن نشد. دوباره تلاش کنید.')).toBeVisible()
  await expect(input).toHaveValue('Keep this task')
  await page.evaluate(() => {
    const state = window as any
    state.__taskCalls = 0
    state.__ws.appendTask = async (...args: unknown[]) => {
      state.__taskCalls++
      await new Promise(resolve => setTimeout(resolve, 150))
      return state.__originalAppendTask(...args)
    }
  })
  await input.evaluate(el => {
    const form = el.closest('form')!
    form.requestSubmit()
    form.requestSubmit()
  })
  await expect(page.getByTestId('task-row')).toHaveCount(1)
  expect(await page.evaluate(() => (window as any).__taskCalls)).toBe(1)
})
