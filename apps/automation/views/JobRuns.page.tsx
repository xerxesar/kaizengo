import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { KAppStatus, SpecLayout, useScreenRecordOptional } from '@/k'
import { gqlFetch, t } from '@/lib'

/** Run a missed job now. The failed row stays in the list. */
export default function JobRuns() {
  const screen = useScreenRecordOptional()
  useEffect(() => {
    if (!screen) return
    return screen.registerDialogFooter('automation.job_run', (dialog) => <JobRunNow id={dialog.id} />)
  }, [screen])

  return (
    <>
      <p className="mb-2 px-4 pt-4 text-sm text-[var(--kg-text-muted)]">{t('workflow.jobs.subtitle')}</p>
      <SpecLayout />
      <KAppStatus />
    </>
  )
}

function JobRunNow({ id }: { id: string }) {
  const screen = useScreenRecordOptional()
  const selected = id.trim()
  const [row, setRow] = useState<{ app: string; job: string; status: string; error?: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!selected) {
      setRow(null)
      return
    }
    let cancel = false
    gqlFetch<{ automationJobRun: { app: string; job: string; status: string; error?: string | null } | null }>(
      `query ($id: ID!) { automationJobRun(id: $id) { app job status error } }`,
      { id: selected },
    )
      .then((data) => {
        if (!cancel) setRow(data.automationJobRun)
      })
      .catch((e: unknown) => {
        if (!cancel) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancel = true
    }
  }, [selected, screen?.dataRevision])

  if (!row || row.status !== 'failed') {
    return error ? <p className="px-4 pt-2 text-sm text-[var(--kg-danger)]">{error}</p> : null
  }

  async function runNow() {
    if (!row) return
    setBusy(true)
    setError('')
    try {
      await gqlFetch(
        `mutation ($app: String!, $name: String!) { jobRun(app: $app, name: $name) { id status } }`,
        { app: row.app, name: row.job },
      )
      screen?.notifyDataChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-[var(--kg-text)]">{row.error || t('workflow.jobs.missed')}</p>
      <Button size="sm" disabled={busy} onClick={() => void runNow()}>
        {t('workflow.jobs.run_now')}
      </Button>
      {error ? <p className="w-full text-sm text-[var(--kg-danger)]">{error}</p> : null}
    </div>
  )
}
