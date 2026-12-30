import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { Button, ChipButton, dirOf, Icon, PageIconPicker, Popover, PropertyList, PropertyRow, Tag } from '../../ds'
import { Glyph, iconNode, isGlyph, parseIcon } from '../../ds/iconSet'
import { EditorMenus } from '../../editor/EditorMenus'
import { VoiceRecorder } from '../../editor/VoiceRecorder'
import { t } from '../../i18n'
import { WebImageBubble } from './WebImageBubble'
import { LayoutControls } from '../../LayoutControls'
import { handleReadOnlyEditorClick } from '../../shared/editor/readOnlyInteractions'
import { useWorkspaceDocument } from '../../shared/editor/useWorkspaceDocument'
import { ago } from '../../shell/ago'
import { CoverBanner, CoverPicker } from '../../shell/Cover'
import { getTemplates, templateDoc, type Template } from '../../shell/oldTemplates'
import { PageChrome } from '../../shell/pageChrome'
import { toneOf } from '../../shell/PageIcon'
import { PageStatusChip } from '../../shell/PageStatusChip'
import { Toolbar } from '../../shell/Toolbar'
import { TableBubble } from '../../TableBubble'
import { Backlinks } from '../../views/Backlinks'
import type { Workspace } from '../../workspace'

const TEMPLATE_GLYPH: Record<string, string> = { lecture: 'graduation', chapter: 'book', exercise: 'target', meeting: 'users', todo: 'list' }

/**
 * Independent Browser Web & Tauri Desktop Editor presentation.
 * Reuses the shared Yjs/TipTap document lifecycle without any PWA-only chrome,
 * mobile read/edit locks, edge swipes, or visualViewport keyboard workarounds.
 */
