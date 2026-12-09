import { KAppStatus, SpecLayout } from '@/k'
import { t } from '@/lib'

/** Inspect workflow runs; human gates use domain commands and hold steps, not inbox approve here. */
export default function Runs() {
  return (
    <>
      <p className="mb-2 px-4 pt-4 text-sm text-[var(--kg-text-muted)]">{t('workflow.runs.subtitle')}</p>
      <SpecLayout />
      <KAppStatus />
    </>
  )
}