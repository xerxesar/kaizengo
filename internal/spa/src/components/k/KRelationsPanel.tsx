import { useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react'
import {
  AlertCircle,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  GitBranch,
  Link2,
  List as ListIcon,
  Loader2,
  Package,
  RefreshCw,
  User,
  type LucideIcon,
} from 'lucide-react'
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel'
import { Button } from '@/components/ui/button'
import type { ModelRecord, ModelView, RelationGroup } from '@/lib/model-client'
import {
  decodeDomain,
  encodeDomain,
  type Domain,
  type DomainLeaf,
} from './search/types'
import {
  fetchModelViews,
  getModelRecord,
  listModelRecordsPage,
  resolveCqrsRef,
} from '@/lib/model-client'
import { getI18n, type I18nScope } from '@/lib/i18n-context'
import { humanizeLabel, translateOr } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { useScreenRecordOptional } from './k-screen-record'
import { openModelCollection, openModelRecordForm } from '@/lib/open-model-view'

type LeafPayload = {
  app: string
  model: string
  id: string
  group: RelationGroup
}

type RelationLeaf = {
  id: string
  label: string
  payload: LeafPayload
  children?: RelationLeaf[]
}

type RelationChildLink = {
  id: string
  label: string
  targetApp: string
  targetModel: string
  listDomain: string
  count: number
}

type RelationBranch = {
  id: string
  label: string
  kind: string
  targetApp: string
  targetModel: string
  listDomain: string
  leaves: RelationLeaf[]
  childLinks: RelationChildLink[]
}

type ModelRelationField = {
  key: string
  label: string
  type: string
  relation: string
}

type ChildLinkAcc = {
  id: string
  label: string
  targetApp: string
  targetModel: string
  hasCode: boolean
  records: Map<string, ModelRecord>
}

type Props = {
  app: string
  spec: ModelView
  parentModelRef: string
}

function groupLabel(group: RelationGroup, i18n: I18nScope): string {
  const key = group.labelKey?.trim()
  if (key) return translateOr(i18n.t, [key], group.label?.trim() || key)
  if (group.label?.trim()) return group.label.trim()
  return humanizeLabel(group.id)
}

function branchIcon(kind: string): LucideIcon {
  return kind.trim() === 'one2many' ? ListIcon : Link2
}

function leafIcon(model: string): LucideIcon {
  switch (model.trim()) {
    case 'user':
      return User
    case 'run':
      return GitBranch
    case 'catalog_item':
    case 'product':
      return Package
    default:
      return FileText
  }
}

function applyParentDomain(domain: Domain, parentId: string, parent: ModelRecord): Domain {
  const out: Domain = []
  for (const node of domain) {
    if (typeof node === 'string') {
      out.push(node)
      continue
    }
    const leaf = node as DomainLeaf
    let value = leaf[2]
    if (value === '$.parent.id') value = parentId
    if (typeof value === 'string' && value.startsWith('$.record.')) {
      const key = value.slice('$.record.'.length)
      value = parent[key]
    }
    out.push([leaf[0], leaf[1], value])
  }
  return out
}

function recordLabel(record: ModelRecord, labelField: string, fallback: string): string {
  const key = labelField?.trim() || 'title'
  const raw = record[key]
  if (raw != null && String(raw).trim() && String(raw) !== '<nil>') {
    return String(raw)
  }
  for (const alt of ['name', 'title', 'code', 'email', 'workflow', 'id']) {
    const v = record[alt]
    if (v != null && String(v).trim()) return String(v)
  }
  return fallback
}

function lineNodeLabel(row: ModelRecord, labelField: string, index: number): string {
  const key = labelField.trim()
  if (key && key !== 'catalogItemId') {
    const text = recordLabel(row, key, '')
    if (text && text !== String(row.id)) return text
  }
  const desc = row.description
  if (desc != null && String(desc).trim()) return String(desc).trim()
  const qty = row.quantity
  if (qty != null && qty !== '') return `Line ${index} · ${qty}`
  return `Line ${index}`
}

function listQueryField(listQuery?: string | null): string | undefined {
  const q = listQuery?.trim()
  if (!q) return undefined
  if (q.includes('.')) return resolveCqrsRef(q).field
  return q
}

function catIdFrom(row: ModelRecord): string | null {
  const raw = row.catalogItemId
  if (raw == null) return null
  const id = String(raw).trim()
  return id && id !== '<nil>' ? id : null
}

const BASE_RECORD_FIELDS = [
  'id',
  'orgId',
  'authorId',
  'deleted',
  'createdAt',
  'updatedAt',
  'organization',
  'modifiedAt',
]

const PREFERRED_LABEL_FIELDS = ['title', 'name', 'code', 'email', 'workflow']
const relationFieldsCache = new Map<string, Promise<ModelRelationField[]>>()

/** Fields exposed by a model's GraphQL record type, or null when metadata is unavailable. */
async function modelFieldNames(app: string, model: string): Promise<Set<string> | null> {
  try {
    const views = await fetchModelViews(app)
    const keys = new Set<string>(BASE_RECORD_FIELDS)
    let found = false
    for (const view of views) {
      if (view.model !== model) continue
      found = true
      for (const field of view.fields ?? []) {
        if (field.key) keys.add(field.key)
      }
      for (const col of view.columns ?? []) {
        if (col.key) keys.add(col.key)
      }
    }
    return found ? keys : null
  } catch {
    return null
  }
}

function pickKnownFields(available: Set<string> | null, wanted: string[]): string[] {
  const unique = [...new Set(wanted.map((f) => f.trim()).filter(Boolean))]
  if (!available) return unique
  return unique.filter((f) => available.has(f))
}

function preferredLabelField(fields: Set<string> | null): string {
  if (!fields) return 'id'
  for (const key of PREFERRED_LABEL_FIELDS) {
    if (fields.has(key)) return key
  }
  for (const key of fields) {
    if (!BASE_RECORD_FIELDS.includes(key)) return key
  }
  return 'id'
}

function relationRefTarget(
  relation: string,
  fromApp: string,
): { app: string; model: string } | null {
  const raw = relation.trim()
  if (!raw) return null
  const dot = raw.indexOf('.')
  if (dot > 0) return { app: raw.slice(0, dot), model: raw.slice(dot + 1) }
  return { app: fromApp, model: raw }
}

async function modelRelationFields(app: string, model: string): Promise<ModelRelationField[]> {
  const key = `${app}.${model}`
  let pending = relationFieldsCache.get(key)
  if (!pending) {
    pending = (async () => {
      try {
        const views = await fetchModelViews(app)
        const byKey = new Map<string, ModelRelationField>()
        for (const view of views) {
          if (view.model !== model) continue
          for (const field of view.fields ?? []) {
            const relation = field.relation?.trim() ?? ''
            if (!field.key || !relation) continue
            byKey.set(field.key, {
              key: field.key,
              label: field.label || field.key,
              type: (field.type ?? '').trim(),
              relation,
            })
          }
        }
        return [...byKey.values()]
      } catch {
        return []
      }
    })()
    relationFieldsCache.set(key, pending)
  }
  return pending
}

function relationIdsFromValue(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => String(item ?? '').trim())
      .filter((id) => id && id !== '<nil>')
  }
  if (raw == null) return []
  const id = String(raw).trim()
  return id && id !== '<nil>' ? [id] : []
}

