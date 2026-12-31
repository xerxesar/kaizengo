import { placementHeaders } from '@/lib/placement-store'

export type ModelColumn = {
  key: string
  label: string
  width?: string
  minWidth?: string
  maxWidth?: string
  align?: string
  widget?: string | null
  autocomplete?: boolean | null
  candidateMode?: string | null
  autoCompleteFields?: string[] | null
  span?: number | null
  order?: number | null
  group?: string | null
  hidden?: boolean | null
  visibleWhen?: string | null
}

export type FieldValidate = {
  minLength?: number | null
  maxLength?: number | null
  pattern?: string | null
  min?: number | null
  max?: number | null
}

export type ModelField = {
  key: string
  label: string
  type?: string
  required?: boolean
  readonly?: boolean
  editableIn?: string[] | null
  relation?: string
  inverse?: string
  values?: string[]
  default?: string | null
  span?: number | null
  widget?: string | null
  /** Enable type-to-filter autocomplete mode on select/relation fields. */
  autocomplete?: boolean | null
  /** Candidate presentation when autocomplete is enabled: shadow | list. */
  candidateMode?: string | null
  /** Fields used for autocomplete search and shadow completion. */
  autoCompleteFields?: string[] | null
  group?: string | null
  order?: number | null
  width?: string | null
  align?: string | null
  hidden?: boolean | null
  validate?: FieldValidate | null
}

export type ModelViewAction = {
  id?: string | null
  label?: string | null
  labelKey?: string | null
  command: string
  canExecute?: boolean | null
  domain?: string | null
  variant?: string | null
  args?: Record<string, unknown> | null
}

export type ModelFormItem = {
  kind: string
  fieldKey?: string | null
  html?: string | null
  tag?: string | null
  class?: string | null
  span?: string | number | null
  order?: number | null
  columns?: number | null
  label?: string | null
  labelKey?: string | null
  fullWidth?: boolean | null
  children?: ModelFormItem[] | null
  component?: string | null
  use?: string | null
  componentApp?: string | null
  componentView?: string | null
  parentLink?: string | null
}

export type RelationGroup = {
  id: string
  label?: string | null
  labelKey?: string | null
  field?: string | null
  kind?: string | null
  targetApp?: string | null
  targetModel?: string | null
  listQuery?: string | null
  getQuery?: string | null
  domain?: string | null
  parentLink?: string | null
  labelField?: string | null
  itemForm?: string | null
  itemList?: string | null
  itemOpen?: string | null
  openMode?: string | null
  depth?: number | null
  defaultOpen?: boolean | null
}

export type ModelViewGroup = {
  id: string
  label?: string | null
  labelKey?: string | null
  columns?: number | null
  order?: number | null
  layout?: string | null
  items?: ModelFormItem[] | null
}

export type ModelFilterPreset = {
  id: string
  label?: string | null
  labelKey?: string | null
  domain?: string | null
  q?: string | null
  searchIn?: string[] | null
  groupBy?: string[] | null
}

export type ModelChartPreset = {
  id: string
  label?: string | null
  labelKey?: string | null
  type: string
  types?: string[] | null
  xField: string
  yField?: string | null
  seriesField?: string | null
  measure: string
}

export type ModelLayoutNode = {
  direction?: string | null
  component?: string | null
  size?: string | null
  span?: number | null
  resizable?: boolean | null
  items?: ModelLayoutNode[] | null
}

export type ModelMapLayer = {
  id: string
  label?: string | null
  labelKey?: string | null
  model: string
  query?: string | null
  latField: string
  lonField: string
  labelField?: string | null
  titleField?: string | null
  popupFields?: string[] | null
  color?: string | null
  shape?: string | null
  visible?: boolean | null
  domain?: string | null
}

export type ModelCalendar = {
  startField: string
  endField?: string | null
  titleField: string
  allDayField?: string | null
  subtitleField?: string | null
  colorField?: string | null
}

