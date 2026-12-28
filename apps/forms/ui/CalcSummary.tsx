import { cn } from '@/lib'
import { formCalculations, formatCalcValue, type CalcResult } from './calculator'
import type { Definition } from './form-api'

type Props = {
  definition: Definition
  result: CalcResult
  currency: string
  locale: string
  className?: string
  compact?: boolean
  /** When set, compact mode collapses secondary values behind a <details> toggle. */
  secondaryToggleLabel?: string
}

/**
 * Shows the primary calculation as a headline value and every other
 * calculation as a secondary row. Renders nothing when the form defines no
 * calculations.
 */
export function CalcSummary({
  definition,
  result,
  currency,
  locale,
  className,
  compact,
  secondaryToggleLabel,
}: Props) {
  const calcs = formCalculations(definition)
  if (calcs.length === 0) return null

  const primaryCalc = calcs.find((calc) => calc.key === result.primaryKey)
  if (!primaryCalc) return null

  const primaryValue = result.values[result.primaryKey] ?? 0
  const primaryFormat = primaryCalc.format || 'currency'
  const primaryLabel = primaryCalc.label || primaryCalc.key

  const secondary = calcs.filter(
    (calc) => calc.key !== result.primaryKey && result.values[calc.key] != null,
  )

  const secondaryLabel = (calc: (typeof secondary)[number]) => calc.label || calc.key
  const secondaryValue = (calc: (typeof secondary)[number]) =>
    formatCalcValue(
      result.values[calc.key] ?? 0,
      calc.format || 'number',
      currency,
      locale,
    )

  const compactSecondary =
    secondary.length > 0 ? (
      <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-xs min-[420px]:grid-cols-2 sm:text-sm">
        {secondary.map((calc) => (
          <div key={calc.key} className="flex min-w-0 items-baseline justify-between gap-3">
            <dt className="min-w-0 text-[var(--kg-text-muted)]">{secondaryLabel(calc)}</dt>
            <dd className="shrink-0 font-medium tabular-nums">{secondaryValue(calc)}</dd>
          </div>
        ))}
      </dl>
    ) : null

  return (
    <div className={cn('space-y-1', className)}>
      <div
        className={cn(
          compact
            ? 'flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5'
            : 'space-y-1',
        )}
      >
        <p className={cn('text-[var(--kg-text-muted)]', compact ? 'text-xs sm:text-sm' : 'text-sm')}>
          {primaryLabel}
        </p>
        <p
          className={cn(
            'font-semibold tracking-tight tabular-nums',
            compact ? 'text-base sm:text-lg' : 'text-xl sm:text-2xl',
          )}
        >
          {formatCalcValue(primaryValue, primaryFormat, currency, locale)}
        </p>
      </div>
      {compact
        ? secondary.length > 0 &&
          (secondaryToggleLabel ? (
            <details className="group">
              <summary className="mt-1 cursor-pointer list-none text-xs font-medium text-[var(--kg-text-muted)] transition-colors hover:text-[var(--kg-text)]">
                {secondaryToggleLabel}
              </summary>
              {compactSecondary}
            </details>
          ) : (
            compactSecondary
          ))
        : secondary.length > 0 && (
            <dl className="mt-1 space-y-0.5 text-sm">
              {secondary.map((calc) => (
                <div
                  key={calc.key}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"
                >
                  <dt className="text-[var(--kg-text-muted)]">{secondaryLabel(calc)}</dt>
                  <dd className="font-medium tabular-nums">{secondaryValue(calc)}</dd>
                </div>
              ))}
            </dl>
          )}
    </div>
  )
}
