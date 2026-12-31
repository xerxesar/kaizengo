import { useEffect, useState } from 'react'
import { AlertCircle, ExternalLink, Inbox, Loader2, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel'
import { listModelRecordsPage, useI18n } from '@/lib'
import { formatCalendarValue } from '@/lib/calendar-runtime'
import { enumBadgeVariant } from '@/lib/labels'
import { openModelCollection, openModelRecordForm } from '@/lib/open-model-view'
import { formatCalcNumber } from './calculator'

type ResponseRow = {
  id: string
  title?: string | null
  status?: string | null
  customerCompany?: string | null
  customerName?: string | null
  total?: number | string | null
  updatedAt?: string | null
}

type Props = {
  formId: string
  currency: string
}

function responseDomain(formId: string) {
  return JSON.stringify([['formId', '=', formId]])
}

function formatDate(raw: unknown, locale: string) {
  if (!raw) return ''
  const date = new Date(String(raw))
  if (Number.isNaN(date.getTime())) return ''
  return formatCalendarValue(String(raw), { dateStyle: 'medium', locale })
}

/** Related pane for the form designer: responses submitted for the current form. */
export function FormResponsesPanel({ formId, currency }: Props) {
  const i18n = useI18n()
  const locale = i18n.translator.locale
  const [items, setItems] = useState<ResponseRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    if (!formId) {
      setItems([])
      setTotal(0)
      setLoading(false)
      setError('')
      return
    }
    let cancelled = false
    setLoading(true)
    setError('')
    void listModelRecordsPage(
      'forms',
      'response',
      ['id', 'title', 'status', 'customerCompany', 'customerName', 'total', 'updatedAt'],
      {
        page: 1,
        pageSize: 25,
        domain: responseDomain(formId),
        orderBy: ['updatedAt:desc'],
      },
    )
      .then((page) => {
        if (cancelled) return
        setItems(page.items as ResponseRow[])
        setTotal(page.total)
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
  }, [formId, reloadToken])

  const currencyLabel = (() => {
    const key = `forms.currency.${currency}`
    const label = i18n.t(key)
    return label === key ? currency : label
  })()

  const statusLabel = (status: string | null | undefined) => {
    const value = String(status ?? '').trim()
    if (!value) return ''
    const key = `forms.status.${value}`
    const label = i18n.t(key)
    return label === key ? value : label
  }

  const openAll = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!formId) return
    openModelCollection(
      { app: 'forms', model: 'response', domain: responseDomain(formId) },
      event,
    )
  }

  return (
    <Panel className="w-full">
      <PanelHeader>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Inbox className="size-3.5 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
          <h2 className="truncate text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-secondary)]">
            {i18n.t('forms.menu.responses')}
          </h2>
          {loading ? (
            <Loader2 className="size-3.5 shrink-0 animate-spin text-[var(--kg-text-muted)]" aria-hidden />
          ) : formId ? (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--kg-surface)] px-1.5 text-[10px] font-semibold tabular-nums text-[var(--kg-text-secondary)]">
              {total}
            </span>
          ) : null}
        </div>
        {formId ? (
          <>
            <button
              type="button"
              onClick={() => setReloadToken((n) => n + 1)}
              className="grid size-7 place-items-center rounded-[var(--kg-radius-sm)] text-[var(--kg-text-muted)] transition-colors hover:bg-[var(--kg-surface)] hover:text-[var(--kg-text)]"
              title={i18n.t('forms.responses.refresh')}
              aria-label={i18n.t('forms.responses.refresh')}
            >
              <RefreshCw className="size-3.5" aria-hidden />
            </button>
            <button
              type="button"
              onClick={openAll}
              className="grid size-7 place-items-center rounded-[var(--kg-radius-sm)] text-[var(--kg-text-muted)] transition-colors hover:bg-[var(--kg-surface)] hover:text-[var(--kg-text)]"
              title={i18n.t('forms.responses.open_all')}
              aria-label={i18n.t('forms.responses.open_all')}
            >
              <ExternalLink className="size-3.5" aria-hidden />
            </button>
          </>
        ) : null}
      </PanelHeader>
      <PanelBody className="gap-0 p-0">
        {!formId ? (
          <div className="px-4 py-6 text-center text-xs leading-5 text-[var(--kg-text-muted)]">
            {i18n.t('forms.responses.save_first')}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
            <span className="grid size-8 place-items-center rounded-full bg-[var(--kg-danger-bg)] text-[var(--kg-danger)]">
              <AlertCircle className="size-4" aria-hidden />
            </span>
            <p className="text-xs font-medium text-[var(--kg-text)]">
              {i18n.t('forms.responses.error')}
            </p>
            <p className="max-w-full break-words text-xs text-[var(--kg-text-muted)]">{error}</p>
            <button
              type="button"
              onClick={() => setReloadToken((n) => n + 1)}
              className="mt-1 inline-flex items-center gap-1.5 rounded-[var(--kg-radius-sm)] border border-[var(--kg-border)] px-2.5 py-1 text-xs text-[var(--kg-text-secondary)] hover:bg-[var(--kg-surface-hover)]"
            >
              <RefreshCw className="size-3 h-3" aria-hidden />
              {i18n.t('forms.responses.retry')}
            </button>
          </div>
        ) : loading && items.length === 0 ? (
          <div className="flex flex-col gap-2 p-2" role="status" aria-label={i18n.t('forms.responses.loading')}>
            {[0, 1].map((item) => (
              <div
                key={item}
                className="space-y-2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] px-3 py-2.5"
              >
                <div className="h-3 w-2/3 animate-pulse rounded bg-[var(--kg-surface-muted)]" />
                <div className="h-2.5 w-1/2 animate-pulse rounded bg-[var(--kg-surface-muted)]" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
            <span className="grid size-8 place-items-center rounded-full bg-[var(--kg-surface-muted)] text-[var(--kg-text-muted)]">
              <Inbox className="size-4" aria-hidden />
            </span>
            <p className="text-xs text-[var(--kg-text-muted)]">
              {i18n.t('forms.responses.empty')}
            </p>
          </div>
        ) : (
          <ul className="m-0 flex max-h-[24rem] list-none flex-col divide-y divide-[var(--kg-border-subtle)] overflow-y-auto p-0">
            {items.map((row) => {
              const id = String(row.id ?? '').trim()
              if (!id) return null
              const status = String(row.status ?? '').trim()
              const amount = Number(row.total ?? 0)
              const date = formatDate(row.updatedAt, locale)
              const title = row.title || row.customerName || row.customerCompany || id
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={(event) =>
                      openModelRecordForm({ app: 'forms', model: 'response', id }, event)
                    }
                    className="flex w-full min-w-0 flex-col gap-1 px-3 py-2.5 text-start transition-colors hover:bg-[var(--kg-surface-hover)]"
                  >
                    <span className="flex min-w-0 items-start justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-medium text-[var(--kg-text)]">
                        {title}
                      </span>
                      {status ? (
                        <Badge variant={enumBadgeVariant(status)} className="shrink-0">
                          {statusLabel(status)}
                        </Badge>
                      ) : null}
                    </span>
                    <span className="flex min-w-0 items-center justify-between gap-2 text-xs text-[var(--kg-text-muted)]">
                      <span>{date}</span>
                      {Number.isFinite(amount) && amount > 0 ? (
                        <span className="shrink-0 tabular-nums" dir="auto">
                          {formatCalcNumber(amount, locale)} {currencyLabel}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </PanelBody>
    </Panel>
  )
}
