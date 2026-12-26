import { LANGS } from '../../../packages/editor/src/blocks/code'
import { editLink } from '../../web/src/editor/linkPrompt'
import { iconSvg } from '../../web/src/editor/menuIcons'
import { paletteItems, shownItem, type CommandItem } from '../../web/src/editor/slash'
import { dismissActiveSuggestion, isSuggestionActive, setSuggestionKeyboardHidden } from '../../web/src/editor/suggestionSession'
import { t } from '../../web/src/i18n'
import type { WorkspaceEditor } from './types'

type PanelMode = 'insert' | 'convert' | 'layout' | 'more' | 'table' | 'lang'
type AlignValue = 'left' | 'center' | 'right' | 'justify'

const textKinds = ['Text', 'Heading 1', 'Heading 2', 'Heading 3', 'Quote', 'Code block']
const lists = ['Bulleted list', 'Numbered list', 'Checklist']
const structures = ['Code block', 'Table', 'Callout', 'Toggle', 'Divider', 'Diagram (Mermaid)', 'Formula (block)', 'Formula (inline)', 'Drawing', 'Image', 'Image from link', 'File', 'Voice note', 'Link to page']
const directions = ['Auto direction', 'Right-to-left (RTL)', 'Left-to-right (LTR)']
const svgs = {
  plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  chev: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  bold: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M7 5h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z"/></svg>',
  italic: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M19 4h-9M14 20H5M15 4 9 20"/></svg>',
  underline: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4v6a6 6 0 0 0 12 0V4"/><path d="M4 20h16"/></svg>',
  strike: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><path d="M4 12h16"/></svg>',
  code: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/></svg>',
  link: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  check: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>',
  indent: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M11 12h10M11 18h10M3 9l4 3-4 3"/></svg>',
  outdent: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M11 12h10M11 18h10M7 9l-4 3 4 3"/></svg>',
  rtl: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 10v8M13 10v8M15 4H9a3 3 0 0 0 0 6h6"/><path d="m19 14-3 3 3 3"/></svg>',
  ltr: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 10v8M15 10v8M17 4h-6a3 3 0 0 0 0 6h6"/><path d="m5 14 3 3-3 3"/></svg>',
  layout: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h10M4 18h14"/></svg>',
  undo: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  redo: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>',
  kb: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="11" rx="2.5"/><path d="M7 8h.01M11 8h.01M15 8h.01M17 8h.01M8 11.5h8M9 18l3 3 3-3"/></svg>',
  mic: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  up: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>',
  down: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  table: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/></svg>',
  more: '<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  rowAbove: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="9" rx="2"/><path d="M12 3v5M9.5 5.5 12 3l2.5 2.5"/></svg>',
  rowBelow: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="9" rx="2"/><path d="M12 21v-5M9.5 18.5 12 21l2.5-2.5"/></svg>',
  colBefore: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="11" y="3" width="9" height="18" rx="2"/><path d="M3 12h5M5.5 9.5 3 12l2.5 2.5"/></svg>',
  colAfter: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="9" height="18" rx="2"/><path d="M21 12h-5M18.5 9.5 21 12l-2.5 2.5"/></svg>',
  headRow: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M7 7h10"/></svg>',
  trash: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>',
  alignLeft: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 10h10M4 14h14M4 18h8"/></svg>',
  alignCenter: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M7 10h10M5 14h14M8 18h8"/></svg>',
  alignRight: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M10 10h10M6 14h14M12 18h8"/></svg>',
  alignJustify: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 10h16M4 14h16M4 18h16"/></svg>',
  close: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  tick: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
}
const kindBadges: Record<string, string> = {
  Text: 'T', 'Heading 1': 'H1', 'Heading 2': 'H2', 'Heading 3': 'H3',
  Quote: '❝', 'Code block': '</>', 'Bulleted list': '•', 'Numbered list': '1.', Checklist: '☑',
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = cls
  if (text !== undefined) node.textContent = text
  return node
}

function haptic(kind = 'light'): void {
  void Promise.resolve(window.webkit?.messageHandlers?.haptic?.postMessage(kind)).catch(() => {})
}

function activeKind(ed: WorkspaceEditor): string {
  for (const [node, title] of [['taskList', 'Checklist'], ['orderedList', 'Numbered list'], ['bulletList', 'Bulleted list'], ['codeBlock', 'Code block'], ['blockquote', 'Quote']] as const) {
    if (ed.isActive(node)) return title
  }
  return ed.isActive('heading') ? 'Heading ' + String(ed.getAttributes('heading').level) : 'Text'
}

function activeDir(ed: WorkspaceEditor): 'rtl' | 'ltr' | 'auto' {
  const { $from } = ed.state.selection
  for (let d = $from.depth; d >= 0; d--) {
    const dir = $from.node(d).attrs?.dir
    if (dir === 'rtl' || dir === 'ltr' || dir === 'auto') return dir
  }
  return 'auto'
}

