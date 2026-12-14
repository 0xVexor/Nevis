import { useEffect, type ReactNode } from 'react'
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
