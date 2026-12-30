import { useCallback, useEffect, useState } from 'react'
import {
  adminAccept,
  adminCreateInvite,
  adminInvites,
  adminReject,
  adminRevokeInvite,
  adminWaitlist,
  AuthError,
  type InviteCode,
  type WaitlistEntry,
  type WaitlistFilter,
} from '../../../auth'
import { SegmentedChoice } from '../../../ds'
import { locale, t } from '../../../i18n'
import { SettingsDivider, SettingsGroup } from './PwaSettingsPrimitives'

type Uses = '1' | '5' | '25' | '0'
type Days = '7' | '30' | '0'
const SEP = ' – '
const copy = (text: string) => void navigator.clipboard?.writeText(text).catch(() => undefined)

function MobileInvitesSection() {
  const [list, setList] = useState<InviteCode[] | null>(null)
  const [registration, setRegistration] = useState('')
  const [note, setNote] = useState('')
  const [uses, setUses] = useState<Uses>('1')
  const [days, setDays] = useState<Days>('30')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [made, setMade] = useState<{ code: string; link?: string } | null>(null)
  const [copied, setCopied] = useState('')

  const load = useCallback(async () => {
    try {
      const r = await adminInvites()
      setList(r.codes)
      setRegistration(r.registration)
    } catch (e) {
      setList([])
      setMsg(e instanceof AuthError && e.code === 'forbidden' ? t('This account is not an admin of this server') : t('The server is not reachable'))
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const create = async () => {
    setBusy(true); setMsg(''); setMade(null)
    try {
      const r = await adminCreateInvite(note.trim(), Number(uses), Number(days))
      setMade({ code: r.code, link: r.link })
      setNote('')
      await load()
    } catch {
      setMsg(t('Could not complete the action. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (c: InviteCode) => {
    setBusy(true); setMsg('')
    try {
      await adminRevokeInvite(c.id)
      setMsg(t('The code {code} is stopped.', { code: shown(c.prefix) }))
      await load()
    } catch {
      setMsg(t('Could not complete the action. Please try again.'))
    } finally {
      setBusy(false)
    }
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
  const shown = (prefix: string) => `\u2066${prefix}-…\u2069`

  return (
    <div className="ios-set-detail-body" data-testid="invite-admin">
      {registration && registration !== 'invite' && registration !== 'waitlist' && (
        <p className="ios-set-banner-note">
          {t('Sign-up on this server does not use invite codes (REGISTRATION={mode}). Codes work only with invite or waitlist.', { mode: registration })}
        </p>
      )}

      <SettingsGroup
        title={t('New invite code')}
        footer={t('A person with a code signs up at once, without the waitlist.')}
      >
        <div className="ios-set-stack">
          <label className="ios-set-field-label" htmlFor="pwa-invite-note">{t('Note')}</label>
          <input
            id="pwa-invite-note"
            className="ios-set-input"
            dir="auto"
            value={note}
            maxLength={80}
            placeholder={t('Only admins see it. Example: who gets the code.')}
            onChange={e => setNote(e.currentTarget.value)}
            data-testid="invite-note"
          />
        </div>
        <SettingsDivider full />
        <div className="ios-set-stack">
          <span className="ios-set-field-label">{t('Accounts per code')}</span>
          <SegmentedChoice
            label={t('Accounts per code')}
            value={uses}
            onChange={setUses}
            items={[
              { value: '1', label: '1' },
              { value: '5', label: '5' },
              { value: '25', label: '25' },
              { value: '0', label: t('No limit') },
            ]}
          />
        </div>
        <SettingsDivider full />
        <div className="ios-set-stack">
          <span className="ios-set-field-label">{t('Valid for')}</span>
          <SegmentedChoice
            label={t('Valid for')}
            value={days}
            onChange={setDays}
            items={[
              { value: '7', label: t('7 days') },
              { value: '30', label: t('30 days') },
              { value: '0', label: t('No end date') },
            ]}
          />
        </div>
        <SettingsDivider full />
        <div className="ios-set-stack">
          <button
            type="button"
            className="ios-set-primary-btn"
            disabled={busy}
            data-testid="invite-create"
            onClick={() => void create()}
          >
            {t('Make a code')}
          </button>

          {made && (
            <div className="ios-set-secret-box" role="status">
              <span className="ios-set-secret-head">{t('Copy the code now. It is not shown again.')}</span>
              <div className="ios-set-code-row">
                <input
                  className="ios-set-input ios-set-mono"
                  readOnly
                  dir="ltr"
                  value={made.code}
                  onFocus={e => e.currentTarget.select()}
                  data-testid="invite-code"
                />
                <button
                  type="button"
                  className="ios-set-pill-btn is-primary"
                  onClick={() => { copy(made.code); setCopied('code') }}
                >
                  {t(copied === 'code' ? 'Copied' : 'Copy')}
                </button>
              </div>
              {made.link && (
                <div className="ios-set-code-row">
                  <input
                    className="ios-set-input ios-set-mono"
                    readOnly
                    dir="ltr"
                    value={made.link}
                    onFocus={e => e.currentTarget.select()}
                    data-testid="invite-link"
                  />
                  <button
                    type="button"
                    className="ios-set-pill-btn is-primary"
                    onClick={() => { copy(made.link!); setCopied('link') }}
                  >
                    {t(copied === 'link' ? 'Copied' : 'Copy')}
                  </button>
                </div>
              )}
            </div>
          )}

          {msg && <p className="ios-set-status-msg" role="status" data-testid="invite-msg">{msg}</p>}
        </div>
      </SettingsGroup>

      <SettingsGroup title={t('Invite codes')}>
        {list === null && (
          <div className="ios-set-row"><span className="ios-set-muted">{t('Loading…')}</span></div>
        )}
        {list?.length === 0 && (
          <div className="ios-set-row" data-testid="invite-empty"><span className="ios-set-muted">{t('No codes yet.')}</span></div>
        )}
        {list?.map((c, i) => (
          <div key={c.id}>
            {i > 0 && <SettingsDivider />}
            <div className="ios-set-row ios-set-admin-row">
              <span className="ios-set-copy">
                <span className="ios-set-title" dir="auto">{`${shown(c.prefix)}${c.note ? `${SEP}${c.note}` : ''}`}</span>
                <span className="ios-set-subtitle" dir="auto">
                  {state(c)}{SEP}{usage(c)}
                  {c.usedBy.length > 0 && <>{SEP}<bdi dir="ltr">{c.usedBy.join(', ')}</bdi></>}
                </span>
              </span>
              {c.active && (
                <button
                  type="button"
                  className="ios-set-pill-btn is-danger"
                  disabled={busy}
                  data-testid="invite-revoke"
                  onClick={() => void revoke(c)}
                >
                  {t('Stop the code')}
                </button>
              )}
            </div>
          </div>
        ))}
      </SettingsGroup>
    </div>
  )
}

function MobileWaitlistSection() {
  const [filter, setFilter] = useState<WaitlistFilter>('pending')
  const [list, setList] = useState<WaitlistEntry[] | null>(null)
  const [info, setInfo] = useState<{ registration: string; email: boolean } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [link, setLink] = useState<{ email: string; url: string } | null>(null)

  const load = useCallback(async (f: WaitlistFilter) => {
    try {
      const r = await adminWaitlist(f)
      setList(r.entries)
      setInfo({ registration: r.registration, email: r.email })
    } catch (e) {
      setList([])
      setMsg(e instanceof AuthError && e.code === 'forbidden' ? t('This account is not an admin of this server') : t('The server is not reachable'))
    }
  }, [])

  useEffect(() => { void load(filter) }, [filter, load])

  const act = async (entry: WaitlistEntry, what: 'accept' | 'reject') => {
    setBusy(entry.email); setMsg(''); setLink(null)
    try {
      if (what === 'accept') {
        const r = await adminAccept(entry.email)
        if (r.sent) setMsg(t('Invitation e-mailed to {email}.', { email: entry.email }))
        else {
          setMsg(r.mailError
            ? t('The e-mail failed. Send this link to {email} yourself:', { email: entry.email })
            : t('E-mail is not set up on the server. Send this link to {email} yourself:', { email: entry.email }))
          if (r.link) setLink({ email: entry.email, url: r.link })
        }
      } else {
        await adminReject(entry.email)
        setMsg(t('{email} is rejected.', { email: entry.email }))
      }
      await load(filter)
    } catch {
      setMsg(t('Could not complete the action. Please try again.'))
    } finally {
      setBusy(null)
    }
  }

  const date = (ms: number) => (ms ? new Date(ms).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) : '')
  const label: Record<WaitlistEntry['status'], string> = {
    pending: t('Waiting'),
    accepted: t('Invited'),
    rejected: t('Rejected'),
    joined: t('Joined'),
  }

  return (
    <div className="ios-set-detail-body" data-testid="waitlist-admin">
      {info && info.registration !== 'waitlist' && (
        <p className="ios-set-banner-note">
          {t('Sign-up on this server is not set to the waitlist (REGISTRATION={mode}). The list still works.', { mode: info.registration })}
        </p>
      )}

      <SettingsGroup title={t('People')}>
        <div className="ios-set-stack">
          <div className="ios-set-filter-scroll">
            <SegmentedChoice
              label={t('Show')}
              value={filter}
              onChange={setFilter}
              items={[
                { value: 'pending', label: t('Waiting') },
                { value: 'accepted', label: t('Invited') },
                { value: 'joined', label: t('Joined') },
                { value: 'rejected', label: t('Rejected') },
                { value: 'all', label: t('All') },
              ]}
            />
          </div>
          {msg && <p className="ios-set-status-msg" role="status" data-testid="waitlist-msg">{msg}</p>}
          {link && (
            <div className="ios-set-secret-box">
              <span className="ios-set-secret-head" dir="ltr">{link.email}</span>
              <div className="ios-set-code-row">
                <input
                  className="ios-set-input ios-set-mono"
                  readOnly
                  dir="ltr"
                  value={link.url}
                  onFocus={e => e.currentTarget.select()}
                  data-testid="waitlist-link"
                />
                <button type="button" className="ios-set-pill-btn is-primary" onClick={() => copy(link.url)}>
                  {t('Copy')}
                </button>
              </div>
            </div>
          )}
        </div>

        <SettingsDivider />

        {list === null && (
          <div className="ios-set-row"><span className="ios-set-muted">{t('Loading…')}</span></div>
        )}
        {list?.length === 0 && (
          <div className="ios-set-row" data-testid="waitlist-empty"><span className="ios-set-muted">{t('Nobody here.')}</span></div>
        )}
        {list?.map((entry, i) => (
          <div key={entry.email}>
            {i > 0 && <SettingsDivider />}
            <div className="ios-set-stack ios-set-waitlist-item">
              <span className="ios-set-copy">
                <span className="ios-set-title" dir="ltr">{entry.email}</span>
                <span className="ios-set-subtitle" dir="auto">{`${label[entry.status]} · ${date(entry.decidedAt || entry.createdAt)}`}</span>
              </span>
              {entry.status !== 'joined' && (
                <div className="ios-set-action-row">
                  <button
                    type="button"
                    className="ios-set-pill-btn is-primary"
                    disabled={busy !== null}
                    data-testid="waitlist-accept"
                    onClick={() => void act(entry, 'accept')}
                  >
                    {entry.status === 'accepted' ? t('Send a new link') : t('Accept')}
                  </button>
                  {entry.status !== 'rejected' && (
                    <button
                      type="button"
                      className="ios-set-pill-btn is-danger"
                      disabled={busy !== null}
                      data-testid="waitlist-reject"
                      onClick={() => void act(entry, 'reject')}
                    >
                      {t('Reject')}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
      </SettingsGroup>
    </div>
  )
}

export function PwaSettingsAdmin() {
  const [sub, setSub] = useState<'invites' | 'waitlist'>('invites')
  return (
    <div className="ios-set-detail-body">
      <div className="ios-set-seg-wrap">
        <SegmentedChoice
          label={t('Administration')}
          value={sub}
          onChange={setSub}
          items={[
            { value: 'invites', label: t('Invites') },
            { value: 'waitlist', label: t('Waitlist') },
          ]}
        />
      </div>
      {sub === 'invites' ? <MobileInvitesSection /> : <MobileWaitlistSection />}
    </div>
  )
}
