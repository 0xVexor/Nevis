import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { SLASH_ITEMS } from '@nevis/editor'
import { Icon } from '../ds'
import { t } from '../i18n'
import type { TitleDirectionTarget } from '../shell/Toolbar'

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
  } else {
    try {
      const cur = ed.view.coordsAtPos(head)
      for (let step = 22; step <= 88; step += 22) {
        const hit = ed.view.posAtCoords({ left: cur.left, top: cur.top - step })
        if (hit && hit.pos < head) { ed.chain().focus().setTextSelection(hit.pos).run(); return }
      }
    } catch { /* ignore offscreen caret */ }
  }
  const nextPos = Math.max(1, Math.min(ed.state.doc.content.size, head + dir * 2))
  ed.chain().focus().setTextSelection(nextPos).run()
}

type InsertTab = 'text' | 'lists' | 'blocks'
const TEXT_KINDS: Kind[] = ['Text', 'Heading 1', 'Heading 2', 'Heading 3', 'Quote']
const LIST_KINDS: Kind[] = ['Bulleted list', 'Numbered list', 'Checklist']
const BLOCK_IDS = ['toggle', 'callout', 'code', 'table', 'math', 'mathInline', 'mermaid', 'drawing', 'image', 'imageUrl', 'file', 'voice', 'pageLink'] as const

