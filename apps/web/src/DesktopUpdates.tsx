import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { checkDesktopUpdate, openDesktopUpdate } from './desktop'
import { useSettings } from './deviceSettings'
import { Button, Icon, PreferenceRow } from './ds'
import { t } from './i18n'

const interval = 6 * 60 * 60 * 1000

type Updates = {
  version: string | null
  checking: boolean
  opening: boolean
  error: 'check' | 'open' | null
  check: () => void
  download: () => void
}
const UpdateContext = createContext<Updates | null>(null)

export function DesktopUpdates({ children }: { children: ReactNode }) {
  useSettings()
  const [version, setVersion] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const [checking, setChecking] = useState(true)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<Updates['error']>(null)
  const busy = useRef(false)
  const lastCheck = useRef(0)

  const check = useCallback(async (manual = false) => {
    if (busy.current) return
    busy.current = true
    lastCheck.current = Date.now()
    setChecking(true)
    setError(null)
    try {
      const latest = await checkDesktopUpdate()
      setVersion(latest)
      if (manual) setDismissed(latest) // The result is already visible in About.
    } catch {
      setError('check')
    } finally {
      busy.current = false
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    const refresh = () => {
      if (!document.hidden && Date.now() - lastCheck.current >= interval) void check()
    }
    const online = () => {
      if (Date.now() - lastCheck.current >= 60_000) void check()
    }
    refresh()
    const timer = window.setInterval(refresh, interval)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', online)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', online)
    }
  }, [check])

  const download = async () => {
    if (!version || busy.current) return
    busy.current = true
    setOpening(true)
    setError(null)
    try {
      await openDesktopUpdate(version)
      setDismissed(version)
    } catch {
      setError('open')
    } finally {
      busy.current = false
      setOpening(false)
    }
  }

  return (
    <UpdateContext.Provider value={{ version, checking, opening, error, check: () => void check(true), download }}>
      {children}
      {version && dismissed !== version && (
        <aside className="ds-toast update-notice" data-testid="desktop-update" aria-label={t('App update')}>
          <div className="update-lead" role="status">
            <b>{t('Version {version} is available', { version })}</b>
            <p>{error === 'open' ? t('Could not open the download. Try again.') : t('Download the installer in your browser and run it when you’re ready.')}</p>
          </div>
          <div className="update-actions">
            <Button size="sm" variant="ghost" onClick={() => setDismissed(version)}>{t('Later')}</Button>
            <DownloadButton />
          </div>
        </aside>
      )}
    </UpdateContext.Provider>
  )
}

function DownloadButton() {
  const update = useContext(UpdateContext)!
  return <Button size="sm" variant="primary" icon={<Icon name="download" size={16} />} disabled={update.checking || update.opening} onClick={update.download}>{t('Download update')}</Button>
}

export function DesktopUpdateRow() {
  const update = useContext(UpdateContext)
  if (!update) return null
  const { checking, version, error } = update
  let hint = t('You are up to date.')
  if (checking) hint = t('Checking for updates…')
  else if (error) hint = error === 'open' ? t('Could not open the download. Try again.') : t('Could not check for updates. Try again.')
  else if (version) hint = t('Version {version} is available', { version })
  return (
    <PreferenceRow label={t('Updates')} hint={<span role="status">{hint}</span>}>
      {version ? <DownloadButton /> : (
        <Button size="sm" disabled={checking} icon={<Icon name="refresh" size={16} />} onClick={update.check}>
          {checking ? t('Checking…') : t('Check for updates')}
        </Button>
      )}
    </PreferenceRow>
  )
}
