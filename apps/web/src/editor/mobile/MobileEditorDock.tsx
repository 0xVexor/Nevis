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
  return (
    <div className="mobile-block-bar" role="toolbar" aria-label={t('Editing tools')} hidden={hidden}>
      <div className="mobile-tools-scroll">
        <button type="button" className="mobile-tool-add" disabled={onTitle} aria-label={t('Insert block')} aria-haspopup="menu" aria-expanded={menu === 'insert'} onPointerDown={e => e.preventDefault()} onClick={() => onOpen('insert')}>
          <Icon name="plus" size={18} />
        </button>
        <button type="button" className="mobile-tool-kind" disabled={onTitle} aria-label={t('Block type') + ': ' + t(kind)} aria-haspopup="menu" aria-expanded={menu === 'convert'} onPointerDown={e => e.preventDefault()} onClick={() => onOpen('convert')}>
          <span className="mobile-kind-badge">{BADGES[kind]}</span>
          <span className="mobile-kind-label">{t(kind)}</span>
          <span className="mobile-kind-chev"><Icon name="chevron-down" size={13} /></span>
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Line up')} onPointerDown={e => e.preventDefault()} onClick={() => moveLine(editor, -1)}>
          <Icon name="chevron-up" size={17} />
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Line down')} onPointerDown={e => e.preventDefault()} onClick={() => moveLine(editor, 1)}>
          <Icon name="chevron-down" size={17} />
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Bold')} aria-pressed={!onTitle && editor.isActive('bold')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleBold().run()}>
          <Icon name="bold" size={17} />
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Italic')} aria-pressed={!onTitle && editor.isActive('italic')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleItalic().run()}>
          <Icon name="italic" size={17} />
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Link')} aria-pressed={!onTitle && editor.isActive('link')} onPointerDown={e => e.preventDefault()} onClick={onToggleLink}>
          <Icon name="link" size={17} />
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Checklist')} aria-pressed={!onTitle && editor.isActive('taskList')} onPointerDown={e => e.preventDefault()} onClick={() => editor.chain().focus().toggleTaskList().run()}>
          <Icon name="tasks" size={17} />
        </button>
        <button type="button" disabled={onTitle} aria-label={t('Record voice note')} onPointerDown={e => e.preventDefault()} onClick={() => SLASH_ITEMS.find(x => x.id === 'voice')?.run(editor)}>
          <Icon name="mic" size={17} />
        </button>
        <button type="button" aria-label={t('Line direction: right-to-left')} aria-pressed={curDir === 'rtl'} onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()} onClick={() => onSetDir(curDir === 'rtl' ? 'auto' : 'rtl')}>
          <Icon name="direction-rtl" size={17} />
        </button>
        <button type="button" aria-label={t('Line direction: left-to-right')} aria-pressed={curDir === 'ltr'} onMouseDown={e => e.preventDefault()} onPointerDown={e => e.preventDefault()} onClick={() => onSetDir(curDir === 'ltr' ? 'auto' : 'ltr')}>
          <Icon name="direction-ltr" size={17} />
        </button>
        <button type="button" aria-label={t('More tools')} aria-haspopup="dialog" aria-expanded={menu === 'more'} onPointerDown={e => e.preventDefault()} onClick={() => onOpen('more')}>
          <Icon name="more-horizontal" size={17} />
        </button>
      </div>
      <button type="button" className="mobile-hide-kb" aria-label={t('Hide keyboard')} onPointerDown={e => e.preventDefault()} onClick={onHideKeyboard}>
        <Icon name="keyboard-hide" size={18} />
      </button>
    </div>
  )
}
