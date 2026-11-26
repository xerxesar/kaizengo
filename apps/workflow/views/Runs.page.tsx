import { useCallback, useEffect, useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { KAppStatus } from '@/k'
import { gqlFetch, t } from '@/lib'

type RunRow = {
  id: string
  app: string
  workflow: string
  status: string
  error?: string | null
  canApprove?: boolean | null
  steps?: Array<{ id: string; key: string; type: string; signal?: string | null; status: string; error?: string | null }> | null
}

function waitingSignal(run: RunRow): string {
  const step = (run.steps ?? []).find((item) => item.status === 'waiting')
  return step?.signal || 'resume'
}

type Note = {
  id: string
  runId: string
  stepKey?: string | null
  kind: string
  audience?: string | null
  message: string
}

export default function Runs() {
  const [runs, setRuns] = useState<RunRow[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setError('')
    const data = await gqlFetch<{
      workflowRuns: RunRow[]
      workflowNotifications: Note[]
    }>(`query {
      workflowRuns { id app workflow status error }
      workflowNotifications { id runId stepKey kind audience message }
    }`)
    setRuns(data.workflowRuns ?? [])
    setNotes(data.workflowNotifications ?? [])
  }, [])

  useEffect(() => {
    load().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [load])

  useEffect(() => {
    if (!selected) return
    gqlFetch<{ workflowRun: RunRow | null }>(
      `query ($id: ID!) { workflowRun(id: $id) { id app workflow status error canApprove steps { id key type signal status error } } }`,
      { id: selected },
    )
      .then((data) => {
        if (!data.workflowRun) return
        setRuns((prev) => prev.map((r) => (r.id === selected ? data.workflowRun! : r)))
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [selected])

  async function decide(decision: 'approved' | 'rejected') {
    if (!selected) return
    setBusy(true)
    setError('')
    try {
      await gqlFetch(
        `mutation ($runId: ID!, $decision: String!) {
          workflowApprove(runId: $runId, decision: $decision) { id status }
        }`,
        { runId: selected, decision },
      )
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const current = runs.find((r) => r.id === selected)

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 md:p-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--kg-text)]">{t('workflow.runs.title')}</h1>
          <p className="mt-1 text-sm text-[var(--kg-text-muted)]">{t('workflow.runs.subtitle')}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => load().catch((e: unknown) => setError(String(e)))}>
          {t('workflow.runs.refresh')}
        </Button>
      </header>
      {error ? <Alert variant="danger">{error}</Alert> : null}
      <div className="grid gap-6 md:grid-cols-2">
        <section className="border border-[var(--kg-border)] bg-[var(--kg-surface)]">
          {runs.length === 0 ? (
            <p className="p-4 text-sm text-[var(--kg-text-muted)]">{t('workflow.runs.empty')}</p>
          ) : (
            <ul>
              {runs.map((run) => (
                <li key={run.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 border-b border-[var(--kg-border)] px-4 py-3 text-left text-sm hover:bg-[var(--kg-surface-hover)]"
                    onClick={() => setSelected(run.id)}
                  >
                    <span>
                      <span className="font-medium text-[var(--kg-text)]">{run.workflow}</span>
                      <span className="mt-0.5 block text-[var(--kg-text-muted)]">{run.app}</span>
                    </span>
                    <span className="text-[var(--kg-text-muted)]">{run.status}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="flex flex-col gap-4">
          {current ? (
            <div className="border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4">
              <h2 className="text-sm font-medium text-[var(--kg-text)]">{t('workflow.runs.steps')}</h2>
              <p className="mt-1 text-sm text-[var(--kg-text-muted)]">{current.status}</p>
              {current.error ? <p className="mt-2 text-sm text-[var(--kg-danger)]">{current.error}</p> : null}
              <ul className="mt-3 flex flex-col gap-2">
                {(current.steps ?? []).map((step) => (
                  <li key={step.id} className="flex justify-between gap-3 text-sm">
                    <span className="text-[var(--kg-text)]">
                      {step.key} <span className="text-[var(--kg-text-muted)]">{step.type}</span>
                    </span>
                    <span className="text-[var(--kg-text-muted)]">{step.status}</span>
                  </li>
                ))}
              </ul>
              {current.status === 'waiting' && current.canApprove ? (
                <div className="mt-4 flex gap-2">
                  <Button size="sm" disabled={busy} onClick={() => decide('approved')}>
                    {waitingSignal(current) === 'approval' ? t('workflow.runs.approve') : t('workflow.runs.resume')}
                  </Button>
                  {waitingSignal(current) === 'approval' ? (
                    <Button size="sm" variant="danger" disabled={busy} onClick={() => decide('rejected')}>
                      {t('workflow.runs.reject')}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4">
            <h2 className="text-sm font-medium text-[var(--kg-text)]">{t('workflow.runs.notifications')}</h2>
            <ul className="mt-3 flex flex-col gap-3">
              {notes.map((n) => (
                <li key={n.id} className="text-sm">
                  <span className="text-[var(--kg-text-muted)]">{n.kind}</span>
                  <span className="mt-0.5 block text-[var(--kg-text)]">{n.message}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
      <KAppStatus />
    </div>
  )
}
