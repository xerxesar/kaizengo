import { useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  CONFLICT_GROUP_ORDER,
  buildConflictTree,
  conflictGroup,
  conflictSummary,
  diffLines,
  isCompactConflict,
  isCompactText,
  plainLines,
  type ConflictGroupId,
  type ConflictTreeNode,
  type DiffLine,
} from './conflict-diff'

export type ConflictSide = 'ours' | 'theirs'

export type DomainConflictItem = {
  path: string
  ancestor?: string | null
  ours: string
  theirs: string
}

export type DomainConflictLabels = {
  ancestor: string
  ours: string
  theirs: string
  unresolved: string
  path: string
  choice: string
  summary: string
  pick: string
  groups: Record<ConflictGroupId, string>
}

export function DomainConflictResolver(props: {
  conflicts: DomainConflictItem[]
  sides: Record<string, ConflictSide | undefined>
  onSide: (path: string, side: ConflictSide) => void
  labels: DomainConflictLabels
}) {
  const { conflicts, sides, onSide, labels } = props
  const ordered = useMemo(
    () => [...conflicts].sort((a, b) => a.path.localeCompare(b.path)),
    [conflicts],
  )
  const groups = useMemo(() => {
    const by = new Map<ConflictGroupId, DomainConflictItem[]>()
    for (const item of ordered) {
      const id = conflictGroup(item.path)
      const list = by.get(id)
      if (list) list.push(item)
      else by.set(id, [item])
    }
    return CONFLICT_GROUP_ORDER.filter((id) => by.has(id)).map((id) => {
      const items = by.get(id) ?? []
      return {
        id,
        label: labels.groups[id],
        items,
        tree: buildConflictTree(
          items.map((item) => item.path),
          id,
        ),
      }
    })
  }, [ordered, labels.groups])

  const [selected, setSelected] = useState(ordered[0]?.path ?? '')
  const signature = ordered.map((item) => item.path).join('\0')
  useEffect(() => {
    if (!ordered.some((item) => item.path === selected)) {
      setSelected(ordered[0]?.path ?? '')
    }
  }, [signature, ordered, selected])

  const current = ordered.find((item) => item.path === selected) ?? ordered[0]

  if (!ordered.length) return null

  return (
    <div className="flex flex-col gap-3">
      <div className="grid items-start gap-3 lg:grid-cols-2">
        <div
          role="tree"
          className="max-h-72 overflow-auto rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-1"
        >
          {groups.map((group) => {
            const open = group.items.filter((item) => !sides[item.path]).length
            return (
              <div key={group.id} role="group" aria-label={group.label} className="mb-1">
                <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs font-semibold text-[var(--kg-text-muted)]">
                  <span>{group.label}</span>
                  <span className={cn('tabular-nums', open > 0 && 'text-[var(--kg-warning)]')}>
                    {open > 0 ? `${open}/${group.items.length}` : group.items.length}
                  </span>
                </div>
                <TreeNodes
                  nodes={group.tree}
                  depth={0}
                  selected={current?.path ?? ''}
                  sides={sides}
                  labels={labels}
                  onSelect={setSelected}
                />
              </div>
            )
          })}
        </div>
        <ConflictTable
          conflicts={ordered}
          selected={current?.path ?? ''}
          sides={sides}
          labels={labels}
          onSelect={setSelected}
        />
      </div>
      {current ? (
        <ConflictMerger conflict={current} side={sides[current.path]} labels={labels} onSide={onSide} />
      ) : (
        <p className="text-sm text-[var(--kg-text-secondary)]">{labels.pick}</p>
      )}
    </div>
  )
}

