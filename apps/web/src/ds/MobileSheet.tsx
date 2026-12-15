import { useEffect, useRef, useState, type ReactNode } from 'react'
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

/** iOS-style bottom sheet on phones and centered modal sheet on tablets. */
export function MobileSheet({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean
  title?: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="ios-sheet-backdrop" role="presentation" onClick={onClose}>
      <div
        className="ios-sheet"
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
    </div>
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
      <h1 dir="auto">{title}</h1>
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

/** iOS SwipeDeleteRow with optional long-press trigger, axis lock, and progressive swipe delete. */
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
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const snapped = useRef(0)
  const start = useRef<{ x: number; y: number; axis: 'none' | 'x' | 'y'; timer: number | null } | null>(null)
  const holdFired = useRef(false)
  const dirFactor = typeof document !== 'undefined' && document.documentElement.dir === 'rtl' ? 1 : -1

  const clearHold = () => {
    if (start.current?.timer) {
      clearTimeout(start.current.timer)
      start.current.timer = null
    }
  }

  return (
    <div
      className={'ios-swipe-row ' + className}
      onTouchStart={(e) => {
        if (e.touches.length !== 1) return
        holdFired.current = false
        const touch = e.touches[0]!
        const timer = onLongPress ? window.setTimeout(() => {
          holdFired.current = true
          onLongPress()
        }, 420) : null
        start.current = { x: touch.clientX, y: touch.clientY, axis: 'none', timer }
        setDragging(true)
      }}
      onTouchMove={(e) => {
        const s = start.current
        if (!s || e.touches.length !== 1) return
        const touch = e.touches[0]!
        const dx = touch.clientX - s.x
        const dy = touch.clientY - s.y
        if (Math.abs(dx) > 6 || Math.abs(dy) > 6) clearHold()
        if (!enabled || !onDelete) return
        if (s.axis === 'none') {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
          s.axis = Math.abs(dx) > Math.abs(dy) * 1.25 ? 'x' : 'y'
        }
        if (s.axis !== 'x') return
        const raw = snapped.current + dx
        const clamped = dirFactor < 0 ? Math.min(24, Math.max(-180, raw)) : Math.max(-24, Math.min(180, raw))
        setOffset(clamped)
      }}
      onTouchEnd={() => {
        clearHold()
        const s = start.current
        start.current = null
        setDragging(false)
        if (!enabled || !onDelete || !s || s.axis !== 'x') {
          if (snapped.current !== 0 && !s) { snapped.current = 0; setOffset(0) }
          return
        }
        const dist = Math.abs(offset)
        if (dist > 132) {
          snapped.current = 0
          setOffset(0)
          onDelete()
        } else if (dist > 44) {
          const target = dirFactor * 86
          snapped.current = target
          setOffset(target)
        } else {
          snapped.current = 0
          setOffset(0)
        }
      }}
      onTouchCancel={() => { clearHold(); start.current = null; setDragging(false); snapped.current = 0; setOffset(0) }}
      onClickCapture={(e) => { if (holdFired.current) { e.stopPropagation(); e.preventDefault(); holdFired.current = false } }}
    >
      {enabled && onDelete && offset !== 0 && (
        <div className="ios-swipe-bg">
          <button
            type="button"
            className="ios-swipe-del"
            onClick={(e) => {
              e.stopPropagation()
              snapped.current = 0
              setOffset(0)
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
          transition: dragging ? 'none' : 'transform 0.22s var(--ds-ease)',
        }}
      >
        {children}
      </div>
    </div>
  )
}
