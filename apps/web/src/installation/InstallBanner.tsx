import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAppRuntime, usePlatformCapabilities } from '../bootstrap/detectRuntime'
import { Icon } from '../ds'
import { t } from '../i18n'
import { BrandMark } from '../shell/BrandMark'
import { useInstall } from './InstallProvider'
import { useModalDialogFocus } from './useModalDialogFocus'

function hasBlockingOverlay(): boolean {
  return Boolean(
    document.querySelector(
      '[role="dialog"][aria-modal="true"]:not([data-testid="install-sheet"]):not([data-testid="install-banner"]), .ds-modal-backdrop, .ios-sheet-backdrop, .lightbox, .drawing-modal, .palette-overlay',
    ),
  )
}

/**
 * Full-screen mobile/tablet Browser Web installation experience.
 * Shown immediately on initial mobile/tablet browser visits when installation
 * eligibility is known (preventing a flash of the full Web UI behind it), while
 * always providing a clear "Continue in browser" action backed by the 7-day cooldown.
 * Suppressed inside installed PWA, Tauri, desktop browsers, public shares, and sensitive auth flows.
 */
export function InstallBanner({ suppressed = false }: { suppressed?: boolean }) {
  const runtime = useAppRuntime()
  const platform = usePlatformCapabilities()
  const { shouldShowInvitation, prompting, triggerInstall, dismissInvitation } = useInstall()
  const [modalOpen, setModalOpen] = useState(false)
  const dialogRef = useRef<HTMLElement>(null)
  const ctaRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const descId = useId()

  useEffect(() => {
    if (runtime !== 'web') return
    const syncModal = () => setModalOpen(hasBlockingOverlay())
    syncModal()
    window.addEventListener('hashchange', syncModal)
    const obs = new MutationObserver(syncModal)
    obs.observe(document.body, { childList: true, subtree: false })
    return () => {
      window.removeEventListener('hashchange', syncModal)
      obs.disconnect()
    }
  }, [runtime, suppressed])

  const visible = runtime === 'web' && shouldShowInvitation && !suppressed && !modalOpen

  useModalDialogFocus({
    active: visible,
    containerRef: dialogRef,
    portalRootRef: dialogRef,
    initialFocusRef: ctaRef,
    dismissible: !prompting,
    onDismiss: dismissInvitation,
  })

  useEffect(() => {
    const root = document.documentElement
    if (!visible) {
      root.removeAttribute('data-install-banner')
      return
    }
    root.setAttribute('data-install-banner', 'open')
    return () => {
      root.removeAttribute('data-install-banner')
    }
  }, [visible])

  if (!visible) {
    return null
  }

  const title = platform.isTablet ? t('Install Nevis on your tablet') : t('Install Nevis on your phone')

  return createPortal(
    <section
      ref={dialogRef}
      tabIndex={-1}
      className="nevis-install-screen"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      data-testid="install-banner"
      data-install-fullscreen="true"
    >
      <div className="nevis-install-screen-inner">
        <header className="nevis-install-screen-brand">
          <span className="nevis-install-brand-pill">
            <BrandMark size={18} />
            <span className="brand" dir="ltr">Nevis<span className="brand-dot">.</span></span>
          </span>
        </header>

        <div className="nevis-install-screen-body">
          <div className="nevis-install-app-icon-wrap" aria-hidden="true">
            <img src="/icon-192.png" alt="Nevis" className="nevis-install-app-icon" width={84} height={84} />
          </div>

          <div className="nevis-install-screen-copy">
            <h1 id={titleId} className="nevis-install-screen-title">{title}</h1>
            <p id={descId} className="nevis-install-screen-desc">
              {t('Add Nevis to your home screen for faster access to your notes and offline use.')}
            </p>
          </div>

          <ul className="nevis-install-benefits" aria-label={t('App installation')}>
            <li>
              <span className="nevis-install-benefit-ic" aria-hidden="true"><Icon name="home" size={18} /></span>
              <span>{t('Instant access from your Home Screen')}</span>
            </li>
            <li>
              <span className="nevis-install-benefit-ic" aria-hidden="true"><Icon name="cloud-off" size={18} /></span>
              <span>{t('Offline writing with automatic sync')}</span>
            </li>
            <li>
              <span className="nevis-install-benefit-ic" aria-hidden="true"><Icon name="sparkles" size={18} /></span>
              <span>{t('Dedicated full-screen app experience')}</span>
            </li>
          </ul>
        </div>

        <footer className="nevis-install-screen-actions">
          <button
            ref={ctaRef}
            type="button"
            className="nevis-install-primary nevis-install-primary--lg"
            data-testid="install-banner-cta"
            disabled={prompting}
            onClick={e => void triggerInstall(e.currentTarget)}
          >
            <Icon name="download" size={18} />
            <span>{t('Install Nevis')}</span>
          </button>
          <button
            type="button"
            className="nevis-install-secondary nevis-install-secondary--lg"
            data-testid="install-banner-dismiss"
            onClick={dismissInvitation}
          >
            {t('Continue in browser')}
          </button>
        </footer>
      </div>
    </section>,
    document.body,
  )
}