function TreeNodes(props: {
  nodes: ConflictTreeNode[]
  depth: number
  selected: string
  sides: Record<string, ConflictSide | undefined>
  labels: DomainConflictLabels
  onSelect: (path: string) => void
}) {
  return props.nodes.map((node) => (
    <div key={node.key}>
      {node.path ? (
        <button
          type="button"
          role="treeitem"
          aria-selected={props.selected === node.path}
          title={node.path}
          className={cn(
            'flex w-full items-center gap-2 rounded-[var(--kg-radius-sm)] py-1 pe-2 text-left',
            props.selected === node.path
              ? 'bg-[var(--kg-primary-subtle)] text-[var(--kg-primary)]'
              : 'text-[var(--kg-text)] hover:bg-[var(--kg-surface-hover)]',
          )}
          style={{ paddingInlineStart: 8 + props.depth * 12 }}
          onClick={() => props.onSelect(node.path!)}
        >
          <span className="min-w-0 flex-1 truncate font-mono text-xs">{node.label}</span>
          <ChoiceMark side={props.sides[node.path]} labels={props.labels} />
        </button>
      ) : (
        <div
          className="py-1 font-mono text-xs text-[var(--kg-text-muted)]"
          style={{ paddingInlineStart: 8 + props.depth * 12 }}
        >
          {node.label}
        </div>
      )}
      {node.children.length ? (
        <TreeNodes
          nodes={node.children}
          depth={props.depth + 1}
          selected={props.selected}
          sides={props.sides}
          labels={props.labels}
          onSelect={props.onSelect}
        />
      ) : null}
    </div>
  ))
}

function ChoiceMark(props: { side?: ConflictSide; labels: DomainConflictLabels }) {
  const text =
    props.side === 'ours' ? props.labels.ours : props.side === 'theirs' ? props.labels.theirs : props.labels.unresolved
  return (
    <span
      className={cn(
        'max-w-[6.5rem] shrink-0 truncate text-[10px] font-medium',
        !props.side && 'text-[var(--kg-warning)]',
        props.side === 'ours' && 'text-[var(--kg-info)]',
        props.side === 'theirs' && 'text-[var(--kg-success)]',
      )}
      title={text}
    >
      {text}
    </span>
  )
}

function ChoiceBadge(props: { side?: ConflictSide; labels: DomainConflictLabels }) {
  if (props.side === 'ours') return <Badge variant="info">{props.labels.ours}</Badge>
  if (props.side === 'theirs') return <Badge variant="success">{props.labels.theirs}</Badge>
  return <Badge variant="warning">{props.labels.unresolved}</Badge>
}

