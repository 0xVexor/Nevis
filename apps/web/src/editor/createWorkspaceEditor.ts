import { createEditor, type PageRef } from '@nevis/editor'
import type * as Y from 'yjs'
import type { SyncRuntime } from '../runtime'
import { referenceEditorExtensions } from './extensions'
import { t } from '../i18n'

export interface EditorWorkspaceHost {
  rt: Pick<SyncRuntime, 'attachments'>
  pageList: () => PageRef[]
  notify: (message: string) => void
  newPage: (parent: string, title: string) => Promise<string>
  onOpenPage?: ((id: string) => void) | null
}

/** Every document surface uses the same controls and the workspace's attachment store. */
export function createWorkspaceEditor(ws: EditorWorkspaceHost, doc: Y.Doc, host: HTMLElement, ownFindBar = true, onRecordVoice?: () => void) {
  return createEditor(doc, host, {
    pages: () => ws.pageList(),
    onOpenPage: id => ws.onOpenPage?.(id),
    onCreateLinkedPage: title => ws.newPage('', title),
    placeholder: () => t('Start writing, or press / for commands.'),
    notify: message => ws.notify(message),
    attachments: ws.rt.attachments,
    ownFindBar,
    uiExtensions: referenceEditorExtensions(() => ws.pageList()),
    editDrawing: (json, max) => import('../DrawingModal').then(module => module.openDrawingEditor(json, max, message => ws.notify(message))),
    recordVoice: onRecordVoice,
  })
}
