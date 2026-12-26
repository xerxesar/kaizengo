import {
  MarkerType,
  Position,
  emptyOffsets,
  orthogonalPoints,
  type EdgeOffsets,
  type Side,
  type XY,
} from '@/lib/xyflow'
import type { FlowEdge, FlowNode } from './flow-types'
import { paletteKind } from './kinds'
import { minNodeSize, nodeSize } from './sizes'
import { criteriaSummary } from './conditionCriteria'
import {
  TRIGGER_ID,
  incomingCount,
  normalizePortTurn,
  resolvedEdges,
  type Wf,
  type WfEdge,
  type WfLayoutPoint,
  type WfStep,
} from './spec'

export type { FlowData, FlowEdge, FlowNode } from './flow-types'

const LANE_X = 240
const H_GAP = 48
const V_GAP = 56
const ORIGIN = { x: 200, y: 48 }
const EDGE_STUB = 16
const ROUTE_PAD = 10
const CROSS_STAGGER = 28

function edgeChildOrder(e: WfEdge): number {
  if (e.when === 'no') return 0
  if (e.when === 'yes') return 2
  if (e.input === 'release') return 0
  if (e.input === 'run') return 1
  return 1
}

function computeRank(edges: WfEdge[], steps: WfStep[]): Map<string, number> {
  const rank = new Map<string, number>()
  rank.set(TRIGGER_ID, 0)
  let changed = true
  let guard = 0
  while (changed && guard++ < steps.length + 4) {
    changed = false
    for (const e of edges) {
      const from = rank.get(e.from)
      if (from === undefined) continue
      const next = from + 1
      const cur = rank.get(e.to) ?? 0
      if (next > cur) {
        rank.set(e.to, next)
        changed = true
      }
    }
  }
  steps.forEach((step, i) => {
    if (!rank.has(step.id)) rank.set(step.id, i + 1)
  })
  return rank
}

function childrenBySource(edges: WfEdge[]): Map<string, WfEdge[]> {
  const map = new Map<string, WfEdge[]>()
  for (const e of edges) {
    const list = map.get(e.from) ?? []
    list.push(e)
    map.set(e.from, list)
  }
  for (const [from, list] of map) {
    list.sort((a, b) => edgeChildOrder(a) - edgeChildOrder(b) || a.to.localeCompare(b.to))
    map.set(from, list)
  }
  return map
}

function layoutWidth(workflow: Wf, id: string, kind: string): number {
  const saved = workflow.flow?.layout?.[id]?.w
  if (saved && saved > 0) return saved
  return nodeSize(kind).width
}

function layoutHeight(workflow: Wf, id: string, kind: string): number {
  const saved = workflow.flow?.layout?.[id]?.h
  if (saved && saved > 0) return saved
  return nodeSize(kind).height
}

function nodeCenterX(workflow: Wf, id: string, positions: Record<string, { x: number; y: number }>): number {
  const pos = positions[id]
  if (!pos) return ORIGIN.x
  const w = layoutWidth(workflow, id, nodeKind(workflow, id))
  return pos.x + w / 2
}

function layerIds(rank: Map<string, number>, steps: WfStep[]): Map<number, string[]> {
  const layers = new Map<number, string[]>()
  const add = (id: string) => {
    const r = rank.get(id) ?? 0
    const layer = layers.get(r) ?? []
    if (!layer.includes(id)) layer.push(id)
    layers.set(r, layer)
  }
  add(TRIGGER_ID)
  for (const step of steps) add(step.id)
  return layers
}

function maxDownstreamRank(
  id: string,
  children: Map<string, WfEdge[]>,
  rank: Map<string, number>,
  memo: Map<string, number>,
  stack: Set<string>,
): number {
  const cached = memo.get(id)
  if (cached !== undefined) return cached
  if (stack.has(id)) return rank.get(id) ?? 0
  stack.add(id)
  let max = rank.get(id) ?? 0
  for (const e of children.get(id) ?? []) {
    max = Math.max(max, maxDownstreamRank(e.to, children, rank, memo, stack))
  }
  stack.delete(id)
  memo.set(id, max)
  return max
}

