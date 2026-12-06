if (typeof (globalThis as any).crypto === 'undefined') {
  ;(globalThis as any).crypto = {
    getRandomValues(arr: Uint8Array) {
      for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256)
      return arr
    },
  }
}
// Polyfill minimal TextEncoder/TextDecoder for goja if absent.
if (typeof (globalThis as any).TextEncoder === 'undefined') {
  ;(globalThis as any).TextEncoder = class {
    encode(str: string): Uint8Array {
      const out: number[] = []
      for (let i = 0; i < str.length; i++) {
        let c = str.charCodeAt(i)
        if (c < 0x80) {
          out.push(c)
        } else if (c < 0x800) {
          out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f))
        } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
          const c2 = str.charCodeAt(++i)
          const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00)
          out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
        } else {
          out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f))
        }
      }
      return new Uint8Array(out)
    }
  }
}
if (typeof (globalThis as any).TextDecoder === 'undefined') {
  ;(globalThis as any).TextDecoder = class {
    decode(bytes: Uint8Array): string {
      let out = ''
      for (let i = 0; i < bytes.length; ) {
        const b = bytes[i++]!
        if (b < 0x80) {
          out += String.fromCharCode(b)
        } else if (b < 0xe0) {
          out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++]! & 0x3f))
        } else if (b < 0xf0) {
          out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++]! & 0x3f) << 6) | (bytes[i++]! & 0x3f))
        } else {
          const cp = ((b & 0x07) << 18) | ((bytes[i++]! & 0x3f) << 12) | ((bytes[i++]! & 0x3f) << 6) | (bytes[i++]! & 0x3f)
          const off = cp - 0x10000
          out += String.fromCharCode(0xd800 + (off >> 10), 0xdc00 + (off & 0x3ff))
        }
      }
      return out
    }
  }
}

import * as Y from 'yjs'
import {
  FRAME,
  b64urlDecode,
  b64urlEncode,
  decodeEvt,
  decodeFrame,
  decodeRec,
  decodeSnap,
  encodeEvt,
  encodeRec,
  encodeYUpdate,
} from '../../../packages/protocol/src/index'
import {
  REVIEW_KIND,
  cardId as computeCardId,
  foldSchedules,
  isDue as isCardDue,
  type Grade,
} from '../../../packages/core/src/cards'
import { normalizeDecimal } from '../../../packages/core/src/decimal'
import { sortKeyBetween } from '../../../packages/core/src/sortKey'

function cellFieldsForMCP(p: { id: string; type: string }, value: string | boolean | null): Record<string, unknown> {
  const f = `c:${p.id}`
  const empty = value === null || value === ''
  switch (p.type) {
    case 'number': {
      if (empty) return { [f]: null }
      const n = typeof value === 'string' ? normalizeDecimal(value) : null
      if (n === null) throw new Error(`not a valid number: ${String(value)}`)
      return { [f]: n }
    }
    case 'date': {
      if (empty) return { [f]: null }
      const s = String(value).trim()
      if (!/^\d{4}-\d{2}-\d{2}/.test(s)) throw new Error(`not a valid ISO date (YYYY-MM-DD): ${s}`)
      return { [f]: s.slice(0, 10) }
    }
    case 'checkbox':
      return { [f]: value === true }
    case 'select':
    case 'text':
    case 'url':
      return { [f]: empty ? null : String(value) }
    default:
      throw new Error(`unsupported cell type: ${p.type}`)
  }
}

interface OpInput {
  doc: string
  p: string
  t: string
  pg?: boolean
}

