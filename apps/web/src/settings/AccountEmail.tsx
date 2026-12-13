import { useState, type FormEvent } from 'react'
import { AuthError, setEmail, type Me } from '../auth'
import { PreferenceGroup, PreferenceRow } from '../ds'
import { t } from '../i18n'

/** The account's e-mail address: used to sign in and to reset a forgotten password, after the owner confirms it. */
export function AccountEmail({ account }: { account: Me['account'] }) {
  const [email, setValue] = useState(account.email ?? '')
  const [verified, setVerified] = useState(!!account.emailVerified)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    setBusy(true); setMsg('')
    try {
      const r = await setEmail(email.trim())
      setVerified(r.emailVerified)
      setMsg(r.email ? t('We sent a confirmation link to {email}. Open it to confirm the address.', { email: r.email }) : t('The e-mail address is removed.'))
    } catch (e) {
      setMsg(e instanceof AuthError && e.code === 'bad_email' ? t('This e-mail address is not valid') : e instanceof AuthError && e.code === 'rate_limited' ? t('Too many tries; try again in a moment') : t('The server is not reachable'))
    } finally { setBusy(false) }
  }
  return (
    <PreferenceGroup title={t('Account e-mail')} hint={t('A confirmed address lets you sign in with it and reset a forgotten password.')}>
      <PreferenceRow label={t('E-mail')} hint={account.email ? (verified ? t('Confirmed') : t('Not confirmed yet')) : undefined} wide>
        <form onSubmit={e => void save(e)} className="row" data-testid="account-email">
          <input className="ds-field" name="email" type="email" autoComplete="email" dir="ltr" value={email} onChange={e => setValue(e.target.value)} />
          <button type="submit" className="ds-btn ds-btn--sm" disabled={busy}>{account.email && email.trim() === account.email && !verified ? t('Send the link again') : t('Save')}</button>
        </form>
      </PreferenceRow>
      {msg && <p className="prefs-group-hint" role="status">{msg}</p>}
    </PreferenceGroup>
  )
}
