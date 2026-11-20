// Two web "devices" (in-memory stores) against a real Go sync server: the engine must converge, merge, hold bulk deletions
// and refuse clients that are too old. Run through scripts/websync-test.sh (it builds the server and the WASM core).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'
import { Hub, HubError } from '../../src/websync/hub.ts'
import { syncOnce, allowHeldDeletes } from '../../src/websync/engine.ts'
import { MemoryBookkeeping, MemoryStore } from '../../src/websync/memory.ts'

const bin = process.env.NEVIS_SERVER_BIN
if (!bin) throw new Error('set NEVIS_SERVER_BIN (scripts/websync-test.sh does)')
const core = createRequire(import.meta.url)('../../wasm-out/node/nevis_wasm.js')

const freePort = () => new Promise(r => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)) }) })
let server, base, dataDir
before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'nevis-web-'))
  const port = await freePort()
  base = `http://127.0.0.1:${port}`
  server = spawn(bin, [], { env: { ...process.env, PORT: String(port), LISTEN_HOST: '127.0.0.1', DATA_DIR: dataDir, SESSION_SECRET: 'x'.repeat(40), REGISTRATION: 'open', POW_BITS: '4', INSTANCE_LOCK: 'off' }, stdio: 'ignore' })
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base + '/v1/health')).ok) return } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 50))
  }
  throw new Error('server did not start')
})
after(async () => { server?.kill(); await new Promise(r => setTimeout(r, 300)); rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) })

let n = 0
/** A user with a vault that requires protocol 2 (what a migrated vault looks like), and a device factory. */
async function world() {
  const name = `user${Date.now().toString(36)}${n++}`
  const first = new Hub({ base })
  await first.register(name, 'correct horse battery', 'device-a')
  const { id: vault } = await first.createVault('notes')
  const patch = await fetch(`${base}/v1/vaults/${vault}`, { method: 'PATCH', headers: { Authorization: `Bearer ${first.token}`, 'Content-Type': 'application/json', 'X-Nevis-Api': '2' }, body: JSON.stringify({ min_api: 2 }) })
  assert.equal(patch.status, 200)
  const device = async (label, hub) => {
    if (!hub) { hub = new Hub({ base }); await hub.login(name, 'correct horse battery', label) }
    const store = new MemoryStore(core), bookkeeping = new MemoryBookkeeping()
    const cfg = { hub, vault, account: `${name}@test`, core, store, bookkeeping }
    return { hub, store, bookkeeping, cfg, sync: () => syncOnce(cfg) }
  }
  return { name, vault, first, device }
}

const PID = '11111111-1111-4111-8111-111111111111'
const bid = i => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
const page = texts => ({ id: PID, title: 'T', updatedAt: 100, deletedAt: null, content: { type: 'doc', attrs: { blockIdentityVersion: 1 }, content: texts.map((t, i) => ({ type: 'paragraph', attrs: { blockId: bid(i + 1), textAlign: null }, content: [{ type: 'text', text: t }] })) } })
const texts = blob => JSON.parse(core.page_state_project(blob)).content.content.map(p => p.content[0].text)
const path = `pages-state/${PID}.bin`
const equalStores = (a, b) => assert.deepEqual([...a.files].map(([p, v]) => [p, Buffer.from(v).toString('hex')]).sort(), [...b.files].map(([p, v]) => [p, Buffer.from(v).toString('hex')]).sort())

test('a file made on one device reaches the other, byte for byte', async () => {
  const w = await world(), a = await w.device('a', w.first), b = await w.device('b')
  const base0 = page(['alpha', 'beta', 'سلام'])
  a.store.put(path, core.page_state_from_page(PID, JSON.stringify(base0)))
  a.store.put('kv/settings.json', core.canonical_json('{"theme":"dark","n":1}'))
  a.store.put('databases/views/v1.json', core.canonical_json('{"id":"v1","revision":1,"updatedAt":1,"lastOperationId":"a","name":"A","deletedAt":null}'))
  let r = await a.sync()
  assert.deepEqual(r.errors, [])
  assert.equal(r.uploaded.length, 3)
  r = await b.sync()
  assert.deepEqual(r.errors, [])
  assert.equal(r.downloaded.length, 3)
  equalStores(a.store, b.store)
  assert.deepEqual((await a.sync()).uploaded, [], 'a second round has nothing to do')
  assert.deepEqual((await b.sync()).downloaded, [])
})

