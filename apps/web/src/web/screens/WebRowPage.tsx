import { Cell } from '../../DatabaseView'
import { Icon, IconButton, PropertyList, PropertyRow } from '../../ds'
import { EditorMenus } from '../../editor/EditorMenus'
import { t } from '../../i18n'
import { LayoutControls } from '../../LayoutControls'
import { go } from '../../router'
import { ROW_KIND_ICON, useRowDocument } from '../../shared/editor/useRowDocument'
import { Toolbar } from '../../shell/Toolbar'
import { TableBubble } from '../../TableBubble'
import type { Workspace } from '../../workspace'
import { WebImageBubble } from '../editor/WebImageBubble'

/**
 * Browser Web & Tauri Desktop database row page editor.
 * Owns desktop Toolbar, LayoutControls, TableBubble, WebImageBubble, and EditorMenus.
 */
export function WebRowPage({ ws, dbId, id, peek = false }: { ws: Workspace; dbId: string; id: string; peek?: boolean }) {
  const doc = useRowDocument(ws, dbId, id)
  if (!doc.db || !doc.row || !doc.tp) return <p className="small screen">{t('Page not found')}</p>

  return (
    <div className="page-cols" data-testid="row-page">
      <div className={'page' + (doc.findOpen ? ' finding' : '')}>
        {doc.findBar}
        <header className="pg-head">
          {!peek && (
            <div className="pg-add">
              <IconButton label={t('Back to the database')} data-testid="row-back" onClick={() => go({ name: 'page', id: doc.db!.id })}>
                <Icon name="arrow-right" size={16} className="ds-flip" />
              </IconButton>
            </div>
          )}
          <div className="pg-title-row">
            <h1 className="pg-print-title" dir={doc.title.trim() ? 'auto' : undefined}>{doc.title.trim() || t('Untitled')}</h1>
            <textarea
              ref={doc.titleBoxRef}
              className="pg-title"
              data-testid="row-title"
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
        {doc.editor && <Toolbar editor={doc.editor} />}
        {doc.editor && (
          <>
            <LayoutControls editor={doc.editor} />
            <TableBubble editor={doc.editor} />
            <WebImageBubble editor={doc.editor} />
            <EditorMenus editor={doc.editor} ws={ws} id={id} row />
          </>
        )}
        <div className="ec editor" data-testid="row-editor" ref={doc.hostRef} />
      </div>
    </div>
  )
}
