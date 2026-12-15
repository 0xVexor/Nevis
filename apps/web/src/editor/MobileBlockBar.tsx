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
  Text: 'Aa',
  'Heading 1': 'H1',
  'Heading 2': 'H2',
  'Heading 3': 'H3',
  'Bulleted list': '•',
  'Numbered list': '1.',
  Checklist: '☑',
  Quote: '“',
  'Code block': '</>',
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
    viewport.addEventListener('resize', update); viewport.addEventListener('scroll', update); update()
    return () => { viewport.removeEventListener('resize', update); viewport.removeEventListener('scroll', update); root.removeAttribute('data-mobile-editing') }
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

  return createPortal(<div className="mobile-block-wrap" ref={bar}>
    {menu === 'convert' && (
      <div className="mobile-block-menu" role="menu" aria-label={t('Block type')}>
        {kinds.map(item => (
          <button key={item} type="button" role="menuitemradio" aria-checked={kind === item} onPointerDown={e => e.preventDefault()} onClick={() => chooseKind(item, false)}>
            <span><b aria-hidden="true">{BADGES[item]}</b> {t(item)}</span>
            {kind === item && <Icon name="check" size={16} />}
          </button>
        ))}
      </div>
    )}
    {menu === 'insert' && (
      <div className="mobile-block-menu" role="menu" aria-label={t('Insert block')}>
        <div className="mobile-block-tabs" role="tablist">
          {(['text', 'lists', 'blocks'] as const).map(tab => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={insertTab === tab}
              className={insertTab === tab ? 'is-active' : ''}
              onPointerDown={e => e.preventDefault()}
              onClick={() => setInsertTab(tab)}
            >
              {t(tab === 'text' ? 'Text' : tab === 'lists' ? 'Lists' : 'Blocks')}
            </button>
          ))}
        </div>
        {insertTab === 'text' && TEXT_KINDS.map(item => (
          <button key={item} type="button" role="menuitemradio" aria-checked={false} onPointerDown={e => e.preventDefault()} onClick={() => chooseKind(item, true)}>
            <span><b aria-hidden="true">{BADGES[item]}</b> {t(item)}</span>
          </button>
        ))}
        {insertTab === 'lists' && LIST_KINDS.map(item => (
          <button key={item} type="button" role="menuitemradio" aria-checked={false} onPointerDown={e => e.preventDefault()} onClick={() => chooseKind(item, true)}>
            <span><b aria-hidden="true">{BADGES[item]}</b> {t(item)}</span>
          </button>
        ))}
        {insertTab === 'blocks' && BLOCK_IDS.map(id => {
          const item = SLASH_ITEMS.find(x => x.id === id)
          if (!item) return null
          return (
            <button key={id} type="button" role="menuitemradio" aria-checked={false} onPointerDown={e => e.preventDefault()} onClick={() => insertSlash(id)}>
              <span>{item.title}</span>
              <small>{item.hint}</small>
            </button>
          )
        })}
      </div>
    )}
    {menu === 'more' && (
      <div className="mobile-block-menu mobile-more-menu" role="dialog" aria-label={t('More tools')}>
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
        <div className="mobile-more-section">
          <small>{t('Text direction')}</small>
          <div className="mobile-more-grid">
            <button type="button" aria-pressed={curDir === 'auto'} onPointerDown={e => e.preventDefault()} onClick={() => setDir('auto')}>{t('Auto')}</button>
            <button type="button" aria-pressed={curDir === 'rtl'} onPointerDown={e => e.preventDefault()} onClick={() => setDir('rtl')}>RTL</button>
            <button type="button" aria-pressed={curDir === 'ltr'} onPointerDown={e => e.preventDefault()} onClick={() => setDir('ltr')}>LTR</button>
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
    <div className="mobile-block-bar" role="toolbar" aria-label={t('Editing tools')}>
      <button type="button" aria-label={t('Insert block')} aria-haspopup="menu" aria-expanded={menu === 'insert'} onPointerDown={e => e.preventDefault()} onClick={() => open('insert')}><Icon name="plus" size={20} /></button>
      <button type="button" aria-label={t('Block type') + ': ' + t(kind)} aria-haspopup="menu" aria-expanded={menu === 'convert'} onPointerDown={e => e.preventDefault()} onClick={() => open('convert')}><span className="mobile-block-type">{BADGES[kind]}</span></button>
      <button type="button" aria-label={t('Bold')} aria-pressed={editor.isActive('bold')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleBold().run()}><Icon name="bold" size={18} /></button>
      <button type="button" aria-label={t('Italic')} aria-pressed={editor.isActive('italic')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleItalic().run()}><Icon name="italic" size={18} /></button>
      <button type="button" aria-label={t('Checklist')} aria-pressed={editor.isActive('taskList')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleTaskList().run()}><Icon name="checklist" size={18} /></button>
      <button type="button" aria-label={t('Link')} aria-pressed={editor.isActive('link')} onPointerDown={e => e.preventDefault()} onClick={toggleLink}><Icon name="link" size={18} /></button>
      <button type="button" aria-label={t('Line direction: right-to-left')} aria-pressed={curDir === 'rtl'} onPointerDown={e => e.preventDefault()} onClick={() => setDir(curDir === 'rtl' ? 'auto' : 'rtl')}><Icon name="arrow-left" size={18} /></button>
      <button type="button" aria-label={t('Line direction: left-to-right')} aria-pressed={curDir === 'ltr'} onPointerDown={e => e.preventDefault()} onClick={() => setDir(curDir === 'ltr' ? 'auto' : 'ltr')}><Icon name="arrow-right" size={18} /></button>
      <button type="button" aria-label={t('Record voice note')} onPointerDown={e => e.preventDefault()} onClick={() => SLASH_ITEMS.find(x => x.id === 'voice')?.run(editor)}><Icon name="mic" size={18} /></button>
      <button type="button" aria-label={t('Undo')} disabled={!editor.can().undo()} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().undo().run()}><Icon name="undo" size={18} /></button>
      <button type="button" aria-label={t('Redo')} disabled={!editor.can().redo()} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().redo().run()}><Icon name="redo" size={18} /></button>
      <button type="button" aria-label={t('More tools')} aria-haspopup="dialog" aria-expanded={menu === 'more'} onPointerDown={e => e.preventDefault()} onClick={() => open('more')}><Icon name="more-horizontal" size={18} /></button>
      <button type="button" aria-label={t('Hide keyboard')} onPointerDown={e => e.preventDefault()} onClick={() => { setMenu(null); if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); editor.commands.blur() }}><Icon name="keyboard" size={18} /></button>
    </div>
  </div>, root)
}