const listItemType = (ed: WorkspaceEditor) => (ed.isActive('taskList') ? 'taskItem' : 'listItem')

export interface TitleDirectionTarget {
  isActive: () => boolean
  getDir: () => 'auto' | 'rtl' | 'ltr'
  setDir: (dir: 'auto' | 'rtl' | 'ltr') => void
}

let editor: WorkspaceEditor | null = null
let titleTarget: TitleDirectionTarget | null = null
let sheetOnTitle = false
let sheetHadFocus = false
let userDismissedKeyboard = false
let savedSelection: { from: number; to: number } = { from: 1, to: 1 }
let panel: PanelMode | null = null
let container: HTMLElement | null = null
let detachViewport: (() => void) | null = null
let onPanelClose: (() => void) | null = null

function resetMainPadding(): void {
  const mainHost = document.querySelector('main')
  if (mainHost && !panel && !document.querySelector('.ds-menu--command, .floating-menu')) {
    mainHost.style.paddingBottom = ''
  }
}

function ensureTargetAbove(menuEl: HTMLElement): void {
  const mainHost = document.querySelector('main')
  if (!mainHost || !menuEl || !editor || editor.isDestroyed) return
  const adjust = () => {
    if (!menuEl.isConnected || getComputedStyle(menuEl).display === 'none' || !editor || editor.isDestroyed) return
    const mr = menuEl.getBoundingClientRect()
    const needed = Math.max(48, window.innerHeight - mr.top + 48)
    mainHost.style.paddingBottom = needed + 'px'
    requestAnimationFrame(() => {
      if (!menuEl.isConnected || !editor || editor.isDestroyed) return
      let targetRect: { top: number; bottom: number } | null = null
      const { from, head } = editor.state.selection
      const domAt = editor.view.domAtPos(from).node
      const elNode = domAt instanceof Element ? domAt : domAt?.parentElement
      const block = elNode?.closest?.('.tableWrapper, pre')
      if (block) targetRect = block.getBoundingClientRect()
      else try { targetRect = editor.view.coordsAtPos(head) } catch {}
      if (!targetRect) return
      const limit = menuEl.getBoundingClientRect().top - 28
      if (targetRect.bottom > limit) {
        mainHost.scrollBy({ top: targetRect.bottom - limit, behavior: 'smooth' })
      } else if (targetRect.top < 16) {
        mainHost.scrollBy({ top: targetRect.top - 16, behavior: 'smooth' })
      }
    })
  }
  requestAnimationFrame(adjust)
  setTimeout(adjust, 220)
}

function closePanel(): void {
  panel = null
  document.getElementById('picker')?.remove()
  window.webkit?.messageHandlers?.sheetColor?.postMessage('')
  if (container && editor?.isEditable && editor?.isFocused) container.hidden = false
  resetMainPadding()
  onPanelClose?.()
}

function command(fn: (ed: WorkspaceEditor) => void): void {
  if (!editor?.isEditable) return
  const ed = editor
  const run = () => { if (!ed.isDestroyed && ed.isEditable) { haptic('light'); closePanel(); fn(ed) } }
  if (ed.view.composing) ed.view.dom.addEventListener('compositionend', () => requestAnimationFrame(run), { once: true })
  else run()
}

function button(label: string, content: string, action: () => void, html = false, keepFocus = true): HTMLButtonElement {
  const b = el('button', '', html ? '' : content)
  if (html) b.innerHTML = content
  b.type = 'button'
  b.setAttribute('aria-label', label)
  if (keepFocus) {
    b.onpointerdown = e => e.preventDefault()
    b.onmousedown = e => e.preventDefault()
  }
  b.onclick = action
  return b
}

function sheetRow(label: string, action: () => void): HTMLButtonElement {
  return button(label, '', action, false, false)
}

function moveLine(ed: WorkspaceEditor, dir: -1 | 1): void {
  const { $from, head } = ed.state.selection
  if (dir > 0) {
    try {
      const cur = ed.view.coordsAtPos(head)
      for (let step = 22; step <= 88; step += 22) {
        const hit = ed.view.posAtCoords({ left: cur.left, top: cur.top + step })
        if (hit && hit.pos > head) {
          ed.chain().focus().setTextSelection(hit.pos).run()
          return
        }
      }
    } catch {}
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
  } else {
    try {
      const cur = ed.view.coordsAtPos(head)
      for (let step = 22; step <= 88; step += 22) {
        const hit = ed.view.posAtCoords({ left: cur.left, top: cur.top - step })
        if (hit && hit.pos < head) {
          ed.chain().focus().setTextSelection(hit.pos).run()
          return
        }
      }
    } catch {}
  }
  const nextPos = Math.max(1, Math.min(ed.state.doc.content.size, head + dir * 2))
  ed.chain().focus().setTextSelection(nextPos).run()
}

