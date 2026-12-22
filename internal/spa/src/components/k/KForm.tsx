import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { resolveFieldWidget } from '@/lib/field-widgets'
import './KStatus'
import { parseContextLinks } from './KContextRecords'
import './KContextRecords'
import { KEYMAP_ID_ATTR } from '@/lib/keymap/types'
import { fieldLabelClass, kRecordShellBodyClass, kRecordShellClass, kRecordShellHeaderClass } from '@/lib/styles/classes'
import { getI18n } from '@/lib/i18n-context'
import { formatFieldValue, humanizeLabel, looksLikeMessageKey, titleCase, translateOr } from '@/lib/labels'
import { KDataRefreshButton } from './KDataRefreshButton'
import { KRelationField } from './KRelationField'
import {
  createModelRecord,
  fetchModelViews,
  fetchViewSlots,
  formViewForCommand,
  formViewForModel,
  formatNamespace,
  getModelRecord,
  isNamespaced,
  parseNamespace,
  resolveCqrsRef,
  updateModelRecord,
  type ModelField,
  type ModelView,
  type ModelViewAction,
  type ModelViewGroup,
} from '@/lib/model-client'
import { domainFieldsFromActions } from '@/lib/record-domain'
import { useKViewActions } from './KViewActions'
import { KFormCtx } from './kform-context'
import type { KFormFieldContext } from './kform-types'
import { recordIdOf, useScreenRecordOptional } from './k-screen-record'
import { cn } from '@/lib/utils'
import { renderFormLayoutItems, type FormLayoutOptions } from './form-layout'
import { KFormComponentSlot } from './KFormComponentSlot'
import { useRegisterPageHeaderAction } from '@/lib/page-chrome'

type Props = {
  command?: string
  model?: string
  id?: string
  view?: string
  submitLabel?: string
  successMessage?: string
  onsuccess?: (record: Record<string, unknown>) => void
  onerror?: (message: string) => void
  field?: (ctx: KFormFieldContext) => ReactNode
  children?: ReactNode
  /** Bind to the selected record from a sibling collection (default true). */
  linkSelection?: boolean
  /** `plain` drops the card header — used inside record dialogs. */
  chrome?: 'panel' | 'plain'
  /** html `id` on the <form> so an external footer can submit it. */
  formId?: string
  /** Render the Save (and optional Cancel) row. Default true. */
  showActions?: boolean
  onCancel?: () => void
  className?: string
  viewActions?: ModelViewAction[]
  /** Prefill on create (e.g. parent foreign key on embedded line forms). */
  defaults?: Record<string, unknown>
}

