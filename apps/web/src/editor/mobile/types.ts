import type { Editor } from '@tiptap/core'

export type Kind =
  | 'Text'
  | 'Heading 1'
  | 'Heading 2'
  | 'Heading 3'
  | 'Bulleted list'
  | 'Numbered list'
  | 'Checklist'
  | 'Quote'
  | 'Code block'

export type MenuKind = 'convert' | 'insert' | 'more' | 'link' | 'table' | 'lang'
export type InsertTab = 'text' | 'lists' | 'blocks'

export const BADGES: Record<Kind, string> = {
  Text: 'T',
  'Heading 1': 'H1',
  'Heading 2': 'H2',
  'Heading 3': 'H3',
  'Bulleted list': '•',
  'Numbered list': '1.',
  Checklist: '☑',
  Quote: '❝',
  'Code block': '</>',
}

export const KIND_ICONS: Partial<Record<Kind, string>> = {
  'Bulleted list': 'list',
  'Numbered list': 'list-ordered',
  Checklist: 'checklist',
  Quote: 'quote',
  'Code block': 'code-block',
}

export const KIND_DESC: Record<Kind, string> = {
  Text: 'Plain paragraph text',
  'Heading 1': 'Large section heading',
  'Heading 2': 'Medium heading',
  'Heading 3': 'Small subsection heading',
  'Bulleted list': 'Unordered bullet items',
  'Numbered list': 'Ordered numbered items',
  Checklist: 'Tasks you can check off',
  Quote: 'Highlighted quote block',
  'Code block': 'Monospace code snippet',
}

export const TEXT_KINDS: Kind[] = ['Text', 'Heading 1', 'Heading 2', 'Heading 3', 'Quote', 'Code block']
export const LIST_KINDS: Kind[] = ['Bulleted list', 'Numbered list', 'Checklist']

export const BLOCK_IDS = [
  'code',
  'table',
  'callout',
  'toggle',
  'divider',
  'mermaid',
  'math',
  'mathInline',
  'drawing',
  'image',
  'imageUrl',
  'file',
  'voice',
  'pageLink',
] as const

export const BLOCK_ICONS: Record<(typeof BLOCK_IDS)[number], string> = {
  toggle: 'toggle',
  callout: 'callout',
  code: 'code-block',
  table: 'table',
  divider: 'divider',
  math: 'sparkles',
  mathInline: 'sparkles',
  mermaid: 'diagram',
  drawing: 'pencil',
  image: 'image',
  imageUrl: 'link',
  file: 'file',
  voice: 'mic',
  pageLink: 'link',
}

export function activeKind(editor: Editor): Kind {
  if (editor.isActive('taskList')) return 'Checklist'
  if (editor.isActive('bulletList')) return 'Bulleted list'
  if (editor.isActive('orderedList')) return 'Numbered list'
  if (editor.isActive('blockquote')) return 'Quote'
  if (editor.isActive('codeBlock')) return 'Code block'
  for (const level of [1, 2, 3] as const) if (editor.isActive('heading', { level })) return `Heading ${level}`
  return 'Text'
}

export function applyKind(editor: Editor, kind: Kind, sel?: { from: number; to: number }) {
  const maxPos = editor.state.doc.content.size
  let chain = editor.chain().focus()
  if (sel) {
    const from = Math.max(0, Math.min(sel.from, maxPos))
    const to = Math.max(0, Math.min(sel.to, maxPos))
    chain = chain.setTextSelection({ from, to })
  }

  // Exit conflicting container/block types before applying the target kind so converting
  // between ANY two block types (e.g., list <-> heading <-> quote <-> code <-> text) works reliably.
  if (editor.isActive('codeBlock') && kind !== 'Code block') chain = chain.toggleCodeBlock()
  if (editor.isActive('blockquote') && kind !== 'Quote') chain = chain.toggleBlockquote()
  if (editor.isActive('taskList') && kind !== 'Checklist') chain = chain.toggleTaskList()
  if (editor.isActive('bulletList') && kind !== 'Bulleted list') chain = chain.toggleBulletList()
  if (editor.isActive('orderedList') && kind !== 'Numbered list') chain = chain.toggleOrderedList()

  switch (kind) {
    case 'Text': return chain.setParagraph().run()
    case 'Heading 1': return chain.setHeading({ level: 1 }).run()
    case 'Heading 2': return chain.setHeading({ level: 2 }).run()
    case 'Heading 3': return chain.setHeading({ level: 3 }).run()
    case 'Bulleted list': return chain.toggleBulletList().run()
    case 'Numbered list': return chain.toggleOrderedList().run()
    case 'Checklist': return chain.toggleTaskList().run()
    case 'Quote': return chain.toggleBlockquote().run()
    case 'Code block': return chain.toggleCodeBlock().run()
  }
}

export function moveLine(ed: Editor, dir: -1 | 1): void {
  const { $from, head } = ed.state.selection
  if (dir > 0) {
    try {
      const cur = ed.view.coordsAtPos(head)
      for (let step = 22; step <= 88; step += 22) {
        const hit = ed.view.posAtCoords({ left: cur.left, top: cur.top + step })
        if (hit && hit.pos > head) { ed.chain().focus().setTextSelection(hit.pos).run(); return }
      }
    } catch { /* ignore offscreen caret */ }
    for (let d = $from.depth; d >= 1; d--) {
      const name = $from.node(d).type.name
      if (name === 'toggle' || name === 'callout' || name === 'codeBlock' || name === 'blockquote') {
        const after = $from.after(d)
        if (after >= ed.state.doc.content.size) {
          ed.chain().focus().insertContentAt(after, { type: 'paragraph' }).setTextSelection(after + 1).run()
          return
        }
        const nextNode = ed.state.doc.nodeAt(after)
        const target = nextNode?.isTextblock ? after + 1 : after
        ed.chain().focus().setTextSelection(Math.min(ed.state.doc.content.size, target)).run()
        return
      }
    }
    if ($from.end() >= ed.state.doc.content.size - 2 && ($from.parent.type.name !== 'paragraph' || $from.parent.content.size > 0)) {
      const end = ed.state.doc.content.size
      ed.chain().focus().insertContentAt(end, { type: 'paragraph' }).setTextSelection(end + 1).run()
      return
    }
    return
  }
  try {
    const cur = ed.view.coordsAtPos(head)
    for (let step = 22; step <= 88; step += 22) {
      const hit = ed.view.posAtCoords({ left: cur.left, top: cur.top - step })
      if (hit && hit.pos < head) { ed.chain().focus().setTextSelection(hit.pos).run(); return }
    }
  } catch { /* ignore offscreen caret */ }
  if ($from.depth >= 1) {
    const before = $from.before(1)
    if (before > 0) {
      const target = Math.max(1, before - 1)
      ed.chain().focus().setTextSelection(target).run()
    }
  }
}

export function activeDir(ed: Editor): 'rtl' | 'ltr' | 'auto' {
  const { $from } = ed.state.selection
  for (let d = $from.depth; d >= 0; d--) {
    const dir = $from.node(d).attrs?.dir
    if (dir === 'rtl' || dir === 'ltr' || dir === 'auto') return dir
  }
  return 'auto'
}
