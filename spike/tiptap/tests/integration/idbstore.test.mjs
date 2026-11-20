// The IndexedDB adapter of the web sync, on a fake IndexedDB: pages become states and back, edits are folded in, and a tab
// that closes between the two databases never turns into a deleted page. Needs the WASM node build (scripts/websync-test.sh).
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
await import('../../../../db/tests/tools/node_modules/fake-indexeddb/auto/index.mjs')
const { IdbSyncStore, openSyncDb, encodeRecordId, decodeRecordId } = await import('../../src/websync/idbStore.ts')
const core = createRequire(import.meta.url)('../../wasm-out/node/nevis_wasm.js')

const del = name => new Promise(r => { const q = indexedDB.deleteDatabase(name); q.onsuccess = q.onerror = q.onblocked = () => r() })
const openMain = () => new Promise((ok, bad) => {
  const r = indexedDB.open('test.main', 1)
  r.onupgradeneeded = () => { r.result.createObjectStore('pages', { keyPath: 'id' }); r.result.createObjectStore('kv'); r.result.createObjectStore('db_records') }
  r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error)
})
const all = (db, store) => new Promise((ok, bad) => { const q = db.transaction(store).objectStore(store).getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => bad(q.error) })
const put = (db, store, value, key) => new Promise((ok, bad) => { const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(value, key); tx.oncomplete = ok; tx.onerror = () => bad(tx.error) })
const drop = (db, store, key) => new Promise((ok, bad) => { const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).delete(key); tx.oncomplete = ok; tx.onerror = () => bad(tx.error) })

const open = []
async function setup() {
  // a database that still has a connection open cannot be deleted: close what the previous test left
  for (const db of open.splice(0)) db.close()
  await del('test.main'); await del('not.sync')
  let main = null, sync = null
  const mainDb = () => (main ??= openMain().then(d => (open.push(d), d))), syncDb = () => (sync ??= openSyncDb().then(d => (open.push(d), d)))
  const notes = []
  const store = new IdbSyncStore({ main: mainDb, sync: syncDb, core, notify: w => notes.push(w) })
  return { store, notes, main: await mainDb(), sync: await syncDb() }
}

const ID = '11111111-1111-4111-8111-111111111111'
const bid = i => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
const page = (texts, id = ID) => ({ id, title: 'T', updatedAt: 100, deletedAt: null, content: { type: 'doc', attrs: { blockIdentityVersion: 1 }, content: texts.map((t, i) => ({ type: 'paragraph', attrs: { blockId: bid(i + 1), textAlign: null }, content: [{ type: 'text', text: t }] })) } })
const texts = json => JSON.parse(json).content.content.map(p => p.content[0].text)

test('a page of the app becomes a state, and a state that arrives becomes a page', async () => {
  const { store, main, sync, notes } = await setup()
  await put(main, 'pages', page(['one', 'two']))
  await store.prepare()
  const files = await store.list()
  assert.deepEqual([...files.keys()], [`pages-state/${ID}.bin`])
  const blob = await store.read(`pages-state/${ID}.bin`)
  assert.deepEqual(texts(core.page_state_project(blob)), ['one', 'two'])

  // the same page edited on another device arrives as a newer state
  const other = core.page_state_ingest(blob, core.page_state_project(blob), JSON.stringify(page(['one', 'TWO'])))
  await store.write(`pages-state/${ID}.bin`, other)
  assert.deepEqual(texts(JSON.stringify((await all(main, 'pages'))[0])), ['one', 'TWO'])
  assert.equal(notes.at(-1).pages, true)
  const row = (await all(sync, 'states'))[0]
  assert.equal(row.pending, false, 'the projection is done')
  const before = row.blob
  await store.prepare()
  assert.deepEqual((await all(sync, 'states'))[0].blob, before, 'a page that is what its state says is not edited')
})

test('an edit of the page is folded into its state, and a removed page removes it', async () => {
  const { store, main, sync } = await setup()
  await put(main, 'pages', page(['one']))
  await store.prepare()
  const first = (await all(sync, 'states'))[0].blob
  await put(main, 'pages', page(['one edited']))
  await store.prepare()
  const edited = (await all(sync, 'states'))[0].blob
  assert.notDeepEqual(edited, first)
  assert.deepEqual(texts(core.page_state_project(edited)), ['one edited'])
  await drop(main, 'pages', ID)
  await store.prepare()
  assert.deepEqual([...(await store.list()).keys()], [])
})