function ConflictTable(props: {
  conflicts: DomainConflictItem[]
  selected: string
  sides: Record<string, ConflictSide | undefined>
  labels: DomainConflictLabels
  onSelect: (path: string) => void
}) {
  return (
    <div className="max-h-72 overflow-auto rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)]">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-[var(--kg-border)] bg-[var(--kg-surface-muted)]">
            <th className="sticky top-0 bg-[var(--kg-surface-muted)] px-3 py-2 text-left text-xs font-semibold text-[var(--kg-text)]">
              {props.labels.path}
            </th>
            <th className="sticky top-0 bg-[var(--kg-surface-muted)] px-3 py-2 text-left text-xs font-semibold text-[var(--kg-text)]">
              {props.labels.choice}
            </th>
            <th className="sticky top-0 bg-[var(--kg-surface-muted)] px-3 py-2 text-left text-xs font-semibold text-[var(--kg-text)]">
              {props.labels.summary}
            </th>
          </tr>
        </thead>
        <tbody>
          {props.conflicts.map((conflict) => {
            const summary = conflictSummary(conflict.ours, conflict.theirs)
            const active = props.selected === conflict.path
            return (
              <tr
                key={conflict.path}
                tabIndex={0}
                aria-selected={active}
                className={cn(
                  'cursor-pointer border-b border-[var(--kg-border)] outline-none focus-visible:bg-[var(--kg-surface-hover)]',
                  active ? 'bg-[var(--kg-primary-subtle)]' : 'hover:bg-[var(--kg-surface-hover)]',
                )}
                onClick={() => props.onSelect(conflict.path)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    props.onSelect(conflict.path)
                  }
                }}
              >
                <td className="max-w-[14rem] truncate px-3 py-2 font-mono text-xs" title={conflict.path}>
                  {conflict.path}
                </td>
                <td className="px-3 py-2">
                  <ChoiceBadge side={props.sides[conflict.path]} labels={props.labels} />
                </td>
                <td className="max-w-[16rem] truncate px-3 py-2 text-xs text-[var(--kg-text-secondary)]" title={summary}>
                  {summary}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function ConflictMerger(props: {
  conflict: DomainConflictItem
  side?: ConflictSide
  labels: DomainConflictLabels
  onSide: (path: string, side: ConflictSide) => void
}) {
  const { conflict, side, labels, onSide } = props
  const compact = isCompactConflict(conflict)
  const oursLines = useMemo(
    () => sideLines(conflict.ours, conflict.ours, conflict.theirs, 'ours'),
    [conflict.ours, conflict.theirs],
  )
  const theirsLines = useMemo(
    () => sideLines(conflict.theirs, conflict.ours, conflict.theirs, 'theirs'),
    [conflict.ours, conflict.theirs],
  )

  return (
    <div className="flex flex-col gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-[var(--kg-text)]" title={conflict.path}>
          {conflict.path}
        </span>
        {!side ? <Badge variant="warning">{labels.unresolved}</Badge> : null}
        <Button
          type="button"
          size="sm"
          variant={side === 'ours' ? 'primary' : 'secondary'}
          aria-pressed={side === 'ours'}
          onClick={() => onSide(conflict.path, 'ours')}
        >
          {labels.ours}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={side === 'theirs' ? 'primary' : 'secondary'}
          aria-pressed={side === 'theirs'}
          onClick={() => onSide(conflict.path, 'theirs')}
        >
          {labels.theirs}
        </Button>
      </div>
      {compact ? (
        <div className="flex flex-col gap-1">
          <CompactRow label={labels.ancestor} value={conflict.ancestor} />
          <CompactRow label={labels.ours} value={conflict.ours} active={side === 'ours'} />
          <CompactRow label={labels.theirs} value={conflict.theirs} active={side === 'theirs'} />
        </div>
      ) : (
        <div className="grid gap-2 md:grid-cols-3">
          <YamlPane label={labels.ancestor} lines={plainLines(conflict.ancestor)} />
          <YamlPane label={labels.ours} lines={oursLines} active={side === 'ours'} />
          <YamlPane label={labels.theirs} lines={theirsLines} active={side === 'theirs'} />
        </div>
      )}
    </div>
  )
}

function sideLines(
  value: string | null | undefined,
  ours: string,
  theirs: string,
  side: 'ours' | 'theirs',
): DiffLine[] {
  if (!isCompactText(value)) return diffLines(ours, theirs, side)
  const shown = (value ?? '').trim()
  if (!shown) return []
  const other = (side === 'ours' ? theirs : ours).trim()
  return [{ text: shown, kind: shown === other ? 'same' : 'change' }]
}

function CompactRow(props: { label: string; value?: string | null; active?: boolean }) {
  const text = (props.value ?? '').trim() || '—'
  return (
    <div
      className={cn(
        'grid grid-cols-[7.5rem_minmax(0,1fr)] items-start gap-2 rounded-[var(--kg-radius-sm)] border px-2 py-1.5',
        props.active ? 'border-[var(--kg-primary)] bg-[var(--kg-surface-hover)]' : 'border-[var(--kg-border)]',
      )}
    >
      <span className="text-xs font-medium text-[var(--kg-text-muted)]">{props.label}</span>
      <span
        className={cn(
          'max-h-24 overflow-auto break-all font-mono text-xs',
          text === '(removed)' ? 'text-[var(--kg-danger)]' : 'text-[var(--kg-text)]',
        )}
      >
        {text}
      </span>
    </div>
  )
}

function YamlPane(props: { label: string; lines: DiffLine[]; active?: boolean }) {
  return (
    <div
      className={cn(
        'min-w-0 overflow-hidden rounded-[var(--kg-radius)] border',
        props.active ? 'border-[var(--kg-primary)]' : 'border-[var(--kg-border)]',
      )}
    >
      <div className="border-b border-[var(--kg-border)] px-2 py-1 text-xs font-medium text-[var(--kg-text-muted)]">
        {props.label}
      </div>
      <div className="max-h-56 overflow-auto">
        {props.lines.length ? (
          props.lines.map((line, index) => (
            <div
              key={index}
              className={cn(
                'min-h-5 whitespace-pre px-2 font-mono text-xs leading-5',
                line.kind === 'change' && 'bg-[var(--kg-warning-bg)]',
                line.text.trim() === '(removed)' && 'text-[var(--kg-danger)]',
              )}
            >
              {line.text || ' '}
            </div>
          ))
        ) : (
          <div className="px-2 py-1.5 font-mono text-xs text-[var(--kg-text-muted)]">—</div>
        )}
      </div>
    </div>
  )
}
