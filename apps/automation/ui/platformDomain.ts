import { gqlFetch } from '@/lib'
import type { JobDef } from './jobs'
import { jobsYAML } from './jobs'
import type { Wf } from './spec'
import { workflowsYAML } from './spec'

export type DomainApplyResult = {
  migrateRequired: boolean
  changes: string[]
  migrateHints: { hint: string }[]
}

export async function applyWorkflows(app: string, workflows: Wf[]): Promise<DomainApplyResult> {
  const data = await gqlFetch<{ platformSetWorkflows: DomainApplyResult }>(
    `mutation ($app: String!, $workflows: String!) {
      platformSetWorkflows(app: $app, workflows: $workflows) {
        migrateRequired
        changes
        migrateHints { hint }
      }
    }`,
    { app, workflows: workflowsYAML(workflows) },
  )
  const res = data.platformSetWorkflows
  if (res.migrateRequired) {
    const why = res.migrateHints.map((h) => h.hint).filter(Boolean).join(' ')
    throw new Error(why || 'workflow save failed')
  }
  return res
}

export async function applyJobs(app: string, jobs: JobDef[]): Promise<{ changes: string[] }> {
  const data = await gqlFetch<{ platformSetJobs: { changes: string[] } }>(
    `mutation ($app: String!, $jobs: String!) {
      platformSetJobs(app: $app, jobs: $jobs) { changes }
    }`,
    { app, jobs: jobsYAML(jobs) },
  )
  return data.platformSetJobs
}