async function fetchChildRecords(
  app: string,
  model: string,
  ids: string[],
  fields: string[],
): Promise<ModelRecord[]> {
  const settled = await Promise.allSettled(
    ids.map((id) => getModelRecord(app, model, id, fields)),
  )
  return settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
}

function addChildLink(
  links: Map<string, ChildLinkAcc>,
  id: string,
  label: string,
  targetApp: string,
  targetModel: string,
  hasCode: boolean,
  records: ModelRecord[],
) {
  let entry = links.get(id)
  if (!entry) {
    entry = {
      id,
      label,
      targetApp,
      targetModel,
      hasCode,
      records: new Map<string, ModelRecord>(),
    }
    links.set(id, entry)
  }
  for (const record of records) {
    const recordId = String(record.id)
    if (!entry.records.has(recordId)) entry.records.set(recordId, record)
  }
}

function childLinkDomain(entry: ChildLinkAcc): string {
  const records = [...entry.records.values()]
  if (!records.length) return ''
  const ids = [...new Set(records.map((record) => String(record.id)))]
  const codes = records.map((record) => {
    const raw = record.code
    const code = raw == null ? '' : String(raw).trim()
    return code && code !== '<nil>' ? code : ''
  })
  const useCode = entry.hasCode && codes.every(Boolean)
  const domain: Domain = useCode
    ? [['code', 'in', [...new Set(codes)]]]
    : [['id', 'in', ids]]
  return encodeDomain(domain)
}

