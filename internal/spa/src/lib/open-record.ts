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

/** Read `kgRecord` from the current URL without changing history. */
export function readRecordFromUrl(): Record<string, string> {
  if (typeof window === 'undefined') return {}
  try {
    const parsed = parseRecordParam(new URL(window.location.href).searchParams.get(RECORD_PARAM))
    if (!parsed) return {}
    return { [parsed.modelRef]: parsed.id }
  } catch {
    return {}
  }
}

/** Keep `kgRecord` in the address bar so reloads reopen the same row. */
export function syncRecordInUrl(modelRef: string, id: string): void {
  if (typeof window === 'undefined') return
  try {
    const url = new URL(window.location.href)
    const recordId = id.trim()
    if (!modelRef.trim() || !recordId) {
      url.searchParams.delete(RECORD_PARAM)
    } else {
      url.searchParams.set(RECORD_PARAM, encodeRecordParam(modelRef, recordId))
    }
    const next = url.pathname + url.search + url.hash
    const current = window.location.pathname + window.location.search + window.location.hash
    if (next !== current) {
      history.replaceState(history.state, '', next)
    }
  } catch {
    /* ignore */
  }
}

/** @deprecated prefer {@link readRecordFromUrl} — selection stays in the URL via {@link syncRecordInUrl}. */
export function takeRecordFromUrl(): Record<string, string> {
  return readRecordFromUrl()
}

export type QueuedOpenRecord = {
  modelRef: string
  id: string
  formView?: string
}

export type QueueOpenRecordOptions = {
  /** Dispatch `kaizengo:open-record` for same-screen forms (default true). */
  notify?: boolean
}

/** Remember a record so the next screen's form opens it after navigation. */
export function queueOpenRecord(
  modelRef: string,
  id: string,
  formView?: string,
  options?: QueueOpenRecordOptions,
) {
  const model = modelRef.trim()
  const recordId = id.trim()
  if (!model || !recordId) return
  const view = formView?.trim() || undefined
  const payload: QueuedOpenRecord = { modelRef: model, id: recordId, formView: view }
  try {
    sessionStorage.setItem(KEY, JSON.stringify(payload))
  } catch {
    /* ignore private-mode storage failures */
  }
  if (options?.notify === false) return
  window.dispatchEvent(
    new CustomEvent('kaizengo:open-record', { detail: payload }),
  )
}

/** Drop a queued record after this page has opened it. */
export function clearQueuedRecord() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* ignore private-mode storage failures */
  }
}

function readQueuedOpen(): QueuedOpenRecord | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return null
    sessionStorage.removeItem(KEY)
    const parsed = JSON.parse(raw) as QueuedOpenRecord
    if (!parsed.modelRef?.trim() || !parsed.id?.trim()) return null
    return {
      modelRef: parsed.modelRef.trim(),
      id: parsed.id.trim(),
      formView: parsed.formView?.trim() || undefined,
    }
  } catch {
    return null
  }
}

/** Read and clear a record queued by queueOpenRecord. */
export function takeQueuedRecord(): Record<string, string> {
  const queued = readQueuedOpen()
  if (!queued) return {}
  return { [queued.modelRef]: queued.id }
}

/** Full queued open payload (ids + optional catalog form view). */
export function takeQueuedOpen(): QueuedOpenRecord | null {
  return readQueuedOpen()
}
