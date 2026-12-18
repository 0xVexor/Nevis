import { expect, test } from '@playwright/test'

test('desktop checks once, opens the installer only on request, and lets the user retry', async ({ page }) => {
  const calls: string[] = []
  await page.exposeFunction('recordUpdate', (value: string) => calls.push(value))
  await page.addInitScript(() => {
    localStorage.setItem('nevis.device', JSON.stringify({ lang: 'en' }))
    const record = (window as unknown as { recordUpdate: (value: string) => Promise<void> }).recordUpdate
    let attempts = 0
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        transformCallback: () => 1,
        invoke: async (cmd: string, args: { version?: string }) => {
          if (cmd === 'app_info') return { hasToken: false }
          if (cmd === 'check_desktop_update') {
            await record('check')
            return '0.3.10'
          }
          if (cmd === 'open_desktop_update') {
            await record('open ' + args.version)
            if (++attempts === 1) throw new Error('Browser unavailable')
          }
          return null
        },
      },
    })
  })
  await page.goto('/')
  const notice = page.getByTestId('desktop-update')
  await expect(notice).toContainText('0.3.10')
  await expect(page.locator('#splash')).toHaveCount(0)
  expect(calls).toEqual(['check'])
  const download = notice.getByRole('button', { name: 'Download update' })
  await download.click()
  await expect(notice).toContainText('Could not open')
  await download.click()
  await expect(notice).toHaveCount(0)
  expect(calls).toEqual(['check', 'open 0.3.10', 'open 0.3.10'])
  await page.reload()
  await notice.getByRole('button', { name: 'Later' }).click()
  await expect(notice).toHaveCount(0)
  expect(calls.at(-1)).toBe('check')
})
