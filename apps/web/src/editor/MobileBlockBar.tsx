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
const TEXT_KINDS: Kind[] = ['Text', 'Heading 1', 'Heading 2', 'Heading 3', 'Quote']
const LIST_KINDS: Kind[] = ['Bulleted list', 'Numbered list', 'Checklist']
const BLOCK_IDS = ['toggle', 'callout', 'code', 'table', 'math', 'mathInline', 'mermaid', 'drawing', 'image', 'imageUrl', 'file', 'voice', 'pageLink'] as const
const BLOCK_ICONS: Record<(typeof BLOCK_IDS)[number], string> = {
  toggle: 'chevron-right',
  callout: 'info',
  code: 'code',
  table: 'table',
  math: 'sparkles',
  mathInline: 'sparkles',
  mermaid: 'graph',
  drawing: 'pencil',
  image: 'image',
  imageUrl: 'link',
  file: 'file',
  voice: 'mic',
  pageLink: 'file-text',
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
  const [tablePillPos, setTablePillPos] = useState<{ top: number; left: number; host: HTMLElement } | null>(null)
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
      if (menuRef.current || onTitleRef.current || !editor.isFocused || editor.isDestroyed || editor.view.composing) return
      const activeEl = document.activeElement
      if (activeEl instanceof HTMLElement && activeEl.classList.contains('pg-title')) return
      const scroller = root.querySelector<HTMLElement>('.scroller')
      const toolbar = bar.current
      if (!scroller || !toolbar) return
      try {
        let caret = editor.view.coordsAtPos(editor.state.selection.head)
        // WebKit can return { top: 0, bottom: 0 } during RTL/Persian text input or wrapped lines; fall back to DOM selection rect.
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
        if (!caret || (caret.top === 0 && caret.bottom === 0) || caret.bottom <= caret.top) return
        const scrollerRect = scroller.getBoundingClientRect()
        const toolbarRect = toolbar.getBoundingClientRect()
        const vpBottom = viewport.offsetTop + viewport.height
        const toolbarTop = Math.min(toolbarRect.height > 0 ? toolbarRect.top : (scrollerRect.bottom - 56), vpBottom - 56)
        // Always keep generous clearance (~1.8 lines / >=48px) above the floating toolbar & iOS accessory bar.
        const lineHeight = Math.max(26, caret.bottom - caret.top)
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
    const scheduleSettle = (e?: Event) => {
      update(e)
      while (timers.length) window.clearTimeout(timers.pop())
      timers.push(window.setTimeout(() => update(e), 120))
      timers.push(window.setTimeout(() => update({ type: 'resize' } as Event), 320))
      timers.push(window.setTimeout(() => update({ type: 'resize' } as Event), 580))
      timers.push(window.setTimeout(() => update({ type: 'resize' } as Event), 850))
    }
    const onSel = () => scheduleSettle()
    const onFocus = () => scheduleSettle({ type: 'resize' } as Event)
    const onTouchEnd = () => scheduleSettle({ type: 'resize' } as Event)
    const dom = editor.view.dom
    // also while typing or tapping: the caret must always stay at least one line above the toolbar/keyboard
    viewport.addEventListener('resize', update); viewport.addEventListener('scroll', update)
    editor.on('selectionUpdate', onSel); editor.on('focus', onFocus)
    dom.addEventListener('touchend', onTouchEnd, { passive: true })
    update()
    return () => {
      while (timers.length) window.clearTimeout(timers.pop())
      viewport.removeEventListener('resize', update); viewport.removeEventListener('scroll', update)
      editor.off('selectionUpdate', onSel); editor.off('focus', onFocus)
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
    if (!menu) return
    const close = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return
      if (bar.current?.contains(event.target) || event.target.closest('.table-action-pill')) return
      setMenu(null)
    }
    document.addEventListener('pointerdown', close); return () => document.removeEventListener('pointerdown', close)
  }, [menu])
  const open = (which: 'convert' | 'insert' | 'more' | 'link' | 'table' | 'lang') => {
    sheetOnTitle.current = onTitleRef.current || lastFocusZone.current === 'title' || (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('pg-title'))
    selection.current = { from: editor.state.selection.from, to: editor.state.selection.to }
    if (which === 'insert') setInsertTab('text')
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
  const curLangLabel = curLang ? (LANGS.find(l => l.id === curLang)?.name ?? curLang) : t('Auto')
  const exitCodeBlock = () => {
    const { $from } = editor.state.selection
    for (let d = $from.depth; d >= 1; d--) {
      if ($from.node(d).type.name === 'codeBlock') {
        const after = $from.after(d)
        if (after >= editor.state.doc.content.size) {
          editor.chain().focus().insertContentAt(after, { type: 'paragraph' }).setTextSelection(after + 1).run()
        } else {
          const nextNode = editor.state.doc.nodeAt(after)
          const target = nextNode?.isTextblock ? after + 1 : after
          editor.chain().focus().setTextSelection(Math.min(editor.state.doc.content.size, target)).run()
        }
        return
      }
    }
  }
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
      <section className="mobile-block-menu ios-picker" data-sheet={menu} role={menu === 'more' ? 'dialog' : 'menu'} aria-label={pickerTitle} onTouchMove={e => { if (!(e.target instanceof Element && e.target.closest('.ios-picker-scroll'))) e.preventDefault() }} onWheel={e => e.stopPropagation()}>
        <div className="ios-picker-grabber" aria-hidden="true" />
        <header className="ios-picker-head">
          <span className="ios-picker-title">{pickerTitle}</span>
          <button type="button" className="ios-picker-close" aria-label={t('Close')} onPointerDown={e => e.preventDefault()} onClick={() => closeSheet(true)}>
            {Svg.close}
          </button>
        </header>
        {menu === 'insert' && (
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
          {menu === 'convert' && kinds.map(item => (
            <button key={item} type="button" role="menuitemradio" aria-checked={kind === item} aria-label={t(item)} className={'ios-command-row' + (kind === item ? ' is-active' : '')} onPointerDown={e => e.preventDefault()} onClick={() => chooseKind(item, false)}>
              <span className="ios-command-ic" aria-hidden="true">{BADGES[item]}</span>
              <span className="ios-command-copy"><strong>{t(item)}</strong><small>{t(KIND_DESC[item])}</small></span>
              {kind === item && <span className="ios-command-tick"><Icon name="check" size={16} /></span>}
            </button>
          ))}
          {menu === 'insert' && insertTab === 'text' && TEXT_KINDS.map(item => (
            <button key={item} type="button" role="menuitemradio" aria-checked={false} aria-label={t(item)} className="ios-command-row" onPointerDown={e => e.preventDefault()} onClick={() => chooseKind(item, true)}>
              <span className="ios-command-ic" aria-hidden="true">{BADGES[item]}</span>
              <span className="ios-command-copy"><strong>{t(item)}</strong><small>{t(KIND_DESC[item])}</small></span>
            </button>
          ))}
          {menu === 'insert' && insertTab === 'lists' && LIST_KINDS.map(item => (
            <button key={item} type="button" role="menuitemradio" aria-checked={false} aria-label={t(item)} className="ios-command-row" onPointerDown={e => e.preventDefault()} onClick={() => chooseKind(item, true)}>
              <span className="ios-command-ic" aria-hidden="true">{BADGES[item]}</span>
              <span className="ios-command-copy"><strong>{t(item)}</strong><small>{t(KIND_DESC[item])}</small></span>
            </button>
          ))}
          {menu === 'insert' && insertTab === 'blocks' && BLOCK_IDS.map(id => {
            const item = SLASH_ITEMS.find(x => x.id === id)
            if (!item) return null
            return (
              <button key={id} type="button" role="menuitemradio" aria-checked={false} aria-label={item.title} className="ios-command-row" onPointerDown={e => e.preventDefault()} onClick={() => insertSlash(id)}>
                <span className="ios-command-ic" aria-hidden="true"><Icon name={BLOCK_ICONS[id]} size={16} /></span>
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
                { label: 'Add row above', desc: 'Insert a row above', icon: 'plus', run: () => editor.chain().focus().addRowBefore().run() },
                { label: 'Add row below', desc: 'Insert a row below', icon: 'plus', run: () => editor.chain().focus().addRowAfter().run() },
                { label: 'Add column before', desc: 'Insert column before', icon: 'plus', run: () => editor.chain().focus().addColumnBefore().run() },
                { label: 'Add column after', desc: 'Insert column after', icon: 'plus', run: () => editor.chain().focus().addColumnAfter().run() },
                { label: 'Toggle header row', desc: 'Toggle table header row', icon: 'table', run: () => editor.chain().focus().toggleHeaderRow().run() },
                { label: 'Delete row', desc: 'Remove current row', icon: 'trash', run: () => editor.chain().focus().deleteRow().run() },
                { label: 'Delete column', desc: 'Remove current column', icon: 'trash', run: () => editor.chain().focus().deleteColumn().run() },
                { label: 'Delete table', desc: 'Remove entire table', icon: 'trash', danger: true, run: () => editor.chain().focus().deleteTable().run() },
              ].map(act => (
                <button
                  key={act.label}
                  type="button"
                  role="menuitem"
                  className={'ios-command-row' + (act.danger ? ' is-danger' : '')}
                  onPointerDown={e => e.preventDefault()}
                  onClick={() => { act.run(); setMenu(null) }}
                >
                  <span className="ios-command-ic" aria-hidden="true"><Icon name={act.icon} size={16} /></span>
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
                    <span className="ios-command-ic" aria-hidden="true"><Icon name="code" size={16} /></span>
                    <span className="ios-command-copy"><strong>{lang.name}</strong><small>{lang.id || lang.alias}</small></span>
                    {activeLang && <span className="ios-command-tick"><Icon name="check" size={16} /></span>}
                  </button>
                )
              })}
            </>
          )}
          {menu === 'more' && (
            <div className="mobile-more-menu">
              <div className="mobile-more-section">
                <small>{t('Text direction')}</small>
                <div className="mobile-more-grid">
                  <button type="button" aria-pressed={curDir === 'rtl'} onPointerDown={e => e.preventDefault()} onClick={() => setDir('rtl', true)}>RTL</button>
                  <button type="button" aria-pressed={curDir === 'ltr'} onPointerDown={e => e.preventDefault()} onClick={() => setDir('ltr', true)}>LTR</button>
                  <button type="button" aria-pressed={curDir === 'auto'} onPointerDown={e => e.preventDefault()} onClick={() => setDir('auto', true)}>{t('Auto')}</button>
                </div>
              </div>
              {!sheetOnTitle.current && (
              <div className="mobile-more-section">
                <small>{t('Alignment')}</small>
                <div className="ios-align-grid">
                  <button type="button" className="ios-align-chip" aria-label={t('Align left')} aria-pressed={editor.isActive({ textAlign: 'left' })} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().setTextAlign('left').run()}>{Svg.alignLeft}</button>
                  <button type="button" className="ios-align-chip" aria-label={t('Align center')} aria-pressed={editor.isActive({ textAlign: 'center' })} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().setTextAlign('center').run()}>{Svg.alignCenter}</button>
                  <button type="button" className="ios-align-chip" aria-label={t('Align right')} aria-pressed={editor.isActive({ textAlign: 'right' })} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().setTextAlign('right').run()}>{Svg.alignRight}</button>
                  <button type="button" className="ios-align-chip" aria-label={t('Justify')} aria-pressed={editor.isActive({ textAlign: 'justify' })} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().setTextAlign('justify').run()}>{Svg.alignJustify}</button>
                </div>
              </div>
              )}
              {!sheetOnTitle.current && (
              <div className="mobile-more-section">
                <small>{t('Text')}</small>
                <div className="mobile-more-grid">
                  <button type="button" aria-pressed={editor.isActive('underline')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleUnderline().run()}><Icon name="underline" size={16} /><span>{t('Underline')}</span></button>
                  <button type="button" aria-pressed={editor.isActive('strike')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleStrike().run()}><Icon name="strikethrough" size={16} /><span>{t('Strikethrough')}</span></button>
                  <button type="button" aria-pressed={editor.isActive('code')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleCode().run()}><Icon name="code" size={16} /><span>{t('Inline code')}</span></button>
                  <button type="button" disabled={!editor.can().sinkListItem('listItem') && !editor.can().sinkListItem('taskItem')} onPointerDown={e => e.preventDefault()} onClick={() => { if (!editor.chain().focus().sinkListItem('taskItem').run()) editor.chain().focus().sinkListItem('listItem').run() }}><Icon name="arrow-right" size={16} /><span>{t('Indent')}</span></button>
                  <button type="button" disabled={!editor.can().liftListItem('listItem') && !editor.can().liftListItem('taskItem')} onPointerDown={e => e.preventDefault()} onClick={() => { if (!editor.chain().focus().liftListItem('taskItem').run()) editor.chain().focus().liftListItem('listItem').run() }}><Icon name="arrow-left" size={16} /><span>{t('Outdent')}</span></button>
                </div>
              </div>
              )}
              {!sheetOnTitle.current && inTable && (
                <div className="mobile-more-section">
                  <small>{t('Table')}</small>
                  <div className="mobile-more-grid">
                    <button type="button" onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().addRowBefore().run(); setMenu(null) }}>{t('Row above')}</button>
                    <button type="button" onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().addRowAfter().run(); setMenu(null) }}>{t('Row below')}</button>
                    <button type="button" onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().addColumnBefore().run(); setMenu(null) }}>{t('Column before')}</button>
                    <button type="button" onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().addColumnAfter().run(); setMenu(null) }}>{t('Column after')}</button>
                    <button type="button" onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().deleteRow().run(); setMenu(null) }}>{t('Delete row')}</button>
                    <button type="button" onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().deleteTable().run(); setMenu(null) }}>{t('Delete table')}</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    )}
    <div className="mobile-block-bar" role="toolbar" aria-label={t('Editing tools')} hidden={!!menu && menu !== 'link'}>
      <div className="mobile-tools-scroll">
        <button type="button" className="mobile-tool-add" disabled={onTitle} aria-label={t('Insert block')} aria-haspopup="menu" aria-expanded={menu === 'insert'} onPointerDown={e => e.preventDefault()} onClick={() => open('insert')}>{Svg.plus}</button>
        <button type="button" className="mobile-tool-kind" disabled={onTitle} aria-label={t('Block type') + ': ' + t(kind)} aria-haspopup="menu" aria-expanded={menu === 'convert'} onPointerDown={e => e.preventDefault()} onClick={() => open('convert')}>
          <span className="mobile-kind-badge">{BADGES[kind]}</span>
          <span className="mobile-kind-label">{t(kind)}</span>
          <span className="mobile-kind-chev">{Svg.chev}</span>
        </button>
        {!onTitle && inCode && (
          <>
            <button type="button" className="table-op" aria-label={t('Programming language')} aria-haspopup="menu" aria-expanded={menu === 'lang'} onPointerDown={e => e.preventDefault()} onClick={() => open('lang')}>
              {curLangLabel}
            </button>
            <button type="button" className="exit-code" aria-label={t('Exit code block')} onPointerDown={e => e.preventDefault()} onClick={exitCodeBlock}>
              {t('Exit')}
            </button>
          </>
        )}
        {!onTitle && inTable && (
          <button type="button" className="table-op" aria-label={t('Table actions')} aria-haspopup="menu" aria-expanded={menu === 'table'} onPointerDown={e => e.preventDefault()} onClick={() => open('table')}>
            <Icon name="table" size={15} />
            <span>{t('Table')}</span>
          </button>
        )}
        <button type="button" disabled={onTitle} aria-label={t('Line up')} onPointerDown={e => e.preventDefault()} onClick={() => moveLine(editor, -1)}>{Svg.up}</button>
        <button type="button" disabled={onTitle} aria-label={t('Line down')} onPointerDown={e => e.preventDefault()} onClick={() => moveLine(editor, 1)}>{Svg.down}</button>
        <button type="button" disabled={onTitle} aria-label={t('Bold')} aria-pressed={!onTitle && editor.isActive('bold')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleBold().run()}>{Svg.bold}</button>
        <button type="button" disabled={onTitle} aria-label={t('Italic')} aria-pressed={!onTitle && editor.isActive('italic')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleItalic().run()}>{Svg.italic}</button>
        <button type="button" disabled={onTitle} aria-label={t('Link')} aria-pressed={!onTitle && editor.isActive('link')} onPointerDown={e => e.preventDefault()} onClick={toggleLink}>{Svg.link}</button>
        <button type="button" disabled={onTitle} aria-label={t('Checklist')} aria-pressed={!onTitle && editor.isActive('taskList')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleTaskList().run()}>{Svg.check}</button>
        <button type="button" disabled={onTitle} aria-label={t('Record voice note')} onPointerDown={e => e.preventDefault()} onClick={() => SLASH_ITEMS.find(x => x.id === 'voice')?.run(editor)}>{Svg.mic}</button>
        <button type="button" aria-label={t('Line direction: right-to-left')} aria-pressed={curDir === 'rtl'} onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()} onClick={() => setDir(curDir === 'rtl' ? 'auto' : 'rtl')}>{Svg.rtl}</button>
        <button type="button" aria-label={t('Line direction: left-to-right')} aria-pressed={curDir === 'ltr'} onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()} onClick={() => setDir(curDir === 'ltr' ? 'auto' : 'ltr')}>{Svg.ltr}</button>
        <button type="button" aria-label={t('Undo')} disabled={onTitle || !editor.can().undo()} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().undo().run()}>{Svg.undo}</button>
        <button type="button" aria-label={t('Redo')} disabled={onTitle || !editor.can().redo()} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().redo().run()}>{Svg.redo}</button>
        <button type="button" aria-label={t('More tools')} aria-haspopup="dialog" aria-expanded={menu === 'more'} onPointerDown={e => e.preventDefault()} onClick={() => open('more')}>{Svg.more}</button>
      </div>
      <button type="button" className="mobile-hide-kb" aria-label={t('Hide keyboard')} onPointerDown={e => e.preventDefault()} onClick={() => { setMenu(null); if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); editor.commands.blur() }}>{Svg.kb}</button>
    </div>
  </div>, root)}
  </>
}
