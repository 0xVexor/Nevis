import { beforeEach, describe, expect, it } from 'vitest'
import { href, parse } from '../src/router'
import {
  clearPwaWorkspaceContext,
  getPwaWorkspaceContext,
  pwaScrollKey,
  readPwaScroll,
  savePwaScroll,
} from '../src/pwa/navigation/pwaNavigation'
import { pwaSettingsSectionTitle, resolvePwaSettingsSection } from '../src/pwa/screens/settings/settingsRoutes'

describe('PWA navigation routes, scroll context, and settings routing', () => {
  beforeEach(() => {
    clearPwaWorkspaceContext()
  })

  it('parses and formats nested Files folder routes and Settings tab routes', () => {
    expect(parse('#/files')).toEqual({ name: 'files', folder: undefined })
    expect(parse('#/files/folder-123')).toEqual({ name: 'files', folder: 'folder-123' })
    expect(href({ name: 'files' })).toBe('#/files')
    expect(href({ name: 'files', folder: 'folder-123' })).toBe('#/files/folder-123')

    expect(parse('#/settings')).toEqual({ name: 'settings', tab: undefined })
    expect(parse('#/settings/data')).toEqual({ name: 'settings', tab: 'data' })
    expect(href({ name: 'settings' })).toBe('#/settings')
    expect(href({ name: 'settings', tab: 'connections' })).toBe('#/settings/connections')
  })

  it('isolates saved scroll positions and screen contexts per workspace and bounds storage', () => {
    savePwaScroll('ws-a', { name: 'all' }, 420)
    savePwaScroll('ws-a', { name: 'files', folder: 'f1' }, 180)
    savePwaScroll('ws-b', { name: 'all' }, 90)

    expect(readPwaScroll('ws-a', { name: 'all' })).toBe(420)
    expect(readPwaScroll('ws-a', { name: 'files', folder: 'f1' })).toBe(180)
    expect(readPwaScroll('ws-b', { name: 'all' })).toBe(90)
    expect(pwaScrollKey({ name: 'settings', tab: 'appearance' })).toBe('settings:appearance')

    getPwaWorkspaceContext('ws-a').pages.q = 'java'
    expect(getPwaWorkspaceContext('ws-b').pages.q).toBe('')

    clearPwaWorkspaceContext('ws-a')
    expect(readPwaScroll('ws-a', { name: 'all' })).toBeUndefined()
    expect(readPwaScroll('ws-b', { name: 'all' })).toBe(90)
  })

  it('resolves valid Settings sections, maps legacy aliases, blocks unauthorized admin, and falls back safely', () => {
    expect(resolvePwaSettingsSection(undefined, false)).toBeNull()
    expect(resolvePwaSettingsSection('appearance', false)).toBe('appearance')
    expect(resolvePwaSettingsSection('editor', false)).toBe('editor')
    expect(resolvePwaSettingsSection('language', false)).toBe('language')
    expect(resolvePwaSettingsSection('database', false)).toBe('language')
    expect(resolvePwaSettingsSection('sync', false)).toBe('sync')
    expect(resolvePwaSettingsSection('data', false)).toBe('data')
    expect(resolvePwaSettingsSection('connections', false)).toBe('connections')
    expect(resolvePwaSettingsSection('admin', false)).toBeNull()
    expect(resolvePwaSettingsSection('admin', true)).toBe('admin')
    expect(resolvePwaSettingsSection('does-not-exist', true)).toBeNull()

    expect(pwaSettingsSectionTitle(undefined, false)).toBe('Settings')
    expect(pwaSettingsSectionTitle('data', false)).toBe('Data & backup')
    expect(pwaSettingsSectionTitle('admin', false)).toBe('Settings')
    expect(pwaSettingsSectionTitle('admin', true)).toBe('Invitations & waitlist')
  })
})
