import { parseDocument } from 'yaml'

export type WfRecord = {
  model?: string
  statusField?: string
  runField?: string
  start?: string
  done?: string
  fail?: string
  reject?: string
}

export type WfStep = {
  id: string
  type: string
  /** hold only: approval (approved or rejected) or resume. */
  signal?: string
  to?: string
  assignees?: string
  command?: string
  query?: string
  message?: string
  status?: string
  args?: Record<string, unknown>
}

export type Wf = {
  name: string
  trigger: { command: string }
  record?: WfRecord
  steps: WfStep[]
}

export function readWorkflows(spec: string): Wf[] {
  const doc = parseDocument(spec)
  const raw = doc.toJS() as { workflows?: unknown } | null
  if (!raw || !Array.isArray(raw.workflows)) return []
  return raw.workflows.map(normalizeWorkflow)
}

export function writeWorkflows(spec: string, workflows: Wf[]): string {
  const doc = parseDocument(spec)
  doc.set('workflows', workflows.map(compact))
  return String(doc)
}

export function normalizeWorkflow(raw: unknown): Wf {
  const w = (raw ?? {}) as Partial<Wf> & { trigger?: { command?: string }; steps?: unknown[] }
  const record = normalizeRecord((w as { record?: unknown }).record)
  return {
    name: String(w.name ?? ''),
    trigger: { command: String(w.trigger?.command ?? '') },
    record,
    steps: Array.isArray(w.steps) ? w.steps.map(normalizeStep) : [],
  }
}

function normalizeRecord(raw: unknown): WfRecord | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as WfRecord
  const record: WfRecord = {
    model: text(r.model),
    statusField: text(r.statusField),
    runField: text(r.runField),
    start: text(r.start),
    done: text(r.done),
    fail: text(r.fail),
    reject: text(r.reject),
  }
  return Object.values(record).some(Boolean) ? record : undefined
}

function text(value: unknown): string | undefined {
  const s = value == null ? '' : String(value).trim()
  return s || undefined
}

function canonicalStep(type: string, signal?: string): { type: string; signal?: string } {
  switch (type.trim()) {
    case 'notify':
      return { type: 'event' }
    case 'approval':
      return { type: 'hold', signal: 'approval' }
    case 'yield':
      return { type: 'hold', signal: signal?.trim() || 'resume' }
    case 'hold':
      return { type: 'hold', signal: signal?.trim() || 'resume' }
    case 'event':
    case 'command':
    case 'query':
      return { type: type.trim() }
    default:
      return { type: type.trim() || 'event' }
  }
}

function normalizeStep(raw: unknown): WfStep {
  const s = (raw ?? {}) as Partial<WfStep>
  const kind = canonicalStep(String(s.type ?? 'event'), s.signal ? String(s.signal) : undefined)
  return {
    id: String(s.id ?? ''),
    type: kind.type,
    signal: kind.signal,
    to: s.to ? String(s.to) : undefined,
    assignees: s.assignees ? String(s.assignees) : undefined,
    command: s.command ? String(s.command) : undefined,
    query: s.query ? String(s.query) : undefined,
    message: s.message ? String(s.message) : undefined,
    status: s.status ? String(s.status) : undefined,
    args: s.args && typeof s.args === 'object' ? { ...(s.args as Record<string, unknown>) } : undefined,
  }
}

function compact(w: Wf): Wf {
  const record = w.record && Object.values(w.record).some((v) => String(v ?? '').trim())
    ? {
        model: w.record.model?.trim() || undefined,
        statusField: w.record.statusField?.trim() || undefined,
        runField: w.record.runField?.trim() || undefined,
        start: w.record.start?.trim() || undefined,
        done: w.record.done?.trim() || undefined,
        fail: w.record.fail?.trim() || undefined,
        reject: w.record.reject?.trim() || undefined,
      }
    : undefined
  return {
    name: w.name.trim(),
    trigger: { command: w.trigger.command.trim() },
    record,
    steps: w.steps.map((s) => {
      const kind = canonicalStep(s.type, s.signal)
      const step: WfStep = { id: s.id.trim(), type: kind.type }
      if (kind.signal) step.signal = kind.signal
      if (s.to?.trim()) step.to = s.to.trim()
      if (s.assignees?.trim()) step.assignees = s.assignees.trim()
      if (s.command?.trim()) step.command = s.command.trim()
      if (s.query?.trim()) step.query = s.query.trim()
      if (s.message?.trim()) step.message = s.message.trim()
      if (s.status?.trim()) step.status = s.status.trim()
      if (s.args && Object.keys(s.args).length > 0) step.args = s.args
      return step
    }),
  }
}

export function argsText(args?: Record<string, unknown>): string {
  if (!args) return ''
  return Object.entries(args)
    .map(([k, v]) => `${k}: ${v == null ? '' : String(v)}`)
    .join('\n')
}

export function parseArgs(text: string): Record<string, string> | undefined {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const cut = trimmed.indexOf(':')
    if (cut <= 0) continue
    const key = trimmed.slice(0, cut).trim()
    const value = trimmed.slice(cut + 1).trim()
    if (key) out[key] = value
  }
  return Object.keys(out).length ? out : undefined
}
