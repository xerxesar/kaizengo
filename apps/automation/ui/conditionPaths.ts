import type { ComboboxOption } from '@/components/shell/SearchableCombobox'
import type { Wf, WfStep } from './spec'

export type CatalogOpFull = {
  app: string
  kind: string
  name: string
  args?: { name: string }[]
  returnFields?: string[]
}

function findOp(catalog: CatalogOpFull[], ref: string, ownerApp: string, kind?: string): CatalogOpFull | undefined {
  const t = ref.trim()
  if (!t) return undefined
  let app = ownerApp
  let name = t
  if (t.includes('.')) {
    const cut = t.indexOf('.')
    app = t.slice(0, cut)
    name = t.slice(cut + 1)
  }
  return catalog.find((o) => o.app === app && o.name === name && (!kind || o.kind === kind))
}

function fieldNames(op: CatalogOpFull | undefined): string[] {
  if (!op) return []
  const set = new Set<string>()
  for (const f of op.returnFields ?? []) {
    if (f) set.add(f)
  }
  for (const a of op.args ?? []) {
    if (a.name) set.add(a.name)
  }
  set.add('id')
  return [...set].sort()
}

function pathOptions(prefix: string, fields: string[]): ComboboxOption[] {
  return fields.map((f) => {
    const value = `${prefix}.${f}`
    return { value, label: value }
  })
}

function stepOpRef(step: WfStep, ownerApp: string): string | undefined {
  if (step.type === 'query') return step.query?.trim()
  if (step.type === 'command') return step.command?.trim()
  return undefined
}

/** Suggested $.input / $.steps paths for condition field autocomplete. */
export function buildConditionFieldOptions(
  workflow: Wf,
  ownerApp: string,
  catalog: CatalogOpFull[],
  stepId?: string,
): ComboboxOption[] {
  const seen = new Set<string>()
  const out: ComboboxOption[] = []

  function add(opts: ComboboxOption[]) {
    for (const o of opts) {
      if (seen.has(o.value)) continue
      seen.add(o.value)
      out.push(o)
    }
  }

  const trigger = workflow.trigger.command?.trim() ?? ''
  const triggerOp = findOp(catalog, trigger, ownerApp, 'command')
  add(pathOptions('$.input', fieldNames(triggerOp)))

  for (const step of workflow.steps) {
    if (step.id === stepId) continue
    if (step.type === 'condition') {
      add([{ value: `$.steps.${step.id}.result`, label: `$.steps.${step.id}.result` }])
      continue
    }
    const ref = stepOpRef(step, ownerApp)
    if (!ref) continue
    const kind = step.type === 'query' ? 'query' : 'command'
    const op = findOp(catalog, ref, ownerApp, kind)
    add(pathOptions(`$.steps.${step.id}`, fieldNames(op)))
  }

  return out
}