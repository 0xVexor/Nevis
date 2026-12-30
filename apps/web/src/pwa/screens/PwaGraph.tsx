import { Button, ChipButton, Icon, SearchField, dirOf } from '../../ds'
import { t } from '../../i18n'
import { useGraphData } from '../../shared/hooks/useGraphData'
import { useGraphEngine, type GraphNode } from '../../shell/graph/useGraphEngine'
import { PageIcon } from '../../shell/PageIcon'
import type { Workspace } from '../../workspace'
import { PWA_FEATURES } from '../featurePolicy'

/**
 * Installed PWA Graph presentation (matching native iOS GraphScreen.swift).
 * Reuses the shared graph canvas & worker engine while owning touch-friendly top controls,
 * search suggestions, subtle stats badge, and bottom selected-node sheet card.
 */
export function PwaGraph({ ws, currentId }: { ws: Workspace; currentId?: string }) {
  const data = useGraphData(ws, {
    includeDatabases: PWA_FEATURES.databases,
    includeBoards: PWA_FEATURES.boards,
  })
  const eng = useGraphEngine({
    currentId,
    pages: data.pages,
    edges: data.edges,
    relationPages: data.relationPages,
    relationEdges: data.relationEdges,
    onClose: data.closeGraph,
  })

  const row = (n: GraphNode) => (
    <button
      key={n.id}
      type="button"
      className="gr-row"
      data-on={n.id === eng.hover || undefined}
      dir={dirOf(n.title)}
      onClick={() => eng.goTo(n.id)}
    >
      <span className="gr-row-ic" aria-hidden="true">
        {(() => {
          const page = eng.pageById.get(n.id)
          return page ? <PageIcon page={page} /> : <Icon name="file-text" size={14} />
        })()}
      </span>
      <span dir="auto">{n.title}</span>
    </button>
  )

  const relationToggle = data.relationEdges.length > 0 && (
    <div className="gr-tags" role="group" aria-label={t('Database links')}>
      <ChipButton aria-pressed={eng.showRelations} icon={<Icon name="relation" size={12} />} onClick={() => eng.setShowRelations(!eng.showRelations)}>
        {t('Relations')} <span className="dv-count">{eng.num(data.relationEdges.length)}</span>
      </ChipButton>
    </div>
  )

  return (
    <div data-testid="graph" style={{ display: 'contents' }}>
      <div className="gr" role="region" aria-label={t('Graph')}>
        {eng.picked.pages.length === 0 ? (
          <div className="gr-none">
            <div className="ds-empty ds-empty--framed">
              <Icon name="graph" />
              <b>{t('No links yet')}</b>
              <span>{t('Link pages with [[ or @ and they appear here, joined by their links.')}</span>
              {relationToggle}
            </div>
          </div>
        ) : (
          <div className="gr-stage" ref={eng.stage} data-has-sel={eng.selNode ? '' : undefined}>
            <canvas
              ref={eng.canvas}
              className="gr-canvas"
              data-grabbing={eng.dragging || undefined}
              aria-label={t('Map of {n} pages and {m} links', { n: eng.num(eng.picked.pages.length), m: eng.num(eng.picked.edges.length) })}
              role="img"
              style={eng.hovered ? { cursor: 'var(--cursor-hand, pointer)' } : undefined}
              {...eng.canvasHandlers}
            />
            {!eng.scene && (
              <div className="gr-loading" role="status">
                {t('Arranging the map…')}
              </div>
            )}

            <div className="ios-gr-controls">
              <SearchField
                value={eng.query}
                onChange={eng.setQuery}
                onEnter={() => eng.found[0] && eng.goTo(eng.found[0].id)}
                label={t('Find a page')}
                placeholder={t('Find a page…')}
                clearLabel={t('Clear')}
                className="ios-gr-search"
              />
              {eng.rootPage && (
                <button
                  type="button"
                  className={'ios-gr-pill' + (eng.scope === 'local' ? ' is-active' : '')}
                  aria-pressed={eng.scope === 'local'}
                  onClick={() => eng.setScope(eng.scope === 'local' ? 'all' : 'local')}
                >
                  {eng.scope === 'local' ? t('Around a page') : t('All')}
                </button>
              )}
              <button
                type="button"
                className="ios-ds-icon-btn ios-gr-fit"
                aria-label={t('Fit to screen')}
                onClick={() => eng.fit(true)}
              >
                <Icon name="maximize" size={16} />
              </button>
            </div>
            {eng.q && (
              <div className="ios-gr-found" role="list" aria-label={t('{n} pages found', { n: eng.num(eng.matches.size) })}>
                {eng.found.length ? eng.found.map(n => row(n)) : <p className="gr-note">{t('No page with that name is on the map')}</p>}
                {eng.matches.size > eng.found.length && <p className="gr-note">{t('{n} more lit on the map', { n: eng.num(eng.matches.size - eng.found.length) })}</p>}
              </div>
            )}
            <div className="ios-gr-stats" aria-label={t('Map')}>
              <span>{eng.num(eng.picked.pages.length)} {t(eng.picked.pages.length === 1 ? 'page' : 'pages')}</span>
              <span aria-hidden="true">·</span>
              <span>{eng.num(eng.picked.edges.length)} {t(eng.picked.edges.length === 1 ? 'link' : 'links')}</span>
            </div>
            {eng.selNode && (
              <aside className="ios-gr-selected" aria-label={eng.selNode.title}>
                <div className="gr-card-head" dir={dirOf(eng.selNode.title)}>
                  <span className="gr-card-ic">{eng.selPage ? <PageIcon page={eng.selPage} /> : <Icon name="file-text" />}</span>
                  <span className="gr-card-title">
                    <b dir="auto">{eng.selNode.title}</b>
                    <small>{t(eng.selNode.deg === 1 ? '1 link' : '{n} links', { n: eng.num(eng.selNode.deg) })}</small>
                  </span>
                  <button type="button" className="ios-ds-icon-btn" aria-label={t('Close')} onClick={() => eng.setSel(null)}>
                    <Icon name="x" size={16} />
                  </button>
                </div>
                <div className="gr-card-acts">
                  <Button variant="primary" size="sm" icon={<Icon name="arrow-up-right" size={15} className="ds-flip" />} onClick={() => data.openNode(eng.selNode!.id)}>
                    {t('Open page')}
                  </Button>
                  <Button size="sm" icon={<Icon name="graph" size={15} />} onClick={() => eng.exploreFrom(eng.selNode!.id)} disabled={eng.scope === 'local' && eng.root === eng.selNode.id}>
                    {t('Explore from here')}
                  </Button>
                </div>
                {(eng.conn.to.length > 0 || eng.conn.from.length > 0) && (
                  <div className="ios-gr-neighbors">
                    {[...eng.conn.to, ...eng.conn.from].slice(0, 8).map(n => (
                      <button key={n.id} type="button" className="ios-gr-chip" onClick={() => eng.goTo(n.id)}>
                        <span dir="auto">{n.title}</span>
                      </button>
                    ))}
                  </div>
                )}
              </aside>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
