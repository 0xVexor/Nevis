import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAppRuntime, usePlatformCapabilities } from '../bootstrap/detectRuntime'
import { Icon } from '../ds'
import { t } from '../i18n'
import { useInstall } from './InstallProvider'

function isEditableElement(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.closest('.home-note-editor')) return false
  return Boolean(el.closest('input, textarea, select, [contenteditable="true"], .ProseMirror'))
}

function hasBlockingOverlay(): boolean {
  return Boolean(
    document.querySelector(
      '[role="dialog"][aria-modal="true"]:not([data-testid="install-sheet"]), .ds-modal-backdrop, .ios-sheet-backdrop, .lightbox, .drawing-modal, .palette-overlay',
    ),
  )
}

/**
 * Single root-level, non-blocking installation invitation for mobile and tablet Web browsers.
 * Mounted once at the Web root so it is available before login, on workspace selection,
 * and inside the authenticated Web app, while auto-hiding during sensitive auth flows,
 * public share links, typing, and modal overlays.
 * Never mounts inside installed PWA or Tauri.
 */
export function InstallBanner({ suppressed = false }: { suppressed?: boolean }) {
  const runtime = useAppRuntime()
  const platform = usePlatformCapabilities()
  const { shouldShowInvitation, prompting, sheetOpen, triggerInstall, dismissInvitation } = useInstall()
  const [settled, setSettled] = useState(false)
  const [typing, setTyping] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const bannerRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (runtime !== 'web') return
    const timer = window.setTimeout(() => setSettled(true), 900)
    return () => window.clearTimeout(timer)
  }, [runtime])

  useEffect(() => {
    if (runtime !== 'web') return
    const syncFocus = () => setTyping(isEditableElement(document.activeElement))
    const syncModal = () => setModalOpen(hasBlockingOverlay())
    const syncAll = () => { syncFocus(); syncModal() }
    syncAll()
    document.addEventListener('focusin', syncAll, true)
    document.addEventListener('focusout', syncAll, true)
    document.addEventListener('pointerup', syncAll, true)
    window.addEventListener('keydown', syncAll, true)
    window.addEventListener('hashchange', syncAll)
    // Observe direct portal additions/removals on document.body (lightweight: subtree = false).
    const obs = new MutationObserver(syncAll)
    obs.observe(document.body, { childList: true, subtree: false })
    return () => {
      document.removeEventListener('focusin', syncAll, true)
      document.removeEventListener('focusout', syncAll, true)
      document.removeEventListener('pointerup', syncAll, true)
      window.removeEventListener('keydown', syncAll, true)
      window.removeEventListener('hashchange', syncAll)
      obs.disconnect()
    }
  }, [runtime, suppressed])

  const visible = runtime === 'web' && shouldShowInvitation && settled && !suppressed && !sheetOpen && !typing && !modalOpen

  useEffect(() => {
    const root = document.documentElement
    if (!visible) {
      root.removeAttribute('data-install-banner')
      root.style.removeProperty('--nevis-install-banner-h')
      return
    }
    const syncHeight = () => {
      const h = bannerRef.current?.offsetHeight
      if (h) root.style.setProperty('--nevis-install-banner-h', `${h}px`)
    }
    root.setAttribute('data-install-banner', 'open')
    syncHeight()
    const ro = typeof ResizeObserver !== 'undefined' && bannerRef.current
      ? new ResizeObserver(syncHeight)
      : null
    if (ro && bannerRef.current) ro.observe(bannerRef.current)
    return () => {
      ro?.disconnect()
      root.removeAttribute('data-install-banner')
      root.style.removeProperty('--nevis-install-banner-h')
    }
  }, [visible])

  if (!visible) {
    return null
  }

  const title = platform.isTablet ? t('Install Nevis on your tablet') : t('Install Nevis on your phone')

  return createPortal(
    <aside ref={bannerRef} className="nevis-install-banner" role="region" aria-label={title} data-testid="install-banner">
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
          disabled={prompting}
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