/** Deepest path from trigger — main column for merge-heavy graphs. */
function mainSpine(
  children: Map<string, WfEdge[]>,
  rank: Map<string, number>,
): Set<string> {
  const downstream = new Map<string, number>()
  const depthOf = (id: string) => maxDownstreamRank(id, children, rank, downstream, new Set())

  const spine = new Set<string>([TRIGGER_ID])
  let cur = TRIGGER_ID
  for (let guard = 0; guard < rank.size + 4; guard++) {
    const outs = children.get(cur) ?? []
    if (outs.length === 0) break
    let pick = outs[0]
    let pickDepth = -1
    for (const e of outs) {
      const depth = depthOf(e.to)
      if (
        depth > pickDepth ||
        (depth === pickDepth && edgeChildOrder(e) > edgeChildOrder(pick))
      ) {
        pickDepth = depth
        pick = e
      }
    }
    if (spine.has(pick.to)) break
    spine.add(pick.to)
    cur = pick.to
  }
  return spine
}

function placeLayer(
  ids: string[],
  positions: Record<string, { x: number; y: number }>,
  workflow: Wf,
  centerLine: number,
): void {
  if (ids.length === 0) return
  const widths = ids.map((id) => layoutWidth(workflow, id, nodeKind(workflow, id)))
  const span = widths.reduce((a, w) => a + w, 0) + H_GAP * Math.max(0, ids.length - 1)
  let left = centerLine - span / 2
  ids.forEach((id, i) => {
    const y = positions[id]?.y ?? ORIGIN.y
    positions[id] = { x: left, y }
    left += widths[i] + H_GAP
  })
}

function centerOverChildren(
  id: string,
  children: Map<string, WfEdge[]>,
  positions: Record<string, { x: number; y: number }>,
  workflow: Wf,
): void {
  const outs = children.get(id) ?? []
  if (outs.length === 0) return
  let left = Infinity
  let right = -Infinity
  for (const e of outs) {
    const pos = positions[e.to]
    if (!pos) continue
    const w = layoutWidth(workflow, e.to, nodeKind(workflow, e.to))
    left = Math.min(left, pos.x)
    right = Math.max(right, pos.x + w)
  }
  if (!Number.isFinite(left)) return
  const mid = (left + right) / 2
  const self = positions[id]
  if (!self) return
  const w = layoutWidth(workflow, id, nodeKind(workflow, id))
  positions[id] = { ...self, x: mid - w / 2 }
}

function parentMedianCenterX(
  id: string,
  parents: Map<string, string[]>,
  positions: Record<string, { x: number; y: number }>,
  workflow: Wf,
): number {
  const ps = parents.get(id)
  if (!ps?.length) return nodeCenterX(workflow, id, positions)
  const centers = ps.map((p) => nodeCenterX(workflow, p, positions)).sort((a, b) => a - b)
  const mid = Math.floor(centers.length / 2)
  return centers.length % 2 === 1 ? centers[mid] : (centers[mid - 1] + centers[mid]) / 2
}

function layerY(
  rankIndex: number,
  layers: Map<number, string[]>,
  workflow: Wf,
): number {
  let y = ORIGIN.y
  for (let r = 0; r < rankIndex; r++) {
    const ids = layers.get(r) ?? []
    let h = nodeSize('action').height
    for (const id of ids) {
      h = Math.max(h, layoutHeight(workflow, id, nodeKind(workflow, id)))
    }
    y += h + V_GAP
  }
  return y
}

function alignSpineColumn(
  spine: Set<string>,
  positions: Record<string, { x: number; y: number }>,
  workflow: Wf,
): void {
  const triggerW = layoutWidth(workflow, TRIGGER_ID, 'trigger')
  const column = ORIGIN.x + triggerW / 2
  for (const id of spine) {
    const pos = positions[id]
    if (!pos) continue
    const w = layoutWidth(workflow, id, nodeKind(workflow, id))
    positions[id] = { ...pos, x: column - w / 2 }
  }
}

function stepById(workflow: Wf): Map<string, WfStep> {
  return new Map(workflow.steps.map((s) => [s.id, s]))
}

function nodeKind(workflow: Wf, id: string): string {
  if (id === TRIGGER_ID) return 'trigger'
  const step = stepById(workflow).get(id)
  return step ? paletteKind(step) : 'action'
}

