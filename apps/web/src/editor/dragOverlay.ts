import type { EditorView } from '@tiptap/pm/view'
import { GAP } from './layoutModel'
import type { SnapPlan } from './snapModel'
import type { SnapDestination } from './snapTargets'
import { DS_ICONS } from '../ds/iconData'
import { motionMs, prefersReducedMotion } from '../ds/motion'
import { t } from '../i18n'

/** The gap, in pixels, that opens between two blocks where a dragged block will land. */
export const SNAP_ROOM = 12
export const motionEase = () => getComputedStyle(document.documentElement).getPropertyValue('--ds-ease').trim() || 'ease-out'
export const stillMotion = () => typeof matchMedia !== 'function' || prefersReducedMotion()
const icon = (name: string) => `<svg class="ds-icon" viewBox="0 0 24 24" aria-hidden="true">${DS_ICONS[name]?.[1] ?? ''}</svg>`

let pickerSequence = 0
let roomHosts = 0

/** Taking content out of a layout: the preview shows the moved block and the columns left behind. */
export function snapMiniature(columns?: SnapPlan['columns'], extraction?: SnapPlan['extraction']) {
  const miniature = document.createElement('div')
  miniature.className = 'layout-snap-miniature'
  miniature.setAttribute('aria-hidden', 'true')
  const row = (widths: number[], active: number) => {
    const dom = document.createElement('div')
    dom.className = 'layout-snap-miniature-row'
    dom.style.gridTemplateColumns = widths.map((width) => `${width}fr`).join(' ')
    widths.forEach((_width, index) => {
      const panel = document.createElement('div')
      panel.className = 'layout-snap-miniature-panel' + (index === active ? ' active' : '')
      dom.append(panel)
    })
    return dom
  }
  if (extraction?.remainingWidths.length) {
    miniature.classList.add('layout-snap-miniature-extraction')
    const remaining = extraction.rtl ? [...extraction.remainingWidths].reverse() : extraction.remainingWidths
    const moved = row([100], 0),
      rest = row(remaining, -1)
    miniature.append(...(extraction.side === 'before' ? [moved, rest] : [rest, moved]))
  } else {
    const widths = columns ? (columns.rtl ? [...columns.widths].reverse() : columns.widths) : [100]
    const active = columns ? (columns.rtl ? widths.length - 1 - columns.active : columns.active) : 0
    miniature.append(row(widths, active))
  }
  return miniature
}

/** Manages the gap-opening stylesheet on the editor while dragging a block. */
export function createSnapRoom(view: EditorView) {
  const roomHost = String(++roomHosts)
  const roomStyle = document.createElement('style')
  const roomParents = new Set<string>()
  let roomAt = -1
  let roomRule = ''

  const writeRoom = (sliding: boolean) => {
    const host = `.ProseMirror[data-snap-room="${roomHost}"]`
    const slide = sliding && roomParents.size ? `${[...roomParents].map((parent) => `${host} ${parent}> *`).join(', ')} { transition: transform var(--ds-fast) var(--ds-ease); }\n` : ''
    roomStyle.textContent = slide + (roomRule ? `${host} ${roomRule} { transform: translateY(${SNAP_ROOM}px); }` : '')
  }

  const setRoom = (at: number) => {
    if (at === roomAt) return
    let steps: number[] | null = null
    const dom = at >= 0 && !stillMotion() ? view.nodeDOM(at) : null
    if (dom instanceof HTMLElement && dom !== view.dom && view.dom.contains(dom)) {
      steps = []
      for (let el: HTMLElement | null = dom; el && el !== view.dom; el = el.parentElement) {
        steps.unshift(Array.prototype.indexOf.call(el.parentElement?.children ?? [], el) + 1)
      }
    }
    roomAt = steps ? at : -1
    const parent = steps ? steps.slice(0, -1).map((n) => `> :nth-child(${n}) `).join('') : ''
    if (steps) roomParents.add(parent)
    roomRule = steps ? `${parent}> :nth-child(n + ${steps[steps.length - 1]})` : ''
    if (roomAt >= 0 && !roomStyle.isConnected) {
      view.dom.dataset.snapRoom = roomHost
      document.head.append(roomStyle)
    }
    if (roomStyle.isConnected) writeRoom(true)
  }

  const clearRoom = (instant: boolean) => {
    if (!roomStyle.isConnected) return
    roomAt = -1
    roomRule = ''
    writeRoom(!instant)
    const remove = () => {
      if (roomAt >= 0) return
      roomParents.clear()
      roomStyle.remove()
      delete view.dom.dataset.snapRoom
    }
    if (instant) remove()
    else window.setTimeout(remove, motionMs('--ds-fast', 120) + 80)
  }

  const withoutRoom = (measure: () => void) => {
    const rule = roomRule
    if (!rule) return measure()
    roomRule = ''
    writeRoom(false)
    try {
      measure()
    } finally {
      roomRule = rule
      writeRoom(false)
      void view.dom.offsetHeight
      writeRoom(true)
    }
  }

  return { getAt: () => roomAt, setRoom, clearRoom, withoutRoom }
}

