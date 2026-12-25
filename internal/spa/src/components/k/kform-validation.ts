import type { ModelField } from '@/lib/model-client'

export type FormMessageFn = (
  key: string,
  fallback: string,
  vars?: Record<string, string | number>,
) => string

const NUMERIC_TYPES = new Set(['int', 'number', 'float', 'decimal', 'monetary'])

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    return name in vars ? String(vars[name]) : match
  })
}

/** True when a draft value satisfies a field's presence requirement. */
export function hasFieldValue(field: ModelField, value: unknown): boolean {
  if (value == null) return false
  switch ((field.type ?? 'string').toLowerCase()) {
    case 'bool':
    case 'boolean':
      return true
    case 'int':
    case 'number':
    case 'float':
    case 'decimal':
    case 'monetary':
      return value !== '' && !Number.isNaN(Number(value))
    case 'many2many':
    case 'one2many':
      return Array.isArray(value) ? value.length > 0 : String(value).trim() !== ''
    default:
      return String(value).trim() !== ''
  }
}

export function valuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => valuesEqual(item, b[index]))
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const aRecord = a as Record<string, unknown>
    const bRecord = b as Record<string, unknown>
    const aKeys = Object.keys(aRecord)
    const bKeys = Object.keys(bRecord)
    return (
      aKeys.length === bKeys.length &&
      aKeys.every((key) => valuesEqual(aRecord[key], bRecord[key]))
    )
  }
  return false
}

export function dirtyFieldKeys(
  fields: ModelField[],
  draft: Record<string, unknown>,
  baseline: Record<string, unknown>,
): string[] {
  return fields
    .filter((field) => !field.readonly && !valuesEqual(draft[field.key], baseline[field.key]))
    .map((field) => field.key)
}

export function validateField(
  field: ModelField,
  value: unknown,
  label: string,
  msg: FormMessageFn,
): string | null {
  if (field.readonly) return null
  const required = Boolean(field.required)
  if (!hasFieldValue(field, value)) {
    if (!required) return null
    return msg('k.validate.required', '{label} is required.', { label })
  }

  const type = (field.type ?? 'string').toLowerCase()
  if (type === 'bool' || type === 'boolean') return null

  const text = String(value ?? '')
  const rules = field.validate

  if (rules?.minLength && text.length < rules.minLength) {
    return msg(
      'k.validate.min_length',
      '{label} must be at least {min} characters.',
      { label, min: rules.minLength },
    )
  }
  if (rules?.maxLength && text.length > rules.maxLength) {
    return msg(
      'k.validate.max_length',
      '{label} must be at most {max} characters.',
      { label, max: rules.maxLength },
    )
  }
  if (rules?.pattern) {
    try {
      const pattern = new RegExp(rules.pattern)
      if (!pattern.test(text)) {
        return msg('k.validate.pattern', '{label} has an invalid format.', { label })
      }
    } catch {
      /* invalid spec pattern is ignored on the client */
    }
  }

  if (NUMERIC_TYPES.has(type)) {
    const numeric = Number(text)
    if (text.trim() === '' || !Number.isFinite(numeric)) {
      return msg('k.validate.number', '{label} must be a number.', { label })
    }
    if (type === 'int' && !Number.isInteger(numeric)) {
      return msg('k.validate.integer', '{label} must be a whole number.', { label })
    }
    if (rules?.min != null && numeric < rules.min) {
      return msg('k.validate.min', '{label} must be at least {min}.', {
        label,
        min: rules.min,
      })
    }
    if (rules?.max != null && numeric > rules.max) {
      return msg('k.validate.max', '{label} must be at most {max}.', {
        label,
        max: rules.max,
      })
    }
  }

  return null
}

export function validateFields(
  fields: ModelField[],
  draft: Record<string, unknown>,
  labelOf: (field: ModelField) => string,
  msg: FormMessageFn,
): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const field of fields) {
    const error = validateField(field, draft[field.key], labelOf(field), msg)
    if (error) errors[field.key] = error
  }
  return errors
}

/** Helper for callers that interpolate i18n messages. */
export function formatFormMessage(
  template: string,
  vars?: Record<string, string | number>,
): string {
  return interpolate(template, vars)
}
