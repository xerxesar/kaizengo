import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { SearchableCombobox } from '@/components/shell/SearchableCombobox'
import { t } from '@/lib'
import { ConditionCriteria } from './ConditionCriteria'
import { AudiencePicker } from './AudiencePicker'
import { Hint, LabelWithHint } from './Hint'
import {
  actionMode,
  applyActionMode,
  defaultStep,
  isActionStep,
  isTaskStep,
  isJobStep,
  isWaitStep,
  PALETTE_KINDS,
  paletteKind,
  type ActionMode,
  type PaletteKind,
} from './kinds'
import { TRIGGER_ID, incomingCount, parseArgs, argsText, type Wf, type WfTaskEscalation, type WfStep } from './spec'
import { useEditorCatalog } from './useEditorCatalog'

const CONDITION_OPS = ['gte', 'gt', 'lte', 'lt', 'eq', 'neq'] as const
const TASK_KINDS = ['approval', 'quality_control', 'review', 'query', 'contact', 'report'] as const
const ACTION_MODES: ActionMode[] = ['command', 'query', 'notify']

function paletteLabel(kind: PaletteKind): string {
  return t(`workflow.editor.kind_${kind}`)
}

function SelectionBadge({ kind }: { kind: 'trigger' | PaletteKind }) {
  const label =
    kind === 'trigger' ? t('workflow.editor.start') : paletteLabel(kind as PaletteKind)
  const tone =
    kind === 'trigger'
      ? 'text-[var(--kg-primary)] border-[var(--kg-primary)]/30 bg-[var(--kg-primary)]/10'
      : kind === 'hold' || kind === 'task' || kind === 'job'
        ? 'text-[var(--kg-warning)] border-[var(--kg-warning)]/30 bg-[var(--kg-warning)]/10'
        : kind === 'condition'
          ? 'text-[var(--kg-primary)] border-[var(--kg-primary)]/30 bg-[var(--kg-primary)]/10'
          : 'text-[var(--kg-success)] border-[var(--kg-success)]/30 bg-[var(--kg-success)]/10'
  return (
    <span
      className={
        'rounded-[var(--kg-radius)] border px-2 py-0.5 text-xs font-semibold uppercase tracking-wide ' + tone
      }
    >
      {label}
    </span>
  )
}

function InspectorSection({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="border-t border-[var(--kg-border)] pt-3 first:border-0 first:pt-0">
      <h3 className="mb-2 inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
        {title}
        {hint ? <Hint text={hint} /> : null}
      </h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{children}</div>
    </section>
  )
}

function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string
  hint?: string
  children: ReactNode
  className?: string
}) {
  return (
    <label className={'flex min-w-0 flex-col gap-1 text-xs text-[var(--kg-text-muted)] ' + (className ?? '')}>
      <LabelWithHint label={label} hint={hint} />
      {children}
    </label>
  )
}

