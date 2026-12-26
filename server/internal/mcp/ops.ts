import * as Y from 'yjs'
import {
  FRAME,
  b64urlEncode,
  decodeEvt,
  decodeFrame,
  decodeRec,
  decodeSnap,
  encodeYUpdate,
  type RecPayload,
} from '../../../packages/protocol/src/index'
import { REVIEW_KIND } from '../../../packages/core/src/cards'
import { VERSION_KIND } from '../../../packages/core/src/versions'
import { LruCache, contentKey, decodeB64 } from './native'

export const BODY_FRAGMENT = 'body'

export interface OpInput {
  doc: string
  p: string
  t: string
  pg?: boolean
}

export interface PageState {
  id: string
  kind: string
  title: string
  parent: string
  sortKey: string
  trashed: boolean
  trashedAt: number
  icon: string
  createdAt: number
  isFolder: boolean
  isList: boolean
  isBoard: boolean
  locked: boolean
  /** The parts of the page body, in op order, not decoded. Read them with `withPageDoc` or a page reader. */
  body: BodyPart[]
}

export type FieldStore = Map<string, Map<string, { val: unknown; hlc: string }>>

export interface OpEvent { id: string; ent: string; kind: string; hlc: string; body: string }

/** A page version without the page itself. `key` is the content key of its JSON text. */
export interface VersionInfo { id: string; at: number; manual: boolean; label: string; words: number; key: string }

/** One op that holds a part of a page body. The bytes are decoded only when a tool reads that page. */
interface BodyPart { p: string; snap: boolean }

type SnapFields = [field: string, val: unknown, hlc: string][]
type DecodedOp =
  | { kind: 'rec'; rec: RecPayload }
  | { kind: 'evt'; event: Omit<OpEvent, 'ent'>; versions: VersionInfo[] }
  | { kind: 'snap'; fields: SnapFields; events: Omit<OpEvent, 'ent'>[]; versions: VersionInfo[]; hasBody: boolean }

// The engine lives as long as the server, and an op never changes. So decoded ops and rendered pages are kept between calls, keyed by a hash
// of the CONTENT: an edit makes a new key, and two workspaces can only share an entry for identical bytes. Costs are in characters.
const decodedOps = new LruCache<DecodedOp>(24_000_000)
const pageResults = new LruCache<Record<string, unknown>>(24_000_000)

const FRAME_KINDS = new Set<number>(Object.values(FRAME))
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** The frame kind is the first byte: the first two base64url characters. */
function peekFrameKind(p: string): number {
  if (p.length < 2) return 0
  const hi = B64.indexOf(p[0]!), lo = B64.indexOf(p[1]!)
  if (hi < 0 || lo < 0) return 0
  const kind = (hi << 2) | (lo >> 4)
  return FRAME_KINDS.has(kind) ? kind : 0
}

function countWords(json: string): number {
  const text = (n: { text?: string; content?: unknown[] } | undefined): string =>
    !n ? '' : (n.text ?? ((n.content ?? []) as { text?: string; content?: unknown[] }[]).map(text).join(' '))
  try { return text(JSON.parse(json)).split(/\s+/).filter(Boolean).length } catch { return 0 }
}

function versionInfo(id: string, kind: string, body: unknown): VersionInfo[] {
  if (kind !== VERSION_KIND) return []
  const b = body as { at?: number; manual?: boolean; label?: string; json?: string } | null
  if (typeof b?.json !== 'string') return []
  return [{ id, at: Number(b.at) || 0, manual: !!b.manual, label: String(b.label ?? ''), words: countWords(b.json), key: contentKey(b.json) }]
}

function decodeOp(p: string): DecodedOp | null {
  const key = contentKey(p)
  const hit = decodedOps.get(key)
  if (hit) return hit
  let frame: ReturnType<typeof decodeFrame>
  try {
    frame = decodeFrame(decodeB64(p))
  } catch {
    return null
  }
  let out: DecodedOp
  let cost = 200
  if (frame.kind === FRAME.rec) {
    out = { kind: 'rec', rec: decodeRec(frame.data) }
    cost += p.length
  } else if (frame.kind === FRAME.evt) {
    const e = decodeEvt(frame.data)
    out = { kind: 'evt', event: { id: e.id, kind: e.kind, hlc: e.h, body: e.kind === REVIEW_KIND ? JSON.stringify(e.body) : '' }, versions: versionInfo(e.id, e.kind, e.body) }
    cost += out.event.body.length
  } else if (frame.kind === FRAME.snap) {
    const snap = decodeSnap(frame.data)
    const fields: SnapFields = []
    for (const [f, [val, hlc]] of Object.entries(snap.fields)) {
      try { fields.push([f, JSON.parse(val), hlc]) } catch { /* ignore */ }
    }
    const events = snap.events.filter(e => e.kind === REVIEW_KIND).map(e => ({ id: e.id, kind: e.kind, hlc: e.hlc, body: JSON.stringify(e.body) }))
    out = { kind: 'snap', fields, events, versions: snap.events.flatMap(e => versionInfo(e.id, e.kind, e.body)), hasBody: snap.state.length > 0 }
    cost += JSON.stringify(fields).length + JSON.stringify(events).length
  } else {
    return null
  }
  decodedOps.set(key, out, cost)
  return out
}

