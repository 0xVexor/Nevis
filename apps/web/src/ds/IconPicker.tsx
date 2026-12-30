import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  EMOJI_GROUPS,
  PAGE_ICON_COLORS,
  PAGE_ICON_GROUPS,
  formatPageIcon,
  matchesIconQuery,
  readRecentIcons,
  recordRecentIcon,
} from './iconCatalog'
import { DS_ICONS } from './iconData'
import { GLYPHS, ICON_PREFIX, isGlyph, normalizeHexColor, parseIcon } from './iconSetData'
import { Icon } from './icons'
import { t } from './text'

export type IconPickerTab = 'icons' | 'emoji'

export interface IconPickerProps {
  /** Legacy prop: glyph name without `i:` prefix. */
  name?: string
  /** Legacy prop: explicit hex color. */
  color?: string
  /** Full stored icon value (`i:name`, `i:name@#rrggbb`, or Unicode emoji). */
  value?: string
  /** Called when an icon glyph is chosen (legacy signature preserved). */
  onPick?: (name: string, color: string | undefined, close: boolean) => void
  /** Called with the full serialized page icon value (glyph or emoji). */
  onSelectValue?: (icon: string, close: boolean) => void
  onClear: () => void
  clearLabel?: string
  variant?: 'popover' | 'sheet'
  /** Device-local scope (e.g. workspace ID) for Recently Used isolation. */
  recentScope?: string
  /** Whether to show the Emoji tab (enabled for page icons). */
  allowEmoji?: boolean
}

function renderGlyphSvg(name: string, size = 20) {
  const def = DS_ICONS[name] ?? GLYPHS[name]
  if (!def) return <Icon name={name} size={size} />
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: def[1] }}
    />
  )
}

/**
 * Redesigned Nevis Icon Picker supporting canonical vector glyphs, Unicode emoji,
 * localized search (EN + FA), per-workspace recently used icons, categories,
 * and integrated color selection across Desktop Web popovers and PWA bottom sheets.
 */
