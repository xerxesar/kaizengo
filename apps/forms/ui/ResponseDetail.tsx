import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { gqlFetch } from '@/lib/auth'
import { useI18n } from '@/lib'
import { formatCalendarValue } from '@/lib/calendar-runtime'
import { enumBadgeVariant } from '@/lib/labels'
import { readRecordFromUrl } from '@/lib/open-record'
import { LOAD_FORM, LOAD_RESPONSE, type FormRecord, type ResponseRecord } from './form-api'
import { normalizeDefinitionData } from './form-json'
import { SurveyResponseSummary } from './SurveyResponseSummary'
import { evaluateCalculations, formatCalcNumber } from './calculator'
import { CalcSummary } from './CalcSummary'
import { formsLocale } from './survey-setup'

type Loaded = {
  response: ResponseRecord
  form: FormRecord
}

function parseJsonObject(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      /* ignore malformed legacy payloads */
    }
  }
  return {}
}

function formatDate(raw: unknown, locale: string) {
  if (!raw) return ''
  const date = new Date(String(raw))
  if (Number.isNaN(date.getTime())) return ''
  return formatCalendarValue(String(raw), { dateStyle: 'medium', timeStyle: 'short', locale })
}

export default function ResponseDetail() {
  const i18n = useI18n()
  const locale = i18n.translator.locale
  const [responseId] = useState(() => readRecordFromUrl()['forms.response'] ?? '')
  const [data, setData] = useState<Loaded | null>(null)
  const [loading, setLoading] = useState(Boolean(responseId))
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    if (!responseId) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError('')
    void (async () => {
      const responseData = await gqlFetch<{ formsResponse: ResponseRecord }>(LOAD_RESPONSE, {
        id: responseId,
      })
      const response = responseData.formsResponse
      if (!response) throw new Error(i18n.t('forms.response.not_found'))
      const formData = await gqlFetch<{ formsQuestionForm: FormRecord }>(LOAD_FORM, {
        id: response.formId,
      })
      const form = formData.formsQuestionForm
      if (!form) throw new Error(i18n.t('forms.public.not_found'))
      return { response, form }
    })()
      .then((loaded) => {
        if (!cancelled) setData(loaded)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // i18n only supplies labels inside the loader; locale changes reload the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [responseId, reloadToken])

  const answers = useMemo(
    () => (data ? parseJsonObject(data.response.answers) : {}),
    [data],
  )
  const definition = useMemo(
    () => (data ? normalizeDefinitionData(data.form.definition).definition : { pages: [] }),
    [data],
  )
  const calcResult = useMemo(() => {
    if (!data) return null
    const result = evaluateCalculations(definition, answers)
    return result.primaryKey ? result : null
  }, [data, definition, answers])

  if (!responseId) {
    return (
      <main className="mx-auto w-full max-w-4xl px-4 py-5 sm:px-6">
        <div className="rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-6 text-center">
          <p className="text-sm text-[var(--kg-text-muted)]">
            {i18n.t('forms.response.not_found')}
          </p>
        </div>
      </main>
    )
  }

  if (loading) {
    return (
      <main className="mx-auto w-full max-w-4xl px-4 py-5 sm:px-6">
        <div className="flex items-center gap-2 rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-6 text-sm text-[var(--kg-text-muted)]">
          <Loader2 className="size-4 animate-spin" />
          <span>{i18n.t('forms.response.loading')}</span>
        </div>
      </main>
    )
  }

  if (error || !data) {
    return (
      <main className="mx-auto w-full max-w-4xl px-4 py-5 sm:px-6">
        <div className="flex flex-col items-start gap-3 rounded-[var(--kg-radius-lg)] border border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] p-4 text-sm text-[var(--kg-danger)]">
          <p className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{error || i18n.t('forms.response.not_found')}</span>
          </p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setReloadToken((n) => n + 1)}
          >
            <RefreshCw className="size-3.5" />
            {i18n.t('forms.responses.retry')}
          </Button>
        </div>
      </main>
    )
  }

  const { response, form } = data
  const status = String(response.status ?? '').trim()
  const statusKey = status ? `forms.status.${status}` : ''
  const statusText = statusKey && i18n.t(statusKey) !== statusKey ? i18n.t(statusKey) : status
  const title = response.title || form.title || i18n.t('forms.form.response')
  const date = formatDate(response.approvedAt || response.updatedAt, locale)

  const currencyKey = `forms.currency.${form.currency || 'IRR'}`
  const currencyLabel = i18n.t(currencyKey) === currencyKey ? form.currency || 'IRR' : i18n.t(currencyKey)

  const customerRows: Array<{ label: string; value: string }> = [
    { label: i18n.t('forms.field.customerCompany'), value: String(response.customerCompany ?? '').trim() },
    { label: i18n.t('forms.field.customerName'), value: String(response.customerName ?? '').trim() },
    { label: i18n.t('forms.field.customerPhone'), value: String(response.customerPhone ?? '').trim() },
    { label: i18n.t('forms.field.customerEmail'), value: String(response.customerEmail ?? '').trim() },
    { label: i18n.t('forms.field.customerNote'), value: String(response.customerNote ?? '').trim() },
  ].filter((row) => row.value)

  const total = Number(response.total ?? 0)
  const surveyLocale = formsLocale()

  return (
    <main className="mx-auto flex w-full max-w-[80rem] flex-1 flex-col gap-4 px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-xl font-semibold leading-snug text-[var(--kg-text)]">
            {title}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--kg-text-muted)]">
            <span>{form.title}</span>
            {date ? <span>· {date}</span> : null}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {status ? (
            <Badge variant={enumBadgeVariant(status)}>{statusText}</Badge>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setReloadToken((n) => n + 1)}
          >
            <RefreshCw className="size-3.5" />
            {i18n.t('forms.responses.refresh')}
          </Button>
        </div>
      </header>

      {customerRows.length > 0 || Number.isFinite(total) ? (
        <section className="rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4 shadow-[var(--kg-shadow-sm)] sm:p-5">
          <h2 className="text-sm font-semibold text-[var(--kg-text)]">
            {i18n.t('forms.response.details')}
          </h2>
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {Number.isFinite(total) && total > 0 ? (
              <div className="flex flex-col gap-0.5">
                <dt className="text-xs text-[var(--kg-text-muted)]">{i18n.t('forms.field.total')}</dt>
                <dd className="font-semibold tabular-nums">
                  {formatCalcNumber(total, locale)} {currencyLabel}
                </dd>
              </div>
            ) : null}
            {customerRows.map((row) => (
              <div key={row.label} className="flex min-w-0 flex-col gap-0.5">
                <dt className="text-xs text-[var(--kg-text-muted)]">{row.label}</dt>
                <dd className="whitespace-pre-wrap break-words">{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {calcResult ? (
        <section className="rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4 shadow-[var(--kg-shadow-sm)] sm:p-5">
          <h2 className="mb-3 text-sm font-semibold text-[var(--kg-text)]">
            {i18n.t('forms.form.summary')}
          </h2>
          <CalcSummary
            definition={definition}
            result={calcResult}
            currency={currencyLabel}
            locale={surveyLocale}
          />
        </section>
      ) : null}

      <section className="rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4 shadow-[var(--kg-shadow-sm)] sm:p-6">
        <h2 className="mb-4 text-sm font-semibold text-[var(--kg-text)]">
          {i18n.t('forms.field.answersSummary')}
        </h2>
        {Object.keys(answers).length > 0 ? (
          <SurveyResponseSummary definition={form.definition} answers={answers} />
        ) : (
          <p className="text-sm text-[var(--kg-text-muted)]">—</p>
        )}
      </section>
    </main>
  )
}
