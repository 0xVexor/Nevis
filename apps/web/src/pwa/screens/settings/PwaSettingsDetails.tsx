import { useEffect, useState, type FormEvent } from 'react'
import { formatSize } from '@nevis/editor'
import { AuthError, setEmail, type Me } from '../../../auth'
import { FONTS, updateSettings, useSettings, type Settings } from '../../../deviceSettings'
import { Icon, SegmentedChoice } from '../../../ds'
import { locale, t } from '../../../i18n'
import { AccentSwatches } from '../../../settings/AccentSwatches'
import { writeSynced } from '../../../workspaceSettings'
import type { Workspace } from '../../../workspace'
import {
  SettingsDivider,
  SettingsGroup,
  SettingsLabel,
  SettingsNavigationRow,
  SettingsRow,
  SettingsToggleRow,
} from './PwaSettingsPrimitives'

export function PwaSettingsAppearance() {
  const s = useSettings()
  return (
    <div className="ios-set-detail-body" data-testid="settings-device">
      <SettingsGroup title={t('Theme')}>
        <div className="ios-set-stack">
          <SettingsLabel icon="sun" title={t('Theme')} />
          <SegmentedChoice
            label={t('Theme')}
            value={s.theme}
            items={[
              { value: 'system', label: t('System') },
              { value: 'light', label: t('Light') },
              { value: 'dark', label: t('Dark') },
            ]}
            onChange={theme => updateSettings({ theme })}
          />
        </div>
        <SettingsDivider />
        <div className="ios-set-stack">
          <SettingsLabel icon="palette" title={t('Accent color')} />
          <div className="ios-set-swatches">
            <AccentSwatches />
          </div>
        </div>
      </SettingsGroup>

      <SettingsGroup title={t('Shape')}>
        <div className="ios-set-stack">
          <div className="ios-set-row-head">
            <SettingsLabel icon="layers" title={t('Corner radius')} />
            <span className="ios-set-pill" dir="ltr">{s.radius} px</span>
          </div>
          <input
            type="range"
            className="ios-set-slider"
            min={4}
            max={20}
            step={2}
            value={s.radius}
            aria-label={t('Corner radius')}
            onChange={e => updateSettings({ radius: Number(e.target.value) })}
          />
        </div>
      </SettingsGroup>
    </div>
  )
}

