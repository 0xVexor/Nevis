import { Icon } from '../ds'
import { t } from '../i18n'

export function AndroidInstallGuide({ onDone }: { onDone: () => void }) {
  return (
    <div className="nevis-install-guide" data-testid="android-install-guide">
      <div className="nevis-install-hero">
        <img src="/icon-192.png" alt="Nevis" className="nevis-install-icon nevis-install-icon--lg" width={56} height={56} />
        <div>
          <h3>{t('Install Nevis')}</h3>
          <p>{t('Get faster access to your notes and keep working even offline.')}</p>
        </div>
      </div>
      <ol className="nevis-install-steps">
        <li>
          <span className="nevis-install-step-ic" aria-hidden="true">
            <Icon name="more-vertical" size={18} />
          </span>
          <div className="nevis-install-step-copy">
            <strong>{t('Open the browser menu (⋮ or ⋯).')}</strong>
          </div>
        </li>
        <li>
          <span className="nevis-install-step-ic" aria-hidden="true">
            <Icon name="download" size={18} />
          </span>
          <div className="nevis-install-step-copy">
            <strong>{t('Tap “Install app” or “Add to Home screen”.')}</strong>
          </div>
        </li>
        <li>
          <span className="nevis-install-step-ic" aria-hidden="true">
            <Icon name="check" size={18} />
          </span>
          <div className="nevis-install-step-copy">
            <strong>{t('Confirm installation to add Nevis to your home screen.')}</strong>
          </div>
        </li>
      </ol>
      <p className="nevis-install-note">{t('Note: Your browser may require opening the menu manually if the install prompt was previously dismissed.')}</p>
      <div className="nevis-install-guide-foot">
        <button type="button" className="nevis-install-primary" onClick={onDone}>
          {t('Got it')}
        </button>
      </div>
    </div>
  )
}
