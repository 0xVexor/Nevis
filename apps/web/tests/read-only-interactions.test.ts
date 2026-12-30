import { describe, expect, it, vi } from 'vitest'
import type { MouseEvent } from 'react'
import type { Editor } from '@tiptap/core'
import { handleReadOnlyEditorClick } from '../src/shared/editor/readOnlyInteractions'

/** Minimal DOM-like Element stub for unit testing selector & event logic in Node. */
class MockEl {
  readonly classList: {
    set: Set<string>
    toggle: (cls: string) => boolean
    contains: (cls: string) => boolean
  }
  parent: MockEl | null = null
  children: MockEl[] = []
  checked = false
  private readonly selectors: Set<string>
  private readonly scopeMap = new Map<string, MockEl | null>()

  constructor(selectors: string[] = [], classes: string[] = []) {
    this.selectors = new Set(selectors)
    const set = new Set(classes)
    this.classList = {
      set,
      toggle: (cls: string) => {
        if (set.has(cls)) { set.delete(cls); return false }
        set.add(cls); return true
      },
      contains: (cls: string) => set.has(cls),
    }
  }

  append(child: MockEl) {
    child.parent = this
    this.children.push(child)
    return child
  }

  setScopeQuery(selector: string, result: MockEl | null) {
    this.scopeMap.set(selector, result)
  }

  matches(selector: string): boolean {
    return selector.split(',').some(part => this.selectors.has(part.trim()))
  }

  closest(selector: string): MockEl | null {
    let cur: MockEl | null = this
    while (cur) {
      if (cur.matches(selector)) return cur
      cur = cur.parent
    }
    return null
  }

  contains(other: MockEl | null): boolean {
    let cur: MockEl | null = other
    while (cur) {
      if (cur === this) return true
      cur = cur.parent
    }
    return false
  }

  querySelector(selector: string): MockEl | null {
    return this.scopeMap.get(selector) ?? null
  }
}

function makeEvent(target: MockEl) {
  let prevented = false
  let stopped = false
  return {
    target,
    preventDefault: () => { prevented = true },
    stopPropagation: () => { stopped = true },
    get defaultPrevented() { return prevented },
    get propagationStopped() { return stopped },
  }
}

describe('handleReadOnlyEditorClick', () => {
  it('blocks task checkbox mutation when canMutate is false (locked/diverged/non-ready)', () => {
    const origElement = globalThis.Element
    globalThis.Element = MockEl as unknown as typeof Element
    try {
      const li = new MockEl(['li', 'ul[data-type="taskList"] > li'])
      const label = li.append(new MockEl(['label', 'ul[data-type="taskList"] > li > label']))
      const input = label.append(new MockEl(['input']))
      const dispatch = vi.fn()
      const onMutate = vi.fn()
      const editor = { isDestroyed: false, isEditable: false, view: { dispatch } } as unknown as Editor
      const ev = makeEvent(input)

      const handled = handleReadOnlyEditorClick(ev as unknown as MouseEvent<HTMLElement>, editor, null, { canMutate: false, onMutate })
      expect(handled).toBe(true)
      expect(ev.defaultPrevented).toBe(true)
      expect(ev.propagationStopped).toBe(true)
      expect(dispatch).not.toHaveBeenCalled()
      expect(onMutate).not.toHaveBeenCalled()
    } finally {
      globalThis.Element = origElement
    }
  })

  it('does not intercept page links, ordinary links, or toggle-btn inside Toggle titles', () => {
    const origElement = globalThis.Element
    globalThis.Element = MockEl as unknown as typeof Element
    try {
      const toggle = new MockEl(['.toggle'], ['toggle', 'open'])
      const toggleBtn = toggle.append(new MockEl(['button', '.toggle-btn']))
      const title = toggle.append(new MockEl(['p']))
      const pageLink = title.append(new MockEl(['.page-link', '[role="link"]']))
      const hrefLink = title.append(new MockEl(['a', 'a[href]']))
      const plainSpan = title.append(new MockEl(['span']))
      toggle.setScopeQuery(':scope > .toggle-body > :first-child', title)

      const editor = { isDestroyed: false, isEditable: false } as unknown as Editor

      for (const interactive of [pageLink, hrefLink, toggleBtn]) {
        const ev = makeEvent(interactive)
        const handled = handleReadOnlyEditorClick(ev as unknown as MouseEvent<HTMLElement>, editor, null)
        expect(handled).toBe(false)
        expect(ev.defaultPrevented).toBe(false)
        expect(ev.propagationStopped).toBe(false)
        expect(toggle.classList.contains('open')).toBe(true)
      }

      // Clicking non-interactive title text toggles open state once
      const plainEv = makeEvent(plainSpan)
      expect(handleReadOnlyEditorClick(plainEv as unknown as MouseEvent<HTMLElement>, editor, null)).toBe(true)
      expect(plainEv.defaultPrevented).toBe(true)
      expect(plainEv.propagationStopped).toBe(true)
      expect(toggle.classList.contains('open')).toBe(false)
    } finally {
      globalThis.Element = origElement
    }
  })

  it('toggles only the innermost nested Toggle when its title text is clicked', () => {
    const origElement = globalThis.Element
    globalThis.Element = MockEl as unknown as typeof Element
    try {
      const outer = new MockEl(['.toggle'], ['toggle', 'open'])
      const outerTitle = outer.append(new MockEl(['p']))
      outer.setScopeQuery(':scope > .toggle-body > :first-child', outerTitle)

      const inner = outer.append(new MockEl(['.toggle'], ['toggle']))
      const innerTitle = inner.append(new MockEl(['p']))
      const innerText = innerTitle.append(new MockEl(['span']))
      inner.setScopeQuery(':scope > .toggle-body > :first-child', innerTitle)

      const editor = { isDestroyed: false, isEditable: false } as unknown as Editor
      const ev = makeEvent(innerText)
      expect(handleReadOnlyEditorClick(ev as unknown as MouseEvent<HTMLElement>, editor, null)).toBe(true)
      expect(inner.classList.contains('open')).toBe(true)
      expect(outer.classList.contains('open')).toBe(true)
    } finally {
      globalThis.Element = origElement
    }
  })
})
