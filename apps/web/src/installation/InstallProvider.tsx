import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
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
  triggerInstall: () => Promise<void>
  openGuide: () => void
  closeGuide: () => void
  dismissInvitation: () => void
}

const NOOP_CONTEXT: InstallContextValue = {
  canPromptNative: false,
  prompting: false,
  guideKind: 'none',
  canOfferInstall: false,
  shouldShowInvitation: false,
  installed: false,
  sheetOpen: false,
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

  const openGuide = useCallback(() => {
    if (runtime !== 'web') return
    setSheetOpen(true)
  }, [runtime])

  const closeGuide = useCallback(() => {
    setSheetOpen(false)
  }, [])

  const triggerInstall = useCallback(async () => {
    if (runtime !== 'web' || state.prompting) return
    if (state.canPromptNative) {
      const outcome = await state.promptNativeInstall()
      if (outcome === 'accepted' || outcome === 'dismissed' || outcome === 'busy') {
        setSheetOpen(false)
        return
      }
      if (outcome === 'unavailable' && state.guideKind !== 'none') {
        setSheetOpen(true)
      }
      return
    }
    if (state.guideKind !== 'none') {
      setSheetOpen(true)
    }
  }, [runtime, state])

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
