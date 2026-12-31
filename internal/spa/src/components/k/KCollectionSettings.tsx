import { RotateCcw, Scaling, SlidersHorizontal } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import type { Column } from '@/lib/types'
import type { TableDensity } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { autoSizeActionLabel, autoSizeButtonLabel, type AutoSizeMode } from './table-autosize'

const DENSITIES: TableDensity[] = ['compact', 'default', 'comfortable']

export type KCollectionSettingsProps<T extends Record<string, unknown>> = {
  columns: Column<T>[]
  hidden: Set<string>
  onToggleColumn: (key: string) => void
  density: TableDensity
  onDensityChange: (density: TableDensity) => void
  onReset: () => void
  hasCustomizations: boolean
  onExportCsv?: () => void
  onExportJson?: () => void
  /** Next one-time auto-size mode; the button is rendered when `onAutoSize` is set. */
  autoSizeNextMode?: AutoSizeMode
  onAutoSize?: () => void
  className?: string
}

/** Per-view columns, density and export menu for tables/collections. */
export function KCollectionSettings<T extends Record<string, unknown>>(
  props: KCollectionSettingsProps<T>,
) {
  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const visibleCount = props.columns.filter((column) => !props.hidden.has(column.key)).length

  return (
    <div className={cn('flex items-center gap-0.5', props.className)}>
      {props.onAutoSize && props.autoSizeNextMode ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-8 w-8 p-0"
          aria-label={`${autoSizeButtonLabel()}: ${autoSizeActionLabel(props.autoSizeNextMode)}`}
          title={`${autoSizeButtonLabel()}: ${autoSizeActionLabel(props.autoSizeNextMode)}`}
          data-auto-size-mode={props.autoSizeNextMode}
          onClick={props.onAutoSize}
        >
          <Scaling className="h-4 w-4" aria-hidden />
        </Button>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 w-8 p-0"
            aria-label={tr('k.table.settings', 'Columns & view')}
            title={tr('k.table.settings', 'Columns & view')}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-[15rem]">
        <DropdownMenuLabel>{tr('k.table.columns', 'Columns')}</DropdownMenuLabel>
        {props.columns.map((column) => {
          const visible = !props.hidden.has(column.key)
          const locked = visible && visibleCount <= 1
          return (
            <DropdownMenuItem
              key={column.key}
              disabled={locked}
              className="gap-2"
              onSelect={(event) => {
                event.preventDefault()
                if (!locked) props.onToggleColumn(column.key)
              }}
            >
              <Checkbox checked={visible} disabled={locked} />
              <span className="min-w-0 flex-1 truncate">{column.label || column.key}</span>
            </DropdownMenuItem>
          )
        })}

        <div className="my-1 border-t border-[var(--kg-border)]" role="separator" />
        <DropdownMenuLabel>{tr('k.table.density', 'Density')}</DropdownMenuLabel>
        <div className="flex flex-wrap gap-1 px-2 pb-1 pt-0.5">
          {DENSITIES.map((density) => {
            const active = props.density === density
            const label =
              density === 'compact'
                ? tr('k.table.density.compact', 'Compact')
                : density === 'comfortable'
                  ? tr('k.table.density.comfortable', 'Comfortable')
                  : tr('k.table.density.default', 'Default')
            return (
              <Button
                key={density}
                type="button"
                size="sm"
                variant={active ? 'secondary' : 'ghost'}
                className="h-7 px-2 text-xs"
                aria-pressed={active}
                onClick={() => props.onDensityChange(density)}
              >
                {label}
              </Button>
            )
          })}
        </div>

        {props.onExportCsv || props.onExportJson ? (
          <>
            <div className="my-1 border-t border-[var(--kg-border)]" role="separator" />
            <DropdownMenuLabel>{tr('k.table.export', 'Export visible rows')}</DropdownMenuLabel>
            {props.onExportCsv ? (
              <DropdownMenuItem
                onSelect={(event) => {
                  event.preventDefault()
                  props.onExportCsv?.()
                }}
              >
                {tr('k.table.export_csv', 'Export CSV')}
              </DropdownMenuItem>
            ) : null}
            {props.onExportJson ? (
              <DropdownMenuItem
                onSelect={(event) => {
                  event.preventDefault()
                  props.onExportJson?.()
                }}
              >
                {tr('k.table.export_json', 'Export JSON')}
              </DropdownMenuItem>
            ) : null}
          </>
        ) : null}

        <div className="my-1 border-t border-[var(--kg-border)]" role="separator" />
        <DropdownMenuItem
          disabled={!props.hasCustomizations}
          className="gap-2"
          onSelect={(event) => {
            event.preventDefault()
            props.onReset()
          }}
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {tr('k.table.reset', 'Reset view')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    </div>
  )
}