function choose(mode: 'insert' | 'convert' | 'layout', item: CommandItem): void {
  command(ed => {
    if (mode === 'insert') {
      const cursor = ed.state.selection.$from
      const pos = cursor.depth ? cursor.after(1) : ed.state.doc.content.size
      ed.chain().focus().insertContentAt(pos, { type: 'paragraph' }).setTextSelection(pos + 1).run()
    } else if (activeKind(ed) === item.title) return
    if (item.title === 'Image' && window.webkit?.messageHandlers?.pickImage) {
      window.webkit.messageHandlers.pickImage.postMessage({})
      return
    }
    if (item.title === 'Voice note' && window.webkit?.messageHandlers?.recordVoice) {
      window.webkit.messageHandlers.recordVoice.postMessage({})
      return
    }
    item.run(ed.chain().focus(), ed).run()
  })
}

function syncViewport(): void {
  const vv = window.visualViewport
  if (!vv) return
  if (document.body.classList.contains('editing-kb')) {
    document.documentElement.style.setProperty('--vv-h', vv.height + 'px')
  } else {
    document.documentElement.style.removeProperty('--vv-h')
  }
  if (window.scrollY || window.scrollX) window.scrollTo(0, 0)
}

function dismissSlashMenus(): void {
  if (editor && dismissActiveSuggestion(editor)) return
  for (const m of document.querySelectorAll('.ds-menu--command, .floating-menu')) m.remove()
  editor?.view?.dom?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
}

function runOnSavedSelection(fn: (ed: WorkspaceEditor, range: { from: number; to: number }) => void): void {
  command(ed => {
    const maxPos = ed.state.doc.content.size
    const from = Math.max(0, Math.min(savedSelection.from, maxPos))
    const to = Math.max(from, Math.min(savedSelection.to, maxPos))
    fn(ed, { from, to })
  })
}

