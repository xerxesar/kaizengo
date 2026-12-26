import { createContext, memo, useContext, useEffect, useRef, type CSSProperties } from 'react'
import {
  Handle,
  NodeResizer,
  NodeToolbar,
  Position,
  useUpdateNodeInternals,
  type NodeProps,
} from '@/lib/xyflow'
import { Button } from '@/components/ui/button'
import { ArrowLeftRight, RotateCw } from 'lucide-react'
import { t } from '@/lib'
import type { FlowNode } from './flow-types'
import { kindColor } from './graph'
import { minNodeSize, nodeSize } from './sizes'
import type { PaletteKind } from './kinds'
import type { PortTurn } from './spec'
import { portLabelText } from './portLabels'

export type WfPortLayoutActions = {
  rotate: (id: string) => void
  flip: (id: string) => void
}

export const WfPortLayoutContext = createContext<WfPortLayoutActions | null>(null)

const CLOCK: Position[] = [Position.Top, Position.Right, Position.Bottom, Position.Left]

function portPosition(base: Position, turn: PortTurn): Position {
  const i = CLOCK.indexOf(base)
  return CLOCK[(i + turn) % 4]
}

function along(pos: Position, pct: number): CSSProperties | undefined {
  if (pct === 50) return undefined
  if (pos === Position.Left || pos === Position.Right) return { top: `${pct}%` }
  return { left: `${pct}%` }
}

function paletteLabel(kind: PaletteKind): string {
  return t(`workflow.editor.kind_${kind}`)
}

const handleClass = 'nodrag !z-30 !h-3 !w-3 !border-2 !opacity-100'

function handleStyle(color: string, extra?: CSSProperties): CSSProperties {
  return {
    background: color,
    borderColor: 'var(--kg-surface)',
    opacity: 1,
    ...extra,
  }
}

const dockLabelClass =
  'pointer-events-none absolute z-20 whitespace-nowrap rounded border px-1 py-px text-[9px] font-semibold uppercase tracking-wide'

function dockLabelStyle(position: Position, alongPct: number): CSSProperties {
  const along =
    position === Position.Left || position === Position.Right
      ? { top: `${alongPct}%` }
      : { left: `${alongPct}%` }
  const gap = 7
  switch (position) {
    case Position.Top:
      return { ...along, top: 0, transform: `translate(-50%, calc(-100% - ${gap}px))` }
    case Position.Bottom:
      return { ...along, bottom: 0, transform: `translate(-50%, calc(100% + ${gap}px))` }
    case Position.Left:
      return { ...along, left: 0, transform: `translate(calc(-100% - ${gap}px), -50%)` }
    case Position.Right:
      return { ...along, right: 0, transform: `translate(calc(100% + ${gap}px), -50%)` }
    default:
      return along
  }
}

function PortDockLabel({
  position,
  along,
  color,
  port,
}: {
  position: Position
  along: number
  color: string
  port: string
}) {
  return (
    <span
      className={dockLabelClass}
      style={{
        ...dockLabelStyle(position, along),
        color,
        borderColor: color,
        background: 'var(--kg-surface)',
      }}
    >
      {portLabelText(port)}
    </span>
  )
}

function variantColor(variant: string, kind: string): string {
  return kindColor(variant || kind)
}

function kindClass(variant: string): string {
  switch (variant) {
    case 'trigger':
      return 'text-[var(--kg-primary)]'
    case 'hold':
    case 'task':
      return 'text-[var(--kg-warning)]'
    case 'job':
      return 'text-[var(--kg-danger)]'
    case 'query':
      return 'text-[var(--kg-info)]'
    case 'notify':
      return 'text-[var(--kg-primary)]'
    case 'condition':
      return 'text-[var(--kg-info)]'
    case 'command':
    case 'action':
      return 'text-[var(--kg-success)]'
    default:
      return 'text-[var(--kg-text-muted)]'
  }
}

