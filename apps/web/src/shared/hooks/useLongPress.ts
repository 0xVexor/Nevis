import { useCallback, useEffect, useRef, type MouseEvent, type TouchEvent } from 'react'

export interface LongPressHandlers {
  onTouchStart: (e: TouchEvent) => void
  onTouchMove: (e: TouchEvent) => void
  onTouchEnd: (e: TouchEvent) => void
  onTouchCancel: () => void
  onContextMenu: (e: MouseEvent) => void
  onClickCapture: (e: MouseEvent) => void
}

const DEFAULT_DELAY_MS = 400
const MOVE_THRESHOLD_PX = 8
const IGNORE_SELECTOR = '.ios-page-row-more, .ios-folder-tile-more, .ios-swipe-del'

function clearNonInputSelection() {
  const active = document.activeElement
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return
  if (active instanceof HTMLElement && active.isContentEditable) return
  const sel = window.getSelection()
  if (sel && sel.rangeCount > 0) sel.removeAllRanges()
}

/**
 * Native iOS-style touch long-press gesture (~400ms).
 * Cancels on vertical/horizontal movement, multi-touch, or touchcancel,
 * suppresses native browser context menus and accidental iOS text selection,
 * and blocks the trailing click after a long press activates an action sheet.
 */
export function useLongPress(onLongPress?: () => void, delayMs = DEFAULT_DELAY_MS): LongPressHandlers {
  const timerRef = useRef<number | null>(null)
  const originRef = useRef<{ x: number; y: number } | null>(null)
  const firedRef = useRef(false)
  const cbRef = useRef(onLongPress)
  cbRef.current = onLongPress

  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    originRef.current = null
  }, [])

  useEffect(() => cancel, [cancel])

  const onTouchStart = useCallback((e: TouchEvent) => {
    if (!cbRef.current) return
    if (e.touches.length !== 1) {
      cancel()
      return
    }
    if (e.target instanceof Element && e.target.closest(IGNORE_SELECTOR)) {
      cancel()
      return
    }
    cancel()
    firedRef.current = false
    const pt = e.touches[0]!
    originRef.current = { x: pt.clientX, y: pt.clientY }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      originRef.current = null
      firedRef.current = true
      clearNonInputSelection()
      cbRef.current?.()
      requestAnimationFrame(clearNonInputSelection)
      window.setTimeout(clearNonInputSelection, 120)
    }, delayMs)
  }, [cancel, delayMs])

  const onTouchMove = useCallback((e: TouchEvent) => {
    if (e.touches.length !== 1) {
      cancel()
      return
    }
    const origin = originRef.current
    if (!origin) return
    const pt = e.touches[0]!
    if (Math.hypot(pt.clientX - origin.x, pt.clientY - origin.y) > MOVE_THRESHOLD_PX) {
      cancel()
    }
  }, [cancel])

  const onTouchEnd = useCallback((e: TouchEvent) => {
    cancel()
    if (firedRef.current) {
      clearNonInputSelection()
      if (e.cancelable) e.preventDefault()
    }
  }, [cancel])

  const onTouchCancel = useCallback(() => {
    cancel()
    firedRef.current = false
  }, [cancel])

  const onContextMenu = useCallback((e: MouseEvent) => {
    if (cbRef.current) e.preventDefault()
  }, [])

  const onClickCapture = useCallback((e: MouseEvent) => {
    if (!firedRef.current) return
    e.stopPropagation()
    e.preventDefault()
    firedRef.current = false
  }, [])

  return { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel, onContextMenu, onClickCapture }
}
