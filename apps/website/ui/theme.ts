import type { CSSProperties } from 'react'

/** Map a site `theme` JSON object to shared CSS custom properties. */
export function themeCssVars(theme: Record<string, unknown>): CSSProperties {
  const str = (key: string, fallback: string) => {
    const v = theme[key]
    return v == null || v === '' ? fallback : String(v)
  }
  const px = (key: string, fallback: number) => {
    const n = Number(theme[key])
    return `${Number.isFinite(n) && n > 0 ? n : fallback}px`
  }
  const vars: Record<string, string> = {
    '--primary': str('primaryColor', '#342c18'),
    '--primary-hover': str('primaryHover', str('primaryColor', '#4a3f24')),
    '--bg': str('backgroundColor', '#f3ead6'),
    '--surface': str('surfaceColor', '#faf6ec'),
    '--surface-muted': str('surfaceMuted', 'color-mix(in srgb, var(--surface) 82%, var(--border))'),
    '--text': str('textColor', '#241e14'),
    '--text-muted': str('textMuted', '#5e5344'),
    '--border': str('borderColor', '#e0d3b8'),
    '--border-strong': str('borderStrong', 'color-mix(in srgb, var(--border) 60%, var(--text))'),
    '--radius': px('borderRadius', 8),
    '--font': str('fontFamily', 'Inter, system-ui, -apple-system, sans-serif'),
    '--font-display': str('displayFont', '"Source Serif 4", "Iowan Old Style", Georgia, serif'),
    '--max-w': str('maxWidth', '76rem'),
  }
  return vars as unknown as CSSProperties
}

export const THEME_COLOR_FIELDS: Array<{ key: string; label: string }> = [
  { key: 'primaryColor', label: 'Primary color' },
  { key: 'primaryHover', label: 'Primary hover color' },
  { key: 'backgroundColor', label: 'Page background' },
  { key: 'surfaceColor', label: 'Surface background' },
  { key: 'textColor', label: 'Text color' },
  { key: 'textMuted', label: 'Muted text color' },
  { key: 'borderColor', label: 'Border color' },
]
