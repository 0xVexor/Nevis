import 'katex/dist/katex.min.css'
import '@nevis/editor/editor.css'
import './app.css'
import './ds/commands.css'
import './style.css'
import { importNotes, prepareImport } from './markdownImport'
import type { ReactNode } from 'react'
import { t } from './i18n'
import { StrictMode, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { uuidv7 } from '@nevis/protocol'
import { AuthError, createWorkspace, deleteWorkspace, deviceLabel, forgotPassword, joinWaitlist, me, recoverAccount, renameWorkspace, resetPassword, serverInfo, signIn, signOut, signUp, takeEmailLink, verifyEmail, workspaces, type EmailLink, type Me, type ServerInfo, type WorkspaceInfo } from './auth'
import { clearCachedSession, loadCachedMe, loadCachedWorkspaces, saveCachedMe, saveCachedWorkspaces } from './offlineSession'
import { syncAccountAppearance } from './accountAppearance'
import { Lab, type Note, type Status } from './lab'
import { appInfo, getDesktopPreference, isDesktop, onWindowFlush, setDesktopPreference, setServer } from './desktop'
import { installTranslator } from './i18n'
import { apply as applyDeviceSettings, restoreDesktopSettings, useSettings } from './deviceSettings'
import { Workspace } from './workspace'
import { AppBootstrap } from './bootstrap/AppBootstrap'
import { RuntimeProvider } from './bootstrap/detectRuntime'
import { InstallProvider } from './installation/InstallProvider'
import { InstallBanner } from './installation/InstallBanner'
import { InstallSheet } from './installation/InstallSheet'
import { initInstallCapture } from './installation/useInstallPrompt'
import { go, useRoute } from './router'
import { PublicShareView } from './views/PublicShareView'
import { Brand } from './shell/Brand'
import { BrandMark } from './shell/BrandMark'
import { Button, Icon } from './ds'
import { registerServiceWorker } from './pwa'
import { DesktopUpdates } from './DesktopUpdates'
import { UpdatePrompt } from './UpdatePrompt'
import { PageFontZoom } from './PageFontZoom'
import { AppContextMenu } from './AppContextMenu'

installTranslator()
applyDeviceSettings()
initInstallCapture()

declare global { interface Window { __lab?: Lab; __labReady?: Promise<void> } }

function startLab(ws: string, token: string | null): Lab {
  const lab = new Lab(ws, token)
  window.__lab = lab
  // started once, outside React (StrictMode runs effects twice in development, which would create two coordinators)
  window.__labReady = lab.start()
  return lab
}

function LabView({ lab, started, onSignOut }: { lab: Lab; started: Promise<void>; onSignOut?: () => void }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [notes, setNotes] = useState<Note[]>([])
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let live = true
    const refresh = async () => { const [s, n] = await Promise.all([lab.status(), lab.notes()]); if (live) { setStatus(s); setNotes(n) } }
    void started.then(() => { setReady(true); void refresh() })
    const off = lab.subscribe(() => void refresh())
    const t = setInterval(() => void refresh(), 1000)
    return () => { live = false; off(); clearInterval(t) }
  }, [])
  if (!ready || !status) return <main><p>{t('Opening…')}</p></main>
  const mb = (n: number | null) => (n == null ? '—' : `${(n / 1048576).toFixed(1)} MB`)
  return (
    <main dir="rtl">
      <h1>M3 — آزمایشگاه ذخیره‌سازی</h1>
      {onSignOut && <button data-testid="signout" onClick={onSignOut}>{t('Sign out')}</button>}
      <div className="bar" data-testid="status">
        <span data-testid="leader" data-leader={status.leader}>{status.leader ? '★ این تب leader است' : 'این تب leader نیست'}</span>
        <span>outbox: <b data-testid="outbox">{status.outbox}</b></span>
        <span>inbox: {status.inbox}</span>
        <span>cursor: <b data-testid="cursor">{status.cursor}</b></span>
        <span>persisted(): <b data-testid="persisted">{String(status.persisted)}</b></span>
        <span>estimate(): {mb(status.usage)} از {mb(status.quota)}</span>
        <span>یادداشت‌ها: <b data-testid="count">{status.notes}</b></span>
        <span>دورهای سینک: {status.rounds}</span>
        {status.lastError && <span className="err">خطا: {status.lastError}</span>}
      </div>
      <div className="row">
        <button onClick={() => void lab.newNote()}>یادداشت تازه</button>
        <button onClick={() => void lab.createNotes(100)}>۱۰۰ یادداشت</button>
        <button onClick={() => void lab.plusOneAll()}>+۱ همه</button>
        <button onClick={() => void lab.burst(5)}>۵ دور نوشتن پشت سر هم</button>
        <button onClick={() => void lab.fillJunk(100)}>پرکردن ۱۰۰MB</button>
        <label><input type="checkbox" checked={status.offline} onChange={e => { lab.offline = e.target.checked }} /> قطع شبکه (شبیه‌سازی)</label>
      </div>
      <ul data-testid="notes">
        {notes.slice(0, 40).map(n => (
          <li key={n.id}>
            <span data-testid="title">{n.title}</span> <b>{n.count}</b>
            <button onClick={() => { const t = prompt('عنوان تازه', n.title); if (t) void lab.editTitle(n.id, t) }}>ویرایش عنوان</button>
          </li>
        ))}
      </ul>
      {notes.length > 40 && <p>… و {notes.length - 40} یادداشت دیگر</p>}
      <p className="small">workspace <code>{status.ws}</code> · دستگاه <code>{status.device.slice(0, 8)}</code></p>
    </main>
  )
}


