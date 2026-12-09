import {
  cloneFilterTree,
  domainToFilterTree,
  emptyFilterTree,
  filterTreeIsEmpty,
  filterTreeToDomain,
  countFilterLeaves,
  type FilterGroup,
  type FilterNode,
} from '@/components/k/search/domain-tree'
import { decodeDomain, encodeDomain, type Domain } from '@/components/k/search/types'
import type { WfStep } from './spec'
import { normalizeWorkflowOp } from './workflowConditionOps'

function domainOpToLegacy(op: string): string {
  return normalizeWorkflowOp(op)
}

function legacyOpToDomain(op: string): string {
  return normalizeWorkflowOp(op)
}

function normalizeWorkflowTree(root: FilterGroup): FilterGroup {
  const next = cloneFilterTree(root)
  function walk(node: FilterNode): FilterNode {
    if (node.kind === 'leaf') {
      return { ...node, op: normalizeWorkflowOp(String(node.op)) }
    }
    return { ...node, children: node.children.map(walk) }
  }
  return walk(next) as FilterGroup
}

export function stepCriteriaTree(step: WfStep): FilterGroup {
  const domain = decodeDomain(step.criteria)
  if (domain.length) return normalizeWorkflowTree(domainToFilterTree(domain))
  if (step.field?.trim() && step.op?.trim()) {
    const leaf: Domain = [[step.field.trim(), legacyOpToDomain(step.op.trim()), step.value ?? '']]
    return normalizeWorkflowTree(domainToFilterTree(leaf))
  }
  return emptyFilterTree()
}

export function applyCriteriaToStep(step: WfStep, root: FilterGroup): WfStep {
  if (filterTreeIsEmpty(root)) {
    return { ...step, criteria: undefined, field: undefined, op: undefined, value: undefined }
  }
  const domain = filterTreeToDomain(root)
  const criteria = encodeDomain(domain)
  const leaves = countFilterLeaves(root)
  if (leaves === 1 && root.kind === 'group' && root.children.length === 1 && root.children[0].kind === 'leaf') {
    const leaf = root.children[0]
    return {
      ...step,
      criteria,
      field: leaf.field,
      op: domainOpToLegacy(String(leaf.op)),
      value: leaf.value != null ? String(leaf.value) : '',
    }
  }
  if (leaves === 1 && root.kind === 'leaf') {
    return {
      ...step,
      criteria,
      field: root.field,
      op: domainOpToLegacy(String(root.op)),
      value: root.value != null ? String(root.value) : '',
    }
  }
  return {
    ...step,
    criteria,
    field: step.field || '$.input.',
    op: step.op || 'gte',
    value: step.value ?? '',
  }
}

export function criteriaSummary(step: WfStep, fields: { key: string; label: string }[]): string {
  const tree = stepCriteriaTree(step)
  if (filterTreeIsEmpty(tree)) return '…'
  const n = countFilterLeaves(tree)
  if (n === 1) {
    const domain = decodeDomain(step.criteria)
    if (domain.length) {
      const leaf = domain.find((x) => Array.isArray(x)) as [string, string, unknown] | undefined
      if (leaf) {
        const short = String(leaf[0]).replace(/^\$\.input\./, '')
        return `${short} ${leaf[1]} ${leaf[2] ?? ''}`.trim()
      }
    }
    if (step.field) return `${step.field.replace(/^\$\.input\./, '')} ${step.op} ${step.value ?? ''}`.trim()
  }
  return `${n} rules`
}