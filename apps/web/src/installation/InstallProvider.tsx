import { createContext, useCallback, useContext, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useAppRuntime } from '../bootstrap/detectRuntime'
import { useInstallPrompt, type InstallGuideKind } from './useInstallPrompt'
import './install.css'

export interface InstallContextValue {
  canPromptNative: boolean
  prompting: boolean
  guideKind: InstallGuideKind
  canOfferInstall: boolean
  shouldShowInvitation: boolean
  installed: boolean
  sheetOpen: boolean
  sheetReturnFocusRef: RefObject<HTMLElement | null>
  triggerInstall: (trigger?: HTMLElement | null) => Promise<void>
  openGuide: (trigger?: HTMLElement | null) => void
  closeGuide: () => void
  dismissInvitation: () => void
}

const EMPTY_REF: RefObject<HTMLElement | null> = { current: null }

const NOOP_CONTEXT: InstallContextValue = {
  canPromptNative: false,
  prompting: false,
  guideKind: 'none',
  canOfferInstall: false,
  shouldShowInvitation: false,
  installed: false,
  sheetOpen: false,
  sheetReturnFocusRef: EMPTY_REF,
  triggerInstall: async () => undefined,
  openGuide: () => undefined,
  closeGuide: () => undefined,
  dismissInvitation: () => undefined,
}

const InstallContext = createContext<InstallContextValue>(NOOP_CONTEXT)

export function InstallProvider({ children }: { children: ReactNode }) {
  const runtime = useAppRuntime()
  const state = useInstallPrompt()
  const [sheetOpen, setSheetOpen] = useState(false)
  const sheetReturnFocusRef = useRef<HTMLElement | null>(null)

  const rememberTrigger = useCallback((trigger?: HTMLElement | null) => {
    sheetReturnFocusRef.current =
      trigger instanceof HTMLElement
        ? trigger
        : document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null
  }, [])

  const openGuide = useCallback((trigger?: HTMLElement | null) => {
    if (runtime !== 'web') return
    rememberTrigger(trigger)
    setSheetOpen(true)
  }, [runtime, rememberTrigger])

  const closeGuide = useCallback(() => {
    setSheetOpen(false)
  }, [])

  const triggerInstall = useCallback(async (trigger?: HTMLElement | null) => {
    if (runtime !== 'web' || state.prompting) return
    if (state.canPromptNative) {
      const outcome = await state.promptNativeInstall()
      if (outcome === 'accepted' || outcome === 'dismissed' || outcome === 'busy') {
        setSheetOpen(false)
        return
      }
      if (outcome === 'unavailable' && state.guideKind !== 'none') {
        rememberTrigger(trigger)
        setSheetOpen(true)
      }
      return
    }
    if (state.guideKind !== 'none') {
      rememberTrigger(trigger)
      setSheetOpen(true)
    }
  }, [runtime, state, rememberTrigger])

  const value: InstallContextValue = runtime !== 'web'
    ? NOOP_CONTEXT
    : {
        canPromptNative: state.canPromptNative,
        prompting: state.prompting,
        guideKind: state.guideKind,
        canOfferInstall: state.canOfferInstall,
        shouldShowInvitation: state.shouldShowInvitation,
        installed: state.installed,
        sheetOpen,
        sheetReturnFocusRef,
        triggerInstall,
        openGuide,
        closeGuide,
        dismissInvitation: state.dismissInvitation,
      }

  return <InstallContext.Provider value={value}>{children}</InstallContext.Provider>
}

export function useInstall(): InstallContextValue {
  return useContext(InstallContext)
}
