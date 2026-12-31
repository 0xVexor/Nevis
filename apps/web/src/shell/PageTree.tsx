import { contextMenuAnchor } from '../ds'
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import type { Page } from './model'
import type { PageIndex } from './pageIndex'
import { PageIcon } from './PageIcon'
import { AnimatePresence, motion } from 'motion/react'
import { cx, dirOf, useUIMotion, Icon } from '../ds'
import { t } from '../i18n'

export interface RowProps {
  page: Page
  depth: number
  index: PageIndex
  currentId: string
  /** the selected row (a click, the arrow keys); a double-click or Enter opens it */
  selectedId: string | null
  onSelect: (id: string) => void
  /** the "Open with a single click" option: a click on a page opens it straight away */
  openOnClick: boolean
  collapsed: Set<string>
  onToggle: (id: string) => void
  /** focus: move the keys to the opened page (Enter, a double-click); a single-click open leaves them in the tree, like a preview */
  onOpen: (id: string, focus?: boolean) => void
  onAdd: (parentId: string) => void
  onMenu: (id: string, rect: DOMRect) => void
}

export const NO_KIDS: Page[] = []
export const WORKSPACE_ROOT_ID = '__workspace_root__'

type TreeDrag = { pageId: string; pointerId: number; x: number; y: number; active: boolean }
type TreeDrop = { row: HTMLElement; zone: 'inside' | 'before' | 'after'; parent: string | null; before: string | null }
export const isBox = (index: PageIndex, p: Page) => p.kind === 'folder' || (index.kids.get(p.id) ?? NO_KIDS).length > 0 // holds other pages

/**
 * What every row of the tree shares, IntelliJ style: a click selects (or opens, with "Open with a single click"), a double-click
 * opens a page or opens and closes a folder; rows are tree items the keyboard moves through (see TreeFrame).
 */
function rowBehaviour(props: Omit<RowProps, 'page' | 'depth'>, page: Page, box: boolean, open: boolean, level: number) {
  const folder = page.kind === 'folder'
  return {
    role: 'treeitem',
    tabIndex: -1,
    'aria-selected': page.id === props.selectedId,
    'aria-expanded': box ? open : undefined,
    'aria-level': level,
    onClick: () => (props.openOnClick && !folder ? (props.onSelect(page.id), props.onOpen(page.id)) : props.onSelect(page.id)),
    onDoubleClick: () => (folder ? props.onToggle(page.id) : props.onOpen(page.id, true)),
    onContextMenu: (e: MouseEvent) => { props.onSelect(page.id); props.onMenu(page.id, contextMenuAnchor(e)) },
  } as const
}

/**
 * The frame around the page tree: keyboard and quick search, like IntelliJ's project view.
 * ↑ ↓ move, → opens a folder or steps into it, ← closes it or steps out to its parent, Home / End, Enter opens, the menu key
 * (or Shift+F10) opens the row's menu, and typing finds the next row whose title contains the letters typed (Esc clears).
 */