export type ModelMap = {
  center?: number[] | null
  zoom?: number | null
  height?: string | null
  tileUrl?: string | null
  attribution?: string | null
  layers?: ModelMapLayer[] | null
}

export type ModelOverviewStat = {
  id?: string | null
  label?: string | null
  labelKey?: string | null
  hint?: string | null
  hintKey?: string | null
  model?: string | null
  query?: string | null
  domain?: string | null
  view?: string | null
  href?: string | null
  aggregate?: string | null
  field?: string | null
}

export type ModelOverview = {
  kind: string
  model?: string | null
  query?: string | null
  items?: ModelOverviewStat[] | null
  chartId?: string | null
  xField?: string | null
  yField?: string | null
  seriesField?: string | null
  measure?: string | null
  type?: string | null
  types?: string[] | null
  height?: string | null
  limit?: number | null
  map?: ModelMap | null
}

export type ModelView = {
  name: string
  kind: string
  model: string
  label?: string | null
  labelKey?: string | null
  columns?: ModelColumn[]
  fields?: ModelField[]
  filterPresets?: ModelFilterPreset[]
  chartPresets?: ModelChartPreset[]
  groups?: ModelViewGroup[]
  defaultView?: string | null
  views?: string[] | null
  groupBy?: string[] | null
  map?: ModelMap | null
  calendar?: ModelCalendar | null
  overview?: ModelOverview | null
  itemClick?: string | null
  itemForm?: string | null
  itemOpen?: string | null
  layout?: ModelLayoutNode | null
  components?: string[] | null
  listQuery?: string | null
  getQuery?: string | null
  createCommand?: string | null
  updateCommand?: string | null
  deleteCommand?: string | null
  parentLink?: string | null
  /** Embedded form lines: where the + add-row sits (`start` | `end`, default `end`). */
  linesAddRow?: string | null
  relationGroups?: RelationGroup[] | null
  actions?: ModelViewAction[] | null
  lifecycleField?: string | null
}

export type ModelRecord = Record<string, unknown> & { id: string }

export type RecordHistoryChange = {
  field: string
  /** JSON-encoded previous value, or null when unset. */
  from?: string | null
  /** JSON-encoded new value, or null when unset. */
  to?: string | null
}

export type RecordHistoryEntry = {
  id: string
  app: string
  model: string
  recordId: string
  action: string
  actorId: string
  changes: RecordHistoryChange[]
  reason: string
  reasonUpdatedAt?: string | null
  createdAt: string
  relatedApp?: string | null
  relatedModel?: string | null
  relatedRecordId?: string | null
  relatedLabel?: string | null
}

export {
  formatNamespace,
  isNamespaced,
  parseNamespace,
  resolveCqrsRef,
  type CqrsRef,
  type Namespace,
} from './namespace'

function pascal(s: string | null | undefined): string {
  const raw = String(s ?? '').trim()
  if (!raw) return ''
  return raw
    .split('_')
    .map((p) => (p ? p[0].toUpperCase() + p.slice(1) : ''))
    .join('')
}

function camel(s: string | null | undefined): string {
  const p = pascal(s)
  return p ? p[0].toLowerCase() + p.slice(1) : ''
}

function listQueryName(app: string, model: string): string {
  return `${camel(app)}${pascal(model)}s`
}

function deleteMutationName(app: string, model: string): string {
  return `${camel(app)}Delete${pascal(model)}`
}

function createMutationName(app: string, model: string): string {
  return `${camel(app)}Create${pascal(model)}`
}

function updateMutationName(app: string, model: string): string {
  return `${camel(app)}Update${pascal(model)}`
}

function getQueryName(app: string, model: string): string {
  return `${camel(app)}${pascal(model)}`
}

function viewsQueryName(app: string): string {
  return `${camel(app)}Views`
}

function viewSlotsQueryName(app: string): string {
  return `${camel(app)}ViewSlots`
}

function pingQueryName(app: string): string {
  return `${camel(app)}Ping`
}

export type ViewSlot = {
  slot: string
  component: string
  module?: string
  sourceApp?: string
}