function separateLayer(
  ids: string[],
  positions: Record<string, { x: number; y: number }>,
  workflow: Wf,
  minGap = LANE_X,
): void {
  if (ids.length < 2) return
  const sorted = [...ids].sort((a, b) => positions[a].x - positions[b].x)
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]
    const cur = sorted[i]
    const prevW = layoutWidth(workflow, prev, nodeKind(workflow, prev))
    const curW = layoutWidth(workflow, cur, nodeKind(workflow, cur))
    const needed = positions[prev].x + prevW / 2 + minGap + curW / 2
    if (positions[cur].x < needed) {
      positions[cur].x = needed
    }
  }
}

export function kindColor(kind: string): string {
  switch (kind) {
    case 'trigger':
      return 'var(--kg-primary)'
    case 'condition':
      return 'var(--kg-info)'
    case 'hold':
    case 'task':
      return 'var(--kg-warning)'
    case 'job':
      return 'var(--kg-danger)'
    case 'notify':
      return 'var(--kg-primary)'
    case 'query':
      return 'var(--kg-info)'
    case 'command':
    case 'action':
      return 'var(--kg-success)'
    default:
      return 'var(--kg-border-strong)'
  }
}

export function edgePortLabel(when?: string, input?: string): string {
  if (when === 'yes') return 'yes'
  if (when === 'no') return 'no'
  if (input === 'run') return 'run'
  if (input === 'release') return 'release'
  return ''
}

export function paintEdge(
  kind: string,
  opts: { when?: string; input?: string; hot?: boolean } = {},
): Pick<FlowEdge, 'style' | 'markerEnd'> {
  const { when, input, hot } = opts
  const color =
    when === 'yes'
      ? 'var(--kg-success)'
      : when === 'no'
        ? 'var(--kg-danger)'
        : input === 'release'
          ? 'var(--kg-info)'
          : input === 'run'
            ? 'var(--kg-warning)'
            : kindColor(kind)
  return {
    style: {
      stroke: color,
      strokeWidth: hot ? 2.75 : 2,
      strokeDasharray: when === 'no' || input === 'release' ? '7 5' : undefined,
    },
    markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
  }
}

export function stepDisplayTitle(step: WfStep): string {
  return step.title?.trim() || step.id
}

export function stepConditionLabel(step: WfStep): string {
  if (step.criteria?.trim()) {
    return criteriaSummary(step, [])
  }
  const field = step.field?.trim() || '…'
  const op = step.op?.trim() || '?'
  const value = step.value?.trim() || '…'
  const shortField = field.replace(/^\$\./, '')
  return `${shortField} ${op} ${value}`
}

export function stepDetail(step: WfStep): string {
  if (step.type === 'condition') {
    return stepConditionLabel(step)
  }
  if (step.type === 'notify') return step.to ? `→ ${step.to}` : 'notify'
  if (step.type === 'hold') return step.command?.trim() ? `⌘ ${step.command}` : 'hold'
  if (step.type === 'task') return step.name?.trim() || step.task?.trim() || 'task'
  if (step.type === 'query') return step.query || 'query'
  if (step.type === 'command') return step.command || 'command'
  if (step.type === 'job') {
    const when = step.schedule?.trim() || step.job?.trim() || 'job'
    return step.persist ? `${when} · persist` : when
  }
  return step.type
}

/**
 * Layered top-to-bottom layout: rank from longest path, Sugiyama-style ordering,
 * width-aware columns, main spine aligned under the trigger.
 */
