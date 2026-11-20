// The WASM build of nevis-core must answer exactly like the native core (cases written by `export_parity_cases`).
// Run through scripts/core-parity.sh, which builds wasm-out/node and exports the cases.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import test from 'node:test'

const dir = process.env.NEVIS_PARITY_DIR
if (!dir) throw new Error('set NEVIS_PARITY_DIR (scripts/core-parity.sh does)')
const wasm = createRequire(import.meta.url)('../../wasm-out/node/nevis_wasm.js')
const cases = JSON.parse(readFileSync(join(dir, 'parity.json'), 'utf8'))

const fromHex = h => Uint8Array.from(h.match(/../g) ?? [], x => parseInt(x, 16))
const toHex = u => Buffer.from(u).toString('hex')
const arg = a => ('b' in a ? fromHex(a.b) : a.s)

test('the WASM build exports every function the cases call', () => {
  for (const f of new Set(cases.map(c => c.fn))) assert.equal(typeof wasm[f], 'function', f)
})

cases.forEach((c, i) => {
  test(`${i} ${c.fn} matches the native result`, () => {
    let got
    try {
      const v = wasm[c.fn](...c.args.map(arg))
      if (c.fn === 'page_state_migrate') {
        // the blob and the page JSON it came with must agree; the random block ids are masked like on the native side
        if (v === undefined) return assert.deepEqual({ migrate_shape: 'null' }, c.expected)
        assert.equal(wasm.page_state_project(v[0]), v[1])
        const strip = n => { if (Array.isArray(n)) n.forEach(strip); else if (n && typeof n === 'object') { if (typeof n.blockId === 'string') n.blockId = n.blockId.startsWith('b1_') ? '<legacy>' : '<id>'; Object.values(n).forEach(strip) } return n }
        return assert.deepEqual({ migrate_shape: new TextDecoder().decode(wasm.canonical_json(JSON.stringify(strip(JSON.parse(v[1]))))) }, c.expected)
      }
      got = { ok: v instanceof Uint8Array ? toHex(v) : v === undefined ? 'null' : String(v) }
    } catch (e) {
      got = { err: e instanceof Error ? e.message : String(e) }
    }
    // an expectation with `project` compares the page the returned state projects to, not its bytes
    if (c.expected.project) {
      const state = got.ok === undefined ? got : { ok: wasm.page_state_project(fromHex(got.ok)) }
      assert.deepEqual(state, c.expected.project)
    } else assert.deepEqual(got, c.expected)
  })
})

test('merging two devices gives the same page whichever side is "local"', () => {
  const ab = cases.filter(c => c.fn === 'page_state_merge' && 'ok' in c.expected)
  assert.equal(ab.length, 2)
  assert.equal(ab[0].expected.ok, ab[1].expected.ok)
  const merged = JSON.parse(wasm.page_state_project(fromHex(ab[0].expected.ok)))
  assert.deepEqual(merged.content.content.map(p => p.content[0].text), ['alpha!', 'beta', 'سلام دنیا'])
})