function shellStyle(variant: string, color: string, active: boolean): CSSProperties {
  const ring = active ? color : 'var(--kg-border)'
  const fill = `${color}14`
  const base: CSSProperties = {
    background: `color-mix(in srgb, ${color} 9%, var(--kg-surface))`,
    boxShadow: `0 1px 3px var(--kg-shadow), inset 4px 0 0 ${color}`,
    border: `1px solid ${ring}`,
  }
  switch (variant) {
    case 'trigger':
      return {
        ...base,
        boxShadow: `0 1px 3px var(--kg-shadow)`,
        borderRadius: '999px',
        border: `2px solid ${color}`,
        background: fill,
      }
    case 'condition':
      return {
        ...base,
        boxShadow: `0 1px 3px var(--kg-shadow)`,
        borderRadius: 'var(--kg-radius)',
        background: `color-mix(in srgb, ${color} 12%, var(--kg-surface))`,
      }
    case 'hold':
    case 'task':
      return {
        ...base,
        borderRadius: 'var(--kg-radius)',
        border: `2px dashed ${color}`,
        boxShadow: 'none',
      }
    case 'job':
      return {
        ...base,
        boxShadow: `0 1px 3px var(--kg-shadow)`,
        borderRadius: 'var(--kg-radius)',
        border: `2px solid ${color}`,
      }
    case 'query':
      return {
        ...base,
        borderRadius: 'var(--kg-radius)',
        boxShadow: `0 1px 3px var(--kg-shadow), inset 4px 0 0 ${color}`,
        borderStyle: 'solid',
      }
    case 'notify':
      return {
        ...base,
        borderRadius: '1.25rem',
        boxShadow: `0 1px 3px var(--kg-shadow)`,
      }
    case 'command':
    case 'action':
    default:
      return {
        ...base,
        borderRadius: 'var(--kg-radius)',
      }
  }
}

function ConditionNodeBody({ data }: { data: FlowNode['data'] }) {
  return (
    <>
      <span className="block text-xs font-semibold uppercase leading-none tracking-wide text-[var(--kg-info)]">
        {paletteLabel('condition')}
      </span>
      <div className="mt-1 line-clamp-1 text-xs font-medium leading-tight text-[var(--kg-text-muted)]">{data.title}</div>
      <div className="mt-1.5 line-clamp-5 break-all font-mono text-[11px] leading-snug text-[var(--kg-text)]">
        {data.detail || '…'}
      </div>
    </>
  )
}

function NodeBody({ data, compact }: { data: FlowNode['data']; compact?: boolean }) {
  const variant = data.variant || data.kind
  return (
    <>
      <span className={'block font-semibold uppercase tracking-wide text-xs ' + kindClass(variant)}>
        {data.kind === 'trigger' ? t('workflow.editor.start') : paletteLabel(data.kind as PaletteKind)}
      </span>
      <div className={'truncate font-medium text-[var(--kg-text)] ' + (compact ? 'text-xs' : 'text-sm')}>{data.title}</div>
      {!compact && data.detail ? (
        <div className="truncate text-xs text-[var(--kg-text-muted)]">{data.detail}</div>
      ) : null}
    </>
  )
}