export function autoLayout(workflow: Wf): Record<string, { x: number; y: number }> {
  const edges = resolvedEdges(workflow)
  const rank = computeRank(edges, workflow.steps)
  const children = childrenBySource(edges)
  const parents = new Map<string, string[]>()
  for (const e of edges) {
    const list = parents.get(e.to) ?? []
    list.push(e.from)
    parents.set(e.to, list)
  }

  const layers = layerIds(rank, workflow.steps)
  const maxRank = Math.max(0, ...layers.keys())
  const stepIndex = new Map(workflow.steps.map((s, i) => [s.id, i]))
  const spine = mainSpine(children, rank)

  const out: Record<string, { x: number; y: number }> = {}
  for (const [r, ids] of layers) {
    const y = layerY(r, layers, workflow)
    for (const id of ids) out[id] = { x: ORIGIN.x, y }
  }

  const triggerCenter = ORIGIN.x + layoutWidth(workflow, TRIGGER_ID, 'trigger') / 2

  for (let iter = 0; iter < 8; iter++) {
    const down = iter % 2 === 0
    const rankRange = down
      ? Array.from({ length: maxRank + 1 }, (_, i) => i)
      : Array.from({ length: maxRank + 1 }, (_, i) => maxRank - i)

    for (const r of rankRange) {
      const layer = layers.get(r)
      if (!layer || layer.length === 0) continue
      const sorted = [...layer].sort((a, b) => {
        const ca = parentMedianCenterX(a, parents, out, workflow)
        const cb = parentMedianCenterX(b, parents, out, workflow)
        if (Math.abs(ca - cb) > 0.5) return ca - cb
        return (stepIndex.get(a) ?? 0) - (stepIndex.get(b) ?? 0)
      })
      let center = triggerCenter
      if (r > 0) {
        center =
          sorted.reduce((sum, id) => sum + parentMedianCenterX(id, parents, out, workflow), 0) /
          sorted.length
      }
      placeLayer(sorted, out, workflow, center)
      separateLayer(sorted, out, workflow)
    }

    for (let r = maxRank - 1; r >= 0; r--) {
      const layer = layers.get(r) ?? []
      for (const id of layer) centerOverChildren(id, children, out, workflow)
      separateLayer(layer, out, workflow)
    }
  }

  alignSpineColumn(spine, out, workflow)
  for (const [, layer] of layers) separateLayer(layer, out, workflow)

  return out
}

const PORT_CLOCK: Position[] = [Position.Top, Position.Right, Position.Bottom, Position.Left]

function portAtTurn(base: Position, turn: number): Position {
  const i = PORT_CLOCK.indexOf(base)
  return PORT_CLOCK[(i + turn) % 4]
}

function sideOf(position: Position): Side {
  switch (position) {
    case Position.Top:
      return 'top'
    case Position.Right:
      return 'right'
    case Position.Bottom:
      return 'bottom'
    default:
      return 'left'
  }
}

type HandleRole = 'out' | 'yes' | 'no' | 'in' | 'run' | 'release'

function handleAnchor(
  workflow: Wf,
  nodeId: string,
  positions: Record<string, { x: number; y: number }>,
  role: HandleRole,
): { point: XY; side: Side } | null {
  const pos = positions[nodeId]
  if (!pos) return null
  const kind = nodeKind(workflow, nodeId)
  const w = layoutWidth(workflow, nodeId, kind)
  const h = layoutHeight(workflow, nodeId, kind)
  const saved = workflow.flow?.layout?.[nodeId]
  const turn = normalizePortTurn(saved?.r)
  const flip = !!saved?.f

  let position: Position
  let along = 50

  if (role === 'out' || role === 'yes' || role === 'no') {
    position = portAtTurn(Position.Bottom, turn)
    if (kind === 'condition' && (role === 'yes' || role === 'no')) {
      const yesAlong = flip ? 68 : 32
      const noAlong = flip ? 32 : 68
      along = role === 'yes' ? yesAlong : noAlong
    }
  } else {
    position = portAtTurn(Position.Top, turn)
    if (kind === 'job' && (role === 'run' || role === 'release')) {
      along = role === 'release' ? 68 : 32
    }
  }

  let x = pos.x
  let y = pos.y
  switch (position) {
    case Position.Top:
      x += (w * along) / 100
      break
    case Position.Bottom:
      x += (w * along) / 100
      y += h
      break
    case Position.Left:
      y += (h * along) / 100
      break
    case Position.Right:
      x += w
      y += (h * along) / 100
      break
  }
  return { point: { x, y }, side: sideOf(position) }
}

type RoutedEdge = {
  edge: WfEdge
  source: XY
  target: XY
  sSide: Side
  tSide: Side
  offsets: EdgeOffsets | undefined
}

function allNodeIds(workflow: Wf): string[] {
  return [TRIGGER_ID, ...workflow.steps.map((s) => s.id)]
}

