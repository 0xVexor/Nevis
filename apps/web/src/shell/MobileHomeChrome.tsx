import { useState } from 'react'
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
  onSyncNow?: () => void
  onWorkspaces?: () => void
  onSignOut?: () => void
}) {
  const [wsSheet, setWsSheet] = useState(false)
  const [newSheet, setNewSheet] = useState(false)

  const links: { id: 'home' | 'all' | 'files'; label: string; icon: string; run: () => void }[] = [
    { id: 'home', label: 'Home', icon: 'home', run: () => go({ name: 'home' }) },
    { id: 'all', label: 'Pages', icon: 'file', run: () => go({ name: 'all' }) },
    { id: 'files', label: 'Files', icon: 'folder', run: () => go({ name: 'files' }) },
  ]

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
      onSelect: () => go({ name: 'settings', tab: 'sync' }),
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
            <button type="button" className="ios-ds-icon-btn" aria-label={t('Voice note')} onClick={() => { if (activeTab !== 'home') go({ name: 'home' }); onQuickVoice() }}>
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
          <button type="button" className="ios-ds-icon-btn" aria-label={t('Search')} onClick={onSearch}>
            <Icon name="search" size={17} />
          </button>
          <button type="button" className="ios-ds-icon-btn" data-testid="nav-settings" aria-label={t('Settings')} onClick={() => go({ name: 'settings', tab: 'sync' })}>
            <Icon name="settings" size={17} />
          </button>
        </div>
      </header>

      <nav className="mhs-navigation" aria-label={t('Workspace navigation')}>
        <div className="mhs-dock">
          {links.map(link => (
            <button
              key={link.id}
              type="button"
              data-testid={`nav-${link.id}`}
              onClick={link.run}
              aria-current={activeTab === link.id ? 'page' : undefined}
            >
              <span><Icon name={link.icon} size={18} /></span>
              <small>{t(link.label)}</small>
            </button>
          ))}
          <span className="mhs-dock-sep" aria-hidden="true" />
          <button
            type="button"
            className="mhs-primary"
            aria-label={t('New')}
            aria-haspopup="dialog"
            aria-expanded={newSheet}
            onClick={() => setNewSheet(true)}
          >
            <span><Icon name="plus" size={18} /></span>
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

export function isDockTabRoute(route: Route): route is { name: 'home' | 'all' | 'files' } {
  return route.name === 'home' || route.name === 'all' || route.name === 'files'
}
