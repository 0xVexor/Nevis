import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { markdownToHtml, renderMath, renderMermaid } from '@nevis/editor'
import { desktopFetch, isDesktop } from '../desktop'
import { Button, Icon } from '../ds'
import { iconNode } from '../ds/iconSet'
import { Brand } from '../shell/Brand'
import { t } from '../i18n'

interface PublicShareData {
  token: string
  locked: boolean
  title?: string
  icon?: string
  markdown?: string
}

const CALLOUT_LABELS: Record<string, string> = {
  bulb: '💡',
  info: 'ℹ️',
  warning: '⚠️',
  check: '✅',
  pin: '📌',
  target: '🎯',
  bell: '❓',
  flame: '🔥',
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

/** Expands Nevis MCP container blocks (`:::callout`, `:::toggle`, `:::columns`) into editor HTML nodes before Markdown parsing. */
function expandContainers(md: string): string {
  const parts = md.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g)
  const processChunk = (chunk: string): string => {
    let out = chunk
    out = out.replace(/^:::callout[ \t]+([^\n]*)\n([\s\S]*?)^:::[ \t]*$/gm, (_, icon: string, inner: string) =>
      `\n<div data-type="callout" data-icon="${escapeAttr(icon.trim() || 'bulb')}">\n\n${inner.trim()}\n\n</div>\n`)
    out = out.replace(/^:::toggle[ \t]+([^\n]*)\n([\s\S]*?)^:::[ \t]*$/gm, (_, title: string, inner: string) =>
      `\n<div data-type="toggle" data-open="true"><p>${escapeAttr(title.trim())}</p>\n\n${inner.trim()}\n\n</div>\n`)
    out = out.replace(/^:::columns\n([\s\S]*?)^:::[ \t]*$/gm, (_, inner: string) => {
      const cols = inner.split(/^:::column[ \t]*$/m).slice(1).map(col =>
        `<div data-type="layout-column">\n\n${col.trim()}\n\n</div>`)
      return `\n<div data-type="layout-group">${cols.join('')}</div>\n`
    })
    return out
  }
  return parts.map((p, i) => (i % 2 ? p : processChunk(p))).join('')
}

function publicFetch(url: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('Nevis-Proto', '1')
  return (isDesktop ? desktopFetch : fetch)(url, { ...init, headers })
}

