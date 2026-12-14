// The editor's extension list: the schema's own extensions (so the data contract is one thing), with the behaviour added on top.
// A node of the schema with a node view here REPLACES the schema's plain version of the same name.
import { Extension, type AnyExtension } from '@tiptap/core'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import DragHandle from '@tiptap/extension-drag-handle'
import { Placeholder } from '@tiptap/extensions'
import { BlockIdentity, schemaExtensions } from '@nevis/schema'
import { Callout, LayoutColumn, LayoutGroup, Toggle } from './blocks/containers'
import { CodeBlock } from './blocks/code'
import { Drawing } from './blocks/drawing'
import { FileBlock } from './blocks/file'
import { Image, PageLink } from './blocks/media'
import { MathBlock, MathInline, Mermaid } from './blocks/rendered'
import { AttachFiles } from './attach'
import { CaretPlacementFix } from './caret'
import { NevisCommands } from './commands'
import { HeadingDir } from './direction'
import { FindInPage } from './find'
import { FloatingBars } from './floating'
import { NevisOptions, type EditorOptions } from './options'
import { MarkdownPaste } from './paste'
import { PageLinkSuggest, SlashMenu } from './slash'
import { S } from './strings'

const TrailingTapParagraph = Extension.create({
  name: 'trailingTapParagraph',
  addProseMirrorPlugins() {
    const editor = this.editor
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            click(view, event) {
              if (!editor.isEditable) return false
              const lastEl = view.dom.lastElementChild
              if (!lastEl || event.clientY <= lastEl.getBoundingClientRect().bottom + 4) return false
              const { doc, schema } = view.state
              const last = doc.lastChild
              if (last && last.type.name === 'paragraph' && last.content.size === 0) return false
              const para = schema.nodes.paragraph
              if (!para) return false
              const endPos = doc.content.size
              const tr = view.state.tr.insert(endPos, para.create())
              tr.setSelection(TextSelection.create(tr.doc, endPos + 1))
              view.dispatch(tr)
              return true
            },
          },
        },
      }),
    ]
  },
})

const WITH_VIEWS: AnyExtension[] = [Callout, Toggle, LayoutGroup, LayoutColumn, MathBlock, MathInline, Mermaid, Drawing, Image, FileBlock, PageLink, CodeBlock]
const viewNames = new Set(WITH_VIEWS.map(e => e.name))

/** Every extension of the editor, without the collaboration binding (added by `createEditor`). */
export function editorExtensions(options: EditorOptions = {}): AnyExtension[] {
  const handle = () => { const el = document.createElement('div'); el.className = 'drag-handle'; el.textContent = '⠿'; el.title = 'جابه‌جایی بلوک'; el.setAttribute('role', 'button'); el.setAttribute('aria-label', 'جابه‌جایی بلوک'); return el }
  const defaults = [
    ...schemaExtensions.filter(e => !viewNames.has(e.name)),
    BlockIdentity,
    ...WITH_VIEWS,
    NevisOptions.configure(options),
    NevisCommands, HeadingDir, AttachFiles, MarkdownPaste, SlashMenu, PageLinkSuggest, FloatingBars, FindInPage, TrailingTapParagraph, CaretPlacementFix,
    Placeholder.configure({ placeholder: ({ node }) => (node.type.name === 'paragraph' ? options.placeholder?.() ?? S.slash.placeholder : ''), showOnlyCurrent: true }),
    DragHandle.configure({ render: handle }),
  ]
  const replacements = new Set(options.uiExtensions?.map(extension => extension.name))
  return [...defaults.filter(extension => !replacements.has(extension.name)), ...(options.uiExtensions ?? [])]
}
