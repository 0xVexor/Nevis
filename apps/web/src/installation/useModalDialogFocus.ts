import { useLayoutEffect, useRef, type RefObject } from 'react'

interface ModalEntry {
  id: symbol
  container: HTMLElement
  portalRoot: HTMLElement
}

interface SavedElementState {
  inert: boolean
  ariaHidden: string | null
}

const SKIP_SIBLING_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE', 'NOSCRIPT', 'META'])

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable=""]',
  '[contenteditable="true"]',
].join(', ')

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])

const modalStack: ModalEntry[] = []
const savedSiblingStates = new Map<HTMLElement, SavedElementState>()
let savedScrollOverflow: { html: string; body: string } | null = null
let bodyChildObserver: MutationObserver | null = null

function isTopModal(id: symbol): boolean {
  return modalStack.length > 0 && modalStack[modalStack.length - 1]!.id === id
}

function isTextEntryElement(el: HTMLElement): boolean {
  if (el instanceof HTMLTextAreaElement) return true
  if (el.isContentEditable) return true
  if (el instanceof HTMLInputElement) {
    const type = (el.type || 'text').toLowerCase()
    return !NON_TEXT_INPUT_TYPES.has(type)
  }
  return false
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(el => {
    if (el.hasAttribute('hidden') || el.closest('[inert], [hidden]')) return false
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') return false
    return el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0
  })
}

function focusDialogInitial(container: HTMLElement, preferred?: HTMLElement | null): void {
  const focusables = getFocusableElements(container)
  const target = preferred && focusables.includes(preferred) ? preferred : (focusables[0] ?? container)
  target.focus({ preventScroll: true })
}

function restoreElementState(el: HTMLElement, prev: SavedElementState): void {
  el.inert = prev.inert
  if (prev.ariaHidden === null) {
    el.removeAttribute('aria-hidden')
  } else {
    el.setAttribute('aria-hidden', prev.ariaHidden)
  }
}

function syncBackgroundIsolation(): void {
  if (typeof document === 'undefined' || !document.body) return

  if (modalStack.length === 0) {
    if (bodyChildObserver) {
      bodyChildObserver.disconnect()
      bodyChildObserver = null
    }
    for (const [el, prev] of savedSiblingStates) {
      if (el.isConnected) restoreElementState(el, prev)
    }
    savedSiblingStates.clear()
    if (savedScrollOverflow) {
      document.documentElement.style.overflow = savedScrollOverflow.html
      document.body.style.overflow = savedScrollOverflow.body
      savedScrollOverflow = null
    }
    return
  }

  const top = modalStack[modalStack.length - 1]!

  if (!savedScrollOverflow) {
    savedScrollOverflow = {
      html: document.documentElement.style.overflow,
      body: document.body.style.overflow,
    }
    document.documentElement.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'
  }

  for (const el of savedSiblingStates.keys()) {
    if (!el.isConnected) savedSiblingStates.delete(el)
  }

  for (const child of Array.from(document.body.children)) {
    if (!(child instanceof HTMLElement) || SKIP_SIBLING_TAGS.has(child.tagName)) continue
    if (child === top.portalRoot) {
      const prev = savedSiblingStates.get(child)
      if (prev) {
        restoreElementState(child, prev)
        savedSiblingStates.delete(child)
      } else if (child.inert) {
        child.inert = false
      }
    } else {
      if (!savedSiblingStates.has(child)) {
        savedSiblingStates.set(child, {
          inert: child.inert,
          ariaHidden: child.getAttribute('aria-hidden'),
        })
      }
      if (!child.inert) child.inert = true
      if (child.getAttribute('aria-hidden') !== 'true') {
        child.setAttribute('aria-hidden', 'true')
      }
    }
  }

  if (!bodyChildObserver) {
    bodyChildObserver = new MutationObserver(() => {
      if (modalStack.length > 0) syncBackgroundIsolation()
    })
    bodyChildObserver.observe(document.body, { childList: true })
  }
}

