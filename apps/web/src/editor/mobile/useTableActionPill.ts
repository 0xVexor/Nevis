import { useEffect, useState, type RefObject } from 'react'
import type { Editor } from '@tiptap/core'
import type { MenuKind } from './types'

export interface TablePillPosition {
  top: number
  left: number
  host: HTMLElement
}

/**
 * Tracks the floating 3-dot table action pill position above the active table
 * and intercepts code-block language button taps to open the iOS language picker sheet.
 */
export function useTableActionPill(
  editor: Editor,
  menu: MenuKind | null,
  menuRef: RefObject<MenuKind | null>,
  selectionRef: RefObject<{ from: number; to: number }>,
  setMenu: (next: MenuKind | null) => void,
) {
  const [tablePillPos, setTablePillPos] = useState<TablePillPosition | null>(null)

  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.app[data-mobile-page]')
    const scroller = root?.querySelector<HTMLElement>('.scroller')
    if (!root || !scroller) return
    let blurTimer = 0

    const findTableElement = (): HTMLElement | null => {
      const sel = editor.state.selection
      const { $from } = sel
      for (let d = $from.depth; d > 0; d--) {
        if ($from.node(d).type.name === 'table') {
          const dom = editor.view.nodeDOM($from.before(d))
          if (dom instanceof HTMLElement) {
            return dom.matches('.tableWrapper') ? dom : (dom.closest<HTMLElement>('.tableWrapper') ?? dom)
          }
        }
      }
      try {
        const domAt = editor.view.domAtPos(sel.from).node
        const elNode = domAt instanceof Element ? domAt : domAt?.parentElement
        return elNode?.closest<HTMLElement>('.tableWrapper, table') ?? null
      } catch {
        return null
      }
    }

    const positionTablePill = () => {
      window.clearTimeout(blurTimer)
      if (editor.isDestroyed || !editor.isEditable || !editor.isFocused || !editor.isActive('table') || menuRef.current) {
        setTablePillPos(null)
        return
      }
      const wrap = findTableElement()
      if (!wrap) { setTablePillPos(null); return }
      const mr = scroller.getBoundingClientRect()
      const r = wrap.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) { setTablePillPos(null); return }
      const rawTop = r.top - mr.top + scroller.scrollTop - 32
      const minVisibleTop = scroller.scrollTop + 56
      setTablePillPos({
        top: Math.max(4, rawTop < scroller.scrollTop + 4 ? minVisibleTop : rawTop),
        left: Math.max(16, Math.min(scroller.clientWidth - 46, r.right - mr.left - 38)),
        host: scroller,
      })
    }

    const onBlur = () => {
      window.clearTimeout(blurTimer)
      blurTimer = window.setTimeout(() => {
        if (!editor.isFocused && !menuRef.current) setTablePillPos(null)
      }, 180)
    }

    const onCodeLangTap = (e: Event) => {
      if (!(e.target instanceof Element)) return
      const btn = e.target.closest('.code-lang-btn, .code-lang')
      if (!btn) return
      e.preventDefault()
      e.stopPropagation()
      if (e.type !== 'click') return
      const wrap = btn.closest('.code-wrap, .code-block, .code-bar')?.parentElement || btn.closest('.code-wrap, .code-block')
      const codeEl = wrap?.querySelector('code')
      if (codeEl) {
        try {
          const pos = editor.view.posAtDOM(codeEl, 0)
          // Update ProseMirror selection WITHOUT focusing so iOS Safari never summons the keyboard
          // before presenting the language picker sheet.
          editor.commands.setTextSelection(pos)
        } catch { /* keep current selection */ }
      }
      selectionRef.current = { from: editor.state.selection.from, to: editor.state.selection.to }
      editor.commands.blur()
      editor.view.dom.blur()
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      setMenu('lang')
    }

    const dom = editor.view.dom
    editor.on('focus', positionTablePill)
    editor.on('blur', onBlur)
    editor.on('selectionUpdate', positionTablePill)
    editor.on('transaction', positionTablePill)
    scroller.addEventListener('scroll', positionTablePill, { passive: true })
    window.addEventListener('resize', positionTablePill)
    dom.addEventListener('pointerdown', onCodeLangTap, true)
    dom.addEventListener('mousedown', onCodeLangTap, true)
    dom.addEventListener('click', onCodeLangTap, true)
    positionTablePill()

    return () => {
      window.clearTimeout(blurTimer)
      editor.off('focus', positionTablePill)
      editor.off('blur', onBlur)
      editor.off('selectionUpdate', positionTablePill)
      editor.off('transaction', positionTablePill)
      scroller.removeEventListener('scroll', positionTablePill)
      window.removeEventListener('resize', positionTablePill)
      dom.removeEventListener('pointerdown', onCodeLangTap, true)
      dom.removeEventListener('mousedown', onCodeLangTap, true)
      dom.removeEventListener('click', onCodeLangTap, true)
      setTablePillPos(null)
    }
  }, [editor, menu, menuRef, selectionRef, setMenu])

  return { tablePillPos, setTablePillPos }
}