async function gql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const res = await fetch('/graphql', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...placementHeaders() },
    body: JSON.stringify({ query, variables }),
  })
  if (!res.ok) throw new Error(`GraphQL HTTP ${res.status}`)
  const body = await res.json()
  if (body.errors?.length) {
    throw new Error(
      body.errors
        .map((e: { message?: string }) => e?.message?.trim() || 'GraphQL error')
        .join(', '),
    )
  }
  if (body.data == null) {
    throw new Error('GraphQL response missing data')
  }
  return body.data as T
}

export type SecuredResource = {
  app: string
  kind: string
  name: string
  resource: string
  label: string
  description?: string | null
  actions: string[]
  fields: string[]
  surface?: string | null
}

export async function fetchResources(): Promise<SecuredResource[]> {
  const data = await gql<{ resources: SecuredResource[] }>(`query {
    resources { app kind name resource label description actions fields surface }
  }`)
  return data.resources ?? []
}

export async function fetchACLActions(): Promise<string[]> {
  const data = await gql<{ aclActions: string[] }>(`query { aclActions }`)
  return data.aclActions ?? []
}

function parseViewActionArgs(raw: unknown): Record<string, unknown> | null {
  if (raw == null || raw === '') return null
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    /* ignore */
  }
  return null
}

const viewsCache = new Map<string, Promise<ModelView[]>>()

/** Drop cached model views so the next render refetches updated specs. */
export function invalidateModelViews(app?: string) {
  const name = (app ?? '').trim()
  if (!name) {
    viewsCache.clear()
    return
  }
  viewsCache.delete(name)
}

export async function fetchModelViews(app: string): Promise<ModelView[]> {
  const appName = (app ?? '').trim()
  if (!appName) return []
  let pending = viewsCache.get(appName)
  if (!pending) {
    pending = (async () => {
      const field = viewsQueryName(appName)
      const data = await gql<Record<string, ModelView[]>>(`query {
        ${field} {
          name kind model label labelKey
          columns { key label width minWidth maxWidth align widget autocomplete candidateMode autoCompleteFields span order group hidden visibleWhen }
          fields { key label type required readonly editableIn relation inverse values default span widget autocomplete candidateMode autoCompleteFields group order width align hidden validate { minLength maxLength pattern min max } }
          filterPresets { id label labelKey domain q searchIn groupBy }
          chartPresets { id label labelKey type types xField yField seriesField measure }
          groups {
            id label labelKey columns order layout
            items {
              kind fieldKey label labelKey fullWidth html tag class span order columns
              component use componentApp componentView parentLink
              children { kind fieldKey label labelKey fullWidth html tag class span order columns
                component use componentApp componentView parentLink
                children { kind fieldKey label labelKey fullWidth html tag class span order columns
                  component use componentApp componentView parentLink
                  children { kind fieldKey label labelKey fullWidth html tag class span order columns
                    component use componentApp componentView parentLink }
                }
              }
            }
          }
          parentLink linesAddRow
          defaultView views groupBy itemClick itemForm itemOpen components
          layout { direction component size span resizable
            items { direction component size span resizable
              items { direction component size span resizable
                items { direction component size span resizable
                  items { direction component size span resizable }
                }
              }
            }
          }
          listQuery getQuery createCommand updateCommand deleteCommand
          relationGroups {
            id label labelKey field kind targetApp targetModel listQuery getQuery domain
            parentLink labelField itemForm itemList itemOpen openMode depth defaultOpen
          }
          actions { id label labelKey command canExecute domain variant args }
          lifecycleField
          map {
            center zoom height tileUrl attribution
            layers { id label labelKey model query latField lonField labelField titleField popupFields color shape visible domain }
          }
          calendar { startField endField titleField allDayField subtitleField colorField }
          overview {
            kind model query chartId xField yField seriesField measure type types height limit
            items { id label labelKey hint hintKey model query domain view href aggregate field }
            map {
              center zoom height tileUrl attribution
              layers { id label labelKey model query latField lonField labelField titleField popupFields color shape visible domain }
            }
          }
        }
      }`)
      const views = data[field] ?? []
      for (const view of views) {
        if (!view.actions?.length) continue
        view.actions = view.actions.map((action) => ({
          ...action,
          args: parseViewActionArgs(action.args),
        }))
      }
      return views
    })()
    viewsCache.set(appName, pending)
  }
  try {
    return await pending
  } catch (e) {
    viewsCache.delete(appName)
    throw e
  }
}

