// Ready-made page starters: choices on the left, live miniature of the resulting page on the right.
// Arrow keys move through the list; Enter or a double click creates. The preview is read from each template's own ProseMirror JSON.
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { dailyNoteTemplate } from '@nevis/editor'
import { formatDateFa } from '@nevis/core'
import { motion } from 'motion/react'
import { Button, Icon, MobileSheet, Screen, useMenu, useUIMotion } from '../ds'
import { useMobileLayout } from '../useMobileLayout'
import { iconNode } from '../ds/iconSet'
import { go } from '../router'
import { t } from '../i18n'
import { getTemplates, templateDoc } from '../shell/oldTemplates'
import { readSynced } from '../workspaceSettings'
import type { Workspace } from '../workspace'

const today = (calendar: 'jalali' | 'gregorian') => {
  const now = new Date()
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  return calendar === 'jalali' ? formatDateFa(date) : date
}

type N = { type?: string; attrs?: Record<string, unknown>; content?: N[]; text?: string }
type Block =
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

const textOf = (n: N | undefined): string => (!n ? '' : (n.text ?? (n.content ?? []).map(textOf).join(' '))).replace(/\s+/g, ' ').trim()

function outline(doc: unknown): Block[] {
  return ((doc as N)?.content ?? []).map((n): Block => {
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
      case 'table': { const rows = n.content ?? []; return { kind: 'table', head: (rows[0]?.content ?? []).map(textOf), rows: Math.max(0, rows.length - 1) } }
      default: return { kind: 'text', text: textOf(n) }
    }
  })
}

type SpecialStarter = 'blank' | 'board' | 'database'
interface Choice {
  id: string
  title: string
  hint: string
  icon: ReactNode
  action: string
  pageTitle?: string
  blocks?: Block[]
  starter?: SpecialStarter
  make: () => { title: string; content: unknown; icon?: string } | null | 'database' | 'board'
}

const Line = ({ width }: { width: number }) => <i className="tpl-line" style={{ inlineSize: width + '%' }} />

function BoardSketch() {
  return (
    <svg className="tpl-board" viewBox="0 0 360 190" aria-hidden="true">
      <rect x="24" y="26" width="104" height="52" rx="10" />
      <path d="M46 47h60M46 59h42" opacity="0.55" />
      <polygon points="180,20 226,52 180,84 134,52" />
      <path d="M128 52h6M226 52h18" />
      <rect x="244" y="26" width="94" height="52" rx="10" />
      <path d="M262 47h58M262 59h36" opacity="0.55" />
      <path d="M180 84v32m0 0-5-6m5 6 5-6" />
      <rect x="112" y="118" width="136" height="50" rx="10" />
      <path d="M134 138h92M134 150h64" opacity="0.55" />
    </svg>
  )
}

function DatabaseSketch() {
  return (
    <div className="tpl-db" aria-hidden="true">
      <b>{t('Title')}</b><b>{t('Status')}</b><b>{t('Tags')}</b>
      <span><Line width={72} /></span><span><i className="tpl-pill" data-tone="accent" /></span><span><Line width={55} /></span>
      <span><Line width={58} /></span><span><i className="tpl-pill" data-tone="muted" /></span><span><Line width={64} /></span>
      <span><Line width={82} /></span><span><i className="tpl-pill" data-tone="accent" /></span><span><Line width={45} /></span>
    </div>
  )
}

function PaperBlock({ block: b }: { block: Block }) {
  switch (b.kind) {
    case 'heading': return b.level <= 1 ? <h2 className="tpl-h tpl-h--1" dir="auto">{b.text}</h2> : <h3 className="tpl-h" dir="auto">{b.text}</h3>
    case 'text': return b.text ? <p className="tpl-p" dir="auto">{b.text} <Line width={28} /></p> : <Line width={72} />
    case 'quote': return <blockquote className="tpl-quote" dir="auto">{b.text || <Line width={60} />}</blockquote>
    case 'hr': return <hr className="tpl-hr" />
    case 'list': {
      const Tag = b.ordered ? 'ol' : 'ul'
      return <Tag className="tpl-list">{b.items.map((x, i) => <li key={i} dir="auto">{x || <Line width={52} />}</li>)}</Tag>
    }
    case 'tasks': return <div className="tpl-tasks">{b.items.map((x, i) => <span key={i} className="tpl-task" dir="auto"><span className="ds-check" aria-hidden="true" />{x.text || <Line width={48} />}</span>)}</div>
    case 'toggle': return <span className="tpl-toggle" dir="auto"><Icon name="chevron-right" size={14} className="ds-flip" /><span>{b.text}</span></span>
    case 'callout': return <div className="tpl-callout" dir="auto">{iconNode(`i:${b.icon}`, 15, <Icon name="callout" size={15} />)}<span>{b.text || <Line width={42} />}</span></div>
    case 'code': return <div className="tpl-code-box" dir="ltr"><span className="tpl-code-lang">{b.language}</span><pre className="tpl-code">{b.text}</pre></div>
    case 'math': return <div className="tpl-math" dir="ltr"><span className="tpl-math-badge">fx</span><code>{b.text}</code></div>
    case 'table': return <div className="tpl-table" style={{ gridTemplateColumns: `repeat(${b.head.length || 2}, 1fr)` }}>{b.head.map((h, i) => <b key={i} dir="auto">{h}</b>)}{Array.from({ length: b.rows * b.head.length }, (_, i) => <span key={i} />)}</div>
  }
}

