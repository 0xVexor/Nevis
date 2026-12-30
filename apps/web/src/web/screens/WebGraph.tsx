import type { MouseEvent, ReactNode } from 'react'
import { Button, ChipButton, Icon, IconButton, SearchField, Stats, Tag, dirOf, useMenu } from '../../ds'
import { t } from '../../i18n'
import { useGraphData } from '../../shared/hooks/useGraphData'
import { useGraphEngine, type GraphNode } from '../../shell/graph/useGraphEngine'
import { PageIcon } from '../../shell/PageIcon'
import type { Workspace } from '../../workspace'

/**
 * Browser Web & Tauri Desktop Graph presentation.
 * Consumes the shared graph data & canvas engine while owning desktop floating panels
 * (search/scope/depth/tags, most-connected/selected-node sidebar card, zoom controls, stats, context menu).
 */
export function WebGraph({ ws, currentId }: { ws: Workspace; currentId?: string }) {
  const { open: openMenu, menu } = useMenu()
  const data = useGraphData(ws)

  const eng = useGraphEngine({
    currentId,
    pages: data.pages,
    edges: data.edges,
    relationPages: data.relationPages,
    relationEdges: data.relationEdges,
    onClose: data.closeGraph,
    onNodeContextMenu: (id, event) => nodeMenu(id, event),
    onCanvasContextMenu: event => openMenu([
      { label: 'Fit graph', icon: <Icon name="maximize" size={16} />, onSelect: () => eng.fit(true) },
      { label: 'Zoom in', icon: <Icon name="zoom-in" size={16} />, onSelect: () => eng.zoomAt(1.3) },
      { label: 'Zoom out', icon: <Icon name="zoom-out" size={16} />, onSelect: () => eng.zoomAt(1 / 1.3) },
    ], event),
  })

  const nodeMenu = (id: string, event: MouseEvent) => openMenu([
    { label: 'Open page', icon: <Icon name="arrow-up-right" className="ds-flip" />, onSelect: () => data.openNode(id) },
    { label: 'Explore from here', icon: <Icon name="graph" />, disabled: eng.scope === 'local' && eng.root === id, onSelect: () => eng.exploreFrom(id) },
  ], event)

  const row = (n: GraphNode, trailing?: ReactNode) => (
    <button
      key={n.id}
      type="button"
      className="gr-row"
      data-on={n.id === eng.hover || undefined}
      dir={dirOf(n.title)}
      onPointerEnter={() => { eng.hoverRef.current = null; eng.setHover(n.id) }}
      onPointerLeave={() => { eng.hoverRef.current = null; eng.setHover(null) }}
      onFocus={() => { eng.hoverRef.current = null; eng.setHover(n.id) }}
      onBlur={() => { eng.hoverRef.current = null; eng.setHover(null) }}
      onClick={() => eng.goTo(n.id)}
      onContextMenu={e => nodeMenu(n.id, e)}
    >
      <span className="gr-row-ic" aria-hidden="true">
        {(() => {
          const page = eng.pageById.get(n.id)
          return page ? <PageIcon page={page} /> : <Icon name="file-text" size={14} />
        })()}
      </span>
      <span dir="auto">{n.title}</span>
      {trailing}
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

            <div className="gr-panel gr-find">
              <SearchField
                value={eng.query}
                onChange={eng.setQuery}
                onEnter={() => eng.found[0] && eng.goTo(eng.found[0].id)}
                label={t('Find a page')}
                placeholder={t('Find a page…')}
                clearLabel={t('Clear')}
                className="gr-search"
              />
              {eng.q && (
                <div className="gr-found" role="list" aria-label={t('{n} pages found', { n: eng.num(eng.matches.size) })}>
                  {eng.found.length ? eng.found.map(n => row(n)) : <p className="gr-note">{t('No page with that name is on the map')}</p>}
                  {eng.matches.size > eng.found.length && <p className="gr-note">{t('{n} more lit on the map', { n: eng.num(eng.matches.size - eng.found.length) })}</p>}
                </div>
              )}
              <div className="ds-seg gr-scope" role="group" aria-label={t('Show')}>
                <button type="button" aria-pressed={eng.scope === 'all'} onClick={() => eng.setScope('all')}>
                  {t('Whole workspace')}
                </button>
                <button type="button" aria-pressed={eng.scope === 'local'} disabled={!eng.rootPage} onClick={() => eng.setScope('local')}>
                  {t('Around a page')}
                </button>
              </div>
              {eng.scope === 'local' && eng.rootPage && (
                <div className="gr-around">
                  <span className="gr-around-page" dir="auto">
                    {eng.rootPage.title || t('Untitled')}
                  </span>
                  <div className="ds-seg" role="group" aria-label={t('Links away')}>
                    {([1, 2, 3] as const).map(d => (
                      <button key={d} type="button" aria-pressed={eng.depth === d} title={t('{n} links away', { n: d })} onClick={() => eng.setDepth(d)}>
                        {eng.num(d)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {relationToggle}
              {eng.tags.length > 0 && (
                <div className="gr-tags" role="group" aria-label={t('Light up a tag')}>
                  {eng.tags.map(x => (
                    <ChipButton key={x} aria-pressed={eng.tag === x} icon={<Icon name="hash" size={12} />} onClick={() => eng.setTag(eng.tag === x ? null : x)}>
                      <span dir="auto">{x}</span>
                    </ChipButton>
                  ))}
                </div>
              )}
            </div>

            <aside className="gr-panel gr-card" aria-label={eng.selNode ? eng.selNode.title : t('Most connected')}>
              {eng.selNode ? (
                <>
                  <div className="gr-card-head" dir={dirOf(eng.selNode.title)}>
                    <span className="gr-card-ic">{eng.selPage ? <PageIcon page={eng.selPage} /> : <Icon name="file-text" />}</span>
                    <span className="gr-card-title">
                      <b dir="auto">{eng.selNode.title}</b>
                      <small>{t(eng.selNode.deg === 1 ? '1 link' : '{n} links', { n: eng.num(eng.selNode.deg) })}</small>
                    </span>
                    <IconButton label={t('Close')} onClick={() => eng.setSel(null)}>
                      <Icon name="x" size={16} />
                    </IconButton>
                  </div>
                  {eng.selPage?.tags?.length ? (
                    <div className="gr-card-tags">
                      {eng.selPage.tags.map(x => (
                        <Tag key={x} label={x} />
                      ))}
                    </div>
                  ) : null}
                  <div className="gr-card-acts">
                    <Button variant="primary" size="sm" icon={<Icon name="arrow-up-right" size={15} className="ds-flip" />} onClick={() => data.openNode(eng.selNode!.id)}>
                      {t('Open page')}
                    </Button>
                    <Button size="sm" icon={<Icon name="graph" size={15} />} onClick={() => eng.exploreFrom(eng.selNode!.id)} disabled={eng.scope === 'local' && eng.root === eng.selNode.id}>
                      {t('Explore from here')}
                    </Button>
                  </div>
                  <div className="gr-lists">
                    <section aria-labelledby="gr-to">
                      <h3 id="gr-to">
                        {t('Links to')} <span>{eng.num(eng.conn.to.length)}</span>
                      </h3>
                      {eng.conn.to.length ? eng.conn.to.map(n => row(n)) : <p className="gr-note">{t('This page links to no other page')}</p>}
                    </section>
                    <section aria-labelledby="gr-from">
                      <h3 id="gr-from">
                        {t('Linked from')} <span>{eng.num(eng.conn.from.length)}</span>
                      </h3>
                      {eng.conn.from.length ? eng.conn.from.map(n => row(n)) : <p className="gr-note">{t('No page links here yet')}</p>}
                    </section>
                  </div>
                </>
              ) : (
                <>
                  <h3 className="gr-card-sec">{t('Most connected')}</h3>
                  <div className="gr-lists">{eng.top.map(n => row(n, <em>{eng.num(n.deg)}</em>))}</div>
                  <p className="gr-note">{t('Pick a page on the map to see what it links to and what links to it.')}</p>
                </>
              )}
            </aside>

            <div className="gr-panel gr-zoom">
              <IconButton label={t('Zoom out') + '  −'} onClick={() => eng.zoomAt(1 / 1.3)}>
                <Icon name="minus" size={16} />
              </IconButton>
              <span className="gr-pct" aria-live="polite">
                {eng.num(eng.pct)}%
              </span>
              <IconButton label={t('Zoom in') + '  +'} onClick={() => eng.zoomAt(1.3)}>
                <Icon name="plus" size={16} />
              </IconButton>
              <IconButton label={t('Fit to screen') + '  F'} onClick={() => eng.fit(true)}>
                <Icon name="maximize" size={16} />
              </IconButton>
            </div>

            <Stats
              className="gr-panel gr-stats"
              label={t('Map')}
              items={[
                { label: t(eng.picked.pages.length === 1 ? 'page' : 'pages'), value: eng.num(eng.picked.pages.length) },
                { label: t(eng.picked.edges.length === 1 ? 'link' : 'links'), value: eng.num(eng.picked.edges.length) },
                ...(eng.scope === 'all' && eng.picked.unlinked > 0 ? [{ label: t('without links'), value: eng.num(eng.picked.unlinked) }] : []),
              ]}
            />
          </div>
        )}
        {menu}
      </div>
    </div>
  )
}
