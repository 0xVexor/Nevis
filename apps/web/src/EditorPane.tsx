import { useIsPwa } from './bootstrap/detectRuntime'
import { PwaEditor } from './pwa/editor/PwaEditor'
import { WebEditor } from './web/editor/WebEditor'
import type { Workspace } from './workspace'

/** Compatibility entry delegating cleanly to the active runtime's editor presentation. */
export function EditorPane(props: { ws: Workspace; id: string; title: string }) {
  const isPwa = useIsPwa()
  return isPwa ? <PwaEditor {...props} /> : <WebEditor {...props} />
}
