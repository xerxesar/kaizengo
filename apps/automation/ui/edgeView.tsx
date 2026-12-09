import { createContext, memo, useContext } from 'react'
import {
  EdgeLabelRenderer,
  EdgeToolbar,
  SegmentEdge,
  labelAnchor,
  offsetsFromBend,
  orthogonalPoints,
  useReactFlow,
  type EdgeOffsets,
  type EdgeProps,
} from '@/lib/xyflow'
import { Button } from '@/components/ui/button'
import { t } from '@/lib'
import { kindColor } from './graph'
import type { FlowEdge } from './flow-types'
import { portLabelText } from './portLabels'

export type WfEdgeBendUpdater = (
  edgeId: string,
  offsets: EdgeOffsets | undefined,
  commit: boolean,
) => void

export const WfEdgeBendContext = createContext<WfEdgeBendUpdater | null>(null)

function WfEdgeViewInner(props: EdgeProps<FlowEdge>) {
  const onOffsetsChange = useContext(WfEdgeBendContext)
  const { deleteElements } = useReactFlow()
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected, style } =
    props
  const kind = data?.kind ?? 'action'
  const stroke = (style?.stroke as string | undefined) ?? kindColor(kind)
  const portLabel = data?.label?.trim() || ''
  const sSide =
    sourcePosition === 'top' ? 'top' : sourcePosition === 'left' ? 'left' : sourcePosition === 'right' ? 'right' : 'bottom'
  const tSide =
    targetPosition === 'bottom' ? 'bottom' : targetPosition === 'left' ? 'left' : targetPosition === 'right' ? 'right' : 'top'
  const points = orthogonalPoints(
    { x: sourceX, y: sourceY },
    { x: targetX, y: targetY },
    sSide,
    tSide,
    16,
    data?.offsets ??
      (data?.bend
        ? offsetsFromBend({ x: sourceX, y: sourceY }, { x: targetX, y: targetY }, sSide, tSide, 16, data.bend)
        : undefined),
  )
  const labelAt = labelAnchor(points)

  return (
    <SegmentEdge
      {...props}
      handleColor={stroke}
      onOffsetsChange={
        onOffsetsChange ? (offsets, commit) => onOffsetsChange(id, offsets, commit) : undefined
      }
    >
      {portLabel ? (
        <EdgeLabelRenderer>
          <span
            className="nodrag nopan pointer-events-none absolute rounded-full border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
            style={{
              transform: `translate(-50%, -50%) translate(${labelAt.x}px, ${labelAt.y - 14}px)`,
              color: stroke,
              borderColor: stroke,
              background: 'var(--kg-surface)',
            }}
          >
            {portLabelText(portLabel)}
          </span>
        </EdgeLabelRenderer>
      ) : null}
      <EdgeToolbar edgeId={id} x={labelAt.x} y={labelAt.y + (portLabel ? 22 : -28)} isVisible={!!selected} alignX="center" alignY="center">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="nodrag nopan h-7 border-[var(--kg-danger)] px-2 text-xs text-[var(--kg-danger)]"
          onClick={(e) => {
            e.stopPropagation()
            void deleteElements({ edges: [{ id }] })
          }}
        >
          {t('workflow.editor.delete_edge')}
        </Button>
      </EdgeToolbar>
    </SegmentEdge>
  )
}

export const WfEdgeView = memo(WfEdgeViewInner)