export function PublicShareView({ token }: { token: string }) {
  const [state, setState] = useState<'loading' | 'error' | PublicShareData>('loading')
  const [password, setPassword] = useState('')
  const [unlockErr, setUnlockErr] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    ;(window as unknown as { __splashDone?: () => void }).__splashDone?.()
    let dead = false
    setState('loading')
    void publicFetch(`/v1/public/share/${encodeURIComponent(token)}`)
      .then(async res => {
        if (!res.ok) throw new Error('not_found')
        return (await res.json()) as PublicShareData
      })
      .then(data => { if (!dead) setState(data) })
      .catch(() => { if (!dead) setState('error') })
    return () => { dead = true }
  }, [token])

  const unlock = async (e: FormEvent) => {
    e.preventDefault()
    setUnlockErr(false)
    try {
      const res = await publicFetch(`/v1/public/share/${encodeURIComponent(token)}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      if (!res.ok) { setUnlockErr(true); return }
      setState((await res.json()) as PublicShareData)
    } catch { setUnlockErr(true) }
  }

  const rawMarkdown = typeof state === 'object' && !state.locked ? state.markdown ?? '' : ''
  const html = useMemo(() => (rawMarkdown ? markdownToHtml(expandContainers(rawMarkdown)) : ''), [rawMarkdown])

  useEffect(() => {
    const root = contentRef.current
    if (!root || !html) return
    let dead = false
    root.innerHTML = html

    root.querySelectorAll<HTMLElement>('li[data-type="taskItem"]').forEach(li => {
      li.classList.add('share-task')
      const checked = li.getAttribute('data-checked') === 'true'
      const box = document.createElement('span')
      box.className = 'ds-check share-task-box'
      box.setAttribute('aria-hidden', 'true')
      if (checked) box.setAttribute('data-checked', 'true')
      const content = document.createElement('div')
      content.className = 'share-task-body'
      while (li.firstChild) content.append(li.firstChild)
      li.append(box, content)
    })

    root.querySelectorAll<HTMLElement>('div[data-type="callout"]').forEach(el => {
      el.classList.add('callout')
      const iconName = el.getAttribute('data-icon') ?? 'bulb'
      const ic = document.createElement('span')
      ic.className = 'callout-ic'
      ic.setAttribute('aria-hidden', 'true')
      ic.textContent = CALLOUT_LABELS[iconName] ?? '💡'
      const body = document.createElement('div')
      body.className = 'callout-body'
      while (el.firstChild) body.append(el.firstChild)
      el.append(ic, body)
    })

    root.querySelectorAll<HTMLElement>('div[data-type="toggle"]').forEach(el => {
      el.classList.add('toggle', 'open')
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'toggle-btn'
      btn.textContent = '▾'
      btn.setAttribute('aria-expanded', 'true')
      btn.addEventListener('click', () => {
        const next = !el.classList.contains('open')
        el.classList.toggle('open', next)
        btn.setAttribute('aria-expanded', String(next))
      })
      const body = document.createElement('div')
      body.className = 'toggle-body'
      while (el.firstChild) body.append(el.firstChild)
      el.append(btn, body)
    })

    root.querySelectorAll<HTMLElement>('div[data-type="layout-group"]').forEach(el => {
      el.classList.add('layout-columns')
      el.querySelectorAll<HTMLElement>(':scope > div[data-type="layout-column"]').forEach(col => col.classList.add('layout-column'))
    })

    root.querySelectorAll<HTMLElement>('pre > code').forEach(code => {
      const pre = code.parentElement!
      const langClass = Array.from(code.classList).find(c => c.startsWith('language-'))
      const lang = langClass ? langClass.slice('language-'.length) : ''
      const wrap = document.createElement('div')
      wrap.className = 'code-wrap'
      const bar = document.createElement('div')
      bar.className = 'code-bar'
      const label = document.createElement('span')
      label.className = 'code-lang'
      label.textContent = lang || 'text'
      bar.append(label)
      pre.replaceWith(wrap)
      wrap.append(bar, pre)
    })

    root.querySelectorAll<HTMLImageElement>('img').forEach(img => {
      if (img.getAttribute('src')?.startsWith('nevis-blob://')) {
        const span = document.createElement('span')
        span.className = 'ds-muted'
        span.textContent = img.alt || '[Image attachment]'
        img.replaceWith(span)
      }
    })

    root.querySelectorAll<HTMLElement>('[data-type="math-block"], [data-type="math-inline"]').forEach(el => {
      const latex = el.getAttribute('data-latex') ?? ''
      const display = el.getAttribute('data-type') === 'math-block'
      el.className = display ? 'math-block' : 'math-inline'
      el.setAttribute('dir', 'ltr')
      if (!latex) return
      void renderMath(latex, display).then(r => {
        if (!dead && r.ok) el.innerHTML = r.html
      })
    })

    root.querySelectorAll<HTMLElement>('[data-type="mermaid"]').forEach(el => {
      const code = el.getAttribute('data-code') ?? ''
      el.className = 'mermaid-block'
      el.setAttribute('dir', 'ltr')
      if (!code.trim()) return
      const view = document.createElement('div')
      view.className = 'mermaid-view'
      el.replaceChildren(view)
      void renderMermaid(code, document.documentElement.classList.contains('dark')).then(r => {
        if (!dead && r.ok) view.innerHTML = r.svg
      })
    })

    return () => { dead = true }
  }, [html])

  return (
    <div className="public-share-shell" style={{ minHeight: '100dvh', background: 'var(--ds-bg)', color: 'var(--ds-text)', padding: '32px 16px' }}>
      <div style={{ maxWidth: 780, margin: '0 auto' }}>
        <header className="public-share-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 28, paddingBottom: 12, borderBottom: '1px solid var(--ds-line)' }}>
          <Brand />
          <div className="share-actions" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 12, color: 'var(--ds-text-3)' }}>{t('Shared page')}</span>
            {typeof state === 'object' && !state.locked && (
              <Button size="sm" variant="ghost" icon={<Icon name="printer" size={14} />} onClick={() => window.print()}>{t('Print')}</Button>
            )}
          </div>
        </header>
        {state === 'loading' && <p style={{ color: 'var(--ds-text-3)', textAlign: 'center', padding: 32 }}>{t('Loading…')}</p>}
        {state === 'error' && (
          <div className="pg-lock-gate">
            <Icon name="lock" size={26} />
            <h2>{t('This shared link is unavailable or expired')}</h2>
          </div>
        )}
        {typeof state === 'object' && state.locked && (
          <form className="pg-lock-gate" onSubmit={e => void unlock(e)}>
            <span className="pg-lock-ic"><Icon name="lock" size={26} /></span>
            <h2>{t('Password required')}</h2>
            <p>{t('Enter the password to view this shared page.')}</p>
            <div className="pg-lock-row">
              <input type="password" className="ds-field" autoFocus placeholder={t('Password')} value={password} onChange={e => { setPassword(e.target.value); setUnlockErr(false) }} />
              <Button type="submit" variant="primary">{t('Open')}</Button>
            </div>
            {unlockErr && <p role="alert" className="err">{t('Incorrect password')}</p>}
          </form>
        )}
        {typeof state === 'object' && !state.locked && (
          <article className="page public-share-page" style={{ padding: 0 }}>
            <div className="pg-title-row" style={{ marginBottom: 20 }}>
              {state.icon && <span className="pg-icon" style={{ position: 'static', display: 'inline-grid', placeItems: 'center' }}>{iconNode(state.icon, 24)}</span>}
              <h1 className="pg-title" dir="auto" style={{ margin: 0 }}>{state.title || t('Untitled')}</h1>
            </div>
            <div ref={contentRef} className="tiptap" dir="auto" />
          </article>
        )}
      </div>
    </div>
  )
}
