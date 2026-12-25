import * as Y from 'yjs'
import {
  type OpInput,
  type PageState,
  definePageReader,
  mutateYDoc,
  readPages,
  withPageDoc,
} from './ops'
import { type DrawingShape, sceneToShapes, shapesToScene } from './drawing'
import {
  type PageLinkResolver,
  appendInlineContent,
  appendLinesToFragment,
  buildPageLinkResolver,
  clearInlineMarks,
  hasRTL,
  makeInlineText,
  makeParagraph,
  xmlTextToPlainString,
} from './markdown'

export interface InlineMark {
  type: 'bold' | 'italic' | 'strike' | 'code' | 'underline' | 'link'
  href?: string
}

export type StructuredInline =
  | { type: 'text'; text: string; marks?: InlineMark[] }
  | { type: 'pageLink'; targetPageId: string; label: string }

export interface StructuredBlock {
  index?: number
  blockId: string
  type: string
  dir?: string
  level?: number
  language?: string
  content?: string
  text?: string
  inline?: StructuredInline[]
  icon?: string
  open?: boolean
  title?: string
  checked?: boolean
  due?: string
  code?: string
  latex?: string
  blob?: string
  name?: string
  mime?: string
  size?: number
  src?: string
  alt?: string
  width?: number
  align?: string
  items?: StructuredBlock[]
  blocks?: StructuredBlock[]
  columns?: { width: number; blocks: StructuredBlock[] }[]
  rows?: StructuredBlock[][][]
  shapes?: DrawingShape[]
  storedAsAttachment?: boolean
}

export interface PageLinkInfo {
  targetPageId: string
  label: string
  blockId: string
  targetExists: boolean
  targetTitle?: string
}

export interface ExternalLinkInfo {
  href: string
  label: string
  blockId: string
  linkedPageId?: string
}

export interface BacklinkInfo {
  sourcePageId: string
  sourceTitle: string
  sourceIcon: string
  label: string
  blockId: string
  snippet: string
  kind: 'pageLink' | 'url'
}

export function newBlockId(now: number = Date.now()): string {
  const bytes = new Uint8Array(10)
  globalThis.crypto.getRandomValues(bytes)
  const hex = (n: number, w: number) => n.toString(16).padStart(w, '0')
  const hi = Math.floor(now / 0x10000)
  const lo = Math.floor(now % 0x10000)
  const tsHex = hex(hi, 8) + hex(lo, 4)
  const ver = 0x7000 | (((bytes[0]! & 0x0f) << 8) | bytes[1]!)
  const variant = 0x8000 | (((bytes[2]! & 0x3f) << 8) | bytes[3]!)
  let tail = ''
  for (let i = 4; i < 10; i++) tail += hex(bytes[i]!, 2)
  return `${tsHex.slice(0, 8)}-${tsHex.slice(8, 12)}-${hex(ver, 4)}-${hex(variant, 4)}-${tail}`
}

function serializeXmlTextInline(node: Y.XmlText): StructuredInline[] {
  const delta = node.toDelta() as Array<{ insert?: unknown; attributes?: Record<string, any> }>
  const out: StructuredInline[] = []
  for (const op of delta) {
    if (typeof op.insert !== 'string' || !op.insert) continue
    const attrs = op.attributes ?? {}
    const marks: InlineMark[] = []
    if (attrs.bold) marks.push({ type: 'bold' })
    if (attrs.italic) marks.push({ type: 'italic' })
    if (attrs.strike) marks.push({ type: 'strike' })
    if (attrs.code) marks.push({ type: 'code' })
    if (attrs.underline) marks.push({ type: 'underline' })
    const href = typeof attrs.link === 'string' ? attrs.link : attrs.link?.href
    if (typeof href === 'string' && href) marks.push({ type: 'link', href })
    out.push(marks.length ? { type: 'text', text: op.insert, marks } : { type: 'text', text: op.insert })
  }
  return out
}

function serializeInline(el: Y.XmlElement): { text: string; inline: StructuredInline[] } {
  const inline: StructuredInline[] = []
  let text = ''
  for (let i = 0; i < el.length; i++) {
    const c = el.get(i)
    if (c instanceof Y.XmlText) {
      text += xmlTextToPlainString(c)
      inline.push(...serializeXmlTextInline(c))
    } else if (c instanceof Y.XmlElement && c.nodeName === 'pageLink') {
      const targetPageId = String(c.getAttribute('dstId') ?? '')
      const label = String(c.getAttribute('label') ?? '')
      text += label || targetPageId
      inline.push({ type: 'pageLink', targetPageId, label })
    } else if (c instanceof Y.XmlElement) {
      const nested = serializeInline(c)
      text += nested.text
      inline.push(...nested.inline)
    }
  }
  return { text, inline }
}

function serializeChildBlocks(parent: Y.XmlElement | Y.XmlFragment): StructuredBlock[] {
  const out: StructuredBlock[] = []
  for (let i = 0; i < parent.length; i++) {
    const child = parent.get(i)
    if (child instanceof Y.XmlElement) {
      out.push(serializeElement(child, i))
    }
  }
  return out
}

