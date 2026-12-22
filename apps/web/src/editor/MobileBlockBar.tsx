import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { SLASH_ITEMS } from '@nevis/editor'
import { Icon } from '../ds'
import { t } from '../i18n'
import type { TitleDirectionTarget } from '../shell/Toolbar'
import { LANGS } from './languages'

type Kind = 'Text' | 'Heading 1' | 'Heading 2' | 'Heading 3' | 'Bulleted list' | 'Numbered list' | 'Checklist' | 'Quote' | 'Code block'
const kinds: Kind[] = ['Text', 'Heading 1', 'Heading 2', 'Heading 3', 'Bulleted list', 'Numbered list', 'Checklist', 'Quote', 'Code block']
const BADGES: Record<Kind, string> = {
  Text: 'T',
  'Heading 1': 'H1',
  'Heading 2': 'H2',
  'Heading 3': 'H3',
  'Bulleted list': '•',
  'Numbered list': '1.',
  Checklist: '☑',
  Quote: '❝',
  'Code block': '</>',
}
const KIND_ICONS: Partial<Record<Kind, string>> = {
  'Bulleted list': 'list',
  'Numbered list': 'list-ordered',
  Checklist: 'checklist',
  Quote: 'quote',
  'Code block': 'code-block',
}
const KIND_DESC: Record<Kind, string> = {
  Text: 'Plain paragraph text',
  'Heading 1': 'Large section heading',
  'Heading 2': 'Medium heading',
  'Heading 3': 'Small subsection heading',
  'Bulleted list': 'Unordered bullet items',
  'Numbered list': 'Ordered numbered items',
  Checklist: 'Tasks you can check off',
  Quote: 'Highlighted quote block',
  'Code block': 'Monospace code snippet',
}

/* Exact iOS toolbar SVGs from apps/ios/Engine/toolbar.ts */
const Svg = {
  plus: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>,
  chev: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>,
  up: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m18 15-6-6-6 6" /></svg>,
  down: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>,
  bold: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 5h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z" /></svg>,
  italic: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 4h-9M14 20H5M15 4 9 20" /></svg>,
  link: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></svg>,
  check: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4" /><path d="m8.5 12 2.5 2.5 4.5-5" /></svg>,
  mic: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>,
  rtl: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 10v8M13 10v8M15 4H9a3 3 0 0 0 0 6h6" /><path d="m19 14-3 3 3 3" /></svg>,
  ltr: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 10v8M15 10v8M17 4h-6a3 3 0 0 0 0 6h6" /><path d="m5 14 3 3-3 3" /></svg>,
  undo: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>,
  redo: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></svg>,
  more: <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>,
  kb: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="11" rx="2.5" /><path d="M7 8h.01M11 8h.01M15 8h.01M17 8h.01M8 11.5h8M9 18l3 3 3-3" /></svg>,
  close: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>,
  alignLeft: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 10h10M4 14h14M4 18h8" /></svg>,
  alignCenter: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M7 10h10M5 14h14M8 18h8" /></svg>,
  alignRight: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M10 10h10M6 14h14M12 18h8" /></svg>,
  alignJustify: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 10h16M4 14h16M4 18h16" /></svg>,
  rowAbove: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="9" rx="2" /><path d="M12 3v5M9.5 5.5 12 3l2.5 2.5" /></svg>,
  rowBelow: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="9" rx="2" /><path d="M12 21v-5M9.5 18.5 12 21l2.5-2.5" /></svg>,
  colBefore: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="11" y="3" width="9" height="18" rx="2" /><path d="M3 12h5M5.5 9.5 3 12l2.5 2.5" /></svg>,
  colAfter: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="3" width="9" height="18" rx="2" /><path d="M21 12h-5M18.5 9.5 21 12l-2.5 2.5" /></svg>,
  headRow: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M7 7h10" /></svg>,
  trash: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>,
  code: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m16 18 6-6-6-6M8 6l-6 6 6 6" /></svg>,
  underline: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 4v6a6 6 0 0 0 12 0V4" /><path d="M4 20h16" /></svg>,
  strike: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 4H9a3 3 0 0 0-2.83 4" /><path d="M14 12a4 4 0 0 1 0 8H6" /><path d="M4 12h16" /></svg>,
  indent: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M11 12h10M11 18h10M3 9l4 3-4 3" /></svg>,
  outdent: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M11 12h10M11 18h10M7 9l-4 3 4 3" /></svg>,
  layout: <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h14" /></svg>,
  tick: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>,
}

function active(editor: Editor): Kind {
  if (editor.isActive('taskList')) return 'Checklist'
  if (editor.isActive('bulletList')) return 'Bulleted list'
  if (editor.isActive('orderedList')) return 'Numbered list'
  if (editor.isActive('blockquote')) return 'Quote'
  if (editor.isActive('codeBlock')) return 'Code block'
  for (const level of [1, 2, 3] as const) if (editor.isActive('heading', { level })) return `Heading ${level}`
  return 'Text'
}

function apply(editor: Editor, kind: Kind) {
  const chain = editor.chain().focus()
  switch (kind) {
    case 'Text': return chain.setParagraph().run()
    case 'Heading 1': return chain.setHeading({ level: 1 }).run()
    case 'Heading 2': return chain.setHeading({ level: 2 }).run()
    case 'Heading 3': return chain.setHeading({ level: 3 }).run()
    case 'Bulleted list': return chain.toggleBulletList().run()
    case 'Numbered list': return chain.toggleOrderedList().run()
    case 'Checklist': return chain.toggleTaskList().run()
    case 'Quote': return chain.toggleBlockquote().run()
    case 'Code block': return chain.toggleCodeBlock().run()
  }
}

