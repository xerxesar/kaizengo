import { Document, parseDocument } from 'yaml'
import { runnerStepType } from './kinds'

export type WfRecord = {
  model?: string
  statusField?: string
  runField?: string
  start?: string
  done?: string
  fail?: string
  reject?: string
}

export type WfEdge = {
  from: string
  to: string
  when?: 'yes' | 'no' | ''
}

export type WfLayout = Record<string, { x: number; y: number }>

export type WfFlow = {
  edges?: WfEdge[]
  layout?: WfLayout
}

export type WfStep = {
  id: string
  /** Canvas label; `id` stays the stable graph key. */
  title?: string
  type: string
  signal?: string
  to?: string
  assignees?: string
  command?: string
  query?: string
  message?: string
  status?: string
  args?: Record<string, unknown>
  field?: string
  op?: string
  value?: string
  /** JSON-encoded polish domain (Custom criteria). */
  criteria?: string
  join?: 'all' | 'any'
  job?: string
  schedule?: string
  workflow?: string
  as?: string
  persist?: boolean
}

export type WfTrigger = {
  command?: string
  schedule?: string
  as?: string
}

export type Wf = {
  name: string
  trigger: WfTrigger
  record?: WfRecord
  flow?: WfFlow
  steps: WfStep[]
}

export const TRIGGER_ID = 'trigger'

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

/** YAML sequence of workflows only, for platformSetWorkflows. */
export function workflowsYAML(workflows: Wf[]): string {
  return String(new Document(workflows.map(compact)))
}

export function normalizeWorkflow(raw: unknown): Wf {
  const w = (raw ?? {}) as Partial<Wf> & { trigger?: WfTrigger; steps?: unknown[] }
  const record = normalizeRecord((w as { record?: unknown }).record)
  const flow = normalizeFlow((w as { flow?: unknown }).flow)
  return {
    name: String(w.name ?? ''),
    trigger: {
      command: text(w.trigger?.command),
      schedule: text(w.trigger?.schedule),
      as: text(w.trigger?.as),
    },
    record,
    flow,
    steps: Array.isArray(w.steps) ? w.steps.map(normalizeStep) : [],
  }
}

function normalizeFlow(raw: unknown): WfFlow | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const f = raw as WfFlow
  const edges = Array.isArray(f.edges)
    ? f.edges.map((e) => ({
        from: String((e as WfEdge).from ?? ''),
        to: String((e as WfEdge).to ?? ''),
        when: normalizeWhen((e as WfEdge).when),
      }))
    : undefined
  const layout = f.layout && typeof f.layout === 'object' ? { ...f.layout } : undefined
  if (!edges?.length && !layout) return undefined
  return { edges, layout }
}