function serializeElement(node: Y.XmlElement, index?: number): StructuredBlock {
  const type = node.nodeName
  const blockId = String(node.getAttribute('blockId') ?? '')
  const dir = String(node.getAttribute('dir') ?? '') || undefined
  const base: StructuredBlock = {
    ...(index !== undefined ? { index } : {}),
    blockId,
    type,
    ...(dir ? { dir } : {}),
  }

  if (type === 'paragraph' || type === 'heading') {
    const { text, inline } = serializeInline(node)
    if (type === 'heading') base.level = Math.max(1, Math.min(6, Number(node.getAttribute('level') ?? 1)))
    base.text = text
    base.inline = inline
    return base
  }
  if (type === 'codeBlock') {
    let content = ''
    for (let i = 0; i < node.length; i++) {
      const c = node.get(i)
      if (c instanceof Y.XmlText) content += xmlTextToPlainString(c)
    }
    base.type = 'code'
    base.language = String(node.getAttribute('language') ?? 'plaintext')
    base.content = content
    return base
  }
  if (type === 'mermaid') {
    base.code = String(node.getAttribute('code') ?? '')
    return base
  }
  if (type === 'mathBlock') {
    base.latex = String(node.getAttribute('latex') ?? '')
    return base
  }
  if (type === 'callout') {
    base.icon = String(node.getAttribute('icon') ?? 'bulb')
    base.blocks = serializeChildBlocks(node)
    return base
  }
  if (type === 'toggle') {
    base.open = node.getAttribute('open') !== false && node.getAttribute('open') !== 'false'
    const children = serializeChildBlocks(node)
    base.title = children[0]?.text ?? ''
    base.blocks = children
    return base
  }
  if (type === 'blockquote') {
    base.blocks = serializeChildBlocks(node)
    return base
  }
  if (type === 'layoutGroup') {
    const columns: { width: number; blocks: StructuredBlock[] }[] = []
    for (let i = 0; i < node.length; i++) {
      const col = node.get(i)
      if (col instanceof Y.XmlElement && col.nodeName === 'layoutColumn') {
        columns.push({
          width: Number(col.getAttribute('width') ?? 0),
          blocks: serializeChildBlocks(col),
        })
      }
    }
    base.columns = columns
    return base
  }
  if (type === 'bulletList' || type === 'orderedList' || type === 'taskList') {
    base.items = serializeChildBlocks(node)
    return base
  }
  if (type === 'listItem' || type === 'taskItem') {
    if (type === 'taskItem') {
      base.checked = node.getAttribute('checked') === true || node.getAttribute('checked') === 'true'
      const due = String(node.getAttribute('due') ?? '')
      if (due) base.due = due
    }
    const children = serializeChildBlocks(node)
    const firstP = children.find(c => c.type === 'paragraph')
    if (firstP) {
      base.text = firstP.text
      base.inline = firstP.inline
    }
    if (children.length > 1) base.blocks = children
    return base
  }
  if (type === 'table') {
    const rows: StructuredBlock[][][] = []
    for (let r = 0; r < node.length; r++) {
      const row = node.get(r)
      if (!(row instanceof Y.XmlElement)) continue
      const cells: StructuredBlock[][] = []
      for (let c = 0; c < row.length; c++) {
        const cell = row.get(c)
        if (cell instanceof Y.XmlElement) cells.push(serializeChildBlocks(cell))
      }
      rows.push(cells)
    }
    base.rows = rows
    return base
  }
  if (type === 'drawing') {
    const scene = String(node.getAttribute('scene') ?? '')
    if (node.getAttribute('sceneBlob')) base.storedAsAttachment = true
    else base.shapes = (scene && sceneToShapes(scene)) || []
    return base
  }
  if (type === 'image' || type === 'file') {
    for (const key of ['blob', 'name', 'mime', 'src', 'alt', 'align'] as const) {
      const v = String(node.getAttribute(key) ?? '')
      if (v) (base as any)[key] = v
    }
    const size = Number(node.getAttribute('size') ?? 0)
    if (size) base.size = size
    const width = Number(node.getAttribute('width') ?? 0)
    if (width) base.width = width
    return base
  }
  return base
}

