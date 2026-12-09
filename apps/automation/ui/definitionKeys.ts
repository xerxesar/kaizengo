export type DefinitionKind = 'workflow' | 'job'

export type DefinitionLeaf = {
  kind: DefinitionKind
  app: string
  index: number
  name: string
}

export function definitionDocKey(app: string, name: string, index: number): string {
  const slug = name.trim() || `__unnamed_${index}`
  return `${app}:${slug}:${index}`
}

export function parseDefinitionDocKey(key: string): { app: string; name: string; index: number } | null {
  const last = key.lastIndexOf(':')
  if (last <= 0) return null
  const index = Number(key.slice(last + 1))
  if (!Number.isFinite(index)) return null
  const rest = key.slice(0, last)
  const first = rest.indexOf(':')
  if (first <= 0) return null
  return {
    app: rest.slice(0, first),
    name: rest.slice(first + 1),
    index,
  }
}

export function tabLabel(appTitle: string | undefined, app: string, name: string): string {
  const item = name.trim() || app
  const appLabel = appTitle?.trim() || app
  return `${appLabel} / ${item}`
}

/** Resolve list index for a tree leaf (stable when indices shift after edits). */
export function resolveDefinitionIndex<T extends { name: string }>(
  items: T[],
  leaf: Pick<DefinitionLeaf, 'index' | 'name'>,
): number {
  if (leaf.index >= 0 && leaf.index < items.length) {
    const at = items[leaf.index]
    const leafName = leaf.name.trim()
    if (at && (!leafName || at.name === leafName)) return leaf.index
  }
  const leafName = leaf.name.trim()
  if (!leafName) return -1
  return items.findIndex((row) => row.name === leafName)
}