import { useEffect, useState } from 'react'
import { Icon, Menu, type MenuItem } from './ds'
import { DEFAULTS, getSettings, isDark, TEXT_SIZE_MAX, TEXT_SIZE_MIN, updateSettings } from './deviceSettings'
import { openLightbox } from './editor/lightbox'
import { t } from './i18n'
import { READER_SCALE_DEFAULT, READER_SCALE_EVENT, READER_SCALE_MAX, READER_SCALE_MIN, stepFontSize, type ReaderScaleEventDetail } from './pageFontZoomUtils'
import { bindingHint } from './shortcutBindings'
import { commandHint } from './shortcutCommands'
import { shortcutLabel } from './shortcuts'
import { getShellContextActions } from './shellContextActions'
import { classifyContextTarget, isSafeLinkHref, isTouchContextMenu } from './appContextMenuUtils'

function cleanSeparators(items: MenuItem[]): MenuItem[] {
  const out: MenuItem[] = []
  for (const item of items) {
    if (item.kind === 'sep') {
      if (out.length === 0 || out[out.length - 1]!.kind === 'sep') continue
      out.push(item)
    } else {
      out.push(item)
    }
  }
  while (out.length && out[out.length - 1]!.kind === 'sep') out.pop()
  return out
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = Object.getPrototypeOf(el) as { value?: string }
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  if (setter) setter.call(el, value)
  else el.value = value
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }))
}

function replaceTextInputRange(el: HTMLInputElement | HTMLTextAreaElement, start: number | null, end: number | null, text: string) {
  el.focus({ preventScroll: true })
  if (start !== null && end !== null) {
    try { el.setSelectionRange(start, end) } catch { /* email/number inputs reject setSelectionRange */ }
  }
  if (document.execCommand?.('insertText', false, text)) return
  const from = start ?? el.value.length
  const to = end ?? el.value.length
  const next = el.value.slice(0, from) + text + el.value.slice(to)
  setNativeValue(el, next)
  const caret = from + text.length
  try { el.setSelectionRange(caret, caret) } catch { /* unsupported input type */ }
}

async function copyText(text: string, onNotify?: (msg: string) => void) {
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {
    const ok = document.execCommand?.('copy')
    if (!ok) onNotify?.(t('Could not access the clipboard. Use the keyboard shortcut instead.'))
  }
}