const errText = (e: unknown): string => {
  if (e instanceof AuthError) {
    const m: Record<string, string> = { bad_credentials: t('The username or password is not right'), rate_limited: t('Too many tries; try again in a moment'), username_taken: t('This username is taken'), registration_closed: t('This server does not accept new accounts'), bad_invite: t('The invite code is incorrect'), weak_password: t('Password needs at least eight characters'), bad_recovery_key: t('The recovery key is incorrect'), bad_email: t('This e-mail address is not valid'), email_taken: t('Another account uses this e-mail address'), bad_token: t('This link is wrong, used or expired'), waitlist_only: t('Join the waitlist: you get an e-mail when your account is ready') }
    return m[e.code] ?? e.message
  }
  return t('The server is not reachable')
}

type AuthMode = 'in' | 'up' | 'recover' | 'waitlist' | 'joined' | 'forgot' | 'sent'

function SignInForm({ onDone, onServer, invite, onModeChange }: { onDone: (recoveryKey?: string) => Promise<void>; onServer?: () => void; invite?: string; onModeChange?: (mode: AuthMode) => void }) {
  const [mode, setMode] = useState<AuthMode>(invite ? 'up' : 'in')
  useEffect(() => { onModeChange?.(mode) }, [mode, onModeChange])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [info, setInfo] = useState<ServerInfo | null>(null)
  useEffect(() => { void serverInfo().then(setInfo, () => setInfo(null)) }, [])
  const waitlist = info?.registration === 'waitlist' && !invite
  const go = (next: AuthMode) => { setMode(next); setErr('') }
  const submit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    const f = new FormData(ev.currentTarget)
    const u = String(f.get('username') ?? '').trim(), p = String(f.get('password') ?? ''), inv = invite ?? String(f.get('invite') ?? '')
    const email = String(f.get('email') ?? '').trim()
    setBusy(true); setErr('')
    try {
      if (mode === 'in') { await signIn(u, p, deviceLabel()); await onDone() }
      else if (mode === 'waitlist') { await joinWaitlist(email); go('joined') }
      else if (mode === 'forgot') { await forgotPassword(email); go('sent') }
      else {
        const r = mode === 'recover'
          ? await recoverAccount(u, String(f.get('recoveryKey') ?? ''), p, deviceLabel())
          : await signUp(u, p, deviceLabel(), inv, email)
        await onDone(r.recoveryKey)
      }
    } catch (e) { setErr(errText(e)) } finally { setBusy(false) }
  }
  if (mode === 'joined' || mode === 'sent') {
    return (
      <Frame surface="auth">
        <h1 data-testid="auth-done">{mode === 'joined' ? t('You are on the waitlist') : t('Check your e-mail')}</h1>
        <p>{mode === 'joined' ? t('We will send you an e-mail when your account is ready.') : t('If an account has this confirmed address, we sent it a link to choose a new password. The link works for 30 minutes.')}</p>
        <div className="onb-actions"><Button variant="primary" onClick={() => go('in')}>{t('Back to sign in')}</Button></div>
      </Frame>
    )
  }
  const titles: Record<Exclude<AuthMode, 'joined' | 'sent'>, [string, string]> = {
    in: [t('Sign in'), t('Sign in so your notes sync.')],
    up: invite ? [t('Create account'), t('Your invitation is ready. Choose a username and a password.')] : info?.registration === 'waitlist' ? [t('Create account'), t('Enter your invite code. If you have none, join the waitlist.')] : [t('Create account'), t('Create an account to sync your notes.')],
    recover: [t('Recover account'), t('Enter your recovery key and choose a new password.')],
    waitlist: [t('Join the waitlist'), t('New accounts open in turns. Leave your e-mail address and we will tell you when your account is ready.')],
    forgot: [t('Forgot your password?'), t('Enter the e-mail address of your account. We will send you a link to choose a new password.')],
  }
  const submitText: Record<Exclude<AuthMode, 'joined' | 'sent'>, string> = { in: t('Sign in'), up: t('Create account'), recover: t('Reset password'), waitlist: t('Join the waitlist'), forgot: t('Send the link') }
  const emailOnly = mode === 'waitlist' || mode === 'forgot'
  return (
    <Frame surface="auth">
      <h1>{titles[mode][0]}</h1>
      <p>{titles[mode][1]}</p>
      <form onSubmit={e => void submit(e)} data-testid="auth-form" className="onb-form">
        {emailOnly && <label className="onb-field"><span>{t('E-mail')}</span><input key={mode} className="ds-field" name="email" type="email" autoComplete="email" required dir="ltr" /></label>}
        {!emailOnly && <label className="onb-field"><span>{mode === 'in' ? t('Username or e-mail') : t('Username')}</span><input className="ds-field" name="username" autoComplete="username" required dir="ltr" /></label>}
        {mode === 'recover' && <label className="onb-field"><span>{t('Recovery key')}</span><input className="ds-field" name="recoveryKey" required dir="ltr" autoComplete="off" /></label>}
        {!emailOnly && <label className="onb-field"><span>{t(mode === 'recover' ? 'New password' : 'Password')}</span><input key={mode} className="ds-field" name="password" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} required dir="ltr" /></label>}
        {mode === 'up' && !invite && <label className="onb-field"><span>{t('E-mail (optional)')}</span><input className="ds-field" name="email" type="email" autoComplete="email" dir="ltr" /></label>}
        {mode === 'up' && !invite && <label className="onb-field"><span>{info?.registration === 'waitlist' ? t('Invite code') : t('Invite code (if needed)')}</span><input className="ds-field" name="invite" dir="ltr" required={info?.registration === 'waitlist'} /></label>}
        {err && <p className="err" role="alert" data-testid="auth-error">{err}</p>}
        <div className="onb-actions">
          <Button type="button" variant="ghost" disabled={busy} data-testid="auth-switch" onClick={() => go(mode === 'in' ? (waitlist ? 'waitlist' : 'up') : 'in')}>{mode === 'in' ? t('I have no account') : t('I have an account')}</Button>
          <Button type="submit" variant="primary" disabled={busy} data-testid="auth-submit">{submitText[mode]}</Button>
        </div>
        {busy && <Pending />}
      </form>
      {mode === 'in' && <Button variant="ghost" size="sm" disabled={busy} data-testid="auth-forgot" onClick={() => go(info?.email ? 'forgot' : 'recover')}>{t('Forgot your password?')}</Button>}
      {mode === 'forgot' && <Button variant="ghost" size="sm" disabled={busy} onClick={() => go('recover')}>{t('Use my recovery key instead')}</Button>}
      {mode === 'waitlist' && info?.inviteCodes && <Button variant="ghost" size="sm" disabled={busy} data-testid="auth-have-code" onClick={() => go('up')}>{t('I have an invite code')}</Button>}
      {mode === 'up' && !invite && info?.registration === 'waitlist' && <Button variant="ghost" size="sm" disabled={busy} data-testid="auth-join-waitlist" onClick={() => go('waitlist')}>{t('No invite code? Join the waitlist')}</Button>}
      {onServer && <Button variant="ghost" size="sm" disabled={busy} icon={<Icon name="settings" size={16} />} data-testid="custom-server" onClick={onServer}>{t('Server address')}</Button>}
    </Frame>
  )
}

