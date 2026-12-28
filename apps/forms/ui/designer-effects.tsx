import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { t } from '@/lib'
import type { CalculationDef, ChoiceEffectDef } from './form-api'

const SELECT_CLASS =
  'h-8 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] px-2 text-xs'
const INPUT_CLASS =
  'h-8 w-28 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] px-2 text-xs'

type Props = {
  effects: ChoiceEffectDef[]
  calculations: CalculationDef[]
  onChange: (effects: ChoiceEffectDef[]) => void
}

/** Per-option calculation effects: add / subtract / reset a calculation value. */
export function ChoiceEffectsEditor({ effects, calculations, onChange }: Props) {
  const valueCalculations = calculations.filter(
    (calc) => typeof calc.key === 'string' && calc.key.trim() && !(calc.expression ?? '').trim(),
  )

  const update = (index: number, patch: Partial<ChoiceEffectDef>) => {
    onChange(effects.map((effect, i) => (i === index ? { ...effect, ...patch } : effect)))
  }

  const add = () => {
    const first = valueCalculations[0]
    if (!first) return
    onChange([...effects, { calculation: first.key, operation: 'add', value: 0 }])
  }

  const remove = (index: number) => {
    onChange(effects.filter((_, i) => i !== index))
  }

  if (valueCalculations.length === 0) {
    return <p className="text-xs text-[var(--kg-text-muted)]">{t('forms.effects.none')}</p>
  }

  return (
    <div className="space-y-1.5" onClick={(event) => event.stopPropagation()}>
      {effects.map((effect, index) => (
        <div key={index} className="flex flex-wrap items-center gap-1.5">
          <select
            value={effect.calculation}
            onChange={(event) => update(index, { calculation: event.target.value })}
            className={SELECT_CLASS}
            aria-label={t('forms.effects.calculation')}
          >
            {!valueCalculations.some((calc) => calc.key === effect.calculation) && effect.calculation ? (
              <option value={effect.calculation}>{effect.calculation}</option>
            ) : null}
            {valueCalculations.map((calc) => (
              <option key={calc.key} value={calc.key}>
                {calc.label || calc.key}
              </option>
            ))}
          </select>
          <select
            value={effect.operation}
            onChange={(event) => update(index, { operation: event.target.value })}
            className={SELECT_CLASS}
            aria-label={t('forms.effects.operation')}
          >
            <option value="add">{t('forms.effects.add_op')}</option>
            <option value="subtract">{t('forms.effects.subtract_op')}</option>
            <option value="reset">{t('forms.effects.reset_op')}</option>
          </select>
          {effect.operation !== 'reset' ? (
            <input
              type="number"
              value={effect.value ?? 0}
              dir="ltr"
              onChange={(event) => update(index, { value: Number(event.target.value) || 0 })}
              className={INPUT_CLASS}
              placeholder={t('forms.effects.value')}
              aria-label={t('forms.effects.value')}
            />
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 px-0"
            onClick={() => remove(index)}
            aria-label={t('forms.effects.remove')}
            title={t('forms.effects.remove')}
          >
            <Trash2 className="size-3.5 text-[var(--kg-danger)]" />
          </Button>
        </div>
      ))}
      <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={add}>
        <Plus className="size-3.5" />
        {t('forms.effects.add')}
      </Button>
    </div>
  )
}
