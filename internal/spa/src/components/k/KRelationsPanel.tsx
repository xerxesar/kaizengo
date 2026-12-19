import { useEffect, useMemo, useState } from 'react'
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel'
import { KTreeView, type TreeNode } from './KTreeView'
import type { ModelRecord, ModelView, RelationGroup } from '@/lib/model-client'
import {
  decodeDomain,
  encodeDomain,
  type Domain,
  type DomainLeaf,
} from './search/types'
import {
  getModelRecord,
  listModelRecordsPage,
  resolveCqrsRef,
} from '@/lib/model-client'
import { getI18n } from '@/lib/i18n-context'
import { humanizeLabel, translateOr } from '@/lib/labels'
import { useScreenRecordOptional } from './k-screen-record'
import { openContextRecord } from '@/lib/open-context-record'
import { fetchAppMenus } from '@/lib/menu-client'
import { activateAppPath, findMenuByView, menuItemHref } from '@/lib/menu-route'
import type { NavClick } from '@/lib/menu-route'

type LeafPayload = {
  app: string
  model: string
  id: string
  group: RelationGroup
}

type Props = {
  app: string
  spec: ModelView
  parentModelRef: string
}

function groupLabel(group: RelationGroup): string {
  const i18n = getI18n()
  const key = group.labelKey?.trim()
  if (key) return translateOr(i18n.t, [key], group.label?.trim() || key)
  if (group.label?.trim()) return group.label.trim()
  return humanizeLabel(group.id)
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

async function loadGroupLeaves(
  group: RelationGroup,
  parentApp: string,
  parentModel: string,
  parentId: string,
  parent: ModelRecord,
): Promise<TreeNode<LeafPayload>[]> {
  const targetApp = group.targetApp?.trim() || parentApp
  const targetModel = group.targetModel?.trim() || ''
  const kind = group.kind?.trim() ?? ''

  if (kind === 'many2one' || kind === 'scalar') {
    const field = group.field?.trim() || group.id
    const raw = parent[field]
    const id = raw == null ? '' : String(raw).trim()
    if (!id || id === '<nil>') return []
    if (!targetModel) return []
    const rec = await getModelRecord(targetApp, targetModel, id, [group.labelField ?? 'title'])
    return [
      {
        id: `${group.id}:${id}`,
        label: recordLabel(rec, group.labelField ?? '', id),
        data: { app: targetApp, model: targetModel, id, group },
      },
    ]
  }

  const domain = applyParentDomain(decodeDomain(group.domain), parentId, parent)
  let listDomain = domain
  if (group.parentLink?.trim()) {
    const linkDomain: Domain = [[group.parentLink, '=', parentId]]
    listDomain = domain.length ? (['&', ...linkDomain, ...domain] as Domain) : linkDomain
  }

  if (!targetModel) return []
  const labelField = group.labelField?.trim() || 'title'
  const fieldSet = new Set(['id', labelField, 'description', 'quantity', 'catalogItemId'])
  const page = await listModelRecordsPage(
    targetApp,
    targetModel,
    [...fieldSet],
    {
      page: 1,
      pageSize: 200,
      domain: encodeDomain(listDomain) || undefined,
      includeCount: false,
    },
    listQueryField(group.listQuery),
  )

  const nestLineProduct = kind === 'one2many' && targetModel === 'purchase_request_line'
  const leaves: TreeNode<LeafPayload>[] = []
  let index = 0
  for (const row of page.items) {
    index++
    const rowId = String(row.id)

    if (nestLineProduct) {
      const lineLabel = lineNodeLabel(row, labelField, index)
      const catRaw = row.catalogItemId
      const catId = catRaw == null ? '' : String(catRaw).trim()
      const children: TreeNode<LeafPayload>[] = []
      if (catId) {
        let productLabel = catId
        try {
          const cat = await getModelRecord('inventory', 'catalog_item', catId, ['name', 'code'])
          productLabel = recordLabel(cat, 'name', catId)
        } catch {
          /* keep id */
        }
        children.push({
          id: `${group.id}:${rowId}:catalog:${catId}`,
          label: productLabel,
          data: {
            app: 'inventory',
            model: 'catalog_item',
            id: catId,
            group,
          },
        })
      }
      leaves.push({
        id: `${group.id}:line:${rowId}`,
        label: lineLabel,
        defaultOpen: true,
        children,
        data: { app: targetApp, model: targetModel, id: rowId, group },
      })
      continue
    }

    let label = recordLabel(row, labelField, rowId)
    if (labelField === 'catalogItemId' && catIdFrom(row)) {
      const catId = catIdFrom(row)!
      try {
        const cat = await getModelRecord('inventory', 'catalog_item', catId, ['name', 'code'])
        label = recordLabel(cat, 'name', label)
      } catch {
        /* keep raw */
      }
    }
    leaves.push({
      id: `${group.id}:${rowId}`,
      label,
      data: { app: targetApp, model: targetModel, id: rowId, group },
    })
  }
  return leaves
}

function openLeaf(payload: LeafPayload, mode: string | null | undefined, event?: NavClick) {
  const open = payload.group.itemOpen?.trim() || 'navigate'
  const resolved = mode === 'list' ? 'list' : open
  if (resolved === 'list' && payload.group.itemList?.trim()) {
    void (async () => {
      const menus = await fetchAppMenus(payload.app)
      const item = findMenuByView(menus, payload.group.itemList!.trim())
      if (item) activateAppPath(menuItemHref(payload.app, item), event)
    })()
    return
  }
  openContextRecord(
    { app: payload.app, model: payload.model, id: payload.id, label: null },
    event,
  )
}

export function KRelationsPanel(props: Props) {
  const screenRecord = useScreenRecordOptional()
  const parentId = screenRecord?.selectedId(props.parentModelRef) ?? ''
  const [parent, setParent] = useState<ModelRecord | null>(null)
  const [nodes, setNodes] = useState<TreeNode<LeafPayload>[]>([])
  const [loading, setLoading] = useState(false)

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
      setParent(null)
      setNodes([])
      return
    }
    let cancelled = false
    setLoading(true)
    const relationFields = groups.map((g) => g.field?.trim()).filter(Boolean) as string[]
    void getModelRecord(parentApp, parentModel, parentId, [
      'id',
      'authorId',
      'workflowRunId',
      'requestId',
      ...relationFields,
    ])
      .then(async (rec) => {
        if (cancelled) return
        setParent(rec)
        const branches: TreeNode<LeafPayload>[] = []
        for (const group of groups) {
          const children = await loadGroupLeaves(group, parentApp, parentModel, parentId, rec)
          branches.push({
            id: group.id,
            label: groupLabel(group),
            defaultOpen: group.defaultOpen ?? true,
            children,
          })
        }
        if (!cancelled) setNodes(branches)
      })
      .catch(() => {
        if (!cancelled) setNodes([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [parentId, parentApp, parentModel, groups, screenRecord?.dataRevision])

  const emptyKey = useMemo(
    () => (parentId ? 'k.relations.empty' : 'k.relations.save_first'),
    [parentId],
  )

  const panelTitle = translateOr(
    getI18n().t,
    [props.spec.labelKey ?? ''],
    props.spec.label ?? 'Related',
  )

  return (
    <Panel className="flex min-h-0 min-w-0 w-full self-stretch">
      <PanelHeader className="py-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-secondary)]">
          {panelTitle}
        </h2>
      </PanelHeader>
      <PanelBody className="min-h-0 flex-1 gap-0 p-0">
        <KTreeView
          className="max-h-[min(70vh,32rem)] overflow-auto px-1 pb-2"
          nodes={nodes}
          loading={loading}
          emptyMessageKey={emptyKey}
          url={false}
          onSelect={(node) => {
            if (!node.data) return
            const mode = node.data.group.openMode?.trim() || 'form'
            openLeaf(node.data, mode)
          }}
        />
      </PanelBody>
    </Panel>
  )
}