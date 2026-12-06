import { Icon } from '../ds'
import { t } from '../i18n'
import type { DocNode } from '../shell/docNode'
import type { Page } from '../shell/model'
import { ago } from '../shell/ago'

function summary(content: unknown): string {
  let text = ''
  const visit = (node: DocNode) => {
    if (text.length > 160) return
    if (typeof node.text === 'string') text += node.text
    node.content?.forEach(visit)
    if (['paragraph', 'heading', 'listItem'].includes(node.type ?? '')) text += ' '
  }
  if (content && typeof content === 'object') visit(content as DocNode)
  return text.replace(/\s+/g, ' ').trim().slice(0, 160)
}

export function MobileHomeStudy({ pages, onOpen, onNew, onAll, onDailyNote, onQuickVoice }: { pages: Page[]; onOpen: (id: string) => void; onNew: () => void; onAll: () => void; onDailyNote?: () => void; onQuickVoice?: () => void }) {
  const documents = pages.filter(p => !p.deletedAt && p.kind !== 'folder' && !p.database).sort((a, b) => b.updatedAt - a.updatedAt)
  const latest = documents[0]
  return <div className="mobile-home-study" data-testid="mobile-home-study">
    {(onDailyNote || onQuickVoice) && (
      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        {onDailyNote && <button type="button" className="ds-btn ds-btn--sm ds-btn--ghost" style={{ flex: 1 }} onClick={onDailyNote} data-testid="mobile-daily-note"><Icon name="calendar" size={15} />{t("Today's note")}</button>}
        {onQuickVoice && <button type="button" className="ds-btn ds-btn--sm ds-btn--ghost" style={{ flex: 1 }} onClick={onQuickVoice} data-testid="mobile-quick-voice"><Icon name="mic" size={15} />{t('Voice note')}</button>}
      </div>
    )}
    <section className="mhs-continue" aria-labelledby="mhs-continue-title">
      <h1 id="mhs-continue-title">{t('Continue writing')}</h1>
      {latest ? <button className="mhs-card" onClick={() => onOpen(latest.id)}>
        <span className="mhs-card-meta"><Icon name="file" size={15} />{t('Last edited')}</span>
        <strong dir="auto">{latest.title || t('Untitled')}</strong>
        <span className="mhs-excerpt" dir="auto">{summary(latest.content) || t('Empty page')}</span>
        <span className="mhs-arrow"><Icon name="arrow-right" size={19} className="ds-flip" /></span>
      </button> : <button className="mhs-card mhs-empty" onClick={onNew}>
        <span className="mhs-card-meta"><Icon name="file" size={15} />{t('New page')}</span>
        <strong>{t('Your first note')}</strong><span className="mhs-arrow"><Icon name="plus" size={19} /></span>
      </button>}
    </section>
    <section className="mhs-recent" aria-labelledby="mhs-recent-title">
      <header><h2 id="mhs-recent-title">{t('Recent pages')}</h2><button onClick={onAll}>{t('All pages')}<Icon name="arrow-right" size={16} className="ds-flip" /></button></header>
      {documents.slice(1, 3).map(page => <button className="mhs-row" key={page.id} onClick={() => onOpen(page.id)}><Icon name="file" size={17} /><strong dir="auto">{page.title || t('Untitled')}</strong><time>{ago(page.updatedAt)}</time></button>)}
    </section>
  </div>
}
