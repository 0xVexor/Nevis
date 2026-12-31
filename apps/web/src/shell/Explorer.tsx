import { Button, FileIcon, Icon, IconButton, Menu, SearchField, type MenuItem as MenuSpec } from '../ds'
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { Page } from './model'
import { normalizeFa } from '@nevis/editor'
import { PageIcon } from './PageIcon'
import { ago } from './ago'
import { t } from '../i18n'

/** What the file manager does to pages: the old app's `repo` calls, answered by the workspace (they are written asynchronously; the screen redraws when the data changes). */
export interface FileOps {
  rename: (id: string, title: string) => void
  create: (parent: string | null, kind: 'page' | 'folder') => Promise<Page>
  remove: (id: string) => void
  restore: (id: string) => void
  move: (id: string, parent: string | null, before: string | null) => Promise<boolean>
  /** a copy of a page (title and body) under `parent`; returns the new page */
  duplicate: (id: string, parent: string | null) => Page
}
const wordCount = (p: Page) => p.words ?? 0

type SortKey = 'name' | 'modified' | 'kind'
type DropZone = 'inside' | 'before' | 'after'
type DropTarget = { key: string; zone: DropZone; parent: string | null; before: string | null }
type DragGesture = { pointerId: number; x: number; y: number; ids: string[]; active: boolean }
interface Clip {
  ids: string[]
  cut: boolean
}

const byOrder = (a: Page, b: Page) => a.sort - b.sort
const folderFirst = (a: Page, b: Page) => Number(b.kind === 'folder') - Number(a.kind === 'folder')

/**
 * A file-manager view of the vault: browse folders, select several items, rename, cut / copy / paste, duplicate, drag into folders,
 * delete (to the trash, with undo) and search. Pages are the files, folders are folders.
 */
