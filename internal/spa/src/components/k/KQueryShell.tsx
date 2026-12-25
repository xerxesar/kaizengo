import type { ReactNode } from 'react'
import { Alert } from '@/components/ui/alert'
import { Progress } from '@/components/ui/progress'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { KDataRefreshButton } from './KDataRefreshButton'
import { KPagination } from './KPagination'
import { KSearch } from './KSearch'
import type { UseKQueryResult } from './useKQuery'

export type KQueryShellProps = {
  query: UseKQueryResult
  emptyMessage?: string
  /** Content when not loading and not empty. */
  children: ReactNode
  /** Optional toolbar row below search (e.g. view toggle). */
  toolbar?: ReactNode
  /** Placeholder while the first page loads (defaults to a progress bar). */
  skeleton?: ReactNode
  className?: string
  /** Treat as empty when total is 0 (paginated/search) or items empty. */
  isEmpty?: boolean
  /** Show the refresh control next to search (default true). */
  showRefresh?: boolean
}

/**
 * Shared chrome for query-backed K views: error, KSearch, pagination, loading/empty.
 */
export function KQueryShell(props: KQueryShellProps) {
  const { query: kq } = props
  const i18n = getI18n()
  const empty =
    props.isEmpty ??
    (kq.items.length === 0 && (!(kq.paginated || kq.searchable) || kq.total === 0))

  return (
    <div className={cn('flex flex-col gap-3', props.className)}>
      {kq.error ? <Alert variant="danger">{kq.error}</Alert> : null}

      {kq.searchProps || props.showRefresh !== false ? (
        <div className="flex min-w-0 flex-wrap items-start gap-2 sm:items-center">
          {kq.searchProps ? (
            <div className="min-w-0 flex-1">
              <KSearch {...kq.searchProps} className="border-0 bg-transparent p-0" />
            </div>
          ) : (
            <div className="min-w-0 flex-1" />
          )}
          {props.showRefresh !== false ? (
            <KDataRefreshButton onClick={() => void kq.refresh()} loading={kq.loading} />
          ) : null}
        </div>
      ) : null}

      {props.toolbar}

      {kq.loading ? (
        kq.items.length > 0 ? (
          <div className="flex min-w-0 flex-col gap-2" aria-busy="true">
            <div className="h-0.5 overflow-hidden">
              <Progress indeterminate />
            </div>
            <div className="opacity-70">{props.children}</div>
          </div>
        ) : (
          (props.skeleton ?? (
            <div className="flex items-center justify-center py-8" role="status" aria-label={translateOr(i18n.t, ['k.table.loading'], 'Loading…')}>
              <Progress indeterminate className="w-48 max-w-full" />
            </div>
          ))
        )
      ) : empty ? (
        <div className="rounded-[var(--kg-radius-lg)] border border-dashed border-[var(--kg-border)] bg-[var(--kg-surface)] px-5 py-10 text-center">
          <p className="text-sm font-medium text-[var(--kg-text)]">
            {props.emptyMessage ?? translateOr(i18n.t, ['k.table.empty'], 'No records found')}
          </p>
          <p className="mt-1 text-sm text-[var(--kg-text-muted)]">
            {kq.searchable
              ? translateOr(i18n.t, ['k.table.empty_hint'], 'Try another search or clear filters.')
              : translateOr(i18n.t, ['k.table.empty_plain'], 'Nothing here yet.')}
          </p>
        </div>
      ) : (
        props.children
      )}

      {kq.pagerProps && !kq.loading ? (
        <KPagination {...kq.pagerProps} className="border-0 bg-transparent px-0 py-1" />
      ) : null}
    </div>
  )
}
