import * as Y from 'yjs'
import {
  FRAME,
  b64urlDecode,
  b64urlEncode,
  decodeEvt,
  decodeFrame,
  decodeRec,
  decodeSnap,
  encodeYUpdate,
} from '../../../packages/protocol/src/index'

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
  updates: Uint8Array[]
}

export type FieldStore = Map<string, Map<string, { val: unknown; hlc: string }>>

export function applyAllOps(ops: OpInput[]) {
  const fields: FieldStore = new Map()
  const docUpdates = new Map<string, Uint8Array[]>()
  const events: { id: string; ent: string; kind: string; hlc: string; body: string }[] = []
  const purged = new Set<string>()

  const putField = (ent: string, f: string, val: unknown, hlc: string) => {
    let m = fields.get(ent)
    if (!m) fields.set(ent, (m = new Map()))
    const cur = m.get(f)
    if (cur && cur.hlc >= hlc) return
    m.set(f, { val, hlc })
  }

  for (const op of ops) {
    if (op.pg) {
      purged.add(op.doc)
      fields.delete(op.doc)
      docUpdates.delete(op.doc)
      continue
    }
    if (purged.has(op.doc)) continue
    let frame: ReturnType<typeof decodeFrame>
    try {
      frame = decodeFrame(b64urlDecode(op.p))
    } catch {
      continue
    }
    switch (frame.kind) {
      case FRAME.rec: {
        const rec = decodeRec(frame.data)
        if (rec.kind !== undefined) putField(op.doc, '$kind', rec.kind, rec.h)
        for (const [f, v] of Object.entries(rec.set)) putField(op.doc, f, v, rec.h)
        break
      }
      case FRAME.yupd: {
        let list = docUpdates.get(op.doc)
        if (!list) docUpdates.set(op.doc, (list = []))
        list.push(frame.data)
        break
      }
      case FRAME.evt: {
        const e = decodeEvt(frame.data)
        events.push({ id: e.id, ent: op.doc, kind: e.kind, hlc: e.h, body: JSON.stringify(e.body) })
        break
      }
      case FRAME.snap: {
        const snap = decodeSnap(frame.data)
        for (const [f, [val, hlc]] of Object.entries(snap.fields)) {
          try { putField(op.doc, f, JSON.parse(val), hlc) } catch { /* ignore */ }
        }
        for (const e of snap.events) {
          events.push({ id: e.id, ent: op.doc, kind: e.kind, hlc: e.hlc, body: JSON.stringify(e.body) })
        }
        if (snap.state.length) {
          let list = docUpdates.get(op.doc)
          if (!list) docUpdates.set(op.doc, (list = []))
          list.push(snap.state)
        }
        break
      }
    }
  }

  return { fields, docUpdates, events }
}

export function getWorkspaceSettings(fields: FieldStore, wsId: string) {
  const wsMap = fields.get(wsId)
  const getBool = (key: string) => wsMap?.get(key)?.val === true
  const inboxId = typeof wsMap?.get('inbox')?.val === 'string' ? (wsMap.get('inbox')!.val as string) : ''
  return { getBool, inboxId }
}

export function readPages(ops: OpInput[], wsId: string): PageState[] {
  const { fields, docUpdates } = applyAllOps(ops)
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
      updates: docUpdates.get(id) ?? [],
    })
  }
  return out
}

/** Loads encoded document frames into a temporary Y.Doc, runs `mutate`, and encodes the minimal diff update. */
export function mutateYDoc(updatesJson: string, mutate: (ydoc: Y.Doc, frag: Y.XmlFragment) => boolean | void): string {
  const updates = (JSON.parse(updatesJson) as string[]).map(b64urlDecode)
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
