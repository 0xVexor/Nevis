import { detectAppRuntime, useIsPwa, useViewportLayout } from './bootstrap/detectRuntime'

/**
 * Presentation hook indicating whether the app is running as the installed PWA.
 * Strictly driven by application runtime (`display-mode: standalone` / `navigator.standalone`),
 * NEVER by viewport width, touch capability, or user agent.
 */
export function useMobileLayout(): boolean {
  return useIsPwa()
}

export function isMobileViewport(): boolean {
  return detectAppRuntime() === 'pwa'
}

/**
 * Pure viewport width hook for responsive browser Web layouts (e.g., collapsing the Web sidebar into a drawer).
 * Never switches application runtime.
 */
export function useCompactViewport(): boolean {
  return useViewportLayout() === 'compact'
}

export function useNarrowViewport(): boolean {
  const v = useViewportLayout()
  return v === 'compact' || v === 'medium'
}
