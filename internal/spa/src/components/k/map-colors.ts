const HEX_COLOR_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i
const DEFAULT_COLOR = '#2563eb'
const SHADE_STEP = 0.14
const WHITE = 255
const BLACK = 0

function channelToHex(value: number): string {
  return Math.round(Math.min(255, Math.max(0, value)))
    .toString(16)
    .padStart(2, '0')
}

function parseHexColor(raw?: string | null): [number, number, number] | null {
  const match = HEX_COLOR_RE.exec(raw?.trim() ?? '')
  if (!match) return null

  let hex = match[1]

  if (hex.length === 3) {
    hex = hex
      .split('')
      .map((char) => char + char)
      .join('')
  }

  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
  ]
}

export function normalizeHexColor(raw?: string | null, fallback = DEFAULT_COLOR): string {
  const rgb = parseHexColor(raw)

  if (!rgb) return fallback

  return `#${rgb.map(channelToHex).join('')}`
}

/** Produce a distinct shade of the base color for a group hierarchy depth. */
export function shadeColor(base: string, depth: number): string {
  const rgb = parseHexColor(base)
  if (!rgb) return normalizeHexColor(base)

  if (depth <= 0) return normalizeHexColor(base)

  const lighten = depth % 2 === 1
  const amount = Math.min(0.72, SHADE_STEP * Math.ceil(depth / 2))
  const target = lighten ? WHITE : BLACK
  const mixed = rgb.map((channel) => channel + (target - channel) * amount)

  return `#${mixed.map(channelToHex).join('')}`
}
