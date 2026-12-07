const KEY = 'kaizengo:open-record'

/** Search param so a new tab can open the same record (sessionStorage is per-tab). */
export const RECORD_PARAM = 'kgRecord'

export function encodeRecordParam(modelRef: string, id: string): string {
  return `${modelRef.trim()}:${id.trim()}`
}

export function parseRecordParam(raw: string | null | undefined): { modelRef: string; id: string } | null {
  const value = raw?.trim() ?? ''
  const split = value.indexOf(':')
  if (split <= 0) return null
  const modelRef = value.slice(0, split).trim()
  const id = value.slice(split + 1).trim()
  if (!modelRef || !id) return null
  return { modelRef, id }
}

/** Append `kgRecord` to an in-app path. */
export function withRecordParam(path: string, modelRef: string, id: string): string {
  const encoded = encodeRecordParam(modelRef, id)
  if (!modelRef.trim() || !id.trim()) return path
  const hash = path.indexOf('#')
  const before = hash >= 0 ? path.slice(0, hash) : path
  const after = hash >= 0 ? path.slice(hash) : ''
  const join = before.includes('?') ? '&' : '?'
  return `${before}${join}${RECORD_PARAM}=${encodeURIComponent(encoded)}${after}`
}

/** Read and strip `kgRecord` from the current URL. */
export function takeRecordFromUrl(): Record<string, string> {
  if (typeof window === 'undefined') return {}
  try {
    const url = new URL(window.location.href)
    const parsed = parseRecordParam(url.searchParams.get(RECORD_PARAM))
    if (!parsed) return {}
    url.searchParams.delete(RECORD_PARAM)
    const next = url.pathname + url.search + url.hash
    history.replaceState(history.state, '', next)
    return { [parsed.modelRef]: parsed.id }
  } catch {
    return {}
  }
}

/** Remember a record so the next screen's form opens it after navigation. */
export function queueOpenRecord(modelRef: string, id: string) {
  const model = modelRef.trim()
  const recordId = id.trim()
  if (!model || !recordId) return
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ modelRef: model, id: recordId }))
  } catch {
    /* ignore private-mode storage failures */
  }
  window.dispatchEvent(new CustomEvent('kaizengo:open-record', { detail: { modelRef: model, id: recordId } }))
}

/** Drop a queued record after this page has opened it. */
export function clearQueuedRecord() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* ignore private-mode storage failures */
  }
}

/** Read and clear a record queued by queueOpenRecord. */
export function takeQueuedRecord(): Record<string, string> {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return {}
    sessionStorage.removeItem(KEY)
    const parsed = JSON.parse(raw) as { modelRef?: string; id?: string }
    if (!parsed.modelRef || !parsed.id) return {}
    return { [parsed.modelRef]: parsed.id }
  } catch {
    return {}
  }
}
