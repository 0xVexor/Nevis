import { useState } from 'react'
import { t } from '../../i18n'
import { MobileSettings } from '../../settings/MobileSettings'
import { useSettingsController } from '../../shared/hooks/useSettingsController'
import type { Workspace } from '../../workspace'
import { PwaConfirmSheet } from '../design-system'

export function PwaSettings({
  ws,
  onWorkspaces,
}: {
  ws: Workspace
  onWorkspaces?: () => void
}) {
  const { synced, account, files, doReset, saveExport, pickMarkdownImport } = useSettingsController(ws)
  const [confirmReset, setConfirmReset] = useState(false)

  return (
    <>
      <MobileSettings
        ws={ws}
        calendar={synced.calendar}
        account={account}
        pendingFiles={files.pending}
        onSaveExport={kind => void saveExport(kind)}
        onImportMarkdown={pickMarkdownImport}
        onWorkspaces={onWorkspaces}
        onReset={() => setConfirmReset(true)}
      />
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
