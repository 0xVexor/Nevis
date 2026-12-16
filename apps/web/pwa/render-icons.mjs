// Draws the home-screen icons from pwa/icon.svg (run again only when the icon changes): node pwa/render-icons.mjs
// The PNG files are committed: the build does not need a browser.
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const svg = readFileSync(join(import.meta.dirname, 'icon.svg'), 'utf8')
const out = join(import.meta.dirname, '../public/icons')
const sizes = { 'icon-192.png': 192, 'icon-512.png': 512, 'apple-touch-icon.png': 180 }
const browser = await chromium.launch({ channel: 'chrome' })
for (const [name, size] of Object.entries(sizes)) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
  await page.screenshot({ path: join(out, name), omitBackground: false })
  await page.close()
}
await browser.close()
