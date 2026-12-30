import { useState } from 'react'
import { Button, MobileSheet } from '../../ds'
import { t } from '../../i18n'
import { TemplatePreviewPaper } from '../../shared/components/TemplatePreviewPaper'
import { useTemplatesController, type TemplateChoice } from '../../shared/hooks/useTemplatesController'
import type { Workspace } from '../../workspace'
import { PWA_FEATURES } from '../featurePolicy'

/**
 * Installed PWA Templates presentation.
 * Owns touch-friendly starter card grid and bottom preview sheet with primary action button.
 */
export function PwaTemplates({ ws }: { ws: Workspace }) {
  const [sheetOpen, setSheetOpen] = useState(false)
  const { empty, ready, current, setCurrent, chosen, creating, useChoice } = useTemplatesController(ws, {
    includeDatabase: PWA_FEATURES.databases,
    includeBoard: PWA_FEATURES.boards,
  })

  const card = (c: TemplateChoice) => (
    <button
      key={c.id}
      type="button"
      data-id={c.id}
      data-testid={`template-${c.id}`}
      className={'ios-tpl-card' + (c.id === current ? ' is-active' : '')}
      onClick={() => { setCurrent(c.id); setSheetOpen(true) }}
    >
      <span className="ios-tpl-card-ic">{c.icon}</span>
      <b dir="auto">{c.title}</b>
      <small dir="auto">{c.hint}</small>
    </button>
  )

  return (
    <div className="ios-tpl-screen" data-testid="templates">
      <header className="ios-tpl-head">
        <h1>{t('Templates')}</h1>
        <p>{t('Pick a starting point. The preview shows what the new page will contain.')}</p>
      </header>
      <section className="ios-tpl-section">
        <h2 className="ios-tpl-caption">{t('Start empty')}</h2>
        <div className="ios-tpl-grid">{empty.map(card)}</div>
      </section>
      <section className="ios-tpl-section">
        <h2 className="ios-tpl-caption">{t('Ready-made pages')}</h2>
        <div className="ios-tpl-grid">{ready.map(card)}</div>
      </section>
      <MobileSheet open={sheetOpen} title={chosen.title} onClose={() => setSheetOpen(false)}>
        <div className="ios-tpl-sheet">
          <p className="ios-tpl-sheet-hint" dir="auto">{chosen.hint}</p>
          <div className="tpl-paper ios-tpl-paper">
            <TemplatePreviewPaper choice={chosen} />
          </div>
          <Button variant="primary" className="ios-tpl-use-btn" data-testid="tpl-use" disabled={creating} onClick={() => { setSheetOpen(false); useChoice(chosen) }}>
            {chosen.action}
          </Button>
        </div>
      </MobileSheet>
    </div>
  )
}