function nodeBox(
  workflow: Wf,
  id: string,
  positions: Record<string, { x: number; y: number }>,
): { x0: number; y0: number; x1: number; y1: number } {
  const pos = positions[id]
  const kind = nodeKind(workflow, id)
  const w = layoutWidth(workflow, id, kind)
  const h = layoutHeight(workflow, id, kind)
  const x = pos?.x ?? 0
  const y = pos?.y ?? 0
  return {
    x0: x - ROUTE_PAD,
    y0: y - ROUTE_PAD,
    x1: x + w + ROUTE_PAD,
    y1: y + h + ROUTE_PAD,
  }
}

function nearly(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.51
}

function segIntersectsBox(a: XY, b: XY, box: { x0: number; y0: number; x1: number; y1: number }): boolean {
  if (nearly(a.x, b.x)) {
    const x = a.x
    if (x < box.x0 || x > box.x1) return false
    const y0 = Math.min(a.y, b.y)
    const y1 = Math.max(a.y, b.y)
    return y1 >= box.y0 && y0 <= box.y1
  }
  if (nearly(a.y, b.y)) {
    const y = a.y
    if (y < box.y0 || y > box.y1) return false
    const x0 = Math.min(a.x, b.x)
    const x1 = Math.max(a.x, b.x)
    return x1 >= box.x0 && x0 <= box.x1
  }
  return false
}

function edgePolyline(r: Pick<RoutedEdge, 'source' | 'target' | 'sSide' | 'tSide' | 'offsets'>): XY[] {
  return orthogonalPoints(r.source, r.target, r.sSide, r.tSide, EDGE_STUB, r.offsets)
}

function interiorHitsNodes(
  r: Pick<RoutedEdge, 'source' | 'target' | 'sSide' | 'tSide' | 'offsets' | 'edge'>,
  workflow: Wf,
  positions: Record<string, { x: number; y: number }>,
): boolean {
  const pts = edgePolyline(r)
  if (pts.length < 3) return false
  const exclude = new Set([r.edge.from, r.edge.to])
  for (let i = 1; i < pts.length - 2; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    for (const id of allNodeIds(workflow)) {
      if (exclude.has(id)) continue
      if (segIntersectsBox(a, b, nodeBox(workflow, id, positions))) return true
    }
  }
  return false
}

function offsetsActive(offsets: EdgeOffsets | undefined): boolean {
  return !!offsets && offsets.some((n) => n !== 0)
}

function collapsedSegments(
  r: Pick<RoutedEdge, 'source' | 'target' | 'sSide' | 'tSide' | 'offsets'>,
): number {
  return edgePolyline(r).length - 1
}

/** Prefer fewer bends when multiple offsets clear obstacles equally. */
function chooseOffsets(
  geom: Pick<RoutedEdge, 'source' | 'target' | 'sSide' | 'tSide' | 'edge'>,
  workflow: Wf,
  positions: Record<string, { x: number; y: number }>,
): EdgeOffsets | undefined {
  const none: EdgeOffsets | undefined = undefined
  if (!interiorHitsNodes({ ...geom, offsets: none }, workflow, positions)) return none

  const deltas = [28, 56, 84, 112, 140, 168, -28, -56, -84, -112, -140, -168]
  const candidates: EdgeOffsets[] = []
  for (const d of deltas) {
    candidates.push([0, d, 0], [0, 0, d], [d, 0, 0], [d, d, 0], [0, d, d])
  }

  let best: EdgeOffsets | undefined
  let bestSegs = Infinity
  for (const offsets of candidates) {
    const trial = { ...geom, offsets }
    if (interiorHitsNodes(trial, workflow, positions)) continue
    const segs = collapsedSegments(trial)
    if (segs < bestSegs) {
      bestSegs = segs
      best = offsets
    }
  }
  return best
}

function interiorSegs(points: XY[]): Array<[XY, XY]> {
  if (points.length < 3) return []
  const segs: Array<[XY, XY]> = []
  for (let i = 1; i < points.length - 2; i++) segs.push([points[i], points[i + 1]])
  return segs
}

