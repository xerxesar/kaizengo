import type { Edge, Node } from '@xyflow/react'

export type FlowData = { kind: string; title: string; detail: string; active: boolean }
export type FlowNode = Node<FlowData, 'wf'>
export type FlowEdge = Edge<{ kind: string; when?: string }>