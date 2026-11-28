import type { SearchField } from '@/components/k/search/types'
import type { CatalogOpFull } from './conditionPaths'
import { buildConditionFieldOptions } from './conditionPaths'
import type { Wf } from './spec'

const FIELD_TYPES: Record<string, SearchField['type']> = {
  amount: 'int',
  failReceipt: 'boolean',
  active: 'boolean',
  id: 'string',
  status: 'enum',
}

function inferType(name: string, catalogTypes: Map<string, string>): SearchField['type'] {
  if (catalogTypes.has(name)) return (catalogTypes.get(name) as SearchField['type']) ?? 'string'
  if (FIELD_TYPES[name]) return FIELD_TYPES[name]
  if (name.endsWith('Id') || name === 'id') return 'string'
  if (name.startsWith('is') || name.startsWith('has')) return 'boolean'
  return 'string'
}

function catalogTypes(catalog: CatalogOpFull[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const op of catalog) {
    for (const a of op.args ?? []) {
      const t = (a.type ?? 'string').toLowerCase()
      if (t === 'boolean' || t === 'bool') out.set(a.name, 'boolean')
      else if (t === 'int' || t === 'number' || t === 'float') out.set(a.name, 'int')
      else out.set(a.name, 'string')
    }
  }
  return out
}

/** Search fields for KFilterCriteriaDialog on workflow condition steps. */
export function buildConditionSearchFields(
  workflow: Wf,
  ownerApp: string,
  catalog: CatalogOpFull[],
  stepId?: string,
): SearchField[] {
  const paths = buildConditionFieldOptions(workflow, ownerApp, catalog, stepId)
  const types = catalogTypes(catalog)
  return paths.map((p) => {
    const key = p.value
    const short = key.replace(/^\$\.input\./, '').replace(/^\$\.steps\.[^.]+\./, '')
    const name = short.includes('.') ? short : short
    return {
      key,
      label: p.label === key ? name : p.label,
      type: inferType(name.split('.').pop() ?? name, types),
    }
  })
}