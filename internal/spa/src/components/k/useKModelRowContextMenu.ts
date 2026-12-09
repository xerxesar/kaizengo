import { useCallback, useMemo } from 'react'
import { usePageView } from '@/lib/page-view'
import type { ModelRecord, ModelView } from '@/lib/model-client'
import { resolveItemClick, type KCollectionItemOpen } from './k-collection-click'
import {
  kModelRowContextMenuOptions,
  mergeKContextMenuOptions,
  type KContextMenuItem,
  type KContextMenuOptions,
} from './context-menu'
import { useScreenRecordOptional } from './k-screen-record'
import type { UseKQueryResult } from './useKQuery'

export function useKModelRowContextMenu(
  kq: UseKQueryResult,
  options: {
    contextMenu?: boolean | KContextMenuOptions<ModelRecord>
    catalogViews?: ModelView[]
    itemClick?: ReturnType<typeof resolveItemClick>
  },
): (row: ModelRecord) => KContextMenuItem[] {
  const screenRecord = useScreenRecordOptional()
  const { view: screenView } = usePageView()

  const itemClick = useMemo(
    () =>
      options.itemClick ??
      resolveItemClick({
        specItemClick: kq.view?.itemClick,
        specItemForm: kq.view?.itemForm,
        specItemOpen: kq.view?.itemOpen as KCollectionItemOpen | null | undefined,
        screenView: screenView || undefined,
        catalogViews: options.catalogViews ?? [],
      }),
    [
      options.itemClick,
      kq.view?.itemClick,
      kq.view?.itemForm,
      kq.view?.itemOpen,
      screenView,
      options.catalogViews,
    ],
  )

  return useCallback(
    (row: ModelRecord) => {
      if (options.contextMenu === false) return []
      const base = kModelRowContextMenuOptions(row, { kq, itemClick, screenRecord })
      const extra =
        options.contextMenu === true || options.contextMenu === undefined
          ? ({} as KContextMenuOptions<ModelRecord>)
          : options.contextMenu
      return mergeKContextMenuOptions(row, base, extra)
    },
    [options.contextMenu, kq, itemClick, screenRecord],
  )
}