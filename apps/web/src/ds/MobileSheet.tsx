import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './icons'
import { t } from './text'

export interface MobileSheetItem {
  id: string
  label: string
  subtitle?: string
  icon: string
  danger?: boolean
  disabled?: boolean
  onSelect: () => void
}

function clearNonInputSelection() {
  const active = document.activeElement
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return
  if (active instanceof HTMLElement && active.isContentEditable) return
  const sel = window.getSelection()
  if (sel && sel.rangeCount > 0) sel.removeAllRanges()
}

/** iOS-style bottom sheet on phones and centered modal sheet on tablets. */
export function MobileSheet({
  open,
  title,
  subtitle,
  layout = 'scroll',
  onClose,
  children,
}: {
  open: boolean
  title?: string
  subtitle?: string
  layout?: 'scroll' | 'fixed'
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    clearNonInputSelection()
    const raf = requestAnimationFrame(clearNonInputSelection)
    const tmr = window.setTimeout(clearNonInputSelection, 120)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(tmr)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  if (!open) return null
  return createPortal(
    <div
      className="ios-sheet-backdrop"
      role="presentation"
      onClick={onClose}
      onContextMenu={(e) => {
        if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
          e.preventDefault()
        }
      }}
    >
      <div
        className={'ios-sheet' + (layout === 'fixed' ? ' ios-sheet--fixed' : '')}
        role="dialog"
        aria-modal="true"
        aria-label={title ?? t('Options')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ios-sheet-handle" aria-hidden="true" />
        {(title || subtitle) && (
          <header className="ios-sheet-head">
            <div className="ios-sheet-titles">
              {title && <h2 dir="auto">{title}</h2>}
              {subtitle && <p dir="auto">{subtitle}</p>}
            </div>
            <button type="button" className="ios-ds-icon-btn" aria-label={t('Close')} onClick={onClose}>
              <Icon name="x" size={16} />
            </button>
          </header>
        )}
        <div className="ios-sheet-body">{children}</div>
      </div>
    </div>,
    document.body
  )
}

export function MobileSheetList({ items, onAfterSelect }: { items: MobileSheetItem[]; onAfterSelect?: () => void }) {
  return (
    <div className="ios-sheet-group" role="menu">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          className={'ios-sheet-row' + (item.danger ? ' ios-sheet-row--danger' : '')}
          onClick={() => {
            onAfterSelect?.()
            item.onSelect()
          }}
        >
          <span className="ios-sheet-row-icon" aria-hidden="true">
            <Icon name={item.icon} size={17} />
          </span>
          <span className="ios-sheet-row-text">
            <b>{item.label}</b>
            {item.subtitle && <small>{item.subtitle}</small>}
          </span>
          <Icon name="chevron-right" size={14} className="ds-flip ios-sheet-row-chev" />
        </button>
      ))}
    </div>
  )
}

export function MobileSubHeader({
  title,
  onBack,
  trailing,
}: {
  title: string
  onBack: () => void
  trailing?: ReactNode
}) {
  return (
    <header className="ios-sub-header">
      <button type="button" className="ios-ds-icon-btn" aria-label={t('Back')} onClick={onBack}>
        <Icon name="chevron-left" size={18} className="ds-flip" />
      </button>
      {title ? <h1 dir="auto">{title}</h1> : <span className="ios-sub-header-spacer" />}
      <div className="ios-sub-header-end">{trailing}</div>
    </header>
  )
}

export function MobileConfirmSheet({
  open,
  title,
  message,
  confirmLabel,
  danger = true,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  danger?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <MobileSheet open={open} onClose={onClose}>
      <div className="ios-confirm-card">
        <span className={'ios-confirm-ic' + (danger ? ' is-danger' : '')} aria-hidden="true">
          <Icon name={danger ? 'trash' : 'check-circle'} size={18} />
        </span>
        <div className="ios-confirm-copy">
          <h3 dir="auto">{title}</h3>
          <p dir="auto">{message}</p>
        </div>
      </div>
      <div className="ios-confirm-actions">
        <button type="button" className="ios-btn-secondary" onClick={onClose}>{t('Cancel')}</button>
        <button type="button" className={'ios-btn-primary' + (danger ? ' is-danger' : '')} onClick={() => { onClose(); onConfirm() }}>
          {confirmLabel}
        </button>
      </div>
    </MobileSheet>
  )
}

