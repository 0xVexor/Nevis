import { setPageMeta } from '@nevis/core'
import { insertPageLink } from '@nevis/editor'
import {
  EMOJI_GROUPS,
  PAGE_ICON_COLORS,
  PAGE_ICON_GROUPS,
  formatPageIcon,
  matchesIconQuery,
  readRecentIcons,
  recordRecentIcon,
} from '../../web/src/ds/iconCatalog'
import { DS_ICONS } from '../../web/src/ds/iconData'
import { GLYPHS, isGlyph, parseIcon } from '../../web/src/ds/iconSetData'
import { t } from '../../web/src/i18n'
import type { SyncRuntime } from '../../web/src/runtime'
import {
  COVER_GALLERY_GROUPS,
  COVER_GALLERY_PRESETS,
  CUSTOM_COVER_SWATCHES,
  CUSTOM_GRADIENT_PRESETS,
  coverObjectPosition,
  formatCustomGradient,
  normalizeCoverPos,
  parseCustomGradient,
  parseStoredCover,
  resolveCoverGradient,
  serializeStoredCover,
  softGradient,
  type CoverGalleryGroup,
} from '../../web/src/shell/coverCatalog'
import { validateAndDecodeCoverImage } from '../../web/src/shell/coverFiles'
import type { Cover, CoverPosition } from '../../web/src/shell/model'
import type { OpenPageState, PageEntity } from './types'

const CHECK_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'
const CLOSE_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>'
const SEARCH_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>'
const TRASH_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>'
const UPLOAD_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>'
const IMAGE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m21 16-5-5-9 9"/></svg>'
const MOVE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4M7 8l-4 4 4 4M17 8l4 4-4 4"/></svg>'
const SPARKLES_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>'

let activeCloseHook: (() => void) | null = null
let activeCoverBlobRelease: (() => void) | null = null
let activeCoverFileId = ''
let activeCoverLoadGen = 0
let activeCoverBroken = false

