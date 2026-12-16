/** A node of a saved TipTap / ProseMirror JSON document (the shape pages are stored and exchanged in). */
export interface DocNode {
  type: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: { type: string; attrs?: Record<string, unknown> }[]
  content?: DocNode[]
}

/** Extract a concise single-line plain-text preview from a TipTap JSON document. */
export function pageExcerpt(content: unknown, maxLen = 160): string {
  if (!content || typeof content !== 'object') return ''
  let text = ''
  const visit = (node: DocNode) => {
    if (text.length > maxLen) return
    if (typeof node.text === 'string') text += node.text
    node.content?.forEach(visit)
    if (['paragraph', 'heading', 'listItem'].includes(node.type ?? '')) text += ' '
  }
  visit(content as DocNode)
  return text.replace(/\s+/g, ' ').trim().slice(0, maxLen)
}