function normalizeWhen(w: unknown): 'yes' | 'no' | '' {
  const s = String(w ?? '').toLowerCase()
  if (s === 'yes' || s === 'no') return s
  return ''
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

function normalizeCriteriaRaw(raw: unknown): string | undefined {
  if (raw == null) return undefined
  if (typeof raw === 'string') {
    const s = raw.trim()
    if (!s || s === 'null' || s === '[]') return undefined
    return s
  }
  if (Array.isArray(raw)) {
    if (!raw.length) return undefined
    return JSON.stringify(raw)
  }
  return JSON.stringify(raw)
}

function criteriaForYaml(raw: string | undefined): unknown | undefined {
  if (!raw?.trim()) return undefined
  try {
    const parsed = JSON.parse(raw.trim()) as unknown
    if (parsed == null) return undefined
    if (Array.isArray(parsed) && !parsed.length) return undefined
    return parsed
  } catch {
    return raw.trim()
  }
}

function canonicalStep(type: string, signal?: string): { type: string; signal?: string } {
  const name = type.trim()
  if (name === 'hold') return { type: 'hold', signal: signal?.trim() || 'resume' }
  if (name === 'job') return { type: 'job', signal: signal?.trim() || undefined }
  return { type: name }
}

function normalizeStep(raw: unknown): WfStep {
  const s = (raw ?? {}) as Partial<WfStep>
  const kind = canonicalStep(
    runnerStepType(s),
    s.signal ? String(s.signal) : undefined,
  )
  const join = String(s.join ?? '').toLowerCase()
  return {
    id: String(s.id ?? ''),
    title: s.title ? String(s.title) : undefined,
    type: kind.type,
    signal: kind.signal,
    to: s.to ? String(s.to) : undefined,
    assignees: s.assignees ? String(s.assignees) : undefined,
    command: s.command ? String(s.command) : undefined,
    query: s.query ? String(s.query) : undefined,
    message: s.message ? String(s.message) : undefined,
    status: s.status ? String(s.status) : undefined,
    args: s.args && typeof s.args === 'object' ? { ...(s.args as Record<string, unknown>) } : undefined,
    field: s.field ? String(s.field) : undefined,
    op: s.op ? String(s.op) : undefined,
    value: s.value != null ? String(s.value) : undefined,
    criteria: normalizeCriteriaRaw(s.criteria),
    join: join === 'any' ? 'any' : join === 'all' ? 'all' : undefined,
    job: text(s.job),
    schedule: text(s.schedule),
    workflow: text(s.workflow),
    as: text(s.as),
    persist: s.persist ? true : undefined,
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
  const flow = compactFlow(w)
  const schedule = w.trigger.schedule?.trim()
  const trigger: WfTrigger = schedule
    ? { schedule, as: w.trigger.as?.trim() || undefined }
    : { command: w.trigger.command?.trim() || '' }
  return {
    name: w.name.trim(),
    trigger,
    record,
    flow,
    steps: w.steps.map((s) => {
      const kind = canonicalStep(runnerStepType(s), s.signal)
      const step: WfStep = { id: s.id.trim(), type: kind.type }
      if (s.title?.trim()) step.title = s.title.trim()
      if (kind.signal) step.signal = kind.signal
      const namedJob = s.job?.trim()
      if (!namedJob) {
        if (s.to?.trim()) step.to = s.to.trim()
        if (s.command?.trim()) step.command = s.command.trim()
        if (s.query?.trim()) step.query = s.query.trim()
        if (s.message?.trim()) step.message = s.message.trim()
        if (s.workflow?.trim()) step.workflow = s.workflow.trim()
      }
      if (s.assignees?.trim()) step.assignees = s.assignees.trim()
      if (s.status?.trim()) step.status = s.status.trim()
      if (s.args && Object.keys(s.args).length > 0) step.args = s.args
      if (s.field?.trim()) step.field = s.field.trim()
      if (s.op?.trim()) step.op = s.op.trim()
      if (s.value?.trim()) step.value = s.value.trim()
      const criteria = criteriaForYaml(s.criteria)
      if (criteria !== undefined) step.criteria = criteria
      if (s.join === 'any') step.join = 'any'
      if (namedJob) step.job = namedJob
      if (s.schedule?.trim()) step.schedule = s.schedule.trim()
      if (s.as?.trim()) step.as = s.as.trim()
      if (s.persist) step.persist = true
      return step
    }),
  }
}

function compactFlow(w: Wf): WfFlow | undefined {
  const edges = w.flow?.edges?.filter((e) => e.from && e.to)
  const layout = w.flow?.layout
  const hasCustom = (edges?.length ?? 0) > 0 || (layout && Object.keys(layout).length > 0)
  if (!hasCustom) return undefined
  return {
    edges: edges?.map((e) => {
      const edge: WfEdge = { from: e.from, to: e.to }
      if (e.when === 'yes' || e.when === 'no') edge.when = e.when
      return edge
    }),
    layout,
  }
}

/** Default linear edges when flow is not stored in the spec. */
export function resolvedEdges(w: Wf): WfEdge[] {
  if (w.flow?.edges?.length) return w.flow.edges
  if (w.steps.length === 0) return []
  const edges: WfEdge[] = [{ from: TRIGGER_ID, to: w.steps[0].id }]
  for (let i = 1; i < w.steps.length; i++) {
    edges.push({ from: w.steps[i - 1].id, to: w.steps[i].id })
  }
  return edges
}

export function incomingCount(w: Wf, stepId: string): number {
  return resolvedEdges(w).filter((e) => e.to === stepId).length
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