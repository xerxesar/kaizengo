export type XY = { x: number; y: number }
export type Side = 'top' | 'bottom' | 'left' | 'right'

/** Perpendicular deltas from the default orthogonal route: [along1, cross, along2]. */
export type EdgeOffsets = [number, number, number]

const EPS = 0.51

export function emptyOffsets(): EdgeOffsets {
  return [0, 0, 0]
}

export function normalizeOffsets(raw: unknown): EdgeOffsets | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const out: EdgeOffsets = [0, 0, 0]
  for (let i = 0; i < 3; i++) {
    const n = Number(raw[i])
    out[i] = Number.isFinite(n) ? n : 0
  }
  if (out[0] === 0 && out[1] === 0 && out[2] === 0) return undefined
  return out
}

export function offsetsEqual(a: EdgeOffsets | undefined, b: EdgeOffsets | undefined): boolean {
  const aa = a ?? emptyOffsets()
  const bb = b ?? emptyOffsets()
  return aa[0] === bb[0] && aa[1] === bb[1] && aa[2] === bb[2]
}

function stub(p: XY, side: Side, offset: number): XY {
  switch (side) {
    case 'top':
      return { x: p.x, y: p.y - offset }
    case 'bottom':
      return { x: p.x, y: p.y + offset }
    case 'left':
      return { x: p.x - offset, y: p.y }
    case 'right':
      return { x: p.x + offset, y: p.y }
  }
}

function nearly(a: number, b: number): boolean {
  return Math.abs(a - b) < EPS
}

function push(points: XY[], next: XY) {
  const last = points[points.length - 1]
  if (last && nearly(last.x, next.x) && nearly(last.y, next.y)) return
  points.push({ x: next.x, y: next.y })
}

/** Collapse collinear runs so handles sit on visible parts only. */
export function mergeCollinear(points: XY[]): XY[] {
  if (points.length < 3) return points.map((p) => ({ ...p }))
  const out: XY[] = [{ ...points[0] }]
  for (let i = 1; i < points.length - 1; i++) {
    const a = out[out.length - 1]
    const b = points[i]
    const c = points[i + 1]
    const colX = nearly(a.x, b.x) && nearly(b.x, c.x)
    const colY = nearly(a.y, b.y) && nearly(b.y, c.y)
    if (colX || colY) continue
    push(out, b)
  }
  push(out, points[points.length - 1])
  return out
}

export type RouteChannels = {
  along1: number
  cross: number
  along2: number
  verticalTrunks: boolean
}

export function defaultChannels(
  source: XY,
  target: XY,
  sourceSide: Side,
  targetSide: Side,
  offset: number,
): RouteChannels {
  const a = stub(source, sourceSide, offset)
  const b = stub(target, targetSide, offset)
  const verticalTrunks = sourceSide === 'top' || sourceSide === 'bottom'
  if (verticalTrunks) {
    return {
      along1: a.x,
      along2: b.x,
      cross: (a.y + b.y) / 2,
      verticalTrunks: true,
    }
  }
  return {
    along1: a.y,
    along2: b.y,
    cross: (a.x + b.x) / 2,
    verticalTrunks: false,
  }
}

export function applyChannels(base: RouteChannels, offsets: EdgeOffsets | undefined): RouteChannels {
  const d = offsets ?? emptyOffsets()
  return {
    ...base,
    along1: base.along1 + d[0],
    cross: base.cross + d[1],
    along2: base.along2 + d[2],
  }
}

/** Absolute orthogonal polyline including source and target. */
export function orthogonalPoints(
  source: XY,
  target: XY,
  sourceSide: Side,
  targetSide: Side,
  offset: number,
  offsets?: EdgeOffsets,
): XY[] {
  const gapS = stub(source, sourceSide, offset)
  const gapT = stub(target, targetSide, offset)
  const ch = applyChannels(defaultChannels(source, target, sourceSide, targetSide, offset), offsets)
  const pts: XY[] = []
  push(pts, source)
  push(pts, gapS)
  if (ch.verticalTrunks) {
    push(pts, { x: ch.along1, y: gapS.y })
    push(pts, { x: ch.along1, y: ch.cross })
    push(pts, { x: ch.along2, y: ch.cross })
    push(pts, { x: ch.along2, y: gapT.y })
  } else {
    push(pts, { x: gapS.x, y: ch.along1 })
    push(pts, { x: ch.cross, y: ch.along1 })
    push(pts, { x: ch.cross, y: ch.along2 })
    push(pts, { x: gapT.x, y: ch.along2 })
  }
  push(pts, gapT)
  push(pts, target)
  return pts
}

export type PathSegment = {
  index: number
  a: XY
  b: XY
  vertical: boolean
  mid: XY
  length: number
  /** 0 = along1, 1 = cross, 2 = along2 */
  channel: 0 | 1 | 2
}

