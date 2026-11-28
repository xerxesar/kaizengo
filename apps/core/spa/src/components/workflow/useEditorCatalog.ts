import { useEffect, useMemo, useState } from 'react'
import type { ComboboxOption } from '@/components/shell/SearchableCombobox'
import { gqlFetch, listModelRecords } from '@/lib'
import { buildConditionSearchFields } from './conditionSearchFields'
import {
  buildConditionFieldOptions,
  type CatalogOpFull,
} from './conditionPaths'
import type { Wf } from './spec'

type CatalogOp = CatalogOpFull

export function useEditorCatalog(ownerApp: string, workflow?: Wf | null, conditionStepId?: string) {
  const [roles, setRoles] = useState<ComboboxOption[]>([])
  const [users, setUsers] = useState<ComboboxOption[]>([])
  const [commands, setCommands] = useState<ComboboxOption[]>([])
  const [queries, setQueries] = useState<ComboboxOption[]>([])
  const [catalogOps, setCatalogOps] = useState<CatalogOpFull[]>([])
  const [loading, setLoading] = useState(false)

  const conditionFields = useMemo(() => {
    if (!workflow) return []
    return buildConditionFieldOptions(workflow, ownerApp, catalogOps, conditionStepId)
  }, [workflow, ownerApp, catalogOps, conditionStepId])

  const conditionSearchFields = useMemo(() => {
    if (!workflow) return []
    return buildConditionSearchFields(workflow, ownerApp, catalogOps, conditionStepId)
  }, [workflow, ownerApp, catalogOps, conditionStepId])

  useEffect(() => {
    if (!ownerApp) return
    let cancelled = false
    setLoading(true)
    ;(async () => {
      try {
        const [roleRows, userRows, catalogData] = await Promise.all([
          listModelRecords('permissions', 'role', ['name', 'label', 'active']).catch(() => []),
          listModelRecords('identity', 'user', ['name', 'email', 'id']).catch(() => []),
          gqlFetch<{ platformCatalog: CatalogOp[] }>(
            `query ($app: String!) {
              platformCatalog(app: $app) {
                app kind name
                returnFields
                args { name type required }
              }
            }`,
            { app: ownerApp },
          ),
        ])
        if (cancelled) return
        setCatalogOps(catalogData.platformCatalog ?? [])
        setRoles(
          roleRows
            .filter((r) => r.active !== false)
            .map((r) => ({
              value: String(r.name ?? ''),
              label: String(r.label ?? r.name ?? ''),
            }))
            .filter((r) => r.value),
        )
        setUsers(
          userRows
            .map((u) => ({
              value: String(u.id ?? ''),
              label: [u.name, u.email].filter(Boolean).join(' · ') || String(u.id),
            }))
            .filter((u) => u.value),
        )
        const catalog = catalogData.platformCatalog ?? []
        const mapOp = (op: CatalogOp) => {
          const ref = op.app === ownerApp ? op.name : `${op.app}.${op.name}`
          return { value: ref, label: `${op.app} · ${op.name}` }
        }
        setCommands(catalog.filter((op) => op.kind === 'command').map(mapOp))
        setQueries(catalog.filter((op) => op.kind === 'query').map(mapOp))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [ownerApp])

  return { roles, users, commands, queries, conditionFields, conditionSearchFields, loading }
}