export function TreeFrame({
  label,
  selectedId,
  onSelect,
  onOpen,
  onToggle,
  onMenu,
  isOpenBox,
  parentOf,
  index,
  onMove,
  className,
  children,
}: {
  label: string
  selectedId: string | null
  onSelect: (id: string) => void
  onOpen: (id: string, focus?: boolean) => void
  onToggle: (id: string) => void
  onMenu: (id: string, rect: DOMRect) => void
  /** null: not a folder or a page with subpages; otherwise whether it is open */
  isOpenBox: (id: string) => boolean | null
  parentOf: (id: string) => string | null
  index: PageIndex
  onMove: (id: string, parentId: string | null, beforeId: string | null) => void
  className?: string
  children: ReactNode
}) {
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<TreeDrag | null>(null)
  const highlighted = useRef<TreeDrop | null>(null)
  const suppressClick = useRef(false)
  const [search, setSearch] = useState({ query: '', found: true })
  const query = search.query
  // the letters typed so far live in a ref too: keys can arrive faster than React re-renders
  const typed = useRef('')
  const setQuery = (q: string, found = true) => {
    typed.current = q
    setSearch({ query: q, found })
  }
  const idle = useRef(0)
  const rows = () => [...(frame.current?.querySelectorAll<HTMLElement>('[data-tree-page]') ?? [])]
  const rowOf = (id: string | null) => (id ? rows().find((r) => r.dataset.treePage === id) : undefined)
  const go = (row: HTMLElement | undefined) => {
    if (!row) return
    onSelect(row.dataset.treePage!)
    row.focus({ preventScroll: true })
    row.scrollIntoView({ block: 'nearest' })
  }
  const clearSoon = () => {
    window.clearTimeout(idle.current)
    idle.current = window.setTimeout(() => setQuery(''), 2500)
  }
  const find = (q: string, from: number) => {
    const all = rows(),
      n = all.length,
      needle = q.toLocaleLowerCase()
    for (let i = 0; i < n; i++) {
      const row = all[(from + i) % n]
      if (row && (row.querySelector('.ntitle')?.textContent ?? '').toLocaleLowerCase().includes(needle)) return row
    }
  }
  useEffect(() => () => window.clearTimeout(idle.current), [])

  const setDrop = (drop: TreeDrop | null) => {
    if (drop?.row === highlighted.current?.row && drop?.zone === highlighted.current?.zone) return
    if (highlighted.current) delete highlighted.current.row.dataset.treeDrop
    if (drop) drop.row.dataset.treeDrop = drop.zone
    highlighted.current = drop
  }

  const targetAt = (x: number, y: number, dragged: string): TreeDrop | null => {
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-tree-page]')
    const target = row?.dataset.treePage
    if (!row || !target || target === dragged || !frame.current?.contains(row)) return null
    if (target === WORKSPACE_ROOT_ID) {
      return { row, zone: 'inside', parent: null, before: null }
    }

    const rect = row.getBoundingClientRect()
    const position = (y - rect.top) / rect.height
    const zone = position < 0.28 ? 'before' : position > 0.72 ? 'after' : 'inside'
    const container = zone === 'inside' ? target : parentOf(target)
    const seen = new Set<string>()
    for (let id = container; id && id !== WORKSPACE_ROOT_ID; id = parentOf(id)) {
      if (id === dragged || seen.has(id)) return null
      seen.add(id)
    }
    const parent = container === WORKSPACE_ROOT_ID ? null : container
    if (zone === 'inside') return { row, zone, parent, before: null }
    const siblings = index.kids.get(parent) ?? NO_KIDS
    const at = siblings.findIndex(page => page.id === target)
    if (at < 0) return null
    const before = zone === 'before' ? target : siblings.slice(at + 1).find(page => page.id !== dragged)?.id ?? null
    return { row, zone, parent, before }
  }

  const startDrag = (e: PointerEvent<HTMLDivElement>) => {
    suppressClick.current = false
    if (e.button !== 0 || e.pointerType === 'touch' || drag.current || (e.target as Element).closest('button')) return
    const row = (e.target as Element).closest<HTMLElement>('[data-tree-page]')
    const pageId = row?.dataset.treePage
    if (!row || !pageId || pageId === WORKSPACE_ROOT_ID) return
    drag.current = { pageId, pointerId: e.pointerId, x: e.clientX, y: e.clientY, active: false }
    row.setPointerCapture(e.pointerId)
  }

  const trackDrag = (e: PointerEvent<HTMLDivElement>) => {
    const gesture = drag.current
    if (!gesture || gesture.pointerId !== e.pointerId) return
    if (!gesture.active) {
      if (Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) < 5) return
      gesture.active = true
      suppressClick.current = true
      onSelect(gesture.pageId)
    }
    setDrop(targetAt(e.clientX, e.clientY, gesture.pageId))
  }

  const finishDrag = (e?: PointerEvent<HTMLDivElement>, commit = false) => {
    const gesture = drag.current
    if (!gesture || (e && gesture.pointerId !== e.pointerId)) return
    drag.current = null
    setDrop(null)
    if (!gesture.active || !commit || !e) return
    const drop = targetAt(e.clientX, e.clientY, gesture.pageId)
    if (drop) onMove(gesture.pageId, drop.parent, drop.before)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && drag.current) {
      e.preventDefault()
      e.stopPropagation()
      finishDrag()
      return
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const all = rows()
    const at = all.findIndex((r) => r.dataset.treePage === selectedId)
    const id = at >= 0 ? all[at]!.dataset.treePage! : null
    const take = () => (e.preventDefault(), e.stopPropagation())
    switch (e.key) {
      case 'ArrowDown':
        take()
        return go(all[Math.min(all.length - 1, at + 1)] ?? all[0])
      case 'ArrowUp':
        take()
        return go(all[Math.max(0, at - 1)] ?? all[0])
      case 'Home':
        take()
        return go(all[0])
      case 'End':
        take()
        return go(all[all.length - 1])
      case 'ArrowRight':
      case 'ArrowLeft': {
        if (!id) return
        take()
        // in a right-to-left interface the arrows swap meaning, as they do on screen
        const into = (e.key === 'ArrowRight') !== (getComputedStyle(frame.current!).direction === 'rtl')
        const open = isOpenBox(id)
        if (into) return open === false ? onToggle(id) : open ? go(all[at + 1]) : undefined
        if (open) return onToggle(id)
        return go(rowOf(parentOf(id)))
      }
      case 'Enter':
        if (!id) return
        take()
        return all[at]!.classList.contains('folder') ? onToggle(id) : onOpen(id, true)
      case 'ContextMenu':
        if (!id) return
        take()
        return onMenu(id, all[at]!.getBoundingClientRect())
      case 'F10':
        if (!e.shiftKey || !id) return
        take()
        return onMenu(id, all[at]!.getBoundingClientRect())
      case 'Escape':
        if (!typed.current) return
        take()
        return setQuery('')
      case 'Backspace':
        if (!typed.current) return
        take()
        {
          const shorter = typed.current.slice(0, -1)
          setQuery(shorter, !shorter || !!find(shorter, 0))
        }
        return clearSoon()
    }
    if (e.key.length === 1 && (e.key !== ' ' || typed.current)) {
      take()
      const next = typed.current + e.key
      const hit = find(next, Math.max(0, at)) // stay on the current row while it still matches
      setQuery(next, !!hit)
      clearSoon()
      if (hit) go(hit)
    }
  }

  return (
    <div
      ref={frame}
      role="tree"
      aria-label={label}
      tabIndex={0}
      className={cx('tree-in', className)}
      onKeyDown={onKeyDown}
      onDragStart={e => e.preventDefault()}
      onPointerDown={startDrag}
      onPointerMove={trackDrag}
      onPointerUp={e => finishDrag(e, true)}
      onPointerCancel={finishDrag}
      onLostPointerCapture={finishDrag}
      onClickCapture={e => {
        if (!suppressClick.current || e.detail === 0) return
        suppressClick.current = false
        e.preventDefault()
        e.stopPropagation()
      }}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setQuery('')}
      onFocus={(e) => {
        // tabbing into the tree lands on the selected row (or the first), not on the frame
        if (e.target !== e.currentTarget || e.currentTarget.contains(e.relatedTarget)) return
        const row = rowOf(selectedId) ?? rows()[0]
        if (row) go(row)
      }}
    >
      {query && (
        <div className={'tree-search' + (search.found ? '' : ' none')} aria-live="polite">
          <Icon name="search" size={13} />
          <span dir="auto">{query}</span>
        </div>
      )}
      {children}
    </div>
  )
}

