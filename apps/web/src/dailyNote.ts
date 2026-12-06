import { formatDateFa } from '@nevis/core'
import { attachFiles, createEditor, dailyNoteTemplate } from '@nevis/editor'
import { project } from '@nevis/schema'
import { readSynced } from './workspaceSettings'
import { t } from './i18n'
import type { Workspace } from './workspace'

export function localYmd(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function dailyNoteTitle(ws: Workspace, now = new Date()): string {
  const ymd = localYmd(now)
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

function isEmptyBody(doc: ReturnType<typeof project>): boolean {
  const c = doc.content ?? []
  return c.length === 0 || (c.length === 1 && c[0]?.type === 'paragraph' && !(c[0].content?.length))
}

/** Finds or creates today's daily note inside the Daily notes folder and returns its page ID. */
export async function openDailyNote(ws: Workspace, now = new Date()): Promise<string> {
  const title = dailyNoteTitle(ws, now)
  const ymd = localYmd(now)
  const active = ws.data.pages.filter(p => !p.trashed)
  const existing = active.find(p => !ws.isFolder(p.id) && (p.title.trim() === title || p.title.trim() === ymd))
  if (existing) {
    const h = await ws.openDoc(existing.id)
    let empty = false
    try { empty = isEmptyBody(project(h.ydoc)) } finally { await ws.closeDoc(existing.id) }
    if (empty) await ws.writeBody(existing.id, buildDailyDoc(title) as never)
    return existing.id
  }

  const folderNames = new Set(['یادداشت‌های روزانه', 'Daily notes'])
  const folder = active.find(p => ws.isFolder(p.id) && folderNames.has(p.title.trim()))
  const folderId = folder ? folder.id : await ws.newFolder('', t('Daily notes'))

  const id = await ws.newPage(folderId, title)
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