function appendStructuredInline(
  parent: Y.XmlElement,
  spec: { content?: unknown; text?: unknown; inline?: unknown },
  resolveLink?: PageLinkResolver,
) {
  const nodes = Array.isArray(spec.inline)
    ? (spec.inline as any[])
    : Array.isArray(spec.content)
      ? (spec.content as any[])
      : null
  if (nodes) {
    for (const item of nodes) {
      if (!item || typeof item !== 'object') continue
      if (item.type === 'pageLink' || item.type === 'page_link') {
        const dstId = String(item.targetPageId ?? item.dstId ?? '').trim()
        if (!dstId) continue
        const resolved = resolveLink?.(dstId)
        const label = String(item.label ?? resolved?.title ?? 'Untitled')
        const link = new Y.XmlElement('pageLink')
        link.setAttribute('dstId', dstId)
        link.setAttribute('label', label)
        parent.insert(parent.length, [link])
      } else if (item.type === 'text' && typeof item.text === 'string' && item.text) {
        const txt = new Y.XmlText()
        const attrs: Record<string, any> = {}
        if (Array.isArray(item.marks)) {
          for (const m of item.marks) {
            if (!m || typeof m !== 'object') continue
            if (m.type === 'link' && typeof m.href === 'string') {
              attrs.link = { href: m.href, target: '_blank', rel: 'noopener noreferrer nofollow' }
            } else if (typeof m.type === 'string') {
              attrs[m.type] = {}
            }
          }
        }
        txt.insert(0, item.text, Object.keys(attrs).length ? { ...clearInlineMarks(), ...attrs } : clearInlineMarks())
        parent.insert(parent.length, [txt])
      }
    }
    return
  }
  const raw = typeof spec.content === 'string' ? spec.content : typeof spec.text === 'string' ? spec.text : ''
  if (raw) appendInlineContent(parent, raw, resolveLink)
}

function resolveDir(text: string, explicitDir?: unknown): 'rtl' | 'ltr' | undefined {
  if (explicitDir === 'rtl' || explicitDir === 'ltr') return explicitDir
  return hasRTL(text) ? 'rtl' : undefined
}

function inlineTextHint(spec: any): string {
  if (typeof spec.content === 'string') return spec.content
  if (typeof spec.text === 'string') return spec.text
  if (Array.isArray(spec.inline)) {
    return spec.inline.map((n: any) => String(n?.text ?? n?.label ?? '')).join('')
  }
  if (Array.isArray(spec.content)) {
    return spec.content.map((n: any) => String(n?.text ?? n?.label ?? '')).join('')
  }
  return ''
}

