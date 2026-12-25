import type { ReactNode } from 'react'
import type { NavClick } from '@/lib/nav-click'
import type { ModelRecord } from '@/lib/model-client'
import type { Column } from '@/lib/types'
import {
  KanbanBoard,
  KanbanCard,
  KanbanCardGrid,
  KanbanColumn,
  KanbanSubGroup,
} from '@/components/ui/kanban-board'
import { nestedGroupsInColumn } from './group-by'
import { KQueryShell } from './KQueryShell'
import {
  useKQuery,
  type KQueryPaginationConfig,
  type KQuerySearchConfig,
} from './useKQuery'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { useFieldValueLabel } from './useRelationLabels'

export type KKanbanColumn = {
  id: string
  label: string
}

export type KKanbanPaginationConfig = KQueryPaginationConfig
export type KKanbanSearchConfig = KQuerySearchConfig

export type KKanbanBoardProps<T> = {
  items: T[]
  columns: KKanbanColumn[]
  columnOf: (item: T) => string
  nestedGroupField?: string
  nestedGroupLabel?: (value: string) => string
  card: (item: T) => ReactNode
  keyOf?: (item: T) => string
  onCardClick?: (item: T, event?: NavClick) => void
  selectedCardKey?: string
  emptyMessage?: string
  className?: string
}

function itemKey<T>(item: T, index: number, keyOf?: (item: T) => string): string {
  if (keyOf) return keyOf(item)
  const rec = item as Record<string, unknown>
  if (rec.id != null) return String(rec.id)
  if (rec.name != null) return String(rec.name)
  return String(index)
}

/** Presentational kanban — uses `@/components/ui/kanban-board`. */
export function KKanbanBoard<T>(props: KKanbanBoardProps<T>) {
  function renderCards(items: T[]) {
    if (!items.length) {
      return (
        <p className="col-span-full px-1 py-6 text-center text-xs text-[var(--kg-text-muted)]">No items</p>
      )
    }
    return items.map((item, i) => {
      const cardKey = itemKey(item, i, props.keyOf)
      const interactive = Boolean(props.onCardClick)
      const selected = Boolean(props.selectedCardKey && props.selectedCardKey === cardKey)
      return (
        <KanbanCard
          key={cardKey}
          data-kanban-card={cardKey}
          interactive={interactive}
          selected={selected}
          onClick={interactive ? (e) => props.onCardClick?.(item, e) : undefined}
          onAuxClick={interactive ? (e) => props.onCardClick?.(item, e) : undefined}
        >
          {props.card(item)}
        </KanbanCard>
      )
    })
  }

  return (
    <KanbanBoard
      columns={props.columns}
      isEmpty={props.items.length === 0}
      emptyMessage={props.emptyMessage}
      className={props.className}
      renderColumn={(col) => {
        const columnItems = props.items.filter((item) => props.columnOf(item) === col.id)
        const nestedField = props.nestedGroupField?.trim()
        const subGroups = nestedField
          ? nestedGroupsInColumn(columnItems as Record<string, unknown>[], nestedField)
          : null

        return (
          <KanbanColumn title={col.label} count={columnItems.length}>
            {subGroups ? (
              <div className="flex flex-1 flex-col gap-3 p-3">
                {subGroups.map((sub) => (
                  <KanbanSubGroup
                    key={sub.id}
                    title={props.nestedGroupLabel?.(sub.label) ?? sub.label}
                    count={sub.items.length}
                  >
                    {renderCards(sub.items as T[])}
                  </KanbanSubGroup>
                ))}
              </div>
            ) : (
              <KanbanCardGrid>{renderCards(columnItems)}</KanbanCardGrid>
            )}
          </KanbanColumn>
        )
      }}
    />
  )
}

type QueryProps = {
  query?: string
  model?: string
  card: (item: ModelRecord) => ReactNode
  groupByField?: string
  columns?: KKanbanColumn[]
  keyOf?: (item: ModelRecord) => string
  paginated?: boolean | KKanbanPaginationConfig
  searchable?: boolean | KKanbanSearchConfig
  emptyMessage?: string
  onerror?: (message: string) => void
  className?: string
  class?: string
  refreshToken?: number
}

type ItemsProps<T> = {
  items: T[]
  columns: KKanbanColumn[]
  columnOf: (item: T) => string
  card: (item: T) => ReactNode
  keyOf?: (item: T) => string
  emptyMessage?: string
  className?: string
  class?: string
  query?: undefined
  model?: undefined
}

export type KKanbanProps<T = ModelRecord> = QueryProps | ItemsProps<T>

function isQueryMode(props: { query?: string; model?: string }): props is QueryProps {
  return Boolean(props.query?.trim() || props.model?.trim())
}

export function KKanban<T = ModelRecord>(props: KKanbanProps<T>) {
  if (isQueryMode(props)) {
    return <KKanbanQuery {...(props as QueryProps)} />
  }
  const itemsProps = props as ItemsProps<T>
  return (
    <KKanbanBoard
      items={itemsProps.items}
      columns={itemsProps.columns}
      columnOf={itemsProps.columnOf}
      card={itemsProps.card}
      keyOf={itemsProps.keyOf}
      emptyMessage={itemsProps.emptyMessage}
      className={itemsProps.className ?? itemsProps.class}
    />
  )
}

function KKanbanQuery(props: QueryProps) {
  const kq = useKQuery({
    query: props.query,
    model: props.model,
    paginated: props.paginated,
    searchable: props.searchable,
    groupByField: props.groupByField,
    refreshToken: props.refreshToken,
    onerror: props.onerror,
  })

  const columnField = kq.columnField
  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const { fieldValueLabel } = useFieldValueLabel({
    app: kq.app,
    items: kq.items,
    columns: kq.columns as Column<Record<string, unknown>>[],
    fields: kq.searchFields,
    tr,
    enabled: Boolean(kq.app),
  })
  const columns = (props.columns ?? kq.groupColumns).map((column) =>
    column.id === 'all' || !columnField
      ? column
      : { ...column, label: fieldValueLabel(columnField, column.id) },
  )

  return (
    <KQueryShell
      query={kq}
      emptyMessage={props.emptyMessage}
      className={props.className ?? props.class}
    >
      <KKanbanBoard
        items={kq.items}
        columns={columns}
        columnOf={(item) => (columnField ? String(item[columnField] ?? '') : 'all')}
        nestedGroupField={kq.nestedGroupField || undefined}
        nestedGroupLabel={(value) => {
          const field = kq.searchFields.find((f) => f.key === kq.nestedGroupField)
          const label = fieldValueLabel(kq.nestedGroupField || '', value)
          return field ? `${field.label}: ${label}` : label
        }}
        card={props.card}
        keyOf={props.keyOf}
      />
    </KQueryShell>
  )
}