function channelOf(vertical: boolean, trunksVertical: boolean, a: XY, ch: RouteChannels): 0 | 1 | 2 {
  if (trunksVertical) {
    if (vertical) {
      if (nearly(a.x, ch.along1)) return 0
      if (nearly(a.x, ch.along2)) return 2
      return Math.abs(a.x - ch.along1) <= Math.abs(a.x - ch.along2) ? 0 : 2
    }
    return 1
  }
  if (!vertical) {
    if (nearly(a.y, ch.along1)) return 0
    if (nearly(a.y, ch.along2)) return 2
    return Math.abs(a.y - ch.along1) <= Math.abs(a.y - ch.along2) ? 0 : 2
  }
  return 1
}

export function pathSegments(
  points: XY[],
  channels: RouteChannels,
  minLength = 12,
): PathSegment[] {
  const out: PathSegment[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const vertical = nearly(a.x, b.x)
    const length = vertical ? Math.abs(b.y - a.y) : Math.abs(b.x - a.x)
    if (length < minLength) continue
    out.push({
      index: i,
      a,
      b,
      vertical,
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      length,
      channel: channelOf(vertical, channels.verticalTrunks, a, channels),
    })
  }
  return out
}

/** Handles for every non-stub part. First and last points are node ports. */
export function editableSegments(points: XY[], channels: RouteChannels): PathSegment[] {
  if (points.length < 3) return []
  const all = pathSegments(points, channels)
  return all.filter((seg) => seg.index !== 0 && seg.index !== points.length - 2)
}

export function clampOnSegment(p: XY, a: XY, b: XY): XY {
  const vertical = nearly(a.x, b.x)
  if (vertical) {
    const y0 = Math.min(a.y, b.y)
    const y1 = Math.max(a.y, b.y)
    return { x: a.x, y: Math.min(y1, Math.max(y0, p.y)) }
  }
  const x0 = Math.min(a.x, b.x)
  const x1 = Math.max(a.x, b.x)
  return { x: Math.min(x1, Math.max(x0, p.x)), y: a.y }
}

export function offsetForPointer(channel: 0 | 1 | 2, trunksVertical: boolean, base: RouteChannels, pointer: XY): number {
  if (trunksVertical) {
    if (channel === 0) return pointer.x - base.along1
    if (channel === 2) return pointer.x - base.along2
    return pointer.y - base.cross
  }
  if (channel === 0) return pointer.y - base.along1
  if (channel === 2) return pointer.y - base.along2
  return pointer.x - base.cross
}

/** Map a legacy free-floating bend onto the nearest channel. */
export function offsetsFromBend(
  source: XY,
  target: XY,
  sourceSide: Side,
  targetSide: Side,
  offset: number,
  bend: XY,
): EdgeOffsets {
  const base = defaultChannels(source, target, sourceSide, targetSide, offset)
  const pts = orthogonalPoints(source, target, sourceSide, targetSide, offset)
  const segs = editableSegments(pts, base)
  if (segs.length === 0) return emptyOffsets()
  let best = segs[0]
  let bestD = Infinity
  for (const seg of segs) {
    const on = clampOnSegment(bend, seg.a, seg.b)
    const d = (on.x - bend.x) ** 2 + (on.y - bend.y) ** 2
    if (d < bestD) {
      bestD = d
      best = seg
    }
  }
  const next = emptyOffsets()
  next[best.channel] = offsetForPointer(best.channel, base.verticalTrunks, base, bend)
  return next
}

function distance(a: XY, b: XY): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

function getBend(a: XY, b: XY, c: XY, size: number): string {
  const bendSize = Math.min(distance(a, b) / 2, distance(b, c) / 2, size)
  const { x, y } = b
  if ((nearly(a.x, x) && nearly(x, c.x)) || (nearly(a.y, y) && nearly(y, c.y))) {
    return `L${x} ${y}`
  }
  const nx = nearly(a.x, x) ? x : x - Math.sign(x - a.x) * bendSize
  const ny = nearly(a.y, y) ? y : y - Math.sign(y - a.y) * bendSize
  const mx = nearly(c.x, x) ? x : x + Math.sign(c.x - x) * bendSize
  const my = nearly(c.y, y) ? y : y + Math.sign(c.y - y) * bendSize
  return `L${nx} ${ny}Q${x} ${y} ${mx} ${my}`
}

export function orthogonalPath(points: XY[], borderRadius = 8): string {
  if (points.length < 2) return ''
  let d = `M${points[0].x} ${points[0].y}`
  for (let i = 1; i < points.length - 1; i++) {
    d += getBend(points[i - 1], points[i], points[i + 1], borderRadius)
  }
  d += `L${points[points.length - 1].x} ${points[points.length - 1].y}`
  return d
}

export function labelAnchor(points: XY[]): XY {
  if (points.length === 0) return { x: 0, y: 0 }
  const mid = points[Math.floor(points.length / 2)]
  const prev = points[Math.floor(points.length / 2) - 1] ?? mid
  return { x: (prev.x + mid.x) / 2, y: (prev.y + mid.y) / 2 }
}
