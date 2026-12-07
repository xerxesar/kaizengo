import type { CSSProperties } from 'react'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { t } from '@/lib'
import type { FlowNode } from './flow-types'
import { kindColor } from './graph'
import type { PaletteKind } from './kinds'

function paletteLabel(kind: PaletteKind): string {
  return t(`workflow.editor.kind_${kind}`)
}

const handleClass = '!z-30 !h-3 !w-3 !border-2 !opacity-100 pointer-events-auto'

function handleStyle(color: string, extra?: CSSProperties): CSSProperties {
  return {
    background: color,
    borderColor: 'var(--kg-surface)',
    opacity: 1,
    ...extra,
  }
}

function kindClass(kind: string): string {
  switch (kind) {
    case 'trigger':
      return 'text-[var(--kg-primary)]'
    case 'hold':
    case 'job':
      return 'text-[var(--kg-warning)]'
    case 'action':
      return 'text-[var(--kg-success)]'
    case 'condition':
      return 'text-[var(--kg-primary)]'
    default:
      return 'text-[var(--kg-text-muted)]'
  }
}

function shellStyle(kind: string, color: string, active: boolean): CSSProperties {
  const ring = active ? 'var(--kg-primary)' : 'var(--kg-border)'
  const base: CSSProperties = {
    boxShadow: `0 1px 3px var(--kg-shadow), inset 0 0 0 2px ${color}`,
  }
  switch (kind) {
    case 'trigger':
      return { ...base, borderRadius: 'var(--kg-radius-lg)', border: `1px solid ${ring}` }
    case 'condition':
      return {
        ...base,
        clipPath: 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)',
      }
    case 'hold':
    case 'job':
      return {
        ...base,
        borderRadius: 'var(--kg-radius)',
        border: `2px dashed ${ring}`,
      }
    case 'action':
    default:
      return { ...base, borderRadius: 'var(--kg-radius)', border: `1px solid ${ring}` }
  }
}

function ConditionNodeBody({ data }: { data: FlowNode['data'] }) {
  return (
    <>
      <span className="block text-xs font-semibold uppercase leading-none tracking-wide text-[var(--kg-primary)]">
        {paletteLabel('condition')}
      </span>
      <div className="mt-0.5 line-clamp-1 text-xs font-medium leading-tight text-[var(--kg-text-muted)]">{data.title}</div>
      <div className="mt-1 line-clamp-4 break-all font-mono text-xs leading-snug text-[var(--kg-text)]">
        {data.detail || '…'}
      </div>
    </>
  )
}

function NodeBody({ data, compact }: { data: FlowNode['data']; compact?: boolean }) {
  return (
    <>
      <span
        className={
          'block font-semibold uppercase tracking-wide ' +
          kindClass(data.kind) +
          ' text-xs'
        }
      >
        {data.kind === 'trigger' ? t('workflow.editor.start') : paletteLabel(data.kind as PaletteKind)}
      </span>
      <div className={'truncate font-medium text-[var(--kg-text)] ' + (compact ? 'text-xs' : 'text-sm')}>{data.title}</div>
      {!compact && data.detail ? (
        <div className="truncate text-xs text-[var(--kg-text-muted)]">{data.detail}</div>
      ) : null}
    </>
  )
}

export function FlowNodeView({ data }: NodeProps<FlowNode>) {
  const color = kindColor(data.kind)
  const isCondition = data.kind === 'condition'
  const isTrigger = data.kind === 'trigger'
  const activeRing = data.active ? 'ring-2 ring-[var(--kg-primary)]/40' : ''

  if (isCondition) {
    return (
      <div className={`relative h-[128px] w-[128px] overflow-visible ${activeRing}`}>
        <div
          className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center bg-[var(--kg-surface)] px-3 py-2 text-center"
          style={shellStyle('condition', color, data.active)}
        >
          <div className="max-w-[5.25rem]">
            <ConditionNodeBody data={data} />
          </div>
        </div>
        <Handle
          id="in"
          type="target"
          position={Position.Left}
          className={handleClass}
          style={handleStyle(color, { top: '50%' })}
        />
        <Handle
          id="yes"
          type="source"
          position={Position.Right}
          className={handleClass}
          style={handleStyle(color, { top: '32%' })}
        />
        <Handle
          id="no"
          type="source"
          position={Position.Right}
          className={handleClass}
          style={handleStyle(color, { top: '68%' })}
        />
        <span className="pointer-events-none absolute -right-7 top-[28%] text-xs font-semibold uppercase text-[var(--kg-text-muted)]">
          yes
        </span>
        <span className="pointer-events-none absolute -right-6 top-[62%] text-xs font-semibold uppercase text-[var(--kg-text-muted)]">
          no
        </span>
      </div>
    )
  }

  const pad = isTrigger ? 'px-4 py-2' : 'px-3 py-2.5'
  const w = isTrigger ? 'w-[168px]' : data.kind === 'hold' ? 'w-[188px]' : 'w-[196px]'

  return (
    <div
      className={`relative bg-[var(--kg-surface)] ${w} ${pad} shadow-sm ${activeRing}`}
      style={shellStyle(data.kind, color, data.active)}
    >
      {!isTrigger ? (
        <Handle type="target" position={Position.Left} className={handleClass} style={handleStyle(color)} />
      ) : null}
      <NodeBody data={data} />
      <Handle type="source" position={Position.Right} className={handleClass} style={handleStyle(color)} />
    </div>
  )
}