interface PageState {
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

function applyAllOps(ops: OpInput[]) {
  const fields = new Map<string, Map<string, { val: unknown; hlc: string }>>()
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

function getWorkspaceSettings(fields: Map<string, Map<string, { val: unknown; hlc: string }>>, wsId: string) {
  const wsMap = fields.get(wsId)
  const getBool = (key: string) => wsMap?.get(key)?.val === true
  const inboxId = typeof wsMap?.get('inbox')?.val === 'string' ? (wsMap.get('inbox')!.val as string) : ''
  return { getBool, inboxId }
}

function readPages(ops: OpInput[], wsId: string): PageState[] {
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

function xmlTextToString(node: Y.XmlText): string {
  return String(node.toString()).replace(/<[^>]+>/g, '')
}

export interface RenderedAttachment {
  blob: string
  name: string
  mime: string
  size: number
  isAudio: boolean
}

function renderFragment(frag: Y.XmlFragment): { markdown: string; text: string; tasks: { index: number; blockId: string; text: string; checked: boolean; due: string }[]; attachments: RenderedAttachment[] } {
  const lines: string[] = []
  const textParts: string[] = []
  const tasks: { index: number; blockId: string; text: string; checked: boolean; due: string }[] = []
  const attachments: RenderedAttachment[] = []

  const extractInline = (el: Y.XmlElement): string => {
    let s = ''
    for (let i = 0; i < el.length; i++) {
      const c = el.get(i)
      if (c instanceof Y.XmlText) s += xmlTextToString(c)
      else if (c instanceof Y.XmlElement) {
        if (c.nodeName === 'pageLink') {
          s += `[[${String(c.getAttribute('label') || c.getAttribute('dstId') || '')}]]`
        } else {
          s += extractInline(c)
        }
      }
    }
    return s
  }

  const walk = (node: Y.XmlElement | Y.XmlText, indent = '') => {
    if (node instanceof Y.XmlText) {
      const t = xmlTextToString(node).trim()
      if (t) { lines.push(indent + t); textParts.push(t) }
      return
    }
    const name = node.nodeName
    if (name === 'heading') {
      const level = Math.max(1, Math.min(6, Number(node.getAttribute('level') ?? 1)))
      const t = extractInline(node).trim()
      if (t) { lines.push('#'.repeat(level) + ' ' + t); textParts.push(t) }
      return
    }
    if (name === 'paragraph') {
      const t = extractInline(node).trim()
      if (t) { lines.push(indent + t); textParts.push(t) }
      return
    }
    if (name === 'blockquote') {
      for (let i = 0; i < node.length; i++) {
        const c = node.get(i)
        if (c instanceof Y.XmlElement || c instanceof Y.XmlText) walk(c, indent + '> ')
      }
      return
    }
    if (name === 'codeBlock') {
      const lang = String(node.getAttribute('language') ?? '')
      const t = extractInline(node)
      lines.push('```' + lang + '\n' + t + '\n```')
      if (t.trim()) textParts.push(t.trim())
      return
    }
    if (name === 'mermaid') {
      const code = String(node.getAttribute('code') ?? '')
      lines.push('```mermaid\n' + code + '\n```')
      if (code.trim()) textParts.push(code.trim())
      return
    }
    if (name === 'mathBlock') {
      const latex = String(node.getAttribute('latex') ?? '')
      lines.push('$$\n' + latex + '\n$$')
      if (latex.trim()) textParts.push(latex.trim())
      return
    }
    if (name === 'callout') {
      const icon = String(node.getAttribute('icon') ?? 'bulb')
      const inner = renderFragment(node as unknown as Y.XmlFragment)
      lines.push(`:::callout ${icon}\n${inner.markdown}\n:::`)
      if (inner.text) textParts.push(inner.text)
      attachments.push(...inner.attachments)
      return
    }
    if (name === 'toggle') {
      const inner = renderFragment(node as unknown as Y.XmlFragment)
      const parts = inner.markdown.split('\n\n')
      const title = parts[0] ?? ''
      const body = parts.slice(1).join('\n\n')
      lines.push(`:::toggle ${title}\n${body}\n:::`)
      if (inner.text) textParts.push(inner.text)
      attachments.push(...inner.attachments)
      return
    }
    if (name === 'layoutGroup') {
      const cols: string[] = []
      for (let i = 0; i < node.length; i++) {
        const col = node.get(i)
        if (col instanceof Y.XmlElement && col.nodeName === 'layoutColumn') {
          const inner = renderFragment(col as unknown as Y.XmlFragment)
          cols.push(`:::column\n${inner.markdown}`)
          if (inner.text) textParts.push(inner.text)
        }
      }
      if (cols.length) lines.push(`:::columns\n${cols.join('\n')}\n:::`)
      return
    }
    if (name === 'table') {
      const rows: string[][] = []
      for (let r = 0; r < node.length; r++) {
        const rowEl = node.get(r)
        if (!(rowEl instanceof Y.XmlElement) || rowEl.nodeName !== 'tableRow') continue
        const cells: string[] = []
        for (let c = 0; c < rowEl.length; c++) {
          const cellEl = rowEl.get(c)
          if (!(cellEl instanceof Y.XmlElement)) continue
          const inner = renderFragment(cellEl as unknown as Y.XmlFragment)
          cells.push(inner.text.replace(/\|/g, '\\|'))
          if (inner.text) textParts.push(inner.text)
        }
        if (cells.length) rows.push(cells)
      }
      if (rows.length) {
        const tableLines = ['| ' + rows[0]!.join(' | ') + ' |', '| ' + rows[0]!.map(() => '---').join(' | ') + ' |']
        for (let r = 1; r < rows.length; r++) tableLines.push('| ' + rows[r]!.join(' | ') + ' |')
        lines.push(tableLines.join('\n'))
      }
      return
    }
    if (name === 'horizontalRule') {
      lines.push('---')
      return
    }
    if (name === 'file') {
      const blob = String(node.getAttribute('blob') ?? '')
      const fname = String(node.getAttribute('name') ?? 'file')
      const mime = String(node.getAttribute('mime') ?? '')
      const size = Number(node.getAttribute('size') ?? 0)
      const isAudio = mime.startsWith('audio/')
      if (blob) {
        attachments.push({ blob, name: fname, mime, size, isAudio })
        lines.push(`[${isAudio ? '🎙️' : '📎'} ${fname}](nevis-blob://${blob})`)
        textParts.push(fname)
      }
      return
    }
    if (name === 'image') {
      const blob = String(node.getAttribute('blob') ?? '')
      const src = String(node.getAttribute('src') ?? '')
      const alt = String(node.getAttribute('alt') ?? '')
      const ref = blob ? `nevis-blob://${blob}` : src
      if (ref) lines.push(`![${alt}](${ref})`)
      return
    }
    if (name === 'bulletList' || name === 'orderedList' || name === 'taskList') {
      let ord = 1
      for (let i = 0; i < node.length; i++) {
        const item = node.get(i)
        if (!(item instanceof Y.XmlElement)) continue
        if (item.nodeName === 'taskItem') {
          const checked = item.getAttribute('checked') === true || item.getAttribute('checked') === 'true'
          const blockId = String(item.getAttribute('blockId') ?? '')
          const due = String(item.getAttribute('due') ?? '')
          const itemTexts: string[] = []
          for (let j = 0; j < item.length; j++) {
            const ch = item.get(j)
            if (ch instanceof Y.XmlElement && ch.nodeName === 'paragraph') {
              const t = extractInline(ch).trim()
              if (t) itemTexts.push(t)
            }
          }
          const t = itemTexts.join(' ').trim()
          tasks.push({ index: tasks.length, blockId, text: t, checked, due })
          lines.push(`${indent}- [${checked ? 'x' : ' '}] ${t}${due ? ` (due: ${due})` : ''}`)
          if (t) textParts.push(t)
        } else {
          const prefix = name === 'orderedList' ? `${ord++}. ` : '- '
          for (let j = 0; j < item.length; j++) {
            const ch = item.get(j)
            if (ch instanceof Y.XmlElement && ch.nodeName === 'paragraph') {
              const t = extractInline(ch).trim()
              if (t) { lines.push(indent + prefix + t); textParts.push(t) }
            } else if (ch instanceof Y.XmlElement || ch instanceof Y.XmlText) {
              walk(ch, indent + '  ')
            }
          }
        }
      }
      return
    }
    for (let i = 0; i < node.length; i++) {
      const c = node.get(i)
      if (c instanceof Y.XmlElement || c instanceof Y.XmlText) walk(c, indent)
    }
  }

  for (let i = 0; i < frag.length; i++) {
    const c = frag.get(i)
    if (c instanceof Y.XmlElement || c instanceof Y.XmlText) walk(c)
  }
  return { markdown: lines.join('\n\n'), text: textParts.join(' '), tasks, attachments }
}

const BODY_FRAGMENT = 'body'

function makeInlineText(text: string): Y.XmlText {
  const clean = text.replace(/<br\s*\/?>/gi, ' ')
  const txt = new Y.XmlText()
  const pattern = /(\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\*([^*]+)\*)/g
  let last = 0
  let pos = 0
  let m: RegExpExecArray | null
  while ((m = pattern.exec(clean)) !== null) {
    if (m.index > last) {
      const plain = clean.slice(last, m.index)
      txt.insert(pos, plain)
      pos += plain.length
    }
    if (m[2] !== undefined) {
      txt.insert(pos, m[2], { bold: {}, italic: {} })
      pos += m[2].length
    } else if (m[3] !== undefined) {
      txt.insert(pos, m[3], { bold: {} })
      pos += m[3].length
    } else if (m[4] !== undefined) {
      txt.insert(pos, m[4], { bold: {} })
      pos += m[4].length
    } else if (m[5] !== undefined) {
      txt.insert(pos, m[5], { strike: {} })
      pos += m[5].length
    } else if (m[6] !== undefined) {
      txt.insert(pos, m[6], { code: {} })
      pos += m[6].length
    } else if (m[7] !== undefined && m[8] !== undefined) {
      txt.insert(pos, m[7], { link: { href: m[8], target: '_blank', rel: 'noopener noreferrer nofollow' } })
      pos += m[7].length
    } else if (m[9] !== undefined) {
      txt.insert(pos, m[9], { italic: {} })
      pos += m[9].length
    }
    last = pattern.lastIndex
  }
  if (last < clean.length) {
    txt.insert(pos, clean.slice(last))
  }
  return txt
}

const RTL_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/

function hasRTL(text: string): boolean {
  return RTL_RE.test(text)
}

type PageLinkResolver = (ref: string) => { id: string; title: string } | null

function buildPageLinkResolver(opsJson: string, wsId: string): PageLinkResolver | undefined {
  if (!opsJson || !wsId) return undefined
  const ops = JSON.parse(opsJson) as OpInput[]
  const pages = readPages(ops, wsId).filter(p => !p.trashed)
  return (ref: string) => {
    const clean = ref.trim()
    if (!clean) return null
    const pipe = clean.indexOf('|')
    const target = (pipe >= 0 ? clean.slice(0, pipe) : clean).trim()
    const customLabel = (pipe >= 0 ? clean.slice(pipe + 1) : '').trim()
    const byId = pages.find(p => p.id === target)
    if (byId) return { id: byId.id, title: customLabel || byId.title || 'Untitled' }
    const lower = target.toLowerCase()
    const byTitle = pages.find(p => p.title.trim().toLowerCase() === lower)
    if (byTitle) return { id: byTitle.id, title: customLabel || byTitle.title || 'Untitled' }
    return null
  }
}

function appendInlineContent(parent: Y.XmlElement, text: string, resolveLink?: PageLinkResolver) {
  if (!resolveLink || !text.includes('[[')) {
    if (text) parent.insert(parent.length, [makeInlineText(text)])
    return
  }
  const re = /\[\[([^\]]+)\]\]/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    const resolved = resolveLink(m[1]!)
    if (!resolved) continue
    if (m.index > last) {
      parent.insert(parent.length, [makeInlineText(text.slice(last, m.index))])
    }
    const link = new Y.XmlElement('pageLink')
    link.setAttribute('dstId', resolved.id)
    link.setAttribute('label', resolved.title)
    parent.insert(parent.length, [link])
    last = re.lastIndex
  }
  if (last < text.length) {
    parent.insert(parent.length, [makeInlineText(text.slice(last))])
  }
}

function makeParagraph(text: string, dir?: 'rtl' | 'ltr', resolveLink?: PageLinkResolver): Y.XmlElement {
  const p = new Y.XmlElement('paragraph')
  if (dir) p.setAttribute('dir', dir)
  else if (hasRTL(text)) p.setAttribute('dir', 'rtl')
  if (text) appendInlineContent(p, text, resolveLink)
  return p
}

function splitTableRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  return s.split('|').map(c => c.trim().replace(/\\\|/g, '|'))
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line)
  return cells.length > 0 && cells.every(c => /^:?-{3,}:?$/.test(c))
}

