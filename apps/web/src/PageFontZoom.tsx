import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DEFAULTS, getSettings, updateSettings } from './deviceSettings'
import { t } from './i18n'
import { createWheelStepper, isPageZoomTarget, isZoomWheelModifier, READER_SCALE_EVENT, stepFontSize, type ReaderScaleEventDetail } from './pageFontZoomUtils'

const HIDE_DELAY_MS = 1800

export function PageFontZoom() {
  const [size, setSize] = useState<number | null>(null)
  const timer = useRef<number>(0)
  const hovered = useRef(false)
  const stepper = useRef(createWheelStepper())

  const clearTimer = () => {
    if (timer.current) {
      window.clearTimeout(timer.current)
      timer.current = 0
    }
  }

  const scheduleHide = () => {
    clearTimer()
    if (hovered.current) return
    timer.current = window.setTimeout(() => {
      timer.current = 0
      setSize(null)
    }, HIDE_DELAY_MS)
  }

  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      if (!isZoomWheelModifier(event)) return
      const hit = isPageZoomTarget(event.target)
      if (!hit) return
      event.preventDefault()
      const step = stepper.current(event.deltaY, event.deltaMode, event.timeStamp || performance.now())
      if (step === 0) return
      if (hit.mode === 'reader') {
        window.dispatchEvent(new CustomEvent<ReaderScaleEventDetail>(READER_SCALE_EVENT, { detail: { direction: step } }))
        return
      }
      const current = getSettings().fontSize
      const next = stepFontSize(current, step)
      if (next !== current) updateSettings({ fontSize: next })
      setSize(next)
      scheduleHide()
    }
    window.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      window.removeEventListener('wheel', onWheel)
      clearTimer()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (size === null) return null

  const reset = () => {
    updateSettings({ fontSize: DEFAULTS.fontSize })
    setSize(DEFAULTS.fontSize)
    scheduleHide()
  }

  return createPortal(
    <div
      className="font-zoom-pill"
      data-testid="font-zoom-pill"
      role="status"
      aria-live="polite"
      onPointerEnter={() => {
        hovered.current = true
        clearTimer()
      }}
      onPointerLeave={() => {
        hovered.current = false
        scheduleHide()
      }}
    >
      <span dir="ltr">{size} px</span>
      {size !== DEFAULTS.fontSize && (
        <button type="button" className="font-zoom-reset" onClick={reset}>
          {t('Reset')}
        </button>
      )}
    </div>,
    document.fullscreenElement ?? document.body,
  )
}
