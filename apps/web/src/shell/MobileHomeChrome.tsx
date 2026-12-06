import { Icon, useMenu } from '../ds'
import { t } from '../i18n'
import { go } from '../router'
import { BrandMark } from './BrandMark'

export function MobileHomeChrome({ onSearch, onNew, onDailyNote, onQuickVoice, onWorkspaces }: {
  onSearch: () => void
  onNew: () => void
  onDailyNote?: () => void
  onQuickVoice?: () => void
  onWorkspaces?: () => void
}) {
  const workspace = useMenu()
  const createMenu = useMenu()
  const links = [
    { name: 'Home', icon: 'home', run: () => go({ name: 'home' }), active: true },
    { name: 'All pages', icon: 'file', run: () => go({ name: 'all' }) },
    { name: 'New', icon: 'plus', primary: true, isNew: true },
    { name: 'Tasks', icon: 'checklist', run: () => go({ name: 'tasks' }) },
    { name: 'Flashcards', icon: 'cards', run: () => go({ name: 'cards' }) },
  ]
  return <>
    <header className="mhs-header">
      <button className="mhs-brand" aria-label={t('Workspace tools')} aria-haspopup="menu" aria-expanded={workspace.isOpen} onClick={event => workspace.isOpen ? workspace.close() : workspace.open([
        ...(onWorkspaces ? [{ label: t('Workspaces'), onSelect: onWorkspaces }] : []),
        { label: t('Templates'), onSelect: () => go({ name: 'templates' }) },
        { label: t('Files'), onSelect: () => go({ name: 'files' }) },
        { label: t('Settings'), onSelect: () => go({ name: 'settings' }) },
      ], event.currentTarget)}><BrandMark /><b>Nevis</b><Icon name="chevron-down" size={14} /></button>
      <button className="mhs-search" aria-label={t('Search')} onClick={onSearch}><Icon name="search" size={20} /></button>
    </header>
    <nav className="mhs-navigation" aria-label={t('Workspace navigation')}>
      {links.map(link => (
        <button
          key={link.name}
          onClick={e => {
            if (link.isNew) {
              if (createMenu.isOpen) createMenu.close()
              else createMenu.open([
                { label: t('New page'), icon: <Icon name="file" size={16} />, onSelect: onNew },
                ...(onDailyNote ? [{ label: t("Today's note"), icon: <Icon name="calendar" size={16} />, onSelect: onDailyNote }] : []),
                ...(onQuickVoice ? [{ label: t('Voice note'), icon: <Icon name="mic" size={16} />, onSelect: onQuickVoice }] : []),
              ], e.currentTarget)
            } else {
              link.run?.()
            }
          }}
          aria-current={link.active ? 'page' : undefined}
          className={link.primary ? 'mhs-primary' : ''}
        >
          <span><Icon name={link.icon} size={19} /></span>
          <small>{t(link.name)}</small>
        </button>
      ))}
    </nav>
    {workspace.menu}
    {createMenu.menu}
  </>
}
