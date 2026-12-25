/** Notify the shell that assistant-run commands changed persisted data. */

export function messageChangedData(message: unknown): boolean {
  if (!message || typeof message !== 'object') return false
  const parts = (message as { parts?: unknown }).parts
  if (!Array.isArray(parts)) return false

  for (const part of parts) {
    if (!part || typeof part !== 'object') continue
    const record = part as Record<string, unknown>
    const type = typeof record.type === 'string' ? record.type : ''
    if (type !== 'dynamic-tool' && !type.startsWith('tool-')) continue
    if (record.state !== 'output-available') continue
    const output = record.output ?? record.result
    if (!output || typeof output !== 'object' || Array.isArray(output)) continue
    if ((output as { changed?: unknown }).changed === true) return true
  }

  return false
}

export function refreshPageData() {
  window.dispatchEvent(new Event('kaizengo:app-updated'))
  window.dispatchEvent(new Event('kaizengo:inbox-changed'))
}