function buildBlockElement(spec: Record<string, any>, resolveLink?: PageLinkResolver, forceId?: string): Y.XmlElement {
  const kind = String(spec.type ?? 'paragraph')
  const bid = forceId || (typeof spec.blockId === 'string' && spec.blockId ? spec.blockId : newBlockId())

  if (kind === 'code' || kind === 'codeBlock') {
    const cb = new Y.XmlElement('codeBlock')
    cb.setAttribute('blockId', bid)
    cb.setAttribute('language', String(spec.language ?? 'plaintext') || 'plaintext')
    if (spec.dir === 'rtl' || spec.dir === 'ltr') cb.setAttribute('dir', spec.dir)
    const code = typeof spec.content === 'string' ? spec.content : typeof spec.code === 'string' ? spec.code : ''
    const txt = new Y.XmlText()
    if (code) txt.insert(0, code)
    cb.insert(0, [txt])
    return cb
  }

  if (kind === 'pageLink' || kind === 'page_link') {
    const p = new Y.XmlElement('paragraph')
    p.setAttribute('blockId', bid)
    const dstId = String(spec.targetPageId ?? spec.dstId ?? '').trim()
    const resolved = dstId ? resolveLink?.(dstId) : null
    const label = String(spec.label ?? resolved?.title ?? 'Untitled')
    if (hasRTL(label)) p.setAttribute('dir', 'rtl')
    const link = new Y.XmlElement('pageLink')
    link.setAttribute('dstId', dstId)
    link.setAttribute('label', label)
    p.insert(0, [link])
    return p
  }

  if (kind === 'heading') {
    const h = new Y.XmlElement('heading')
    h.setAttribute('blockId', bid)
    const level = Math.max(1, Math.min(3, Number(spec.level ?? 2) || 2))
    h.setAttribute('level', level as unknown as string)
    const dir = resolveDir(inlineTextHint(spec), spec.dir)
    if (dir) h.setAttribute('dir', dir)
    appendStructuredInline(h, spec, resolveLink)
    return h
  }

  if (kind === 'paragraph') {
    const p = new Y.XmlElement('paragraph')
    p.setAttribute('blockId', bid)
    const dir = resolveDir(inlineTextHint(spec), spec.dir)
    if (dir) p.setAttribute('dir', dir)
    appendStructuredInline(p, spec, resolveLink)
    return p
  }

  if (kind === 'task' || kind === 'taskItem') {
    const list = new Y.XmlElement('taskList')
    list.setAttribute('blockId', newBlockId())
    list.insert(0, [buildTaskItem(spec, resolveLink, bid)])
    return list
  }

  if (kind === 'taskList') {
    const list = new Y.XmlElement('taskList')
    list.setAttribute('blockId', bid)
    const items = Array.isArray(spec.items) ? spec.items : []
    for (const item of items) {
      const itemSpec = typeof item === 'string' ? { text: item } : (item ?? {})
      list.insert(list.length, [buildTaskItem(itemSpec, resolveLink)])
    }
    return list
  }

  if (kind === 'bulletList' || kind === 'orderedList') {
    const list = new Y.XmlElement(kind)
    list.setAttribute('blockId', bid)
    const items = Array.isArray(spec.items) ? spec.items : []
    for (const item of items) {
      const li = new Y.XmlElement('listItem')
      li.setAttribute('blockId', newBlockId())
      const text = typeof item === 'string' ? item : String(item?.text ?? item?.content ?? '')
      const dir = resolveDir(text, item?.dir)
      if (dir) li.setAttribute('dir', dir)
      li.insert(0, [makeParagraph(text, dir, resolveLink)])
      list.insert(list.length, [li])
    }
    return list
  }

  if (kind === 'callout') {
    const c = new Y.XmlElement('callout')
    c.setAttribute('blockId', bid)
    c.setAttribute('icon', String(spec.icon ?? 'bulb') || 'bulb')
    if (Array.isArray(spec.blocks) && spec.blocks.length) {
      for (const b of spec.blocks) c.insert(c.length, [buildBlockElement(b, resolveLink)])
    } else if (typeof spec.content === 'string' && spec.content.trim()) {
      appendLinesToFragment(c as unknown as Y.XmlFragment, spec.content, undefined, resolveLink)
    } else {
      c.insert(0, [makeParagraph('', undefined, resolveLink)])
    }
    return c
  }

  if (kind === 'toggle') {
    const tg = new Y.XmlElement('toggle')
    tg.setAttribute('blockId', bid)
    tg.setAttribute('open', (spec.open !== false) as unknown as string)
    const title = String(spec.title ?? 'Toggle')
    const dir = resolveDir(title, spec.dir)
    tg.insert(0, [makeParagraph(title, dir, resolveLink)])
    if (Array.isArray(spec.blocks)) {
      for (const b of spec.blocks) tg.insert(tg.length, [buildBlockElement(b, resolveLink)])
    } else if (typeof spec.content === 'string' && spec.content.trim()) {
      appendLinesToFragment(tg as unknown as Y.XmlFragment, spec.content, undefined, resolveLink)
    }
    return tg
  }

  if (kind === 'blockquote') {
    const bq = new Y.XmlElement('blockquote')
    bq.setAttribute('blockId', bid)
    if (Array.isArray(spec.blocks) && spec.blocks.length) {
      for (const b of spec.blocks) bq.insert(bq.length, [buildBlockElement(b, resolveLink)])
    } else {
      appendLinesToFragment(bq as unknown as Y.XmlFragment, String(spec.content ?? spec.text ?? ''), undefined, resolveLink)
    }
    if (bq.length === 0) bq.insert(0, [makeParagraph('', undefined, resolveLink)])
    return bq
  }

  if (kind === 'mermaid') {
    const m = new Y.XmlElement('mermaid')
    m.setAttribute('blockId', bid)
    m.setAttribute('code', String(spec.code ?? spec.content ?? ''))
    return m
  }

  if (kind === 'mathBlock') {
    const mb = new Y.XmlElement('mathBlock')
    mb.setAttribute('blockId', bid)
    mb.setAttribute('latex', String(spec.latex ?? spec.content ?? ''))
    return mb
  }

  if (kind === 'columns' || kind === 'layoutGroup') {
    const group = new Y.XmlElement('layoutGroup')
    group.setAttribute('blockId', bid)
    const cols = Array.isArray(spec.columns) ? spec.columns.slice(0, 3) : [[], []]
    for (const colSpec of cols) {
      const col = new Y.XmlElement('layoutColumn')
      col.setAttribute('blockId', newBlockId())
      col.setAttribute('width', 0 as unknown as string)
      if (typeof colSpec === 'string') {
        appendLinesToFragment(col as unknown as Y.XmlFragment, colSpec, undefined, resolveLink)
      } else if (Array.isArray(colSpec)) {
        for (const b of colSpec) col.insert(col.length, [buildBlockElement(b, resolveLink)])
      } else if (colSpec && typeof colSpec === 'object' && Array.isArray(colSpec.blocks)) {
        for (const b of colSpec.blocks) col.insert(col.length, [buildBlockElement(b, resolveLink)])
      }
      if (col.length === 0) col.insert(0, [makeParagraph('')])
      group.insert(group.length, [col])
    }
    return group
  }

  if (kind === 'drawing') {
    const d = new Y.XmlElement('drawing')
    d.setAttribute('blockId', bid)
    d.setAttribute('scene', shapesToScene(spec.shapes))
    return d
  }

  if (kind === 'horizontalRule' || kind === 'hr') {
    const hr = new Y.XmlElement('horizontalRule')
    hr.setAttribute('blockId', bid)
    return hr
  }

  throw new Error(`Unsupported block type: ${kind}`)
}

function buildTaskItem(spec: Record<string, any>, resolveLink?: PageLinkResolver, forceId?: string): Y.XmlElement {
  const item = new Y.XmlElement('taskItem')
  item.setAttribute('blockId', forceId || newBlockId())
  item.setAttribute('checked', Boolean(spec.checked) as unknown as string)
  if (typeof spec.due === 'string' && spec.due) item.setAttribute('due', spec.due)
  const hint = inlineTextHint(spec)
  const dir = resolveDir(hint, spec.dir)
  if (dir) item.setAttribute('dir', dir)
  const p = new Y.XmlElement('paragraph')
  if (dir) p.setAttribute('dir', dir)
  appendStructuredInline(p, spec, resolveLink)
  item.insert(0, [p])
  return item
}

