import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Button, ChipButton, dirOf, Icon, PageIconPicker, PropertyList, PropertyRow, Tag } from '../../ds'
import { iconNode, isGlyph, parseIcon } from '../../ds/iconSet'
import { EditorMenus } from '../../editor/EditorMenus'
import { MobileBlockBar } from '../../editor/MobileBlockBar'
import { VoiceRecorder } from '../../editor/VoiceRecorder'
import { t } from '../../i18n'
import { PwaImageBubble } from './PwaImageBubble'
import { useWorkspaceDocument } from '../../shared/editor/useWorkspaceDocument'
import { ago } from '../../shell/ago'
import { CoverBanner, CoverPicker } from '../../shell/Cover'
import { PageChrome } from '../../shell/pageChrome'
import { toneOf } from '../../shell/PageIcon'
import { PageStatusChip } from '../../shell/PageStatusChip'
import { Backlinks } from '../../views/Backlinks'
import type { Workspace } from '../../workspace'
import { PwaBottomSheet } from '../design-system'
import { isPwaUnsupportedId, isPwaUnsupportedPage } from '../featurePolicy'
import { useEdgeSwipeBack } from '../navigation/useEdgeSwipeBack'
import { usePwaViewportHandle } from '../platform/PwaViewportProvider'

/**
 * Independent Installed PWA Editor presentation (iOS-parity).
 * Reuses the shared Yjs/TipTap document lifecycle so the editor instance is NEVER destroyed
 * when the keyboard appears/dismisses, orientation changes, or bottom sheets open.
 */
