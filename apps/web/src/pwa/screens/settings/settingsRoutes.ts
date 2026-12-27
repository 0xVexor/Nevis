export type PwaSettingsSection =
  | 'appearance'
  | 'editor'
  | 'language'
  | 'sync'
  | 'data'
  | 'connections'
  | 'admin'

const VALID_SECTIONS = new Set<PwaSettingsSection>([
  'appearance',
  'editor',
  'language',
  'sync',
  'data',
  'connections',
  'admin',
])

const SECTION_TITLES: Record<PwaSettingsSection, string> = {
  appearance: 'Appearance',
  editor: 'Editor & typography',
  language: 'Language & layout',
  sync: 'Sync & storage',
  data: 'Data & backup',
  connections: 'AI & MCP',
  admin: 'Invitations & waitlist',
}

/**
 * Resolves a `#/settings/<tab>` parameter to a valid PWA settings detail section.
 * - Maps legacy alias `database` (calendar) to `language`.
 * - Blocks `admin` when `isAdmin` is false.
 * - Unknown tabs safely fall back to `null` (main Settings directory).
 */
export function resolvePwaSettingsSection(tab: string | undefined, isAdmin: boolean): PwaSettingsSection | null {
  if (!tab) return null
  const normalized = tab.trim().toLowerCase()
  if (normalized === 'database') return 'language'
  if (!VALID_SECTIONS.has(normalized as PwaSettingsSection)) return null
  const section = normalized as PwaSettingsSection
  if (section === 'admin' && !isAdmin) return null
  return section
}

export function pwaSettingsSectionTitle(tab: string | undefined, isAdmin = true): string {
  const section = resolvePwaSettingsSection(tab, isAdmin)
  return section ? SECTION_TITLES[section] : 'Settings'
}
