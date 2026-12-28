import { useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn, t } from '@/lib'
import { evaluateCalculations } from './calculator'
import { slugify, uniqueName } from './designer-model'
import type { CalculationDef, Definition } from './form-api'

type Props = {
  definition: Definition
  onChange: (calculations: CalculationDef[]) => void
}

const SELECT_CLASS =
  'h-9 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] px-2 text-sm'

function allQuestionKeys(definition: Definition) {
  const keys: string[] = []
  for (const page of definition.pages ?? []) {
    for (const question of page.elements ?? []) {
      if (question.name) keys.push(question.name)
    }
  }
  return keys
}

function CalcKeyField({
  initial,
  taken,
  onCommit,
}: {
  initial: string
  taken: Set<string>
  onCommit: (next: string) => void
}) {
  const [value, setValue] = useState(initial)

  const commit = () => {
    const next = value.trim()
    if (!next || next === initial) {
      setValue(initial)
      return
    }
    onCommit(uniqueName(slugify(next, initial), taken))
  }

  return (
    <Input
      value={value}
      dir="ltr"
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
      className="h-9 max-w-48 font-mono text-xs"
      aria-label={t('forms.calc.key')}
    />
  )
}

type CardProps = {
  calc: CalculationDef
  index: number
  calcs: CalculationDef[]
  error: string
  onPatch: (index: number, patch: Partial<CalculationDef>) => void
  onSetPrimary: (index: number, primary: boolean) => void
  onRemove: (index: number) => void
}

function CalculationCard({ calc, index, calcs, error, onPatch, onSetPrimary, onRemove }: CardProps) {
  const taken = useMemo(
    () => new Set(calcs.filter((_, i) => i !== index).map((c) => c.key)),
    [calcs, index],
  )
  const formula = calc.expression ?? ''
  const isFormula = Boolean(formula.trim())

  return (
    <div className="space-y-2 rounded-xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={calc.label ?? ''}
          onChange={(event) => onPatch(index, { label: event.target.value })}
          placeholder={t('forms.calc.label')}
          aria-label={t('forms.calc.label')}
          className="min-w-40 flex-1"
        />
        <select
          value={calc.format ?? 'number'}
          onChange={(event) => onPatch(index, { format: event.target.value })}
          className={SELECT_CLASS}
          aria-label={t('forms.calc.format')}
        >
          <option value="currency">{t('forms.calc.format_currency')}</option>
          <option value="number">{t('forms.calc.format_number')}</option>
        </select>
        <label className="flex items-center gap-1.5 text-sm">
          <input
            type="checkbox"
            checked={Boolean(calc.primary)}
            onChange={(event) => onSetPrimary(index, event.target.checked)}
            className="size-4 accent-[var(--kg-accent)]"
          />
          {t('forms.calc.primary')}
        </label>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onRemove(index)}
          aria-label={t('forms.calc.delete')}
          title={t('forms.calc.delete')}
        >
          <Trash2 className="size-4 text-[var(--kg-danger)]" />
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex items-center gap-2">
          <span className="text-xs text-[var(--kg-text-muted)]">{t('forms.calc.key')}</span>
          <CalcKeyField
            key={calc.key}
            initial={calc.key}
            taken={taken}
            onCommit={(next) => onPatch(index, { key: next })}
          />
        </div>
        <label className="flex items-center gap-2">
          <span className="text-xs text-[var(--kg-text-muted)]">{t('forms.calc.base_value')}</span>
          <Input
            type="number"
            value={calc.baseValue ?? ''}
            dir="ltr"
            disabled={isFormula}
            onChange={(event) => onPatch(index, { baseValue: Number(event.target.value) || 0 })}
            placeholder="0"
            aria-label={t('forms.calc.base_value')}
            className={cn('h-9 w-44 text-sm', isFormula && 'opacity-60')}
          />
        </label>
      </div>

      <Input
        value={formula}
        onChange={(event) => onPatch(index, { expression: event.target.value })}
        placeholder={t('forms.calc.expression_placeholder')}
        dir="ltr"
        aria-label={t('forms.calc.formula')}
        className={cn('font-mono text-xs', error && 'border-[var(--kg-danger)]')}
      />
      {error ? (
        <p className="text-xs text-[var(--kg-danger)]">
          {t('forms.calc.syntax_error')}: <span dir="ltr">{error}</span>
        </p>
      ) : null}
    </div>
  )
}

export function DesignerCalculations({ definition, onChange }: Props) {
  const calcs = definition.calculations ?? []
  const questionKeys = allQuestionKeys(definition)

  const preview = useMemo(() => evaluateCalculations(definition, {}), [definition])

  const update = (next: CalculationDef[]) => onChange(next)

  const patch = (index: number, changes: Partial<CalculationDef>) => {
    update(calcs.map((calc, i) => (i === index ? { ...calc, ...changes } : calc)))
  }

  const setPrimary = (index: number, primary: boolean) => {
    update(calcs.map((calc, i) => ({ ...calc, primary: i === index ? primary : false })))
  }

  const remove = (index: number) => {
    update(calcs.filter((_, i) => i !== index))
  }

  const add = () => {
    const taken = new Set(calcs.map((calc) => calc.key))
    const next: CalculationDef = {
      key: uniqueName('calculation', taken),
      label: '',
      baseValue: 0,
      format: calcs.length === 0 ? 'currency' : 'number',
      primary: calcs.length === 0,
    }
    update([...calcs, next])
  }

  const errorFor = (key: string) => preview.errors.find((err) => err.key === key)?.message ?? ''

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <section className="space-y-2 rounded-2xl border border-[var(--kg-border)] bg-[var(--kg-bg)] p-4 text-sm text-[var(--kg-text-muted)]">
        <p>{t('forms.calc.help')}</p>
        {questionKeys.length > 0 ? (
          <p className="flex flex-wrap items-center gap-1.5">
            <span>{t('forms.calc.questions')}:</span>
            {questionKeys.map((key) => (
              <code
                key={key}
                dir="ltr"
                className="rounded bg-[var(--kg-surface)] px-1.5 py-0.5 font-mono text-xs text-[var(--kg-text)]"
              >
                {key}
              </code>
            ))}
          </p>
        ) : null}
      </section>

      {calcs.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--kg-border)] px-4 py-8 text-center text-sm text-[var(--kg-text-muted)]">
          {t('forms.calc.empty')}
        </p>
      ) : (
        <div className="space-y-3">
          {calcs.map((calc, index) => (
            <CalculationCard
              key={index}
              calc={calc}
              index={index}
              calcs={calcs}
              error={errorFor(calc.key)}
              onPatch={patch}
              onSetPrimary={setPrimary}
              onRemove={remove}
            />
          ))}
        </div>
      )}

      <Button type="button" variant="secondary" onClick={add}>
        <Plus className="size-4" />
        {t('forms.calc.add')}
      </Button>
    </div>
  )
}