function finalizeChildLinks(links: Map<string, ChildLinkAcc>): RelationChildLink[] {
  const out: RelationChildLink[] = []
  for (const entry of links.values()) {
    const listDomain = childLinkDomain(entry)
    if (!listDomain) continue
    out.push({
      id: entry.id,
      label: entry.label,
      targetApp: entry.targetApp,
      targetModel: entry.targetModel,
      listDomain,
      count: entry.records.size,
    })
  }
  return out
}

type ExpandContext = {
  group: RelationGroup
  links: Map<string, ChildLinkAcc>
  ancestors: Set<string>
}

type ExpandRecordArgs = {
  app: string
  model: string
  record: ModelRecord
  remainingDepth: number
  pathKey: string
  parentLeafId: string
  ctx: ExpandContext
}

async function expandRecordChildren(args: ExpandRecordArgs): Promise<RelationLeaf[]> {
  const { app, model, record, remainingDepth, pathKey, parentLeafId, ctx } = args
  if (remainingDepth <= 0) return []
  const relations = await modelRelationFields(app, model)
  if (!relations.length) return []
  const ownRef = `${app}.${model}`
  const out: RelationLeaf[] = []
  for (const field of relations) {
    const ref = relationRefTarget(field.relation, app)
    if (!ref) continue
    const refKey = `${ref.app}.${ref.model}`
    if (refKey === ownRef || ctx.ancestors.has(refKey)) continue
    const ids = relationIdsFromValue(record[field.key])
    if (!ids.length) continue
    const targetFields = await modelFieldNames(ref.app, ref.model)
    const childRelations = remainingDepth > 1 ? await modelRelationFields(ref.app, ref.model) : []
    const hasCode = Boolean(targetFields?.has('code'))
    const labelField = preferredLabelField(targetFields)
    const childFields = pickKnownFields(targetFields, [
      'id',
      labelField,
      ...(hasCode ? ['code'] : []),
      ...childRelations.map((item) => item.key),
    ])
    const childRecords = await fetchChildRecords(ref.app, ref.model, ids, childFields)
    if (!childRecords.length) continue
    const childLinkKey = `${pathKey}.${field.key}`
    addChildLink(
      ctx.links,
      childLinkKey,
      humanizeLabel(field.label || field.key),
      ref.app,
      ref.model,
      hasCode,
      childRecords,
    )
    const nextAncestors = new Set(ctx.ancestors)
    nextAncestors.add(ownRef)
    for (const childRecord of childRecords) {
      const childId = String(childRecord.id)
      const childLeaf: RelationLeaf = {
        id: `${parentLeafId}:${field.key}:${childId}`,
        label: recordLabel(childRecord, labelField, childId),
        payload: { app: ref.app, model: ref.model, id: childId, group: ctx.group },
      }
      if (remainingDepth > 1) {
        childLeaf.children = await expandRecordChildren({
          app: ref.app,
          model: ref.model,
          record: childRecord,
          remainingDepth: remainingDepth - 1,
          pathKey: childLinkKey,
          parentLeafId: childLeaf.id,
          ctx: { ...ctx, ancestors: nextAncestors },
        })
      }
      out.push(childLeaf)
    }
  }
  return out
}

type LoadedGroup = {
  leaves: RelationLeaf[]
  listDomain: Domain
  childLinks: RelationChildLink[]
}

function parentCode(parent: ModelRecord): string {
  const raw = parent.code
  const code = raw == null ? '' : String(raw).trim()
  return code && code !== '<nil>' ? code : ''
}