export function listViewForModel(views: ModelView[], model: string): ModelView | null {
  return views.find((v) => v.kind === 'list' && v.model === model) ?? null
}

/** Prefer a screen catalog form (`Requests.form`) over the auto `{model}` view. */
export function formViewForModel(views: ModelView[], model: string): ModelView | null {
  const forms = views.filter((v) => v.kind === 'form' && v.model === model)
  if (!forms.length) return null
  const score = (name: string, view: ModelView) => {
    let s = 0
    if (name.includes('.')) s += 10
    if (name.endsWith('.form')) s += 5
    if ((view.groups?.length ?? 0) > 0) s += 3
    if ((view.actions?.length ?? 0) > 0) s += 2
    return s
  }
  return forms
    .slice()
  .sort((a, b) => score(b.name, b) - score(a.name, a))[0]
}

/** Find list view bound to a GraphQL list query field (`hellospecGreetings`). */
export function listViewForQuery(views: ModelView[], listQuery: string): ModelView | null {
  const field = listQuery.trim()
  if (!field) return null
  return views.find((v) => v.kind === 'list' && v.listQuery?.trim() === field) ?? null
}

/** Find form view bound to a create/update/delete GraphQL command field. */
export function formViewForCommand(views: ModelView[], command: string): ModelView | null {
  const field = command.trim()
  if (!field) return null
  return (
    views.find(
      (v) =>
        v.kind === 'form' &&
        (v.createCommand?.trim() === field ||
          v.updateCommand?.trim() === field ||
          v.deleteCommand?.trim() === field),
    ) ?? null
  )
}

/** Resolve CQRS GraphQL field from `{app}Views`, then fall back to legacy CRUD naming. */
async function resolveModelBinding(
  app: string,
  model: string,
  kind: 'listQuery' | 'getQuery' | 'createCommand' | 'updateCommand' | 'deleteCommand',
  override?: string,
): Promise<string> {
  const explicit = override?.trim()
  if (explicit) return explicit
  const appName = (app ?? '').trim()
  const modelName = (model ?? '').trim()
  if (!appName || !modelName) {
    throw new Error(`missing app or model for ${kind} (${appName || '?'}/${modelName || '?'})`)
  }
  try {
    const views = await fetchModelViews(appName)
    const view =
      kind === 'listQuery' || kind === 'getQuery'
        ? listViewForModel(views, modelName) ?? formViewForModel(views, modelName)
        : formViewForModel(views, modelName) ?? listViewForModel(views, modelName)
    const fromView = view?.[kind]?.trim()
    if (fromView) return fromView
  } catch {
    /* fall through to legacy names */
  }
  switch (kind) {
    case 'listQuery':
      return listQueryName(appName, modelName)
    case 'getQuery':
      return getQueryName(appName, modelName)
    case 'createCommand':
      return createMutationName(appName, modelName)
    case 'updateCommand':
      return updateMutationName(appName, modelName)
    case 'deleteCommand':
      return deleteMutationName(appName, modelName)
  }
}

const HISTORY_ENTRY_FIELDS = `
  id app model recordId action actorId reason createdAt reasonUpdatedAt
  relatedApp relatedModel relatedRecordId relatedLabel
  changes { field from to }
`

