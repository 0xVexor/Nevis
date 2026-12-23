import { useCallback } from 'react'
import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { openLightbox } from '../../editor/lightbox'
import { useEditorState } from '../../editor/useEditorState'

export const IMAGE_WIDTHS = [25, 50, 75, 100] as const

export interface ImageSelectionState {
  pos: number
  w: number
  align: string
}

/**
 * Shared TipTap image selection state and actions for WebImageBubble and PwaImageBubble.
 * Keeps ProseMirror NodeSelection checks, attribute updates, lightbox opening, and deletion DRY.
 */
export function useImageSelection(editor: Editor) {
  const selection = useEditorState({
    editor,
    selector: ({ editor: e }): ImageSelectionState | null => {
      const sel = e?.state.selection
      if (!e || !e.isEditable || !(sel instanceof NodeSelection) || sel.node.type.name !== 'image') return null
      return { pos: sel.from, w: sel.node.attrs.width || 0, align: sel.node.attrs.align || '' }
    },
  })

  const setAttrs = useCallback(
    (patch: Record<string, unknown>) => {
      editor.chain().focus().updateAttributes('image', patch).run()
    },
    [editor],
  )

  const enlarge = useCallback(() => {
    if (!selection) return
    const img = (editor.view.nodeDOM(selection.pos) as HTMLElement | null)?.querySelector('img')
    if (img?.src) openLightbox({ src: img.src, alt: img.alt })
  }, [editor, selection])

  const remove = useCallback(() => {
    editor.chain().focus().deleteSelection().run()
  }, [editor])

  const getAnchorDom = useCallback(() => {
    if (!selection) return null
    const dom = editor.view.nodeDOM(selection.pos) as HTMLElement | null
    return dom?.querySelector<HTMLElement>('img, video') ?? dom
  }, [editor, selection])

  return { selection, setAttrs, enlarge, remove, getAnchorDom }
}
