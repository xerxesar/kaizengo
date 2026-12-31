import { useEffect, useMemo, useState } from 'react'
import {
  TargetRecordPicker,
  fetchTaskTargetCatalog,
  toLocalDateTimeInput,
  type TaskTargetCatalog,
} from '@/k'
import { getI18n, registerFieldWidget, translateOr, type FieldWidgetProps } from '@/lib'

function DateTimeWidget({ value, onChange, readOnly }: FieldWidgetProps) {
  const iso = typeof value === 'string' ? value : ''
  return (
    <input
      type="datetime-local"
      className="kg-control h-[var(--kg-control-height)] w-full px-3 text-sm"
      value={toLocalDateTimeInput(iso)}
      readOnly={readOnly}
      disabled={readOnly}
      onChange={(event) => {
        const next = event.target.value
        onChange?.(next ? new Date(next).toISOString() : '')
      }}
    />
  )
}

function TargetWidget({ record, setField, readOnly }: FieldWidgetProps) {
  const form = record ?? {}
  const targetApp = String(form.targetApp ?? '')
  const targetModel = String(form.targetModel ?? '')
  const targetRecordId = String(form.targetRecordId ?? '')
  const targetLabel = String(form.targetLabel ?? '')
  const [catalog, setCatalog] = useState<TaskTargetCatalog | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchTaskTargetCatalog()
      .then((next) => {
        if (!cancelled) setCatalog(next)
      })
      .catch(() => {
        /* the picker falls back to the current id when the catalog is unavailable */
      })
    return () => {
      cancelled = true
    }
  }, [])

  const models = useMemo(
    () => catalog?.apps.find((app) => app.id === targetApp)?.models ?? [],
    [catalog, targetApp],
  )

  const update = (patch: Record<string, string>) => {
    for (const [key, value] of Object.entries(patch)) setField?.(key, value)
  }

  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const inputClass = 'kg-control h-[var(--kg-control-height)] w-full px-3 text-sm'

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-[var(--kg-text-muted)]">{tr('calendar.target.app', 'App')}</span>
          <select
            className={inputClass}
            value={targetApp}
            disabled={readOnly}
            onChange={(event) => update({ targetApp: event.target.value, targetModel: '', targetRecordId: '', targetLabel: '' })}
          >
            <option value="">{tr('calendar.target.no_app', 'No app')}</option>
            {(catalog?.apps ?? []).map((app) => (
              <option key={app.id} value={app.id}>{app.title || app.id}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-[var(--kg-text-muted)]">{tr('calendar.target.model', 'Model')}</span>
          <select
            className={inputClass}
            value={targetModel}
            disabled={readOnly || !targetApp || models.length === 0}
            onChange={(event) => update({ targetModel: event.target.value, targetRecordId: '', targetLabel: '' })}
          >
            <option value="">{tr('calendar.target.no_model', 'No model')}</option>
            {models.map((model) => (
              <option key={`${model.app}.${model.model}`} value={model.model}>{model.label}</option>
            ))}
          </select>
        </div>
      </div>
      {targetApp && targetModel ? (
        <TargetRecordPicker
          app={targetApp}
          model={targetModel}
          value={targetRecordId}
          valueLabel={targetLabel || targetRecordId}
          disabled={readOnly}
          onChange={(next) => update({ targetRecordId: next.id, targetLabel: next.label })}
          emptyLabel={tr('calendar.target.no_record', 'No related record')}
          placeholder={tr('calendar.target.select_record', 'Select a record…')}
        />
      ) : null}
    </div>
  )
}

registerFieldWidget('calendarDateTime', DateTimeWidget)
registerFieldWidget('calendarTarget', TargetWidget)
