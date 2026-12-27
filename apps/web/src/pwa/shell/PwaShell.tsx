import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon, type MenuItem } from '../../ds'
import { isDark, updateSettings, useSettings } from '../../deviceSettings'
import { openDailyNote } from '../../dailyNote'
import { download } from '../../download'
import { runEditorCommand } from '../../editor/commandPalette'
import { editorSearchItems } from '../../editor/slash'
import { t } from '../../i18n'
import { go, href, type Route } from '../../router'
import { bindingHint, matches } from '../../shortcutBindings'
import { commandMatches } from '../../shortcutCommands'
import { projectWorkspacePages } from '../../shell/adapt'
import { isDockTabRoute, MobileHomeChrome } from '../../shell/MobileHomeChrome'
import { PageChrome } from '../../shell/pageChrome'
import { PageContextMenu } from '../../shell/pageContextMenu'
import { PagePanel } from '../../shell/PagePanel'
import { PanelHost } from '../../shell/panelHost'
import { usePageActions } from '../../shell/usePageActions'
import { Palette, type SearchCommand } from '../../views/Palette'
import type { Workspace, WsStatus } from '../../workspace'
import { PwaActionSheet, PwaBottomSheet, PwaSubHeader, type PwaActionSheetItem } from '../design-system'
import { filterPwaSupportedPages, getPwaUnsupportedRoute, isPwaUnsupportedId, PWA_FEATURES } from '../featurePolicy'
import { clearPwaWorkspaceContext, pwaScrollKey, readPwaScroll, savePwaScroll, usePwaNavigation } from '../navigation/pwaNavigation'
import { useEdgeSwipeBack } from '../navigation/useEdgeSwipeBack'
import type { Editor } from '@tiptap/core'

export interface PwaShellProps {
  ws: Workspace
  route: Route
  status: WsStatus | null
  children: ReactNode
  onSearch: () => void
  searchOpen: boolean
  onCloseSearch: () => void
  onNewPage: (parent: string) => void
  onNewTodo?: () => void
  onQuickVoice?: () => void
  onOpen: (id: string) => void
  onSignOut?: () => void
  onWorkspaces?: () => void
  workspaceName?: string
  onHistory?: () => void
  save?: 'idle' | 'saving' | 'saved' | 'error'
}

/**
 * Independent Installed PWA application shell.
 * Never mounts desktop Web Rail, ContextPanel, or Topbar.
 * Owns PWA tab navigation, floating glass dock, contextual sub-headers,
 * touch swipe between primary tabs, and native-style bottom action sheets.
 */
