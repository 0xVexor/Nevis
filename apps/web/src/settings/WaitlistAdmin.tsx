import { useCallback, useEffect, useState } from 'react'
import { adminAccept, adminReject, adminWaitlist, AuthError, type WaitlistEntry, type WaitlistFilter } from '../auth'
import { PreferenceGroup, PreferenceRow, SegmentedChoice } from '../ds'
import { locale, t } from '../i18n'

/** Settings > Waitlist, for the user names in the server's ADMIN_USERS. Accept e-mails a one-time sign-up link (7 days). */
export function WaitlistAdmin() {
  const [filter, setFilter] = useState<WaitlistFilter>('pending')
  const [list, setList] = useState<WaitlistEntry[] | null>(null)
  const [info, setInfo] = useState<{ registration: string; email: boolean } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [link, setLink] = useState<{ email: string; url: string } | null>(null)
  const load = useCallback(async (f: WaitlistFilter) => {
    try {
      const r = await adminWaitlist(f)
      setList(r.entries); setInfo({ registration: r.registration, email: r.email })
    } catch (e) { setList([]); setMsg(e instanceof AuthError && e.code === 'forbidden' ? t('This account is not an admin of this server') : t('The server is not reachable')) }
  }, [])
  useEffect(() => { void load(filter) }, [filter, load])
  const act = async (entry: WaitlistEntry, what: 'accept' | 'reject') => {
    setBusy(entry.email); setMsg(''); setLink(null)
    try {
      if (what === 'accept') {
        const r = await adminAccept(entry.email)
        if (r.sent) setMsg(t('Invitation e-mailed to {email}.', { email: entry.email }))
        else {
          setMsg(r.mailError ? t('The e-mail failed. Send this link to {email} yourself:', { email: entry.email }) : t('E-mail is not set up on the server. Send this link to {email} yourself:', { email: entry.email }))
          if (r.link) setLink({ email: entry.email, url: r.link })
        }
      } else {
        await adminReject(entry.email)
        setMsg(t('{email} is rejected.', { email: entry.email }))
      }
      await load(filter)
    } catch { setMsg(t('Could not complete the action. Please try again.')) } finally { setBusy(null) }
  }
  const date = (ms: number) => (ms ? new Date(ms).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) : '')
  const label: Record<WaitlistEntry['status'], string> = { pending: t('Waiting'), accepted: t('Invited'), rejected: t('Rejected'), joined: t('Joined') }
  return (
    <div data-testid="waitlist-admin">
      {info && info.registration !== 'waitlist' && <p className="prefs-group-hint">{t('Sign-up on this server is not set to the waitlist (REGISTRATION={mode}). The list still works.', { mode: info.registration })}</p>}
      <PreferenceGroup title={t('People')}>
        <PreferenceRow label={t('Show')} wide>
          <SegmentedChoice label={t('Show')} value={filter} onChange={setFilter} items={[{ value: 'pending', label: t('Waiting') }, { value: 'accepted', label: t('Invited') }, { value: 'joined', label: t('Joined') }, { value: 'rejected', label: t('Rejected') }, { value: 'all', label: t('All') }]} />
        </PreferenceRow>
        {msg && <p className="prefs-group-hint" role="status" data-testid="waitlist-msg">{msg}</p>}
        {link && <PreferenceRow label={link.email} wide><input className="ds-field" readOnly dir="ltr" value={link.url} onFocus={e => e.currentTarget.select()} data-testid="waitlist-link" /><button type="button" className="ds-btn ds-btn--sm" onClick={() => void navigator.clipboard.writeText(link.url).catch(() => undefined)}>{t('Copy')}</button></PreferenceRow>}
        {list === null && <p className="prefs-group-hint">{t('Loading…')}</p>}
        {list?.length === 0 && <p className="prefs-group-hint" data-testid="waitlist-empty">{t('Nobody here.')}</p>}
        {list?.map(entry => (
          <PreferenceRow key={entry.email} label={entry.email} hint={`${label[entry.status]} · ${date(entry.decidedAt || entry.createdAt)}`} wide>
            {entry.status !== 'joined' && <>
              <button type="button" className="ds-btn ds-btn--sm ds-btn--primary" disabled={busy !== null} data-testid="waitlist-accept" onClick={() => void act(entry, 'accept')}>{entry.status === 'accepted' ? t('Send a new link') : t('Accept')}</button>
              {entry.status !== 'rejected' && <button type="button" className="ds-btn ds-btn--sm" disabled={busy !== null} data-testid="waitlist-reject" onClick={() => void act(entry, 'reject')}>{t('Reject')}</button>}
            </>}
          </PreferenceRow>
        ))}
      </PreferenceGroup>
    </div>
  )
}
