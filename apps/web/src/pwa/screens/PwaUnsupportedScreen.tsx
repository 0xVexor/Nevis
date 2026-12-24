import { Button, Icon } from '../../ds'
import { t } from '../../i18n'
import type { PwaUnsupportedKind } from '../featurePolicy'

/**
 * Graceful, iOS-styled fallback when an installed PWA user follows a direct link
 * or bookmark to a Board or Database. Preserves underlying document data without
 * loading unsupported editors or triggering redirect loops.
 */
export function PwaUnsupportedScreen({
  kind,
  title,
  onBack,
  onHome,
}: {
  kind: PwaUnsupportedKind
  title?: string
  onBack: () => void
  onHome: () => void
}) {
  const isBoard = kind === 'board' || kind === 'boards-index'
  const icon = isBoard ? 'pencil' : 'database'
  const heading = isBoard
    ? t('Boards are available on web and desktop')
    : t('Databases are available on web and desktop')

  return (
    <div className="ios-unsupported-screen" data-testid="pwa-unsupported" data-unsupported-kind={kind}>
      <div className="ios-empty-card" role="status">
        <span className="ios-empty-ic" aria-hidden="true">
          <Icon name={icon} size={26} />
        </span>
        {title && <small className="ios-unsupported-title" dir="auto">{title}</small>}
        <b>{heading}</b>
        <p>{t('Your data is safe and stays synced. Open Nevis in a browser or desktop app to view or edit it.')}</p>
        <div className="ios-unsupported-acts">
          <Button variant="primary" size="sm" data-testid="pwa-unsupported-home" onClick={onHome}>
            {t('Back to Home')}
          </Button>
          <Button variant="ghost" size="sm" data-testid="pwa-unsupported-back" onClick={onBack}>
            {t('Back')}
          </Button>
        </div>
      </div>
    </div>
  )
}
