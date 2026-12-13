import { Extension } from '@tiptap/core'
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

const TEXTBLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, pre'
const INTERACTIVE_SELECTOR =
  'a[href], .page-link, [role="link"], button, .toggle-btn, .callout-ic, label, input, select, textarea, .file-card, .file-audio-card, .drawing-block, .mermaid-block, .math-block, .code-lang, .code-lang-btn'

function findTextBlockAtCoords(view: EditorView, clientX: number, clientY: number): HTMLElement | null {
  const hit = document.elementFromPoint(clientX, clientY)
  if (hit instanceof Element && view.dom.contains(hit)) {
    const direct = hit.closest(TEXTBLOCK_SELECTOR)
    if (direct instanceof HTMLElement && view.dom.contains(direct) && direct.getBoundingClientRect().height > 0) {
      return direct
    }
  }
  const candidates = Array.from(view.dom.querySelectorAll(TEXTBLOCK_SELECTOR))
  let best: HTMLElement | null = null
  let bestDist = Infinity
  for (const el of candidates) {
    if (!(el instanceof HTMLElement)) continue
    const r = el.getBoundingClientRect()
    if (r.height <= 0 || r.width <= 0) continue
    if (clientY >= r.top - 4 && clientY <= r.bottom + 4) {
      const dx = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0
      if (dx < bestDist) {
        bestDist = dx
        best = el
      }
    }
  }
  if (best) return best
  for (const el of candidates) {
    if (!(el instanceof HTMLElement)) continue
    const r = el.getBoundingClientRect()
    if (r.height <= 0 || r.width <= 0) continue
    const dy = clientY < r.top ? r.top - clientY : clientY - r.bottom
    if (dy <= 18 && dy < bestDist) {
      bestDist = dy
      best = el
    }
  }
  return best
}

function caretRangeFromCoords(x: number, y: number): { node: Node; offset: number } | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
  }
  if (typeof document.caretRangeFromPoint === 'function') {
    const r = document.caretRangeFromPoint(x, y)
    if (r) return { node: r.startContainer, offset: r.startOffset }
  }
  if (typeof doc.caretPositionFromPoint === 'function') {
    const p = doc.caretPositionFromPoint(x, y)
    if (p) return { node: p.offsetNode, offset: p.offset }
  }
  return null
}

/**
 * Resolves the exact ProseMirror caret position for `(clientX, clientY)`, clamping inside the
 * tapped textblock so WebKit's RTL tap snap cannot jump to the following paragraph.
 */
export function caretPosAtCoords(view: EditorView, clientX: number, clientY: number): number | null {
  const blockEl = findTextBlockAtCoords(view, clientX, clientY)
  if (!blockEl) {
    const hit = view.posAtCoords({ left: clientX, top: clientY })
    return hit ? hit.pos : null
  }
  const r = blockEl.getBoundingClientRect()
  const cx = Math.max(r.left + 2, Math.min(r.right - 2, clientX))
  const cy = Math.max(r.top + 2, Math.min(r.bottom - 2, clientY))

  if (!blockEl.textContent) {
    try {
      const pos = view.posAtDOM(blockEl, 0)
      return TextSelection.near(view.state.doc.resolve(pos)).head
    } catch {
      return null
    }
  }

  const domPoint = caretRangeFromCoords(cx, cy)
  if (domPoint && blockEl.contains(domPoint.node)) {
    try {
      const rawPos = view.posAtDOM(domPoint.node, domPoint.offset)
      return TextSelection.near(view.state.doc.resolve(rawPos)).head
    } catch {}
  }

  const rtl = getComputedStyle(blockEl).direction === 'rtl'
  const nearEndEdge = rtl ? cx <= r.left + 24 : cx >= r.right - 24
  if (nearEndEdge) {
    try {
      const rawEnd = view.posAtDOM(blockEl, blockEl.childNodes.length)
      return TextSelection.near(view.state.doc.resolve(rawEnd), -1).head
    } catch {}
  }

  const fallback = view.posAtCoords({ left: cx, top: cy })
  return fallback ? fallback.pos : null
}

export const CaretPlacementFix = Extension.create({
  name: 'caretPlacementFix',
  addProseMirrorPlugins() {
    const editor = this.editor
    let downX = 0
    let downY = 0
    let moved = false
    return [
      new Plugin({
        key: new PluginKey('caretPlacementFix'),
        props: {
          handleDOMEvents: {
            touchstart(_view, event) {
              const t = event.touches[0]
              if (!t || event.touches.length !== 1) { moved = true; return false }
              downX = t.clientX
              downY = t.clientY
              moved = false
              return false
            },
            touchmove(_view, event) {
              const t = event.touches[0]
              if (t && Math.hypot(t.clientX - downX, t.clientY - downY) > 10) moved = true
              return false
            },
            mousedown(_view, event) {
              downX = event.clientX
              downY = event.clientY
              moved = false
              return false
            },
            mousemove(_view, event) {
              if (event.buttons && Math.hypot(event.clientX - downX, event.clientY - downY) > 8) moved = true
              return false
            },
            click(view, event) {
              if (!editor.isEditable || moved || event.detail > 1) return false
              if (view.state.selection instanceof NodeSelection) return false
              const winSel = window.getSelection()
              if (winSel && !winSel.isCollapsed) return false
              if (event.target instanceof Element && event.target.closest(INTERACTIVE_SELECTOR)) return false

              const lastEl = view.dom.lastElementChild
              if (lastEl && event.clientY > lastEl.getBoundingClientRect().bottom + 4) return false

              const targetPos = caretPosAtCoords(view, event.clientX, event.clientY)
              if (targetPos == null) return false
              const domMatches = (() => {
                if (!winSel?.focusNode) return false
                try { return view.posAtDOM(winSel.focusNode, winSel.focusOffset) === targetPos }
                catch { return false }
              })()
              if (targetPos === view.state.selection.head) {
                if (domMatches) return false
                try {
                  const domAt = view.domAtPos(targetPos)
                  winSel?.collapse(domAt.node, domAt.offset)
                  return true
                } catch {
                  return false
                }
              }
              const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, targetPos))
              view.dispatch(tr)
              return true
            },
          },
        },
      }),
    ]
  },
})
