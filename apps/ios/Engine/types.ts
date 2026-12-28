import type { DocHandle, PageRow as CorePageRow } from '@nevis/core'
import type { createWorkspaceEditor } from '../../web/src/editor/createWorkspaceEditor'

export type WorkspaceEditor = ReturnType<typeof createWorkspaceEditor>

export interface ConnectScope {
  ws: string
  device: string
  account: string
  writable: boolean
}

export interface OpenPageState {
  id: string
  handle: DocHandle
  editor?: WorkspaceEditor
  editing?: boolean
  autoTrailing?: boolean
  changed: boolean
  titleDirty?: boolean
  pendingTitle?: string
  timer?: ReturnType<typeof setTimeout> | null
  writes: Promise<void>
}

export interface PageSummaryRow {
  id: string
  title: string
  icon: string
  modified: number
  preview: string
  titleDir: string
  previewDir: string
}

export interface TreeRow {
  id: string
  parent: string
  title: string
  icon: string
  kind: string
  type: string
  isFolder: boolean
  children: number
  modified: number
  preview: string
  titleDir: string
  previewDir: string
}

export interface LegacyDraftBlock {
  id: string
  text: string
  runs?: { text: string; bold?: boolean }[]
}

export interface LegacyDraft {
  id: string
  title: string
  modified: number
  blocks: LegacyDraftBlock[]
}

export interface TransportReply {
  status: number
  headers: Record<string, string>
  binary?: boolean
  body: string
}

export interface WebKitMessageHandler {
  postMessage: (body: unknown) => Promise<unknown> | void
}

declare global {
  interface Window {
    webkit?: {
      messageHandlers?: {
        editorAccess?: WebKitMessageHandler
        pickImage?: WebKitMessageHandler
        pickCoverImage?: WebKitMessageHandler
        dismissKeyboard?: WebKitMessageHandler
        recordVoice?: WebKitMessageHandler
        openUrl?: WebKitMessageHandler
        sheetColor?: WebKitMessageHandler
        syncApplied?: WebKitMessageHandler
        haptic?: WebKitMessageHandler
        transport?: WebKitMessageHandler
      }
    }
    nevisReady?: Promise<void>
  }
}

export type PageEntity = CorePageRow
