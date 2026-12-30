import { useEffect, useRef, useState } from 'react'
import { Icon, MobileSheet, MobileSheetList, SwipeDeleteRow } from '../../ds'
import { t } from '../../i18n'
import { go } from '../../router'
import { ALL_TASKS_SOURCE, useTasksController, type TaskItem } from '../../shared/hooks/useTasksController'
import { PageIcon } from '../../shell/PageIcon'
import type { Workspace } from '../../workspace'
import { getPwaWorkspaceContext } from '../navigation/pwaNavigation'

/**
 * Installed PWA Tasks presentation.
 * Owns touch-oriented source filter chips, status pills, swipe-to-delete rows,
 * long-press/more bottom action sheet, and direct task entry for any selected source.
 */
export function PwaTasks({ ws }: { ws: Workspace }) {
  const [actionTask, setActionTask] = useState<TaskItem | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const saved = getPwaWorkspaceContext(ws.ws).tasks
  const {
    source,
    setSource,
    status,
    setStatus,
    draft,
    setDraft,
    inputRef,
    inboxId,
    counts,
    lists,
    sources,
    page,
    current,
    open,
    done,
    total,
    doneCount,
    pct,
    allOpen,
    num,
    add,
    newList,
    toggle,
    removeTask,
  } = useTasksController(ws, { source: saved.source, status: saved.status })

  useEffect(() => {
    getPwaWorkspaceContext(ws.ws).tasks = { source, status }
  }, [ws.ws, source, status])

  const mobileList = status === 'active' ? open : status === 'done' ? done : [...open, ...done]
  const allChipActive = current.kind === 'all'
  const inboxChipActive = current.kind === 'inbox'
  const sourceKey = current.kind === 'page' ? `page:${current.id}` : current.kind
  const prevSourceKeyRef = useRef(sourceKey)

  useEffect(() => {
    if (prevSourceKeyRef.current === sourceKey) return
    prevSourceKeyRef.current = sourceKey
    const scroller = rootRef.current?.closest<HTMLElement>('.scroller')
    if (scroller && scroller.scrollTop > 0) scroller.scrollTop = 0
  }, [sourceKey])

  const addPlaceholder = current.kind === 'page' && page
    ? t('Add a task to {page}…', { page: page.title || t('Untitled') })
    : t('Add a task to your inbox')

  return (
    <div ref={rootRef} className="ios-tasks-screen" data-testid="tasks">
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
              <Icon name={doneCount === total ? 'check-circle' : 'checklist'} size={16} />
              <span>{t('{done} of {total} done', { done: num(doneCount), total: num(total) })}</span>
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
        <input ref={inputRef} data-testid="task-add" value={draft} onChange={e => setDraft(e.target.value)} placeholder={addPlaceholder} aria-label={t('New task')} dir="auto" autoComplete="off" />
        {draft.trim() && (
          <button type="submit" className="ios-tk-add-up" aria-label={t('Add')}>
            <Icon name="arrow-up" size={14} />
          </button>
        )}
      </form>

      <div className="ios-tk-chips" role="tablist" aria-label={t('Task lists')}>
        <button type="button" className={'ios-tk-chip' + (allChipActive ? ' is-active' : '')} onClick={() => setSource(ALL_TASKS_SOURCE)}>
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
              onDelete={x.pageId === inboxId ? () => removeTask(x) : undefined}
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
              ...(actionTask.pageId === inboxId ? [{ id: 'del', label: t('Delete'), icon: 'trash', danger: true, onSelect: () => removeTask(actionTask) }] : []),
            ]}
            onAfterSelect={() => setActionTask(null)}
          />
        )}
      </MobileSheet>
    </div>
  )
}
