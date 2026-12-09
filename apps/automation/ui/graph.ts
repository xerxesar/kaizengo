import { MarkerType } from '@xyflow/react'
import type { FlowEdge, FlowNode } from './flow-types'
import { paletteKind } from './kinds'
import { nodeSize } from './sizes'
import { criteriaSummary } from './conditionCriteria'
import { TRIGGER_ID, incomingCount, resolvedEdges, type Wf, type WfEdge, type WfStep } from './spec'

export type { FlowData, FlowEdge, FlowNode } from './flow-types'

const LANE_X = 280
const LANE_Y = 100
const ORIGIN = { x: 48, y: 180 }

export function kindColor(kind: string): string {
  switch (kind) {
    case 'trigger':
      return 'var(--kg-primary)'
    case 'hold':
      return 'var(--kg-warning)'
    case 'action':
      return 'var(--kg-success)'
    case 'command':
    case 'query':
      return 'var(--kg-success)'
    case 'condition':
      return 'var(--kg-primary)'
    case 'job':
      return 'var(--kg-warning)'
    default:
      return 'var(--kg-border-strong)'
  }
}

function paintEdge(kind: string, hot: boolean): Pick<FlowEdge, 'style' | 'markerEnd'> {
  const color = kindColor(kind)
  return {
    style: { stroke: color, strokeWidth: hot ? 2.75 : 2 },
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
  if (step.type === 'hold') {
    const sig = step.signal === 'approval' ? 'approval' : 'resume'
    return step.assignees ? `${sig}: ${step.assignees}` : sig
  }
  if (step.type === 'query') return step.query || 'query'
  if (step.type === 'command') return step.command || 'command'
  if (step.type === 'job') {
    const when = step.schedule?.trim() || step.job?.trim() || 'job'
    return step.persist ? `${when} · persist` : when
  }
  return step.type
}

/** Horizontal auto-layout from edges (left → right lanes, branch stacks vertically). */
export function autoLayout(workflow: Wf): Record<string, { x: number; y: number }> {
  const edges = resolvedEdges(workflow)
  const depth = new Map<string, number>()
  depth.set(TRIGGER_ID, 0)
  for (let pass = 0; pass < workflow.steps.length + 2; pass++) {
    for (const e of edges) {
      const fromDepth = depth.get(e.from)
      if (fromDepth === undefined) continue
      const next = fromDepth + 1
      depth.set(e.to, Math.max(depth.get(e.to) ?? 0, next))
    }
  }
  workflow.steps.forEach((step, i) => {
    if (!depth.has(step.id)) depth.set(step.id, i + 1)
  })
  const perLane = new Map<number, number>()
  const out: Record<string, { x: number; y: number }> = {
    [TRIGGER_ID]: { x: ORIGIN.x, y: ORIGIN.y },
  }
  const sorted = [...workflow.steps].sort((a, b) => (depth.get(a.id) ?? 0) - (depth.get(b.id) ?? 0))
  for (const step of sorted) {
    const lane = depth.get(step.id) ?? 1
    const slot = perLane.get(lane) ?? 0
    perLane.set(lane, slot + 1)
    out[step.id] = {
      x: ORIGIN.x + lane * LANE_X,
      y: ORIGIN.y + slot * LANE_Y,
    }
  }
  return out
}

function nodePosition(workflow: Wf, id: string, fallbackIndex: number): { x: number; y: number } {
  const saved = workflow.flow?.layout?.[id]
  if (saved) return saved
  const auto = autoLayout(workflow)
  return auto[id] ?? { x: ORIGIN.x + fallbackIndex * LANE_X, y: ORIGIN.y }
}

export function buildCanvas(workflow: Wf | null, selected: string): { nodes: FlowNode[]; edges: FlowEdge[] } {
  if (!workflow) return { nodes: [], edges: [] }
  const nodes: FlowNode[] = [
    {
      id: TRIGGER_ID,
      type: 'wf',
      position: nodePosition(workflow, TRIGGER_ID, 0),
      data: {
        kind: 'trigger',
        title: workflow.trigger.schedule?.trim() || workflow.trigger.command?.trim() || workflow.name || '…',
        detail: '',
        active: selected === TRIGGER_ID,
      },
      ...nodeSize('trigger'),
      connectable: true,
    },
  ]
  workflow.steps.forEach((step, i) => {
    const display = paletteKind(step)
    nodes.push({
      id: step.id,
      type: 'wf',
      position: nodePosition(workflow, step.id, i + 1),
      data: {
        kind: display,
        title: stepDisplayTitle(step),
        detail:
          display === 'condition'
            ? stepConditionLabel(step)
            : step.title?.trim()
              ? step.id
              : stepDetail(step),
        active: selected === step.id,
      },
      ...nodeSize(display),
      ...(display === 'condition'
        ? { className: 'overflow-visible', connectable: true as const }
        : { connectable: true as const }),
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
      targetHandle: target && paletteKind(target) === 'condition' ? 'in' : undefined,
      type: 'smoothstep',
      data: { kind, when: e.when },
      ...paintEdge(kind, linked),
    }
  })
  return { nodes, edges }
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
      return edge
    })
}

export function layoutFromNodes(nodes: FlowNode[]): Record<string, { x: number; y: number }> {
  const layout: Record<string, { x: number; y: number }> = {}
  for (const node of nodes) {
    layout[node.id] = { x: node.position.x, y: node.position.y }
  }
  return layout
}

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

export { incomingCount }