export function MobileBlockBar({ editor, titleTarget }: { editor: Editor; titleTarget?: TitleDirectionTarget }) {
  const [menu, setMenu] = useState<'convert' | 'insert' | 'more' | null>(null)
  const [insertTab, setInsertTab] = useState<InsertTab>('text')
  const [kind, setKind] = useState<Kind>(() => active(editor))
  const [, refresh] = useState(0)
  const selection = useRef({ from: 1, to: 1 })
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => { const update = () => { setKind(active(editor)); refresh(value => value + 1) }; editor.on('selectionUpdate', update); editor.on('transaction', update); return () => { editor.off('selectionUpdate', update); editor.off('transaction', update) } }, [editor])
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const root = document.querySelector<HTMLElement>('.app[data-mobile-page]')
    if (!root) return
    root.setAttribute('data-mobile-editing', '')
    const update = () => requestAnimationFrame(() => {
      if (!editor.isFocused || editor.isDestroyed) return
      const scroller = root.querySelector<HTMLElement>('.scroller')
      const toolbar = bar.current
      if (!scroller || !toolbar) return
      const caret = editor.view.coordsAtPos(editor.state.selection.head)
      const bottom = Math.min(scroller.getBoundingClientRect().bottom, toolbar.getBoundingClientRect().top) - 12
      const top = scroller.getBoundingClientRect().top + 64
      if (caret.bottom > bottom) scroller.scrollTop += caret.bottom - bottom
      else if (caret.top < top) scroller.scrollTop -= top - caret.top
    })
    // also while typing: a new line at the bottom must never end up under the toolbar
    viewport.addEventListener('resize', update); viewport.addEventListener('scroll', update); editor.on('selectionUpdate', update); update()
    return () => { viewport.removeEventListener('resize', update); viewport.removeEventListener('scroll', update); editor.off('selectionUpdate', update); root.removeAttribute('data-mobile-editing') }
  }, [editor])
  useEffect(() => {
    if (!menu) return
    const close = (event: PointerEvent) => { if (event.target instanceof Node && !bar.current?.contains(event.target)) setMenu(null) }
    document.addEventListener('pointerdown', close); return () => document.removeEventListener('pointerdown', close)
  }, [menu])
  const open = (which: 'convert' | 'insert' | 'more') => {
    selection.current = { from: editor.state.selection.from, to: editor.state.selection.to }
    if (which === 'insert') setInsertTab('text')
    setMenu(current => current === which ? null : which)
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
    const url = window.prompt(t('Link address'), editor.getAttributes('link').href ?? 'https://')
    if (!url || !url.trim()) return
    editor.chain().focus().setLink({ href: url.trim() }).run()
  }

  const root = document.querySelector('.app[data-mobile-page]')
  if (!root) return null

  const curDir = titleTarget?.active ? titleTarget.dir : (editor.getAttributes('paragraph').dir ?? editor.getAttributes('heading').dir ?? 'auto')
  const setDir = (next: 'auto' | 'rtl' | 'ltr') => {
    if (titleTarget?.active) titleTarget.setDir(next)
    else editor.chain().focus().setDirection(next).run()
  }
  const inTable = editor.isActive('table')
  const pickerTitle = menu === 'convert' ? t('Block type') : menu === 'insert' ? t('Insert block') : t('More tools')

  return createPortal(<div className="mobile-block-wrap" ref={bar}>
    {menu && (
      <section className="mobile-block-menu ios-picker" role={menu === 'more' ? 'dialog' : 'menu'} aria-label={pickerTitle}>
        <div className="ios-picker-grabber" aria-hidden="true" />
        <header className="ios-picker-head">
          <span className="ios-picker-title">{pickerTitle}</span>
          <button type="button" className="ios-picker-close" aria-label={t('Close')} onPointerDown={e => e.preventDefault()} onClick={() => setMenu(null)}>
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
        <div className="ios-picker-scroll">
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
                <span className="ios-command-ic" aria-hidden="true"><Icon name="sparkles" size={16} /></span>
                <span className="ios-command-copy"><strong>{item.title}</strong><small>{item.hint}</small></span>
              </button>
            )
          })}
          {menu === 'more' && (
            <div className="mobile-more-menu">
              <div className="mobile-more-section">
                <small>{t('Text direction')}</small>
                <div className="mobile-more-grid">
                  <button type="button" aria-pressed={curDir === 'rtl'} onPointerDown={e => e.preventDefault()} onClick={() => setDir('rtl')}>RTL</button>
                  <button type="button" aria-pressed={curDir === 'ltr'} onPointerDown={e => e.preventDefault()} onClick={() => setDir('ltr')}>LTR</button>
                  <button type="button" aria-pressed={curDir === 'auto'} onPointerDown={e => e.preventDefault()} onClick={() => setDir('auto')}>{t('Auto')}</button>
                </div>
              </div>
              <div className="mobile-more-section">
                <small>{t('Alignment')}</small>
                <div className="ios-align-grid">
                  <button type="button" className="ios-align-chip" aria-label={t('Align left')} aria-pressed={editor.isActive({ textAlign: 'left' })} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().setTextAlign('left').run()}>{Svg.alignLeft}</button>
                  <button type="button" className="ios-align-chip" aria-label={t('Align center')} aria-pressed={editor.isActive({ textAlign: 'center' })} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().setTextAlign('center').run()}>{Svg.alignCenter}</button>
                  <button type="button" className="ios-align-chip" aria-label={t('Align right')} aria-pressed={editor.isActive({ textAlign: 'right' })} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().setTextAlign('right').run()}>{Svg.alignRight}</button>
                  <button type="button" className="ios-align-chip" aria-label={t('Justify')} aria-pressed={editor.isActive({ textAlign: 'justify' })} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().setTextAlign('justify').run()}>{Svg.alignJustify}</button>
                </div>
              </div>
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
              {inTable && (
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
    <div className="mobile-block-bar" role="toolbar" aria-label={t('Editing tools')}>
      <div className="mobile-tools-scroll">
        <button type="button" className="mobile-tool-add" aria-label={t('Insert block')} aria-haspopup="menu" aria-expanded={menu === 'insert'} onPointerDown={e => e.preventDefault()} onClick={() => open('insert')}>{Svg.plus}</button>
        <button type="button" className="mobile-tool-kind" aria-label={t('Block type') + ': ' + t(kind)} aria-haspopup="menu" aria-expanded={menu === 'convert'} onPointerDown={e => e.preventDefault()} onClick={() => open('convert')}>
          <span className="mobile-kind-badge">{BADGES[kind]}</span>
          <span className="mobile-kind-label">{t(kind)}</span>
          <span className="mobile-kind-chev">{Svg.chev}</span>
        </button>
        <button type="button" aria-label={t('Line up')} onPointerDown={e => e.preventDefault()} onClick={() => moveLine(editor, -1)}>{Svg.up}</button>
        <button type="button" aria-label={t('Line down')} onPointerDown={e => e.preventDefault()} onClick={() => moveLine(editor, 1)}>{Svg.down}</button>
        <button type="button" aria-label={t('Bold')} aria-pressed={editor.isActive('bold')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleBold().run()}>{Svg.bold}</button>
        <button type="button" aria-label={t('Italic')} aria-pressed={editor.isActive('italic')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleItalic().run()}>{Svg.italic}</button>
        <button type="button" aria-label={t('Link')} aria-pressed={editor.isActive('link')} onPointerDown={e => e.preventDefault()} onClick={toggleLink}>{Svg.link}</button>
        <button type="button" aria-label={t('Checklist')} aria-pressed={editor.isActive('taskList')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleTaskList().run()}>{Svg.check}</button>
        <button type="button" aria-label={t('Record voice note')} onPointerDown={e => e.preventDefault()} onClick={() => SLASH_ITEMS.find(x => x.id === 'voice')?.run(editor)}>{Svg.mic}</button>
        <button type="button" aria-label={t('Line direction: right-to-left')} aria-pressed={curDir === 'rtl'} onPointerDown={e => e.preventDefault()} onClick={() => setDir(curDir === 'rtl' ? 'auto' : 'rtl')}>{Svg.rtl}</button>
        <button type="button" aria-label={t('Line direction: left-to-right')} aria-pressed={curDir === 'ltr'} onPointerDown={e => e.preventDefault()} onClick={() => setDir(curDir === 'ltr' ? 'auto' : 'ltr')}>{Svg.ltr}</button>
        <button type="button" aria-label={t('Undo')} disabled={!editor.can().undo()} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().undo().run()}>{Svg.undo}</button>
        <button type="button" aria-label={t('Redo')} disabled={!editor.can().redo()} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().redo().run()}>{Svg.redo}</button>
        <button type="button" aria-label={t('More tools')} aria-haspopup="dialog" aria-expanded={menu === 'more'} onPointerDown={e => e.preventDefault()} onClick={() => open('more')}>{Svg.more}</button>
      </div>
      <button type="button" className="mobile-hide-kb" aria-label={t('Hide keyboard')} onPointerDown={e => e.preventDefault()} onClick={() => { setMenu(null); if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); editor.commands.blur() }}>{Svg.kb}</button>
    </div>
  </div>, root)
}
