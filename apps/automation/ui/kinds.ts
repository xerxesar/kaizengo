import type { WfStep } from './spec'

/** Canvas palette kinds (YAML runner types differ — see defaultStep / actionMode). */
export type PaletteKind = 'action' | 'hold' | 'duty' | 'condition' | 'job' | 'trigger'

export const PALETTE_KINDS: PaletteKind[] = ['action', 'hold', 'duty', 'condition', 'job']

/** Action invokes command, query, or a notification (`type: notify` in YAML). */
export type ActionMode = 'command' | 'query' | 'notify'

export function paletteKind(step: WfStep | { type: string }): PaletteKind {
  switch (step.type) {
    case 'hold':
      return 'hold'
    case 'duty':
      return 'duty'
    case 'condition':
      return 'condition'
    case 'job':
      return 'job'
    default:
      return 'action'
  }
}

/** YAML/runner step type — never persist canvas palette kind `action`. */
export function runnerStepType(step: Partial<WfStep> & { type?: string }): string {
  const t = String(step.type ?? '').trim().toLowerCase()
  if (t === 'event') return 'notify'
  if (t === 'job') return 'job'
  if (t === 'notify' || t === 'hold' || t === 'duty' || t === 'command' || t === 'query' || t === 'condition') {
    return t
  }
  if (step.field?.trim() || step.op?.trim() || step.criteria?.trim()) return 'condition'
  if (step.query?.trim() && !step.command?.trim()) return 'query'
  if (step.to?.trim()) return 'notify'
  if (step.message?.trim() && !step.command?.trim()) return 'notify'
  if (step.command?.trim()) return 'command'
  if (t === 'action' || !t) return 'command'
  return t
}

export function actionMode(step: WfStep): ActionMode {
  const t = runnerStepType(step)
  if (t === 'query') return 'query'
  if (t === 'notify') return 'notify'
  return 'command'
}

export function isActionStep(step: WfStep): boolean {
  return paletteKind(step) === 'action'
}

export function isWaitStep(step: WfStep): boolean {
  return step.type === 'hold'
}

export function isDutyStep(step: WfStep): boolean {
  return step.type === 'duty'
}

export function isJobStep(step: WfStep): boolean {
  return step.type === 'job' || paletteKind(step) === 'job'
}

export function defaultStep(palette: PaletteKind, id: string): WfStep {
  switch (palette) {
    case 'condition':
      return { id, type: 'condition', field: '$.input.', op: 'gte', value: '' }
    case 'hold':
      return { id, type: 'hold', command: '' }
    case 'duty':
      return { id, type: 'duty', name: '', dutyKind: 'approval' }
    case 'job':
      return {
        id,
        type: 'job',
        schedule: '0 9 * * 1-5',
        persist: true,
        to: 'role:admin',
        message: '',
      }
    case 'action':
    default:
      return { id, type: 'command', command: '' }
  }
}

export function applyActionMode(step: WfStep, mode: ActionMode): WfStep {
  const base = { ...step }
  switch (mode) {
    case 'notify':
      return {
        ...base,
        type: 'notify',
        to: step.to ?? 'role:admin',
        message: step.message ?? '',
        command: undefined,
        query: undefined,
      }
    case 'query':
      return {
        ...base,
        type: 'query',
        query: step.query ?? step.command ?? '',
        command: undefined,
        to: undefined,
      }
    case 'command':
    default:
      return {
        ...base,
        type: 'command',
        command: step.command ?? step.query ?? '',
        query: undefined,
        to: undefined,
      }
  }
}