// The MCP server writes page bodies and page versions with a script of its own (server/internal/mcp), which does not have the editor's schema.
// These tests run the built script and check its output against the schema.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as Y from 'yjs'
import { beforeAll, describe, expect, it } from 'vitest'
import { b64urlDecode, b64urlEncode, decodeEvt, decodeFrame, encodeRec, encodeYUpdate } from '@nevis/protocol'
import { MAX_DRAWING_SCENE, dropDefaults, project, schema, writeBody, type PMJson } from '../src'
import { allFixtures } from './fixtures'

const WS = '01930000-0000-7000-8000-0000000000f1', PAGE = '01930000-0000-7000-8000-0000000000f2', DEV = '01930000-0000-7000-8000-0000000000f3'
const HLC = `019300000000-0001-${DEV}`
type Op = { doc: string; p: string; t: string }
let mcp: Record<string, (...args: unknown[]) => string>

beforeAll(() => {
  new Function(readFileSync(join(import.meta.dirname, '../../../server/internal/mcp/yjs_bundle.js'), 'utf8'))()
  mcp = (globalThis as unknown as { NevisMCP: typeof mcp }).NevisMCP
})

const payload = (doc: Y.Doc) => b64urlEncode(encodeYUpdate(Y.encodeStateAsUpdate(doc)))
const docOf = (payloads: string[]) => {
  const doc = new Y.Doc()
  for (const p of payloads) Y.applyUpdate(doc, decodeFrame(b64urlDecode(p)).data)
  return doc
}
const pageOf = (json: PMJson) => { const doc = new Y.Doc(); writeBody(doc, json); return [payload(doc)] }
const opsOf = (payloads: string[]): Op[] => [
  { doc: PAGE, t: HLC, p: b64urlEncode(encodeRec({ kind: 'page', h: HLC, set: { title: 'T', trashed: false } })) },
  ...payloads.map(p => ({ doc: PAGE, t: HLC, p })),
]
const valid = (doc: Y.Doc) => schema.nodeFromJSON(project(doc)).check()
const withoutIds = (json: PMJson): PMJson => {
  const { blockId: _drop, ...attrs } = json.attrs ?? {}
  return { ...json, ...(json.attrs ? { attrs } : {}), ...(json.content ? { content: json.content.map(withoutIds) } : {}) }
}

describe('page versions of the MCP server', () => {
  it.each(Object.entries(allFixtures))('%s: a saved version is the same page in the app, and an app version is restored whole', (_name, json) => {
    const body = pageOf(json)
    const page = project(docOf(body))

    const point = JSON.parse(mcp.encodeRestorePoint!(JSON.stringify(opsOf(body)), WS, PAGE, JSON.stringify({ id: PAGE, hlc: HLC, now: 1, device: DEV, label: 'x', force: true })))
    const saved = decodeEvt(decodeFrame(b64urlDecode(point.payload)).data).body as { json: string }
    const inApp = new Y.Doc()
    writeBody(inApp, JSON.parse(saved.json) as PMJson)
    expect(project(inApp)).toEqual(page)

    const other = pageOf({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'other' }] }] })
    const ops = [...opsOf(other), { doc: PAGE, t: HLC, p: point.payload }]
    const update = mcp.encodeRestoreVersion!(JSON.stringify(other), JSON.stringify(ops), PAGE, PAGE)
    expect(project(docOf([...other, update]))).toEqual(page)
  })
})

describe('block edits of the MCP server', () => {
  const idsIn = (json: PMJson): string[] => [...(json.attrs?.blockId ? [String(json.attrs.blockId)] : []), ...(json.content ?? []).flatMap(idsIn)]

  it('delete and move leave a valid page for every block of every fixture', () => {
    let done = 0, refused = 0
    for (const json of Object.values(allFixtures)) {
      const body = pageOf(json)
      const ids = idsIn(project(docOf(body)))
      const attempt = (run: () => { update: string }) => {
        let r: { update: string }
        try { r = run() } catch { refused++; return }
        expect(r.update).not.toBe('')
        valid(docOf([...body, r.update]))
        done++
      }
      for (const id of ids) {
        attempt(() => JSON.parse(mcp.encodeDeleteBlock!(JSON.stringify(body), id, -1)))
        attempt(() => JSON.parse(mcp.encodeMoveBlock!(JSON.stringify(body), id, -1, '{"toIndex":0}', null)))
        for (const after of ids) attempt(() => JSON.parse(mcp.encodeMoveBlock!(JSON.stringify(body), id, -1, JSON.stringify({ afterBlockId: after }), null)))
      }
    }
    expect(done).toBeGreaterThan(200)
    expect(refused).toBeGreaterThan(0)
  })

  it('a move to another page keeps the block as it was', () => {
    const body = pageOf(allFixtures.callout!)
    const target = pageOf(allFixtures.persian!)
    const first = project(docOf(body)).content![0]!
    const r = JSON.parse(mcp.encodeMoveBlock!(JSON.stringify(body), String(first.attrs!.blockId), -1, '{}', JSON.stringify(target)))
    expect(project(docOf([...target, r.targetUpdate])).content!.at(-1)).toEqual(first)
    expect(project(docOf([...body, r.update])).content).toHaveLength(1)
  })
})

