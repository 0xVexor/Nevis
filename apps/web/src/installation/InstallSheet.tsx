import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useAppRuntime } from '../bootstrap/detectRuntime'
import { Icon } from '../ds'
import { t } from '../i18n'
import { AndroidInstallGuide } from './AndroidInstallGuide'
import { useInstall } from './InstallProvider'
import { IOSInstallGuide } from './IOSInstallGuide'

/** Instructional bottom sheet (phones) / modal card (tablets & desktop) for manual PWA installation. */
export function InstallSheet() {
  const runtime = useAppRuntime()
  const { sheetOpen, guideKind, closeGuide } = useInstall()

  useEffect(() => {
    if (!sheetOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeGuide()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sheetOpen, closeGuide])

  if (runtime !== 'web' || !sheetOpen || guideKind === 'none') return null

  return createPortal(
    <div className="nevis-install-backdrop" role="presentation" onClick={closeGuide}>
      <div
        className="nevis-install-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={t('How to install Nevis')}
        data-testid="install-sheet"
        onClick={e => e.stopPropagation()}
      >
        <div className="nevis-install-grabber" aria-hidden="true" />
        <header className="nevis-install-sheet-head">
          <h2>{t('How to install Nevis')}</h2>
          <button type="button" className="nevis-install-x" aria-label={t('Close')} onClick={closeGuide}>
            <Icon name="x" size={16} />
          </button>
        </header>
        <div className="nevis-install-sheet-body">
          {guideKind === 'ios-safari' || guideKind === 'ios-other' || guideKind === 'ios-inapp' ? (
            <IOSInstallGuide kind={guideKind} onDone={closeGuide} />
          ) : (
            <AndroidInstallGuide kind={guideKind} onDone={closeGuide} />
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
