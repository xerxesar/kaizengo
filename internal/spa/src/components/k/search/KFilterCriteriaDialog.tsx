import { useState, type ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { getI18n } from '@/lib/i18n-context'
import { titleCase, translateOr } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { KRelationField } from '../KRelationField'
import {
  cloneFilterTree,
  emptyFilterTree,
  filterTreeIsEmpty,
  newFilterGroup,
  newFilterLeaf,
  updateFilterNode,
  type FilterGroup,
  type FilterLeaf,
  type FilterNode,
} from './domain-tree'
import { opsForFieldType, type DomainOp, type SearchField } from './types'
import { domainOpLabel, domainValueLabel, type Translate } from './labels'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  fields: SearchField[]
  root: FilterGroup
  /** Owning app name for relative relation targets. */
  app?: string
  onApply: (root: FilterGroup) => void
  onSaveCriteria?: () => void
  /** Default: opsForFieldType */
  resolveOps?: (type?: string) => (DomainOp | string)[]
}

function fieldLabel(fields: SearchField[], key: string, tr: Translate): string {
  return fields.find((field) => field.key === key)?.label ?? tr('k.filter.unknown_field', key)
}

function cloneGroup(group: FilterGroup): FilterGroup {
  const cloned = cloneFilterTree(group)
  return cloned.kind === 'group' ? cloned : newFilterGroup('and', [cloned])
}

function QueryPreview({
  node,
  fields,
  tr,
}: {
  node: FilterNode
  fields: SearchField[]
  tr: Translate
}) {
  if (node.kind === 'leaf') {
    const label = fieldLabel(fields, node.field, tr)
    if (node.op === 'is set' || node.op === 'is not set') {
      return (
        <>
          <span className="font-semibold text-[var(--kg-text)]">{label}</span>
          <span className="text-[var(--kg-text-muted)]"> {domainOpLabel(node.op, tr)}</span>
        </>
      )
    }
    const field = fields.find((item) => item.key === node.field)
    const display = domainValueLabel(node.op, node.value, field?.type, tr)
    return (
      <>
        <span className="font-semibold text-[var(--kg-text)]">{label}</span>
        <span className="text-[var(--kg-text-muted)]"> {domainOpLabel(node.op, tr)} </span>
        <span className="font-medium text-[var(--kg-primary)]">&quot;{display}&quot;</span>
      </>
    )
  }
  if (!node.children.length) return null
  return (
    <>
      <span className="text-[var(--kg-text-muted)]">(</span>
      {node.children.map((child, index) => (
        <span key={child.id}>
          {index > 0 ? (
            <span className="mx-1.5 font-bold uppercase text-[var(--kg-text-secondary)]">
              {node.junction}
            </span>
          ) : null}
          <QueryPreview node={child} fields={fields} tr={tr} />
        </span>
      ))}
      <span className="text-[var(--kg-text-muted)]">)</span>
    </>
  )
}

function QueryOutputBar({ children, title }: { children: ReactNode; title: string }) {
  return (
    <div className="overflow-hidden rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface-muted,var(--kg-field-hover))] px-3 py-2 text-sm leading-relaxed">
      <div className="mb-1 text-xxs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">
        {title}
      </div>
      <div className="font-mono text-[13px] text-[var(--kg-text)]">{children}</div>
    </div>
  )
}

function isRelationKind(field: SearchField): boolean {
  const type = (field.type ?? '').toLowerCase()
  return Boolean(field.relation) || ['many2one', 'many2many', 'fk', 'relation'].includes(type)
}

function isBoolKind(field: SearchField): boolean {
  const type = (field.type ?? '').toLowerCase()
  return type === 'bool' || type === 'boolean'
}

function isDateKind(field: SearchField): boolean {
  return (field.type ?? '').toLowerCase() === 'date'
}

function isDateTimeKind(field: SearchField): boolean {
  const type = (field.type ?? '').toLowerCase()
  return type === 'datetime' || type === 'timestamp'
}