/** Creates and controls all visual overlays, ghost preview, picker, grip button, and live announcements. */
export function createDragOverlayUI(view: EditorView) {
  const overlay = document.createElement('div')
  overlay.className = 'ds-snap-preview'
  overlay.dir = 'ltr'
  overlay.setAttribute('aria-hidden', 'true')
  overlay.hidden = true

  const sourceOverlay = document.createElement('div')
  sourceOverlay.className = 'layout-snap-source-overlay'
  sourceOverlay.setAttribute('aria-hidden', 'true')

  const hoverOutline = document.createElement('div')
  hoverOutline.className = 'layout-snap-hover-outline'
  hoverOutline.setAttribute('aria-hidden', 'true')
  hoverOutline.hidden = true

  const columnHighlight = document.createElement('div')
  columnHighlight.className = 'layout-snap-column-highlight'
  columnHighlight.setAttribute('aria-hidden', 'true')
  columnHighlight.hidden = true

  const preview = document.createElement('div')
  preview.className = 'ds-drag-ghost'
  preview.setAttribute('aria-hidden', 'true')
  preview.hidden = true

  const previewTitle = document.createElement('div')
  previewTitle.className = 'ds-drag-ghost-title'
  previewTitle.dir = 'auto'
  const previewAction = document.createElement('div')
  previewAction.className = 'ds-drag-ghost-action'
  preview.append(previewTitle, previewAction)

  const announcement = document.createElement('div')
  announcement.className = 'layout-snap-announcement'
  announcement.setAttribute('role', 'status')
  announcement.setAttribute('aria-live', 'polite')

  const picker = document.createElement('div')
  picker.className = 'layout-snap-picker'
  picker.setAttribute('role', 'group')
  picker.setAttribute('aria-label', t('Choose a destination'))
  picker.tabIndex = -1
  picker.hidden = true
  const seq = ++pickerSequence
  const hint = document.createElement('div')
  hint.className = 'layout-snap-hint'
  hint.id = `layout-snap-hint-${seq}`
  hint.textContent = t('Choose a place. Tab or arrow keys to browse, Enter to move, Escape to cancel.')
  const choice = document.createElement('div')
  choice.className = 'layout-snap-choice'
  choice.id = `layout-snap-choice-${seq}`
  choice.setAttribute('aria-live', 'polite')
  picker.setAttribute('aria-describedby', `${hint.id} ${choice.id}`)
  const cancelButton = document.createElement('button')
  cancelButton.type = 'button'
  cancelButton.className = 'ds-btn ds-btn--sm ds-btn--ghost'
  cancelButton.textContent = t('Cancel')
  picker.append(hint, choice, cancelButton)

  const grip = document.createElement('button')
  grip.type = 'button'
  grip.className = 'ds-grip'
  grip.tabIndex = -1
  grip.dataset.show = 'false'
  grip.setAttribute('aria-label', t('Move block'))
  grip.title = t('Move block')
  grip.innerHTML =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">' +
    [[9, 6], [15, 6], [9, 12], [15, 12], [9, 18], [15, 18]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.9"/>`).join('') +
    '</svg>'

  document.body.append(overlay, sourceOverlay, hoverOutline, columnHighlight, preview, announcement, picker, grip)

  let previewSignature = ''
  let announcementTimer = 0
  let destroyed = false
  let lastPaint = ''
  let lastShape = ''

  const setAction = (text: string, state: 'ready' | 'idle' | 'blocked', glyph = '') => {
    const signature = `${state}:${glyph}:${text}`
    if (signature === previewSignature) return
    previewSignature = signature
    preview.dataset.state = state
    const label = document.createElement('span')
    label.textContent = text
    previewAction.innerHTML = glyph ? icon(glyph) : ''
    previewAction.append(label)
  }

  const setChoice = (message: string) => {
    if (choice.textContent !== message) choice.textContent = message
  }

  const announce = (message: string) => {
    clearTimeout(announcementTimer)
    announcement.textContent = ''
    announcementTimer = window.setTimeout(() => {
      if (!destroyed) announcement.textContent = message
    }, 0)
  }

  const visibleTop = () => {
    const scroller = view.dom.closest<HTMLElement>('.scroller')?.getBoundingClientRect()
    const toolbar = view.dom.closest('.page')?.querySelector<HTMLElement>('.toolbar')?.getBoundingClientRect()
    return Math.max(0, scroller?.top ?? 0, toolbar?.bottom ?? 0)
  }

  const clipToEditor = (element: HTMLElement, r: { left: number; top: number; width: number; height: number }, insertion = false, slack = 0) => {
    const scroller = view.dom.closest<HTMLElement>('.scroller')?.getBoundingClientRect()
    const editorRect = view.dom.getBoundingClientRect()
    const top = Math.max(visibleTop(), (insertion ? Math.min(editorRect.top, r.top) : editorRect.top) - slack)
    const bottom = Math.min(innerHeight, scroller?.bottom ?? innerHeight, (insertion ? Math.max(editorRect.bottom, r.top + r.height) : editorRect.bottom) + slack)
    const left = Math.max(0, scroller?.left ?? 0, editorRect.left)
    const right = Math.min(innerWidth, scroller?.right ?? innerWidth, editorRect.right)
    element.style.clipPath = `inset(${Math.max(0, top - r.top)}px ${Math.max(0, r.left + r.width - right)}px ${Math.max(0, r.top + r.height - bottom)}px ${Math.max(0, left - r.left)}px)`
  }

  const markOutline = (on: boolean) => {
    if (on) hoverOutline.dataset.strong = ''
    else delete hoverOutline.dataset.strong
  }

  const returnCard = (from: number) => {
    const dom = view.nodeDOM(from)
    const to = dom instanceof HTMLElement ? dom.getBoundingClientRect() : null
    const card = preview.getBoundingClientRect()
    if (stillMotion() || !to || !to.width || !card.width) return
    const copy = preview.cloneNode(true) as HTMLElement
    copy.setAttribute('aria-hidden', 'true')
    document.body.append(copy)
    copy
      .animate(
        [
          { transform: 'none', opacity: 1 },
          { transform: `translate(${to.left - card.left}px, ${to.top - card.top}px)`, opacity: 0 },
        ],
        { duration: motionMs('--ds-base', 220), easing: motionEase() },
      )
      .finished.catch(() => undefined)
      .finally(() => copy.remove())
  }

  const clearOverlayPaint = () => {
    overlay.hidden = true
    lastShape = ''
    columnHighlight.hidden = true
    lastPaint = ''
  }

  const paintDestinationBox = (destination: SnapDestination, plan: SnapPlan, roomAt: number) => {
    const { rect } = destination
    const line = destination.kind === 'line' || (destination.kind === 'full-width' && !plan.extraction)
    const signature = `${destination.key}:${rect.left}:${rect.top}:${rect.width}:${rect.height}:${plan.columns?.widths.join(',')}:${roomAt}`
    if (signature !== lastPaint) {
      lastPaint = signature
      const top = (line && destination.kind === 'full-width' ? rect.top - 1.5 : rect.top) + (line && roomAt >= 0 ? SNAP_ROOM / 2 : 0)
      const shape = line ? 'line' : 'box'
      if (shape !== lastShape) {
        if (!stillMotion()) overlay.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motionMs('--ds-fast', 120), easing: motionEase() })
        lastShape = shape
      }
      const height = line ? (destination.kind === 'line' ? rect.height : 3) : rect.height
      overlay.dataset.line = String(line)
      overlay.dataset.cols = String(!line)
      overlay.style.left = `${rect.left}px`
      overlay.style.top = `${top}px`
      overlay.style.width = `${rect.width}px`
      overlay.style.height = `${height}px`
      if (!line) {
        const widths = plan.columns ? (plan.columns.rtl ? [...plan.columns.widths].reverse() : plan.columns.widths) : [100]
        const active = plan.columns ? (plan.columns.rtl ? widths.length - 1 - plan.columns.active : plan.columns.active) : 0
        overlay.style.gridTemplateColumns = widths.map((w) => `minmax(0, ${w}fr)`).join(' ')
        overlay.style.gap = `${GAP}px`
        if (overlay.childElementCount !== widths.length) {
          overlay.replaceChildren(...widths.map(() => document.createElement('div')))
        }
        Array.from(overlay.children).forEach((column, i) => {
          column.className = 'ds-snap-col'
          ;(column as HTMLElement).dataset.active = String(i === active)
          column.textContent = destination.kind === 'full-width' ? t('Full width') : ''
          if (destination.kind === 'full-width' && plan.extraction) column.prepend(snapMiniature(undefined, plan.extraction))
        })
      } else {
        overlay.replaceChildren()
        overlay.style.gridTemplateColumns = ''
        overlay.style.gap = ''
      }
    }
    overlay.hidden = false
    clipToEditor(overlay, rect, destination.kind === 'full-width', 3)
    const column = destination.columnRect
    columnHighlight.hidden = !column
    if (column) {
      columnHighlight.style.left = `${column.left}px`
      columnHighlight.style.top = `${column.top}px`
      columnHighlight.style.width = `${column.width}px`
      columnHighlight.style.height = `${column.height}px`
      clipToEditor(columnHighlight, column)
    }
  }

  const resetVisuals = () => {
    overlay.hidden = true
    preview.hidden = true
    picker.hidden = true
    columnHighlight.hidden = true
    overlay.replaceChildren()
    lastPaint = ''
    lastShape = ''
    previewSignature = ''
    sourceOverlay.replaceChildren()
    hoverOutline.hidden = true
    markOutline(false)
  }

  const destroy = () => {
    destroyed = true
    clearTimeout(announcementTimer)
    grip.remove()
    overlay.remove()
    sourceOverlay.remove()
    hoverOutline.remove()
    columnHighlight.remove()
    preview.remove()
    announcement.remove()
    picker.remove()
  }

  return {
    overlay,
    sourceOverlay,
    hoverOutline,
    columnHighlight,
    preview,
    previewTitle,
    picker,
    hint,
    cancelButton,
    grip,
    setAction,
    setChoice,
    announce,
    visibleTop,
    clipToEditor,
    markOutline,
    returnCard,
    clearOverlayPaint,
    paintDestinationBox,
    resetVisuals,
    destroy,
  }
}