export function KForm(props: Props) {
  const formRef = useRef<HTMLFormElement>(null)
  const skipDataRevisionRef = useRef<number | null>(null)
  const screenRecord = useScreenRecordOptional()
  const dataRevision = screenRecord?.dataRevision ?? 0
  const linkSelection = props.linkSelection !== false && Boolean(screenRecord)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [fields, setFields] = useState<ModelField[]>([])
  const [groups, setGroups] = useState<ModelViewGroup[]>([])
  const [draft, setDraft] = useState<Record<string, unknown>>({})
  const [boundApp, setBoundApp] = useState('')
  const [boundModel, setBoundModel] = useState('')
  const [modelRef, setModelRef] = useState('')
  const [createCommand, setCreateCommand] = useState<string | undefined>()
  const [updateCommand, setUpdateCommand] = useState<string | undefined>()
  const [specViewActions, setSpecViewActions] = useState<ModelViewAction[] | undefined>()

  const i18n = getI18n()
  const resolvedViewActions = props.viewActions ?? specViewActions
  const explicitId = props.id?.trim() ?? ''
  const modelKey = modelRef || props.model?.trim() || ''
  const boundId =
    explicitId ||
    (linkSelection && modelKey ? screenRecord?.selectedId(modelKey) ?? '' : '')
  const editing = Boolean(boundId)

  useEffect(() => {
    const key = modelKey
    if (!linkSelection || !screenRecord || !key) return
    const formView = props.view?.trim() || undefined
    return screenRecord.registerInlineForm(key, formView)
  }, [linkSelection, screenRecord, modelKey, props.view])

  const buttonLabel =
    props.submitLabel ||
    (editing
      ? translateOr(i18n.t, [`${boundApp}.save`, 'k.form.save'], 'Save')
      : translateOr(i18n.t, [`${boundApp}.create`, 'k.form.create'], 'Create'))

  function reportError(message: string) {
    setSuccess('')
    setError(message)
    props.onerror?.(message)
  }

  function defaultSuccessMessage(): string {
    return editing
      ? translateOr(i18n.t, [`${boundApp}.saved`, 'k.form.saved'], 'Saved.')
      : translateOr(i18n.t, [`${boundApp}.created`, 'k.form.created'], 'Created.')
  }

  function fieldLabel(field: ModelField, index: number): string {
    const snake = field.key
      .replace(/([A-Z])/g, '_$1')
      .replace(/^_/, '')
      .toLowerCase()
    return translateOr(
      i18n.t,
      [
        `${boundApp}.field.${field.key}`,
        `${boundApp}.${snake}`,
        `${boundApp}.${field.key}`,
      ],
      humanizeLabel(field.label || field.key) || field.key,
    )
  }

  function fieldPlaceholder(field: ModelField, index: number): string {
    const keyed = i18n.t(`${boundApp}.${field.key}_placeholder`)
    if (keyed !== `${boundApp}.${field.key}_placeholder`) return keyed
    if (index === 0) {
      const ph = i18n.t(`${boundApp}.new_placeholder`)
      if (ph !== `${boundApp}.new_placeholder`) return ph
    }
    return ''
  }

  function explicitPlaceholder(field: ModelField): string {
    const keyed = i18n.t(`${boundApp}.${field.key}_placeholder`)
    return keyed !== `${boundApp}.${field.key}_placeholder` ? keyed : ''
  }

  function defaultValue(field: ModelField): unknown {
    const type = (field.type ?? 'string').toLowerCase()
    const raw = field.default?.trim() ?? ''
    if (raw) {
      switch (type) {
        case 'bool':
        case 'boolean':
          return raw === 'true' || raw === '1' || raw === 'yes'
        case 'int':
        case 'number':
        case 'float':
        case 'decimal':
          return raw
        default:
          return raw
      }
    }
    switch (type) {
      case 'bool':
        return false
      case 'int':
        return ''
      case 'enum':
        return field.required && field.values?.length ? field.values[0] : ''
      case 'many2many':
      case 'one2many':
        return []
      default:
        return ''
    }
  }

  function initDraft(
    formFields: ModelField[],
    record?: Record<string, unknown>,
    extraKeys?: string[],
  ) {
    const next: Record<string, unknown> = {}
    for (const field of formFields) {
      next[field.key] = record?.[field.key] ?? defaultValue(field)
    }
    for (const key of extraKeys ?? []) {
      if (record && record[key] !== undefined) next[key] = record[key]
    }
    setDraft(next)
  }

  function fieldHasValue(field: ModelField): boolean {
    const value = draft[field.key]
    if (value == null) return false
    switch ((field.type ?? 'string').toLowerCase()) {
      case 'bool':
        return true
      case 'int':
        return value !== '' && !Number.isNaN(Number(value))
      case 'many2many':
      case 'one2many':
        return Array.isArray(value) ? value.length > 0 : String(value).trim() !== ''
      default:
        return String(value).trim() !== ''
    }
  }

  function setFieldValue(key: string, value: unknown) {
    setDraft((prev) => ({ ...prev, [key]: value }))
  }

  function requestSubmit() {
    formRef.current?.requestSubmit()
  }

  const canSubmit = useMemo(
    () =>
      fields.length > 0 &&
      fields.filter((field) => field.required && !field.readonly).every((field) => fieldHasValue(field)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fields, draft],
  )

  const formContext = {
    get model() {
      return modelRef || props.command?.trim() || props.model?.trim() || ''
    },
    get fields() {
      return fields
    },
    get draft() {
      return draft
    },
    get saving() {
      return saving
    },
    get canSubmit() {
      return canSubmit
    },
    setValue: setFieldValue,
    submit: requestSubmit,
  }

  async function resolveFormView(): Promise<{ app: string; view: ModelView }> {
    const commandRef = props.command?.trim()
    if (commandRef) {
      const { app, field } = resolveCqrsRef(commandRef)
      const views = await fetchModelViews(app)
      const named = props.view?.trim()
        ? (views.find((item) => item.kind === 'form' && item.name === props.view!.trim()) ?? null)
        : null
      const view = named ?? formViewForCommand(views, field)
      if (!view?.fields?.length) {
        throw new Error(`no form view bound to command ${commandRef} (${field})`)
      }
      return { app, view }
    }

    const modelProp = props.model?.trim()
    if (modelProp) {
      const { app, name } = parseNamespace(modelProp)
      const views = await fetchModelViews(app)
      const formView = props.view?.trim()
        ? (views.find((item) => item.kind === 'form' && item.name === props.view!.trim()) ?? null)
        : formViewForModel(views, name)
      if (!formView?.fields?.length) {
        throw new Error(`no form view found for model ${modelProp}`)
      }
      return { app, view: formView }
    }

    throw new Error('KForm requires command (preferred) or model')
  }

  async function refresh(opts?: { silent?: boolean }) {
    if (!opts?.silent) {
      setError('')
      setSuccess('')
      setLoading(true)
    }
    try {
      const { app, view } = await resolveFormView()
      setBoundApp(app)
      setBoundModel(view.model)
      setModelRef(formatNamespace(app, view.model))
      setCreateCommand(view.createCommand?.trim() || undefined)
      setUpdateCommand(view.updateCommand?.trim() || undefined)
      setFields(view.fields ?? [])
      setGroups(view.groups ?? [])
      setSpecViewActions(view.actions ?? undefined)
      await fetchViewSlots(app, view.name)

      const viewFields = view.fields ?? []
      const viewActions = props.viewActions ?? view.actions ?? undefined
      const actionFieldKeys = [
        ...new Set([
          ...domainFieldsFromActions(viewActions),
          ...viewFields.filter((f) => f.key === 'links').map((f) => f.key),
        ]),
      ]
      const recordFieldKeys = [
        ...new Set([...viewFields.map((field) => field.key), ...actionFieldKeys]),
      ]
      if (editing && boundId) {
        const record = await getModelRecord(
          app,
          view.model,
          boundId,
          recordFieldKeys,
          view.getQuery?.trim() || undefined,
        )
        initDraft(viewFields, record, actionFieldKeys)
        const readOnly =
          viewFields.length > 0 &&
          viewFields.every((field) => field.readonly) &&
          !view.updateCommand?.trim() &&
          !view.createCommand?.trim()
        if (readOnly && (view.model === 'notification' || view.model === 'mail')) {
          window.dispatchEvent(new Event('kaizengo:inbox-changed'))
        }
        if (readOnly && screenRecord) {
          skipDataRevisionRef.current = screenRecord.dataRevision + 1
          screenRecord.notifyDataChanged()
        }
      } else {
        initDraft(viewFields, props.defaults)
      }
    } catch (e) {
      reportError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit || saving) return

    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const record = editing
        ? await updateModelRecord(
            boundApp,
            boundModel,
            boundId,
            fields,
            draft,
            updateCommand,
          )
        : await createModelRecord(boundApp, boundModel, fields, draft, createCommand)
      const extraKeys = domainFieldsFromActions(props.viewActions ?? specViewActions)
      if (!editing) {
        const newId = recordIdOf(record)
        if (newId && screenRecord && linkSelection && modelKey) {
          screenRecord.selectRecord(modelKey, newId)
        }
        initDraft(fields, record, extraKeys)
      } else {
        initDraft(fields, record, extraKeys)
      }
      setSuccess(props.successMessage?.trim() || defaultSuccessMessage())
      props.onsuccess?.(record)
      if (screenRecord) {
        skipDataRevisionRef.current = screenRecord.dataRevision + 1
        screenRecord.notifyDataChanged()
      }
    } catch (e) {
      reportError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.command, props.model, props.id, props.view, boundId, props.defaults])

  useEffect(() => {
    if (dataRevision <= 0) return
    if (skipDataRevisionRef.current === dataRevision) return
    void refresh({ silent: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataRevision])

  function renderDefaultField(fieldDef: ModelField, index: number) {
    const type = (fieldDef.type ?? 'string').toLowerCase()
    const widget = fieldDef.widget?.trim() ?? ''
    const value = draft[fieldDef.key]
    const placeholder = fieldPlaceholder(fieldDef, index)
    const Custom = resolveFieldWidget(widget)
    if (Custom) {
      return (
        <Custom
          value={value}
          record={draft}
          field={{
            key: fieldDef.key,
            label: fieldLabel(fieldDef, index),
            type: fieldDef.type,
            values: fieldDef.values,
          }}
          onChange={(next) => setFieldValue(fieldDef.key, next)}
          setField={setFieldValue}
          readOnly={fieldDef.readonly}
          surface="form"
        />
      )
    }

    if (fieldDef.readonly && type !== 'bool' && widget !== 'checkbox') {
      const shown = ['datetime', 'timestamp', 'date'].includes(type)
        ? formatFieldValue(fieldDef.key, value, type)
        : value == null || value === '' || value === '<nil>'
          ? ''
          : String(value)
      const hint = explicitPlaceholder(fieldDef)
      return shown ? (
        <p className="whitespace-pre-wrap text-sm leading-6 text-[var(--kg-text)]">{shown}</p>
      ) : (
        <p className="text-sm leading-6 text-[var(--kg-text-muted)]">{hint || '—'}</p>
      )
    }

    if (widget === 'checkbox' || (!widget && type === 'bool')) {
      return (
        <label className="inline-flex cursor-pointer items-center gap-2">
          <Checkbox
            checked={Boolean(value)}
            disabled={fieldDef.readonly}
            onCheckedChange={(checked) => setFieldValue(fieldDef.key, checked === true)}
          />
          <span className="text-sm text-[var(--kg-text)]">{placeholder || fieldDef.label}</span>
        </label>
      )
    }

    if (
      widget === 'relation' ||
      ['many2one', 'fk', 'relation', 'many2many', 'one2many'].includes(type)
    ) {
      return (
        <KRelationField
          app={boundApp}
          relation={fieldDef.relation}
          value={value}
          multiple={type === 'many2many' || type === 'one2many'}
          placeholder={placeholder}
          ariaLabel={fieldLabel(fieldDef, index)}
          onChange={(next) => setFieldValue(fieldDef.key, next)}
        />
      )
    }

    if (widget === 'textarea' || (!widget && ['text', 'html', 'json'].includes(type))) {
      return (
        <Textarea
          rows={3}
          className="min-h-[4.5rem]"
          readOnly={fieldDef.readonly}
          value={String(value ?? '')}
          placeholder={placeholder}
          onChange={(e) => setFieldValue(fieldDef.key, e.target.value)}
        />
      )
    }

    if (fieldDef.readonly && ['datetime', 'timestamp', 'date'].includes(type)) {
      return <Input readOnly value={formatFieldValue(fieldDef.key, value, type)} />
    }

    if (widget === 'select' || (!widget && (fieldDef.values?.length ?? 0) > 0)) {
      const current = String(value ?? '')
      return (
        <Select value={current || undefined} disabled={fieldDef.readonly} onValueChange={(next) => setFieldValue(fieldDef.key, next)}>
          <SelectTrigger aria-label={fieldLabel(fieldDef, index)}>
            <SelectValue placeholder={placeholder || translateOr(i18n.t, ['k.relation.placeholder'], 'Select…')} />
          </SelectTrigger>
          <SelectContent>
            {(fieldDef.values ?? []).map((option) => (
              <SelectItem key={option} value={option}>
                {titleCase(option)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )
    }

    const inputType = ['int', 'number', 'float', 'decimal'].includes(type)
      ? 'number'
      : type === 'date'
        ? 'date'
        : ['datetime', 'timestamp'].includes(type)
          ? 'datetime-local'
          : 'text'

    return (
      <Input
        type={inputType}
        readOnly={fieldDef.readonly}
        placeholder={placeholder}
        value={String(value ?? '')}
        onChange={(e) => setFieldValue(fieldDef.key, e.target.value)}
      />
    )
  }

  function renderSpecFields() {
    const ordered = [...fields].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const indexOf = new Map(fields.map((field, index) => [field.key, index]))

    function box(fieldDef: ModelField, columns: number, layoutMode: 'grid' | 'col' | 'row' = 'grid') {
      if (
        fieldDef.widget?.trim() === 'contextRecords' &&
        parseContextLinks(draft[fieldDef.key]).length === 0
      ) {
        return null
      }
      const index = indexOf.get(fieldDef.key) ?? 0
      const span =
        layoutMode === 'grid'
          ? Math.max(1, Math.min(fieldDef.span ?? 1, columns))
          : Math.max(1, fieldDef.span ?? 1)
      const ctx: KFormFieldContext = {
        field: fieldDef,
        index,
        draft,
        label: fieldLabel(fieldDef, index),
        placeholder: fieldPlaceholder(fieldDef, index),
        default: () => renderDefaultField(fieldDef, index),
        setValue: (value) => setFieldValue(fieldDef.key, value),
      }
      return (
        <div
          key={fieldDef.key}
          className="flex min-w-0 flex-col gap-1"
          style={{
            ...(layoutMode === 'grid' ? { gridColumn: `span ${span}` } : {}),
            width: fieldDef.width || undefined,
          }}
        >
          {props.field ? (
            props.field(ctx)
          ) : (
            <>
              {fieldDef.widget?.trim() === 'status' ? null : (
                <Label className={fieldLabelClass}>
                  {ctx.label}
                  {fieldDef.required ? <span className="text-[var(--kg-danger)]"> *</span> : null}
                </Label>
              )}
              {ctx.default()}
            </>
          )}
        </div>
      )
    }

    function grid(
      group: ModelViewGroup,
      items: ModelField[],
      columns: number,
      layoutOptions?: FormLayoutOptions,
    ) {
      const cols = Math.max(1, columns)
      const fieldByKey = new Map(items.map((field) => [field.key, field]))
      const layout = group.items
      const colLayout = group.layout === 'col' || group.layout === 'row'
      const layoutMode = group.layout === 'row' ? 'row' : colLayout ? 'col' : 'grid'
      if (layout?.length) {
        if (colLayout) {
          return (
            <div className={group.layout === 'row' ? 'flex w-full flex-col gap-4' : 'flex w-full flex-col gap-4'}>
              {renderFormLayoutItems(
                layout,
                cols,
                fieldByKey,
                (fieldDef, columnCount, mode) => box(fieldDef, columnCount, mode),
                layoutMode,
                layoutOptions,
              )}
            </div>
          )
        }
        return (
          <div
            className="grid w-full gap-x-5 gap-y-4"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {renderFormLayoutItems(
              layout,
              cols,
              fieldByKey,
              (fieldDef, columnCount, mode) => box(fieldDef, columnCount, mode),
              'grid',
              layoutOptions,
            )}
          </div>
        )
      }
      return (
        <div
          className="grid w-full gap-x-5 gap-y-4"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {items.map((fieldDef) => box(fieldDef, cols))}
        </div>
      )
    }

    const layoutRoot = groups.find((group) => (group.items?.length ?? 0) > 0) ?? groups[0]
    const cols =
      layoutRoot?.columns && layoutRoot.columns > 0 ? layoutRoot.columns : 2
    const parentModelRef = modelKey || modelRef
    const layoutOptions: FormLayoutOptions = {
      groupChrome: props.chrome !== 'plain',
      groupLabel: (item) => {
        const titleKey = item.labelKey?.trim()
        const rawTitle = titleKey
          ? translateOr(i18n.t, [titleKey], item.label?.trim() || '')
          : (item.label?.trim() || '')
        return !rawTitle || looksLikeMessageKey(rawTitle) ? '' : rawTitle
      },
      renderComponent: (item) => (
        <KFormComponentSlot item={item} parentModelRef={parentModelRef} />
      ),
    }
    if (!layoutRoot?.items?.length) {
      return grid({ id: 'default', columns: cols }, ordered, cols, layoutOptions)
    }
    return grid(layoutRoot, ordered, cols, layoutOptions)
  }

  const modelTitle = humanizeLabel(boundModel)
  const headerTitle = editing
    ? translateOr(i18n.t, [`${boundApp}.edit`], modelTitle ? `Edit ${modelTitle}` : 'Edit')
    : translateOr(i18n.t, [`${boundApp}.create`], modelTitle ? `New ${modelTitle}` : 'Create')
  const newLabel = translateOr(i18n.t, [`${boundApp}.create`, 'k.form.new'], 'New')
  const cancelLabel = translateOr(i18n.t, ['k.form.cancel'], 'Cancel')
  const embedded = props.chrome === 'plain'
  const readOnlyForm =
    fields.length > 0 &&
    fields.every((field) => field.readonly) &&
    !updateCommand &&
    !createCommand
  const showActions = props.showActions !== false && !readOnlyForm
  const ownerApp =
    boundApp ||
    (isNamespaced(modelKey)
      ? parseNamespace(modelKey).app
      : isNamespaced(modelRef)
        ? parseNamespace(modelRef).app
        : '')
  const { renderForRecord: renderViewActions, hasForRecord } = useKViewActions(
    ownerApp,
    resolvedViewActions,
    { onError: reportError },
  )
  const actionRecord =
    boundId && editing ? ({ ...draft, id: boundId } as Record<string, unknown>) : null
  const showViewActions = Boolean(actionRecord && hasForRecord(actionRecord))
  const viewActionsInPageHeader = showViewActions && !embedded
  const viewActionsInFooter = showViewActions && embedded
  const showFooter = showActions || viewActionsInFooter
  const pageHeaderViewActions =
    viewActionsInPageHeader && actionRecord ? renderViewActions(actionRecord, 'header') : null
  useRegisterPageHeaderAction(`form:view-actions:${modelRef}`, pageHeaderViewActions)

  function startNew() {
    if (linkSelection && screenRecord && modelKey) screenRecord.clearRecord(modelKey)
  }

  return (
    <KFormCtx.Provider value={formContext}>
      <section className={cn(!embedded && kRecordShellClass, props.className)}>
        {!embedded ? (
          <header className={kRecordShellHeaderClass}>
            <KDataRefreshButton onClick={() => void refresh()} loading={loading} />
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--kg-text)]">
              {headerTitle}
            </h2>
            {editing && linkSelection && !explicitId && modelKey && !readOnlyForm ? (
              <Button type="button" variant="ghost" size="sm" onClick={startNew}>
                {newLabel}
              </Button>
            ) : null}
          </header>
        ) : null}

        <div className={cn(embedded ? 'flex min-w-0 flex-col gap-4' : cn(kRecordShellBodyClass, 'pt-4'))}>
        {success ? (
          <Alert variant="success">
            <div className="min-w-0 flex-1">{success}</div>
            <button
              type="button"
              className="shrink-0 text-current opacity-70 hover:opacity-100"
              aria-label="Dismiss"
              onClick={() => setSuccess('')}
            >
              ×
            </button>
          </Alert>
        ) : null}

        {error ? (
          <Alert variant="danger">
            <div className="min-w-0 flex-1">{error}</div>
            <button
              type="button"
              className="shrink-0 text-current opacity-70 hover:opacity-100"
              aria-label="Dismiss"
              onClick={() => setError('')}
            >
              ×
            </button>
          </Alert>
        ) : null}

        {loading ? (
          <div className="flex items-center justify-center py-8" role="status" aria-label="Loading">
            <Progress indeterminate className="w-48 max-w-full" />
          </div>
        ) : (
          <form ref={formRef} id={props.formId} onSubmit={submit}>
            {props.children ? (
              <div className="flex flex-wrap items-start gap-5">{props.children}</div>
            ) : (
              renderSpecFields()
            )}
            {showFooter ? (
              <div
                className={cn(
                  'mt-6 flex flex-wrap items-center gap-2 border-t border-[var(--kg-border)] pt-4',
                  embedded ? 'justify-end' : 'justify-start',
                )}
              >
                {embedded ? (
                  <KDataRefreshButton
                    className="mr-auto"
                    onClick={() => void refresh()}
                    loading={loading || saving}
                  />
                ) : null}
                {viewActionsInFooter && actionRecord
                  ? renderViewActions(actionRecord, 'footer')
                  : null}
                {viewActionsInFooter && showActions ? <span className="min-w-2 flex-1" /> : null}
                {showActions && props.onCancel ? (
                  <Button type="button" variant="ghost" onClick={props.onCancel}>
                    {cancelLabel}
                  </Button>
                ) : null}
                {showActions ? (
                  <Button
                    type="submit"
                    disabled={saving || !canSubmit}
                    {...{ [KEYMAP_ID_ATTR]: 'form-save' }}
                  >
                    {saving ? translateOr(i18n.t, ['k.form.saving'], 'Saving…') : buttonLabel}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </form>
        )}
        </div>
      </section>
    </KFormCtx.Provider>
  )
}