/** The compact page list (like IntelliJ's flattened packages): no nesting. Each folder / page with subpages is one row showing its whole path, with its plain pages listed under it. */
export function CompactList(props: Omit<RowProps, 'page' | 'depth'> & { roots: Page[] }) {
  const { index, roots, currentId, collapsed } = props
  const label = (p: Page) => p.title || (p.kind === 'folder' ? t('Untitled folder') : t('Untitled'))
  const file = (p: Page, level: number) => (
    <div
      key={p.id}
      data-tree-page={p.id}
      dir={dirOf(label(p))}
      className={'row tree cmp-file' + (p.id === currentId ? ' cur' : '') + (p.id === props.selectedId ? ' sel' : '')}
      {...rowBehaviour(props, p, false, false, level)}
    >
      <span className="ic">
        <PageIcon page={p} />
      </span>
      <span className="ntitle" dir={p.titleDir ?? 'auto'}>
        {label(p)}
      </span>
      <span className="acts">
        <button title={t('Options')} aria-label={t('Options')} onClick={(e) => (e.stopPropagation(), props.onMenu(p.id, e.currentTarget.getBoundingClientRect()))}>
          <Icon name="more-horizontal" size={16} />
        </button>
      </span>
    </div>
  )
  const out: ReactNode[] = roots.filter((p) => !isBox(index, p)).map(p => file(p, 2))
  const walk = (p: Page, path: string[]) => {
    const kids = index.kids.get(p.id) ?? NO_KIDS
    const files = kids.filter((k) => !isBox(index, k))
    const open = !collapsed.has(p.id)
    const folder = p.kind === 'folder'
    out.push(
      <div
        key={p.id}
        data-tree-page={p.id}
        dir={dirOf(label(p))}
        className={'row tree cmp-head' + (folder ? ' folder' : '') + (p.id === currentId ? ' cur' : '') + (p.id === props.selectedId ? ' sel' : '')}
        {...rowBehaviour(props, p, files.length > 0, open, 2)}
      >
        <button
          className={'twisty' + (open ? ' open' : '')}
          style={{ visibility: files.length ? 'visible' : 'hidden' }}
          onClick={(e) => (e.stopPropagation(), props.onToggle(p.id))}
          tabIndex={-1}
          aria-label={t('Expand or collapse')}
          aria-expanded={open}
        >
          <Icon name="chevron-right" size={14} />
        </button>
        <span className="ic">
          <PageIcon page={p} />
        </span>
        <span className="ntitle" dir={p.titleDir ?? 'auto'} title={[...path, label(p)].join(' / ')}>
          {path.length > 0 && <i className="cmp-path">{(path.length > 2 ? '… / ' : '') + path.slice(-2).join(' / ')} / </i>}
          {label(p)}
        </span>
        {files.length > 0 && <span className="tree-count">{String(files.length).padStart(2, '0')}</span>}
        <span className="acts">
          <button title={t('Options')} aria-label={t('Options')} onClick={(e) => (e.stopPropagation(), props.onMenu(p.id, e.currentTarget.getBoundingClientRect()))}>
            <Icon name="more-horizontal" size={16} />
          </button>
          <button title={folder ? t('New page in folder') : t('New subpage')} aria-label={folder ? t('New page in folder') : t('New subpage')} onClick={(e) => (e.stopPropagation(), props.onAdd(p.id))}>
            <Icon name="plus" size={16} />
          </button>
        </span>
      </div>,
    )
    if (open) files.forEach((f) => out.push(file(f, 3)))
    kids.filter((k) => isBox(index, k)).forEach((k) => walk(k, [...path, label(p)]))
  }
  roots.filter((p) => isBox(index, p)).forEach((p) => walk(p, []))
  return <>{out}</>
}

