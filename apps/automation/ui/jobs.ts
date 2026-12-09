import { Document, parseDocument } from 'yaml'

export type JobDef = {
  name: string
  schedule?: string
  as?: string
  command?: string
  query?: string
  workflow?: string
  to?: string
  message?: string
  level?: string
  sendMail?: boolean
}

export type JobAction = 'command' | 'query' | 'workflow' | 'notify'

export function readJobs(spec: string): JobDef[] {
  const text = spec.trim()
  if (!text) return []
  try {
    const doc = parseDocument(text)
    const raw = doc.toJS() as { jobs?: unknown } | null
    if (!raw || !Array.isArray(raw.jobs)) return []
    return raw.jobs.map(normalizeJob)
  } catch {
    return []
  }
}

export function jobsYAML(jobs: JobDef[]): string {
  return String(new Document(jobs.map(compactJob)))
}

export function jobAction(job: JobDef): JobAction {
  if (job.command?.trim()) return 'command'
  if (job.query?.trim()) return 'query'
  if (job.workflow?.trim()) return 'workflow'
  return 'notify'
}

export function applyJobAction(job: JobDef, action: JobAction): JobDef {
  const base: JobDef = { name: job.name, schedule: job.schedule, as: job.as }
  switch (action) {
    case 'command':
      return { ...base, command: job.command ?? '' }
    case 'query':
      return { ...base, query: job.query ?? '' }
    case 'workflow':
      return { ...base, workflow: job.workflow ?? '', as: job.as || 'role:admin' }
    default:
      return {
        ...base,
        to: job.to || 'role:admin',
        message: job.message ?? '',
        level: job.level?.trim() || 'normal',
        sendMail: job.sendMail,
      }
  }
}

function normalizeJob(raw: unknown): JobDef {
  const j = (raw ?? {}) as Partial<JobDef>
  return {
    name: String(j.name ?? ''),
    schedule: text(j.schedule),
    as: text(j.as),
    command: text(j.command),
    query: text(j.query),
    workflow: text(j.workflow),
    to: text(j.to),
    message: text(j.message),
    level: text(j.level),
    sendMail: Boolean((j as { sendMail?: boolean }).sendMail),
  }
}

function compactJob(job: JobDef): JobDef {
  const out: JobDef = { name: job.name.trim() }
  if (job.schedule?.trim()) out.schedule = job.schedule.trim()
  if (job.as?.trim()) out.as = job.as.trim()
  if (job.command?.trim()) out.command = job.command.trim()
  if (job.query?.trim()) out.query = job.query.trim()
  if (job.workflow?.trim()) out.workflow = job.workflow.trim()
  if (job.to?.trim()) out.to = job.to.trim()
  if (job.message?.trim()) out.message = job.message.trim()
  if (job.level?.trim() && job.level.trim() !== 'normal') out.level = job.level.trim()
  if (job.sendMail) out.sendMail = true
  return out
}

function text(v: unknown): string | undefined {
  const s = String(v ?? '').trim()
  return s || undefined
}