describe('drawings of the MCP server', () => {
  const shapes = [
    { id: 'a', type: 'rectangle', x: 0, y: 0, w: 160, h: 80, label: 'کاربر', color: 'blue' },
    { id: 'b', type: 'ellipse', x: 400, y: 0, w: 200, h: 100, label: 'API' },
    { id: 'ab', type: 'arrow', from: 'a', to: 'b', label: 'request' },
  ]
  it('is a drawing block of the schema, and reads back as the same shapes', () => {
    const r = JSON.parse(mcp.encodeCreateBlock!('[]', JSON.stringify({ type: 'drawing', shapes }), -1))
    const doc = docOf([r.update])
    valid(doc)
    const node = dropDefaults(project(doc)).content![0]!
    expect(node.type).toBe('drawing')
    const scene = JSON.parse(node.attrs!.scene as string) as { elements: { id: string; x: number; width: number; boundElements: { id: string }[]; startBinding?: { elementId: string }; endBinding?: { elementId: string }; containerId?: string }[] }
    expect(String(node.attrs!.scene).length).toBeLessThan(MAX_DRAWING_SCENE)
    const el = (id: string) => scene.elements.find(e => e.id === id)!
    expect([el('ab').startBinding!.elementId, el('ab').endBinding!.elementId]).toEqual(['a', 'b'])
    expect(el('a').boundElements.map(b => b.id)).toEqual(['a-label', 'ab'])
    expect(el('a-label').containerId).toBe('a')
    expect(el('ab').x).toBeGreaterThan(160) // the arrow starts outside the box and ends before the other one
    expect(el('ab').x + el('ab').width).toBeLessThan(400)
    const blocks = JSON.parse(mcp.getPageBlocks!(JSON.stringify(opsOf([r.update])), WS, PAGE)).blocks
    expect(blocks[0].shapes).toMatchObject(shapes)
  })
  it.each([
    [[{ type: 'star', x: 0, y: 0 }], 'Unknown shape type'],
    [[{ type: 'rectangle' }], 'must be a number'],
    [[{ type: 'arrow', from: 'x', to: 'y' }], 'not the id of a shape'],
    [[{ id: 'a', type: 'rectangle', x: 0, y: 0 }, { id: 'a', type: 'rectangle', x: 0, y: 0 }], 'Two shapes'],
    [[{ type: 'rectangle', x: 0, y: 0, color: 'url(x)' }], 'Unknown color'],
  ])('refuses %j', (bad, message) => {
    expect(() => mcp.encodeCreateBlock!('[]', JSON.stringify({ type: 'drawing', shapes: bad }), -1)).toThrow(message)
  })
})

describe('replace_page_content', () => {
  it('puts a drawing and an image back where their lines stand, and refuses to drop them', () => {
    const body = pageOf({ type: 'doc', content: [...allFixtures.drawing!.content!, ...allFixtures.image!.content!] })
    const before = project(docOf(body))
    const markdown = JSON.parse(mcp.readPage!(JSON.stringify(opsOf(body)), WS, PAGE)).markdown as string
    expect(markdown).toContain('[Drawing: 1 shape](nevis-drawing://')

    const dropped = JSON.parse(mcp.encodeReplaceYjs!(JSON.stringify(body), '# New', '', '', false))
    expect(dropped.update).toBe('')
    expect(dropped.missing).toHaveLength(2)
    expect(JSON.parse(mcp.encodeReplaceYjs!(JSON.stringify(body), '# New', '', '', true)).update).not.toBe('')

    const [drawing, image] = dropped.missing as string[]
    const kept = JSON.parse(mcp.encodeReplaceYjs!(JSON.stringify(body), `# New\n\n:::callout bulb\n${drawing}\n:::\n\n${image}`, '', '', false))
    const after = docOf([...body, kept.update])
    valid(after)
    const [heading, callout, picture] = project(after).content!
    expect(heading!.type).toBe('heading')
    expect(callout!.content![0]).toEqual(before.content![0])
    expect(withoutIds(picture!)).toEqual(withoutIds(before.content![2]!))
  })
  it('keeps due dates of tasks', () => {
    const body = pageOf(allFixtures.tasks!)
    const markdown = JSON.parse(mcp.readPage!(JSON.stringify(opsOf(body)), WS, PAGE)).markdown as string
    const r = JSON.parse(mcp.encodeReplaceYjs!(JSON.stringify(body), markdown, '', '', false))
    const tasks = JSON.parse(mcp.readPage!(JSON.stringify(opsOf([...body, r.update])), WS, PAGE)).tasks
    expect(tasks.map((t: { text: string; due: string }) => [t.text, t.due])).toEqual([['انجام شده', '2026-12-01'], ['هنوز نه', '']])
  })
})