export function TreeRow(props: RowProps) {
  const { page, depth, index, currentId, collapsed } = props
  const motionOf = useUIMotion()
  const kids = index.kids.get(page.id) ?? NO_KIDS
  const open = !collapsed.has(page.id)
  const folder = page.kind === 'folder'
  const leaf = depth > 1 && !folder && !kids.length // nested plain pages: just a title, hung on the guide line
  const count = kids.length ? (index.count.get(page.id) ?? 0) : 0
  return (
    <>
      <div
        className={
          'row tree' + (folder ? ' folder' : '') + (leaf ? ' leaf' : '') + (page.id === currentId ? ' cur' : '') + (page.id === props.selectedId ? ' sel' : '')
        }
        data-tree-page={page.id}
        data-testid="page-row"
        data-id={page.id}
        dir={dirOf(page.title)}
        {...rowBehaviour(props, page, folder || kids.length > 0, open, depth + 1)}
      >
        {(kids.length > 0 || folder) && <button
          className={'twisty' + (open ? ' open' : '')}
          onClick={(e) => (e.stopPropagation(), props.onToggle(page.id))}
          tabIndex={-1}
          aria-label={t('Expand or collapse')}
          aria-expanded={open}
        >
          <Icon name="chevron-right" size={14} />
        </button>}
        <span className="ic">
          <PageIcon page={page} />
        </span>
        <span className="ntitle" dir={page.titleDir ?? 'auto'}>
          {page.title || (folder ? t('Untitled folder') : t('Untitled'))}
        </span>
        {count > 0 && <span className="tree-count">{String(count).padStart(2, '0')}</span>}
        <span className="acts">
          <button title={t('Options')} aria-label={t('Options')} onClick={(e) => (e.stopPropagation(), props.onMenu(page.id, e.currentTarget.getBoundingClientRect()))}>
            <Icon name="more-horizontal" size={16} />
          </button>
          <button title={folder ? t('New page in folder') : t('New subpage')} aria-label={folder ? t('New page in folder') : t('New subpage')} onClick={(e) => (e.stopPropagation(), props.onAdd(page.id))}>
            <Icon name="plus" size={16} />
          </button>
        </span>
      </div>
      {kids.length > 0 && (
        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              key="kids"
              className="tree-kids"
              style={{ overflow: 'hidden' }}
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={motionOf.transition}
            >
              {kids.map((k) => (
                <TreeRow key={k.id} {...props} page={k} depth={depth + 1} />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      )}
    </>
  )
}