test('edits to different blocks on two devices merge, and both end up identical', async () => {
  const w = await world(), a = await w.device('a', w.first), b = await w.device('b')
  const base0 = page(['alpha', 'beta', 'gamma'])
  a.store.put(path, core.page_state_from_page(PID, JSON.stringify(base0)))
  await a.sync(); await b.sync()
  const edit = (store, to) => store.put(path, core.page_state_ingest(store.files.get(path), JSON.stringify(base0), JSON.stringify(page(to))))
  edit(a.store, ['ALPHA', 'beta', 'gamma'])
  edit(b.store, ['alpha', 'beta', 'GAMMA'])
  await a.sync()                       // a's edit is on the server
  let rb = await b.sync()              // b meets it as a conflict, merges and uploads
  assert.deepEqual(rb.errors, [])
  assert.deepEqual(rb.merged, [path])
  await a.sync()
  assert.deepEqual(texts(a.store.files.get(path)), ['ALPHA', 'beta', 'GAMMA'])
  equalStores(a.store, b.store)
  assert.deepEqual((await b.sync()).uploaded, [])
})

test('the order of the two devices does not change the merged page', async () => {
  const results = []
  for (const order of [['a', 'b'], ['b', 'a']]) {
    const w = await world(), d = { a: await w.device('a', w.first), b: await w.device('b') }
    const base0 = page(['one', 'two'])
    d.a.store.put(path, core.page_state_from_page(PID, JSON.stringify(base0)))
    await d.a.sync(); await d.b.sync()
    const edit = (s, to) => s.put(path, core.page_state_ingest(s.files.get(path), JSON.stringify(base0), JSON.stringify(page(to))))
    edit(d.a.store, ['ONE', 'two']); edit(d.b.store, ['one', 'TWO'])
    for (const x of order) await d[x].sync()
    for (const x of ['a', 'b', 'a', 'b']) await d[x].sync()
    results.push(texts(d.a.store.files.get(path)), texts(d.b.store.files.get(path)))
  }
  for (const r of results) assert.deepEqual(r, ['ONE', 'TWO'])
})

test('a deletion travels, and the deleted copy is kept aside', async () => {
  const w = await world(), a = await w.device('a', w.first), b = await w.device('b')
  a.store.put('kv/tags.json', core.canonical_json('{"x":1}'))
  await a.sync(); await b.sync()
  await a.store.remove('kv/tags.json')
  const ra = await a.sync()
  assert.deepEqual(ra.deleted, ['kv/tags.json'])
  const rb = await b.sync()
  assert.deepEqual(rb.deleted, ['kv/tags.json'])
  assert.equal(b.store.files.has('kv/tags.json'), false)
  assert.equal(b.store.trashed.length, 1, 'the removed file is in the sync trash')
})

test('many deletions at once are held until the person confirms', async () => {
  const w = await world(), a = await w.device('a', w.first), b = await w.device('b')
  for (let i = 0; i < 12; i++) a.store.put(`kv/f${i}.json`, core.canonical_json(`{"i":${i}}`))
  await a.sync(); await b.sync()
  for (let i = 0; i < 12; i++) await a.store.remove(`kv/f${i}.json`)
  let r = await a.sync()
  assert.deepEqual(r.errors, [])
  assert.equal(r.held.length, 12)
  assert.deepEqual(r.deleted, [])
  assert.equal((await b.sync()).downloaded.length, 0)
  assert.equal(b.store.files.size, 12, 'nothing was deleted on the server meanwhile')
  await allowHeldDeletes(a.bookkeeping)
  r = await a.sync()
  assert.deepEqual(r.errors, [])
  assert.equal(r.deleted.length, 12)
  // the other device holds a mass deletion that arrives from elsewhere too, and keeps its files until the person agrees
  const rb = await b.sync()
  assert.equal(rb.held.length, 12)
  assert.equal(b.store.files.size, 12)
  await allowHeldDeletes(b.bookkeeping)
  assert.equal((await b.sync()).deleted.length, 12)
  assert.equal(b.store.trashed.length, 12)
})

