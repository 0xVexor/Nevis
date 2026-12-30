import type { ReactNode } from 'react'
import { Icon, Switch } from '../../../ds'

export function SettingsGroup({
  title,
  footer,
  testId,
  children,
}: {
  title?: string
  footer?: string
  testId?: string
  children: ReactNode
}) {
  return (
    <section className="ios-set-section" data-testid={testId}>
      {title && <h2 className="ios-set-caption">{title}</h2>}
      <div className="ios-set-card">{children}</div>
      {footer && <p className="ios-set-footer">{footer}</p>}
    </section>
  )
}

export function SettingsDivider({ full = false }: { full?: boolean }) {
  return <div className={'ios-set-divider' + (full ? ' ios-set-divider--full' : '')} aria-hidden="true" />
}

export function SettingsLabel({
  icon,
  title,
  subtitle,
  danger = false,
}: {
  icon: string
  title: string
  subtitle?: string
  danger?: boolean
}) {
  return (
    <span className="ios-set-label">
      <span className={'ios-set-badge' + (danger ? ' is-danger' : '')} aria-hidden="true">
        <Icon name={icon} size={16} />
      </span>
      <span className="ios-set-copy">
        <span className={'ios-set-title' + (danger ? ' is-danger' : '')}><bdi dir="auto">{title}</bdi></span>
        {subtitle && <span className="ios-set-subtitle"><bdi dir="auto">{subtitle}</bdi></span>}
      </span>
    </span>
  )
}

export function SettingsRow({
  icon,
  title,
  subtitle,
  trailing,
  testId,
}: {
  icon: string
  title: string
  subtitle?: string
  trailing?: ReactNode
  testId?: string
}) {
  return (
    <div className="ios-set-row" data-testid={testId}>
      <SettingsLabel icon={icon} title={title} subtitle={subtitle} />
      {trailing !== undefined && <span className="ios-set-trailing">{trailing}</span>}
    </div>
  )
}

export function SettingsNavigationRow({
  icon,
  title,
  subtitle,
  value,
  danger = false,
  testId,
  onClick,
}: {
  icon: string
  title: string
  subtitle?: string
  value?: ReactNode
  danger?: boolean
  testId?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="ios-set-row ios-set-btn-row"
      data-testid={testId}
      onClick={onClick}
    >
      <SettingsLabel icon={icon} title={title} subtitle={subtitle} danger={danger} />
      <span className="ios-set-trailing">
        {value !== undefined && <span className="ios-set-value" dir="auto">{value}</span>}
        <Icon name="chevron-right" className="ds-flip ios-set-chev" size={14} />
      </span>
    </button>
  )
}

export function SettingsToggleRow({
  icon,
  title,
  subtitle,
  checked,
  onChange,
  testId,
}: {
  icon: string
  title: string
  subtitle?: string
  checked: boolean
  onChange: (next: boolean) => void
  testId?: string
}) {
  return (
    <div className="ios-set-row" data-testid={testId}>
      <SettingsLabel icon={icon} title={title} subtitle={subtitle} />
      <Switch checked={checked} label={title} onChange={onChange} />
    </div>
  )
}

export function SettingsAccountSummary({
  username,
  email,
  workspaceName,
  statusLabel,
  statusTone,
}: {
  username?: string
  email?: string
  workspaceName: string
  statusLabel: string
  statusTone: 'ok' | 'syncing' | 'offline' | 'error'
}) {
  const displayName = username?.trim() || workspaceName
  const secondary = email?.trim() || (username?.trim() ? workspaceName : '')
  const initial = (displayName.trim()[0] ?? 'N').toLocaleUpperCase()

  return (
    <div className="ios-set-account" data-testid="settings-account-summary">
      <span className="ios-set-avatar" aria-hidden="true">{initial}</span>
      <div className="ios-set-account-copy">
        <b><bdi dir="auto">{displayName}</bdi></b>
        {secondary && <small><bdi dir="auto">{secondary}</bdi></small>}
      </div>
      <span className={`ios-set-status-pill is-${statusTone}`}>
        <i className="ios-set-status-dot" aria-hidden="true" />
        <span>{statusLabel}</span>
      </span>
    </div>
  )
}