export function AppContextMenu() {
  const [menu, setMenu] = useState<{ anchor: DOMRect; items: MenuItem[] } | null>(null)

  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      if (event.defaultPrevented) return
      if (isTouchContextMenu(event as PointerEvent)) return
      event.preventDefault()

      const target = event.target
      if (!(target instanceof Element)) return
      const info = classifyContextTarget(target)
      if (info.insideMenu) return

      const anchor = event.clientX || event.clientY
        ? new DOMRect(event.clientX, event.clientY, 0, 0)
        : (() => {
          const active = document.activeElement
          if (active instanceof HTMLElement) {
            const r = active.getBoundingClientRect()
            if (r.width || r.height) return new DOMRect(r.left + r.width / 2, r.top + r.height / 2, 0, 0)
          }
          return new DOMRect(window.innerWidth / 2, window.innerHeight / 2, 0, 0)
        })()

      const shell = getShellContextActions()
      const notify = shell?.onNotify
      const items: MenuItem[] = []

      if (info.editable) {
        const el = info.editable
        const isInput = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
        if (isInput) {
          let selStart: number | null = null
          let selEnd: number | null = null
          try {
            selStart = el.selectionStart
            selEnd = el.selectionEnd
          } catch { /* email/number inputs throw on selectionStart */ }
          const selectedText = selStart !== null && selEnd !== null && selEnd > selStart ? el.value.slice(selStart, selEnd) : (window.getSelection()?.toString() ?? '')
          const hasSelection = selStart !== null && selEnd !== null ? selEnd > selStart : selectedText.length > 0
          const isPassword = el instanceof HTMLInputElement && el.type.toLowerCase() === 'password'
          const isReadOnly = el.readOnly || el.disabled

          if (!isReadOnly && hasSelection && !isPassword) {
            items.push({
              label: 'Cut',
              icon: <Icon name="scissors" size={16} />,
              hint: shortcutLabel(['Mod', 'X']),
              onSelect: () => {
                el.focus({ preventScroll: true })
                if (selStart !== null && selEnd !== null) {
                  try { el.setSelectionRange(selStart, selEnd) } catch { /* ignore */ }
                }
                if (document.execCommand?.('cut')) return
                if (selectedText) {
                  void navigator.clipboard.writeText(selectedText).catch(() => notify?.(t('Could not access the clipboard. Use the keyboard shortcut instead.')))
                }
                replaceTextInputRange(el, selStart, selEnd, '')
              },
            })
          }
          if (hasSelection && !isPassword) {
            items.push({
              label: 'Copy',
              icon: <Icon name="copy" size={16} />,
              hint: shortcutLabel(['Mod', 'C']),
              onSelect: () => {
                el.focus({ preventScroll: true })
                if (selStart !== null && selEnd !== null) {
                  try { el.setSelectionRange(selStart, selEnd) } catch { /* ignore */ }
                }
                void copyText(selectedText, notify)
              },
            })
          }
          if (!isReadOnly) {
            items.push({
              label: 'Paste',
              icon: <Icon name="clipboard" size={16} />,
              hint: shortcutLabel(['Mod', 'V']),
              onSelect: () => {
                void navigator.clipboard.readText().then(
                  text => replaceTextInputRange(el, selStart, selEnd, text),
                  () => notify?.(t('Could not access the clipboard. Use the keyboard shortcut instead.')),
                )
              },
            })
          }
          if (items.length > 0) items.push({ kind: 'sep' })
          items.push({
            label: 'Select all',
            icon: <Icon name="select-all" size={16} />,
            hint: shortcutLabel(['Mod', 'A']),
            onSelect: () => {
              el.focus({ preventScroll: true })
              el.select()
            },
          })
        } else {
          const sel = window.getSelection()
          const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0).cloneRange() : null
          const selectedText = sel?.toString() ?? ''
          const hasSelection = selectedText.length > 0
          const restore = () => {
            el.focus({ preventScroll: true })
            if (range) {
              const s = window.getSelection()
              s?.removeAllRanges()
              s?.addRange(range)
            }
          }
          if (hasSelection) {
            items.push({
              label: 'Cut',
              icon: <Icon name="scissors" size={16} />,
              hint: shortcutLabel(['Mod', 'X']),
              onSelect: () => {
                restore()
                if (!document.execCommand?.('cut')) void copyText(selectedText, notify)
              },
            })
            items.push({
              label: 'Copy',
              icon: <Icon name="copy" size={16} />,
              hint: shortcutLabel(['Mod', 'C']),
              onSelect: () => {
                restore()
                void copyText(selectedText, notify)
              },
            })
          }
          items.push({
            label: 'Paste',
            icon: <Icon name="clipboard" size={16} />,
            hint: shortcutLabel(['Mod', 'V']),
            onSelect: () => {
              void navigator.clipboard.readText().then(
                text => {
                  restore()
                  document.execCommand?.('insertText', false, text)
                },
                () => notify?.(t('Could not access the clipboard. Use the keyboard shortcut instead.')),
              )
            },
          })
          items.push({ kind: 'sep' })
          items.push({
            label: 'Select all',
            icon: <Icon name="select-all" size={16} />,
            hint: shortcutLabel(['Mod', 'A']),
            onSelect: () => {
              el.focus({ preventScroll: true })
              document.execCommand?.('selectAll')
            },
          })
        }
      } else {
        const selectedText = window.getSelection()?.toString().trim() ?? ''
        if (selectedText) {
          items.push({
            label: 'Copy',
            icon: <Icon name="copy" size={16} />,
            hint: shortcutLabel(['Mod', 'C']),
            onSelect: () => void copyText(selectedText, notify),
          })
        }

        const rawHref = info.link?.getAttribute('href') ?? ''
        if (info.link && isSafeLinkHref(rawHref)) {
          const href = info.link.href || rawHref
          items.push({
            label: 'Open link',
            icon: <Icon name="external-link" size={16} />,
            onSelect: () => {
              if (rawHref.startsWith('#')) location.hash = rawHref
              else window.open(href, '_blank', 'noopener,noreferrer')
            },
          })
          items.push({
            label: 'Copy link',
            icon: <Icon name="link" size={16} />,
            onSelect: () => void copyText(href, notify),
          })
        }

        if (info.image?.src) {
          const imgSrc = info.image.src
          const imgAlt = info.image.alt
          items.push({
            label: 'Open image',
            icon: <Icon name="image" size={16} />,
            onSelect: () => { openLightbox({ src: imgSrc, alt: imgAlt }) },
          })
          if (/^https?:/i.test(imgSrc)) {
            items.push({
              label: 'Copy image address',
              icon: <Icon name="link" size={16} />,
              onSelect: () => void copyText(imgSrc, notify),
            })
          }
        }

        if (items.length > 0) items.push({ kind: 'sep' })

        const textSizeMenu = (isReader: boolean): MenuItem => {
          if (isReader && shell) {
            const scale = shell.readerScale
            return {
              label: 'Text size',
              icon: <Icon name="type" size={16} />,
              items: [
                {
                  label: 'Larger text',
                  icon: <Icon name="zoom-in" size={16} />,
                  disabled: scale >= READER_SCALE_MAX,
                  onSelect: () => window.dispatchEvent(new CustomEvent<ReaderScaleEventDetail>(READER_SCALE_EVENT, { detail: { direction: 1 } })),
                },
                {
                  label: 'Smaller text',
                  icon: <Icon name="zoom-out" size={16} />,
                  disabled: scale <= READER_SCALE_MIN,
                  onSelect: () => window.dispatchEvent(new CustomEvent<ReaderScaleEventDetail>(READER_SCALE_EVENT, { detail: { direction: -1 } })),
                },
                { kind: 'sep' },
                {
                  label: 'Reset text size',
                  disabled: scale === READER_SCALE_DEFAULT,
                  onSelect: () => window.dispatchEvent(new CustomEvent<ReaderScaleEventDetail>(READER_SCALE_EVENT, { detail: { reset: true } })),
                },
              ],
            }
          }
          const fontSize = getSettings().fontSize
          return {
            label: 'Text size',
            icon: <Icon name="type" size={16} />,
            items: [
              {
                label: 'Larger text',
                icon: <Icon name="zoom-in" size={16} />,
                disabled: fontSize >= TEXT_SIZE_MAX,
                onSelect: () => updateSettings({ fontSize: stepFontSize(getSettings().fontSize, 1) }),
              },
              {
                label: 'Smaller text',
                icon: <Icon name="zoom-out" size={16} />,
                disabled: fontSize <= TEXT_SIZE_MIN,
                onSelect: () => updateSettings({ fontSize: stepFontSize(getSettings().fontSize, -1) }),
              },
              { kind: 'sep' },
              {
                label: 'Reset text size',
                disabled: fontSize === DEFAULTS.fontSize,
                onSelect: () => updateSettings({ fontSize: DEFAULTS.fontSize }),
              },
            ],
          }
        }

        const dark = isDark(getSettings())
        const fullScreen = Boolean(document.fullscreenElement)

        if (shell && info.inSidebar) {
          items.push(
            { label: 'New page', icon: <Icon name="file" size={16} />, onSelect: shell.onNewPage },
            { label: 'New folder', icon: <Icon name="folder-plus" size={16} />, onSelect: shell.onNewFolder },
            { label: 'New board', icon: <Icon name="pencil" size={16} />, onSelect: shell.onNewBoard },
            { label: 'New database', icon: <Icon name="table" size={16} />, onSelect: shell.onNewDatabase },
          )
          if (shell.panelKind === 'vault') {
            items.push(
              { kind: 'sep' },
              { label: 'Expand all', icon: <Icon name="chevrons-up-down" size={16} />, onSelect: shell.onExpandAll },
              { label: 'Collapse all', icon: <Icon name="chevrons-down-up" size={16} />, onSelect: shell.onCollapseAll },
            )
          }
          items.push(
            { kind: 'sep' },
            { label: 'Search', icon: <Icon name="search" size={16} />, hint: bindingHint('search'), onSelect: shell.onSearch },
          )
        } else if (shell && info.inPageArea && shell.onPage) {
          if (!shell.reader) {
            items.push({ label: 'Find in page', icon: <Icon name="search" size={16} />, hint: commandHint('Find in page'), onSelect: shell.onFindInPage })
          }
          items.push({
            label: shell.reader ? 'Leave reader mode' : 'Reader mode',
            icon: <Icon name="book" size={16} />,
            hint: bindingHint('reader'),
            onSelect: shell.onToggleReader,
          })
          if (shell.onHistory) {
            items.push({ label: 'Version history', icon: <Icon name="history" size={16} />, onSelect: shell.onHistory })
          }
          items.push(
            { label: 'Page side panel', icon: <Icon name="panel-right" size={16} />, onSelect: shell.onTogglePagePanel },
            { kind: 'sep' },
            textSizeMenu(shell.reader),
            { kind: 'sep' },
            { label: 'Print / PDF', icon: <Icon name="printer" size={16} />, onSelect: () => window.print() },
          )
        } else if (shell) {
          items.push(
            { label: 'Back', icon: <Icon name="arrow-left" size={16} className="ds-flip" />, disabled: !shell.canBack, onSelect: shell.back },
            { label: 'Forward', icon: <Icon name="arrow-right" size={16} className="ds-flip" />, disabled: !shell.canForward, onSelect: shell.forward },
            { kind: 'sep' },
            { label: 'Search', icon: <Icon name="search" size={16} />, hint: bindingHint('search'), onSelect: shell.onSearch },
            { label: 'New page', icon: <Icon name="plus" size={16} />, onSelect: shell.onNewPage },
          )
          if (shell.routeName !== 'home') {
            items.push({ label: 'Home', icon: <Icon name="home" size={16} />, onSelect: shell.onHome })
          }
          if (shell.routeName !== 'settings') {
            items.push({ label: 'Settings', icon: <Icon name="settings" size={16} />, hint: commandHint('Open Settings'), onSelect: shell.onSettings })
          }
          items.push(
            { kind: 'sep' },
            { label: dark ? 'Light mode' : 'Dark mode', icon: <Icon name={dark ? 'sun' : 'moon'} size={16} />, onSelect: () => updateSettings({ theme: dark ? 'light' : 'dark' }) },
            {
              label: fullScreen ? 'Exit full screen' : 'Full screen',
              icon: <Icon name={fullScreen ? 'minimize' : 'maximize'} size={16} />,
              hint: commandHint('Full screen'),
              onSelect: () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined),
            },
            { label: 'Reload', icon: <Icon name="refresh" size={16} />, onSelect: () => location.reload() },
          )
        } else {
          if (info.inPublicShare) {
            items.push(
              textSizeMenu(false),
              { label: 'Print / PDF', icon: <Icon name="printer" size={16} />, onSelect: () => window.print() },
              { kind: 'sep' },
            )
          }
          items.push(
            { label: dark ? 'Light mode' : 'Dark mode', icon: <Icon name={dark ? 'sun' : 'moon'} size={16} />, onSelect: () => updateSettings({ theme: dark ? 'light' : 'dark' }) },
            { label: 'Reload', icon: <Icon name="refresh" size={16} />, onSelect: () => location.reload() },
          )
        }
      }

      const cleaned = cleanSeparators(items)
      if (cleaned.length > 0) setMenu({ anchor, items: cleaned })
    }

    window.addEventListener('contextmenu', onContextMenu)
    return () => window.removeEventListener('contextmenu', onContextMenu)
  }, [])

  if (!menu) return null
  return <Menu anchor={menu.anchor} items={menu.items} onClose={() => setMenu(null)} />
}
