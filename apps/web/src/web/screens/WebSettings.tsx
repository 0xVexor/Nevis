import { useContext } from 'react'
import { formatSize } from '@nevis/editor'
import { isDesktop } from '../../desktop'
import { confirmDialog } from '../../dialog'
import { PreferenceGroup, PreferenceRow, SegmentedChoice } from '../../ds'
import { t } from '../../i18n'
import { useInstall } from '../../installation/InstallProvider'
import { mirrorFolder, setMirrorFolder } from '../../mirror'
import { AccountEmail } from '../../settings/AccountEmail'
import { AIConnectionsSettings } from '../../settings/AIConnectionsSettings'
import { InviteCodesAdmin } from '../../settings/InviteCodesAdmin'
import { About, EditorExtras } from '../../settings/SettingsSections'
import { SETTINGS_TABS, type SettingsTab } from '../../settings/settingsTabs'
import { Appearance, EditorSettings, GeneralSettings, LanguageSettings, SettingsWorkspace } from '../../settings/SettingsWorkspace'
import { ShortcutsSettings } from '../../settings/ShortcutsSettings'
import { WaitlistAdmin } from '../../settings/WaitlistAdmin'
import { useSettingsController } from '../../shared/hooks/useSettingsController'
import { PanelHost } from '../../shell/panelHost'
import type { Workspace } from '../../workspace'
import { writeSynced } from '../../workspaceSettings'

export function WebSettings({
  ws,
  initialTab,
  onTabChange,
  onLeave,
  onWorkspaces,
}: {
  ws: Workspace
  initialTab?: string
  onTabChange?: (tab: SettingsTab) => void
  onLeave?: () => void
  onWorkspaces?: () => void
}) {
  const { synced, account, files, doReset, saveExport, pickMarkdownImport } = useSettingsController(ws)
  const install = useInstall()
  const host = useContext(PanelHost)

  const reset = async () => {
    const confirmed = await confirmDialog({
      title: t('Reset all settings'),
      message: t('Reset all settings to their defaults? Language and direction stay as they are.'),
      confirmLabel: t('Reset all'),
      danger: true,
    })
    if (confirmed) doReset()
  }

  const panels = {
    appearance: <div data-testid="settings-device"><Appearance /></div>,
    editor: <><EditorSettings /><EditorExtras /></>,
    language: <LanguageSettings />,
    general: (
      <>
        <GeneralSettings />
        {!isDesktop && install.canOfferInstall && (
          <PreferenceGroup title={t('App installation')}>
            <PreferenceRow label={t('Install Nevis as an app on this device for offline access and a dedicated app experience.')}>
              <button
                type="button"
                className="ds-btn ds-btn--sm ds-btn--primary"
                data-testid="settings-install-app"
                disabled={install.prompting}
                onClick={e => void install.triggerInstall(e.currentTarget)}
              >
                {install.canPromptNative ? t('Install Nevis') : t('Show install instructions')}
              </button>
            </PreferenceRow>
          </PreferenceGroup>
        )}
      </>
    ),
    database: (
      <div data-testid="settings-synced">
        <PreferenceGroup title={t('Synced settings')}>
          <PreferenceRow label={t('Calendar')}>
            <SegmentedChoice label={t('Calendar')} value={synced.calendar} items={[{ value: 'jalali', label: t('Jalali') }, { value: 'gregorian', label: t('Gregorian') }]} onChange={v => void writeSynced(ws, 'calendar', v)} />
          </PreferenceRow>
        </PreferenceGroup>
      </div>
    ),
    data: (
      <>
        <div data-testid="settings-data">
          <PreferenceGroup title={t('Your data')}>
            {onWorkspaces && <PreferenceRow label={t('Choose Import notes from the workspace list.')}><button type="button" className="ds-btn ds-btn--sm" onClick={onWorkspaces}>{t('Workspaces')}</button></PreferenceRow>}
            <PreferenceRow label={t('All notes, lossless (bundle)')}><button type="button" className="ds-btn ds-btn--sm" data-testid="export-bundle" onClick={() => void saveExport('bundle')}>{t('Download bundle')}</button></PreferenceRow>
            <PreferenceRow label={t('Markdown files (readable by other tools)')}><button type="button" className="ds-btn ds-btn--sm" data-testid="export-markdown" onClick={() => void saveExport('markdown')}>{t('Download Markdown')}</button></PreferenceRow>
            <PreferenceRow label={t('Import Markdown (.md or Obsidian/Notion .zip)')}><button type="button" className="ds-btn ds-btn--sm" data-testid="import-markdown" onClick={pickMarkdownImport}>{t('Import Markdown')}</button></PreferenceRow>
            {isDesktop && (
              <PreferenceRow label={t('Markdown mirror (one-way: the app writes and never reads; edits to the files are overwritten)')}>
                <input
                  data-testid="mirror-dir"
                  dir="ltr"
                  defaultValue={mirrorFolder(ws.ws)}
                  placeholder="/Users/you/Notes"
                  aria-label={t('Mirror folder')}
                  onBlur={e => { setMirrorFolder(ws.ws, e.target.value.trim()); ws.startMirror(e.target.value.trim()) }}
                />
              </PreferenceRow>
            )}
          </PreferenceGroup>
        </div>
        {account && (
          <div data-testid="settings-storage">
            <PreferenceGroup title={t('Account storage')}>
              <PreferenceRow label={t('Space used (text and files)')}>
                <span data-testid="quota-used">{formatSize(account.usedBytes)}{account.quotaBytes > 0 ? ` ${t('of')} ${formatSize(account.quotaBytes)}` : ''}</span>
                {account.quotaBytes > 0 && <progress max={account.quotaBytes} value={account.usedBytes} aria-label={t('Space used')} />}
              </PreferenceRow>
              {files.pending > 0 && <PreferenceRow label={t('Files waiting to upload')}><span data-testid="quota-pending">{files.pending}</span></PreferenceRow>}
            </PreferenceGroup>
            <AccountEmail account={account.account} />
          </div>
        )}
      </>
    ),
    sync: (
      <PreferenceGroup title={t('Sync')}>
        <PreferenceRow label={t('Status')}>
          <span data-testid="settings-sync">{ws.rt.lastError || (ws.rt.lastSyncAt ? t('Synced') : t('Connecting'))}</span>
        </PreferenceRow>
        <PreferenceRow label={t('Sync')}>
          <button type="button" className="ds-btn ds-btn--sm" onClick={() => ws.rt.retry()}>{t('Sync now')}</button>
        </PreferenceRow>
      </PreferenceGroup>
    ),
    connections: <AIConnectionsSettings />,
    ...(account?.account.admin ? { admin: <><InviteCodesAdmin /><WaitlistAdmin /></> } : {}),
    shortcuts: <ShortcutsSettings />,
    about: <About />,
  }

  return (
    <div data-testid="settings">
      <SettingsWorkspace
        embedded
        panelHost={host}
        onLeave={onLeave}
        activeCategory={SETTINGS_TABS.find(tab => tab.id === initialTab)?.id ?? 'appearance'}
        onCategoryChange={onTabChange}
        onReset={reset}
        editorExtras={<EditorExtras />}
        showAdmin={!!account?.account.admin}
        panels={panels}
        context={category => {
          const section = SETTINGS_TABS.find(tab => tab.id === category)
          return section ? <aside className="prefs-preview prefs-context"><h3>{t(section.title)}</h3><p>{t(section.hint)}</p></aside> : null
        }}
      />
    </div>
  )
}