/** The ops of one entity, in order; none when it is purged. */
export function bodyOps(ops: OpInput[], doc: string): OpInput[] {
  const own = ops.filter(o => o.doc === doc)
  return own.some(o => o.pg) ? [] : own
}

export function changesBody(p: string): boolean {
  const kind = peekFrameKind(p)
  return kind === FRAME.yupd || kind === FRAME.snap
}

/** The page versions in an op. */
export function versionInfos(p: string): VersionInfo[] {
  const kind = peekFrameKind(p)
  if (kind !== FRAME.evt && kind !== FRAME.snap) return []
  const d = decodeOp(p)
  return d && d.kind !== 'rec' ? d.versions : []
}

/** The Yjs updates of a page body. An op with bad base64 is skipped. */
function decodeBody(parts: BodyPart[]): Uint8Array[] {
  const out: Uint8Array[] = []
  for (const part of parts) {
    let data: Uint8Array
    try {
      data = decodeFrame(decodeB64(part.p)).data
    } catch {
      continue
    }
    if (part.snap) {
      // Layout: u32 length of the JSON, the JSON, the Yjs state. decodeOp already checked the JSON.
      const n = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0)
      data = data.subarray(4 + n)
    }
    out.push(data)
  }
  return out
}

export function applyAllOps(ops: OpInput[]) {
  const fields: FieldStore = new Map()
  const bodies = new Map<string, BodyPart[]>()
  const eventOps: { ent: string; p: string }[] = []
  const purged = new Set<string>()

  const putField = (ent: string, f: string, val: unknown, hlc: string) => {
    let m = fields.get(ent)
    if (!m) fields.set(ent, (m = new Map()))
    const cur = m.get(f)
    if (cur && cur.hlc >= hlc) return
    m.set(f, { val, hlc })
  }
  const addBody = (doc: string, part: BodyPart) => {
    const list = bodies.get(doc)
    if (list) list.push(part)
    else bodies.set(doc, [part])
  }

  for (const op of ops) {
    if (op.pg) {
      purged.add(op.doc)
      fields.delete(op.doc)
      bodies.delete(op.doc)
      continue
    }
    if (purged.has(op.doc)) continue
    const kind = peekFrameKind(op.p)
    if (kind === FRAME.yupd) {
      addBody(op.doc, { p: op.p, snap: false })
    } else if (kind === FRAME.evt) {
      eventOps.push({ ent: op.doc, p: op.p })
    } else if (kind === FRAME.rec) {
      const d = decodeOp(op.p)
      if (d?.kind !== 'rec') continue
      if (d.rec.kind !== undefined) putField(op.doc, '$kind', d.rec.kind, d.rec.h)
      for (const [f, v] of Object.entries(d.rec.set)) putField(op.doc, f, v, d.rec.h)
    } else if (kind === FRAME.snap) {
      const d = decodeOp(op.p)
      if (d?.kind !== 'snap') continue
      for (const [f, val, hlc] of d.fields) putField(op.doc, f, val, hlc)
      if (d.events.length) eventOps.push({ ent: op.doc, p: op.p })
      if (d.hasBody) addBody(op.doc, { p: op.p, snap: true })
    }
  }

  /** The flashcard reviews, in op order. They are decoded only when a tool asks for them: the other events are page versions, and each one
   *  holds a whole page. */
  const readReviews = (): OpEvent[] => {
    const out: OpEvent[] = []
    for (const o of eventOps) {
      const d = decodeOp(o.p)
      if (d?.kind === 'evt') { if (d.event.kind === REVIEW_KIND) out.push({ ...d.event, ent: o.ent }) }
      else if (d?.kind === 'snap') for (const e of d.events) out.push({ ...e, ent: o.ent })
    }
    return out
  }

  return { fields, bodies, readReviews }
}

export function getWorkspaceSettings(fields: FieldStore, wsId: string) {
  const wsMap = fields.get(wsId)
  const getBool = (key: string) => wsMap?.get(key)?.val === true
  const inboxId = typeof wsMap?.get('inbox')?.val === 'string' ? (wsMap.get('inbox')!.val as string) : ''
  return { getBool, inboxId }
}