export interface UseModalDialogFocusOptions {
  active: boolean
  containerRef: RefObject<HTMLElement | null>
  portalRootRef: RefObject<HTMLElement | null>
  initialFocusRef?: RefObject<HTMLElement | null>
  returnFocusRef?: RefObject<HTMLElement | null>
  dismissible?: boolean
  onDismiss?: () => void
}

/**
 * Standards-based modal dialog focus trap and background `inert` isolation.
 * Supports nested dialogs via a stack, restores prior sibling `inert`/`aria-hidden`
 * and scroll lock states on cleanup (including React StrictMode), and avoids
 * restoring focus to text-entry inputs so mobile keyboards do not open unexpectedly.
 */
export function useModalDialogFocus({
  active,
  containerRef,
  portalRootRef,
  initialFocusRef,
  returnFocusRef,
  dismissible = true,
  onDismiss,
}: UseModalDialogFocusOptions): void {
  const dismissibleRef = useRef(dismissible)
  dismissibleRef.current = dismissible
  const onDismissRef = useRef(onDismiss)
  onDismissRef.current = onDismiss

  useLayoutEffect(() => {
    if (!active) return
    const container = containerRef.current
    const portalRoot = portalRootRef.current
    if (!container || !portalRoot) return

    const id = Symbol('install-modal')
    const capturedActive = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const explicitReturn = returnFocusRef?.current ?? null
    const previousFocus =
      explicitReturn && explicitReturn.isConnected
        ? explicitReturn
        : capturedActive

    modalStack.push({ id, container, portalRoot })
    syncBackgroundIsolation()
    focusDialogInitial(container, initialFocusRef?.current)

    const onKeyDown = (e: KeyboardEvent) => {
      if (!isTopModal(id)) return

      if (e.key === 'Escape') {
        if (dismissibleRef.current && onDismissRef.current) {
          e.preventDefault()
          e.stopPropagation()
          onDismissRef.current()
        }
        return
      }

      if (e.key !== 'Tab') return
      e.preventDefault()
      e.stopPropagation()

      const focusables = getFocusableElements(container)
      if (focusables.length === 0) {
        container.focus({ preventScroll: true })
        return
      }

      const activeEl = document.activeElement as HTMLElement | null
      const currentIdx = activeEl ? focusables.indexOf(activeEl) : -1
      if (currentIdx === -1) {
        const target = e.shiftKey ? focusables[focusables.length - 1]! : focusables[0]!
        target.focus({ preventScroll: true })
        return
      }

      const nextIdx = (currentIdx + (e.shiftKey ? -1 : 1) + focusables.length) % focusables.length
      focusables[nextIdx]!.focus({ preventScroll: true })
    }

    const onFocusIn = (e: FocusEvent) => {
      if (!isTopModal(id)) return
      const target = e.target
      if (target instanceof Node && !container.contains(target)) {
        focusDialogInitial(container, initialFocusRef?.current)
      }
    }

    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('focusin', onFocusIn, true)

    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('focusin', onFocusIn, true)

      const idx = modalStack.findIndex(entry => entry.id === id)
      if (idx !== -1) modalStack.splice(idx, 1)
      syncBackgroundIsolation()

      const topAfter = modalStack.length > 0 ? modalStack[modalStack.length - 1]! : null
      if (topAfter) {
        if (
          previousFocus &&
          previousFocus.isConnected &&
          topAfter.container.contains(previousFocus) &&
          !previousFocus.closest('[inert]') &&
          !(previousFocus as HTMLButtonElement).disabled
        ) {
          previousFocus.focus({ preventScroll: true })
        } else {
          focusDialogInitial(topAfter.container)
        }
        return
      }

      if (
        previousFocus &&
        previousFocus.isConnected &&
        previousFocus !== document.body &&
        previousFocus !== document.documentElement &&
        !previousFocus.closest('[inert]') &&
        !(previousFocus as HTMLButtonElement).disabled &&
        !isTextEntryElement(previousFocus)
      ) {
        previousFocus.focus({ preventScroll: true })
      } else if (document.activeElement instanceof HTMLElement && isTextEntryElement(document.activeElement)) {
        document.activeElement.blur()
      }
    }
  }, [active, containerRef, portalRootRef, initialFocusRef, returnFocusRef])
}
