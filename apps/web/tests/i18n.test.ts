import { describe, expect, it } from 'vitest'
import { FA_APP } from '../src/i18n/faApp'
import { FA_NEW } from '../src/i18n/faNew'
import { FA_SETTINGS } from '../src/i18n/faSettings'
import { FA_HOME } from '../src/i18n/fa-home'
import { FA_VIEWS } from '../src/i18n/fa-views'
import { FA_COVERS } from '../src/i18n/fa-covers'
import { FA_ONBOARDING } from '../src/i18n/fa-onboarding'
import { FA_CONFLICTS } from '../src/i18n/fa-conflicts'

describe('web i18n dictionary hygiene', () => {
  it('merges all modular Persian dictionaries cleanly with non-empty values', () => {
    const merged: Record<string, string> = {
      ...FA_APP,
      ...FA_SETTINGS,
      ...FA_HOME,
      ...FA_VIEWS,
      ...FA_COVERS,
      ...FA_ONBOARDING,
      ...FA_CONFLICTS,
      ...FA_NEW,
    }
    const empty = Object.entries(merged).filter(([, v]) => !v || typeof v !== 'string')
    expect(empty).toEqual([])
    expect(Object.keys(merged).length).toBeGreaterThan(2500)
  })

  it('retains essential translations across daily note, voice, and workspace flows', () => {
    const merged: Record<string, string> = {
      ...FA_APP,
      ...FA_SETTINGS,
      ...FA_HOME,
      ...FA_VIEWS,
      ...FA_COVERS,
      ...FA_ONBOARDING,
      ...FA_CONFLICTS,
      ...FA_NEW,
    }
    expect(merged['Daily notes']).toBeTruthy()
    expect(merged["Today's note"]).toBeTruthy()
    expect(merged['Voice note']).toBeTruthy()
    expect(merged['Trash']).toBeTruthy()
    expect(merged['Settings']).toBeTruthy()
    expect(merged['Password']).toBe('رمز عبور')
    expect(merged['Database']).toBe('پایگاه داده')
    expect(merged['Page actions']).toBe('عملیات صفحه')
    expect(merged['Boards are available on web and desktop']).toBeTruthy()
    expect(merged['Databases are available on web and desktop']).toBeTruthy()
    expect(merged['Back to Home']).toBeTruthy()
    expect(merged['This item contains a board or database and can only be permanently deleted on web or desktop.']).toBeTruthy()
    expect(merged['Remaining trash items contain boards or databases and can only be permanently deleted on web or desktop.']).toBeTruthy()
    expect(merged['Delete supported items in the trash permanently? Boards, databases, and folders containing them will be kept and can only be permanently deleted on web or desktop.']).toBeTruthy()
    expect(merged['Supported items were deleted. Boards and databases were kept and can be managed on web or desktop.']).toBeTruthy()
    expect(merged['Trash contents changed while confirmation was open. Please review the updated trash and try again.']).toBeTruthy()
    expect(merged['Some items were deleted, but trash contents changed before completion. Please review the remaining items.']).toBeTruthy()
  })
})
