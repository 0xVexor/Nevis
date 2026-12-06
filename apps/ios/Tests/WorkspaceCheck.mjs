// Run against a disposable Go development server. The web peer owns an independent web store.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { chromium, webkit } from '@playwright/test'

const base = 'http://127.0.0.1:' + Number(process.env.PORT || 18947)
const ws = randomUUID(), token = 'local-engine-test'
const browser = process.env.BROWSER === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome' })
try {
  const web = await browser.newPage()
  await web.route(base + '/', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
  await web.goto(base)
  const peer = await build({ stdin: { resolveDir: process.cwd(), contents: `
    import { SyncRuntime } from '../web/src/runtime'
    import { createPage, DocHandle, loadDoc } from '@nevis/core'
    import { project, writeBody } from '@nevis/schema'
    import { uuidv7 } from '@nevis/protocol'
    window.seed = async (ws, token) => {
      const rt = new SyncRuntime({ws, token})
      await rt.start()
      const id = await createPage(rt.client, { title: 'یادداشت مشترک' })
      const h = await DocHandle.open({client: rt.client, doc:id})
      const node = (type, content, attrs = {}) => ({type, attrs: {blockId: uuidv7(), ...attrs}, content})
      const p = text => node('paragraph', [{type:'text', text}])
      writeBody(h.ydoc, {type:'doc', content:[p('شروع'), node('orderedList', [node('listItem',[p('مورد اول')])]),
        node('table',[node('tableRow',[node('tableCell',[p('original cell')])])]), p('tail')]})
      await h.flush()
      await rt.synchronize()
      window.peerAppend = async () => {
        const last = h.ydoc.getXmlFragment('body').toArray().at(-1).firstChild
        last.insert(last.length, ' web edit')
        await h.flush(); await rt.synchronize()
      }
      window.peerDoc = async () => { await rt.synchronize(); await h.refresh(); return project(h.ydoc) }
      window.peerStop = () => rt.stop()
      return id
    }` }, bundle:true, format:'iife', write:false, define:{'process.env.NODE_ENV':'"production"'} })
  await web.addScriptTag({ content: peer.outputFiles[0].text })
  const id = await web.evaluate(([ws, token]) => seed(ws, token), [ws, token])
  async function phone(writable) {
    const page = await browser.newPage({ viewport: { width:390, height:750 } })
    const html = await readFile(new URL('../Engine/workspace.html', import.meta.url), 'utf8')
    await page.route(base + '/', route => route.fulfill({ contentType:'text/html', body:html }))
    for (const name of ['engine.js','engine.css']) await page.route(base + '/' + name, route => route.fulfill({ path:new URL('../build/' + name, import.meta.url).pathname }))
    const requests = new Map()
    let offline = false
    await page.exposeFunction('sendOps', async msg => {
      if (msg.cancel) { requests.get(msg.cancel)?.abort(); return true }
      if (offline) throw Error('offline')
      const abort = new AbortController()
      requests.set(msg.request, abort)
      try {
        const r = await fetch(base + msg.path, {method:msg.method, signal:abort.signal, headers:{...msg.headers, Authorization:'Bearer ' + token},
          body: msg.body ? (msg.binary ? Buffer.from(msg.body,'base64') : msg.body) : undefined})
        return { status:r.status, headers:Object.fromEntries(r.headers), body:await r.text() }
      } finally { requests.delete(msg.request) }
    })
    await page.addInitScript(() => { window.webkit = { messageHandlers: { transport:{ postMessage: args => window.sendOps(args) } } } })
    await page.goto(base)
    const call = (cmd, input = '') => page.evaluate(async ([cmd,input]) => { await nevisReady; return Nevis.execute(cmd,input) }, [cmd,input])
    await call('connect',{ ws, account:randomUUID(),device:randomUUID(),writable })
    await call('sync')
    return { page, call, offline: value => { offline = value } }
  }
  const a = await phone(true)
  assert.equal((await a.call('open',{ id,editing:true,lang:'fa' })).editing,true)
  const cell = a.page.locator('.tiptap td p')
  await cell.click()
  await a.page.keyboard.press('End')
  a.offline(true)
  await a.page.keyboard.insertText(' mobile edit')
  await a.call('flush')
  await web.evaluate(() => peerAppend())
  a.offline(false)
  await a.call('sync')
  assert.match(await a.page.locator('.tiptap').innerText(),/web edit/)
  assert.match(await cell.innerText(),/mobile edit/)
  const json = await web.evaluate(() => peerDoc())
  assert.match(JSON.stringify(json), /original cell mobile edit/)
  assert.match(JSON.stringify(json), /tail web edit/)
  assert.ok(json.content.some(n => n.type === 'table'))
  const marker = await a.page.locator('ol > li').evaluate(li => [li.dataset.dir, getComputedStyle(li,'::before').content])
  assert.equal(marker[0],'rtl')
  assert.match(marker[1],/persian/)
  if (process.env.PREVIEW_DIR) {
    await a.page.locator('.tiptap').screenshot({ path: process.env.PREVIEW_DIR + '/nevis-shared-list.png' })
    await a.page.locator('.tools .add').click()
    await a.page.locator('.dock').screenshot({ path: process.env.PREVIEW_DIR + '/nevis-shared-menu.png' })
  }
  await a.call('close')
  const viewer = await phone(false)
  assert.equal((await viewer.call('open',{ id,editing:true,lang:'fa' })).editable,false)
  await assert.rejects(viewer.call('edit'))
  assert.equal(await viewer.page.locator('.tiptap').getAttribute('contenteditable'),'false')
  await viewer.call('stop'); await a.call('stop'); await web.evaluate(() => peerStop())
  console.log('PASS: web-created table and RTL list, offline edits on both clients, online merge, viewer access')
} finally { await browser.close() }