test('legacy block ids are made unique, exactly as the desktop does', async () => {
  const { store, main } = await setup()
  const legacy = page(['a', 'b'])
  legacy.content.content[0].attrs.blockId = 'b1_0'
  legacy.content.content[1].attrs.blockId = 'b1_1'
  await put(main, 'pages', legacy)
  await store.prepare()
  const ids = (await all(main, 'pages'))[0].content.content.map(b => b.attrs.blockId)
  assert.ok(ids.every(id => !id.startsWith('b1_')) && new Set(ids).size === 2, `ids: ${ids}`)
  const blob = await store.read(`pages-state/${ID}.bin`)
  assert.deepEqual(JSON.parse(core.page_state_project(blob)).content.content.map(b => b.attrs.blockId), ids, 'the stored page is what the state says')
})

test('pages that cannot be states stay plain JSON pages', async () => {
  const { store, main } = await setup()
  await put(main, 'pages', { id: 'tbl1', title: 'Table', content: { type: 'doc' }, database: { format: 1, cells: {} } })
  await put(main, 'pages', { id: 'not-a-uuid', title: 'Old', content: { type: 'doc', content: [{ type: 'paragraph', attrs: { blockId: bid(1) } }] } })
  await put(main, 'pages', { id: ID, title: 'Folder', kind: 'folder', content: { type: 'doc' } })
  await store.prepare()
  assert.deepEqual([...(await store.list()).keys()].sort(), ['pages/not-a-uuid.json', 'pages/tbl1.json', `pages/${ID}.json`].sort())
  const bytes = await store.read('pages/tbl1.json')
  assert.equal(JSON.parse(new TextDecoder().decode(bytes)).title, 'Table')
})

test('a tab that closed between the two databases does not delete the page', async () => {
  const { store, main, sync } = await setup()
  // the state was saved (pending) but the page was never written: what an interrupted `write` leaves behind
  const blob = core.page_state_from_page(ID, JSON.stringify(page(['kept'])))
  await put(sync, 'states', { id: ID, blob, proj: core.page_state_project(blob), mtime: 1, pending: true })
  assert.deepEqual(await all(main, 'pages'), [])
  await store.prepare()
  assert.deepEqual(texts(JSON.stringify((await all(main, 'pages'))[0])), ['kept'], 'the page is restored from its state')
  assert.deepEqual([...(await store.list()).keys()], [`pages-state/${ID}.bin`], 'and the state is still there to be synced')
  assert.equal((await all(sync, 'states'))[0].pending, false)
})

test('kv files and database records map to the vault paths the desktop uses', async () => {
  const { store, main } = await setup()
  await put(main, 'kv', { c1: { last: 5, reps: 1, due: 9 } }, 'srs')
  await put(main, 'kv', { private: true }, 'document-operation/abc') // never leaves the browser
  await put(main, 'db_records', { id: 'v 1', format: 1, revision: 2 }, 'view/v 1')
  await store.prepare()
  const keys = [...(await store.list()).keys()].sort()
  assert.deepEqual(keys, ['databases/views/v~201.json', 'kv/srs.json'])
  assert.equal(new TextDecoder().decode(await store.read('kv/srs.json')), '{"c1":{"due":9,"last":5,"reps":1}}', 'compact, keys sorted, like the desktop')
  await store.write('databases/views/v~201.json', new TextEncoder().encode('{"id":"v 1","format":1,"revision":3}'))
  assert.equal((await all(main, 'db_records'))[0].revision, 3)
  await store.write('kv/srs.json', new TextEncoder().encode('{"c9":{"last":1}}'))
  await store.remove('databases/views/v~201.json')
  assert.deepEqual(await all(main, 'db_records'), [])
  assert.equal(await store.read('kv/other.json'), null)
})

test('the store says which paths it holds and refuses to pretend about the rest', async () => {
  const { store } = await setup()
  for (const p of [`pages-state/${ID}.bin`, 'pages/tbl1.json', 'kv/srs.json', 'databases/views/v.json']) assert.equal(store.accepts(p), true, p)
  for (const p of ['files/ab/abcdef', 'kv/something-else.json', 'databases/unknown-kind/x.json', 'history/p/1.json']) assert.equal(store.accepts(p), false, p)
  await assert.rejects(store.write('files/ab/abcdef', new Uint8Array([1])), /unsupported/)
  await assert.rejects(store.write('kv/something-else.json', new Uint8Array([1])), /unsupported/)
})

test('record ids round-trip through file names', () => {
  for (const id of ['a', 'v 1', 'é/ü', 'x~y', 'سلام']) assert.equal(decodeRecordId(encodeRecordId(id)), id)
  assert.equal(encodeRecordId('v 1'), 'v~201')
})
