import { DS_ICONS, ICON_GROUPS, type IconGroup } from './iconData'
import { GLYPHS, ICON_PREFIX, isGlyph, normalizeHexColor, parseIcon } from './iconSetData'

export interface PageIconColorOption {
  id: string
  label: string
  hex: string
}

/** Canonical page icon palette (preserves all existing stored hex values). */
export const PAGE_ICON_COLORS: PageIconColorOption[] = [
  { id: 'indigo', label: 'Indigo', hex: '#6a5cff' },
  { id: 'blue', label: 'Blue', hex: '#3b82f6' },
  { id: 'cyan', label: 'Cyan', hex: '#06b6d4' },
  { id: 'emerald', label: 'Emerald', hex: '#10b981' },
  { id: 'lime', label: 'Lime', hex: '#84cc16' },
  { id: 'amber', label: 'Amber', hex: '#f59e0b' },
  { id: 'orange', label: 'Orange', hex: '#f97316' },
  { id: 'red', label: 'Red', hex: '#ef4444' },
  { id: 'pink', label: 'Pink', hex: '#ec4899' },
  { id: 'slate', label: 'Slate', hex: '#64748b' },
]

/** Ordered selectable icon groups for the Icon Picker (Subjects first, then Workspace/Files/System/etc.). */
export const PAGE_ICON_GROUPS: IconGroup[] = [
  ...ICON_GROUPS.filter(g => g.id === 'subjects'),
  ...ICON_GROUPS.filter(g => g.id !== 'subjects'),
]

/** Persian search aliases for common page icon names so Persian queries match cleanly. */
export const ICON_FA_KEYWORDS: Record<string, string> = {
  book: 'کتاب مطالعه خواندن درس',
  bookmark: 'نشانک بوکمارک ذخیره',
  bookopen: 'کتاب مطالعه جزوه',
  notebook: 'دفتر یادداشت نوت',
  star: 'ستاره برگزیده مهم',
  heart: 'قلب علاقه دوست',
  flag: 'پرچم هدف نشانه',
  target: 'هدف نشانه دقت',
  trophy: 'جام جایزه موفقیت',
  rocket: 'موشک شروع پرتاب استارتاپ',
  bulb: 'ایده لامپ فکر',
  graduation: 'دانشگاه درس تحصیل فارغ التحصیل',
  flask: 'آزمایشگاه علم شیمی تحقیق',
  atom: 'اتم فیزیک علم',
  calculator: 'ماشین حساب ریاضی',
  calendar: 'تقویم تاریخ برنامه',
  clock: 'ساعت زمان وقت',
  tasks: 'کارها تسک چک لیست',
  checklist: 'چک لیست کارها فهرست',
  folder: 'پوشه فایل پرونده',
  file: 'صفحه فایل سند برگ',
  code: 'کد برنامه نویسی توسعه',
  terminal: 'ترمینال خط فرمان کنسول',
  database: 'دیتابیس پایگاه داده جدول',
  coffee: 'قهوه نوشیدنی استراحت',
  music: 'موسیقی آهنگ صدا',
  camera: 'دوربین عکس تصویر',
  image: 'تصویر عکس گالری',
  lock: 'قفل امن خصوصی',
  shield: 'سپر امنیت حفاظت',
  key: 'کلید رمز دسترسی',
  user: 'کاربر شخص پروفایل',
  users: 'تیم گروه افراد',
  briefcase: 'کار شغل پروژه کیف',
  wallet: 'کیف پول مالی هزینه',
  chart: 'نمودار آمار گزارش',
  home: 'خانه شروع داشبورد',
  sun: 'خورشید روز روشن',
  moon: 'ماه شب تاریک',
  cloud: 'ابر همگام سازی هوا',
  globe: 'جهان وب اینترنت کره',
  compass: 'قطب نما مسیر کشف',
  mountain: 'کوه طبیعت سفر',
  leaf: 'برگ طبیعت گیاه',
  tree: 'درخت طبیعت جنگل',
  plane: 'هواپیما سفر پرواز',
  dumbbell: 'ورزش باشگاه تمرین',
  pill: 'دارو سلامت پزشکی',
  gift: 'هدیه کادو',
  bell: 'زنگ اعلان یادآور',
  sparkles: 'درخشش هوش مصنوعی جادو',
  bug: 'باگ خطا اشکال',
  tag: 'برچسب تگ',
  link: 'پیوند لینک',
  pencil: 'مداد نوشتن ویرایش',
  brush: 'قلم طراحی هنر',
  palette: 'پالت رنگ طراحی',
}

export interface EmojiEntry {
  emoji: string
  keywords: string
}

export interface EmojiGroup {
  id: string
  label: string
  items: EmojiEntry[]
}