function parentRelationDomain(
  domain: Domain,
  parentId: string,
  code: string,
): Domain {
  if (!code) return domain
  return domain.map((node) => {
    if (typeof node === 'string') return node
    const leaf = node as DomainLeaf
    const [field, op, value] = leaf
    if (op !== '=' || field === 'id' || String(value ?? '') !== parentId) return leaf
    return [`${field}.code`, '=', code]
  })
}

function relatedListDomain(
  group: RelationGroup,
  parentId: string,
  parent: ModelRecord,
): Domain {
  const code = parentCode(parent)
  const domain = parentRelationDomain(
    applyParentDomain(decodeDomain(group.domain), parentId, parent),
    parentId,
    code,
  )
  const linkField = group.parentLink?.trim()
  if (!linkField) return domain
  const linkDomain: Domain = code
    ? [[`${linkField}.code`, '=', code]]
    : [[linkField, '=', parentId]]
  return domain.length ? (['&', ...linkDomain, ...domain] as Domain) : linkDomain
}

function scalarRelationDomain(record: ModelRecord, id: string): Domain {
  const codeRaw = record.code
  const code = codeRaw == null ? '' : String(codeRaw).trim()
  if (code && code !== '<nil>') return [['code', '=', code]]
  return [['id', '=', id]]
}

async function loadGroupLeaves(
  group: RelationGroup,
  parentApp: string,
  parentModel: string,
  parentId: string,
  parent: ModelRecord,
): Promise<LoadedGroup> {
  const targetApp = group.targetApp?.trim() || parentApp
  const targetModel = group.targetModel?.trim() || ''
  const kind = group.kind?.trim() ?? ''
  const maxDepth = Math.max(1, Math.trunc(group.depth ?? 1))
  const links = new Map<string, ChildLinkAcc>()
  const ancestors = new Set([`${parentApp}.${parentModel}`])

  if (kind === 'many2one' || kind === 'scalar') {
    const field = group.field?.trim() || group.id
    const raw = parent[field]
    const id = raw == null ? '' : String(raw).trim()
    if (!id || id === '<nil>') return { leaves: [], listDomain: [], childLinks: [] }
    if (!targetModel) return { leaves: [], listDomain: [], childLinks: [] }
    const labelField = group.labelField?.trim() || 'title'
    const targetFields = await modelFieldNames(targetApp, targetModel)
    const relationFields = maxDepth > 1 ? await modelRelationFields(targetApp, targetModel) : []
    const rec = await getModelRecord(
      targetApp,
      targetModel,
      id,
      pickKnownFields(targetFields, [
        labelField,
        'code',
        ...relationFields.map((item) => item.key),
      ]),
    )
    const leaf: RelationLeaf = {
      id: `${group.id}:${id}`,
      label: recordLabel(rec, labelField, id),
      payload: { app: targetApp, model: targetModel, id, group },
    }
    if (maxDepth > 1) {
      leaf.children = await expandRecordChildren({
        app: targetApp,
        model: targetModel,
        record: rec,
        remainingDepth: maxDepth - 1,
        pathKey: group.id,
        parentLeafId: leaf.id,
        ctx: { group, links, ancestors },
      })
    }
    return {
      leaves: [leaf],
      listDomain: scalarRelationDomain(rec, id),
      childLinks: finalizeChildLinks(links),
    }
  }

  const listDomain = relatedListDomain(group, parentId, parent)
  if (!targetModel) return { leaves: [], listDomain: [], childLinks: [] }
  const labelField = group.labelField?.trim() || 'title'
  const targetFields = await modelFieldNames(targetApp, targetModel)
  const relationFields = maxDepth > 1 ? await modelRelationFields(targetApp, targetModel) : []
  const fieldSet = pickKnownFields(targetFields, [
    'id',
    labelField,
    'code',
    'description',
    'quantity',
    'catalogItemId',
    ...relationFields.map((item) => item.key),
  ])
  const page = await listModelRecordsPage(
    targetApp,
    targetModel,
    fieldSet,
    {
      page: 1,
      pageSize: 200,
      domain: encodeDomain(listDomain) || undefined,
      includeCount: false,
    },
    listQueryField(group.listQuery),
  )

  const leaves: RelationLeaf[] = []
  let index = 0
  for (const row of page.items) {
    index++
    const rowId = String(row.id)
    let label =
      targetModel === 'purchase_request_line'
        ? lineNodeLabel(row, labelField, index)
        : recordLabel(row, labelField, rowId)
    if (labelField === 'catalogItemId' && catIdFrom(row)) {
      const catId = catIdFrom(row)!
      try {
        const cat = await getModelRecord('inventory', 'catalog_item', catId, ['name', 'code'])
        label = recordLabel(cat, 'name', label)
      } catch {
        /* keep raw */
      }
    }
    const leaf: RelationLeaf = {
      id: `${group.id}:${rowId}`,
      label,
      payload: { app: targetApp, model: targetModel, id: rowId, group },
    }
    if (maxDepth > 1) {
      leaf.children = await expandRecordChildren({
        app: targetApp,
        model: targetModel,
        record: row,
        remainingDepth: maxDepth - 1,
        pathKey: group.id,
        parentLeafId: leaf.id,
        ctx: { group, links, ancestors },
      })
    }
    leaves.push(leaf)
  }
  return { leaves, listDomain, childLinks: finalizeChildLinks(links) }
}

