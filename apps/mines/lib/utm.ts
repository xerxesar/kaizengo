/** WGS84 <-> UTM helpers (mirrors the Odoo addon geo_utils.py). */

const A = 6378137.0
const F = 1 / 298.257223563
const E2 = F * (2 - F)
const EP2 = E2 / (1 - E2)
const K0 = 0.9996
const E = Math.sqrt(E2)
const E_P4 = E2 ** 2
const E_P6 = E2 ** 3

const ZONE_BY_EPSG: Record<string, number> = {
  '32637': 37,
  '32638': 38,
  '32639': 39,
  '32640': 40,
  '32641': 41,
}

export const DEFAULT_UTM_SYSTEM = '32639'

function utmZoneFromSystem(system?: string | null): number {
  return ZONE_BY_EPSG[system ?? ''] ?? 39
}

export function isValidLatLon(latitude?: number | null, longitude?: number | null): boolean {
  const lat = latitude ?? 0
  const lon = longitude ?? 0
  return (
    Math.abs(lat) > 1e-6 &&
    Math.abs(lon) > 1e-6 &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  )
}

/** Return [easting, northing] for a collar pair, fixing swapped legacy entries. */
export function normalizeUtmAxes(x?: number | null, y?: number | null): [number, number] | null {
  const vx = x ?? 0
  const vy = y ?? 0
  if (Math.abs(vx) <= 1e-3 || Math.abs(vy) <= 1e-3) return null
  if (Math.abs(vx) > 1_000_000 && Math.abs(vy) <= 1_000_000) return [vy, vx]
  return [vx, vy]
}

export function latLonToUtm(
  latitude: number,
  longitude: number,
  system: string = DEFAULT_UTM_SYSTEM,
): [number, number] {
  const zone = utmZoneFromSystem(system)
  const latRad = (latitude * Math.PI) / 180
  const lonRad = (longitude * Math.PI) / 180
  const lon0 = (((zone - 1) * 6 - 180 + 3) * Math.PI) / 180

  const sinLat = Math.sin(latRad)
  const cosLat = Math.cos(latRad)
  const tanLat = Math.tan(latRad)

  const n = A / Math.sqrt(1 - E2 * sinLat ** 2)
  const t = tanLat ** 2
  const c = EP2 * cosLat ** 2
  const a = cosLat * (lonRad - lon0)

  const m =
    A *
    ((1 - E2 / 4 - (3 * E_P4) / 64 - (5 * E_P6) / 256) * latRad -
      ((3 * E2) / 8 + (3 * E_P4) / 32 + (45 * E_P6) / 1024) * Math.sin(2 * latRad) +
      ((15 * E_P4) / 256 + (45 * E_P6) / 1024) * Math.sin(4 * latRad) -
      ((35 * E_P6) / 3072) * Math.sin(6 * latRad))

  const easting =
    K0 *
      n *
      (a +
        ((1 - t + c) * a ** 3) / 6 +
        ((5 - 18 * t + t ** 2 + 72 * c - 58 * EP2) * a ** 5) / 120) +
    500000

  let northing =
    K0 *
    (m +
      n *
        tanLat *
        (a ** 2 / 2 +
          ((5 - t + 9 * c + 4 * c ** 2) * a ** 4) / 24 +
          ((61 - 58 * t + t ** 2 + 600 * c - 330 * EP2) * a ** 6) / 720))
  if (latitude < 0) northing += 10000000
  return [easting, northing]
}

export function utmToLatLon(
  easting: number,
  northing: number,
  system: string = DEFAULT_UTM_SYSTEM,
  northern = true,
): [number, number] {
  const zone = utmZoneFromSystem(system)
  const x = easting - 500000
  let y = northing
  if (!northern) y -= 10000000

  const lon0 = (((zone - 1) * 6 - 180 + 3) * Math.PI) / 180
  const m = y / K0
  const mu = m / (A * (1 - E2 / 4 - (3 * E_P4) / 64 - (5 * E_P6) / 256))

  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2))
  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu)

  const sinPhi1 = Math.sin(phi1)
  const cosPhi1 = Math.cos(phi1)
  const tanPhi1 = Math.tan(phi1)
  const n1 = A / Math.sqrt(1 - E2 * sinPhi1 ** 2)
  const t1 = tanPhi1 ** 2
  const c1 = EP2 * cosPhi1 ** 2
  const r1 = (A * (1 - E2)) / (1 - E2 * sinPhi1 ** 2) ** 1.5
  const d = x / (n1 * K0)

  const lat =
    phi1 -
    ((n1 * tanPhi1) / r1) *
      (d ** 2 / 2 -
        ((5 + 3 * t1 + 10 * c1 - 4 * c1 ** 2 - 9 * EP2) * d ** 4) / 24 +
        ((61 + 90 * t1 + 298 * c1 + 45 * t1 ** 2 - 252 * EP2 - 3 * c1 ** 2) * d ** 6) / 720)

  const lon =
    lon0 +
    (d -
      ((1 + 2 * t1 + c1) * d ** 3) / 6 +
      ((5 - 2 * c1 + 28 * t1 - 3 * c1 ** 2 + 8 * EP2 + 24 * t1 ** 2) * d ** 5) / 120) /
      cosPhi1

  return [(lat * 180) / Math.PI, (lon * 180) / Math.PI]
}
