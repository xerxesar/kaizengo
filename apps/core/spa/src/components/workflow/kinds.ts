import type { WfStep } from './spec'

/** Canvas palette kinds (YAML runner types differ — see defaultStep / actionMode). */
export type PaletteKind = 'action' | 'hold' | 'condition' | 'trigger'

export const PALETTE_KINDS: PaletteKind[] = ['action', 'hold', 'condition']

/** Action invokes command, query, or a notification (`type: notify` in YAML). */
export type ActionMode = 'command' | 'query' | 'notify'

export function paletteKind(step: WfStep | { type: string }): PaletteKind {
  switch (step.type) {
    case 'hold':
      return 'hold'
    case 'condition':
      return 'condition'
    default:
      return 'action'
  }
}

export function actionMode(step: WfStep): ActionMode {
  if (step.type === 'query') return 'query'
  if (step.type === 'notify') return 'notify'
  return 'command'
}

export function isActionStep(step: WfStep): boolean {
  return paletteKind(step) === 'action'
}

export function isWaitStep(step: WfStep): boolean {
  return step.type === 'hold'
}

export function defaultStep(palette: PaletteKind, id: string): WfStep {
  switch (palette) {
    case 'condition':
      return { id, type: 'condition', field: '$.input.', op: 'gte', value: '' }
    case 'hold':
      return { id, type: 'hold', signal: 'approval', assignees: 'role:manager' }
    case 'action':
    default:
      return { id, type: 'command', command: '' }
  }
}

export function applyActionMode(step: WfStep, mode: ActionMode): WfStep {
  const base = { ...step, assignees: undefined, signal: undefined }
  switch (mode) {
    case 'notify':
      return {
        ...base,
        type: 'notify',
        to: step.to ?? 'role:manager',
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