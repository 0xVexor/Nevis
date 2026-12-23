import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { Icon } from '../../ds'
import { t } from '../../i18n'
import { IMAGE_WIDTHS, useImageSelection } from '../../shared/editor/useImageSelection'

/**
 * Installed PWA touch-friendly image action dock.
 */
export function PwaImageBubble({ editor }: { editor: Editor }) {
  const { selection: s, setAttrs, enlarge, remove } = useImageSelection(editor)

  if (!s) return null
  return createPortal(
    <div className="ios-image-bar" role="toolbar" aria-label={t('Image')} onPointerDown={e => e.preventDefault()}>
      <div className="ios-image-bar-scroll">
        {IMAGE_WIDTHS.map(w => (
          <button key={w} type="button" className={'ios-img-chip' + (s.w === w ? ' is-active' : '')} aria-pressed={s.w === w} onClick={() => setAttrs({ width: w })}>
            {w}%
          </button>
        ))}
        <button type="button" className={'ios-img-chip' + (!s.w ? ' is-active' : '')} aria-label={t('Original size')} aria-pressed={!s.w} onClick={() => setAttrs({ width: 0 })}>
          <Icon name="refresh" size={15} />
        </button>
        <span className="ios-img-sep" aria-hidden="true" />
        <button type="button" className={'ios-img-chip' + (s.align === 'left' ? ' is-active' : '')} aria-label={t('Align left')} aria-pressed={s.align === 'left'} onClick={() => setAttrs({ align: s.align === 'left' ? '' : 'left' })}>
          <Icon name="align-left" size={15} />
        </button>
        <button type="button" className={'ios-img-chip' + (s.align === 'center' ? ' is-active' : '')} aria-label={t('Center')} aria-pressed={s.align === 'center'} onClick={() => setAttrs({ align: s.align === 'center' ? '' : 'center' })}>
          <Icon name="align-center" size={15} />
        </button>
        <button type="button" className={'ios-img-chip' + (s.align === 'right' ? ' is-active' : '')} aria-label={t('Align right')} aria-pressed={s.align === 'right'} onClick={() => setAttrs({ align: s.align === 'right' ? '' : 'right' })}>
          <Icon name="align-right" size={15} />
        </button>
        <span className="ios-img-sep" aria-hidden="true" />
        <button type="button" className="ios-img-chip" aria-label={t('Enlarge')} onClick={enlarge}>
          <Icon name="maximize" size={15} />
        </button>
        <button type="button" className="ios-img-chip is-danger" aria-label={t('Remove image')} onClick={remove}>
          <Icon name="trash" size={15} />
        </button>
      </div>
    </div>,
    document.body,
  )
}