function findBlockLocation(
  parent: Y.XmlElement | Y.XmlFragment,
  blockId: string,
  index: number,
): { parent: Y.XmlElement | Y.XmlFragment; childIndex: number; node: Y.XmlElement } | null {
  if (blockId) {
    for (let i = 0; i < parent.length; i++) {
      const c = parent.get(i)
      if (!(c instanceof Y.XmlElement)) continue
      if (String(c.getAttribute('blockId') ?? '') === blockId) {
        return { parent, childIndex: i, node: c }
      }
      const nested = findBlockLocation(c, blockId, -1)
      if (nested) return nested
    }
    return null
  }
  if (index >= 0 && index < parent.length) {
    const c = parent.get(index)
    if (c instanceof Y.XmlElement) return { parent, childIndex: index, node: c }
  }
  return null
}

type RawPageLink = Pick<PageLinkInfo, 'targetPageId' | 'label' | 'blockId'>

/** Adds the state of the target page. It is not part of `collectLinks`, because the target can change when this page does not. */
function withTarget(link: RawPageLink, pageById: Map<string, PageState>): PageLinkInfo {
  const target = pageById.get(link.targetPageId)
  const live = target && !target.trashed
  return { ...link, targetExists: Boolean(live), ...(live ? { targetTitle: target.title || 'Untitled' } : {}) }
}

const linksOfPage = definePageReader('links', collectLinks)

function collectLinks(frag: Y.XmlFragment): { pageLinks: RawPageLink[]; externalLinks: ExternalLinkInfo[] } {
  const pageLinks: RawPageLink[] = []
  const externalLinks: ExternalLinkInfo[] = []

  const walk = (node: Y.XmlElement | Y.XmlText, blockId: string) => {
    if (node instanceof Y.XmlText) {
      const delta = node.toDelta() as Array<{ insert?: unknown; attributes?: Record<string, any> }>
      for (const op of delta) {
        if (typeof op.insert !== 'string') continue
        const href = typeof op.attributes?.link === 'string' ? op.attributes.link : op.attributes?.link?.href
        if (typeof href === 'string' && href) {
          const m = /[?&]page=([0-9a-f-]+)/i.exec(href)
          externalLinks.push({
            href,
            label: op.insert,
            blockId,
            ...(m?.[1] ? { linkedPageId: m[1] } : {}),
          })
        }
      }
      return
    }
    const nextBlockId = String(node.getAttribute('blockId') ?? '') || blockId
    if (node.nodeName === 'pageLink') {
      pageLinks.push({
        targetPageId: String(node.getAttribute('dstId') ?? ''),
        label: String(node.getAttribute('label') ?? ''),
        blockId: nextBlockId,
      })
      return
    }
    for (let i = 0; i < node.length; i++) {
      const c = node.get(i)
      if (c instanceof Y.XmlElement || c instanceof Y.XmlText) walk(c, nextBlockId)
    }
  }

  for (let i = 0; i < frag.length; i++) {
    const c = frag.get(i)
    if (c instanceof Y.XmlElement || c instanceof Y.XmlText) walk(c, '')
  }
  return { pageLinks, externalLinks }
}

export function getPageBlocks(opsJson: string, wsId: string, pageId: string): string {
  const ops = JSON.parse(opsJson) as OpInput[]
  const page = readPages(ops, wsId).find(p => p.id === pageId && !p.trashed)
  if (!page) return JSON.stringify(null)
  if (page.locked) return JSON.stringify({ id: page.id, title: page.title, locked: true, blocks: [] })
  const blocks = withPageDoc(page, (_ydoc, frag) => serializeChildBlocks(frag))
  return JSON.stringify({ id: page.id, title: page.title, blocks })
}

export function encodeCreateBlock(
  updatesJson: string,
  blockJson: string,
  index: number,
  opsJson = '',
  wsId = '',
): string {
  const spec = JSON.parse(blockJson) as Record<string, any>
  const resolveLink = buildPageLinkResolver(opsJson, wsId)
  let createdBlockId = ''
  let insertedIndex = 0
  const update = mutateYDoc(updatesJson, (_ydoc, frag) => {
    const el = buildBlockElement(spec, resolveLink)
    insertedIndex = index >= 0 && index <= frag.length ? index : frag.length
    frag.insert(insertedIndex, [el])
    createdBlockId = String(el.getAttribute('blockId') ?? '')
  })
  return JSON.stringify({ update, blockId: createdBlockId, index: insertedIndex })
}