/** Load one record's change history for any model (newest first). */
export async function fetchRecordHistory(
  app: string,
  model: string,
  recordId: string,
  limit?: number,
): Promise<RecordHistoryEntry[]> {
  const appName = app.trim()
  const modelName = model.trim()
  const id = recordId.trim()
  if (!appName || !modelName || !id) return []
  const data = await gql<{ recordHistory: RecordHistoryEntry[] }>(
    `query($app: String!, $model: String!, $recordId: ID!, $limit: Int) {
      recordHistory(app: $app, model: $model, recordId: $recordId, limit: $limit) {
        ${HISTORY_ENTRY_FIELDS}
      }
    }`,
    { app: appName, model: modelName, recordId: id, limit: limit ?? null },
  )
  return data.recordHistory ?? []
}

/** Edit the optional why note on one history entry (actor only). */
export async function updateRecordHistoryReason(
  id: string,
  reason: string,
): Promise<RecordHistoryEntry> {
  const data = await gql<{ updateRecordHistoryReason: RecordHistoryEntry }>(
    `mutation($id: ID!, $reason: String!) {
      updateRecordHistoryReason(id: $id, reason: $reason) {
        ${HISTORY_ENTRY_FIELDS}
      }
    }`,
    { id, reason },
  )
  return data.updateRecordHistoryReason
}

export async function fetchViewSlots(app: string, view: string): Promise<ViewSlot[]> {
  const field = viewSlotsQueryName(app)
  const data = await gql<Record<string, ViewSlot[]>>(`query($view: String!) {
    ${field}(view: $view) { slot component module sourceApp }
  }`, { view })
  return data[field] ?? []
}

export async function listModelRecords(
  app: string,
  model: string,
  fields: string[],
  queryField?: string,
): Promise<ModelRecord[]> {
  const page = await listModelRecordsPage(app, model, fields, undefined, queryField)
  return page.items
}

export type ModelListPage = {
  items: ModelRecord[]
  total: number
  page: number
  pageSize: number
}

export type ModelListPageOpts = {
  page: number
  pageSize: number
  domain?: string
  q?: string
  searchIn?: string[]
  groupBy?: string[]
  /** Sort tokens: "field", "field:asc", or "field:desc". */
  orderBy?: string[]
  /** When false, skip the companion `{list}Count` field (lighter relation pickers). */
  includeCount?: boolean
}

/** Paginated + filtered list + companion `{listField}Count`. Omit opts for the full list. */
export async function listModelRecordsPage(
  app: string,
  model: string,
  fields: string[],
  opts?: ModelListPageOpts,
  queryField?: string,
): Promise<ModelListPage> {
  const field = await resolveModelBinding(app, model, 'listQuery', queryField)
  const unique = [
    ...new Set(['id', ...fields.map((f) => String(f ?? '').trim()).filter(Boolean)]),
  ]
  if (!field) {
    throw new Error(`no list query for ${app}.${model}`)
  }
  const selection = unique.join(' ')
  const page = Math.max(1, opts?.page ?? 1)
  const pageSize = opts?.pageSize ?? 0
  const paginate = pageSize > 0
  const domain = opts?.domain?.trim() || ''
  const q = opts?.q?.trim() || ''
  const searchIn = opts?.searchIn?.filter(Boolean) ?? []
  const groupBy = opts?.groupBy?.filter(Boolean) ?? []
  const orderBy = opts?.orderBy?.map((s) => s.trim()).filter(Boolean) ?? []
  const hasFilter = Boolean(domain || q || searchIn.length || groupBy.length || orderBy.length)

  if (!paginate && !hasFilter) {
    const data = await gql<Record<string, ModelRecord[]>>(`query {
      ${field} { ${selection} }
    }`)
    const items = data[field] ?? []
    return { items, total: items.length, page: 1, pageSize: items.length }
  }

  const includeCount = opts?.includeCount !== false
  const countField = `${field}Count`
  const varDefs = ['$page: Int!', '$pageSize: Int!']
  const listArgs = ['page: $page', 'pageSize: $pageSize']
  const countArgs: string[] = []
  const variables: Record<string, unknown> = { page, pageSize: paginate ? pageSize : 1 }

  if (domain) {
    varDefs.push('$domain: String')
    listArgs.push('domain: $domain')
    countArgs.push('domain: $domain')
    variables.domain = domain
  }
  if (q) {
    varDefs.push('$q: String')
    listArgs.push('q: $q')
    countArgs.push('q: $q')
    variables.q = q
  }
  if (searchIn.length) {
    varDefs.push('$searchIn: [String!]')
    listArgs.push('searchIn: $searchIn')
    countArgs.push('searchIn: $searchIn')
    variables.searchIn = searchIn
  }
  if (groupBy.length) {
    varDefs.push('$groupBy: [String!]')
    listArgs.push('groupBy: $groupBy')
    variables.groupBy = groupBy
  }

  if (orderBy.length) {
    varDefs.push('$orderBy: [String!]')
    listArgs.push('orderBy: $orderBy')
    variables.orderBy = orderBy
  }

  // When not paginating but filtering, fetch a large page.
  if (!paginate) {
    variables.page = 1
    variables.pageSize = 100000
  }

  const countCall = includeCount
    ? countArgs.length
      ? `${countField}(${countArgs.join(', ')})`
      : `${countField}`
    : ''

  const selectionQuery = includeCount
    ? `query(${varDefs.join(', ')}) {
      ${field}(${listArgs.join(', ')}) { ${selection} }
      ${countCall}
    }`
    : `query(${varDefs.join(', ')}) {
      ${field}(${listArgs.join(', ')}) { ${selection} }
    }`
  const data = await gql<Record<string, ModelRecord[] | number>>(selectionQuery, variables)
  const items = (data[field] as ModelRecord[] | undefined) ?? []
  const total =
    includeCount && typeof data[countField] === 'number'
      ? (data[countField] as number)
      : items.length
  return {
    items,
    total,
    page: paginate ? page : 1,
    pageSize: paginate ? pageSize : items.length,
  }
}

