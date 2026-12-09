import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { gqlFetch, t, type TreeNode } from '@/lib'
import { definitionDocKey, type DefinitionKind, type DefinitionLeaf } from './definitionKeys'
import { readJobs } from './jobs'
import { readWorkflows } from './spec'

export type AppRow = { app: string; title?: string | null }

export function buildDefinitionTree(
  apps: AppRow[],
  specs: Record<string, string>,
  kind: DefinitionKind,
  overrides?: Record<string, { name: string }[]>,
): TreeNode<DefinitionLeaf>[] {
  const read = kind === 'workflow' ? readWorkflows : readJobs
  const unnamed = kind === 'workflow' ? t('workflow.editor.new') : t('workflow.jobs.unnamed')
  return apps
    .map((row) => {
      const spec = specs[row.app]
      if (spec === undefined) return null
      const items = overrides?.[row.app] ?? read(spec)
      if (!items.length) return null
      return {
        id: `app:${row.app}`,
        label: row.title?.trim() || row.app,
        defaultOpen: false,
        children: items.map((item, index) => {
          const name = item.name ?? ''
          return {
            id: definitionDocKey(row.app, name, index),
            label: name.trim() || unnamed,
            data: { kind, app: row.app, index, name },
          }
        }),
      }
    })
    .filter((node): node is TreeNode<DefinitionLeaf> => node !== null)
}

async function fetchDomainSpec(app: string): Promise<string> {
  const data = await gqlFetch<{ platformDomain: { spec: string } | null }>(
    `query ($app: String!) { platformDomain(app: $app) { spec } }`,
    { app },
  )
  return data.platformDomain?.spec ?? ''
}

export function useDomainSpecs(kind: DefinitionKind) {
  const [apps, setApps] = useState<AppRow[]>([])
  const [specs, setSpecs] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const specsRef = useRef(specs)
  specsRef.current = specs

  const loadApps = useCallback(async () => {
    const data = await gqlFetch<{ platformDomains: AppRow[] }>(`query { platformDomains { app title } }`)
    return data.platformDomains ?? []
  }, [])

  const refreshApp = useCallback(async (app: string) => {
    const spec = await fetchDomainSpec(app)
    setSpecs((prev) => ({ ...prev, [app]: spec }))
    return spec
  }, [])

  const ensureApp = useCallback(
    async (app: string) => {
      if (specsRef.current[app] !== undefined) return specsRef.current[app]
      return refreshApp(app)
    },
    [refreshApp],
  )

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    loadApps()
      .then(async (rows) => {
        if (cancelled) return
        setApps(rows)
        const specsByApp: Record<string, string> = {}
        await Promise.all(
          rows.map(async (row) => {
            try {
              specsByApp[row.app] = await fetchDomainSpec(row.app)
            } catch {
              specsByApp[row.app] = ''
            }
          }),
        )
        if (!cancelled) setSpecs(specsByApp)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [loadApps])

  const treeNodes = useMemo(
    (): TreeNode<DefinitionLeaf>[] =>
      buildDefinitionTree(apps, specs, kind),
    [apps, kind, specs],
  )

  const appTitle = useCallback(
    (app: string) => apps.find((row) => row.app === app)?.title?.trim() || app,
    [apps],
  )

  return {
    apps,
    specs,
    buildTree: (overrides?: Record<string, { name: string }[]>) =>
      buildDefinitionTree(apps, specs, kind, overrides),
    treeNodes,
    loading,
    error,
    setError,
    ensureApp,
    refreshApp,
    appTitle,
  }
}