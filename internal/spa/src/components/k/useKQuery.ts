import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  deleteModelRecord,
  fetchModelViews,
  fetchViewSlots,
  listModelGroups,
  listModelRecordsPage,
  listViewForModel,
  listViewForQuery,
  parseNamespace,
  resolveCqrsRef,
  type GroupBucket,
  type ModelField,
  type ModelRecord,
  type ModelView,
} from '@/lib/model-client'
import type { Column } from '@/lib/types'
import { confirmDelete } from '@/lib/confirm'
import { formatFieldValue, humanizeLabel } from '@/lib/labels'
import {
  DEFAULT_PAGE_SIZE,
  usePaginationParams,
  type PaginationParamsOptions,
} from './pagination'
import { decodeDomain, encodeDomain, type Domain } from './search/types'
import { fetchDefaultSearchTemplate, listSearchTemplates } from './search/templates'
import { useKSearchParams } from './search/params'
import type { SearchField, SearchTemplate } from './search/types'
import type { KPaginationProps } from './KPagination'
import type { KSearchProps } from './KSearch'
import { topLevelGroupColumns } from './group-by'
import { domainFieldsFromActions } from '@/lib/record-domain'
import { useScreenRecordOptional } from './k-screen-record'

export type KQueryPaginationConfig = {
  pageSize?: number
  pageSizeOptions?: number[]
  pageParam?: string
  pageSizeParam?: string
  /** Sync to URL (default true) */
  url?: boolean
}

export type KQuerySearchConfig = {
  /** Sync to URL (default true) */
  url?: boolean
  searchable?: string[]
  filterable?: string[]
  groupable?: string[]
  placeholder?: string
}

export type UseKQueryOptions = {
  query?: string
  model?: string
  /**
   * Server-side pagination. Pass `true` for defaults, or a config object.
   * When enabled, page/pageSize are sent to listModelRecordsPage.
   */
  paginated?: boolean | KQueryPaginationConfig
  /**
   * Server-side KSearch (q / domain / groupBy).
   * Pass `true` for defaults, or a config object.
   */
  searchable?: boolean | KQuerySearchConfig
  /**
   * Also fetch group buckets (for kanban columns).
   * Defaults to search.groupBy[0] when searchable; override with an explicit field.
   */
  groupByField?: string
  /** Named spec screen (list view) to bind instead of the generated list. */
  screen?: string
  /** Extra GraphQL selection keys beyond view columns. */
  fields?: string[]
  refreshToken?: number
  /** Always applied domain (e.g. child rows for a parent form). */
  fixedDomain?: Domain
  /** Skip fetching when false (default true). */
  enabled?: boolean
  onerror?: (message: string) => void
}

export type UseKQueryResult = {
  items: ModelRecord[]
  total: number
  columns: Column<ModelRecord>[]
  searchFields: SearchField[]
  loading: boolean
  error: string
  app: string
  model: string
  modelRef: string
  view: ModelView | null
  deleteCommand?: string
  groups: GroupBucket[]
  /** Kanban-ready columns derived from groups / groupByField (level 1 only). */
  groupColumns: Array<{ id: string; label: string; count?: number }>
  /** All active groupBy fields in nested order. */
  groupByFields: string[]
  /** Primary column/swimlane field (groupBy[0] or groupByField). */
  columnField: string
  /** Secondary nested group field (groupBy[1]) when set. */
  nestedGroupField: string
  refresh: () => Promise<void>
  remove: (id: string) => Promise<void>
  paginated: boolean
  searchable: boolean
  page: number
  pageSize: number
  setPage: (page: number) => void
  setPageSize: (pageSize: number) => void
  /** Ready for `<KPagination {...pagerProps} />` (null when not paginated). */
  pagerProps: Omit<KPaginationProps, 'className' | 'class'> | null
  /** Ready for `<KSearch {...searchProps} />` (null until model resolved / not searchable). */
  searchProps: Omit<KSearchProps, 'className'> | null
  savedTemplates: SearchTemplate[]
  refreshTemplates: () => Promise<void>
}

