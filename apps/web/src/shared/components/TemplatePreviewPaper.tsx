import { Icon } from '../../ds'
import { iconNode } from '../../ds/iconSet'
import { t } from '../../i18n'
import type { TemplateBlock, TemplateChoice } from '../hooks/useTemplatesController'

const Line = ({ width }: { width: number }) => <i className="tpl-line" style={{ inlineSize: width + '%' }} />

function BoardSketch() {
  return (
    <svg className="tpl-board" viewBox="0 0 360 190" aria-hidden="true">
      <rect x="24" y="26" width="104" height="52" rx="10" />
      <path d="M46 47h60M46 59h42" opacity="0.55" />
      <polygon points="180,20 226,52 180,84 134,52" />
      <path d="M128 52h6M226 52h18" />
      <rect x="244" y="26" width="94" height="52" rx="10" />
      <path d="M262 47h58M262 59h36" opacity="0.55" />
      <path d="M180 84v32m0 0-5-6m5 6 5-6" />
      <rect x="112" y="118" width="136" height="50" rx="10" />
      <path d="M134 138h92M134 150h64" opacity="0.55" />
    </svg>
  )
}

function DatabaseSketch() {
  return (
    <div className="tpl-db" aria-hidden="true">
      <b>{t('Title')}</b><b>{t('Status')}</b><b>{t('Tags')}</b>
      <span><Line width={72} /></span><span><i className="tpl-pill" data-tone="accent" /></span><span><Line width={55} /></span>
      <span><Line width={58} /></span><span><i className="tpl-pill" data-tone="muted" /></span><span><Line width={64} /></span>
      <span><Line width={82} /></span><span><i className="tpl-pill" data-tone="accent" /></span><span><Line width={45} /></span>
    </div>
  )
}

function PaperBlock({ block: b }: { block: TemplateBlock }) {
  switch (b.kind) {
    case 'heading': return b.level <= 1 ? <h2 className="tpl-h tpl-h--1" dir="auto">{b.text}</h2> : <h3 className="tpl-h" dir="auto">{b.text}</h3>
    case 'text': return b.text ? <p className="tpl-p" dir="auto">{b.text} <Line width={28} /></p> : <Line width={72} />
    case 'quote': return <blockquote className="tpl-quote" dir="auto">{b.text || <Line width={60} />}</blockquote>
    case 'hr': return <hr className="tpl-hr" />
    case 'list': {
      const Tag = b.ordered ? 'ol' : 'ul'
      return <Tag className="tpl-list">{b.items.map((x, i) => <li key={i} dir="auto">{x || <Line width={52} />}</li>)}</Tag>
    }
    case 'tasks': return <div className="tpl-tasks">{b.items.map((x, i) => <span key={i} className="tpl-task" dir="auto"><span className="ds-check" aria-hidden="true" />{x.text || <Line width={48} />}</span>)}</div>
    case 'toggle': return <span className="tpl-toggle" dir="auto"><Icon name="chevron-right" size={14} className="ds-flip" /><span>{b.text}</span></span>
    case 'callout': return <div className="tpl-callout" dir="auto">{iconNode(`i:${b.icon}`, 15, <Icon name="callout" size={15} />)}<span>{b.text || <Line width={42} />}</span></div>
    case 'code': return <div className="tpl-code-box" dir="ltr"><span className="tpl-code-lang">{b.language}</span><pre className="tpl-code">{b.text}</pre></div>
    case 'math': return <div className="tpl-math" dir="ltr"><span className="tpl-math-badge">fx</span><code>{b.text}</code></div>
    case 'table': return <div className="tpl-table" style={{ gridTemplateColumns: `repeat(${b.head.length || 2}, 1fr)` }}>{b.head.map((h, i) => <b key={i} dir="auto">{h}</b>)}{Array.from({ length: b.rows * b.head.length }, (_, i) => <span key={i} />)}</div>
  }
}

/**
 * Presentation-neutral miniature document preview rendered from ProseMirror template blocks.
 */
export function TemplatePreviewPaper({ choice }: { choice: TemplateChoice }) {
  return (
    <>
      <span className="tpl-paper-icon">{choice.icon}</span>
      <p className="tpl-paper-title" dir="auto" data-empty={!choice.pageTitle?.trim() || undefined}>{choice.pageTitle?.trim() || t('Untitled')}</p>
      {choice.starter === 'board' ? (
        <BoardSketch />
      ) : choice.starter === 'database' ? (
        <DatabaseSketch />
      ) : !choice.blocks?.length ? (
        <div className="tpl-blank">
          <p className="tpl-paper-hint">{t('Start writing, or press / for blocks')}</p>
          <Line width={66} />
          <Line width={48} />
        </div>
      ) : (
        choice.blocks.map((b, i) => <PaperBlock key={i} block={b} />)
      )}
    </>
  )
}
