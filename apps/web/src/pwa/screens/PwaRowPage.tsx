import { useEffect, useState } from 'react'
import { useViewportLayout } from '../../bootstrap/detectRuntime'
import { Cell } from '../../DatabaseView'
import { Icon, PropertyList, PropertyRow } from '../../ds'
import { EditorMenus } from '../../editor/EditorMenus'
import { MobileBlockBar } from '../../editor/MobileBlockBar'
import { t } from '../../i18n'
import { go } from '../../router'
import { ROW_KIND_ICON, useRowDocument } from '../../shared/editor/useRowDocument'
import type { Workspace } from '../../workspace'
import { PwaImageBubble } from '../editor/PwaImageBubble'
import { usePwaViewportHandle } from '../platform/PwaViewportProvider'

/**
 * Installed PWA database row editor.
 * Reuses the shared row Yjs/TipTap lifecycle via useRowDocument while owning
 * PWA-specific presentation: mobile page header, Edit/Done toggle, MobileBlockBar
 * connected to PwaViewportProvider, and PwaImageBubble.
 * Never mounts desktop-only Toolbar, LayoutControls, TableBubble, or WebImageBubble.
 */
export function PwaRowPage({ ws, dbId, id, peek = false }: { ws: Workspace; dbId: string; id: string; peek?: boolean }) {
  const viewport = useViewportLayout()
  const viewportHandle = usePwaViewportHandle()
  const doc = useRowDocument(ws, dbId, id)
  const [editing, setEditing] = useState(true)

  useEffect(() => {
    doc.editor?.setEditable(editing)
  }, [doc.editor, editing])

  const goBack = () => {
    void ws.flushAll()
    if (viewport === 'expanded' && doc.db) go({ name: 'page', id: doc.db.id })
    else window.dispatchEvent(new Event('nevis:mobile-back'))
  }

  if (!doc.db || !doc.row || !doc.tp) {
    return (
      <div className="page-cols" data-mobile-page="">
        {!peek && (
          <header className="mobile-page-header">
            <button type="button" className="ios-ds-icon-btn" aria-label={t('Back')} onClick={goBack}>
              <Icon name="chevron-left" className="ds-flip" size={18} />
            </button>
          </header>
        )}
        <div className="page"><p className="small screen">{t('Page not found')}</p></div>
      </div>
    )
  }

  return (
    <div className="page-cols" data-testid="row-page" data-mobile-page={!peek ? '' : undefined} data-mobile-editing={editing ? '' : undefined}>
      {!peek && (
        <header className="mobile-page-header">
          <button
            type="button"
            className="ios-ds-icon-btn"
            data-testid="row-back"
            aria-label={viewport === 'expanded' ? t('Back to the database') : t('Back')}
            onClick={goBack}
          >
            <Icon name="chevron-left" className="ds-flip" size={18} />
          </button>
          <div className="mobile-page-center" />
          <div className="mobile-page-actions">
            <button
              type="button"
              className={editing ? 'ios-done-pill' : 'ios-edit-pill'}
              disabled={!doc.editor}
              onClick={() => {
                if (!doc.editor) return
                if (editing) {
                  doc.titleBoxRef.current?.blur()
                  doc.editor.commands.blur()
                  setEditing(false)
                  void ws.flushAll()
                } else {
                  doc.editor.setEditable(true)
                  setEditing(true)
                }
              }}
            >
              {editing ? <><Icon name="check" size={13} /><span>{t('Done')}</span></> : <><Icon name="pencil" size={13} /><span>{t('Edit')}</span></>}
            </button>
          </div>
        </header>
      )}
      <div className={'page' + (doc.findOpen ? ' finding' : '')}>
        {doc.findBar}
        <header className="pg-head">
          <div className="pg-title-row">
            <h1 className="pg-print-title" dir={doc.title.trim() ? 'auto' : undefined}>{doc.title.trim() || t('Untitled')}</h1>
            <textarea
              ref={doc.titleBoxRef}
              className="pg-title"
              data-testid="row-title"
              readOnly={!editing}
              rows={1}
              dir={doc.title.trim() ? 'auto' : undefined}
              aria-label={t('Page title')}
              placeholder={t('Untitled')}
              value={doc.title}
              onChange={e => doc.updateTitle(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); doc.editor?.commands.focus('start') } }}
            />
          </div>
        </header>
        <PropertyList className="pg-props" label={t('Page properties')}>
          {doc.props.map(p => (
            <PropertyRow key={p.id} icon={<Icon name={ROW_KIND_ICON[p.type] ?? 'type'} size={16} />} label={p.name}>
              <Cell ws={ws} db={doc.db!} p={p} row={doc.row!} propertyField />
            </PropertyRow>
          ))}
        </PropertyList>
        {doc.editor && <EditorMenus editor={doc.editor} ws={ws} id={id} row />}
        <div className="ec editor" data-testid="row-editor" ref={doc.hostRef} />
        {doc.editor && <PwaImageBubble editor={doc.editor} />}
      </div>
      {editing && doc.editor && !peek && <MobileBlockBar editor={doc.editor} viewport={viewportHandle} />}
    </div>
  )
}
