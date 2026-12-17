import { formatDateFa } from '@nevis/core'
import {
  attachFiles,
  createEditor,
  DAILY_NOTE_ICON,
  dailyNoteTemplate,
  formatLocalYmd,
  isDailyNoteFolderName,
  isEmptyDocJson,
} from '@nevis/editor'
import { project } from '@nevis/schema'
import { readSynced } from './workspaceSettings'
import { t } from './i18n'
import type { Workspace } from './workspace'

export const localYmd = formatLocalYmd

export function dailyNoteTitle(ws: Workspace, now = new Date()): string {
  const ymd = formatLocalYmd(now)
  return readSynced(ws).calendar === 'jalali' ? formatDateFa(ymd) : ymd
}

function buildDailyDoc(title: string) {
  return dailyNoteTemplate(title, {
    focus: t("Today's focus"),
    plan: t("Today's plan"),
    notes: t('Notes'),
    review: t('End-of-day review'),
  })
}

/** Finds or creates today's daily note inside the Daily notes folder and returns its page ID. */
export async function openDailyNote(ws: Workspace, now = new Date()): Promise<string> {
  const title = dailyNoteTitle(ws, now)
  const ymd = formatLocalYmd(now)
  const active = ws.data.pages.filter(p => ws.isLive(p.id))
  const existing = active.find(p => !ws.isFolder(p.id) && (p.title.trim() === title || p.title.trim() === ymd))
  if (existing) {
    const h = await ws.openDoc(existing.id)
    let empty = false
    try { empty = isEmptyDocJson(project(h.ydoc)) } finally { await ws.closeDoc(existing.id) }
    if (empty) {
      if (!existing.icon) await ws.setMeta(existing.id, { icon: DAILY_NOTE_ICON })
      await ws.writeBody(existing.id, buildDailyDoc(title) as never)
    }
    return existing.id
  }

  const folder = active.find(p => ws.isFolder(p.id) && isDailyNoteFolderName(p.title))
  const folderId = folder ? folder.id : await ws.newFolder('', t('Daily notes'))

  const id = await ws.newPage(folderId, title)
  await ws.setMeta(id, { icon: DAILY_NOTE_ICON })
  await ws.writeBody(id, buildDailyDoc(title) as never)
  return id
}

/** Creates a new note containing a recorded voice attachment and returns its page ID. */
export async function createQuickVoiceNote(ws: Workspace, file: File): Promise<string> {
  const title = `${t('Voice note')} · ${dailyNoteTitle(ws)}`
  const id = await ws.newPage('', title)
  const h = await ws.openDoc(id)
  try {
    const ed = createEditor(h.ydoc, undefined, { attachments: ws.rt.attachments })
    try {
      await attachFiles(ed, [file])
    } finally {
      ed.destroy()
    }
  } finally {
    await ws.closeDoc(id)
  }
  return id
}
