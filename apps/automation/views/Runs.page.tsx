import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { KAppStatus, SpecLayout, useScreenRecordOptional } from '@/k'
import { gqlFetch, t } from '@/lib'

/** Approve, reject, or resume the open run when this user is an assignee. */
export default function Runs() {
  const screen = useScreenRecordOptional()
  useEffect(() => {
    if (!screen) return
    return screen.registerDialogFooter('workflow.run', (dialog) => <RunDecision id={dialog.id} />)
  }, [screen])

  return (
    <>
      <p className="mb-2 px-4 pt-4 text-sm text-[var(--kg-text-muted)]">{t('workflow.runs.subtitle')}</p>
      <SpecLayout />
      <KAppStatus />
    </>
  )
}

function RunDecision({ id }: { id: string }) {
  const screen = useScreenRecordOptional()
  const selected = id.trim()
  const [canApprove, setCanApprove] = useState(false)
  const [signal, setSignal] = useState('approval')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!selected) {
      setCanApprove(false)
      setSignal('resume')
      return
    }
    let cancel = false
    gqlFetch<{
      workflowRun: { canApprove?: boolean | null; waitingSignal?: string | null } | null
    }>(`query ($id: ID!) { workflowRun(id: $id) { canApprove waitingSignal } }`, { id: selected })
      .then((data) => {
        if (cancel) return
        setCanApprove(Boolean(data.workflowRun?.canApprove))
        setSignal(data.workflowRun?.waitingSignal?.trim() || 'resume')
      })
      .catch((e: unknown) => {
        if (!cancel) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancel = true
    }
  }, [selected, screen?.dataRevision])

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
      screen?.notifyDataChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (!selected || !canApprove) {
    return error ? <p className="px-4 pt-2 text-sm text-[var(--kg-danger)]">{error}</p> : null
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-[var(--kg-text)]">{t('workflow.runs.waiting')}</p>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => void decide('approved')}>
          {signal === 'approval' ? t('workflow.runs.approve') : t('workflow.runs.resume')}
        </Button>
        {signal === 'approval' ? (
          <Button size="sm" variant="danger" disabled={busy} onClick={() => void decide('rejected')}>
            {t('workflow.runs.reject')}
          </Button>
        ) : null}
      </div>
      {error ? <p className="w-full text-sm text-[var(--kg-danger)]">{error}</p> : null}
    </div>
  )
}