export function encodeUpdateBlock(
  updatesJson: string,
  blockId: string,
  index: number,
  patchJson: string,
  opsJson = '',
  wsId = '',
): string {
  const patch = JSON.parse(patchJson) as Record<string, any>
  const resolveLink = buildPageLinkResolver(opsJson, wsId)
  let updatedType = ''
  let resolvedBlockId = blockId
  const update = mutateYDoc(updatesJson, (_ydoc, frag) => {
    const loc = findBlockLocation(frag, blockId, index)
    if (!loc) return false
    const { parent, childIndex, node } = loc
    resolvedBlockId = String(node.getAttribute('blockId') ?? '') || newBlockId()
    if (!node.getAttribute('blockId')) node.setAttribute('blockId', resolvedBlockId)
    const curType = node.nodeName
    const targetType = typeof patch.type === 'string' ? patch.type : ''

    if (targetType && targetType !== curType && !(targetType === 'code' && curType === 'codeBlock')) {
      const replacement = buildBlockElement(patch, resolveLink, resolvedBlockId)
      parent.delete(childIndex, 1)
      parent.insert(childIndex, [replacement])
      updatedType = replacement.nodeName === 'codeBlock' ? 'code' : replacement.nodeName
      return
    }

    if (curType === 'codeBlock') {
      if (typeof patch.language === 'string') node.setAttribute('language', patch.language || 'plaintext')
      if (typeof patch.content === 'string') {
        if (node.length > 0) node.delete(0, node.length)
        const txt = new Y.XmlText()
        if (patch.content) txt.insert(0, patch.content)
        node.insert(0, [txt])
      }
      updatedType = 'code'
      return
    }

    if (curType === 'paragraph' || curType === 'heading') {
      if (curType === 'heading' && patch.level !== undefined) {
        node.setAttribute('level', Math.max(1, Math.min(3, Number(patch.level) || 2)) as unknown as string)
      }
      const dir = resolveDir(inlineTextHint(patch), patch.dir)
      if (dir) node.setAttribute('dir', dir)
      if (patch.content !== undefined || patch.text !== undefined || patch.inline !== undefined) {
        if (node.length > 0) node.delete(0, node.length)
        appendStructuredInline(node, patch, resolveLink)
      }
      updatedType = curType
      return
    }

    if (curType === 'taskItem') {
      if (typeof patch.checked === 'boolean') node.setAttribute('checked', patch.checked as unknown as string)
      if (typeof patch.due === 'string') node.setAttribute('due', patch.due)
      if (patch.content !== undefined || patch.text !== undefined || patch.inline !== undefined) {
        const firstP = node.get(0)
        const p = firstP instanceof Y.XmlElement && firstP.nodeName === 'paragraph' ? firstP : new Y.XmlElement('paragraph')
        if (p.length > 0) p.delete(0, p.length)
        appendStructuredInline(p, patch, resolveLink)
        if (p !== firstP) node.insert(0, [p])
      }
      updatedType = 'taskItem'
      return
    }

    if (curType === 'mermaid') {
      node.setAttribute('code', String(patch.code ?? patch.content ?? ''))
      updatedType = 'mermaid'
      return
    }

    if (curType === 'mathBlock') {
      node.setAttribute('latex', String(patch.latex ?? patch.content ?? ''))
      updatedType = 'mathBlock'
      return
    }

    if (curType === 'callout') {
      if (typeof patch.icon === 'string') node.setAttribute('icon', patch.icon || 'bulb')
      if (typeof patch.content === 'string') {
        if (node.length > 0) node.delete(0, node.length)
        appendLinesToFragment(node as unknown as Y.XmlFragment, patch.content, undefined, resolveLink)
        if (node.length === 0) node.insert(0, [makeParagraph('')])
      }
      updatedType = 'callout'
      return
    }

    if (curType === 'toggle') {
      if (typeof patch.open === 'boolean') node.setAttribute('open', patch.open as unknown as string)
      if (typeof patch.title === 'string') {
        if (node.length > 0) node.delete(0, 1)
        node.insert(0, [makeParagraph(patch.title, resolveDir(patch.title, patch.dir), resolveLink)])
      }
      if (typeof patch.content === 'string') {
        if (node.length > 1) node.delete(1, node.length - 1)
        appendLinesToFragment(node as unknown as Y.XmlFragment, patch.content, undefined, resolveLink)
      }
      updatedType = 'toggle'
      return
    }

    // These hold content that a patch cannot describe, so building a new block from the patch would lose it.
    if (curType === 'image' || curType === 'file') throw new Error(`A block of type ${curType} cannot be edited: move or delete it`)

    const replacement = buildBlockElement({ ...patch, type: curType }, resolveLink, resolvedBlockId)
    parent.delete(childIndex, 1)
    parent.insert(childIndex, [replacement])
    updatedType = replacement.nodeName
  })
  return JSON.stringify({ update, blockId: resolvedBlockId, type: updatedType })
}

const LIST_ITEMS: Record<string, string[]> = { bulletList: ['listItem'], orderedList: ['listItem'], taskList: ['taskItem'] }
/** Blocks that hold any other blocks. The rest (a table, a table row, a column group) keep a fixed structure. */
const CONTAINERS = new Set(['callout', 'toggle', 'blockquote', 'layoutColumn', 'listItem', 'taskItem', 'tableCell', 'tableHeader'])

