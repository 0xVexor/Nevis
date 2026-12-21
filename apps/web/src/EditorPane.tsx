import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { PageChrome } from './shell/pageChrome'
import { Toolbar } from './shell/Toolbar'
import { MobileBlockBar } from './editor/MobileBlockBar'
import { go } from './router'
import { useMobileLayout } from './useMobileLayout'
import { createWorkspaceEditor } from './editor/createWorkspaceEditor'
import { LayoutControls } from './LayoutControls'
import { TableBubble } from './TableBubble'
import { ImageBubble } from './ImageBubble'
import { closeCommandPalette } from './editor/commandPalette'
import { EditorMenus } from './editor/EditorMenus'
import { VoiceRecorder } from './editor/VoiceRecorder'
import { enrollBiometric, hasBiometricEnrolled, isBiometricSupported, isPageCurrentlyLocked, unlockPageInSession, usePageLockState, verifyBiometric, verifyLockPin } from './pageLock'
import { getTemplates, templateDoc, type Template } from './shell/oldTemplates'
import { Glyph } from './ds/iconSet'
import type { Editor } from '@tiptap/core'
import { usePageFind } from './editor/usePageFind'
import { IconButton } from './ds'
import { Backlinks } from './views/Backlinks'
import { Button, ChipButton, Icon, MobileSheet, PageIconPicker, Popover, PropertyList, PropertyRow, Tag, dirOf } from './ds'
import { ago } from './shell/ago'
import { toneOf } from './shell/PageIcon'
import { isGlyph, parseIcon } from './ds/iconSet'
import { CoverBanner, CoverPicker } from './shell/Cover'
import { PageStatusChip } from './shell/PageStatusChip'
import { iconNode } from './ds/iconSet'
import { projectWorkspacePages } from './shell/adapt'
import type { Cover } from './shell/model'
import { t } from './i18n'
import type { DocHandle } from '@nevis/core'
import type { Workspace } from './workspace'

const TEMPLATE_GLYPH: Record<string, string> = { lecture: 'graduation', chapter: 'book', exercise: 'target', meeting: 'users', todo: 'list' }

