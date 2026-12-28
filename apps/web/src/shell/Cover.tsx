import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { Button, Icon, MobileSheet, MobileSheetList, useMenu, type MobileSheetItem } from '../ds'
import { t } from '../i18n'
import {
  COVER_GALLERY_GROUPS,
  COVER_GALLERY_PRESETS,
  CUSTOM_COVER_SWATCHES,
  CUSTOM_GRADIENT_PRESETS,
  coverObjectPosition,
  formatCustomGradient,
  normalizeCoverPos,
  parseCustomGradient,
  resolveCoverGradient,
  softGradient,
  type CoverGalleryGroup,
} from './coverCatalog'
import { loadCoverBlobUrl, pickFiles, putFile, subscribeCoverFiles } from './coverFiles'
import type { Cover, CoverPosition, Page } from './model'

type CoverImageState =
  | { status: 'idle'; url: null }
  | { status: 'loading'; url: null }
  | { status: 'ready'; url: string }
  | { status: 'missing'; url: null }

function useCoverImage(cover: Cover | undefined): CoverImageState {
  const file = cover?.kind === 'image' ? cover.file : null
  const [state, setState] = useState<CoverImageState>(() => (file ? { status: 'loading', url: null } : { status: 'idle', url: null }))
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!file) return
    return subscribeCoverFiles(() => setTick(n => n + 1))
  }, [file])

  useEffect(() => {
    if (!file) {
      setState({ status: 'idle', url: null })
      return
    }
    let live = true
    let release: (() => void) | null = null
    setState(prev => (prev.status === 'ready' ? prev : { status: 'loading', url: null }))
    void loadCoverBlobUrl(file)
      .then(res => {
        if (!live) {
          res?.release()
          return
        }
        if (res) {
          release = res.release
          setState({ status: 'ready', url: res.url })
        } else {
          setState({ status: 'missing', url: null })
        }
      })
      .catch(() => {
        if (live) setState({ status: 'missing', url: null })
      })
    return () => {
      live = false
      release?.()
    }
  }, [file, tick])

  return state
}

