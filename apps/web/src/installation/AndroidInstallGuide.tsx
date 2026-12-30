import { useState } from 'react'
import { Icon } from '../ds'
import { t } from '../i18n'
import type { InstallGuideKind } from './useInstallPrompt'

export function AndroidInstallGuide({
  kind,
  onDone,
}: {
  kind: Extract<InstallGuideKind, 'android-chrome' | 'android-firefox' | 'android-samsung' | 'android-inapp'>
  onDone: () => void
}) {
  const [copied, setCopied] = useState(false)

  const copyCurrentUrl = () => {
    void navigator.clipboard?.writeText(window.location.origin + '/').then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    }).catch(() => undefined)
  }

  if (kind === 'android-inapp') {
    return (
      <div className="nevis-install-guide" data-testid="android-inapp-guide">
        <div className="nevis-install-hero">
          <img src="/icon-192.png" alt="Nevis" className="nevis-install-icon nevis-install-icon--lg" width={56} height={56} />
          <div>
            <h3>{t('Open in Chrome to install')}</h3>
            <p>{t('This in-app browser cannot install web apps directly. Open Nevis in Chrome or another supported browser to install it on your home screen.')}</p>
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

  const menuStep =
    kind === 'android-samsung'
      ? t('Open the Samsung Internet menu (☰).')
      : kind === 'android-firefox'
        ? t('Open the Firefox menu (⋮).')
        : t('Open the browser menu (⋮ or ⋯).')

  const installStep =
    kind === 'android-samsung'
      ? t('Tap “Add page to” and choose “Home screen”.')
      : kind === 'android-firefox'
        ? t('Tap “Install” or “Add app to Home screen”.')
        : t('Tap “Install app” or “Add to Home screen”.')

  return (
    <div className="nevis-install-guide" data-testid="android-install-guide" data-android-browser={kind}>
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
            <strong>{menuStep}</strong>
          </div>
        </li>
        <li>
          <span className="nevis-install-step-ic" aria-hidden="true">
            <Icon name="download" size={18} />
          </span>
          <div className="nevis-install-step-copy">
            <strong>{installStep}</strong>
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
