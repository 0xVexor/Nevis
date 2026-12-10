// Shared pure domain primitives for Daily Notes across Web, Desktop and iOS Engine.
export const DAILY_NOTE_FOLDER_NAMES = ['یادداشت‌های روزانه', 'Daily notes'] as const
export const DAILY_NOTE_ICON = 'i:calendar' as const

const DAILY_FOLDER_SET = new Set<string>(DAILY_NOTE_FOLDER_NAMES)

export interface DailyNoteLabels {
  focus?: string
  plan: string
  notes: string
  review?: string
}

/** Formats a local Date into canonical `YYYY-MM-DD`. */
export function formatLocalYmd(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Checks whether a folder title matches any canonical Daily Notes folder name. */
export function isDailyNoteFolderName(title: string): boolean {
  return DAILY_FOLDER_SET.has(title.trim())
}

/** True when a projected ProseMirror document has no meaningful user blocks yet. */
export function isEmptyDocJson(
  doc: { content?: { type?: string; content?: unknown[] }[] } | null | undefined,
): boolean {
  const c = doc?.content ?? []
  return c.length === 0 || (c.length === 1 && c[0]?.type === 'paragraph' && !(c[0].content?.length))
}
