// Page history for the MCP tools. A version has the same format as in the app (packages/core/src/versions.ts): an event with the page as
// ProseMirror JSON text. The JSON written here has no default attributes; the app fills them in when it shows or restores a version.
import * as Y from 'yjs'
import { FRAME, b64urlEncode, decodeEvt, decodeFrame, decodeSnap, encodeEvt } from '../../../packages/protocol/src/index'
import { MAX_VERSION_CHARS, VERSION_KIND, thinVersions, type Version } from '../../../packages/core/src/versions'
import { contentKey, decodeB64 } from './native'
import { type OpInput, type VersionInfo, bodyOps, changesBody, mutateYDoc, readPages, versionInfos, withPageDoc } from './ops'
import { renderFragment } from './markdown'

type PMMark = { type: string; attrs?: Record<string, unknown> }
export type PMNode = { type: string; attrs?: Record<string, unknown>; content?: PMNode[]; marks?: PMMark[]; text?: string }

/** Edits by the AI that follow each other share one restore point, but not for longer than this. */
const SHARED_POINT_MS = 30 * 60 * 1000

function textToJson(node: Y.XmlText): PMNode[] {
  const out: PMNode[] = []
  for (const op of node.toDelta() as { insert?: unknown; attributes?: Record<string, unknown> }[]) {
    if (typeof op.insert !== 'string' || !op.insert) continue
    const marks: PMMark[] = []
    for (const [key, value] of Object.entries(op.attributes ?? {})) {
      if (value === null || value === undefined) continue
      const type = key.replace(/--.*$/, '') // y-prosemirror adds "--hash" to marks that can overlap
      const attrs = type === 'link' && typeof value === 'string' ? { href: value } : (value as Record<string, unknown>)
      marks.push(typeof attrs === 'object' && Object.keys(attrs).length ? { type, attrs } : { type })
    }
    out.push(marks.length ? { type: 'text', text: op.insert, marks } : { type: 'text', text: op.insert })
  }
  return out
}

function childrenToJson(parent: Y.XmlFragment): PMNode[] {
  const out: PMNode[] = []
  for (const child of parent.toArray()) {
    if (child instanceof Y.XmlText) out.push(...textToJson(child))
    else if (child instanceof Y.XmlElement) {
      const attrs = Object.fromEntries(Object.entries(child.getAttributes()).filter(([, v]) => v !== null && v !== undefined))
      const content = childrenToJson(child)
      out.push({ type: child.nodeName, ...(Object.keys(attrs).length ? { attrs } : {}), ...(content.length ? { content } : {}) })
    }
  }
  return out
}

export const fragmentToJson = (frag: Y.XmlFragment): PMNode => ({ type: 'doc', content: childrenToJson(frag) })

function appendJson(parent: Y.XmlFragment, nodes: PMNode[]): void {
  let run: { insert: string; attributes: Record<string, unknown> }[] = []
  const flush = () => {
    if (!run.length) return
    const text = new Y.XmlText()
    text.applyDelta(run)
    parent.insert(parent.length, [text])
    run = []
  }
  for (const node of nodes) {
    if (node.type === 'text') {
      if (node.text) run.push({ insert: node.text, attributes: Object.fromEntries((node.marks ?? []).map(m => [m.type, m.attrs ?? {}])) })
      continue
    }
    flush()
    const el = new Y.XmlElement(node.type)
    for (const [k, v] of Object.entries(node.attrs ?? {})) if (v !== null && v !== undefined) el.setAttribute(k, v as string)
    appendJson(el, node.content ?? [])
    parent.insert(parent.length, [el])
  }
  flush()
}

export function writeJson(frag: Y.XmlFragment, doc: PMNode): void {
  if (frag.length > 0) frag.delete(0, frag.length)
  appendJson(frag, doc.content ?? [])
}

/** The JSON text of one version, or null. */
function findVersion(ops: OpInput[], pageId: string, versionId: string): Version | null {
  const read = (id: string, kind: string, body: unknown): Version | null => {
    if (id !== versionId || kind !== VERSION_KIND) return null
    const b = body as { at?: number; manual?: boolean; label?: string; json?: string } | null
    if (typeof b?.json !== 'string') return null
    return { id, page: pageId, at: Number(b.at) || 0, manual: !!b.manual, label: b.label ?? '', json: b.json }
  }
  for (const op of bodyOps(ops, pageId)) {
    if (!versionInfos(op.p).some(v => v.id === versionId)) continue
    const frame = decodeFrame(decodeB64(op.p))
    const events = frame.kind === FRAME.evt ? [decodeEvt(frame.data)] : decodeSnap(frame.data).events
    for (const e of events) {
      const v = read(e.id, e.kind, e.body)
      if (v) return v
    }
  }
  return null
}