export function PwaShell({
  ws,
  route,
  status,
  children,
  onSearch,
  searchOpen,
  onCloseSearch,
  onNewPage,
  onNewTodo,
  onQuickVoice,
  onOpen,
  onSignOut,
  onWorkspaces,
  workspaceName,
  onHistory,
  save = 'saved',
}: PwaShellProps) {
  const settings = useSettings()
  const dark = isDark(settings)
  const [rowMenu, setRowMenu] = useState<{ id: string; rect: DOMRect } | null>(null)
  const [shareMenu, setShareMenu] = useState<{ id: string; rect: DOMRect } | null>(null)
  const [searchInit, setSearchInit] = useState('')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [reader, setReader] = useState(false)

  const currentId = route.name === 'page' ? route.id : ''
  const pages = useMemo(() => filterPwaSupportedPages(projectWorkspacePages(ws), ws), [ws, ws.data, ws.search.ready, ws.search.revision, ws.search.progress.done]) // eslint-disable-line react-hooks/exhaustive-deps
  const visibleTrashCount = useMemo(() => ws.tree.trash.filter(p => !isPwaUnsupportedId(ws, p.id)).length, [ws, ws.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const byId = useMemo(() => new Map(pages.map(p => [p.id, p])), [pages])
  const current = byId.get(currentId) ?? null
  const unsupportedRoute = getPwaUnsupportedRoute(ws, route)
  const onPage = route.name === 'page' && !!current && current.kind !== 'folder' && !unsupportedRoute

  const nav = usePwaNavigation(ws, route)
  const mobileBack = useCallback(() => {
    nav.back()
  }, [nav.back]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const f = () => mobileBack()
    window.addEventListener('nevis:mobile-back', f)
    return () => window.removeEventListener('nevis:mobile-back', f)
  }, [mobileBack])

  const handleSignOut = onSignOut
    ? () => {
      clearPwaWorkspaceContext()
      onSignOut()
    }
    : undefined

  useEffect(() => {
    const f = (e: Event) => setShareMenu((e as CustomEvent<{ id: string; rect: DOMRect }>).detail)
    window.addEventListener('nevis:page-share-menu', f)
    return () => window.removeEventListener('nevis:page-share-menu', f)
  }, [])

  const onHistoryRef = useRef(onHistory)
  onHistoryRef.current = onHistory
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {})
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (e.defaultPrevented || document.querySelector('.dv-peek-layer, [role="dialog"], .ds-pop, .ds-menu')) return
    if (onPage && matches(e, 'reader')) {
      e.preventDefault()
      setReader(r => !r)
      return
    }
    if (commandMatches(e, 'Open Settings')) {
      e.preventDefault()
      go({ name: 'settings' })
      return
    }
    if (e.key === 'Escape' && drawerOpen && !document.querySelector('.pg-find, .lightbox, .palette-overlay, .ds-pop, .ds-menu, [role="dialog"]')) {
      e.preventDefault()
      setDrawerOpen(false)
      return
    }
    if (reader && commandMatches(e, 'Leave reader mode') && !document.querySelector('.pg-find, .lightbox, .palette-overlay, .ds-pop, .ds-menu, [role="dialog"]')) {
      e.preventDefault()
      setReader(false)
    }
  }

  useEffect(() => {
    const h = () => onHistoryRef.current?.()
    const onToggleReader = () => setReader(r => !r)
    const onKey = (e: KeyboardEvent) => keyHandlerRef.current(e)
    window.addEventListener('open-history', h)
    window.addEventListener('toggle-reader', onToggleReader)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('open-history', h)
      window.removeEventListener('toggle-reader', onToggleReader)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  useEffect(() => {
    if (!onPage) setReader(false)
  }, [onPage])

  const open = (id: string) => { onOpen(id) }
  const pageActions = usePageActions(ws, pages, open, () => { go({ name: 'all' }) }, 'sheet')
  const onMenu = (id: string, rect: DOMRect) => setRowMenu({ id, rect })

  const rowItems = (id: string): MenuItem[] => {
    const page = byId.get(id)
    const mobileRowKeep = new Set(['menu-rename', 'menu-move'])
    return [
      { label: t('New subpage'), testid: 'menu-subpage', icon: <Icon name="plus" size={16} />, onSelect: () => onNewPage(id) },
      ...(page ? pageActions.organizeItems(page).filter(item => item.kind !== 'sep' && item.kind !== 'head' && !!item.testid && mobileRowKeep.has(item.testid)) : []),
      { label: t('Delete'), testid: 'menu-delete', icon: <Icon name="trash" size={16} />, danger: true, onSelect: () => { void ws.trash(id); if (id === currentId) go({ name: 'home' }) } },
    ]
  }

  const mobileKeepTestids = new Set(['menu-rename', 'menu-move', 'menu-lock-page'])
  const pageMoreMenuItems: MenuItem[] = shareMenu ? [
    ...(byId.has(shareMenu.id) ? [
      { label: byId.get(shareMenu.id)?.favorite ? 'Remove from favorites' : 'Add to favorites', icon: <Icon name="star" size={16} />, onSelect: () => void ws.setMeta(shareMenu.id, { favorite: !byId.get(shareMenu.id)?.favorite }) },
      ...(shareMenu.id === currentId && onPage ? [
        { label: reader ? 'Leave reader mode' : 'Reader mode', testid: 'menu-reader', icon: <Icon name="book" size={16} />, onSelect: () => setReader(r => !r) },
      ] : []),
    ] : []),
    ...pageActions.shareItems(shareMenu.id).filter(item => item.kind !== 'sep' && item.kind !== 'head' && item.testid === 'share-public-link'),
    ...(byId.has(shareMenu.id) ? [
      ...pageActions.organizeItems(byId.get(shareMenu.id)!).filter(item => item.kind !== 'sep' && item.kind !== 'head' && !!item.testid && mobileKeepTestids.has(item.testid)),
      { label: 'Delete', testid: 'menu-delete', icon: <Icon name="trash" size={16} />, danger: true, onSelect: () => { void ws.trash(shareMenu.id); if (shareMenu.id === currentId) mobileBack() } },
    ] : []),
  ] : []

  const toSheetItems = (items: MenuItem[]): PwaActionSheetItem[] => {
    const out: PwaActionSheetItem[] = []
    for (let i = 0; i < items.length; i++) {
      const it = items[i]!
      if (!('onSelect' in it) || !it.onSelect) continue
      const iconProps = it.icon && typeof it.icon === 'object' && 'props' in it.icon ? (it.icon as { props?: { name?: string } }).props : undefined
      out.push({
        id: it.testid ?? `item-${i}-${it.label}`,
        label: it.raw ? it.label : t(it.label),
        subtitle: it.hint,
        icon: iconProps?.name ?? 'chevron-right',
        danger: it.danger,
        disabled: it.disabled,
        onSelect: it.onSelect,
      })
    }
    return out
  }

  const dockTab = isDockTabRoute(route) ? route.name : null
  const inNestedFolder = route.name === 'files' && Boolean(route.folder)
  const hasEditorHeader = onPage
  const isSubScreen = !dockTab && !onPage
  const showMobileSubHeader = !dockTab && !hasEditorHeader

  const subTitle = (() => {
    if (unsupportedRoute) {
      return unsupportedRoute === 'board' || unsupportedRoute === 'boards-index' ? t('Board') : t('Database')
    }
    if (route.name === 'page' && current) return current.title || t('Untitled')
    if (route.name === 'settings') {
      const tabTitles: Record<string, string> = {
        appearance: 'Appearance',
        editor: 'Editor & typography',
        language: 'Language & layout',
        database: 'Language & layout',
        sync: 'Sync & storage',
        data: 'Data & backup',
        connections: 'AI & MCP',
        admin: 'Invitations & waitlist',
      }
      return t((route.tab && tabTitles[route.tab]) || 'Settings')
    }
    // Match native iOS DSNavigationBar: screens with their own large title header omit duplicate nav bar titles.
    if (route.name === 'tasks' || route.name === 'cards' || route.name === 'templates' || route.name === 'trash') return ''
    const map: Record<string, string> = {
      graph: 'Graph',
    }
    return t(map[route.name] ?? 'Nevis')
  })()

  // Interactive horizontal touch swipe across the 3 primary dock tabs (Home <-> Pages <-> Files),
  // plus direction-aware leading-edge swipe-back on sub-screens and nested folders.
  const scrollerRef = useRef<HTMLDivElement>(null)
  const subStageRef = useRef<HTMLDivElement>(null)
  const routeKey = pwaScrollKey(route)
  const routeRef = useRef(route)
  routeRef.current = route
  const restoringScrollRef = useRef(false)

  const subEdgeSwipe = useEdgeSwipeBack(subStageRef, {
    enabled: isSubScreen || inNestedFolder,
    resetKey: href(route),
    onBack: mobileBack,
  })

  // Save per-route scroll position continuously on passive scroll events and right before pointer interaction.
  // Avoid reading scroller.scrollTop inside useEffect cleanup, because React commits the next (potentially shorter)
  // screen into the shared .scroller BEFORE effect cleanup runs, which would clamp scrollTop to 0.
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const capturedRoute = route
    const record = () => {
      if (restoringScrollRef.current) return
      savePwaScroll(ws.ws, capturedRoute, scroller.scrollTop)
    }
    scroller.addEventListener('scroll', record, { passive: true })
    scroller.addEventListener('pointerdown', record, { passive: true, capture: true })
    scroller.addEventListener('click', record, { passive: true, capture: true })
    return () => {
      scroller.removeEventListener('scroll', record)
      scroller.removeEventListener('pointerdown', record, true)
      scroller.removeEventListener('click', record, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws.ws, routeKey])

  // Restore saved scroll position when returning via Back (or returning to a dock tab),
  // waiting for content layout via ResizeObserver rather than arbitrary timeouts.
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const shouldRestore = nav.isBackTransition || Boolean(dockTab)
    const targetTop = shouldRestore ? (readPwaScroll(ws.ws, route) ?? 0) : 0
    if (targetTop <= 0) {
      restoringScrollRef.current = false
      scroller.scrollTop = 0
      return
    }

    let done = false
    let raf = 0
    let obs: ResizeObserver | null = null
    restoringScrollRef.current = true

    const stop = () => {
      if (done) return
      done = true
      restoringScrollRef.current = false
      cancelAnimationFrame(raf)
      obs?.disconnect()
      scroller.removeEventListener('touchstart', stop)
      scroller.removeEventListener('wheel', stop)
      scroller.removeEventListener('pointerdown', stop)
    }

    const tryApply = () => {
      if (done) return
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
      if (maxScroll >= targetTop - 8) {
        scroller.scrollTop = Math.min(targetTop, maxScroll)
        stop()
      }
    }

    scroller.addEventListener('touchstart', stop, { passive: true })
    scroller.addEventListener('wheel', stop, { passive: true })
    scroller.addEventListener('pointerdown', stop, { passive: true })
    tryApply()
    if (!done) {
      raf = requestAnimationFrame(tryApply)
      if (typeof ResizeObserver !== 'undefined') {
        obs = new ResizeObserver(tryApply)
        obs.observe(scroller)
        if (scroller.firstElementChild) obs.observe(scroller.firstElementChild)
      }
    }
    return stop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws.ws, routeKey])

  const [tabDragX, setTabDragX] = useState(0)
  const [tabDragging, setTabDragging] = useState(false)
  const tabDragRef = useRef(0)
  const dockSwipe = useRef<{ x: number; y: number; lastX: number; lastT: number; vx: number; axis: 'none' | 'x' | 'y' } | null>(null)
  const dockOrder: ('home' | 'all' | 'files')[] = ['home', 'all', 'files']

  useEffect(() => {
    setTabDragX(0)
    tabDragRef.current = 0
    setTabDragging(false)
    dockSwipe.current = null
  }, [dockTab, inNestedFolder])

  useEffect(() => {
    const el = scrollerRef.current
    if (!el || !dockTab || inNestedFolder) return
    const idx = dockOrder.indexOf(dockTab)
    const cancelDockSwipe = () => {
      dockSwipe.current = null
      tabDragRef.current = 0
      setTabDragging(false)
      setTabDragX(0)
    }
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        cancelDockSwipe()
        return
      }
      if (document.querySelector('.ios-sheet-backdrop, .mobile-sheet-backdrop, .mobile-block-menu, .slash-menu--sheet, .palette-overlay, .ds-modal-layer, [role="dialog"]')) return
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable], .ProseMirror, .ios-swipe-row, [data-swiping], .ios-tk-chips, .ios-files-crumbs, .ios-prefs-tabs')) return
      const touch = e.touches[0]!
      dockSwipe.current = { x: touch.clientX, y: touch.clientY, lastX: touch.clientX, lastT: performance.now(), vx: 0, axis: 'none' }
      setTabDragging(true)
    }
    const onMove = (e: TouchEvent) => {
      const s = dockSwipe.current
      if (!s) return
      if (e.touches.length !== 1) {
        cancelDockSwipe()
        return
      }
      const touch = e.touches[0]!
      const dx = touch.clientX - s.x
      const dy = touch.clientY - s.y
      if (s.axis === 'none') {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return
        s.axis = Math.abs(dx) > Math.abs(dy) * 1.25 ? 'x' : 'y'
      }
      if (s.axis !== 'x') return
      if (e.cancelable) e.preventDefault()
      const now = performance.now()
      const dt = Math.max(1, now - s.lastT)
      s.vx = ((touch.clientX - s.lastX) / dt) * 1000
      s.lastX = touch.clientX
      s.lastT = now
      const rtl = document.documentElement.dir === 'rtl'
      const step = rtl ? (dx > 0 ? 1 : -1) : (dx < 0 ? 1 : -1)
      const hasNext = Boolean(dockOrder[idx + step])
      const offset = hasNext ? dx * 0.92 : dx * 0.25
      tabDragRef.current = offset
      setTabDragX(offset)
    }
    const onEnd = () => {
      const s = dockSwipe.current
      const dx = tabDragRef.current
      cancelDockSwipe()
      if (!s || s.axis !== 'x') return
      if (document.querySelector('.ios-sheet-backdrop, .mobile-sheet-backdrop, .mobile-block-menu, .slash-menu--sheet, .palette-overlay, .ds-modal-layer, [role="dialog"]')) return
      const dist = Math.abs(dx)
      const fast = Math.abs(s.vx) > 380
      const rtl = document.documentElement.dir === 'rtl'
      const step = rtl ? (dx > 0 ? 1 : -1) : (dx < 0 ? 1 : -1)
      const next = dockOrder[idx + step]
      if (next && (dist > 64 || (fast && dist > 26))) go({ name: next })
    }
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd, { passive: true })
    el.addEventListener('touchcancel', cancelDockSwipe, { passive: true })
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', cancelDockSwipe)
    }
  }, [dockTab, inNestedFolder])

  const newTodo = onNewTodo ?? (() => void ws.newTodoList(t('New list')).then(open).catch(() => ws.notify(t('Could not complete the action. Please try again.'))))

  const paletteCommands = (): SearchCommand[] => {
    const entry = (id: string, label: string, group: string, icon: string, run: () => void, keywords?: string): SearchCommand =>
      ({ id, label, group, icon: <Icon name={icon} size={16} />, run, keywords })
    const list = [
      entry('daily-note', "Today's note", 'Create', 'calendar', () => { void openDailyNote(ws).then(open) }, 'daily journal today یادداشت روزانه امروز'),
      entry('new-page', 'New page', 'Create', 'file', () => onNewPage(''), 'create add document صفحه جدید سند'),
      entry('new-folder', 'New folder', 'Create', 'folder', () => pageActions.newFolder(), 'create add پوشه'),
      entry('new-todo', 'New to-do list', 'Create', 'checklist', newTodo, 'create tasks checklist ساخت فهرست کار'),
      entry('theme', dark ? 'Light mode' : 'Dark mode', 'Settings', dark ? 'sun' : 'moon', () => updateSettings({ theme: dark ? 'light' : 'dark' }), 'theme dark light روشن تاریک تم'),
      entry('backup-settings', 'Import or restore…', 'Data & backup', 'upload', () => go({ name: 'settings', tab: 'data' }), 'import restore backup zip پشتیبان بازیابی'),
      entry('export-workspace', 'Export the whole workspace', 'Data & backup', 'download', () => {
        void ws.exportMarkdown().then(bytes => download(bytes, 'nevis-markdown.zip')).catch(() => ws.notify(t('Could not complete the action. Please try again.')))
      }, 'export markdown backup zip دانلود خروجی'),
    ]
    if (onWorkspaces) list.push(entry('workspaces', 'Workspaces', 'Data & backup', 'vault', onWorkspaces, 'workspace switch account فضای کاری'))
    if (current && onPage) {
      list.push(
        entry('subpage', 'New subpage', 'Page actions', 'plus', () => onNewPage(current.id), 'create child زیرصفحه'),
        entry('favorite', current.favorite ? 'Remove from favorites' : 'Add to favorites', 'Page actions', 'star', () => void ws.setMeta(current.id, { favorite: !current.favorite }), 'favorite star علاقه مندی'),
        entry('history', 'Version history', 'Page actions', 'history', () => onHistory?.(), 'restore versions تاریخچه نسخه'),
        entry('reader', reader ? 'Leave reader mode' : 'Reader mode', 'Page actions', 'book', () => setReader(r => !r), 'read reading مطالعه ' + bindingHint('reader')),
        entry('page-panel', 'Page side panel (quick actions & navigation)', 'Page actions', 'panel-right', () => setDrawerOpen(o => !o), 'outline backlinks پنل صفحه'),
      )
      for (const item of pageActions.organizeItems(current)) {
        if ('onSelect' in item && item.onSelect) {
          list.push({ id: item.testid ?? item.label, label: item.label, group: 'Page actions', icon: item.icon, keywords: item.label + ' page صفحه', run: item.onSelect })
        }
      }
    }
    const editor = document.querySelector<HTMLElement & { editor?: Editor }>('.main [data-testid="editor"] .ProseMirror')?.editor
    if (editor?.isEditable) {
      for (const { item, title, desc, searchOnly } of editorSearchItems()) {
        list.push({
          id: 'editor-' + item.title + (item.vars?.name ?? ''), label: title, group: 'Writing', searchOnly,
          icon: <Icon name="pencil" size={16} />, keywords: [item.title, item.keywords, desc].join(' '),
          run: () => runEditorCommand(editor, item),
        })
      }
    }
    return list
  }

  const handleReselectTab = useCallback(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const reduceMotion = document.documentElement.dataset.motion === 'reduce'
      || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    scroller.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' })
  }, [])

  return (
    <div
      data-shell="pwa"
      data-preferences={route.name === 'settings' ? '' : undefined}
      data-mobile-home={route.name === 'home' ? '' : undefined}
      data-mobile-dock={dockTab ? '' : undefined}
      data-mobile-sub={isSubScreen ? '' : undefined}
      data-mobile-page={onPage ? '' : undefined}
      className="app pwa-app"
    >
      {dockTab && (
        <MobileHomeChrome
          activeTab={dockTab}
          workspaceName={workspaceName}
          online={status?.online ?? navigator.onLine}
          syncing={(status?.unsaved ?? 0) > 0 || (status?.outbox ?? 0) > 0}
          trashCount={visibleTrashCount}
          onSearch={onSearch}
          onNew={() => onNewPage('')}
          onNewTodo={newTodo}
          onDailyNote={() => void openDailyNote(ws).then(open)}
          onQuickVoice={() => {
            if (onQuickVoice) onQuickVoice()
            else window.dispatchEvent(new CustomEvent('nevis:quick-voice'))
          }}
          onReselectTab={handleReselectTab}
          onSyncNow={() => void ws.rt.engine.cycle().catch(() => undefined)}
          onWorkspaces={onWorkspaces}
          onSignOut={handleSignOut}
        />
      )}
      {subEdgeSwipe.dragX !== 0 && createPortal(
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: '#000',
            opacity: 0.2 * (1 - subEdgeSwipe.fraction),
            pointerEvents: 'none',
            zIndex: 18,
            transition: subEdgeSwipe.dragging ? 'none' : 'opacity 0.24s ease',
          }}
        />,
        document.body,
      )}
      <main
        ref={subStageRef}
        className={'main' + (drawerOpen && onPage ? ' drawer-open' : '')}
        style={
          (isSubScreen || inNestedFolder) && subEdgeSwipe.dragX
            ? {
              transform: `translate3d(${subEdgeSwipe.dragX}px, 0, 0)`,
              willChange: subEdgeSwipe.dragging ? 'transform' : undefined,
              transition: subEdgeSwipe.dragging ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
            }
            : undefined
        }
      >
        {showMobileSubHeader && <PwaSubHeader title={subTitle} onBack={mobileBack} />}
        <div ref={scrollerRef} className="scroller">
          {dockTab ? (
            <div
              className="ios-tab-stage"
              style={{
                transform: tabDragX ? `translate3d(${tabDragX}px, 0, 0)` : undefined,
                willChange: tabDragging ? 'transform' : undefined,
                transition: tabDragging ? 'none' : 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              <PageChrome.Provider value={{ reader, save: status && status.unsaved > 0 ? 'saving' : save }}>
                <PanelHost.Provider value={null}>
                  <PageContextMenu.Provider value={onMenu}>
                    {children}
                  </PageContextMenu.Provider>
                </PanelHost.Provider>
              </PageChrome.Provider>
            </div>
          ) : (
            <PageChrome.Provider value={{ reader, save: status && status.unsaved > 0 ? 'saving' : save }}>
              <PanelHost.Provider value={null}>
                <PageContextMenu.Provider value={onMenu}>
                  {children}
                </PageContextMenu.Provider>
              </PanelHost.Provider>
            </PageChrome.Provider>
          )}
        </div>
        {onPage && current && (
          <PagePanel
            open={drawerOpen}
            page={current}
            pages={pages}
            onClose={() => setDrawerOpen(false)}
            onOpen={open}
            onNewSub={() => onNewPage(current.id)}
            onCover={rect => window.dispatchEvent(new CustomEvent('nevis:page-cover', { detail: rect }))}
            onExport={() => void ws.markdownOf(current.id).then(m => download(new TextEncoder().encode(m.text), m.path.split('/').pop() || 'page.md', 'text/markdown'))}
          />
        )}
      </main>
      {rowMenu && (
        <PwaBottomSheet open title={byId.get(rowMenu.id)?.title || t('Untitled')} onClose={() => setRowMenu(null)}>
          <PwaActionSheet items={toSheetItems(rowItems(rowMenu.id))} onAfterSelect={() => setRowMenu(null)} />
        </PwaBottomSheet>
      )}
      {shareMenu && (
        <PwaBottomSheet open title={byId.get(shareMenu.id)?.title || t('Page actions')} onClose={() => setShareMenu(null)}>
          <PwaActionSheet items={toSheetItems(pageMoreMenuItems)} onAfterSelect={() => setShareMenu(null)} />
        </PwaBottomSheet>
      )}
      {pageActions.dialogs}
      {searchOpen && (
        <Palette
          ws={ws}
          commands={paletteCommands()}
          initialQuery={searchInit}
          excludeDestinations={[
            ...(!PWA_FEATURES.databases ? ['databases' as const] : []),
            ...(!PWA_FEATURES.boards ? ['drawings' as const] : []),
          ]}
          excludeKinds={[
            ...(!PWA_FEATURES.databases ? ['database' as const] : []),
            ...(!PWA_FEATURES.boards ? ['board' as const] : []),
          ]}
          onClose={() => { setSearchInit(''); onCloseSearch() }}
          onOpen={open}
        />
      )}
    </div>
  )
}