export function WebEditor({ ws, id, title }: { ws: Workspace; id: string; title: string }) {
  const doc = useWorkspaceDocument(ws, id, title)
  const { reader } = useContext(PageChrome)
  const [picker, setPicker] = useState<DOMRect | null>(null)
  const [tagDraft, setTagDraft] = useState('')
  const [addingTag, setAddingTag] = useState(false)
  const tagInput = useRef<HTMLInputElement>(null)

  useEffect(() => { setPicker(null) }, [id])
  useEffect(() => { if (reader) setPicker(null) }, [reader])

  useEffect(() => {
    doc.editor?.setEditable(!doc.diverged && !reader)
  }, [doc.editor, doc.diverged, reader])

  const canMutateMeta = !reader && !doc.diverged && !doc.locked && doc.state === 'ready'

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
    return <div className="page-cols"><div className="page"><p role="alert" className="pg-note" data-testid="needs-update">{t('This page was made with a newer version of the app; an update is needed.')}</p></div></div>
  }
  if (doc.state === 'error') {
    return (
      <div className="page-cols">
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
      <div className="page-cols">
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

  return (
    <div className={'page-cols' + (doc.meta?.cover ? ' has-cover' : '')}>
      <div className={'page' + (doc.findOpen ? ' finding' : '')}>
        {doc.findBar}
        {doc.meta?.cover && (
          <CoverBanner
            cover={doc.meta.cover}
            editable={canMutateMeta}
            onChange={doc.setCoverMenu}
            onRemove={() => void doc.setCover(undefined)}
            onReposition={pos => void doc.repositionCover(pos)}
          />
        )}
        <header className="pg-head">
          {canMutateMeta && (!doc.meta?.icon || !doc.meta.cover) && (
            <div className="pg-add">
              {!doc.meta?.icon && <Button size="sm" variant="ghost" data-testid="add-icon" icon={<Icon name="sparkles" size={14} />} onClick={e => setPicker(e.currentTarget.getBoundingClientRect())}>{t('Add icon')}</Button>}
              {!doc.meta?.cover && <Button size="sm" variant="ghost" data-testid="add-cover" icon={<Icon name="image" size={14} />} onClick={e => doc.setCoverMenu(e.currentTarget.getBoundingClientRect())}>{t('Add cover')}</Button>}
            </div>
          )}
          {picker && (
            <Popover anchor={picker} onClose={() => setPicker(null)}>
              <PageIconPicker
                variant="popover"
                recentScope={ws.ws}
                current={doc.meta?.icon}
                onPick={(e, close = true) => { void doc.setIcon(e); if (close) setPicker(null) }}
                onClear={() => { void doc.setIcon(''); setPicker(null) }}
              />
            </Popover>
          )}
          {doc.coverMenu && doc.meta && (
            <Popover anchor={doc.coverMenu} onClose={() => doc.setCoverMenu(null)}>
              <CoverPicker variant="popover" page={doc.meta} onPick={c => doc.setCover(c)} onClose={() => doc.setCoverMenu(null)} />
            </Popover>
          )}
          <div className="pg-title-row" dir={doc.meta?.titleDir ?? dirOf(doc.name)}>
            {doc.meta?.icon && (
              <button
                type="button"
                className="pg-icon"
                data-testid="page-icon"
                disabled={!canMutateMeta}
                aria-label={t('Change icon')}
                title={t('Change icon')}
                onClick={e => { if (canMutateMeta) setPicker(e.currentTarget.getBoundingClientRect()) }}
              >
                <span className="pg-icon-glyph" style={isGlyph(doc.meta.icon) ? { color: parseIcon(doc.meta.icon).color ?? toneOf(id) } : undefined}>{iconNode(doc.meta.icon, 40)}</span>
              </button>
            )}
            <h1 className="pg-print-title" dir={doc.meta?.titleDir ?? (doc.name.trim() ? 'auto' : undefined)}>{doc.name.trim() || t('Untitled')}</h1>
            <textarea
              className="pg-title"
              data-testid="title"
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
                const s = doc.titleWord.current
                if (e.code === 'ControlLeft' || e.code === 'ControlRight') s.ctrl = e.code.endsWith('Left') ? 'L' : 'R'
                else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') s.shift = e.code.endsWith('Left') ? 'L' : 'R'
                else { s.armed = false; return }
                if (s.ctrl && s.shift && s.ctrl === s.shift) s.armed = true
              }}
              onKeyUp={e => {
                const s = doc.titleWord.current
                if (/^(Control|Shift)(Left|Right)$/.test(e.code) && s.armed) { s.armed = false; doc.setTitleDir(s.ctrl === 'L' ? 'ltr' : 'rtl') }
                if (e.code.startsWith('Control')) s.ctrl = null
                if (e.code.startsWith('Shift')) s.shift = null
                if (!s.ctrl && !s.shift) s.armed = false
              }}
            />
          </div>
        </header>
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
        {doc.diverged && (
          <p role="alert" className="err" data-testid="too-large">
            {t('The last edit was too large and was not saved; nothing written after it is saved either.')} <button onClick={() => void ws.reopenDoc(id)}>{t('Reopen from the last saved version')}</button>
          </p>
        )}
        {outline}
        {doc.editor && !reader && !doc.diverged && doc.editor.isEmpty && !doc.editor.isFocused && (
          <div className="pg-starts" role="group" aria-label={t('Quick start with a template')}>
            <span>{t('Quick start with a template')}</span>
            {getTemplates().map((tp: Template) => (
              <Button key={tp.id} size="sm" variant="ghost" title={tp.desc} icon={<Glyph name={TEMPLATE_GLYPH[tp.id] ?? 'page'} size={14} />}
                onClick={() => { doc.editor!.commands.setContent(templateDoc(tp) as never); if (!doc.name.trim()) { const v = tp.pageTitle.replace(/[\s—–-]+$/, ''); doc.setName(v); ws.setTitle(id, v) } doc.editor!.commands.focus('start') }}>
                {tp.title}
              </Button>
            ))}
          </div>
        )}
        {doc.editor && !reader && !doc.diverged && <Toolbar editor={doc.editor} titleTarget={doc.titleTarget} />}
        {doc.editor && !reader && !doc.diverged && doc.voiceOpen && <VoiceRecorder editor={doc.editor} onDone={() => doc.setVoiceOpen(false)} onError={msg => ws.notify(msg)} />}
        {doc.editor && !reader && !doc.diverged && <LayoutControls editor={doc.editor} />}
        {doc.editor && <EditorMenus editor={doc.editor} ws={ws} id={id} />}
        {doc.state === 'loading' && (
          <div className="web-route-loading" role="status" aria-live="polite">
            <span>{t('Opening…')}</span>
          </div>
        )}
        <div
          className="ec editor"
          data-testid="editor"
          ref={doc.hostRef}
          onClickCapture={event => {
            if (!reader) return
            handleReadOnlyEditorClick(event, doc.editor, doc.hostRef.current, {
              canMutate: !doc.diverged && !doc.locked && doc.state === 'ready',
              onMutate: () => { void ws.flushAll() },
            })
          }}
        />
        {doc.editor && !reader && !doc.diverged && <><TableBubble editor={doc.editor} /><WebImageBubble editor={doc.editor} /></>}
        <Backlinks ws={ws} id={id} />
      </div>
    </div>
  )
}
