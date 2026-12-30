import { useContext, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { Button, Checkbox, Icon, IconButton, Screen, contextMenuAnchor, useMenu, useUIMotion } from '../../ds'
import { t } from '../../i18n'
import { go } from '../../router'
import { ALL_TASKS_SOURCE, useTasksController, type TaskItem, type TaskSource } from '../../shared/hooks/useTasksController'
import { PageContextMenu } from '../../shell/pageContextMenu'
import { PanelHost } from '../../shell/panelHost'
import { PageIcon } from '../../shell/PageIcon'
import type { Workspace } from '../../workspace'

/**
 * Browser Web & Tauri Desktop Tasks presentation.
 * Owns desktop panel-host source navigation, inline keyboard inbox entry,
 * collapsible completed section, and right-click context menus.
 */
export function WebTasks({ ws }: { ws: Workspace }) {
  const host = useContext(PanelHost)
  const pageMenu = useContext(PageContextMenu)
  const { open: openMenu, menu } = useMenu()
  const motionOf = useUIMotion()
  const [showDone, setShowDone] = useState(false)

  const {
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
    title,
    num,
    add,
    newList,
    toggle,
    removeTask,
  } = useTasksController(ws)

  const canAdd = current.kind === 'all' || current.kind === 'inbox'

  const row = (x: TaskItem) => (
    <motion.div
      key={x.key}
      className="ds-list-row tk-row"
      data-testid="task-row"
      data-done={x.checked || undefined}
      style={{ '--depth': 0 } as CSSProperties}
      onContextMenu={e => openMenu([
        { label: x.checked ? 'Mark incomplete' : 'Mark complete', icon: <Icon name={x.checked ? 'undo' : 'check'} />, onSelect: () => toggle(x, !x.checked) },
        { label: 'Open source page', icon: <Icon name="file" />, onSelect: () => go({ name: 'page', id: x.pageId }) },
        ...(x.pageId === inboxId ? [{ label: 'Delete', danger: true, icon: <Icon name="trash" />, onSelect: () => removeTask(x) }] : []),
      ], e)}
      layout={motionOf.reduced ? false : 'position'}
      initial={motionOf.reduced ? false : { opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={motionOf.reduced ? undefined : { opacity: 0, height: 0 }}
      transition={{ ...motionOf.transition, layout: motionOf.spring }}
    >
      <Checkbox checked={x.checked} onChange={next => toggle(x, next)} className="tk-check">
        <span className="tk-text" dir={x.dir ?? 'auto'}>{x.text}</span>
      </Checkbox>
      {x.pageId === inboxId && (
        <IconButton label={t('Delete')} className="tk-del" onClick={() => removeTask(x)}>
          <Icon name="trash" size={16} />
        </IconButton>
      )}
      {current.kind === 'all' && (
        <button
          type="button"
          className="tk-from"
          dir={x.page?.titleDir ?? 'auto'}
          onClick={() => setSource(x.pageId === inboxId ? { kind: 'inbox' } : { kind: 'page', id: x.pageId })}
          title={t('Show only this list')}
        >
          {x.pageId === inboxId ? t('Inbox') : x.page?.title || t('Untitled')}
        </button>
      )}
    </motion.div>
  )

  const sourceButton = (id: TaskSource, icon: ReactNode, name: string, count: number, nameDir?: 'rtl' | 'ltr') => (
    <button
      key={id.kind === 'page' ? id.id : id.kind}
      type="button"
      className="tk-source"
      aria-current={(current.kind === id.kind && (id.kind !== 'page' || (current.kind === 'page' && current.id === id.id))) || undefined}
      onClick={() => { setSource(id); setShowDone(false) }}
      onContextMenu={id.kind === 'page' && pageMenu ? e => pageMenu(id.id, contextMenuAnchor(e)) : undefined}
    >
      <span className="tk-source-ic">{icon}</span>
      <span className="tk-source-name" dir={nameDir ?? 'auto'}>{name}</span>
      {count > 0 && <span className="ds-badge">{num(count)}</span>}
    </button>
  )

  const sourcesNav = (
    <nav className="tk-sources" aria-label={t('Task lists')}>
      {sourceButton(ALL_TASKS_SOURCE, <Icon name="checklist" size={17} />, t('All tasks'), allOpen)}
      {sourceButton({ kind: 'inbox' }, <Icon name="inbox" size={17} />, t('Inbox'), counts.get(inboxId) ?? 0)}
      <h2 className="tk-sources-title">{t('Lists')}</h2>
      {lists.map(p => sourceButton({ kind: 'page', id: p.id }, <PageIcon page={p} />, p.title || t('Untitled'), counts.get(p.id) ?? 0, p.titleDir))}
      <button type="button" className="tk-source tk-source-new" data-testid="new-list" onClick={newList}>
        <span className="tk-source-ic"><Icon name="plus" size={16} /></span>
        <span className="tk-source-name">{t('New list')}</span>
      </button>
      {sources.length > 0 && <h2 className="tk-sources-title">{t('In pages')}</h2>}
      {sources.map(p => sourceButton({ kind: 'page', id: p.id }, <PageIcon page={p} />, p.title || t('Untitled'), counts.get(p.id) ?? 0, p.titleDir))}
    </nav>
  )

  return (
    <Screen width="wide" title={t('Tasks')} description={allOpen ? t('{n} open across your pages and inbox', { n: num(allOpen) }) : t('Checklist items from all your pages appear here.')}>
      <div className="tk" data-testid="tasks">
        {host && createPortal(sourcesNav, host)}
        <section className="tk-main" aria-labelledby="tk-title">
          <header className="tk-main-head">
            <div className="tk-main-title">
              <h2 id="tk-title" dir={page?.titleDir ?? 'auto'}>{title}</h2>
              <p>{total ? t('{done} of {total} done', { done: num(doneCount), total: num(total) }) : t('Nothing here yet')}</p>
            </div>
            {page && (
              <Button variant="ghost" size="sm" icon={<Icon name="arrow-up-right" size={15} className="ds-flip" />} onClick={() => go({ name: 'page', id: page.id })}>
                {t('Open page')}
              </Button>
            )}
          </header>
          {total > 0 && (
            <div className="ds-progress tk-progress" role="progressbar" aria-label={t('Tasks done')} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <i style={{ inlineSize: pct + '%' }} />
            </div>
          )}
          {canAdd && (
            <form className="tk-add" onSubmit={e => { e.preventDefault(); add() }}>
              <Icon name="plus" size={18} />
              <input ref={inputRef} data-testid="task-add" value={draft} onChange={e => setDraft(e.target.value)} placeholder={t('Add a task to your inbox')} aria-label={t('New task')} dir="auto" autoComplete="off" />
              {draft.trim() && <kbd className="ds-kbd">{t('Enter')}</kbd>}
            </form>
          )}
          <div className="tk-status" role="group" aria-label={t('Task status')}>
            {(['active', 'done', 'all'] as const).map(v => (
              <Button key={v} size="sm" variant="ghost" aria-pressed={status === v} onClick={() => setStatus(v)}>
                {t(v === 'active' ? 'Active' : v === 'done' ? 'Done' : 'All')}
              </Button>
            ))}
          </div>
          {status !== 'done' && (open.length > 0 ? (
            <div className="ds-list ds-list--framed tk-list"><AnimatePresence initial={false}>{open.map(row)}</AnimatePresence></div>
          ) : (
            <div className="ds-empty ds-empty--framed" data-testid="tasks-empty">
              <Icon name={total ? 'check-circle' : 'checklist'} />
              <b>{total ? t('All caught up') : t('No tasks here yet')}</b>
              <span>{total ? t('Every task here is done') : canAdd ? t('Type one above, or add a checklist to any page with /todo') : t('Open the page and add a checklist with /todo')}</span>
            </div>
          ))}
          {status === 'done' && (done.length ? (
            <div className="ds-list ds-list--framed tk-list"><AnimatePresence initial={false}>{done.map(row)}</AnimatePresence></div>
          ) : (
            <div className="ds-empty ds-empty--framed"><b>{t('No completed tasks')}</b></div>
          ))}
          {status === 'all' && done.length > 0 && (
            <div className="tk-done">
              <button type="button" className="tk-done-toggle" aria-expanded={showDone} onClick={() => setShowDone(v => !v)}>
                <Icon name="chevron-right" size={15} className="tk-done-chev ds-flip" />
                {t('Completed')}
                <span className="ds-badge">{num(done.length)}</span>
              </button>
              <AnimatePresence initial={false}>
                {showDone && (
                  <motion.div
                    key="done"
                    className="tk-done-body"
                    initial={motionOf.reduced ? false : { opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={motionOf.reduced ? undefined : { opacity: 0, height: 0 }}
                    transition={motionOf.transition}
                  >
                    <div className="ds-list ds-list--framed tk-list"><AnimatePresence initial={false}>{done.map(row)}</AnimatePresence></div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </section>
      </div>
      {menu}
    </Screen>
  )
}
