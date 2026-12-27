import { useEffect, useMemo, useState } from 'react'
import { Icon, MobileConfirmSheet, MobilePromptSheet, MobileSheet, MobileSheetList, SwipeDeleteRow, type MobileSheetItem } from '../ds'
import { t } from '../i18n'
import { useLongPress } from '../shared/hooks/useLongPress'
import { ago } from '../shell/ago'
import { pageExcerpt } from '../shell/docNode'
import type { FileOps } from '../shell/Explorer'
import type { Page } from '../shell/model'
import { PageIcon } from '../shell/PageIcon'

function FolderTile({
  folder,
  kids,
  onOpen,
  onActions,
}: {
  folder: Page
  kids: number
  onOpen: () => void
  onActions: () => void
}) {
  const longPress = useLongPress(onActions)
  return (
    <div className="ios-folder-tile" data-testid="folder-tile" {...longPress}>
      <button type="button" className="ios-folder-tile-main" onClick={onOpen}>
        <span className="ios-folder-tile-ic">
          <PageIcon page={folder} standardFolderIcon />
        </span>
        <b dir={folder.titleDir ?? 'auto'}>{folder.title || t('Untitled folder')}</b>
        <small>{kids === 0 ? t('Empty') : t('{n} items', { n: kids })}</small>
      </button>
      <button type="button" className="ios-folder-tile-more" aria-label={t('Page actions')} onClick={onActions}>
        <Icon name="more-horizontal" size={16} />
      </button>
    </div>
  )
}

