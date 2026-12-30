import { IconPicker } from './IconPicker'

/** A page or inline icon picker supporting canonical Nevis glyphs (`i:name` / `i:name@#rrggbb`) and Unicode emoji. */
export function PageIconPicker({
  onPick,
  onClear,
  current,
  clearLabel,
  variant = 'popover',
  recentScope,
}: {
  onPick: (icon: string, close?: boolean) => void
  onClear: () => void
  current?: string
  clearLabel?: string
  variant?: 'popover' | 'sheet'
  recentScope?: string
}) {
  return (
    <IconPicker
      value={current}
      clearLabel={clearLabel}
      variant={variant}
      recentScope={recentScope}
      allowEmoji
      onClear={onClear}
      onSelectValue={(icon, close) => onPick(icon, close)}
    />
  )
}
