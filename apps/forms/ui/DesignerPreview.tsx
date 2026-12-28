import { useEffect, useMemo, useState } from 'react'
import { Survey } from 'survey-react-ui'
import { t } from '@/lib'
import { buildSurveyModel, formsLocale } from './survey-setup'
import { evaluateCalculations } from './calculator'
import { uploadStaffImage, wireSurveyUploads } from './uploads'
import { CalcSummary } from './CalcSummary'
import type { Definition, FormMeta } from './form-api'
import './public-survey.css'

type Props = {
  definition: Definition
  meta: FormMeta
}

function currencyLabel(code: string) {
  const label = t(`forms.currency.${code}`)
  return label === `forms.currency.${code}` ? code : label
}

/** Live SurveyJS preview of the designed form plus its calculated values. */
export function DesignerPreview({ definition, meta }: Props) {
  const locale = formsLocale()
  const definitionJson = JSON.stringify(definition)
  const model = useMemo(() => buildSurveyModel(definition, locale), [definitionJson, locale])
  const [answers, setAnswers] = useState<Record<string, unknown>>({})

  useEffect(() => {
    const onChanged = () => setAnswers({ ...(model.data as Record<string, unknown>) })
    model.onValueChanged.add(onChanged)
    const unwireUploads = wireSurveyUploads(model, async (file) => (await uploadStaffImage(file)).url)
    return () => {
      model.onValueChanged.remove(onChanged)
      unwireUploads()
    }
  }, [model])

  const result = useMemo(
    () => evaluateCalculations(definition, answers),
    [definition, answers],
  )

  return (
    <section className="mx-auto w-full max-w-[80rem] space-y-4">
      <div className="rounded-2xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4 sm:p-6">
        <div className="kg-public-survey">{model ? <Survey model={model} /> : null}</div>
      </div>
      <div className="rounded-2xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4 sm:p-6">
        <CalcSummary
          definition={definition}
          result={result}
          currency={currencyLabel(meta.currency || 'IRR')}
          locale={locale}
        />
        {result.errors.length > 0 ? (
          <ul className="mt-3 space-y-1 text-sm text-[var(--kg-danger)]">
            {result.errors.map((err) => (
              <li key={err.key}>
                <span className="font-mono" dir="ltr">{err.key}</span>: {err.message}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  )
}