function appendLinesToFragment(frag: Y.XmlFragment, content: string, inheritedDir?: 'rtl' | 'ltr', resolveLink?: PageLinkResolver) {
  const docDir: 'rtl' | undefined = inheritedDir === 'rtl' || hasRTL(content) ? 'rtl' : undefined
  const rawLines = content.replace(/\r\n/g, '\n').split('\n')

  type ListKind = 'bulletList' | 'orderedList' | 'taskList'
  interface ListFrame {
    indent: number
    kind: ListKind
    list: Y.XmlElement
    lastItem: Y.XmlElement | null
  }
  let listStack: ListFrame[] = []

  const flushLists = () => {
    listStack = []
  }

  const pushListItem = (indent: number, kind: ListKind, item: Y.XmlElement) => {
    while (listStack.length > 0 && indent < listStack[listStack.length - 1]!.indent) {
      listStack.pop()
    }
    const top = listStack[listStack.length - 1]
    if (top && indent > top.indent && top.lastItem) {
      const subList = new Y.XmlElement(kind)
      top.lastItem.insert(top.lastItem.length, [subList])
      subList.insert(0, [item])
      listStack.push({ indent, kind, list: subList, lastItem: item })
      return
    }
    if (top && top.kind === kind && indent === top.indent) {
      top.list.insert(top.list.length, [item])
      top.lastItem = item
      return
    }
    if (top && indent === top.indent && top.kind !== kind) {
      listStack.pop()
    }
    const parentTop = listStack[listStack.length - 1]
    const list = new Y.XmlElement(kind)
    list.insert(0, [item])
    if (parentTop && parentTop.lastItem && indent > parentTop.indent) {
      parentTop.lastItem.insert(parentTop.lastItem.length, [list])
    } else {
      frag.insert(frag.length, [list])
    }
    listStack.push({ indent, kind, list, lastItem: item })
  }

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i]!
    const trimmedStart = raw.trimStart()
    const trimmed = raw.trim()

    // Fenced code blocks & mermaid
    const fenceMatch = /^```(.*)$/.exec(trimmedStart)
    if (fenceMatch) {
      flushLists()
      const lang = fenceMatch[1]!.trim()
      const codeLines: string[] = []
      i++
      while (i < rawLines.length && !/^```/.test(rawLines[i]!.trimStart())) {
        codeLines.push(rawLines[i]!)
        i++
      }
      const code = codeLines.join('\n')
      if (lang.toLowerCase() === 'mermaid') {
        const m = new Y.XmlElement('mermaid')
        m.setAttribute('code', code)
        frag.insert(frag.length, [m])
      } else {
        const cb = new Y.XmlElement('codeBlock')
        cb.setAttribute('language', lang || 'plaintext')
        const txt = new Y.XmlText()
        txt.insert(0, code)
        cb.insert(0, [txt])
        frag.insert(frag.length, [cb])
      }
      continue
    }

    // Display math block: $$ ... $$
    if (trimmed === '$$') {
      flushLists()
      const mathLines: string[] = []
      i++
      while (i < rawLines.length && rawLines[i]!.trim() !== '$$') {
        mathLines.push(rawLines[i]!)
        i++
      }
      const mb = new Y.XmlElement('mathBlock')
      mb.setAttribute('latex', mathLines.join('\n').trim())
      frag.insert(frag.length, [mb])
      continue
    }

    // :::columns ... :::column ... :::
    if (/^:::columns\b/i.test(trimmed)) {
      flushLists()
      const colChunks: string[][] = []
      let curCol: string[] | null = null
      let depth = 0
      const nextNonBlank = (idx: number): string => {
        for (let k = idx + 1; k < rawLines.length; k++) {
          const s = rawLines[k]!.trim()
          if (s) return s
        }
        return ''
      }
      i++
      while (i < rawLines.length) {
        const t = rawLines[i]!.trim()
        if (t === ':::') {
          if (depth === 0) {
            const nxt = nextNonBlank(i)
            if (/^:::col(umn)?\b/i.test(nxt) || nxt === ':::') {
              curCol = null
              i++
              continue
            }
            break
          }
          depth--
          curCol?.push(rawLines[i]!)
        } else if (/^:::(callout|toggle|columns)\b/i.test(t)) {
          depth++
          curCol?.push(rawLines[i]!)
        } else if (depth === 0 && /^:::col(umn)?\b/i.test(t)) {
          curCol = []
          colChunks.push(curCol)
        } else {
          if (!curCol) { curCol = []; colChunks.push(curCol) }
          curCol.push(rawLines[i]!)
        }
        i++
      }
      if (colChunks.length >= 2) {
        const group = new Y.XmlElement('layoutGroup')
        if (docDir) group.setAttribute('dir', docDir)
        for (const chunk of colChunks.slice(0, 3)) {
          const col = new Y.XmlElement('layoutColumn')
          col.setAttribute('width', 0 as unknown as string)
          appendLinesToFragment(col as unknown as Y.XmlFragment, chunk.join('\n'), docDir, resolveLink)
          if (col.length === 0) col.insert(0, [makeParagraph('', docDir)])
          group.insert(group.length, [col])
        }
        frag.insert(frag.length, [group])
      }
      continue
    }

    // :::callout [icon] ... :::
    const calloutDirective = /^:::callout(?:\s+(\S+))?\s*$/i.exec(trimmed)
    if (calloutDirective) {
      flushLists()
      const icon = calloutDirective[1] || 'bulb'
      const innerLines: string[] = []
      let depth = 0
      i++
      while (i < rawLines.length) {
        const t = rawLines[i]!.trim()
        if (t === ':::') {
          if (depth === 0) break
          depth--
        } else if (/^:::(callout|toggle|columns)\b/i.test(t)) {
          depth++
        }
        innerLines.push(rawLines[i]!)
        i++
      }
      const callout = new Y.XmlElement('callout')
      callout.setAttribute('icon', icon)
      appendLinesToFragment(callout as unknown as Y.XmlFragment, innerLines.join('\n'))
      if (callout.length === 0) callout.insert(0, [makeParagraph('')])
      frag.insert(frag.length, [callout])
      continue
    }

    // :::toggle [Title] ... :::
    const toggleDirective = /^:::toggle(?:\s+(.*))?$/i.exec(trimmed)
    if (toggleDirective) {
      flushLists()
      let title = (toggleDirective[1] ?? '').trim()
      const innerLines: string[] = []
      let depth = 0
      i++
      while (i < rawLines.length) {
        const t = rawLines[i]!.trim()
        if (t === ':::') {
          if (depth === 0) break
          depth--
        } else if (/^:::(callout|toggle|columns)\b/i.test(t)) {
          depth++
        }
        if (!title && t && innerLines.length === 0 && depth === 0) {
          title = t
        } else {
          innerLines.push(rawLines[i]!)
        }
        i++
      }
      const toggle = new Y.XmlElement('toggle')
      toggle.setAttribute('open', true as unknown as string)
      toggle.insert(0, [makeParagraph(title || 'Toggle')])
      appendLinesToFragment(toggle as unknown as Y.XmlFragment, innerLines.join('\n'))
      frag.insert(frag.length, [toggle])
      continue
    }

    // <details><summary>Title</summary> ... </details>
    if (/^<details\b[^>]*>/i.test(trimmed)) {
      flushLists()
      let title = ''
      const innerLines: string[] = []
      const firstSum = /<summary[^>]*>(.*?)<\/summary>/i.exec(trimmed)
      if (firstSum) title = firstSum[1]!.trim()
      i++
      while (i < rawLines.length) {
        const t = rawLines[i]!.trim()
        if (/^<\/details>/i.test(t)) break
        const sumMatch = /^<summary[^>]*>(.*?)<\/summary>$/i.exec(t)
        if (!title && sumMatch) {
          title = sumMatch[1]!.trim()
        } else {
          innerLines.push(rawLines[i]!)
        }
        i++
      }
      const toggle = new Y.XmlElement('toggle')
      toggle.setAttribute('open', true as unknown as string)
      toggle.insert(0, [makeParagraph(title || 'Toggle')])
      appendLinesToFragment(toggle as unknown as Y.XmlFragment, innerLines.join('\n'))
      frag.insert(frag.length, [toggle])
      continue
    }

    if (!trimmed) {
      flushLists()
      continue
    }

    // Markdown Table: | a | b | followed by | --- | --- |
    if (trimmed.startsWith('|') && i + 1 < rawLines.length && isTableSeparator(rawLines[i + 1]!)) {
      flushLists()
      const headerCells = splitTableRow(trimmed)
      i += 2 // skip header + separator
      const bodyRows: string[][] = []
      while (i < rawLines.length && rawLines[i]!.trim().startsWith('|')) {
        bodyRows.push(splitTableRow(rawLines[i]!))
        i++
      }
      i-- // outer loop increments
      const colCount = headerCells.length
      const table = new Y.XmlElement('table')
      if (docDir) table.setAttribute('dir', docDir)
      const makeRow = (cells: string[], cellNodeName: 'tableHeader' | 'tableCell') => {
        const row = new Y.XmlElement('tableRow')
        for (let c = 0; c < colCount; c++) {
          const cell = new Y.XmlElement(cellNodeName)
          const cellText = cells[c] ?? ''
          const cellDir = docDir ?? (hasRTL(cellText) ? 'rtl' : undefined)
          if (cellDir) cell.setAttribute('dir', cellDir)
          cell.insert(0, [makeParagraph(cellText, cellDir)])
          row.insert(row.length, [cell])
        }
        return row
      }
      table.insert(0, [makeRow(headerCells, 'tableHeader')])
      for (const r of bodyRows) {
        table.insert(table.length, [makeRow(r, 'tableCell')])
      }
      frag.insert(frag.length, [table])
      continue
    }

    // GitHub-style Callout: > [!NOTE] / [!TIP] / [!WARNING] / [!IMPORTANT] / [!CAUTION]
    const ghCallout = /^>\s*\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\]\s*(.*)$/i.exec(trimmed)
    if (ghCallout) {
      flushLists()
      const kind = ghCallout[1]!.toUpperCase()
      const iconMap: Record<string, string> = {
        NOTE: 'info',
        TIP: 'bulb',
        WARNING: 'alert-triangle',
        IMPORTANT: 'star',
        CAUTION: 'flame',
      }
      const innerLines: string[] = []
      if (ghCallout[2]!.trim()) innerLines.push(ghCallout[2]!.trim())
      while (i + 1 < rawLines.length && /^>\s?/.test(rawLines[i + 1]!.trim())) {
        i++
        innerLines.push(rawLines[i]!.trim().replace(/^>\s?/, ''))
      }
      const callout = new Y.XmlElement('callout')
      callout.setAttribute('icon', iconMap[kind] ?? 'bulb')
      appendLinesToFragment(callout as unknown as Y.XmlFragment, innerLines.join('\n'))
      if (callout.length === 0) callout.insert(0, [makeParagraph('')])
      frag.insert(frag.length, [callout])
      continue
    }

    // Blockquote: > ...
    if (/^>\s?/.test(trimmed)) {
      flushLists()
      const quoteLines: string[] = [trimmed.replace(/^>\s?/, '')]
      while (i + 1 < rawLines.length && /^>\s?/.test(rawLines[i + 1]!.trim())) {
        i++
        quoteLines.push(rawLines[i]!.trim().replace(/^>\s?/, ''))
      }
      const bq = new Y.XmlElement('blockquote')
      if (docDir) bq.setAttribute('dir', docDir)
      appendLinesToFragment(bq as unknown as Y.XmlFragment, quoteLines.join('\n'), docDir)
      if (bq.length === 0) bq.insert(0, [makeParagraph('', docDir)])
      frag.insert(frag.length, [bq])
      continue
    }

    // Horizontal rule
    if (/^(---|\*\*\*|___)$/.test(trimmed)) {
      flushLists()
      frag.insert(frag.length, [new Y.XmlElement('horizontalRule')])
      continue
    }

    const indent = raw.length - trimmedStart.length

    // Task item
    const taskMatch = /^[-*]\s+\[([ xX])\]\s+(.*)$/.exec(trimmed)
    if (taskMatch) {
      const item = new Y.XmlElement('taskItem')
      item.setAttribute('checked', (taskMatch[1]!.toLowerCase() === 'x') as unknown as string)
      const itemDir = docDir ?? (hasRTL(taskMatch[2]!) ? 'rtl' : undefined)
      if (itemDir) item.setAttribute('dir', itemDir)
      item.insert(0, [makeParagraph(taskMatch[2]!, itemDir, resolveLink)])
      pushListItem(indent, 'taskList', item)
      continue
    }

    // Bullet item
    const bulletMatch = /^[-*]\s+(.*)$/.exec(trimmed)
    if (bulletMatch) {
      const item = new Y.XmlElement('listItem')
      const itemDir = docDir ?? (hasRTL(bulletMatch[1]!) ? 'rtl' : undefined)
      if (itemDir) item.setAttribute('dir', itemDir)
      item.insert(0, [makeParagraph(bulletMatch[1]!, itemDir, resolveLink)])
      pushListItem(indent, 'bulletList', item)
      continue
    }

    // Ordered list item
    const orderedMatch = /^\d+[.)]\s+(.*)$/.exec(trimmed)
    if (orderedMatch) {
      const item = new Y.XmlElement('listItem')
      const itemDir = docDir ?? (hasRTL(orderedMatch[1]!) ? 'rtl' : undefined)
      if (itemDir) item.setAttribute('dir', itemDir)
      item.insert(0, [makeParagraph(orderedMatch[1]!, itemDir, resolveLink)])
      pushListItem(indent, 'orderedList', item)
      continue
    }

    flushLists()
    const headMatch = /^(#{1,6})\s+(.*)$/.exec(trimmed)
    if (headMatch) {
      const h = new Y.XmlElement('heading')
      h.setAttribute('level', Math.min(3, headMatch[1]!.length) as unknown as string)
      if (hasRTL(headMatch[2]!)) h.setAttribute('dir', 'rtl')
      else if (docDir) h.setAttribute('dir', docDir)
      h.insert(0, [makeInlineText(headMatch[2]!)])
      frag.insert(frag.length, [h])
      continue
    }

    frag.insert(frag.length, [makeParagraph(trimmed, hasRTL(trimmed) ? 'rtl' : docDir, resolveLink)])
  }
  flushLists()
}