/** A link from an e-mail that is not a sign-up: confirm the address, or choose a new password. */
function EmailLinkScreen({ link, onDone }: { link: EmailLink; onDone: () => void }) {
  const [state, setState] = useState<'ready' | 'busy' | 'done'>(link.kind === 'verify' ? 'busy' : 'ready')
  const [err, setErr] = useState('')
  const started = useRef(false)
  useEffect(() => {
    if (link.kind !== 'verify' || started.current) return
    started.current = true
    verifyEmail(link.token).then(() => setState('done'), e => { setErr(errText(e)); setState('ready') })
  }, [link])
  const submit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    const f = new FormData(ev.currentTarget)
    const p = String(f.get('password') ?? ''), again = String(f.get('again') ?? '')
    if (p !== again) { setErr(t('The two passwords are not the same')); return }
    setState('busy'); setErr('')
    try { await resetPassword(link.token, p); setState('done') } catch (e) { setErr(errText(e)); setState('ready') }
  }
  if (link.kind === 'verify') {
    return (
      <Frame surface="auth">
        <h1>{t('Confirm e-mail')}</h1>
        {state === 'busy' && <Pending />}
        {state === 'done' && <p data-testid="auth-done">{t('Your e-mail address is confirmed. You can use it to sign in and to reset your password.')}</p>}
        {err && <p className="err" role="alert" data-testid="auth-error">{err}</p>}
        <div className="onb-actions"><Button variant="primary" onClick={onDone}>{t('Continue')}</Button></div>
      </Frame>
    )
  }
  return (
    <Frame surface="auth">
      <h1>{t('Choose a new password')}</h1>
      {state === 'done'
        ? <><p data-testid="auth-done">{t('Your password is changed. All your devices are signed out. Sign in with the new password.')}</p><div className="onb-actions"><Button variant="primary" onClick={onDone}>{t('Sign in')}</Button></div></>
        : <form onSubmit={e => void submit(e)} data-testid="auth-form" className="onb-form">
            <label className="onb-field"><span>{t('New password')}</span><input className="ds-field" name="password" type="password" autoComplete="new-password" required minLength={8} dir="ltr" /></label>
            <label className="onb-field"><span>{t('New password again')}</span><input className="ds-field" name="again" type="password" autoComplete="new-password" required minLength={8} dir="ltr" /></label>
            {err && <p className="err" role="alert" data-testid="auth-error">{err}</p>}
            <div className="onb-actions">
              <Button type="button" variant="ghost" disabled={state === 'busy'} onClick={onDone}>{t('Cancel')}</Button>
              <Button type="submit" variant="primary" disabled={state === 'busy'} data-testid="auth-submit">{t('Reset password')}</Button>
            </div>
            {state === 'busy' && <Pending />}
          </form>}
    </Frame>
  )
}