export function PwaEditor({ ws, id, title }: { ws: Workspace; id: string; title: string }) {
  const doc = useWorkspaceDocument(ws, id, title, {
    filterLinkPage: p => !isPwaUnsupportedId(ws, p.id),
  })
  const viewportHandle = usePwaViewportHandle()
  const { save, reader } = useContext(PageChrome)
  const [editing, setEditing] = useState(false)
  const editScrollGuardCleanupRef = useRef<(() => void) | null>(null)
  useEffect(() => { setEditing(false) }, [id])
  useEffect(() => { if (reader) setEditing(false) }, [reader])
  useEffect(() => () => { editScrollGuardCleanupRef.current?.() }, [])

  const dismissEditorKeyboard = () => {
    doc.titleInput.current?.blur()
    if (doc.editor && !doc.editor.isDestroyed) {
      doc.editor.commands.blur()
      doc.editor.view.dom.blur()
    }
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }

  const [picker, setPicker] = useState<DOMRect | null>(null)
  const [tagDraft, setTagDraft] = useState('')
  const [addingTag, setAddingTag] = useState(false)
  const tagInput = useRef<HTMLInputElement>(null)
  const pageColsRef = useRef<HTMLDivElement>(null)
  const backedRef = useRef(false)
  useEffect(() => { backedRef.current = false }, [id])

  const goBack = () => {
    if (backedRef.current) return
    backedRef.current = true
    dismissEditorKeyboard()
    void ws.flushAll()
    window.dispatchEvent(new Event('nevis:mobile-back'))
  }

  const edgeSwipe = useEdgeSwipeBack(pageColsRef, {
    enabled: true,
    resetKey: id,
    editing,
    onBack: goBack,
  })

  useEffect(() => {
    doc.editor?.setEditable(!doc.diverged && editing && !reader)
  }, [doc.editor, doc.diverged, editing, reader])

  const [barHidden, setBarHidden] = useState(false)
  useEffect(() => { setBarHidden(false) }, [id, editing, doc.titleFocused])

  useEffect(() => {
    const scroller = pageColsRef.current?.closest<HTMLElement>('.scroller')
    if (!scroller) return
    if (editing) {
      setBarHidden(false)
      return
    }
    let last = scroller.scrollTop
    let travel = 0
    let touching = false
    let flingUntil = 0
    const onScroll = () => {
      const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
      const top = Math.min(max, Math.max(0, scroller.scrollTop))
      const dy = top - last
      if (Math.abs(dy) < 2) return
      last = top
      if (top <= 64) { travel = 0; setBarHidden(false); return }
      if (!touching && performance.now() > flingUntil) { travel = 0; return }
      if (top >= max - 2) return
      travel = Math.sign(dy) === Math.sign(travel) ? travel + dy : dy
      if (travel > 28) setBarHidden(true)
      else if (travel < -20) setBarHidden(false)
    }
    const down = () => { touching = true }
    const up = () => { touching = false; flingUntil = performance.now() + 1200 }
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
  }, [doc.state, editing])

  const q = tagDraft.trim().replace(/^#+/, '').toLowerCase()
  const suggestions = q ? ws.data.tags.map(x => x.name).filter(n => n.toLowerCase().includes(q) && !(doc.meta?.tags ?? []).includes(n)).slice(0, 6) : []

  const slot = document.getElementById('outline-slot')
  const outline = useMemo(() => slot && createPortal(<>
    <h4>{t('Outline')}</h4>
    {doc.heads.length === 0 && <p className="pp-note">{t('Add headings (H1–H3) and the outline will appear here.')}</p>}
    {doc.heads.length > 0 && (
      <nav className="pp-outline" aria-label={t('Outline')}>
        {doc.heads.map(h => (
          <button key={h.pos} type="button" className="pp-outline-item" style={{ ['--lv' as string]: h.level - 1 } as React.CSSProperties} onClick={() => { doc.editor?.chain().focus().setTextSelection(h.pos + 1).scrollIntoView().run() }}>
            <span dir="auto">{h.text}</span>
          </button>
        ))}
      </nav>
    )}
  </>, slot), [slot, doc.heads, doc.editor])

  if (doc.state === 'needs-update') {
    return (
      <div className="page-cols" data-mobile-page="">
        <header className="mobile-page-header">
          <button type="button" className="ios-ds-icon-btn" aria-label={t('Back')} onClick={goBack}><Icon name="chevron-left" className="ds-flip" size={18} /></button>
        </header>
        <div className="page"><p role="alert" className="pg-note" data-testid="needs-update">{t('This page was made with a newer version of the app; an update is needed.')}</p></div>
      </div>
    )
  }
  if (doc.state === 'error') {
    return (
      <div className="page-cols" data-mobile-page="">
        <header className="mobile-page-header">
          <button type="button" className="ios-ds-icon-btn" aria-label={t('Back')} onClick={goBack}><Icon name="chevron-left" className="ds-flip" size={18} /></button>
        </header>
        <div className="page">
          <div className="ios-empty-card" role="alert">
            <span className="ios-empty-ic"><Icon name="cloud-off" size={24} /></span>
            <b>{t('Could not load page')}</b>
            <p>{t('Could not complete the action. Please try again.')}</p>
            <Button variant="primary" size="sm" onClick={doc.retry}>{t('Try again')}</Button>
          </div>
        </div>
      </div>
    )
  }
  if (doc.locked) {
    return (
      <div className="page-cols" data-mobile-page="">
        <header className="mobile-page-header">
          <button type="button" className="ios-ds-icon-btn" aria-label={t('Back')} onClick={goBack}><Icon name="chevron-left" className="ds-flip" size={18} /></button>
        </header>
        <div className="page">
          <form className="pg-lock-gate" onSubmit={e => { e.preventDefault(); void doc.unlockWithPin() }} data-testid="page-lock-gate">
            <span className="pg-lock-ic"><Icon name="lock" size={28} /></span>
            <h2 dir="auto">{doc.name || t('Untitled')}</h2>
            <p>{t('This page is locked. Enter your PIN to view or edit it.')}</p>
            <div className="pg-lock-row">
              <input type="password" className="ds-field" autoFocus placeholder={t('PIN')} aria-label={t('PIN')} value={doc.pinDraft} onChange={e => { doc.setPinDraft(e.target.value); doc.setPinErr(false) }} />
              <Button type="submit" variant="primary">{t('Unlock')}</Button>
            </div>
            {doc.bioReady && (
              <Button type="button" variant="ghost" size="sm" icon={<Icon name="lock" size={15} />} onClick={() => void doc.unlockWithBiometric().then(res => { if (res === 'need-pin') ws.notify(t('Enter your PIN first to enable Touch ID / Face ID')) })}>
                {doc.bioEnrolled ? t('Unlock with Touch ID / Face ID') : t('Enable Touch ID / Face ID')}
              </Button>
            )}
            {doc.pinErr && <p role="alert" className="err">{t('Incorrect PIN')}</p>}
          </form>
        </div>
      </div>
    )
  }

  const handleReadClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (editing || doc.diverged || !doc.editor || !doc.hostRef.current) return
    const target = event.target as HTMLElement | null
    const taskLi = target?.closest<HTMLElement>('li[data-type="taskItem"]')
    const check = target?.closest('input[type="checkbox"], li[data-type="taskItem"] > label')
    if (taskLi && check) {
      event.preventDefault()
      const all = [...doc.hostRef.current.querySelectorAll('li[data-type="taskItem"]')]
      const targetIdx = all.indexOf(taskLi)
      if (targetIdx < 0) return
      let seen = 0
      doc.editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'taskItem') {
          if (seen === targetIdx) {
            doc.editor!.view.dispatch(doc.editor!.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, checked: !node.attrs.checked }))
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
    if (editing || doc.diverged || !doc.editor) return
    const target = event.target as HTMLElement | null
    if (target?.closest('a, button, input, label, select')) return
    const coords = doc.editor.view.posAtCoords({ left: event.clientX, top: event.clientY })
    doc.editor.setEditable(true)
    setEditing(true)
    requestAnimationFrame(() => {
      if (coords) doc.editor!.chain().focus().setTextSelection(coords.pos).run()
      else doc.editor!.commands.focus()
    })
  }

  return (
    <>
      {edgeSwipe.dragX !== 0 && createPortal(
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: '#000',
            opacity: 0.2 * (1 - edgeSwipe.fraction),
            pointerEvents: 'none',
            zIndex: 18,
            transition: edgeSwipe.dragging ? 'none' : 'opacity 0.24s ease',
          }}
        />,
        document.body,
      )}
      <div
        ref={pageColsRef}
        className={'page-cols' + (doc.meta?.cover ? ' has-cover' : '')}
        data-mobile-page=""
        data-mobile-editing={editing ? '' : undefined}
        data-mobile-reader={reader ? '' : undefined}
        style={{
          transform: edgeSwipe.dragX ? `translate3d(${edgeSwipe.dragX}px, 0, 0)` : undefined,
          borderRadius: edgeSwipe.dragX ? '44px' : undefined,
          boxShadow: edgeSwipe.dragX ? '0 14px 40px rgba(0, 0, 0, 0.22)' : undefined,
          willChange: edgeSwipe.dragging ? 'transform' : undefined,
          transition: edgeSwipe.dragging ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), border-radius 0.24s ease',
        }}
      >
        <header className="mobile-page-header" data-hidden={barHidden ? '' : undefined}>
          <button type="button" className="ios-ds-icon-btn" aria-label={t('Back')} onClick={goBack}>
            <Icon name="chevron-left" className="ds-flip" size={18} />
          </button>
          <div className="mobile-page-center">
            {(save === 'saving' || save === 'error') && (
              <span role="status" className="mobile-page-save">{t(save === 'saving' ? 'Saving…' : 'Could not save. Your note is still here.')}</span>
            )}
          </div>
          <div className="mobile-page-actions">
            {reader ? (
              <button
                type="button"
                className="ios-done-pill"
                data-testid="leave-reader"
                onClick={() => window.dispatchEvent(new Event('toggle-reader'))}
              >
                <Icon name="book" size={13} />
                <span>{t('Leave reader mode')}</span>
              </button>
            ) : (
              <>
                {!editing && (
                  <button
                    type="button"
                    className="ios-ds-icon-btn"
                    aria-label={t('Share & options')}
                    onClick={e => {
                      dismissEditorKeyboard()
                      window.dispatchEvent(new CustomEvent('nevis:page-share-menu', { detail: { id, rect: e.currentTarget.getBoundingClientRect() } }))
                    }}
                  >
                    <Icon name="more-horizontal" size={17} />
                  </button>
                )}
                <button
                  type="button"
                  className={editing ? 'ios-done-pill' : 'ios-edit-pill'}
                  disabled={!doc.editor || doc.diverged}
                  onClick={() => {
                    if (!doc.editor) return
                    editScrollGuardCleanupRef.current?.()
                    editScrollGuardCleanupRef.current = null
                    if (editing) {
                      dismissEditorKeyboard()
                      setEditing(false)
                      void ws.flushAll()
                    } else {
                      const scroller = pageColsRef.current?.closest<HTMLElement>('.scroller')
                      const savedScroll = scroller?.scrollTop ?? 0
                      const ed = doc.editor
                      ed.setEditable(true)
                      setEditing(true)
                      // Protect against both immediate and delayed (~320ms) browser scroll jumps when
                      // flipping contenteditable to true, while cancelling IMMEDIATELY on any intentional
                      // user scroll, pointer gesture, focus, or selection change.
                      let cancelled = false
                      let timer = 0
                      let raf = 0
                      const cancelGuard = () => {
                        if (cancelled) return
                        cancelled = true
                        cancelAnimationFrame(raf)
                        window.clearTimeout(timer)
                        scroller?.removeEventListener('touchstart', cancelGuard)
                        scroller?.removeEventListener('pointerdown', cancelGuard)
                        scroller?.removeEventListener('wheel', cancelGuard)
                        window.removeEventListener('keydown', cancelGuard)
                        ed.off('focus', cancelGuard)
                        ed.off('selectionUpdate', cancelGuard)
                      }
                      const restoreIfUnfocused = () => {
                        if (cancelled || ed.isDestroyed) return
                        if (ed.isFocused || document.activeElement === doc.titleInput.current) {
                          cancelGuard()
                          return
                        }
                        if (window.scrollX || window.scrollY) window.scrollTo(0, 0)
                        if (scroller) scroller.scrollTop = savedScroll
                      }
                      scroller?.addEventListener('touchstart', cancelGuard, { passive: true })
                      scroller?.addEventListener('pointerdown', cancelGuard, { passive: true })
                      scroller?.addEventListener('wheel', cancelGuard, { passive: true })
                      window.addEventListener('keydown', cancelGuard, { passive: true })
                      ed.on('focus', cancelGuard)
                      ed.on('selectionUpdate', cancelGuard)
                      raf = requestAnimationFrame(restoreIfUnfocused)
                      timer = window.setTimeout(() => {
                        restoreIfUnfocused()
                        cancelGuard()
                      }, 320)
                      editScrollGuardCleanupRef.current = cancelGuard
                    }
                  }}
                >
                  {editing ? <><Icon name="check" size={13} /><span>{t('Done')}</span></> : <><Icon name="pencil" size={13} /><span>{t('Edit')}</span></>}
                </button>
              </>
            )}
          </div>
        </header>
        <div className={'page' + (doc.findOpen ? ' finding' : '')}>
          {doc.findBar}
          {doc.meta?.cover && <CoverBanner cover={doc.meta.cover} onChange={doc.setCoverMenu} onRemove={() => doc.setCover(undefined)} />}
          <header className="pg-head">
            {(!doc.meta?.icon || !doc.meta.cover) && (
              <div className="pg-add">
                {!doc.meta?.icon && <Button size="sm" variant="ghost" data-testid="add-icon" icon={<Icon name="sparkles" size={14} />} onClick={e => { dismissEditorKeyboard(); setPicker(e.currentTarget.getBoundingClientRect()) }}>{t('Add icon')}</Button>}
                {!doc.meta?.cover && <Button size="sm" variant="ghost" data-testid="add-cover" icon={<Icon name="image" size={14} />} onClick={e => { dismissEditorKeyboard(); doc.setCoverMenu(e.currentTarget.getBoundingClientRect()) }}>{t('Add cover')}</Button>}
              </div>
            )}
            {picker && (
              <PwaBottomSheet open title={t('Choose icon')} onClose={() => setPicker(null)}>
                <PageIconPicker current={doc.meta?.icon} onPick={(e, close = true) => { void ws.setMeta(id, { icon: e }); if (close) setPicker(null) }} onClear={() => { void ws.setMeta(id, { icon: '' }); setPicker(null) }} />
              </PwaBottomSheet>
            )}
            {doc.coverMenu && (
              <PwaBottomSheet open title={t('Cover')} onClose={() => doc.setCoverMenu(null)}>
                <CoverPicker page={doc.meta!} onPick={doc.setCover} onClose={() => doc.setCoverMenu(null)} />
              </PwaBottomSheet>
            )}
            <div className="pg-title-row" dir={doc.meta?.titleDir ?? dirOf(doc.name)}>
              {doc.meta?.icon && (
                <button type="button" className="pg-icon" data-testid="page-icon" aria-label={t('Change icon')} title={t('Change icon')} onClick={e => { dismissEditorKeyboard(); setPicker(e.currentTarget.getBoundingClientRect()) }}>
                  <span className="pg-icon-glyph" style={isGlyph(doc.meta.icon) ? { color: parseIcon(doc.meta.icon).color ?? toneOf(id) } : undefined}>{iconNode(doc.meta.icon, 40)}</span>
                </button>
              )}
              <h1 className="pg-print-title" dir={doc.meta?.titleDir ?? (doc.name.trim() ? 'auto' : undefined)}>{doc.name.trim() || t('Untitled')}</h1>
              <textarea
                className="pg-title"
                data-testid="title"
                readOnly={!editing}
                rows={1}
                dir={doc.meta?.titleDir ?? (doc.name.trim() ? 'auto' : undefined)}
                aria-label={t('Page title')}
                placeholder={t('Untitled')}
                value={doc.name}
                ref={el => { doc.titleInput.current = el; if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px' } }}
                onFocus={() => doc.setTitleFocused(true)}
                onBlur={() => { doc.setTitleFocused(false); doc.titleWord.current = { ctrl: null, shift: null, armed: false } }}
                onChange={e => { const v = e.target.value.replace(/\n/g, ' '); doc.setName(v); ws.setTitle(id, v) }}
                onKeyDown={e => {
                  if (e.key === 'Enter') { e.preventDefault(); doc.editor?.commands.focus('start'); return }
                  if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                    e.preventDefault(); doc.titleWord.current.armed = false; doc.setTitleDir(e.key === 'ArrowLeft' ? 'rtl' : 'ltr'); return
                  }
                }}
              />
            </div>
          </header>
          {!reader && (editing || Boolean(doc.meta?.status) || Boolean(doc.meta?.tags?.length)) && (
            <PropertyList className="pg-props" label={t('Page properties')}>
              <PropertyRow icon={<Icon name="flag" size={16} />} label={t('Status')}>
                <PageStatusChip status={doc.meta?.status} onChange={st => void ws.setMeta(id, { status: st ?? '' })} />
              </PropertyRow>
              <PropertyRow icon={<Icon name="tag" size={16} />} label={t('Tags')}>
                {(doc.meta?.tags ?? []).map(tag => (
                  <Tag key={tag} label={tag} onOpen={() => window.dispatchEvent(new CustomEvent('nevis:show-tag', { detail: tag }))} openLabel={t('Show pages with this tag')} onRemove={() => void ws.tagPageByName(id, tag, false)} removeLabel={t('Remove tag')} />
                ))}
                {addingTag ? (
                  <span className="ds-chip-field">
                    <Icon name="tag" size={14} />
                    <input
                      className="pg-tag-input"
                      data-testid="tag-input"
                      dir={tagDraft.trim() ? 'auto' : undefined}
                      ref={tagInput}
                      value={tagDraft}
                      aria-label={t('Tag name…')}
                      placeholder={t('Tag name…')}
                      autoComplete="off"
                      onChange={e => setTagDraft(e.target.value)}
                      onKeyDown={e => {
                        if ((e.key === 'Enter' || e.key === ',' || e.key === '،') && tagDraft.trim()) { e.preventDefault(); void ws.tagPageByName(id, tagDraft.replace(/^#+/, '').trim(), true); setTagDraft('') }
                        else if (e.key === 'Escape') { e.preventDefault(); setTagDraft(''); setAddingTag(false) }
                        else if (e.key === 'Backspace' && !tagDraft && (doc.meta?.tags ?? []).length) void ws.tagPageByName(id, doc.meta!.tags![doc.meta!.tags!.length - 1]!, false)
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
              <PropertyRow icon={<Icon name="clock" size={16} />} label={t('Last edited')}>{ago(doc.meta?.updatedAt ?? Date.now())}</PropertyRow>
            </PropertyList>
          )}
          {doc.diverged && (
            <p role="alert" className="err" data-testid="too-large">
              {t('The last edit was too large and was not saved; nothing written after it is saved either.')} <button onClick={() => void ws.reopenDoc(id)}>{t('Reopen from the last saved version')}</button>
            </p>
          )}
          {outline}
          {doc.editor && !doc.diverged && doc.voiceOpen && <VoiceRecorder editor={doc.editor} onDone={() => doc.setVoiceOpen(false)} onError={msg => ws.notify(msg)} />}
          {doc.editor && <EditorMenus editor={doc.editor} ws={ws} id={id} filterLinkPage={p => !isPwaUnsupportedPage(p, ws)} />}
          {doc.state === 'loading' && (
            <div className="ios-route-loading" role="status" aria-live="polite">
              <span className="ios-spinner" aria-hidden="true" />
              <span>{t('Opening…')}</span>
            </div>
          )}
          <div className="ec editor" data-testid="editor" ref={doc.hostRef} onClick={handleReadClick} onDoubleClick={handleReadDoubleClick} />
          {doc.editor && !doc.diverged && <PwaImageBubble editor={doc.editor} />}
          <Backlinks ws={ws} id={id} filterPage={p => !isPwaUnsupportedPage(p, ws)} />
        </div>
        {editing && doc.editor && !doc.diverged && <MobileBlockBar editor={doc.editor} titleTarget={doc.titleTarget} viewport={viewportHandle} />}
      </div>
    </>
  )
}
