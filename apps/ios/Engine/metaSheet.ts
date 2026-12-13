import { setPageMeta } from '@nevis/core'
import { insertPageLink } from '@nevis/editor'
import { DS_ICONS, ICON_GROUPS } from '../../web/src/ds/iconData'
import { GLYPHS, ICON_PREFIX, isGlyph, parseIcon } from '../../web/src/ds/iconSet'
import { COVER_SCENES } from '../../web/src/ds/scenery'
import { t } from '../../web/src/i18n'
import type { SyncRuntime } from '../../web/src/runtime'
import type { OpenPageState, PageEntity } from './types'

export const COVERS = [
  { id: 'ds-lilac', label: 'Lilac', css: 'linear-gradient(120deg, #e7d6f7, #bcd7f7 55%, #c8f0e4)' },
  { id: 'ds-periwinkle', label: 'Periwinkle', css: 'linear-gradient(120deg, #d9e6ff, #e4d9ff)' },
  { id: 'ds-mint', label: 'Mint', css: 'linear-gradient(120deg, #cdeee8, #dff3c9)' },
  { id: 'ds-peach', label: 'Peach', css: 'linear-gradient(120deg, #ffe3c7, #ffd3dc)' },
  { id: 'ds-rose', label: 'Rose', css: 'linear-gradient(120deg, #ffd9e2, #ffe9cf)' },
  { id: 'ds-sage', label: 'Sage', css: 'linear-gradient(120deg, #cfe3d4, #e6efd2)' },
  { id: 'ds-sand', label: 'Sand', css: 'linear-gradient(120deg, #f1e5e3, #e6edf2)' },
  { id: 'ds-slate', label: 'Slate', css: 'linear-gradient(120deg, #d9e4ea, #b9c7d6)' },
  { id: 'ds-dusk', label: 'Dusk', css: 'linear-gradient(120deg, #3b3f6e, #6d7fa8)' },
  { id: 'ds-ink', label: 'Ink', css: 'linear-gradient(120deg, #2a2d4a, #0d0e14)' },
  ...COVER_SCENES,
]

const ICON_COLORS = ['#6a5cff', '#3b82f6', '#06b6d4', '#10b981', '#84cc16', '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#64748b']
const ORDERED_ICON_GROUPS = [...ICON_GROUPS.filter(g => g.id === 'subjects'), ...ICON_GROUPS.filter(g => g.id !== 'subjects')]

export function coverCss(raw: unknown): string {
  if (!raw) return ''
  try {
    const c = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { kind?: string; id?: string } | null
    if (c?.kind === 'gradient' || c?.kind === 'scene') return COVERS.find(x => x.id === c.id)?.css ?? ''
  } catch {}
  return ''
}

