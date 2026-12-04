import type { ReactNode } from 'react'
import { Alert } from '@/components/ui/alert'
import { Progress } from '@/components/ui/progress'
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
  const empty =
    props.isEmpty ??
    (kq.items.length === 0 && (!(kq.paginated || kq.searchable) || kq.total === 0))

  return (
    <div className={cn('flex flex-col gap-3', props.className)}>
      {kq.error ? <Alert variant="danger">{kq.error}</Alert> : null}

      {kq.searchProps || props.showRefresh !== false ? (
        <div className="flex flex-wrap items-center gap-2">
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
        <div className="flex items-center justify-center py-8" role="status" aria-label="Loading">
          <Progress indeterminate className="w-48 max-w-full" />
        </div>
      ) : empty ? (
        <div className="border border-dashed border-[var(--kg-border)] bg-[var(--kg-surface)] px-5 py-10 text-center rounded-[var(--kg-radius-lg)]">
          <p className="text-sm font-medium text-[var(--kg-text)]">
            {props.emptyMessage ?? 'No records found'}
          </p>
          <p className="mt-1 text-sm text-[var(--kg-text-muted)]">
            {kq.searchable ? 'Try another search or clear filters.' : 'Nothing here yet.'}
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
