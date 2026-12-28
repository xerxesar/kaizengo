import { useMemo } from 'react'
import { Survey } from 'survey-react-ui'
import { cn } from '@/lib'
import { buildSurveyModel, formsLocale } from './survey-setup'
import { normalizeDefinitionData } from './form-json'
import './public-survey.css'

type Props = {
  definition: unknown
  answers: Record<string, unknown>
  className?: string
}

/** Read-only SurveyJS display of a saved response's answers. */
export function SurveyResponseSummary({ definition, answers, className }: Props) {
  const locale = formsLocale()
  const model = useMemo(() => {
    const normalized = normalizeDefinitionData(definition).definition
    const survey = buildSurveyModel(normalized, locale)
    survey.mode = 'display'
    survey.readOnly = true
    survey.showProgressBar = false
    survey.showNavigationButtons = false
    survey.showCompletedPage = false
    survey.questionsOnPageMode = 'singlePage'
    survey.data = { ...answers }
    return survey
  }, [definition, answers, locale])

  return (
    <div className={cn('kg-public-survey kg-survey-summary', className)}>
      <Survey model={model} />
    </div>
  )
}
