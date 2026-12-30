import { useEffect, useState } from 'react'
import { FONTS, useSettings } from '../../deviceSettings'
import { t } from '../../i18n'
import { go } from '../../router'
import { useSettingsController } from '../../shared/hooks/useSettingsController'
import type { Workspace } from '../../workspace'
import { PwaConfirmSheet } from '../design-system'
import { PwaSettingsAdmin } from './settings/PwaSettingsAdmin'
import {
  PwaSettingsAppearance,
  PwaSettingsData,
  PwaSettingsEditor,
  PwaSettingsLanguage,
  PwaSettingsSync,
} from './settings/PwaSettingsDetails'
import { PwaSettingsMcp } from './settings/PwaSettingsMcp'
import {
  SettingsAccountSummary,
  SettingsDivider,
  SettingsGroup,
  SettingsNavigationRow,
} from './settings/PwaSettingsPrimitives'
import { resolvePwaSettingsSection, type PwaSettingsSection } from './settings/settingsRoutes'

export function PwaSettings({
  ws,
  tab,
  workspaceName,
  online = true,
  syncing = false,
  onWorkspaces,
}: {
  ws: Workspace
  tab?: string
  workspaceName?: string
  online?: boolean
  syncing?: boolean
  onWorkspaces?: () => void
}) {
  const settings = useSettings()
  const { synced, account, files, doReset, saveExport, pickMarkdownImport } = useSettingsController(ws)
  const [confirmReset, setConfirmReset] = useState(false)

  const isAdmin = Boolean(account?.account.admin)
  const activeSection = resolvePwaSettingsSection(tab, isAdmin)

  // If an unauthorized user deep-links to #/settings/admin once account info is known,
  // safely normalize the hash back to the main Settings directory.
  useEffect(() => {
    if (tab?.trim().toLowerCase() === 'admin' && account !== null && !isAdmin) {
      location.replace('#/settings')
    }
  }, [tab, account, isAdmin])

  const openSection = (section: PwaSettingsSection) => {
    go({ name: 'settings', tab: section })
  }

  const themeLabel = settings.theme === 'dark' ? t('Dark') : settings.theme === 'light' ? t('Light') : t('System')
  const langLabel = settings.lang === 'fa' ? 'فارسی' : 'English'
  const fontObj = FONTS.find(f => f.id === settings.font)
  const fontShort = (fontObj?.label ?? settings.font).replace(/\s*\([^)]*\)\s*$/, '')
  const editorSummary = `${fontShort} · ${settings.fontSize} px`

  const syncTone: 'ok' | 'syncing' | 'offline' | 'error' = ws.rt.lastError
    ? 'error'
    : !online
      ? 'offline'
      : syncing
        ? 'syncing'
        : ws.rt.lastSyncAt
          ? 'ok'
          : 'syncing'

  const syncLabel = ws.rt.lastError
    ? t('Sync error')
    : !online
      ? t('Offline')
      : syncing
        ? t('Connecting')
        : ws.rt.lastSyncAt
          ? t('Synced')
          : t('Connecting')

  if (activeSection) {
    return (
      <div className="ios-set-screen ios-set-detail" data-testid="settings" data-settings-section={activeSection}>
        {activeSection === 'appearance' && <PwaSettingsAppearance />}
        {activeSection === 'editor' && <PwaSettingsEditor />}
        {activeSection === 'language' && <PwaSettingsLanguage ws={ws} calendar={synced.calendar} />}
        {activeSection === 'sync' && (
          <PwaSettingsSync
            ws={ws}
            account={account}
            pendingFiles={files.pending}
            online={online}
            onWorkspaces={onWorkspaces}
          />
        )}
        {activeSection === 'data' && (
          <PwaSettingsData
            onSaveExport={kind => void saveExport(kind)}
            onImportMarkdown={pickMarkdownImport}
            onWorkspaces={onWorkspaces}
          />
        )}
        {activeSection === 'connections' && <PwaSettingsMcp />}
        {activeSection === 'admin' && isAdmin && <PwaSettingsAdmin />}
      </div>
    )
  }

  return (
    <>
      <div className="ios-set-screen ios-set-directory" data-testid="settings" data-settings-section="index">
        <SettingsGroup title={t('Account & workspace')}>
          <SettingsAccountSummary
            username={account?.account.username}
            email={account?.account.email}
            workspaceName={workspaceName || t('Notes')}
            statusLabel={syncLabel}
            statusTone={syncTone}
          />
          {onWorkspaces && (
            <>
              <SettingsDivider />
              <SettingsNavigationRow
                icon="layers"
                title={t('Workspaces')}
                value={workspaceName || t('Notes')}
                testId="settings-nav-workspaces"
                onClick={onWorkspaces}
              />
            </>
          )}
        </SettingsGroup>

        <SettingsGroup title={t('Personalization')}>
          <SettingsNavigationRow
            icon="palette"
            title={t('Appearance')}
            value={themeLabel}
            testId="settings-nav-appearance"
            onClick={() => openSection('appearance')}
          />
          <SettingsDivider />
          <SettingsNavigationRow
            icon="type"
            title={t('Editor & typography')}
            value={editorSummary}
            testId="settings-nav-editor"
            onClick={() => openSection('editor')}
          />
          <SettingsDivider />
          <SettingsNavigationRow
            icon="globe"
            title={t('Language & layout')}
            value={langLabel}
            testId="settings-nav-language"
            onClick={() => openSection('language')}
          />
        </SettingsGroup>

        <SettingsGroup title={t('Workspace & data')}>
          <SettingsNavigationRow
            icon={online ? 'cloud' : 'cloud-off'}
            title={t('Sync & storage')}
            value={syncLabel}
            testId="settings-nav-sync"
            onClick={() => openSection('sync')}
          />
          <SettingsDivider />
          <SettingsNavigationRow
            icon="download"
            title={t('Data & backup')}
            value={files.pending > 0 ? String(files.pending) : undefined}
            testId="settings-nav-data"
            onClick={() => openSection('data')}
          />
        </SettingsGroup>

        <SettingsGroup title={t('Integrations')}>
          <SettingsNavigationRow
            icon="sparkles"
            title={t('AI & MCP')}
            value="MCP"
            testId="settings-nav-connections"
            onClick={() => openSection('connections')}
          />
        </SettingsGroup>

        {isAdmin && (
          <SettingsGroup title={t('Administration')}>
            <SettingsNavigationRow
              icon="users"
              title={t('Invitations & waitlist')}
              testId="settings-nav-admin"
              onClick={() => openSection('admin')}
            />
          </SettingsGroup>
        )}

        <SettingsGroup title={t('Advanced')}>
          <SettingsNavigationRow
            icon="refresh"
            title={t('Reset all')}
            danger
            testId="settings-nav-reset"
            onClick={() => setConfirmReset(true)}
          />
        </SettingsGroup>
      </div>

      <PwaConfirmSheet
        open={confirmReset}
        title={t('Reset all')}
        message={t('Reset all settings to their defaults? Language and direction stay as they are.')}
        confirmLabel={t('Reset all')}
        onConfirm={doReset}
        onClose={() => setConfirmReset(false)}
      />
    </>
  )
}
