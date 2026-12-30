import { useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { motion } from 'motion/react'
import { Button, Screen, useMenu, useUIMotion } from '../../ds'
import { t } from '../../i18n'
import { TemplatePreviewPaper } from '../../shared/components/TemplatePreviewPaper'
import { useTemplatesController, type TemplateChoice } from '../../shared/hooks/useTemplatesController'
import type { Workspace } from '../../workspace'

/**
 * Browser Web & Tauri Desktop Templates presentation.
 * Owns split-pane listbox + live miniature preview stage, keyboard navigation
 * (ArrowUp/ArrowDown/Home/End/Enter), double-click creation, and context menus.
 */
export function WebTemplates({ ws }: { ws: Workspace }) {
  const motionOf = useUIMotion()
  const { open: openMenu, menu } = useMenu()
  const list = useRef<HTMLDivElement>(null)
  const { empty, ready, choices, current, setCurrent, chosen, creating, useChoice } = useTemplatesController(ws, { includeDatabase: true })

  const move = (e: ReactKeyboardEvent) => {
    const i = choices.findIndex(c => c.id === current)
    const next = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? choices.length - 1 : -2
    if (next === -2) return
    e.preventDefault()
    const id = choices[Math.max(0, Math.min(choices.length - 1, next))]!.id
    setCurrent(id)
    list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus()
  }

  const option = (c: TemplateChoice) => (
    <button
      key={c.id}
      type="button"
      role="option"
      data-id={c.id}
      data-testid={`template-${c.id}`}
      aria-selected={c.id === current}
      tabIndex={c.id === current ? 0 : -1}
      className="tpl-option"
      onContextMenu={e => { setCurrent(c.id); openMenu([{ label: c.action, onSelect: () => useChoice(c) }], e) }}
      onClick={() => setCurrent(c.id)}
      onDoubleClick={() => useChoice(c)}
      onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), useChoice(c))}
    >
      <span className="tpl-option-ic">{c.icon}</span>
      <span className="tpl-option-text"><b dir="auto">{c.title}</b><small dir="auto">{c.hint}</small></span>
    </button>
  )

  return (
    <Screen width="wide" fill title={t('Templates')} description={t('Pick a starting point. The preview shows what the new page will contain.')}>
      {menu}
      <div className="tpl" data-testid="templates">
        <div ref={list} className="tpl-choices" role="listbox" aria-label={t('Templates')} onKeyDown={move}>
          <div role="group" aria-labelledby="tpl-empty"><h2 id="tpl-empty" className="tpl-group">{t('Start empty')}</h2>{empty.map(option)}</div>
          <div role="group" aria-labelledby="tpl-ready"><h2 id="tpl-ready" className="tpl-group">{t('Ready-made pages')}</h2>{ready.map(option)}</div>
        </div>
        <section className="tpl-preview" aria-label={t('Preview')} aria-live="polite">
          <header className="tpl-preview-head">
            <div className="tpl-preview-title">
              <span className="tpl-option-ic tpl-option-ic--lg">{chosen.icon}</span>
              <div><h2 dir="auto">{chosen.title}</h2><p dir="auto">{chosen.hint}</p></div>
            </div>
            <Button variant="primary" data-testid="tpl-use" disabled={creating} onClick={() => useChoice(chosen)}>{chosen.action}</Button>
          </header>
          <div className="tpl-stage">
            <motion.div
              key={chosen.id}
              className="tpl-paper"
              initial={motionOf.reduced ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={motionOf.transition}
            >
              <TemplatePreviewPaper choice={chosen} />
            </motion.div>
          </div>
        </section>
      </div>
    </Screen>
  )
}
