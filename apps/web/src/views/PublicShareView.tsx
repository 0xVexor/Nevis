import { useEffect, useState, type FormEvent } from 'react'
import { markdownToHtml } from '@nevis/editor'
import { Button, Icon } from '../ds'
import { Brand } from '../shell/Brand'
import { t } from '../i18n'

interface PublicShareData {
  token: string
  locked: boolean
  title?: string
  icon?: string
  markdown?: string
}

export function PublicShareView({ token }: { token: string }) {
  const [state, setState] = useState<'loading' | 'error' | PublicShareData>('loading')
  const [password, setPassword] = useState('')
  const [unlockErr, setUnlockErr] = useState(false)

  useEffect(() => {
    ;(window as unknown as { __splashDone?: () => void }).__splashDone?.()
    let dead = false
    setState('loading')
    void fetch(`/v1/public/share/${encodeURIComponent(token)}`)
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
      const res = await fetch(`/v1/public/share/${encodeURIComponent(token)}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      if (!res.ok) { setUnlockErr(true); return }
      setState((await res.json()) as PublicShareData)
    } catch { setUnlockErr(true) }
  }

  return (
    <div className="public-share-shell" style={{ minHeight: '100dvh', background: 'var(--ds-bg)', color: 'var(--ds-text)', padding: '32px 16px' }}>
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24, paddingBottom: 12, borderBottom: '1px solid var(--ds-line)' }}>
          <Brand />
          <span style={{ fontSize: 12, color: 'var(--ds-text-3)' }}>{t('Shared page')}</span>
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
          <article className="page" style={{ padding: 0 }}>
            <h1 className="pg-title" dir="auto" style={{ marginBottom: 16 }}>{state.title || t('Untitled')}</h1>
            <div className="tiptap" dir="auto" dangerouslySetInnerHTML={{ __html: markdownToHtml(state.markdown ?? '') }} />
          </article>
        )}
      </div>
    </div>
  )
}
