import { composeFonts } from './fontStack'
import { workspaceAppearance, appearancePresets, deckThemeForAppearance, syntaxColors, themeColors, type AppearancePreset } from './appearancePresets'
// Local settings are applied immediately. A signed-in account may sync selected appearance fields separately from the workspace log.
// Everything is applied as CSS variables on <html> (see docs/design-language.md),
// so no component needs to know about them. Persisted on the device only.
import { useSyncExternalStore } from 'react'
import { getDesktopPreference, isDesktop, setDesktopPreference } from './desktop'

export type Theme = 'system' | 'light' | 'dark'
export type SidebarStyle = 'default' | 'compact' | 'icons'
export type PagesView = 'tree' | 'compact' // compact: every folder / page with subpages is one flat row (its full path), its files listed right under it
export type Lang = 'en' | 'fa'
type LayoutDir = 'auto' | 'ltr' | 'rtl' // auto = follow the language
export type FontId = 'vazir' | 'estedad' | 'notosans' | 'ibm' | 'kufi' | 'naskh' | 'amiri' | 'inter' | 'geist' | 'jakarta' | 'sourceserif' | 'jetbrains' | 'system' | 'serif' | 'mono'
export type Background = { kind: 'default' } | { kind: 'none' } | { kind: 'preset'; id: string } | { kind: 'image'; file: string }

export interface Settings {
  lang: Lang // UI language
  dir: LayoutDir // layout direction of the whole UI (sidebar side, lists, panels)
  theme: Theme
  appearancePreset: AppearancePreset
  accent: string | null // null = the theme's own default
  bg: Background
  radius: number // px of --user-radius; the small/large steps derive from it
  font: FontId // the face for Persian and Arabic letters (and for everything, while fontEn is null)
  fontEn: FontId | null // the face for Latin letters and digits; null = the app's own Latin face (Instrument Sans)
  fontSize: number // editor text, px
  textColor: string | null // editor text colour, null = theme text colour
  sidebar: SidebarStyle
  pagesView: PagesView
  treeAutoReveal: boolean // the page tree selects and scrolls to whatever page is opened, from anywhere
  treeSingleClick: boolean // a click on a page in the tree opens it (otherwise a click selects and a double-click opens)
  sideGlass: number // 0-100: how see-through (and blurred) the sidebar is
  mainGlass: number // 0-100: the same for the main panel
  bgStrength: number // 50-200 (%): how strongly the background colours glow
  showCovers: boolean
  showIcons: boolean
  cardReminders: boolean
  compressImages: boolean
  reduceMotion: boolean
  prereleaseUpdates: boolean
  shortcuts: Record<string, string[]> // changed keyboard shortcuts by action id (see shortcutBindings.ts); an action not listed keeps its default
}

export const TEXT_SIZE_MIN = 12
export const TEXT_SIZE_MAX = 28
export const clampFontSize = (size: number) => Math.min(TEXT_SIZE_MAX, Math.max(TEXT_SIZE_MIN, Math.round(size)))

export const DEFAULTS: Settings = {
  lang: 'en',
  dir: 'auto',
  theme: 'system',
  appearancePreset: 'calm',
  accent: null,
  bg: { kind: 'default' },
  radius: 10,
  font: 'vazir',
  fontEn: null,
  fontSize: 16,
  textColor: null,
  sidebar: 'icons',
  pagesView: 'tree',
  treeAutoReveal: true,
  treeSingleClick: false,
  sideGlass: 0,
  mainGlass: 0,
  bgStrength: 100,
  showCovers: true,
  showIcons: true,
  reduceMotion: false,
  cardReminders: true,
  compressImages: true,
  prereleaseUpdates: false,
  shortcuts: {},
}

const KEY = 'nevis.device'