export function Explorer({ pages, ops, onOpen, onChange, onToast, initialFolder = null }: { pages: Page[]; ops: FileOps; onOpen: (id: string) => void; onChange: () => void; onToast: (msg: string, undo?: () => void) => void; initialFolder?: string | null }) {
  const [cwd, setCwd] = useState<string | null>(initialFolder)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [anchor, setAnchor] = useState<string | null>(null)
  const [clip, setClip] = useState<Clip | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'name', dir: 1 })
  const [mode, setMode] = useState<'list' | 'grid'>(() => { try { return localStorage.getItem('nevis.explorer.mode') === 'grid' ? 'grid' : 'list' } catch { return 'list' } })
  const [menu, setMenu] = useState<{ rect: DOMRect; id: string | null } | null>(null)
  const [drop, setDrop] = useState<DropTarget | null>(null)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<DragGesture | null>(null)
  const suppressClick = useRef(false)
  const moving = useRef(false)
  const [hist, setHist] = useState<{ back: (string | null)[]; fwd: (string | null)[] }>({ back: [], fwd: [] })
  const box = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [band, setBand] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null)
  const banded = useRef(false)

  const byId = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages])
  // a folder that no longer exists (deleted elsewhere) falls back to the top level
  useEffect(() => {
    if (cwd && !byId.has(cwd)) setCwd(null)
  }, [cwd, byId])
  useEffect(() => { try { localStorage.setItem('nevis.explorer.mode', mode) } catch { /* private window */ } }, [mode])

  const kids = (id: string | null) => pages.filter((p) => p.parentId === id)
  const path = useMemo(() => {
    const out: Page[] = []
    for (let p = cwd ? byId.get(cwd) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) out.unshift(p)
    return out
  }, [cwd, byId])
  const pathOf = (p: Page) => {
    const parts: string[] = []
    for (let x = p.parentId ? byId.get(p.parentId) : undefined; x; x = x.parentId ? byId.get(x.parentId) : undefined) parts.unshift(x.title || t('Untitled'))
    return '/' + parts.join('/')
  }
  const isInside = (id: string, ancestor: string) => {
    for (let p = byId.get(id); p; p = p.parentId ? byId.get(p.parentId) : undefined) if (p.id === ancestor) return true
    return false
  }

  const nq = normalizeFa(q).trim()
  const items = useMemo(() => {
    const list = nq ? pages.filter((p) => normalizeFa(p.title).includes(nq)) : kids(cwd)
    const cmp = (a: Page, b: Page) => {
      const d =
        sort.key === 'modified'
          ? a.updatedAt - b.updatedAt
          : sort.key === 'kind'
            ? Number(a.kind === 'folder') - Number(b.kind === 'folder')
            : (a.title || t('Untitled')).localeCompare(b.title || t('Untitled'), undefined, { numeric: true, sensitivity: 'base' })
      return d * sort.dir
    }
    return [...list].sort((a, b) => folderFirst(a, b) || (sort.key === 'name' && !nq && sort.dir === 1 ? byOrder(a, b) : cmp(a, b)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, cwd, nq, sort])

  const go = (to: string | null, record = true) => {
    if (to === cwd) return
    if (record) setHist((h) => ({ back: [...h.back, cwd], fwd: [] }))
    setCwd(to)
    setSel(new Set())
    setAnchor(null)
    setRenaming(null)
    setQ('')
  }
  const back = () => hist.back.length && (setHist((h) => ({ back: h.back.slice(0, -1), fwd: [cwd, ...h.fwd] })), setCwd(hist.back[hist.back.length - 1]!), setSel(new Set()))
  const forward = () => hist.fwd.length && (setHist((h) => ({ back: [...h.back, cwd], fwd: h.fwd.slice(1) })), setCwd(hist.fwd[0]!), setSel(new Set()))
  const up = () => go(path.length ? (path[path.length - 1]!.parentId ?? null) : null)

  const subCount = (p: Page) => (p.kind === 'folder' ? 0 : kids(p.id).length) // pages can hold subpages too
  // folders and pages with subpages are entered; a page with subpages is opened itself with Ctrl (double-click / Enter) or from the menu
  const open = (p: Page, asPage = false) => (p.kind === 'folder' || (subCount(p) && !asPage) ? go(p.id) : onOpen(p.id))
  const targets = () => items.filter((p) => sel.has(p.id))

  // the mouse's side buttons (back / forward) and Alt+←/→ move through the folders you visited, like a file manager
  const nav = useRef({ back, forward })
  nav.current = { back, forward }
  useEffect(() => {
    const stop = (e: MouseEvent) => (e.button === 3 || e.button === 4) && (e.preventDefault(), e.stopPropagation())
    const up = (e: MouseEvent) => {
      if (e.button !== 3 && e.button !== 4) return
      e.preventDefault()
      e.stopPropagation()
      e.button === 3 ? nav.current.back() : nav.current.forward()
    }
    window.addEventListener('mousedown', stop, true)
    window.addEventListener('mouseup', up, true)
    window.addEventListener('auxclick', stop, true)
    return () => {
      window.removeEventListener('mousedown', stop, true)
      window.removeEventListener('mouseup', up, true)
      window.removeEventListener('auxclick', stop, true)
    }
  }, [])

  // ───── selection ─────
  const pick = (e: React.MouseEvent, p: Page) => {
    e.stopPropagation()
    if (e.shiftKey && anchor) {
      const a = items.findIndex((x) => x.id === anchor)
      const b = items.findIndex((x) => x.id === p.id)
      const [from, to] = a < b ? [a, b] : [b, a]
      setSel(new Set(items.slice(from, to + 1).map((x) => x.id)))
    } else if ((e.ctrlKey || e.metaKey) && subCount(p)) {
      open(p, true) // Ctrl+click on a page with subpages opens the page itself (a plain double-click enters it)
    } else if (e.ctrlKey || e.metaKey) {
      setSel((s) => {
        const n = new Set(s)
        n.has(p.id) ? n.delete(p.id) : n.add(p.id)
        return n
      })
      setAnchor(p.id)
    } else {
      setSel(new Set([p.id]))
      setAnchor(p.id)
    }
    box.current?.focus()
  }

  const allSelected = items.length > 0 && items.every((p) => sel.has(p.id))
  const toggleAll = () => setSel(allSelected ? new Set() : new Set(items.map((p) => p.id)))
  const toggleOne = (e: React.MouseEvent, p: Page) => {
    e.stopPropagation()
    setSel((s) => {
      const n = new Set(s)
      n.has(p.id) ? n.delete(p.id) : n.add(p.id)
      return n
    })
    setAnchor(p.id)
    box.current?.focus()
  }

  // drag a rectangle over empty space to select what it touches (Ctrl keeps the current selection)
  const startBand = (e: React.MouseEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.fx-item, .fx-empty')) return
    const keep = e.ctrlKey || e.metaKey ? new Set(sel) : new Set<string>()
    const x0 = e.clientX
    const y0 = e.clientY
    let moved = false
    const move = (ev: MouseEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return
      moved = true
      const r = { x1: Math.min(x0, ev.clientX), y1: Math.min(y0, ev.clientY), x2: Math.max(x0, ev.clientX), y2: Math.max(y0, ev.clientY) }
      setBand(r)
      const hit = new Set(keep)
      body.current?.querySelectorAll<HTMLElement>('.fx-item').forEach((el) => {
        const b = el.getBoundingClientRect()
        if (b.right >= r.x1 && b.left <= r.x2 && b.bottom >= r.y1 && b.top <= r.y2) hit.add(el.dataset.id!)
      })
      setSel(hit)
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      setBand(null)
      if (moved) banded.current = true // the click that follows must not clear what was just selected
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  // ───── operations ─────
  const startRename = (id: string) => {
    const p = byId.get(id)
    if (!p) return
    setRenaming(id)
    setDraft(p.title)
  }
  const commitRename = () => {
    if (renaming) {
      ops.rename(renaming, draft.trim())
      onChange()
    }
    setRenaming(null)
  }
  const create = async (kind: 'page' | 'folder') => {
    let p: Page
    try { p = await ops.create(cwd, kind) }
    catch { onToast(t('Could not complete the action. Please try again.')); return }
    onChange()
    setSel(new Set([p.id]))
    setAnchor(p.id)
    setRenaming(p.id)
    setDraft(kind === 'folder' ? t('New folder') : '')
  }
  const remove = (ids: string[]) => {
    if (!ids.length) return
    ids.forEach((id) => ops.remove(id))
    onChange()
    setSel(new Set())
    onToast(
      ids.length === 1 ? t('“{title}” moved to trash', { title: byId.get(ids[0]!)?.title || t('Untitled') }) : t('{n} items moved to trash', { n: ids.length }),
      () => (ids.forEach((id) => ops.restore(id)), onChange()),
    )
  }
  const copyTree = (id: string, parent: string | null, top: boolean): string => {
    const p = byId.get(id)!
    const c = ops.duplicate(id, parent)
    if (top && p.title) ops.rename(c.id, p.title + ' ' + t('(copy)'))
    for (const k of kids(id).sort(byOrder)) copyTree(k.id, c.id, false)
    return c.id
  }
  const canMoveInto = (id: string, parent: string | null) =>
    byId.has(id) && id !== parent && (!parent || !isInside(parent, id))

  const moveItems = async (ids: string[], parent: string | null, before: string | null, reorder = false) => {
    if (moving.current) return
    moving.current = true
    let count = 0
    try {
      for (const id of ids) {
        if (!canMoveInto(id, parent) || (!reorder && byId.get(id)?.parentId === parent)) continue
        if (await ops.move(id, parent, before)) count++
      }
    } finally {
      moving.current = false
    }
    if (count) {
      onChange()
      onToast(t('{n} items moved', { n: count }))
    }
  }
  const paste = () => {
    if (!clip || moving.current) return
    if (clip.cut) {
      void moveItems(clip.ids, cwd, null)
      setClip(null)
    } else {
      const made = clip.ids.filter((id) => byId.has(id)).map((id) => copyTree(id, cwd, true))
      onChange()
      setSel(new Set(made))
      onToast(t('{n} items pasted', { n: made.length }))
    }
  }
  const duplicate = (ids: string[]) => {
    const made = ids.map((id) => copyTree(id, byId.get(id)!.parentId, true))
    onChange()
    setSel(new Set(made))
  }
  const doCopy = (ids: string[]) => ids.length && (setClip({ ids, cut: false }), onToast(t('{n} items copied', { n: ids.length })))
  const doCut = (ids: string[]) => ids.length && setClip({ ids, cut: true })

  // ───── keyboard ─────
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && drag.current) {
      e.preventDefault()
      finishDrag()
      return
    }
    if (renaming || (e.target as HTMLElement).tagName === 'INPUT') return
    const mod = e.ctrlKey || e.metaKey
    const ids = [...sel]
    const idx = items.findIndex((p) => p.id === (anchor ?? ids[0]))
    const letter = e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.key.toLowerCase()
    if (e.key === 'Delete') (e.preventDefault(), remove(ids))
    else if (e.key === 'F2' && ids.length === 1) (e.preventDefault(), startRename(ids[0]!))
    else if (e.key === 'Enter' && ids.length === 1) (e.preventDefault(), open(byId.get(ids[0]!)!, mod))
    else if (e.altKey && e.key === 'ArrowLeft') (e.preventDefault(), back())
    else if (e.altKey && e.key === 'ArrowRight') (e.preventDefault(), forward())
    else if (e.key === 'Backspace' || (e.altKey && e.key === 'ArrowUp')) (e.preventDefault(), up())
    else if (mod && letter === 'a') (e.preventDefault(), setSel(new Set(items.map((p) => p.id))))
    else if (mod && letter === 'c') (e.preventDefault(), doCopy(ids))
    else if (mod && letter === 'x') (e.preventDefault(), doCut(ids))
    else if (mod && letter === 'v') (e.preventDefault(), paste())
    else if (mod && letter === 'd') (e.preventDefault(), duplicate(ids))
    else if (e.key === 'Escape') setSel(new Set())
    else if (['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key) && items.length) {
      e.preventDefault()
      const step = mode === 'grid' && (e.key === 'ArrowDown' || e.key === 'ArrowUp') ? 5 : 1
      const dir = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1
      const next = items[Math.min(items.length - 1, Math.max(0, (idx < 0 ? (dir > 0 ? -1 : items.length) : idx) + dir * step))]
      if (!next) return
      if (e.shiftKey && anchor) setSel(new Set(items.slice(Math.min(idx, items.indexOf(next)), Math.max(idx, items.indexOf(next)) + 1).map((p) => p.id)))
      else (setSel(new Set([next.id])), setAnchor(next.id))
    }
  }

  // Internal moves use pointer capture so WebViews and browsers deliver the same gestures.
  const startDrag = (e: PointerEvent<HTMLDivElement>, page: Page) => {
    if (e.button !== 0 || e.pointerType === 'touch' || renaming || moving.current || (e.target as Element).closest('button, input')) return
    const selected = sel.has(page.id) ? targets().map(item => item.id) : [page.id]
    const ids = selected.filter(id => !selected.some(parent => parent !== id && isInside(id, parent)))
    drag.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, ids, active: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const targetAt = (x: number, y: number, ids: string[]): DropTarget | null => {
    const hit = document.elementFromPoint(x, y)
    if (!hit || !box.current?.contains(hit)) return null
    const inside = (key: string, parent: string | null): DropTarget | null =>
      ids.some(id => canMoveInto(id, parent) && byId.get(id)?.parentId !== parent)
        ? { key, parent, before: null, zone: 'inside' }
        : null
    const crumb = hit.closest<HTMLElement>('[data-fx-folder]')
    if (crumb) return inside(crumb.dataset.fxFolder || '__root', crumb.dataset.fxFolder || null)
    const row = hit.closest<HTMLElement>('.fx-item')
    if (!row) return body.current?.contains(hit) ? inside('__cwd', cwd) : null
    const page = byId.get(row.dataset.id ?? '')
    if (!page || ids.includes(page.id)) return null

    const rect = row.getBoundingClientRect()
    const rtl = getComputedStyle(row).direction === 'rtl'
    const offset = mode === 'list' ? (y - rect.top) / rect.height : (rtl ? rect.right - x : x - rect.left) / rect.width
    const holder = page.kind === 'folder' || subCount(page) > 0
    const manualOrder = !nq && sort.key === 'name' && sort.dir === 1
    if (holder && (!manualOrder || (offset >= 0.25 && offset <= 0.75))) return inside(page.id, page.id)
    if (!manualOrder) return null

    const sameGroup = (id: string) => (byId.get(id)?.kind === 'folder') === (page.kind === 'folder')
    if (!ids.every(id => sameGroup(id) && canMoveInto(id, page.parentId))) return null
    const siblings = items.filter(item => item.parentId === page.parentId && !ids.includes(item.id))
    const zone = offset < 0.5 ? 'before' : 'after'
    const next = siblings[siblings.findIndex(item => item.id === page.id) + 1]
    return { key: page.id, parent: page.parentId, before: zone === 'before' ? page.id : next?.id ?? null, zone }
  }

  const trackDrag = (e: PointerEvent) => {
    const gesture = drag.current
    if (!gesture || gesture.pointerId !== e.pointerId) return
    if (!gesture.active) {
      if (Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) < 5) return
      gesture.active = true
      suppressClick.current = true
      setDragging(true)
      if (!gesture.ids.every(id => sel.has(id))) setSel(new Set(gesture.ids))
    }
    setDrop(targetAt(e.clientX, e.clientY, gesture.ids))
  }

  const finishDrag = (e?: PointerEvent, commit = false) => {
    const gesture = drag.current
    if (!gesture || (e && gesture.pointerId !== e.pointerId)) return
    drag.current = null
    setDragging(false)
    setDrop(null)
    if (!commit || !gesture.active || !e) return
    const target = targetAt(e.clientX, e.clientY, gesture.ids)
    if (target) void moveItems(gesture.ids, target.parent, target.before, target.zone !== 'inside')
  }

  const sortBy = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: 1 }))
  const kindOf = (p: Page) => (p.kind === 'folder' ? t('Folder') : p.kind === 'board' ? t('Board') : p.kind === 'todo' ? t('To-do list') : p.kind === 'database' ? t('Database') : p.kind === 'deck' ? t('Flashcards') : t('Page'))
  const metaOf = (p: Page) => (p.kind === 'folder' ? t('{n} items', { n: kids(p.id).length }) : p.kind === 'board' ? t('Drawing') : p.kind === 'database' ? t('Database') : p.kind === 'deck' ? t('Flashcards') : t('{n} words', { n: wordCount(p) }))

  const cell = (p: Page) =>
    renaming === p.id ? (
      <input
        className="fx-rename"
        autoFocus
        dir="auto"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={commitRename}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') commitRename()
          else if (e.key === 'Escape') setRenaming(null)
        }}
      />
    ) : (
      <span className="fx-name">
        <span className="fx-t" dir="auto">{p.title || t('Untitled')}</span>
        {subCount(p) > 0 && (
          <span className="fx-subs" title={t('{n} subpages', { n: subCount(p) })}>
            <Icon name="folder" size={12} />
            {subCount(p)}
          </span>
        )}
      </span>
    )

  const row = (p: Page) => {
    const folder = p.kind === 'folder'
    const cls = 'fx-item' + (sel.has(p.id) ? ' sel' : '') + (clip?.cut && clip.ids.includes(p.id) ? ' cut' : '') + (drop?.key === p.id ? ' drop-' + drop.zone : '')
    return (
      <div
        key={p.id}
        data-id={p.id}
        className={cls}
        onPointerDown={e => startDrag(e, p)}
        onLostPointerCapture={finishDrag}
        onClick={(e) => pick(e, p)}
        onDoubleClick={() => open(p)}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          if (!sel.has(p.id)) setSel(new Set([p.id]))
          setMenu({ rect: new DOMRect(e.clientX, e.clientY, 0, 0), id: p.id })
        }}
      >
        <button
          type="button"
          className={'fx-check' + (sel.has(p.id) ? ' on' : '')}
          role="checkbox"
          aria-checked={sel.has(p.id)}
          aria-label={t('Select')}
          onClick={(e) => toggleOne(e, p)}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Icon name="check" size={14} />
        </button>
        <span className={'fx-ic' + (folder ? ' folder' : '')}>{folder ? <FileIcon kind="folder" size={mode === 'grid' ? 44 : 26} /> : <PageIcon page={p} />}</span>
        {cell(p)}
        {mode === 'list' && (
          <>
            <span className="fx-col kind">{kindOf(p)}</span>
            <span className="fx-col meta">{metaOf(p)}</span>
            <span className="fx-col when">{nq ? pathOf(p) : ago(p.updatedAt)}</span>
          </>
        )}
        {mode === 'grid' && <small className="fx-sub">{metaOf(p)}</small>}
      </div>
    )
  }

  const menuTarget = menu?.id ? byId.get(menu.id) : undefined
  const ids = [...sel]
  const targetIds = () => targets().map((p) => p.id)
  /** The context menu, built when it opens: for a page or folder, or for the empty area. */
  const buildMenu = (): MenuSpec[] => {
    const items: MenuSpec[] = []
    if (menuTarget) {
      if (subCount(menuTarget) > 0) {
        items.push({ label: 'Show subpages', icon: <Icon name="folder" />, hint: 'Enter', onSelect: () => go(menuTarget.id) })
        items.push({ label: 'Open page', icon: <Icon name="file" />, hint: 'Ctrl Enter', onSelect: () => open(menuTarget, true) })
      } else items.push({ label: 'Open', icon: <Icon name="file" />, hint: 'Enter', onSelect: () => open(menuTarget) })
      items.push({ label: 'Rename', icon: <Icon name="pencil" />, hint: 'F2', onSelect: () => startRename(menuTarget.id) }, { kind: 'sep' })
      items.push({ label: 'Cut', icon: <Icon name="scissors" />, hint: 'Ctrl X', onSelect: () => doCut(targetIds()) })
      items.push({ label: 'Copy', icon: <Icon name="copy" />, hint: 'Ctrl C', onSelect: () => doCopy(targetIds()) })
    }
    items.push({ label: 'Paste', icon: <Icon name="clipboard" />, hint: 'Ctrl V', disabled: !clip, onSelect: paste })
    if (menuTarget) items.push({ label: 'Duplicate', icon: <Icon name="copy" />, hint: 'Ctrl D', onSelect: () => duplicate(targetIds()) })
    items.push({ kind: 'sep' }, { label: 'New page', icon: <Icon name="plus" />, onSelect: () => create('page') }, { label: 'New folder', icon: <Icon name="folder" />, onSelect: () => create('folder') })
    if (menuTarget) items.push({ kind: 'sep' }, { label: 'Delete', icon: <Icon name="trash" />, danger: true, hint: 'Del', onSelect: () => remove(targetIds()) })
    return items
  }
  return (
    <div
      className={'fx' + (dragging ? ' dragging' : '')}
      ref={box}
      tabIndex={0}
      onKeyDown={onKey}
      onPointerDownCapture={() => { suppressClick.current = false }}
      onPointerMove={trackDrag}
      onPointerUp={e => finishDrag(e, true)}
      onPointerCancel={finishDrag}
      onClickCapture={e => {
        if (!suppressClick.current || e.detail === 0) return
        suppressClick.current = false
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <header className="fx-bar">
        <div className="fx-nav">
          <IconButton label={t('Back')} disabled={!hist.back.length} onClick={back}>
            <Icon name="chevron-left" className="ds-flip" />
          </IconButton>
          <IconButton label={t('Forward')} disabled={!hist.fwd.length} onClick={forward}>
            <Icon name="chevron-right" className="ds-flip" />
          </IconButton>
          <IconButton label={t('Up one level  Backspace')} disabled={!cwd} onClick={up}>
            <Icon name="arrow-up" />
          </IconButton>
        </div>
        <nav className="fx-path" aria-label={t('Path')}>
          <button
            className={'fx-seg' + (drop?.key === '__root' ? ' drop' : '')}
            data-fx-folder=""
            onClick={() => go(null)}
          >
            <Icon name="vault" size={16} />
            {t('Vault')}
          </button>
          {path.map((p) => (
            <span key={p.id} className="fx-crumb">
              <span className="fx-sep">
                <Icon name="chevron-right" size={14} className="ds-flip" />
              </span>
              <button
                className={'fx-seg' + (drop?.key === p.id ? ' drop' : '')}
                data-fx-folder={p.id}
                onClick={() => go(p.id)}
                dir="auto"
              >
                {p.title || t('Untitled')}
              </button>
            </span>
          ))}
        </nav>
        <SearchField className="fx-search" value={q} onChange={setQ} label={t('Search in all folders…')} placeholder={t('Search in all folders…')} clearLabel={t('Clear')} />
        <div className="ds-seg" role="group" aria-label={t('View')}>
          <button type="button" aria-pressed={mode === 'list'} title={t('List')} onClick={() => setMode('list')}>
            <Icon name="list" size={16} />
          </button>
          <button type="button" aria-pressed={mode === 'grid'} title={t('Icons')} onClick={() => setMode('grid')}>
            <Icon name="gallery" size={16} />
          </button>
        </div>
      </header>

      <div className="fx-actions">
        <Button variant="primary" size="sm" icon={<Icon name="plus" size={16} />} onClick={() => create('page')}>
          {t('New page')}
        </Button>
        <Button size="sm" icon={<Icon name="folder" size={16} />} onClick={() => create('folder')}>
          {t('New folder')}
        </Button>
        <span className="fx-div" />
        <Button variant="ghost" size="sm" icon={<Icon name="check" size={16} />} disabled={!items.length} onClick={toggleAll}>
          {allSelected ? t('Deselect all') : t('Select all')}
        </Button>
        <Button variant="ghost" size="sm" icon={<Icon name="scissors" size={16} />} disabled={!ids.length} onClick={() => doCut(ids)}>
          {t('Cut')}
        </Button>
        <Button variant="ghost" size="sm" icon={<Icon name="copy" size={16} />} disabled={!ids.length} onClick={() => doCopy(ids)}>
          {t('Copy')}
        </Button>
        <Button variant="ghost" size="sm" icon={<Icon name="clipboard" size={16} />} disabled={!clip} onClick={paste}>
          {t('Paste')}
          {clip && <span className="ds-badge">{clip.ids.length}</span>}
        </Button>
        <span className="fx-div" />
        <Button variant="ghost" size="sm" icon={<Icon name="pencil" size={16} />} disabled={ids.length !== 1} onClick={() => { if (ids[0]) startRename(ids[0]) }}>
          {t('Rename')}
        </Button>
        <Button variant="ghost" size="sm" icon={<Icon name="copy" size={16} />} disabled={!ids.length} onClick={() => duplicate(ids)}>
          {t('Duplicate')}
        </Button>
        <Button variant="danger" size="sm" icon={<Icon name="trash" size={16} />} disabled={!ids.length} onClick={() => remove(ids)}>
          {t('Delete')}
        </Button>
      </div>

      {mode === 'list' && (
        <div className="fx-head">
          <button type="button" className={'fx-check' + (allSelected ? ' on' : sel.size ? ' some' : '')} role="checkbox" aria-checked={allSelected} aria-label={t('Select all')} onClick={toggleAll}>
            <Icon name="check" size={14} />
          </button>
          <button className="fx-h name" onClick={() => sortBy('name')}>
            {t('Name')}
            {sort.key === 'name' && (
              <span className={'sort-arrow ' + (sort.dir === 1 ? 'asc' : 'desc')}>
                <Icon name="chevron-down" size={12} />
              </span>
            )}
          </button>
          <button className="fx-h kind" onClick={() => sortBy('kind')}>
            {t('Type')}
            {sort.key === 'kind' && (
              <span className={'sort-arrow ' + (sort.dir === 1 ? 'asc' : 'desc')}>
                <Icon name="chevron-down" size={12} />
              </span>
            )}
          </button>
          <span className="fx-h meta">{t('Size')}</span>
          <button className="fx-h when" onClick={() => sortBy('modified')}>
            {nq ? t('Location') : t('Modified')}
            {sort.key === 'modified' && (
              <span className={'sort-arrow ' + (sort.dir === 1 ? 'asc' : 'desc')}>
                <Icon name="chevron-down" size={12} />
              </span>
            )}
          </button>
        </div>
      )}

      <div
        ref={body}
        className={'fx-body ' + mode + (drop?.key === '__cwd' ? ' drop' : '')}
        onMouseDown={startBand}
        onClick={(e) => {
          if (banded.current) banded.current = false
          else if (e.target === e.currentTarget || (e.target as HTMLElement).closest('.fx-empty')) setSel(new Set())
          box.current?.focus()
        }}
        onContextMenu={(e) => (e.preventDefault(), setSel(new Set()), setMenu({ rect: new DOMRect(e.clientX, e.clientY, 0, 0), id: null }))}
      >
        {items.map(row)}
        {items.length === 0 && (
          <div className="ds-empty fx-empty">
            <Icon name="folder" size={28} />
            <b>{nq ? t('No results found') : t('This folder is empty')}</b>
            {!nq && <small>{t('Create a page or folder, or drag items here.')}</small>}
          </div>
        )}
      </div>

      {band && <div className="fx-rubber" style={{ left: band.x1, top: band.y1, width: band.x2 - band.x1, height: band.y2 - band.y1 }} />}

      <footer className="fx-status">
        <span>{t('{n} items', { n: items.length })}</span>
        {sel.size > 0 && <span>{t('{n} selected', { n: sel.size })}</span>}
        {clip && <span className="fx-clip">{clip.cut ? t('{n} items ready to move', { n: clip.ids.length }) : t('{n} items copied', { n: clip.ids.length })}</span>}
        <span className="fx-hint">{t('Del delete · F2 rename · Ctrl+C/X/V · drag to move')}</span>
      </footer>

      {menu && <Menu anchor={menu.rect} items={buildMenu()} onClose={() => setMenu(null)} />}
    </div>
  )
}
