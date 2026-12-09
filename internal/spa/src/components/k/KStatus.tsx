import { Check } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { registerFieldWidget, type FieldWidgetProps } from '@/lib/field-widgets'
import { enumBadgeVariant, titleCase } from '@/lib/labels'
import { cn } from '@/lib/utils'

export type KStatusProps = {
  value?: unknown
  /** Ordered states. The value names the active one. */
  steps?: string[]
  /** `form` draws every step (badge when `readOnly`). `collection` draws a badge. */
  surface?: 'form' | 'collection'
  readOnly?: boolean
  label?: string
  className?: string
}

function text(value: unknown): string {
  if (value == null) return ''
  return String(value).trim()
}

function stepsOf(steps: string[] | undefined, current: string): string[] {
  const list = (steps ?? []).map((step) => step.trim()).filter(Boolean)
  if (!current) return list
  if (list.some((step) => step.toLowerCase() === current.toLowerCase())) return list
  return [...list, current]
}

function statusBadge(current: string, className?: string) {
  if (!current) return null
  return (
    <Badge variant={enumBadgeVariant(current)} className={className}>
      {titleCase(current)}
    </Badge>
  )
}

/** Status of one record: a stepper on an editable form, a badge in lists and read-only forms. */
export function KStatus(props: KStatusProps) {
  const current = text(props.value)
  if (props.surface === 'collection' || (props.surface === 'form' && props.readOnly)) {
    return statusBadge(current, props.className)
  }

  const steps = stepsOf(props.steps, current)
  const index = steps.findIndex((step) => step.toLowerCase() === current.toLowerCase())
  return (
    <ol
      className={cn('m-0 flex list-none flex-wrap items-center gap-y-2 p-0', props.className)}
      aria-label={props.label || 'Status'}
    >
      {steps.map((step, i) => {
        const state = index < 0 ? 'upcoming' : i < index ? 'done' : i === index ? 'current' : 'upcoming'
        const danger = state === 'current' && enumBadgeVariant(step) === 'danger'
        return (
          <li
            key={`${step}-${i}`}
            className="flex items-center"
            aria-current={state === 'current' ? 'step' : undefined}
          >
            {i > 0 ? (
              <span
                aria-hidden
                className={cn(
                  'mx-2 h-px w-5 shrink-0',
                  state === 'upcoming' ? 'bg-[var(--kg-border)]' : 'bg-[var(--kg-primary)]',
                )}
              />
            ) : null}
            <span className="inline-flex items-center gap-1.5">
              <span
                className={cn(
                  'grid h-5 w-5 shrink-0 place-items-center rounded-[var(--kg-radius)] border text-[10px] font-semibold',
                  state === 'done' &&
                    'border-[var(--kg-success)] bg-[var(--kg-success-bg)] text-[var(--kg-success)]',
                  state === 'current' &&
                    !danger &&
                    'border-[var(--kg-primary)] bg-[var(--kg-primary)] text-[var(--kg-on-primary,white)]',
                  state === 'current' &&
                    danger &&
                    'border-[var(--kg-danger)] bg-[var(--kg-danger)] text-[var(--kg-on-primary,white)]',
                  state === 'upcoming' &&
                    'border-[var(--kg-border)] bg-[var(--kg-surface)] text-[var(--kg-text-muted)]',
                )}
              >
                {state === 'done' ? <Check className="h-3 w-3" strokeWidth={3} /> : i + 1}
              </span>
              <span
                className={cn(
                  'text-xs',
                  state === 'current' && 'font-semibold text-[var(--kg-text)]',
                  state === 'done' && 'text-[var(--kg-text-secondary)]',
                  state === 'upcoming' && 'text-[var(--kg-text-muted)]',
                )}
              >
                {titleCase(step)}
              </span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function StatusWidget(props: FieldWidgetProps) {
  return (
    <KStatus
      value={props.value}
      steps={props.field.values}
      surface={props.surface ?? 'form'}
      readOnly={props.readOnly}
      label={props.field.label}
    />
  )
}

function BadgeWidget(props: FieldWidgetProps) {
  return statusBadge(text(props.value), undefined)
}

registerFieldWidget('status', StatusWidget)
registerFieldWidget('badge', BadgeWidget)
