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

type RevealReason = 'selection' | 'focus' | 'viewport' | 'typing'

/**
 * Keeps the active editor caret comfortably above the PWA editing dock and software keyboard.
 *
 * Ownership & invariants:
 * - Consumes authoritative viewport geometry exclusively from PwaViewportProvider (`viewportSource`)
 *   instead of registering competing `window.visualViewport` listeners.
 * - Uses ONE coordinated RAF for selection/typing/viewport updates and at most ONE cancellable
 *   WebKit keyboard-animation settle timer (320ms) ONLY on initial `'focus'` transitions
 *   (viewport updates never chain additional 320ms timers).
 * - Immediately detects manual user scrolling via touch drag (>= 10px), wheel/trackpad scroll,
 *   and non-programmatic scroller `scroll` events (including touch momentum & scrollbar drag),
 *   setting `userScrolling = true` and cancelling any pending reveal so scrolling with the
 *   keyboard open is NEVER snapped back to the old caret.
 * - Automatically resumes caret reveal on actual document edits (`update`) or explicit non-drag
 *   taps that move selection (`selectionUpdate`).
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
    let touchDragging = false
    let prevKeyboardOpen = viewportSource?.getSnapshot().keyboardOpen ?? false
    let expectedProgrammaticScrollTop: number | null = null
    let lastTypingAt = 0
    let lastScrollTop = root.querySelector<HTMLElement>('.scroller')?.scrollTop ?? 0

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
      if (editor.view.composing && (reason === 'selection' || reason === 'typing')) return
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
        let toolbarTop = Math.min(toolbarRect.height > 0 ? toolbarRect.top : (scrollerRect.bottom - 56), vpBottom - 56)
        const suggestEl = document.querySelector<HTMLElement>('.slash-menu--compact:not([data-kb-hidden])')
        if (suggestEl) {
          const suggestRect = suggestEl.getBoundingClientRect()
          if (suggestRect.height > 0 && suggestRect.top > 0) {
            toolbarTop = Math.min(toolbarTop, suggestRect.top)
          }
        }
        const lineHeight = Math.max(26, Math.min(48, caret.bottom - caret.top))
        const clearance = suggestEl ? Math.max(18, Math.round(lineHeight * 0.7)) : Math.max(48, Math.round(lineHeight * 1.8))
        const bottom = Math.min(scrollerRect.bottom, toolbarTop) - clearance
        const header = root.querySelector<HTMLElement>('.mobile-page-header')
        const headerHidden = !header || header.hasAttribute('data-hidden')
        const top = scrollerRect.top + (headerHidden ? 12 : (reason === 'viewport' ? 60 : 12))

        if (caret.bottom > bottom) {
          const nextTop = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, scroller.scrollTop + (caret.bottom - bottom)))
          expectedProgrammaticScrollTop = nextTop
          scroller.scrollTop = nextTop
          lastScrollTop = scroller.scrollTop
        } else if (caret.top < scrollerRect.top + 8 && reason === 'viewport' && scroller.scrollTop > 0) {
          const nextTop = Math.max(0, scroller.scrollTop - (top - caret.top))
          expectedProgrammaticScrollTop = nextTop
          scroller.scrollTop = nextTop
          lastScrollTop = scroller.scrollTop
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
      // scheduled ONLY on focus (not chained from viewport updates, because PwaViewportProvider
      // already emits a settled viewport snapshot once the keyboard finishes animating).
      if (reason === 'focus') {
        settleTimer = window.setTimeout(() => {
          settleTimer = 0
          revealNow('viewport')
        }, 320)
      }
    }

    const markUserScroll = () => {
      userScrolling = true
      cancelScheduled()
    }

    let touchStart: { x: number; y: number } | null = null
    const onTouchStart = (e: TouchEvent) => {
      const pt = e.touches[0]
      if (!pt) return
      touchDragging = false
      touchStart = { x: pt.clientX, y: pt.clientY }
    }
    const onTouchMove = (e: TouchEvent) => {
      const pt = e.touches[0]
      if (!pt || !touchStart) return
      if (Math.hypot(pt.clientX - touchStart.x, pt.clientY - touchStart.y) >= 10) {
        touchDragging = true
        markUserScroll()
      }
    }
    const onTouchEnd = () => {
      touchStart = null
      touchDragging = false
    }
    const onWheel = () => {
      markUserScroll()
    }
    const onScroll = () => {
      if (!scroller) return
      const curTop = scroller.scrollTop
      // Distinguish our own programmatic scrollTop write from any user-driven scroll
      // (finger drag, touch momentum, trackpad inertia, wheel, or scrollbar drag).
      if (expectedProgrammaticScrollTop !== null && Math.abs(curTop - expectedProgrammaticScrollTop) <= 4) {
        expectedProgrammaticScrollTop = null
        lastScrollTop = curTop
        return
      }
      expectedProgrammaticScrollTop = null
      // Ignore small downward browser caret auto-scroll immediately triggered by typing/Enter when
      // the user is not dragging, so an async native caret scroll right before a keyboard resize
      // never cancels viewport reveal — while any intentional scroll (especially upward or large)
      // still marks userScrolling immediately.
      const delta = curTop - lastScrollTop
      if (!touchDragging && delta > 0 && delta <= 80 && performance.now() - lastTypingAt < 140) {
        lastScrollTop = curTop
        return
      }
      if (Math.abs(delta) < 1 && !touchDragging) {
        return
      }
      lastScrollTop = curTop
      markUserScroll()
    }

    const onSel = () => {
      if (touchDragging) return
      userScrolling = false
      scheduleReveal('selection')
    }
    const onUpdate = () => {
      lastTypingAt = performance.now()
      userScrolling = false
      scheduleReveal('typing')
    }
    const onFocus = () => {
      if (!userScrolling) scheduleReveal('focus')
    }
    const onBlur = () => {
      cancelScheduled()
    }

    const dom = editor.view.dom
    const scroller = root.querySelector<HTMLElement>('.scroller')
    const touchTarget: HTMLElement = scroller ?? dom
    const offViewport = viewportSource?.subscribe((snap) => {
      const keyboardJustOpened = !prevKeyboardOpen && snap.keyboardOpen
      prevKeyboardOpen = snap.keyboardOpen
      if (keyboardJustOpened) {
        userScrolling = false
        scheduleReveal('viewport')
        return
      }
      if (!userScrolling) scheduleReveal('viewport')
    })

    editor.on('selectionUpdate', onSel)
    editor.on('update', onUpdate)
    editor.on('focus', onFocus)
    editor.on('blur', onBlur)
    touchTarget.addEventListener('touchstart', onTouchStart, { passive: true })
    touchTarget.addEventListener('touchmove', onTouchMove, { passive: true })
    touchTarget.addEventListener('touchend', onTouchEnd, { passive: true })
    touchTarget.addEventListener('touchcancel', onTouchEnd, { passive: true })
    scroller?.addEventListener('wheel', onWheel, { passive: true })
    scroller?.addEventListener('scroll', onScroll, { passive: true })
    scheduleReveal('viewport')

    return () => {
      cancelScheduled()
      offViewport?.()
      editor.off('selectionUpdate', onSel)
      editor.off('update', onUpdate)
      editor.off('focus', onFocus)
      editor.off('blur', onBlur)
      touchTarget.removeEventListener('touchstart', onTouchStart)
      touchTarget.removeEventListener('touchmove', onTouchMove)
      touchTarget.removeEventListener('touchend', onTouchEnd)
      touchTarget.removeEventListener('touchcancel', onTouchEnd)
      scroller?.removeEventListener('wheel', onWheel)
      scroller?.removeEventListener('scroll', onScroll)
      root.removeAttribute('data-mobile-editing')
    }
  }, [editor, barRef, menuRef, onTitleRef, viewportSource])
}