function Pending() {
  return <div className="onb-pending" role="status"><span className="ds-command-state-icon" data-pending><BrandMark size={24} /></span><span>{t('Opening…')}</span></div>
}

/** The old app's first-run frame (`onb`): the brand at the top, one centered panel. */
function Frame({ children, wide, surface }: { children: ReactNode; wide?: boolean; surface?: "auth" | "workspaces" }) {
  return (
    <div className="onb" data-surface={surface}>
      <header className="onb-top"><span className="onb-brand"><BrandMark size={20} /><Brand /></span><span className="onb-top-end" /></header>
      <main className="onb-stage"><section className={'onb-panel' + (wide ? ' onb-panel--wide' : '')}>{children}</section></main>
    </div>
  )
}

/** Signed in: pick (or create) a workspace, then open it. */
function Home({ who, recoveryKey, onSignedOut, onWorkspaceOpenChange }: { who: Me; recoveryKey?: string; onSignedOut: () => void; onWorkspaceOpenChange?: (isOpen: boolean) => void }) {
  useEffect(() => syncAccountAppearance(who.account.id), [who.account.id])
  const [list, setList] = useState<WorkspaceInfo[] | null>(null)
  const [open, setOpen] = useState<{ ws: Workspace } | null>(null)
  useEffect(() => {
    onWorkspaceOpenChange?.(open !== null)
    return () => onWorkspaceOpenChange?.(false)
  }, [open, onWorkspaceOpenChange])
  const [copyState, setCopyState] = useState<'idle' | 'done' | 'error'>('idle')
  const copyRecovery = async () => {
    if (!recoveryKey) return
    try { await navigator.clipboard.writeText(recoveryKey); setCopyState('done') }
    catch { setCopyState('error') }
  }
  const [busy, setBusy] = useState(false)
  const [checkingLast, setCheckingLast] = useState(true)
  const [error, setError] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const pending = useRef(false)
  const handledDeepLink = useRef(false)
  const lastKey = 'nevis.lastWorkspace.' + who.account.id
  const flushOff = useRef<(() => void) | undefined>(undefined)
  const remember = useCallback(async (id: string) => {
    try { localStorage.setItem(lastKey, id) } catch { /* private window */ }
    if (isDesktop) await setDesktopPreference(lastKey, id).catch(error => console.warn('Could not remember the last workspace', error))
  }, [lastKey])
  const leave = async () => { flushOff.current?.(); await open?.ws.stop(); clearCachedSession(); await signOut().catch(() => undefined); onSignedOut() }
  const applyDeepLinkAfterEnter = useCallback((id: string) => {
    if (handledDeepLink.current || !startDeepLink) return
    if (startDeepLink.ws && startDeepLink.ws !== id) return
    handledDeepLink.current = true
    const targetHash = startDeepLink.page ? `#/page/${encodeURIComponent(startDeepLink.page)}` : location.hash
    if (location.search) {
      history.replaceState(null, '', location.pathname + targetHash)
      if (startDeepLink.page) dispatchEvent(new HashChangeEvent('hashchange'))
    } else if (startDeepLink.page) {
      go({ name: 'page', id: startDeepLink.page })
    }
  }, [])
  const enter = useCallback(async (id: string) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    const ws = new Workspace(id, null)
    try {
      await ws.start()
      ;(window as unknown as { __ws?: Workspace }).__ws = ws
      if (isDesktop) {
        flushOff.current?.()
        flushOff.current = await onWindowFlush(async () => {
          await ws.flushAll()
          await Promise.race([ws.rt.engine.cycle().catch(() => undefined), new Promise(r => setTimeout(r, 4000))])
        })
      }
      await remember(id)
      applyDeepLinkAfterEnter(id)
      setOpen({ ws })
    } catch (error) {
      await ws.stop().catch(() => undefined)
      setError(errText(error))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }, [applyDeepLinkAfterEnter, remember])
  useEffect(() => {
    let alive = true
    const resolveLast = async (list: WorkspaceInfo[]) => {
      if (!alive) return
      setList(list)
      const deepWs = !handledDeepLink.current ? startDeepLink?.ws : undefined
      if (deepWs && list.some(workspace => workspace.id === deepWs)) {
        await enter(deepWs)
        if (alive) setCheckingLast(false)
        return
      }
      if (recoveryKey) { setCheckingLast(false); return }
      let last: string | null
      try { last = localStorage.getItem(lastKey) } catch { last = null }
      if (isDesktop) {
        const native = await getDesktopPreference(lastKey).catch(error => { console.warn('Could not read the last workspace', error); return undefined })
        last = native ?? last
      }
      if (alive && last && list.some(workspace => workspace.id === last)) await enter(last)
      if (alive) setCheckingLast(false)
    }
    void workspaces().then(async list => {
      saveCachedWorkspaces(who.account.id, list)
      await resolveLast(list)
    }, async error => {
      if (!alive) return
      let last: string | null
      try { last = localStorage.getItem(lastKey) } catch { last = null }
      const cached = loadCachedWorkspaces(who.account.id)
      const fallback = cached.length > 0 ? cached : (last ? [{ id: last, name: t('Notes'), role: 'owner', head: 0 }] : [])
      if (fallback.length > 0) {
        await resolveLast(fallback)
        return
      }
      setError(errText(error)); setList([]); setCheckingLast(false)
    })
    return () => { alive = false }
  }, [enter, lastKey, recoveryKey, who.account.id])
  const make = async () => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    try {
      const id = uuidv7()
      const name = t('Notes')
      await createWorkspace(id, name)
      setList(current => [...(current ?? []), { id, name, role: 'owner', head: 0 }])
      pending.current = false
      await enter(id)
    } catch (error) { setError(errText(error)) }
    finally { pending.current = false; setBusy(false) }
  }
  /** Imported data always goes into a new workspace. */
  const importFile = async (file: File) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    try {
      const prepared = await prepareImport(file)
      const id = uuidv7()
      const name = file.name.replace(/\.nevis\.zip$|\.(zip|md|markdown|txt)$/i, '') || t('Import')
      await createWorkspace(id, name)
      setList(current => [...(current ?? []), { id, name, role: 'owner', head: 0 }])
      const ws = new Workspace(id, null)
      try {
        await ws.start()
        if (prepared.kind === 'bundle') await ws.importBundle(prepared.bytes)
        else await importNotes(ws, prepared.notes, prepared.files)
        if (isDesktop) {
          flushOff.current?.()
          flushOff.current = await onWindowFlush(async () => {
            await ws.flushAll()
            await Promise.race([ws.rt.engine.cycle().catch(() => undefined), new Promise(r => setTimeout(r, 4000))])
          })
        }
      } catch (error) { await ws.stop().catch(() => undefined); throw error }
      ;(window as unknown as { __ws?: Workspace }).__ws = ws
      await remember(id)
      setOpen({ ws })
    } catch (error) { setError(t('Import failed') + ' — ' + (error instanceof AuthError ? errText(error) : String((error as Error).message ?? error))) }
    finally { pending.current = false; setBusy(false) }
  }
  const saveRename = async (id: string) => {
    const next = renameDraft.trim()
    if (!next || pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const updated = await renameWorkspace(id, next)
      setList(current => current?.map(w => w.id === id ? { ...w, name: updated.name } : w) ?? null)
      setRenamingId(null)
      setRenameDraft('')
    } catch (error) { setError(errText(error)) }
    finally { pending.current = false; setBusy(false) }
  }
  const removeWorkspace = async (id: string) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await deleteWorkspace(id)
      setList(current => current?.filter(w => w.id !== id) ?? null)
      setConfirmDeleteId(null)
      try { if (localStorage.getItem(lastKey) === id) localStorage.removeItem(lastKey) } catch { /* private window */ }
      if (isDesktop) await setDesktopPreference(lastKey, '').catch(() => undefined)
    } catch (error) { setError(errText(error)) }
    finally { pending.current = false; setBusy(false) }
  }
  const back = async () => { flushOff.current?.(); await open?.ws.stop(); setOpen(null); void workspaces().then(setList, error => setError(errText(error))) }
  const handleWorkspaceDeleted = async () => {
    const deletedId = open?.ws.ws
    flushOff.current?.()
    await open?.ws.stop().catch(() => undefined)
    setOpen(null)
    if (deletedId) {
      try { if (localStorage.getItem(lastKey) === deletedId) localStorage.removeItem(lastKey) } catch { /* private window */ }
      if (isDesktop) await setDesktopPreference(lastKey, '').catch(() => undefined)
    }
    setError(t('This workspace was deleted on another device.'))
    void workspaces().then(setList, error => setError(errText(error)))
  }
  if (open) return <AppBootstrap ws={open.ws} onSignOut={() => void leave()} onWorkspaces={() => void back()} onWorkspaceDeleted={() => void handleWorkspaceDeleted()} workspaceName={list?.find(w => w.id === open.ws.ws)?.name} />
  return (
    <Frame wide surface="workspaces">
      <h1>{t('Choose a workspace')}</h1>
      <p>{t('Open a workspace or create one.')}</p>
      {recoveryKey && <div className="recovery onb-key" data-testid="recovery"><p>{t('Save your recovery key before leaving this screen.')}</p><code dir="ltr">{recoveryKey}</code> <Button size="sm" onClick={() => void copyRecovery()}>{t(copyState === 'done' ? 'Copied' : 'Copy recovery key')}</Button>{copyState === 'error' && <p role="status">{t('Could not copy the key. Select and copy it manually.')}</p>}</div>}
      {error && <p role="alert" className="err">{error}</p>}
      {(checkingLast || list === null || busy) && <Pending />}
      {!checkingLast && list !== null && (
        <ul data-testid="ws-list" className="onb-list">{list.map(w => <li key={w.id}>
          <Icon name="vault" size={20} />
          <div className="onb-list-text">
            {renamingId === w.id ? (
              <form className="onb-row onb-row--gap" onSubmit={e => { e.preventDefault(); void saveRename(w.id) }}>
                <input
                  className="ds-input"
                  dir="auto"
                  autoFocus
                  value={renameDraft}
                  maxLength={80}
                  onChange={e => setRenameDraft(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Escape') { setRenamingId(null); setRenameDraft('') } }}
                />
                <Button size="sm" variant="primary" type="submit" disabled={busy || !renameDraft.trim()}>{t('Save')}</Button>
                <Button size="sm" variant="ghost" type="button" disabled={busy} onClick={() => { setRenamingId(null); setRenameDraft('') }}>{t('Cancel')}</Button>
              </form>
            ) : (
              <><b dir="auto">{w.name}</b><small>{t(w.role === 'owner' ? 'Owner' : w.role)}</small></>
            )}
          </div>
          {renamingId !== w.id && (
            <div className="onb-row onb-row--gap">
              {w.role === 'owner' && (confirmDeleteId === w.id ? (
                <>
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => void removeWorkspace(w.id)}>{t('Delete')}</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmDeleteId(null)}>{t('Cancel')}</Button>
                </>
              ) : (
                <>
                  <Button size="sm" variant="ghost" disabled={busy} aria-label={t('Rename')} title={t('Rename')} onClick={() => { setConfirmDeleteId(null); setRenamingId(w.id); setRenameDraft(w.name) }}><Icon name="pencil" size={15} /></Button>
                  <Button size="sm" variant="ghost" disabled={busy} aria-label={t('Delete')} title={t('Delete')} onClick={() => { setRenamingId(null); setConfirmDeleteId(w.id) }}><Icon name="trash" size={15} /></Button>
                </>
              ))}
              <Button size="sm" disabled={busy} onClick={() => void enter(w.id)} aria-label={w.name}>{t('Open')}</Button>
            </div>
          )}
        </li>)}</ul>
      )}
      <div className="onb-actions">
        <Button variant="primary" data-testid="ws-new" disabled={busy || checkingLast} onClick={() => void make()}>{t('New workspace')}</Button>
        <label className="ds-btn ds-btn--ghost">{t('Import notes')} <input type="file" accept=".zip,.md,.markdown,.txt" data-testid="ws-import" disabled={busy || checkingLast} hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f) }} /></label>
        <Button variant="ghost" data-testid="signout" disabled={busy || checkingLast} onClick={() => void leave()}>{t('Sign out')}</Button>
      </div>
    </Frame>
  )
}