function knownFieldKeys(view: ModelView, extra: string[]): Set<string> {
  return new Set(
    [
      'id',
      'orgId',
      'authorId',
      'deleted',
      'createdAt',
      'updatedAt',
      'organization',
      'modifiedAt',
      ...(view.fields ?? []).map((field) => field.key),
      ...(view.columns ?? []).map((column) => column.key),
      ...extra,
    ]
      .map((key) => key.trim())
      .filter(Boolean),
  )
}

function domainUsesKnownFields(domain: Domain, known: Set<string>): boolean {
  return domain.every((node) => {
    if (typeof node === 'string') return true
    const field = String(node[0] ?? '').trim()
    if (known.has(field)) return true
    const dot = field.indexOf('.')
    return dot > 0 && known.has(field.slice(0, dot))
  })
}

function hasListStateInUrl(): boolean {
  const p = new URLSearchParams(window.location.search)
  return ['q', 'searchIn', 'domain', 'groupBy', 'page', 'pageSize'].some((k) => p.has(k))
}

export function enableConfig<T extends object>(
  value: boolean | T | undefined,
): T | null {
  if (!value) return null
  if (value === true) return {} as T
  return value
}

function toSearchFields(
  fields: ModelField[] | undefined,
  columns: { key: string; label: string }[],
): SearchField[] {
  if (fields?.length) {
    return fields.map((f) => ({
      key: f.key,
      label: humanizeLabel(f.label || f.key),
      type: f.type,
      values: f.values,
      relation: f.relation,
    }))
  }
  return columns.map((c) => ({ key: c.key, label: humanizeLabel(c.label || c.key), type: 'string' }))
}

function deleteConfirmSubject(
  row: ModelRecord | undefined,
  view: ModelView | null,
  columns: Column<ModelRecord>[],
): string | undefined {
  if (!row) return undefined
  const key = columns[0]?.key ?? view?.fields?.find((f) => f.key !== 'id')?.key
  if (!key) return String(row.id ?? '')
  const field = view?.fields?.find((f) => f.key === key)
  const text = formatFieldValue(key, row[key], field?.type)
  const s = text != null ? String(text).trim() : ''
  return s || String(row.id ?? '')
}

function buildColumns(
  keys: { key: string; label: string; width?: string; align?: string; widget?: string | null }[],
  fields?: ModelField[],
): Column<ModelRecord>[] {
  const byKey = new Map((fields ?? []).map((field) => [field.key, field]))
  return keys.map((col) => {
    const field = byKey.get(col.key)
    const type = field?.type
    return {
      key: col.key,
      label: humanizeLabel(col.label || col.key),
      width: col.width,
      align: (col.align as 'left' | 'center' | 'right' | undefined) ?? 'left',
      widget: col.widget?.trim() || undefined,
      type,
      values: field?.values,
      render: (row: ModelRecord) => formatFieldValue(col.key, row[col.key], type),
    }
  })
}

async function resolveListView(
  query?: string,
  model?: string,
  screen?: string,
): Promise<{ app: string; view: ModelView }> {
  const queryRef = query?.trim()
  const screenName = screen?.trim()
  if (queryRef) {
    const { app, field } = resolveCqrsRef(queryRef)
    const views = await fetchModelViews(app)
    const named = screenName ? views.find((item) => item.name === screenName) ?? null : null
    const view = named ?? listViewForQuery(views, field)
    if (!view?.columns?.length) {
      throw new Error(`no list view bound to query ${queryRef} (${field})`)
    }
    return { app, view }
  }

  const modelRef = model?.trim()
  if (modelRef) {
    const { app, name } = parseNamespace(modelRef)
    const views = await fetchModelViews(app)
    const named = screenName ? views.find((item) => item.name === screenName) ?? null : null
    const view = named ?? listViewForModel(views, name)
    if (!view?.columns?.length) {
      throw new Error(`no list view found for model ${modelRef}`)
    }
    return { app, view }
  }

  throw new Error('useKQuery requires query (preferred) or model')
}