export const ACCENTS = ['#6857f0', '#3b6cf6', '#0ea5c6', '#22b07d', '#f59e0b', '#ef5b4f', '#e24a9f', '#8b8fa3']
export const TEXT_COLORS = ['#6857f0', '#3b6cf6', '#0e8fa8', '#1e9d6b', '#c27c0a', '#d6453a', '#c23a85', '#7a7f96']

export type FontGroup = 'persian' | 'english' | 'system'
export interface FontDef {
  id: FontId
  label: string
  group: FontGroup
  stack: string
  sample?: string // what the picker shows in this face (defaults to the group's sample)
  css?: (() => Promise<unknown>) & { regular?: () => Promise<unknown> } // `regular`: just the 400 weight, enough for a preview
}

const FA_TAIL = "'Vazirmatn', 'Segoe UI', Tahoma, sans-serif" // Persian letters fall back to Vazirmatn in the Latin faces
const w3 = (a: () => Promise<unknown>, b: () => Promise<unknown>, c: () => Promise<unknown>) => Object.assign(() => Promise.all([a(), b(), c()]), { regular: a })

/** Faces for page text, grouped for the picker. Every web font is bundled (@fontsource) and loaded only when chosen or previewed. */
export const FONTS: FontDef[] = [
  { id: 'vazir', group: 'persian', label: 'Vazirmatn (default)', stack: "'Vazirmatn', 'Segoe UI', Tahoma, system-ui, sans-serif" },
  {
    id: 'estedad',
    group: 'persian',
    label: 'Estedad',
    stack: "'Estedad', 'Vazirmatn', 'Segoe UI', Tahoma, sans-serif",
    css: w3(
      () => import('@fontsource/estedad/400.css'),
      () => import('@fontsource/estedad/500.css'),
      () => import('@fontsource/estedad/700.css'),
    ),
  },
  {
    id: 'notosans',
    group: 'persian',
    label: 'Noto Sans Arabic',
    stack: "'Noto Sans Arabic', 'Vazirmatn', 'Segoe UI', Tahoma, sans-serif",
    css: w3(
      () => import('@fontsource/noto-sans-arabic/400.css'),
      () => import('@fontsource/noto-sans-arabic/500.css'),
      () => import('@fontsource/noto-sans-arabic/700.css'),
    ),
  },
  {
    id: 'ibm',
    group: 'persian',
    label: 'IBM Plex Sans Arabic',
    stack: "'IBM Plex Sans Arabic', 'Vazirmatn', 'Segoe UI', Tahoma, sans-serif",
    css: w3(
      () => import('@fontsource/ibm-plex-sans-arabic/400.css'),
      () => import('@fontsource/ibm-plex-sans-arabic/500.css'),
      () => import('@fontsource/ibm-plex-sans-arabic/700.css'),
    ),
  },
  {
    id: 'kufi',
    group: 'persian',
    label: 'Noto Kufi Arabic',
    stack: "'Noto Kufi Arabic', 'Vazirmatn', 'Segoe UI', Tahoma, sans-serif",
    css: w3(
      () => import('@fontsource/noto-kufi-arabic/400.css'),
      () => import('@fontsource/noto-kufi-arabic/500.css'),
      () => import('@fontsource/noto-kufi-arabic/700.css'),
    ),
  },
  {
    id: 'naskh',
    group: 'persian',
    label: 'Noto Naskh',
    stack: "'Noto Naskh Arabic', 'Vazirmatn', 'Times New Roman', serif",
    css: w3(
      () => import('@fontsource/noto-naskh-arabic/400.css'),
      () => import('@fontsource/noto-naskh-arabic/500.css'),
      () => import('@fontsource/noto-naskh-arabic/700.css'),
    ),
  },
  {
    id: 'amiri',
    group: 'persian',
    label: 'Amiri',
    stack: "'Amiri', 'Vazirmatn', 'Times New Roman', serif",
    css: () => Promise.all([import('@fontsource/amiri/400.css'), import('@fontsource/amiri/700.css')]),
  },

  {
    id: 'inter',
    group: 'english',
    label: 'Inter',
    stack: `'Inter', ${FA_TAIL}`,
    css: w3(
      () => import('@fontsource/inter/400.css'),
      () => import('@fontsource/inter/500.css'),
      () => import('@fontsource/inter/700.css'),
    ),
  },
  {
    id: 'geist',
    group: 'english',
    label: 'Geist',
    stack: `'Geist', ${FA_TAIL}`,
    css: w3(
      () => import('@fontsource/geist-sans/400.css'),
      () => import('@fontsource/geist-sans/500.css'),
      () => import('@fontsource/geist-sans/700.css'),
    ),
  },
  {
    id: 'jakarta',
    group: 'english',
    label: 'Plus Jakarta Sans',
    stack: `'Plus Jakarta Sans', ${FA_TAIL}`,
    css: w3(
      () => import('@fontsource/plus-jakarta-sans/400.css'),
      () => import('@fontsource/plus-jakarta-sans/500.css'),
      () => import('@fontsource/plus-jakarta-sans/700.css'),
    ),
  },
  {
    id: 'sourceserif',
    group: 'english',
    label: 'Source Serif',
    stack: "'Source Serif 4', 'Vazirmatn', Georgia, serif",
    css: w3(
      () => import('@fontsource/source-serif-4/400.css'),
      () => import('@fontsource/source-serif-4/500.css'),
      () => import('@fontsource/source-serif-4/700.css'),
    ),
  },
  {
    id: 'jetbrains',
    group: 'english',
    label: 'JetBrains Mono',
    stack: "'JetBrains Mono', 'Cascadia Mono', Consolas, 'Vazirmatn', monospace",
    css: w3(
      () => import('@fontsource/jetbrains-mono/400.css'),
      () => import('@fontsource/jetbrains-mono/500.css'),
      () => import('@fontsource/jetbrains-mono/700.css'),
    ),
  },

  { id: 'system', group: 'system', label: 'System font', stack: "system-ui, 'Segoe UI', Tahoma, sans-serif" },
  { id: 'serif', group: 'system', label: 'Serif (Georgia)', stack: "Georgia, 'Times New Roman', 'Vazirmatn', serif" },
  { id: 'mono', group: 'system', label: 'Monospace', stack: "'Cascadia Mono', Consolas, 'Vazirmatn', monospace" },
]