export function PwaSettingsEditor() {
  const s = useSettings()
  const faFonts = FONTS.filter(f => f.group !== 'english')
  const enFonts = [{ id: 'default', label: 'Instrument Sans' }, ...FONTS.filter(f => f.group !== 'persian')]

  return (
    <div className="ios-set-detail-body">
      <SettingsGroup title={t('Typography')}>
        <div className="ios-set-row">
          <SettingsLabel icon="type" title={t('Persian & Arabic font')} />
          <select
            className="ios-set-select"
            dir="ltr"
            aria-label={t('Persian & Arabic font')}
            value={s.font}
            onChange={e => updateSettings({ font: e.target.value as Settings['font'] })}
          >
            {faFonts.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </div>
        <SettingsDivider />
        <div className="ios-set-row">
          <SettingsLabel icon="type" title={t('English font')} />
          <select
            className="ios-set-select"
            dir="ltr"
            aria-label={t('English font')}
            value={s.fontEn ?? 'default'}
            onChange={e => updateSettings({ fontEn: e.target.value === 'default' ? null : e.target.value as Settings['font'] })}
          >
            {enFonts.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </div>
        <SettingsDivider />
        <div className="ios-set-stack">
          <div className="ios-set-row-head">
            <SettingsLabel icon="type" title={t('Text size')} />
            <span className="ios-set-pill" dir="ltr">{s.fontSize} px</span>
          </div>
          <input
            type="range"
            className="ios-set-slider"
            min={12}
            max={28}
            step={1}
            value={s.fontSize}
            aria-label={t('Text size')}
            onChange={e => updateSettings({ fontSize: Number(e.target.value) })}
          />
          <p className="ios-set-sample" style={{ fontSize: s.fontSize }} dir="auto">
            {(document.documentElement.lang.startsWith('fa') || locale().startsWith('fa'))
              ? 'متن نمونه با اندازه انتخاب‌شده شما'
              : t('Sample text in your chosen size')}
          </p>
        </div>
      </SettingsGroup>

      <SettingsGroup title={t('Display')}>
        <SettingsToggleRow
          icon="smile"
          title={t('Show page icons')}
          checked={s.showIcons}
          onChange={showIcons => updateSettings({ showIcons })}
        />
        <SettingsDivider />
        <SettingsToggleRow
          icon="image"
          title={t('Show cover image')}
          checked={s.showCovers}
          onChange={showCovers => updateSettings({ showCovers })}
        />
        <SettingsDivider />
        <SettingsToggleRow
          icon="sparkles"
          title={t('Reduce motion')}
          checked={s.reduceMotion}
          onChange={reduceMotion => updateSettings({ reduceMotion })}
        />
      </SettingsGroup>
    </div>
  )
}

export function PwaSettingsLanguage({
  ws,
  calendar,
}: {
  ws: Workspace
  calendar: 'jalali' | 'gregorian'
}) {
  const s = useSettings()
  return (
    <div className="ios-set-detail-body">
      <SettingsGroup title={t('Language')}>
        <div className="ios-set-stack">
          <SettingsLabel icon="globe" title={t('Language')} />
          <SegmentedChoice
            label={t('Language')}
            value={s.lang}
            items={[
              { value: 'fa', label: 'فارسی' },
              { value: 'en', label: 'English' },
            ]}
            onChange={lang => updateSettings({ lang, dir: lang === 'fa' ? 'rtl' : 'ltr' })}
          />
        </div>
      </SettingsGroup>

      <SettingsGroup title={t('Calendar')} testId="settings-synced">
        <div className="ios-set-stack">
          <SettingsLabel icon="calendar" title={t('Calendar')} />
          <SegmentedChoice
            label={t('Calendar')}
            value={calendar}
            items={[
              { value: 'jalali', label: t('Jalali') },
              { value: 'gregorian', label: t('Gregorian') },
            ]}
            onChange={v => void writeSynced(ws, 'calendar', v)}
          />
        </div>
      </SettingsGroup>
    </div>
  )
}

function MobileAccountEmail({ account }: { account: Me['account'] }) {
  const [email, setValue] = useState(account.email ?? '')
  const [verified, setVerified] = useState(!!account.emailVerified)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setVerified(!!account.emailVerified)
  }, [account.emailVerified])

  const save = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    setBusy(true); setMsg('')
    try {
      const r = await setEmail(email.trim())
      setVerified(r.emailVerified)
      setMsg(r.email
        ? t('We sent a confirmation link to {email}. Open it to confirm the address.', { email: r.email })
        : t('The e-mail address is removed.'))
    } catch (e) {
      setMsg(
        e instanceof AuthError && e.code === 'bad_email'
          ? t('This e-mail address is not valid')
          : e instanceof AuthError && e.code === 'rate_limited'
            ? t('Too many tries; try again in a moment')
            : t('The server is not reachable'),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsGroup
      title={t('Account e-mail')}
      footer={t('A confirmed address lets you sign in with it and reset a forgotten password.')}
    >
      <form className="ios-set-stack" onSubmit={e => void save(e)} data-testid="account-email">
        <div className="ios-set-row-head">
          <SettingsLabel icon="inbox" title={t('E-mail')} />
          {account.email && (
            <span className="ios-set-pill">{verified ? t('Confirmed') : t('Not confirmed yet')}</span>
          )}
        </div>
        <div className="ios-set-inline-form">
          <input
            className="ios-set-input"
            name="email"
            type="email"
            autoComplete="email"
            dir="ltr"
            placeholder="name@example.com"
            aria-label={t('E-mail')}
            value={email}
            onChange={e => setValue(e.target.value)}
          />
          <button type="submit" className="ios-set-pill-btn is-primary" disabled={busy}>
            {account.email && email.trim() === account.email && !verified ? t('Send the link again') : t('Save')}
          </button>
        </div>
        {msg && <p className="ios-set-status-msg" role="status">{msg}</p>}
      </form>
    </SettingsGroup>
  )
}

export function PwaSettingsSync({
  ws,
  account,
  pendingFiles,
  online,
  onWorkspaces,
}: {
  ws: Workspace
  account: Me | null
  pendingFiles: number
  online: boolean
  onWorkspaces?: () => void
}) {
  const [syncing, setSyncing] = useState(false)
  const [syncedJustNow, setSyncedJustNow] = useState(false)

  const runSync = () => {
    if (syncing) return
    setSyncing(true)
    setSyncedJustNow(false)
    ws.rt.retry()
    window.setTimeout(() => {
      setSyncing(false)
      setSyncedJustNow(!ws.rt.lastError)
    }, 650)
  }

  const statusText = ws.rt.lastError || (!online ? t('Offline') : ws.rt.lastSyncAt ? t('Synced') : t('Connecting'))

  return (
    <div className="ios-set-detail-body">
      <SettingsGroup title={t('Sync')}>
        <SettingsRow
          icon={online ? 'cloud' : 'cloud-off'}
          title={t('Status')}
          trailing={<span className="ios-set-value" data-testid="settings-sync">{statusText}</span>}
        />
        <SettingsDivider />
        <button type="button" className="ios-set-row ios-set-btn-row" onClick={runSync}>
          <SettingsLabel icon="refresh" title={t('Sync now')} />
          <span className="ios-set-trailing">
            <span className="ios-set-value">
              {syncing ? '…' : syncedJustNow ? <Icon name="check" size={16} /> : <Icon name="chevron-right" className="ds-flip ios-set-chev" size={14} />}
            </span>
          </span>
        </button>
        {onWorkspaces && (
          <>
            <SettingsDivider />
            <SettingsNavigationRow
              icon="layers"
              title={t('Workspaces')}
              onClick={onWorkspaces}
            />
          </>
        )}
      </SettingsGroup>

      {account && (
        <div className="ios-set-detail-body" data-testid="settings-storage">
          <SettingsGroup title={t('Account storage')}>
            <div className="ios-set-stack">
              <div className="ios-set-row-head">
                <SettingsLabel icon="database" title={t('Space used (text and files)')} />
                <span className="ios-set-value" dir="ltr" data-testid="quota-used">
                  {formatSize(account.usedBytes)}{account.quotaBytes > 0 ? ` / ${formatSize(account.quotaBytes)}` : ''}
                </span>
              </div>
              {account.quotaBytes > 0 && (
                <progress className="ios-set-progress" max={account.quotaBytes} value={account.usedBytes} aria-label={t('Space used')} />
              )}
              {pendingFiles > 0 && (
                <span className="ios-set-subtitle" data-testid="quota-pending">
                  {t('Files waiting to upload')}: {pendingFiles}
                </span>
              )}
            </div>
          </SettingsGroup>

          <MobileAccountEmail account={account.account} />
        </div>
      )}
    </div>
  )
}

export function PwaSettingsData({
  onSaveExport,
  onImportMarkdown,
  onWorkspaces,
}: {
  onSaveExport: (kind: 'bundle' | 'markdown') => void
  onImportMarkdown: () => void
  onWorkspaces?: () => void
}) {
  return (
    <div className="ios-set-detail-body" data-testid="settings-data">
      <SettingsGroup
        title={t('Export')}
        footer={t('Download a lossless backup or portable Markdown files of your workspace.')}
      >
        <SettingsNavigationRow
          icon="download"
          title={t('Download bundle')}
          subtitle=".nevis.zip"
          testId="export-bundle"
          onClick={() => onSaveExport('bundle')}
        />
        <SettingsDivider />
        <SettingsNavigationRow
          icon="file-text"
          title={t('Download Markdown')}
          subtitle=".zip"
          testId="export-markdown"
          onClick={() => onSaveExport('markdown')}
        />
      </SettingsGroup>

      <SettingsGroup title={t('Import')}>
        <SettingsNavigationRow
          icon="upload"
          title={t('Import Markdown')}
          subtitle=".md / .zip"
          testId="import-markdown"
          onClick={onImportMarkdown}
        />
        {onWorkspaces && (
          <>
            <SettingsDivider />
            <SettingsNavigationRow
              icon="layers"
              title={t('Workspaces')}
              onClick={onWorkspaces}
            />
          </>
        )}
      </SettingsGroup>
    </div>
  )
}
