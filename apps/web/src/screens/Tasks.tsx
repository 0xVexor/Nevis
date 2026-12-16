// Tasks, drawn as the old app drew them (tk-*, ds-list rows, the sources in the side panel). Every checklist item of every page; ticking a box
// writes the change into the page itself. (The old inbox and projects are not here yet: they have no place in the new data model.)
import { useContext, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { Button, Checkbox, Icon, IconButton, MobileSheet, MobileSheetList, Screen, SwipeDeleteRow, contextMenuAnchor, useMenu, useUIMotion } from '../ds'
import { useMobileLayout } from '../useMobileLayout'
import { locale, t } from '../i18n'
import { go } from '../router'
import { projectWorkspacePages } from '../shell/adapt'
import { PageContextMenu } from '../shell/pageContextMenu'
import { PanelHost } from '../shell/panelHost'
import { PageIcon } from '../shell/PageIcon'
import type { Page } from '../shell/model'
import type { Workspace } from '../workspace'

type Source = { kind: 'all' } | { kind: 'inbox' } | { kind: 'page'; id: string }
type Status = 'active' | 'done' | 'all'
const ALL: Source = { kind: 'all' }
const SETTLE_MS = 700

export function Tasks({ ws }: { ws: Workspace }) {
  const mobile = useMobileLayout()
  const host = useContext(PanelHost)
  const pageMenu = useContext(PageContextMenu)
  const { open: openMenu, menu } = useMenu()
  const motionOf = useUIMotion()
  const [source, setSource] = useState<Source>(ALL)
  const [status, setStatus] = useState<Status>('all')
  const [showDone, setShowDone] = useState(false)
  const [settling, setSettling] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [actionTask, setActionTask] = useState<(typeof items)[number] | null>(null)
  const addingRef = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const pages = useMemo(() => new Map(projectWorkspacePages(ws, false).map(p => [p.id, p])), [ws.data, ws.search.ready, ws.search.progress.done]) // eslint-disable-line react-hooks/exhaustive-deps
  const raw = ws.search.tasks()
  const inboxId = ws.inboxId() ?? ''
  const pageIndexes = new Map<string, number>()
  const createdAt = new Map(ws.data.pages.map(page => [page.id, page.createdAt]))
  const items = raw.map(({ page: pageId, task }) => {
    const index = pageIndexes.get(pageId) ?? 0
    pageIndexes.set(pageId, index + 1)
    return { key: `${pageId}:${task.blockId || index}`, text: task.text, checked: task.checked, dir: task.dir, page: pages.get(pageId), blockId: task.blockId ?? '', pageId, index }
  }).filter(item => item.text).sort((a, b) => (createdAt.get(a.pageId) ?? 0) - (createdAt.get(b.pageId) ?? 0) || a.pageId.localeCompare(b.pageId) || a.index - b.index)
  const num = (n: number) => n.toLocaleString(locale())
  const counts = new Map<string, number>()
  for (const x of items) if (!x.checked) counts.set(x.pageId, (counts.get(x.pageId) ?? 0) + 1)
  const withTasks = [...new Set(items.map(x => x.pageId))].filter(id => id !== inboxId).map(id => pages.get(id)).filter((p): p is Page => !!p)
  const lists = [...pages.values()].filter(p => p.kind === 'todo' && !p.deletedAt)
  const sources = withTasks.filter(p => p.kind !== 'todo')
  const page = source.kind === 'page' ? pages.get(source.id) : undefined
  const current: Source = source.kind === 'page' && !page ? ALL : source
  const shown = items.filter(x => current.kind === 'all' || (current.kind === 'inbox' ? x.pageId === inboxId : x.pageId === current.id))
  const canAdd = mobile || current.kind === 'all' || current.kind === 'inbox'
  const add = () => {
    const text = draft.trim()
    if (!text || addingRef.current) return
    addingRef.current = true
    const targetPromise = current.kind === 'page' ? Promise.resolve(current.id) : ws.ensureInbox()
    void targetPromise.then(id => ws.appendTask(id, text)).then(() => {
      setDraft(currentDraft => currentDraft.trim() === text ? '' : currentDraft)
    }).catch(() => ws.notify(t('Could not complete the action. Please try again.'))).finally(() => { addingRef.current = false })
    input.current?.focus()
  }
  const newList = () => void ws.newTodoList(t('New list')).then(id => go({ name: 'page', id }))
  const open = shown.filter(x => !x.checked || settling.includes(x.key))
  const done = shown.filter(x => x.checked && !settling.includes(x.key))
  const total = shown.length
  const pct = total ? Math.round((shown.filter(x => x.checked).length / total) * 100) : 0
  const allOpen = items.filter(x => !x.checked).length
  const toggle = (x: (typeof items)[number], next: boolean) => {
    if (next) { setSettling(s => [...s, x.key]); window.setTimeout(() => setSettling(s => s.filter(k => k !== x.key)), SETTLE_MS) }
    void ws.setTaskChecked(x.pageId, x.blockId, next, x.index)
  }
  const row = (x: (typeof items)[number]) => (
    <motion.div key={x.key} className="ds-list-row tk-row" data-testid="task-row" data-done={x.checked || undefined} style={{ '--depth': 0 } as CSSProperties}
      onContextMenu={e => openMenu([
        { label: x.checked ? 'Mark incomplete' : 'Mark complete', icon: <Icon name={x.checked ? 'undo' : 'check'} />, onSelect: () => toggle(x, !x.checked) },
        { label: 'Open source page', icon: <Icon name="file" />, onSelect: () => go({ name: 'page', id: x.pageId }) },
        ...(x.pageId === inboxId ? [{ label: 'Delete', danger: true, icon: <Icon name="trash" />, onSelect: () => void ws.removeTask(x.pageId, x.blockId) }] : []),
      ], e)}
      layout={motionOf.reduced ? false : 'position'} initial={motionOf.reduced ? false : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={motionOf.reduced ? undefined : { opacity: 0, height: 0 }} transition={{ ...motionOf.transition, layout: motionOf.spring }}>
      <Checkbox checked={x.checked} onChange={next => toggle(x, next)} className="tk-check"><span className="tk-text" dir={x.dir ?? 'auto'}>{x.text}</span></Checkbox>
      {x.pageId === inboxId && <IconButton label={t('Delete')} className="tk-del" onClick={() => void ws.removeTask(x.pageId, x.blockId)}><Icon name="trash" size={16} /></IconButton>}
      {current.kind === 'all' && <button type="button" className="tk-from" dir={x.page?.titleDir ?? 'auto'} onClick={() => setSource(x.pageId === inboxId ? { kind: 'inbox' } : { kind: 'page', id: x.pageId })} title={t('Show only this list')}>{x.pageId === inboxId ? t('Inbox') : x.page?.title || t('Untitled')}</button>}
    </motion.div>
  )
  const sourceButton = (id: Source, icon: ReactNode, name: string, count: number, nameDir?: 'rtl' | 'ltr') => (
    <button key={id.kind === 'page' ? id.id : id.kind} type="button" className="tk-source" aria-current={(current.kind === id.kind && (id.kind !== 'page' || (current.kind === 'page' && current.id === id.id))) || undefined} onClick={() => { setSource(id); setShowDone(false) }} onContextMenu={id.kind === 'page' && pageMenu ? e => pageMenu(id.id, contextMenuAnchor(e)) : undefined}>
      <span className="tk-source-ic">{icon}</span><span className="tk-source-name" dir={nameDir ?? 'auto'}>{name}</span>{count > 0 && <span className="ds-badge">{num(count)}</span>}
    </button>
  )
  const sourcesNav = (
    <nav className="tk-sources" aria-label={t('Task lists')}>
      {sourceButton(ALL, <Icon name="checklist" size={17} />, t('All tasks'), allOpen)}
      {sourceButton({ kind: 'inbox' }, <Icon name="inbox" size={17} />, t('Inbox'), counts.get(inboxId) ?? 0)}
      <h2 className="tk-sources-title">{t('Lists')}</h2>
      {lists.map(p => sourceButton({ kind: 'page', id: p.id }, <PageIcon page={p} />, p.title || t('Untitled'), counts.get(p.id) ?? 0, p.titleDir))}
      <button type="button" className="tk-source tk-source-new" data-testid="new-list" onClick={newList}><span className="tk-source-ic"><Icon name="plus" size={16} /></span><span className="tk-source-name">{t('New list')}</span></button>
      {sources.length > 0 && <h2 className="tk-sources-title">{t('In pages')}</h2>}
      {sources.map(p => sourceButton({ kind: 'page', id: p.id }, <PageIcon page={p} />, p.title || t('Untitled'), counts.get(p.id) ?? 0, p.titleDir))}
    </nav>
  )
  const title = current.kind === 'all' ? t('All tasks') : current.kind === 'inbox' ? t('Inbox') : page?.title || t('Untitled')
  if (mobile) {
    const doneNum = shown.filter(x => x.checked).length
    const mobileList = status === 'active' ? open : status === 'done' ? done : [...open, ...done]
    const allChipActive = current.kind === 'all'
    const inboxChipActive = current.kind === 'inbox'
    const addPlaceholder = current.kind === 'page' && page
      ? t('Add a task to {page}…', { page: page.title || t('Untitled') })
      : t('Add a task to your inbox')
    return (
      <div className="ios-tasks-screen" data-testid="tasks">
        <header className="ios-tk-header">
          <div className="ios-tk-header-copy">
            <h1>{t('Tasks')}</h1>
            <p>{allOpen ? t('{n} open across your pages and inbox', { n: num(allOpen) }) : t('All caught up across your pages')}</p>
          </div>
          {page && (
            <button type="button" className="ios-tk-open-pill" onClick={() => go({ name: 'page', id: page.id })}>
              <span>{t('Open source page')}</span>
              <Icon name="arrow-up-right" size={13} className="ds-flip" />
            </button>
          )}
        </header>

        {total > 0 && (
          <div className="ios-tk-hero">
            <div className="ios-tk-hero-top">
              <div className="ios-tk-hero-label">
                <Icon name={doneNum === total ? 'check-circle' : 'checklist'} size={16} />
                <span>{t('{done} of {total} done', { done: num(doneNum), total: num(total) })}</span>
              </div>
              <span className="ios-tk-pct">{num(pct)}%</span>
            </div>
            <div className="ios-tk-progress" role="progressbar" aria-label={t('Tasks done')} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <i style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}

        <form className="ios-tk-add" onSubmit={e => { e.preventDefault(); add() }}>
          <span className="ios-tk-add-ic" aria-hidden="true"><Icon name="plus" size={14} /></span>
          <input ref={input} data-testid="task-add" value={draft} onChange={e => setDraft(e.target.value)} placeholder={addPlaceholder} aria-label={t('New task')} dir="auto" autoComplete="off" />
          {draft.trim() && (
            <button type="submit" className="ios-tk-add-up" aria-label={t('Add')}>
              <Icon name="arrow-up" size={14} />
            </button>
          )}
        </form>

        <div className="ios-tk-chips" role="tablist" aria-label={t('Task lists')}>
          <button type="button" className={'ios-tk-chip' + (allChipActive ? ' is-active' : '')} onClick={() => setSource(ALL)}>
            <Icon name="checklist" size={14} />
            <span>{t('All')}</span>
            {allOpen > 0 && <em>{num(allOpen)}</em>}
          </button>
          <button type="button" className={'ios-tk-chip' + (inboxChipActive ? ' is-active' : '')} onClick={() => setSource({ kind: 'inbox' })}>
            <Icon name="inbox" size={14} />
            <span>{t('Inbox')}</span>
            {(counts.get(inboxId) ?? 0) > 0 && <em>{num(counts.get(inboxId) ?? 0)}</em>}
          </button>
          {[...lists, ...sources].map(p => {
            const active = current.kind === 'page' && current.id === p.id
            const cnt = counts.get(p.id) ?? 0
            return (
              <button key={p.id} type="button" className={'ios-tk-chip' + (active ? ' is-active' : '')} onClick={() => setSource({ kind: 'page', id: p.id })}>
                <span className="ios-tk-chip-ic"><PageIcon page={p} /></span>
                <span dir={p.titleDir ?? 'auto'}>{p.title || t('Untitled')}</span>
                {cnt > 0 && <em>{num(cnt)}</em>}
              </button>
            )
          })}
          <button type="button" className="ios-tk-chip is-new" data-testid="new-list" onClick={newList}>
            <Icon name="plus" size={14} />
            <span>{t('New list')}</span>
          </button>
        </div>

        <div className="ios-tk-status-pills" role="tablist" aria-label={t('Task status')}>
          {(['all', 'active', 'done'] as const).map(v => (
            <button key={v} type="button" role="tab" aria-selected={status === v} className={'ios-tk-status-pill' + (status === v ? ' is-active' : '')} onClick={() => setStatus(v)}>
              {t(v === 'active' ? 'Active' : v === 'done' ? 'Done tasks filter' : 'All')}
            </button>
          ))}
        </div>

        {mobileList.length === 0 ? (
          <div className="ios-empty-card" data-testid="tasks-empty">
            <span className="ios-empty-ic"><Icon name={total ? 'check-circle' : 'checklist'} size={26} /></span>
            <b>{total ? t('All caught up') : t('No tasks here yet')}</b>
            <p>{t('Type one above, or add a checklist to any page with /todo')}</p>
          </div>
        ) : (
          <div className="ios-grouped-card">
            {mobileList.map(x => (
              <SwipeDeleteRow
                key={x.key}
                onDelete={x.pageId === inboxId ? () => void ws.removeTask(x.pageId, x.blockId) : undefined}
                onLongPress={() => setActionTask(x)}
              >
                <div className={'ios-tk-row' + (x.checked ? ' is-done' : '')} data-testid="task-row" data-done={x.checked || undefined}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={x.checked}
                    className={'ios-tk-check' + (x.checked ? ' is-checked' : '')}
                    onClick={() => toggle(x, !x.checked)}
                    aria-label={x.text}
                  >
                    {x.checked && <Icon name="check" size={13} />}
                  </button>
                  <div className="ios-tk-body">
                    <button type="button" className="ios-tk-text-btn" onClick={() => toggle(x, !x.checked)}>
                      <span dir={x.dir ?? 'auto'}>{x.text}</span>
                    </button>
                    {current.kind === 'all' && (
                      <button type="button" className="ios-tk-source-tag" onClick={() => go({ name: 'page', id: x.pageId })}>
                        <Icon name={x.pageId === inboxId ? 'inbox' : 'file'} size={11} />
                        <span dir={x.page?.titleDir ?? 'auto'}>{x.pageId === inboxId ? t('Inbox') : x.page?.title || t('Untitled')}</span>
                      </button>
                    )}
                  </div>
                  <button type="button" className="ios-page-row-more" aria-label={t('More')} onClick={() => setActionTask(x)}>
                    <Icon name="more-horizontal" size={16} />
                  </button>
                </div>
              </SwipeDeleteRow>
            ))}
          </div>
        )}

        <MobileSheet open={!!actionTask} title={actionTask?.text || t('Tasks')} onClose={() => setActionTask(null)}>
          {actionTask && (
            <MobileSheetList
              items={[
                { id: 'toggle', label: t(actionTask.checked ? 'Mark incomplete' : 'Mark complete'), icon: actionTask.checked ? 'undo' : 'check', onSelect: () => toggle(actionTask, !actionTask.checked) },
                { id: 'open-src', label: t('Open source page'), icon: 'file', onSelect: () => go({ name: 'page', id: actionTask.pageId }) },
                ...(actionTask.pageId === inboxId ? [{ id: 'del', label: t('Delete'), icon: 'trash', danger: true, onSelect: () => void ws.removeTask(actionTask.pageId, actionTask.blockId) }] : []),
              ]}
              onAfterSelect={() => setActionTask(null)}
            />
          )}
        </MobileSheet>
      </div>
    )
  }
  return (
    <Screen width="wide" title={t('Tasks')} description={allOpen ? t('{n} open across your pages and inbox', { n: num(allOpen) }) : t('Checklist items from all your pages appear here.')}>
      <div className="tk" data-testid="tasks">
        {host && createPortal(sourcesNav, host)}
        <section className="tk-main" aria-labelledby="tk-title">
          <header className="tk-main-head">
            <div className="tk-main-title"><h2 id="tk-title" dir={page?.titleDir ?? 'auto'}>{title}</h2><p>{total ? t('{done} of {total} done', { done: num(shown.filter(x => x.checked).length), total: num(total) }) : t('Nothing here yet')}</p></div>
            {page && <Button variant="ghost" size="sm" icon={<Icon name="arrow-up-right" size={15} className="ds-flip" />} onClick={() => go({ name: 'page', id: page.id })}>{t('Open page')}</Button>}
          </header>
          {total > 0 && <div className="ds-progress tk-progress" role="progressbar" aria-label={t('Tasks done')} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ inlineSize: pct + '%' }} /></div>}
          {canAdd && (
            <form className="tk-add" onSubmit={e => { e.preventDefault(); add() }}>
              <Icon name="plus" size={18} />
              <input ref={input} data-testid="task-add" value={draft} onChange={e => setDraft(e.target.value)} placeholder={t('Add a task to your inbox')} aria-label={t('New task')} dir="auto" autoComplete="off" />
              {draft.trim() && <kbd className="ds-kbd">{t('Enter')}</kbd>}
            </form>
          )}
          <div className="tk-status" role="group" aria-label={t('Task status')}>
            {(['active', 'done', 'all'] as const).map(v => <Button key={v} size="sm" variant="ghost" aria-pressed={status === v} onClick={() => setStatus(v)}>{t(v === 'active' ? 'Active' : v === 'done' ? 'Done' : 'All')}</Button>)}
          </div>
          {status !== 'done' && (open.length > 0 ? <div className="ds-list ds-list--framed tk-list"><AnimatePresence initial={false}>{open.map(row)}</AnimatePresence></div> : (
            <div className="ds-empty ds-empty--framed" data-testid="tasks-empty"><Icon name={total ? 'check-circle' : 'checklist'} /><b>{total ? t('All caught up') : t('No tasks here yet')}</b><span>{total ? t('Every task here is done') : canAdd ? t('Type one above, or add a checklist to any page with /todo') : t('Open the page and add a checklist with /todo')}</span></div>
          ))}
          {status === 'done' && (done.length ? <div className="ds-list ds-list--framed tk-list"><AnimatePresence initial={false}>{done.map(row)}</AnimatePresence></div> : <div className="ds-empty ds-empty--framed"><b>{t('No completed tasks')}</b></div>)}
          {status === 'all' && done.length > 0 && (
            <div className="tk-done">
              <button type="button" className="tk-done-toggle" aria-expanded={showDone} onClick={() => setShowDone(v => !v)}><Icon name="chevron-right" size={15} className="tk-done-chev ds-flip" />{t('Completed')}<span className="ds-badge">{num(done.length)}</span></button>
              <AnimatePresence initial={false}>{showDone && <motion.div key="done" className="tk-done-body" initial={motionOf.reduced ? false : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={motionOf.reduced ? undefined : { opacity: 0, height: 0 }} transition={motionOf.transition}><div className="ds-list ds-list--framed tk-list"><AnimatePresence initial={false}>{done.map(row)}</AnimatePresence></div></motion.div>}</AnimatePresence>
            </div>
          )}
        </section>
      </div>
      {menu}
    </Screen>
  )
}
