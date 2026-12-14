// Shared single-transaction Yjs document checklist & preview operations used by both Web/Desktop (`Workspace`) and iOS Engine.
import { BODY, schema, uuidv7 } from '@nevis/schema'
import * as Y from 'yjs'

export interface DocTaskTarget {
  blockId?: string
  ordinal?: number
}

export type TextDirection = 'rtl' | 'ltr'

export interface ExtractedDocTask {
  blockId: string
  text: string
  checked: boolean
  dir?: TextDirection
}

type PMNodeLike = {
  type?: string
  text?: string
  attrs?: Record<string, unknown>
  content?: PMNodeLike[]
}

const explicitDir = (dir: unknown): TextDirection | undefined => (dir === 'rtl' || dir === 'ltr' ? dir : undefined)

function firstNonEmptyBlockDir(node: PMNodeLike | null | undefined, inherited?: TextDirection): TextDirection | undefined {
  if (!node) return undefined
  const nodeDir = explicitDir(node.attrs?.dir) ?? inherited
  if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'codeBlock') {
    return inlineTextOf(node).trim() ? nodeDir : undefined
  }
  for (const c of node.content ?? []) {
    const found = firstNonEmptyBlockDir(c, nodeDir)
    if (found !== undefined) return found
    if ((c.type === 'paragraph' || c.type === 'heading' || c.type === 'codeBlock') && inlineTextOf(c).trim()) {
      return undefined
    }
  }
  return undefined
}

function inlineTextOf(node: PMNodeLike | null | undefined): string {
  if (!node) return ''
  if (node.type === 'text') return node.text ?? ''
  if (node.type === 'pageLink') return String(node.attrs?.label ?? '')
  if (node.type === 'mathInline') return String(node.attrs?.latex ?? '')
  return (node.content ?? []).map(inlineTextOf).join('')
}

/** Extracts non-empty checklist items from a projected ProseMirror JSON document. */
export function collectDocTasks(docJson: PMNodeLike | null | undefined): ExtractedDocTask[] {
  const out: ExtractedDocTask[] = []
  const walk = (n: PMNodeLike | null | undefined, inherited?: TextDirection) => {
    if (!n) return
    const nodeDir = explicitDir(n.attrs?.dir) ?? inherited
    if (n.type === 'taskItem') {
      const paras = (n.content ?? []).filter(c => c.type === 'paragraph')
      const text = paras
        .map(inlineTextOf)
        .join(' ')
        .trim()
      if (text) {
        const paraDir = paras.map(p => explicitDir(p.attrs?.dir)).find(Boolean)
        const dir = paraDir ?? nodeDir
        out.push({
          blockId: typeof n.attrs?.blockId === 'string' ? n.attrs.blockId : '',
          text,
          checked: n.attrs?.checked === true,
          ...(dir ? { dir } : {}),
        })
      }
      return
    }
    for (const c of n.content ?? []) walk(c, nodeDir)
  }
  walk(docJson)
  return out
}

/** Builds a short plain-text preview excerpt and optional explicit first-block direction. */
export function extractDocPreviewInfo(docJson: unknown, maxChars = 180): { text: string; dir?: TextDirection } {
  if (!docJson || typeof docJson !== 'object') return { text: '' }
  const root = schema.nodeFromJSON(docJson)
  const text = root.textBetween(0, Math.min(maxChars + 40, root.content.size), ' ').slice(0, maxChars)
  const dir = firstNonEmptyBlockDir(docJson as PMNodeLike)
  return { text, ...(dir ? { dir } : {}) }
}

/** Builds a short plain-text preview excerpt from a projected ProseMirror JSON document. */
export function extractDocPreview(docJson: unknown, maxChars = 180): string {
  return extractDocPreviewInfo(docJson, maxChars).text
}

/** Toggles a checklist item's `checked` attribute in one Yjs transaction (matched by `blockId` or fallback `ordinal`). */
export function setDocTaskChecked(doc: Y.Doc, target: DocTaskTarget, checked: boolean): boolean {
  const blockId = target.blockId ?? ''
  const ordinal = target.ordinal ?? -1
  let updated = false
  doc.transact(() => {
    let seen = 0
    const walk = (n: Y.XmlFragment | Y.XmlElement): boolean => {
      for (const c of n.toArray() as (Y.XmlElement | Y.XmlText)[]) {
        if (!('nodeName' in c)) continue // duck typing prevents cross-bundle instanceof mismatches
        if (c.nodeName === 'taskItem') {
          const mine = blockId ? c.getAttribute('blockId') === blockId : seen === ordinal
          seen++
          if (mine) {
            c.setAttribute('checked', Boolean(checked) as never)
            updated = true
            return true
          }
        }
        if (walk(c)) return true
      }
      return false
    }
    walk(doc.getXmlFragment(BODY))
  })
  return updated
}

/** Appends a new unchecked checklist item to the document's trailing `taskList` (or creates one) in one Yjs transaction. */
export function appendDocTask(doc: Y.Doc, text: string, blockId = uuidv7()): string {
  doc.transact(() => {
    const frag = doc.getXmlFragment(BODY)
    const last = frag.length ? frag.get(frag.length - 1) : null
    const item = new Y.XmlElement('taskItem')
    item.setAttribute('checked', false as never)
    item.setAttribute('blockId', blockId as never)
    const para = new Y.XmlElement('paragraph')
    para.insert(0, [new Y.XmlText(text)])
    item.insert(0, [para])
    if (last && 'nodeName' in last && last.nodeName === 'taskList') {
      ;(last as Y.XmlElement).insert((last as Y.XmlElement).length, [item])
    } else {
      const list = new Y.XmlElement('taskList')
      list.insert(0, [item])
      frag.insert(frag.length, [list])
    }
  })
  return blockId
}

/** Removes a checklist item (matched by `blockId` or fallback `ordinal`) from a Y.Doc in one transaction. */
export function removeDocTask(doc: Y.Doc, target: DocTaskTarget): boolean {
  const blockId = target.blockId ?? ''
  const ordinal = target.ordinal ?? -1
  let removed = false
  doc.transact(() => {
    let seen = 0
    const walk = (n: Y.XmlFragment | Y.XmlElement): boolean => {
      const kids = n.toArray() as (Y.XmlElement | Y.XmlText)[]
      for (let i = 0; i < kids.length; i++) {
        const c = kids[i]!
        if (!('nodeName' in c)) continue
        if (c.nodeName === 'taskItem') {
          const mine = blockId ? c.getAttribute('blockId') === blockId : seen === ordinal
          seen++
          if (mine) {
            n.delete(i, 1)
            removed = true
            return true
          }
        }
        if (walk(c)) return true
      }
      return false
    }
    walk(doc.getXmlFragment(BODY))
  })
  return removed
}
