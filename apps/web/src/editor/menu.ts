// Adapted from Nevis/spike/tiptap/src/editor/menu.ts; persistence stays in the new core.
import type { Editor } from '@tiptap/core'
import type { PluginKey } from '@tiptap/pm/state'
import { t } from '../i18n'
import { ICON_PREFIX, iconSvg } from './menuIcons'
import {
  dismissActiveSuggestion,
  isMobileSuggestionSurface,
  isSuggestionKeyboardHidden,
  registerSuggestionActive,
} from './suggestionSession'

/** Shared popup list for Suggestion-based menus (/ commands, [[ page links). */
/** The part of TipTap's suggestion props the menu reads (the command palette calls it with just these). */
interface MenuProps<T> {
  items: T[]
  command: (item: T) => void
  clientRect?: (() => DOMRect | null) | null
  editor?: Editor
  loading?: boolean
}
interface MenuKeyProps {
  event: KeyboardEvent
}

interface MenuView {
  icon: string
  title: string
  desc: string
  disabled?: boolean
  group?: string
}

const COMPACT_ROW_H = 44
const COMPACT_LIST_PAD = 8
const COMPACT_MAX_ROWS = 3

/** `preview` returns trusted SVG markup (see slashPreview.ts) for the highlighted item, drawn in a small frame beside the menu. */
export function menuRender<T>(cfg: {
  label: string | (() => string)
  view: (i: T) => MenuView
  empty?: string
  preview?: (i: T) => string | null
  compact?: boolean
  kind?: 'pages' | 'slash'
  pluginKey?: PluginKey
}) {
  return () => {
    let el: HTMLDivElement | null = null
    let pv: HTMLDivElement | null = null
    let items: T[] = []
    let selected = 0
    let cmd: ((i: T) => void) | null = null
    let sheet = false
    let compact = false
    let kbHidden = false
    let lastProps: MenuProps<T> | null = null
    let activeEditor: Editor | null = null
    let unregisterSession: (() => void) | null = null
    let blurFrame = 0
    let pointerInMenu = false
    let postedSheetColor = false

    const postIosSheetColor = (color: string) => {
      const webkit = (window as unknown as { webkit?: { messageHandlers?: { sheetColor?: { postMessage: (v: string) => void } } } }).webkit
      if (!webkit?.messageHandlers?.sheetColor) return
      postedSheetColor = Boolean(color)
      webkit.messageHandlers.sheetColor.postMessage(color)
    }

    const findScroller = (): HTMLElement | null =>
      document.querySelector<HTMLElement>('.app[data-mobile-page] .scroller') ??
      (!document.documentElement.dataset.app ? document.querySelector<HTMLElement>('main') : null)

    const findEditingBar = (): HTMLElement | null => {
      const pwaWrap = document.querySelector<HTMLElement>('.mobile-block-wrap')
      if (pwaWrap) {
        const bar = pwaWrap.querySelector<HTMLElement>('.mobile-block-bar')
        if (bar && !bar.hidden) return pwaWrap
        return null
      }
      const iosDock = document.querySelector<HTMLElement>('aside.dock')
      if (iosDock && !iosDock.hidden) return iosDock
      return null
    }

    const onViewport = () => {
      if (lastProps) place(lastProps)
    }

    const onEditorBlur = () => {
      cancelAnimationFrame(blurFrame)
      blurFrame = requestAnimationFrame(() => {
        blurFrame = 0
        if (!el || !activeEditor || activeEditor.isDestroyed) return
        if (pointerInMenu || activeEditor.isFocused || isSuggestionKeyboardHidden(activeEditor)) return
        dismissActiveSuggestion(activeEditor)
      })
    }

    const onOutsidePointerDown = (event: PointerEvent) => {
      if (!el || !activeEditor || activeEditor.isDestroyed) return
      const target = event.target
      if (!(target instanceof Node)) return
      if (el.contains(target)) return
      if (target instanceof Element) {
        if (target.closest('.mobile-block-wrap, aside.dock, .table-action-pill')) return
        if (activeEditor.view.dom.contains(target)) return
      }
      dismissActiveSuggestion(activeEditor)
    }

    const onEscapeWhileBlurred = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !activeEditor || activeEditor.isDestroyed) return
      if (!isSuggestionKeyboardHidden(activeEditor)) return
      event.preventDefault()
      event.stopPropagation()
      dismissActiveSuggestion(activeEditor)
    }

    const dropPreview = () => {
      pv?.remove()
      pv = null
    }

    /** The frame sits on the menu's inline-end side, or the other side when there is no room; on a very narrow screen it is left out. */
    const drawPreview = () => {
      if (sheet) return dropPreview()
      const art = items[selected]! !== undefined ? cfg.preview?.(items[selected]!) : null
      if (!el || !art) return dropPreview()
      if (!pv) {
        pv = document.createElement('div')
        pv.className = 'slash-preview'
        document.body.append(pv)
      }
      pv.innerHTML = art
      const r = el.getBoundingClientRect()
      const w = pv.offsetWidth
      const rtl = getComputedStyle(el).direction === 'rtl'
      const fits = (x: number) => x >= 8 && x + w <= window.innerWidth - 8
      const first = rtl ? r.left - w - 8 : r.right + 8
      const second = rtl ? r.right + 8 : r.left - w - 8
      const x = fits(first) ? first : fits(second) ? second : null
      if (x === null) return dropPreview()
      pv.style.left = `${x}px`
      pv.style.top = `${Math.max(8, Math.min(r.top, window.innerHeight - pv.offsetHeight - 8))}px`
    }

    const draw = () => {
      if (!el) return
      const kept = el.querySelector('.ds-menu-list')?.scrollTop ?? 0
      el.innerHTML = ''
      el.toggleAttribute('data-kb-hidden', compact && kbHidden)
      if (!compact) {
        const label = document.createElement('div')
        label.className = 'ds-menu-head'
        label.textContent = typeof cfg.label === 'function' ? cfg.label() : cfg.label
        el.append(label)
      }
      if (!items.length) {
        const none = document.createElement('div')
        none.className = 'ds-menu-empty'
        none.textContent = cfg.empty ?? t('No items found')
        el.append(none)
        return
      }
      const list = document.createElement('div')
      list.className = 'ds-menu-list'
      el.append(list)
      let group: string | undefined
      items.forEach((it, i) => {
        const v = cfg.view(it)
        if (!compact && v.group && v.group !== group) {
          const heading = document.createElement('div')
          heading.className = 'ds-menu-head'
          heading.setAttribute('role', 'presentation')
          heading.textContent = t(v.group)
          list.append(heading)
        }
        group = v.group
        const b = document.createElement('button')
        b.disabled = !!v.disabled
        b.type = 'button'
        b.setAttribute('role', 'menuitem')
        b.setAttribute('aria-selected', String(i === selected))
        b.className = 'ds-menu-item' + (i === selected ? ' hot' : '')
        const hasDesc = Boolean(v.desc)
        b.innerHTML = hasDesc
          ? '<span class="ds-menu-ic"></span><span class="ds-menu-label"><b></b><small></small></span>'
          : '<span class="ds-menu-ic"></span><span class="ds-menu-label"><b></b></span>'
        const ic = b.querySelector('.ds-menu-ic') as HTMLElement
        if (v.icon.startsWith(ICON_PREFIX)) ic.innerHTML = iconSvg(v.icon.slice(ICON_PREFIX.length), compact ? 15 : 16)
        else ic.textContent = v.icon
        const name = b.querySelector('b') as HTMLElement
        name.textContent = v.title
        name.setAttribute('dir', 'auto')
        if (hasDesc) {
          const desc = b.querySelector('small') as HTMLElement
          desc.textContent = v.desc
          desc.setAttribute('dir', 'auto')
        }
        if (sheet) {
          // touch: keep the focus (and the keyboard) in the editor; a scroll of the list is not a tap
          b.onpointerdown = (e) => {
            pointerInMenu = true
            e.preventDefault()
          }
          b.onpointerup = () => { pointerInMenu = false }
          b.onpointercancel = () => { pointerInMenu = false }
          b.onmousedown = (e) => e.preventDefault()
          b.onclick = (e) => {
            e.preventDefault()
            pointerInMenu = false
            if (!v.disabled) cmd?.(it)
          }
        } else {
          b.onmousedown = (e) => {
            e.preventDefault()
            if (!v.disabled) cmd?.(it)
          }
        }
        b.onmousemove = () => {
          if (selected !== i) {
            selected = i
            const prev = list.querySelector('.hot')
            prev?.classList.remove('hot')
            prev?.setAttribute('aria-selected', 'false')
            b.classList.add('hot')
            b.setAttribute('aria-selected', 'true')
            drawPreview()
          }
        }
        list.append(b)
      })
      if (!sheet) {
        const foot = document.createElement('div')
        foot.className = 'ds-menu-foot'
        foot.innerHTML =
          '<span><kbd class="ds-kbd">↑</kbd><kbd class="ds-kbd">↓</kbd> ' +
          t('Navigate') +
          '</span><span><kbd class="ds-kbd">↵</kbd> ' +
          t('Select') +
          '</span><span><kbd class="ds-kbd">Esc</kbd> ' +
          t('Close') +
          '</span>'
        el.append(foot)
      }
      // Keep the scroll position across redraws, then ensure the highlighted row is fully visible inside the list.
      list.scrollTop = kept
      const cur = list.querySelector<HTMLElement>('.hot')
      if (cur) {
        const pad = compact ? 4 : 6
        if (cur.offsetTop - pad < list.scrollTop) list.scrollTop = Math.max(0, cur.offsetTop - pad)
        else if (cur.offsetTop + cur.offsetHeight + pad > list.scrollTop + list.clientHeight) {
          list.scrollTop = cur.offsetTop + cur.offsetHeight + pad - list.clientHeight
        }
      }
    }

    const place = (props: MenuProps<T>) => {
      lastProps = props
      if (sheet && el) {
        const vv = window.visualViewport
        const vpTop = vv ? vv.offsetTop : 0
        const vpHeight = vv ? vv.height : window.innerHeight
        const bottom = Math.min(window.innerHeight, vpTop + vpHeight)

        if (compact) {
          el.style.left = ''
          el.toggleAttribute('data-kb-hidden', kbHidden)
          if (kbHidden) {
            const expandedMax = Math.max(140, Math.min(Math.round(vpHeight * 0.56), Math.max(140, vpHeight - 120)))
            el.style.setProperty('--sheet-room', `${expandedMax}px`)
            el.style.removeProperty('--sheet-top')
            el.setAttribute('data-flush-bottom', '')
            postIosSheetColor(getComputedStyle(el).backgroundColor)
            const scroller = findScroller()
            if (scroller) scroller.style.paddingBottom = `${el.offsetHeight + 24}px`
            return
          }

          if (postedSheetColor) postIosSheetColor('')
          const bar = findEditingBar()
          const barRect = bar?.getBoundingClientRect()
          const hasBar = Boolean(barRect && barRect.height > 0 && barRect.top > 0 && barRect.top <= bottom + 4)
          const edge = hasBar ? barRect!.top : bottom
          // Leave room for the header and active writing context above the compact panel.
          const roomAbove = Math.max(COMPACT_ROW_H + COMPACT_LIST_PAD, Math.floor(edge - vpTop - 64))
          const fullThreeRows = COMPACT_MAX_ROWS * COMPACT_ROW_H + COMPACT_LIST_PAD // 140px
          let compactMax = fullThreeRows
          if (roomAbove < fullThreeRows) {
            const fitRows = Math.max(1, Math.floor((roomAbove - COMPACT_LIST_PAD) / COMPACT_ROW_H))
            compactMax = Math.min(roomAbove, fitRows * COMPACT_ROW_H + COMPACT_LIST_PAD)
          }
          el.style.setProperty('--sheet-room', `${compactMax}px`)
          el.removeAttribute('data-flush-bottom')
          const top = Math.max(vpTop + 44, edge - el.offsetHeight)
          el.style.setProperty('--sheet-top', `${top}px`)

          const scroller = findScroller()
          const caret = props.clientRect?.()
          if (scroller) {
            scroller.style.paddingBottom = `${el.offsetHeight + 24}px`
            if (caret && caret.bottom > top - 14) {
              scroller.scrollTop += caret.bottom - (top - 14)
            }
          }
          return
        }

        // Non-compact fallback sheet (e.g., Ctrl+/ palette if triggered on touch)
        const bar = findEditingBar()?.getBoundingClientRect()
        const hasBar = Boolean(bar && bar.height > 0 && bar.top < bottom && bar.top > 0)
        const edge = hasBar ? bar!.top : bottom
        el.style.left = ''
        el.style.setProperty('--sheet-room', `${Math.max(160, edge - vpTop - 72)}px`)
        const top = Math.max(0, edge - el.offsetHeight)
        el.style.setProperty('--sheet-top', `${top}px`)
        el.toggleAttribute('data-flush-bottom', !hasBar && bottom >= window.innerHeight - 2)
        const scroller = findScroller()
        const caret = props.clientRect?.()
        if (scroller) {
          scroller.style.paddingBottom = `${el.offsetHeight + 24}px`
          if (caret && caret.bottom > top - 12) scroller.scrollTop += caret.bottom - (top - 12)
        }
        return
      }
      const r = props.clientRect?.()
      if (!el || !r) return
      const h = Math.min(el.offsetHeight || 400, 400)
      const below = r.bottom + 6 + h < window.innerHeight
      el.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - h - 6)}px`
      el.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 360))}px`
    }

    const show = (props: MenuProps<T>) => {
      draw()
      place(props)
      drawPreview()
    }

    return {
      onStart: (props: MenuProps<T>) => {
        el = document.createElement('div')
        sheet = isMobileSuggestionSurface()
        compact = sheet && Boolean(cfg.compact)
        kbHidden = false
        activeEditor = props.editor ?? null
        el.className =
          'ds-pop ds-menu ds-menu--command slash-menu' +
          (sheet ? ' slash-menu--sheet' : '') +
          (compact ? ' slash-menu--compact' : '')
        if (cfg.kind) el.dataset.suggestionKind = cfg.kind
        el.setAttribute('aria-label', typeof cfg.label === 'function' ? cfg.label() : cfg.label)
        if (sheet) {
          // a touch that starts on the sheet (also between rows, or to scroll it) never blurs the editor
          el.addEventListener('mousedown', (e) => e.preventDefault())
          el.addEventListener('pointerdown', () => { pointerInMenu = true })
          el.addEventListener('pointerup', () => { pointerInMenu = false })
          el.addEventListener('pointercancel', () => { pointerInMenu = false })
          window.visualViewport?.addEventListener('resize', onViewport)
          window.visualViewport?.addEventListener('scroll', onViewport)
          window.addEventListener('resize', onViewport)
          if (activeEditor && cfg.pluginKey) {
            unregisterSession = registerSuggestionActive(activeEditor, cfg.pluginKey, (hidden) => {
              kbHidden = hidden
              if (lastProps) show(lastProps)
            })
            activeEditor.on('blur', onEditorBlur)
            document.addEventListener('pointerdown', onOutsidePointerDown, true)
            document.addEventListener('keydown', onEscapeWhileBlurred, true)
          }
        }
        el.setAttribute('role', 'menu')
        document.body.append(el)
        items = props.items
        selected = Math.max(
          0,
          items.findIndex((item) => !cfg.view(item).disabled),
        )
        cmd = (i) => props.command(i)
        show(props)
      },
      onUpdate: (props: MenuProps<T>) => {
        activeEditor = props.editor ?? activeEditor
        items = props.items
        selected = Math.max(
          0,
          items.findIndex((item) => !cfg.view(item).disabled),
        )
        cmd = (i) => props.command(i)
        show(props)
      },
      onKeyDown: ({ event }: MenuKeyProps) => {
        if (!items.length) return false
        const move = (d: number) => {
          for (let n = 0; n < items.length; n++) {
            selected = (selected + d + items.length) % items.length
            if (!cfg.view(items[selected]!).disabled) break
          }
          draw()
          drawPreview()
          return true
        }
        if (event.key === 'ArrowDown') return move(1)
        if (event.key === 'ArrowUp') return move(-1)
        if (event.key === 'Enter' || event.key === 'Tab') {
          if (!cfg.view(items[selected]!).disabled) cmd?.(items[selected]!)
          return true
        }
        return false
      },
      onExit: () => {
        cancelAnimationFrame(blurFrame)
        blurFrame = 0
        unregisterSession?.()
        unregisterSession = null
        activeEditor?.off('blur', onEditorBlur)
        document.removeEventListener('pointerdown', onOutsidePointerDown, true)
        document.removeEventListener('keydown', onEscapeWhileBlurred, true)
        if (sheet) findScroller()?.style.removeProperty('padding-bottom')
        if (postedSheetColor) postIosSheetColor('')
        window.visualViewport?.removeEventListener('resize', onViewport)
        window.visualViewport?.removeEventListener('scroll', onViewport)
        window.removeEventListener('resize', onViewport)
        lastProps = null
        activeEditor = null
        kbHidden = false
        pointerInMenu = false
        dropPreview()
        el?.remove()
        el = null
      },
    }
  }
}
