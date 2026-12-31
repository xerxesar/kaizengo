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
  input?: 'run' | 'release' | ''
  /** Per-segment orthogonal offsets [along1, cross, along2]. Editor-only. */
  offsets?: [number, number, number]
  /** @deprecated mapped to offsets when the edge is drawn */
  bend?: { x: number; y: number }
}

/** Clockwise quarter-turns of connection handles around a node (0 = inbound top, outbound bottom). */
export type PortTurn = 0 | 1 | 2 | 3
export type WfLayoutPoint = { x: number; y: number; w?: number; h?: number; r?: PortTurn; f?: boolean }
export type WfLayout = Record<string, WfLayoutPoint>

export function normalizePortTurn(raw: unknown): PortTurn {
  const n = Number(raw)
  if (!Number.isFinite(n)) return 0
  return (((Math.round(n) % 4) + 4) % 4) as PortTurn
}

export type WfFlow = {
  edges?: WfEdge[]
  layout?: WfLayout
}

export type WfDutyEscalation = {
  afterMinutes?: number
  repeatMinutes?: number
  max?: number
  to?: string
  level?: string
}

export type WfDutyAction = {
  action?: string
  to?: string
  message?: string
  level?: string
  sendMail?: boolean
  workflow?: string
}

export type WfStep = {
  id: string
  /** Canvas label; `id` stays the stable graph key. */
  title?: string
  type: string
  to?: string
  command?: string
  query?: string
  message?: string
  /** Inbox severity: critical, warning, normal, or info. */
  level?: string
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
  sendMail?: boolean
  duty?: string
  name?: string
  dutyKind?: string
  escalation?: WfDutyEscalation
  onRequest?: WfDutyAction[]
  onEscalate?: WfDutyAction[]
  onApprove?: WfDutyAction[]
  onReject?: WfDutyAction[]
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
  const text = spec.trim()
  if (!text) return []
  try {
    const doc = parseDocument(text)
    const raw = doc.toJS() as { workflows?: unknown } | null
    if (!raw || !Array.isArray(raw.workflows)) return []
    return raw.workflows.map(normalizeWorkflow)
  } catch {
    return []
  }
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
        input: normalizeJobInput((e as WfEdge).input),
        offsets: normalizeOffsets((e as WfEdge).offsets),
        bend: normalizeBend((e as WfEdge).bend),
      }))
    : undefined
  const layout = f.layout && typeof f.layout === 'object' ? normalizeLayout(f.layout as Record<string, unknown>) : undefined
  if (!edges?.length && !layout) return undefined
  return { edges, layout }
}

function normalizeLayout(raw: Record<string, unknown>): WfLayout | undefined {
  const out: WfLayout = {}
  for (const [id, value] of Object.entries(raw)) {
    if (!value || typeof value !== 'object') continue
    const o = value as { x?: unknown; y?: unknown; w?: unknown; h?: unknown; r?: unknown; f?: unknown }
    const x = Number(o.x)
    const y = Number(o.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    const point: WfLayoutPoint = { x, y }
    const w = Number(o.w)
    const h = Number(o.h)
    if (w > 0) point.w = w
    if (h > 0) point.h = h
    const r = normalizePortTurn(o.r)
    if (r) point.r = r
    if (o.f === true || o.f === 1 || o.f === 'true') point.f = true
    out[id] = point
  }
  return Object.keys(out).length ? out : undefined
}

function normalizeBend(raw: unknown): { x: number; y: number } | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as { x?: unknown; y?: unknown }
  const x = Number(o.x)
  const y = Number(o.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined
  return { x, y }
}

function normalizeOffsets(raw: unknown): [number, number, number] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const out: [number, number, number] = [0, 0, 0]
  for (let i = 0; i < 3; i++) {
    const n = Number(raw[i])
    out[i] = Number.isFinite(n) ? n : 0
  }
  if (out[0] === 0 && out[1] === 0 && out[2] === 0) return undefined
  return out
}

function normalizeJobInput(w: unknown): 'run' | 'release' | '' {
  const s = String(w ?? '').toLowerCase()
  if (s === 'run' || s === 'release') return s
  return ''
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

function canonicalStep(type: string): { type: string } {
  return { type: type.trim() }
}

function normalizeDutyEscalation(raw: unknown): WfDutyEscalation | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const e = raw as Record<string, unknown>
  const out: WfDutyEscalation = {}
  for (const key of ['afterMinutes', 'repeatMinutes', 'max'] as const) {
    const n = Number(e[key])
    if (Number.isFinite(n) && n > 0) out[key] = n
  }
  const to = text(e.to)
  if (to) out.to = to
  const level = text(e.level)
  if (level) out.level = level
  return Object.keys(out).length ? out : undefined
}

