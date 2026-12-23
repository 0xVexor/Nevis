import { useEffect, type RefObject } from 'react'
import type { Editor } from '@tiptap/core'
import type { MenuKind } from './types'

export interface CaretViewportSnapshot {
  visibleHeight: number
  offsetTop: number
  scale: number
  keyboardOpen: boolean
}

export interface CaretViewportSource {
  getSnapshot: () => CaretViewportSnapshot
  subscribe: (listener: (state: CaretViewportSnapshot) => void) => () => void
}

type RevealReason = 'selection' | 'focus' | 'viewport'

/**
 * Keeps the active editor caret comfortably above the PWA editing dock and software keyboard.
 *
 * Ownership & invariants:
 * - Consumes authoritative viewport geometry exclusively from PwaViewportProvider (`viewportSource`)
 *   instead of registering competing `window.visualViewport` listeners.
 * - Uses ONE coordinated RAF + at most ONE cancellable WebKit keyboard-animation settle timer (320ms)
 *   for `'focus'` / `'viewport'` transitions.
 * - Immediately cancels any pending settle timer on manual touch drag (>= 10px) or wheel scroll so
 *   user scrolling with the keyboard open is never snapped back to the caret.
 * - Never scrolls on `touchend` before iOS updates DOM selection, so tapping a distant paragraph
 *   always reveals the NEW caret instead of jumping back to the old one.
 */
export function useMobileCaretReveal(
  editor: Editor,
  barRef: RefObject<HTMLDivElement | null>,
  menuRef: RefObject<MenuKind | null>,
  onTitleRef: RefObject<boolean>,
  viewportSource?: CaretViewportSource | null,
) {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.app[data-mobile-page]')
    if (!root) return
    root.setAttribute('data-mobile-editing', '')

    let rafId = 0
    let settleTimer = 0
    let userScrolling = false

    const cancelScheduled = () => {
      cancelAnimationFrame(rafId)
      rafId = 0
      window.clearTimeout(settleTimer)
      settleTimer = 0
    }

    const getViewportMetrics = (): CaretViewportSnapshot => {
      if (viewportSource) return viewportSource.getSnapshot()
      return {
        visibleHeight: window.innerHeight,
        offsetTop: 0,
        scale: 1,
        keyboardOpen: false,
      }
    }

    const revealNow = (reason: RevealReason) => {
      if (userScrolling || menuRef.current || onTitleRef.current || !editor.isFocused || editor.isDestroyed) return
      // Protect Persian/IME composition during typing; still allow reveal when keyboard/viewport opens.
      if (editor.view.composing && reason === 'selection') return
      const activeEl = document.activeElement
      if (activeEl instanceof HTMLElement && activeEl.classList.contains('pg-title')) return
      const scroller = root.querySelector<HTMLElement>('.scroller')
      const toolbar = barRef.current
      if (!scroller || !toolbar) return

      const vp = getViewportMetrics()
      if (vp.scale !== 1) return

      try {
        let caret = editor.view.coordsAtPos(editor.state.selection.head)
        // Fallback 1: DOM selection client rects (RTL/Persian wrapped lines where coordsAtPos can return 0).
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
        // Fallback 2: Block element rect (empty <p><br></p> bullet/checklist items in iOS WebKit).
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
        const vpBottom = vp.offsetTop + vp.visibleHeight
        const toolbarTop = Math.min(toolbarRect.height > 0 ? toolbarRect.top : (scrollerRect.bottom - 56), vpBottom - 56)
        const lineHeight = Math.max(26, Math.min(48, caret.bottom - caret.top))
        const clearance = Math.max(48, Math.round(lineHeight * 1.8))
        const bottom = Math.min(scrollerRect.bottom, toolbarTop) - clearance
        const header = root.querySelector<HTMLElement>('.mobile-page-header')
        const headerHidden = !header || header.hasAttribute('data-hidden')
        const top = scrollerRect.top + (headerHidden ? 12 : (reason === 'viewport' ? 60 : 12))

        if (caret.bottom > bottom) {
          scroller.scrollTop += caret.bottom - bottom
        } else if (caret.top < scrollerRect.top + 8 && reason === 'viewport' && scroller.scrollTop > 0) {
          scroller.scrollTop = Math.max(0, scroller.scrollTop - (top - caret.top))
        }
      } catch { /* ignore unmounted caret coordinates */ }
    }

    const scheduleReveal = (reason: RevealReason) => {
      cancelScheduled()
      rafId = requestAnimationFrame(() => {
        rafId = 0
        revealNow(reason)
      })
      // Single documented, cancellable WebKit keyboard spring-animation settle fallback:
      // iOS Safari dispatches focus/resize before the software keyboard finishes sliding up (~300ms).
      if (reason === 'focus' || reason === 'viewport') {
        settleTimer = window.setTimeout(() => {
          settleTimer = 0
          revealNow('viewport')
        }, 320)
      }
    }

    let touchStart: { x: number; y: number } | null = null
    const onTouchStart = (e: TouchEvent) => {
      const pt = e.touches[0]
      if (!pt) return
      userScrolling = false
      touchStart = { x: pt.clientX, y: pt.clientY }
    }
    const onTouchMove = (e: TouchEvent) => {
      const pt = e.touches[0]
      if (!pt || !touchStart) return
      if (Math.hypot(pt.clientX - touchStart.x, pt.clientY - touchStart.y) >= 10) {
        userScrolling = true
        cancelScheduled()
      }
    }
    const onWheel = () => {
      cancelScheduled()
    }

    const onSel = () => {
      userScrolling = false
      scheduleReveal('selection')
    }
    const onFocus = () => {
      userScrolling = false
      scheduleReveal('focus')
    }

    const dom = editor.view.dom
    const scroller = root.querySelector<HTMLElement>('.scroller')
    const offViewport = viewportSource?.subscribe(() => {
      if (!userScrolling) scheduleReveal('viewport')
    })

    editor.on('selectionUpdate', onSel)
    editor.on('focus', onFocus)
    dom.addEventListener('touchstart', onTouchStart, { passive: true })
    dom.addEventListener('touchmove', onTouchMove, { passive: true })
    scroller?.addEventListener('wheel', onWheel, { passive: true })
    scheduleReveal('viewport')

    return () => {
      cancelScheduled()
      offViewport?.()
      editor.off('selectionUpdate', onSel)
      editor.off('focus', onFocus)
      dom.removeEventListener('touchstart', onTouchStart)
      dom.removeEventListener('touchmove', onTouchMove)
      scroller?.removeEventListener('wheel', onWheel)
      root.removeAttribute('data-mobile-editing')
    }
  }, [editor, barRef, menuRef, onTitleRef, viewportSource])
}
