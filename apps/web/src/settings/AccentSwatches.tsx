import type { CSSProperties } from 'react'
import { Button } from '../ds/Button'
import { Icon } from '../ds/icons'
import { updateSettings, useSettings } from '../deviceSettings'
import { t } from '../i18n'

export const ACCENTS = [
  { value: null, label: 'Teal' },
  { value: '#6857f0', label: 'Violet' },
  { value: '#2563eb', label: 'Cobalt' },
  { value: '#0d9488', label: 'Jade' },
  { value: '#10b981', label: 'Emerald' },
  { value: '#e11d48', label: 'Rose' },
  { value: '#d97706', label: 'Amber' },
  { value: '#9333ea', label: 'Plum' },
] as const

/** The accent choice shared by Settings and first launch. Writes the real accent setting. */
export function AccentSwatches() {
  const accent = useSettings().accent
  return (
    <div className="prefs-swatches" role="group" aria-label={t('Accent color')}>
      {ACCENTS.map((a) => (
        // the dot is painted with the accent it applies (teal is the default token), not a per-colour class that can go missing
        <Button key={a.label} className="prefs-swatch" style={{ '--swatch': a.value ?? 'var(--ds-teal)' } as CSSProperties} aria-label={t(a.label)} title={t(a.label)} aria-pressed={accent === a.value} onClick={() => updateSettings({ accent: a.value })}>
          {accent === a.value && <Icon name="check" size={12} />}
        </Button>
      ))}
      <label className="prefs-custom-color" title={t('Custom color')}>
        <Icon name="plus" size={12} />
        <input type="color" aria-label={t('Custom color')} value={accent ?? '#087f74'} onChange={(event) => updateSettings({ accent: event.target.value })} />
      </label>
    </div>
  )
}
