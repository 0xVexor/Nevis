import { useState, type ReactNode } from 'react'
import { formatSize } from '@nevis/editor'
import { FONTS, updateSettings, useSettings, type Settings } from '../deviceSettings'
import { Icon, SegmentedChoice, Switch } from '../ds'
import { locale, t } from '../i18n'
import { AccentSwatches } from './AccentSwatches'
import { AIConnectionsSettings } from './AIConnectionsSettings'
import { AccountEmail } from './AccountEmail'
import { InviteCodesAdmin } from './InviteCodesAdmin'
import { WaitlistAdmin } from './WaitlistAdmin'
import { writeSynced } from '../workspaceSettings'
import type { Me } from '../auth'
import type { Workspace } from '../workspace'

function SettingLabel({ icon, title }: { icon: string; title: string }) {
  return (
    <span className="ios-set-label">
      <span className="ios-set-badge" aria-hidden="true">
        <Icon name={icon} size={15} />
      </span>
      <span className="ios-set-title">{title}</span>
    </span>
  )
}

function SettingSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ios-set-section">
      <h2 className="ios-set-caption">{title}</h2>
      <div className="ios-set-card">{children}</div>
    </section>
  )
}

export function MobileSettings({
  ws,
  calendar,
  account,
  pendingFiles,
  onSaveExport,
  onImportMarkdown,
  onWorkspaces,
  onReset,
}: {
  ws: Workspace
  calendar: 'jalali' | 'gregorian'
  account: Me | null
  pendingFiles: number
  onSaveExport: (kind: 'bundle' | 'markdown') => void
  onImportMarkdown: () => void
  onWorkspaces?: () => void
  onReset: () => void
}) {
  const s = useSettings()
  const [syncing, setSyncing] = useState(false)
  const [syncedJustNow, setSyncedJustNow] = useState(false)
  const [showMCP, setShowMCP] = useState(false)

  const faFonts = FONTS.filter(f => f.group !== 'english')
  const enFonts = [{ id: 'default', label: 'Instrument Sans' }, ...FONTS.filter(f => f.group !== 'persian')]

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

  return (
    <div className="ios-set-screen" data-testid="settings">
      <SettingSection title={t('Appearance')}>
        <div className="ios-set-stack" data-testid="settings-device">
          <SettingLabel icon="sun" title={t('Theme')} />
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
        <div className="ios-set-divider" />
        <div className="ios-set-stack">
          <SettingLabel icon="palette" title={t('Accent color')} />
          <div className="ios-set-swatches">
            <AccentSwatches />
          </div>
        </div>
        <div className="ios-set-divider" />
        <div className="ios-set-stack">
          <div className="ios-set-row-head">
            <SettingLabel icon="layers" title={t('Corner radius')} />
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
      </SettingSection>

      <SettingSection title={t('Editor & font')}>
        <div className="ios-set-row">
          <SettingLabel icon="type" title={t('Persian & Arabic font')} />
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
        <div className="ios-set-divider" />
        <div className="ios-set-row">
          <SettingLabel icon="type" title={t('English font')} />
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
        <div className="ios-set-divider" />
        <div className="ios-set-stack">
          <div className="ios-set-row-head">
            <SettingLabel icon="type" title={t('Text size')} />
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
            {(document.documentElement.lang.startsWith('fa') || locale().startsWith('fa')) ? 'متن نمونه با اندازه انتخاب‌شده شما' : t('Sample text in your chosen size')}
          </p>
        </div>
        <div className="ios-set-divider" />
        <div className="ios-set-row">
          <SettingLabel icon="smile" title={t('Show page icons')} />
          <Switch checked={s.showIcons} label={t('Show page icons')} onChange={showIcons => updateSettings({ showIcons })} />
        </div>
        <div className="ios-set-divider" />
        <div className="ios-set-row">
          <SettingLabel icon="image" title={t('Show cover image')} />
          <Switch checked={s.showCovers} label={t('Show cover image')} onChange={showCovers => updateSettings({ showCovers })} />
        </div>
        <div className="ios-set-divider" />
        <div className="ios-set-row">
          <SettingLabel icon="sparkles" title={t('Reduce motion')} />
          <Switch checked={s.reduceMotion} label={t('Reduce motion')} onChange={reduceMotion => updateSettings({ reduceMotion })} />
        </div>
      </SettingSection>

      <SettingSection title={t('Language & layout')}>
        <div className="ios-set-stack">
          <SettingLabel icon="globe" title={t('Language')} />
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
        <div className="ios-set-divider" />
        <div className="ios-set-stack" data-testid="settings-synced">
          <SettingLabel icon="calendar" title={t('Calendar')} />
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
      </SettingSection>

      <SettingSection title={t('Sync')}>
        <div className="ios-set-row">
          <SettingLabel icon="cloud" title={t('Status')} />
          <span className="ios-set-value" data-testid="settings-sync">
            {ws.rt.lastError || (ws.rt.lastSyncAt ? t('Synced') : t('Connecting'))}
          </span>
        </div>
        <div className="ios-set-divider" />
        <button type="button" className="ios-set-row ios-set-btn-row" onClick={runSync}>
          <SettingLabel icon="refresh" title={t('Sync now')} />
          <span className="ios-set-value">
            {syncing ? '…' : syncedJustNow ? <Icon name="check" size={16} /> : <Icon name="chevron-right" className="ds-flip" size={15} />}
          </span>
        </button>
        {onWorkspaces && (
          <>
            <div className="ios-set-divider" />
            <button type="button" className="ios-set-row ios-set-btn-row" onClick={onWorkspaces}>
              <SettingLabel icon="layers" title={t('Workspaces')} />
              <Icon name="chevron-right" className="ds-flip" size={15} />
            </button>
          </>
        )}
      </SettingSection>

      <SettingSection title={t('Data & backup')}>
        <div data-testid="settings-data">
          <button type="button" className="ios-set-row ios-set-btn-row" data-testid="export-bundle" onClick={() => onSaveExport('bundle')}>
            <SettingLabel icon="download" title={t('Download bundle')} />
            <Icon name="chevron-right" className="ds-flip" size={15} />
          </button>
          <div className="ios-set-divider" />
          <button type="button" className="ios-set-row ios-set-btn-row" data-testid="export-markdown" onClick={() => onSaveExport('markdown')}>
            <SettingLabel icon="file-text" title={t('Download Markdown')} />
            <Icon name="chevron-right" className="ds-flip" size={15} />
          </button>
          <div className="ios-set-divider" />
          <button type="button" className="ios-set-row ios-set-btn-row" data-testid="import-markdown" onClick={onImportMarkdown}>
            <SettingLabel icon="upload" title={t('Import Markdown')} />
            <Icon name="chevron-right" className="ds-flip" size={15} />
          </button>
        </div>
        {account && (
          <div data-testid="settings-storage">
            <div className="ios-set-divider" />
            <div className="ios-set-stack">
              <div className="ios-set-row-head">
                <SettingLabel icon="database" title={t('Account storage')} />
                <span className="ios-set-value" data-testid="quota-used">
                  {formatSize(account.usedBytes)}{account.quotaBytes > 0 ? ` / ${formatSize(account.quotaBytes)}` : ''}
                </span>
              </div>
              {account.quotaBytes > 0 && (
                <progress className="ios-set-progress" max={account.quotaBytes} value={account.usedBytes} aria-label={t('Space used')} />
              )}
              {pendingFiles > 0 && <span className="ios-set-value" data-testid="quota-pending">{t('Files waiting to upload')}: {pendingFiles}</span>}
              <AccountEmail account={account.account} />
            </div>
          </div>
        )}
      </SettingSection>

      <SettingSection title={t('AI & MCP')}>
        <button type="button" className="ios-set-row ios-set-btn-row" onClick={() => setShowMCP(v => !v)}>
          <SettingLabel icon="sparkles" title={t('AI connection')} />
          <Icon name={showMCP ? 'chevron-down' : 'chevron-right'} className={showMCP ? undefined : 'ds-flip'} size={15} />
        </button>
        {showMCP && (
          <div className="ios-set-expand">
            <AIConnectionsSettings />
          </div>
        )}
      </SettingSection>

      {account?.account.admin && (
        <SettingSection title={t('Invites')}>
          <div className="ios-set-expand">
            <InviteCodesAdmin />
            <WaitlistAdmin />
          </div>
        </SettingSection>
      )}

      <button type="button" className="ios-set-reset" onClick={onReset}>
        {t('Reset all')}
      </button>
    </div>
  )
}
