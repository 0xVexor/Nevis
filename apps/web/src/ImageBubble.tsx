// Adapted from Nevis/spike/tiptap/src/ImageBubble.tsx.
import type { Editor } from '@tiptap/core'
import { Icon, Toolbar, ToolbarButton, ToolbarGroup, ToolbarSep } from './ds'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useEditorState } from './editor/useEditorState'
import { NodeSelection } from '@tiptap/pm/state'
import { useAnchor } from './editor/useAnchor'
import { openLightbox } from './editor/lightbox'
import { t } from './i18n'
import { useMobileLayout } from './useMobileLayout'

const WIDTHS = [25, 50, 75, 100]

function B({ icon, title, on, danger, text, onClick }: { icon: ReactNode; title: string; on?: boolean; danger?: boolean; text?: boolean; onClick: () => void }) {
  return (
    <ToolbarButton label={title} pressed={on} danger={danger} text={text} onClick={onClick}>
      {icon}
    </ToolbarButton>
  )
}
const Group = ToolbarGroup

/** Floating toolbar over the selected image: size, position, enlarge, remove (same look as the table toolbar). */
export function ImageBubble({ editor }: { editor: Editor }) {
  const mobile = useMobileLayout()
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const sel = e?.state.selection
      if (!e || !e.isEditable || !(sel instanceof NodeSelection) || sel.node.type.name !== 'image') return null
      return { pos: sel.from, w: sel.node.attrs.width || 0, align: sel.node.attrs.align || '' }
    },
  })
  const box = useAnchor(editor, !!s, () => (s ? ((editor.view.nodeDOM(s.pos) as HTMLElement | null)?.querySelector('img, video') ?? (editor.view.nodeDOM(s.pos) as HTMLElement | null)) : null), [
    s?.pos,
    s?.w,
    s?.align,
  ])
  if (!s) return null
  const set = (patch: Record<string, unknown>) => editor.chain().focus().updateAttributes('image', patch).run()
  const enlarge = () => {
    const img = (editor.view.nodeDOM(s.pos) as HTMLElement | null)?.querySelector('img')
    if (img?.src) openLightbox({ src: img.src, alt: img.alt })
  }
  if (mobile) {
    return createPortal(
      <div className="ios-image-bar" role="toolbar" aria-label={t('Image')} onPointerDown={(e) => e.preventDefault()}>
        <div className="ios-image-bar-scroll">
          {WIDTHS.map((w) => (
            <button key={w} type="button" className={'ios-img-chip' + (s.w === w ? ' is-active' : '')} aria-pressed={s.w === w} onClick={() => set({ width: w })}>
              {w}%
            </button>
          ))}
          <button type="button" className={'ios-img-chip' + (!s.w ? ' is-active' : '')} aria-label={t('Original size')} aria-pressed={!s.w} onClick={() => set({ width: 0 })}>
            <Icon name="refresh" size={15} />
          </button>
          <span className="ios-img-sep" aria-hidden="true" />
          <button type="button" className={'ios-img-chip' + (s.align === 'left' ? ' is-active' : '')} aria-label={t('Align left')} aria-pressed={s.align === 'left'} onClick={() => set({ align: s.align === 'left' ? '' : 'left' })}>
            <Icon name="align-left" size={15} />
          </button>
          <button type="button" className={'ios-img-chip' + (s.align === 'center' ? ' is-active' : '')} aria-label={t('Center')} aria-pressed={s.align === 'center'} onClick={() => set({ align: s.align === 'center' ? '' : 'center' })}>
            <Icon name="align-center" size={15} />
          </button>
          <button type="button" className={'ios-img-chip' + (s.align === 'right' ? ' is-active' : '')} aria-label={t('Align right')} aria-pressed={s.align === 'right'} onClick={() => set({ align: s.align === 'right' ? '' : 'right' })}>
            <Icon name="align-right" size={15} />
          </button>
          <span className="ios-img-sep" aria-hidden="true" />
          <button type="button" className="ios-img-chip" aria-label={t('Enlarge')} onClick={enlarge}>
            <Icon name="maximize" size={15} />
          </button>
          <button type="button" className="ios-img-chip is-danger" aria-label={t('Remove image')} onClick={() => editor.chain().focus().deleteSelection().run()}>
            <Icon name="trash" size={15} />
          </button>
        </div>
      </div>,
      document.body,
    )
  }
  return createPortal(
    <Toolbar ref={box} className="image-bubble" label={t('Image')} style={{ position: 'fixed', zIndex: 'var(--ds-z-float)' }} onMouseDown={(e) => e.preventDefault()}>
      <Group label={t('Size')}>
        {WIDTHS.map((w) => (
          <B key={w} icon={<>{w}%</>} text title={t('Width {w}%', { w })} on={s.w === w} onClick={() => set({ width: w })} />
        ))}
        <B icon={<Icon name="refresh" size={16} />} title={t('Original size')} on={!s.w} onClick={() => set({ width: 0 })} />
      </Group>
      <ToolbarSep />
      <Group label={t('Position')}>
        <B icon={<Icon name="align-left" size={16} />} title={t('Align left')} on={s.align === 'left'} onClick={() => set({ align: s.align === 'left' ? '' : 'left' })} />
        <B icon={<Icon name="align-center" size={16} />} title={t('Center')} on={s.align === 'center'} onClick={() => set({ align: s.align === 'center' ? '' : 'center' })} />
        <B icon={<Icon name="align-right" size={16} />} title={t('Align right')} on={s.align === 'right'} onClick={() => set({ align: s.align === 'right' ? '' : 'right' })} />
      </Group>
      <ToolbarSep />
      <Group label={t('Image')}>
        <B icon={<Icon name="maximize" size={16} />} title={t('Enlarge')} onClick={enlarge} />
        <B icon={<Icon name="trash" size={16} />} title={t('Remove image')} danger onClick={() => editor.chain().focus().deleteSelection().run()} />
      </Group>
    </Toolbar>,
    document.body,
  )
}