/** Backgrounds behind the floating panels; each is a pair of glows, [light-mode, dark-mode] colours. */
export const PRESETS: { id: string; label: string; light: [string, string]; dark: [string, string] }[] = [
  { id: 'nebula', label: 'Nebula', light: ['rgba(140,110,255,.36)', 'rgba(255,110,200,.28)'], dark: ['rgba(110,70,255,.34)', 'rgba(230,50,170,.22)'] },
  { id: 'lagoon', label: 'Lagoon', light: ['rgba(40,200,220,.34)', 'rgba(70,130,255,.28)'], dark: ['rgba(10,170,200,.28)', 'rgba(30,80,230,.26)'] },
  { id: 'peach', label: 'Peach fizz', light: ['rgba(255,140,110,.36)', 'rgba(255,205,120,.32)'], dark: ['rgba(240,90,70,.28)', 'rgba(250,160,50,.2)'] },
  { id: 'matcha', label: 'Matcha', light: ['rgba(120,210,120,.34)', 'rgba(220,235,110,.3)'], dark: ['rgba(40,170,90,.26)', 'rgba(150,180,30,.18)'] },
  { id: 'orchid', label: 'Orchid', light: ['rgba(200,110,255,.34)', 'rgba(255,150,210,.3)'], dark: ['rgba(170,60,240,.3)', 'rgba(240,80,160,.22)'] },
  { id: 'arctic', label: 'Arctic', light: ['rgba(150,215,255,.4)', 'rgba(190,200,255,.32)'], dark: ['rgba(60,150,230,.26)', 'rgba(100,110,230,.22)'] },
  { id: 'ember', label: 'Ember', light: ['rgba(255,110,80,.34)', 'rgba(255,60,130,.26)'], dark: ['rgba(255,70,40,.3)', 'rgba(200,30,100,.24)'] },
  { id: 'dusk', label: 'Dusk', light: ['rgba(110,100,230,.34)', 'rgba(255,160,120,.3)'], dark: ['rgba(80,60,220,.32)', 'rgba(240,110,80,.2)'] },
  { id: 'sakura', label: 'Sakura', light: ['rgba(255,170,200,.4)', 'rgba(255,220,230,.34)'], dark: ['rgba(230,90,150,.24)', 'rgba(180,70,120,.2)'] },
  { id: 'cyber', label: 'Cyber', light: ['rgba(0,230,200,.3)', 'rgba(150,80,255,.3)'], dark: ['rgba(0,220,190,.22)', 'rgba(140,50,255,.3)'] },
  { id: 'gold', label: 'Golden hour', light: ['rgba(255,200,80,.4)', 'rgba(255,130,90,.3)'], dark: ['rgba(240,170,30,.24)', 'rgba(230,90,50,.22)'] },
  { id: 'midnight', label: 'Midnight', light: ['rgba(70,80,180,.3)', 'rgba(40,120,200,.26)'], dark: ['rgba(40,50,160,.38)', 'rgba(20,90,170,.3)'] },
]