export type GroupBucket = { values: string[]; count: number }

export async function listModelGroups(
  app: string,
  model: string,
  opts: {
    domain?: string
    q?: string
    searchIn?: string[]
    groupBy: string[]
  },
  queryField?: string,
): Promise<GroupBucket[]> {
  if (!opts?.groupBy?.length) return []
  const field = await resolveModelBinding(app, model, 'listQuery', queryField)
  const groupsField = `${field}Groups`
  const varDefs = ['$groupBy: [String!]!']
  const args = ['groupBy: $groupBy']
  const variables: Record<string, unknown> = { groupBy: opts.groupBy }
  if (opts.domain?.trim()) {
    varDefs.push('$domain: String')
    args.push('domain: $domain')
    variables.domain = opts.domain.trim()
  }
  if (opts.q?.trim()) {
    varDefs.push('$q: String')
    args.push('q: $q')
    variables.q = opts.q.trim()
  }
  if (opts.searchIn?.length) {
    varDefs.push('$searchIn: [String!]')
    args.push('searchIn: $searchIn')
    variables.searchIn = opts.searchIn
  }
  const data = await gql<Record<string, GroupBucket[]>>(
    `query(${varDefs.join(', ')}) {
      ${groupsField}(${args.join(', ')}) { values count }
    }`,
    variables,
  )
  return data[groupsField] ?? []
}

export async function deleteModelRecord(
  app: string,
  model: string,
  id: string,
  mutationField?: string,
): Promise<void> {
  const mutation = await resolveModelBinding(app, model, 'deleteCommand', mutationField)
  await gql(`mutation($id: ID!) { ${mutation}(id: $id) }`, { id })
}

function gqlInputType(type: string | undefined, required: boolean): string {
  let base = 'String'
  switch ((type ?? 'string').toLowerCase()) {
    case 'int':
      base = 'Int'
      break
    case 'number':
    case 'float':
    case 'decimal':
      base = 'Float'
      break
    case 'bool':
    case 'boolean':
      base = 'Boolean'
      break
    case 'many2one':
    case 'fk':
    case 'relation':
      base = 'ID'
      break
    case 'many2many':
    case 'one2many':
      base = '[ID!]'
      break
    default:
      base = 'String'
  }
  return required ? `${base}!` : base
}