export function CoverBanner({
  cover,
  editable = true,
  mobile = false,
  onChange,
  onRemove,
  onReposition,
  onRepositionStateChange,
  onBeforeAction,
}: {
  cover: Cover
  editable?: boolean
  mobile?: boolean
  onChange: (anchor: DOMRect) => void
  onRemove: () => void
  onReposition?: (pos: CoverPosition) => void
  onRepositionStateChange?: (active: boolean) => void
  onBeforeAction?: () => void
}) {
  const imgState = useCoverImage(cover)
  const { open, menu } = useMenu()
  const bannerRef = useRef<HTMLDivElement>(null)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [repositioning, setRepositioning] = useState(false)
  const [brokenFile, setBrokenFile] = useState<string | null>(null)
  const [draftPos, setDraftPos] = useState<CoverPosition>(() => normalizeCoverPos(cover.kind === 'image' ? cover.pos : undefined))
  const [optimisticPos, setOptimisticPos] = useState<CoverPosition | null>(null)
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; origX: number; origY: number } | null>(null)

  const coverFile = cover.kind === 'image' ? cover.file : ''
  const coverPosX = cover.kind === 'image' ? cover.pos?.x : undefined
  const coverPosY = cover.kind === 'image' ? cover.pos?.y : undefined

  useEffect(() => {
    setDraftPos(normalizeCoverPos(cover.kind === 'image' ? cover.pos : undefined))
    setOptimisticPos(null)
    setRepositioning(false)
    setActionsOpen(false)
  }, [cover.kind, coverFile, coverPosX, coverPosY])

  useEffect(() => {
    setBrokenFile(null)
  }, [coverFile, imgState.url])

  useEffect(() => {
    if (!editable && repositioning) setRepositioning(false)
  }, [editable, repositioning])

  useEffect(() => {
    onRepositionStateChange?.(repositioning)
    return () => onRepositionStateChange?.(false)
  }, [repositioning, onRepositionStateChange])

  const isBroken = cover.kind === 'image' && Boolean(coverFile) && brokenFile === coverFile
  const canReposition = editable && cover.kind === 'image' && Boolean(onReposition) && imgState.status === 'ready' && !isBroken

  const startReposition = useCallback(() => {
    onBeforeAction?.()
    setActionsOpen(false)
    setDraftPos(normalizeCoverPos(cover.kind === 'image' ? cover.pos : undefined))
    setRepositioning(true)
  }, [cover, onBeforeAction])

  const cancelReposition = useCallback(() => {
    setDraftPos(normalizeCoverPos(cover.kind === 'image' ? cover.pos : undefined))
    setRepositioning(false)
  }, [cover])

  const saveReposition = useCallback(() => {
    const next = normalizeCoverPos(draftPos)
    setOptimisticPos(next)
    setRepositioning(false)
    onReposition?.(next)
  }, [draftPos, onReposition])

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!repositioning || e.button > 0) return
    if ((e.target as HTMLElement | null)?.closest('button')) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: draftPos.x,
      origY: draftPos.y,
    }
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    e.preventDefault()
    e.stopPropagation()
    const rect = bannerRef.current?.getBoundingClientRect()
    const w = Math.max(120, rect?.width ?? 360)
    const h = Math.max(80, rect?.height ?? 180)
    // Natural drag: dragging downward moves the focal point upward (revealing upper area of the photo).
    const nx = Math.max(0, Math.min(1, d.origX - (e.clientX - d.startX) / w))
    const ny = Math.max(0, Math.min(1, d.origY - (e.clientY - d.startY) / h))
    setDraftPos({ x: Math.round(nx * 1000) / 1000, y: Math.round(ny * 1000) / 1000 })
  }

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const gradientStyle = cover.kind === 'gradient' ? ({ background: resolveCoverGradient(cover.id).css } as CSSProperties) : undefined
  const activePos = repositioning ? draftPos : (optimisticPos ?? normalizeCoverPos(cover.kind === 'image' ? cover.pos : undefined))

  const mobileSheetItems: MobileSheetItem[] = [
    {
      id: 'change-cover',
      label: t('Change cover'),
      icon: 'image',
      onSelect: () => {
        onBeforeAction?.()
        const rect = bannerRef.current?.getBoundingClientRect() ?? new DOMRect(0, 0, 0, 0)
        onChange(rect)
      },
    },
    ...(canReposition
      ? [{
          id: 'reposition-cover',
          label: t('Reposition'),
          icon: 'move',
          onSelect: startReposition,
        }]
      : []),
    {
      id: 'remove-cover',
      label: t('Remove cover'),
      icon: 'trash',
      danger: true,
      onSelect: () => {
        onBeforeAction?.()
        onRemove()
      },
    },
  ]

  return (
    <div
      ref={bannerRef}
      className={'cover' + (repositioning ? ' is-repositioning' : '') + (cover.kind === 'image' ? ' is-image' : '')}
      data-testid="page-cover"
      data-cover-kind={cover.kind}
      data-cover-repositioning={repositioning ? '' : undefined}
      style={gradientStyle}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onContextMenu={e => {
        if (!editable || mobile || repositioning) return
        e.preventDefault()
        const at = new DOMRect(e.clientX, e.clientY, 0, 0)
        open(
          [
            { label: t('Change cover'), icon: <Icon name="image" />, onSelect: () => { onBeforeAction?.(); onChange(at) } },
            ...(canReposition ? [{ label: t('Reposition'), icon: <Icon name="move" />, onSelect: startReposition }] : []),
            { label: t('Remove cover'), icon: <Icon name="trash" />, danger: true, onSelect: () => { onBeforeAction?.(); onRemove() } },
          ],
          e,
        )
      }}
    >
      {cover.kind === 'image' && imgState.status === 'ready' && !isBroken && (
        <img
          src={imgState.url}
          alt=""
          className="cover-img"
          draggable={false}
          style={{ objectPosition: coverObjectPosition(activePos) }}
          onError={() => setBrokenFile(coverFile)}
          onLoad={e => {
            const el = e.currentTarget
            if (!el.complete || el.naturalWidth <= 0 || el.naturalHeight <= 0) setBrokenFile(coverFile)
          }}
        />
      )}
      {cover.kind === 'image' && isBroken && (
        <div className="cover-placeholder cover-placeholder--broken" role="status" data-testid="cover-broken">
          <div className="cover-broken-msg">
            <Icon name="warning" size={18} />
            <span>{t("Cover image couldn't be loaded")}</span>
          </div>
          {editable && (
            <div className="cover-broken-acts">
              <Button
                size="sm"
                data-testid="cover-broken-change"
                icon={<Icon name="image" size={14} />}
                onClick={e => { onBeforeAction?.(); onChange(e.currentTarget.getBoundingClientRect()) }}
              >
                {t('Change cover')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                data-testid="cover-broken-remove"
                icon={<Icon name="trash" size={14} />}
                onClick={() => { onBeforeAction?.(); onRemove() }}
              >
                {t('Remove')}
              </Button>
            </div>
          )}
        </div>
      )}
      {cover.kind === 'image' && imgState.status === 'loading' && (
        <div className="cover-placeholder cover-placeholder--loading" aria-hidden="true" />
      )}
      {cover.kind === 'image' && imgState.status === 'missing' && (
        <div className="cover-placeholder cover-placeholder--missing" role="status" data-testid="cover-missing">
          <Icon name="cloud-off" size={18} />
          <span>{t('Cover image unavailable offline')}</span>
        </div>
      )}

      {repositioning && (
        <div className="cover-reposition-bar" data-testid="cover-reposition-bar">
          <span className="cover-reposition-hint">
            <Icon name="move" size={13} />
            <span>{t('Drag to reposition')}</span>
          </span>
          <div className="cover-reposition-acts">
            <button type="button" className="cover-glass-btn" data-testid="cover-reposition-cancel" onClick={cancelReposition}>
              {t('Cancel')}
            </button>
            <button type="button" className="cover-glass-btn cover-glass-btn--primary" data-testid="cover-reposition-save" onClick={saveReposition}>
              {t('Save')}
            </button>
          </div>
        </div>
      )}

      {editable && !repositioning && (
        mobile ? (
          <button
            type="button"
            className="cover-mobile-trigger"
            data-testid="cover-mobile-menu"
            aria-label={t('Cover options')}
            onClick={() => {
              onBeforeAction?.()
              setActionsOpen(true)
            }}
          >
            <Icon name="image" size={14} />
            <span>{t('Cover')}</span>
          </button>
        ) : (
          <div className="cover-acts">
            <Button
              size="sm"
              className="cover-act-btn"
              icon={<Icon name="image" size={14} />}
              onClick={e => { onBeforeAction?.(); onChange(e.currentTarget.getBoundingClientRect()) }}
            >
              {t('Change cover')}
            </Button>
            {canReposition && (
              <Button
                size="sm"
                className="cover-act-btn"
                data-testid="cover-reposition-btn"
                icon={<Icon name="move" size={14} />}
                onClick={startReposition}
              >
                {t('Reposition')}
              </Button>
            )}
            <Button
              size="sm"
              className="cover-act-btn"
              icon={<Icon name="trash" size={14} />}
              onClick={() => { onBeforeAction?.(); onRemove() }}
            >
              {t('Remove')}
            </Button>
          </div>
        )
      )}

      {menu}

      {mobile && (
        <MobileSheet open={actionsOpen} title={t('Cover')} onClose={() => setActionsOpen(false)}>
          <MobileSheetList items={mobileSheetItems} onAfterSelect={() => setActionsOpen(false)} />
        </MobileSheet>
      )}
    </div>
  )
}