/** Scales the alpha of an rgba() colour (the presets are all written that way). */
const alpha = (c: string, k: number) => c.replace(/rgba((d+),(d+),(d+),([d.]+))/, (_, r, g, b, a) => `rgba(${r},${g},${b},${Math.min(0.9, +a * k).toFixed(3)})`)
const BASE_GLOW = 1.45 // the stock presets were too faint behind opaque panels
const glow = ([a0, b0]: [string, string], strength: number) => {
  const k = BASE_GLOW * (strength / 100)
  const [a, b] = [alpha(a0, k), alpha(b0, k)]
  return `radial-gradient(1500px 1000px at 0% 0%, ${a}, transparent 68%), radial-gradient(1400px 1000px at 100% 100%, ${b}, transparent 68%), radial-gradient(1100px 800px at 85% 0%, color-mix(in srgb, ${a} 50%, ${b}), transparent 70%)`
}

function load(native?: string): Settings {
  let saved: Partial<Settings> = {}
  try {
    saved = JSON.parse(native ?? localStorage.getItem(KEY) ?? 'null') ?? {}
  } catch {
    /* corrupt value: fall back to defaults */
  }
  const old = saved as { glass?: boolean }
  if (old.glass && saved.sideGlass === undefined) saved.sideGlass = 60 // the old on/off switch became a slider
  const merged: Settings = { ...DEFAULTS, ...Object.fromEntries(Object.entries(saved).filter(([key]) => key in DEFAULTS)) }
  if (!appearancePresets.some(({ id }) => id === merged.appearancePreset)) merged.appearancePreset = DEFAULTS.appearancePreset
  // before there were two pickers, an English face in `font` styled everything: it becomes the English face, Persian letters use the default
  if (saved.fontEn === undefined && FONTS.find((x) => x.id === merged.font)?.group === 'english') return { ...merged, fontEn: merged.font, font: DEFAULTS.font }
  return merged
}

let state: Settings = load()
const subs = new Set<() => void>()
const edits = new Set<(patch: Partial<Settings>) => void>()

export const getSettings = () => state
const subscribe = (fn: () => void) => (subs.add(fn), () => void subs.delete(fn))

function saveSettings(patch: Partial<Settings>) {
  state = { ...state, ...patch }
  const stored = JSON.stringify(state)
  try {
    localStorage.setItem(KEY, stored)
  } catch {
    /* private mode: the change still applies for this session */
  }
  if (isDesktop) void setDesktopPreference(KEY, stored).catch(error => console.warn('Could not save device preferences', error))
  apply()
  subs.forEach((f) => f())
}