type Location = NonNullable<ReturnType<typeof findBlockLocation>>

function isElement(node: Y.XmlElement | Y.XmlFragment): node is Y.XmlElement {
  return node instanceof Y.XmlElement
}

/** Removes a block and keeps the page valid: the editor deletes a node whose content breaks the schema. */
function removeBlock(frag: Y.XmlFragment, loc: Location): void {
  const { parent, childIndex, node } = loc
  if (isElement(parent)) {
    const isItem = LIST_ITEMS[parent.nodeName]?.includes(node.nodeName)
    if (!isItem && !CONTAINERS.has(parent.nodeName)) throw new Error(`A ${node.nodeName} cannot be taken out of its ${parent.nodeName}: use the whole block`)
    if (childIndex === 0 && ['toggle', 'listItem', 'taskItem'].includes(parent.nodeName)) throw new Error(`This is the text of a ${parent.nodeName}: use the whole block, or update its text`)
    if (isItem && parent.length === 1) {
      const outer = parent.parent as Y.XmlElement | Y.XmlFragment
      const at = outer.toArray().indexOf(parent)
      outer.delete(at, 1)
      if (outer.length === 0) outer.insert(0, [makeParagraph('')])
      return
    }
  }
  parent.delete(childIndex, 1)
  if (parent.length === 0) parent.insert(0, [makeParagraph('')])
}

/** The place after a block where `node` may stand: next to it, or else after the block around it. */
function placeAfter(loc: Location, node: Y.XmlElement): { parent: Y.XmlElement | Y.XmlFragment; index: number } {
  let { parent, node: anchor } = loc
  const isItem = node.nodeName === 'listItem' || node.nodeName === 'taskItem'
  while (isElement(parent)) {
    if (isItem ? LIST_ITEMS[parent.nodeName]?.includes(node.nodeName) : CONTAINERS.has(parent.nodeName)) break
    anchor = parent
    parent = parent.parent as Y.XmlElement | Y.XmlFragment
  }
  return { parent, index: parent.toArray().indexOf(anchor) + 1 }
}

/** A list item can only stand in a list. */
function standalone(node: Y.XmlElement, listName: string): Y.XmlElement {
  if (node.nodeName !== 'listItem' && node.nodeName !== 'taskItem') return node
  const list = new Y.XmlElement(LIST_ITEMS[listName] ? listName : node.nodeName === 'taskItem' ? 'taskList' : 'bulletList')
  list.setAttribute('blockId', newBlockId())
  list.insert(0, [node])
  return list
}

const previewOf = (node: Y.XmlElement): string => {
  const read = (n: Y.XmlElement): string => n.toArray().map(c => (c instanceof Y.XmlText ? xmlTextToPlainString(c) : c instanceof Y.XmlElement ? read(c) : '')).join(' ')
  return read(node).replace(/\s+/g, ' ').trim().slice(0, 120)
}

export function encodeDeleteBlock(updatesJson: string, blockId: string, index: number): string {
  let type = '', text = ''
  const update = mutateYDoc(updatesJson, (_ydoc, frag) => {
    const loc = findBlockLocation(frag, blockId, index)
    if (!loc) return false
    type = loc.node.nodeName
    text = previewOf(loc.node)
    removeBlock(frag, loc)
  })
  return JSON.stringify({ update, type, text })
}

export interface MoveTarget { afterBlockId?: string; toIndex?: number }

function insertMoved(frag: Y.XmlFragment, node: Y.XmlElement, listName: string, to: MoveTarget): void {
  if (to.afterBlockId) {
    const anchor = findBlockLocation(frag, to.afterBlockId, -1)
    if (!anchor) throw new Error('afterBlockId: block not found in the target page')
    const place = placeAfter(anchor, node)
    const inList = isElement(place.parent) && LIST_ITEMS[place.parent.nodeName]
    place.parent.insert(place.index, [inList ? node : standalone(node, listName)])
    return
  }
  const at = to.toIndex !== undefined && to.toIndex >= 0 && to.toIndex <= frag.length ? to.toIndex : frag.length
  frag.insert(at, [standalone(node, listName)])
}

/** Moves a block. With `targetJson` null the target is the same page. For another page `targetUpdate` must be stored BEFORE `update`: a
 *  failure between the two then leaves the block twice and never lost. */
