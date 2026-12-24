import { createElement, useRef, useState, type ReactNode } from 'react'
import { formatDateFa } from '@nevis/core'
import { dailyNoteTemplate } from '@nevis/editor'
import { Icon } from '../../ds'
import { iconNode } from '../../ds/iconSet'
import { t } from '../../i18n'
import { go } from '../../router'
import { getTemplates, templateDoc } from '../../shell/oldTemplates'
import type { Workspace } from '../../workspace'
import { readSynced } from '../../workspaceSettings'

type N = { type?: string; attrs?: Record<string, unknown>; content?: N[]; text?: string }

export type TemplateBlock =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'quote'; text: string }
  | { kind: 'hr' }
  | { kind: 'list'; ordered?: boolean; items: string[] }
  | { kind: 'tasks'; items: { text: string; checked?: boolean }[] }
  | { kind: 'toggle'; text: string }
  | { kind: 'callout'; icon: string; text: string }
  | { kind: 'code'; language: string; text: string }
  | { kind: 'math'; text: string }
  | { kind: 'table'; head: string[]; rows: number }

export type SpecialStarter = 'blank' | 'board' | 'database'

export interface TemplateChoice {
  id: string
  title: string
  hint: string
  icon: ReactNode
  action: string
  pageTitle?: string
  blocks?: TemplateBlock[]
  starter?: SpecialStarter
  make: () => { title: string; content: unknown; icon?: string } | null | 'database' | 'board'
}

const today = (calendar: 'jalali' | 'gregorian') => {
  const now = new Date()
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  return calendar === 'jalali' ? formatDateFa(date) : date
}

const textOf = (n: N | undefined): string => (!n ? '' : (n.text ?? (n.content ?? []).map(textOf).join(' '))).replace(/\s+/g, ' ').trim()

function outline(doc: unknown): TemplateBlock[] {
  return ((doc as N)?.content ?? []).map((n): TemplateBlock => {
    switch (n.type) {
      case 'heading': return { kind: 'heading', level: Number(n.attrs?.level ?? 2), text: textOf(n) }
      case 'taskList': return { kind: 'tasks', items: (n.content ?? []).map(li => ({ text: textOf(li), checked: Boolean(li.attrs?.checked) })) }
      case 'bulletList': return { kind: 'list', items: (n.content ?? []).map(textOf) }
      case 'orderedList': return { kind: 'list', ordered: true, items: (n.content ?? []).map(textOf) }
      case 'toggle': return { kind: 'toggle', text: textOf(n.content?.[0]) }
      case 'callout': return { kind: 'callout', icon: String(n.attrs?.icon || 'bulb'), text: textOf(n) }
      case 'mathBlock': return { kind: 'math', text: String(n.attrs?.latex ?? '') }
      case 'codeBlock': return { kind: 'code', language: String(n.attrs?.language || 'code'), text: n.content?.map(x => x.text ?? '').join('') ?? textOf(n) }
      case 'blockquote': return { kind: 'quote', text: textOf(n) }
      case 'horizontalRule': return { kind: 'hr' }
      case 'table': {
        const rows = n.content ?? []
        return { kind: 'table', head: (rows[0]?.content ?? []).map(textOf), rows: Math.max(0, rows.length - 1) }
      }
      default: return { kind: 'text', text: textOf(n) }
    }
  })
}

/**
 * Shared business logic controller for Templates across Browser Web and Installed PWA.
 * Owns starter definitions, ProseMirror outline parsing, daily note generation,
 * and document creation without duplicating workspace mutations.
 */
export function useTemplatesController(ws: Workspace, options?: { includeDatabase?: boolean; includeBoard?: boolean }) {
  const includeDatabase = options?.includeDatabase ?? true
  const includeBoard = options?.includeBoard ?? true
  const dailyDate = today(readSynced(ws).calendar)
  const daily = dailyNoteTemplate(dailyDate, { focus: t("Today's focus"), plan: t("Today's plan"), notes: t('Notes'), review: t('End-of-day review') })

  const empty: TemplateChoice[] = [
    { id: 'blank', title: t('Blank page'), hint: t('Start from scratch'), icon: createElement(Icon, { name: 'file-text' }), action: t('Create page'), starter: 'blank', make: () => null },
    ...(includeBoard ? [{ id: 'drawing', title: t('Drawing'), hint: t('A blank whiteboard for sketches and diagrams.'), icon: createElement(Icon, { name: 'pencil' }), action: t('Create drawing'), starter: 'board' as SpecialStarter, make: () => 'board' as const }] : []),
    ...(includeDatabase ? [{ id: 'database', title: t('Database'), hint: t('Tables, views, forms and dashboards in one database.'), icon: createElement(Icon, { name: 'database' }), action: t('Create database'), starter: 'database' as SpecialStarter, make: () => 'database' as const }] : []),
  ]

  const fromOld: TemplateChoice[] = getTemplates().map(tp => {
    const doc = templateDoc(tp)
    return {
      id: tp.id,
      title: tp.title,
      hint: tp.desc,
      icon: iconNode(tp.icon),
      action: t('Use template'),
      pageTitle: tp.pageTitle.replace(/[\s—–-]+$/, ''),
      blocks: outline(doc),
      make: () => ({ title: tp.pageTitle, content: doc, icon: tp.icon }),
    }
  })

  const ready: TemplateChoice[] = [
    ...fromOld,
    { id: 'daily', title: t('Daily note'), hint: t('Plan and notes for today'), icon: iconNode('i:calendar'), action: t('Use template'), pageTitle: dailyDate, blocks: outline(daily), make: () => ({ title: dailyDate, content: daily, icon: 'i:calendar' }) },
  ]

  const choices = [...empty, ...ready]
  const [current, setCurrent] = useState(choices[0]!.id)
  const [creating, setCreating] = useState(false)
  const creatingRef = useRef(false)
  const chosen = choices.find(c => c.id === current) ?? choices[0]!

  const pick = async (c: TemplateChoice) => {
    const made = c.make()
    if (made === 'database') { go({ name: 'page', id: await ws.newDatabase('') }); return }
    if (made === 'board') { go({ name: 'page', id: await ws.newBoard() }); return }
    if (c.id === 'todo' && made) { go({ name: 'page', id: await ws.newTodoList(made.title) }); return }
    const id = made ? await ws.newTemplatePage(made.title, made.content) : await ws.newPage('')
    if (made?.icon) await ws.setMeta(id, { icon: made.icon })
    go({ name: 'page', id })
  }

  const useChoice = (choice: TemplateChoice) => {
    if (creatingRef.current) return
    creatingRef.current = true
    setCreating(true)
    void pick(choice)
      .catch(() => ws.notify(t('Could not complete the action. Please try again.')))
      .finally(() => { creatingRef.current = false; setCreating(false) })
  }

  return {
    empty,
    ready,
    choices,
    current,
    setCurrent,
    chosen,
    creating,
    useChoice,
  }
}
