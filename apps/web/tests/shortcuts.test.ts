import { describe, expect, it } from 'vitest'
import { chordOf, eventKey, sameChord } from '../src/shortcutBindings'
import { commandMatches, matchesSidebarShortcut } from '../src/shortcutCommands'

const fakeKey = (init: Partial<Omit<KeyboardEvent, 'target'>> & { target?: { closest: (sel: string) => HTMLElement | null } }): KeyboardEvent =>
  ({
    key: '',
    code: '',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    isComposing: false,
    defaultPrevented: false,
    getModifierState: () => false,
    ...init,
  }) as unknown as KeyboardEvent

describe('keyboard shortcut bindings', () => {
  it('resolves physical keys across digit, numpad, enter, space, and Persian letter layout', () => {
    expect(eventKey(fakeKey({ code: 'Enter', key: 'Enter' }))).toBe('Enter')
    expect(eventKey(fakeKey({ code: 'NumpadEnter', key: 'Enter' }))).toBe('Enter')
    expect(eventKey(fakeKey({ code: 'Space', key: ' ' }))).toBe('Space')
    expect(eventKey(fakeKey({ code: 'Digit3', key: '۳' }))).toBe('3')
    expect(eventKey(fakeKey({ code: 'Numpad3', key: '3' }))).toBe('3')
    expect(eventKey(fakeKey({ code: 'KeyB', key: 'ذ' }))).toBe('B')
  })

  it('matches Flashcards shortcuts with Numpad, NumpadEnter, Space, and Escape', () => {
    expect(commandMatches(fakeKey({ code: 'Enter', key: 'Enter' }), 'Start review')).toBe(true)
    expect(commandMatches(fakeKey({ code: 'NumpadEnter', key: 'Enter' }), 'Start review')).toBe(true)
    expect(commandMatches(fakeKey({ code: 'Space', key: ' ' }), 'Show the answer')).toBe(true)
    expect(commandMatches(fakeKey({ code: 'Enter', key: 'Enter' }), 'Show the answer')).toBe(true)
    expect(commandMatches(fakeKey({ code: 'Numpad1', key: '1' }), 'Again')).toBe(true)
    expect(commandMatches(fakeKey({ code: 'Digit4', key: '۴' }), 'Easy')).toBe(true)
    expect(commandMatches(fakeKey({ code: 'Escape', key: 'Escape' }), 'End the session')).toBe(true)
  })

  it('ignores AltGraph and keeps Mod+B reserved for Bold inside editors while allowing Alt+1 sidebar toggle', () => {
    expect(chordOf(fakeKey({ code: 'KeyK', key: 'k', getModifierState: (m: string) => m === 'AltGraph' }))).toBeNull()
    const inEditor = { closest: (sel: string) => (sel.includes('contenteditable') ? ({} as HTMLElement) : null) }
    const outside = { closest: () => null }
    const modKey = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)
      ? { metaKey: true }
      : { ctrlKey: true }
    expect(matchesSidebarShortcut(fakeKey({ code: 'KeyB', key: 'b', ...modKey, target: inEditor }))).toBe(false)
    expect(matchesSidebarShortcut(fakeKey({ code: 'KeyB', key: 'b', ...modKey, target: outside }))).toBe(true)
    expect(matchesSidebarShortcut(fakeKey({ code: 'Digit1', key: '1', altKey: true, target: inEditor }))).toBe(true)
    expect(sameChord(['Mod', 'K'], ['Mod', 'K'])).toBe(true)
  })
})