test('two edits of a database record merge into one; the loser is not lost', async () => {
  const w = await world(), a = await w.device('a', w.first), b = await w.device('b')
  const rec = (rev, name) => core.canonical_json(JSON.stringify({ id: 'v', revision: rev, updatedAt: rev, lastOperationId: `op${rev}${name}`, name, deletedAt: null }))
  a.store.put('databases/views/v.json', rec(1, 'base'))
  await a.sync(); await b.sync()
  a.store.put('databases/views/v.json', rec(2, 'from-a'))
  b.store.put('databases/views/v.json', rec(3, 'from-b'))
  await a.sync()
  const r = await b.sync()
  assert.deepEqual(r.merged, ['databases/views/v.json'])
  await a.sync()
  equalStores(a.store, b.store)
  assert.equal(JSON.parse(a.store.text('databases/views/v.json')).name, 'from-b', 'the higher revision wins')
  assert.equal(b.store.trashed.length, 1, 'the other complete version is kept')
})

test('a file that cannot be merged keeps the server copy and sets ours aside', async () => {
  const w = await world(), a = await w.device('a', w.first), b = await w.device('b')
  a.store.put('kv/theme.json', core.canonical_json('{"t":"base"}'))
  await a.sync(); await b.sync()
  a.store.put('kv/theme.json', core.canonical_json('{"t":"a"}'))
  b.store.put('kv/theme.json', core.canonical_json('{"t":"b"}'))
  await a.sync()
  const r = await b.sync()
  assert.deepEqual(r.conflicts, ['kv/theme.json'])
  assert.equal(JSON.parse(b.store.text('kv/theme.json')).t, 'a')
  assert.equal(JSON.parse(Buffer.from(b.store.trashed[0].bytes).toString()).t, 'b', 'our version is kept')
})

test('flashcard schedules from two devices are combined, not replaced', async () => {
  const w = await world(), a = await w.device('a', w.first), b = await w.device('b')
  a.store.put('kv/srs.json', core.canonical_json('{"c1":{"last":1,"reps":1,"due":2}}'))
  await a.sync(); await b.sync()
  a.store.put('kv/srs.json', core.canonical_json('{"c1":{"last":10,"reps":2,"due":9},"c2":{"last":3,"reps":1,"due":4}}'))
  b.store.put('kv/srs.json', core.canonical_json('{"c1":{"last":1,"reps":1,"due":2},"c3":{"last":5,"reps":1,"due":6}}'))
  await a.sync()
  const r = await b.sync()
  assert.deepEqual(r.merged, ['kv/srs.json'])
  await a.sync()
  equalStores(a.store, b.store)
  const srs = JSON.parse(a.store.text('kv/srs.json'))
  assert.deepEqual(Object.keys(srs).sort(), ['c1', 'c2', 'c3'])
  assert.equal(srs.c1.last, 10, 'the more recent review of a card wins')
})

test('unrelated page states (different genesis) are never merged', async () => {
  const w = await world(), a = await w.device('a', w.first), b = await w.device('b')
  a.store.put(path, core.page_state_from_page(PID, JSON.stringify(page(['mine']))))
  b.store.put(path, core.page_state_from_page(PID, JSON.stringify(page(['theirs']))))
  await a.sync()
  const r = await b.sync()
  assert.deepEqual(r.conflicts, [path])
  assert.deepEqual(texts(b.store.files.get(path)), ['mine'])
  assert.equal(b.store.trashed.length, 1)
})