function moveLine(ed: Editor, dir: -1 | 1): void {
  const { $from, head } = ed.state.selection
  if (dir > 0) {
    try {
      const cur = ed.view.coordsAtPos(head)
      for (let step = 22; step <= 88; step += 22) {
        const hit = ed.view.posAtCoords({ left: cur.left, top: cur.top + step })
        if (hit && hit.pos > head) { ed.chain().focus().setTextSelection(hit.pos).run(); return }
      }
    } catch { /* ignore offscreen caret */ }
    for (let d = $from.depth; d >= 1; d--) {
      const name = $from.node(d).type.name
      if (name === 'toggle' || name === 'callout' || name === 'codeBlock' || name === 'blockquote') {
        const after = $from.after(d)
        if (after >= ed.state.doc.content.size) {
          ed.chain().focus().insertContentAt(after, { type: 'paragraph' }).setTextSelection(after + 1).run()
          return
        }
        const nextNode = ed.state.doc.nodeAt(after)
        const target = nextNode?.isTextblock ? after + 1 : after
        ed.chain().focus().setTextSelection(Math.min(ed.state.doc.content.size, target)).run()
        return
      }
    }
    if ($from.end() >= ed.state.doc.content.size - 2 && ($from.parent.type.name !== 'paragraph' || $from.parent.content.size > 0)) {
      const end = ed.state.doc.content.size
      ed.chain().focus().insertContentAt(end, { type: 'paragraph' }).setTextSelection(end + 1).run()
      return
    }
    return
  }
  try {
    const cur = ed.view.coordsAtPos(head)
    for (let step = 22; step <= 88; step += 22) {
      const hit = ed.view.posAtCoords({ left: cur.left, top: cur.top - step })
      if (hit && hit.pos < head) { ed.chain().focus().setTextSelection(hit.pos).run(); return }
    }
  } catch { /* ignore offscreen caret */ }
  // Fallback to previous block's end instead of jumping sideways by ±2 chars.
  if ($from.depth >= 1) {
    const before = $from.before(1)
    if (before > 0) {
      const target = Math.max(1, before - 1)
      ed.chain().focus().setTextSelection(target).run()
    }
  }
}

function activeDir(ed: Editor): 'rtl' | 'ltr' | 'auto' {
  const { $from } = ed.state.selection
  for (let d = $from.depth; d >= 0; d--) {
    const dir = $from.node(d).attrs?.dir
    if (dir === 'rtl' || dir === 'ltr' || dir === 'auto') return dir
  }
  return 'auto'
}

type InsertTab = 'text' | 'lists' | 'blocks'
const TEXT_KINDS: Kind[] = ['Text', 'Heading 1', 'Heading 2', 'Heading 3', 'Quote', 'Code block']
const LIST_KINDS: Kind[] = ['Bulleted list', 'Numbered list', 'Checklist']
const BLOCK_IDS = ['code', 'table', 'callout', 'toggle', 'divider', 'mermaid', 'math', 'mathInline', 'drawing', 'image', 'imageUrl', 'file', 'voice', 'pageLink'] as const
const BLOCK_ICONS: Record<(typeof BLOCK_IDS)[number], string> = {
  toggle: 'toggle',
  callout: 'callout',
  code: 'code-block',
  table: 'table',
  divider: 'divider',
  math: 'sparkles',
  mathInline: 'sparkles',
  mermaid: 'diagram',
  drawing: 'pencil',
  image: 'image',
  imageUrl: 'link',
  file: 'file',
  voice: 'mic',
  pageLink: 'link',
}

