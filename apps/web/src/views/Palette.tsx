import { useEffect, useState, type ReactNode } from 'react'
import { normalizeFa } from '@nevis/editor'
import { createSavedSearch } from '@nevis/core'
import { Icon, SearchPalette, type PaletteSection } from '../ds'
import { go, type Route } from '../router'
import { t } from '../i18n'
import { SETTINGS_TABS } from '../settings/settingsTabs'
import type { Workspace } from '../workspace'
import { promptDialog } from '../dialog'
import { isPageCurrentlyLocked } from '../pageLock'

export interface SearchCommand {
  id: string
  label: string
  group: string
  icon?: ReactNode
  keywords?: string
  hint?: string
  searchOnly?: boolean
  run: () => void
}

const destinations = [
  ['home', 'Home', 'home', 'dashboard خانه'],
  ['all', 'All pages', 'table', 'documents pages list همه صفحه'],
  ['templates', 'Templates', 'templates', 'template قالب الگو'],
  ['tasks', 'Tasks', 'checklist', 'tasks todo checklist کارها وظایف'],
  ['cards', 'Flashcards', 'cards', 'review cards مرور فلش کارت'],
  ['databases', 'Databases', 'database', 'database table دیتابیس پایگاه داده جدول'],
  ['drawings', 'Drawings', 'pencil', 'whiteboard canvas sketch نقاشی بوم طراحی'],
  ['graph', 'Graph', 'graph', 'link map backlinks گراف نقشه پیوند'],
  ['files', 'Files', 'paperclip', 'file explorer folders مدیریت فایل پوشه'],
  ['trash', 'Trash', 'trash', 'deleted recycle bin سطل حذف شده'],
] as const satisfies readonly [Route['name'], string, string, string][]

const wordsOf = (value: string) => normalizeFa(value).trim().split(/\s+/).filter(Boolean)
const matches = (words: string[], value: string) => {
  const normalized = normalizeFa(value)
  return words.every(word => normalized.includes(word))
}

type PageResult = { term: string; ids: string[]; failed?: boolean }