function show(mode: PanelMode): void {
  haptic('selection')
  if (panel === mode) { closePanel(); return }
  closePanel()
  const ed = editor
  if (!ed) return
  sheetHadFocus = ed.isFocused || !!titleTarget?.isActive()
  savedSelection = { from: ed.state.selection.from, to: ed.state.selection.to }
  dismissSlashMenus()
  panel = mode
  ed.commands.blur()
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  if (container) container.hidden = true
  document.body.classList.remove('editing-kb')
  document.documentElement.style.removeProperty('--vv-h')

  const box = el('section', 'picker')
  box.id = 'picker'
  box.dataset.sheet = mode
  const grabber = el('div', 'picker-grabber')
  const heading = el('header', 'picker-header')
  const fa = document.documentElement.lang === 'fa'
  const titles: Record<PanelMode, string> = {
    table: fa ? 'عملیات جدول' : 'Table actions',
    lang: fa ? 'زبان بلوک کد' : 'Code language',
    more: fa ? 'ابزارهای بیشتر' : 'More tools',
    layout: fa ? 'چیدمان متن' : 'Text layout',
    insert: t('Insert block'),
    convert: t('Block type'),
  }
  heading.append(el('span', 'picker-title', titles[mode]))
  const closeBtn = button(t('Close'), svgs.close, () => {
    const active = editor
    const wasTitle = sheetOnTitle
    const shouldRefocus = sheetHadFocus && !userDismissedKeyboard
    const mainHost = document.querySelector<HTMLElement>('main')
    const savedScroll = mainHost?.scrollTop ?? 0
    closePanel()
    if (!shouldRefocus) return
    if (wasTitle) {
      document.getElementById('title')?.focus({ preventScroll: true })
    } else if (active && !active.isDestroyed && active.isEditable) {
      const maxPos = active.state.doc.content.size
      const from = Math.max(0, Math.min(savedSelection.from, maxPos))
      const to = Math.max(from, Math.min(savedSelection.to, maxPos))
      try { active.commands.setTextSelection({ from, to }) } catch {}
      ;(active.view.dom as HTMLElement).focus({ preventScroll: true })
      if (mainHost && Math.abs(mainHost.scrollTop - savedScroll) > 4) mainHost.scrollTop = savedScroll
    }
  }, true)
  closeBtn.className = 'picker-close'
  heading.append(closeBtn)
  const scroll = el('div', 'picker-scroll')

  const presentBox = () => {
    box.append(scroll)
    document.body.append(box)
    window.webkit?.messageHandlers?.sheetColor?.postMessage(getComputedStyle(box).backgroundColor)
    ensureTargetAbove(box)
  }

  if (mode === 'lang') {
    const curLang = String(ed.getAttributes('codeBlock')?.language ?? '')
    for (const [id, rawLabel] of LANGS) {
      const label = id ? rawLabel : 'Auto'
      const desc = id ? id : 'Plain text / Automatic'
      const active = curLang === id
      const row = sheetRow(label, () => runOnSavedSelection((e, range) => e.chain().setTextSelection(range).updateAttributes('codeBlock', { language: id }).run()))
      row.className = active ? 'command-row is-active' : 'command-row'
      const icon = el('span', 'command-icon')
      icon.innerHTML = svgs.code
      const copy = el('span', 'command-copy')
      copy.append(el('strong', '', label), el('small', '', desc))
      row.append(icon, copy)
      if (active) {
        const check = el('span', 'check')
        check.innerHTML = svgs.tick
        row.append(check)
      }
      scroll.append(row)
    }
    box.append(grabber, heading)
    presentBox()
    return
  }

  if (mode === 'table') {
    const actions: { title: string; desc: string; svg: string; danger?: boolean; run: (e: WorkspaceEditor, range: { from: number; to: number }) => boolean }[] = [
      { title: fa ? 'افزودن ردیف بالا' : 'Add row above', desc: fa ? 'درج یک سطر جدید بالای سطر فعلی' : 'Insert a row above', svg: svgs.rowAbove, run: (e, r) => e.chain().setTextSelection(r).addRowBefore().run() },
      { title: fa ? 'افزودن ردیف پایین' : 'Add row below', desc: fa ? 'درج یک سطر جدید پایین سطر فعلی' : 'Insert a row below', svg: svgs.rowBelow, run: (e, r) => e.chain().setTextSelection(r).addRowAfter().run() },
      { title: fa ? 'افزودن ستون قبل' : 'Add column before', desc: fa ? 'درج ستون جدید در کنار ستون فعلی' : 'Insert column before', svg: svgs.colBefore, run: (e, r) => e.chain().setTextSelection(r).addColumnBefore().run() },
      { title: fa ? 'افزودن ستون بعد' : 'Add column after', desc: fa ? 'درج ستون جدید بعد از ستون فعلی' : 'Insert column after', svg: svgs.colAfter, run: (e, r) => e.chain().setTextSelection(r).addColumnAfter().run() },
      { title: fa ? 'سرتیتر ردیف' : 'Toggle header row', desc: fa ? 'تغییر وضعیت ردیف اول به سرتیتر' : 'Toggle table header row', svg: svgs.headRow, run: (e, r) => e.chain().setTextSelection(r).toggleHeaderRow().run() },
      { title: fa ? 'حذف ردیف' : 'Delete row', desc: fa ? 'پاک کردن سطر انتخاب‌شده' : 'Remove current row', svg: svgs.trash, run: (e, r) => e.chain().setTextSelection(r).deleteRow().run() },
      { title: fa ? 'حذف ستون' : 'Delete column', desc: fa ? 'پاک کردن ستون انتخاب‌شده' : 'Remove current column', svg: svgs.trash, run: (e, r) => e.chain().setTextSelection(r).deleteColumn().run() },
      { title: fa ? 'حذف جدول' : 'Delete table', desc: fa ? 'پاک کردن کل جدول از صفحه' : 'Remove entire table', svg: svgs.trash, danger: true, run: (e, r) => e.chain().setTextSelection(r).deleteTable().run() },
    ]
    for (const act of actions) {
      const row = sheetRow(act.title, () => runOnSavedSelection(act.run))
      row.className = act.danger ? 'command-row is-danger' : 'command-row'
      const icon = el('span', 'command-icon')
      icon.innerHTML = act.svg
      const copy = el('span', 'command-copy')
      copy.append(el('strong', '', act.title), el('small', '', act.desc))
      row.append(icon, copy)
      scroll.append(row)
    }
    box.append(grabber, heading)
    presentBox()
    return
  }

  if (mode === 'more') {
    const dirTitle = t('Direction')
    scroll.append(el('h3', '', dirTitle))
    const currentDirection = sheetOnTitle ? (titleTarget?.getDir() ?? 'auto') : activeDir(ed)
    const dirActions: { value: 'auto' | 'rtl' | 'ltr'; title: string; desc: string; svg: string }[] = [
      { value: 'rtl', title: t('Right-to-left (RTL)'), desc: fa ? 'چیدمان راست‌به‌چپ برای این عنوان یا خط' : 'Force right-to-left text direction', svg: svgs.rtl },
      { value: 'ltr', title: t('Left-to-right (LTR)'), desc: fa ? 'چیدمان چپ‌به‌راست برای این عنوان یا خط' : 'Force left-to-right text direction', svg: svgs.ltr },
      { value: 'auto', title: t('Auto direction'), desc: fa ? 'تشخیص خودکار بر اساس نخستین حرف' : 'Detect direction from text', svg: svgs.layout },
    ]
    for (const act of dirActions) {
      const active = currentDirection === act.value
      const row = sheetRow(act.title, () => {
        if (sheetOnTitle && titleTarget) {
          haptic('light')
          closePanel()
          titleTarget.setDir(act.value)
          document.getElementById('title')?.focus()
        } else {
          command(e => e.chain().focus().setDirection(act.value).run())
        }
      })
      row.className = active ? 'command-row is-active' : 'command-row'
      const icon = el('span', 'command-icon')
      icon.innerHTML = act.svg
      const copy = el('span', 'command-copy')
      copy.append(el('strong', '', act.title), el('small', '', act.desc))
      row.append(icon, copy)
      if (active) {
        const check = el('span', 'check')
        check.innerHTML = svgs.tick
        row.append(check)
      }
      scroll.append(row)
    }
    if (!sheetOnTitle) {
      const itemType = listItemType(ed)
      scroll.append(el('h3', '', t('Alignment')))
      const alignRow = el('div', 'align-grid')
      const alignIcons: Record<AlignValue, string> = { left: svgs.alignLeft, center: svgs.alignCenter, right: svgs.alignRight, justify: svgs.alignJustify }
      const alignLabels: Record<AlignValue, string> = { left: 'Align left', center: 'Align center', right: 'Align right', justify: 'Justify' }
      const aligns: AlignValue[] = ['left', 'center', 'right', 'justify']
      const hasExplicitAlign = aligns.some(a => ed.isActive({ textAlign: a }))
      const fallbackAlign: AlignValue = activeDir(ed) === 'rtl' || (activeDir(ed) === 'auto' && fa) ? 'right' : 'left'
      for (const align of aligns) {
        const label = t(alignLabels[align])
        const isPressed = ed.isActive({ textAlign: align }) || (!hasExplicitAlign && align === fallbackAlign)
        const b = button(label, alignIcons[align], () => command(e => e.chain().focus().setTextAlign(align).run()), true, false)
        b.className = 'align-chip'
        b.setAttribute('aria-pressed', String(isPressed))
        alignRow.append(b)
      }
      scroll.append(alignRow)
      const moreActions: { title: string; desc: string; svg: string; active?: boolean; disabled?: boolean; run: (e: WorkspaceEditor) => boolean }[] = [
        { title: t('Underline'), desc: fa ? 'زیرخط کشیدن زیر متن' : 'Underline selected text', svg: svgs.underline, active: ed.isActive('underline'), run: e => e.chain().focus().toggleUnderline().run() },
        { title: t('Strikethrough'), desc: fa ? 'خط زدن روی متن' : 'Cross out selected text', svg: svgs.strike, active: ed.isActive('strike'), run: e => e.chain().focus().toggleStrike().run() },
        { title: t('Inline code'), desc: fa ? 'تبدیل به کد درون‌خطی' : 'Format as inline code', svg: svgs.code, active: ed.isActive('code'), run: e => e.chain().focus().toggleCode().run() },
        { title: t('Indent'), desc: fa ? 'افزایش تورفتگی مورد' : 'Indent list item', svg: svgs.indent, disabled: !ed.can().sinkListItem(itemType), run: e => e.chain().focus().sinkListItem(itemType).run() },
        { title: t('Outdent'), desc: fa ? 'کاهش تورفتگی مورد' : 'Outdent list item', svg: svgs.outdent, disabled: !ed.can().liftListItem(itemType), run: e => e.chain().focus().liftListItem(itemType).run() },
        { title: t('Undo'), desc: fa ? 'بازگشت به تغییر قبلی' : 'Undo last change', svg: svgs.undo, disabled: !ed.can().undo(), run: e => e.chain().focus().undo().run() },
        { title: t('Redo'), desc: fa ? 'اجرای دوباره تغییر' : 'Redo last change', svg: svgs.redo, disabled: !ed.can().redo(), run: e => e.chain().focus().redo().run() },
      ]
      for (const act of moreActions) {
        const row = sheetRow(act.title, () => command(act.run))
        row.className = act.active ? 'command-row is-active' : 'command-row'
        if (act.disabled) row.disabled = true
        const icon = el('span', 'command-icon')
        icon.innerHTML = act.svg
        const copy = el('span', 'command-copy')
        copy.append(el('strong', '', act.title), el('small', '', act.desc))
        row.append(icon, copy)
        scroll.append(row)
      }
    }
    box.append(grabber, heading)
    presentBox()
    return
  }

  const groups: [string, string[]][] = mode === 'layout' ? [[t('Direction'), directions]] : [[t('Text'), textKinds], [t('Lists'), lists], [t('Blocks'), structures]]
  const tabs = el('nav', 'picker-tabs')
  const sections: HTMLElement[] = []
  function select(index: number) {
    sections.forEach((section, at) => {
      section.hidden = at !== index
      tabs.children[at]?.setAttribute('aria-pressed', String(at === index))
    })
    scroll.scrollTop = 0
  }
  const currentDir = activeDir(ed)
  for (const [label, names] of groups) {
    const section = el('section', '')
    const index = sections.length
    sections.push(section)
    tabs.append(button(label, label, () => { haptic('selection'); select(index) }))
    scroll.append(section)
    if (mode === 'layout') section.append(el('h3', '', label))
    const items = paletteItems('', ed, undefined, names)
    for (const name of names) {
      const item = items.find(i => i.title === name)
      if (!item) continue
      const display = shownItem(item)
      const isCurrent = (mode === 'convert' && activeKind(ed) === name) ||
        (mode === 'layout' && ((currentDir === 'auto' && name === 'Auto direction') || (currentDir === 'rtl' && name === 'Right-to-left (RTL)') || (currentDir === 'ltr' && name === 'Left-to-right (LTR)')))
      const row = sheetRow(display.title, () => choose(mode, item))
      row.className = isCurrent ? 'command-row is-active' : 'command-row'
      const icon = el('span', 'command-icon')
      if (item.icon.startsWith('i:')) icon.innerHTML = iconSvg(item.icon.slice(2), 19)
      else icon.textContent = item.icon
      const copy = el('span', 'command-copy')
      copy.append(el('strong', '', display.title), el('small', '', display.desc))
      row.append(icon, copy)
      if (isCurrent) {
        const check = el('span', 'check')
        check.innerHTML = svgs.tick
        row.append(check)
      }
      section.append(row)
    }
  }
  if (mode === 'layout') {
    scroll.append(el('h3', '', t('Alignment')))
    const alignRow = el('div', 'align-grid')
    const alignLabels: Record<AlignValue, string> = { left: 'Align left', center: 'Align center', right: 'Align right', justify: 'Justify' }
    for (const align of ['left', 'center', 'right', 'justify'] as const) {
      const label = t(alignLabels[align])
      const b = button(label, label, () => command(e => e.chain().focus().setTextAlign(align).run()))
      b.className = 'align-chip'
      b.setAttribute('aria-pressed', String(ed.isActive({ textAlign: align })))
      alignRow.append(b)
    }
    scroll.append(alignRow)
  }
  box.append(grabber, heading)
  if (mode !== 'layout') {
    box.append(tabs)
    select(mode === 'convert' && lists.includes(activeKind(ed)) ? 1 : 0)
  }
  presentBox()
}

