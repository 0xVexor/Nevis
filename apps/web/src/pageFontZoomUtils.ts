import { clampFontSize } from './deviceSettings'
import { isMac } from './shortcuts'

export const READER_SCALE_MIN = 0.8
export const READER_SCALE_MAX = 1.8
export const READER_SCALE_STEP = 0.1
export const READER_SCALE_DEFAULT = 1
export const READER_SCALE_EVENT = 'nevis:reader-scale-step'

export type ReaderScaleEventDetail = { direction?: -1 | 1; reset?: boolean }

export function isZoomWheelModifier(event: { ctrlKey: boolean; metaKey: boolean; altKey: boolean }, mac = isMac()): boolean {
  return !event.altKey && (event.ctrlKey || (mac && event.metaKey))
}

export function normalizeWheelDeltaY(event: { deltaY: number; deltaMode: number }): number {
  if (event.deltaMode === 1) return event.deltaY * 32
  if (event.deltaMode === 2) return event.deltaY * 400
  return event.deltaY
}

export function createWheelStepper(threshold = 40, resetMs = 250): (deltaY: number, deltaMode: number, now: number) => -1 | 0 | 1 {
  let accum = 0
  let lastTime = 0
  return (deltaY, deltaMode, now) => {
    if (deltaY === 0) return 0
    const norm = normalizeWheelDeltaY({ deltaY, deltaMode })
    if (norm === 0) return 0
    if (now - lastTime > resetMs || (accum !== 0 && Math.sign(norm) !== Math.sign(accum))) {
      accum = 0
    }
    lastTime = now
    if (Math.abs(norm) >= threshold) {
      accum = 0
      return norm < 0 ? 1 : -1
    }
    accum += norm
    if (Math.abs(accum) >= threshold) {
      const dir = accum < 0 ? 1 : -1
      accum = 0
      return dir
    }
    return 0
  }
}

export function stepFontSize(current: number, direction: -1 | 1): number {
  return clampFontSize(current + direction)
}

export function stepReaderScale(current: number, direction: -1 | 1): number {
  return Math.min(READER_SCALE_MAX, Math.max(READER_SCALE_MIN, Math.round((current + direction * READER_SCALE_STEP) * 10) / 10))
}

export function isPageZoomTarget(target: EventTarget | null): { mode: 'reader' | 'editor' } | null {
  if (!(target instanceof Element)) return null
  if (target.closest('.excalidraw, .ds-canvas, .lightbox, .gr-stage, .dv-map-canvas, [data-wheel-zoom], .ds-pop, .ds-menu, .slash-menu, [role="dialog"]:not(.dv-peek)')) return null
  if (target.closest('.dbs, .dv-page')) return { mode: 'editor' }
  const activePage = target.closest('.page') ?? target.closest('.scroller, .dv-peek-body')?.querySelector('.page') ?? null
  if (!activePage) return null
  return { mode: activePage.closest('.app.reading') ? 'reader' : 'editor' }
}
