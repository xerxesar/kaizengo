import { useState, type ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getKFormContext } from './kform-context'
import { fieldErrorClass, fieldHintClass, fieldLabelClass } from '@/lib/styles/classes'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { formatFormMessage, validateField } from './kform-validation'

type Props = {
  field: string
  label: string
  required?: boolean
  hint?: string
  error?: string
  placeholder?: string
  type?: string
  children?: ReactNode
}

export function KFormField(props: Props) {
  const form = getKFormContext()
  const i18n = getI18n()
  const [localError, setLocalError] = useState<string | null>(null)
  const fieldDef = form.fields.find((item) => item.key === props.field)
  const isRequired = props.required ?? fieldDef?.required ?? false
  const error = props.error ?? localError ?? undefined
  const errorId = error ? `kform-field-error-${props.field}` : undefined

  function validate() {
    if (!fieldDef || fieldDef.readonly) return
    const message = validateField(
      fieldDef,
      form.draft[props.field],
      props.label,
      (key, fallback, vars) =>
        formatFormMessage(translateOr(i18n.t, [key], fallback), vars),
    )
    setLocalError(message)
  }

  return (
    <div
      className="flex min-w-[12rem] flex-1 flex-col gap-1"
      data-kform-field={props.field}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null
        if (next && event.currentTarget.contains(next)) return
        validate()
      }}
    >
      <Label className={fieldLabelClass}>
        {props.label}
        {isRequired ? <span className="text-[var(--kg-danger)]"> *</span> : null}
      </Label>
      {props.children ?? (
        <KInput
          placeholder={props.placeholder}
          type={props.type}
          field={props.field}
          invalid={Boolean(error)}
          describedBy={errorId}
        />
      )}
      {props.hint && !error ? <p className={fieldHintClass}>{props.hint}</p> : null}
      {error ? (
        <p id={errorId} role="alert" className={fieldErrorClass}>
          {error}
        </p>
      ) : null}
    </div>
  )
}

function KInput(props: {
  placeholder?: string
  type?: string
  field: string
  invalid?: boolean
  describedBy?: string
}) {
  const form = getKFormContext()
  const value = String(form.draft[props.field] ?? '')

  return (
    <Input
      type={props.type ?? 'text'}
      placeholder={props.placeholder}
      value={value}
      aria-invalid={props.invalid || undefined}
      aria-describedby={props.describedBy}
      onChange={(e) => form.setValue(props.field, e.target.value)}
    />
  )
}