export function updateSettings(patch: Partial<Settings>) {
  saveSettings(patch)
  edits.forEach(fn => fn(patch))
}

export function subscribeSettingsEdits(fn: (patch: Partial<Settings>) => void) {
  edits.add(fn)
  return () => { edits.delete(fn) }
}

export function applyAccountAppearance(patch: Partial<Settings>) {
  if (Object.entries(patch).some(([key, value]) => state[key as keyof Settings] !== value)) saveSettings(patch)
}

export async function restoreDesktopSettings() {
  const stored = await getDesktopPreference(KEY)
  if (!stored) return
  state = load(stored)
  // The first-paint script can use this cache before the native bridge loads.
  try { localStorage.setItem(KEY, stored) } catch { /* keep the native value */ }
  apply()
  subs.forEach(fn => fn())
}

export function reloadSettings() {
  state = load()
  apply()
  subs.forEach((f) => f())
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    try {
      if (event.storageArea === localStorage && (event.key === KEY || event.key === null)) reloadSettings()
    } catch { /* storage unavailable */ }
  })
}

export const useSettings = () => useSyncExternalStore(subscribe, getSettings)

/** Is the dark palette showing right now? */
export const isDark = (s: Settings = state) => (s.theme === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : s.theme === 'dark')

const onAccent = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum > 0.62 ? '#14151c' : '#ffffff'
}

/** Resolves a background image to a URL. Set by the app once a workspace is open (files live in the workspace's blob store). */
let backgroundUrl: (file: string) => Promise<string | null> = async () => null
export const setBackgroundResolver = (f: (file: string) => Promise<string | null>) => { backgroundUrl = f }

let bgToken = 0
async function applyBackground(root: HTMLElement, bg: Background, strength: number) {
  const set = (light: string | null, dark: string | null) => {
    for (const [k, v] of [
      ['--bg-custom-light', light],
      ['--bg-custom-dark', dark],
    ] as const)
      v === null ? root.style.removeProperty(k) : root.style.setProperty(k, v)
  }
  const token = ++bgToken
  if (bg.kind === 'default') return set(null, null)
  if (bg.kind === 'none') return set('none', 'none')
  if (bg.kind === 'preset') {
    const p = PRESETS.find((x) => x.id === bg.id)
    return p ? set(glow(p.light, strength), glow(p.dark, strength)) : set(null, null)
  }
  const url = await backgroundUrl(bg.file)
  if (token !== bgToken) return // a newer choice won while the file was loading
  if (!url) return set(null, null)
  set(`linear-gradient(rgba(255,255,255,.55), rgba(255,255,255,.55)), url("${url}")`, `linear-gradient(rgba(6,7,12,.62), rgba(6,7,12,.62)), url("${url}")`)
}

const ARROW = 'M4 2.5V18.5L8.2 14.6L11 20.6L13.6 19.4L10.9 13.6L16.8 13.4Z'
const HAND =
  'M9 4Q9 2 10.5 2Q12 2 12 4V8.6Q12.7 8 13.5 8Q15 8 15 9.6Q15.7 9 16.5 9Q18 9 18 10.6Q18.7 10 19.5 10Q21 10 21 11.6V16Q21 21 15.5 21.5H13Q10 21.5 8 19L4.4 14.6Q3.6 13.4 4.8 12.6Q6 12 7 13L9 15Z'
const wrapSvg = (inner: string) => 'url("data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24">${inner}</svg>`) + '")'
// One drawing language for every pointer: a white body with a thin ink edge; line glyphs get a white halo. No accent colour, so every state reads the same on light and dark surfaces.
const INK = '#14151c'
const shape = (d: string) => wrapSvg(`<path d="${d}" fill="#fff" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>`)
const lines = (d: string) =>
  wrapSvg(`<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke="#fff" stroke-width="4"/><path d="${d}" stroke="${INK}" stroke-width="1.6"/></g>`)
