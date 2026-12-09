/**
 * App-facing React Flow. The library itself lives in `internal/spa/vendor/xyflow`
 * (fork of @xyflow/react 13 / @xyflow/system). Custom nodes/edges are registered
 * with `nodeTypes` / `edgeTypes`. Path editing uses `<EdgeSegmentHandle />`.
 */
import '@xyflow/react/dist/style.css'
import './xyflow.css'

export { XyFlow, XyFlowHost } from './XyFlow'
export { SegmentEdge, type SegmentEdgeChange, type SegmentEdgeData } from './SegmentEdge'
export {
  applyChannels,
  clampOnSegment,
  defaultChannels,
  editableSegments,
  emptyOffsets,
  normalizeOffsets,
  offsetForPointer,
  offsetsEqual,
  offsetsFromBend,
  orthogonalPath,
  orthogonalPoints,
  labelAnchor,
  type EdgeOffsets,
  type PathSegment,
  type Side,
  type XY,
} from './orthogonal'

export {
  Background,
  BaseEdge,
  ConnectionMode,
  Controls,
  EdgeLabelRenderer,
  EdgeSegmentHandle,
  EdgeToolbar,
  Handle,
  MarkerType,
  NodeChangeset,
  NodeResizer,
  NodeToolbar,
  Position,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useUpdateNodeInternals,
  type Connection,
  type Edge,
  type EdgeProps,
  type EdgeSegmentAxis,
  type Node,
  type NodeChange,
  type NodeProps,
  type OnNodesChange,
  type ReactFlowInstance,
  type ReactFlowProps,
} from '@xyflow/react'
