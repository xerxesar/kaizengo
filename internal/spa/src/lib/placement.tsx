import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '@/lib/auth-context'
import { recordLabel } from '@/lib/labels'

export type { PlacementSelection } from '@/lib/placement-store'
import {
  getStoredPlacement,
  gqlNoPlacement,
  storePlacement,
  type PlacementSelection,
} from '@/lib/placement-store'

export type PlacementCompany = { id: string; name: string; slug?: string; color?: string | null }
export type PlacementSite = {
  id: string
  name: string
  companyId?: string | null
  type?: string
  address?: string | null
  color?: string | null
}
export type PlacementProject = {
  id: string
  name: string
  companyId?: string | null
  siteIds?: string[]
  code?: string | null
  status?: string | null
  color?: string | null
}

export type PlacementKind = 'company' | 'site' | 'project'

const DEFAULT_PLACEMENT_COLORS: Record<PlacementKind, string> = {
  company: '#2563eb',
  site: '#059669',
  project: '#7c3aed',
}

export const PLACEMENT_COLOR_SWATCHES = [
  '#2563eb',
  '#0891b2',
  '#059669',
  '#65a30d',
  '#ca8a04',
  '#ea580c',
  '#dc2626',
  '#db2777',
  '#7c3aed',
  '#64748b',
] as const

/** Default accent color for one placement kind. */
export function defaultPlacementColor(kind: PlacementKind): string {
  return DEFAULT_PLACEMENT_COLORS[kind]
}

/** Normalize a stored color to a safe CSS hex value, falling back by kind. */
export function placementColor(
  value: string | null | undefined,
  kind: PlacementKind = 'company',
): string {
  const color = String(value ?? '').trim()
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color : defaultPlacementColor(kind)
}

type MembershipRow = { userId?: string; companyId?: string | null; siteId?: string | null; projectId?: string | null }

function filterAccessible<T extends { id: string }>(
  items: T[],
  mine: MembershipRow[],
  key: 'companyId' | 'siteId' | 'projectId',
  unrestricted: boolean,
): T[] {
  if (unrestricted) return items
  if (mine.some((m) => !String(m[key] ?? ''))) return items // org-wide membership row
  const allowed = new Set(mine.map((m) => String(m[key] ?? '')).filter(Boolean))
  return items.filter((i) => allowed.has(i.id))
}

export type PlacementContextValue = {
  ready: boolean
  companies: PlacementCompany[]
  sites: PlacementSite[]
  projects: PlacementProject[]
  selection: PlacementSelection
  setSelection: (sel: PlacementSelection) => void
  /** Re-fetch placement definitions after they are edited. */
  refresh: () => Promise<void>
  /** True when the user has a real choice to make (or nothing saved yet). */
  needsWelcome: boolean
  companyName: (id: string) => string
  siteName: (id: string) => string
  projectName: (id: string) => string
}

export const PlacementContext = createContext<PlacementContextValue | null>(null)

export function PlacementProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [ready, setReady] = useState(false)
  const [companies, setCompanies] = useState<PlacementCompany[]>([])
  const [sites, setSites] = useState<PlacementSite[]>([])
  const [projects, setProjects] = useState<PlacementProject[]>([])
  const [selection, setSel] = useState<PlacementSelection>(() => getStoredPlacement())
  const [hasSaved, setHasSaved] = useState(() => {
    const s = getStoredPlacement()
    return Boolean(s.companyId || s.siteId || s.projectId)
  })

  const load = useCallback(async () => {
    try {
      const [cos, sis, pros, mems] = await Promise.all([
        gqlNoPlacement<{ identityCompanies: PlacementCompany[] }>(
          `query { identityCompanies { id name slug color } }`,
        )
          .then((d) => d.identityCompanies ?? [])
          .catch(() => []),
        gqlNoPlacement<{ identitySites: PlacementSite[] }>(
          `query { identitySites { id name companyId type address color } }`,
        )
          .then((d) => d.identitySites ?? [])
          .catch(() => []),
        gqlNoPlacement<{ identityProjects: PlacementProject[] }>(
          `query { identityProjects { id name companyId siteIds code status color } }`,
        )
          .then((d) => d.identityProjects ?? [])
          .catch(() => []),
        gqlNoPlacement<{ identityMemberships: MembershipRow[] }>(
          `query { identityMemberships { id userId companyId siteId projectId } }`,
        )
          .then((d) => d.identityMemberships ?? [])
          .catch(() => []),
      ])
      const mine = (mems as MembershipRow[]).filter((m) => String(m.userId ?? '') === user.id)
      const unrestricted = Boolean(user.roles?.includes('admin')) || mine.length === 0
      setCompanies(filterAccessible(cos as PlacementCompany[], mine, 'companyId', unrestricted))
      setSites(filterAccessible(sis as PlacementSite[], mine, 'siteId', unrestricted))
      setProjects(filterAccessible(pros as PlacementProject[], mine, 'projectId', unrestricted))
    } catch {
      /* placement stays empty; shell still usable */
    } finally {
      setReady(true)
    }
  }, [user.id, user.roles])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const onAppUpdated = () => {
      void load()
    }
    window.addEventListener('kaizengo:app-updated', onAppUpdated)
    return () => window.removeEventListener('kaizengo:app-updated', onAppUpdated)
  }, [load])

  const setSelection = useCallback((sel: PlacementSelection) => {
    // Cascade: drop site/project that don't belong to the chosen company/project.
    let { companyId, siteId, projectId } = sel
    const proj = projects.find((p) => p.id === projectId)
    if (proj?.companyId && companyId && proj.companyId !== companyId) projectId = ''
    const site = sites.find((s) => s.id === siteId)
    if (site?.companyId && companyId && site.companyId !== companyId) siteId = ''
    const clean = { companyId, siteId, projectId }
    setSel(clean)
    setHasSaved(Boolean(companyId || siteId || projectId))
    storePlacement(clean)
  }, [projects, sites])

  const value = useMemo<PlacementContextValue>(() => {
    const byId = <T extends { id: string }>(list: T[]) => (id: string) => {
      const item = list.find((x) => x.id === id)
      return item ? recordLabel(item as unknown as Record<string, unknown>) : ''
    }
    return {
      ready,
      companies,
      sites,
      projects,
      selection,
      setSelection,
      refresh: load,
      needsWelcome: ready && !hasSaved && (companies.length > 1 || companies.length === 1),
      companyName: byId(companies),
      siteName: byId(sites),
      projectName: byId(projects),
    }
  }, [ready, companies, sites, projects, selection, setSelection, load, hasSaved])

  return <PlacementContext.Provider value={value}>{children}</PlacementContext.Provider>
}

export function usePlacement(): PlacementContextValue {
  const ctx = useContext(PlacementContext)
  if (!ctx) throw new Error('usePlacement() requires <PlacementProvider>')
  return ctx
}