/** Curated Unicode emoji groups with English + Persian search keywords (preserves exact sequences). */
export const EMOJI_GROUPS: EmojiGroup[] = [
  {
    id: 'study',
    label: 'Study & work',
    items: [
      { emoji: '📝', keywords: 'note memo write یادداشت نوشتن' },
      { emoji: '📚', keywords: 'books study library کتاب درس مطالعه' },
      { emoji: '📖', keywords: 'open book read کتاب خواندن' },
      { emoji: '📓', keywords: 'notebook journal دفتر' },
      { emoji: '🎯', keywords: 'target goal aim هدف' },
      { emoji: '💡', keywords: 'idea bulb light ایده فکر' },
      { emoji: '🧠', keywords: 'brain think memory ذهن مغز یادگیری' },
      { emoji: '🔬', keywords: 'science lab microscope علم تحقیق' },
      { emoji: '🧪', keywords: 'experiment chemistry آزمایش شیمی' },
      { emoji: '💻', keywords: 'laptop code computer لپتاپ کد برنامه' },
      { emoji: '⚙️', keywords: 'gear settings system تنظیمات سیستم' },
      { emoji: '📊', keywords: 'chart analytics stats نمودار آمار' },
      { emoji: '📅', keywords: 'calendar schedule date تقویم تاریخ' },
      { emoji: '✅', keywords: 'check done task انجام تیک' },
      { emoji: '📌', keywords: 'pin important سنجاق مهم' },
      { emoji: '🗂️', keywords: 'folder archive files پوشه فایل' },
      { emoji: '🎓', keywords: 'graduation school university دانشگاه درس' },
      { emoji: '✏️', keywords: 'pencil edit write مداد ویرایش' },
    ],
  },
  {
    id: 'nature',
    label: 'Nature & mood',
    items: [
      { emoji: '🌿', keywords: 'herb leaf plant nature برگ طبیعت' },
      { emoji: '🌱', keywords: 'seedling sprout growth جوانه رشد' },
      { emoji: '🌸', keywords: 'blossom flower spring گل بهار' },
      { emoji: '🌻', keywords: 'sunflower sun گل آفتابگردان' },
      { emoji: '🌲', keywords: 'tree forest evergreen درخت جنگل' },
      { emoji: '⛰️', keywords: 'mountain peak hike کوه قله' },
      { emoji: '🌊', keywords: 'wave ocean sea موج دریا' },
      { emoji: '☀️', keywords: 'sun morning bright خورشید آفتاب' },
      { emoji: '🌙', keywords: 'moon night calm ماه شب' },
      { emoji: '⭐', keywords: 'star favorite ستاره برگزیده' },
      { emoji: '✨', keywords: 'sparkles magic ai درخشش' },
      { emoji: '🔥', keywords: 'fire hot streak آتش' },
      { emoji: '🌈', keywords: 'rainbow color رنگین کمان' },
      { emoji: '☁️', keywords: 'cloud sky ابر آسمان' },
      { emoji: '🦋', keywords: 'butterfly پروانه' },
      { emoji: '🐾', keywords: 'paw pet animal حیوان' },
    ],
  },
  {
    id: 'objects',
    label: 'Life & objects',
    items: [
      { emoji: '🚀', keywords: 'rocket launch project موشک پروژه' },
      { emoji: '🏆', keywords: 'trophy award win جام موفقیت' },
      { emoji: '🎨', keywords: 'palette art design طراحی هنر' },
      { emoji: '🎵', keywords: 'music note song موسیقی آهنگ' },
      { emoji: '🎧', keywords: 'headphones audio podcast هدفون پادکست' },
      { emoji: '📷', keywords: 'camera photo دوربین عکس' },
      { emoji: '☕', keywords: 'coffee tea drink قهوه چای' },
      { emoji: '🧭', keywords: 'compass travel explore قطب نما سفر' },
      { emoji: '✈️', keywords: 'plane flight travel هواپیما سفر' },
      { emoji: '🏠', keywords: 'house home خانه' },
      { emoji: '💼', keywords: 'briefcase work job کار شغل' },
      { emoji: '💰', keywords: 'money finance budget پول مالی' },
      { emoji: '🔑', keywords: 'key password access کلید رمز' },
      { emoji: '🔒', keywords: 'lock private secure قفل امن' },
      { emoji: '❤️', keywords: 'heart love favorite قلب علاقه' },
      { emoji: '🙌', keywords: 'celebrate hands جشن تشویق' },
      { emoji: '🏋️', keywords: 'gym workout fitness ورزش تمرین' },
      { emoji: '🧩', keywords: 'puzzle piece پازل' },
    ],
  },
]

export function isKnownPageGlyph(name: string | undefined): boolean {
  if (!name) return false
  return Object.hasOwn(DS_ICONS, name) || Object.hasOwn(GLYPHS, name)
}

export function formatPageIcon(name: string, color?: string): string {
  const cleanColor = normalizeHexColor(color)
  return ICON_PREFIX + name + (cleanColor ? '@' + cleanColor : '')
}

export function matchesIconQuery(name: string, keywords: string, query: string): boolean {
  if (!query) return true
  const q = query.trim().toLowerCase()
  if (!q) return true
  const fa = ICON_FA_KEYWORDS[name] ?? ''
  return name.toLowerCase().includes(q) || keywords.toLowerCase().includes(q) || fa.includes(q)
}

const RECENT_PREFIX = 'nevis.recentIcons.v1:'
const MAX_RECENT = 12

function recentKey(scope?: string): string {
  return RECENT_PREFIX + (scope || 'default')
}

export function readRecentIcons(scope?: string): string[] {
  try {
    const raw = localStorage.getItem(recentKey(scope))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.length > 0)
      .filter(item => !isGlyph(item) || isKnownPageGlyph(parseIcon(item).name))
      .slice(0, MAX_RECENT)
  } catch {
    return []
  }
}

export function recordRecentIcon(icon: string, scope?: string): string[] {
  if (!icon) return readRecentIcons(scope)
  const existing = readRecentIcons(scope)
  const next = [icon, ...existing.filter(x => x !== icon)].slice(0, MAX_RECENT)
  try {
    localStorage.setItem(recentKey(scope), JSON.stringify(next))
  } catch {
    // Ignore storage quota or private browsing errors.
  }
  return next
}