export function MobileFilesScreen({
  pages,
  initialFolder = '',
  initialShowAll = false,
  initialQuery = '',
  ops,
  onOpen,
  onNavigateFolder,
  onStateChange,
  onToast,
}: {
  pages: Page[]
  initialFolder?: string
  initialShowAll?: boolean
  initialQuery?: string
  ops: FileOps
  onOpen: (id: string) => void
  onNavigateFolder?: (folderId: string) => void
  onStateChange?: (state: { folderId: string; showAll: boolean; query: string }) => void
  onToast?: (msg: string, undo?: () => void) => void
}) {
  const [folderId, setFolderId] = useState(initialFolder)
  const [showAll, setShowAll] = useState(initialShowAll)
  const [query, setQuery] = useState(initialQuery)
  const [addSheet, setAddSheet] = useState(false)
  const [newFolderOpen, setNewFolderOpen] = useState(false)
  const [actionPage, setActionPage] = useState<Page | null>(null)
  const [renameTarget, setRenameTarget] = useState<Page | null>(null)
  const [trashTarget, setTrashTarget] = useState<Page | null>(null)
  const [moveTarget, setMoveTarget] = useState<Page | null>(null)
  const [copyMode, setCopyMode] = useState(false)
  const [moveQuery, setMoveQuery] = useState('')

  useEffect(() => {
    setFolderId(initialFolder)
  }, [initialFolder])

  useEffect(() => {
    onStateChange?.({ folderId, showAll, query })
  }, [folderId, showAll, query, onStateChange])

  const selectFolder = (nextId: string) => {
    setShowAll(false)
    setQuery('')
    if (onNavigateFolder) onNavigateFolder(nextId)
    else setFolderId(nextId)
  }

  const byId = useMemo(() => new Map(pages.map(p => [p.id, p])), [pages])
  const childrenCount = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of pages) {
      const parent = p.parentId ?? ''
      map.set(parent, (map.get(parent) ?? 0) + 1)
    }
    return map
  }, [pages])

  const stack = useMemo(() => {
    const out: Page[] = []
    const seen = new Set<string>()
    for (let cur = folderId ? byId.get(folderId) : undefined; cur && !seen.has(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
      seen.add(cur.id)
      out.unshift(cur)
    }
    return out
  }, [byId, folderId])

  const currentParent = stack.at(-1)?.id ?? ''
  const q = query.trim().toLocaleLowerCase()
  const filtered = useMemo(() => {
    const base = q
      ? pages.filter(p => (p.title || '').toLocaleLowerCase().includes(q) || pageExcerpt(p.content, 100).toLocaleLowerCase().includes(q))
      : showAll
        ? pages
        : pages.filter(p => {
          const parent = p.parentId && byId.has(p.parentId) ? p.parentId : ''
          return parent === currentParent
        })
    return [...base].sort((a, b) => (b.updatedAt - a.updatedAt) || a.id.localeCompare(b.id))
  }, [pages, q, showAll, currentParent, byId])

  const folders = filtered.filter(p => p.kind === 'folder')
  const docs = filtered.filter(p => p.kind !== 'folder')

  const openNode = (p: Page) => {
    if (p.kind === 'folder') {
      selectFolder(p.id)
    } else {
      onOpen(p.id)
    }
  }

  const trashPage = (p: Page) => {
    ops.remove(p.id)
    if (p.id === folderId) selectFolder(p.parentId ?? '')
    onToast?.(t('Moved to trash'), () => ops.restore(p.id))
  }

  const moveDestinations = useMemo(() => {
    if (!moveTarget) return []
    const isDescendant = (candidateId: string) => {
      for (let cur: string | null | undefined = candidateId; cur; cur = byId.get(cur)?.parentId) {
        if (cur === moveTarget.id) return true
      }
      return false
    }
    const mq = moveQuery.trim().toLocaleLowerCase()
    return pages.filter(p =>
      p.id !== moveTarget.id &&
      !isDescendant(p.id) &&
      (p.kind === 'folder' || (childrenCount.get(p.id) ?? 0) > 0) &&
      (!mq || (p.title || '').toLocaleLowerCase().includes(mq)),
    )
  }, [moveTarget, pages, byId, childrenCount, moveQuery])

  const actionItems: MobileSheetItem[] = actionPage ? [
    ...(actionPage.kind === 'folder' ? [{
      id: 'new-inside',
      label: t('New subpage'),
      icon: 'plus',
      onSelect: () => { void ops.create(actionPage.id, 'page').then(created => onOpen(created.id)) },
    }] : []),
    { id: 'rename', label: t('Rename'), icon: 'pencil', onSelect: () => setRenameTarget(actionPage) },
    {
      id: 'move',
      label: t('Move or copy to…'),
      icon: 'folder',
      onSelect: () => { setCopyMode(false); setMoveQuery(''); setMoveTarget(actionPage) },
    },
    { id: 'delete', label: t('Delete'), icon: 'trash', danger: true, onSelect: () => setTrashTarget(actionPage) },
  ] : []

  const renderDocRow = (p: Page) => {
    const excerpt = pageExcerpt(p.content, 90)
    const kids = childrenCount.get(p.id) ?? 0
    return (
      <SwipeDeleteRow
        key={p.id}
        onDelete={() => trashPage(p)}
        onLongPress={() => setActionPage(p)}
      >
        <div className="fx-item ios-file-row">
          <button type="button" className="ios-file-row-main" onClick={() => openNode(p)}>
            <span className="ios-page-row-ic">
              <PageIcon page={p} standardFolderIcon />
            </span>
            <span className="ios-page-row-body">
              <span className="fx-t ios-page-row-title" dir={p.titleDir ?? 'auto'}>
                {p.title || (p.kind === 'folder' ? t('Untitled folder') : t('Untitled'))}
              </span>
              <small className="ios-page-row-meta" dir={excerpt ? (p.excerptDir ?? 'auto') : undefined}>
                {excerpt || ago(p.updatedAt)}
              </small>
            </span>
            {kids > 0 && <span className="ios-file-kids">{kids}</span>}
          </button>
          <button
            type="button"
            className="ios-page-row-more"
            aria-label={t('Page actions')}
            onClick={() => setActionPage(p)}
          >
            <Icon name="more-horizontal" size={16} />
          </button>
        </div>
      </SwipeDeleteRow>
    )
  }

  return (
    <div className="ios-files-screen">
      <header className="fx-bar ios-files-header">
        <div className="ios-files-title">
          {stack.length > 0 && (
            <button
              type="button"
              className="ios-ds-icon-btn"
              aria-label={t('Back')}
              onClick={() => selectFolder(stack.length > 1 ? stack[stack.length - 2]!.id : '')}
            >
              <Icon name="chevron-left" size={18} className="ds-flip" />
            </button>
          )}
          <h1 dir="auto">{stack.at(-1)?.title || t('Files')}</h1>
        </div>
        <button type="button" className="ios-files-add-btn" aria-label={t('Create')} onClick={() => setAddSheet(true)}>
          <Icon name="plus" size={17} />
        </button>
      </header>

      <div className="fx-path ios-files-crumbs" aria-label={t('Path')}>
        <button type="button" className={!currentParent ? 'is-current' : ''} onClick={() => selectFolder('')}>
          <Icon name="folder" size={13} />
          <span>{t('Files')}</span>
        </button>
        {stack.map((node, i) => (
          <span key={node.id} className="ios-files-crumb-seg">
            <Icon name="chevron-right" size={12} className="ds-flip" />
            <button type="button" className={i === stack.length - 1 ? 'is-current' : ''} onClick={() => selectFolder(node.id)}>
              {node.title || t('Untitled folder')}
            </button>
          </span>
        ))}
      </div>

      <div className="ios-seg-tabs" role="tablist" aria-label={t('View')}>
        <button type="button" role="tab" aria-selected={!showAll} className={!showAll ? 'is-active' : ''} onClick={() => setShowAll(false)}>
          {t('Browse')}
        </button>
        <button type="button" role="tab" aria-selected={showAll} className={showAll ? 'is-active' : ''} onClick={() => setShowAll(true)}>
          {t('All')} ({pages.length})
        </button>
      </div>

      <div className="ios-search-box">
        <Icon name="search" size={16} />
        <input type="search" dir="auto" enterKeyHint="search" value={query} placeholder={t('Search…')} aria-label={t('Search…')} onChange={e => setQuery(e.target.value)} />
        {query && <button type="button" className="ios-search-clear" aria-label={t('Clear')} onClick={() => setQuery('')}><Icon name="x" size={14} /></button>}
      </div>

      {filtered.length === 0 ? (
        <div className="ios-empty-card">
          <span className="ios-empty-ic"><Icon name="folder" size={26} /></span>
          <b>{q ? t('No matching pages') : t('Nothing here yet')}</b>
          <p>{t('Manage pages and folders')}</p>
        </div>
      ) : !showAll && !q ? (
        <>
          {folders.length > 0 && (
            <section className="ios-files-section">
              <div className="fx-head ios-files-sec-head">{t('Folders')}</div>
              <div className="ios-folders-grid">
                {folders.map(folder => (
                  <FolderTile
                    key={folder.id}
                    folder={folder}
                    kids={childrenCount.get(folder.id) ?? 0}
                    onOpen={() => openNode(folder)}
                    onActions={() => setActionPage(folder)}
                  />
                ))}
              </div>
            </section>
          )}
          {docs.length > 0 && (
            <section className="ios-files-section" onTouchStart={() => { if (document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'search') document.activeElement.blur() }}>
              <div className="fx-head ios-files-sec-head">{t('Pages')}</div>
              <div className="ios-grouped-card">{docs.map(renderDocRow)}</div>
            </section>
          )}
        </>
      ) : (
        <section className="ios-files-section" onTouchStart={() => { if (document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'search') document.activeElement.blur() }}>
          <div className="fx-head ios-files-sec-head">{t('Pages')}</div>
          <div className="ios-grouped-card">{filtered.map(renderDocRow)}</div>
        </section>
      )}

      <MobileSheet open={addSheet} title={t('Create')} onClose={() => setAddSheet(false)}>
        <MobileSheetList
          items={[
            { id: 'folder', label: t('New folder'), icon: 'folder-plus', onSelect: () => setNewFolderOpen(true) },
            { id: 'page', label: t('New page'), icon: 'file', onSelect: () => { void ops.create(showAll ? '' : currentParent, 'page').then(p => onOpen(p.id)) } },
          ]}
          onAfterSelect={() => setAddSheet(false)}
        />
      </MobileSheet>

      <MobilePromptSheet
        open={newFolderOpen}
        title={t('New folder')}
        placeholder={t('Folder name')}
        confirmLabel={t('Create')}
        onSubmit={name => { void ops.create(showAll ? '' : currentParent, 'folder').then(p => ops.rename(p.id, name)) }}
        onClose={() => setNewFolderOpen(false)}
      />

      <MobileSheet open={!!actionPage} title={actionPage?.title || t('Untitled')} onClose={() => setActionPage(null)}>
        <MobileSheetList items={actionItems} onAfterSelect={() => setActionPage(null)} />
      </MobileSheet>

      <MobilePromptSheet
        open={!!renameTarget}
        title={t('Rename')}
        placeholder={t('Title')}
        confirmLabel={t('Save')}
        initialValue={renameTarget?.title ?? ''}
        onSubmit={next => { if (renameTarget) ops.rename(renameTarget.id, next) }}
        onClose={() => setRenameTarget(null)}
      />

      <MobileConfirmSheet
        open={!!trashTarget}
        title={t('Move to trash?')}
        message={t('“{title}” will be moved to trash.', { title: trashTarget?.title || t('Untitled') })}
        confirmLabel={t('Delete')}
        onConfirm={() => { if (trashTarget) trashPage(trashTarget) }}
        onClose={() => setTrashTarget(null)}
      />

      <MobileSheet open={!!moveTarget} title={t('Move & organize')} onClose={() => setMoveTarget(null)}>
        {moveTarget && (
          <div className="ios-move-sheet">
            <div className="ios-seg-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={!copyMode} className={!copyMode ? 'is-active' : ''} onClick={() => setCopyMode(false)}>{t('Move')}</button>
              <button type="button" role="tab" aria-selected={copyMode} className={copyMode ? 'is-active' : ''} onClick={() => setCopyMode(true)}>{t('Copy')}</button>
            </div>
            <div className="ios-search-box">
              <Icon name="search" size={16} />
              <input type="search" dir="auto" value={moveQuery} placeholder={t('Search…')} onChange={e => setMoveQuery(e.target.value)} />
            </div>
            <MobileSheetList
              items={[
                {
                  id: 'root-dest',
                  label: copyMode ? t('Copy here') : t('Move here'),
                  subtitle: t('Root'),
                  icon: 'folder',
                  onSelect: () => {
                    if (copyMode) void ops.duplicate(moveTarget.id, '')
                    else ops.move(moveTarget.id, '', null)
                    setMoveTarget(null)
                  },
                },
                ...moveDestinations.slice(0, 30).map(dest => ({
                  id: dest.id,
                  label: dest.title || t('Untitled'),
                  icon: dest.kind === 'folder' ? 'folder' : 'file',
                  onSelect: () => {
                    if (copyMode) void ops.duplicate(moveTarget.id, dest.id)
                    else ops.move(moveTarget.id, dest.id, null)
                    setMoveTarget(null)
                  },
                })),
              ]}
            />
          </div>
        )}
      </MobileSheet>
    </div>
  )
}
