import { useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { ModelViewAction } from '@/lib/model-client'
import { getI18n } from '@/lib/i18n-context'
import { translateOr } from '@/lib/labels'
import { gqlFetch } from '@/lib/auth'
import { isNamespaced, resolveCqrsRef } from '@/lib/namespace'
import { recordMatchesDomain } from '@/lib/record-domain'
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
  const selection = keys.includes('id') ? 'id status' : 'id'
  await gqlFetch(
    `mutation (${varDefs.join(', ')}) { ${field}(${callArgs.join(', ')}) { ${selection} } }`,
    variables,
  )
}

type UseKViewActionsOptions = {
  onError?: (message: string) => void
}

export function useKViewActions(
  ownerApp: string,
  actions: ModelViewAction[] | null | undefined,
  options?: UseKViewActionsOptions,
) {
  const screen = useScreenRecordOptional()
  const i18n = getI18n()
  const [busyId, setBusyId] = useState('')

  const visible = useMemo(
    () => (actions ?? []).filter((action) => action.command?.trim()),
    [actions],
  )

  async function run(record: Record<string, unknown>, action: ModelViewAction) {
    const id = action.id?.trim() || action.command
    setBusyId(id)
    try {
      const app = ownerApp.trim()
      if (!app) {
        throw new Error('action owner app is missing')
      }
      const ref = resolveCommand(app, action.command)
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

  function visibleForRecord(record: Record<string, unknown>) {
    return visible.filter((action) => recordMatchesDomain(record, action.domain))
  }

  function hasForRecord(record: Record<string, unknown>) {
    return visibleForRecord(record).length > 0
  }

  function renderForRecord(
    record: Record<string, unknown>,
    layout: 'row' | 'header' | 'footer' = 'row',
  ): ReactNode {
    const items = visibleForRecord(record)
    if (!items.length) return null
    return (
      <div
        className={
          layout === 'header' || layout === 'footer'
            ? 'flex flex-wrap items-center gap-2'
            : 'flex flex-wrap items-center justify-end gap-1'
        }
      >
        {items.map((action) => {
          const key = action.id?.trim() || action.command
          const label = action.labelKey
            ? translateOr(i18n.t, [action.labelKey], action.label ?? action.labelKey)
            : (action.label ?? action.command)
          const danger = action.variant?.trim().toLowerCase() === 'danger'
          const emphasized = layout === 'header' || layout === 'footer'
          return (
            <Button
              key={key}
              type="button"
              size="sm"
              variant={danger ? 'danger' : emphasized ? 'secondary' : 'ghost'}
              disabled={busyId === key}
              onClick={(event) => {
                event.stopPropagation()
                void run(record, action)
              }}
            >
              {label}
            </Button>
          )
        })}
      </div>
    )
  }

  return { renderForRecord, hasForRecord, busyId }
}