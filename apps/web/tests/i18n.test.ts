import { describe, expect, it } from 'vitest'
import { FA_APP } from '../src/i18n/faApp'
import { FA_NEW } from '../src/i18n/faNew'
import { FA_SETTINGS } from '../src/i18n/faSettings'
import { FA_HOME } from '../src/i18n/fa-home'
import { FA_VIEWS } from '../src/i18n/fa-views'
import { FA_COVERS } from '../src/i18n/fa-covers'
import { FA_ONBOARDING } from '../src/i18n/fa-onboarding'
import { FA_CONFLICTS } from '../src/i18n/fa-conflicts'
import { FA_OLD } from '../src/i18n/faOld'

describe('web i18n dictionary hygiene', () => {
  it('contains no exact duplicate key-value entries in FA_OLD that already exist in newer dictionaries', () => {
    const newer: Record<string, string> = {
      ...FA_APP,
      ...FA_SETTINGS,
      ...FA_HOME,
      ...FA_VIEWS,
      ...FA_COVERS,
      ...FA_ONBOARDING,
      ...FA_CONFLICTS,
      ...FA_NEW,
    }
    const exactDuplicates = Object.entries(FA_OLD).filter(([k, v]) => newer[k] === v)
    expect(exactDuplicates).toEqual([])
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
      ...FA_OLD,
    }
    expect(merged['Daily notes']).toBeTruthy()
    expect(merged["Today's note"]).toBeTruthy()
    expect(merged['Voice note']).toBeTruthy()
    expect(merged['Trash']).toBeTruthy()
    expect(merged['Settings']).toBeTruthy()
  })
})