const GRAB =
  'M7 9.5V5.5Q7 4 8.5 4Q10 4 10 5.5V8.5V4.5Q10 3 11.5 3Q13 3 13 4.5V8.5V5Q13 3.5 14.5 3.5Q16 3.5 16 5V9V7.5Q16 6 17.5 6Q19 6 19 7.5V14Q19 20 13 20H11.5Q8.5 20 6.5 17.5L3.8 13.5Q3.2 12.4 4.3 11.8Q5.4 11.3 6.2 12.2L7 13Z'
const GRABBING = 'M5 12Q5 9 7 9Q7.6 7.5 9 7.5Q10 7.5 10.5 8.3Q11.3 7 12.5 7Q13.7 7 14.3 8.3Q15.1 7.6 16 7.6Q17.7 7.6 18 9.2Q20 9.4 20 12V15.5Q20 20 14.5 20H10.5Q5 20 5 15.5Z'
// magnifier with a plus: a line handle and a white lens
const zoomCursor = () =>
  wrapSvg(
    `<path d="M15.5 15.5L21 21" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M15.5 15.5L21 21" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>` +
      `<circle cx="10" cy="10" r="6.5" fill="#fff" stroke="${INK}" stroke-width="1.4"/><path d="M10 7.2v5.6M7.2 10h5.6" stroke="${INK}" stroke-width="1.4" stroke-linecap="round"/>`,
  )
const cursors = () => ({
  arrow: `${shape(ARROW)} 4 3, default`,
  hand: `${shape(HAND)} 11 3, pointer`,
  text: `${lines('M9 4h6M12 4v16M9 20h6')} 12 12, text`,
  grab: `${shape(GRAB)} 12 11, grab`,
  grabbing: `${shape(GRABBING)} 12 12, grabbing`,
  zoom: `${zoomCursor()} 10 10, zoom-in`,
  nwse: `${lines('M6 6h5M6 6v5M6 6L18 18M18 18h-5M18 18v-5')} 12 12, nwse-resize`,
  ew: `${lines('M3 12h18M3 12l4-4M3 12l4 4M21 12l-4-4M21 12l-4 4')} 12 12, col-resize`,
  nesw: `${lines('M18 6h-5M18 6v5M18 6L6 18M6 18h5M6 18v-5')} 12 12, nesw-resize`,
})

/** The <style> that holds the @font-face rules the chosen faces need. */
const fontStyle = () => document.getElementById('nevis-fonts') ?? document.head.appendChild(Object.assign(document.createElement('style'), { id: 'nevis-fonts' }))

const loadedFonts = new Set<FontId>()
/** Pulls in a bundled face's CSS once (also used by the font picker to preview each face in itself). */
/** A picker card needs only the regular weight, and only once it is on screen. The full set loads when the face is chosen. */
const previewed = new Set<FontId>()
export function loadFontPreview(f: FontDef) {
  if (!f.css || loadedFonts.has(f.id) || previewed.has(f.id)) return
  previewed.add(f.id)
  void (f.css.regular ?? f.css)().catch(() => previewed.delete(f.id))
}
export function loadFont(f: FontDef) {
  if (f.css && !loadedFonts.has(f.id)) (loadedFonts.add(f.id), void f.css().catch(() => loadedFonts.delete(f.id)))
}