const allInfos = (ops: OpInput[], pageId: string): VersionInfo[] => bodyOps(ops, pageId).flatMap(op => versionInfos(op.p))

/** The versions the app shows, newest first. */
export function listPageVersions(opsJson: string, wsId: string, pageId: string, nowMs: number): string {
  const ops = JSON.parse(opsJson) as OpInput[]
  const page = readPages(ops, wsId).find(p => p.id === pageId && !p.trashed)
  if (!page) return JSON.stringify(null)
  if (page.locked) return JSON.stringify({ pageId, title: page.title, locked: true, versions: [] })
  const infos = new Map(allInfos(ops, pageId).map(v => [v.id, v]))
  const versions = thinVersions([...infos.values()].map(v => ({ ...v, page: pageId, json: '' })), nowMs)
    .map(v => ({ versionId: v.id, savedAt: new Date(v.at).toISOString(), manual: v.manual, label: v.label, words: infos.get(v.id)!.words }))
  return JSON.stringify({ pageId, title: page.title, versions })
}

export function readPageVersion(opsJson: string, wsId: string, pageId: string, versionId: string): string {
  const ops = JSON.parse(opsJson) as OpInput[]
  const page = readPages(ops, wsId).find(p => p.id === pageId && !p.trashed)
  if (!page) return JSON.stringify(null)
  if (page.locked) return JSON.stringify({ pageId, versionId, locked: true, markdown: '' })
  const v = findVersion(ops, pageId, versionId)
  if (!v) return JSON.stringify(null)
  const ydoc = new Y.Doc()
  try {
    const frag = ydoc.getXmlFragment('body')
    writeJson(frag, JSON.parse(v.json) as PMNode)
    return JSON.stringify({ pageId, versionId, savedAt: new Date(v.at).toISOString(), manual: v.manual, label: v.label, markdown: renderFragment(frag).markdown })
  } finally {
    ydoc.destroy()
  }
}

/** The update that puts the body of a version back, or '' when there is no such version. */
export function encodeRestoreVersion(updatesJson: string, opsJson: string, pageId: string, versionId: string): string {
  const v = findVersion(JSON.parse(opsJson) as OpInput[], pageId, versionId)
  if (!v) return ''
  const doc = JSON.parse(v.json) as PMNode
  return mutateYDoc(updatesJson, (_ydoc, frag) => writeJson(frag, doc))
}

/** Makes the version that is saved before an edit: {payload} or {skipped}. Without `force` it is skipped while only this device (the MCP
 *  server) changed the page after its last restore point, so a row of small AI edits makes one version and not one per edit. */
export function encodeRestorePoint(opsJson: string, wsId: string, pageId: string, optionsJson: string): string {
  const o = JSON.parse(optionsJson) as { id: string; hlc: string; now: number; device: string; label: string; force: boolean }
  const ops = JSON.parse(opsJson) as OpInput[]
  const page = readPages(ops, wsId).find(p => p.id === pageId)
  if (!page || !page.body.length) return JSON.stringify({ skipped: 'empty' })
  const own = (op: OpInput) => (op.t ?? '').endsWith('-' + o.device)

  let covered = false
  let newest: VersionInfo | null = null
  for (const op of bodyOps(ops, pageId)) {
    const infos = versionInfos(op.p)
    for (const v of infos) if (!newest || v.at >= newest.at) newest = v
    if (changesBody(op.p)) { if (!own(op)) covered = false }
    else if (infos.length && own(op)) covered = infos.some(v => o.now - v.at < SHARED_POINT_MS)
  }
  if (covered && !o.force) return JSON.stringify({ skipped: 'covered' })

  const doc = withPageDoc(page, (_ydoc, frag) => fragmentToJson(frag))
  if (!doc.content?.length) return JSON.stringify({ skipped: 'empty' })
  const json = JSON.stringify(doc)
  if (json.length > MAX_VERSION_CHARS) return JSON.stringify({ skipped: 'too_large' })
  if (newest?.key === contentKey(json)) return JSON.stringify({ skipped: 'same' })
  const payload = encodeEvt({ id: o.id, kind: VERSION_KIND, h: o.hlc, body: { at: o.now, manual: o.force, label: o.label, json } })
  return JSON.stringify({ payload: b64urlEncode(payload) })
}
