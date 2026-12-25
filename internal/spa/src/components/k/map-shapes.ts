import L from 'leaflet'

const MARKER_SIZE = 32
const SHAPE_STROKE = '#ffffff'
const FULL_SHAPES = [
  'circle',
  'square',
  'triangle',
  'diamond',
  'cross',
  'plus',
  'pin',
  'human',
  'animal',
  'danger',
  'star',
  'hexagon',
] as const

export const MAP_SHAPES = [...FULL_SHAPES]

export type KMapShape = (typeof FULL_SHAPES)[number]

const SHAPE_ALIASES: Record<string, KMapShape> = {
  x: 'cross',
  location: 'pin',
  locationpin: 'pin',
  location_pin: 'pin',
  'location-pin': 'pin',
  marker: 'pin',
  person: 'human',
  warning: 'danger',
  hazard: 'danger',
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export function normalizeShape(raw?: string | null): KMapShape {
  const value = raw?.trim().toLowerCase() ?? ''

  if ((FULL_SHAPES as readonly string[]).includes(value)) return value as KMapShape

  return SHAPE_ALIASES[value] ?? 'circle'
}

export function markerShapeSvg(shape: KMapShape, color: string): string {
  const fill = escapeAttribute(color)
  const attrs = `fill="${fill}" stroke="${SHAPE_STROKE}" stroke-width="1.4"`
  const round = `${attrs} stroke-linejoin="round"`

  switch (shape) {
    case 'square':
      return `<rect x="2" y="2" width="12" height="12" rx="1.5" ${attrs}/>`
    case 'triangle':
      return `<polygon points="8,1.5 14.5,14 1.5,14" ${round}/>`
    case 'diamond':
      return `<polygon points="8,1 15,8 8,15 1,8" ${round}/>`
    case 'cross':
      return `<g transform="rotate(45 8 8)" fill="none" stroke="${SHAPE_STROKE}" stroke-width="1.7" stroke-linejoin="round"><rect x="6.3" y="1.2" width="3.4" height="13.6" rx="1.2"/><rect x="1.2" y="6.3" width="13.6" height="3.4" rx="1.2"/></g><g transform="rotate(45 8 8)" fill="${fill}"><rect x="6.3" y="1.2" width="3.4" height="13.6" rx="1.2"/><rect x="1.2" y="6.3" width="13.6" height="3.4" rx="1.2"/></g>`
    case 'plus':
      return `<g fill="none" stroke="${SHAPE_STROKE}" stroke-width="1.7" stroke-linejoin="round"><rect x="6.3" y="1.2" width="3.4" height="13.6" rx="1.2"/><rect x="1.2" y="6.3" width="13.6" height="3.4" rx="1.2"/></g><g fill="${fill}"><rect x="6.3" y="1.2" width="3.4" height="13.6" rx="1.2"/><rect x="1.2" y="6.3" width="13.6" height="3.4" rx="1.2"/></g>`
    case 'pin':
      return `<path d="M8 1.4C4.9 1.4 2.5 3.9 2.5 7.1 2.5 10.8 8 15 8 15s5.5-4.2 5.5-7.9c0-3.2-2.4-5.7-5.5-5.7Z" ${attrs}/><circle cx="8" cy="6.8" r="2" fill="#ffffff"/>`
    case 'human':
      return `<g transform="scale(0.666667)"><g fill="none" stroke="${SHAPE_STROKE}" stroke-width="2.2" stroke-linejoin="round"><circle cx="12" cy="7" r="4"/><path d="M4 21v-2.3c0-4 3.6-7.2 8-7.2s8 3.2 8 7.2V21Z"/></g><g fill="${fill}"><circle cx="12" cy="7" r="4"/><path d="M4 21v-2.3c0-4 3.6-7.2 8-7.2s8 3.2 8 7.2V21Z"/></g></g>`
    case 'animal':
      return `<g transform="scale(0.666667)"><g fill="none" stroke="${SHAPE_STROKE}" stroke-width="2.2" stroke-linejoin="round"><path d="M12 12.5c-3.1 0-5.8 2-5.8 4.7 0 1.8 1.5 2.8 3.1 2.8 1.1 0 1.8-.5 2.7-.5s1.6.5 2.7.5c1.6 0 3.1-1 3.1-2.8 0-2.7-2.7-4.7-5.8-4.7Z"/><ellipse cx="5.4" cy="11.2" rx="2.2" ry="2.6" transform="rotate(-25 5.4 11.2)"/><ellipse cx="9.4" cy="6.6" rx="2.2" ry="2.7" transform="rotate(-10 9.4 6.6)"/><ellipse cx="14.6" cy="6.6" rx="2.2" ry="2.7" transform="rotate(10 14.6 6.6)"/><ellipse cx="18.6" cy="11.2" rx="2.2" ry="2.6" transform="rotate(25 18.6 11.2)"/></g><g fill="${fill}"><path d="M12 12.5c-3.1 0-5.8 2-5.8 4.7 0 1.8 1.5 2.8 3.1 2.8 1.1 0 1.8-.5 2.7-.5s1.6.5 2.7.5c1.6 0 3.1-1 3.1-2.8 0-2.7-2.7-4.7-5.8-4.7Z"/><ellipse cx="5.4" cy="11.2" rx="2.2" ry="2.6" transform="rotate(-25 5.4 11.2)"/><ellipse cx="9.4" cy="6.6" rx="2.2" ry="2.7" transform="rotate(-10 9.4 6.6)"/><ellipse cx="14.6" cy="6.6" rx="2.2" ry="2.7" transform="rotate(10 14.6 6.6)"/><ellipse cx="18.6" cy="11.2" rx="2.2" ry="2.6" transform="rotate(25 18.6 11.2)"/></g></g>`
    case 'danger':
      return `<polygon points="8,1.4 14.8,14 1.2,14" ${round}/><rect x="7.2" y="5.4" width="1.6" height="4.6" rx="0.8" fill="#ffffff"/><circle cx="8" cy="12" r="0.95" fill="#ffffff"/>`
    case 'star':
      return `<polygon points="8,1.2 9.8,5.8 14.8,6.1 10.9,9.3 12.2,14.2 8,11.5 3.8,14.2 5.1,9.3 1.2,6.1 6.2,5.8" ${round}/>`
    case 'hexagon':
      return `<polygon points="8,1.4 14,4.7 14,11.3 8,14.6 2,11.3 2,4.7" ${round}/>`
    default:
      return `<circle cx="8" cy="8" r="6.5" ${attrs}/>`
  }
}

export function markerIcon(shape: KMapShape, color: string, scale = 1): L.DivIcon {
  const size = Math.round(MARKER_SIZE * Math.min(4, Math.max(0.25, scale)))
  const html = `<svg width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true">${markerShapeSvg(shape, color)}</svg>`

  return L.divIcon({
    className: 'kg-map-marker',
    html,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    tooltipAnchor: [0, -size / 2],
    popupAnchor: [0, -size / 2],
  })
}