/**
 * Shared CQRS list query: resolves the list view, owns pagination + search
 * params, and always fetches via listModelRecordsPage (server-side).
 */
export function useKQuery(options: UseKQueryOptions): UseKQueryResult {
  const paging = useMemo(
    () => enableConfig<KQueryPaginationConfig>(options.paginated),
    [options.paginated],
  )
  const searching = useMemo(
    () => enableConfig<KQuerySearchConfig>(options.searchable),
    [options.searchable],
  )
  const enabled = options.enabled !== false

  const pageOpts: PaginationParamsOptions = {
    defaultPageSize: paging?.pageSize ?? DEFAULT_PAGE_SIZE,
    pageSizeOptions: paging?.pageSizeOptions,
    pageParam: paging?.pageParam,
    pageSizeParam: paging?.pageSizeParam,
    url: paging ? paging.url !== false : false,
  }
  const pagination = usePaginationParams(pageOpts)
  const resetPage = useCallback(() => pagination.setPage(1), [pagination.setPage])

  const search = useKSearchParams({
    url: searching ? searching.url !== false : false,
    onFilterChange: resetPage,
  })

  const screenRecord = useScreenRecordOptional()
  const dataRevision = screenRecord?.dataRevision ?? 0

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [items, setItems] = useState<ModelRecord[]>([])
  const [total, setTotal] = useState(0)
  const [columns, setColumns] = useState<Column<ModelRecord>[]>([])
  const [searchFields, setSearchFields] = useState<SearchField[]>([])
  const [app, setApp] = useState('')
  const [model, setModel] = useState('')
  const [modelRef, setModelRef] = useState('')
  const [view, setView] = useState<ModelView | null>(null)
  const [deleteCommand, setDeleteCommand] = useState<string | undefined>()
  const [groups, setGroups] = useState<GroupBucket[]>([])
  const [savedTemplates, setSavedTemplates] = useState<SearchTemplate[]>([])
  const defaultAppliedRef = useRef(false)
  const itemsRef = useRef(items)
  const columnsRef = useRef(columns)
  const viewRef = useRef(view)
  itemsRef.current = items
  columnsRef.current = columns
  viewRef.current = view

  const groupByFields = searching ? search.groupBy.map((f) => f.trim()).filter(Boolean) : []
  const columnField = groupByFields[0] || options.groupByField?.trim() || ''
  const nestedGroupField = groupByFields[1] ?? ''

  const searchOptsKey = searching
    ? `${search.q}|${search.searchIn.join(',')}|${JSON.stringify(search.domain)}|${search.groupBy.join(',')}`
    : ''

  const listFilterOpts = searching ? search.toListOpts() : {}
  const searchGroupBy = searching ? search.groupBy : []
  const listFilterOptsRef = useRef(listFilterOpts)
  const searchGroupByRef = useRef(searchGroupBy)
  listFilterOptsRef.current = listFilterOpts
  searchGroupByRef.current = searchGroupBy

  const reportError = useCallback(
    (message: string) => {
      setError(message)
      options.onerror?.(message)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [options.onerror],
  )

  const refreshTemplates = useCallback(async () => {
    if (!modelRef) return
    const items = await listSearchTemplates(modelRef)
    setSavedTemplates(items)
  }, [modelRef])

  const refresh = useCallback(async () => {
    if (!enabled) {
      setLoading(false)
      return
    }
    setError('')
    setLoading(true)
    try {
      const resolved = await resolveListView(options.query, options.model, options.screen)
      const { app: nextApp, view: nextView } = resolved
      setApp(nextApp)
      setModel(nextView.model)
      setModelRef(`${nextApp}.${nextView.model}`)
      setView(nextView)
      setDeleteCommand(nextView.deleteCommand?.trim() || undefined)
      setColumns(buildColumns(nextView.columns ?? [], nextView.fields))
      setSearchFields(toSearchFields(nextView.fields, nextView.columns ?? []))

      const modelKey = `${nextApp}.${nextView.model}`
      if (searching && !defaultAppliedRef.current) {
        defaultAppliedRef.current = true
        const useUrl = searching.url !== false
        if (!useUrl || !hasListStateInUrl()) {
          const tpl = await fetchDefaultSearchTemplate(modelKey)
          if (tpl) {
            search.setState({
              q: tpl.q,
              searchIn: tpl.searchIn,
              domain: tpl.domain,
              groupBy: tpl.groupBy,
            })
            if (paging && tpl.pageSize) pagination.setPageSize(tpl.pageSize)
            listFilterOptsRef.current = {
              q: tpl.q.trim() || undefined,
              searchIn: tpl.searchIn.length ? tpl.searchIn : undefined,
              domain: encodeDomain(tpl.domain) || undefined,
              groupBy: tpl.groupBy.length ? tpl.groupBy : undefined,
            }
            searchGroupByRef.current = tpl.groupBy
          }
          const specGroup = (nextView.groupBy ?? []).map((field) => field.trim()).filter(Boolean)
          if (specGroup.length && searchGroupByRef.current.length === 0) {
            search.setGroupBy(specGroup)
            searchGroupByRef.current = specGroup
            listFilterOptsRef.current = { ...listFilterOptsRef.current, groupBy: specGroup }
          }
        }
      }

      const known = knownFieldKeys(nextView, [
        ...(options.fields ?? []),
        options.groupByField ?? '',
      ])
      if (searching && known.size > 0) {
        const groupBy = searchGroupByRef.current.filter((key) => known.has(key))
        const searchIn = (listFilterOptsRef.current.searchIn ?? []).filter((key) => known.has(key))
        const domainOk = domainUsesKnownFields(search.domain, known)
        const changed =
          groupBy.length !== searchGroupByRef.current.length ||
          searchIn.length !== (listFilterOptsRef.current.searchIn ?? []).length ||
          !domainOk
        if (changed) {
          search.setState({
            groupBy,
            searchIn,
            domain: domainOk ? search.domain : [],
          })
          searchGroupByRef.current = groupBy
          listFilterOptsRef.current = {
            ...listFilterOptsRef.current,
            groupBy: groupBy.length ? groupBy : undefined,
            searchIn: searchIn.length ? searchIn : undefined,
            domain: domainOk ? listFilterOptsRef.current.domain : undefined,
          }
        }
      }

      const activeGroupBy = searchGroupByRef.current.filter(
        (key) => known.size === 0 || known.has(key),
      )
      const fieldKeySet = new Set([
        ...(nextView.columns ?? []).map((c) => c.key),
        ...domainFieldsFromActions(nextView.actions),
        ...(options.fields ?? []),
        ...activeGroupBy,
        ...(options.groupByField ? [options.groupByField] : []),
      ])
      const fieldKeys = [...fieldKeySet]
      const listQuery = nextView.listQuery?.trim() || undefined
      const filters = listFilterOptsRef.current
      const fixed = options.fixedDomain ?? []
      let domain = decodeDomain(filters.domain)
      if (fixed.length) {
        domain = domain.length ? (['&', ...fixed, ...domain] as Domain) : fixed
      }
      const mergedFilters = {
        ...filters,
        domain: encodeDomain(domain) || undefined,
      }
      const listOpts =
        paging || searching
          ? {
              page: paging ? pagination.page : 1,
              pageSize: paging ? pagination.pageSize : 100_000,
              ...mergedFilters,
            }
          : undefined

      const page = await listModelRecordsPage(
        nextApp,
        nextView.model,
        fieldKeys,
        listOpts,
        listQuery,
      )
      setItems(page.items)
      setTotal(page.total)

      const groupKeys =
        activeGroupBy.length > 0 ? activeGroupBy : columnField ? [columnField] : []
      if (groupKeys.length) {
        const buckets = await listModelGroups(
          nextApp,
          nextView.model,
          {
            groupBy: groupKeys,
            ...mergedFilters,
          },
          listQuery,
        )
        setGroups(buckets)
      } else {
        setGroups([])
      }

      await fetchViewSlots(nextApp, nextView.name)
      void listSearchTemplates(modelKey).then(setSavedTemplates)
    } catch (e) {
      reportError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [
    enabled,
    options.query,
    options.model,
    options.screen,
    options.fields,
    columnField,
    Boolean(paging),
    Boolean(searching),
    pagination.page,
    pagination.pageSize,
    searchOptsKey,
    JSON.stringify(options.fixedDomain ?? []),
    reportError,
  ])

  const remove = useCallback(
    async (id: string) => {
      if (!deleteCommand?.trim()) {
        reportError('Delete is not available for this view.')
        return
      }
      const row = itemsRef.current.find((r) => String(r.id) === id)
      const subject = deleteConfirmSubject(row, viewRef.current, columnsRef.current)
      if (!(await confirmDelete(subject))) return
      setError('')
      try {
        await deleteModelRecord(app, model, id, deleteCommand)
        if (screenRecord) {
          screenRecord.notifyDataChanged()
        } else if (paging || searching) {
          await refresh()
        } else {
          setItems((prev) => prev.filter((row) => String(row.id) !== id))
          setTotal((n) => Math.max(0, n - 1))
        }
      } catch (e) {
        reportError(e instanceof Error ? e.message : String(e))
      }
    },
    [app, model, deleteCommand, paging, searching, refresh, reportError, screenRecord],
  )

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    if (options.refreshToken != null && options.refreshToken > 0) void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.refreshToken])

  useEffect(() => {
    if (dataRevision > 0) void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataRevision])

  const groupColumns = useMemo(
    () => topLevelGroupColumns(columnField, groups, items),
    [columnField, groups, items],
  )

  const pagerProps = paging
    ? {
        total,
        page: pagination.page,
        pageSize: pagination.pageSize,
        onPageChange: pagination.setPage,
        onPageSizeChange: pagination.setPageSize,
        pageSizeOptions: pagination.pageSizeOptions,
        url: false as const,
      }
    : null

  const mergedFilterPresets = useMemo(() => {
    const spec = view?.filterPresets ?? []
    const user = savedTemplates
      .filter((t) => t.predefined)
      .map((t) => ({
        id: `user:${t.id}`,
        label: t.name,
        domain: encodeDomain(t.domain),
        q: t.q,
        searchIn: t.searchIn,
        groupBy: t.groupBy,
      }))
    return [...spec, ...user]
  }, [view?.filterPresets, savedTemplates])

  const searchProps =
    searching && modelRef
      ? {
          model: modelRef,
          fields: searchFields,
          presets: mergedFilterPresets,
          savedTemplates,
          pageSize: paging ? pagination.pageSize : undefined,
          onApplyPageSize: paging ? pagination.setPageSize : undefined,
          onTemplatesChanged: refreshTemplates,
          searchable: searching.searchable,
          filterable: searching.filterable,
          groupable: searching.groupable,
          placeholder: searching.placeholder,
          q: search.q,
          searchIn: search.searchIn,
          domain: search.domain,
          groupBy: search.groupBy,
          junction: search.junction,
          onChange: search.setState,
          url: false as const,
        }
      : null

  return {
    items,
    total,
    columns,
    searchFields,
    loading,
    error,
    app,
    model,
    modelRef,
    view,
    deleteCommand,
    groups,
    groupColumns,
    groupByFields,
    columnField,
    nestedGroupField,
    refresh,
    remove,
    paginated: Boolean(paging),
    searchable: Boolean(searching),
    page: pagination.page,
    pageSize: pagination.pageSize,
    setPage: pagination.setPage,
    setPageSize: pagination.setPageSize,
    pagerProps,
    searchProps,
    savedTemplates,
    refreshTemplates,
  }
}