function LeafRow({
  leaf,
  depth,
  onOpen,
}: {
  leaf: RelationLeaf
  depth: number
  onOpen: (leaf: RelationLeaf, event: ReactMouseEvent<HTMLButtonElement>) => void
}) {
  const Icon = leafIcon(leaf.payload.model)
  return (
    <>
      <li>
        <button
          type="button"
          onClick={(event) => onOpen(leaf, event)}
          className={cn(
            'group flex w-full items-center gap-2 py-2 pr-2.5 text-left text-sm text-[var(--kg-text)] transition-colors hover:bg-[var(--kg-surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--kg-focus-ring)]',
            depth > 0 && 'bg-[var(--kg-surface-muted)]/35',
          )}
          style={{ paddingLeft: `${depth > 0 ? 2.1 + depth * 0.9 : 0.75}rem` }}
        >
          <span
            className={cn(
              'grid h-6 w-6 shrink-0 place-items-center rounded-[var(--kg-radius)]',
              depth > 0
                ? 'text-[var(--kg-text-muted)]'
                : 'bg-[var(--kg-surface-muted)] text-[var(--kg-text-secondary)]',
            )}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1 truncate">{leaf.label}</span>
          <ArrowUpRight
            className="h-3.5 w-3.5 shrink-0 text-[var(--kg-text-muted)] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
            aria-hidden
          />
        </button>
      </li>
      {leaf.children?.map((child) => (
        <LeafRow key={child.id} leaf={child} depth={depth + 1} onOpen={onOpen} />
      ))}
    </>
  )
}

function RelationsSkeleton({ label }: { label: string }) {
  return (
    <div
      className="flex flex-col gap-2 p-2"
      role="status"
      aria-label={label}
      aria-busy="true"
    >
      {[0, 1].map((item) => (
        <div
          key={item}
          className="overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border)]"
        >
          <div className="flex items-center gap-2 bg-[var(--kg-surface-muted)] px-2.5 py-2.5">
            <span className="h-3 w-3 animate-pulse rounded-full bg-[var(--kg-border-strong)]" />
            <span className="h-2.5 w-24 animate-pulse rounded bg-[var(--kg-border-strong)]" />
          </div>
          <div className="space-y-2 px-2.5 py-2.5">
            <div className="h-3 w-2/3 animate-pulse rounded bg-[var(--kg-surface-muted)]" />
            {item === 0 ? (
              <div className="h-3 w-1/2 animate-pulse rounded bg-[var(--kg-surface-muted)]" />
            ) : null}
          </div>
        </div>
      ))}
    </div>
  )
}

