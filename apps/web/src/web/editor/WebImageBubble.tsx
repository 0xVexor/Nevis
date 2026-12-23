import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { Icon, Toolbar, ToolbarButton, ToolbarGroup, ToolbarSep } from '../../ds'
import { useAnchor } from '../../editor/useAnchor'
import { t } from '../../i18n'
import { IMAGE_WIDTHS, useImageSelection } from '../../shared/editor/useImageSelection'

function B({ icon, title, on, danger, text, onClick }: { icon: ReactNode; title: string; on?: boolean; danger?: boolean; text?: boolean; onClick: () => void }) {
  return (
    <ToolbarButton label={title} pressed={on} danger={danger} text={text} onClick={onClick}>
      {icon}
    </ToolbarButton>
  )
}

/**
 * Browser Web & Tauri Desktop floating toolbar anchored above the selected image.
 */
export function WebImageBubble({ editor }: { editor: Editor }) {
  const { selection: s, setAttrs, enlarge, remove, getAnchorDom } = useImageSelection(editor)
  const box = useAnchor(editor, !!s, getAnchorDom, [s?.pos, s?.w, s?.align])

  if (!s) return null
  return createPortal(
    <Toolbar ref={box} className="image-bubble" label={t('Image')} style={{ position: 'fixed', zIndex: 'var(--ds-z-float)' }} onMouseDown={e => e.preventDefault()}>
      <ToolbarGroup label={t('Size')}>
        {IMAGE_WIDTHS.map(w => (
          <B key={w} icon={<>{w}%</>} text title={t('Width {w}%', { w })} on={s.w === w} onClick={() => setAttrs({ width: w })} />
        ))}
        <B icon={<Icon name="refresh" size={16} />} title={t('Original size')} on={!s.w} onClick={() => setAttrs({ width: 0 })} />
      </ToolbarGroup>
      <ToolbarSep />
      <ToolbarGroup label={t('Position')}>
        <B icon={<Icon name="align-left" size={16} />} title={t('Align left')} on={s.align === 'left'} onClick={() => setAttrs({ align: s.align === 'left' ? '' : 'left' })} />
        <B icon={<Icon name="align-center" size={16} />} title={t('Center')} on={s.align === 'center'} onClick={() => setAttrs({ align: s.align === 'center' ? '' : 'center' })} />
        <B icon={<Icon name="align-right" size={16} />} title={t('Align right')} on={s.align === 'right'} onClick={() => setAttrs({ align: s.align === 'right' ? '' : 'right' })} />
      </ToolbarGroup>
      <ToolbarSep />
      <ToolbarGroup label={t('Image')}>
        <B icon={<Icon name="maximize" size={16} />} title={t('Enlarge')} onClick={enlarge} />
        <B icon={<Icon name="trash" size={16} />} title={t('Remove image')} danger onClick={remove} />
      </ToolbarGroup>
    </Toolbar>,
    document.body,
  )
}