/** Desktop only: which server this app talks to (the one address JavaScript may name; Rust checks it). */
function ServerForm({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const [err, setErr] = useState('')
  const submit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    try { await setServer(String(new FormData(ev.currentTarget).get('server') ?? '')); onDone() } catch (e) { setErr(String(e)) }
  }
  return (
    <Frame surface="auth">
      <h1>{t('Server address')}</h1>
      <p>{t('Nevis syncs with your own server; enter its address.')}</p>
      <form onSubmit={e => void submit(e)} data-testid="server-form" className="onb-form">
        <label className="onb-field"><span>{t('Your server address')}</span><input className="ds-field" name="server" dir="ltr" placeholder="https://notes.example.com" required /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="onb-actions"><Button type="button" variant="ghost" onClick={onBack}>{t('Cancel')}</Button><Button type="submit" variant="primary">{t('Continue')}</Button></div>
      </form>
    </Frame>
  )
}

/** Read once at load: the link leaves the address bar at once, and StrictMode may run a state initializer twice. */
const startLink = takeEmailLink()
const startDeepLink = (() => {
  const params = new URLSearchParams(location.search)
  const ws = params.get('ws') || undefined
  const page = params.get('page') || undefined
  if (!ws && !page) return null
  if (import.meta.env.DEV && ws && !page) return null
  return { ws, page }
})()