export function renderIconMarkup(icon: string | undefined, size = 24): string {
  if (!icon || !isGlyph(icon)) return ''
  const { name, color } = parseIcon(icon)
  if (!name) return ''
  const g = DS_ICONS[name] ?? GLYPHS[name]
  if (!g) return ''
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color || 'currentColor'}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${g[1]}</svg>`
}

export function closeMetaSheet(): void {
  document.getElementById('meta-sheet')?.remove()
}

export interface MetaSheetDeps {
  getPage: () => OpenPageState | null
  getById: (id: string | undefined) => PageEntity | undefined
  getPages: () => PageEntity[]
  isLocked: () => boolean
  getRuntime: () => SyncRuntime
  refreshList: () => Promise<unknown>
}

export function createMetaSheetController({ getPage, getById, getPages, isLocked, getRuntime, refreshList }: MetaSheetDeps) {
  function renderPageMeta(): void {
    const p = getPage()
    const row = p ? getById(p.id) : undefined
    const coverEl = document.getElementById('cover') as HTMLElement | null
    const coverBtn = document.getElementById('cover-edit') as HTMLButtonElement | null
    const iconBtn = document.getElementById('page-icon') as HTMLButtonElement | null
    const actionsEl = document.getElementById('pg-actions') as HTMLElement | null
    const addIconBtn = document.getElementById('add-icon') as HTMLButtonElement | null
    const addCoverBtn = document.getElementById('add-cover') as HTMLButtonElement | null
    if (!coverEl || !coverBtn || !iconBtn || !actionsEl || !addIconBtn || !addCoverBtn) return
    if (!row) {
      coverEl.hidden = iconBtn.hidden = actionsEl.hidden = true
      return
    }
    const canEdit = !!p?.editing && !isLocked()
    const css = coverCss(row.cover)
    coverEl.hidden = !css
    coverEl.style.background = css || ''
    coverBtn.hidden = !canEdit || !css
    coverBtn.textContent = t('Change cover')
    coverBtn.onclick = () => openMetaSheet('cover')

    const svg = renderIconMarkup(row.icon, 24)
    iconBtn.hidden = !row.icon
    if (svg) iconBtn.innerHTML = svg
    else iconBtn.textContent = row.icon || ''
    iconBtn.onclick = () => { if (canEdit) openMetaSheet('icon') }

    addIconBtn.textContent = '+ ' + t('Add icon')
    addCoverBtn.textContent = '+ ' + t('Add cover')
    addIconBtn.hidden = !!row.icon
    addCoverBtn.hidden = !!css
    addIconBtn.onclick = () => openMetaSheet('icon')
    addCoverBtn.onclick = () => openMetaSheet('cover')
    actionsEl.hidden = !canEdit || (!!row.icon && !!css)
  }

  async function applyPageMeta(patch: { icon?: string; cover?: string | null }, close = true): Promise<void> {
    const p = getPage()
    if (!p || isLocked()) return
    const rt = getRuntime()
    await setPageMeta(rt.client, p.id, patch)
    rt.written({ ents: [p.id] })
    await refreshList()
    renderPageMeta()
    if (close) closeMetaSheet()
  }

  function openMetaSheet(kind: 'icon' | 'cover' | 'link', linkRange: { from: number; to: number } | null = null): void {
    closeMetaSheet()
    const p = getPage()
    if (!p?.editing || isLocked()) return
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    const sheet = document.createElement('section')
    sheet.id = 'meta-sheet'
    sheet.className = 'meta-sheet'
    const head = document.createElement('header')
    head.className = 'meta-sheet-head'
    const titleSpan = document.createElement('span')
    titleSpan.textContent = kind === 'icon' ? t('Add icon') : kind === 'link' ? t('Link to page') : t('Add cover')
    const btns = document.createElement('div')
    btns.style.display = 'flex'
    btns.style.gap = '6px'
    const row = getById(p.id)
    if ((kind === 'icon' && row?.icon) || (kind === 'cover' && coverCss(row?.cover))) {
      const rm = document.createElement('button')
      rm.type = 'button'
      rm.textContent = t('Remove')
      rm.onclick = () => void applyPageMeta(kind === 'icon' ? { icon: '' } : { cover: null })
      btns.append(rm)
    }
    const cl = document.createElement('button')
    cl.type = 'button'
    cl.textContent = t('Close')
    cl.onclick = closeMetaSheet
    btns.append(cl)
    head.append(titleSpan, btns)
    sheet.append(head)

    if (kind === 'icon') {
      const cur = row?.icon && isGlyph(row.icon) ? parseIcon(row.icon) : null
      const currentName = cur?.name
      const search = document.createElement('input')
      search.className = 'meta-search'
      search.dir = 'auto'
      search.placeholder = t('Search icons…')
      const scroll = document.createElement('div')
      scroll.className = 'meta-icon-scroll'

      const openColorVariantPopup = (iconName: string, svgBody: string) => {
        sheet.querySelector('.meta-color-pop')?.remove()
        const pop = document.createElement('div')
        pop.className = 'meta-color-pop'
        pop.setAttribute('role', 'dialog')
        for (const c of [undefined, ...ICON_COLORS]) {
          const btn = document.createElement('button')
          btn.type = 'button'
          btn.className = 'meta-color-choice'
          btn.setAttribute('aria-label', c || t('Automatic'))
          btn.style.color = c || 'var(--ds-accent)'
          btn.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${svgBody}</svg>`
          btn.onclick = () => void applyPageMeta({ icon: ICON_PREFIX + iconName + (c ? '@' + c : '') }, true)
          pop.append(btn)
        }
        sheet.append(pop)
      }

      const paintGroups = () => {
        const q = search.value.trim().toLowerCase()
        scroll.replaceChildren()
        let count = 0
        for (const g of ORDERED_ICON_GROUPS) {
          const names = Object.keys(g.icons).filter(n => {
            const entry = g.icons[n]
            return entry ? (!q || n.includes(q) || entry[0].includes(q)) : false
          })
          if (!names.length) continue
          count += names.length
          const label = document.createElement('h4')
          label.className = 'meta-group-title'
          label.textContent = t(g.label)
          const grid = document.createElement('div')
          grid.className = 'meta-grid-icon'
          for (const n of names) {
            const entry = g.icons[n]
            if (!entry) continue
            const b = document.createElement('button')
            b.type = 'button'
            b.className = 'meta-icon-btn'
            b.setAttribute('aria-label', n)
            b.setAttribute('aria-pressed', String(currentName === n))
            b.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${entry[1]}</svg>`
            b.onclick = () => openColorVariantPopup(n, entry[1])
            grid.append(b)
          }
          scroll.append(label, grid)
        }
        if (!count) {
          const empty = document.createElement('p')
          empty.style.color = 'var(--ds-text-2)'
          empty.style.fontSize = '13px'
          empty.textContent = t('No icon found')
          scroll.append(empty)
        }
      }
      search.oninput = paintGroups
      paintGroups()
      sheet.append(search, scroll)
    } else if (kind === 'link') {
      const scroll = document.createElement('div')
      scroll.className = 'meta-icon-scroll'
      const others = getPages().filter(item => item.id !== p.id)
      if (!others.length) {
        const empty = document.createElement('p')
        empty.style.cssText = 'color:var(--ds-text-2);font-size:13px;margin:8px 4px'
        empty.textContent = document.documentElement.lang === 'fa' ? 'صفحه دیگری برای پیوند وجود ندارد.' : 'No other pages to link.'
        scroll.append(empty)
      } else {
        for (const item of others) {
          const rowBtn = document.createElement('button')
          rowBtn.type = 'button'
          rowBtn.className = 'command-row'
          rowBtn.textContent = item.title || t('Untitled')
          rowBtn.onclick = () => {
            if (linkRange && p?.editor) {
              const chain = p.editor.chain().focus()
              if (linkRange.to > linkRange.from) chain.deleteRange(linkRange)
              else chain.setTextSelection(linkRange.from)
              chain.run()
              insertPageLink(p.editor, item.id, item.title || t('Untitled'))
            }
            closeMetaSheet()
          }
          scroll.append(rowBtn)
        }
      }
      sheet.append(scroll)
    } else {
      const grid = document.createElement('div')
      grid.className = 'meta-grid-cover'
      for (const c of COVERS) {
        const b = document.createElement('button')
        b.type = 'button'
        b.style.background = c.css
        b.textContent = t(c.label)
        b.onclick = () => void applyPageMeta({ cover: JSON.stringify({ kind: 'gradient', id: c.id }) })
        grid.append(b)
      }
      sheet.append(grid)
    }
    document.body.append(sheet)
  }

  return { renderPageMeta, openMetaSheet }
}
