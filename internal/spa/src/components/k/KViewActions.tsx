import { useMemo, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Inbox,
  ListChecks,
  Loader2,
  MapPin,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  Trash2,
  Undo2,
  Upload,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import type { ModelViewAction } from '@/lib/model-client'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { gqlFetch } from '@/lib/auth'
import { isNamespaced, resolveCqrsRef } from '@/lib/namespace'
import { recordMatchesDomain } from '@/lib/record-domain'
import { useIsMobile } from '@/lib/media-query'
import { useScreenRecordOptional } from './k-screen-record'

function resolveCommand(ownerApp: string, command: string) {
  const trimmed = command.trim()
  const ref = isNamespaced(trimmed) ? trimmed : `${ownerApp}.${trimmed}`
  return resolveCqrsRef(ref)
}

function buildActionArgs(
  record: Record<string, unknown>,
  spec: ModelViewAction,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const templates =
    spec.args && typeof spec.args === 'object' ? (spec.args as Record<string, unknown>) : {}
  for (const [key, template] of Object.entries(templates)) {
    if (
      typeof template === 'string' &&
      !template.startsWith('$.') &&
      template === key &&
      key in record
    ) {
      out[key] = record[key]
      continue
    }
    if (typeof template === 'string' && template.startsWith('$.record.')) {
      const field = template.slice('$.record.'.length)
      out[key] = record[field]
      continue
    }
    out[key] = template
  }
  const templatesDefineId =
    templates && typeof templates === 'object' && Object.prototype.hasOwnProperty.call(templates, 'id')
  if (
    !templatesDefineId &&
    !('id' in out) &&
    record.id != null &&
    String(record.id).trim()
  ) {
    out.id = record.id
  }
  return out
}

function commandArgVarType(key: string, value: unknown): string {
  if (key === 'id') return 'ID!'
  if (typeof value === 'boolean') return 'Boolean!'
  if (typeof value === 'number') return Number.isInteger(value) ? 'Int!' : 'Float!'
  if (Array.isArray(value)) return '[ID!]!'
  return 'String!'
}

function coerceCommandArg(value: unknown): unknown {
  if (typeof value === 'boolean' || typeof value === 'number') return value
  if (Array.isArray(value)) return value
  return value == null ? '' : String(value)
}

async function invokeCommand(field: string, args: Record<string, unknown>) {
  const keys = Object.keys(args)
  const varDefs = keys.map((key) => `$${key}: ${commandArgVarType(key, args[key])}`)
  const callArgs = keys.map((key) => `${key}: $${key}`)
  const variables: Record<string, unknown> = {}
  for (const key of keys) {
    variables[key] = coerceCommandArg(args[key])
  }
  const selection = 'id'
  await gqlFetch(
    `mutation (${varDefs.join(', ')}) { ${field}(${callArgs.join(', ')}) { ${selection} } }`,
    variables,
  )
}

type UseKViewActionsOptions = {
  onError?: (message: string) => void
}

export function viewActionKey(action: ModelViewAction): string {
  return action.id?.trim() || action.command
}

export function viewActionLabel(
  action: ModelViewAction,
  i18n: ReturnType<typeof getI18n>,
): string {
  const label = action.labelKey
    ? translateOr(i18n.t, [action.labelKey], action.label ?? action.labelKey)
    : (action.label ?? action.command)
  return label || action.command
}

export function isDangerViewAction(action: ModelViewAction): boolean {
  return action.variant?.trim().toLowerCase() === 'danger'
}

export type ViewActionTone = 'primary' | 'success' | 'warning' | 'info' | 'danger' | 'neutral'

function actionTokens(action: ModelViewAction): string {
  return [action.id, action.command, action.labelKey, action.label]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

export function viewActionTone(action: ModelViewAction): ViewActionTone {
  const explicit = action.variant?.trim().toLowerCase()
  if (explicit === 'danger' || explicit === 'success' || explicit === 'warning' || explicit === 'info') {
    return explicit
  }
  if (explicit === 'primary') return 'primary'
  if (explicit === 'secondary' || explicit === 'ghost' || explicit === 'neutral') return 'neutral'

  const tokens = actionTokens(action)
  if (/\b(delete|remove|discard|destroy|unlink|purge|drop|reject|refuse|deny|fail)\b/.test(tokens)) {
    return 'danger'
  }
  if (/\b(return|revert|undo|reset|reopen|back|restore|retry|rerun|resend|hold|suspend)\b/.test(tokens)) {
    return 'warning'
  }
  if (/\b(approve|accept|confirm|complete|finish|validate|done|resolve|enable|activate|install|publish|submit|receive)\b/.test(tokens)) {
    return 'success'
  }
  if (/\b(start|play|begin|run|execute|launch|create|new|add|post|insert|register)\b/.test(tokens)) {
    return 'primary'
  }
  if (/\b(send|upload|forward|dispatch|transfer|prepare|check|verify|review|list|sync|refresh|reload|generate|edit|update|revise|modify|change|rename|view|open|show|details|inspect|print|export|download|configure|settings)\b/.test(tokens)) {
    return 'info'
  }
  return 'neutral'
}

export function viewActionIcon(action: ModelViewAction): LucideIcon {
  const tokens = actionTokens(action)
  if (/\b(reject|refuse|deny|fail)\b/.test(tokens)) return XCircle
  if (/\b(cancel|close|abort)\b/.test(tokens)) return X
  if (/\b(delete|remove|discard|destroy|unlink|purge|drop)\b/.test(tokens)) return Trash2
  if (/\b(dismiss)\b/.test(tokens)) return Ban
  if (/\b(reset|retry|rerun|reload|sync|refresh)\b/.test(tokens)) return RotateCcw
  if (/\b(return|revert|undo|back|restore|reopen|resend)\b/.test(tokens)) return Undo2
  if (/\b(receive|inbox)\b/.test(tokens)) return Inbox
  if (/\b(approve|accept|confirm|complete|finish|validate|done|resolve|submit)\b/.test(tokens)) return CheckCircle2
  if (/\b(install|enable|activate|publish)\b/.test(tokens)) return CheckCircle2
  if (/\b(start|play|begin|run|execute|launch)\b/.test(tokens)) return Play
  if (/\b(send|forward|dispatch|transfer)\b/.test(tokens)) return Send
  if (/\b(upload)\b/.test(tokens)) return Upload
  if (/\b(download|export)\b/.test(tokens)) return Download
  if (/\b(prepare|check|verify|review|list)\b/.test(tokens)) return ListChecks
  if (/\b(edit|update|revise|modify|change|rename|pencil)\b/.test(tokens)) return Pencil
  if (/\b(create|new|add|post|insert|register)\b/.test(tokens)) return Plus
  if (/\b(map|location)\b/.test(tokens)) return MapPin
  if (/\b(view|open|show|details|inspect|eye)\b/.test(tokens)) return Eye
  if (/\b(print)\b/.test(tokens)) return Printer
  if (/\b(configure|settings)\b/.test(tokens)) return Settings
  return ArrowRight
}

export function viewActionButtonVariant(
  action: ModelViewAction,
  layout: 'row' | 'header' | 'footer' = 'row',
): 'primary' | 'secondary' | 'success' | 'warning' | 'info' | 'danger' | 'danger-soft' {
  const tone = viewActionTone(action)
  if (tone === 'danger') return layout === 'row' ? 'danger-soft' : 'danger'
  if (tone === 'neutral') return 'secondary'
  return tone
}

function viewActionToneText(action: ModelViewAction): string {
  switch (viewActionTone(action)) {
    case 'danger':
      return 'text-[var(--kg-danger)]'
    case 'warning':
      return 'text-[var(--kg-warning)]'
    case 'success':
      return 'text-[var(--kg-success)]'
    case 'primary':
      return 'text-[var(--kg-primary)]'
    case 'info':
      return 'text-[var(--kg-info)]'
    default:
      return 'text-[var(--kg-text-secondary)]'
  }
}

export function useKViewActions(
  ownerApp: string,
  actions: ModelViewAction[] | null | undefined,
  options?: UseKViewActionsOptions,
) {
  const screen = useScreenRecordOptional()
  const i18n = getI18n()
  const mobile = useIsMobile()
  const [busyId, setBusyId] = useState('')

  const visible = useMemo(
    () =>
      (actions ?? []).filter(
        (action) => action.command?.trim() && action.canExecute !== false,
      ),
    [actions],
  )

  function commandRefFor(action: ModelViewAction) {
    const app = ownerApp.trim()
    if (!app) throw new Error('action owner app is missing')
    return resolveCommand(app, action.command)
  }

  async function run(record: Record<string, unknown>, action: ModelViewAction) {
    setBusyId(viewActionKey(action))
    try {
      const ref = commandRefFor(action)
      const args = buildActionArgs(record, action)
      await invokeCommand(ref.field, args)
      screen?.notifyDataChanged()
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      options?.onError?.(message)
    } finally {
      setBusyId('')
    }
  }

  async function runMany(records: Record<string, unknown>[], action: ModelViewAction) {
    if (!records.length) return
    setBusyId(viewActionKey(action))
    let executed = 0
    try {
      const ref = commandRefFor(action)
      for (const record of records) {
        await invokeCommand(ref.field, buildActionArgs(record, action))
        executed += 1
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      options?.onError?.(message)
    } finally {
      if (executed > 0) screen?.notifyDataChanged()
      setBusyId('')
    }
  }

  function visibleForRecord(record: Record<string, unknown>) {
    return visible.filter((action) => recordMatchesDomain(record, action.domain))
  }

  function hasForRecord(record: Record<string, unknown>) {
    return visibleForRecord(record).length > 0
  }

  function eligibleActions(records: Record<string, unknown>[]): ModelViewAction[] {
    if (!records.length) return []
    return visible.filter((action) =>
      records.every((record) => recordMatchesDomain(record, action.domain)),
    )
  }

  function rowActionButton(
    record: Record<string, unknown>,
    action: ModelViewAction,
    compactLabel = false,
  ) {
    const key = viewActionKey(action)
    const label = viewActionLabel(action, i18n)
    const Icon = viewActionIcon(action)
    const busy = busyId === key
    return (
      <Button
        key={key}
        type="button"
        size="sm"
        variant={viewActionButtonVariant(action, 'row')}
        disabled={busy}
        title={label}
        aria-label={label}
        aria-busy={busy || undefined}
        className={cn(
          'h-7 shrink-0 gap-1.5 rounded-[var(--kg-radius-pill)] px-2.5 text-xs shadow-none',
          compactLabel ? 'max-w-[9rem]' : 'max-w-[11rem]',
        )}
        onClick={(event) => {
          event.stopPropagation()
          void run(record, action)
        }}
      >
        {busy ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />
        ) : (
          <Icon className="size-3.5 shrink-0" aria-hidden />
        )}
        <span className="min-w-0 truncate">{label}</span>
      </Button>
    )
  }

  function rowIconActionButton(record: Record<string, unknown>, action: ModelViewAction) {
    const key = viewActionKey(action)
    const label = viewActionLabel(action, i18n)
    const Icon = viewActionIcon(action)
    const busy = busyId === key
    return (
      <Button
        key={key}
        type="button"
        size="sm"
        variant="ghost"
        disabled={busy}
        title={label}
        aria-label={label}
        aria-busy={busy || undefined}
        className="h-7 w-7 shrink-0 rounded-full px-0 text-[var(--kg-text-secondary)] hover:bg-[var(--kg-surface-hover)] hover:text-[var(--kg-text)]"
        onClick={(event) => {
          event.stopPropagation()
          void run(record, action)
        }}
      >
        {busy ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />
        ) : (
          <Icon className={cn('size-4 shrink-0', viewActionToneText(action))} aria-hidden />
        )}
      </Button>
    )
  }

  function rowMobilePrimaryButton(record: Record<string, unknown>, action: ModelViewAction) {
    const key = viewActionKey(action)
    const label = viewActionLabel(action, i18n)
    const Icon = viewActionIcon(action)
    const busy = busyId === key
    return (
      <Button
        key={key}
        type="button"
        size="sm"
        variant={viewActionButtonVariant(action, 'row')}
        disabled={busy}
        title={label}
        aria-label={label}
        aria-busy={busy || undefined}
        className="h-7 w-7 shrink-0 rounded-full px-0 shadow-none"
        onClick={(event) => {
          event.stopPropagation()
          void run(record, action)
        }}
      >
        {busy ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />
        ) : (
          <Icon className="size-3.5 shrink-0" aria-hidden />
        )}
      </Button>
    )
  }

  function renderRowActions(
    record: Record<string, unknown>,
    actions: ModelViewAction[],
  ): ReactNode {
    const [primary, ...secondary] = actions
    if (!primary) return null
    const moreLabel = translateOr(i18n.t, ['k.table.more_actions'], 'More actions')

    if (mobile) {
      return (
        <div
          className="flex items-center justify-end gap-0.5 whitespace-nowrap"
          onClick={(event) => event.stopPropagation()}
        >
          {rowMobilePrimaryButton(record, primary)}
          {secondary.length ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  title={moreLabel}
                  aria-label={moreLabel}
                  className="h-7 w-7 shrink-0 rounded-full px-0 text-[var(--kg-text-secondary)] hover:bg-[var(--kg-surface-hover)] hover:text-[var(--kg-text)]"
                >
                  <MoreHorizontal className="size-4" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {secondary.map((action) => {
                  const key = viewActionKey(action)
                  const label = viewActionLabel(action, i18n)
                  const Icon = viewActionIcon(action)
                  const busy = busyId === key
                  return (
                    <DropdownMenuItem
                      key={key}
                      disabled={busy}
                      className="gap-2"
                      onSelect={() => {
                        if (!busy) void run(record, action)
                      }}
                    >
                      {busy ? (
                        <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />
                      ) : (
                        <Icon
                          className={cn('size-4 shrink-0', viewActionToneText(action))}
                          aria-hidden
                        />
                      )}
                      <span className="truncate">{label}</span>
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      )
    }

    const inlineSecondary = secondary.slice(0, 1)
    const overflow = secondary.slice(1)
    return (
      <div
        className="flex items-center justify-end gap-0.5 whitespace-nowrap"
        onClick={(event) => event.stopPropagation()}
      >
        {rowActionButton(record, primary, secondary.length > 0)}
        {inlineSecondary.map((action) => rowIconActionButton(record, action))}
        {overflow.length ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                title={moreLabel}
                aria-label={moreLabel}
                className="h-7 w-7 shrink-0 rounded-full px-0 text-[var(--kg-text-secondary)] hover:bg-[var(--kg-surface-hover)] hover:text-[var(--kg-text)]"
              >
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {overflow.map((action) => {
                const key = viewActionKey(action)
                const label = viewActionLabel(action, i18n)
                const Icon = viewActionIcon(action)
                const busy = busyId === key
                return (
                  <DropdownMenuItem
                    key={key}
                    disabled={busy}
                    className="gap-2"
                    onSelect={() => {
                      if (!busy) void run(record, action)
                    }}
                  >
                    {busy ? (
                      <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />
                    ) : (
                      <Icon
                        className={cn('size-4 shrink-0', viewActionToneText(action))}
                        aria-hidden
                      />
                    )}
                    <span className="truncate">{label}</span>
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    )
  }

  function renderForRecord(
    record: Record<string, unknown>,
    layout: 'row' | 'header' | 'footer' = 'row',
  ): ReactNode {
    const items = visibleForRecord(record)
    if (!items.length) return null
    if (layout === 'row') return renderRowActions(record, items)

    return (
      <div className="flex flex-wrap items-center gap-2">
        {items.map((action) => {
          const key = viewActionKey(action)
          const label = viewActionLabel(action, i18n)
          const Icon = viewActionIcon(action)
          const busy = busyId === key
          return (
            <Button
              key={key}
              type="button"
              size="sm"
              variant={viewActionButtonVariant(action, layout)}
              disabled={busy}
              title={label}
              aria-label={label}
              aria-busy={busy || undefined}
              className={cn('shrink-0 gap-1.5 px-3')}
              onClick={(event) => {
                event.stopPropagation()
                void run(record, action)
              }}
            >
              {busy ? (
                <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />
              ) : (
                <Icon className="size-3.5 shrink-0" aria-hidden />
              )}
              <span>{label}</span>
            </Button>
          )
        })}
      </div>
    )
  }

  return { renderForRecord, hasForRecord, eligibleActions, runMany, busyId }
}