export function KRelationsPanel(props: Props) {
  const i18n = getI18n()
  const screenRecord = useScreenRecordOptional()
  const parentId = screenRecord?.selectedId(props.parentModelRef) ?? ''
  const [branches, setBranches] = useState<RelationBranch[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())

  const groups = useMemo(
    () => props.spec.relationGroups ?? [],
    [props.spec.relationGroups],
  )
  const parentApp = props.parentModelRef.includes('.')
    ? props.parentModelRef.split('.')[0]
    : props.app
  const parentModel = props.parentModelRef.includes('.')
    ? props.parentModelRef.split('.')[1]
    : props.spec.model

  useEffect(() => {
    if (!parentId) {
      setBranches([])
      setError('')
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError('')
    setBranches([])
    void (async () => {
      const needed = new Set<string>()
      for (const group of groups) {
        const kind = group.kind?.trim() ?? ''
        if ((kind === 'many2one' || kind === 'scalar') && group.field?.trim()) {
          needed.add(group.field.trim())
        }
        for (const match of (group.domain ?? '').matchAll(/\$\.record\.([A-Za-z0-9_]+)/g)) {
          needed.add(match[1])
        }
      }
      const parentFields = await modelFieldNames(parentApp, parentModel)
      const selectionWanted = [...needed]
      if (!parentFields || parentFields.has('code')) selectionWanted.push('code')
      const selection = ['id', ...pickKnownFields(parentFields, selectionWanted)]
      const rec = await getModelRecord(parentApp, parentModel, parentId, selection)
      if (cancelled) return
      const next: RelationBranch[] = []
      for (const group of groups) {
        const loaded = await loadGroupLeaves(group, parentApp, parentModel, parentId, rec)
        if (!loaded.leaves.length) continue
        const targetModel = group.targetModel?.trim() || ''
        next.push({
          id: group.id,
          label: groupLabel(group, i18n),
          kind: group.kind?.trim() ?? '',
          targetApp: group.targetApp?.trim() || parentApp,
          targetModel,
          listDomain: encodeDomain(loaded.listDomain) || '',
          leaves: loaded.leaves,
          childLinks: loaded.childLinks,
        })
      }
      if (!cancelled) setBranches(next)
    })()
      .catch((e: unknown) => {
        if (!cancelled) {
          setBranches([])
          setError(e instanceof Error ? e.message : String(e))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [parentId, parentApp, parentModel, groups, screenRecord?.dataRevision, reloadToken])

  const panelTitle = translateOr(
    i18n.t,
    [props.spec.labelKey ?? ''],
    props.spec.label ?? 'Related',
  )
  const totalLeaves = branches.reduce((sum, branch) => sum + branch.leaves.length, 0)
  const emptyTitle = parentId
    ? translateOr(i18n.t, ['k.relations.empty'], 'No related records')
    : translateOr(i18n.t, ['k.relations.save_first'], 'Save the record to see related items')
  const emptyHint = parentId
    ? translateOr(i18n.t, ['k.relations.empty_hint'], 'Linked records will appear here once they exist.')
    : ''

  const toggleBranch = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleOpenLeaf = (leaf: RelationLeaf, event: ReactMouseEvent<HTMLButtonElement>) => {
    const { app, model, id } = leaf.payload
    openModelRecordForm({ app, model, id }, event)
  }

  const handleOpenBranch = (
    branch: RelationBranch,
    event: ReactMouseEvent<HTMLButtonElement>,
  ) => {
    if (!branch.targetModel) return
    openModelCollection({
      app: branch.targetApp,
      model: branch.targetModel,
      domain: branch.listDomain,
      event,
    })
  }

  const handleOpenChildLink = (
    link: RelationChildLink,
    event: ReactMouseEvent<HTMLButtonElement>,
  ) => {
    openModelCollection({
      app: link.targetApp,
      model: link.targetModel,
      domain: link.listDomain,
      event,
    })
  }

  return (
    <Panel className="flex min-h-0 min-w-0 w-full self-stretch">
      <PanelHeader className="py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
          <h2 className="truncate text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-secondary)]">
            {panelTitle}
          </h2>
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--kg-text-muted)]" aria-hidden />
          ) : null}
        </div>
        {!loading && totalLeaves > 0 ? (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--kg-surface)] px-1.5 text-[10px] font-semibold tabular-nums text-[var(--kg-text-secondary)]">
            {totalLeaves}
          </span>
        ) : null}
      </PanelHeader>
      <PanelBody className="min-h-0 flex-1 gap-0 p-0">
        {error ? (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--kg-danger-bg)] text-[var(--kg-danger)]">
              <AlertCircle className="h-4 w-4" aria-hidden />
            </span>
            <p className="text-sm font-medium text-[var(--kg-text)]">
              {translateOr(i18n.t, ['k.relations.error'], 'Could not load related records')}
            </p>
            <p className="max-w-full break-words text-xs text-[var(--kg-text-muted)]">{error}</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-1 gap-1.5"
              onClick={() => setReloadToken((n) => n + 1)}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              {translateOr(i18n.t, ['k.relations.retry'], 'Retry')}
            </Button>
          </div>
        ) : loading && !branches.length ? (
          <RelationsSkeleton
            label={translateOr(i18n.t, ['k.relations.loading'], 'Loading related records')}
          />
        ) : !branches.length ? (
          <div className="flex flex-col items-center gap-2 px-5 py-8 text-center">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--kg-surface-muted)] text-[var(--kg-text-muted)]">
              <Link2 className="h-4 w-4" aria-hidden />
            </span>
            <p className="text-sm font-medium text-[var(--kg-text-secondary)]">{emptyTitle}</p>
            {emptyHint ? (
              <p className="max-w-[18rem] text-xs text-[var(--kg-text-muted)]">{emptyHint}</p>
            ) : null}
          </div>
        ) : (
          <div className="flex max-h-[min(70vh,32rem)] flex-col gap-2 overflow-auto p-2">
            {branches.map((branch) => {
              const expanded = !collapsed.has(branch.id)
              const BranchIcon = branchIcon(branch.kind)
              const openListLabel = translateOr(
                i18n.t,
                ['k.relations.open_list'],
                'Open collection',
              )
              return (
                <section
                  key={branch.id}
                  className="overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)]"
                >
                  <div className="flex items-center gap-1 pr-1.5">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => toggleBranch(branch.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-2.5 pr-1 text-left transition-colors hover:bg-[var(--kg-surface-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--kg-focus-ring)]"
                    >
                      {expanded ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
                      )}
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-[var(--kg-radius)] bg-[var(--kg-surface-muted)] text-[var(--kg-text-secondary)]">
                        <BranchIcon className="h-3.5 w-3.5" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-secondary)]">
                        {branch.label}
                      </span>
                    </button>
                    <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[var(--kg-surface-muted)] px-1.5 text-[10px] font-semibold tabular-nums text-[var(--kg-text-muted)]">
                      {branch.leaves.length}
                    </span>
                    <button
                      type="button"
                      title={`${openListLabel}: ${branch.label}`}
                      aria-label={`${openListLabel}: ${branch.label}`}
                      onClick={(event) => handleOpenBranch(branch, event)}
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-[var(--kg-radius)] text-[var(--kg-text-muted)] transition-colors hover:bg-[var(--kg-surface-muted)] hover:text-[var(--kg-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--kg-focus-ring)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>
                  {branch.childLinks.length ? (
                    <div className="flex flex-wrap items-center gap-1 border-t border-[var(--kg-border)] px-2.5 py-1.5">
                      {branch.childLinks.map((link) => (
                        <button
                          key={link.id}
                          type="button"
                          title={`${openListLabel}: ${link.label}`}
                          aria-label={`${openListLabel}: ${link.label}`}
                          onClick={(event) => handleOpenChildLink(link, event)}
                          className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--kg-border)] bg-[var(--kg-surface-muted)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--kg-text-secondary)] transition-colors hover:border-[var(--kg-primary)] hover:text-[var(--kg-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--kg-focus-ring)]"
                        >
                          <Link2 className="h-2.5 w-2.5 shrink-0 opacity-70" aria-hidden />
                          <span className="truncate">{link.label}</span>
                          <span className="tabular-nums text-[var(--kg-text-muted)]">{link.count}</span>
                          <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-70" aria-hidden />
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {expanded ? (
                    <ul className="divide-y divide-[var(--kg-border)] border-t border-[var(--kg-border)]">
                      {branch.leaves.map((leaf) => (
                        <LeafRow key={leaf.id} leaf={leaf} depth={0} onOpen={handleOpenLeaf} />
                      ))}
                    </ul>
                  ) : null}
                </section>
              )
            })}
          </div>
        )}
      </PanelBody>
    </Panel>
  )
}