function SelectField<T extends string>({
  label,
  hint,
  value,
  onChange,
  options,
  className,
  disabled,
}: {
  label: string
  hint?: string
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  className?: string
  disabled?: boolean
}) {
  return (
    <Field label={label} hint={hint} className={className}>
      <Select value={value} disabled={disabled} onValueChange={(v) => onChange(v as T)}>
        <SelectTrigger className="h-9 border border-[var(--kg-border)] px-2 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((opt) => (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

export function WorkflowInspector({
  open,
  onOpenChange,
  ownerApp,
  workflow,
  selected,
  step,
  patch,
  patchStep,
  setSelected,
  onDeleteStep,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  ownerApp: string
  workflow: Wf
  selected: string
  step: WfStep | null | undefined
  patch: (next: Wf) => void
  patchStep: (id: string, step: WfStep) => void
  setSelected: (id: string) => void
  onDeleteStep: () => void | Promise<void>
}) {
  const { roles, users, commands, queries, conditionFields, conditionSearchFields, loading } = useEditorCatalog(
    ownerApp,
    workflow,
    step?.type === 'condition' ? step.id : undefined,
  )
  const isTrigger = selected === TRIGGER_ID
  const badgeKind = isTrigger ? 'trigger' : step ? paletteKind(step) : null
  const triggerMode = workflow.trigger.schedule ? 'schedule' : 'command'
  const headline = isTrigger
    ? workflow.trigger.schedule || workflow.trigger.command || t('workflow.editor.trigger_pick')
    : step?.title || step?.id || t('workflow.editor.inspector_empty')

  function patchEscalation(patch: Partial<WfTaskEscalation>) {
    if (!step) return
    const next: WfTaskEscalation = { ...(step.escalation ?? {}) }
    for (const [key, value] of Object.entries(patch) as [keyof WfTaskEscalation, unknown][]) {
      if (value === undefined || value === '') delete next[key]
      else (next as Record<string, unknown>)[key] = value
    }
    patchStep(step.id, { ...step, escalation: Object.keys(next).length ? next : undefined })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} className={step?.type === 'condition' ? 'max-w-3xl' : 'max-w-2xl'}>
      <DialogContent className="gap-0 p-0">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {badgeKind ? <SelectionBadge kind={badgeKind} /> : null}
              <DialogTitle className="truncate">{headline}</DialogTitle>
            </div>
            {loading ? (
              <span className="text-xs text-[var(--kg-text-muted)]">{t('workflow.editor.catalog_loading')}</span>
            ) : null}
          </div>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {isTrigger ? (
            <>
              <p className="text-xs leading-relaxed text-[var(--kg-text-muted)]">
                {triggerMode === 'schedule' ? t('workflow.editor.trigger_schedule_explainer') : t('workflow.editor.trigger_explainer')}
              </p>
              <SelectField
                label={t('workflow.editor.trigger_mode')}
                hint={t('workflow.editor.hint_trigger_mode')}
                value={triggerMode}
                onChange={(mode) =>
                  patch({
                    ...workflow,
                    trigger:
                      mode === 'schedule'
                        ? { schedule: workflow.trigger.schedule || '0 9 * * 1', as: workflow.trigger.as || 'role:admin' }
                        : { command: workflow.trigger.command || '' },
                  })
                }
                options={[
                  { value: 'command', label: t('workflow.editor.trigger_mode_command') },
                  { value: 'schedule', label: t('workflow.editor.trigger_mode_schedule') },
                ]}
              />
              {triggerMode === 'schedule' ? (
                <>
                  <Field label={t('workflow.jobs.schedule')} hint={t('workflow.editor.hint_trigger_schedule')}>
                    <Input
                      value={workflow.trigger.schedule ?? ''}
                      onChange={(e) => patch({ ...workflow, trigger: { ...workflow.trigger, schedule: e.target.value } })}
                    />
                  </Field>
                  <div className="col-span-full">
                    <AudiencePicker
                      label={t('workflow.jobs.as')}
                      hint={t('workflow.editor.hint_trigger_as')}
                      value={workflow.trigger.as ?? ''}
                      onChange={(as) => patch({ ...workflow, trigger: { schedule: workflow.trigger.schedule, as } })}
                      roles={roles}
                      users={users}
                    />
                  </div>
                </>
              ) : (
                <Field label={t('workflow.editor.trigger_command')} hint={t('workflow.editor.hint_trigger_command')}>
                  <SearchableCombobox
                    options={commands}
                    value={workflow.trigger.command ?? ''}
                    onChange={(command) => patch({ ...workflow, trigger: { command } })}
                    placeholder={t('workflow.editor.trigger_command_ph')}
                  />
                </Field>
              )}
            </>
          ) : step ? (
            <>
              <InspectorSection title={t('workflow.editor.section_step')} hint={t('workflow.editor.hint_step')}>
            <Field label={t('workflow.editor.step_title')} hint={t('workflow.editor.hint_step_title')}>
              <Input
                value={step.title ?? ''}
                onChange={(e) => patchStep(step.id, { ...step, title: e.target.value || undefined })}
                placeholder={step.id}
              />
            </Field>
            <SelectField
              label={t('workflow.editor.type')}
              hint={t('workflow.editor.hint_step_type')}
              value={paletteKind(step)}
              onChange={(kind) => patchStep(step.id, { ...defaultStep(kind, step.id), title: step.title })}
              options={PALETTE_KINDS.map((kind) => ({ value: kind, label: paletteLabel(kind) }))}
            />
            {incomingCount(workflow, step.id) > 1 ? (
              <SelectField
                label={t('workflow.editor.join')}
                hint={t('workflow.editor.hint_join')}
                value={step.join ?? 'all'}
                onChange={(join) => patchStep(step.id, { ...step, join: join === 'any' ? 'any' : 'all' })}
                options={[
                  { value: 'all', label: t('workflow.editor.join_all') },
                  { value: 'any', label: t('workflow.editor.join_any') },
                ]}
              />
            ) : null}
            <details className="col-span-full rounded-[var(--kg-radius)] border border-dashed border-[var(--kg-border)] px-2 py-1.5">
              <summary className="cursor-pointer text-xs text-[var(--kg-text-muted)]">{t('workflow.editor.advanced_step')}</summary>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Field label={t('workflow.editor.step_key')} hint={t('workflow.editor.hint_step_key')}>
                  <Input
                    value={step.id}
                    onChange={(e) => {
                      const id = e.target.value
                      const edges = (workflow.flow?.edges ?? []).map((edge) => ({
                        ...edge,
                        from: edge.from === step.id ? id : edge.from,
                        to: edge.to === step.id ? id : edge.to,
                      }))
                      patch({
                        ...workflow,
                        steps: workflow.steps.map((s) => (s.id === step.id ? { ...step, id } : s)),
                        flow: { ...workflow.flow, edges },
                      })
                      setSelected(id)
                    }}
                  />
                </Field>
                <Field label={t('workflow.editor.step_status')} hint={t('workflow.editor.hint_step_status')}>
                  <Input value={step.status ?? ''} onChange={(e) => patchStep(step.id, { ...step, status: e.target.value })} />
                </Field>
              </div>
            </details>
          </InspectorSection>
          {step.type === 'condition' ? (
            <InspectorSection title={t('workflow.editor.section_condition')} hint={t('workflow.editor.hint_condition')}>
              <ConditionCriteria
                step={step}
                fields={conditionSearchFields}
                onChange={(next) => patchStep(step.id, next)}
              />
              <details className="col-span-full rounded-[var(--kg-radius)] border border-dashed border-[var(--kg-border)] px-2 py-1.5">
                <summary className="cursor-pointer text-xs text-[var(--kg-text-muted)]">
                  {t('workflow.editor.condition_simple')}
                </summary>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Field label={t('workflow.editor.condition_field')} hint={t('workflow.editor.hint_condition_field')}>
                    <SearchableCombobox
                      allowCustom
                      options={conditionFields}
                      value={step.field ?? ''}
                      onChange={(field) => patchStep(step.id, { ...step, field, criteria: undefined })}
                      placeholder={t('workflow.editor.condition_field_ph')}
                    />
                  </Field>
                  <SelectField
                    label={t('workflow.editor.condition_op')}
                    value={step.op ?? 'gte'}
                    onChange={(op) => patchStep(step.id, { ...step, op, criteria: undefined })}
                    options={CONDITION_OPS.map((op) => ({ value: op, label: op }))}
                  />
                  <Field label={t('workflow.editor.condition_value')} hint={t('workflow.editor.hint_condition_value')}>
                    <Input
                      value={step.value ?? ''}
                      onChange={(e) => patchStep(step.id, { ...step, value: e.target.value, criteria: undefined })}
                    />
                  </Field>
                </div>
              </details>
            </InspectorSection>
          ) : null}
          {isJobStep(step) ? (
            <InspectorSection title={t('workflow.editor.section_job')} hint={t('workflow.editor.hint_job')}>
              <Field label={t('workflow.jobs.schedule')} hint={t('workflow.editor.hint_job_schedule')}>
                <Input
                  value={step.schedule ?? ''}
                  placeholder="0 9 * * 1-5"
                  onChange={(e) => patchStep(step.id, { ...step, schedule: e.target.value || undefined })}
                />
              </Field>
              <Field label={t('workflow.jobs.named')} hint={t('workflow.editor.hint_job_name')}>
                <Input
                  value={step.job ?? ''}
                  onChange={(e) => patchStep(step.id, { ...step, job: e.target.value || undefined })}
                />
              </Field>
              <label className="flex items-center gap-2 text-sm text-[var(--kg-text)]">
                <input
                  type="checkbox"
                  checked={Boolean(step.persist)}
                  onChange={(e) => patchStep(step.id, { ...step, persist: e.target.checked || undefined })}
                />
                {t('workflow.editor.job_persist')}
              </label>
              {step.job ? null : (
                <>
                  <SelectField
                    label={t('workflow.editor.action_mode')}
                    value={step.workflow ? 'workflow' : step.query ? 'query' : step.command ? 'command' : 'notify'}
                    onChange={(mode) => {
                      const cleared = {
                        ...step,
                        command: undefined,
                        query: undefined,
                        workflow: undefined,
                        to: undefined,
                        message: undefined,
                      }
                      if (mode === 'notify') patchStep(step.id, { ...cleared, to: 'role:admin', message: '' })
                      else if (mode === 'query') patchStep(step.id, { ...cleared, query: '' })
                      else if (mode === 'workflow') patchStep(step.id, { ...cleared, workflow: '' })
                      else patchStep(step.id, { ...cleared, command: '' })
                    }}
                    options={['notify', 'command', 'query', 'workflow'].map((mode) => ({
                      value: mode,
                      label: t(`workflow.jobs.action_${mode}`),
                    }))}
                  />
                  {step.command != null || step.query != null || step.workflow != null ? (
                    <Field
                      label={t('workflow.editor.command')}
                      className="sm:col-span-2"
                    >
                      <Input
                        value={step.command ?? step.query ?? step.workflow ?? ''}
                        onChange={(e) =>
                          patchStep(step.id, {
                            ...step,
                            command: step.command != null ? e.target.value : undefined,
                            query: step.query != null ? e.target.value : undefined,
                            workflow: step.workflow != null ? e.target.value : undefined,
                          })
                        }
                      />
                    </Field>
                  ) : (
                    <>
                      <div className="col-span-full">
                        <AudiencePicker
                          label={t('workflow.editor.to')}
                          value={step.to ?? ''}
                          onChange={(to) => patchStep(step.id, { ...step, to })}
                          roles={roles}
                          users={users}
                        />
                      </div>
                      <Field label={t('workflow.editor.message')} className="sm:col-span-2">
                        <Input
                          value={step.message ?? ''}
                          onChange={(e) => patchStep(step.id, { ...step, message: e.target.value })}
                        />
                      </Field>
                      <label className="col-span-full flex items-center gap-2 text-sm text-[var(--kg-text)]">
                        <input
                          type="checkbox"
                          checked={Boolean(step.sendMail)}
                          onChange={(e) =>
                            patchStep(step.id, { ...step, sendMail: e.target.checked || undefined })
                          }
                        />
                        {t('workflow.jobs.send_mail')}
                      </label>
                    </>
                  )}
                </>
              )}
            </InspectorSection>
          ) : null}
          {isTaskStep(step) ? (
            <InspectorSection title={t('workflow.editor.section_task')} hint={t('workflow.editor.hint_task')}>
              <Field label={t('workflow.editor.task_ref')} hint={t('workflow.editor.hint_task_ref')}>
                <Input
                  value={step.task ?? ''}
                  placeholder="Inventory QC"
                  onChange={(e) => {
                    const ref = e.target.value || undefined
                    patchStep(step.id, ref
                      ? { ...step, task: ref, name: undefined, taskKind: undefined, escalation: undefined, onRequest: undefined, onEscalate: undefined, onApprove: undefined, onReject: undefined }
                      : { ...step, task: undefined })
                  }}
                />
              </Field>
              <SelectField
                disabled={Boolean(step.task?.trim())}
                label={t('workflow.editor.task_kind')}
                hint={t('workflow.editor.hint_task_kind')}
                value={(step.taskKind || 'approval') as 'approval' | 'quality_control' | 'review' | 'query' | 'contact' | 'report'}
                onChange={(taskKind) => patchStep(step.id, { ...step, taskKind })}
                options={TASK_KINDS.map((kind) => ({ value: kind, label: kind.replace('_', ' ') }))}
              />
              <Field label={t('workflow.editor.task_name')} hint={t('workflow.editor.hint_task_name')}>
                <Input
                  value={step.name ?? ''}
                  disabled={Boolean(step.task?.trim())}
                  onChange={(e) => patchStep(step.id, { ...step, name: e.target.value || undefined })}
                />
              </Field>
              <Field label={t('workflow.editor.escalation_after')} hint={t('workflow.editor.hint_escalation')}>
                <Input
                  type="number"
                  min={0}
                  disabled={Boolean(step.task?.trim())}
                  value={step.escalation?.afterMinutes ?? ''}
                  onChange={(e) =>
                    patchEscalation({ afterMinutes: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })
                  }
                />
              </Field>
              <Field label={t('workflow.editor.escalation_repeat')}>
                <Input
                  type="number"
                  min={0}
                  disabled={Boolean(step.task?.trim())}
                  value={step.escalation?.repeatMinutes ?? ''}
                  onChange={(e) =>
                    patchEscalation({ repeatMinutes: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })
                  }
                />
              </Field>
              <Field label={t('workflow.editor.escalation_max')}>
                <Input
                  type="number"
                  min={0}
                  disabled={Boolean(step.task?.trim())}
                  value={step.escalation?.max ?? ''}
                  onChange={(e) =>
                    patchEscalation({ max: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })
                  }
                />
              </Field>
              <Field label={t('workflow.editor.escalation_to')} hint={t('workflow.editor.hint_audience')}>
                <Input
                  value={step.escalation?.to ?? ''}
                  disabled={Boolean(step.task?.trim())}
                  placeholder="role:manager"
                  onChange={(e) => patchEscalation({ to: e.target.value || undefined })}
                />
              </Field>
              <SelectField
                label={t('workflow.editor.escalation_level')}
                value={(step.escalation?.level || 'warning') as 'critical' | 'warning' | 'normal' | 'info'}
                onChange={(level) => patchEscalation({ level })}
                options={['critical', 'warning', 'normal', 'info'].map((level) => ({ value: level, label: level }))}
              />
            </InspectorSection>
          ) : null}
          {isWaitStep(step) ? (
            <InspectorSection title={t('workflow.editor.section_event')} hint={t('workflow.editor.hint_wait')}>
              <Field label={t('workflow.editor.trigger_command')} hint={t('workflow.editor.hint_trigger_command')}>
                <SearchableCombobox
                  options={commands}
                  value={step.command ?? ''}
                  onChange={(command) => patchStep(step.id, { ...step, type: 'hold', command })}
                  placeholder={t('workflow.editor.trigger_command_ph')}
                />
              </Field>
            </InspectorSection>
          ) : null}
          {isActionStep(step) ? (
            <InspectorSection title={t('workflow.editor.section_action')} hint={t('workflow.editor.hint_action')}>
              <SelectField
                label={t('workflow.editor.action_mode')}
                hint={t('workflow.editor.hint_action_mode')}
                value={actionMode(step)}
                onChange={(mode) => patchStep(step.id, applyActionMode(step, mode))}
                options={ACTION_MODES.map((mode) => ({ value: mode, label: t(`workflow.editor.action_${mode}`) }))}
              />
              {actionMode(step) === 'notify' ? (
                <>
                  <div className="col-span-full">
                    <AudiencePicker
                      label={t('workflow.editor.to')}
                      hint={t('workflow.editor.hint_notify_to')}
                      value={step.to ?? ''}
                      onChange={(to) => patchStep(step.id, { ...step, to })}
                      roles={roles}
                      users={users}
                    />
                  </div>
                  <Field label={t('workflow.editor.message')} hint={t('workflow.editor.hint_message')} className="sm:col-span-2">
                    <Input value={step.message ?? ''} onChange={(e) => patchStep(step.id, { ...step, message: e.target.value })} />
                  </Field>
                  <label className="col-span-full flex items-center gap-2 text-sm text-[var(--kg-text)]">
                    <input
                      type="checkbox"
                      checked={Boolean(step.sendMail)}
                      onChange={(e) =>
                        patchStep(step.id, { ...step, sendMail: e.target.checked || undefined })
                      }
                    />
                    {t('workflow.jobs.send_mail')}
                  </label>
                </>
              ) : (
                <>
                  <Field
                    label={actionMode(step) === 'query' ? t('workflow.editor.query') : t('workflow.editor.command')}
                    hint={t('workflow.editor.hint_command_ref')}
                    className="sm:col-span-2"
                  >
                    <SearchableCombobox
                      options={actionMode(step) === 'query' ? queries : commands}
                      value={(actionMode(step) === 'query' ? step.query : step.command) ?? ''}
                      onChange={(ref) =>
                        patchStep(
                          step.id,
                          actionMode(step) === 'query' ? { ...step, query: ref } : { ...step, command: ref },
                        )
                      }
                      placeholder={t('workflow.editor.command_ph')}
                    />
                  </Field>
                  <Field label={t('workflow.editor.args')} hint={t('workflow.editor.args_hint')} className="col-span-full">
                    <Textarea
                      className="min-h-16 font-mono text-xs"
                      value={argsText(step.args)}
                      onChange={(e) => patchStep(step.id, { ...step, args: parseArgs(e.target.value) })}
                    />
                  </Field>
                </>
              )}
            </InspectorSection>
              ) : null}
            </>
          ) : null}
        </div>
        <DialogFooter className="justify-between sm:justify-between">
          <div>
            {step ? (
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  void (async () => {
                    await onDeleteStep()
                    onOpenChange(false)
                  })()
                }}
              >
                {t('workflow.editor.delete_step')}
              </Button>
            ) : null}
          </div>
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            {t('workflow.editor.inspector_close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}