function axisSegsOverlap(a1: XY, a2: XY, b1: XY, b2: XY): boolean {
  if (nearly(a1.x, a2.x) && nearly(b1.x, b2.x) && nearly(a1.x, b1.x)) {
    const ay0 = Math.min(a1.y, a2.y)
    const ay1 = Math.max(a1.y, a2.y)
    const by0 = Math.min(b1.y, b2.y)
    const by1 = Math.max(b1.y, b2.y)
    return Math.min(ay1, by1) - Math.max(ay0, by0) > 14
  }
  if (nearly(a1.y, a2.y) && nearly(b1.y, b2.y) && nearly(a1.y, b1.y)) {
    const ax0 = Math.min(a1.x, a2.x)
    const ax1 = Math.max(a1.x, a2.x)
    const bx0 = Math.min(b1.x, b2.x)
    const bx1 = Math.max(b1.x, b2.x)
    return Math.min(ax1, bx1) - Math.max(ax0, bx0) > 14
  }
  return false
}

function routesOverlap(a: RoutedEdge, b: RoutedEdge): boolean {
  const pa = interiorSegs(edgePolyline(a))
  const pb = interiorSegs(edgePolyline(b))
  for (const [a1, a2] of pa) {
    for (const [b1, b2] of pb) {
      if (axisSegsOverlap(a1, a2, b1, b2)) return true
    }
  }
  return false
}

function staggerOverlappingRoutes(
  routes: RoutedEdge[],
  workflow: Wf,
  positions: Record<string, { x: number; y: number }>,
): void {
  const bySource = new Map<string, RoutedEdge[]>()
  for (const r of routes) {
    const list = bySource.get(r.edge.from) ?? []
    list.push(r)
    bySource.set(r.edge.from, list)
  }
  for (const group of bySource.values()) {
    if (group.length < 2) continue
    group.sort((a, b) => a.target.x - b.target.x)
    for (let j = 1; j < group.length; j++) {
      for (let guard = 0; guard < 10; guard++) {
        let overlaps = false
        for (let i = 0; i < j; i++) {
          if (routesOverlap(group[i], group[j])) {
            overlaps = true
            break
          }
        }
        if (!overlaps) break
        const base = group[j].offsets ?? emptyOffsets()
        const next: EdgeOffsets = [base[0], base[1] + CROSS_STAGGER, base[2]]
        const trial = { ...group[j], offsets: next }
        if (interiorHitsNodes(trial, workflow, positions)) break
        group[j].offsets = next
      }
    }
  }
}

function routeGeometry(
  workflow: Wf,
  positions: Record<string, { x: number; y: number }>,
  edge: WfEdge,
): RoutedEdge | null {
  const targetStep = stepById(workflow).get(edge.to)
  const targetKind = targetStep ? paletteKind(targetStep) : 'action'

  const sourceRole: HandleRole =
    edge.when === 'yes' ? 'yes' : edge.when === 'no' ? 'no' : 'out'
  const targetRole: HandleRole =
    targetKind === 'job' ? (edge.input === 'release' ? 'release' : 'run') : 'in'

  const src = handleAnchor(workflow, edge.from, positions, sourceRole)
  const tgt = handleAnchor(workflow, edge.to, positions, targetRole)
  if (!src || !tgt) return null

  return {
    edge,
    source: src.point,
    target: tgt.point,
    sSide: src.side,
    tSide: tgt.side,
    offsets: undefined,
  }
}

function packRoutedEdge(r: RoutedEdge): WfEdge {
  const out: WfEdge = { from: r.edge.from, to: r.edge.to }
  if (r.edge.when === 'yes' || r.edge.when === 'no') out.when = r.edge.when
  if (r.edge.input === 'run' || r.edge.input === 'release') out.input = r.edge.input
  if (offsetsActive(r.offsets)) out.offsets = [...r.offsets!]
  return out
}

/** Recompute orthogonal offsets from node positions; drop bends/offsets when the default route suffices. */
export function autoLayoutEdges(
  workflow: Wf,
  positions: Record<string, { x: number; y: number }>,
  edges: WfEdge[],
): WfEdge[] {
  const routes: RoutedEdge[] = []
  for (const edge of edges) {
    const geom = routeGeometry(workflow, positions, edge)
    if (!geom) {
      routes.push({
        edge,
        source: { x: 0, y: 0 },
        target: { x: 0, y: 0 },
        sSide: 'bottom',
        tSide: 'top',
        offsets: undefined,
      })
      continue
    }
    geom.offsets = chooseOffsets(geom, workflow, positions)
    routes.push(geom)
  }
  staggerOverlappingRoutes(routes, workflow, positions)
  return routes.map(packRoutedEdge)
}

