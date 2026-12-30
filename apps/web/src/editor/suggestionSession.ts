import type { Editor } from '@tiptap/core'
import type { PluginKey } from '@tiptap/pm/state'
import { exitSuggestion } from '@tiptap/suggestion'

interface SuggestionSessionState {
  activeKey: PluginKey | null
  keyboardHidden: boolean
  listeners: Set<(hidden: boolean) => void>
}

const sessions = new WeakMap<Editor, SuggestionSessionState>()

function getOrCreate(editor: Editor): SuggestionSessionState {
  let state = sessions.get(editor)
  if (!state) {
    state = { activeKey: null, keyboardHidden: false, listeners: new Set() }
    sessions.set(editor, state)
  }
  return state
}

function notify(state: SuggestionSessionState) {
  for (const listener of state.listeners) listener(state.keyboardHidden)
}

/**
 * Tracks an active editor suggestion session (`[[` page links or `/` slash commands)
 * so intentional software-keyboard dismissal keeps the session, query, trigger range,
 * and selection alive across both the installed PWA and native iOS WKWebView editor.
 */
export function registerSuggestionActive(
  editor: Editor,
  pluginKey: PluginKey,
  onKeyboardHiddenChange: (hidden: boolean) => void,
): () => void {
  const state = getOrCreate(editor)
  state.activeKey = pluginKey
  state.keyboardHidden = false
  state.listeners.add(onKeyboardHiddenChange)

  const onFocus = () => {
    if (state.activeKey !== pluginKey || !state.keyboardHidden) return
    state.keyboardHidden = false
    notify(state)
  }
  const onDestroy = () => {
    if (state.activeKey === pluginKey) {
      state.activeKey = null
      state.keyboardHidden = false
    }
    state.listeners.delete(onKeyboardHiddenChange)
  }

  editor.on('focus', onFocus)
  editor.on('destroy', onDestroy)

  return () => {
    editor.off('focus', onFocus)
    editor.off('destroy', onDestroy)
    state.listeners.delete(onKeyboardHiddenChange)
    if (state.activeKey === pluginKey) {
      state.activeKey = null
      state.keyboardHidden = false
    }
  }
}

export function isSuggestionActive(editor: Editor | null | undefined): boolean {
  if (!editor || editor.isDestroyed) return false
  return Boolean(sessions.get(editor)?.activeKey)
}

export function isSuggestionKeyboardHidden(editor: Editor | null | undefined): boolean {
  if (!editor || editor.isDestroyed) return false
  const state = sessions.get(editor)
  return Boolean(state?.activeKey && state.keyboardHidden)
}

export function setSuggestionKeyboardHidden(editor: Editor | null | undefined, hidden: boolean): void {
  if (!editor || editor.isDestroyed) return
  const state = sessions.get(editor)
  if (!state || !state.activeKey) return
  if (state.keyboardHidden === hidden) return
  state.keyboardHidden = hidden
  notify(state)
}

export function dismissActiveSuggestion(editor: Editor | null | undefined): boolean {
  if (!editor || editor.isDestroyed) return false
  const state = sessions.get(editor)
  if (!state?.activeKey) return false
  const key = state.activeKey
  state.keyboardHidden = false
  try {
    exitSuggestion(editor.view, key)
    return true
  } catch {
    return false
  }
}

/**
 * Detects whether the current editor surface should use the mobile compact suggestion
 * bar (installed mobile/tablet PWA, native iOS WKWebView, or narrow touch browsers)
 * while leaving desktop Web and desktop expanded fine-pointer PWA popovers unchanged.
 */
export function isMobileSuggestionSurface(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  const app = document.documentElement.dataset.app
  if (app === 'pwa') {
    if (!document.querySelector('.app[data-mobile-page]')) return false
    return window.innerWidth <= 1024 || window.matchMedia('(pointer: coarse)').matches
  }
  if (
    !app &&
    (Boolean(document.querySelector('aside.dock')) ||
      Boolean((window as unknown as { webkit?: { messageHandlers?: unknown } }).webkit?.messageHandlers))
  ) {
    return true
  }
  return window.matchMedia('(max-width: 1024px) and (pointer: coarse)').matches
}