test('a database page (not a state) syncs as JSON and merges cell by cell', async () => {
  const w = await world(), a = await w.device('a', w.first), b = await w.device('b')
  const cell = (v, counter, dev) => ({ value: { kind: 'number', value: v }, stamp: { counter, deviceId: dev, opId: 'x' } })
  const dbpage = (rev, at, cells) => core.canonical_json(JSON.stringify({ id: 'tbl1', title: 'T', updatedAt: at, recordMeta: { format: 1, revision: rev, lastOperationId: `op${rev}` }, database: { format: 1, sourceId: 's', revision: rev, cells, allocatedIds: {} } }))
  a.store.put('pages/tbl1.json', dbpage(1, 1, {}))
  await a.sync(); await b.sync()
  a.store.put('pages/tbl1.json', dbpage(2, 100, { cost: cell(10, 2, 'D1') }))
  b.store.put('pages/tbl1.json', dbpage(2, 90, { notes: cell(7, 2, 'D2') }))
  await a.sync()
  const r = await b.sync()
  assert.deepEqual(r.merged, ['pages/tbl1.json'])
  await a.sync()
  equalStores(a.store, b.store)
  const cells = JSON.parse(a.store.text('pages/tbl1.json')).database.cells
  assert.deepEqual(Object.keys(cells).sort(), ['cost', 'notes'])
})

test('a page that has a state is not also synced as JSON', async () => {
  const w = await world(), a = await w.device('a', w.first), b = await w.device('b')
  a.store.put(path, core.page_state_from_page(PID, JSON.stringify(page(['x']))))
  a.store.put(`pages/${PID}.json`, JSON.stringify(page(['x']))) // the derived copy
  await a.sync(); await b.sync()
  assert.equal(b.store.files.has(`pages/${PID}.json`), false)
  assert.equal(b.store.files.has(path), true)
})

test('paths this device cannot hold are left alone, on the server too', async () => {
  const w = await world(), a = await w.device('a', w.first), b = await w.device('b')
  // an attachment, as the desktop uploads it (the web does not sync attachments yet)
  const att = new Uint8Array([1, 2, 3])
  await w.first.putBlob(w.vault, att)
  const { createHash } = await import('node:crypto')
  await w.first.commit(w.vault, 'op-attachment-1', [{ op: 'put', path: 'files/ab/abcdef', base_rev: 0, sha256: createHash('sha256').update(att).digest('hex') }])
  a.store.put('kv/unknown-setting.json', core.canonical_json('{"x":1}'))
  a.store.put('kv/tags.json', core.canonical_json('{"t":1}'))
  await a.sync()
  b.store.accepts = p => p.startsWith('kv/tags')
  for (let i = 0; i < 3; i++) {
    const r = await b.sync()
    assert.deepEqual(r.errors, [])
    assert.deepEqual(r.deleted, [], 'a file never stored here is not "deleted here"')
  }
  assert.deepEqual([...b.store.files.keys()], ['kv/tags.json'])
  const remote = (await w.first.snapshot(w.vault)).files.map(f => f.path).sort()
  assert.deepEqual(remote, ['files/ab/abcdef', 'kv/tags.json', 'kv/unknown-setting.json'], 'the server still has everything')
})

test('another account never syncs into this vault', async () => {
  const w = await world(), a = await w.device('a', w.first)
  a.store.put('kv/x.json', core.canonical_json('{}'))
  await a.sync()
  a.cfg.account = 'someone-else@test'
  await assert.rejects(syncOnce(a.cfg), e => e instanceof HubError && e.code === 'account_changed')
})

test('a vault that needs protocol 2 refuses a client that does not speak it', async () => {
  const w = await world()
  const old = await fetch(`${base}/v1/vaults/${w.vault}/state`, { headers: { Authorization: `Bearer ${w.first.token}` } })
  assert.equal(old.status, 426)
  assert.equal((await old.json()).error, 'upgrade_required')
  const hub = new Hub({ base, token: w.first.token, fetch: (u, i) => fetch(u, { ...i, headers: { ...i.headers, 'X-Nevis-Api': '1' } }) })
  await assert.rejects(hub.state(w.vault), e => e instanceof HubError && e.code === 'upgrade_required')
})

test('a changed epoch (server restored) starts over without deleting anything', async () => {
  const w = await world(), a = await w.device('a', w.first)
  a.store.put('kv/keep.json', core.canonical_json('{"k":1}'))
  await a.sync()
  const st = await a.bookkeeping.load(); st.epoch = 'other'; await a.bookkeeping.save(st)
  const r = await a.sync()
  assert.deepEqual(r.deleted, [])
  assert.equal(a.store.files.has('kv/keep.json'), true)
})
