import { useCallback, useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import type { DocHandle } from '@nevis/core'
import { closeCommandPalette } from '../../editor/commandPalette'
import { createWorkspaceEditor } from '../../editor/createWorkspaceEditor'
import { usePageFind } from '../../editor/usePageFind'
import { t } from '../../i18n'
import { enrollBiometric, hasBiometricEnrolled, isBiometricSupported, isPageCurrentlyLocked, unlockPageInSession, usePageLockState, verifyBiometric, verifyLockPin } from '../../pageLock'
import { projectWorkspacePages } from '../../shell/adapt'
import { normalizeCoverPos, serializeStoredCover } from '../../shell/coverCatalog'
import type { Cover, CoverPosition } from '../../shell/model'
import type { Workspace } from '../../workspace'

export interface WorkspaceDocumentState {
  hostRef: React.RefObject<HTMLDivElement | null>
  state: 'loading' | 'ready' | 'needs-update' | 'error'
  retry: () => void
  editor: Editor | null
  meta: ReturnType<typeof projectWorkspacePages>[number] | undefined
  name: string
  setName: (next: string) => void
  titleFocused: boolean
  setTitleFocused: (focused: boolean) => void
  titleInput: React.RefObject<HTMLTextAreaElement | null>
  titleWord: React.RefObject<{ ctrl: 'L' | 'R' | null; shift: 'L' | 'R' | null; armed: boolean }>
  setCover: (c: Cover | undefined) => Promise<void>
  setIcon: (icon: string) => Promise<void>
  repositionCover: (pos: CoverPosition) => Promise<void>
  restoreSelectionSilently: (sel: { from: number; to: number } | null) => void
  setTitleDir: (dir: 'auto' | 'rtl' | 'ltr') => void
  titleTarget: { active: boolean; dir: 'auto' | 'rtl' | 'ltr'; setDir: (dir: 'auto' | 'rtl' | 'ltr') => void }
  voiceOpen: boolean
  setVoiceOpen: (open: boolean) => void
  coverMenu: DOMRect | null
  setCoverMenu: (rect: DOMRect | null) => void
  findOpen: boolean
  findBar: React.ReactNode
  diverged: boolean
  heads: { pos: number; level: number; text: string }[]
  locked: boolean
  pinDraft: string
  setPinDraft: (val: string) => void
  pinErr: boolean
  setPinErr: (err: boolean) => void
  bioReady: boolean
  bioEnrolled: boolean
  unlockWithPin: () => Promise<boolean>
  unlockWithBiometric: () => Promise<'ok' | 'need-pin' | 'failed'>
}

/**
 * Shared Yjs + TipTap document lifecycle hook used by both WebEditor and PwaEditor.
 * Guarantees the editor instance is created once per `(ws, id, locked)` and never destroyed
 * on viewport resize, keyboard open/close, orientation change, or toolbar/sheet toggles.
 */
export function useWorkspaceDocument(
  ws: Workspace,
  id: string,
  title: string,
  options?: { filterLinkPage?: (page: { id: string; title: string }) => boolean; onBeforeOpenCover?: () => void },
): WorkspaceDocumentState {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const deferredOpenRef = useRef(false)
  const [hostMounted, setHostMounted] = useState(0)
  const reqGenRef = useRef(0)
  const [state, setState] = useState<'loading' | 'ready' | 'needs-update' | 'error'>('loading')
  const [retryTick, setRetryTick] = useState(0)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [name, setName] = useState(title)
  const [titleFocused, setTitleFocused] = useState(false)
  const titleInput = useRef<HTMLTextAreaElement | null>(null)
  const titleWord = useRef<{ ctrl: 'L' | 'R' | null; shift: 'L' | 'R' | null; armed: boolean }>({ ctrl: null, shift: null, armed: false })
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [coverMenu, setCoverMenu] = useState<DOMRect | null>(null)
  const [pinDraft, setPinDraft] = useState('')
  const [pinErr, setPinErr] = useState(false)
  const [bioReady, setBioReady] = useState(false)
  const [bioEnrolled, setBioEnrolled] = useState(() => hasBiometricEnrolled())
  const filterLinkPageRef = useRef(options?.filterLinkPage)
  filterLinkPageRef.current = options?.filterLinkPage

  usePageLockState()
  const locked = isPageCurrentlyLocked(ws, id)

  useEffect(() => { void isBiometricSupported().then(setBioReady) }, [])
  useEffect(() => {
    if (document.activeElement !== titleInput.current) setName(title)
  }, [id, title])

  // Re-trigger mount effect only when a previous open attempt was deferred because hostRef was unmounted (e.g. error retry).
  useEffect(() => {
    if (deferredOpenRef.current && !locked && state === 'loading' && hostRef.current) {
      deferredOpenRef.current = false
      setHostMounted(n => n + 1)
    }
  }, [locked, state])

  useEffect(() => {
    if (locked) return
    if (!hostRef.current) {
      deferredOpenRef.current = true
      return
    }
    deferredOpenRef.current = false
    const gen = ++reqGenRef.current
    const hostEl = hostRef.current
    let ed: Editor | null = null
    let handle: DocHandle | null = null
    let dead = false
    setState('loading')
    setEditor(null)
    void ws.openDoc(id).then(h => {
      if (dead || gen !== reqGenRef.current || !hostEl.isConnected || h.isClosed) {
        void ws.closeDoc(id)
        return
      }
      handle = h
      if (h.needsUpdate) { setState('needs-update'); return }
      const filterLinkPage = filterLinkPageRef.current
      const editorHost = filterLinkPage
        ? {
          rt: ws.rt,
          pageList: () => ws.pageList().filter(filterLinkPage),
          notify: (m: string) => ws.notify(m),
          newPage: (parent: string, t0: string) => ws.newPage(parent, t0),
          onOpenPage: ws.onOpenPage,
        }
        : ws
      ed = createWorkspaceEditor(editorHost, h.ydoc, hostEl, true, () => setVoiceOpen(true))
      const tpl = ws.takeTemplate(id)
      if (tpl && ed.isEmpty) ed.commands.setContent(tpl as never)
      ;(window as unknown as { __editor?: Editor }).__editor = ed
      setEditor(ed)
      setState('ready')
    }).catch(() => {
      if (!dead && gen === reqGenRef.current) setState('error')
    })
    return () => {
      dead = true
      if (ed) {
        closeCommandPalette(ed)
        if ((window as unknown as { __editor?: Editor }).__editor === ed) {
          delete (window as unknown as { __editor?: Editor }).__editor
        }
        ed.destroy()
      }
      if (handle) void ws.closeDoc(id)
    }
  }, [ws, id, locked, retryTick, hostMounted])

  const retry = useCallback(() => {
    setState('loading')
    setRetryTick(n => n + 1)
  }, [])

  const meta = projectWorkspacePages(ws).find(p => p.id === id)
  const diverged = ws.diverged.has(id)
  const iconWriteGenRef = useRef(0)
  const coverWriteGenRef = useRef(0)
  const onBeforeOpenCoverRef = useRef(options?.onBeforeOpenCover)
  onBeforeOpenCoverRef.current = options?.onBeforeOpenCover

  useEffect(() => {
    setCoverMenu(null)
    iconWriteGenRef.current += 1
    coverWriteGenRef.current += 1
  }, [id])

  const canMutateMeta = !locked && !diverged && state === 'ready'

  const setIcon = useCallback(async (icon: string) => {
    if (!canMutateMeta) return
    const gen = ++iconWriteGenRef.current
    const targetId = id
    try {
      await ws.setMeta(targetId, { icon })
    } catch {
      if (gen === iconWriteGenRef.current) ws.notify(t('Could not save changes. Please try again.'))
    }
  }, [ws, id, canMutateMeta])

  const setCover = useCallback(async (c: Cover | undefined) => {
    if (!canMutateMeta) return
    const gen = ++coverWriteGenRef.current
    const targetId = id
    try {
      await ws.setMeta(targetId, { cover: c ? serializeStoredCover(c) : null })
    } catch {
      if (gen === coverWriteGenRef.current) ws.notify(t('Could not save changes. Please try again.'))
    }
  }, [ws, id, canMutateMeta])

  const repositionCover = useCallback(async (pos: CoverPosition) => {
    if (!canMutateMeta || meta?.cover?.kind !== 'image') return
    const next: Cover = { kind: 'image', file: meta.cover.file, pos: normalizeCoverPos(pos) }
    await setCover(next)
  }, [canMutateMeta, meta?.cover, setCover])

  const restoreSelectionSilently = useCallback((sel: { from: number; to: number } | null) => {
    if (!sel || !editor || editor.isDestroyed) return
    try {
      const max = editor.state.doc.content.size
      const from = Math.max(0, Math.min(sel.from, max))
      const to = Math.max(0, Math.min(sel.to, max))
      const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to))
      editor.view.dispatch(tr)
    } catch {
      // Ignore invalid positions after concurrent edits.
    }
  }, [editor])

  const setTitleDir = (dir: 'auto' | 'rtl' | 'ltr') => void ws.setMeta(id, { titleDir: dir === 'auto' ? '' : dir })
  const titleTarget = { active: titleFocused, dir: (meta?.titleDir ?? 'auto') as 'auto' | 'rtl' | 'ltr', setDir: setTitleDir }
  const { open: findOpen, bar: findBar } = usePageFind(editor)

  useEffect(() => {
    const f = (e: Event) => {
      if (locked || diverged) return
      onBeforeOpenCoverRef.current?.()
      setCoverMenu((e as CustomEvent<DOMRect>).detail)
    }
    window.addEventListener('nevis:page-cover', f)
    return () => window.removeEventListener('nevis:page-cover', f)
  }, [locked, diverged])

  useEffect(() => {
    const notify = (event: Event) => ws.notify(String((event as CustomEvent<string>).detail))
    window.addEventListener('layout-message', notify)
    return () => window.removeEventListener('layout-message', notify)
  }, [ws])

  const [heads, setHeads] = useState<{ pos: number; level: number; text: string }[]>([])
  useEffect(() => {
    if (!editor) return
    const read = () => {
      const out: { pos: number; level: number; text: string }[] = []
      editor.state.doc.descendants((n, pos) => {
        if (n.type.name === 'heading' && n.attrs.level <= 3 && n.textContent.trim()) {
          out.push({ pos, level: n.attrs.level, text: n.textContent })
        }
      })
      setHeads(out)
    }
    read()
    editor.on('update', read)
    return () => { editor.off('update', read) }
  }, [editor])

  const unlockWithPin = async () => {
    if (await verifyLockPin(ws, pinDraft.trim())) {
      setPinDraft('')
      setPinErr(false)
      unlockPageInSession(id)
      return true
    }
    setPinErr(true)
    return false
  }

  const unlockWithBiometric = async (): Promise<'ok' | 'need-pin' | 'failed'> => {
    if (bioEnrolled) {
      if (await verifyBiometric()) { setPinErr(false); unlockPageInSession(id); return 'ok' }
      return 'failed'
    }
    if (await verifyLockPin(ws, pinDraft.trim())) {
      if (await enrollBiometric()) setBioEnrolled(true)
      setPinDraft('')
      setPinErr(false)
      unlockPageInSession(id)
      return 'ok'
    }
    return 'need-pin'
  }

  return {
    hostRef,
    state,
    retry,
    editor,
    meta,
    name,
    setName,
    titleFocused,
    setTitleFocused,
    titleInput,
    titleWord,
    setCover,
    setIcon,
    repositionCover,
    restoreSelectionSilently,
    setTitleDir,
    titleTarget,
    voiceOpen,
    setVoiceOpen,
    coverMenu,
    setCoverMenu,
    findOpen,
    findBar,
    diverged,
    heads,
    locked,
    pinDraft,
    setPinDraft,
    pinErr,
    setPinErr,
    bioReady,
    bioEnrolled,
    unlockWithPin,
    unlockWithBiometric,
  }
}
