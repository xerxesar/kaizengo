import { useCallback, useMemo } from 'react'
import { useUrlCsvParam } from '@/components/k/url-state'

export type TreeExpandUrlOptions = {
  url?: boolean
  /** Ids forced open (default closed). */
  openParam?: string
  /** Ids forced closed (default open). */
  closedParam?: string
}

import type { TreeExpandState } from '@/components/ui/tree-view'

export type { TreeExpandState }

/** Expand/collapse overrides synced to `?treeOpen=` / `?treeClosed=` (CSV). */
export function useTreeExpandUrlState(options?: TreeExpandUrlOptions): TreeExpandState {
  const openParam = options?.openParam ?? 'treeOpen'
  const closedParam = options?.closedParam ?? 'treeClosed'
  const useUrl = options?.url !== false
  const [openForced, setOpenForced] = useUrlCsvParam(openParam, { url: useUrl, defaultValue: [] })
  const [closedForced, setClosedForced] = useUrlCsvParam(closedParam, { url: useUrl, defaultValue: [] })

  const openSet = useMemo(() => new Set(openForced), [openForced])
  const closedSet = useMemo(() => new Set(closedForced), [closedForced])

  const isOpen = useCallback(
    (id: string, defaultOpen?: boolean) => {
      const def = defaultOpen ?? true
      if (openSet.has(id)) return true
      if (closedSet.has(id)) return false
      return def
    },
    [openSet, closedSet],
  )

  const toggle = useCallback(
    (id: string, defaultOpen?: boolean) => {
      const def = defaultOpen ?? true
      const current = openSet.has(id) ? true : closedSet.has(id) ? false : def
      const next = !current
      if (next === def) {
        if (openSet.has(id)) setOpenForced(openForced.filter((x) => x !== id))
        if (closedSet.has(id)) setClosedForced(closedForced.filter((x) => x !== id))
        return
      }
      if (next) {
        setOpenForced([...openForced.filter((x) => x !== id), id])
        setClosedForced(closedForced.filter((x) => x !== id))
      } else {
        setClosedForced([...closedForced.filter((x) => x !== id), id])
        setOpenForced(openForced.filter((x) => x !== id))
      }
    },
    [openForced, closedForced, openSet, closedSet, setOpenForced, setClosedForced],
  )

  return { isOpen, toggle }
}