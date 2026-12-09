import type { ModelRecord } from '@/lib/model-client'
import { createModelRecord } from '@/lib/model-client'
import type { KCollectionItemOpen } from './k-collection-click'
import type { ResolvedItemClick } from './k-collection-click'
import type { OpenRecordOptions } from './k-screen-record'
import { recordIdOf } from './k-screen-record'
import type { UseKQueryResult } from './useKQuery'

export type KContextMenuAction = 'edit' | 'delete' | 'new' | 'duplicate'

export const K_CONTEXT_MENU_LABEL_KEYS: Record<KContextMenuAction, string> = {
  edit: 'k.context.edit',
  delete: 'k.context.delete',
  new: 'k.context.new',
  duplicate: 'k.context.duplicate',
}

export type KContextMenuItem = {
  id?: string
  label?: string
  labelKey?: string
  onSelect: () => void | Promise<void>
  disabled?: boolean
  destructive?: boolean
  hidden?: boolean
  separatorBefore?: boolean
}

/** `true` = all defaults; `false` = none; partial object toggles individual actions. */
export type KContextMenuDefaults = boolean | Partial<Record<KContextMenuAction, boolean>>

export type KContextMenuOptions<T> = {
  defaults?: KContextMenuDefaults
  items?: KContextMenuItem[] | ((target: T) => KContextMenuItem[])
  onEdit?: (target: T) => void | Promise<void>
  onDelete?: (target: T) => void | Promise<void>
  onNew?: (target: T) => void | Promise<void>
  onDuplicate?: (target: T) => void | Promise<void>
}

function defaultEnabled(config: KContextMenuDefaults | undefined, action: KContextMenuAction): boolean {
  if (config === false) return false
  if (config === undefined || config === true) return true
  return config[action] !== false
}

function pushDefault(
  out: KContextMenuItem[],
  action: KContextMenuAction,
  enabled: boolean,
  handler: (() => void | Promise<void>) | undefined,
) {
  if (!enabled || !handler) return
  out.push({
    id: action,
    labelKey: K_CONTEXT_MENU_LABEL_KEYS[action],
    destructive: action === 'delete',
    onSelect: handler,
  })
}

export function buildKContextMenuItems<T>(
  target: T,
  options: KContextMenuOptions<T> | undefined,
): KContextMenuItem[] {
  if (!options) return []
  const defaults = options.defaults ?? true
  const out: KContextMenuItem[] = []

  pushDefault(out, 'edit', defaultEnabled(defaults, 'edit'), () => options.onEdit?.(target))
  pushDefault(out, 'new', defaultEnabled(defaults, 'new'), () => options.onNew?.(target))
  pushDefault(out, 'duplicate', defaultEnabled(defaults, 'duplicate'), () => options.onDuplicate?.(target))
  pushDefault(out, 'delete', defaultEnabled(defaults, 'delete'), () => options.onDelete?.(target))

  const extra = options.items
  if (extra) {
    const resolved = typeof extra === 'function' ? extra(target) : extra
    for (const item of resolved) {
      if (!item.hidden) out.push(item)
    }
  }

  return out.filter((item) => !item.hidden)
}

export type KModelContextMenuDeps = {
  kq: Pick<
    UseKQueryResult,
    'app' | 'model' | 'modelRef' | 'view' | 'remove' | 'refresh' | 'deleteCommand'
  >
  itemClick: ResolvedItemClick
  screenRecord: {
    openRecord: (modelRef: string, id: string, options?: OpenRecordOptions) => void
    clearRecord: (modelRef: string) => void
    notifyDataChanged: () => void
  } | null
}

export function mergeKContextMenuOptions<T>(
  row: T,
  base: KContextMenuOptions<T>,
  extra: KContextMenuOptions<T>,
): KContextMenuItem[] {
  const merged: KContextMenuOptions<T> = {
    defaults: extra.defaults ?? base.defaults,
    onEdit: extra.onEdit ?? base.onEdit,
    onDelete: extra.onDelete ?? base.onDelete,
    onNew: extra.onNew ?? base.onNew,
    onDuplicate: extra.onDuplicate ?? base.onDuplicate,
  }
  if (base.items || extra.items) {
    merged.items = (target) => {
      const fromBase = typeof base.items === 'function' ? base.items(target) : (base.items ?? [])
      const fromExtra = typeof extra.items === 'function' ? extra.items(target) : (extra.items ?? [])
      return [...fromBase, ...fromExtra]
    }
  }
  return buildKContextMenuItems(row, merged)
}

/** Default context-menu handlers for CQRS model rows (table / collection). */
export function kModelRowContextMenuOptions(
  row: ModelRecord,
  deps: KModelContextMenuDeps,
): KContextMenuOptions<ModelRecord> {
  const { kq, itemClick, screenRecord } = deps
  const modelRef = kq.modelRef
  const id = recordIdOf(row)
  const canOpenForm = itemClick.action === 'openForm' && Boolean(id && modelRef && screenRecord)

  return {
    defaults: {
      edit: canOpenForm,
      delete: Boolean(kq.deleteCommand && id),
      new: Boolean(screenRecord && modelRef),
      duplicate: Boolean(kq.view?.createCommand?.trim() && id),
    },
    onEdit: canOpenForm
      ? () => {
          screenRecord!.openRecord(modelRef, id!, {
            view: itemClick.formView,
            open: itemClick.open,
            app: kq.app,
          })
        }
      : undefined,
    onDelete:
      kq.deleteCommand && id
        ? async () => {
            await kq.remove(id)
            screenRecord?.notifyDataChanged()
          }
        : undefined,
    onNew:
      screenRecord && modelRef
        ? () => {
            screenRecord.clearRecord(modelRef)
          }
        : undefined,
    onDuplicate:
      kq.view?.createCommand?.trim() && id
        ? async () => {
            const fields = kq.view?.fields ?? []
            const values: Record<string, unknown> = {}
            for (const field of fields) {
              if (field.readonly || field.key === 'id') continue
              const val = row[field.key]
              if (val !== undefined && val !== null) values[field.key] = val
            }
            await createModelRecord(
              kq.app,
              kq.model,
              fields,
              values,
              kq.view?.createCommand?.trim(),
            )
            await kq.refresh()
            screenRecord?.notifyDataChanged()
          }
        : undefined,
  }
}