/** Replace node positions with a fresh top-to-bottom layout; keep stored sizes and port options. */
export function applyAutoLayout(workflow: Wf): Wf {
  const positions = autoLayout(workflow)
  const prev = workflow.flow?.layout ?? {}
  const layout: Record<string, WfLayoutPoint> = {}
  for (const [id, pos] of Object.entries(positions)) {
    layout[id] = { ...prev[id], x: pos.x, y: pos.y }
  }
  const topology = resolvedEdges(workflow).map(({ bend: _b, offsets: _o, ...e }) => e)
  const edges = autoLayoutEdges(workflow, positions, topology)
  return {
    ...workflow,
    flow: {
      ...workflow.flow,
      edges,
      layout,
    },
  }
}

function layoutPoint(workflow: Wf, id: string, fallbackIndex: number): WfLayoutPoint {
  const saved = workflow.flow?.layout?.[id]
  if (saved) return saved
  const auto = autoLayout(workflow)
  const fallbackY = ORIGIN.y + fallbackIndex * (nodeSize('action').height + V_GAP)
  return auto[id] ?? { x: ORIGIN.x, y: fallbackY }
}

function nodeDimensions(workflow: Wf, id: string, kind: string): { width: number; height: number } {
  const saved = workflow.flow?.layout?.[id]
  const defaults = nodeSize(kind)
  const width = saved?.w && saved.w > 0 ? saved.w : defaults.width
  const height = saved?.h && saved.h > 0 ? saved.h : defaults.height
  return { width, height }
}

const CANVAS_EDGE_PADDING = 120
const CANVAS_HEIGHT_FLOOR = 480

/** Minimum canvas height in px: at least viewport floor, or tall enough for all nodes. */
export function diagramCanvasHeight(workflow: Wf | null, viewportFloor = CANVAS_HEIGHT_FLOOR): number {
  if (!workflow) return viewportFloor
  const { nodes } = buildCanvas(workflow, '')
  let maxBottom = 0
  for (const node of nodes) {
    const kind = node.data.kind
    const h = node.height ?? nodeSize(kind).height
    maxBottom = Math.max(maxBottom, node.position.y + h)
  }
  const content = maxBottom + CANVAS_EDGE_PADDING
  return Math.max(viewportFloor, Math.ceil(content))
}

function portTurn(workflow: Wf, id: string): 0 | 1 | 2 | 3 | undefined {
  const turn = normalizePortTurn(workflow.flow?.layout?.[id]?.r)
  return turn || undefined
}

