export type PlacementSelection = { companyId: string; siteId: string; projectId: string }

const STORAGE_KEY = 'kg.placement'

export function getStoredPlacement(): PlacementSelection {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { companyId: '', siteId: '', projectId: '' }
    const p = JSON.parse(raw)
    return { companyId: String(p.companyId ?? ''), siteId: String(p.siteId ?? ''), projectId: String(p.projectId ?? '') }
  } catch {
    return { companyId: '', siteId: '', projectId: '' }
  }
}

export function storePlacement(sel: PlacementSelection) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sel))
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event('kaizengo:placement'))
}

/** Headers model-client sends so creates stamp the active placement. */
export function placementHeaders(): Record<string, string> {
  const sel = getStoredPlacement()
  const headers: Record<string, string> = {}
  if (sel.companyId) headers['X-Kaizengo-Company-Id'] = sel.companyId
  if (sel.projectId) headers['X-Kaizengo-Project-Id'] = sel.projectId
  if (sel.siteId) headers['X-Kaizengo-Site-Id'] = sel.siteId
  return headers
}

/** GraphQL call that bypasses the active placement filter (e.g. placement definitions). */
export async function gqlNoPlacement<T>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const res = await fetch('/graphql', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-Kaizengo-Placement-Ignore': '1' },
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
  return body.data as T
}