export function renderIconMarkup(icon: string | undefined, size = 24): string {
  if (!icon || !isGlyph(icon)) return ''
  const { name, color } = parseIcon(icon)
  if (!name) return ''
  const g = DS_ICONS[name] ?? GLYPHS[name]
  if (!g) return ''
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color || 'currentColor'}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${g[1]}</svg>`
}

export function closeMetaSheet(): void {
  document.getElementById('meta-sheet-backdrop')?.remove()
  document.getElementById('meta-sheet')?.remove()
  const hook = activeCloseHook
  activeCloseHook = null
  hook?.()
}

export interface MetaSheetDeps {
  getPage: () => OpenPageState | null
  getById: (id: string | undefined) => PageEntity | undefined
  getPages: () => PageEntity[]
  isLocked: () => boolean
  getRuntime: () => SyncRuntime
  refreshList: () => Promise<unknown>
  onBeforeOpenPicker?: () => void
}

export function createMetaSheetController({
  getPage,
  getById,
  getPages,
  isLocked,
  getRuntime,
  refreshList,
  onBeforeOpenPicker,
}: MetaSheetDeps) {
  let savedScrollTop = 0
  let savedSelection: { from: number; to: number } | null = null
  let repositioning = false
  let draftPos: CoverPosition = { x: 0.5, y: 0.5 }
  let metaWriteGen = 0
  let uploadGen = 0
  let setCoverUploadError: ((msg: string) => void) | null = null

  function dismissKeyboard(): void {
    const p = getPage()
    const mainEl = document.querySelector('main')
    savedScrollTop = mainEl ? mainEl.scrollTop : 0
    if (p?.editor && !p.editor.isDestroyed) {
      savedSelection = { from: p.editor.state.selection.from, to: p.editor.state.selection.to }
      p.editor.commands.blur()
      ;(p.editor.view.dom as HTMLElement).blur()
    }
    const title = document.getElementById('title')
    title?.blur()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    onBeforeOpenPicker?.()
    window.webkit?.messageHandlers?.dismissKeyboard?.postMessage({})
  }

  function restoreAfterSheet(): void {
    const p = getPage()
    if (savedSelection && p?.editor && !p.editor.isDestroyed) {
      try {
        const max = p.editor.state.doc.content.size
        const from = Math.max(0, Math.min(savedSelection.from, max))
        const to = Math.max(0, Math.min(savedSelection.to, max))
        p.editor.commands.setTextSelection({ from, to })
      } catch {}
    }
    savedSelection = null
    const mainEl = document.querySelector('main')
    if (mainEl) {
      const targetTop = savedScrollTop
      requestAnimationFrame(() => {
        if (Math.abs(mainEl.scrollTop - targetTop) > 4) mainEl.scrollTop = targetTop
      })
    }
  }

  async function applyPageMeta(patch: { icon?: string; cover?: string | null }, close = true): Promise<void> {
    const p = getPage()
    if (!p || isLocked()) return
    const gen = ++metaWriteGen
    const targetId = p.id
    const rt = getRuntime()
    await setPageMeta(rt.client, targetId, patch)
    rt.written({ ents: [targetId] })
    await refreshList()
    if (gen === metaWriteGen) renderPageMeta()
    if (close) closeMetaSheet()
  }

  function stopReposition(save: boolean): void {
    if (!repositioning) return
    const p = getPage()
    const row = p ? getById(p.id) : undefined
    const parsed = parseStoredCover(row?.cover)
    repositioning = false
    if (save && parsed?.kind === 'image') {
      const next: Cover = { kind: 'image', file: parsed.file, pos: normalizeCoverPos(draftPos) }
      void applyPageMeta({ cover: serializeStoredCover(next) }, false)
    } else {
      renderPageMeta()
    }
  }

  function startReposition(cover: Cover): void {
    if (cover.kind !== 'image') return
    dismissKeyboard()
    closeMetaSheet()
    repositioning = true
    draftPos = normalizeCoverPos(cover.pos)
    renderPageMeta()
  }

  function renderPageMeta(): void {
    const p = getPage()
    const row = p ? getById(p.id) : undefined
    const mainEl = document.querySelector('main')
    const coverEl = document.getElementById('cover') as HTMLElement | null
    const coverBtn = document.getElementById('cover-edit') as HTMLButtonElement | null
    const iconBtn = document.getElementById('page-icon') as HTMLButtonElement | null
    const actionsEl = document.getElementById('pg-actions') as HTMLElement | null
    const addIconBtn = document.getElementById('add-icon') as HTMLButtonElement | null
    const addCoverBtn = document.getElementById('add-cover') as HTMLButtonElement | null
    if (!coverEl || !coverBtn || !iconBtn || !actionsEl || !addIconBtn || !addCoverBtn) return
    if (!row) {
      coverEl.hidden = iconBtn.hidden = actionsEl.hidden = true
      mainEl?.classList.remove('has-cover', 'has-icon')
      activeCoverBlobRelease?.()
      activeCoverBlobRelease = null
      activeCoverFileId = ''
      activeCoverBroken = false
      return
    }

    const canEdit = !!p?.editing && !isLocked()
    const parsedCover = parseStoredCover(row.cover)
    const hasCover = Boolean(parsedCover)
    const hasIcon = Boolean(row.icon)
    if (!canEdit || parsedCover?.kind !== 'image') repositioning = false

    mainEl?.classList.toggle('has-cover', hasCover)
    mainEl?.classList.toggle('has-icon', hasIcon)

    coverEl.hidden = !hasCover
    coverEl.classList.toggle('is-repositioning', repositioning)
    coverEl.querySelector('.cover-reposition-bar')?.remove()
    coverEl.querySelector('.cover-missing-note')?.remove()

    if (!parsedCover) {
      coverEl.style.background = ''
      coverEl.querySelector('img.cover-img')?.remove()
      activeCoverBlobRelease?.()
      activeCoverBlobRelease = null
      activeCoverFileId = ''
      activeCoverBroken = false
    } else if (parsedCover.kind === 'gradient') {
      coverEl.querySelector('img.cover-img')?.remove()
      activeCoverBlobRelease?.()
      activeCoverBlobRelease = null
      activeCoverFileId = ''
      activeCoverBroken = false
      coverEl.style.background = resolveCoverGradient(parsedCover.id).css
    } else {
      coverEl.style.background = ''
      const activePos = repositioning ? draftPos : normalizeCoverPos(parsedCover.pos)
      if (activeCoverFileId !== parsedCover.file) {
        activeCoverFileId = parsedCover.file
        activeCoverBroken = false
        const loadGen = ++activeCoverLoadGen
        let img = coverEl.querySelector<HTMLImageElement>('img.cover-img')
        if (!img) {
          img = document.createElement('img')
          img.className = 'cover-img'
          img.alt = ''
          img.draggable = false
          coverEl.prepend(img)
        }
        img.style.objectPosition = coverObjectPosition(activePos)
        const showBrokenNote = (message: string) => {
          activeCoverBroken = true
          repositioning = false
          img?.remove()
          coverEl.querySelector('.cover-missing-note')?.remove()
          const note = document.createElement('div')
          note.className = 'cover-missing-note'
          note.textContent = message
          coverEl.prepend(note)
        }
        const rt = getRuntime()
        void rt.attachments.open(parsedCover.file, '').then(blob => {
          if (loadGen !== activeCoverLoadGen) return
          activeCoverBlobRelease?.()
          activeCoverBlobRelease = null
          if (!blob) {
            showBrokenNote(t('Cover image unavailable offline'))
            return
          }
          const url = URL.createObjectURL(blob)
          activeCoverBlobRelease = () => URL.revokeObjectURL(url)
          if (img && img.isConnected) {
            img.onerror = () => {
              if (loadGen === activeCoverLoadGen) showBrokenNote(t("Cover image couldn't be loaded"))
            }
            img.onload = () => {
              if (loadGen === activeCoverLoadGen && (!img!.complete || img!.naturalWidth <= 0 || img!.naturalHeight <= 0)) {
                showBrokenNote(t("Cover image couldn't be loaded"))
              }
            }
            img.src = url
          }
        })
      } else if (activeCoverBroken) {
        coverEl.querySelector('img.cover-img')?.remove()
        const note = document.createElement('div')
        note.className = 'cover-missing-note'
        note.textContent = t("Cover image couldn't be loaded")
        coverEl.prepend(note)
      } else {
        const img = coverEl.querySelector<HTMLImageElement>('img.cover-img')
        if (img) img.style.objectPosition = coverObjectPosition(activePos)
      }
    }

    if (repositioning && parsedCover?.kind === 'image') {
      coverBtn.hidden = true
      const bar = document.createElement('div')
      bar.className = 'cover-reposition-bar'
      const hint = document.createElement('span')
      hint.className = 'cover-reposition-hint'
      hint.innerHTML = `${MOVE_SVG}<span>${t('Drag to reposition')}</span>`
      const acts = document.createElement('div')
      acts.className = 'cover-reposition-acts'
      const cancelBtn = document.createElement('button')
      cancelBtn.type = 'button'
      cancelBtn.className = 'cover-glass-btn'
      cancelBtn.textContent = t('Cancel')
      cancelBtn.onclick = () => stopReposition(false)
      const saveBtn = document.createElement('button')
      saveBtn.type = 'button'
      saveBtn.className = 'cover-glass-btn is-primary'
      saveBtn.textContent = t('Save')
      saveBtn.onclick = () => stopReposition(true)
      acts.append(cancelBtn, saveBtn)
      bar.append(hint, acts)
      coverEl.append(bar)

      let drag: { id: number; sx: number; sy: number; ox: number; oy: number } | null = null
      coverEl.onpointerdown = e => {
        if (!repositioning || (e.target as HTMLElement)?.closest('button')) return
        e.preventDefault()
        e.stopPropagation()
        coverEl.setPointerCapture(e.pointerId)
        drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: draftPos.x, oy: draftPos.y }
      }
      coverEl.onpointermove = e => {
        if (!drag || drag.id !== e.pointerId) return
        e.preventDefault()
        e.stopPropagation()
        const r = coverEl.getBoundingClientRect()
        const nx = Math.max(0, Math.min(1, drag.ox - (e.clientX - drag.sx) / Math.max(120, r.width)))
        const ny = Math.max(0, Math.min(1, drag.oy - (e.clientY - drag.sy) / Math.max(80, r.height)))
        draftPos = { x: Math.round(nx * 1000) / 1000, y: Math.round(ny * 1000) / 1000 }
        const img = coverEl.querySelector<HTMLImageElement>('img.cover-img')
        if (img) img.style.objectPosition = coverObjectPosition(draftPos)
      }
      coverEl.onpointerup = coverEl.onpointercancel = e => {
        if (!drag || drag.id !== e.pointerId) return
        drag = null
        if (coverEl.hasPointerCapture(e.pointerId)) coverEl.releasePointerCapture(e.pointerId)
      }
    } else {
      coverEl.onpointerdown = coverEl.onpointermove = coverEl.onpointerup = coverEl.onpointercancel = null
      coverBtn.hidden = !canEdit || !hasCover
      coverBtn.innerHTML = `${IMAGE_SVG}<span>${t('Cover')}</span>`
      coverBtn.onclick = () => openCoverActionsSheet(parsedCover!)
    }

    const iconSize = hasCover ? 34 : 26
    const svg = renderIconMarkup(row.icon, iconSize)
    const explicitColor = row.icon && isGlyph(row.icon) ? parseIcon(row.icon).color : undefined
    iconBtn.hidden = !hasIcon
    if (explicitColor) iconBtn.style.setProperty('--icon-tone', explicitColor)
    else iconBtn.style.removeProperty('--icon-tone')
    if (svg) iconBtn.innerHTML = svg
    else iconBtn.textContent = row.icon || ''
    iconBtn.onclick = () => { if (canEdit) openMetaSheet('icon') }

    addIconBtn.innerHTML = `${SPARKLES_SVG}<span>${t('Add icon')}</span>`
    addCoverBtn.innerHTML = `${IMAGE_SVG}<span>${t('Add cover')}</span>`
    addIconBtn.hidden = hasIcon
    addCoverBtn.hidden = hasCover
    addIconBtn.onclick = () => openMetaSheet('icon')
    addCoverBtn.onclick = () => openMetaSheet('cover')
    actionsEl.hidden = !canEdit || (hasIcon && hasCover)
  }

  function mountSheetShell(title: string, fixed = true): { sheet: HTMLElement; body: HTMLElement } {
    closeMetaSheet()
    dismissKeyboard()
    activeCloseHook = restoreAfterSheet

    const backdrop = document.createElement('div')
    backdrop.id = 'meta-sheet-backdrop'
    backdrop.className = 'meta-backdrop'
    backdrop.onclick = e => { if (e.target === backdrop) closeMetaSheet() }

    const sheet = document.createElement('section')
    sheet.id = 'meta-sheet'
    sheet.className = fixed ? 'meta-sheet meta-sheet--fixed' : 'meta-sheet'
    sheet.setAttribute('role', 'dialog')
    sheet.setAttribute('aria-modal', 'true')
    sheet.setAttribute('aria-label', title)
    sheet.onclick = e => e.stopPropagation()

    const handle = document.createElement('div')
    handle.className = 'meta-sheet-handle'
    handle.setAttribute('aria-hidden', 'true')

    const head = document.createElement('header')
    head.className = 'meta-sheet-head'
    const titleEl = document.createElement('h2')
    titleEl.textContent = title
    const cl = document.createElement('button')
    cl.type = 'button'
    cl.className = 'meta-sheet-close'
    cl.setAttribute('aria-label', t('Close'))
    cl.innerHTML = CLOSE_SVG
    cl.onclick = closeMetaSheet
    head.append(titleEl, cl)

    const body = document.createElement('div')
    body.className = 'meta-sheet-body'

    sheet.append(handle, head, body)
    backdrop.append(sheet)
    document.body.append(backdrop)
    return { sheet, body }
  }

  function openCoverActionsSheet(cover: Cover): void {
    const p = getPage()
    if (!p?.editing || isLocked()) return
    const { body } = mountSheetShell(t('Cover'), false)
    const group = document.createElement('div')
    group.className = 'meta-action-group'
    const addRow = (label: string, svg: string, onClick: () => void, danger = false) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'meta-action-row' + (danger ? ' is-danger' : '')
      btn.innerHTML = `<span class="meta-action-ic">${svg}</span><span>${label}</span>`
      btn.onclick = onClick
      group.append(btn)
    }
    addRow(t('Change cover'), IMAGE_SVG, () => openMetaSheet('cover'))
    if (cover.kind === 'image' && !activeCoverBroken) {
      addRow(t('Reposition'), MOVE_SVG, () => startReposition(cover))
    }
    addRow(t('Remove cover'), TRASH_SVG, () => void applyPageMeta({ cover: null }, true), true)
    body.append(group)
  }

  async function applyCoverImageDataUrl(dataUrl: string): Promise<boolean> {
    const p = getPage()
    if (!p || isLocked()) return false
    const targetId = p.id
    const gen = ++uploadGen
    try {
      const res = await fetch(dataUrl)
      const blob = await res.blob()
      const file = new File([blob], 'cover.jpg', { type: blob.type || 'image/jpeg' })
      await validateAndDecodeCoverImage(file)
      if (gen !== uploadGen || getPage()?.id !== targetId) return false
      const rt = getRuntime()
      const saved = await rt.attachments.add(file, file.name, file.type)
      if (gen !== uploadGen || getPage()?.id !== targetId) return false
      const next: Cover = { kind: 'image', file: saved.blob, pos: { x: 0.5, y: 0.5 } }
      await applyPageMeta({ cover: serializeStoredCover(next) }, true)
      return true
    } catch (err) {
      const msg = err instanceof Error && err.message ? t(err.message) : t('Could not upload image. Please try again.')
      setCoverUploadError?.(msg)
      return false
    }
  }

  function openMetaSheet(kind: 'icon' | 'cover' | 'link', linkRange: { from: number; to: number } | null = null): void {
    const p = getPage()
    if (!p?.editing || isLocked()) return
    const row = getById(p.id)
    const scope = getRuntime().ws

    if (kind === 'icon') {
      const { body } = mountSheetShell(t('Choose icon'), true)
      const existingIcon = row?.icon || ''
      const parsed = existingIcon && isGlyph(existingIcon) ? parseIcon(existingIcon) : null
      let tab: 'icons' | 'emoji' = existingIcon && !isGlyph(existingIcon) ? 'emoji' : 'icons'
      let category = 'all'
      let color: string | undefined = parsed?.color
      let query = ''

      const top = document.createElement('div')
      top.className = 'meta-picker-top'

      const seg = document.createElement('div')
      seg.className = 'meta-seg'
      const btnIcons = document.createElement('button')
      btnIcons.type = 'button'
      btnIcons.className = 'meta-seg-btn'
      btnIcons.textContent = t('Icons')
      const btnEmoji = document.createElement('button')
      btnEmoji.type = 'button'
      btnEmoji.className = 'meta-seg-btn'
      btnEmoji.textContent = t('Emoji')
      seg.append(btnIcons, btnEmoji)

      const searchRow = document.createElement('div')
      searchRow.className = 'meta-search-row'
      const searchWrap = document.createElement('div')
      searchWrap.className = 'meta-search-wrap'
      const searchIc = document.createElement('span')
      searchIc.className = 'meta-search-ic'
      searchIc.innerHTML = SEARCH_SVG
      const search = document.createElement('input')
      search.type = 'search'
      search.className = 'meta-search-input'
      search.dir = 'auto'
      const clearBtn = document.createElement('button')
      clearBtn.type = 'button'
      clearBtn.className = 'meta-search-clear'
      clearBtn.hidden = true
      clearBtn.innerHTML = CLOSE_SVG
      const doneKbBtn = document.createElement('button')
      doneKbBtn.type = 'button'
      doneKbBtn.className = 'meta-kb-done'
      doneKbBtn.hidden = true
      doneKbBtn.textContent = t('Done')
      doneKbBtn.onmousedown = e => e.preventDefault()
      doneKbBtn.onclick = () => {
        search.blur()
        window.webkit?.messageHandlers?.dismissKeyboard?.postMessage({})
      }
      search.onfocus = () => { doneKbBtn.hidden = false }
      search.onblur = () => { doneKbBtn.hidden = true }
      clearBtn.onmousedown = e => e.preventDefault()
      clearBtn.onclick = () => { query = ''; search.value = ''; clearBtn.hidden = true; paint() }
      search.oninput = () => { query = search.value.trim().toLowerCase(); clearBtn.hidden = !search.value; paint() }
      searchWrap.append(searchIc, search, clearBtn)
      searchRow.append(searchWrap, doneKbBtn)

      const chips = document.createElement('div')
      chips.className = 'meta-chips'

      top.append(seg, searchRow, chips)

      const scroll = document.createElement('div')
      scroll.className = 'meta-icon-scroll'
      scroll.ontouchstart = () => {
        if (document.activeElement === search) {
          search.blur()
          window.webkit?.messageHandlers?.dismissKeyboard?.postMessage({})
        }
      }

      const colorBar = document.createElement('div')
      colorBar.className = 'meta-color-bar'

      const foot = document.createElement('div')
      foot.className = 'meta-picker-foot'
      if (existingIcon) {
        const rm = document.createElement('button')
        rm.type = 'button'
        rm.className = 'meta-remove-btn'
        rm.innerHTML = `${TRASH_SVG}<span>${t('Remove icon')}</span>`
        rm.onclick = () => void applyPageMeta({ icon: '' }, true)
        foot.append(rm)
      }

      const paintColors = () => {
        colorBar.hidden = tab !== 'icons'
        if (tab !== 'icons') return
        colorBar.replaceChildren()
        const lbl = document.createElement('span')
        lbl.className = 'meta-color-label'
        lbl.textContent = t('Color')
        const rowEl = document.createElement('div')
        rowEl.className = 'meta-colors'

        const makeDot = (hex: string | undefined, label: string) => {
          const btn = document.createElement('button')
          btn.type = 'button'
          const selected = color === hex
          btn.className = 'meta-color-dot' + (!hex ? ' meta-color-dot--auto' : '') + (selected ? ' is-selected' : '')
          btn.setAttribute('aria-label', label)
          btn.setAttribute('aria-checked', String(selected))
          if (hex) btn.style.setProperty('--dot', hex)
          if (selected && hex) btn.innerHTML = CHECK_SVG
          else if (!hex) btn.innerHTML = '<span class="meta-color-auto-core"></span>'
          btn.onclick = () => {
            color = hex
            if (parsed?.name) {
              const serialized = formatPageIcon(parsed.name, color)
              recordRecentIcon(serialized, scope)
              void applyPageMeta({ icon: serialized }, false)
            }
            paintColors()
            paint()
          }
          return btn
        }
        rowEl.append(makeDot(undefined, t('Automatic')))
        for (const c of PAGE_ICON_COLORS) rowEl.append(makeDot(c.hex, t(c.label)))
        colorBar.append(lbl, rowEl)
      }

      const paintChips = () => {
        chips.hidden = tab !== 'icons' || Boolean(query)
        if (chips.hidden) return
        chips.replaceChildren()
        const addChip = (id: string, label: string) => {
          const b = document.createElement('button')
          b.type = 'button'
          b.className = 'meta-chip' + (category === id ? ' is-active' : '')
          b.textContent = label
          b.onclick = () => { category = id; paintChips(); paint() }
          chips.append(b)
        }
        addChip('all', t('All'))
        for (const g of PAGE_ICON_GROUPS) addChip(g.id, t(g.label))
      }

      const paint = () => {
        btnIcons.classList.toggle('is-active', tab === 'icons')
        btnEmoji.classList.toggle('is-active', tab === 'emoji')
        search.placeholder = tab === 'icons' ? t('Search icons…') : t('Search emoji…')
        paintChips()
        paintColors()
        scroll.replaceChildren()

        const recent = query ? [] : readRecentIcons(scope).filter(item => (tab === 'icons' ? isGlyph(item) : !isGlyph(item)))
        if (recent.length) {
          const h = document.createElement('h4')
          h.className = 'meta-group-title'
          h.textContent = t('Recently used')
          const grid = document.createElement('div')
          grid.className = 'meta-grid-icon'
          for (const item of recent) {
            const b = document.createElement('button')
            b.type = 'button'
            b.className = 'meta-icon-btn' + (isGlyph(item) ? '' : ' is-emoji')
            if (isGlyph(item)) {
              const ip = parseIcon(item)
              b.innerHTML = renderIconMarkup(item, 22)
              if (ip.color) b.style.color = ip.color
            } else {
              b.textContent = item
            }
            b.onclick = () => {
              recordRecentIcon(item, scope)
              void applyPageMeta({ icon: item }, true)
            }
            grid.append(b)
          }
          scroll.append(h, grid)
        }

        if (tab === 'icons') {
          let count = 0
          const groups = query || category === 'all' ? PAGE_ICON_GROUPS : PAGE_ICON_GROUPS.filter(g => g.id === category)
          for (const g of groups) {
            const names = Object.keys(g.icons).filter(n => matchesIconQuery(n, g.icons[n]![0], query))
            if (!names.length) continue
            count += names.length
            const h = document.createElement('h4')
            h.className = 'meta-group-title'
            h.textContent = t(g.label)
            const grid = document.createElement('div')
            grid.className = 'meta-grid-icon'
            if (color) grid.style.color = color
            for (const n of names) {
              const entry = g.icons[n]!
              const b = document.createElement('button')
              b.type = 'button'
              b.className = 'meta-icon-btn'
              b.setAttribute('aria-label', n)
              b.setAttribute('aria-pressed', String(parsed?.name === n))
              b.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${entry[1]}</svg>`
              b.onclick = () => {
                const serialized = formatPageIcon(n, color)
                recordRecentIcon(serialized, scope)
                void applyPageMeta({ icon: serialized }, true)
              }
              grid.append(b)
            }
            scroll.append(h, grid)
          }
          if (!count) {
            const empty = document.createElement('p')
            empty.className = 'meta-empty'
            empty.textContent = t('No icon found')
            scroll.append(empty)
          }
        } else {
          let count = 0
          for (const g of EMOJI_GROUPS) {
            const items = g.items.filter(item => !query || item.emoji.includes(query) || item.keywords.toLowerCase().includes(query))
            if (!items.length) continue
            count += items.length
            const h = document.createElement('h4')
            h.className = 'meta-group-title'
            h.textContent = t(g.label)
            const grid = document.createElement('div')
            grid.className = 'meta-grid-icon'
            for (const item of items) {
              const b = document.createElement('button')
              b.type = 'button'
              b.className = 'meta-icon-btn is-emoji'
              b.setAttribute('aria-label', item.emoji)
              b.setAttribute('aria-pressed', String(existingIcon === item.emoji))
              b.textContent = item.emoji
              b.onclick = () => {
                recordRecentIcon(item.emoji, scope)
                void applyPageMeta({ icon: item.emoji }, true)
              }
              grid.append(b)
            }
            scroll.append(h, grid)
          }
          if (!count) {
            const empty = document.createElement('p')
            empty.className = 'meta-empty'
            empty.textContent = t('No emoji found')
            scroll.append(empty)
          }
        }
      }

      btnIcons.onclick = () => { tab = 'icons'; paint() }
      btnEmoji.onclick = () => { tab = 'emoji'; paint() }
      paint()
      body.append(top, scroll, colorBar)
      if (existingIcon) body.append(foot)
      return
    }

    if (kind === 'link') {
      const { body } = mountSheetShell(t('Link to page'), true)
      const scroll = document.createElement('div')
      scroll.className = 'meta-icon-scroll'
      const others = getPages().filter(item => item.id !== p.id)
      if (!others.length) {
        const empty = document.createElement('p')
        empty.className = 'meta-empty'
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
      body.append(scroll)
      return
    }

    // Redesigned Cover Picker (Gallery | Colors | Upload)
    const { body } = mountSheetShell(t('Choose cover'), true)
    const curCover = parseStoredCover(row?.cover)
    const curGradId = curCover?.kind === 'gradient' ? resolveCoverGradient(curCover.id).id : null
    const curCustom = curGradId ? parseCustomGradient(curGradId) : null
    let tab: 'gallery' | 'colors' | 'upload' = curCover?.kind === 'image' ? 'upload' : curCustom ? 'colors' : 'gallery'
    let group: CoverGalleryGroup = COVER_GALLERY_PRESETS.find(bg => bg.id === curGradId)?.group ?? 'soft'
    let colorA = curCustom?.a ?? '#e7d6f7'
    let colorB = curCustom?.b ?? '#bcd7f7'

    const top = document.createElement('div')
    top.className = 'meta-picker-top'
    const seg = document.createElement('div')
    seg.className = 'meta-seg'
    const btnGal = document.createElement('button')
    btnGal.type = 'button'
    btnGal.className = 'meta-seg-btn'
    btnGal.textContent = t('Gallery')
    const btnCol = document.createElement('button')
    btnCol.type = 'button'
    btnCol.className = 'meta-seg-btn'
    btnCol.textContent = t('Colors')
    const btnUp = document.createElement('button')
    btnUp.type = 'button'
    btnUp.className = 'meta-seg-btn'
    btnUp.textContent = t('Upload')
    seg.append(btnGal, btnCol, btnUp)

    const chips = document.createElement('div')
    chips.className = 'meta-chips'
    top.append(seg, chips)

    const scroll = document.createElement('div')
    scroll.className = 'meta-icon-scroll'

    const foot = document.createElement('div')
    foot.className = 'meta-picker-foot'
    if (curCover) {
      const rm = document.createElement('button')
      rm.type = 'button'
      rm.className = 'meta-remove-btn'
      rm.innerHTML = `${TRASH_SVG}<span>${t('Remove cover')}</span>`
      rm.onclick = () => void applyPageMeta({ cover: null }, true)
      foot.append(rm)
    }

    const paintCover = () => {
      btnGal.classList.toggle('is-active', tab === 'gallery')
      btnCol.classList.toggle('is-active', tab === 'colors')
      btnUp.classList.toggle('is-active', tab === 'upload')
      chips.hidden = tab !== 'gallery'
      if (tab === 'gallery') {
        chips.replaceChildren()
        for (const g of COVER_GALLERY_GROUPS) {
          const b = document.createElement('button')
          b.type = 'button'
          b.className = 'meta-chip' + (group === g.id ? ' is-active' : '')
          b.textContent = t(g.label)
          b.onclick = () => { group = g.id; paintCover() }
          chips.append(b)
        }
      }

      scroll.replaceChildren()
      if (tab === 'gallery') {
        const grid = document.createElement('div')
        grid.className = 'meta-grid-cover'
        for (const c of COVER_GALLERY_PRESETS.filter(bg => bg.group === group)) {
          const selected = curGradId === c.id
          const b = document.createElement('button')
          b.type = 'button'
          b.className = 'meta-cover-thumb' + (selected ? ' is-selected' : '') + (c.dark ? ' is-dark' : '')
          b.style.background = c.css
          b.innerHTML = `<span class="meta-cover-label">${t(c.label)}</span>${selected ? `<span class="meta-cover-check">${CHECK_SVG}</span>` : ''}`
          b.onclick = () => void applyPageMeta({ cover: JSON.stringify({ kind: 'gradient', id: c.id }) }, true)
          grid.append(b)
        }
        scroll.append(grid)
      } else if (tab === 'colors') {
        const panel = document.createElement('div')
        panel.className = 'meta-colors-panel'
        const preview = document.createElement('div')
        preview.className = 'meta-cover-preview'
        preview.style.background = softGradient(colorA, colorB)
        preview.innerHTML = `<span>${t('Preview')}</span>`

        const pairs = document.createElement('div')
        pairs.className = 'meta-pair-grid'
        for (const pair of CUSTOM_GRADIENT_PRESETS) {
          const pb = document.createElement('button')
          pb.type = 'button'
          pb.className = 'meta-pair-btn' + (colorA === pair.a && colorB === pair.b ? ' is-selected' : '')
          pb.style.background = softGradient(pair.a, pair.b)
          pb.onclick = () => { colorA = pair.a; colorB = pair.b; paintCover() }
          pairs.append(pb)
        }

        const makeRow = (heading: string, current: string, onSelect: (hex: string) => void) => {
          const sec = document.createElement('div')
          sec.className = 'meta-color-sec'
          const lbl = document.createElement('span')
          lbl.className = 'meta-color-label'
          lbl.textContent = heading
          const dots = document.createElement('div')
          dots.className = 'meta-colors'
          for (const s of CUSTOM_COVER_SWATCHES) {
            const btn = document.createElement('button')
            btn.type = 'button'
            const sel = current === s.hex
            btn.className = 'meta-color-dot' + (sel ? ' is-selected' : '')
            btn.style.setProperty('--dot', s.hex)
            if (sel) btn.innerHTML = CHECK_SVG
            btn.onclick = () => { onSelect(s.hex); paintCover() }
            dots.append(btn)
          }
          sec.append(lbl, dots)
          return sec
        }

        const applyBtn = document.createElement('button')
        applyBtn.type = 'button'
        applyBtn.className = 'meta-apply-btn'
        applyBtn.textContent = t('Apply gradient')
        applyBtn.onclick = () => void applyPageMeta({ cover: JSON.stringify({ kind: 'gradient', id: formatCustomGradient(colorA, colorB) }) }, true)

        panel.append(
          preview,
          pairs,
          makeRow(t('First color'), colorA, h => { colorA = h }),
          makeRow(t('Second color'), colorB, h => { colorB = h }),
          applyBtn,
        )
        scroll.append(panel)
      } else {
        const errEl = document.createElement('p')
        errEl.className = 'meta-upload-err'
        errEl.setAttribute('role', 'alert')
        errEl.hidden = true
        setCoverUploadError = msg => {
          errEl.textContent = msg
          errEl.hidden = !msg
        }
        const up = document.createElement('button')
        up.type = 'button'
        up.className = 'meta-upload-card'
        up.innerHTML = `<span class="meta-upload-ic">${UPLOAD_SVG}</span><strong>${t('Choose image')}</strong><span>${t('PNG, JPG, WebP, or HEIC')}</span>`
        up.onclick = () => {
          dismissKeyboard()
          setCoverUploadError?.('')
          if (window.webkit?.messageHandlers?.pickCoverImage) {
            window.webkit.messageHandlers.pickCoverImage.postMessage({})
          } else {
            const gen = ++uploadGen
            const targetId = getPage()?.id
            const inp = document.createElement('input')
            inp.type = 'file'
            inp.accept = 'image/*,.heic,.heif'
            inp.onchange = async () => {
              const f = inp.files?.[0]
              if (!f || gen !== uploadGen || getPage()?.id !== targetId) return
              try {
                await validateAndDecodeCoverImage(f)
                if (gen !== uploadGen || getPage()?.id !== targetId) return
                const saved = await getRuntime().attachments.add(f, f.name || 'cover.jpg', f.type || 'image/jpeg')
                if (gen !== uploadGen || getPage()?.id !== targetId) return
                await applyPageMeta({ cover: serializeStoredCover({ kind: 'image', file: saved.blob, pos: { x: 0.5, y: 0.5 } }) }, true)
              } catch (err) {
                if (gen !== uploadGen) return
                const msg = err instanceof Error && err.message ? t(err.message) : t('Could not upload image. Please try again.')
                setCoverUploadError?.(msg)
              }
            }
            inp.click()
          }
        }
        scroll.append(up, errEl)
      }
    }

    btnGal.onclick = () => { tab = 'gallery'; paintCover() }
    btnCol.onclick = () => { tab = 'colors'; paintCover() }
    btnUp.onclick = () => { tab = 'upload'; paintCover() }
    paintCover()
    const prev = activeCloseHook
    activeCloseHook = () => {
      setCoverUploadError = null
      uploadGen += 1
      prev?.()
    }
    body.append(top, scroll)
    if (curCover) body.append(foot)
  }

  return { renderPageMeta, openMetaSheet, applyCoverImageDataUrl }
}
