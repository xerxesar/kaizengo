import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { KFilterCriteriaDialog } from '@/components/k/search/KFilterCriteriaDialog'
import { countFilterLeaves } from '@/components/k/search/domain-tree'
import { t } from '@/lib'
import { applyCriteriaToStep, stepCriteriaTree, criteriaSummary } from './conditionCriteria'
import type { WfStep } from './spec'
import type { SearchField } from '@/components/k/search/types'
import { workflowOpsForField } from './workflowConditionOps'

export function ConditionCriteria({
  step,
  fields,
  onChange,
}: {
  step: WfStep
  fields: SearchField[]
  onChange: (step: WfStep) => void
}) {
  const [open, setOpen] = useState(false)
  const root = useMemo(() => stepCriteriaTree(step), [step])
  const summary = useMemo(() => criteriaSummary(step, fields), [step, fields])
  const ruleCount = countFilterLeaves(root)

  return (
    <div className="col-span-full flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-bg)]/50 px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
            {t('workflow.editor.condition_rules')}
          </p>
          <p className="truncate font-mono text-xs text-[var(--kg-text)]">{summary}</p>
          {ruleCount > 1 ? (
            <p className="text-xs text-[var(--kg-text-muted)]">
              {ruleCount} {t('workflow.editor.condition_rules_count')}
            </p>
          ) : null}
        </div>
        <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(true)}>
          {t('workflow.editor.condition_custom')}
        </Button>
      </div>
      <KFilterCriteriaDialog
        open={open}
        onOpenChange={setOpen}
        fields={fields}
        root={root}
        resolveOps={workflowOpsForField}
        onApply={(next) => onChange(applyCriteriaToStep(step, next))}
      />
    </div>
  )
}