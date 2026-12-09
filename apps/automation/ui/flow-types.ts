import type { Edge, EdgeOffsets, Node } from '@/lib/xyflow'

export type FlowData = {
  kind: string
  variant: string
  title: string
  detail: string
  active: boolean
  turn?: 0 | 1 | 2 | 3
  /** Condition only: swap yes/no handle placement along the outbound side. */
  flip?: boolean
}
export type FlowNode = Node<FlowData, 'wf'>
export type FlowEdgeData = {
  kind: string
  when?: string
  input?: string
  label?: string
  offsets?: EdgeOffsets
  /** @deprecated converted to offsets when the edge is drawn */
  bend?: { x: number; y: number }
}
export type FlowEdge = Edge<FlowEdgeData, 'wfEdge'>