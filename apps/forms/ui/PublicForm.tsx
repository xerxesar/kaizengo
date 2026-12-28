import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Check, CheckCircle2, Clock, Info, Loader2, RefreshCw } from 'lucide-react'
import { Survey } from 'survey-react-ui'
import { Button } from '@/components/ui/button'
import { t } from '@/lib'
import { buildSurveyModel, formsLocale } from './survey-setup'
import { evaluateCalculations } from './calculator'
import { uploadPublicImage, wireSurveyUploads } from './uploads'
import { CalcSummary } from './CalcSummary'
import { normalizeDefinitionData } from './form-json'
import type { Definition } from './form-api'
import './public-survey.css'

type FormMeta = {
  id: string
  title: string
  description: string
  currency: string
  definition: unknown
}

type ResponsePayload = {
  id: string
  title: string
  status: string
  total: number
  calculations?: Record<string, number>
  answers: Record<string, unknown>
  approvedAt?: string
}

type PublicPayload = {
  form: FormMeta
  response: ResponsePayload | null
  expired: boolean
}

type SurveyData = Record<string, unknown>

type LoadError = 'not_found' | 'error'

type SummaryRow = { label: string; value: string }
type SummarySection = { title: string; rows: SummaryRow[] }

function formatAnswerValue(element: Record<string, unknown>, raw: unknown): string {
  if (raw == null) return ''
  const choices = Array.isArray(element.choices)
    ? (element.choices as Array<Record<string, unknown>>)
    : []
  const labelFor = (value: unknown) => {
    const key = String(value)
    const choice = choices.find((c) => String(c.value) === key)
    return (choice && typeof choice.text === 'string' ? choice.text : key).trim()
  }
  const objectLabel = (value: Record<string, unknown>) =>
    String(value.fileName ?? value.name ?? value.title ?? value.url ?? '').trim()

  if (Array.isArray(raw)) {
    return raw
      .map((item) =>
        item && typeof item === 'object'
          ? objectLabel(item as Record<string, unknown>)
          : labelFor(item),
      )
      .filter(Boolean)
      .join('، ')
  }
  if (typeof raw === 'object') {
    return objectLabel(raw as Record<string, unknown>)
  }
  const text = String(raw).trim()
  if (!text) return ''
  return choices.length > 0 ? labelFor(text) : text
}

function summarizeAnswers(definition: Definition, answers: SurveyData): SummarySection[] {
  const sections: SummarySection[] = []
  for (const page of definition.pages) {
    const rows: SummaryRow[] = []
    for (const element of (page.elements ?? []) as unknown as Array<Record<string, unknown>>) {
      if (!element || element.type === 'html') continue
      const name = typeof element.name === 'string' ? element.name : ''
      if (!name) continue
      const value = formatAnswerValue(element, answers[name])
      if (!value) continue
      const label =
        typeof element.title === 'string' && element.title.trim() ? element.title.trim() : name
      rows.push({ label, value })
    }
    if (rows.length > 0) sections.push({ title: page.title ?? '', rows })
  }
  return sections
}

class PublicApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'PublicApiError'
    this.status = status
  }
}

const SAVE_DEBOUNCE_MS = 900

function currencyLabel(code: string) {
  const label = t(`forms.currency.${code}`)
  return label === `forms.currency.${code}` ? code : label
}

function storedResponseId(token: string) {
  try {
    return localStorage.getItem(`forms.response.${token}`) ?? ''
  } catch {
    return ''
  }
}

function storeResponseId(token: string, id: string) {
  try {
    if (id) localStorage.setItem(`forms.response.${token}`, id)
    else localStorage.removeItem(`forms.response.${token}`)
  } catch {
    /* ignore private-mode storage failures */
  }
}

async function fetchPublic(token: string, responseId: string): Promise<PublicPayload> {
  const suffix = responseId ? `?responseId=${encodeURIComponent(responseId)}` : ''
  let res: Response
  try {
    res = await fetch(`/api/forms/public/${encodeURIComponent(token)}${suffix}`)
  } catch (e) {
    throw new PublicApiError(e instanceof Error ? e.message : t('forms.public.load_error_desc'), 0)
  }
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new PublicApiError(body.error ?? t('forms.public.not_found'), res.status)
  }
  return body as PublicPayload
}

