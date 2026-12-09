import { useCallback, useRef, type ReactNode } from 'react'
import { BaseEdge, EdgeSegmentHandle, Position, type EdgeProps } from '@xyflow/react'
import {
  applyChannels,
  clampOnSegment,
  defaultChannels,
  editableSegments,
  emptyOffsets,
  offsetForPointer,
  offsetsFromBend,
  orthogonalPath,
  orthogonalPoints,
  type EdgeOffsets,
  type PathSegment,
  type Side,
  type XY,
} from './orthogonal'

function sideOf(pos: Position | undefined, fallback: Side): Side {
  if (pos === Position.Top) return 'top'
  if (pos === Position.Bottom) return 'bottom'
  if (pos === Position.Left) return 'left'
  if (pos === Position.Right) return 'right'
  return fallback
}

function uniqueChannels(segs: PathSegment[]): PathSegment[] {
  const seen = new Set<number>()
  const out: PathSegment[] = []
  for (const seg of segs) {
    if (seen.has(seg.channel)) continue
    seen.add(seg.channel)
    out.push(seg)
  }
  return out
}

export type SegmentEdgeData = {
  offsets?: EdgeOffsets
  bend?: XY
}

export type SegmentEdgeChange = (offsets: EdgeOffsets | undefined, commit: boolean) => void

export function SegmentEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  markerEnd,
  selected,
  data,
  onOffsetsChange,
  children,
  handleColor,
}: EdgeProps & {
  data?: SegmentEdgeData
  onOffsetsChange?: SegmentEdgeChange
  children?: ReactNode
  handleColor?: string
}) {
  const source = { x: sourceX, y: sourceY }
  const target = { x: targetX, y: targetY }
  const sSide = sideOf(sourcePosition, 'bottom')
  const tSide = sideOf(targetPosition, 'top')
  const offset = 16
  const stored = data?.offsets
  const offsets =
    stored ??
    (data?.bend ? offsetsFromBend(source, target, sSide, tSide, offset, data.bend) : undefined)
  const base = defaultChannels(source, target, sSide, tSide, offset)
  const channels = applyChannels(base, offsets)
  const points = orthogonalPoints(source, target, sSide, tSide, offset, offsets)
  const path = orthogonalPath(points)
  const liveSegs = onOffsetsChange && selected ? uniqueChannels(editableSegments(points, channels)) : []
  const draggingChannel = useRef<0 | 1 | 2 | null>(null)
  const frozenSegs = useRef<PathSegment[]>([])
  let segs = liveSegs
  if (draggingChannel.current == null) {
    frozenSegs.current = liveSegs
  } else {
    const liveByChannel = new Map(liveSegs.map((seg) => [seg.channel, seg]))
    segs = frozenSegs.current.map((seg) => liveByChannel.get(seg.channel) ?? seg)
  }
  const stroke = (style?.stroke as string | undefined) ?? handleColor ?? 'var(--kg-border-strong)'

  const setChannel = useCallback(
    (channel: 0 | 1 | 2, pointer: XY, commit: boolean) => {
      if (!onOffsetsChange) return
      draggingChannel.current = commit ? null : channel
      const next: EdgeOffsets = [...(offsets ?? emptyOffsets())] as EdgeOffsets
      next[channel] = offsetForPointer(channel, base.verticalTrunks, base, pointer)
      const clear = next[0] === 0 && next[1] === 0 && next[2] === 0
      onOffsetsChange(clear ? undefined : next, commit)
    },
    [onOffsetsChange, offsets, base],
  )

  function onReset(channel: 0 | 1 | 2, e: { stopPropagation(): void; preventDefault(): void }) {
    e.stopPropagation()
    e.preventDefault()
    if (!onOffsetsChange) return
    const next: EdgeOffsets = [...(offsets ?? emptyOffsets())] as EdgeOffsets
    next[channel] = 0
    const clear = next[0] === 0 && next[1] === 0 && next[2] === 0
    onOffsetsChange(clear ? undefined : next, true)
  }

  return (
    <>
      <BaseEdge path={path} style={style} markerEnd={markerEnd} interactionWidth={12} />
      {segs.map((seg) => (
        <path
          key={`${id}-hit-${seg.channel}`}
          d={`M${seg.a.x} ${seg.a.y}L${seg.b.x} ${seg.b.y}`}
          fill="none"
          stroke="transparent"
          strokeWidth={16}
          className="react-flow__edge-segment-hit nodrag nopan"
          onDoubleClick={(e) => onReset(seg.channel, e)}
        />
      ))}
      {children}
      {segs.map((seg) => {
        const at = clampOnSegment(seg.mid, seg.a, seg.b)
        return (
          <EdgeSegmentHandle
            key={`${id}-${seg.channel}`}
            x={at.x}
            y={at.y}
            axis={seg.vertical ? 'x' : 'y'}
            color={stroke}
            onDrag={(point, end) => setChannel(seg.channel, point, end)}
            onDoubleClick={(e) => onReset(seg.channel, e)}
          />
        )
      })}
    </>
  )
}
