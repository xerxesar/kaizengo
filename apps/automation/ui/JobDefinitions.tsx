import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { KAppStatus } from '@/k'
import { gqlFetch, inputClass, t } from '@/lib'
import { applyJobAction, jobAction, jobsYAML, readJobs, type JobAction, type JobDef } from './jobs'

type AppRow = { app: string; title?: string | null }

const ACTIONS: JobAction[] = ['notify', 'command', 'query', 'workflow']

export default function JobDefinitions() {
  const [apps, setApps] = useState<AppRow[]>([])
  const [app, setApp] = useState('')
  const [jobs, setJobs] = useState<JobDef[]>([])
  const [index, setIndex] = useState(0)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const job = jobs[index] ?? null

  const loadApps = useCallback(async () => {
    const data = await gqlFetch<{ platformDomains: AppRow[] }>(`query { platformDomains { app title } }`)
    const rows = data.platformDomains ?? []
    setApps(rows)
    setApp((cur) => cur || rows.find((r) => r.app === 'procure')?.app || rows[0]?.app || '')
  }, [])

  const loadSpec = useCallback(async (name: string) => {
    if (!name) return
    setError('')
    setNote('')
    const data = await gqlFetch<{ platformDomain: { spec: string } | null }>(
      `query ($app: String!) { platformDomain(app: $app) { spec } }`,
      { app: name },
    )
    setJobs(readJobs(data.platformDomain?.spec ?? ''))
    setIndex(0)
  }, [])

  useEffect(() => {
    loadApps().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [loadApps])

  useEffect(() => {
    if (app) loadSpec(app).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [app, loadSpec])

  function patch(next: JobDef) {
    setJobs((list) => list.map((item, i) => (i === index ? next : item)))
  }

  function addJob() {
    const created: JobDef = { name: 'newJob', to: 'role:manager', message: '' }
    setJobs((list) => [...list, created])
    setIndex(jobs.length)
  }

  async function save() {
    setBusy(true)
    setError('')
    setNote('')
    try {
      await gqlFetch(
        `mutation ($app: String!, $jobs: String!) {
          platformSetJobs(app: $app, jobs: $jobs) { changes }
        }`,
        { app, jobs: jobsYAML(jobs) },
      )
      setNote(t('workflow.jobs.saved'))
      await loadSpec(app)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function runNow() {
    if (!job?.name.trim()) return
    setBusy(true)
    setError('')
    setNote('')
    try {
      await gqlFetch(
        `mutation ($app: String!, $name: String!) { jobRun(app: $app, name: $name) { id status } }`,
        { app, name: job.name.trim() },
      )
      setNote(t('workflow.jobs.ran'))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const action = job ? jobAction(job) : 'notify'

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 p-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-48">
          <h1 className="text-base font-semibold text-[var(--kg-text)]">{t('workflow.jobs.definitions')}</h1>
          <p className="text-xs text-[var(--kg-text-muted)]">{t('workflow.jobs.definitions_hint')}</p>
        </div>
        <label className="flex flex-col gap-0.5 text-xs font-medium uppercase tracking-wide text-[var(--kg-text-muted)]">
          {t('workflow.editor.app')}
          <select className={inputClass + ' h-9 min-w-[9rem] text-sm normal-case'} value={app} onChange={(e) => setApp(e.target.value)}>
            {apps.map((row) => (
              <option key={row.app} value={row.app}>
                {row.title || row.app}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-0.5 text-xs font-medium uppercase tracking-wide text-[var(--kg-text-muted)]">
          {t('workflow.jobs.job')}
          <select
            className={inputClass + ' h-9 min-w-[9rem] text-sm normal-case'}
            value={String(index)}
            onChange={(e) => setIndex(Number(e.target.value))}
          >
            {jobs.map((item, i) => (
              <option key={`${item.name}-${i}`} value={i}>
                {item.name || t('workflow.editor.new')}
              </option>
            ))}
          </select>
        </label>
        <Button size="sm" variant="secondary" onClick={addJob}>
          {t('workflow.jobs.add')}
        </Button>
        <Button size="sm" disabled={busy || !app} onClick={() => void save()}>
          {t('workflow.jobs.save')}
        </Button>
        <Button size="sm" variant="secondary" disabled={busy || !job} onClick={() => void runNow()}>
          {t('workflow.jobs.run_now')}
        </Button>
      </div>
      {error ? <p className="text-sm text-[var(--kg-danger)]">{error}</p> : null}
      {note ? <p className="text-sm text-[var(--kg-success)]">{note}</p> : null}
      {job ? (
        <div className="grid max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t('workflow.editor.name')}>
            <Input value={job.name} onChange={(e) => patch({ ...job, name: e.target.value })} />
          </Field>
          <Field label={t('workflow.jobs.schedule')}>
            <Input
              value={job.schedule ?? ''}
              placeholder="0 9 * * 1-5"
              onChange={(e) => patch({ ...job, schedule: e.target.value || undefined })}
            />
          </Field>
          <Field label={t('workflow.jobs.as')}>
            <Input
              value={job.as ?? ''}
              placeholder="role:manager"
              onChange={(e) => patch({ ...job, as: e.target.value || undefined })}
            />
          </Field>
          <Field label={t('workflow.editor.action_mode')}>
            <select
              className={inputClass + ' h-9 text-sm'}
              value={action}
              onChange={(e) => patch(applyJobAction(job, e.target.value as JobAction))}
            >
              {ACTIONS.map((item) => (
                <option key={item} value={item}>
                  {t(`workflow.jobs.action_${item}`)}
                </option>
              ))}
            </select>
          </Field>
          {action === 'notify' ? (
            <>
              <Field label={t('workflow.editor.to')}>
                <Input value={job.to ?? ''} onChange={(e) => patch({ ...job, to: e.target.value })} />
              </Field>
              <Field label={t('workflow.editor.message')} className="sm:col-span-2">
                <Input value={job.message ?? ''} onChange={(e) => patch({ ...job, message: e.target.value })} />
              </Field>
            </>
          ) : (
            <Field label={t(`workflow.jobs.action_${action}`)} className="sm:col-span-2">
              <Input
                value={(action === 'command' ? job.command : action === 'query' ? job.query : job.workflow) ?? ''}
                onChange={(e) =>
                  patch({
                    ...job,
                    command: action === 'command' ? e.target.value : undefined,
                    query: action === 'query' ? e.target.value : undefined,
                    workflow: action === 'workflow' ? e.target.value : undefined,
                  })
                }
              />
            </Field>
          )}
          {job ? (
            <div>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setJobs((list) => list.filter((_, i) => i !== index))
                  setIndex(0)
                }}
              >
                {t('workflow.jobs.delete')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-[var(--kg-text-muted)]">{t('workflow.jobs.empty')}</p>
      )}
      <KAppStatus />
    </div>
  )
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={'flex min-w-0 flex-col gap-1 text-xs text-[var(--kg-text-muted)] ' + (className ?? '')}>
      {label}
      {children}
    </label>
  )
}
