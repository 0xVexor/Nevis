import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { SLASH_ITEMS } from '@nevis/editor'
import { Icon } from '../ds'
import { t } from '../i18n'
import type { TitleDirectionTarget } from '../shell/Toolbar'
import { MobileEditorDock } from './mobile/MobileEditorDock'
import { MobilePickerSheet } from './mobile/MobilePickerSheet'
import { activeDir, activeKind, applyKind, LIST_KINDS, type InsertTab, type Kind, type MenuKind } from './mobile/types'
import { useMobileCaretReveal, type CaretViewportSource } from './mobile/useMobileCaretReveal'
import { useTableActionPill } from './mobile/useTableActionPill'
import { dismissActiveSuggestion, isSuggestionActive, setSuggestionKeyboardHidden } from './suggestionSession'

export function MobileBlockBar({ editor, titleTarget, viewport }: { editor: Editor; titleTarget?: TitleDirectionTarget; viewport?: CaretViewportSource | null }) {
  const [menu, setMenu] = useState<MenuKind | null>(null)
  const menuRef = useRef(menu)
  menuRef.current = menu
  const [linkDraft, setLinkDraft] = useState('https://')
  const [insertTab, setInsertTab] = useState<InsertTab>('text')
  const [kind, setKind] = useState<Kind>(() => activeKind(editor))
  const [, refresh] = useState(0)
  const selection = useRef({ from: 1, to: 1 })
  const sheetOnTitle = useRef(false)
  const bar = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLElement>(null)
  const [dockVisible, setDockVisible] = useState(() => editor.isFocused || !!titleTarget?.active)
  const onTitle = !!titleTarget?.active
  const onTitleRef = useRef(onTitle)
  onTitleRef.current = onTitle
  const lastFocusZone = useRef<'title' | 'body'>('body')
  const userDismissedKeyboardRef = useRef(false)
  const sheetHadFocusRef = useRef(false)

  useEffect(() => {
    if (onTitle) lastFocusZone.current = 'title'
  }, [onTitle])

  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target
      if (!(target instanceof HTMLElement)) return
      if (target.classList.contains('pg-title')) {
        lastFocusZone.current = 'title'
        userDismissedKeyboardRef.current = false
      } else if (target.closest('.ProseMirror')) {
        lastFocusZone.current = 'body'
        userDismissedKeyboardRef.current = false
      }
    }
    document.addEventListener('focusin', onFocusIn, true)
    return () => document.removeEventListener('focusin', onFocusIn, true)
  }, [])

  useEffect(() => {
    const update = () => {
      setKind(activeKind(editor))
      if (editor.isFocused || editor.view.dom.contains(document.activeElement)) {
        selection.current = { from: editor.state.selection.from, to: editor.state.selection.to }
      }
      refresh(value => value + 1)
    }
    editor.on('selectionUpdate', update)
    editor.on('transaction', update)
    return () => { editor.off('selectionUpdate', update); editor.off('transaction', update) }
  }, [editor])

  useMobileCaretReveal(editor, bar, menuRef, onTitleRef, viewport)
  const { tablePillPos, setTablePillPos } = useTableActionPill(editor, menu, menuRef, selection, setMenu)

  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.app[data-mobile-page]')
    const scroller = root?.querySelector<HTMLElement>('.scroller')
    if (!root || !scroller) return
    const menuEl = sheetRef.current
    if (!menu || !menuEl) {
      scroller.style.paddingBottom = ''
      return
    }
    // Match apps/ios/Engine/toolbar.ts:106-134 (ensureTargetAbove)
    const adjust = () => {
      if (!menuEl.isConnected || editor.isDestroyed) return
      const mr = menuEl.getBoundingClientRect()
      const needed = Math.max(48, window.innerHeight - mr.top + 48)
      scroller.style.paddingBottom = needed + 'px'
      requestAnimationFrame(() => {
        if (!menuEl.isConnected || editor.isDestroyed) return
        let targetRect: { top: number; bottom: number } | null = null
        try {
          const { from, head } = selection.current.from ? { from: selection.current.from, head: selection.current.to } : editor.state.selection
          const domAt = editor.view.domAtPos(from).node
          const elNode = domAt instanceof Element ? domAt : domAt?.parentElement
          const block = elNode?.closest('.tableWrapper, .code-wrap, pre')
          if (block) targetRect = block.getBoundingClientRect()
          else targetRect = editor.view.coordsAtPos(head)
        } catch { /* ignore */ }
        if (!targetRect) return
        const limit = menuEl.getBoundingClientRect().top - 28
        if (targetRect.bottom > limit) scroller.scrollBy({ top: targetRect.bottom - limit, behavior: 'smooth' })
        else if (targetRect.top < 16) scroller.scrollBy({ top: targetRect.top - 16, behavior: 'smooth' })
      })
    }
    const raf = requestAnimationFrame(adjust)
    const tmr = window.setTimeout(adjust, 220)
    return () => { cancelAnimationFrame(raf); window.clearTimeout(tmr); scroller.style.paddingBottom = '' }
  }, [editor, menu])

  useEffect(() => {
    let blurTimer = 0
    const showDock = () => { window.clearTimeout(blurTimer); setDockVisible(true) }
    const scheduleBlur = () => {
      window.clearTimeout(blurTimer)
      blurTimer = window.setTimeout(() => {
        const titleEl = document.querySelector<HTMLElement>('.app[data-mobile-page] .pg-title')
        const activeEl = document.activeElement
        if (editor.isFocused || dom.contains(activeEl) || activeEl === titleEl || bar.current?.contains(activeEl) || menuRef.current || sheetOpeningRef.current) return
        setDockVisible(false)
      }, 110)
    }
    const dom = editor.view.dom
    const titleEl = document.querySelector<HTMLElement>('.app[data-mobile-page] .pg-title')
    editor.on('focus', showDock)
    dom.addEventListener('focusin', showDock)
    dom.addEventListener('focusout', scheduleBlur)
    titleEl?.addEventListener('focusin', showDock)
    titleEl?.addEventListener('focusout', scheduleBlur)
    if (editor.isFocused || dom.contains(document.activeElement) || document.activeElement === titleEl) showDock()
    return () => {
      window.clearTimeout(blurTimer)
      editor.off('focus', showDock)
      dom.removeEventListener('focusin', showDock)
      dom.removeEventListener('focusout', scheduleBlur)
      titleEl?.removeEventListener('focusin', showDock)
      titleEl?.removeEventListener('focusout', scheduleBlur)
    }
  }, [editor])

  useEffect(() => {
    if (!menu) return
    const close = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return
      if (bar.current?.contains(event.target) || sheetRef.current?.contains(event.target) || event.target.closest('.table-action-pill')) return
      setMenu(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setMenu(null)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [menu])

  const capturedZoneRef = useRef<'title' | 'body' | null>(null)
  const capturedHadFocusRef = useRef<boolean | null>(null)
  const sheetOpeningRef = useRef(false)
  const sheetOpeningTimerRef = useRef(0)

  const dismissKeyboard = () => {
    const titleEl = document.querySelector<HTMLElement>('.app[data-mobile-page] .pg-title')
    titleEl?.blur()
    if (!editor.isDestroyed) {
      editor.commands.blur()
      editor.view.dom.blur()
    }
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
  }

  // Capture selection & focus zone on pointerdown BEFORE the browser naturally blurs the
  // editable surface when tapping a non-text-entry sheet opener.
  const prepareSheet = () => {
    sheetOpeningRef.current = true
    window.clearTimeout(sheetOpeningTimerRef.current)
    sheetOpeningTimerRef.current = window.setTimeout(() => { sheetOpeningRef.current = false }, 400)
    const titleFocused =
      onTitleRef.current ||
      (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('pg-title'))
    capturedHadFocusRef.current = titleFocused || editor.isFocused || editor.view.dom.contains(document.activeElement)
    capturedZoneRef.current = titleFocused ? 'title' : lastFocusZone.current
    if (!editor.isDestroyed) {
      selection.current = { from: editor.state.selection.from, to: editor.state.selection.to }
    }
  }

  useEffect(() => {
    if (!menu || menu === 'link') return
    // Guard against accidental immediate refocus while a non-text-entry sheet is open.
    const raf = requestAnimationFrame(() => {
      if (menuRef.current && menuRef.current !== 'link') dismissKeyboard()
    })
    return () => cancelAnimationFrame(raf)
  }, [menu]) // eslint-disable-line react-hooks/exhaustive-deps

  const open = (which: MenuKind) => {
    sheetOpeningRef.current = false
    window.clearTimeout(sheetOpeningTimerRef.current)
    const zone = capturedZoneRef.current
    const capturedFocus = capturedHadFocusRef.current
    capturedZoneRef.current = null
    capturedHadFocusRef.current = null
    const currentlyFocused =
      onTitleRef.current ||
      editor.isFocused ||
      editor.view.dom.contains(document.activeElement) ||
      (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('pg-title'))
    sheetHadFocusRef.current = capturedFocus ?? currentlyFocused
    sheetOnTitle.current =
      zone === 'title' ||
      onTitleRef.current ||
      (zone === null && lastFocusZone.current === 'title') ||
      (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('pg-title'))
    if (!editor.isDestroyed) {
      selection.current = { from: editor.state.selection.from, to: editor.state.selection.to }
    }
    dismissActiveSuggestion(editor)
    if (which === 'insert') setInsertTab('text')
    if (which === 'convert') setInsertTab(LIST_KINDS.includes(activeKind(editor)) ? 'lists' : 'text')
    if (which === 'link') setLinkDraft(String(editor.getAttributes('link').href ?? 'https://'))
    if (menu === which) { setMenu(null); return }
    if (which !== 'link') {
      dismissKeyboard()
    }
    setMenu(which)
  }

  const closeSheet = (refocus = false) => {
    setMenu(null)
    if (!refocus || !sheetHadFocusRef.current || userDismissedKeyboardRef.current) return
    const scroller = document.querySelector<HTMLElement>('.app[data-mobile-page] .scroller')
    const savedScroll = scroller?.scrollTop ?? 0
    requestAnimationFrame(() => {
      if (sheetOnTitle.current) {
        const titleEl = document.querySelector<HTMLTextAreaElement>('.app[data-mobile-page] .pg-title')
        titleEl?.focus({ preventScroll: true })
      } else if (!editor.isDestroyed && editor.isEditable) {
        const maxPos = editor.state.doc.content.size
        const from = Math.max(0, Math.min(selection.current.from, maxPos))
        const to = Math.max(0, Math.min(selection.current.to, maxPos))
        try { editor.commands.setTextSelection({ from, to }) } catch { /* ignore */ }
        ;(editor.view.dom as HTMLElement).focus({ preventScroll: true })
        if (scroller && Math.abs(scroller.scrollTop - savedScroll) > 4) scroller.scrollTop = savedScroll
      }
    })
  }

  const runOnSavedSelection = (action: (chain: ReturnType<Editor['chain']>) => void, focusAfter = false) => {
    if (editor.isDestroyed || !editor.isEditable) return
    const maxPos = editor.state.doc.content.size
    const from = Math.max(0, Math.min(selection.current.from, maxPos))
    const to = Math.max(from, Math.min(selection.current.to, maxPos))
    const chain = focusAfter ? editor.chain().focus().setTextSelection({ from, to }) : editor.chain().setTextSelection({ from, to })
    action(chain)
    setMenu(null)
  }

  const runSerialized = (fn: () => void) => {
    if (editor.view.composing) editor.view.dom.addEventListener('compositionend', () => requestAnimationFrame(fn), { once: true })
    else fn()
  }

  const chooseKind = (item: Kind, asInsert: boolean) => {
    runSerialized(() => {
      if (editor.isDestroyed || !editor.isEditable) return
      const maxPos = editor.state.doc.content.size
      const from = Math.max(0, Math.min(selection.current.from, maxPos))
      const to = Math.max(0, Math.min(selection.current.to, maxPos))
      if (asInsert) {
        editor.chain().focus().setTextSelection({ from, to }).run()
        const { $from } = editor.state.selection
        const at = $from.depth ? $from.after(1) : editor.state.doc.content.size
        if (!editor.chain().focus().insertContentAt(at, { type: 'paragraph' }).setTextSelection(at + 1).run()) return
        if (item !== 'Text') applyKind(editor, item)
      } else {
        applyKind(editor, item, { from, to })
      }
      setMenu(null)
    })
  }

  const insertSlash = (id: string) => {
    const slashItem = SLASH_ITEMS.find(x => x.id === id)
    if (!slashItem) return
    runSerialized(() => {
      if (editor.isDestroyed || !editor.isEditable) return
      const { from, to } = selection.current
      editor.chain().focus().setTextSelection({ from, to }).run()
      slashItem.run(editor)
      setMenu(null)
    })
  }

  const toggleLink = () => {
    if (editor.isActive('link')) { editor.chain().focus().unsetLink().run(); return }
    open('link')
  }

  const applyLink = () => {
    const raw = linkDraft.trim()
    setMenu(null)
    if (!raw || raw === 'https://') return
    const url = /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('/') || raw.startsWith('#') ? raw : `https://${raw}`
    const { from, to } = selection.current
    editor.chain().focus().setTextSelection({ from, to }).setLink({ href: url }).run()
  }

  const root = document.querySelector('.app[data-mobile-page]')
  if (!root) return null

  const dirOnTitle = (menu === 'more' ? sheetOnTitle.current : onTitle)
  const curDir = dirOnTitle ? (titleTarget?.dir ?? 'auto') : activeDir(editor)
  const setDir = (next: 'auto' | 'rtl' | 'ltr', fromSheet = false) => {
    const targetTitle = fromSheet
      ? sheetOnTitle.current
      : (onTitleRef.current || lastFocusZone.current === 'title' || (document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('pg-title')))
    if (targetTitle && titleTarget) {
      titleTarget.setDir(next)
      if (fromSheet) setMenu(null)
      const titleEl = document.querySelector<HTMLTextAreaElement>('.app[data-mobile-page] .pg-title')
      if (titleEl && document.activeElement !== titleEl) titleEl.focus({ preventScroll: true })
    } else {
      editor.chain().focus().setDirection(next).run()
      if (fromSheet) setMenu(null)
    }
  }

  const curLang = editor.isActive('codeBlock') ? String(editor.getAttributes('codeBlock')?.language ?? '') : ''
  const fa = document.documentElement.lang === 'fa'
  const aligns = ['left', 'center', 'right', 'justify'] as const
  const hasExplicitAlign = aligns.some(a => editor.isActive({ textAlign: a }))
  const fallbackAlign = curDir === 'rtl' || (curDir === 'auto' && fa) ? 'right' : 'left'
  const alignPressed = (a: (typeof aligns)[number]) => editor.isActive({ textAlign: a }) || (!hasExplicitAlign && a === fallbackAlign)

  return <>
    {tablePillPos && createPortal(
      <button
        type="button"
        className="table-action-pill"
        aria-label={t('Table actions')}
        aria-haspopup="menu"
        style={{ top: tablePillPos.top, left: tablePillPos.left }}
        onPointerDown={e => { e.preventDefault(); e.stopPropagation() }}
        onTouchEnd={e => { e.preventDefault(); e.stopPropagation(); setTablePillPos(null); open('table') }}
        onClick={e => { e.preventDefault(); e.stopPropagation(); setTablePillPos(null); open('table') }}
      >
        <Icon name="more-horizontal" size={17} />
      </button>,
      tablePillPos.host,
    )}
    {createPortal(
      <div className="mobile-block-wrap" ref={bar}>
        {menu && (
          <MobilePickerSheet
            editor={editor}
            menu={menu}
            sheetRef={sheetRef}
            insertTab={insertTab}
            setInsertTab={setInsertTab}
            kind={kind}
            linkDraft={linkDraft}
            setLinkDraft={setLinkDraft}
            curLang={curLang}
            curDir={curDir}
            sheetOnTitle={sheetOnTitle.current}
            fa={fa}
            alignPressed={alignPressed}
            onClose={closeSheet}
            onChooseKind={chooseKind}
            onInsertSlash={insertSlash}
            onApplyLink={applyLink}
            onSetDir={setDir}
            onRunAction={runOnSavedSelection}
            onClearMenu={() => setMenu(null)}
          />
        )}
        <MobileEditorDock
          editor={editor}
          hidden={!dockVisible || (!!menu && menu !== 'link')}
          onTitle={onTitle}
          menu={menu}
          kind={kind}
          curDir={curDir}
          onOpen={open}
          onPrepareSheet={prepareSheet}
          onToggleLink={toggleLink}
          onSetDir={setDir}
          onHideKeyboard={() => {
            userDismissedKeyboardRef.current = true
            setMenu(null)
            setDockVisible(false)
            if (isSuggestionActive(editor)) {
              setSuggestionKeyboardHidden(editor, true)
            }
            dismissKeyboard()
          }}
        />
      </div>,
      root,
    )}
  </>
}
