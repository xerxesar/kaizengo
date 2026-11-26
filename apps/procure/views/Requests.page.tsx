import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { KAppStatus, SpecLayout, useScreenRecordOptional } from '@/k'
import { gqlFetch, t } from '@/lib'

type RequestRow = { id: string; status?: string | null; workflowRunId?: string | null }

/** Approve or reject the selected purchase request when this user is an assignee. */
export default function Requests() {
  return (
    <>
      <PurchaseDecision />
      <SpecLayout />
      <KAppStatus />
    </>
  )
}

function PurchaseDecision() {
  const screen = useScreenRecordOptional()
  const selected = screen?.selectedId('procure.purchase_request') ?? ''
  const [row, setRow] = useState<RequestRow | null>(null)
  const [canApprove, setCanApprove] = useState(false)
  const [signal, setSignal] = useState('approval')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!selected) {
      setRow(null)
      setCanApprove(false)
      setSignal('resume')
      return
    }
    let cancel = false
    gqlFetch<{ procurePurchaseRequest: RequestRow | null }>(
      `query ($id: ID!) { procurePurchaseRequest(id: $id) { id status workflowRunId } }`,
      { id: selected },
    )
      .then(async (data) => {
        if (cancel) return
        const next = data.procurePurchaseRequest
        setRow(next)
        const runId = next?.workflowRunId?.trim()
        if (!runId) {
          setCanApprove(false)
          return
        }
        const run = await gqlFetch<{
          workflowRun: { canApprove?: boolean | null; steps?: Array<{ status: string; signal?: string | null }> | null } | null
        }>(
          `query ($id: ID!) { workflowRun(id: $id) { canApprove steps { status signal } } }`,
          { id: runId },
        )
        if (cancel) return
        setCanApprove(Boolean(run.workflowRun?.canApprove))
        const waiting = run.workflowRun?.steps?.find((step) => step.status === 'waiting')
        setSignal(waiting?.signal || 'resume')
      })
      .catch((e: unknown) => {
        if (!cancel) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancel = true
    }
  }, [selected, screen?.dataRevision])

  async function decide(decision: 'approved' | 'rejected') {
    const runId = row?.workflowRunId?.trim()
    if (!runId) return
    setBusy(true)
    setError('')
    try {
      await gqlFetch(
        `mutation ($runId: ID!, $decision: String!) {
          workflowApprove(runId: $runId, decision: $decision) { id status }
        }`,
        { runId, decision },
      )
      screen?.notifyDataChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (!selected || !canApprove) {
    return error ? <p className="px-4 pt-3 text-sm text-[var(--kg-danger)]">{error}</p> : null
  }

  return (
    <div className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 border border-[var(--kg-border)] bg-[var(--kg-surface)] px-4 py-3">
      <p className="text-sm text-[var(--kg-text)]">{t('procure.approval.waiting')}</p>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => void decide('approved')}>
          {signal === 'approval' ? t('procure.approval.approve') : t('procure.approval.resume')}
        </Button>
        {signal === 'approval' ? (
          <Button size="sm" variant="danger" disabled={busy} onClick={() => void decide('rejected')}>
            {t('procure.approval.reject')}
          </Button>
        ) : null}
      </div>
      {error ? <p className="w-full text-sm text-[var(--kg-danger)]">{error}</p> : null}
    </div>
  )
}