export function MobileBlockBar({ editor, titleTarget }: { editor: Editor; titleTarget?: TitleDirectionTarget }) {
  const [menu, setMenu] = useState<'convert' | 'insert' | 'more' | 'link' | 'table' | 'lang' | null>(null)
  const menuRef = useRef(menu)
  menuRef.current = menu
  const [linkDraft, setLinkDraft] = useState('https://')
  const [insertTab, setInsertTab] = useState<InsertTab>('text')
  const [kind, setKind] = useState<Kind>(() => active(editor))
  const [, refresh] = useState(0)
  const selection = useRef({ from: 1, to: 1 })
  const sheetOnTitle = useRef(false)
  const bar = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLElement>(null)
  const [tablePillPos, setTablePillPos] = useState<{ top: number; left: number; host: HTMLElement } | null>(null)
  const [dockVisible, setDockVisible] = useState(() => editor.isFocused || !!titleTarget?.active)
  const onTitle = !!titleTarget?.active
  const onTitleRef = useRef(onTitle)
  onTitleRef.current = onTitle
  const lastFocusZone = useRef<'title' | 'body'>('body')
  useEffect(() => {
    if (onTitle) lastFocusZone.current = 'title'
  }, [onTitle])
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target
      if (!(target instanceof HTMLElement)) return
      if (target.classList.contains('pg-title')) lastFocusZone.current = 'title'
      else if (target.closest('.ProseMirror')) lastFocusZone.current = 'body'
    }
    document.addEventListener('focusin', onFocusIn, true)
    return () => document.removeEventListener('focusin', onFocusIn, true)
  }, [])
  useEffect(() => { const update = () => { setKind(active(editor)); refresh(value => value + 1) }; editor.on('selectionUpdate', update); editor.on('transaction', update); return () => { editor.off('selectionUpdate', update); editor.off('transaction', update) } }, [editor])
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const root = document.querySelector<HTMLElement>('.app[data-mobile-page]')
    if (!root) return
    root.setAttribute('data-mobile-editing', '')
    const update = (e?: Event) => requestAnimationFrame(() => {
      const isViewportOrTap = e?.type === 'resize' || e?.type === 'focus' || e?.type === 'touchend'
      if (menuRef.current || onTitleRef.current || !editor.isFocused || editor.isDestroyed) return
      // Only skip composing on keystroke selectionUpdate; never skip when keyboard resizes or user taps a line.
      if (editor.view.composing && !isViewportOrTap) return
      const activeEl = document.activeElement
      if (activeEl instanceof HTMLElement && activeEl.classList.contains('pg-title')) return
      const scroller = root.querySelector<HTMLElement>('.scroller')
      const toolbar = bar.current
      if (!scroller || !toolbar) return
      try {
        let caret = editor.view.coordsAtPos(editor.state.selection.head)
        // Fallback 1: DOM selection client rects (handles RTL/Persian wrapped lines where coordsAtPos returns 0).
        if (!caret || (caret.top === 0 && caret.bottom === 0) || caret.bottom <= caret.top) {
          const domSel = window.getSelection()
          if (domSel && domSel.rangeCount > 0) {
            const rects = domSel.getRangeAt(0).getClientRects()
            const last = rects.length > 0 ? rects[rects.length - 1] : domSel.getRangeAt(0).getBoundingClientRect()
            if (last && (last.top !== 0 || last.bottom !== 0) && last.bottom > last.top) {
              caret = { top: last.top, bottom: last.bottom, left: last.left, right: last.right }
            }
          }
        }
        // Fallback 2: Block element rect (handles empty <p><br></p> bullet/checklist items in iOS WebKit).
        if (!caret || (caret.top === 0 && caret.bottom === 0) || caret.bottom <= caret.top) {
          const domAt = editor.view.domAtPos(editor.state.selection.head).node
          const elNode = domAt instanceof Element ? domAt : domAt?.parentElement
          const blockEl = elNode?.closest('p, li, h1, h2, h3, td, th, pre, blockquote') ?? elNode
          const br = blockEl?.getBoundingClientRect()
          if (br && (br.top !== 0 || br.bottom !== 0) && br.bottom > br.top) {
            caret = { top: br.top, bottom: br.bottom, left: br.left, right: br.right }
          }
        }
        if (!caret || (caret.top === 0 && caret.bottom === 0) || caret.bottom <= caret.top) return
        const scrollerRect = scroller.getBoundingClientRect()
        const toolbarRect = toolbar.getBoundingClientRect()
        const vpBottom = viewport.offsetTop + viewport.height
        const toolbarTop = Math.min(toolbarRect.height > 0 ? toolbarRect.top : (scrollerRect.bottom - 56), vpBottom - 56)
        // Always keep generous clearance (~1.8 lines / >=48px) above the dock & iOS accessory bar.
        const lineHeight = Math.max(26, Math.min(48, caret.bottom - caret.top))
        const clearance = Math.max(48, Math.round(lineHeight * 1.8))
        const bottom = Math.min(scrollerRect.bottom, toolbarTop) - clearance
        const header = root.querySelector<HTMLElement>('.mobile-page-header')
        const headerHidden = !header || header.hasAttribute('data-hidden')
        const isViewportEvent = e?.type === 'resize'
        const top = scrollerRect.top + (headerHidden ? 12 : (isViewportEvent ? 60 : 12))
        if (caret.bottom > bottom) scroller.scrollTop += caret.bottom - bottom
        else if (caret.top < scrollerRect.top + 8 && isViewportEvent && scroller.scrollTop > 0) scroller.scrollTop = Math.max(0, scroller.scrollTop - (top - caret.top))
      } catch { /* ignore unmounted caret coordinates */ }
    })
    const timers: number[] = []
    const clearTimers = () => { while (timers.length) window.clearTimeout(timers.pop()) }
    const scheduleSettle = (e?: Event) => {
      update(e)
      clearTimers()
      timers.push(window.setTimeout(() => update(e), 120))
      timers.push(window.setTimeout(() => update({ type: 'resize' } as Event), 320))
      timers.push(window.setTimeout(() => update({ type: 'resize' } as Event), 580))
      timers.push(window.setTimeout(() => update({ type: 'resize' } as Event), 850))
    }
    let touchStart: { x: number; y: number; scrollTop: number; moved: boolean } | null = null
    const onTouchStart = (e: TouchEvent) => {
      const pt = e.touches[0]
      const scroller = root.querySelector<HTMLElement>('.scroller')
      if (!pt) return
      touchStart = { x: pt.clientX, y: pt.clientY, scrollTop: scroller?.scrollTop ?? 0, moved: false }
    }
    const onTouchMove = (e: TouchEvent) => {
      const pt = e.touches[0]
      if (!pt || !touchStart) return
      if (Math.hypot(pt.clientX - touchStart.x, pt.clientY - touchStart.y) >= 10) {
        touchStart.moved = true
        clearTimers()
      }
    }
    const onTouchEnd = () => {
      const start = touchStart
      touchStart = null
      if (!start || start.moved) return
      const scroller = root.querySelector<HTMLElement>('.scroller')
      if (scroller && Math.abs(scroller.scrollTop - start.scrollTop) >= 4) return
      // Genuine tap (not a scroll/swipe): keep the tapped caret cleanly above the keyboard and dock.
      scheduleSettle({ type: 'resize' } as Event)
    }
    const onSel = () => scheduleSettle()
    const onFocus = () => scheduleSettle({ type: 'resize' } as Event)
    const dom = editor.view.dom
    // Keep caret above dock on keyboard resize, focus, typing, and genuine taps — never snap back during user scrolls.
    viewport.addEventListener('resize', update)
    editor.on('selectionUpdate', onSel); editor.on('focus', onFocus)
    dom.addEventListener('touchstart', onTouchStart, { passive: true })
    dom.addEventListener('touchmove', onTouchMove, { passive: true })
    dom.addEventListener('touchend', onTouchEnd, { passive: true })
    update()
    return () => {
      clearTimers()
      viewport.removeEventListener('resize', update)
      editor.off('selectionUpdate', onSel); editor.off('focus', onFocus)
      dom.removeEventListener('touchstart', onTouchStart)
      dom.removeEventListener('touchmove', onTouchMove)
      dom.removeEventListener('touchend', onTouchEnd)
      root.removeAttribute('data-mobile-editing')
    }
  }, [editor])
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.app[data-mobile-page]')
    const scroller = root?.querySelector<HTMLElement>('.scroller')
    if (!root || !scroller) return
    let blurTimer = 0
    const findTableElement = (): HTMLElement | null => {
      const sel = editor.state.selection
      const { $from } = sel
      for (let d = $from.depth; d > 0; d--) {
        if ($from.node(d).type.name === 'table') {
          const dom = editor.view.nodeDOM($from.before(d))
          if (dom instanceof HTMLElement) {
            return dom.matches('.tableWrapper') ? dom : (dom.closest<HTMLElement>('.tableWrapper') ?? dom)
          }
        }
      }
      try {
        const domAt = editor.view.domAtPos(sel.from).node
        const elNode = domAt instanceof Element ? domAt : domAt?.parentElement
        return elNode?.closest<HTMLElement>('.tableWrapper, table') ?? null
      } catch {
        return null
      }
    }
    const positionTablePill = () => {
      window.clearTimeout(blurTimer)
      if (editor.isDestroyed || !editor.isEditable || !editor.isFocused || !editor.isActive('table') || menuRef.current) {
        setTablePillPos(null)
        return
      }
      const wrap = findTableElement()
      if (!wrap) { setTablePillPos(null); return }
      const mr = scroller.getBoundingClientRect()
      const r = wrap.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) { setTablePillPos(null); return }
      const rawTop = r.top - mr.top + scroller.scrollTop - 32
      const minVisibleTop = scroller.scrollTop + 56
      setTablePillPos({
        top: Math.max(4, rawTop < scroller.scrollTop + 4 ? minVisibleTop : rawTop),
        left: Math.max(16, Math.min(scroller.clientWidth - 46, r.right - mr.left - 38)),
        host: scroller,
      })
    }
    const onBlur = () => {
      window.clearTimeout(blurTimer)
      // Delay hiding so tapping the portaled 3-dot pill never cancels itself before onClick fires.
      blurTimer = window.setTimeout(() => {
        if (!editor.isFocused && !menuRef.current) setTablePillPos(null)
      }, 180)
    }
    const onCodeLangTap = (e: Event) => {
      if (!(e.target instanceof Element)) return
      const btn = e.target.closest('.code-lang-btn, .code-lang')
      if (!btn) return
      e.preventDefault()
      e.stopPropagation()
      if (e.type !== 'click') return
      const wrap = btn.closest('.code-wrap, .code-block, .code-bar')?.parentElement || btn.closest('.code-wrap, .code-block')
      const codeEl = wrap?.querySelector('code')
      if (codeEl) {
        try {
          const pos = editor.view.posAtDOM(codeEl, 0)
          editor.chain().focus().setTextSelection(pos).run()
        } catch {
          editor.commands.focus()
        }
      }
      selection.current = { from: editor.state.selection.from, to: editor.state.selection.to }
      editor.commands.blur()
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      setMenu('lang')
    }
    const dom = editor.view.dom
    editor.on('focus', positionTablePill)
    editor.on('blur', onBlur)
    editor.on('selectionUpdate', positionTablePill)
    editor.on('transaction', positionTablePill)
    scroller.addEventListener('scroll', positionTablePill, { passive: true })
    window.addEventListener('resize', positionTablePill)
    dom.addEventListener('pointerdown', onCodeLangTap, true)
    dom.addEventListener('mousedown', onCodeLangTap, true)
    dom.addEventListener('click', onCodeLangTap, true)
    positionTablePill()
    return () => {
      window.clearTimeout(blurTimer)
      editor.off('focus', positionTablePill)
      editor.off('blur', onBlur)
      editor.off('selectionUpdate', positionTablePill)
      editor.off('transaction', positionTablePill)
      scroller.removeEventListener('scroll', positionTablePill)
      window.removeEventListener('resize', positionTablePill)
      dom.removeEventListener('pointerdown', onCodeLangTap, true)
      dom.removeEventListener('mousedown', onCodeLangTap, true)
      dom.removeEventListener('click', onCodeLangTap, true)
      setTablePillPos(null)
    }
  }, [editor, menu])
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.app[data-mobile-page]')
    const scroller = root?.querySelector<HTMLElement>('.scroller')
    if (!root || !scroller) return
    const menuEl = sheetRef.current
    if (!menu || !menuEl) {
      scroller.style.paddingBottom = ''
      return
    }
    // Match apps/ios/Engine/toolbar.ts:106-134 (ensureTargetAbove)
    const adjust = () => {
      if (!menuEl.isConnected || editor.isDestroyed) return
      const mr = menuEl.getBoundingClientRect()
      const needed = Math.max(48, window.innerHeight - mr.top + 48)
      scroller.style.paddingBottom = needed + 'px'
      requestAnimationFrame(() => {
        if (!menuEl.isConnected || editor.isDestroyed) return
        let targetRect: { top: number; bottom: number } | null = null
        try {
          const { from, head } = selection.current.from ? { from: selection.current.from, head: selection.current.to } : editor.state.selection
          const domAt = editor.view.domAtPos(from).node
          const elNode = domAt instanceof Element ? domAt : domAt?.parentElement
          const block = elNode?.closest('.tableWrapper, .code-wrap, pre')
          if (block) targetRect = block.getBoundingClientRect()
          else targetRect = editor.view.coordsAtPos(head)
        } catch { /* ignore */ }
        if (!targetRect) return
        const limit = menuEl.getBoundingClientRect().top - 28
        if (targetRect.bottom > limit) scroller.scrollBy({ top: targetRect.bottom - limit, behavior: 'smooth' })
        else if (targetRect.top < 16) scroller.scrollBy({ top: targetRect.top - 16, behavior: 'smooth' })
      })
    }
    const raf = requestAnimationFrame(adjust)
    const tmr = window.setTimeout(adjust, 220)
    return () => { cancelAnimationFrame(raf); window.clearTimeout(tmr); scroller.style.paddingBottom = '' }
  }, [editor, menu])
  useEffect(() => {
    let blurTimer = 0
    const showDock = () => { window.clearTimeout(blurTimer); setDockVisible(true) }
    const scheduleBlur = () => {
      window.clearTimeout(blurTimer)
      blurTimer = window.setTimeout(() => {
        const titleEl = document.querySelector<HTMLElement>('.app[data-mobile-page] .pg-title')
        const activeEl = document.activeElement
        if (editor.isFocused || activeEl === titleEl || bar.current?.contains(activeEl) || menuRef.current) return
        setDockVisible(false)
      }, 110)
    }
    const dom = editor.view.dom
    const titleEl = document.querySelector<HTMLElement>('.app[data-mobile-page] .pg-title')
    dom.addEventListener('focusin', showDock)
    dom.addEventListener('focusout', scheduleBlur)
    titleEl?.addEventListener('focusin', showDock)
    titleEl?.addEventListener('focusout', scheduleBlur)
    if (editor.isFocused || document.activeElement === titleEl) showDock()
    return () => {
      window.clearTimeout(blurTimer)
      dom.removeEventListener('focusin', showDock)
      dom.removeEventListener('focusout', scheduleBlur)
      titleEl?.removeEventListener('focusin', showDock)
      titleEl?.removeEventListener('focusout', scheduleBlur)
    }
  }, [editor])
  useEffect(() => {
    if (!menu) return
    const close = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return
      if (bar.current?.contains(event.target) || sheetRef.current?.contains(event.target) || event.target.closest('.table-action-pill')) return
      setMenu(null)
    }
    document.addEventListener('pointerdown', close); return () => document.removeEventListener('pointerdown', close)
  }, [menu])
  const open = (which: 'convert' | 'insert' | 'more' | 'link' | 'table' | 'lang') => {
    sheetOnTitle.current = onTitleRef.current || lastFocusZone.current === 'title' || (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('pg-title'))
    selection.current = { from: editor.state.selection.from, to: editor.state.selection.to }
    if (which === 'insert') setInsertTab('text')
    if (which === 'convert') setInsertTab(LIST_KINDS.includes(active(editor)) ? 'lists' : 'text')
    if (which === 'link') setLinkDraft(String(editor.getAttributes('link').href ?? 'https://'))
    if (menu === which) {
      setMenu(null)
      return
    }
    // Match native iOS (apps/ios/Engine/toolbar.ts:261-263): dismiss the software keyboard when opening any picker sheet
    // so the sheet sits comfortably at the bottom with full height instead of crowding above the keyboard.
    if (which !== 'link') {
      editor.commands.blur()
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    }
    setMenu(which)
  }
  const closeSheet = (refocus = false) => {
    setMenu(null)
    if (!refocus) return
    requestAnimationFrame(() => {
      if (sheetOnTitle.current) {
        const titleEl = document.querySelector<HTMLTextAreaElement>('.app[data-mobile-page] .pg-title')
        titleEl?.focus()
      } else if (!editor.isDestroyed && editor.isEditable) {
        const { from, to } = selection.current
        try { editor.chain().focus().setTextSelection({ from, to }).run() } catch { editor.commands.focus() }
      }
    })
  }
  const runSerialized = (fn: () => void) => {
    if (editor.view.composing) editor.view.dom.addEventListener('compositionend', () => requestAnimationFrame(fn), { once: true })
    else fn()
  }
  const chooseKind = (item: Kind, asInsert: boolean) => {
    runSerialized(() => {
      if (editor.isDestroyed || !editor.isEditable) return
      const { from, to } = selection.current
      editor.chain().focus().setTextSelection({ from, to }).run()
      if (asInsert) {
        const { $from } = editor.state.selection
        const at = $from.depth ? $from.after(1) : editor.state.doc.content.size
        if (!editor.chain().focus().insertContentAt(at, { type: 'paragraph' }).setTextSelection(at + 1).run()) return
        if (item !== 'Text') apply(editor, item)
      } else if (item !== active(editor)) apply(editor, item)
      setMenu(null)
    })
  }
  const insertSlash = (id: string) => {
    const slashItem = SLASH_ITEMS.find(x => x.id === id)
    if (!slashItem) return
    runSerialized(() => {
      if (editor.isDestroyed || !editor.isEditable) return
      const { from, to } = selection.current
      editor.chain().focus().setTextSelection({ from, to }).run()
      slashItem.run(editor)
      setMenu(null)
    })
  }
  const toggleLink = () => {
    if (editor.isActive('link')) {
      editor.chain().focus().unsetLink().run()
      return
    }
    open('link')
  }
  const applyLink = () => {
    const raw = linkDraft.trim()
    setMenu(null)
    if (!raw || raw === 'https://') return
    const url = /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('/') || raw.startsWith('#') ? raw : `https://${raw}`
    const { from, to } = selection.current
    editor.chain().focus().setTextSelection({ from, to }).setLink({ href: url }).run()
  }

  const root = document.querySelector('.app[data-mobile-page]')
  if (!root) return null

  const dirOnTitle = (menu === 'more' ? sheetOnTitle.current : onTitle)
  const curDir = dirOnTitle ? (titleTarget?.dir ?? 'auto') : activeDir(editor)
  const setDir = (next: 'auto' | 'rtl' | 'ltr', fromSheet = false) => {
    const targetTitle = fromSheet
      ? sheetOnTitle.current
      : (onTitleRef.current || lastFocusZone.current === 'title' || (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('pg-title')))
    if (targetTitle && titleTarget) {
      titleTarget.setDir(next)
      if (fromSheet) setMenu(null)
      const titleEl = document.querySelector<HTMLTextAreaElement>('.app[data-mobile-page] .pg-title')
      if (titleEl && document.activeElement !== titleEl) titleEl.focus({ preventScroll: true })
    } else {
      editor.chain().focus().setDirection(next).run()
      if (fromSheet) setMenu(null)
    }
  }
  const inTable = editor.isActive('table')
  const inCode = editor.isActive('codeBlock')
  const curLang = inCode ? String(editor.getAttributes('codeBlock')?.language ?? '') : ''
  const fa = document.documentElement.lang === 'fa'
  const aligns = ['left', 'center', 'right', 'justify'] as const
  const hasExplicitAlign = aligns.some(a => editor.isActive({ textAlign: a }))
  const fallbackAlign = curDir === 'rtl' || (curDir === 'auto' && fa) ? 'right' : 'left'
  const alignPressed = (a: (typeof aligns)[number]) => editor.isActive({ textAlign: a }) || (!hasExplicitAlign && a === fallbackAlign)
  const pickerTitle =
    menu === 'convert' ? t('Block type')
    : menu === 'insert' ? t('Insert block')
    : menu === 'link' ? t('Link address')
    : menu === 'table' ? t('Table actions')
    : menu === 'lang' ? t('Programming language')
    : t('More tools')

  return <>
    {tablePillPos && createPortal(
      <button
        type="button"
        className="table-action-pill"
        aria-label={t('Table actions')}
        aria-haspopup="menu"
        style={{ top: tablePillPos.top, left: tablePillPos.left }}
        onPointerDown={e => { e.preventDefault(); e.stopPropagation() }}
        onTouchEnd={e => { e.preventDefault(); e.stopPropagation(); setTablePillPos(null); open('table') }}
        onClick={e => { e.preventDefault(); e.stopPropagation(); setTablePillPos(null); open('table') }}
      >
        {Svg.more}
      </button>,
      tablePillPos.host,
    )}
    {createPortal(<div className="mobile-block-wrap" ref={bar}>
    {menu && (
      <section ref={sheetRef} className="mobile-block-menu ios-picker" data-sheet={menu} role={menu === 'more' ? 'dialog' : 'menu'} aria-label={pickerTitle} onTouchMove={e => { if (!(e.target instanceof Element && e.target.closest('.ios-picker-scroll'))) e.preventDefault() }} onWheel={e => e.stopPropagation()}>
        <div className="ios-picker-grabber" aria-hidden="true" />
        <header className="ios-picker-head">
          <span className="ios-picker-title">{pickerTitle}</span>
          <button type="button" className="ios-picker-close ios-ds-icon-btn" aria-label={t('Close')} onPointerDown={e => e.preventDefault()} onClick={() => closeSheet(true)}>
            <Icon name="x" size={16} />
          </button>
        </header>
        {(menu === 'insert' || menu === 'convert') && (
          <div className="ios-picker-tabs" role="tablist">
            {(['text', 'lists', 'blocks'] as const).map(tab => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={insertTab === tab}
                aria-pressed={insertTab === tab}
                onPointerDown={e => e.preventDefault()}
                onClick={() => setInsertTab(tab)}
              >
                {t(tab === 'text' ? 'Text' : tab === 'lists' ? 'Lists' : 'Blocks')}
              </button>
            ))}
          </div>
        )}
        <div className="ios-picker-scroll" onTouchMove={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
          {(menu === 'insert' || menu === 'convert') && insertTab === 'text' && TEXT_KINDS.map(item => (
            <button key={item} type="button" role="menuitemradio" aria-checked={menu === 'convert' && kind === item} aria-label={t(item)} className={'ios-command-row' + (menu === 'convert' && kind === item ? ' is-active' : '')} onPointerDown={e => e.preventDefault()} onClick={() => chooseKind(item, menu === 'insert')}>
              <span className="ios-command-ic" aria-hidden="true">{KIND_ICONS[item] ? <Icon name={KIND_ICONS[item]!} size={18} /> : BADGES[item]}</span>
              <span className="ios-command-copy"><strong>{t(item)}</strong><small>{t(KIND_DESC[item])}</small></span>
              {menu === 'convert' && kind === item && <span className="ios-command-tick">{Svg.tick}</span>}
            </button>
          ))}
          {(menu === 'insert' || menu === 'convert') && insertTab === 'lists' && LIST_KINDS.map(item => (
            <button key={item} type="button" role="menuitemradio" aria-checked={menu === 'convert' && kind === item} aria-label={t(item)} className={'ios-command-row' + (menu === 'convert' && kind === item ? ' is-active' : '')} onPointerDown={e => e.preventDefault()} onClick={() => chooseKind(item, menu === 'insert')}>
              <span className="ios-command-ic" aria-hidden="true">{KIND_ICONS[item] ? <Icon name={KIND_ICONS[item]!} size={18} /> : BADGES[item]}</span>
              <span className="ios-command-copy"><strong>{t(item)}</strong><small>{t(KIND_DESC[item])}</small></span>
              {menu === 'convert' && kind === item && <span className="ios-command-tick">{Svg.tick}</span>}
            </button>
          ))}
          {(menu === 'insert' || menu === 'convert') && insertTab === 'blocks' && BLOCK_IDS.map(id => {
            if (id === 'divider') {
              return (
                <button key="divider" type="button" role="menuitemradio" aria-checked={false} aria-label={t('Divider')} className="ios-command-row" onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().setHorizontalRule().run(); setMenu(null) }}>
                  <span className="ios-command-ic" aria-hidden="true"><Icon name="divider" size={19} /></span>
                  <span className="ios-command-copy"><strong>{t('Divider')}</strong><small>{fa ? 'خط افقی جداکننده' : t('Horizontal line')}</small></span>
                </button>
              )
            }
            const item = SLASH_ITEMS.find(x => x.id === id)
            if (!item) return null
            return (
              <button key={id} type="button" role="menuitemradio" aria-checked={false} aria-label={item.title} className="ios-command-row" onPointerDown={e => e.preventDefault()} onClick={() => insertSlash(id)}>
                <span className="ios-command-ic" aria-hidden="true"><Icon name={BLOCK_ICONS[id]} size={19} /></span>
                <span className="ios-command-copy"><strong>{item.title}</strong><small>{item.hint}</small></span>
              </button>
            )
          })}
          {menu === 'link' && (
            <form className="mobile-link-form" onSubmit={e => { e.preventDefault(); applyLink() }}>
              <input
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                className="ios-prompt-input"
                dir="ltr"
                autoFocus
                value={linkDraft}
                placeholder="https://example.com"
                aria-label={t('Link address')}
                onChange={e => setLinkDraft(e.target.value)}
              />
              <div className="ios-confirm-actions">
                <button type="button" className="ios-btn-secondary" onClick={() => setMenu(null)}>{t('Cancel')}</button>
                <button type="submit" className="ios-btn-primary">{t('Add')}</button>
              </div>
            </form>
          )}
          {menu === 'table' && (
            <>
              {[
                { label: 'Add row above', desc: 'Insert a row above', svg: Svg.rowAbove, run: () => editor.chain().focus().addRowBefore().run() },
                { label: 'Add row below', desc: 'Insert a row below', svg: Svg.rowBelow, run: () => editor.chain().focus().addRowAfter().run() },
                { label: 'Add column before', desc: 'Insert column before', svg: Svg.colBefore, run: () => editor.chain().focus().addColumnBefore().run() },
                { label: 'Add column after', desc: 'Insert column after', svg: Svg.colAfter, run: () => editor.chain().focus().addColumnAfter().run() },
                { label: 'Toggle header row', desc: 'Toggle table header row', svg: Svg.headRow, run: () => editor.chain().focus().toggleHeaderRow().run() },
                { label: 'Delete row', desc: 'Remove current row', svg: Svg.trash, run: () => editor.chain().focus().deleteRow().run() },
                { label: 'Delete column', desc: 'Remove current column', svg: Svg.trash, run: () => editor.chain().focus().deleteColumn().run() },
                { label: 'Delete table', desc: 'Remove entire table', svg: Svg.trash, danger: true, run: () => editor.chain().focus().deleteTable().run() },
              ].map(act => (
                <button
                  key={act.label}
                  type="button"
                  role="menuitem"
                  className={'ios-command-row' + (act.danger ? ' is-danger' : '')}
                  onPointerDown={e => e.preventDefault()}
                  onClick={() => { act.run(); setMenu(null) }}
                >
                  <span className="ios-command-ic" aria-hidden="true">{act.svg}</span>
                  <span className="ios-command-copy"><strong>{t(act.label)}</strong><small>{t(act.desc)}</small></span>
                </button>
              ))}
            </>
          )}
          {menu === 'lang' && (
            <>
              {[{ id: '', name: t('Auto'), alias: 'Plain text / Automatic' }, ...LANGS].map(lang => {
                const activeLang = curLang === lang.id
                return (
                  <button
                    key={lang.id || 'auto'}
                    type="button"
                    role="menuitemradio"
                    aria-checked={activeLang}
                    className={'ios-command-row' + (activeLang ? ' is-active' : '')}
                    onPointerDown={e => e.preventDefault()}
                    onClick={() => { editor.chain().focus().updateAttributes('codeBlock', { language: lang.id }).run(); setMenu(null) }}
                  >
                    <span className="ios-command-ic" aria-hidden="true">{Svg.code}</span>
                    <span className="ios-command-copy"><strong>{lang.name}</strong><small>{lang.id || lang.alias}</small></span>
                    {activeLang && <span className="ios-command-tick">{Svg.tick}</span>}
                  </button>
                )
              })}
            </>
          )}
          {menu === 'more' && (
            <>
              <h3 className="ios-picker-sub">{t('Direction')}</h3>
              {([
                { value: 'rtl' as const, title: t('Right-to-left (RTL)'), desc: 'Force right-to-left text direction', svg: Svg.rtl },
                { value: 'ltr' as const, title: t('Left-to-right (LTR)'), desc: 'Force left-to-right text direction', svg: Svg.ltr },
                { value: 'auto' as const, title: t('Auto direction'), desc: 'Detect direction from text', svg: Svg.layout },
              ]).map(act => (
                <button key={act.value} type="button" className={'ios-command-row' + (curDir === act.value ? ' is-active' : '')} onPointerDown={e => e.preventDefault()} onClick={() => setDir(act.value, true)}>
                  <span className="ios-command-ic" aria-hidden="true">{act.svg}</span>
                  <span className="ios-command-copy"><strong>{act.title}</strong><small>{t(act.desc)}</small></span>
                  {curDir === act.value && <span className="ios-command-tick">{Svg.tick}</span>}
                </button>
              ))}
              {!sheetOnTitle.current && (
                <>
                  <h3 className="ios-picker-sub">{t('Alignment')}</h3>
                  <div className="ios-align-grid">
                    <button type="button" className="ios-align-chip" aria-label={t('Align left')} aria-pressed={alignPressed('left')} onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().setTextAlign('left').run(); setMenu(null) }}>{Svg.alignLeft}</button>
                    <button type="button" className="ios-align-chip" aria-label={t('Align center')} aria-pressed={alignPressed('center')} onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().setTextAlign('center').run(); setMenu(null) }}>{Svg.alignCenter}</button>
                    <button type="button" className="ios-align-chip" aria-label={t('Align right')} aria-pressed={alignPressed('right')} onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().setTextAlign('right').run(); setMenu(null) }}>{Svg.alignRight}</button>
                    <button type="button" className="ios-align-chip" aria-label={t('Justify')} aria-pressed={alignPressed('justify')} onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().setTextAlign('justify').run(); setMenu(null) }}>{Svg.alignJustify}</button>
                  </div>
                  <h3 className="ios-picker-sub">{t('Text')}</h3>
                  {[
                    { title: 'Underline', desc: 'Underline selected text', svg: Svg.underline, active: editor.isActive('underline'), run: () => editor.chain().focus().toggleUnderline().run() },
                    { title: 'Strikethrough', desc: 'Cross out selected text', svg: Svg.strike, active: editor.isActive('strike'), run: () => editor.chain().focus().toggleStrike().run() },
                    { title: 'Inline code', desc: 'Format as inline code', svg: Svg.code, active: editor.isActive('code'), run: () => editor.chain().focus().toggleCode().run() },
                    { title: 'Indent', desc: 'Indent list item', svg: Svg.indent, disabled: !editor.can().sinkListItem('listItem') && !editor.can().sinkListItem('taskItem'), run: () => { if (!editor.chain().focus().sinkListItem('taskItem').run()) editor.chain().focus().sinkListItem('listItem').run() } },
                    { title: 'Outdent', desc: 'Outdent list item', svg: Svg.outdent, disabled: !editor.can().liftListItem('listItem') && !editor.can().liftListItem('taskItem'), run: () => { if (!editor.chain().focus().liftListItem('taskItem').run()) editor.chain().focus().liftListItem('listItem').run() } },
                    { title: 'Undo', desc: 'Undo last change', svg: Svg.undo, disabled: !editor.can().undo(), run: () => editor.chain().focus().undo().run() },
                    { title: 'Redo', desc: 'Redo last change', svg: Svg.redo, disabled: !editor.can().redo(), run: () => editor.chain().focus().redo().run() },
                  ].map(act => (
                    <button key={act.title} type="button" disabled={act.disabled} className={'ios-command-row' + (act.active ? ' is-active' : '')} onPointerDown={e => e.preventDefault()} onClick={() => { act.run(); setMenu(null) }}>
                      <span className="ios-command-ic" aria-hidden="true">{act.svg}</span>
                      <span className="ios-command-copy"><strong>{t(act.title)}</strong><small>{t(act.desc)}</small></span>
                      {act.active && <span className="ios-command-tick">{Svg.tick}</span>}
                    </button>
                  ))}
                </>
              )}
            </>
          )}
        </div>
      </section>
    )}
    <div className="mobile-block-bar" role="toolbar" aria-label={t('Editing tools')} hidden={!dockVisible || (!!menu && menu !== 'link')}>
      <div className="mobile-tools-scroll">
        <button type="button" className="mobile-tool-add" disabled={onTitle} aria-label={t('Insert block')} aria-haspopup="menu" aria-expanded={menu === 'insert'} onPointerDown={e => e.preventDefault()} onClick={() => open('insert')}>{Svg.plus}</button>
        <button type="button" className="mobile-tool-kind" disabled={onTitle} aria-label={t('Block type') + ': ' + t(kind)} aria-haspopup="menu" aria-expanded={menu === 'convert'} onPointerDown={e => e.preventDefault()} onClick={() => open('convert')}>
          <span className="mobile-kind-badge">{BADGES[kind]}</span>
          <span className="mobile-kind-label">{t(kind)}</span>
          <span className="mobile-kind-chev">{Svg.chev}</span>
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Line up')} onPointerDown={e => e.preventDefault()} onClick={() => moveLine(editor, -1)}>{Svg.up}</button>
        <button type="button" disabled={onTitle} aria-label={t('Line down')} onPointerDown={e => e.preventDefault()} onClick={() => moveLine(editor, 1)}>{Svg.down}</button>
        <button type="button" disabled={onTitle} aria-label={t('Bold')} aria-pressed={!onTitle && editor.isActive('bold')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleBold().run()}>{Svg.bold}</button>
        <button type="button" disabled={onTitle} aria-label={t('Italic')} aria-pressed={!onTitle && editor.isActive('italic')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleItalic().run()}>{Svg.italic}</button>
        <button type="button" disabled={onTitle} aria-label={t('Link')} aria-pressed={!onTitle && editor.isActive('link')} onPointerDown={e => e.preventDefault()} onClick={toggleLink}>{Svg.link}</button>
        <button type="button" disabled={onTitle} aria-label={t('Checklist')} aria-pressed={!onTitle && editor.isActive('taskList')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleTaskList().run()}>{Svg.check}</button>
        <button type="button" disabled={onTitle} aria-label={t('Record voice note')} onPointerDown={e => e.preventDefault()} onClick={() => SLASH_ITEMS.find(x => x.id === 'voice')?.run(editor)}>{Svg.mic}</button>
        <button type="button" aria-label={t('Line direction: right-to-left')} aria-pressed={curDir === 'rtl'} onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()} onClick={() => setDir(curDir === 'rtl' ? 'auto' : 'rtl')}>{Svg.rtl}</button>
        <button type="button" aria-label={t('Line direction: left-to-right')} aria-pressed={curDir === 'ltr'} onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()} onClick={() => setDir(curDir === 'ltr' ? 'auto' : 'ltr')}>{Svg.ltr}</button>
        <button type="button" aria-label={t('More tools')} aria-haspopup="dialog" aria-expanded={menu === 'more'} onPointerDown={e => e.preventDefault()} onClick={() => open('more')}>{Svg.more}</button>
      </div>
      <button type="button" className="mobile-hide-kb" aria-label={t('Hide keyboard')} onPointerDown={e => e.preventDefault()} onClick={() => { setMenu(null); setDockVisible(false); if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); editor.commands.blur() }}>{Svg.kb}</button>
    </div>
  </div>, root)}
  </>
}
