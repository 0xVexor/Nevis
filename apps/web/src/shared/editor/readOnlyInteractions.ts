import type { MouseEvent } from 'react'
import type { Editor } from '@tiptap/core'

export interface ReadOnlyClickOptions {
  /** Whether document mutations (e.g. toggling a checklist item) are permitted. */
  canMutate?: boolean
  /** Called immediately after a read-only document mutation so callers can flush to storage. */
  onMutate?: () => void
}

/**
 * Interactive descendants inside an editor block that own their own click behavior
 * (page links, hyperlinks, toggle buttons, buttons, media/file/formula controls, etc.).
 * Non-editable Toggle title click handling must never intercept clicks on these elements.
 */
const INTERACTIVE_DESCENDANT_SELECTOR =
  'a[href], a, .page-link, [role="link"], [role="button"], button, .toggle-btn, .callout-ic, label, input, select, textarea, summary, audio, video, .file-card, .file-audio-card, .file-remove, .drawing-block, .mermaid-block, .math-block, .math-inline, .code-lang, .code-lang-btn'

/**
 * Handles interactive controls (checklist checkboxes & non-interactive Toggle titles)
 * while the editor is non-editable (mobile reading view or Reader Mode), matching native
 * iOS (`apps/ios/Engine/workspace.ts`).
 *
 * Attach via React's `onClickCapture` so clicks on `<label>` or `<input type="checkbox">`
 * inside a `taskList` are intercepted before TipTap's read-only `change` listener reverts
 * the checkbox, while interactive descendants inside Toggle titles (such as `.page-link`,
 * `<a href>`, and `.toggle-btn`) pass through untouched.
 */
export function handleReadOnlyEditorClick(
  event: MouseEvent<HTMLElement>,
  editor: Editor | null | undefined,
  host: HTMLElement | null | undefined,
  options: ReadOnlyClickOptions = {},
): boolean {
  if (!editor || editor.isDestroyed || editor.isEditable) return false
  const target = event.target instanceof Element ? event.target : null
  if (!target) return false

  // 1. Checklist checkboxes: strictly match a taskList item's own checkbox label/input.
  const label = target.closest('ul[data-type="taskList"] > li > label')
  const taskLi = label?.closest<HTMLElement>('li')
  if (label && taskLi) {
    event.preventDefault()
    event.stopPropagation()
    if (options.canMutate === false) return true
    try {
      const view = editor.view
      const contentEl = taskLi.querySelector(':scope > div') ?? taskLi
      const pos = view.posAtDOM(contentEl, 0)
      const resolved = view.state.doc.resolve(pos)
      let nodePos = -1
      let targetNode = resolved.nodeAfter
      if (targetNode?.type.name === 'taskItem') {
        nodePos = pos
      } else {
        targetNode = null
        for (let d = resolved.depth; d >= 0; d--) {
          const n = resolved.node(d)
          if (n.type.name === 'taskItem') {
            nodePos = resolved.before(d)
            targetNode = n
            break
          }
        }
      }
      if ((nodePos < 0 || !targetNode) && host) {
        const all = [...host.querySelectorAll('ul[data-type="taskList"] > li')]
        const targetIdx = all.indexOf(taskLi)
        if (targetIdx >= 0) {
          let seen = 0
          view.state.doc.descendants((node, p) => {
            if (node.type.name === 'taskItem') {
              if (seen === targetIdx) {
                nodePos = p
                targetNode = node
                return false
              }
              seen++
            }
            return true
          })
        }
      }
      if (nodePos >= 0 && targetNode) {
        const nextChecked = !targetNode.attrs.checked
        view.dispatch(view.state.tr.setNodeMarkup(nodePos, undefined, { ...targetNode.attrs, checked: nextChecked }))
        const syncBox = () => {
          const box = taskLi.querySelector<HTMLInputElement>(':scope > label input[type="checkbox"]')
          if (box) box.checked = nextChecked
        }
        syncBox()
        queueMicrotask(syncBox)
        requestAnimationFrame(syncBox)
        options.onMutate?.()
        return true
      }
    } catch {
      // Ignore transient DOM/ProseMirror mismatch during rapid unmounts.
    }
    return true
  }

  // 2. Never intercept interactive descendants (page links, hyperlinks, toggle buttons, etc.).
  //    Toggle's dedicated `.toggle-btn` owns its own read-only click handler in `@nevis/editor`,
  //    so letting it pass through also guarantees single execution without duplicate toggling.
  if (target.closest(INTERACTIVE_DESCENDANT_SELECTOR)) return false

  // 3. Non-interactive Toggle title text: toggle only the innermost Toggle whose own title was clicked.
  const toggleEl = target.closest<HTMLElement>('.toggle')
  const titleEl = toggleEl?.querySelector(':scope > .toggle-body > :first-child')
  if (toggleEl && titleEl && titleEl.contains(target)) {
    event.preventDefault()
    event.stopPropagation()
    toggleEl.classList.toggle('open')
    return true
  }

  return false
}
