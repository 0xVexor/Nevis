// yrs (Rust, page_state.rs) <-> yjs + @tiptap/y-tiptap compatibility. Go/no-go for the web client.
// Needs fixtures from `cargo test export_yjs_fixtures -- --ignored`; run it through scripts/yjs-compat.sh.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import * as Y from 'yjs'
import { getSchema } from '@tiptap/core'
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap'

const dir = process.env.NEVIS_YJS_FIXTURES
const HEADER = 44
if (!dir || !existsSync(dir)) throw new Error('set NEVIS_YJS_FIXTURES to the folder written by export_yjs_fixtures')

// Same inert browser hosts as mcp-editor-features.test.mjs: the extensions only need their schema here.
globalThis.window = { addEventListener() {}, dispatchEvent() {} }
globalThis.localStorage = { getItem() { return null }, setItem() {} }
globalThis.document = { documentElement: { dataset: {} }, body: {} }
globalThis.getComputedStyle = () => ({ colorScheme: 'light' })
globalThis.MutationObserver = class { observe() {} }
const { extensions } = await import('../../src/editor/extensions.ts')
const schema = getSchema(extensions)

const names = readdirSync(dir).filter(f => f.endsWith('.state.bin')).map(f => f.replace('.state.bin', ''))
const read = f => readFileSync(join(dir, f))
const header = blob => blob.subarray(0, HEADER)
const payload = blob => blob.subarray(HEADER)
const withPayload = (blob, update) => {
  const out = Buffer.from(header(blob))
  out.writeUInt32LE(update.length, HEADER - 4)
  return Buffer.concat([out, Buffer.from(update)])
}
// ProseMirror JSON as the schema sees it: defaults filled in, so "missing" and "default" attrs compare equal.
const norm = json => schema.nodeFromJSON(json).toJSON()
const docOf = blob => { const d = new Y.Doc(); Y.applyUpdate(d, payload(blob)); return d }
const contentOf = doc => yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment('prosemirror'), schema)

test('fixtures exist', () => assert.ok(names.length >= 3, `found ${names}`))

for (const name of names) {
  test(`${name}: y-tiptap reads the page Rust wrote`, () => {
    const blob = read(`${name}.state.bin`)
    const rust = JSON.parse(read(`${name}.projected.json`)).content
    const node = contentOf(docOf(blob))
    node.check() // the real TipTap schema accepts the structure
    // the doc node's own attrs live in Map "meta" (y-prosemirror does not keep root attrs)
    const meta = Object.fromEntries(docOf(blob).getMap('meta').entries())
    const js = { ...node.toJSON(), attrs: { ...node.toJSON().attrs, ...meta } }
    assert.deepEqual(norm(js), norm(rust))
  })
}

// JS edits -> Rust. y-tiptap makes edits; the result is wrapped in the same NVPS header and handed back to Rust.
const edits = {
  // edit text inside the first paragraph that has any
  text(doc) {
    const frag = doc.getXmlFragment('prosemirror')
    const find = n => { for (const c of n.toArray?.() ?? []) { if (c.nodeName === 'paragraph' && c.length) { const t = c.get(0); if (t.toString) return t } const r = c.toArray ? find(c) : null; if (r) return r } return null }
    const t = find(frag)
    if (!t) return false
    t.insert(0, 'JS:')
    return true
  },
}

test('JS edit -> Rust projects the same page', () => {
  const out = join(dir, 'js')
  mkdirSync(out, { recursive: true })
  let edited = 0
  for (const name of names) {
    const blob = read(`${name}.state.bin`)
    const doc = docOf(blob)
    if (!edits.text(doc)) continue
    // expected = what Rust projected before the edit, with the same edit applied by hand (no schema defaults filled in)
    const expected = { content: JSON.parse(read(`${name}.projected.json`)).content }
    const firstText = n => n.type === 'text' ? n : (n.content ?? []).map(firstText).find(Boolean)
    const para = n => n.type === 'paragraph' && n.content?.some(c => c.type === 'text') ? n : (n.content ?? []).map(para).find(Boolean)
    const hit = firstText(para(expected.content))
    hit.text = 'JS:' + hit.text
    writeFileSync(join(out, `${name}.state.bin`), withPayload(blob, Y.encodeStateAsUpdate(doc)))
    writeFileSync(join(out, `${name}.expected.json`), JSON.stringify(expected))
    edited++
  }
  assert.ok(edited >= 2)
})

test('concurrent JS and Rust edits (setup)', () => {
  const base = read('merge.base.bin'), rustBlob = read('merge.rust.bin')
  const doc = docOf(base)
  const para = doc.getXmlFragment('prosemirror').get(0)
  para.get(0).insert(0, 'JS:')
  mkdirSync(join(dir, 'js'), { recursive: true })
  writeFileSync(join(dir, 'js/merge.js.bin'), withPayload(base, Y.encodeStateAsUpdate(doc)))
  Y.applyUpdate(doc, payload(rustBlob)) // what a JS device holds once both edits have arrived
  const expected = contentOf(doc).toJSON()
  expected.attrs = { ...expected.attrs, ...Object.fromEntries(doc.getMap('meta').entries()) }
  writeFileSync(join(dir, 'js/merge.expected.json'), JSON.stringify({ content: expected }))
  const texts = expected.content.map(p => p.content[0].text)
  assert.deepEqual(texts, ['JS:alpha', 'beta!'])
})

test('JS builds a page from ProseMirror JSON and Rust reads it', () => {
  const rust = JSON.parse(read('structure.projected.json')).content
  const doc = new Y.Doc()
  prosemirrorJSONToYXmlFragment(schema, rust, doc.getXmlFragment('prosemirror'))
  for (const [k, v] of Object.entries(rust.attrs ?? {})) doc.getMap('meta').set(k, v)
  for (const k of ['id', 'title', 'updatedAt', 'deletedAt']) doc.getMap('page').set(k, JSON.parse(read('structure.page.json'))[k])
  const out = join(dir, 'js')
  mkdirSync(out, { recursive: true })
  const blob = read('structure.state.bin')
  writeFileSync(join(out, 'built.state.bin'), withPayload(blob, Y.encodeStateAsUpdate(doc)))
  writeFileSync(join(out, 'built.expected.json'), JSON.stringify({ content: rust }))
})

// Phase 2 (after `cargo test import_yjs_edits`): what Rust read from the JS-written states is the page JS meant.
// Compared modulo schema defaults: y-tiptap drops null attrs and fills defaults (dir: auto, rowspan: 1, ...), Rust keeps
// exactly what it was given. Both mean the same page to the editor, which is what this asserts.
if (process.env.NEVIS_YJS_PHASE === 'verify') {
  const jsDir = join(dir, 'js')
  const got = readdirSync(jsDir).filter(f => f.endsWith('.got.json')).map(f => f.replace('.got.json', ''))
  test('Rust read every JS-written state', () => assert.ok(got.length >= 3, `found ${got}`))
  for (const name of got) {
    test(`${name}: Rust projects what JS wrote`, () => {
      const rust = JSON.parse(readFileSync(join(jsDir, `${name}.got.json`))).content
      const want = JSON.parse(readFileSync(join(jsDir, `${name}.expected.json`))).content
      assert.deepEqual(norm(rust), norm(want))
    })
  }
}
