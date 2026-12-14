// What a page gives the derived indexes: its text (search), its links to other pages (backlinks, graph) and its tasks. Read from the
// page's ProseMirror JSON (the projection of the Y.Doc), so no editor and no DOM is needed.
export interface PMNode { type: string; attrs?: Record<string, unknown>; content?: PMNode[]; text?: string }
export type TextDir = 'rtl' | 'ltr'
export interface PageTask { blockId: string; text: string; checked: boolean; due: string; dir?: TextDir }
export interface PageLinkRef { dst: string; blockId: string }
/** A drawing block of a page (`filled`: something was drawn). */
export interface PageDrawing { blockId: string; filled: boolean }
export interface Extracted { text: string; links: PageLinkRef[]; tasks: PageTask[]; drawings: PageDrawing[]; excerptDir?: TextDir }

const BLOCK_TEXT = new Set(['mathBlock', 'mermaid'])
const explicitDir = (dir: unknown): TextDir | undefined => (dir === 'rtl' || dir === 'ltr' ? dir : undefined)

const textOf = (n: PMNode): string => {
  if (n.type === 'text') return n.text ?? ''
  if (n.type === 'pageLink') return String(n.attrs?.label ?? '')
  if (n.type === 'mathInline') return String(n.attrs?.latex ?? '')
  if (n.type === 'image') return String(n.attrs?.alt ?? '')
  if (n.type === 'file') return String(n.attrs?.name ?? '')
  return (n.content ?? []).map(textOf).join('')
}

export function extractPage(doc: PMNode): Extracted {
  const lines: string[] = []
  const links: PageLinkRef[] = []
  const tasks: PageTask[] = []
  const drawings: PageDrawing[] = []
  let excerptDir: TextDir | undefined
  let excerptSeen = false
  const recordExcerptDir = (text: string, dir?: TextDir) => {
    if (!excerptSeen && text.trim()) {
      excerptSeen = true
      if (dir) excerptDir = dir
    }
  }
  const walk = (n: PMNode, block: string, inherited?: TextDir) => {
    const id = typeof n.attrs?.blockId === 'string' && n.attrs.blockId ? n.attrs.blockId : block
    const nodeDir = explicitDir(n.attrs?.dir) ?? inherited
    if (n.type === 'pageLink' && typeof n.attrs?.dstId === 'string' && n.attrs.dstId) links.push({ dst: n.attrs.dstId, blockId: block })
    if (n.type === 'drawing') drawings.push({ blockId: id, filled: !!(n.attrs?.scene || n.attrs?.sceneBlob) })
    if (n.type === 'taskItem') {
      const paras = (n.content ?? []).filter(c => c.type === 'paragraph')
      const own = paras.map(textOf).join(' ').trim()
      const ownId = typeof n.attrs?.blockId === 'string' ? n.attrs.blockId : ''
      const paraDir = paras.map(p => explicitDir(p.attrs?.dir)).find(Boolean)
      const taskDir = paraDir ?? nodeDir
      tasks.push({ blockId: ownId, text: own, checked: n.attrs?.checked === true, due: String(n.attrs?.due ?? ''), ...(taskDir ? { dir: taskDir } : {}) })
      recordExcerptDir(own, taskDir)
    }
    if (BLOCK_TEXT.has(n.type)) {
      const txt = String(n.attrs?.latex ?? n.attrs?.code ?? '')
      lines.push(txt)
      recordExcerptDir(txt, nodeDir)
      return
    }
    if (n.type === 'paragraph' || n.type === 'heading' || n.type === 'codeBlock') {
      const txt = textOf(n)
      lines.push(txt)
      recordExcerptDir(txt, nodeDir)
      for (const c of n.content ?? []) walkInline(c, id)
      return
    }
    if (n.type === 'image' || n.type === 'file') {
      const txt = textOf(n)
      lines.push(txt)
      recordExcerptDir(txt, nodeDir)
      return
    }
    for (const c of n.content ?? []) walk(c, id, nodeDir)
  }
  const walkInline = (n: PMNode, block: string) => { if (n.type === 'pageLink' && typeof n.attrs?.dstId === 'string' && n.attrs.dstId) links.push({ dst: n.attrs.dstId, blockId: block }); for (const c of n.content ?? []) walkInline(c, block) }
  walk(doc, '')
  return { text: lines.filter(Boolean).join('\n'), links, tasks, drawings, ...(excerptDir ? { excerptDir } : {}) }
}