export function IconPicker({
  name: legacyName,
  color: legacyColor,
  value,
  onPick,
  onSelectValue,
  onClear,
  clearLabel,
  variant = 'popover',
  recentScope,
  allowEmoji = true,
}: IconPickerProps) {
  const initialParsed = useMemo(() => {
    if (value) {
      if (isGlyph(value)) {
        const p = parseIcon(value)
        return { kind: 'icons' as const, name: p.name, color: p.color, emoji: undefined }
      }
      return { kind: 'emoji' as const, name: undefined, color: undefined, emoji: value }
    }
    return { kind: 'icons' as const, name: legacyName, color: normalizeHexColor(legacyColor), emoji: undefined }
  }, [value, legacyName, legacyColor])

  const [tab, setTab] = useState<IconPickerTab>(() => (allowEmoji && initialParsed.kind === 'emoji' ? 'emoji' : 'icons'))
  const [q, setQ] = useState('')
  const [category, setCategory] = useState<string>('all')
  const [color, setColor] = useState<string | undefined>(initialParsed.color)
  const [recent, setRecent] = useState<string[]>(() => readRecentIcons(recentScope))
  const [searchFocused, setSearchFocused] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setColor(initialParsed.color)
  }, [initialParsed.color])

  useEffect(() => {
    setRecent(readRecentIcons(recentScope))
  }, [recentScope])

  // Scroll the currently selected icon into view on mount (without stealing focus!).
  useEffect(() => {
    const container = scrollRef.current
    if (!container) return
    const selected = container.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (selected && typeof selected.scrollIntoView === 'function') {
      selected.scrollIntoView({ block: 'nearest' })
    }
  }, [tab])

  const query = q.trim().toLowerCase()
  const hasCurrentValue = Boolean(value || legacyName)
  const activeGlyphName = initialParsed.name
  const activeEmoji = initialParsed.emoji

  const commitGlyph = (glyphName: string, nextColor: string | undefined, close: boolean) => {
    const serialized = formatPageIcon(glyphName, nextColor)
    setRecent(recordRecentIcon(serialized, recentScope))
    if (onSelectValue) onSelectValue(serialized, close)
    else onPick?.(glyphName, normalizeHexColor(nextColor), close)
  }

  const commitEmoji = (emoji: string) => {
    setRecent(recordRecentIcon(emoji, recentScope))
    if (onSelectValue) onSelectValue(emoji, true)
    else onPick?.(emoji, undefined, true)
  }

  const recolor = (next: string | undefined) => {
    const normalized = normalizeHexColor(next)
    setColor(normalized)
    if (activeGlyphName) {
      commitGlyph(activeGlyphName, normalized, false)
    }
  }

  const filteredIconGroups = useMemo(() => {
    const source = query || category === 'all'
      ? PAGE_ICON_GROUPS
      : PAGE_ICON_GROUPS.filter(g => g.id === category)
    return source
      .map(g => ({
        ...g,
        names: Object.keys(g.icons).filter(n => matchesIconQuery(n, g.icons[n]![0], query)),
      }))
      .filter(g => g.names.length > 0)
  }, [category, query])

  const filteredEmojiGroups = useMemo(() => {
    return EMOJI_GROUPS
      .map(g => ({
        ...g,
        items: g.items.filter(item => !query || item.emoji.includes(query) || item.keywords.toLowerCase().includes(query)),
      }))
      .filter(g => g.items.length > 0)
  }, [query])

  const visibleRecent = useMemo(() => {
    if (query) return []
    return recent.filter(item => (tab === 'icons' ? isGlyph(item) : !isGlyph(item)))
  }, [recent, query, tab])

  const isCustomColor = Boolean(color && !PAGE_ICON_COLORS.some(c => c.hex === color))
  const isSheet = variant === 'sheet'

  return (
    <div
      className={`ds-icon-picker ds-icon-picker--${variant}`}
      data-testid="icon-picker"
      data-picker-variant={variant}
    >
      <div className="ds-picker-top">
        {allowEmoji && (
          <div className="ds-picker-seg" role="tablist" aria-label={t('Choose icon')}>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'icons'}
              className={'ds-picker-seg-btn' + (tab === 'icons' ? ' is-active' : '')}
              data-testid="icon-tab-icons"
              onClick={() => setTab('icons')}
            >
              {t('Icons')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'emoji'}
              className={'ds-picker-seg-btn' + (tab === 'emoji' ? ' is-active' : '')}
              data-testid="icon-tab-emoji"
              onClick={() => setTab('emoji')}
            >
              {t('Emoji')}
            </button>
          </div>
        )}

        <div className="ds-picker-search-row">
          <div className="ds-picker-search">
            <Icon name="search" size={15} className="ds-picker-search-ic" />
            <input
              ref={searchInputRef}
              type="search"
              className="ds-picker-search-input"
              data-testid="icon-picker-search"
              dir="auto"
              enterKeyHint="search"
              placeholder={tab === 'icons' ? t('Search icons…') : t('Search emoji…')}
              aria-label={tab === 'icons' ? t('Search icons…') : t('Search emoji…')}
              value={q}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              onChange={e => setQ(e.target.value)}
            />
            {q && (
              <button
                type="button"
                className="ds-picker-search-clear"
                aria-label={t('Clear search')}
                onMouseDown={e => e.preventDefault()}
                onClick={() => setQ('')}
              >
                <Icon name="x" size={13} />
              </button>
            )}
          </div>
          {isSheet && searchFocused && (
            <button
              type="button"
              className="ds-picker-kb-done"
              data-testid="icon-search-done"
              onMouseDown={e => e.preventDefault()}
              onClick={() => searchInputRef.current?.blur()}
            >
              {t('Done')}
            </button>
          )}
        </div>

        {tab === 'icons' && !query && (
          <div className="ds-picker-chips" role="tablist" aria-label={t('Categories')}>
            <button
              type="button"
              role="tab"
              aria-selected={category === 'all'}
              className={'ds-picker-chip' + (category === 'all' ? ' is-active' : '')}
              onClick={() => setCategory('all')}
            >
              {t('All')}
            </button>
            {PAGE_ICON_GROUPS.map(g => (
              <button
                key={g.id}
                type="button"
                role="tab"
                aria-selected={category === g.id}
                className={'ds-picker-chip' + (category === g.id ? ' is-active' : '')}
                onClick={() => setCategory(g.id)}
              >
                {t(g.label)}
              </button>
            ))}
          </div>
        )}
      </div>

      <div
        ref={scrollRef}
        className="ds-icon-picker-scroll"
        onTouchStart={() => {
          if (isSheet && document.activeElement === searchInputRef.current) {
            searchInputRef.current?.blur()
          }
        }}
      >
        {visibleRecent.length > 0 && (
          <section className="ds-picker-section" aria-label={t('Recently used')} data-testid="icon-recent-section">
            <h4 className="ds-icon-picker-head">{t('Recently used')}</h4>
            <div className="ds-icon-picker-grid">
              {visibleRecent.map(item => {
                if (isGlyph(item)) {
                  const p = parseIcon(item)
                  const selected = activeGlyphName === p.name && (p.color ?? undefined) === (color ?? undefined)
                  return (
                    <button
                      key={item}
                      type="button"
                      className={'ds-icon-cell' + (selected ? ' is-selected' : '')}
                      aria-label={p.name}
                      aria-pressed={selected}
                      style={p.color ? ({ color: p.color } as CSSProperties) : undefined}
                      onClick={() => {
                        setColor(p.color)
                        commitGlyph(p.name, p.color, true)
                      }}
                    >
                      {renderGlyphSvg(p.name, isSheet ? 22 : 20)}
                    </button>
                  )
                }
                const selected = activeEmoji === item
                return (
                  <button
                    key={item}
                    type="button"
                    className={'ds-icon-cell ds-icon-cell--emoji' + (selected ? ' is-selected' : '')}
                    aria-label={item}
                    aria-pressed={selected}
                    onClick={() => commitEmoji(item)}
                  >
                    <span>{item}</span>
                  </button>
                )
              })}
            </div>
          </section>
        )}

        {tab === 'icons' ? (
          <>
            {filteredIconGroups.map(g => (
              <section key={g.id} className="ds-picker-section" aria-label={t(g.label)}>
                <h4 className="ds-icon-picker-head">{t(g.label)}</h4>
                <div className="ds-icon-picker-grid" style={color ? ({ color } as CSSProperties) : undefined}>
                  {g.names.map(n => {
                    const selected = activeGlyphName === n
                    return (
                      <button
                        key={n}
                        type="button"
                        className={'ds-icon-cell' + (selected ? ' is-selected' : '')}
                        data-icon-name={n}
                        aria-label={n}
                        aria-pressed={selected}
                        title={n}
                        onClick={() => commitGlyph(n, color, true)}
                      >
                        {renderGlyphSvg(n, isSheet ? 22 : 20)}
                      </button>
                    )
                  })}
                </div>
              </section>
            ))}
            {filteredIconGroups.length === 0 && (
              <p className="ds-icon-picker-empty" role="status">{t('No icon found')}</p>
            )}
          </>
        ) : (
          <>
            {filteredEmojiGroups.map(g => (
              <section key={g.id} className="ds-picker-section" aria-label={t(g.label)}>
                <h4 className="ds-icon-picker-head">{t(g.label)}</h4>
                <div className="ds-icon-picker-grid ds-icon-picker-grid--emoji">
                  {g.items.map(item => {
                    const selected = activeEmoji === item.emoji
                    return (
                      <button
                        key={item.emoji}
                        type="button"
                        className={'ds-icon-cell ds-icon-cell--emoji' + (selected ? ' is-selected' : '')}
                        data-emoji={item.emoji}
                        aria-label={item.emoji}
                        aria-pressed={selected}
                        onClick={() => commitEmoji(item.emoji)}
                      >
                        <span>{item.emoji}</span>
                      </button>
                    )
                  })}
                </div>
              </section>
            ))}
            {filteredEmojiGroups.length === 0 && (
              <p className="ds-icon-picker-empty" role="status">{t('No emoji found')}</p>
            )}
          </>
        )}
      </div>

      {tab === 'icons' && (
        <div className="ds-picker-color-bar">
          <span className="ds-picker-color-label">{t('Color')}</span>
          <div className="ds-icon-picker-colors" role="radiogroup" aria-label={t('Icon colour')}>
            <button
              type="button"
              role="radio"
              aria-checked={!color}
              className={'ds-color-swatch ds-color-swatch--auto' + (!color ? ' is-selected' : '')}
              data-color-id="auto"
              title={t('Automatic')}
              aria-label={t('Automatic')}
              onClick={() => recolor(undefined)}
            >
              <span className="ds-color-auto-core" aria-hidden="true" />
            </button>
            {PAGE_ICON_COLORS.map(c => {
              const selected = color === c.hex
              return (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={'ds-color-swatch' + (selected ? ' is-selected' : '')}
                  data-color-id={c.id}
                  style={{ '--swatch': c.hex } as CSSProperties}
                  title={t(c.label)}
                  aria-label={t(c.label)}
                  onClick={() => recolor(c.hex)}
                >
                  {selected && <Icon name="check" size={12} />}
                </button>
              )
            })}
            <label
              className={'ds-color-swatch ds-color-swatch--custom' + (isCustomColor ? ' is-selected' : '')}
              title={t('Your own color')}
              style={isCustomColor ? ({ '--swatch': color } as CSSProperties) : undefined}
            >
              <input
                type="color"
                className="ds-color-native-hidden"
                aria-label={t('Your own color')}
                value={color ?? '#6a5cff'}
                onChange={e => recolor(e.target.value)}
              />
              {isCustomColor ? <Icon name="check" size={12} /> : <Icon name="plus" size={12} />}
            </label>
          </div>
        </div>
      )}

      {hasCurrentValue && (
        <div className="ds-icon-picker-foot">
          <button
            type="button"
            className="ds-picker-remove-btn"
            data-testid="icon-picker-remove"
            onClick={onClear}
          >
            <Icon name="trash" size={15} />
            <span>{clearLabel ?? t('Remove icon')}</span>
          </button>
        </div>
      )}
    </div>
  )
}

export { ICON_PREFIX }
