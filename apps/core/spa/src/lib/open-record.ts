const KEY = 'kaizengo:open-record'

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