export function readPages(ops: OpInput[], wsId: string): PageState[] {
  const { fields, bodies } = applyAllOps(ops)
  const { getBool } = getWorkspaceSettings(fields, wsId)
  const out: PageState[] = []
  for (const [id, m] of fields) {
    const kind = m.get('$kind')?.val
    if (kind !== 'page' && kind !== 'database') continue
    const str = (k: string, d = '') => (typeof m.get(k)?.val === 'string' ? (m.get(k)!.val as string) : d)
    out.push({
      id,
      kind: String(kind),
      title: str('title'),
      parent: str('parent'),
      sortKey: str('sortKey'),
      trashed: m.get('trashed')?.val === true,
      trashedAt: Number(m.get('trashedAt')?.val ?? 0),
      icon: str('icon'),
      createdAt: Number(m.get('createdAt')?.val ?? 0),
      isFolder: getBool('folder:' + id),
      isList: getBool('list:' + id),
      isBoard: getBool('board:' + id),
      locked: getBool('lock:' + id),
      body: bodies.get(id) ?? [],
    })
  }
  return out
}

/** Runs `read` on a temporary Y.Doc with the body of `page`. */
export function withPageDoc<T>(page: PageState, read: (ydoc: Y.Doc, frag: Y.XmlFragment) => T): T {
  const ydoc = new Y.Doc()
  try {
    for (const u of decodeBody(page.body)) Y.applyUpdate(ydoc, u)
    return read(ydoc, ydoc.getXmlFragment(BODY_FRAGMENT))
  } finally {
    ydoc.destroy()
  }
}

const pageReaders = new Map<string, (frag: Y.XmlFragment, pageId: string) => unknown>()

/** Defines a value that is computed from a page body and kept until that body changes. `read` must use only its arguments, and callers must
 *  not change the result. To load the Yjs document is most of the work, so the first use of a page computes the values of ALL readers. */
export function definePageReader<T>(name: string, read: (frag: Y.XmlFragment, pageId: string) => T): (page: PageState) => T {
  pageReaders.set(name, read)
  return page => {
    const content = `${page.id}:${contentKey(page.body.map(b => b.p).join('.'))}`
    const hit = pageResults.get(content)
    if (hit) return hit[name] as T
    const values = withPageDoc(page, (_ydoc, frag) =>
      Object.fromEntries([...pageReaders].map(([n, r]) => [n, r(frag, page.id)])))
    pageResults.set(content, values, JSON.stringify(values).length + 200)
    return values[name] as T
  }
}

/** Loads encoded document frames into a temporary Y.Doc, runs `mutate`, and encodes the minimal diff update. */
export function mutateYDoc(updatesJson: string, mutate: (ydoc: Y.Doc, frag: Y.XmlFragment) => boolean | void): string {
  const updates = (JSON.parse(updatesJson) as string[]).map(decodeB64)
  const ydoc = new Y.Doc()
  try {
    for (const p of updates) {
      const f = decodeFrame(p)
      if (f.kind === FRAME.yupd) Y.applyUpdate(ydoc, f.data)
      else if (f.kind === FRAME.snap) {
        const s = decodeSnap(f.data)
        if (s.state.length) Y.applyUpdate(ydoc, s.state)
      }
    }
    const before = Y.encodeStateVector(ydoc)
    let commit = true
    ydoc.transact(() => {
      const res = mutate(ydoc, ydoc.getXmlFragment(BODY_FRAGMENT))
      if (res === false) commit = false
    }, 'mcp')
    if (!commit) return ''
    const diff = Y.encodeStateAsUpdate(ydoc, before)
    return b64urlEncode(encodeYUpdate(diff))
  } finally {
    ydoc.destroy()
  }
}

/** Locates a `taskItem` by `blockId` or 0-based `ordinal` within a Y.XmlFragment and applies `update`. */
export function updateTaskItemInFragment(
  frag: Y.XmlFragment,
  blockId: string,
  index: number,
  update: (node: Y.XmlElement) => void,
): boolean {
  let found = false
  let seen = 0
  const walk = (node: Y.XmlElement) => {
    if (found) return
    if (node.nodeName === 'taskItem') {
      const bid = String(node.getAttribute('blockId') ?? '')
      if ((blockId && bid === blockId) || (!blockId && seen === index)) {
        update(node)
        found = true
        return
      }
      seen++
    }
    for (let i = 0; i < node.length; i++) {
      const c = node.get(i)
      if (c instanceof Y.XmlElement) walk(c)
    }
  }
  for (let i = 0; i < frag.length; i++) {
    const c = frag.get(i)
    if (c instanceof Y.XmlElement) walk(c)
  }
  return found
}
