import { useEffect, useState } from 'react'
import { desktopFetch, isDesktop } from '../desktop'
import { Button, Dialog, Icon, MobileSheet } from '../ds'
import { t } from '../i18n'
import { useMobileLayout } from '../useMobileLayout'

interface ShareState {
  shared: boolean
  url?: string
  hasPassword?: boolean
  expiresAt?: number
}

function shareFetch(url: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('Nevis-Proto', '1')
  return (isDesktop ? desktopFetch : fetch)(url, { ...init, headers })
}

async function readErrorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: string } }
    if (body?.error?.message) return body.error.message
  } catch { /* ignore */ }
  return ''
}

export function ShareDialog({ wsId, pageId, pageTitle, onNotify, onClose }: {
  wsId: string
  pageId: string
  pageTitle: string
  onNotify: (msg: string) => void
  onClose: () => void
}) {
  const mobile = useMobileLayout()
  const [state, setState] = useState<ShareState | null>(null)
  const [password, setPassword] = useState('')
  const [expiresInHours, setExpiresInHours] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const sharePath = `/v1/ws/${encodeURIComponent(wsId)}/pages/${encodeURIComponent(pageId)}/share`

  useEffect(() => {
    let dead = false
    setError('')
    void shareFetch(sharePath)
      .then(r => (r.ok ? r.json() : { shared: false }))
      .then((d: ShareState) => { if (!dead) setState(d) })
      .catch(() => { if (!dead) setState({ shared: false }) })
    return () => { dead = true }
  }, [sharePath])

  const publish = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await shareFetch(sharePath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: password.trim(), expiresInHours }),
      })
      if (!res.ok) throw new Error((await readErrorMessage(res)) || t('Could not complete the action. Please try again.'))
      const data = (await res.json()) as ShareState
      setState(data)
      if (data.url) {
        await navigator.clipboard.writeText(data.url).catch(() => undefined)
        onNotify(t('Public link copied'))
      }
    } catch (e) {
      const msg = e instanceof Error && e.message ? e.message : t('Could not complete the action. Please try again.')
      setError(msg)
      onNotify(msg)
    } finally {
      setBusy(false)
    }
  }

  const revoke = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await shareFetch(sharePath, { method: 'DELETE' })
      if (!res.ok) throw new Error((await readErrorMessage(res)) || t('Could not complete the action. Please try again.'))
      setState({ shared: false })
      onNotify(t('Public link removed'))
    } catch (e) {
      const msg = e instanceof Error && e.message ? e.message : t('Could not complete the action. Please try again.')
      setError(msg)
      onNotify(msg)
    } finally {
      setBusy(false)
    }
  }

  const body = (
      <div className="ds-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p className="ds-muted" style={{ margin: 0, fontSize: 13 }} dir="auto">
          {pageTitle || t('Untitled')}
        </p>
        {state?.shared && state.url && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input className="ds-field" readOnly dir="ltr" value={state.url} onClick={e => e.currentTarget.select()} style={{ flex: 1 }} />
            <Button size="sm" icon={<Icon name="copy" size={14} />} onClick={() => void navigator.clipboard.writeText(state.url!).then(() => onNotify(t('Copied')))}>{t('Copy')}</Button>
          </div>
        )}
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
          <span>{t('Optional password')}</span>
          <input className="ds-field" type="password" placeholder={state?.hasPassword ? t('Leave empty to remove or enter new') : t('No password')} value={password} onChange={e => setPassword(e.target.value)} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
          <span>{t('Expiration')}</span>
          <select className="ds-field" value={expiresInHours} onChange={e => setExpiresInHours(Number(e.target.value))}>
            <option value={0}>{t('Never expires')}</option>
            <option value={24}>{t('24 hours')}</option>
            <option value={168}>{t('7 days')}</option>
            <option value={720}>{t('30 days')}</option>
          </select>
        </label>
        {error && <p role="alert" className="err" style={{ margin: 0 }}>{error}</p>}
        <div className="ds-modal-actions" style={{ justifyContent: 'space-between' }}>
          {state?.shared ? <Button variant="danger" size="sm" disabled={busy} onClick={() => void revoke()}>{t('Unpublish')}</Button> : <span />}
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="ghost" onClick={onClose}>{t('Close')}</Button>
            <Button variant="primary" disabled={busy} onClick={() => void publish()}>{state?.shared ? t('Update & copy link') : t('Publish & copy link')}</Button>
          </div>
        </div>
      </div>
  )
  if (mobile) {
    return (
      <MobileSheet open title={t('Share publicly')} subtitle={pageTitle || t('Untitled')} onClose={onClose}>
        {body}
      </MobileSheet>
    )
  }
  return (
    <Dialog open title={t('Share publicly')} onClose={onClose}>
      {body}
    </Dialog>
  )
}