export function Palette({ ws, commands, onOpen, onClose, initialQuery = '', excludeDestinations = [], excludeKinds = [] }: {
  ws: Workspace
  commands: SearchCommand[]
  onOpen: (id: string) => void
  onClose: () => void
  initialQuery?: string
  excludeDestinations?: readonly Route['name'][]
  excludeKinds?: readonly ('database' | 'board')[]
}) {
  const [query, setQuery] = useState(initialQuery)
  const [scope, setScope] = useState('all')
  const [kindFilter, setKindFilter] = useState<'all' | 'page' | 'database' | 'board' | 'folder'>('all')
  const [tagFilter, setTagFilter] = useState('')
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week' | 'month'>('all')
  const [result, setResult] = useState<PageResult>()
  const [retry, setRetry] = useState(0)
  const prefixed = query.trimStart().startsWith('>')
  const commandsOnly = prefixed || scope === 'commands'
  const term = (prefixed ? query.trimStart().slice(1) : query).trim()
  const words = wordsOf(term)
  const ready = ws.search.ready

  useEffect(() => {
    if (!term || commandsOnly || !ready) return
    let live = true
    const timer = window.setTimeout(() => {
      void ws.search.search(term, 20).then(
        hits => { if (live) setResult({ term, ids: hits.map(hit => hit.id) }) },
        () => { if (live) setResult({ term, ids: [], failed: true }) },
      )
    }, 60)
    return () => { live = false; window.clearTimeout(timer) }
  }, [term, commandsOnly, ready, retry, ws])

  const sections: PaletteSection[] = []
  if (scope !== 'pages' || commandsOnly) {
    const goTo: SearchCommand[] = destinations
      .filter(([name]) => !excludeDestinations.includes(name))
      .map(([name, label, icon, keywords]) => ({
        id: name, label, keywords, icon: <Icon name={icon} />, group: 'Workspace', run: () => go({ name }),
      }))
    const settings: SearchCommand[] = [
      { id: 'settings', label: 'Settings', group: 'Settings', keywords: 'preferences options تنظیمات', icon: <Icon name="settings" />, run: () => go({ name: 'settings' }) },
      ...SETTINGS_TABS.filter(tab => tab.id !== 'admin').map(tab => ({
        id: 'settings-' + tab.id, label: t('Settings') + ' › ' + t(tab.title), icon: tab.icon, group: 'Settings',
        keywords: [tab.id, tab.label, tab.title, tab.hint, t(tab.hint)].join(' '),
        run: () => go({ name: 'settings', tab: tab.id }),
      })),
    ]
    for (const cmd of [...goTo, ...settings, ...commands]) {
      const label = t(cmd.label)
      const group = t(cmd.group)
      if (words.length ? !matches(words, [label, cmd.label, cmd.keywords, group, cmd.group].join(' ')) : cmd.searchOnly) continue
      let section = sections.find(item => item.label === group)
      if (!section) sections.push(section = { label: group, items: [] })
      section.items.push({
        id: 'cmd-' + cmd.id,
        icon: cmd.icon ?? <Icon name="arrow-right" size={16} className="ds-flip" />,
        title: <b dir="auto">{label}</b>,
        trailing: cmd.hint ? <kbd dir="ltr">{cmd.hint}</kbd> : <Icon name="arrow-right" size={14} className="ds-flip" />,
        onChoose: cmd.run,
      })
    }
  }

  const current = result?.term === term ? result : undefined
  if (!commandsOnly) {
    const now = Date.now()
    const cutoff = dateFilter === 'today' ? now - 86_400_000 : dateFilter === 'week' ? now - 7 * 86_400_000 : dateFilter === 'month' ? now - 30 * 86_400_000 : 0
    const visiblePages = ws.data.pages.filter(page => {
      if (!ws.isLive(page.id) || page.id === ws.data.settings.inbox) return false
      if (excludeKinds.includes('database') && (page.type === 'database' || ws.data.databases.has(page.id))) return false
      if (excludeKinds.includes('board') && ws.data.settings[`board:${page.id}`] === true) return false
      if (kindFilter === 'database' && page.type !== 'database') return false
      if (kindFilter === 'folder' && !ws.isFolder(page.id)) return false
      if (kindFilter === 'board' && ws.data.settings[`board:${page.id}`] !== true) return false
      if (kindFilter === 'page' && (page.type === 'database' || ws.isFolder(page.id) || ws.data.settings[`board:${page.id}`] === true)) return false
      if (tagFilter && !(ws.data.pageTags.get(page.id) ?? []).includes(tagFilter)) return false
      if (cutoff && (ws.search.touchedAt(page.id) || page.createdAt) < cutoff) return false
      return true
    })
    const byId = new Map(visiblePages.map(page => [page.id, page]))
    const hasFilter = kindFilter !== 'all' || !!tagFilter || dateFilter !== 'all'
    const results = !term
      ? [...visiblePages].sort((a, b) => (ws.search.touchedAt(b.id) || b.createdAt) - (ws.search.touchedAt(a.id) || a.createdAt)).slice(0, hasFilter ? 25 : 6)
      : current && !current.failed
        ? current.ids.flatMap(id => byId.get(id) ?? [])
        : visiblePages.filter(page => matches(words, page.title)).slice(0, 25)
    if (results.length) sections.push({
      label: t(term || hasFilter ? 'Pages' : 'Recent'), count: results.length,
      items: results.map(page => {
        const locked = isPageCurrentlyLocked(ws, page.id)
        return {
          id: 'page-' + page.id,
          icon: <Icon name={locked ? 'lock' : page.type === 'database' ? 'table' : ws.isFolder(page.id) ? 'folder' : 'file-text'} />,
          title: <b dir={page.titleDir ?? 'auto'}>{page.title || t('Untitled')}</b>,
          detail: <small dir={locked ? undefined : (ws.search.excerptDirOf(page.id) ?? 'auto')}>{locked ? t('Locked page') : ws.search.excerptOf(page.id).slice(0, 100)}</small>,
          onChoose: () => onOpen(page.id),
        }
      }),
    })
  }

  return (
    <SearchPalette
      label={t('Search')} query={query} onQuery={setQuery} placeholder={t('Search pages or type a command.')}
      scopes={[{ id: 'all', label: t('All') }, { id: 'pages', label: t('Pages') }, { id: 'commands', label: t('Commands') }]}
      scope={commandsOnly ? 'commands' : scope} onScope={id => {
        setScope(id)
        if (id !== 'commands' && prefixed) setQuery(term)
      }}
      extraFilters={!commandsOnly && (
        <div className="ds-command-adv" role="group" aria-label={t('Search filters')}>
          <select className="ds-command-select" aria-label={t('Type')} value={kindFilter} onChange={e => setKindFilter(e.target.value as typeof kindFilter)}>
            <option value="all">{t('All types')}</option>
            <option value="page">{t('Pages')}</option>
            {!excludeKinds.includes('database') && <option value="database">{t('Databases')}</option>}
            {!excludeKinds.includes('board') && <option value="board">{t('Drawings')}</option>}
            <option value="folder">{t('Folders')}</option>
          </select>
          {ws.data.tags.length > 0 && (
            <select className="ds-command-select" aria-label={t('Tags')} value={tagFilter} onChange={e => setTagFilter(e.target.value)}>
              <option value="">{t('All tags')}</option>
              {ws.data.tags.map(tg => <option key={tg.id} value={tg.id}>{tg.name}</option>)}
            </select>
          )}
          <select className="ds-command-select" aria-label={t('Modified')} value={dateFilter} onChange={e => setDateFilter(e.target.value as typeof dateFilter)}>
            <option value="all">{t('Any time')}</option>
            <option value="today">{t('Today')}</option>
            <option value="week">{t('Last 7 days')}</option>
            <option value="month">{t('Last 30 days')}</option>
          </select>
        </div>
      )}
      state={!commandsOnly && term && ready ? current?.failed ? 'failed' : current ? 'fresh' : 'pending' : 'fresh'}
      onRetry={() => { setResult(undefined); setRetry(value => value + 1) }}
      countLabel={t(term ? 'Search' : 'Recent')} sections={sections} emptyHint={t('No results')} onClose={onClose}
      saveLabel={!commandsOnly && term ? t('Save this search') : undefined}
      onSave={!commandsOnly && term ? () => {
        void promptDialog({ title: t('Save this search'), message: t('Name:'), initial: term }).then(name => {
          if (name === null) return
          return ws.mutate([], c => createSavedSearch(c, { name: name.trim() || term, query: term }))
        }).catch(() => ws.notify(t('Could not complete the action. Please try again.')))
      } : undefined}
    />
  )
}