function NodePorts({
  kind,
  color,
  turn,
  flip,
}: {
  kind: string
  color: string
  turn: PortTurn
  flip?: boolean
}) {
  const isCondition = kind === 'condition'
  const isTrigger = kind === 'trigger'
  const isJob = kind === 'job'
  const inbound = portPosition(Position.Top, turn)
  const outbound = portPosition(Position.Bottom, turn)
  if (isCondition) {
    const yesAlong = flip ? 68 : 32
    const noAlong = flip ? 32 : 68
    return (
      <>
        <Handle
          id="in"
          type="target"
          position={inbound}
          className={handleClass}
          style={handleStyle(color, along(inbound, 50))}
        />
        <Handle
          id="yes"
          type="source"
          position={outbound}
          className={handleClass}
          style={handleStyle('var(--kg-success)', along(outbound, yesAlong))}
        />
        <Handle
          id="no"
          type="source"
          position={outbound}
          className={handleClass}
          style={handleStyle('var(--kg-danger)', along(outbound, noAlong))}
        />
        <PortDockLabel position={outbound} along={yesAlong} color="var(--kg-success)" port="yes" />
        <PortDockLabel position={outbound} along={noAlong} color="var(--kg-danger)" port="no" />
      </>
    )
  }
  return (
    <>
      {!isTrigger && !isJob ? (
        <Handle type="target" position={inbound} className={handleClass} style={handleStyle(color)} />
      ) : null}
      {isJob ? (
        <>
          <Handle
            id="run"
            type="target"
            position={inbound}
            className={handleClass}
            style={handleStyle('var(--kg-warning)', along(inbound, 32))}
          />
          <PortDockLabel position={inbound} along={32} color="var(--kg-warning)" port="run" />
          <Handle
            id="release"
            type="target"
            position={inbound}
            className={handleClass}
            style={handleStyle('var(--kg-info)', along(inbound, 68))}
          />
          <PortDockLabel position={inbound} along={68} color="var(--kg-info)" port="release" />
        </>
      ) : null}
      <Handle type="source" position={outbound} className={handleClass} style={handleStyle(color)} />
      {isJob ? <PortDockLabel position={outbound} along={50} color={color} port="out" /> : null}
    </>
  )
}

function FlowNodeViewInner({ id, data, selected, width, height }: NodeProps<FlowNode>) {
  const ports = useContext(WfPortLayoutContext)
  const updateNodeInternals = useUpdateNodeInternals()
  const variant = data.variant || data.kind
  const color = variantColor(variant, data.kind)
  const isCondition = data.kind === 'condition'
  const isTrigger = data.kind === 'trigger'
  const mins = minNodeSize(data.kind)
  const fallback = nodeSize(data.kind)
  const boxW = width && width > 0 ? width : fallback.width
  const boxH = height && height > 0 ? height : fallback.height
  const turn: PortTurn = data.turn ?? 0
  const flip = !!data.flip
  const internalsRef = useRef(updateNodeInternals)
  internalsRef.current = updateNodeInternals

  useEffect(() => {
    internalsRef.current(id)
  }, [id, turn, flip])

  const chrome = (
    <>
      <NodeResizer
        isVisible={!!selected}
        minWidth={mins.width}
        minHeight={mins.height}
        color={color}
        keepAspectRatio={isCondition}
      />
      <NodeToolbar isVisible={!!selected} position={Position.Right} align="start" offset={10} className="nodrag nopan">
        <div className="flex flex-col gap-1">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="nodrag nopan h-7 w-7 p-0"
            title={t('workflow.editor.rotate_ports')}
            aria-label={t('workflow.editor.rotate_ports')}
            onClick={(e) => {
              e.stopPropagation()
              ports?.rotate(id)
            }}
          >
            <RotateCw className="h-3.5 w-3.5" />
          </Button>
          {isCondition ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="nodrag nopan h-7 w-7 p-0"
              title={t('workflow.editor.flip_ports')}
              aria-label={t('workflow.editor.flip_ports')}
              onClick={(e) => {
                e.stopPropagation()
                ports?.flip(id)
              }}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
            </Button>
          ) : null}
        </div>
      </NodeToolbar>
      <NodePorts kind={data.kind} color={color} turn={turn} flip={flip} />
    </>
  )

  if (isCondition) {
    return (
      <div className="relative box-border h-full w-full" style={{ width: boxW, height: boxH }}>
        {chrome}
        <div
          className="absolute inset-0 z-0 flex items-center justify-center px-5 py-3 text-center"
          style={shellStyle('condition', color, selected || data.active)}
        >
          <div className="max-w-[min(7.5rem,80%)]">
            <ConditionNodeBody data={data} />
          </div>
        </div>
      </div>
    )
  }

  const pad = isTrigger ? 'px-5 py-2' : 'px-3 py-2.5'
  const active = selected || data.active

  return (
    <div
      className={`relative box-border h-full w-full ${pad}`}
      style={{ width: boxW, height: boxH, ...shellStyle(variant, color, active) }}
    >
      {chrome}
      <NodeBody data={data} compact={isTrigger} />
    </div>
  )
}

export const FlowNodeView = memo(FlowNodeViewInner)
