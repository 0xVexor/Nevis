import { useCallback, useEffect, useState } from 'react'
import { adminCreateInvite, adminInvites, adminRevokeInvite, AuthError, type InviteCode } from '../auth'
import { PreferenceGroup, PreferenceRow, SegmentedChoice } from '../ds'
import { locale, t } from '../i18n'

type Uses = '1' | '5' | '25' | '0'
type Days = '7' | '30' | '0'

// Not a middle dot: in Persian text it looks like the digit zero (۰).
const SEP = ' – '

const copy = (text: string) => void navigator.clipboard?.writeText(text).catch(() => undefined)

/** Settings > Invites, for the user names in the server's ADMIN_USERS: make invite codes and stop them. The server keeps only
 *  a hash of each code, so the full code shows once, right after it is made. */
export function InviteCodesAdmin() {
  const [list, setList] = useState<InviteCode[] | null>(null)
  const [registration, setRegistration] = useState('')
  const [note, setNote] = useState('')
  const [uses, setUses] = useState<Uses>('1')
  const [days, setDays] = useState<Days>('30')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [made, setMade] = useState<{ code: string; link?: string } | null>(null)
  const load = useCallback(async () => {
    try {
      const r = await adminInvites()
      setList(r.codes); setRegistration(r.registration)
    } catch (e) { setList([]); setMsg(e instanceof AuthError && e.code === 'forbidden' ? t('This account is not an admin of this server') : t('The server is not reachable')) }
  }, [])
  useEffect(() => { void load() }, [load])
  const create = async () => {
    setBusy(true); setMsg(''); setMade(null)
    try {
      const r = await adminCreateInvite(note.trim(), Number(uses), Number(days))
      setMade({ code: r.code, link: r.link }); setNote('')
      await load()
    } catch { setMsg(t('Could not complete the action. Please try again.')) } finally { setBusy(false) }
  }
  const revoke = async (c: InviteCode) => {
    setBusy(true); setMsg('')
    try {
      await adminRevokeInvite(c.id)
      setMsg(t('The code {code} is stopped.', { code: shown(c.prefix) }))
      await load()
    } catch { setMsg(t('Could not complete the action. Please try again.')) } finally { setBusy(false) }
  }
  const date = (ms: number) => new Date(ms).toLocaleDateString(locale(), { dateStyle: 'medium' })
  const state = (c: InviteCode) => {
    if (c.revokedAt) return t('Stopped')
    if (c.expiresAt && c.expiresAt <= Date.now()) return t('Expired')
    if (c.maxUses && c.uses >= c.maxUses) return t('Used up')
    return c.expiresAt ? t('Works until {date}', { date: date(c.expiresAt) }) : t('Works with no end date')
  }
  const num = (n: number) => n.toLocaleString(locale())
  const usage = (c: InviteCode) => c.maxUses ? t('Used {uses} of {max}', { uses: num(c.uses), max: num(c.maxUses) }) : t('Used {uses} times', { uses: num(c.uses) })
  // the code stays left to right in a Persian (RTL) line: U+2066 LEFT-TO-RIGHT ISOLATE ... U+2069 POP DIRECTIONAL ISOLATE
  const shown = (prefix: string) => `\u2066${prefix}-…\u2069`
  return (
    <div data-testid="invite-admin">
      {registration && registration !== 'invite' && registration !== 'waitlist' && <p className="prefs-group-hint">{t('Sign-up on this server does not use invite codes (REGISTRATION={mode}). Codes work only with invite or waitlist.', { mode: registration })}</p>}
      <PreferenceGroup title={t('New invite code')} hint={t('A person with a code signs up at once, without the waitlist.')}>
        <PreferenceRow label={t('Note')} hint={t('Only admins see it. Example: who gets the code.')} wide>
          <input className="ds-field" value={note} maxLength={80} onChange={e => setNote(e.currentTarget.value)} data-testid="invite-note" />
        </PreferenceRow>
        <PreferenceRow label={t('Accounts per code')} wide>
          <SegmentedChoice label={t('Accounts per code')} value={uses} onChange={setUses} items={[{ value: '1', label: '1' }, { value: '5', label: '5' }, { value: '25', label: '25' }, { value: '0', label: t('No limit') }]} />
        </PreferenceRow>
        <PreferenceRow label={t('Valid for')} wide>
          <SegmentedChoice label={t('Valid for')} value={days} onChange={setDays} items={[{ value: '7', label: t('7 days') }, { value: '30', label: t('30 days') }, { value: '0', label: t('No end date') }]} />
        </PreferenceRow>
        <PreferenceRow label={t('Code')}>
          <button type="button" className="ds-btn ds-btn--sm ds-btn--primary" disabled={busy} onClick={() => void create()} data-testid="invite-create">{t('Make a code')}</button>
        </PreferenceRow>
        {made && <>
          <p className="prefs-group-hint" role="status">{t('Copy the code now. It is not shown again.')}</p>
          <PreferenceRow label={t('Invite code')} wide>
            <input className="ds-field" readOnly dir="ltr" value={made.code} onFocus={e => e.currentTarget.select()} data-testid="invite-code" />
            <button type="button" className="ds-btn ds-btn--sm" onClick={() => copy(made.code)}>{t('Copy')}</button>
          </PreferenceRow>
          {made.link && <PreferenceRow label={t('Sign-up link')} wide>
            <input className="ds-field" readOnly dir="ltr" value={made.link} onFocus={e => e.currentTarget.select()} data-testid="invite-link" />
            <button type="button" className="ds-btn ds-btn--sm" onClick={() => copy(made.link!)}>{t('Copy')}</button>
          </PreferenceRow>}
        </>}
        {msg && <p className="prefs-group-hint" role="status" data-testid="invite-msg">{msg}</p>}
      </PreferenceGroup>
      <PreferenceGroup title={t('Invite codes')}>
        {list === null && <p className="prefs-group-hint">{t('Loading…')}</p>}
        {list?.length === 0 && <p className="prefs-group-hint" data-testid="invite-empty">{t('No codes yet.')}</p>}
        {list?.map(c => (
          <PreferenceRow key={c.id} label={`${shown(c.prefix)}${c.note ? `${SEP}${c.note}` : ''}`} hint={<>{state(c)}{SEP}{usage(c)}{c.usedBy.length > 0 && <>{SEP}<bdi dir="ltr">{c.usedBy.join(', ')}</bdi></>}</>} wide>
            {c.active && <button type="button" className="ds-btn ds-btn--sm" disabled={busy} data-testid="invite-revoke" onClick={() => void revoke(c)}>{t('Stop the code')}</button>}
          </PreferenceRow>
        ))}
      </PreferenceGroup>
    </div>
  )
}
