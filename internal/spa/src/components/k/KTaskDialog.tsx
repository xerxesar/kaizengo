import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Loader2, Trash2, X } from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { showToast } from '@/components/ui/toast'
import { gqlFetch } from '@/lib/auth'
import { requestConfirm } from '@/lib/confirm'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { cn } from '@/lib/utils'
import {
  TargetRecordPicker,
  fetchTaskTargetCatalog,
  type TaskTargetCatalog,
} from './task-targets'

export type TaskRecord = {
  id: string
  name: string
  description?: string | null
  startAt: string
  endAt?: string | null
  allDay?: boolean | null
  targetApp?: string | null
  targetModel?: string | null
  targetRecordId?: string | null
  targetLabel?: string | null
}

export type TaskSlotDefaults = {
  startAt?: string
  endAt?: string
  allDay?: boolean
}

export type KTaskDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  task?: TaskRecord | null
  defaults?: Partial<TaskRecord> & TaskSlotDefaults
  onSaved?: (record: TaskRecord) => void
}

const FALLBACK_DURATION_MS = 60 * 60 * 1000
const NO_APP = '__none__'
const NO_MODEL = '__none__'

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function toLocalDateInput(value: string | Date | null | undefined): string {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function toLocalDateTimeInput(value: string | Date | null | undefined): string {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${toLocalDateInput(date)}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

function fromDateInput(value: string, endOfDay: boolean): string {
  if (!value.trim()) return ''
  const [year, month, day] = value.split('-').map(Number)
  if (!year || !month || !day) return ''
  const date = endOfDay
    ? new Date(year, month - 1, day, 23, 59, 59, 999)
    : new Date(year, month - 1, day, 0, 0, 0, 0)
  return date.toISOString()
}

function fromDateTimeInput(value: string): string {
  if (!value.trim()) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toISOString()
}

function defaultStartSlot(): Date {
  const now = new Date()
  const next = new Date(now)
  next.setMinutes(now.getMinutes() > 0 ? 60 : 0, 0, 0)
  return next
}

type FormState = {
  name: string
  description: string
  allDay: boolean
  startDate: string
  startTime: string
  endDate: string
  endTime: string
  targetApp: string
  targetModel: string
  targetRecordId: string
  targetLabel: string
}

function initialFormState(
  task: TaskRecord | null | undefined,
  defaults: Partial<TaskRecord> & TaskSlotDefaults | undefined,
): FormState {
  const source = task ?? defaults ?? {}
  const allDay = Boolean(source.allDay)
  const fallbackStart = defaultStartSlot()
  const fallbackEnd = new Date(fallbackStart.getTime() + FALLBACK_DURATION_MS)
  const start = source.startAt ? new Date(source.startAt) : fallbackStart
  const endValue = source.endAt ? new Date(source.endAt) : fallbackEnd
  const end =
    Number.isNaN(endValue.getTime()) || endValue.getTime() <= start.getTime()
      ? new Date(start.getTime() + FALLBACK_DURATION_MS)
      : endValue
  const validStart = Number.isNaN(start.getTime()) ? fallbackStart : start
  return {
    name: source.name ?? '',
    description: source.description ?? '',
    allDay,
    startDate: toLocalDateInput(validStart),
    startTime: toLocalDateTimeInput(validStart).slice(11),
    endDate: toLocalDateInput(allDay ? new Date(end.getTime() - 1) : end),
    endTime: toLocalDateTimeInput(end).slice(11),
    targetApp: source.targetApp ?? '',
    targetModel: source.targetModel ?? '',
    targetRecordId: source.targetRecordId ?? '',
    targetLabel: source.targetLabel ?? '',
  }
}

/** Create/edit/delete one `calendar.task` record. */
export function KTaskDialog({ open, onOpenChange, task, defaults, onSaved }: KTaskDialogProps) {
  if (!open) return null
  return (
    <TaskDialogInner
      key={task?.id ?? 'new'}
      open={open}
      onOpenChange={onOpenChange}
      task={task}
      defaults={defaults}
      onSaved={onSaved}
    />
  )
}

function TaskDialogInner({
  onOpenChange,
  task,
  defaults,
  onSaved,
}: KTaskDialogProps) {
  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const [form, setForm] = useState<FormState>(() => initialFormState(task, defaults))
  const [catalog, setCatalog] = useState<TaskTargetCatalog | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const editing = Boolean(task?.id)

  useEffect(() => {
    let cancelled = false
    fetchTaskTargetCatalog()
      .then((next) => {
        if (!cancelled) setCatalog(next)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

  const models = useMemo(
    () => catalog?.apps.find((app) => app.id === form.targetApp)?.models ?? [],
    [catalog, form.targetApp],
  )

  function update(patch: Partial<FormState>) {
    setForm((prev) => ({ ...prev, ...patch }))
  }

  function toggleAllDay(next: boolean) {
    update({
      allDay: next,
      startDate: form.startDate || toLocalDateInput(new Date()),
      endDate: form.endDate || form.startDate || toLocalDateInput(new Date()),
    })
  }

  function selectApp(app: string) {
    update({ targetApp: app, targetModel: '', targetRecordId: '', targetLabel: '' })
  }

  function selectModel(model: string) {
    update({ targetModel: model, targetRecordId: '', targetLabel: '' })
  }

  function clearTarget() {
    update({ targetApp: '', targetModel: '', targetRecordId: '', targetLabel: '' })
  }

  function resolvedTimes(): { startAt: string; endAt: string } | null {
    const startAt = form.allDay
      ? fromDateInput(form.startDate, false)
      : fromDateTimeInput(`${form.startDate}T${form.startTime || '00:00'}`)
    let endAt = form.allDay
      ? fromDateInput(form.endDate || form.startDate, true)
      : fromDateTimeInput(`${form.endDate || form.startDate}T${form.endTime || '00:00'}`)
    if (!startAt) {
      setError(tr('k.tasks.error_start', 'Start date is required'))
      return null
    }
    if (!endAt) {
      endAt = new Date(new Date(startAt).getTime() + FALLBACK_DURATION_MS).toISOString()
    }
    if (new Date(endAt).getTime() <= new Date(startAt).getTime()) {
      setError(tr('k.tasks.error_end', 'End must be after start'))
      return null
    }
    return { startAt, endAt }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    setError('')
    const name = form.name.trim()
    if (!name) {
      setError(tr('k.tasks.error_name', 'Title is required'))
      return
    }
    const times = resolvedTimes()
    if (!times) return
    setSaving(true)
    try {
      const variables = {
        name,
        description: form.description.trim(),
        startAt: times.startAt,
        endAt: times.endAt,
        allDay: form.allDay,
        targetApp: form.targetApp.trim(),
        targetModel: form.targetModel.trim(),
        targetRecordId: form.targetRecordId.trim(),
        targetLabel: form.targetLabel.trim(),
      }
      const query = editing
        ? `mutation($id: ID!, $name: String!, $description: String, $startAt: String!, $endAt: String!, $allDay: Boolean, $targetApp: String, $targetModel: String, $targetRecordId: String, $targetLabel: String) {
            calendarUpdateTask(id: $id, name: $name, description: $description, startAt: $startAt, endAt: $endAt, allDay: $allDay, targetApp: $targetApp, targetModel: $targetModel, targetRecordId: $targetRecordId, targetLabel: $targetLabel) {
              id name description startAt endAt allDay targetApp targetModel targetRecordId targetLabel
            }
          }`
        : `mutation($name: String!, $description: String, $startAt: String!, $endAt: String!, $allDay: Boolean, $targetApp: String, $targetModel: String, $targetRecordId: String, $targetLabel: String) {
            calendarCreateTask(name: $name, description: $description, startAt: $startAt, endAt: $endAt, allDay: $allDay, targetApp: $targetApp, targetModel: $targetModel, targetRecordId: $targetRecordId, targetLabel: $targetLabel) {
              id name description startAt endAt allDay targetApp targetModel targetRecordId targetLabel
            }
          }`
      const field = editing ? 'calendarUpdateTask' : 'calendarCreateTask'
      const data = await gqlFetch<Record<string, TaskRecord>>(query, {
        ...(editing ? { id: task?.id } : {}),
        ...variables,
      })
      const saved = data[field]
      showToast(
        editing
          ? tr('k.tasks.saved', 'Task saved')
          : tr('k.tasks.created', 'Task created'),
        'success',
      )
      onSaved?.(saved)
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!task?.id || deleting) return
    const accepted = await requestConfirm({
      title: tr('k.tasks.delete_title', 'Delete task'),
      message: tr('k.tasks.delete_message', 'Delete this task?'),
      confirmLabel: tr('k.confirm.delete_confirm', 'Delete'),
      cancelLabel: tr('k.form.cancel', 'Cancel'),
      destructive: true,
    })
    if (!accepted) return
    setDeleting(true)
    setError('')
    try {
      await gqlFetch(
        `mutation($id: ID!) { calendarDeleteTask(id: $id) }`,
        { id: task.id },
      )
      showToast(tr('k.tasks.deleted', 'Task deleted'), 'success')
      onSaved?.({ ...task, id: '' })
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setDeleting(false)
    }
  }

  const inputClass = 'kg-control h-[var(--kg-control-height)] w-full px-3 text-sm'
  const recordLabelText = form.targetLabel || form.targetRecordId

  return (
    <Dialog open onOpenChange={onOpenChange} className="max-w-2xl">
      <form onSubmit={save} className="flex min-h-0 flex-col">
        <DialogHeader className="flex items-center justify-between gap-2">
          <DialogTitle>
            {editing
              ? tr('k.tasks.edit', 'Edit task')
              : tr('k.tasks.new', 'New task')}
          </DialogTitle>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
            aria-label={tr('k.form.cancel', 'Cancel')}
            onClick={() => onOpenChange(false)}
          >
            <X className="h-4 w-4" aria-hidden />
          </Button>
        </DialogHeader>
        <DialogContent className="gap-3 px-5 py-4">
          {error ? (
            <Alert variant="danger">
              <span>{error}</span>
            </Alert>
          ) : null}
          <div className="flex flex-col gap-1">
            <Label>
              {tr('k.tasks.name', 'Title')}
              <span className="text-[var(--kg-danger)]"> *</span>
            </Label>
            <Input
              value={form.name}
              autoFocus
              required
              onChange={(event) => update({ name: event.target.value })}
              placeholder={tr('k.tasks.name_placeholder', 'What is happening?')}
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--kg-text)]">
            <Checkbox checked={form.allDay} onCheckedChange={(next) => toggleAllDay(next === true)} />
            {tr('k.tasks.all_day', 'All day')}
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label>{tr('k.tasks.starts', 'Starts')}</Label>
              <div className="flex gap-2">
                <input
                  type="date"
                  className={inputClass}
                  value={form.startDate}
                  onChange={(event) => update({ startDate: event.target.value })}
                />
                {form.allDay ? null : (
                  <input
                    type="time"
                    className={cn(inputClass, 'w-32 shrink-0')}
                    value={form.startTime}
                    onChange={(event) => update({ startTime: event.target.value })}
                  />
                )}
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <Label>{tr('k.tasks.ends', 'Ends')}</Label>
              <div className="flex gap-2">
                <input
                  type="date"
                  className={inputClass}
                  value={form.endDate}
                  onChange={(event) => update({ endDate: event.target.value })}
                />
                {form.allDay ? null : (
                  <input
                    type="time"
                    className={cn(inputClass, 'w-32 shrink-0')}
                    value={form.endTime}
                    onChange={(event) => update({ endTime: event.target.value })}
                  />
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface-muted)]/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--kg-text-secondary)]">
                {tr('k.tasks.related_record', 'Related record')}
              </span>
              {form.targetApp || form.targetModel || form.targetRecordId ? (
                <button
                  type="button"
                  className="text-xs text-[var(--kg-text-muted)] underline-offset-2 hover:underline"
                  onClick={clearTarget}
                >
                  {tr('k.tasks.clear_target', 'Clear')}
                </button>
              ) : null}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label>{tr('k.tasks.app', 'App')}</Label>
                <select
                  className={inputClass}
                  value={form.targetApp || NO_APP}
                  onChange={(event) =>
                    selectApp(event.target.value === NO_APP ? '' : event.target.value)
                  }
                >
                  <option value={NO_APP}>{tr('k.tasks.no_app', 'No app')}</option>
                  {(catalog?.apps ?? []).map((app) => (
                    <option key={app.id} value={app.id}>
                      {app.title || app.id}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <Label>{tr('k.tasks.model', 'Model')}</Label>
                <select
                  className={inputClass}
                  value={form.targetModel || NO_MODEL}
                  disabled={!form.targetApp || models.length === 0}
                  onChange={(event) =>
                    selectModel(event.target.value === NO_MODEL ? '' : event.target.value)
                  }
                >
                  <option value={NO_MODEL}>{tr('k.tasks.no_model', 'No model')}</option>
                  {models.map((model) => (
                    <option key={`${model.app}.${model.model}`} value={model.model}>
                      {model.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {form.targetApp && form.targetModel ? (
              <div className="flex flex-col gap-1">
                <Label>{tr('k.tasks.record', 'Record')}</Label>
                <TargetRecordPicker
                  app={form.targetApp}
                  model={form.targetModel}
                  value={form.targetRecordId}
                  valueLabel={recordLabelText}
                  onChange={(next) =>
                    update({ targetRecordId: next.id, targetLabel: next.label })
                  }
                  emptyLabel={tr('k.tasks.no_record', 'No related record')}
                  placeholder={tr('k.tasks.select_record', 'Select a record…')}
                />
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-1">
            <Label>{tr('k.tasks.description', 'Description')}</Label>
            <Textarea
              rows={3}
              value={form.description}
              onChange={(event) => update({ description: event.target.value })}
            />
          </div>
        </DialogContent>
        <DialogFooter className="justify-between">
          <div>
            {editing ? (
              <Button
                type="button"
                variant="danger-soft"
                disabled={deleting || saving}
                onClick={() => void remove()}
              >
                {deleting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <Trash2 className="h-4 w-4" aria-hidden />
                )}
                {tr('k.confirm.delete_confirm', 'Delete')}
              </Button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              {tr('k.form.cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : null}
              {editing ? tr('k.form.save', 'Save') : tr('k.form.create', 'Create')}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
