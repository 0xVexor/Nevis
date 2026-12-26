import * as Y from 'yjs'
import { contentKey } from './native'
import { type OpInput, readPages } from './ops'
import { describeDrawing } from './drawing'

const RTL_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/

export function hasRTL(text: string): boolean {
  return RTL_RE.test(text)
}

export interface RenderedAttachment {
  blob: string
  name: string
  mime: string
  size: number
  isAudio: boolean
}

export function xmlTextToPlainString(node: Y.XmlText): string {
  const delta = node.toDelta() as Array<{ insert?: unknown }>
  let out = ''
  for (const op of delta) {
    if (typeof op.insert === 'string') out += op.insert
  }
  return out
}

function wrapInlineCode(text: string): string {
  const longest = (text.match(/`+/g) ?? []).reduce((m, s) => Math.max(m, s.length), 0)
  const fence = '`'.repeat(longest + 1)
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : ''
  return `${fence}${pad}${text}${pad}${fence}`
}

export function xmlTextToMarkdown(node: Y.XmlText): string {
  const delta = node.toDelta() as Array<{ insert?: unknown; attributes?: Record<string, any> }>
  let out = ''
  for (const op of delta) {
    if (typeof op.insert !== 'string') continue
    let chunk = op.insert
    if (!chunk) continue
    const attrs = op.attributes ?? {}
    if (attrs.code) {
      chunk = wrapInlineCode(chunk)
    } else {
      if (attrs.bold && attrs.italic) chunk = `***${chunk}***`
      else if (attrs.bold) chunk = `**${chunk}**`
      else if (attrs.italic) chunk = `*${chunk}*`
      if (attrs.strike) chunk = `~~${chunk}~~`
      if (attrs.underline) chunk = `<u>${chunk}</u>`
    }
    const href = typeof attrs.link === 'string' ? attrs.link : attrs.link?.href
    if (typeof href === 'string' && href) {
      chunk = `[${chunk}](${href})`
    }
    out += chunk
  }
  return out
}

function extractNodePlainText(el: Y.XmlElement): string {
  let s = ''
  for (let i = 0; i < el.length; i++) {
    const c = el.get(i)
    if (c instanceof Y.XmlText) s += xmlTextToPlainString(c)
    else if (c instanceof Y.XmlElement) {
      if (c.nodeName === 'pageLink') s += String(c.getAttribute('label') || c.getAttribute('dstId') || '')
      else s += extractNodePlainText(c)
    }
  }
  return s
}

export function extractInlineMarkdown(el: Y.XmlElement): string {
  let s = ''
  for (let i = 0; i < el.length; i++) {
    const c = el.get(i)
    if (c instanceof Y.XmlText) s += xmlTextToMarkdown(c)
    else if (c instanceof Y.XmlElement) {
      if (c.nodeName === 'pageLink') {
        s += `[[${String(c.getAttribute('label') || c.getAttribute('dstId') || '')}]]`
      } else {
        s += extractInlineMarkdown(c)
      }
    }
  }
  return s
}

/** The address of a block that markdown can only point at (a drawing, a file or an image), or ''. */
export function mediaRef(node: Y.XmlElement): string {
  const attr = (k: string) => String(node.getAttribute(k) ?? '')
  if (node.nodeName === 'drawing') return `nevis-drawing://${attr('blockId') || contentKey(attr('sceneBlob') || attr('scene')).slice(0, 32)}`
  if (node.nodeName === 'file') return attr('blob') ? `nevis-blob://${attr('blob')}` : ''
  if (node.nodeName === 'image') return attr('blob') ? `nevis-blob://${attr('blob')}` : attr('src')
  return ''
}

/** Every drawing, file and image in a body by its address, wherever it is nested. */
export function collectMedia(parent: Y.XmlFragment, out = new Map<string, Y.XmlElement>()): Map<string, Y.XmlElement> {
  for (const child of parent.toArray()) {
    if (!(child instanceof Y.XmlElement)) continue
    const ref = mediaRef(child)
    if (ref && !out.has(ref)) out.set(ref, child)
    collectMedia(child, out)
  }
  return out
}

/** The markdown line that stands for such a block. */
export function mediaLine(node: Y.XmlElement): string {
  const ref = mediaRef(node)
  if (node.nodeName === 'drawing') return `[${describeDrawing(String(node.getAttribute('scene') ?? ''), !!node.getAttribute('sceneBlob')).title}](${ref})`
  if (node.nodeName === 'image') return `![${String(node.getAttribute('alt') ?? '')}](${ref})`
  return `[${String(node.getAttribute('mime') ?? '').startsWith('audio/') ? '🎙️' : '📎'} ${String(node.getAttribute('name') ?? 'file')}](${ref})`
}

export function renderFragment(frag: Y.XmlFragment): {
  markdown: string
  text: string
  tasks: { index: number; blockId: string; text: string; checked: boolean; due: string }[]
  attachments: RenderedAttachment[]
} {
  const lines: string[] = []
  const textParts: string[] = []
  const tasks: { index: number; blockId: string; text: string; checked: boolean; due: string }[] = []
  const attachments: RenderedAttachment[] = []

  const extractInline = (el: Y.XmlElement): string => extractInlineMarkdown(el)

  const walk = (node: Y.XmlElement | Y.XmlText, indent = '') => {
    if (node instanceof Y.XmlText) {
      const md = xmlTextToMarkdown(node).trim()
      const plain = xmlTextToPlainString(node).trim()
      if (md) lines.push(indent + md)
      if (plain) textParts.push(plain)
      return
    }
    const name = node.nodeName
    if (name === 'heading') {
      const level = Math.max(1, Math.min(6, Number(node.getAttribute('level') ?? 1)))
      const md = extractInline(node).trim()
      const plain = extractNodePlainText(node).trim()
      if (md) lines.push('#'.repeat(level) + ' ' + md)
      if (plain) textParts.push(plain)
      return
    }
    if (name === 'paragraph') {
      const md = extractInline(node).trim()
      const plain = extractNodePlainText(node).trim()
      if (md) lines.push(indent + md)
      if (plain) textParts.push(plain)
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
      const t = extractNodePlainText(node)
      const longest = (t.match(/`{3,}/g) ?? []).reduce((m, s) => Math.max(m, s.length), 2)
      const fence = '`'.repeat(Math.max(3, longest + 1))
      lines.push(fence + lang + '\n' + t + '\n' + fence)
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
          attachments.push(...inner.attachments)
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
        lines.push(mediaLine(node))
        textParts.push(fname)
      }
      return
    }
    if (name === 'image') {
      if (mediaRef(node)) lines.push(mediaLine(node))
      return
    }
    if (name === 'drawing') {
      const { labels } = describeDrawing(String(node.getAttribute('scene') ?? ''), !!node.getAttribute('sceneBlob'))
      lines.push(mediaLine(node))
      if (labels.length) textParts.push(labels.join(' '))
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

export function clearInlineMarks(): Record<string, null> {
  return { bold: null, italic: null, strike: null, code: null, underline: null, link: null }
}

export function makeInlineText(text: string): Y.XmlText {
  const txt = new Y.XmlText()
  const pattern = /(\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|`([^`]+)`|\[([^\]]+)\]\(((?:https?:\/\/|mailto:|tel:)[^)\s]*(?:\([^)\s]*\)[^)\s]*)*)\)|\*([^*]+)\*)/g
  let last = 0
  let pos = 0
  let m: RegExpExecArray | null
  const cleanPlain = (s: string) => s.replace(/<br\s*\/?>/gi, ' ')
  const insertFormatted = (chunk: string, attrs: Record<string, any>) => {
    txt.insert(pos, chunk, { ...clearInlineMarks(), ...attrs })
    pos += chunk.length
  }
  while ((m = pattern.exec(text)) !== null) {
    if (m.index > last) {
      const plain = cleanPlain(text.slice(last, m.index))
      if (plain) insertFormatted(plain, {})
    }
    if (m[2] !== undefined) {
      insertFormatted(m[2], { bold: {}, italic: {} })
    } else if (m[3] !== undefined) {
      insertFormatted(m[3], { bold: {} })
    } else if (m[4] !== undefined) {
      insertFormatted(m[4], { bold: {} })
    } else if (m[5] !== undefined) {
      insertFormatted(m[5], { strike: {} })
    } else if (m[6] !== undefined) {
      insertFormatted(m[6], { code: {} })
    } else if (m[7] !== undefined && m[8] !== undefined) {
      insertFormatted(m[7], { link: { href: m[8], target: '_blank', rel: 'noopener noreferrer nofollow' } })
    } else if (m[9] !== undefined) {
      insertFormatted(m[9], { italic: {} })
    }
    last = pattern.lastIndex
  }
  if (last < text.length) {
    const tail = cleanPlain(text.slice(last))
    if (tail) insertFormatted(tail, {})
  }
  return txt
}

function normalizePageTitle(title: string): string {
  return title
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u0654\u0655\u200c]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

export interface PageLinkResolver {
  (ref: string): { id: string; title: string } | null
  /** Gives the block for a markdown line that points at a drawing, file or image of the page. */
  media?: (ref: string) => Y.XmlElement | null
}

export function buildPageLinkResolver(opsJson: string, wsId: string): PageLinkResolver | undefined {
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
    const norm = normalizePageTitle(target)
    if (norm) {
      const byNorm = pages.find(p => normalizePageTitle(p.title) === norm)
      if (byNorm) return { id: byNorm.id, title: customLabel || byNorm.title || 'Untitled' }
    }
    return null
  }
}

export function appendInlineContent(parent: Y.XmlElement, text: string, resolveLink?: PageLinkResolver) {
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

export function makeParagraph(text: string, dir?: 'rtl' | 'ltr', resolveLink?: PageLinkResolver): Y.XmlElement {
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

export function appendLinesToFragment(frag: Y.XmlFragment, content: string, inheritedDir?: 'rtl' | 'ltr', resolveLink?: PageLinkResolver) {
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

    const mediaMatch = resolveLink?.media && /^!?\[.*\]\((\S+)\)$/.exec(trimmed)
    const media = mediaMatch && resolveLink!.media!(mediaMatch[1]!)
    if (media) {
      flushLists()
      frag.insert(frag.length, [media])
      continue
    }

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
      appendLinesToFragment(callout as unknown as Y.XmlFragment, innerLines.join('\n'), docDir, resolveLink)
      if (callout.length === 0) callout.insert(0, [makeParagraph('', docDir)])
      frag.insert(frag.length, [callout])
      continue
    }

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
      toggle.insert(0, [makeParagraph(title || 'Toggle', undefined, resolveLink)])
      appendLinesToFragment(toggle as unknown as Y.XmlFragment, innerLines.join('\n'), docDir, resolveLink)
      frag.insert(frag.length, [toggle])
      continue
    }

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
      toggle.insert(0, [makeParagraph(title || 'Toggle', undefined, resolveLink)])
      appendLinesToFragment(toggle as unknown as Y.XmlFragment, innerLines.join('\n'), docDir, resolveLink)
      frag.insert(frag.length, [toggle])
      continue
    }

    if (!trimmed) {
      flushLists()
      continue
    }

    if (trimmed.startsWith('|') && i + 1 < rawLines.length && isTableSeparator(rawLines[i + 1]!)) {
      flushLists()
      const headerCells = splitTableRow(trimmed)
      i += 2
      const bodyRows: string[][] = []
      while (i < rawLines.length && rawLines[i]!.trim().startsWith('|')) {
        bodyRows.push(splitTableRow(rawLines[i]!))
        i++
      }
      i--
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
          cell.insert(0, [makeParagraph(cellText, cellDir, resolveLink)])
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
      appendLinesToFragment(callout as unknown as Y.XmlFragment, innerLines.join('\n'), docDir, resolveLink)
      if (callout.length === 0) callout.insert(0, [makeParagraph('', docDir)])
      frag.insert(frag.length, [callout])
      continue
    }

    if (/^>\s?/.test(trimmed)) {
      flushLists()
      const quoteLines: string[] = [trimmed.replace(/^>\s?/, '')]
      while (i + 1 < rawLines.length && /^>\s?/.test(rawLines[i + 1]!.trim())) {
        i++
        quoteLines.push(rawLines[i]!.trim().replace(/^>\s?/, ''))
      }
      const bq = new Y.XmlElement('blockquote')
      if (docDir) bq.setAttribute('dir', docDir)
      appendLinesToFragment(bq as unknown as Y.XmlFragment, quoteLines.join('\n'), docDir, resolveLink)
      if (bq.length === 0) bq.insert(0, [makeParagraph('', docDir)])
      frag.insert(frag.length, [bq])
      continue
    }

    if (/^(---|\*\*\*|___)$/.test(trimmed)) {
      flushLists()
      frag.insert(frag.length, [new Y.XmlElement('horizontalRule')])
      continue
    }

    const indent = raw.length - trimmedStart.length

    const taskMatch = /^[-*]\s+\[([ xX])\]\s+(.*)$/.exec(trimmed)
    if (taskMatch) {
      const item = new Y.XmlElement('taskItem')
      item.setAttribute('checked', (taskMatch[1]!.toLowerCase() === 'x') as unknown as string)
      // renderFragment writes a due date as " (due: …)" after the text
      const dueMatch = /^(.*?)\s*\(due: (\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?)\)$/.exec(taskMatch[2]!)
      const taskText = dueMatch ? dueMatch[1]! : taskMatch[2]!
      if (dueMatch) item.setAttribute('due', dueMatch[2]!)
      const itemDir = docDir ?? (hasRTL(taskMatch[2]!) ? 'rtl' : undefined)
      if (itemDir) item.setAttribute('dir', itemDir)
      item.insert(0, [makeParagraph(taskText, itemDir, resolveLink)])
      pushListItem(indent, 'taskList', item)
      continue
    }

    const bulletMatch = /^[-*]\s+(.*)$/.exec(trimmed)
    if (bulletMatch) {
      const item = new Y.XmlElement('listItem')
      const itemDir = docDir ?? (hasRTL(bulletMatch[1]!) ? 'rtl' : undefined)
      if (itemDir) item.setAttribute('dir', itemDir)
      item.insert(0, [makeParagraph(bulletMatch[1]!, itemDir, resolveLink)])
      pushListItem(indent, 'bulletList', item)
      continue
    }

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
      appendInlineContent(h, headMatch[2]!, resolveLink)
      frag.insert(frag.length, [h])
      continue
    }

    frag.insert(frag.length, [makeParagraph(trimmed, hasRTL(trimmed) ? 'rtl' : docDir, resolveLink)])
  }
  flushLists()
}
