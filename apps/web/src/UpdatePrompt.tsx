// "A new version of Nevis is ready": shown when the service worker has downloaded a new version (src/pwa.ts). It stays until the person
// chooses: an update reloads the page, so it must never happen by itself in the middle of typing.
import { Button } from './ds'
import { t } from './i18n'
import { applyUpdate, dismissUpdate, useUpdateReady } from './pwa'

export function UpdatePrompt() {
  const ready = useUpdateReady()
  if (!ready) return null
  return (
    <div className="ds-toast ds-toast--app pwa-update" role="status" data-testid="pwa-update">
      <span dir="auto">{t('A new version of Nevis is ready.')}</span>
      <Button size="sm" variant="primary" onClick={applyUpdate}>{t('Update')}</Button>
      <Button size="sm" variant="ghost" onClick={dismissUpdate}>{t('Later')}</Button>
    </div>
  )
}
