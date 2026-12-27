import type { MouseEvent } from 'react'
import type { Editor } from '@tiptap/core'

/**
 * Handles interactive controls (checklist checkboxes & toggle blocks) while the
 * editor is non-editable (mobile reading view or Reader Mode), matching native
 * iOS (`apps/ios/Engine/workspace.ts`).
 *
 * Attach via React's `onClickCapture` so clicks on `<label>` or `<input type="checkbox">`
 * are intercepted before TipTap's read-only `change` listener reverts the checkbox.
 */
export function handleReadOnlyEditorClick(
  event: MouseEvent<HTMLElement>,
  editor: Editor | null | undefined,
  host: HTMLElement | null | undefined,
  onMutate?: () => void,
): boolean {
  if (!editor || editor.isDestroyed || editor.isEditable) return false
  const target = event.target instanceof Element ? event.target : null
  if (!target) return false

  const label = target.closest('ul[data-type="taskList"] li > label')
  const taskLi = label?.closest<HTMLElement>('li')
    ?? target.closest<HTMLElement>('ul[data-type="taskList"] > li')
  const isCheckHit = Boolean(label || target.matches('ul[data-type="taskList"] li > label input[type="checkbox"]'))

  if (taskLi && isCheckHit) {
    event.preventDefault()
    event.stopPropagation()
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
        onMutate?.()
        return true
      }
    } catch {
      // Ignore transient DOM/ProseMirror mismatch during rapid unmounts.
    }
    return true
  }

  const toggleEl = target.closest('.toggle')
  if (toggleEl && (target.closest('.toggle-btn') || target.closest('.toggle-body > :first-child'))) {
    event.preventDefault()
    event.stopPropagation()
    toggleEl.classList.toggle('open')
    return true
  }

  return false
}