function normalizeDutyActions(raw: unknown): WfDutyAction[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: WfDutyAction[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const a = item as Record<string, unknown>
    const action: WfDutyAction = {}
    const kind = text(a.action)
    if (kind) action.action = kind
    const to = text(a.to)
    if (to) action.to = to
    const message = text(a.message)
    if (message) action.message = message
    const level = text(a.level)
    if (level) action.level = level
    if (a.sendMail === true) action.sendMail = true
    const workflow = text(a.workflow)
    if (workflow) action.workflow = workflow
    if (Object.keys(action).length) out.push(action)
  }
  return out.length ? out : undefined
}

function normalizeStep(raw: unknown): WfStep {
  const s = (raw ?? {}) as Partial<WfStep> & { signal?: string; assignees?: string }
  const kind = canonicalStep(runnerStepType(s))
  const join = String(s.join ?? '').toLowerCase()
  return {
    id: String(s.id ?? ''),
    title: s.title ? String(s.title) : undefined,
    type: kind.type,
    to: s.to ? String(s.to) : undefined,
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
    sendMail: s.sendMail ? true : undefined,
    duty: text(s.duty),
    name: text(s.name),
    dutyKind: text(s.dutyKind),
    escalation: normalizeDutyEscalation(s.escalation),
    onRequest: normalizeDutyActions(s.onRequest),
    onEscalate: normalizeDutyActions(s.onEscalate),
    onApprove: normalizeDutyActions(s.onApprove),
    onReject: normalizeDutyActions(s.onReject),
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
      const kind = canonicalStep(runnerStepType(s))
      const step: WfStep = { id: s.id.trim(), type: kind.type }
      if (s.title?.trim()) step.title = s.title.trim()
      const namedJob = s.job?.trim()
      if (!namedJob) {
        if (s.to?.trim()) step.to = s.to.trim()
        if (s.command?.trim()) step.command = s.command.trim()
        if (s.query?.trim()) step.query = s.query.trim()
        if (s.message?.trim()) step.message = s.message.trim()
        if (s.workflow?.trim()) step.workflow = s.workflow.trim()
      }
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
      if (s.sendMail) step.sendMail = true
      if (s.duty?.trim()) {
        // Named duty definition carries kind/escalation/triggers; inline
        // config alongside a reference fails server validation.
        step.duty = s.duty.trim()
      } else {
        if (s.name?.trim()) step.name = s.name.trim()
        if (s.dutyKind?.trim()) step.dutyKind = s.dutyKind.trim()
        if (s.escalation && Object.keys(s.escalation).length) step.escalation = s.escalation
        if (s.onRequest?.length) step.onRequest = s.onRequest
        if (s.onEscalate?.length) step.onEscalate = s.onEscalate
        if (s.onApprove?.length) step.onApprove = s.onApprove
        if (s.onReject?.length) step.onReject = s.onReject
      }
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
      if (e.input === 'run' || e.input === 'release') edge.input = e.input
      if (e.offsets && e.offsets.some((n) => n !== 0)) edge.offsets = e.offsets
      else if (e.bend) edge.bend = { x: e.bend.x, y: e.bend.y }
      return edge
    }),
    layout: compactLayout(layout),
  }
}

function compactLayout(layout?: WfLayout): WfLayout | undefined {
  if (!layout) return undefined
  const out: WfLayout = {}
  for (const [id, point] of Object.entries(layout)) {
    const next: WfLayoutPoint = { x: point.x, y: point.y }
    if (point.w && point.w > 0) next.w = point.w
    if (point.h && point.h > 0) next.h = point.h
    const r = normalizePortTurn(point.r)
    if (r) next.r = r
    if (point.f) next.f = true
    out[id] = next
  }
  return Object.keys(out).length ? out : undefined
}

/** Default linear edges when flow is not stored in the spec. */
export function resolvedEdges(w: Wf): WfEdge[] {
  if (w.flow?.edges?.length) return w.flow.edges
  if (w.steps.length === 0) return []
  const edge = (from: string, to: string): WfEdge => {
    const e: WfEdge = { from, to }
    if (w.steps.find((s) => s.id === to)?.type === 'job') e.input = 'run'
    return e
  }
  const edges: WfEdge[] = [edge(TRIGGER_ID, w.steps[0].id)]
  for (let i = 1; i < w.steps.length; i++) {
    edges.push(edge(w.steps[i - 1].id, w.steps[i].id))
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