function coerceFieldValue(type: string | undefined, value: unknown): unknown {
  switch ((type ?? 'string').toLowerCase()) {
    case 'int': {
      if (value == null || value === '') return null
      const n = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
      return Number.isNaN(n) ? null : n
    }
    case 'number':
    case 'float':
    case 'decimal': {
      if (value == null || value === '') return null
      const n = typeof value === 'number' ? value : Number.parseFloat(String(value))
      return Number.isNaN(n) ? null : n
    }
    case 'bool':
    case 'boolean':
      return value === true || value === 'true' || value === 1 || value === '1'
    case 'many2many':
    case 'one2many':
      if (Array.isArray(value)) return value.map(String)
      if (value == null) return []
      return String(value)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    case 'many2one':
    case 'fk':
    case 'relation': {
      if (value == null || value === '') return null
      if (typeof value === 'object') {
        const id = (value as { id?: unknown }).id
        return id == null || String(id).trim() === '' ? null : String(id)
      }
      return String(value)
    }
    default:
      return String(value ?? '')
  }
}

function fieldHasValue(field: ModelField, value: unknown): boolean {
  if (value == null) return false
  switch ((field.type ?? 'string').toLowerCase()) {
    case 'bool':
    case 'boolean':
      return true
    case 'int':
    case 'number':
    case 'float':
    case 'decimal':
      return value !== '' && !Number.isNaN(Number(value))
    case 'many2many':
    case 'one2many':
      return Array.isArray(value) ? value.length > 0 : String(value).trim() !== ''
    default:
      return String(value).trim() !== ''
  }
}

function usedWriteFields(
  kind: 'create' | 'update',
  fields: ModelField[],
  values: Record<string, unknown>,
  changedFields?: string[],
): ModelField[] {
  const changed = changedFields?.length ? new Set(changedFields) : null
  return fields.filter((field) => {
    if (field.readonly) return false
    if (kind === 'create') return field.required || fieldHasValue(field, values[field.key])
    if (changed) return changed.has(field.key)
    return Object.prototype.hasOwnProperty.call(values, field.key)
  })
}

function buildWriteMutation(
  kind: 'create' | 'update',
  app: string,
  model: string,
  fields: ModelField[],
  values: Record<string, unknown>,
  id?: string,
  mutationField?: string,
  changedFields?: string[],
): { query: string; variables: Record<string, unknown>; mutation: string } {
  const mutation =
    mutationField?.trim() ||
    (kind === 'create' ? createMutationName(app, model) : updateMutationName(app, model))
  const used = usedWriteFields(kind, fields, values, changedFields)

  const varDefs: string[] = []
  const args: string[] = []
  const variables: Record<string, unknown> = {}

  if (kind === 'update') {
    varDefs.push('$id: ID!')
    args.push('id: $id')
    variables.id = id
  }

  for (const field of used) {
    const required = kind === 'create' && !!field.required
    varDefs.push(`$${field.key}: ${gqlInputType(field.type, required)}`)
    args.push(`${field.key}: $${field.key}`)
    variables[field.key] = coerceFieldValue(field.type, values[field.key])
  }

  const selection = [...new Set(['id', ...fields.map((field) => field.key)])].join(' ')
  const query = `mutation(${varDefs.join(', ')}) {
    ${mutation}(${args.join(', ')}) { ${selection} }
  }`
  return { query, variables, mutation }
}

export type BatchChange = {
  key?: string
  field: string
  args: Record<string, unknown>
}

function isRefPlaceholder(value: unknown): value is { $ref: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return typeof (value as { $ref?: unknown }).$ref === 'string'
}

function coerceBatchValue(type: string | undefined, value: unknown): unknown {
  if (isRefPlaceholder(value)) return value
  return coerceFieldValue(type, value)
}

