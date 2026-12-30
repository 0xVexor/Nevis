import { Extension } from '@tiptap/core'
import Suggestion from '@tiptap/suggestion'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { normalizeFa, type PageRef } from '@nevis/editor'
import { t } from '../i18n'
import { CommandPalette } from './commandPalette'
import { DragHandle } from './dragHandle'
import { LayoutColumn, LayoutGroup, LayoutSafety } from './layout'
import { menuRender } from './menu'
import { SlashCommand } from './slash'
import { isSuggestionKeyboardHidden } from './suggestionSession'
import { CodeBlock } from './codeBlock'
import { MathAuto, MathBlock, MathInline } from './math'
import { MermaidBlock } from './mermaid'
import { Drawing, Image, Table } from './nodeViews'
import { PhysicalShortcuts } from './physicalShortcuts'
import { TableColumnResize } from './tableResize'
import { TableTrailingParagraph } from './tableTrailingParagraph'
import { MarkdownTab } from './markdownTab'

/**
 * Prevent WebKit/Safari from scrolling back to a stale off-screen DOM selection
 * when focusing an unfocused contenteditable editor via primary mousedown
 * (for example, after closing a modal and scrolling elsewhere in a long page).
 */
const PreservePointerFocusScroll = Extension.create({
  name: 'preservePointerFocusScroll',
  addProseMirrorPlugins() {
    const editor = this.editor
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            mousedown(view, event) {
              if (event.button !== 0 || event.shiftKey || !view.editable || view.hasFocus()) return false
              if (isSuggestionKeyboardHidden(editor)) return false
              const el = event.target instanceof Element ? event.target : (event.target as Node | null)?.parentElement
              if (el?.closest('input, textarea, select, button, a, [contenteditable="false"]')) return false
              const sel = window.getSelection()
              if (sel && sel.rangeCount > 0 && view.dom.contains(sel.anchorNode)) {
                sel.removeAllRanges()
              }
              return false
            },
          },
        },
      }),
    ]
  },
})

/** The app's reference UI replaces the package's minimal demo controls, on the same Yjs schema. */
export const PAGE_LINK_SUGGEST_KEY = new PluginKey('referencePageLinks')

export function referenceEditorExtensions(pages: () => PageRef[]) {
  const PageLinks = Extension.create({
    name: 'pageLinkSuggest',
    addProseMirrorPlugins() {
      return [Suggestion<PageRef>({
        editor: this.editor, char: '[[', pluginKey: PAGE_LINK_SUGGEST_KEY, allowSpaces: true,
        allow: ({ editor, state, range, isActive }) => {
          if (!editor.isEditable || state.selection.$from.parent.type.name === 'codeBlock') return false
          if (!editor.isFocused && !(isActive && isSuggestionKeyboardHidden(editor))) return false
          const text = state.doc.textBetween(range.from, range.to, '\n', '\0')
          if (text.includes(']]')) return false
          return true
        },
        items: ({ query }) => {
          const title = query.trim(), normalized = normalizeFa(title)
          const hits = pages().filter(p => normalizeFa(p.title).includes(normalized)).slice(0, 29)
          return title && !query.includes(']') && !hits.some(p => normalizeFa(p.title) === normalized) ? [...hits, { id: '', title }] : hits
        },
        command: ({ editor, range, props }) => {
          if (editor.isDestroyed || !editor.isEditable) return
          const maxPos = editor.state.doc.content.size
          const from = Math.max(0, Math.min(range.from, maxPos))
          const to = Math.max(from, Math.min(range.to, maxPos))
          const keepKbHidden = isSuggestionKeyboardHidden(editor)
          const chain = keepKbHidden ? editor.chain() : editor.chain().focus()
          chain.insertContentAt({ from, to }, [{ type: 'pageLink', attrs: { dstId: props.id, label: props.title } }, { type: 'text', text: ' ' }]).run()
        },
        render: menuRender<PageRef>({
          label: () => t('Pages'),
          compact: true,
          kind: 'pages',
          pluginKey: PAGE_LINK_SUGGEST_KEY,
          view: p => ({ title: p.title || t('Untitled'), desc: p.id ? '' : t('Create a new page and link to it'), icon: p.id ? 'i:file' : 'i:plus' }),
        }),
      })]
    },
  })
  return [PreservePointerFocusScroll, LayoutGroup, LayoutColumn, LayoutSafety, DragHandle, SlashCommand, PageLinks, CommandPalette, CodeBlock, MathBlock, MathInline, MathAuto, MermaidBlock, Image, Table, TableColumnResize, TableTrailingParagraph, Drawing, PhysicalShortcuts, MarkdownTab, Extension.create({ name: 'floatingBars' })]
}