function isNumericKind(field: SearchField): boolean {
  return ['int', 'number', 'float', 'decimal', 'monetary'].includes(
    (field.type ?? '').toLowerCase(),
  )
}

function boolValue(raw: unknown): string {
  if (raw === true || raw === 'true' || raw === 1 || raw === '1') return 'true'
  if (raw === false || raw === 'false' || raw === 0 || raw === '0') return 'false'
  return ''
}

function LeafValueEditor({
  field,
  leaf,
  app,
  tr,
  onChange,
}: {
  field?: SearchField
  leaf: FilterLeaf
  app: string
  tr: Translate
  onChange: (next: FilterLeaf) => void
}) {
  const displayValue =
    leaf.value == null ? '' : String(leaf.value).replace(/^%|%$/g, '')
  const effectiveField: SearchField = field ?? { key: leaf.field, label: leaf.field }
  const isMulti = leaf.op === 'in' || leaf.op === 'not in'

  if (isBoolKind(effectiveField)) {
    return (
      <Select
        value={boolValue(leaf.value) || undefined}
        onValueChange={(next) => onChange({ ...leaf, value: next === 'true' })}
      >
        <SelectTrigger className="h-8 min-w-[7rem] flex-1" aria-label={tr('k.filter.value', 'Value')}>
          <SelectValue placeholder={tr('k.filter.value', 'Value')} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="true">{tr('k.table.yes', 'Yes')}</SelectItem>
          <SelectItem value="false">{tr('k.table.no', 'No')}</SelectItem>
        </SelectContent>
      </Select>
    )
  }

  if (effectiveField.values?.length) {
    return (
      <Select
        value={displayValue || undefined}
        onValueChange={(value) => onChange({ ...leaf, value })}
      >
        <SelectTrigger className="h-8 min-w-[7rem] flex-1" aria-label={tr('k.filter.value', 'Value')}>
          <SelectValue placeholder={tr('k.filter.value', 'Value')} />
        </SelectTrigger>
        <SelectContent>
          {effectiveField.values.map((value) => (
            <SelectItem key={value} value={value}>
              {titleCase(value)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }

  if (isRelationKind(effectiveField)) {
    const type = (effectiveField.type ?? '').toLowerCase()
    const multiple = type === 'many2many' || type === 'one2many' || isMulti
    return (
      <div className="min-w-[12rem] flex-1">
        <KRelationField
          app={app}
          relation={effectiveField.relation}
          value={leaf.value}
          multiple={multiple}
          placeholder={tr('k.relation.placeholder', 'Select…')}
          ariaLabel={tr('k.filter.value', 'Value')}
          onChange={(value) => onChange({ ...leaf, value })}
        />
      </div>
    )
  }

  if (isDateKind(effectiveField)) {
    return (
      <Input
        type="date"
        className="h-8 min-w-[9rem] flex-1"
        value={displayValue}
        aria-label={tr('k.filter.value', 'Value')}
        onChange={(event) => onChange({ ...leaf, value: event.target.value })}
      />
    )
  }

  if (isDateTimeKind(effectiveField)) {
    return (
      <Input
        type="datetime-local"
        className="h-8 min-w-[12rem] flex-1"
        value={displayValue.slice(0, 16)}
        aria-label={tr('k.filter.value', 'Value')}
        onChange={(event) => onChange({ ...leaf, value: event.target.value })}
      />
    )
  }

  return (
    <Input
      type={isNumericKind(effectiveField) ? 'number' : 'text'}
      className="h-8 min-w-[6rem] flex-1"
      value={displayValue}
      aria-label={tr('k.filter.value', 'Value')}
      placeholder={tr('k.filter.value', 'Value')}
      onChange={(event) => onChange({ ...leaf, value: event.target.value })}
    />
  )
}

function LeafRow({
  fields,
  leaf,
  app,
  tr,
  onChange,
  onRemove,
  resolveOps = opsForFieldType,
}: {
  fields: SearchField[]
  leaf: FilterLeaf
  app: string
  tr: Translate
  onChange: (next: FilterLeaf) => void
  onRemove: () => void
  resolveOps?: (type?: string) => (DomainOp | string)[]
}) {
  const field = fields.find((item) => item.key === leaf.field) ?? fields[0]
  const ops = resolveOps(field?.type)
  const hideValue = leaf.op === 'is set' || leaf.op === 'is not set'

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] px-2 py-1.5">
      <Select
        value={leaf.field}
        onValueChange={(key) => {
          const nextField = fields.find((item) => item.key === key)
          const nextOps = resolveOps(nextField?.type)
          onChange({
            ...leaf,
            field: key,
            op: nextOps.includes(leaf.op) ? leaf.op : (nextOps[0] ?? '='),
            value: '',
          })
        }}
      >
        <SelectTrigger className="h-8 w-[9rem]" aria-label={tr('k.filter.field', 'Field')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {fields.map((item) => (
            <SelectItem key={item.key} value={item.key}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={String(leaf.op)}
        onValueChange={(op) => {
          const wantsMulti = op === 'in' || op === 'not in'
          const nextValue =
            op === 'is set' || op === 'is not set'
              ? undefined
              : wantsMulti && !Array.isArray(leaf.value)
                ? leaf.value == null || leaf.value === ''
                  ? []
                  : [leaf.value]
                : !wantsMulti && Array.isArray(leaf.value)
                  ? leaf.value[0] ?? ''
                  : leaf.value
          onChange({ ...leaf, op, value: nextValue })
        }}
      >
        <SelectTrigger className="h-8 w-[8.5rem]" aria-label={tr('k.filter.operator', 'Operator')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ops.map((op) => (
            <SelectItem key={op} value={op}>
              {domainOpLabel(op, tr)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!hideValue ? (
        <LeafValueEditor
          field={field}
          leaf={leaf}
          app={app}
          tr={tr}
          onChange={onChange}
        />
      ) : null}
      <button
        type="button"
        className="ms-auto flex h-7 w-7 shrink-0 items-center justify-center text-[var(--kg-danger)] hover:bg-[var(--kg-danger-bg)]"
        aria-label={tr('k.filter.remove_condition', 'Remove condition')}
        onClick={onRemove}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

function QueryGroup({
  fields,
  group,
  depth,
  app,
  tr,
  onChange,
  onRemove,
  resolveOps = opsForFieldType,
}: {
  fields: SearchField[]
  group: FilterGroup
  depth: number
  app: string
  tr: Translate
  onChange: (next: FilterGroup) => void
  onRemove?: () => void
  resolveOps?: (type?: string) => (DomainOp | string)[]
}) {
  function patch(id: string, updater: (node: FilterNode) => FilterNode | null) {
    onChange(updateFilterNode(group, id, updater))
  }

  function addCondition() {
    const first = fields[0]
    if (!first) return
    onChange({
      ...group,
      children: [
        ...group.children,
        newFilterLeaf(first.key, resolveOps(first.type)[0] ?? 'ilike'),
      ],
    })
  }

  return (
    <div
      className={cn(
        'space-y-2 border border-[var(--kg-border)] bg-[var(--kg-surface)] p-3',
        depth > 0 &&
          'border-s-2 border-s-[var(--kg-border-strong)] bg-[var(--kg-surface-muted,var(--kg-field-hover))]',
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={group.junction}
          onValueChange={(value) => onChange({ ...group, junction: value as 'and' | 'or' })}
        >
          <SelectTrigger
            className="h-8 w-[5.5rem] font-semibold"
            aria-label={tr('k.filter.junction', 'Junction')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="and">AND</SelectItem>
            <SelectItem value="or">OR</SelectItem>
          </SelectContent>
        </Select>
        <Button type="button" size="sm" variant="secondary" className="h-8" onClick={addCondition}>
          <Plus className="me-1 h-3.5 w-3.5" aria-hidden />
          {tr('k.filter.add_condition', 'Condition')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-8"
          onClick={() => onChange({ ...group, children: [...group.children, newFilterGroup('and', [])] })}
        >
          <Plus className="me-1 h-3.5 w-3.5" aria-hidden />
          {tr('k.filter.add_group', 'Group')}
        </Button>
        {depth > 0 ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 text-[var(--kg-danger)]"
            onClick={onRemove}
          >
            <Minus className="me-1 h-3.5 w-3.5" aria-hidden />
            {tr('k.filter.remove_group', 'Remove group')}
          </Button>
        ) : null}
      </div>

      <div className="space-y-2 ps-1">
        {group.children.map((child) =>
          child.kind === 'leaf' ? (
            <LeafRow
              key={child.id}
              fields={fields}
              leaf={child}
              app={app}
              tr={tr}
              resolveOps={resolveOps}
              onChange={(next) => patch(child.id, () => next)}
              onRemove={() => patch(child.id, () => null)}
            />
          ) : (
            <QueryGroup
              key={child.id}
              fields={fields}
              group={child}
              depth={depth + 1}
              app={app}
              tr={tr}
              resolveOps={resolveOps}
              onChange={(next) => patch(child.id, () => next)}
              onRemove={() => patch(child.id, () => null)}
            />
          ),
        )}
      </div>
    </div>
  )
}

function CriteriaEditor({
  fields,
  root,
  app,
  resolveOps,
  onApply,
  onClose,
  onSaveCriteria,
}: {
  fields: SearchField[]
  root: FilterGroup
  app: string
  resolveOps?: (type?: string) => (DomainOp | string)[]
  onApply: (root: FilterGroup) => void
  onClose: () => void
  onSaveCriteria?: () => void
}) {
  const i18n = getI18n()
  const tr: Translate = (key, fallback) => translateOr(i18n.t, [key], fallback)
  const [draft, setDraft] = useState<FilterGroup>(() => cloneGroup(root))

  return (
    <>
      <DialogHeader>
        <DialogTitle>{tr('k.filter.title', 'Custom criteria')}</DialogTitle>
      </DialogHeader>

      <div className="space-y-4 overflow-auto px-5 py-4">
        <QueryOutputBar title={tr('k.filter.preview', 'Generated query')}>
          {filterTreeIsEmpty(draft) ? (
            <span className="text-[var(--kg-text-muted)]">
              {tr('k.filter.no_conditions', 'No conditions yet')}
            </span>
          ) : (
            <QueryPreview node={draft} fields={fields} tr={tr} />
          )}
        </QueryOutputBar>

        <QueryGroup
          fields={fields}
          group={draft}
          depth={0}
          app={app}
          tr={tr}
          onChange={setDraft}
          resolveOps={resolveOps}
        />
      </div>

      <DialogFooter className="justify-between sm:justify-between">
        <div>
          {onSaveCriteria ? (
            <Button type="button" variant="ghost" onClick={onSaveCriteria}>
              {tr('k.filter.save', 'Save criteria…')}
            </Button>
          ) : null}
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={() => setDraft(emptyFilterTree())}>
            {tr('k.filter.clear_all', 'Clear all')}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            {tr('k.form.cancel', 'Cancel')}
          </Button>
          <Button
            type="button"
            onClick={() => {
              onApply(draft)
              onClose()
            }}
          >
            {tr('k.filter.apply', 'Apply filters')}
          </Button>
        </div>
      </DialogFooter>
    </>
  )
}

export function KFilterCriteriaDialog({
  open,
  onOpenChange,
  fields,
  root,
  app = '',
  onApply,
  onSaveCriteria,
  resolveOps,
}: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} className="max-w-3xl">
      {open ? (
        <DialogContent className="gap-0 p-0">
          <CriteriaEditor
            fields={fields}
            root={root}
            app={app}
            resolveOps={resolveOps}
            onApply={onApply}
            onClose={() => onOpenChange(false)}
            onSaveCriteria={onSaveCriteria}
          />
        </DialogContent>
      ) : null}
    </Dialog>
  )
}
