import type { RefObject } from 'react'
import type { Editor } from '@tiptap/core'
import { SLASH_ITEMS } from '@nevis/editor'
import { Icon } from '../../ds'
import { t } from '../../i18n'
import { LANGS } from '../languages'
import {
  BADGES,
  BLOCK_ICONS,
  BLOCK_IDS,
  KIND_DESC,
  KIND_ICONS,
  LIST_KINDS,
  TEXT_KINDS,
  type InsertTab,
  type Kind,
  type MenuKind,
} from './types'

interface MobilePickerSheetProps {
  editor: Editor
  menu: MenuKind
  sheetRef: RefObject<HTMLElement | null>
  insertTab: InsertTab
  setInsertTab: (tab: InsertTab) => void
  kind: Kind
  linkDraft: string
  setLinkDraft: (val: string) => void
  curLang: string
  curDir: 'rtl' | 'ltr' | 'auto'
  sheetOnTitle: boolean
  fa: boolean
  alignPressed: (align: 'left' | 'center' | 'right' | 'justify') => boolean
  onClose: (refocus?: boolean) => void
  onChooseKind: (item: Kind, asInsert: boolean) => void
  onInsertSlash: (id: string) => void
  onApplyLink: () => void
  onSetDir: (next: 'auto' | 'rtl' | 'ltr', fromSheet?: boolean) => void
  onRunAction: (action: (chain: ReturnType<Editor['chain']>) => void, focusAfter?: boolean) => void
  onClearMenu: () => void
}