export const toolbar = {
  hide(): void {
    detachViewport?.()
    detachViewport = null
    document.body.classList.remove('editing-kb')
    document.documentElement.style.removeProperty('--vv-h')
    closePanel()
    container?.remove()
    container = null
    editor = null
    titleTarget = null
    sheetOnTitle = false
  },
  attach(ed: WorkspaceEditor, editing: boolean, nextTitleTarget?: TitleDirectionTarget): void {
    this.hide()
    if (!editing) return
    editor = ed
    titleTarget = nextTitleTarget ?? null
    container = el('aside', 'dock')
    const bar = el('div', 'tools')
    bar.setAttribute('role', 'toolbar')
    const strip = el('div', 'tools-scroll')
    const insert = button(t('Insert block'), svgs.plus, () => show('insert'), true)
    insert.className = 'add'
    const convert = button(t('Block type'), '', () => show('convert'))
    convert.className = 'kind'
    const kindBadge = el('span', 'kind-badge')
    const kindLabel = el('span', 'kind-label')
    const kindChev = el('span', 'kind-chev')
    kindChev.innerHTML = svgs.chev
    convert.append(kindBadge, kindLabel, kindChev)
    const bold = button(t('Bold'), svgs.bold, () => command(e => e.chain().focus().toggleBold().run()), true)
    const italic = button(t('Italic'), svgs.italic, () => command(e => e.chain().focus().toggleItalic().run()), true)
    const link = button(t('Link'), svgs.link, () => command(e => { void editLink(e) }), true)
    const check = button(t('Checklist'), svgs.check, () => command(e => e.chain().focus().toggleTaskList().run()), true)
    const fa = document.documentElement.lang === 'fa'
    const voiceBtn = button(fa ? 'ضبط صدا' : 'Voice note', svgs.mic, () => {
      haptic('selection')
      window.webkit?.messageHandlers?.recordVoice?.postMessage({})
    }, true)
    const lineUp = button(fa ? 'خط بالا' : 'Line up', svgs.up, () => { haptic('selection'); moveLine(ed, -1) }, true)
    const lineDown = button(fa ? 'خط پایین' : 'Line down', svgs.down, () => { haptic('selection'); moveLine(ed, 1) }, true)
    const applySideDir = (side: 'rtl' | 'ltr') => {
      if (titleTarget?.isActive()) {
        haptic('light')
        const next = titleTarget.getDir() === side ? 'auto' : side
        titleTarget.setDir(next)
        update()
        return
      }
      command(e => e.chain().focus().setDirection(activeDir(e) === side ? 'auto' : side).run())
    }
    const rtlBtn = button(t('Right-to-left (RTL)'), svgs.rtl, () => applySideDir('rtl'), true)
    const ltrBtn = button(t('Left-to-right (LTR)'), svgs.ltr, () => applySideDir('ltr'), true)
    const moreBtn = button(fa ? 'ابزارهای بیشتر' : 'More tools', svgs.more, () => {
      sheetOnTitle = !!titleTarget?.isActive()
      show('more')
    }, true)
    const tablePill = button(fa ? 'عملیات جدول' : 'Table actions', svgs.more, () => {
      tablePill.hidden = true
      show('table')
    }, true)
    tablePill.className = 'table-action-pill'
    tablePill.hidden = true
    const mainHost = document.querySelector('main') || document.body
    mainHost.append(tablePill)
    const titleEl = document.getElementById('title')
    let blurTimer: ReturnType<typeof setTimeout> | undefined
    const showDock = () => {
      clearTimeout(blurTimer)
      userDismissedKeyboard = false
      if (!container || ed.isDestroyed || !ed.isEditable) return
      container.hidden = false
      document.body.classList.add('editing-kb')
      syncViewport()
    }
    const hideDock = () => {
      clearTimeout(blurTimer)
      closePanel()
      if (container) container.hidden = true
      tablePill.hidden = true
      document.body.classList.remove('editing-kb')
      document.documentElement.style.removeProperty('--vv-h')
    }
    const scheduleBlurCheck = () => {
      clearTimeout(blurTimer)
      blurTimer = setTimeout(() => {
        if (ed.isDestroyed || !container) return
        const active = document.activeElement
        if (ed.isFocused || active === titleEl || container.contains(active) || panel || document.getElementById('quick-dialog')) return
        hideDock()
      }, 110)
    }

    strip.append(insert, convert, lineUp, lineDown, bold, italic, link, check, voiceBtn, rtlBtn, ltrBtn, moreBtn)
    const hide = button(t('Hide keyboard'), svgs.kb, () => {
      haptic('selection')
      userDismissedKeyboard = true
      if (isSuggestionActive(ed)) {
        setSuggestionKeyboardHidden(ed, true)
      }
      ed.commands.blur()
      titleEl?.blur()
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      hideDock()
    }, true)
    hide.className = 'hide-kb'
    bar.append(strip, hide)
    container.append(bar)
    document.body.append(container)

    const positionTablePill = () => {
      if (!ed.isFocused || !ed.isActive('table') || ed.isDestroyed || !ed.isEditable || panel) {
        tablePill.hidden = true
        return
      }
      const { from } = ed.state.selection
      const domAt = ed.view.domAtPos(from).node
      const elNode = domAt instanceof Element ? domAt : domAt?.parentElement
      const wrap = elNode?.closest?.('.tableWrapper, table')
      if (!wrap) { tablePill.hidden = true; return }
      const mr = mainHost.getBoundingClientRect()
      const r = wrap.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) { tablePill.hidden = true; return }
      tablePill.hidden = false
      tablePill.style.top = Math.max(4, r.top - mr.top + mainHost.scrollTop - 28) + 'px'
      tablePill.style.left = Math.max(20, Math.min(mainHost.clientWidth - 46, r.right - mr.left - 34)) + 'px'
    }
    onPanelClose = positionTablePill

    const update = () => {
      const onTitle = !!titleTarget?.isActive()
      const kind = activeKind(ed)
      const dir = onTitle ? titleTarget!.getDir() : activeDir(ed)
      kindBadge.textContent = kindBadges[kind] || '¶'
      kindLabel.textContent = t(kind)
      bold.setAttribute('aria-pressed', String(!onTitle && ed.isActive('bold')))
      italic.setAttribute('aria-pressed', String(!onTitle && ed.isActive('italic')))
      link.setAttribute('aria-pressed', String(!onTitle && ed.isActive('link')))
      check.setAttribute('aria-pressed', String(!onTitle && ed.isActive('taskList')))
      rtlBtn.setAttribute('aria-pressed', String(dir === 'rtl'))
      ltrBtn.setAttribute('aria-pressed', String(dir === 'ltr'))
      for (const b of [insert, convert, lineUp, lineDown, bold, italic, link, check, voiceBtn]) b.disabled = onTitle
      for (const sel of ed.view.dom.querySelectorAll('.code-lang option[value=""]')) {
        if (sel.textContent !== 'Auto') sel.textContent = 'Auto'
      }
      positionTablePill()
    }

    let frame = 0
    const main = document.querySelector('main')
    const revealCaret = () => {
      if (container?.hidden) return
      syncViewport()
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (ed.isDestroyed || !ed.isFocused || !container || container.hidden || !main || panel) return
        let bottom = container.getBoundingClientRect().top - 12
        const suggestEl = document.querySelector<HTMLElement>('.slash-menu--compact:not([data-kb-hidden])')
        if (suggestEl) {
          const sr = suggestEl.getBoundingClientRect()
          if (sr.height > 0 && sr.top > 0) bottom = Math.min(bottom, sr.top - 12)
        }
        if (bottom <= 40) return
        const rect = ed.view.coordsAtPos(ed.state.selection.head)
        if (rect.bottom > bottom) main.scrollBy(0, rect.bottom - bottom)
        else if (rect.top < 0) main.scrollBy(0, rect.top - 12)
      })
    }

    const onBlur = () => { tablePill.hidden = true }
    const onCodeLangTap = (e: Event) => {
      if (!(e.target instanceof Element)) return
      const btn = e.target.closest('.code-lang-btn, .code-lang')
      if (!btn) return
      e.preventDefault()
      e.stopPropagation()
      if (e.type !== 'click') return
      const wrap = btn.closest('.code-block, .code-bar')?.parentElement || btn.closest('.code-block')
      const codeEl = wrap?.querySelector('code')
      if (codeEl) {
        try {
          const pos = ed.view.posAtDOM(codeEl, 0)
          ed.commands.setTextSelection(pos)
        } catch { /* keep current selection */ }
      }
      show('lang')
    }
    const onDocPointerDown = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('.code-lang-btn, .code-lang')) return
      closePanel()
    }

    ed.on('selectionUpdate', revealCaret)
    ed.on('focus', positionTablePill)
    ed.on('blur', onBlur)
    ed.on('transaction', update)
    window.visualViewport?.addEventListener('resize', revealCaret)
    window.visualViewport?.addEventListener('scroll', syncViewport)
    ed.view.dom.addEventListener('pointerdown', onCodeLangTap, true)
    ed.view.dom.addEventListener('mousedown', onCodeLangTap, true)
    ed.view.dom.addEventListener('click', onCodeLangTap, true)
    ed.view.dom.addEventListener('pointerdown', onDocPointerDown)
    const onTitleFocus = () => { showDock(); update() }
    const onTitleBlur = () => { setTimeout(update, 0); scheduleBlurCheck() }
    ed.view.dom.addEventListener('focusin', showDock)
    ed.view.dom.addEventListener('focusout', scheduleBlurCheck)
    titleEl?.addEventListener('focusin', onTitleFocus)
    titleEl?.addEventListener('focusout', onTitleBlur)

    const slashObserver = new MutationObserver(() => {
      let activeSlash: Element | null = null
      for (const m of document.querySelectorAll('.ds-menu--command, .floating-menu')) {
        if (getComputedStyle(m).display !== 'none') { activeSlash = m; break }
      }
      if (activeSlash instanceof HTMLElement) {
        if (panel) closePanel()
        if (!activeSlash.classList.contains('slash-menu--compact')) ensureTargetAbove(activeSlash)
      } else {
        resetMainPadding()
      }
    })
    slashObserver.observe(document.body, { childList: true, subtree: false })

    detachViewport = () => {
      slashObserver.disconnect()
      clearTimeout(blurTimer)
      cancelAnimationFrame(frame)
      window.visualViewport?.removeEventListener('resize', revealCaret)
      window.visualViewport?.removeEventListener('scroll', syncViewport)
      ed.off('selectionUpdate', revealCaret)
      ed.off('focus', positionTablePill)
      ed.off('blur', onBlur)
      ed.off('transaction', update)
      ed.view.dom.removeEventListener('pointerdown', onCodeLangTap, true)
      ed.view.dom.removeEventListener('mousedown', onCodeLangTap, true)
      ed.view.dom.removeEventListener('click', onCodeLangTap, true)
      ed.view.dom.removeEventListener('pointerdown', onDocPointerDown)
      ed.view.dom.removeEventListener('focusin', showDock)
      ed.view.dom.removeEventListener('focusout', scheduleBlurCheck)
      titleEl?.removeEventListener('focusin', onTitleFocus)
      titleEl?.removeEventListener('focusout', onTitleBlur)
      tablePill.remove()
    }
    ed.on('destroy', () => { detachViewport?.(); detachViewport = null })
    if (ed.isFocused || document.activeElement === titleEl) showDock()
    else hideDock()
    update()
  },
}
