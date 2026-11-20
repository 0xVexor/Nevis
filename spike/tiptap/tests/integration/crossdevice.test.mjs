// The desktop engine (Rust, the `e2e_cross_...` test in sync/hub.rs) and the web engine (Node) on one vault of one real
// server: the web makes a page, a setting and a record; the desktop reads them byte for byte, edits another block and adds a
// flashcard; the web edited its own block meanwhile; both converge. Run through scripts/cross-device-test.sh.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Hub } from '../../src/websync/hub.ts'
import { syncOnce } from '../../src/websync/engine.ts'
import { MemoryBookkeeping, MemoryStore } from '../../src/websync/memory.ts'

const { NEVIS_SERVER_BIN: bin, NEVIS_TAURI_DIR: tauri } = process.env
if (!bin || !tauri) throw new Error('set NEVIS_SERVER_BIN and NEVIS_TAURI_DIR (scripts/cross-device-test.sh does)')
const core = createRequire(import.meta.url)('../../wasm-out/node/nevis_wasm.js')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const until = async (file, ms = 300_000) => { for (let t = 0; t < ms; t += 250) { if (existsSync(file)) return; await sleep(250) } throw new Error(`timed out waiting for ${file}`) }
const freePort = () => new Promise(r => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)) }) })

const PID = '33333333-3333-4333-8333-333333333333'
const bid = i => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
const page = texts => ({ id: PID, title: 'Shared', updatedAt: 100, deletedAt: null, content: { type: 'doc', attrs: { blockIdentityVersion: 1 }, content: texts.map((t, i) => ({ type: 'paragraph', attrs: { blockId: bid(i + 1), textAlign: null }, content: [{ type: 'text', text: t }] })) } })
const texts = blob => JSON.parse(core.page_state_project(blob)).content.content.map(p => p.content[0].text)

test('the web and the desktop converge on one vault', { timeout: 600_000 }, async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'nevis-cross-')), cross = mkdtempSync(join(tmpdir(), 'nevis-cross-files-'))
  const port = await freePort(), base = `http://127.0.0.1:${port}`
  const server = spawn(bin, [], { env: { ...process.env, PORT: String(port), LISTEN_HOST: '127.0.0.1', DATA_DIR: dataDir, SESSION_SECRET: 'x'.repeat(40), REGISTRATION: 'open', POW_BITS: '8', INSTANCE_LOCK: 'off', REGISTER_PER_HOUR: '1000' }, stdio: 'ignore' })
  let rust
  try {
    for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/v1/health')).ok) break } catch { /* not up */ } await sleep(50) }

    // the web: an account, a vault that needs protocol 2, and its first content
    const hub = new Hub({ base })
    await hub.register(`cross${Date.now().toString(36)}`, 'correct horse battery', 'web')
    const { id: vault } = await hub.createVault('shared')
    await hub.api('PATCH', `/v1/vaults/${vault}`, { min_api: 2 })
    const store = new MemoryStore(core), bookkeeping = new MemoryBookkeeping()
    const cfg = { hub, vault, account: 'cross@test', core, store, bookkeeping }
    const path = `pages-state/${PID}.bin`
    const base0 = page(['WEB-base', 'second'])
    store.put(path, core.page_state_from_page(PID, JSON.stringify(base0)))
    const srs = new TextDecoder().decode(core.canonical_json('{"c1":{"last":10,"reps":2,"due":5}}'))
    const record = new TextDecoder().decode(core.canonical_json('{"id":"v","format":1,"revision":1,"updatedAt":1,"lastOperationId":"op1","name":"View","deletedAt":null}'))
    store.put('kv/srs.json', srs)
    store.put('databases/views/v.json', record)
    assert.deepEqual((await syncOnce(cfg)).errors, [])

    // the web edits block 1 and does not send it yet
    store.put(path, core.page_state_ingest(store.files.get(path), JSON.stringify(base0), JSON.stringify(page(['WEB-edit', 'second']))))

    writeFileSync(join(cross, 'handoff.json'), JSON.stringify({ token: hub.token, vault, page: PID, srs, record }))
    const cargoTarget = process.env.CARGO_TARGET_DIR ? { CARGO_TARGET_DIR: process.env.CARGO_TARGET_DIR } : {}
    rust = spawn('cargo', ['test', 'e2e_cross_the_web_and_the_desktop_share_a_vault', '--', '--ignored', '--nocapture'], { cwd: tauri, env: { ...process.env, ...cargoTarget, NEVIS_TEST_SERVER: base, NEVIS_CROSS_DIR: cross }, stdio: 'inherit' })
    let rustExit = null
    rust.on('exit', code => { rustExit = code })
    for (let t = 0; !existsSync(join(cross, 'b.done')); t += 250) { assert.equal(rustExit, null, 'the desktop test stopped early'); assert.ok(t < 600_000, 'timed out'); await sleep(250) }

    // the desktop edited block 2 and added a flashcard; the web merges that with its own edit of block 1
    const r = await syncOnce(cfg)
    assert.deepEqual(r.errors, [])
    assert.deepEqual(r.merged, [path], 'a conflict on the page, merged')
    assert.deepEqual(texts(store.files.get(path)), ['WEB-edit', 'DESKTOP'])
    assert.deepEqual(Object.keys(JSON.parse(store.text('kv/srs.json'))).sort(), ['c1', 'c9'], 'the desktop\'s flashcard arrived')
    writeFileSync(join(cross, 'c.done'), 'ok')

    await until(join(cross, 'd.json'))
    const d = JSON.parse(readFileSync(join(cross, 'd.json'), 'utf8'))
    assert.deepEqual(d.texts, ['WEB-edit', 'DESKTOP'], 'the desktop adopted the merged page')
    assert.deepEqual(Object.keys(d.srs).sort(), ['c1', 'c9'])
    assert.deepEqual((await syncOnce(cfg)).uploaded, [], 'nothing left to send: converged')
  } finally {
    rust?.kill()
    server.kill()
    await sleep(300)
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    rmSync(cross, { recursive: true, force: true })
  }
})