export type CoverPickerTab = 'gallery' | 'colors' | 'upload'

/**
 * Redesigned Cover Picker shared across Desktop Web popovers and Installed PWA bottom sheets.
 * Offers Gallery (wide landscape banner previews), Colors (curated & custom two-color gradients),
 * and Upload (validated image attachments with progress and error feedback).
 */
export function CoverPicker({
  page,
  onPick,
  onClose,
  variant = 'popover',
  onUploadStart,
}: {
  page: Page
  onPick: (c: Cover | undefined) => void | Promise<void>
  onClose: () => void
  variant?: 'popover' | 'sheet'
  onUploadStart?: () => void
}) {
  const cur = page.cover
  const curGradientId = cur?.kind === 'gradient' ? resolveCoverGradient(cur.id).id : null
  const curCustom = curGradientId ? parseCustomGradient(curGradientId) : null

  const [tab, setTab] = useState<CoverPickerTab>(() => (cur?.kind === 'image' ? 'upload' : curCustom ? 'colors' : 'gallery'))
  const [group, setGroup] = useState<CoverGalleryGroup>(() => COVER_GALLERY_PRESETS.find(bg => bg.id === curGradientId)?.group ?? 'soft')
  const [colorA, setColorA] = useState(curCustom?.a ?? '#e7d6f7')
  const [colorB, setColorB] = useState(curCustom?.b ?? '#bcd7f7')
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState('')

  const mountedRef = useRef(true)
  const uploadGenRef = useRef(0)
  const pageIdRef = useRef(page.id)
  pageIdRef.current = page.id

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      uploadGenRef.current += 1
    }
  }, [])

  const pickPreset = (id: string) => {
    uploadGenRef.current += 1
    setUploading(false)
    setUploadError('')
    void onPick({ kind: 'gradient', id })
    onClose()
  }

  const applyCustomGradient = () => {
    uploadGenRef.current += 1
    setUploading(false)
    setUploadError('')
    void onPick({ kind: 'gradient', id: formatCustomGradient(colorA, colorB) })
    onClose()
  }

  const handleUpload = async () => {
    if (uploading) return
    onUploadStart?.()
    setUploadError('')
    const gen = ++uploadGenRef.current
    const targetPageId = pageIdRef.current
    const [file] = await pickFiles('image/*,.heic,.heif')
    if (!file || !mountedRef.current || gen !== uploadGenRef.current || targetPageId !== pageIdRef.current) return
    setUploading(true)
    try {
      const isCurrent = () => mountedRef.current && gen === uploadGenRef.current && targetPageId === pageIdRef.current
      const blobId = await putFile(file, isCurrent)
      if (!blobId || !isCurrent()) return
      await onPick({ kind: 'image', file: blobId, pos: { x: 0.5, y: 0.5 } })
      if (mountedRef.current && gen === uploadGenRef.current) onClose()
    } catch (err) {
      if (!mountedRef.current || gen !== uploadGenRef.current) return
      const msg = err instanceof Error && err.message ? t(err.message) : t('Could not upload image. Please try again.')
      setUploadError(msg)
    } finally {
      if (mountedRef.current && gen === uploadGenRef.current) setUploading(false)
    }
  }

  const presets = COVER_GALLERY_PRESETS.filter(bg => bg.group === group)
  const isCustomA = !CUSTOM_COVER_SWATCHES.some(s => s.hex === colorA)
  const isCustomB = !CUSTOM_COVER_SWATCHES.some(s => s.hex === colorB)

  return (
    <div
      className={`cover-pop cover-pop--${variant}`}
      data-testid="cover-picker"
      data-picker-variant={variant}
    >
      <div className="ds-picker-top">
        <div className="ds-picker-seg" role="tablist" aria-label={t('Choose cover')}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'gallery'}
            className={'ds-picker-seg-btn' + (tab === 'gallery' ? ' is-active' : '')}
            data-testid="cover-tab-gallery"
            onClick={() => setTab('gallery')}
          >
            {t('Gallery')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'colors'}
            className={'ds-picker-seg-btn' + (tab === 'colors' ? ' is-active' : '')}
            data-testid="cover-tab-colors"
            onClick={() => setTab('colors')}
          >
            {t('Colors')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'upload'}
            className={'ds-picker-seg-btn' + (tab === 'upload' ? ' is-active' : '')}
            data-testid="cover-tab-upload"
            onClick={() => setTab('upload')}
          >
            {t('Upload')}
          </button>
        </div>

        {tab === 'gallery' && (
          <div className="ds-picker-chips" role="tablist" aria-label={t('Cover categories')}>
            {COVER_GALLERY_GROUPS.map(g => (
              <button
                key={g.id}
                type="button"
                role="tab"
                aria-selected={group === g.id}
                className={'ds-picker-chip' + (group === g.id ? ' is-active' : '')}
                data-cover-group={g.id}
                onClick={() => setGroup(g.id)}
              >
                {t(g.label)}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="cover-picker-scroll">
        {tab === 'gallery' && (
          <div className="cover-gallery-grid" data-testid="cover-gallery-grid">
            {presets.map(bg => {
              const selected = curGradientId === bg.id
              return (
                <button
                  key={bg.id}
                  type="button"
                  className={'cover-thumb' + (selected ? ' is-selected' : '') + (bg.dark ? ' is-dark' : '')}
                  data-cover-id={bg.id}
                  aria-label={t(bg.label)}
                  aria-pressed={selected}
                  title={t(bg.label)}
                  style={{ background: bg.css }}
                  onClick={() => pickPreset(bg.id)}
                >
                  <span className="cover-thumb-label">{t(bg.label)}</span>
                  {selected && (
                    <span className="cover-thumb-check" aria-hidden="true">
                      <Icon name="check" size={12} />
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}

        {tab === 'colors' && (
          <div className="cover-colors-panel" data-testid="cover-colors-panel">
            <div className="cover-live-preview" style={{ background: softGradient(colorA, colorB) }} aria-label={t('Gradient preview')}>
              <span className="cover-live-preview-pill">{t('Preview')}</span>
            </div>

            <div className="cover-color-section">
              <span className="cover-color-heading">{t('Quick pairs')}</span>
              <div className="cover-pair-grid">
                {CUSTOM_GRADIENT_PRESETS.map(pair => {
                  const selected = colorA === pair.a && colorB === pair.b
                  return (
                    <button
                      key={pair.id}
                      type="button"
                      className={'cover-pair-btn' + (selected ? ' is-selected' : '')}
                      style={{ background: softGradient(pair.a, pair.b) }}
                      aria-label={t(pair.label)}
                      aria-pressed={selected}
                      onClick={() => { setColorA(pair.a); setColorB(pair.b) }}
                    >
                      {selected && <span className="cover-thumb-check" aria-hidden="true"><Icon name="check" size={11} /></span>}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="cover-color-section">
              <span className="cover-color-heading">{t('First color')}</span>
              <div className="ds-icon-picker-colors" role="radiogroup" aria-label={t('First color')}>
                {CUSTOM_COVER_SWATCHES.map(s => (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={colorA === s.hex}
                    className={'ds-color-swatch' + (colorA === s.hex ? ' is-selected' : '')}
                    style={{ '--swatch': s.hex } as CSSProperties}
                    aria-label={t(s.label)}
                    title={t(s.label)}
                    onClick={() => setColorA(s.hex)}
                  >
                    {colorA === s.hex && <Icon name="check" size={12} />}
                  </button>
                ))}
                <label
                  className={'ds-color-swatch ds-color-swatch--custom' + (isCustomA ? ' is-selected' : '')}
                  title={t('Your own color')}
                  style={isCustomA ? ({ '--swatch': colorA } as CSSProperties) : undefined}
                >
                  <input
                    type="color"
                    className="ds-color-native-hidden"
                    aria-label={t('First color')}
                    value={colorA}
                    onChange={e => setColorA(e.target.value.toLowerCase())}
                  />
                  {isCustomA ? <Icon name="check" size={12} /> : <Icon name="plus" size={12} />}
                </label>
              </div>
            </div>

            <div className="cover-color-section">
              <span className="cover-color-heading">{t('Second color')}</span>
              <div className="ds-icon-picker-colors" role="radiogroup" aria-label={t('Second color')}>
                {CUSTOM_COVER_SWATCHES.map(s => (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={colorB === s.hex}
                    className={'ds-color-swatch' + (colorB === s.hex ? ' is-selected' : '')}
                    style={{ '--swatch': s.hex } as CSSProperties}
                    aria-label={t(s.label)}
                    title={t(s.label)}
                    onClick={() => setColorB(s.hex)}
                  >
                    {colorB === s.hex && <Icon name="check" size={12} />}
                  </button>
                ))}
                <label
                  className={'ds-color-swatch ds-color-swatch--custom' + (isCustomB ? ' is-selected' : '')}
                  title={t('Your own color')}
                  style={isCustomB ? ({ '--swatch': colorB } as CSSProperties) : undefined}
                >
                  <input
                    type="color"
                    className="ds-color-native-hidden"
                    aria-label={t('Second color')}
                    value={colorB}
                    onChange={e => setColorB(e.target.value.toLowerCase())}
                  />
                  {isCustomB ? <Icon name="check" size={12} /> : <Icon name="plus" size={12} />}
                </label>
              </div>
            </div>

            <Button variant="primary" className="cover-apply-btn" data-testid="cover-apply-gradient" onClick={applyCustomGradient}>
              {t('Apply gradient')}
            </Button>
          </div>
        )}

        {tab === 'upload' && (
          <div className="cover-upload-panel" data-testid="cover-upload-panel">
            <button
              type="button"
              className="cover-upload-card"
              data-testid="cover-upload-btn"
              disabled={uploading}
              onClick={() => void handleUpload()}
            >
              <span className="cover-upload-ic" aria-hidden="true">
                {uploading ? <span className="ios-spinner" /> : <Icon name="upload" size={22} />}
              </span>
              <strong>{uploading ? t('Uploading image…') : t('Choose image')}</strong>
              <span>{t('PNG, JPG, WebP, or HEIC')}</span>
            </button>
            {uploadError && (
              <p className="cover-upload-err" role="alert" data-testid="cover-upload-err">
                <Icon name="warning" size={14} />
                <span>{uploadError}</span>
              </p>
            )}
          </div>
        )}
      </div>

      {cur && (
        <div className="ds-icon-picker-foot">
          <button
            type="button"
            className="ds-picker-remove-btn"
            data-testid="cover-picker-remove"
            onClick={() => {
              uploadGenRef.current += 1
              void onPick(undefined)
              onClose()
            }}
          >
            <Icon name="trash" size={15} />
            <span>{t('Remove cover')}</span>
          </button>
        </div>
      )}
    </div>
  )
}