function Root() {
  useSettings()
  const route = useRoute()
  const [authMode, setAuthMode] = useState<AuthMode>('in')
  const [workspaceOpen, setWorkspaceOpen] = useState(false)
  const [link, setLink] = useState<EmailLink | undefined>(startLink)
  useEffect(() => { // a link pasted into a tab that is already open
    const take = () => { const next = takeEmailLink(); if (next) setLink(next) }
    addEventListener('hashchange', take)
    return () => removeEventListener('hashchange', take)
  }, [])
  const [state, setState] = useState<'loading' | 'server' | 'out' | 'unreachable' | { me: Me; recoveryKey?: string; offline?: boolean }>('loading')
  const refreshing = useRef(false)
  const pendingRecovery = useRef<string | undefined>(undefined)
  const refresh = useCallback(async (recoveryKey?: string) => {
    if (recoveryKey) pendingRecovery.current = recoveryKey
    if (refreshing.current) return
    refreshing.current = true
    try {
      if (isDesktop) {
        const info = await appInfo()
        if (!info.server || !info.hasToken) { clearCachedSession(); setState('out'); return }
      }
      const account = await me()
      if (!account) {
        clearCachedSession()
        setState('out')
        pendingRecovery.current = undefined
        return
      }
      saveCachedMe(account)
      setState({ me: account, recoveryKey: pendingRecovery.current, offline: false })
      pendingRecovery.current = undefined
    } catch {
      const cached = loadCachedMe()
      if (cached) {
        setState({ me: cached, recoveryKey: pendingRecovery.current, offline: true })
      } else {
        setState('unreachable')
      }
    } finally { refreshing.current = false }
  }, [])
  useEffect(() => { void refresh() }, [refresh])
  // Listen before the retry screen paints so an immediate reconnect is observed.
  useLayoutEffect(() => {
    const needsRetry = state === 'unreachable' || (typeof state === 'object' && state.offline)
    if (!needsRetry) return
    const retry = () => { if (navigator.onLine && !document.hidden) void refresh() }
    const timer = window.setInterval(retry, 15_000)
    window.addEventListener('online', retry)
    window.addEventListener('focus', retry)
    document.addEventListener('visibilitychange', retry)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', retry)
      window.removeEventListener('focus', retry)
      document.removeEventListener('visibilitychange', retry)
    }
  }, [state, refresh])
  // the start animation (index.html) fades away once the app has something to show
  useEffect(() => { if (state !== 'loading') (window as unknown as { __splashDone?: () => void }).__splashDone?.() }, [state])
  const isSensitiveAuth = state === 'out' && (authMode === 'recover' || authMode === 'forgot' || authMode === 'sent')
  const isShowingRecovery = typeof state === 'object' && !!state.recoveryKey && !workspaceOpen
  const suppressInstall =
    route.name === 'share' ||
    Boolean(link && link.kind !== 'invite') ||
    state === 'server' ||
    state === 'unreachable' ||
    isSensitiveAuth ||
    isShowingRecovery
  const content =
    route.name === 'share' ? <PublicShareView token={route.token} />
    : link && link.kind !== 'invite' ? <EmailLinkScreen link={link} onDone={() => { setLink(undefined); void refresh() }} />
    : state === 'loading' ? <Frame><Pending /></Frame>
    : state === 'server' ? <ServerForm onDone={() => void refresh()} onBack={() => void refresh()} />
    : state === 'out' ? <SignInForm key={link?.token ?? 'plain'} onDone={async key => { setLink(undefined); await refresh(key) }} onServer={isDesktop ? () => setState('server') : undefined} invite={link?.kind === 'invite' ? link.token : undefined} onModeChange={setAuthMode} />
    : state === 'unreachable' ? <Frame surface="auth"><h1>{t('The server is not reachable')}</h1><div className="onb-actions">{isDesktop && <Button variant="ghost" onClick={() => setState('server')}>{t('Server address')}</Button>}<Button variant="primary" onClick={() => void refresh()}>{t('Try again')}</Button></div></Frame>
    : <Home who={state.me} recoveryKey={state.recoveryKey} onSignedOut={() => setState('out')} onWorkspaceOpenChange={setWorkspaceOpen} />
  return (
    <>
      {content}
      <InstallBanner suppressed={suppressInstall} />
      <InstallSheet />
    </>
  )
}

// Tests and the dev storage lab: `/?ws=<id>` (without `&page=`) opens that workspace at once in dev with the development token.
const devParams = new URLSearchParams(location.search)
const devWs = import.meta.env.DEV && !devParams.get('page') ? devParams.get('ws') : null
if (devWs) {
  const lab = startLab(devWs, 'dev')
  createRoot(document.getElementById('root')!).render(<StrictMode><LabView lab={lab} started={window.__labReady!} /></StrictMode>)
} else {
  const renderApp = () => createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <RuntimeProvider>
        <InstallProvider>
          {isDesktop ? <DesktopUpdates><Root /></DesktopUpdates> : <><Root /><UpdatePrompt /></>}
          <PageFontZoom />
          <AppContextMenu />
        </InstallProvider>
      </RuntimeProvider>
    </StrictMode>
  )
  registerServiceWorker()
  if (isDesktop) void restoreDesktopSettings().catch(error => console.warn('Could not restore device preferences', error)).then(renderApp)
  else renderApp()
}
