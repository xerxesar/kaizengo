/** Operators for workflow condition Custom criteria (aliases match runtime field/op). */

export type WorkflowDomainOp =
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'eq'
  | 'neq'
  | '='
  | '!='
  | '>'
  | '>='
  | '<'
  | '<='
  | 'ilike'
  | 'like'
  | 'is set'
  | 'is not set'

export function workflowOpsForField(type?: string): WorkflowDomainOp[] {
  const t = (type ?? 'string').toLowerCase()
  if (t === 'bool' || t === 'boolean') {
    return ['eq', 'neq', 'is set', 'is not set']
  }
  if (t === 'enum' || t === 'many2one' || t === 'fk') {
    return ['eq', 'neq', 'is set', 'is not set']
  }
  if (t === 'int' || t === 'number' || t === 'float' || t === 'decimal' || t === 'date' || t === 'datetime') {
    return ['gt', 'gte', 'lt', 'lte', 'eq', 'neq', 'is set', 'is not set']
  }
  return ['gt', 'gte', 'lt', 'lte', 'eq', 'neq', 'ilike', 'is set', 'is not set']
}

/** Map symbol ops from list/search domains to workflow legacy names for the UI. */
export function normalizeWorkflowOp(op: string): string {
  switch (op) {
    case '>':
      return 'gt'
    case '>=':
      return 'gte'
    case '<':
      return 'lt'
    case '<=':
      return 'lte'
    case '=':
      return 'eq'
    case '!=':
      return 'neq'
    default:
      return op
  }
}