export function apply(s: Settings = state) {
  const root = document.documentElement
  root.style.removeProperty('color-scheme')
  root.style.removeProperty('background')
  s.theme === 'system' ? delete root.dataset.theme : (root.dataset.theme = s.theme)
  root.lang = s.lang
  root.dir = s.dir === 'auto' ? (s.lang === 'fa' ? 'rtl' : 'ltr') : s.dir

  const set = (k: string, v: string | null) => (v === null ? root.style.removeProperty(k) : root.style.setProperty(k, v))
  const preset = workspaceAppearance(s.appearancePreset)
  const colors = themeColors(deckThemeForAppearance(preset, isDark(s)))
  const themed = preset === 'forest-lime'
  for (const [key, value] of Object.entries({
    '--ds-bg': colors.paper, '--ds-raised': colors.paper, '--ds-side': colors.callout, '--ds-sunk': colors.callout,
    '--ds-text': colors.ink, '--ds-line': colors.border, '--pre-bg': colors.code.paper, '--appearance-code-ink': colors.code.ink,
    '--appearance-callout': colors.callout, ...syntaxColors(colors.code),
  })) set(key, themed ? value : null)
  // the design system (src/design-system) derives every colour from this one value; null falls back to its own default
  set('--user-accent', s.accent ?? (themed ? colors.accent : null))
  set('--ds-accent-ink', s.accent ? onAccent(s.accent) : null)
  // the mouse pointer: one minimal look for every state (white body, ink edge), independent of the accent
  const cur = cursors()
  set('--cursor-arrow', cur.arrow)
  set('--cursor-hand', cur.hand)
  set('--cursor-text', cur.text)
  set('--cursor-grab', cur.grab)
  set('--cursor-grabbing', cur.grabbing)
  set('--cursor-zoom', cur.zoom)
  set('--cursor-nwse', cur.nwse)
  set('--cursor-nesw', cur.nesw)
  set('--cursor-ew', cur.ew)
  set('--user-radius', s.radius === DEFAULTS.radius ? null : s.radius + 'px')
  set('--user-radius-sm', s.radius === DEFAULTS.radius ? null : Math.max(3, Math.round(s.radius * 0.67)) + 'px')
  set('--user-radius-lg', s.radius === DEFAULTS.radius ? null : Math.round(s.radius * 1.33) + 'px')
  set('--editor-size', s.fontSize === DEFAULTS.fontSize ? null : s.fontSize + 'px')
  set('--editor-scale', s.fontSize === DEFAULTS.fontSize ? null : String(s.fontSize / DEFAULTS.fontSize))
  set('--editor-color', s.textColor)
  // boolean/enum switches are plain attributes on <html>; the stylesheet decides what they mean
  const flag = (k: string, on: boolean, v = '1') => (on ? root.setAttribute(k, v) : root.removeAttribute(k))
  flag('data-side', s.sidebar !== 'default', s.sidebar)
  set('--glass-side', s.sideGlass ? String(s.sideGlass / 100) : null)
  set('--glass-main', s.mainGlass ? String(s.mainGlass / 100) : null)
  flag('data-covers', !s.showCovers, 'off')
  flag('data-icons', !s.showIcons, 'off')
  flag('data-motion', s.reduceMotion, 'reduce')

  // each script gets its own face (see fontStack.ts)
  const f = FONTS.find((x) => x.id === s.font) ?? FONTS[0]!
  const en = s.fontEn ? FONTS.find((x) => x.id === s.fontEn) : undefined
  const fonts = composeFonts(f, en)
  set('--font', fonts.sans)
  set('--ds-font-ui', fonts.sans) // components styled with the design-system token follow the same two faces
  set('--ds-font-serif', fonts.serif) // the display serif keeps Newsreader until an English face is chosen
  fontStyle().textContent = fonts.css
  loadFont(f)
  if (en) loadFont(en)

  void applyBackground(root, s.bg, s.bgStrength)
}

if (typeof document !== 'undefined') apply()
if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => (apply(), subs.forEach((f) => f())))
}

// Names the rest of the app already uses.
export type DeviceSettings = Settings
export const DEFAULT_DEVICE = DEFAULTS
export const getDeviceSettings = getSettings
export const setDeviceSettings = updateSettings
export const useDeviceSettings = useSettings
