import { useRef, useState } from 'react'
import { Icon, MobileSheet, MobileSheetList, type MobileSheetItem } from '../ds'
import { t } from '../i18n'
import { go, type Route } from '../router'
import { BrandMark } from './BrandMark'

export function MobileHomeChrome({
  activeTab,
  workspaceName,
  online = true,
  syncing = false,
  trashCount = 0,
  onSearch,
  onNew,
  onNewTodo,
  onDailyNote,
  onQuickVoice,
  onReselectTab,
  onSyncNow,
  onWorkspaces,
  onSignOut,
}: {
  activeTab: 'home' | 'all' | 'files'
  workspaceName?: string
  online?: boolean
  syncing?: boolean
  trashCount?: number
  onSearch: () => void
  onNew: () => void
  onNewTodo?: () => void
  onDailyNote?: () => void
  onQuickVoice?: () => void
  onReselectTab?: (tab: 'home' | 'all' | 'files') => void
  onSyncNow?: () => void
  onWorkspaces?: () => void
  onSignOut?: () => void
}) {
  const [wsSheet, setWsSheet] = useState(false)
  const [newSheet, setNewSheet] = useState(false)
  const [dockDragX, setDockDragX] = useState<number | null>(null)
  const [dockHovered, setDockHovered] = useState<number | null>(null)
  const dockRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const dockTouchStartX = useRef<number | null>(null)
  const dockScrubbed = useRef(false)

  const links: { id: 'home' | 'all' | 'files'; label: string; icon: string; run: () => void }[] = [
    { id: 'home', label: 'Home', icon: 'home', run: () => go({ name: 'home' }) },
    { id: 'all', label: 'Pages', icon: 'file', run: () => go({ name: 'all' }) },
    { id: 'files', label: 'Files', icon: 'folder', run: () => go({ name: 'files' }) },
  ]

  const dockTitles = [t('Home'), t('Pages'), t('Files'), t('New')]
  const dockScale = (idx: number, active: boolean) => {
    const el = itemRefs.current[idx]
    const dock = dockRef.current
    if (dockDragX !== null && el && dock) {
      const box = el.getBoundingClientRect()
      const dbox = dock.getBoundingClientRect()
      const mid = box.left - dbox.left + box.width / 2
      const norm = Math.max(0, 1 - Math.abs(dockDragX - mid) / 88)
      const curve = norm * norm
      return { scale: 1 + 0.3 * curve, lift: -9 * curve }
    }
    return { scale: active ? 1.03 : 1, lift: 0 }
  }
  const updateDockScrub = (clientX: number) => {
    const dock = dockRef.current
    if (!dock) return
    const dbox = dock.getBoundingClientRect()
    const x = clientX - dbox.left
    setDockDragX(x)
    let best = 0
    let bestDist = Infinity
    for (let i = 0; i < 4; i++) {
      const el = itemRefs.current[i]
      if (!el) continue
      const box = el.getBoundingClientRect()
      const mid = box.left - dbox.left + box.width / 2
      const dist = Math.abs(x - mid)
      if (dist < bestDist) { bestDist = dist; best = i }
    }
    setDockHovered(best)
    if (best < 3 && links[best] && links[best]!.id !== activeTab) links[best]!.run()
  }

  const wsItems: MobileSheetItem[] = [
    ...(onSyncNow ? [{
      id: 'sync',
      label: t('Sync now'),
      subtitle: online ? (syncing ? t('Connecting') : t('Synced')) : t('Offline'),
      icon: online ? 'refresh' : 'cloud-off',
      onSelect: onSyncNow,
    }] : []),
    ...(onWorkspaces ? [{
      id: 'workspaces',
      label: t('Workspaces'),
      subtitle: workspaceName || t('Notes'),
      icon: 'vault',
      onSelect: onWorkspaces,
    }] : []),
    {
      id: 'templates',
      label: t('Templates'),
      icon: 'templates',
      onSelect: () => go({ name: 'templates' }),
    },
    {
      id: 'graph',
      label: t('Graph'),
      icon: 'graph',
      onSelect: () => go({ name: 'graph' }),
    },
    {
      id: 'trash',
      label: trashCount > 0 ? `${t('Trash')} (${trashCount})` : t('Trash'),
      icon: 'trash',
      onSelect: () => go({ name: 'trash' }),
    },
    {
      id: 'settings',
      label: t('Settings'),
      icon: 'settings',
      onSelect: () => go({ name: 'settings' }),
    },
    ...(onSignOut ? [{
      id: 'signout',
      label: t('Sign out'),
      icon: 'power',
      danger: true,
      onSelect: onSignOut,
    }] : []),
  ]

  const newItems: MobileSheetItem[] = [
    {
      id: 'new-page',
      label: t('New page'),
      subtitle: t('Blank document'),
      icon: 'file',
      onSelect: onNew,
    },
    ...(onNewTodo ? [{
      id: 'new-todo',
      label: t('To-do list'),
      subtitle: t('Today · This week · Later'),
      icon: 'checklist',
      onSelect: onNewTodo,
    }] : []),
    ...(onDailyNote ? [{
      id: 'daily-note',
      label: t("Today's note"),
      subtitle: t('Daily journal & plan'),
      icon: 'calendar',
      onSelect: onDailyNote,
    }] : []),
    ...(onQuickVoice ? [{
      id: 'voice-note',
      label: t('Voice note'),
      subtitle: t('Record audio note'),
      icon: 'mic',
      onSelect: onQuickVoice,
    }] : []),
  ]

  return (
    <>
      <header className="mhs-header">
        <button
          type="button"
          className="mhs-brand"
          aria-label={t('Workspace tools')}
          aria-haspopup="dialog"
          aria-expanded={wsSheet}
          onClick={() => setWsSheet(true)}
        >
          <BrandMark size={18} />
          <b dir="auto">{workspaceName || t('Notes')}</b>
          <span className={'mhs-sync-dot' + (online ? (syncing ? ' is-syncing' : ' is-on') : ' is-off')} aria-hidden="true" />
          <Icon name="chevron-down" size={13} />
        </button>

        <div className="mhs-top-actions">
          {onQuickVoice && (
            <button type="button" className="ios-ds-icon-btn" aria-label={t('Voice note')} onClick={onQuickVoice}>
              <Icon name="mic" size={17} />
            </button>
          )}
          {onDailyNote && (
            <button type="button" className="ios-ds-icon-btn" aria-label={t("Today's note")} onClick={onDailyNote}>
              <Icon name="calendar" size={17} />
            </button>
          )}
          <button type="button" className="ios-ds-icon-btn" data-testid="nav-graph" aria-label={t('Graph')} onClick={() => go({ name: 'graph' })}>
            <Icon name="graph" size={17} />
          </button>
          <button type="button" className="ios-ds-icon-btn" aria-label={t('Search')} onClick={() => go({ name: 'all' })}>
            <Icon name="search" size={17} />
          </button>
          <button type="button" className="ios-ds-icon-btn" data-testid="nav-settings" aria-label={t('Settings')} onClick={() => go({ name: 'settings' })}>
            <Icon name="settings" size={17} />
          </button>
        </div>
      </header>

      <nav className="mhs-navigation" aria-label={t('Workspace navigation')}>
        <div
          ref={dockRef}
          className="mhs-dock"
          onTouchStart={(e) => {
            if (e.touches.length !== 1) return
            dockTouchStartX.current = e.touches[0]!.clientX
            dockScrubbed.current = false
            updateDockScrub(e.touches[0]!.clientX)
          }}
          onTouchMove={(e) => {
            if (e.touches.length !== 1) return
            const x = e.touches[0]!.clientX
            if (dockTouchStartX.current !== null && Math.abs(x - dockTouchStartX.current) > 10) {
              dockScrubbed.current = true
            }
            updateDockScrub(x)
          }}
          onTouchEnd={(event) => {
            const released = dockHovered
            const wasScrubbed = dockScrubbed.current
            dockTouchStartX.current = null
            setDockDragX(null)
            setDockHovered(null)
            if (released === 3) {
              // WebKit sends a synthetic click at the release point. Once the
              // sheet mounts that click can hit the new sheet instead of the dock.
              event.preventDefault()
              setNewSheet(true)
            } else if (wasScrubbed) {
              event.preventDefault()
            }
          }}
          onTouchCancel={() => {
            dockTouchStartX.current = null
            dockScrubbed.current = false
            setDockDragX(null)
            setDockHovered(null)
          }}
        >
          {dockHovered !== null && dockRef.current && itemRefs.current[dockHovered] && (
            <div
              className="mhs-dock-tip"
              style={{
                left: `${itemRefs.current[dockHovered]!.offsetLeft + itemRefs.current[dockHovered]!.offsetWidth / 2}px`,
              }}
            >
              {dockTitles[dockHovered]}
            </div>
          )}
          {links.map((link, idx) => {
            const active = activeTab === link.id
            const st = dockScale(idx, active)
            return (
              <button
                key={link.id}
                ref={(el) => { itemRefs.current[idx] = el }}
                type="button"
                data-testid={`nav-${link.id}`}
                onClick={() => {
                  if (dockScrubbed.current) {
                    dockScrubbed.current = false
                    return
                  }
                  if (active) onReselectTab?.(link.id)
                  else link.run()
                }}
                aria-current={active ? 'page' : undefined}
              >
                <span style={st.scale !== 1 || st.lift !== 0 ? { transform: `translateY(${st.lift}px) scale(${st.scale})` } : undefined}>
                  <Icon name={link.icon} size={18} />
                </span>
                <small>
                  {active && <i className="mhs-dock-dot" aria-hidden="true" />}
                  {t(link.label)}
                </small>
              </button>
            )
          })}
          <span className="mhs-dock-sep" aria-hidden="true" />
          <button
            ref={(el) => { itemRefs.current[3] = el }}
            type="button"
            className="mhs-primary"
            aria-label={t('New')}
            aria-haspopup="dialog"
            aria-expanded={newSheet}
            onClick={() => setNewSheet(true)}
          >
            <span style={dockScale(3, false).scale !== 1 ? { transform: `translateY(${dockScale(3, false).lift}px) scale(${dockScale(3, false).scale})` } : undefined}>
              <Icon name="plus" size={18} />
            </span>
            <small>{t('New')}</small>
          </button>
        </div>
      </nav>

      <MobileSheet
        open={wsSheet}
        title={workspaceName || t('Notes')}
        subtitle={online ? (syncing ? t('Connecting') : t('Synced')) : t('Offline')}
        onClose={() => setWsSheet(false)}
      >
        <MobileSheetList items={wsItems} onAfterSelect={() => setWsSheet(false)} />
      </MobileSheet>

      <MobileSheet open={newSheet} onClose={() => setNewSheet(false)}>
        <MobileSheetList items={newItems} onAfterSelect={() => setNewSheet(false)} />
      </MobileSheet>
    </>
  )
}

export function isDockTabRoute(route: Route): route is { name: 'home' | 'all' } | { name: 'files'; folder?: string } {
  return route.name === 'home' || route.name === 'all' || route.name === 'files'
}
