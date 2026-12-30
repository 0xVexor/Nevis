import { describe, expect, it } from 'vitest'
import { isSafeLinkHref, isTextInputElement, isTouchContextMenu } from '../src/appContextMenuUtils'
import { TEXT_SIZE_MAX, TEXT_SIZE_MIN } from '../src/deviceSettings'
import {
  createWheelStepper,
  isZoomWheelModifier,
  normalizeWheelDeltaY,
  READER_SCALE_MAX,
  READER_SCALE_MIN,
  stepFontSize,
  stepReaderScale,
} from '../src/pageFontZoomUtils'

describe('page font zoom helpers', () => {
  it('detects zoom wheel modifiers on Windows/Linux and macOS', () => {
    expect(isZoomWheelModifier({ ctrlKey: true, metaKey: false, altKey: false }, false)).toBe(true)
    expect(isZoomWheelModifier({ ctrlKey: false, metaKey: true, altKey: false }, false)).toBe(false)
    expect(isZoomWheelModifier({ ctrlKey: true, metaKey: false, altKey: true }, false)).toBe(false)
    expect(isZoomWheelModifier({ ctrlKey: true, metaKey: false, altKey: false }, true)).toBe(true)
    expect(isZoomWheelModifier({ ctrlKey: false, metaKey: true, altKey: false }, true)).toBe(true)
    expect(isZoomWheelModifier({ ctrlKey: false, metaKey: true, altKey: true }, true)).toBe(false)
  })

  it('normalizes wheel deltaY across pixel, line, and page modes', () => {
    expect(normalizeWheelDeltaY({ deltaY: -120, deltaMode: 0 })).toBe(-120)
    expect(normalizeWheelDeltaY({ deltaY: -3, deltaMode: 1 })).toBe(-96)
    expect(normalizeWheelDeltaY({ deltaY: 1, deltaMode: 2 })).toBe(400)
  })

  it('steps once per discrete wheel click and accumulates smooth trackpad deltas', () => {
    const step = createWheelStepper(40, 250)
    expect(step(-120, 0, 100)).toBe(1)
    expect(step(120, 0, 200)).toBe(-1)
    expect(step(0, 0, 250)).toBe(0)

    expect(step(-15, 0, 1000)).toBe(0)
    expect(step(-15, 0, 1020)).toBe(0)
    expect(step(-15, 0, 1040)).toBe(1)

    // direction reversal clears previous accumulation
    expect(step(-25, 0, 2000)).toBe(0)
    expect(step(25, 0, 2020)).toBe(0)
    expect(step(20, 0, 2040)).toBe(-1)

    // timeout clears stale accumulation
    expect(step(-30, 0, 3000)).toBe(0)
    expect(step(-20, 0, 3400)).toBe(0)
    expect(step(-20, 0, 3420)).toBe(1)
  })

  it('clamps editor font size and reader scale within limits', () => {
    expect(stepFontSize(16, 1)).toBe(17)
    expect(stepFontSize(16, -1)).toBe(15)
    expect(stepFontSize(TEXT_SIZE_MAX, 1)).toBe(TEXT_SIZE_MAX)
    expect(stepFontSize(TEXT_SIZE_MIN, -1)).toBe(TEXT_SIZE_MIN)

    expect(stepReaderScale(1, 1)).toBe(1.1)
    expect(stepReaderScale(1, -1)).toBe(0.9)
    expect(stepReaderScale(READER_SCALE_MAX, 1)).toBe(READER_SCALE_MAX)
    expect(stepReaderScale(READER_SCALE_MIN, -1)).toBe(READER_SCALE_MIN)
  })
})

describe('app context menu helpers', () => {
  it('distinguishes text inputs from non-text inputs', () => {
    const fakeEl = (tagName: string, type = '') => ({ tagName, type, getAttribute: () => type }) as unknown as Element
    expect(isTextInputElement(fakeEl('TEXTAREA'))).toBe(true)
    expect(isTextInputElement(fakeEl('INPUT', 'text'))).toBe(true)
    expect(isTextInputElement(fakeEl('INPUT', 'search'))).toBe(true)
    expect(isTextInputElement(fakeEl('INPUT', 'password'))).toBe(true)
    expect(isTextInputElement(fakeEl('INPUT', 'email'))).toBe(true)
    expect(isTextInputElement(fakeEl('INPUT', 'number'))).toBe(true)
    expect(isTextInputElement(fakeEl('INPUT', 'checkbox'))).toBe(false)
    expect(isTextInputElement(fakeEl('INPUT', 'radio'))).toBe(false)
    expect(isTextInputElement(fakeEl('INPUT', 'range'))).toBe(false)
    expect(isTextInputElement(fakeEl('INPUT', 'file'))).toBe(false)
    expect(isTextInputElement(fakeEl('DIV'))).toBe(false)
    expect(isTextInputElement(null)).toBe(false)
  })

  it('validates safe link hrefs and identifies touch context menus', () => {
    expect(isSafeLinkHref('https://example.com')).toBe(true)
    expect(isSafeLinkHref('http://example.com/path')).toBe(true)
    expect(isSafeLinkHref('mailto:hi@example.com')).toBe(true)
    expect(isSafeLinkHref('#/page/123')).toBe(true)
    expect(isSafeLinkHref('javascript:alert(1)')).toBe(false)
    expect(isSafeLinkHref('data:text/html,<script>')).toBe(false)
    expect(isSafeLinkHref('   ')).toBe(false)

    expect(isTouchContextMenu({ pointerType: 'touch' })).toBe(true)
    expect(isTouchContextMenu({ pointerType: 'mouse' })).toBe(false)
    expect(isTouchContextMenu({})).toBe(false)
  })
})
