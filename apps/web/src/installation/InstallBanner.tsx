import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAppRuntime, usePlatformCapabilities } from '../bootstrap/detectRuntime'
import { Icon } from '../ds'
import { t } from '../i18n'
import { useInstall } from './InstallProvider'

function isEditableElement(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  // Do not treat the passive Home scratchpad auto-focus as active typing;
  // hide during real input/textarea/select focus or document editor typing.
  if (el.closest('.home-note-editor')) return false
  return Boolean(el.closest('input, textarea, select, [contenteditable="true"], .ProseMirror'))
}

function hasBlockingOverlay(): boolean {
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"], .ds-modal-backdrop, .ios-sheet-backdrop, .lightbox, .drawing-modal'))
}

/**
 * Non-blocking installation invitation for mobile and tablet Web browsers.
 * Never mounts inside installed PWA, Tauri, or native iOS.
 * Auto-hides during typing, authentication, public shares, and modal dialogs.
 */
export function InstallBanner({ suppressed = false }: { suppressed?: boolean }) {
  const runtime = useAppRuntime()
  const platform = usePlatformCapabilities()
  const { shouldShowInvitation, sheetOpen, triggerInstall, dismissInvitation } = useInstall()
  const [settled, setSettled] = useState(false)
  const [typing, setTyping] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)

  useEffect(() => {
    if (runtime !== 'web') return
    const timer = window.setTimeout(() => setSettled(true), 1200)
    return () => window.clearTimeout(timer)
  }, [runtime])

  useEffect(() => {
    if (runtime !== 'web') return
    const syncFocus = () => setTyping(isEditableElement(document.activeElement))
    const syncModal = () => setModalOpen(hasBlockingOverlay())
    syncFocus()
    syncModal()
    document.addEventListener('focusin', syncFocus, true)
    document.addEventListener('focusout', syncFocus, true)
    const obs = new MutationObserver(syncModal)
    obs.observe(document.body, { childList: true, subtree: false })
    return () => {
      document.removeEventListener('focusin', syncFocus, true)
      document.removeEventListener('focusout', syncFocus, true)
      obs.disconnect()
    }
  }, [runtime])

  if (runtime !== 'web' || !shouldShowInvitation || !settled || suppressed || sheetOpen || typing || modalOpen) {
    return null
  }

  const title = platform.isTablet ? t('Install Nevis on your tablet') : t('Install Nevis on your phone')

  return createPortal(
    <aside className="nevis-install-banner" role="region" aria-label={title} data-testid="install-banner">
      <div className="nevis-install-banner-top">
        <img src="/icon-192.png" alt="Nevis" className="nevis-install-icon" width={44} height={44} />
        <div className="nevis-install-copy">
          <strong className="nevis-install-title">{title}</strong>
          <p className="nevis-install-desc">{t('Get faster access to your notes and keep working even offline.')}</p>
        </div>
        <button
          type="button"
          className="nevis-install-x"
          aria-label={t('Close')}
          onClick={dismissInvitation}
        >
          <Icon name="x" size={16} />
        </button>
      </div>
      <div className="nevis-install-actions">
        <button
          type="button"
          className="nevis-install-primary"
          data-testid="install-banner-cta"
          onClick={() => void triggerInstall()}
        >
          <Icon name="download" size={16} />
          <span>{t('Install Nevis')}</span>
        </button>
        <button
          type="button"
          className="nevis-install-secondary"
          data-testid="install-banner-dismiss"
          onClick={dismissInvitation}
        >
          {t('Not now')}
        </button>
      </div>
    </aside>,
    document.body,
  )
}