export function buildCanvas(workflow: Wf | null, selected: string): { nodes: FlowNode[]; edges: FlowEdge[] } {
  if (!workflow) return { nodes: [], edges: [] }
  const triggerDims = nodeDimensions(workflow, TRIGGER_ID, 'trigger')
  const nodes: FlowNode[] = [
    {
      id: TRIGGER_ID,
      type: 'wf',
      position: layoutPoint(workflow, TRIGGER_ID, 0),
      data: {
        kind: 'trigger',
        variant: 'trigger',
        title: workflow.trigger.schedule?.trim() || workflow.trigger.command?.trim() || workflow.name || '…',
        detail: '',
        active: selected === TRIGGER_ID,
        turn: portTurn(workflow, TRIGGER_ID),
      },
      width: triggerDims.width,
      height: triggerDims.height,
      style: { width: triggerDims.width, height: triggerDims.height },
      draggable: true,
      selectable: true,
      connectable: true,
    },
  ]
  workflow.steps.forEach((step, i) => {
    const display = paletteKind(step)
    const dims = nodeDimensions(workflow, step.id, display)
    nodes.push({
      id: step.id,
      type: 'wf',
      position: layoutPoint(workflow, step.id, i + 1),
      data: {
        kind: display,
        variant: step.type || display,
        title: stepDisplayTitle(step),
        detail:
          display === 'condition'
            ? stepConditionLabel(step)
            : step.title?.trim()
              ? step.id
              : stepDetail(step),
        active: selected === step.id,
        turn: portTurn(workflow, step.id),
        flip: display === 'condition' && !!workflow.flow?.layout?.[step.id]?.f ? true : undefined,
      },
      width: dims.width,
      height: dims.height,
      style: { width: dims.width, height: dims.height },
      draggable: true,
      selectable: true,
      connectable: true,
    })
  })
  const byId = Object.fromEntries(workflow.steps.map((s) => [s.id, s]))
  const edges: FlowEdge[] = resolvedEdges(workflow).map((e, i) => {
    const target = byId[e.to]
    const kind = target ? paletteKind(target) : 'action'
    const linked = selected === e.from || selected === e.to
    const id = `e-${e.from}-${e.to}-${e.when ?? ''}-${i}`
    return {
      id,
      source: e.from,
      target: e.to,
      sourceHandle: edgeSourceHandle(e),
      targetHandle: edgeTargetHandle(target, e),
      type: 'wfEdge',
      data: {
        kind,
        when: e.when,
        input: e.input,
        label: edgePortLabel(e.when, e.input),
        offsets: e.offsets,
        bend: e.bend,
      },
      ...paintEdge(kind, { when: e.when, input: e.input, hot: linked }),
    }
  })
  return { nodes, edges }
}

function edgeTargetHandle(target: WfStep | undefined, e: WfEdge): string | undefined {
  if (!target) return undefined
  const kind = paletteKind(target)
  if (kind === 'condition') return 'in'
  if (kind === 'job') {
    if (e.input === 'release') return 'release'
    return 'run'
  }
  return undefined
}

function edgeSourceHandle(e: WfEdge): string | undefined {
  if (e.when === 'yes') return 'yes'
  if (e.when === 'no') return 'no'
  return undefined
}

export function edgesFromFlow(edges: FlowEdge[]): WfEdge[] {
  return edges
    .filter((e) => e.source && e.target)
    .map((e) => {
      const when = e.sourceHandle === 'yes' ? 'yes' : e.sourceHandle === 'no' ? 'no' : ''
      const edge: WfEdge = { from: e.source, to: e.target }
      if (when === 'yes' || when === 'no') edge.when = when
      if (e.targetHandle === 'release') edge.input = 'release'
      else if (e.targetHandle === 'run') edge.input = 'run'
      const offsets = e.data?.offsets
      if (offsets && offsets.some((n) => n !== 0)) {
        edge.offsets = offsets
      } else {
        const bend = e.data?.bend
        if (bend && Number.isFinite(bend.x) && Number.isFinite(bend.y)) {
          edge.bend = { x: bend.x, y: bend.y }
        }
      }
      return edge
    })
}

export function layoutFromNodes(nodes: FlowNode[]): Record<string, WfLayoutPoint> {
  const layout: Record<string, WfLayoutPoint> = {}
  for (const node of nodes) {
    const point: WfLayoutPoint = { x: node.position.x, y: node.position.y }
    const w = node.measured?.width ?? node.width
    const h = node.measured?.height ?? node.height
    if (w && w > 0) point.w = w
    if (h && h > 0) point.h = h
    const turn = normalizePortTurn(node.data.turn)
    if (turn) point.r = turn
    if (node.data.flip) point.f = true
    layout[node.id] = point
  }
  return layout
}

export { minNodeSize }

export function structureKey(workflow: Wf | null): string {
  if (!workflow) return ''
  return JSON.stringify({
    name: workflow.name,
    trigger: workflow.trigger,
    steps: workflow.steps,
    edges: resolvedEdges(workflow),
    layout: workflow.flow?.layout,
  })
}

/** Graph contents without canvas positions — used so dragging does not rebuild nodes. */
export function topologyKey(workflow: Wf | null): string {
  if (!workflow) return ''
  return JSON.stringify({
    name: workflow.name,
    trigger: workflow.trigger,
    steps: workflow.steps,
    edges: resolvedEdges(workflow).map(({ bend: _bend, offsets: _offsets, ...edge }) => edge),
  })
}

export { incomingCount }