export function MobilePickerSheet({
  editor,
  menu,
  sheetRef,
  insertTab,
  setInsertTab,
  kind,
  linkDraft,
  setLinkDraft,
  curLang,
  curDir,
  sheetOnTitle,
  fa,
  alignPressed,
  onClose,
  onChooseKind,
  onInsertSlash,
  onApplyLink,
  onSetDir,
  onRunAction,
  onClearMenu,
}: MobilePickerSheetProps) {
  const pickerTitle =
    menu === 'convert' ? t('Block type')
    : menu === 'insert' ? t('Insert block')
    : menu === 'link' ? t('Link address')
    : menu === 'table' ? t('Table actions')
    : menu === 'lang' ? t('Programming language')
    : t('More tools')

  return (
    <section
      ref={sheetRef}
      className="mobile-block-menu ios-picker"
      data-sheet={menu}
      role={menu === 'more' ? 'dialog' : 'menu'}
      aria-label={pickerTitle}
      onTouchMove={e => { if (!(e.target instanceof Element && e.target.closest('.ios-picker-scroll'))) e.preventDefault() }}
      onWheel={e => e.stopPropagation()}
    >
      <div className="ios-picker-grabber" aria-hidden="true" />
      <header className="ios-picker-head">
        <span className="ios-picker-title">{pickerTitle}</span>
        <button
          type="button"
          className="ios-picker-close ios-ds-icon-btn"
          aria-label={t('Close')}
          onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()}
          onClick={() => onClose(true)}
        >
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
              onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()}
              onClick={() => setInsertTab(tab)}
            >
              {t(tab === 'text' ? 'Text' : tab === 'lists' ? 'Lists' : 'Blocks')}
            </button>
          ))}
        </div>
      )}
      <div className="ios-picker-scroll" onTouchMove={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
        {(menu === 'insert' || menu === 'convert') && insertTab === 'text' && TEXT_KINDS.map(item => (
          <button
            key={item}
            type="button"
            role="menuitemradio"
            aria-checked={menu === 'convert' && kind === item}
            aria-label={t(item)}
            className={'ios-command-row' + (menu === 'convert' && kind === item ? ' is-active' : '')}
            onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()}
            onClick={() => onChooseKind(item, menu === 'insert')}
          >
            <span className="ios-command-ic" aria-hidden="true">{KIND_ICONS[item] ? <Icon name={KIND_ICONS[item]!} size={18} /> : BADGES[item]}</span>
            <span className="ios-command-copy"><strong>{t(item)}</strong><small>{t(KIND_DESC[item])}</small></span>
            {menu === 'convert' && kind === item && <span className="ios-command-tick"><Icon name="check" size={16} /></span>}
          </button>
        ))}
        {(menu === 'insert' || menu === 'convert') && insertTab === 'lists' && LIST_KINDS.map(item => (
          <button
            key={item}
            type="button"
            role="menuitemradio"
            aria-checked={menu === 'convert' && kind === item}
            aria-label={t(item)}
            className={'ios-command-row' + (menu === 'convert' && kind === item ? ' is-active' : '')}
            onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()}
            onClick={() => onChooseKind(item, menu === 'insert')}
          >
            <span className="ios-command-ic" aria-hidden="true">{KIND_ICONS[item] ? <Icon name={KIND_ICONS[item]!} size={18} /> : BADGES[item]}</span>
            <span className="ios-command-copy"><strong>{t(item)}</strong><small>{t(KIND_DESC[item])}</small></span>
            {menu === 'convert' && kind === item && <span className="ios-command-tick"><Icon name="check" size={16} /></span>}
          </button>
        ))}
        {(menu === 'insert' || menu === 'convert') && insertTab === 'blocks' && BLOCK_IDS.map(id => {
          if (id === 'divider') {
            return (
              <button
                key="divider"
                type="button"
                role="menuitemradio"
                aria-checked={false}
                aria-label={t('Divider')}
                className="ios-command-row"
                onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()}
                onClick={() => { editor.chain().focus().setHorizontalRule().run(); onClearMenu() }}
              >
                <span className="ios-command-ic" aria-hidden="true"><Icon name="divider" size={19} /></span>
                <span className="ios-command-copy"><strong>{t('Divider')}</strong><small>{fa ? 'خط افقی جداکننده' : t('Horizontal line')}</small></span>
              </button>
            )
          }
          const item = SLASH_ITEMS.find(x => x.id === id)
          if (!item) return null
          return (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              aria-checked={false}
              aria-label={item.title}
              className="ios-command-row"
              onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()}
              onClick={() => onInsertSlash(id)}
            >
              <span className="ios-command-ic" aria-hidden="true"><Icon name={BLOCK_ICONS[id]} size={19} /></span>
              <span className="ios-command-copy"><strong>{item.title}</strong><small>{item.hint}</small></span>
            </button>
          )
        })}
        {menu === 'link' && (
          <form className="mobile-link-form" onSubmit={e => { e.preventDefault(); onApplyLink() }}>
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
              <button type="button" className="ios-btn-secondary" onClick={onClearMenu}>{t('Cancel')}</button>
              <button type="submit" className="ios-btn-primary">{t('Add')}</button>
            </div>
          </form>
        )}
        {menu === 'table' && (
          <>
            {[
              { label: 'Add row above', desc: 'Insert a row above', icon: 'row-above', run: (c: ReturnType<Editor['chain']>) => c.addRowBefore().run() },
              { label: 'Add row below', desc: 'Insert a row below', icon: 'row-below', run: (c: ReturnType<Editor['chain']>) => c.addRowAfter().run() },
              { label: 'Add column before', desc: 'Insert column before', icon: 'col-left', run: (c: ReturnType<Editor['chain']>) => c.addColumnBefore().run() },
              { label: 'Add column after', desc: 'Insert column after', icon: 'col-right', run: (c: ReturnType<Editor['chain']>) => c.addColumnAfter().run() },
              { label: 'Toggle header row', desc: 'Toggle table header row', icon: 'head-row', run: (c: ReturnType<Editor['chain']>) => c.toggleHeaderRow().run() },
              { label: 'Delete row', desc: 'Remove current row', icon: 'trash', run: (c: ReturnType<Editor['chain']>) => c.deleteRow().run() },
              { label: 'Delete column', desc: 'Remove current column', icon: 'trash', run: (c: ReturnType<Editor['chain']>) => c.deleteColumn().run() },
              { label: 'Delete table', desc: 'Remove entire table', icon: 'trash', danger: true, run: (c: ReturnType<Editor['chain']>) => c.deleteTable().run() },
            ].map(act => (
              <button
                key={act.label}
                type="button"
                role="menuitem"
                className={'ios-command-row' + (act.danger ? ' is-danger' : '')}
                onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()}
                onClick={() => onRunAction(act.run, false)}
              >
                <span className="ios-command-ic" aria-hidden="true"><Icon name={act.icon} size={17} /></span>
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
                  onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()}
                  onClick={() => onRunAction(c => c.updateAttributes('codeBlock', { language: lang.id }).run(), false)}
                >
                  <span className="ios-command-ic" aria-hidden="true"><Icon name="code" size={17} /></span>
                  <span className="ios-command-copy"><strong>{lang.name}</strong><small>{lang.id || lang.alias}</small></span>
                  {activeLang && <span className="ios-command-tick"><Icon name="check" size={16} /></span>}
                </button>
              )
            })}
          </>
        )}
        {menu === 'more' && (
          <>
            <h3 className="ios-picker-sub">{t('Direction')}</h3>
            {([
              { value: 'rtl' as const, title: t('Right-to-left (RTL)'), desc: 'Force right-to-left text direction', icon: 'direction-rtl' },
              { value: 'ltr' as const, title: t('Left-to-right (LTR)'), desc: 'Force left-to-right text direction', icon: 'direction-ltr' },
              { value: 'auto' as const, title: t('Auto direction'), desc: 'Detect direction from text', icon: 'align-left' },
            ]).map(act => (
              <button
                key={act.value}
                type="button"
                className={'ios-command-row' + (curDir === act.value ? ' is-active' : '')}
                onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()}
                onClick={() => onSetDir(act.value, true)}
              >
                <span className="ios-command-ic" aria-hidden="true"><Icon name={act.icon} size={17} /></span>
                <span className="ios-command-copy"><strong>{act.title}</strong><small>{t(act.desc)}</small></span>
                {curDir === act.value && <span className="ios-command-tick"><Icon name="check" size={16} /></span>}
              </button>
            ))}
            {!sheetOnTitle && (
              <>
                <h3 className="ios-picker-sub">{t('Alignment')}</h3>
                <div className="ios-align-grid">
                  <button type="button" className="ios-align-chip" aria-label={t('Align left')} aria-pressed={alignPressed('left')} onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().setTextAlign('left').run(); onClearMenu() }}><Icon name="align-left" size={18} /></button>
                  <button type="button" className="ios-align-chip" aria-label={t('Align center')} aria-pressed={alignPressed('center')} onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().setTextAlign('center').run(); onClearMenu() }}><Icon name="align-center" size={18} /></button>
                  <button type="button" className="ios-align-chip" aria-label={t('Align right')} aria-pressed={alignPressed('right')} onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().setTextAlign('right').run(); onClearMenu() }}><Icon name="align-right" size={18} /></button>
                  <button type="button" className="ios-align-chip" aria-label={t('Justify')} aria-pressed={alignPressed('justify')} onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().setTextAlign('justify').run(); onClearMenu() }}><Icon name="align-justify" size={18} /></button>
                </div>
                <h3 className="ios-picker-sub">{t('Text')}</h3>
                {[
                  { title: 'Underline', desc: 'Underline selected text', icon: 'underline', active: editor.isActive('underline'), run: () => editor.chain().focus().toggleUnderline().run() },
                  { title: 'Strikethrough', desc: 'Cross out selected text', icon: 'strikethrough', active: editor.isActive('strike'), run: () => editor.chain().focus().toggleStrike().run() },
                  { title: 'Inline code', desc: 'Format as inline code', icon: 'code', active: editor.isActive('code'), run: () => editor.chain().focus().toggleCode().run() },
                  { title: 'Indent', desc: 'Indent list item', icon: 'indent', disabled: !editor.can().sinkListItem('listItem') && !editor.can().sinkListItem('taskItem'), run: () => { if (!editor.chain().focus().sinkListItem('taskItem').run()) editor.chain().focus().sinkListItem('listItem').run() } },
                  { title: 'Outdent', desc: 'Outdent list item', icon: 'outdent', disabled: !editor.can().liftListItem('listItem') && !editor.can().liftListItem('taskItem'), run: () => { if (!editor.chain().focus().liftListItem('taskItem').run()) editor.chain().focus().liftListItem('listItem').run() } },
                  { title: 'Undo', desc: 'Undo last change', icon: 'undo', disabled: !editor.can().undo(), run: () => editor.chain().focus().undo().run() },
                  { title: 'Redo', desc: 'Redo last change', icon: 'redo', disabled: !editor.can().redo(), run: () => editor.chain().focus().redo().run() },
                ].map(act => (
                  <button
                    key={act.title}
                    type="button"
                    disabled={act.disabled}
                    className={'ios-command-row' + (act.active ? ' is-active' : '')}
                    onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()}
                    onClick={() => { act.run(); onClearMenu() }}
                  >
                    <span className="ios-command-ic" aria-hidden="true"><Icon name={act.icon} size={17} /></span>
                    <span className="ios-command-copy"><strong>{t(act.title)}</strong><small>{t(act.desc)}</small></span>
                    {act.active && <span className="ios-command-tick"><Icon name="check" size={16} /></span>}
                  </button>
                ))}
              </>
            )}
          </>
        )}
      </div>
    </section>
  )
}