const api = {
  listPages(opsJson: string, wsId: string): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields } = applyAllOps(ops)
    const { inboxId } = getWorkspaceSettings(fields, wsId)
    const pages = readPages(ops, wsId).filter(p => !p.trashed && p.id !== inboxId)
    return JSON.stringify(pages.map(p => ({
      id: p.id,
      title: p.title,
      parent: p.parent,
      kind: p.isFolder ? 'folder' : p.isList ? 'todo' : p.isBoard ? 'board' : p.kind,
      icon: p.icon,
      locked: p.locked || undefined,
      createdAt: p.createdAt,
    })))
  },

  readPage(opsJson: string, wsId: string, pageId: string): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const page = readPages(ops, wsId).find(p => p.id === pageId && !p.trashed)
    if (!page) return JSON.stringify(null)
    if (page.locked) {
      return JSON.stringify({
        id: page.id,
        title: page.title,
        parent: page.parent,
        icon: page.icon,
        locked: true,
        markdown: '[Locked page — unlock in Nevis app to read contents]',
        tasks: [],
        attachments: [],
      })
    }
    const ydoc = new Y.Doc()
    try {
      for (const u of page.updates) Y.applyUpdate(ydoc, u)
      const rendered = renderFragment(ydoc.getXmlFragment(BODY_FRAGMENT))
      return JSON.stringify({
        id: page.id,
        title: page.title,
        parent: page.parent,
        icon: page.icon,
        markdown: rendered.markdown,
        tasks: rendered.tasks,
        attachments: rendered.attachments,
      })
    } finally {
      ydoc.destroy()
    }
  },

  listAttachments(opsJson: string, wsId: string, pageId = ''): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const pages = readPages(ops, wsId).filter(p => !p.trashed && (!pageId || p.id === pageId))
    const out: (RenderedAttachment & { pageId: string; pageTitle: string })[] = []
    for (const p of pages) {
      const ydoc = new Y.Doc()
      try {
        for (const u of p.updates) Y.applyUpdate(ydoc, u)
        const rendered = renderFragment(ydoc.getXmlFragment(BODY_FRAGMENT))
        for (const a of rendered.attachments) {
          out.push({ pageId: p.id, pageTitle: p.title, ...a })
        }
      } finally {
        ydoc.destroy()
      }
    }
    return JSON.stringify(out)
  },

  searchPages(opsJson: string, wsId: string, query: string): string {
    const q = query.trim().toLowerCase()
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields } = applyAllOps(ops)
    const { inboxId } = getWorkspaceSettings(fields, wsId)
    const pages = readPages(ops, wsId).filter(p => !p.trashed && p.id !== inboxId)
    const hits: { id: string; title: string; snippet: string }[] = []
    for (const p of pages) {
      const ydoc = new Y.Doc()
      try {
        for (const u of p.updates) Y.applyUpdate(ydoc, u)
        const rendered = renderFragment(ydoc.getXmlFragment(BODY_FRAGMENT))
        const haystack = (p.title + ' ' + rendered.text).toLowerCase()
        if (!q || haystack.includes(q)) {
          hits.push({ id: p.id, title: p.title, snippet: rendered.text.slice(0, 180) })
        }
      } finally {
        ydoc.destroy()
      }
    }
    return JSON.stringify(hits)
  },

  listTasks(opsJson: string, wsId: string): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields } = applyAllOps(ops)
    const { inboxId } = getWorkspaceSettings(fields, wsId)
    const pages = readPages(ops, wsId).filter(p => !p.trashed)
    const out: { pageId: string; pageTitle: string; isInbox: boolean; index: number; blockId: string; text: string; checked: boolean; due: string }[] = []
    for (const p of pages) {
      const ydoc = new Y.Doc()
      try {
        for (const u of p.updates) Y.applyUpdate(ydoc, u)
        const rendered = renderFragment(ydoc.getXmlFragment(BODY_FRAGMENT))
        for (const task of rendered.tasks) {
          out.push({
            pageId: p.id,
            pageTitle: p.id === inboxId ? 'Inbox' : (p.title || 'Untitled'),
            isInbox: p.id === inboxId,
            index: task.index,
            blockId: task.blockId,
            text: task.text,
            checked: task.checked,
            due: task.due,
          })
        }
      } finally {
        ydoc.destroy()
      }
    }
    return JSON.stringify(out)
  },

  getWorkspaceSettingsInfo(opsJson: string, wsId: string): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields } = applyAllOps(ops)
    const wsMap = fields.get(wsId)
    const cal = wsMap?.get('calendar')?.val
    const wsStart = wsMap?.get('weekStart')?.val
    const inbox = wsMap?.get('inbox')?.val
    return JSON.stringify({
      calendar: cal === 'gregorian' ? 'gregorian' : 'jalali',
      weekStart: wsStart === 'sun' || wsStart === 'mon' ? wsStart : 'sat',
      inboxId: typeof inbox === 'string' ? inbox : '',
    })
  },

  listFlashcards(opsJson: string, wsId: string, nowMs: number, dueOnly: boolean): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields, events } = applyAllOps(ops)
    const { inboxId } = getWorkspaceSettings(fields, wsId)
    const pages = readPages(ops, wsId).filter(p => !p.trashed && p.id !== inboxId)
    const recs = foldSchedules(events as any)
    const cards: { cardId: string; pageId: string; pageTitle: string; question: string; answer: string; isDue: boolean; due: number; reps: number; intervalDays: number; ease: number }[] = []
    const seenIds = new Set<string>()
    for (const p of pages) {
      const ydoc = new Y.Doc()
      try {
        for (const u of p.updates) Y.applyUpdate(ydoc, u)
        const frag = ydoc.getXmlFragment(BODY_FRAGMENT)
        const walkCards = (node: Y.XmlElement | Y.XmlFragment) => {
          for (let i = 0; i < node.length; i++) {
            const c = node.get(i)
            if (!(c instanceof Y.XmlElement)) continue
            if (c.nodeName === 'toggle') {
              const first = c.get(0)
              const q = first instanceof Y.XmlElement ? renderFragment({ length: 1, get: () => first } as unknown as Y.XmlFragment).text.trim() : ''
              const restNodes: Y.XmlElement[] = []
              for (let j = 1; j < c.length; j++) {
                const rc = c.get(j)
                if (rc instanceof Y.XmlElement) restNodes.push(rc)
              }
              const ans = renderFragment({ length: restNodes.length, get: (idx: number) => restNodes[idx]! } as unknown as Y.XmlFragment).markdown.trim()
              if (q && ans) {
                const cid = computeCardId(p.id, q)
                if (!seenIds.has(cid)) {
                  seenIds.add(cid)
                  const rec = recs.get(cid)
                  const due = isCardDue(rec, nowMs)
                  if (!dueOnly || due) {
                    cards.push({
                      cardId: cid,
                      pageId: p.id,
                      pageTitle: p.title || 'Untitled',
                      question: q,
                      answer: ans,
                      isDue: due,
                      due: rec?.due ?? 0,
                      reps: rec?.reps ?? 0,
                      intervalDays: rec?.interval ?? 0,
                      ease: rec?.ease ?? 2.5,
                    })
                  }
                }
              }
            }
            walkCards(c)
          }
        }
        walkCards(frag)
      } finally {
        ydoc.destroy()
      }
    }
    return JSON.stringify(cards)
  },

  encodeReviewEvt(id: string, hlc: string, cardId: string, rating: number, reviewedAt: number, durationMs: number): string {
    const payload = encodeEvt({
      id,
      kind: REVIEW_KIND,
      h: hlc,
      body: { card: cardId, rating: rating as Grade, reviewedAt, durationMs },
    })
    return b64urlEncode(payload)
  },

  encodeRec(kind: string | null, hlc: string, fieldsJson: string): string {
    const set = JSON.parse(fieldsJson) as Record<string, unknown>
    const payload = encodeRec({ ...(kind ? { kind } : {}), h: hlc, set: set as any })
    return b64urlEncode(payload)
  },

  encodeAppendTask(updatesJson: string, text: string, due: string): string {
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
      ydoc.transact(() => {
        const frag = ydoc.getXmlFragment(BODY_FRAGMENT)
        const dir = hasRTL(text) ? 'rtl' : undefined
        const tl = new Y.XmlElement('taskList')
        const item = new Y.XmlElement('taskItem')
        item.setAttribute('checked', false as unknown as string)
        if (due) item.setAttribute('due', due)
        if (dir) item.setAttribute('dir', dir)
        item.insert(0, [makeParagraph(text.trim(), dir)])
        tl.insert(0, [item])
        frag.insert(frag.length, [tl])
      }, 'mcp')
      const diff = Y.encodeStateAsUpdate(ydoc, before)
      return b64urlEncode(encodeYUpdate(diff))
    } finally {
      ydoc.destroy()
    }
  },

  encodeSetTaskDue(updatesJson: string, blockId: string, index: number, due: string): string {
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
      const frag = ydoc.getXmlFragment(BODY_FRAGMENT)
      let found = false
      let seen = 0
      const walkTask = (node: Y.XmlElement) => {
        if (found) return
        if (node.nodeName === 'taskItem') {
          const bid = String(node.getAttribute('blockId') ?? '')
          if ((blockId && bid === blockId) || (!blockId && seen === index)) {
            node.setAttribute('due', due)
            found = true
            return
          }
          seen++
        }
        for (let i = 0; i < node.length; i++) {
          const c = node.get(i)
          if (c instanceof Y.XmlElement) walkTask(c)
        }
      }
      const before = Y.encodeStateVector(ydoc)
      ydoc.transact(() => {
        for (let i = 0; i < frag.length; i++) {
          const c = frag.get(i)
          if (c instanceof Y.XmlElement) walkTask(c)
        }
      }, 'mcp')
      if (!found) return ''
      const diff = Y.encodeStateAsUpdate(ydoc, before)
      return b64urlEncode(encodeYUpdate(diff))
    } finally {
      ydoc.destroy()
    }
  },

  encodeAppendYjs(updatesJson: string, content: string, opsJson = '', wsId = ''): string {
    const updates = (JSON.parse(updatesJson) as string[]).map(b64urlDecode)
    const resolveLink = buildPageLinkResolver(opsJson, wsId)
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
      ydoc.transact(() => {
        appendLinesToFragment(ydoc.getXmlFragment(BODY_FRAGMENT), content, undefined, resolveLink)
      }, 'mcp')
      const diff = Y.encodeStateAsUpdate(ydoc, before)
      return b64urlEncode(encodeYUpdate(diff))
    } finally {
      ydoc.destroy()
    }
  },

  encodeReplaceYjs(updatesJson: string, content: string, opsJson = '', wsId = ''): string {
    const updates = (JSON.parse(updatesJson) as string[]).map(b64urlDecode)
    const resolveLink = buildPageLinkResolver(opsJson, wsId)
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
      ydoc.transact(() => {
        const frag = ydoc.getXmlFragment(BODY_FRAGMENT)
        if (frag.length > 0) frag.delete(0, frag.length)
        if (content.trim()) appendLinesToFragment(frag, content, undefined, resolveLink)
      }, 'mcp')
      const diff = Y.encodeStateAsUpdate(ydoc, before)
      return b64urlEncode(encodeYUpdate(diff))
    } finally {
      ydoc.destroy()
    }
  },

  listTags(opsJson: string, wsId: string): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields } = applyAllOps(ops)
    const pages = readPages(ops, wsId).filter(p => !p.trashed)
    const counts = new Map<string, number>()
    for (const p of pages) {
      const m = fields.get(p.id)
      if (!m) continue
      for (const [k, rec] of m) {
        if (k.startsWith('tag:') && rec.val === true) {
          const tid = k.slice(4)
          counts.set(tid, (counts.get(tid) ?? 0) + 1)
        }
      }
    }
    const tags: { id: string; name: string; color: string; pageCount: number }[] = []
    for (const [id, m] of fields) {
      if (m.get('$kind')?.val !== 'tag') continue
      tags.push({
        id,
        name: typeof m.get('name')?.val === 'string' ? (m.get('name')!.val as string) : '',
        color: typeof m.get('color')?.val === 'string' ? (m.get('color')!.val as string) : 'gray',
        pageCount: counts.get(id) ?? 0,
      })
    }
    return JSON.stringify(tags)
  },

  resolvePropertyId(opsJson: string, dbId: string, propRef: string): string {
    const dbRaw = api.readDatabase(opsJson, '', dbId)
    const db = JSON.parse(dbRaw) as { properties: { id: string; name: string }[] } | null
    if (!db) return ''
    const clean = propRef.trim().toLowerCase()
    const match = db.properties.find(p => p.id === propRef.trim() || p.name.trim().toLowerCase() === clean)
    return match?.id ?? ''
  },

  workspaceOverview(opsJson: string, wsId: string, nowMs: number): string {
    const settings = JSON.parse(api.getWorkspaceSettingsInfo(opsJson, wsId))
    const pages = JSON.parse(api.listPages(opsJson, wsId))
    const databases = JSON.parse(api.listDatabases(opsJson, wsId))
    const tasks = JSON.parse(api.listTasks(opsJson, wsId)) as { checked: boolean; due?: string }[]
    const flashcards = JSON.parse(api.listFlashcards(opsJson, wsId, nowMs, false)) as { isDue: boolean }[]
    const tags = JSON.parse(api.listTags(opsJson, wsId))
    return JSON.stringify({
      settings,
      pages,
      databases,
      tags,
      stats: {
        totalPages: pages.length,
        totalDatabases: databases.length,
        openTasks: tasks.filter(t => !t.checked).length,
        tasksWithDue: tasks.filter(t => !t.checked && t.due).length,
        totalFlashcards: flashcards.length,
        dueFlashcards: flashcards.filter(c => c.isDue).length,
      },
    })
  },

  encodeToggleTask(updatesJson: string, blockId: string, index: number, checked: boolean): string {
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
      const frag = ydoc.getXmlFragment(BODY_FRAGMENT)
      let found = false
      let seen = 0
      const walkToggle = (node: Y.XmlElement) => {
        if (found) return
        if (node.nodeName === 'taskItem') {
          const bid = String(node.getAttribute('blockId') ?? '')
          if ((blockId && bid === blockId) || (!blockId && seen === index)) {
            node.setAttribute('checked', checked as unknown as string)
            found = true
            return
          }
          seen++
        }
        for (let i = 0; i < node.length; i++) {
          const c = node.get(i)
          if (c instanceof Y.XmlElement) walkToggle(c)
        }
      }
      const before = Y.encodeStateVector(ydoc)
      ydoc.transact(() => {
        for (let i = 0; i < frag.length; i++) {
          const c = frag.get(i)
          if (c instanceof Y.XmlElement) walkToggle(c)
        }
      }, 'mcp')
      if (!found) return ''
      const diff = Y.encodeStateAsUpdate(ydoc, before)
      return b64urlEncode(encodeYUpdate(diff))
    } finally {
      ydoc.destroy()
    }
  },

  listDatabases(opsJson: string, _wsId: string): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields } = applyAllOps(ops)
    const dbs: { id: string; title: string; parent: string; propertyCount: number; rowCount: number; viewCount: number }[] = []
    const propCounts = new Map<string, number>()
    const rowCounts = new Map<string, number>()
    const viewCounts = new Map<string, number>()
    for (const [, m] of fields) {
      const kind = m.get('$kind')?.val
      if (m.get('trashed')?.val === true) continue
      const dbId = typeof m.get('db')?.val === 'string' ? (m.get('db')!.val as string) : ''
      if (!dbId) continue
      if (kind === 'property') propCounts.set(dbId, (propCounts.get(dbId) ?? 0) + 1)
      else if (kind === 'row') rowCounts.set(dbId, (rowCounts.get(dbId) ?? 0) + 1)
      else if (kind === 'view') viewCounts.set(dbId, (viewCounts.get(dbId) ?? 0) + 1)
    }
    for (const [id, m] of fields) {
      if (m.get('$kind')?.val !== 'database' || m.get('trashed')?.val === true) continue
      dbs.push({
        id,
        title: typeof m.get('title')?.val === 'string' ? (m.get('title')!.val as string) : '',
        parent: typeof m.get('parent')?.val === 'string' ? (m.get('parent')!.val as string) : '',
        propertyCount: propCounts.get(id) ?? 0,
        rowCount: rowCounts.get(id) ?? 0,
        viewCount: viewCounts.get(id) ?? 0,
      })
    }
    return JSON.stringify(dbs)
  },

  readDatabase(opsJson: string, _wsId: string, dbId: string): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields } = applyAllOps(ops)
    const dbMap = fields.get(dbId)
    if (!dbMap || dbMap.get('$kind')?.val !== 'database' || dbMap.get('trashed')?.val === true) {
      return JSON.stringify(null)
    }
    const orderSort = <T extends { sortKey: string; id: string }>(a: T, b: T) =>
      a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0

    const properties: {
      id: string
      name: string
      type: string
      isTitle: boolean
      sortKey: string
      config: unknown
      options: { id: string; name: string; color: string; sortKey: string }[]
    }[] = []
    const views: { id: string; name: string; type: string; sortKey: string; config: unknown }[] = []

    for (const [id, m] of fields) {
      if (m.get('trashed')?.val === true || m.get('db')?.val !== dbId) continue
      const kind = m.get('$kind')?.val
      if (kind === 'property') {
        const opts: { id: string; name: string; color: string; sortKey: string }[] = []
        for (const [k, rec] of m) {
          if (!k.startsWith('opt:') || rec.val === null || typeof rec.val !== 'object') continue
          const o = rec.val as { name?: unknown; color?: unknown; sortKey?: unknown }
          opts.push({
            id: k.slice(4),
            name: typeof o.name === 'string' ? o.name : '',
            color: typeof o.color === 'string' ? o.color : 'gray',
            sortKey: typeof o.sortKey === 'string' ? o.sortKey : '',
          })
        }
        opts.sort(orderSort)
        const cfg = m.get('config')?.val ?? {}
        properties.push({
          id,
          name: typeof m.get('name')?.val === 'string' ? (m.get('name')!.val as string) : '',
          type: typeof m.get('type')?.val === 'string' ? (m.get('type')!.val as string) : 'text',
          isTitle: Boolean(cfg && typeof cfg === 'object' && (cfg as { title?: unknown }).title),
          sortKey: typeof m.get('sortKey')?.val === 'string' ? (m.get('sortKey')!.val as string) : '',
          config: cfg,
          options: opts,
        })
      } else if (kind === 'view') {
        views.push({
          id,
          name: typeof m.get('name')?.val === 'string' ? (m.get('name')!.val as string) : '',
          type: typeof m.get('type')?.val === 'string' ? (m.get('type')!.val as string) : 'table',
          sortKey: typeof m.get('sortKey')?.val === 'string' ? (m.get('sortKey')!.val as string) : '',
          config: m.get('config')?.val ?? {},
        })
      }
    }
    properties.sort(orderSort)
    views.sort(orderSort)

    const propById = new Map(properties.map(p => [p.id, p]))
    const rows: { id: string; title: string; sortKey: string; createdAt: number; cells: Record<string, unknown>; namedCells: Record<string, unknown> }[] = []
    for (const [id, m] of fields) {
      if (m.get('trashed')?.val === true || m.get('$kind')?.val !== 'row' || m.get('db')?.val !== dbId) continue
      const cells: Record<string, unknown> = {}
      const namedCells: Record<string, unknown> = {}
      for (const p of properties) {
        if (p.type === 'multiSelect' || p.type === 'relation') {
          const prefix = `c:${p.id}/`
          const ids: string[] = []
          for (const [k, rec] of m) {
            if (k.startsWith(prefix) && rec.val === true) ids.push(k.slice(prefix.length))
          }
          ids.sort()
          cells[p.id] = ids
          if (p.type === 'multiSelect') {
            const optMap = new Map(p.options.map(o => [o.id, o.name]))
            namedCells[p.name] = ids.map(oid => optMap.get(oid) ?? oid)
          } else {
            namedCells[p.name] = ids
          }
        } else if (p.type === 'checkbox') {
          const v = m.get(`c:${p.id}`)?.val === true
          cells[p.id] = v
          namedCells[p.name] = v
        } else {
          const raw = m.get(`c:${p.id}`)?.val ?? null
          cells[p.id] = raw
          if (p.type === 'select' && typeof raw === 'string') {
            const opt = p.options.find(o => o.id === raw)
            namedCells[p.name] = opt ? opt.name : raw
          } else {
            namedCells[p.name] = raw
          }
        }
      }
      const titleProp = properties.find(p => p.isTitle) ?? properties[0]
      const titleVal = titleProp ? cells[titleProp.id] : ''
      rows.push({
        id,
        title: typeof titleVal === 'string' ? titleVal : '',
        sortKey: typeof m.get('sortKey')?.val === 'string' ? (m.get('sortKey')!.val as string) : '',
        createdAt: Number(m.get('createdAt')?.val ?? 0),
        cells,
        namedCells,
      })
    }
    rows.sort(orderSort)
    void propById

    return JSON.stringify({
      id: dbId,
      title: typeof dbMap.get('title')?.val === 'string' ? (dbMap.get('title')!.val as string) : '',
      parent: typeof dbMap.get('parent')?.val === 'string' ? (dbMap.get('parent')!.val as string) : '',
      properties,
      views,
      rows,
    })
  },

  nextSortKey(opsJson: string, kind: string, dbId: string, propId: string): string {
    const ops = JSON.parse(opsJson) as OpInput[]
    const { fields } = applyAllOps(ops)
    const keys: string[] = []
    if (propId) {
      const pm = fields.get(propId)
      if (pm) {
        for (const [k, rec] of pm) {
          if (k.startsWith('opt:') && rec.val && typeof rec.val === 'object') {
            const sk = (rec.val as { sortKey?: unknown }).sortKey
            if (typeof sk === 'string' && sk) keys.push(sk)
          }
        }
      }
    } else {
      for (const [, m] of fields) {
        if (m.get('$kind')?.val !== kind) continue
        if (dbId && m.get('db')?.val !== dbId) continue
        const sk = m.get('sortKey')?.val
        if (typeof sk === 'string' && sk) keys.push(sk)
      }
    }
    keys.sort()
    const prev = keys.length ? keys[keys.length - 1]! : null
    return sortKeyBetween(prev, null)
  },

  resolveDatabaseCells(opsJson: string, dbId: string, rowId: string, cellsJson: string): string {
    const dbRaw = api.readDatabase(opsJson, '', dbId)
    const db = JSON.parse(dbRaw) as {
      properties: { id: string; name: string; type: string; options: { id: string; name: string }[] }[]
      rows: { id: string; cells: Record<string, unknown> }[]
    } | null
    if (!db) throw new Error('database not found')
    const input = JSON.parse(cellsJson) as Record<string, unknown>
    const out: Record<string, unknown> = {}
    const existingRow = rowId ? db.rows.find(r => r.id === rowId) : undefined

    const findProp = (k: string) =>
      db.properties.find(p => p.id === k) ??
      db.properties.find(p => p.name.trim().toLowerCase() === k.trim().toLowerCase())

    const resolveOptionId = (prop: { options: { id: string; name: string }[] }, val: string): string => {
      const byId = prop.options.find(o => o.id === val)
      if (byId) return byId.id
      const byName = prop.options.find(o => o.name.trim().toLowerCase() === val.trim().toLowerCase())
      if (byName) return byName.id
      return val
    }

    for (const [rawKey, rawVal] of Object.entries(input)) {
      const prop = findProp(rawKey)
      if (!prop) throw new Error(`unknown property: ${rawKey}`)
      if (prop.type === 'multiSelect' || prop.type === 'relation') {
        const nextIds = new Set<string>()
        const arr = Array.isArray(rawVal) ? rawVal : (typeof rawVal === 'string' && rawVal.trim() ? [rawVal.trim()] : [])
        for (const item of arr) {
          const s = String(item).trim()
          if (!s) continue
          nextIds.add(prop.type === 'multiSelect' ? resolveOptionId(prop, s) : s)
        }
        const prev = Array.isArray(existingRow?.cells[prop.id]) ? (existingRow!.cells[prop.id] as string[]) : []
        for (const oldId of prev) {
          if (!nextIds.has(oldId)) out[`c:${prop.id}/${oldId}`] = false
        }
        for (const newId of nextIds) {
          out[`c:${prop.id}/${newId}`] = true
        }
      } else if (prop.type === 'select') {
        const v = rawVal === null || rawVal === '' ? null : resolveOptionId(prop, String(rawVal))
        Object.assign(out, cellFieldsForMCP({ id: prop.id, type: prop.type }, v))
      } else if (prop.type === 'checkbox') {
        Object.assign(out, cellFieldsForMCP({ id: prop.id, type: prop.type }, rawVal === true || rawVal === 'true'))
      } else if (prop.type === 'number') {
        const v = rawVal === null || rawVal === '' ? null : String(rawVal)
        Object.assign(out, cellFieldsForMCP({ id: prop.id, type: prop.type }, v))
      } else {
        const v = rawVal === null ? null : String(rawVal)
        Object.assign(out, cellFieldsForMCP({ id: prop.id, type: prop.type }, v))
      }
    }
    return JSON.stringify(out)
  },
}

;(globalThis as any).NevisMCP = api