export function MobilePromptSheet({
  open,
  title,
  placeholder,
  confirmLabel,
  initialValue = '',
  onSubmit,
  onClose,
}: {
  open: boolean
  title: string
  placeholder: string
  confirmLabel: string
  initialValue?: string
  onSubmit: (value: string) => void
  onClose: () => void
}) {
  const [value, setValue] = useState(initialValue)
  useEffect(() => { if (open) setValue(initialValue) }, [open, initialValue])
  return (
    <MobileSheet open={open} onClose={onClose}>
      <form
        className="ios-prompt-form"
        onSubmit={(e) => {
          e.preventDefault()
          const trimmed = value.trim()
          if (!trimmed) return
          onClose()
          onSubmit(trimmed)
        }}
      >
        <h3 className="ios-prompt-title" dir="auto">{title}</h3>
        <input
          className="ios-prompt-input"
          dir="auto"
          autoFocus
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
        />
        <div className="ios-confirm-actions">
          <button type="button" className="ios-btn-secondary" onClick={onClose}>{t('Cancel')}</button>
          <button type="submit" className="ios-btn-primary" disabled={!value.trim()}>{confirmLabel}</button>
        </div>
      </form>
    </MobileSheet>
  )
}

/** iOS SwipeDeleteRow with optional long-press trigger, velocity flick, single-open coordination, and bidirectional reveal. */
export function SwipeDeleteRow({
  enabled = true,
  onDelete,
  onLongPress,
  className = '',
  children,
}: {
  enabled?: boolean
  onDelete?: () => void
  onLongPress?: () => void
  className?: string
  children: ReactNode
}) {
  const rowRef = useRef<HTMLDivElement>(null)
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const offsetRef = useRef(0)
  const snapped = useRef(0)
  const start = useRef<{ x: number; y: number; lastX: number; lastT: number; vx: number; axis: 'none' | 'x' | 'y'; timer: number | null } | null>(null)
  const holdFired = useRef(false)
  const justSwiped = useRef(false)

  const applyOffset = (next: number) => {
    offsetRef.current = next
    setOffset(next)
  }

  const closeRow = () => {
    snapped.current = 0
    applyOffset(0)
  }

  const clearHold = () => {
    if (start.current?.timer) {
      clearTimeout(start.current.timer)
      start.current.timer = null
    }
  }

  useEffect(() => {
    const onOtherSwipe = (e: Event) => {
      if ((e as CustomEvent<HTMLElement | null>).detail !== rowRef.current && snapped.current !== 0) closeRow()
    }
    window.addEventListener('nevis:swipe-open', onOtherSwipe)
    return () => window.removeEventListener('nevis:swipe-open', onOtherSwipe)
  }, [])

  useEffect(() => {
    const node = rowRef.current
    if (!node || !enabled || !onDelete) return
    const onNativeMove = (e: TouchEvent) => {
      const s = start.current
      if (!s) return
      if (e.touches.length !== 1) { clearHold(); return }
      const touch = e.touches[0]!
      const dx = touch.clientX - s.x
      const dy = touch.clientY - s.y
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) clearHold()
      if (s.axis === 'none') {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
        s.axis = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'x' : 'y'
        if (s.axis === 'x') {
          window.dispatchEvent(new CustomEvent('nevis:swipe-open', { detail: rowRef.current }))
        }
      }
      if (s.axis !== 'x') return
      if (e.cancelable) e.preventDefault()
      e.stopPropagation()
      const now = performance.now()
      const dt = Math.max(1, now - s.lastT)
      s.vx = ((touch.clientX - s.lastX) / dt) * 1000
      s.lastX = touch.clientX
      s.lastT = now
      const raw = snapped.current + dx
      const maxPull = 96
      const clamped = Math.abs(raw) <= maxPull
        ? raw
        : Math.sign(raw) * (maxPull + (Math.abs(raw) - maxPull) * 0.28)
      applyOffset(clamped)
    }
    node.addEventListener('touchmove', onNativeMove, { passive: false })
    return () => node.removeEventListener('touchmove', onNativeMove)
  }, [enabled, onDelete])

  return (
    <div
      ref={rowRef}
      data-swiping={dragging && Math.abs(offset) > 2 ? '' : undefined}
      className={'ios-swipe-row ' + className}
      onContextMenu={(e) => {
        if (onLongPress) e.preventDefault()
      }}
      onTouchStart={(e) => {
        if (e.touches.length !== 1) {
          clearHold()
          start.current = null
          return
        }
        holdFired.current = false
        justSwiped.current = false
        const touch = e.touches[0]!
        const onActionBtn = e.target instanceof Element && Boolean(e.target.closest('.ios-page-row-more, .ios-folder-tile-more, .ios-swipe-del'))
        const timer = onLongPress && !onActionBtn ? window.setTimeout(() => {
          holdFired.current = true
          clearNonInputSelection()
          onLongPress()
          requestAnimationFrame(clearNonInputSelection)
          window.setTimeout(clearNonInputSelection, 120)
        }, 400) : null
        start.current = { x: touch.clientX, y: touch.clientY, lastX: touch.clientX, lastT: performance.now(), vx: 0, axis: 'none', timer }
        setDragging(true)
      }}
      onTouchMove={(e) => {
        if (e.touches.length !== 1) { clearHold(); return }
        if (enabled && onDelete) return
        const s = start.current
        if (!s) return
        const touch = e.touches[0]!
        if (Math.abs(touch.clientX - s.x) > 6 || Math.abs(touch.clientY - s.y) > 6) clearHold()
      }}
      onTouchEnd={(e) => {
        clearHold()
        const s = start.current
        start.current = null
        setDragging(false)
        if (holdFired.current) {
          clearNonInputSelection()
          if (e.cancelable) e.preventDefault()
        }
        if (!enabled || !onDelete || !s || s.axis !== 'x') {
          if (snapped.current !== 0 && !s?.axis) closeRow()
          return
        }
        e.stopPropagation()
        justSwiped.current = true
        const cur = offsetRef.current
        const dist = Math.abs(cur)
        const dir = cur >= 0 ? 1 : -1
        const fast = Math.abs(s.vx) > 420 && Math.sign(s.vx) === dir
        if (dist > 136 || (fast && dist > 86)) {
          closeRow()
          onDelete()
        } else if (dist > 44 || (fast && dist > 20)) {
          const target = dir * 88
          snapped.current = target
          applyOffset(target)
        } else {
          closeRow()
        }
      }}
      onTouchCancel={() => { clearHold(); start.current = null; setDragging(false); closeRow() }}
      onClickCapture={(e) => {
        if (holdFired.current || justSwiped.current) {
          e.stopPropagation()
          e.preventDefault()
          holdFired.current = false
          justSwiped.current = false
          return
        }
        if (snapped.current !== 0 && !(e.target instanceof Element && e.target.closest('.ios-swipe-del'))) {
          e.stopPropagation()
          e.preventDefault()
          closeRow()
        }
      }}
    >
      {enabled && onDelete && offset !== 0 && (
        <div className="ios-swipe-bg">
          <button
            type="button"
            className="ios-swipe-del"
            onClick={(e) => {
              e.stopPropagation()
              closeRow()
              onDelete()
            }}
          >
            <Icon name="trash" size={15} />
            <span>{t('Delete')}</span>
          </button>
          <button
            type="button"
            className="ios-swipe-del"
            onClick={(e) => {
              e.stopPropagation()
              closeRow()
              onDelete()
            }}
          >
            <Icon name="trash" size={15} />
            <span>{t('Delete')}</span>
          </button>
        </div>
      )}
      <div
        className="ios-swipe-fg"
        style={{
          transform: offset ? `translate3d(${offset}px, 0, 0)` : undefined,
          transition: dragging ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {children}
      </div>
    </div>
  )
}
