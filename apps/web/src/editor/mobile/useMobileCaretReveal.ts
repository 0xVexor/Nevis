import { useEffect, type RefObject } from 'react'
import type { Editor } from '@tiptap/core'
import type { MenuKind } from './types'

/**
 * Keeps the active editor caret comfortably above the mobile editing dock and software keyboard.
 * Cancels pending settle timers on touch drag so the user can scroll freely while the keyboard is open,
 * and never scrolls on touchend before iOS updates DOM selection.
 */
export function useMobileCaretReveal(
  editor: Editor,
  barRef: RefObject<HTMLDivElement | null>,
  menuRef: RefObject<MenuKind | null>,
  onTitleRef: RefObject<boolean>,
) {
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const root = document.querySelector<HTMLElement>('.app[data-mobile-page]')
    if (!root) return
    root.setAttribute('data-mobile-editing', '')

    const update = (e?: Event) => requestAnimationFrame(() => {
      const isViewportOrTap = e?.type === 'resize' || e?.type === 'focus' || e?.type === 'touchend'
      if (menuRef.current || onTitleRef.current || !editor.isFocused || editor.isDestroyed) return
      if (editor.view.composing && !isViewportOrTap) return
      const activeEl = document.activeElement
      if (activeEl instanceof HTMLElement && activeEl.classList.contains('pg-title')) return
      const scroller = root.querySelector<HTMLElement>('.scroller')
      const toolbar = barRef.current
      if (!scroller || !toolbar) return
      try {
        let caret = editor.view.coordsAtPos(editor.state.selection.head)
        // Fallback 1: DOM selection client rects (handles RTL/Persian wrapped lines where coordsAtPos returns 0).
        if (!caret || (caret.top === 0 && caret.bottom === 0) || caret.bottom <= caret.top) {
          const domSel = window.getSelection()
          if (domSel && domSel.rangeCount > 0) {
            const rects = domSel.getRangeAt(0).getClientRects()
            const last = rects.length > 0 ? rects[rects.length - 1] : domSel.getRangeAt(0).getBoundingClientRect()
            if (last && (last.top !== 0 || last.bottom !== 0) && last.bottom > last.top) {
              caret = { top: last.top, bottom: last.bottom, left: last.left, right: last.right }
            }
          }
        }
        // Fallback 2: Block element rect (handles empty <p><br></p> bullet/checklist items in iOS WebKit).
        if (!caret || (caret.top === 0 && caret.bottom === 0) || caret.bottom <= caret.top) {
          const domAt = editor.view.domAtPos(editor.state.selection.head).node
          const elNode = domAt instanceof Element ? domAt : domAt?.parentElement
          const blockEl = elNode?.closest('p, li, h1, h2, h3, td, th, pre, blockquote') ?? elNode
          const br = blockEl?.getBoundingClientRect()
          if (br && (br.top !== 0 || br.bottom !== 0) && br.bottom > br.top) {
            caret = { top: br.top, bottom: br.bottom, left: br.left, right: br.right }
          }
        }
        if (!caret || (caret.top === 0 && caret.bottom === 0) || caret.bottom <= caret.top) return
        const scrollerRect = scroller.getBoundingClientRect()
        const toolbarRect = toolbar.getBoundingClientRect()
        const vpBottom = viewport.offsetTop + viewport.height
        const toolbarTop = Math.min(toolbarRect.height > 0 ? toolbarRect.top : (scrollerRect.bottom - 56), vpBottom - 56)
        const lineHeight = Math.max(26, Math.min(48, caret.bottom - caret.top))
        const clearance = Math.max(48, Math.round(lineHeight * 1.8))
        const bottom = Math.min(scrollerRect.bottom, toolbarTop) - clearance
        const header = root.querySelector<HTMLElement>('.mobile-page-header')
        const headerHidden = !header || header.hasAttribute('data-hidden')
        const isViewportEvent = e?.type === 'resize'
        const top = scrollerRect.top + (headerHidden ? 12 : (isViewportEvent ? 60 : 12))
        if (caret.bottom > bottom) scroller.scrollTop += caret.bottom - bottom
        else if (caret.top < scrollerRect.top + 8 && isViewportEvent && scroller.scrollTop > 0) scroller.scrollTop = Math.max(0, scroller.scrollTop - (top - caret.top))
      } catch { /* ignore unmounted caret coordinates */ }
    })

    const timers: number[] = []
    const clearTimers = () => { while (timers.length) window.clearTimeout(timers.pop()) }
    const scheduleSettle = (e?: Event, delayFirst = 0) => {
      clearTimers()
      if (delayFirst > 0) timers.push(window.setTimeout(() => update(e), delayFirst))
      else update(e)
      timers.push(window.setTimeout(() => update(e), Math.max(140, delayFirst + 100)))
      timers.push(window.setTimeout(() => update({ type: 'resize' } as Event), 360))
      timers.push(window.setTimeout(() => update({ type: 'resize' } as Event), 620))
    }

    let touchStart: { x: number; y: number } | null = null
    const onTouchStart = (e: TouchEvent) => {
      const pt = e.touches[0]
      if (!pt) return
      touchStart = { x: pt.clientX, y: pt.clientY }
    }
    const onTouchMove = (e: TouchEvent) => {
      const pt = e.touches[0]
      if (!pt || !touchStart) return
      if (Math.hypot(pt.clientX - touchStart.x, pt.clientY - touchStart.y) >= 10) {
        clearTimers()
      }
    }

    const onSel = () => scheduleSettle()
    const onFocus = () => scheduleSettle({ type: 'resize' } as Event, 80)
    const dom = editor.view.dom
    viewport.addEventListener('resize', update)
    editor.on('selectionUpdate', onSel)
    editor.on('focus', onFocus)
    dom.addEventListener('touchstart', onTouchStart, { passive: true })
    dom.addEventListener('touchmove', onTouchMove, { passive: true })
    update()

    return () => {
      clearTimers()
      viewport.removeEventListener('resize', update)
      editor.off('selectionUpdate', onSel)
      editor.off('focus', onFocus)
      dom.removeEventListener('touchstart', onTouchStart)
      dom.removeEventListener('touchmove', onTouchMove)
      root.removeAttribute('data-mobile-editing')
    }
  }, [editor, barRef, menuRef, onTitleRef])
}