async function postPublic(
  token: string,
  path: string,
  answers: SurveyData,
  responseId: string,
): Promise<{ total: number; status: string; responseId: string; calculations?: Record<string, number> }> {
  let res: Response
  try {
    res = await fetch(`/api/forms/public/${encodeURIComponent(token)}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers, responseId: responseId || undefined }),
    })
  } catch (e) {
    throw new PublicApiError(e instanceof Error ? e.message : t('forms.public.load_error_desc'), 0)
  }
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error ?? t('forms.public.not_found'))
  return body as { total: number; status: string; responseId: string; calculations?: Record<string, number> }
}

function PublicPage({ children }: { children: React.ReactNode }) {
  return <div className="kg-app kg-public-page w-full">{children}</div>
}

function CenteredMessage({
  icon,
  title,
  children,
  action,
}: {
  icon: React.ReactNode
  title: string
  children?: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <main className="kg-public-center">
      <div
        role="status"
        className="w-full max-w-md rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-6 text-center shadow-[var(--kg-shadow-sm)] sm:p-8"
      >
        <div className="mx-auto flex size-11 items-center justify-center rounded-full bg-[var(--kg-primary-subtle)] text-[var(--kg-primary)]">
          {icon}
        </div>
        <h1 className="mt-4 text-lg font-semibold tracking-tight text-balance sm:text-xl">{title}</h1>
        {children ? (
          <div className="mt-2 text-sm leading-relaxed text-[var(--kg-text-muted)] text-pretty">{children}</div>
        ) : null}
        {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
      </div>
    </main>
  )
}

function StatusBanner({
  tone,
  icon,
  children,
}: {
  tone: 'success' | 'muted'
  icon: React.ReactNode
  children: React.ReactNode
}) {
  const toneClass =
    tone === 'success'
      ? 'border-[var(--kg-success-border)] bg-[var(--kg-success-bg)] text-[var(--kg-success)]'
      : 'border-[var(--kg-border)] bg-[var(--kg-surface)] text-[var(--kg-text-muted)]'
  return (
    <div className={`mt-5 flex items-start gap-2.5 rounded-[var(--kg-radius)] border p-3 text-sm sm:items-center ${toneClass}`}>
      {icon}
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export default function PublicForm({ token }: { token: string }) {
  const [payload, setPayload] = useState<PublicPayload | null>(null)
  const [answers, setAnswers] = useState<SurveyData>({})
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [actionError, setActionError] = useState('')
  const [loadError, setLoadError] = useState<LoadError | null>(null)
  const [approved, setApproved] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [step, setStep] = useState({ current: 1, total: 1 })

  const responseIdRef = useRef('')
  const savingRef = useRef(false)
  const pendingSaveRef = useRef<SurveyData | null>(null)
  const saveTimerRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    let cancelled = false

    setPayload(null)
    setLoadError(null)

    fetchPublic(token, storedResponseId(token))
      .then((data) => {
        if (cancelled) return
        setPayload(data)
        responseIdRef.current = data.response?.id ?? ''
        setAnswers(data.response?.answers ? { ...data.response.answers } : {})
        // A finalized response must not be resumed as a draft next visit.
        if (!data.response || data.response.status === 'approved' || data.response.status === 'rejected') {
          storeResponseId(token, '')
        }
      })
      .catch((e: unknown) => {
        if (cancelled) return
        const status = e instanceof PublicApiError ? e.status : 0
        const retryable = status === 0 || status === 429 || status >= 500
        setLoadError(retryable ? 'error' : 'not_found')
      })

    return () => {
      cancelled = true
    }
  }, [token, attempt])

  const form = payload?.form
  const definition = useMemo<Definition>(
    () => (form ? normalizeDefinitionData(form.definition).definition : { pages: [] }),
    [form],
  )

  const model = useMemo(() => {
    if (!payload) return null
    const survey = buildSurveyModel(definition, formsLocale())
    // Progress is rendered by the page shell so it always follows the app's
    // design system regardless of the SurveyJS theme.
    survey.showProgressBar = false
    if (payload.response?.answers) {
      survey.data = { ...payload.response.answers }
    }
    const loaded = payload.response
    survey.readOnly = Boolean(
      payload.expired || loaded?.status === 'approved' || loaded?.status === 'rejected',
    )
    return survey
    // Rebuild only when the form/visit identity changes, not on every save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload?.form.id, payload?.response?.id])

  const calcResult = useMemo(() => {
    if (!form) return null
    return evaluateCalculations(definition, answers)
  }, [definition, form, answers])

  const answerSections = useMemo(() => summarizeAnswers(definition, answers), [definition, answers])

  useEffect(() => {
    if (!model || !form) return

    let completed = false

    const syncStep = () => {
      const total = model.visiblePageCount || model.pageCount || 1
      const current = Math.min(total, Math.max(1, model.currentPageNo + 1))
      setStep((prev) => (prev.current === current && prev.total === total ? prev : { current, total }))
    }

    syncStep()

    const applyResponse = (id: string) => {
      responseIdRef.current = id
      storeResponseId(token, id)
    }

    const saveDraft = async (initial: SurveyData) => {
      if (savingRef.current) {
        pendingSaveRef.current = initial
        return
      }
      if (completed) return
      savingRef.current = true
      setBusy(true)
      setActionError('')
      let next: SurveyData | null = initial
      try {
        while (next && !completed) {
          pendingSaveRef.current = null
          const res = await postPublic(token, '/answers', next, responseIdRef.current)
          if (completed) return
          applyResponse(res.responseId)
          setSaved(true)
          next = pendingSaveRef.current
        }
      } catch (e) {
        pendingSaveRef.current = null
        if (!completed) {
          setActionError(e instanceof Error ? e.message : t('forms.public.not_found'))
        }
      } finally {
        savingRef.current = false
        if (!completed) setBusy(false)
      }
    }

    const scheduleSave = (data: SurveyData) => {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = window.setTimeout(() => void saveDraft(data), SAVE_DEBOUNCE_MS)
    }

    const onValueChanged = () => {
      const data = { ...(model.data as SurveyData) }
      setAnswers(data)
      setSaved(false)
      setActionError('')
      syncStep()
      if (!model.readOnly) scheduleSave(data)
    }

    const onComplete = async () => {
      window.clearTimeout(saveTimerRef.current)
      pendingSaveRef.current = null
      setBusy(true)
      setActionError('')
      try {
        const data = { ...(model.data as SurveyData) }
        await postPublic(token, '/approve', data, responseIdRef.current)
        completed = true
        storeResponseId(token, '')
        setAnswers(data)
        setApproved(true)
      } catch (e) {
        setActionError(e instanceof Error ? e.message : t('forms.public.not_found'))
      } finally {
        setBusy(false)
      }
    }

    model.onCurrentPageChanged.add(syncStep)
    model.onValueChanged.add(onValueChanged)
    model.onComplete.add(onComplete)
    const unwireUploads = wireSurveyUploads(model, async (file) => (await uploadPublicImage(token, file)).url)
    return () => {
      model.onCurrentPageChanged.remove(syncStep)
      model.onValueChanged.remove(onValueChanged)
      model.onComplete.remove(onComplete)
      unwireUploads()
      window.clearTimeout(saveTimerRef.current)
    }
  }, [model, form, token])

  if (!token) {
    return (
      <PublicPage>
        <CenteredMessage icon={<AlertCircle className="size-6" />} title={t('forms.public.not_found')} />
      </PublicPage>
    )
  }

  if (loadError) {
    const transient = loadError === 'error'
    return (
      <PublicPage>
        <CenteredMessage
          icon={<AlertCircle className="size-6" />}
          title={transient ? t('forms.public.load_error_title') : t('forms.public.not_found')}
          action={
            transient ? (
              <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
                <RefreshCw className="size-4" />
                {t('forms.public.retry')}
              </Button>
            ) : undefined
          }
        >
          {transient ? <p>{t('forms.public.load_error_desc')}</p> : null}
        </CenteredMessage>
      </PublicPage>
    )
  }

  if (!payload || !form) {
    return (
      <PublicPage>
        <CenteredMessage
          icon={<Loader2 className="size-6 animate-spin" />}
          title={t('forms.public.loading')}
        />
      </PublicPage>
    )
  }

  const { response } = payload
  const locale = formsLocale()
  const currency = currencyLabel(form.currency || '')
  const isApproved = response?.status === 'approved' || approved

  if (payload.expired && response?.status !== 'approved' && !approved) {
    return (
      <PublicPage>
        <CenteredMessage icon={<Clock className="size-6" />} title={t('forms.public.expired_title')}>
          <p>{t('forms.public.expired_desc')}</p>
        </CenteredMessage>
      </PublicPage>
    )
  }

  if (isApproved) {
    return (
      <PublicPage>
        <main className="kg-public-main">
          <div className="mx-auto w-full max-w-2xl space-y-5">
            <div className="rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-6 text-center shadow-[var(--kg-shadow-sm)] sm:p-10">
              <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-[var(--kg-success-bg)] text-[var(--kg-success)]">
                <CheckCircle2 className="size-7" />
              </div>
              <h1 className="mt-4 text-xl font-semibold tracking-tight text-balance sm:text-2xl">
                {t('forms.public.approved_title')}
              </h1>
              <p className="mx-auto mt-2.5 max-w-md text-sm leading-relaxed text-[var(--kg-text-muted)] text-pretty">
                {t('forms.public.approved_desc')}
              </p>
              {calcResult ? (
                <div className="mt-6 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-bg)] p-4 text-start sm:p-5">
                  <CalcSummary definition={definition} result={calcResult} currency={currency} locale={locale} />
                </div>
              ) : null}
            </div>

            {answerSections.length > 0 ? (
              <section className="rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-5 text-start shadow-[var(--kg-shadow-sm)] sm:p-6">
                <h2 className="text-base font-semibold">{t('forms.public.summary_title')}</h2>
                <div className="mt-4 space-y-5">
                  {answerSections.map((section, sectionIndex) => (
                    <div key={`${section.title}-${sectionIndex}`}>
                      {section.title ? (
                        <h3 className="text-xs font-semibold text-[var(--kg-text-muted)]">
                          {section.title}
                        </h3>
                      ) : null}
                      <dl className="mt-2 space-y-2">
                        {section.rows.map((row, rowIndex) => (
                          <div
                            key={`${row.label}-${rowIndex}`}
                            className="grid gap-0.5 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] sm:gap-4"
                          >
                            <dt className="text-[var(--kg-text-muted)]">{row.label}</dt>
                            <dd className="font-medium leading-relaxed break-words whitespace-pre-wrap">
                              {row.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        </main>
      </PublicPage>
    )
  }

  const readOnly = Boolean(
    payload.expired || response?.status === 'approved' || response?.status === 'rejected',
  )
  const showFooter = Boolean(calcResult) || Boolean(actionError) || (!readOnly && (busy || saved))
  const showProgress = Boolean(definition.showProgressBar) && step.total > 1
  const progressPercent = Math.round((step.current / step.total) * 100)

  return (
    <PublicPage>
      <main className="kg-public-main">
        <header className="mb-5 sm:mb-6">
          <h1 className="text-lg font-semibold leading-snug tracking-tight text-balance sm:text-xl">
            {form.title}
          </h1>
          {form.description ? (
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--kg-text-muted)] text-pretty">
              {form.description}
            </p>
          ) : null}
          {response?.status === 'rejected' ? (
            <StatusBanner tone="muted" icon={<Info className="mt-0.5 size-5 shrink-0 sm:mt-0" />}>
              <p>{t('forms.public.readonly_note')}</p>
            </StatusBanner>
          ) : null}
        </header>

        <section
          aria-label={form.title}
          className="rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4 shadow-[var(--kg-shadow-sm)] sm:p-6 md:p-8"
        >
          {showProgress ? (
            <div className="mb-5 sm:mb-6">
              <div className="mb-2 flex items-center justify-between gap-3 text-xs font-medium text-[var(--kg-text-muted)]">
                <span>{t('forms.wizard.step_of', step.current, step.total)}</span>
                <span className="tabular-nums">{progressPercent}%</span>
              </div>
              <div
                className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--kg-surface-muted)]"
                role="progressbar"
                aria-label={t('forms.wizard.step_of', step.current, step.total)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercent}
              >
                <div
                  className="h-full rounded-full bg-[var(--kg-primary)] transition-[width] duration-300 ease-out"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          ) : null}
          {model ? (
            <div className="kg-public-survey">
              <Survey model={model} />
            </div>
          ) : null}
        </section>

        {showFooter ? (
          <div
            className="sticky bottom-0 z-20 mt-5 sm:mt-6"
            style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
          >
            <div className="rounded-[var(--kg-radius-lg)] border border-[var(--kg-border)] bg-[var(--kg-surface)]/95 p-3 shadow-[var(--kg-shadow)] backdrop-blur sm:p-4">
              {actionError ? (
                <p
                  role="alert"
                  className="mb-3 flex items-start gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] px-3 py-2 text-sm text-[var(--kg-danger)]"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <span className="min-w-0 break-words">{actionError}</span>
                </p>
              ) : null}
              <div className="flex flex-col gap-2">
                {calcResult ? (
                  <CalcSummary
                    definition={definition}
                    result={calcResult}
                    currency={currency}
                    locale={locale}
                    compact
                    secondaryToggleLabel={t('forms.public.breakdown')}
                  />
                ) : null}
                {!readOnly && (busy || saved) ? (
                  <div
                    className="flex items-center gap-1.5 text-xs text-[var(--kg-text-muted)]"
                    aria-live="polite"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="size-3.5 animate-spin" />
                        <span>{t('forms.wizard.saving')}</span>
                      </>
                    ) : (
                      <>
                        <Check className="size-3.5 text-[var(--kg-success)]" />
                        <span>{t('forms.wizard.draft_saved')}</span>
                      </>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </main>
    </PublicPage>
  )
}
