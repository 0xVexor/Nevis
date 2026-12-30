const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'email', 'tel', 'password', 'number'])

export function isTextInputElement(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false
  const tag = el.tagName?.toUpperCase()
  if (tag === 'TEXTAREA') return true
  if (tag !== 'INPUT') return false
  const rawType = ((el as HTMLInputElement).type || el.getAttribute?.('type') || 'text').toLowerCase()
  return TEXT_INPUT_TYPES.has(rawType)
}

export function isTouchContextMenu(event: { pointerType?: string }): boolean {
  return event.pointerType === 'touch'
}

export function isSafeLinkHref(href: string): boolean {
  const trimmed = href.trim()
  if (!trimmed) return false
  if (trimmed.startsWith('#')) return true
  try {
    const parsed = new URL(trimmed, 'https://nevis.invalid')
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:'
  } catch {
    return false
  }
}

export interface ContextClassification {
  insideMenu: boolean
  editable: HTMLInputElement | HTMLTextAreaElement | HTMLElement | null
  link: HTMLAnchorElement | null
  image: HTMLImageElement | null
  inSidebar: boolean
  inPageArea: boolean
  inPublicShare: boolean
}

export function classifyContextTarget(target: Element): ContextClassification {
  const insideMenu = Boolean(target.closest('.ds-menu, .ds-pop, .slash-menu'))
  let editable: HTMLInputElement | HTMLTextAreaElement | HTMLElement | null = null
  const inputOrArea = target.closest('input, textarea')
  if (isTextInputElement(inputOrArea)) {
    editable = inputOrArea
  } else {
    const ce = target.closest<HTMLElement>('[contenteditable="true"], [contenteditable=""]')
    if (ce && ce.isContentEditable) editable = ce
  }
  const link = target.closest<HTMLAnchorElement>('a[href]')
  const image = target.closest<HTMLImageElement>('img[src]')
  const inSidebar = Boolean(target.closest('#workspace-context, .context-panel'))
  const inPageArea = Boolean(target.closest('.page, .page-cols, .page-drawer') || target.closest('.scroller, .dv-peek-body')?.querySelector('.page'))
  const inPublicShare = Boolean(target.closest('.public-share-shell'))
  return { insideMenu, editable, link, image, inSidebar, inPageArea, inPublicShare }
}