/** One open page: title + body. The body is the Yjs document of the page; the title is a register. */
export function EditorPane({ ws, id, title }: { ws: Workspace; id: string; title: string }) {
  const mobile = useMobileLayout()
  const [mobileEditing, setMobileEditing] = useState(false)
  useEffect(() => { setMobileEditing(false) }, [id])
  const host = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'needs-update' | 'error'>('loading')
  const [retry, setRetry] = useState(0)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [name, setName] = useState(title)
  const [titleFocused, setTitleFocused] = useState(false)
  const titleInput = useRef<HTMLTextAreaElement | null>(null)
  const titleWord = useRef<{ ctrl: 'L' | 'R' | null; shift: 'L' | 'R' | null; armed: boolean }>({ ctrl: null, shift: null, armed: false })
  usePageLockState()
  const locked = isPageCurrentlyLocked(ws, id)
  useEffect(() => {
    // Preserve typing in progress; a rename from the tree or another device updates an unfocused title.
    if (document.activeElement !== titleInput.current) setName(title)
  }, [id, title])

  useEffect(() => {
    if (locked || !host.current) return
    let ed: Editor | null = null
    let handle: DocHandle | null = null
    let dead = false
    setState('loading'); setEditor(null)
    void ws.openDoc(id).then(h => {
      if (dead || !host.current) { void ws.closeDoc(id); return }
      handle = h
      if (h.needsUpdate) { setState('needs-update'); return } // ADR-0003 §6: a newer schema is not edited by an older client
      ed = createWorkspaceEditor(ws, h.ydoc, host.current, true, () => setVoiceOpen(true))
      const tpl = ws.takeTemplate(id)
      if (tpl && ed.isEmpty) ed.commands.setContent(tpl as never)
      ;(window as unknown as { __editor?: Editor }).__editor = ed
      setEditor(ed); setState('ready')
    }).catch(() => {
      if (!dead) setState('error')
    })
    return () => { dead = true; if (ed) { closeCommandPalette(ed); ed.destroy() }; if (handle) void ws.closeDoc(id) }
  }, [ws, id, locked, retry])

  const meta = projectWorkspacePages(ws).find(p => p.id === id)
  const [picker, setPicker] = useState<DOMRect | null>(null)
  const [coverMenu, setCoverMenu] = useState<DOMRect | null>(null)
  const [tagDraft, setTagDraft] = useState('')
  const [addingTag, setAddingTag] = useState(false)
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [pinDraft, setPinDraft] = useState('')
  const [pinErr, setPinErr] = useState(false)
  const [bioReady, setBioReady] = useState(false)
  const [bioEnrolled, setBioEnrolled] = useState(() => hasBiometricEnrolled())
  useEffect(() => { void isBiometricSupported().then(setBioReady) }, [])
  const pageColsRef = useRef<HTMLDivElement>(null)
  const [edgeSwipeX, setEdgeSwipeX] = useState(0)
  const [edgeDragging, setEdgeDragging] = useState(false)
  const edgeSwipeRef = useRef(0)
  const edgeGesture = useRef<{ x: number; y: number; lastX: number; lastT: number; vx: number; side: 'left' | 'right'; active: boolean } | null>(null)
  useEffect(() => {
    const el = pageColsRef.current
    if (!el || !mobile) return
    const onMove = (e: TouchEvent) => {
      const g = edgeGesture.current
      if (!g || e.touches.length !== 1) return
      const touch = e.touches[0]!
      const dx = touch.clientX - g.x
      const dy = touch.clientY - g.y
      if (!g.active) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
        if (Math.abs(dx) < Math.abs(dy) * 1.15) { edgeGesture.current = null; setEdgeDragging(false); return }
        g.active = true
      }
      if (e.cancelable) e.preventDefault()
      const now = performance.now()
      const dt = Math.max(1, now - g.lastT)
      g.vx = ((touch.clientX - g.lastX) / dt) * 1000
      g.lastX = touch.clientX
      g.lastT = now
      const raw = g.side === 'left' ? Math.max(0, dx) : Math.min(0, dx)
      edgeSwipeRef.current = raw
      setEdgeSwipeX(raw)
    }
    el.addEventListener('touchmove', onMove, { passive: false })
    return () => el.removeEventListener('touchmove', onMove)
  }, [mobile])
  // Hide-on-scroll top bar (as in the iOS app): a scroll down by your finger hides it, a scroll up or the top of the page
  // shows it, also while you edit. Scrolls the editor makes by itself (keeping the caret in view) do not move it.
  const [barHidden, setBarHidden] = useState(false)
  useEffect(() => { setBarHidden(false) }, [id, mobileEditing, titleFocused])
  useEffect(() => {
    const scroller = pageColsRef.current?.closest<HTMLElement>('.scroller')
    if (!mobile || !scroller) return
    let last = scroller.scrollTop
    let travel = 0
    let touching = false
    let flingUntil = 0
    const onScroll = () => {
      // iOS bounces past both ends (scrollTop below 0 or past the end and back): that is not a direction change, and it
      // made the bar flicker at the top. Clamp, and ignore moves under 2px.
      const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
      const top = Math.min(max, Math.max(0, scroller.scrollTop))
      const dy = top - last
      if (Math.abs(dy) < 2) return
      last = top
      if (top <= 64) { travel = 0; setBarHidden(false); return }
      if (!touching && performance.now() > flingUntil) { travel = 0; return }
      if (top >= max - 2) return // at the bottom: keep the bar as it is
      travel = Math.sign(dy) === Math.sign(travel) ? travel + dy : dy
      if (travel > 28) setBarHidden(true)
      else if (travel < -20) setBarHidden(false)
    }
    const down = () => { touching = true }
    const up = () => { touching = false; flingUntil = performance.now() + 1200 } // the fling after the finger lifts
    scroller.addEventListener('scroll', onScroll, { passive: true })
    scroller.addEventListener('touchstart', down, { passive: true })
    scroller.addEventListener('touchend', up, { passive: true })
    scroller.addEventListener('touchcancel', up, { passive: true })
    return () => {
      scroller.removeEventListener('scroll', onScroll)
      scroller.removeEventListener('touchstart', down)
      scroller.removeEventListener('touchend', up)
      scroller.removeEventListener('touchcancel', up)
    }
  }, [mobile, state])
  const tagInput = useRef<HTMLInputElement>(null)
  const setCover = (c: Cover | undefined) => void ws.setMeta(id, { cover: c ? JSON.stringify(c) : null })
  const setTitleDir = (dir: 'auto' | 'rtl' | 'ltr') => void ws.setMeta(id, { titleDir: dir === 'auto' ? '' : dir })
  const titleTarget = { active: titleFocused, dir: (meta?.titleDir ?? 'auto') as 'auto' | 'rtl' | 'ltr', setDir: setTitleDir }
  const q = tagDraft.trim().replace(/^#+/, '').toLowerCase()
  const suggestions = q ? ws.data.tags.map(x => x.name).filter(n => n.toLowerCase().includes(q) && !(meta?.tags ?? []).includes(n)).slice(0, 6) : []
  const { reader, save } = useContext(PageChrome)
  const { open: findOpen, bar: findBar } = usePageFind(editor)
  const diverged = ws.diverged.has(id)
  useEffect(() => { editor?.setEditable(!diverged && !reader && (!mobile || mobileEditing)) }, [editor, diverged, reader, mobile, mobileEditing])
  useEffect(() => { const f = (e: Event) => setCoverMenu((e as CustomEvent<DOMRect>).detail); window.addEventListener('nevis:page-cover', f); return () => window.removeEventListener('nevis:page-cover', f) }, [])
  useEffect(() => {
    const notify = (event: Event) => ws.notify(String((event as CustomEvent<string>).detail))
    window.addEventListener('layout-message', notify)
    return () => window.removeEventListener('layout-message', notify)
  }, [ws])
  // the page's headings, for the outline in the page drawer
  const [heads, setHeads] = useState<{ pos: number; level: number; text: string }[]>([])
  useEffect(() => {
    if (!editor) return
    const read = () => { const out: { pos: number; level: number; text: string }[] = []; editor.state.doc.descendants((n, pos) => { if (n.type.name === 'heading' && n.attrs.level <= 3 && n.textContent.trim()) out.push({ pos, level: n.attrs.level, text: n.textContent }) }); setHeads(out) }
    read(); editor.on('update', read); return () => { editor.off('update', read) }
  }, [editor])
  const slot = document.getElementById('outline-slot')
  const outline = useMemo(() => slot && createPortal(<>
    <h4>{t('Outline')}</h4>
    {heads.length === 0 && <p className="pp-note">{t('Add headings (H1–H3) and the outline will appear here.')}</p>}
    {heads.length > 0 && <nav className="pp-outline" aria-label={t('Outline')}>{heads.map(h => (
      <button key={h.pos} type="button" className="pp-outline-item" style={{ ['--lv' as string]: h.level - 1 } as React.CSSProperties} onClick={() => { editor?.chain().focus().setTextSelection(h.pos + 1).scrollIntoView().run() }}><span dir="auto">{h.text}</span></button>
    ))}</nav>}
  </>, slot), [slot, heads, editor])
  const goBack = () => {
    void ws.flushAll()
    window.dispatchEvent(new Event('nevis:mobile-back'))
  }
  if (state === 'needs-update') return <div className="page-cols" data-mobile-page={mobile ? '' : undefined}>{mobile && <header className="mobile-page-header"><button type="button" className="ios-ds-icon-btn" aria-label={t('Back')} onClick={goBack}><Icon name="chevron-left" className="ds-flip" size={18} /></button></header>}<div className="page"><p role="alert" className="pg-note" data-testid="needs-update">{t('This page was made with a newer version of the app; an update is needed.')}</p></div></div>
  if (state === 'error') {
    return (
      <div className="page-cols" data-mobile-page={mobile ? '' : undefined}>
        {mobile && (
          <header className="mobile-page-header">
            <button type="button" className="ios-ds-icon-btn" aria-label={t('Back')} onClick={goBack}>
              <Icon name="chevron-left" className="ds-flip" size={18} />
            </button>
          </header>
        )}
        <div className="page">
          <div className="ios-empty-card" role="alert">
            <span className="ios-empty-ic"><Icon name="cloud-off" size={24} /></span>
            <b>{t('Could not load page')}</b>
            <p>{t('Could not complete the action. Please try again.')}</p>
            <Button variant="primary" size="sm" onClick={() => setRetry(r => r + 1)}>{t('Try again')}</Button>
          </div>
        </div>
      </div>
    )
  }
  if (locked) {
    const unlock = async (e: React.FormEvent) => {
      e.preventDefault()
      if (await verifyLockPin(ws, pinDraft.trim())) {
        setPinDraft(''); setPinErr(false); unlockPageInSession(id)
      } else {
        setPinErr(true)
      }
    }
    const unlockBio = async () => {
      if (bioEnrolled) {
        if (await verifyBiometric()) { setPinErr(false); unlockPageInSession(id) }
      } else if (await verifyLockPin(ws, pinDraft.trim())) {
        if (await enrollBiometric()) setBioEnrolled(true)
        setPinDraft(''); setPinErr(false); unlockPageInSession(id)
      } else {
        ws.notify(t('Enter your PIN first to enable Touch ID / Face ID'))
      }
    }
    return (
      <div className="page-cols" data-mobile-page={mobile ? '' : undefined}>
        {mobile && (
          <header className="mobile-page-header">
            <button type="button" className="ios-ds-icon-btn" aria-label={t('Back')} onClick={goBack}>
              <Icon name="chevron-left" className="ds-flip" size={18} />
            </button>
          </header>
        )}
        <div className="page">
          <form className="pg-lock-gate" onSubmit={e => void unlock(e)} data-testid="page-lock-gate">
            <span className="pg-lock-ic"><Icon name="lock" size={28} /></span>
            <h2 dir="auto">{name || t('Untitled')}</h2>
            <p>{t('This page is locked. Enter your PIN to view or edit it.')}</p>
            <div className="pg-lock-row">
              <input type="password" className="ds-field" autoFocus placeholder={t('PIN')} aria-label={t('PIN')} value={pinDraft} onChange={e => { setPinDraft(e.target.value); setPinErr(false) }} />
              <Button type="submit" variant="primary">{t('Unlock')}</Button>
            </div>
            {bioReady && (
              <Button type="button" variant="ghost" size="sm" icon={<Icon name="lock" size={15} />} onClick={() => void unlockBio()}>
                {bioEnrolled ? t('Unlock with Touch ID / Face ID') : t('Enable Touch ID / Face ID')}
              </Button>
            )}
            {pinErr && <p role="alert" className="err">{t('Incorrect PIN')}</p>}
          </form>
        </div>
      </div>
    )
  }
  const handleReadClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!mobile || mobileEditing || reader || diverged || !editor || !host.current) return
    const target = event.target as HTMLElement | null
    const taskLi = target?.closest<HTMLElement>('li[data-type="taskItem"]')
    const check = target?.closest('input[type="checkbox"], li[data-type="taskItem"] > label')
    if (taskLi && check) {
      event.preventDefault()
      const all = [...host.current.querySelectorAll('li[data-type="taskItem"]')]
      const targetIdx = all.indexOf(taskLi)
      if (targetIdx < 0) return
      let seen = 0
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'taskItem') {
          if (seen === targetIdx) {
            editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, checked: !node.attrs.checked }))
            return false
          }
          seen++
        }
        return true
      })
      return
    }
    const toggleEl = target?.closest('.toggle')
    if (toggleEl && (target?.closest('.toggle-btn') || target?.closest('.toggle-body > :first-child'))) {
      event.preventDefault()
      event.stopPropagation()
      toggleEl.classList.toggle('open')
    }
  }
  const handleReadDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!mobile || mobileEditing || reader || diverged || !editor) return
    const target = event.target as HTMLElement | null
    if (target?.closest('a, button, input, label, select')) return
    const coords = editor.view.posAtCoords({ left: event.clientX, top: event.clientY })
    editor.setEditable(true)
    setMobileEditing(true)
    requestAnimationFrame(() => {
      if (coords) editor.chain().focus().setTextSelection(coords.pos).run()
      else editor.commands.focus()
    })
  }
  const edgeDragFraction = edgeSwipeX ? Math.min(1, Math.abs(edgeSwipeX) / Math.max(window.innerWidth, 320)) : 1
  return (
    <>
    {mobile && edgeSwipeX !== 0 && createPortal(
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          background: '#000',
          opacity: 0.2 * (1 - edgeDragFraction),
          pointerEvents: 'none',
          zIndex: 18,
          transition: edgeDragging ? 'none' : 'opacity 0.24s ease',
        }}
      />,
      document.body
    )}
    <div
      ref={pageColsRef}
      className={'page-cols' + (meta?.cover ? ' has-cover' : '')}
      data-mobile-page={mobile ? '' : undefined}
      data-mobile-editing={mobile && mobileEditing ? '' : undefined}
      style={mobile ? {
        transform: edgeSwipeX ? `translate3d(${edgeSwipeX}px, 0, 0)` : undefined,
        borderRadius: edgeSwipeX ? '44px' : undefined,
        boxShadow: edgeSwipeX ? '0 14px 40px rgba(0, 0, 0, 0.22)' : undefined,
        willChange: edgeDragging ? 'transform' : undefined,
        transition: edgeDragging ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), border-radius 0.24s ease',
      } : undefined}
      onTouchStart={(e) => {
        if (!mobile || e.touches.length !== 1) return
        const touch = e.touches[0]!
        const x = touch.clientX
        if (x > 44 && x < window.innerWidth - 44) return
        edgeGesture.current = { x, y: touch.clientY, lastX: x, lastT: performance.now(), vx: 0, side: x <= 44 ? 'left' : 'right', active: false }
        setEdgeDragging(true)
      }}
      onTouchEnd={() => {
        const g = edgeGesture.current
        edgeGesture.current = null
        setEdgeDragging(false)
        if (!g?.active) { edgeSwipeRef.current = 0; setEdgeSwipeX(0); return }
        const raw = edgeSwipeRef.current
        const dist = Math.abs(raw)
        const expectedDir = g.side === 'left' ? 1 : -1
        const fast = Math.abs(g.vx) > 380 && Math.sign(g.vx) === expectedDir
        edgeSwipeRef.current = 0
        setEdgeSwipeX(0)
        if (dist > window.innerWidth * 0.26 || (dist > 34 && fast)) goBack()
      }}
      onTouchCancel={() => { edgeGesture.current = null; edgeSwipeRef.current = 0; setEdgeDragging(false); setEdgeSwipeX(0) }}
    >
      {mobile && (
        <header className="mobile-page-header" data-hidden={barHidden ? '' : undefined}>
          <button type="button" className="ios-ds-icon-btn" aria-label={t('Home')} onClick={goBack}>
            <Icon name="chevron-left" className="ds-flip" size={18} />
          </button>
          <div className="mobile-page-center">
            {(save === 'saving' || save === 'error') && (
              <span role="status" className="mobile-page-save">{t(save === 'saving' ? 'Saving…' : 'Could not save. Your note is still here.')}</span>
            )}
          </div>
          <div className="mobile-page-actions">
            {!mobileEditing && (
              <button type="button" className="ios-ds-icon-btn" aria-label={t('Share & options')} onClick={e => window.dispatchEvent(new CustomEvent('nevis:page-share-menu', { detail: { id, rect: e.currentTarget.getBoundingClientRect() } }))}>
                <Icon name="more-horizontal" size={17} />
              </button>
            )}
            <button
              type="button"
              className={mobileEditing ? 'ios-done-pill' : 'ios-edit-pill'}
              disabled={!editor || diverged}
              onClick={() => {
                if (!editor) return
                if (mobileEditing) {
                  titleInput.current?.blur()
                  editor.commands.blur()
                  setMobileEditing(false)
                  void ws.flushAll()
                } else {
                  const scroller = pageColsRef.current?.closest<HTMLElement>('.scroller')
                  const savedScroll = scroller?.scrollTop ?? 0
                  editor.setEditable(true)
                  setMobileEditing(true)
                  // Never jump upward or to the bottom when entering Edit mode and opening the keyboard.
                  requestAnimationFrame(() => {
                    window.scrollTo(0, 0)
                    if (scroller) scroller.scrollTop = savedScroll
                  })
                  window.setTimeout(() => {
                    window.scrollTo(0, 0)
                    if (scroller && !editor.isFocused) scroller.scrollTop = savedScroll
                  }, 320)
                }
              }}
            >
              {mobileEditing ? <><Icon name="check" size={13} /><span>{t('Done')}</span></> : <><Icon name="pencil" size={13} /><span>{t('Edit')}</span></>}
            </button>
          </div>
        </header>
      )}
      <div className={'page' + (findOpen ? ' finding' : '')}>
        {findBar}
        {meta?.cover && <CoverBanner cover={meta.cover} onChange={setCoverMenu} onRemove={() => setCover(undefined)} />}
        <header className="pg-head">
          {(!meta?.icon || !meta.cover) && (
            <div className="pg-add">
              {!meta?.icon && <Button size="sm" variant="ghost" data-testid="add-icon" icon={<Icon name="sparkles" size={14} />} onClick={e => setPicker(e.currentTarget.getBoundingClientRect())}>{t('Add icon')}</Button>}
              {!meta?.cover && <Button size="sm" variant="ghost" data-testid="add-cover" icon={<Icon name="image" size={14} />} onClick={e => setCoverMenu(e.currentTarget.getBoundingClientRect())}>{t('Add cover')}</Button>}
            </div>
          )}
          {picker && (mobile ? (
            <MobileSheet open title={t('Choose icon')} onClose={() => setPicker(null)}>
              <PageIconPicker current={meta?.icon} onPick={(e, close = true) => { void ws.setMeta(id, { icon: e }); if (close) setPicker(null) }} onClear={() => { void ws.setMeta(id, { icon: '' }); setPicker(null) }} />
            </MobileSheet>
          ) : (
            <Popover anchor={picker} onClose={() => setPicker(null)}><PageIconPicker current={meta?.icon} onPick={(e, close = true) => { void ws.setMeta(id, { icon: e }); if (close) setPicker(null) }} onClear={() => { void ws.setMeta(id, { icon: '' }); setPicker(null) }} /></Popover>
          ))}
          {coverMenu && (mobile ? (
            <MobileSheet open title={t('Cover')} onClose={() => setCoverMenu(null)}>
              <CoverPicker page={meta!} onPick={setCover} onClose={() => setCoverMenu(null)} />
            </MobileSheet>
          ) : (
            <Popover anchor={coverMenu} onClose={() => setCoverMenu(null)}><CoverPicker page={meta!} onPick={setCover} onClose={() => setCoverMenu(null)} /></Popover>
          ))}
          <div className="pg-title-row" dir={meta?.titleDir ?? dirOf(name)}>
            {meta?.icon && <button type="button" className="pg-icon" data-testid="page-icon" aria-label={t('Change icon')} title={t('Change icon')} onClick={e => setPicker(e.currentTarget.getBoundingClientRect())}><span className="pg-icon-glyph" style={isGlyph(meta.icon) ? { color: parseIcon(meta.icon).color ?? toneOf(id) } : undefined}>{iconNode(meta.icon, 40)}</span></button>}
            <h1 className="pg-print-title" dir={meta?.titleDir ?? (name.trim() ? 'auto' : undefined)}>{name.trim() || t('Untitled')}</h1>
            <textarea
              className="pg-title" data-testid="title" readOnly={mobile && !mobileEditing} rows={1} dir={meta?.titleDir ?? (name.trim() ? 'auto' : undefined)} aria-label={t('Page title')} placeholder={t('Untitled')} value={name}
              ref={el => { titleInput.current = el; if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px' } }}
              onFocus={() => setTitleFocused(true)}
              onBlur={() => { setTitleFocused(false); titleWord.current = { ctrl: null, shift: null, armed: false } }}
              onChange={e => { const v = e.target.value.replace(/\n/g, ' '); setName(v); ws.setTitle(id, v) }}
              onKeyDown={e => {
                if (e.key === 'Enter') { e.preventDefault(); editor?.commands.focus('start'); return }
                if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                  e.preventDefault(); titleWord.current.armed = false; setTitleDir(e.key === 'ArrowLeft' ? 'rtl' : 'ltr'); return
                }
                const s = titleWord.current
                if (e.code === 'ControlLeft' || e.code === 'ControlRight') s.ctrl = e.code.endsWith('Left') ? 'L' : 'R'
                else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') s.shift = e.code.endsWith('Left') ? 'L' : 'R'
                else { s.armed = false; return }
                if (s.ctrl && s.shift && s.ctrl === s.shift) s.armed = true
              }}
              onKeyUp={e => {
                const s = titleWord.current
                if (/^(Control|Shift)(Left|Right)$/.test(e.code) && s.armed) { s.armed = false; setTitleDir(s.ctrl === 'L' ? 'ltr' : 'rtl') }
                if (e.code.startsWith('Control')) s.ctrl = null
                if (e.code.startsWith('Shift')) s.shift = null
                if (!s.ctrl && !s.shift) s.armed = false
              }}
            />
          </div>
        </header>
        {(!mobile || mobileEditing || Boolean(meta?.status) || Boolean(meta?.tags?.length)) && (
          <PropertyList className="pg-props" label={t('Page properties')}>
            <PropertyRow icon={<Icon name="flag" size={16} />} label={t('Status')}><PageStatusChip status={meta?.status} onChange={st => void ws.setMeta(id, { status: st ?? '' })} /></PropertyRow>
            <PropertyRow icon={<Icon name="tag" size={16} />} label={t('Tags')}>
              {(meta?.tags ?? []).map(tag => <Tag key={tag} label={tag} onOpen={() => window.dispatchEvent(new CustomEvent('nevis:show-tag', { detail: tag }))} openLabel={t('Show pages with this tag')} onRemove={() => void ws.tagPageByName(id, tag, false)} removeLabel={t('Remove tag')} />)}
              {addingTag ? (
                <span className="ds-chip-field">
                  <Icon name="tag" size={14} />
                  <input
                    className="pg-tag-input" data-testid="tag-input" dir={tagDraft.trim() ? 'auto' : undefined} ref={tagInput} value={tagDraft} aria-label={t('Tag name…')} placeholder={t('Tag name…')} autoComplete="off"
                    onChange={e => setTagDraft(e.target.value)}
                    onKeyDown={e => {
                      if ((e.key === 'Enter' || e.key === ',' || e.key === '،') && tagDraft.trim()) { e.preventDefault(); void ws.tagPageByName(id, tagDraft.replace(/^#+/, '').trim(), true); setTagDraft('') }
                      else if (e.key === 'Escape') { e.preventDefault(); setTagDraft(''); setAddingTag(false) }
                      else if (e.key === 'Backspace' && !tagDraft && (meta?.tags ?? []).length) void ws.tagPageByName(id, meta!.tags![meta!.tags!.length - 1]!, false)
                    }}
                    onBlur={() => { if (tagDraft.trim()) void ws.tagPageByName(id, tagDraft.replace(/^#+/, '').trim(), true); setTagDraft(''); setAddingTag(false) }}
                  />
                  {suggestions.length > 0 && (
                    <div className="ds-pop ds-menu ds-chip-field-list" role="listbox" aria-label={t('Tags')}>
                      {suggestions.map(x => (
                        <button key={x} type="button" role="option" aria-selected={false} className="ds-menu-item" onMouseDown={e => { e.preventDefault(); void ws.tagPageByName(id, x, true); setTagDraft('') }}>
                          <Icon name="tag" size={14} /><span className="ds-menu-label" dir="auto">{x}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </span>
              ) : (
                <ChipButton empty icon={<Icon name="plus" size={14} />} data-testid="add-tag" onClick={() => { flushSync(() => setAddingTag(true)); tagInput.current?.focus() }}>{t('Add tag…')}</ChipButton>
              )}
            </PropertyRow>
            <PropertyRow icon={<Icon name="clock" size={16} />} label={t('Last edited')}>{ago(meta?.updatedAt ?? Date.now())}</PropertyRow>
          </PropertyList>
        )}
        {diverged && (
          <p role="alert" className="err" data-testid="too-large">
            {t('The last edit was too large and was not saved; nothing written after it is saved either.')} <button onClick={() => void ws.reopenDoc(id)}>{t('Reopen from the last saved version')}</button>
          </p>
        )}
        {outline}
        {editor && !mobile && !reader && !diverged && editor.isEmpty && !editor.isFocused && (
          <div className="pg-starts" role="group" aria-label={t('Quick start with a template')}>
            <span>{t('Quick start with a template')}</span>
            {getTemplates().map((tp: Template) => (
              <Button key={tp.id} size="sm" variant="ghost" title={tp.desc} icon={<Glyph name={TEMPLATE_GLYPH[tp.id] ?? 'page'} size={14} />}
                onClick={() => { editor.commands.setContent(templateDoc(tp) as never); if (!name.trim()) { const v = tp.pageTitle.replace(/[\s—–-]+$/, ''); setName(v); ws.setTitle(id, v) } editor.commands.focus('start') }}>{tp.title}</Button>
            ))}
          </div>
        )}
        {editor && !mobile && !reader && !diverged && <Toolbar editor={editor} titleTarget={titleTarget} />}
        {editor && !reader && !diverged && voiceOpen && <VoiceRecorder editor={editor} onDone={() => setVoiceOpen(false)} onError={msg => ws.notify(msg)} />}
        {editor && !mobile && !reader && !diverged && <LayoutControls editor={editor} />}
        {editor && <EditorMenus editor={editor} ws={ws} id={id} />}
        {state === 'loading' && (
          <div className="ios-route-loading" role="status" aria-live="polite">
            <span className="ios-spinner" aria-hidden="true" />
            <span>{t('Opening…')}</span>
          </div>
        )}
        <div className="ec editor" data-testid="editor" ref={host} onClick={handleReadClick} onDoubleClick={handleReadDoubleClick} />
        {editor && !reader && !diverged && <><TableBubble editor={editor} /><ImageBubble editor={editor} /></>}
        <Backlinks ws={ws} id={id} />
      </div>
      {mobile && mobileEditing && editor && !diverged && <MobileBlockBar editor={editor} titleTarget={titleTarget} />}
    </div>
    </>
  )
}
