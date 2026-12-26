import { useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useAppRuntime } from '../bootstrap/detectRuntime'
import { Icon } from '../ds'
import { t } from '../i18n'
import { AndroidInstallGuide } from './AndroidInstallGuide'
import { useInstall } from './InstallProvider'
import { IOSInstallGuide } from './IOSInstallGuide'
import { useModalDialogFocus } from './useModalDialogFocus'

/** Instructional bottom sheet (phones) / modal card (tablets & desktop) for manual PWA installation. */
export function InstallSheet() {
  const runtime = useAppRuntime()
  const { sheetOpen, guideKind, closeGuide, sheetReturnFocusRef } = useInstall()
  const backdropRef = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const closeBtnRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const active = runtime === 'web' && sheetOpen && guideKind !== 'none'

  useModalDialogFocus({
    active,
    containerRef: sheetRef,
    portalRootRef: backdropRef,
    initialFocusRef: closeBtnRef,
    returnFocusRef: sheetReturnFocusRef,
    dismissible: true,
    onDismiss: closeGuide,
  })

  if (!active) return null

  return createPortal(
    <div ref={backdropRef} className="nevis-install-backdrop" role="presentation" onClick={closeGuide}>
      <div
        ref={sheetRef}
        tabIndex={-1}
        className="nevis-install-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="install-sheet"
        onClick={e => e.stopPropagation()}
      >
        <div className="nevis-install-grabber" aria-hidden="true" />
        <header className="nevis-install-sheet-head">
          <h2 id={titleId}>{t('How to install Nevis')}</h2>
          <button ref={closeBtnRef} type="button" className="nevis-install-x" aria-label={t('Close')} onClick={closeGuide}>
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