/** Build one command call for `platformSaveBatch` (parent/child writes). */
export async function buildWriteChange(
  kind: 'create' | 'update',
  app: string,
  model: string,
  fields: ModelField[],
  values: Record<string, unknown>,
  opts?: { id?: string; mutationField?: string; changedFields?: string[] },
): Promise<BatchChange> {
  const field = await resolveModelBinding(
    app,
    model,
    kind === 'create' ? 'createCommand' : 'updateCommand',
    opts?.mutationField,
  )
  const args: Record<string, unknown> = {}
  if (kind === 'update') args.id = opts?.id ?? ''
  for (const def of usedWriteFields(kind, fields, values, opts?.changedFields)) {
    args[def.key] = coerceBatchValue(def.type, values[def.key])
  }
  return { field, args }
}

/** Build one delete command call for `platformSaveBatch`. */
export async function buildDeleteChange(
  app: string,
  model: string,
  id: string,
  mutationField?: string,
): Promise<BatchChange> {
  const field = await resolveModelBinding(app, model, 'deleteCommand', mutationField)
  return { field, args: { id } }
}

/**
 * Run multiple command mutations in one Postgres transaction. Referencing an
 * earlier result works with `{ $ref: 'key.id' }` placeholders inside args.
 */
export async function saveBatch(
  changes: BatchChange[],
): Promise<Record<string, unknown>> {
  if (!changes.length) return {}
  const payload = changes.map((change, index) => ({
    key: change.key?.trim() || String(index),
    field: change.field,
    args: JSON.stringify(change.args ?? {}),
  }))
  const data = await gql<{ platformSaveBatch: string }>(
    `mutation($changes: [PlatformSaveChange!]!) {
      platformSaveBatch(changes: $changes)
    }`,
    { changes: payload },
  )
  try {
    const parsed = JSON.parse(data.platformSaveBatch || '{}') as unknown
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    throw new Error('atomic save returned an invalid response')
  }
}

export async function getModelRecord(
  app: string,
  model: string,
  id: string,
  fields: string[],
  queryField?: string,
): Promise<ModelRecord> {
  const field = await resolveModelBinding(app, model, 'getQuery', queryField)
  const unique = [...new Set(['id', ...fields])]
  const selection = unique.join(' ')
  const data = await gql<Record<string, ModelRecord>>(`query($id: ID!) {
    ${field}(id: $id) { ${selection} }
  }`, { id })
  const record = data[field]
  if (!record) throw new Error(`record not found: ${model}/${id}`)
  return record
}

export async function createModelRecord(
  app: string,
  model: string,
  fields: ModelField[],
  values: Record<string, unknown>,
  mutationField?: string,
): Promise<ModelRecord> {
  const resolved = await resolveModelBinding(app, model, 'createCommand', mutationField)
  const { query, variables, mutation } = buildWriteMutation(
    'create',
    app,
    model,
    fields,
    values,
    undefined,
    resolved,
  )
  const data = await gql<Record<string, ModelRecord>>(query, variables)
  const record = data[mutation]
  if (!record) throw new Error(`create failed for ${model}`)
  return record
}

export async function updateModelRecord(
  app: string,
  model: string,
  id: string,
  fields: ModelField[],
  values: Record<string, unknown>,
  mutationField?: string,
  changedFields?: string[],
): Promise<ModelRecord> {
  const resolved = await resolveModelBinding(app, model, 'updateCommand', mutationField)
  const { query, variables, mutation } = buildWriteMutation(
    'update',
    app,
    model,
    fields,
    values,
    id,
    resolved,
    changedFields,
  )
  const data = await gql<Record<string, ModelRecord>>(query, variables)
  const record = data[mutation]
  if (!record) throw new Error(`update failed for ${model}/${id}`)
  return record
}

/** Engine `{app}Ping` health query (`hellospecPing` → `"hellospec ok"`). */
export async function fetchAppPing(app: string): Promise<string> {
  const field = pingQueryName(app)
  const data = await gql<Record<string, string>>(`query { ${field} }`)
  return data[field] ?? ''
}