export function Templates({ ws }: { ws: Workspace }) {
  const mobile = useMobileLayout()
  const [sheetOpen, setSheetOpen] = useState(false)
  const motionOf = useUIMotion()
  const { open: openMenu, menu } = useMenu()
  const dailyDate = today(readSynced(ws).calendar)
  const daily = dailyNoteTemplate(dailyDate, { focus: t("Today's focus"), plan: t("Today's plan"), notes: t('Notes'), review: t('End-of-day review') })
  const empty: Choice[] = [
    { id: 'blank', title: t('Blank page'), hint: t('Start from scratch'), icon: <Icon name="file-text" />, action: t('Create page'), starter: 'blank', make: () => null },
    { id: 'drawing', title: t('Drawing'), hint: t('A blank whiteboard for sketches and diagrams.'), icon: <Icon name="pencil" />, action: t('Create drawing'), starter: 'board', make: () => 'board' },
    ...(!mobile ? [{ id: 'database', title: t('Database'), hint: t('Tables, views, forms and dashboards in one database.'), icon: <Icon name="database" />, action: t('Create database'), starter: 'database' as SpecialStarter, make: () => 'database' as const }] : []),
  ]
  const fromOld: Choice[] = getTemplates().map(tp => { const doc = templateDoc(tp); return { id: tp.id, title: tp.title, hint: tp.desc, icon: iconNode(tp.icon), action: t('Use template'), pageTitle: tp.pageTitle.replace(/[\s—–-]+$/, ''), blocks: outline(doc), make: () => ({ title: tp.pageTitle, content: doc, icon: tp.icon }) } })
  const ready: Choice[] = [
    ...fromOld,
    { id: 'daily', title: t('Daily note'), hint: t('Plan and notes for today'), icon: iconNode('i:calendar'), action: t('Use template'), pageTitle: dailyDate, blocks: outline(daily), make: () => ({ title: dailyDate, content: daily, icon: 'i:calendar' }) },
  ]
  const choices = [...empty, ...ready]
  const [current, setCurrent] = useState(choices[0]!.id)
  const [creating, setCreating] = useState(false)
  const creatingRef = useRef(false)
  const chosen = choices.find(c => c.id === current) ?? choices[0]!
  const list = useRef<HTMLDivElement>(null)
  const pick = async (c: Choice) => {
    const made = c.make()
    if (made === 'database') { go({ name: 'page', id: await ws.newDatabase('') }); return }
    if (made === 'board') { go({ name: 'page', id: await ws.newBoard() }); return }
    if (c.id === 'todo' && made) { go({ name: 'page', id: await ws.newTodoList(made.title) }); return }
    const id = made ? await ws.newTemplatePage(made.title, made.content) : await ws.newPage('')
    if (made?.icon) await ws.setMeta(id, { icon: made.icon })
    go({ name: 'page', id })
  }
  const useChoice = (choice: Choice) => {
    if (creatingRef.current) return
    creatingRef.current = true
    setCreating(true)
    void pick(choice).catch(() => ws.notify(t('Could not complete the action. Please try again.'))).finally(() => { creatingRef.current = false; setCreating(false) })
  }
  const move = (e: ReactKeyboardEvent) => {
    const i = choices.findIndex(c => c.id === current)
    const next = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? choices.length - 1 : -2
    if (next === -2) return
    e.preventDefault()
    const id = choices[Math.max(0, Math.min(choices.length - 1, next))]!.id
    setCurrent(id)
    list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus()
  }
  const option = (c: Choice) => (
    <button key={c.id} onContextMenu={e => { setCurrent(c.id); openMenu([{ label: c.action, onSelect: () => useChoice(c) }], e) }} type="button" role="option" data-id={c.id} data-testid={`template-${c.id}`} aria-selected={c.id === current} tabIndex={c.id === current ? 0 : -1} className="tpl-option"
      onClick={() => setCurrent(c.id)} onDoubleClick={() => useChoice(c)} onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), useChoice(c))}>
      <span className="tpl-option-ic">{c.icon}</span>
      <span className="tpl-option-text"><b dir="auto">{c.title}</b><small dir="auto">{c.hint}</small></span>
    </button>
  )
  if (mobile) {
    const card = (c: Choice) => (
      <button
        key={c.id}
        type="button"
        data-id={c.id}
        data-testid={`template-${c.id}`}
        className={'ios-tpl-card' + (c.id === current ? ' is-active' : '')}
        onClick={() => { setCurrent(c.id); setSheetOpen(true) }}
      >
        <span className="ios-tpl-card-ic">{c.icon}</span>
        <b dir="auto">{c.title}</b>
        <small dir="auto">{c.hint}</small>
      </button>
    )
    return (
      <div className="ios-tpl-screen" data-testid="templates">
        <header className="ios-tpl-head">
          <h1>{t('Templates')}</h1>
          <p>{t('Pick a starting point. The preview shows what the new page will contain.')}</p>
        </header>
        <section className="ios-tpl-section">
          <h2 className="ios-tpl-caption">{t('Start empty')}</h2>
          <div className="ios-tpl-grid">{empty.map(card)}</div>
        </section>
        <section className="ios-tpl-section">
          <h2 className="ios-tpl-caption">{t('Ready-made pages')}</h2>
          <div className="ios-tpl-grid">{ready.map(card)}</div>
        </section>
        <MobileSheet open={sheetOpen} title={chosen.title} onClose={() => setSheetOpen(false)}>
          <div className="ios-tpl-sheet">
            <p className="ios-tpl-sheet-hint" dir="auto">{chosen.hint}</p>
            <div className="tpl-paper ios-tpl-paper">
              <span className="tpl-paper-icon">{chosen.icon}</span>
              <p className="tpl-paper-title" dir="auto" data-empty={!chosen.pageTitle?.trim() || undefined}>{chosen.pageTitle?.trim() || t('Untitled')}</p>
              {chosen.starter === 'board' ? <BoardSketch />
                : chosen.starter === 'database' ? <DatabaseSketch />
                  : !chosen.blocks?.length ? <div className="tpl-blank"><p className="tpl-paper-hint">{t('Start writing, or press / for blocks')}</p><Line width={66} /><Line width={48} /></div>
                    : chosen.blocks.map((b, i) => <PaperBlock key={i} block={b} />)}
            </div>
            <Button variant="primary" className="ios-tpl-use-btn" data-testid="tpl-use" disabled={creating} onClick={() => { setSheetOpen(false); useChoice(chosen) }}>{chosen.action}</Button>
          </div>
        </MobileSheet>
      </div>
    )
  }
  return (
    <Screen width="wide" fill title={t('Templates')} description={t('Pick a starting point. The preview shows what the new page will contain.')}>
      {menu}
      <div className="tpl" data-testid="templates">
        <div ref={list} className="tpl-choices" role="listbox" aria-label={t('Templates')} onKeyDown={move}>
          <div role="group" aria-labelledby="tpl-empty"><h2 id="tpl-empty" className="tpl-group">{t('Start empty')}</h2>{empty.map(option)}</div>
          <div role="group" aria-labelledby="tpl-ready"><h2 id="tpl-ready" className="tpl-group">{t('Ready-made pages')}</h2>{ready.map(option)}</div>
        </div>
        <section className="tpl-preview" aria-label={t('Preview')} aria-live="polite">
          <header className="tpl-preview-head">
            <div className="tpl-preview-title">
              <span className="tpl-option-ic tpl-option-ic--lg">{chosen.icon}</span>
              <div><h2 dir="auto">{chosen.title}</h2><p dir="auto">{chosen.hint}</p></div>
            </div>
            <Button variant="primary" data-testid="tpl-use" disabled={creating} onClick={() => useChoice(chosen)}>{chosen.action}</Button>
          </header>
          <div className="tpl-stage">
            <motion.div key={chosen.id} className="tpl-paper" initial={motionOf.reduced ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={motionOf.transition}>
              <span className="tpl-paper-icon">{chosen.icon}</span>
              <p className="tpl-paper-title" dir="auto" data-empty={!chosen.pageTitle?.trim() || undefined}>{chosen.pageTitle?.trim() || t('Untitled')}</p>
              {chosen.starter === 'board' ? <BoardSketch />
                : chosen.starter === 'database' ? <DatabaseSketch />
                  : !chosen.blocks?.length ? <div className="tpl-blank"><p className="tpl-paper-hint">{t('Start writing, or press / for blocks')}</p><Line width={66} /><Line width={48} /></div>
                    : chosen.blocks.map((b, i) => <PaperBlock key={i} block={b} />)}
            </motion.div>
          </div>
        </section>
      </div>
    </Screen>
  )
}