export function encodeMoveBlock(updatesJson: string, blockId: string, index: number, toJson: string, targetJson: string | null): string {
  const to = JSON.parse(toJson) as MoveTarget
  let type = '', movedId = '', targetUpdate = ''
  const update = mutateYDoc(updatesJson, (_ydoc, frag) => {
    const loc = findBlockLocation(frag, blockId, index)
    if (!loc) return false
    const { node, parent } = loc
    if (targetJson === null && to.afterBlockId && (String(node.getAttribute('blockId') ?? '') === to.afterBlockId || findBlockLocation(node, to.afterBlockId, -1))) {
      throw new Error('A block cannot be moved after itself or into itself')
    }
    const copy = node.clone()
    const listName = isElement(parent) ? parent.nodeName : ''
    type = node.nodeName
    movedId = String(node.getAttribute('blockId') ?? '') || newBlockId()
    copy.setAttribute('blockId', movedId)
    if (targetJson !== null) {
      targetUpdate = mutateYDoc(targetJson, (_t, targetFrag) => insertMoved(targetFrag, copy, listName, to))
      removeBlock(frag, loc)
      return
    }
    removeBlock(frag, loc)
    insertMoved(frag, copy, listName, to)
  })
  return JSON.stringify({ update, targetUpdate, blockId: movedId, type })
}

export function encodeCreatePageLink(
  updatesJson: string,
  targetPageId: string,
  label: string,
  blockId: string,
  index: number,
  opsJson: string,
  wsId: string,
): string {
  const ops = JSON.parse(opsJson) as OpInput[]
  const target = readPages(ops, wsId).find(p => p.id === targetPageId && !p.trashed)
  if (!target) {
    throw new Error(`Target page not found: ${targetPageId}`)
  }
  const resolvedLabel = label.trim() || target.title || 'Untitled'
  let touchedBlockId = blockId
  const update = mutateYDoc(updatesJson, (_ydoc, frag) => {
    const link = new Y.XmlElement('pageLink')
    link.setAttribute('dstId', target.id)
    link.setAttribute('label', resolvedLabel)

    if (blockId || index >= 0) {
      const loc = findBlockLocation(frag, blockId, index)
      if (!loc) return false
      let inlineContainer: Y.XmlElement = loc.node
      if (loc.node.nodeName === 'taskItem' || loc.node.nodeName === 'listItem') {
        const first = loc.node.get(0)
        if (first instanceof Y.XmlElement && first.nodeName === 'paragraph') inlineContainer = first
      }
      if (inlineContainer.nodeName !== 'paragraph' && inlineContainer.nodeName !== 'heading') {
        throw new Error(`Cannot append inline link to block of type ${loc.node.nodeName}`)
      }
      if (inlineContainer.length > 0) {
        const sp = new Y.XmlText()
        sp.insert(0, ' ')
        inlineContainer.insert(inlineContainer.length, [sp])
      }
      inlineContainer.insert(inlineContainer.length, [link])
      touchedBlockId = String(loc.node.getAttribute('blockId') ?? '') || blockId
      return
    }

    const p = new Y.XmlElement('paragraph')
    touchedBlockId = newBlockId()
    p.setAttribute('blockId', touchedBlockId)
    if (hasRTL(resolvedLabel)) p.setAttribute('dir', 'rtl')
    p.insert(0, [link])
    frag.insert(frag.length, [p])
  })
  return JSON.stringify({ update, targetPageId: target.id, label: resolvedLabel, blockId: touchedBlockId })
}

export function getPageLinks(opsJson: string, wsId: string, pageId: string): string {
  const ops = JSON.parse(opsJson) as OpInput[]
  const allPages = readPages(ops, wsId)
  const pageById = new Map(allPages.map(p => [p.id, p]))
  const page = pageById.get(pageId)
  if (!page || page.trashed) return JSON.stringify(null)
  if (page.locked) return JSON.stringify({ pageId, locked: true, pageLinks: [], externalLinks: [] })
  const { pageLinks, externalLinks } = linksOfPage(page)
  return JSON.stringify({ pageId, pageLinks: pageLinks.map(l => withTarget(l, pageById)), externalLinks })
}

export function getPageBacklinks(opsJson: string, wsId: string, targetPageId: string): string {
  const ops = JSON.parse(opsJson) as OpInput[]
  const allPages = readPages(ops, wsId).filter(p => !p.trashed)
  const pageById = new Map(allPages.map(p => [p.id, p]))
  const target = pageById.get(targetPageId)
  if (!target) return JSON.stringify(null)

  const backlinks: BacklinkInfo[] = []
  for (const p of allPages) {
    if (p.id === targetPageId || p.locked) continue
    const { pageLinks, externalLinks } = linksOfPage(p)
    const matchedInternal = pageLinks.filter(l => l.targetPageId === targetPageId)
    for (const l of matchedInternal) {
      backlinks.push({
        sourcePageId: p.id,
        sourceTitle: p.title || 'Untitled',
        sourceIcon: p.icon,
        label: l.label,
        blockId: l.blockId,
        snippet: l.label,
        kind: 'pageLink',
      })
    }
    for (const l of externalLinks) {
      if (l.linkedPageId === targetPageId) {
        backlinks.push({
          sourcePageId: p.id,
          sourceTitle: p.title || 'Untitled',
          sourceIcon: p.icon,
          label: l.label,
          blockId: l.blockId,
          snippet: l.href,
          kind: 'url',
        })
      }
    }
  }
  return JSON.stringify({
    targetPageId: target.id,
    targetTitle: target.title || 'Untitled',
    backlinks,
  })
}
