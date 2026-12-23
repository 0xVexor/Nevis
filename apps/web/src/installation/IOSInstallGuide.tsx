import { useState } from 'react'
import { Icon } from '../ds'
import { t } from '../i18n'
import type { InstallGuideKind } from './useInstallPrompt'

export function IOSInstallGuide({ kind, onDone }: { kind: Extract<InstallGuideKind, 'ios-safari' | 'ios-other' | 'ios-inapp'>; onDone: () => void }) {
  const [copied, setCopied] = useState(false)

  const copyCurrentUrl = () => {
    void navigator.clipboard?.writeText(window.location.origin + '/').then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    }).catch(() => undefined)
  }

  if (kind === 'ios-inapp') {
    return (
      <div className="nevis-install-guide" data-testid="ios-inapp-guide">
        <div className="nevis-install-hero">
          <img src="/icon-192.png" alt="Nevis" className="nevis-install-icon nevis-install-icon--lg" width={56} height={56} />
          <div>
            <h3>{t('Open in Safari to install')}</h3>
            <p>{t('On iPhone and iPad, installing Nevis works best from Safari. Copy this link or use the browser menu to open it in Safari, then tap Share → Add to Home Screen.')}</p>
          </div>
        </div>
        <div className="nevis-install-guide-foot">
          <button type="button" className="nevis-install-primary" onClick={copyCurrentUrl}>
            <Icon name={copied ? 'check' : 'copy'} size={16} />
            <span>{copied ? t('Link copied') : t('Copy link')}</span>
          </button>
          <button type="button" className="nevis-install-secondary" onClick={onDone}>
            {t('Got it')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="nevis-install-guide" data-testid="ios-install-guide">
      <div className="nevis-install-hero">
        <img src="/icon-192.png" alt="Nevis" className="nevis-install-icon nevis-install-icon--lg" width={56} height={56} />
        <div>
          <h3>{t('Add Nevis to your Home Screen')}</h3>
          <p>{t('Get faster access to your notes and keep working even offline.')}</p>
        </div>
      </div>
      <ol className="nevis-install-steps">
        <li>
          <span className="nevis-install-step-ic" aria-hidden="true">
            <Icon name="share" size={18} />
          </span>
          <div className="nevis-install-step-copy">
            <strong>{t('Tap the Share button in Safari.')}</strong>
            <small>{t('Safari toolbar tip')}</small>
          </div>
        </li>
        <li>
          <span className="nevis-install-step-ic" aria-hidden="true">
            <Icon name="plus" size={18} />
          </span>
          <div className="nevis-install-step-copy">
            <strong>{t('Scroll and choose “Add to Home Screen”.')}</strong>
          </div>
        </li>
        <li>
          <span className="nevis-install-step-ic" aria-hidden="true">
            <Icon name="check-circle" size={18} />
          </span>
          <div className="nevis-install-step-copy">
            <strong>{t('If shown, turn on “Open as Web App”.')}</strong>
          </div>
        </li>
        <li>
          <span className="nevis-install-step-ic" aria-hidden="true">
            <Icon name="check" size={18} />
          </span>
          <div className="nevis-install-step-copy">
            <strong>{t('Tap “Add” in the top corner.')}</strong>
          </div>
        </li>
      </ol>
      {kind === 'ios-other' && (
        <p className="nevis-install-note">{t('On iPhone and iPad, installing Nevis works best from Safari. Copy this link or use the browser menu to open it in Safari, then tap Share → Add to Home Screen.')}</p>
      )}
      <div className="nevis-install-guide-foot">
        <button type="button" className="nevis-install-primary" onClick={onDone}>
          {t('Got it')}
        </button>
      </div>
    </div>
  )
}
