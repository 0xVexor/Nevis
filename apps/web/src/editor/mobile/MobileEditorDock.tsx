import type { Editor } from '@tiptap/core'
import { SLASH_ITEMS } from '@nevis/editor'
import { Icon } from '../../ds'
import { t } from '../../i18n'
import { BADGES, moveLine, type Kind, type MenuKind } from './types'

interface MobileEditorDockProps {
  editor: Editor
  hidden: boolean
  onTitle: boolean
  menu: MenuKind | null
  kind: Kind
  curDir: 'rtl' | 'ltr' | 'auto'
  onOpen: (which: MenuKind) => void
  onToggleLink: () => void
  onSetDir: (next: 'auto' | 'rtl' | 'ltr', fromSheet?: boolean) => void
  onHideKeyboard: () => void
}

export function MobileEditorDock({
  editor,
  hidden,
  onTitle,
  menu,
  kind,
  curDir,
  onOpen,
  onToggleLink,
  onSetDir,
  onHideKeyboard,
}: MobileEditorDockProps) {
  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()

  return (
    <div className="mobile-block-bar" role="toolbar" aria-label={t('Editing tools')} hidden={hidden}>
      <div className="mobile-tools-scroll">
        <button type="button" className="mobile-tool-add" disabled={onTitle} aria-label={t('Insert block')} aria-haspopup="menu" aria-expanded={menu === 'insert'} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => onOpen('insert')}>
          <Icon name="plus" size={18} />
        </button>
        <button type="button" className="mobile-tool-kind" disabled={onTitle} aria-label={t('Block type') + ': ' + t(kind)} aria-haspopup="menu" aria-expanded={menu === 'convert'} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => onOpen('convert')}>
          <span className="mobile-kind-badge">{BADGES[kind]}</span>
          <span className="mobile-kind-label">{t(kind)}</span>
          <span className="mobile-kind-chev"><Icon name="chevron-down" size={13} /></span>
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Line up')} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => moveLine(editor, -1)}>
          <Icon name="chevron-up" size={17} />
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Line down')} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => moveLine(editor, 1)}>
          <Icon name="chevron-down" size={17} />
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Bold')} aria-pressed={!onTitle && editor.isActive('bold')} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => editor.chain().focus().toggleBold().run()}>
          <Icon name="bold" size={17} />
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Italic')} aria-pressed={!onTitle && editor.isActive('italic')} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => editor.chain().focus().toggleItalic().run()}>
          <Icon name="italic" size={17} />
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Link')} aria-pressed={!onTitle && editor.isActive('link')} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={onToggleLink}>
          <Icon name="link" size={17} />
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Checklist')} aria-pressed={!onTitle && editor.isActive('taskList')} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => editor.chain().focus().toggleTaskList().run()}>
          <Icon name="tasks" size={17} />
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Record voice note')} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => SLASH_ITEMS.find(x => x.id === 'voice')?.run(editor)}>
          <Icon name="mic" size={17} />
        </button>
        <button type="button" aria-label={t('Line direction: right-to-left')} aria-pressed={curDir === 'rtl'} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => onSetDir(curDir === 'rtl' ? 'auto' : 'rtl')}>
          <Icon name="direction-rtl" size={17} />
        </button>
        <button type="button" aria-label={t('Line direction: left-to-right')} aria-pressed={curDir === 'ltr'} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => onSetDir(curDir === 'ltr' ? 'auto' : 'ltr')}>
          <Icon name="direction-ltr" size={17} />
        </button>
        <button type="button" aria-label={t('More tools')} aria-haspopup="dialog" aria-expanded={menu === 'more'} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => onOpen('more')}>
          <Icon name="more-horizontal" size={17} />
        </button>
      </div>
      <button type="button" className="mobile-hide-kb" aria-label={t('Hide keyboard')} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={onHideKeyboard}>
        <Icon name="keyboard-hide" size={18} />
      </button>
    </div>
  )
}
