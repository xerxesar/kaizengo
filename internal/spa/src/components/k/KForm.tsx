import { KCalendarDateInput } from './KCalendarDateInput'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { DropdownInput } from '@/components/ui/dropdown-input'
import { Textarea } from '@/components/ui/textarea'
import { showToast } from '@/components/ui/toast'
import { requestConfirm } from '@/lib/confirm'
import { resolveFieldWidget } from '@/lib/field-widgets'
import './KImage'
import './KStatus'
import { parseContextLinks } from './KContextRecords'
import './KContextRecords'
import { KEYMAP_ID_ATTR } from '@/lib/keymap/types'
import { fieldLabelClass, fieldErrorClass, kRecordShellBodyClass, kRecordShellClass, kRecordShellHeaderClass } from '@/lib/styles/classes'
import { getI18n } from '@/lib/i18n-context'
import { formatFieldValue, humanizeLabel, looksLikeMessageKey, titleCase, translateOr } from '@/lib/labels'
import { KDataRefreshButton } from './KDataRefreshButton'
import { KRecordPager } from './KRecordPager'
import { KRelationField } from './KRelationField'
import {
  dirtyFieldKeys,
  formatFormMessage,
  hasFieldValue,
  validateField,
  validateFields,
  type FormMessageFn,
} from './kform-validation'
import {
  buildWriteChange,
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
  saveBatch,
  updateModelRecord,
  type BatchChange,
  type ModelField,
  type ModelView,
  type ModelViewAction,
  type ModelViewGroup,
} from '@/lib/model-client'
import { domainFieldsFromActions } from '@/lib/record-domain'
import { useKViewActions } from './KViewActions'
import { KFormCtx } from './kform-context'
import type { KFormChildWriter, KFormFieldContext } from './kform-types'
import { recordIdOf, useScreenRecordOptional } from './k-screen-record'
import { cn } from '@/lib/utils'
import { renderFormLayoutItems, type FormLayoutOptions } from './form-layout'
import { KFormComponentSlot } from './KFormComponentSlot'
import { usePageChromeOptional, useRegisterPageHeaderAction } from '@/lib/page-chrome'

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
  const afterCreateRef = useRef<Set<(parentId: string) => Promise<void>>>(new Set())
  const dirtyRegistrationId = useId()
  const screenRecord = useScreenRecordOptional()
  const pageChrome = usePageChromeOptional()
  const dataRevision = screenRecord?.dataRevision ?? 0
  const linkSelection = props.linkSelection !== false && Boolean(screenRecord)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [fields, setFields] = useState<ModelField[]>([])
  const [groups, setGroups] = useState<ModelViewGroup[]>([])
  const [draft, setDraft] = useState<Record<string, unknown>>({})
  const [baseline, setBaseline] = useState<Record<string, unknown>>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [touched, setTouched] = useState<Set<string>>(() => new Set())
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [focusRequest, setFocusRequest] = useState<{ key: string; tick: number } | null>(null)
  const [boundApp, setBoundApp] = useState('')
  const [boundModel, setBoundModel] = useState('')
  const [modelRef, setModelRef] = useState('')
  const [createCommand, setCreateCommand] = useState<string | undefined>()
  const [updateCommand, setUpdateCommand] = useState<string | undefined>()
  const [specViewActions, setSpecViewActions] = useState<ModelViewAction[] | undefined>()
  const [lifecycleField, setLifecycleField] = useState('')
  const [childDirty, setChildDirtyState] = useState<Record<string, boolean>>({})
  const childWritersRef = useRef<Map<string, KFormChildWriter>>(new Map())

  const i18n = getI18n()
  const tr = (key: string, fallback: string) => translateOr(i18n.t, [key], fallback)
  const trMsg: FormMessageFn = (key, fallback, vars) =>
    formatFormMessage(translateOr(i18n.t, [key], fallback), vars)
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

  function attachServerFieldError(message: string) {
    const lower = message.toLowerCase()
    const match = fields.find((field) => {
      if (field.readonly) return false
      const label = humanizeLabel(field.label || field.key).toLowerCase()
      return (
        lower.includes(field.key.toLowerCase()) ||
        (label.length > 1 && lower.includes(label))
      )
    })
    if (!match) return
    setTouched((prev) => {
      if (prev.has(match.key)) return prev
      const next = new Set(prev)
      next.add(match.key)
      return next
    })
    setFieldErrors((prev) => ({ ...prev, [match.key]: message }))
  }

  function reportError(message: string) {
    setError(message)
    attachServerFieldError(message)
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
    setBaseline(next)
    setFieldErrors({})
    setTouched(new Set())
    setSubmitAttempted(false)
  }

  function validateFieldValue(fieldDef: ModelField, value: unknown): string | null {
    return validateField(fieldDef, value, fieldLabel(fieldDef, 0), trMsg)
  }

  function setFieldValue(key: string, value: unknown) {
    setDraft((prev) => ({ ...prev, [key]: value }))
    const fieldDef = fields.find((field) => field.key === key)
    if (!fieldDef) return
    if (!touched.has(key) && !fieldErrors[key]) return
    const message = validateFieldValue(fieldDef, value)
    setFieldErrors((prev) => {
      if (message) {
        if (prev[key] === message) return prev
        return { ...prev, [key]: message }
      }
      if (!(key in prev)) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  function markFieldTouched(key: string) {
    const fieldDef = fields.find((field) => field.key === key)
    if (!fieldDef) return
    setTouched((prev) => {
      if (prev.has(key)) return prev
      const next = new Set(prev)
      next.add(key)
      return next
    })
    const message = validateFieldValue(fieldDef, draft[key])
    setFieldErrors((prev) => {
      if (message) {
        if (prev[key] === message) return prev
        return { ...prev, [key]: message }
      }
      if (!(key in prev)) return prev
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  function requestFocusField(key: string) {
    setFocusRequest({ key, tick: Date.now() })
  }

  useEffect(() => {
    if (!focusRequest) return
    const root = formRef.current
    if (!root) return
    const wrapper = root.querySelector<HTMLElement>(
      `[data-kform-field="${CSS.escape(focusRequest.key)}"]`,
    )
    if (!wrapper) return
    wrapper.scrollIntoView({ block: 'center', behavior: 'smooth' })
    const control = wrapper.querySelector<HTMLElement>(
      'input:not([type="hidden"]), textarea, select, button, [tabindex]',
    )
    control?.focus({ preventScroll: true })
  }, [focusRequest])

  function requestSubmit() {
    formRef.current?.requestSubmit()
  }

  const dirtyFields = useMemo(
    () => dirtyFieldKeys(fields, draft, baseline),
    [fields, draft, baseline],
  )
  const parentDirty = dirtyFields.length > 0
  const isDirty = parentDirty || Object.values(childDirty).some(Boolean)

  const setFormDirty = screenRecord?.setFormDirty
  useEffect(() => {
    if (!setFormDirty) return
    setFormDirty(dirtyRegistrationId, isDirty)
    return () => setFormDirty(dirtyRegistrationId, false)
  }, [setFormDirty, dirtyRegistrationId, isDirty])

  useEffect(() => {
    if (!isDirty) return
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [isDirty])

  const registerAfterCreate = useCallback((callback: (parentId: string) => Promise<void>) => {
    afterCreateRef.current.add(callback)
    return () => {
      afterCreateRef.current.delete(callback)
    }
  }, [])

  const registerChildWriter = useCallback((id: string, writer: KFormChildWriter) => {
    childWritersRef.current.set(id, writer)
    return () => {
      childWritersRef.current.delete(id)
      setChildDirtyState((prev) => {
        if (!(id in prev)) return prev
        const next = { ...prev }
        delete next[id]
        return next
      })
    }
  }, [])

  const setChildDirty = useCallback((id: string, dirty: boolean) => {
    setChildDirtyState((prev) => (prev[id] === dirty ? prev : { ...prev, [id]: dirty }))
  }, [])

  const canSubmit = useMemo(
    () =>
      fields.length > 0 &&
      fields
        .filter((field) => field.required && !field.readonly)
        .every((field) => hasFieldValue(field, draft[field.key])),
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
    get recordId() {
      return boundId
    },
    setValue: setFieldValue,
    submit: requestSubmit,
    registerAfterCreate,
    registerChildWriter,
    setChildDirty,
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
      const nextLifecycleField = view.lifecycleField?.trim() ?? ''
      setLifecycleField(nextLifecycleField)
      await fetchViewSlots(app, view.name)

      const viewFields = view.fields ?? []
      const viewActions = props.viewActions ?? view.actions ?? undefined
      const actionFieldKeys = [
        ...new Set([
          ...domainFieldsFromActions(viewActions),
          ...viewFields.filter((f) => f.key === 'links').map((f) => f.key),
          ...(nextLifecycleField ? [nextLifecycleField] : []),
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

  function validateAll(): Record<string, string> {
    const errors = validateFields(
      fields,
      draft,
      (field) => fieldLabel(field, 0),
      trMsg,
    )
    setFieldErrors(errors)
    setTouched(new Set(fields.map((field) => field.key)))
    setSubmitAttempted(true)
    const keys = Object.keys(errors)
    if (keys.length) {
      const ordered = [...fields].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      const first = ordered.find((field) => errors[field.key])
      if (first) requestFocusField(first.key)
    }
    return errors
  }

  function discardChanges() {
    for (const writer of childWritersRef.current.values()) writer.reset()
    setDraft(baseline)
    setFieldErrors({})
    setTouched(new Set())
    setSubmitAttempted(false)
    setError('')
  }

  async function handleCancel() {
    if (isDirty) {
      const accepted = await requestConfirm({
        title: tr('k.form.unsaved_title', 'Unsaved changes'),
        message: tr('k.form.unsaved_message', 'Discard unsaved changes?'),
        confirmLabel: tr('k.form.discard', 'Discard'),
        cancelLabel: tr('k.form.cancel', 'Cancel'),
        destructive: true,
      })
      if (!accepted) return
    }
    props.onCancel?.()
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return
    const errors = validateAll()
    if (Object.keys(errors).length) return
    if (editing && !isDirty) return

    setSaving(true)
    setError('')
    try {
      const children = [...childWritersRef.current.values()]
      const parentContext = {
        id: editing ? boundId : '',
        ref: 'parent',
        creating: !editing,
      }
      const childChanges = (
        await Promise.all(children.map((writer) => writer.buildChanges(parentContext)))
      ).flat()
      const needsParent = !editing || parentDirty
      const changes: BatchChange[] = []
      if (needsParent) {
        const parentChange = await buildWriteChange(
          editing ? 'update' : 'create',
          boundApp,
          boundModel,
          fields,
          draft,
          {
            id: editing ? boundId : undefined,
            mutationField: editing ? updateCommand : createCommand,
            changedFields: editing ? dirtyFields : undefined,
          },
        )
        changes.push({ ...parentChange, key: 'parent' })
      }
      changes.push(...childChanges)

      const useBatch = childChanges.length > 0
      let record: Record<string, unknown>
      if (useBatch) {
        const results = await saveBatch(changes)
        const parentResult = results.parent
        if (parentResult && typeof parentResult === 'object') {
          record = parentResult as Record<string, unknown>
        } else if (editing) {
          record = { ...draft, id: boundId }
        } else {
          throw new Error('atomic save did not return the saved record')
        }
        for (const writer of children) writer.onSaved()
      } else {
        record = editing
          ? await updateModelRecord(
              boundApp,
              boundModel,
              boundId,
              fields,
              draft,
              updateCommand,
              dirtyFields,
            )
          : await createModelRecord(boundApp, boundModel, fields, draft, createCommand)
      }
      if (!editing) {
        const newId = recordIdOf(record)
        if (newId && screenRecord && linkSelection && modelKey) {
          setFormDirty?.(dirtyRegistrationId, false)
          screenRecord.selectRecord(modelKey, newId)
        }
        if (newId && afterCreateRef.current.size) {
          for (const callback of [...afterCreateRef.current]) {
            await callback(newId)
          }
        }
      }
      const extraKeys = [
        ...new Set([
          ...domainFieldsFromActions(props.viewActions ?? specViewActions),
          ...(lifecycleField ? [lifecycleField] : []),
        ]),
      ]
      initDraft(fields, record, extraKeys)
      showToast(props.successMessage?.trim() || defaultSuccessMessage(), 'success')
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
    if (isDirty) return
    void refresh({ silent: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataRevision])

  function isFieldReadonly(fieldDef: ModelField): boolean {
    if (fieldDef.readonly) return true
    const editableIn = fieldDef.editableIn ?? []
    if (!editing || !editableIn.length || !lifecycleField) return false
    return !editableIn.includes(String(draft[lifecycleField] ?? ''))
  }

  function renderDefaultField(fieldDef: ModelField, index: number) {
    const type = (fieldDef.type ?? 'string').toLowerCase()
    const widget = fieldDef.widget?.trim() ?? ''
    const value = draft[fieldDef.key]
    const placeholder = fieldPlaceholder(fieldDef, index)
    const fieldError = fieldErrors[fieldDef.key]
    const invalid = Boolean(fieldError)
    const errorId = invalid ? `kform-error-${fieldDef.key}` : undefined
    const readOnlyField = isFieldReadonly(fieldDef)
    const candidateMode = fieldDef.candidateMode === 'shadow' ? 'shadow' : 'list'
    const autocomplete = Boolean(fieldDef.autocomplete || fieldDef.candidateMode)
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
          readOnly={readOnlyField}
          surface="form"
        />
      )
    }

    if (readOnlyField && type !== 'bool' && widget !== 'checkbox') {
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
            disabled={readOnlyField}
            aria-invalid={invalid || undefined}
            aria-describedby={errorId}
            onCheckedChange={(checked) => setFieldValue(fieldDef.key, checked === true)}
          />
          <span className="text-sm text-[var(--kg-text)]">
            {placeholder || fieldLabel(fieldDef, index)}
            {fieldDef.required ? <span className="text-[var(--kg-danger)]"> *</span> : null}
          </span>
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
          disabled={readOnlyField}
          invalid={invalid}
          autocomplete={autocomplete}
          candidateMode={candidateMode}
          autoCompleteFields={fieldDef.autoCompleteFields ?? undefined}
          onChange={(next) => setFieldValue(fieldDef.key, next)}
        />
      )
    }

    if (widget === 'textarea' || (!widget && ['text', 'html', 'json'].includes(type))) {
      return (
        <Textarea
          rows={2}
          className="min-h-[3.25rem]"
          readOnly={readOnlyField}
          aria-invalid={invalid || undefined}
          aria-describedby={errorId}
          value={String(value ?? '')}
          placeholder={placeholder}
          onChange={(e) => setFieldValue(fieldDef.key, e.target.value)}
        />
      )
    }

    if (readOnlyField && ['datetime', 'timestamp', 'date'].includes(type)) {
      const shown = formatFieldValue(fieldDef.key, value, type)
      return (
        <Input
          readOnly
          aria-invalid={invalid || undefined}
          aria-describedby={errorId}
          value={shown}
        />
      )
    }

    if (widget === 'select' || (!widget && (fieldDef.values?.length ?? 0) > 0)) {
      return (
        <DropdownInput
          options={(fieldDef.values ?? []).map((option) => ({
            value: option,
            label: translateOr(
              i18n.t,
              [
                boundApp && boundModel && fieldDef.key
                  ? `${boundApp}.enum.${boundModel}.${fieldDef.key}.${option}`
                  : '',
              ],
              titleCase(option),
            ),
          }))}
          value={String(value ?? '')}
          onChange={(next) =>
            setFieldValue(
              fieldDef.key,
              typeof next === 'string' ? next : (next[0] ?? ''),
            )
          }
          placeholder={
            placeholder || translateOr(i18n.t, ['k.relation.placeholder'], 'Select…')
          }
          disabled={readOnlyField}
          invalid={invalid}
          ariaLabel={fieldLabel(fieldDef, index)}
          ariaDescribedBy={errorId}
          autocomplete={autocomplete}
          candidateMode={candidateMode}
        />
      )
    }

    if (type === 'date' || ['datetime', 'timestamp'].includes(type)) {
      return (
        <KCalendarDateInput
          type={type === 'date' ? 'date' : 'datetime'}
          value={String(value ?? '')}
          readOnly={readOnlyField}
          placeholder={placeholder}
          invalid={invalid}
          ariaDescribedBy={errorId}
          onChange={(next) => setFieldValue(fieldDef.key, next)}
        />
      )
    }

    const inputType = ['int', 'number', 'float', 'decimal', 'monetary'].includes(type)
      ? 'number'
      : 'text'

    return (
      <Input
        type={inputType}
        readOnly={readOnlyField}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        aria-describedby={errorId}
        value={String(value ?? '')}
        onChange={(e) => setFieldValue(fieldDef.key, e.target.value)}
      />
    )
  }

  function renderSpecFields() {
    const ordered = [...fields].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    const indexOf = new Map(fields.map((field, index) => [field.key, index]))

    function box(fieldDef: ModelField, columns: number, layoutMode: 'grid' | 'col' | 'row' = 'grid') {
      if (fieldDef.hidden) return null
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
      const error = fieldErrors[fieldDef.key]
      const errorId = error ? `kform-error-${fieldDef.key}` : undefined
      const kind = (fieldDef.type ?? 'string').toLowerCase()
      const widget = fieldDef.widget?.trim() ?? ''
      const inlineCheckbox = widget === 'checkbox' || (!widget && (kind === 'bool' || kind === 'boolean'))
      return (
        <div
          key={fieldDef.key}
          data-kform-field={fieldDef.key}
          data-form-mode={layoutMode}
          className="kg-form-field flex min-w-0 flex-col gap-1"
          style={{
            ...(layoutMode === 'grid' ? { gridColumn: `span ${span}` } : {}),
            width: fieldDef.width || undefined,
          }}
          onBlur={(event) => {
            const next = event.relatedTarget as Node | null
            if (next && event.currentTarget.contains(next)) return
            markFieldTouched(fieldDef.key)
          }}
        >
          {props.field ? (
            props.field(ctx)
          ) : (
            <>
              {fieldDef.widget?.trim() === 'status' || inlineCheckbox ? null : (
                <Label className={fieldLabelClass}>
                  {ctx.label}
                  {fieldDef.required ? <span className="text-[var(--kg-danger)]"> *</span> : null}
                </Label>
              )}
              {ctx.default()}
            </>
          )}
          {error ? (
            <p id={errorId} role="alert" className={fieldErrorClass}>
              {error}
            </p>
          ) : null}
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
          const rowLayout = group.layout === 'row'
          return (
            <div
              className={
                rowLayout
                  ? 'kg-form-row flex w-full min-w-0 flex-wrap items-start gap-x-[var(--kg-space-04)] gap-y-[var(--kg-space-03)]'
                  : 'flex w-full flex-col gap-3'
              }
            >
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
            className="kg-form-grid w-full"
            data-cols={cols}
            style={{ '--kg-form-cols': cols } as CSSProperties}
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
          className="kg-form-grid w-full"
          data-cols={cols}
          style={{ '--kg-form-cols': cols } as CSSProperties}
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
      fieldErrors,
      focusFieldKey: focusRequest?.key,
      renderComponent: (item) => (
        <KFormComponentSlot item={item} parentModelRef={parentModelRef} />
      ),
    }
    const content = !layoutRoot?.items?.length
      ? grid({ id: 'default', columns: cols }, ordered, cols, layoutOptions)
      : grid(layoutRoot, ordered, cols, layoutOptions)
    return (
      <div className="kg-form-layout w-full" data-cols={cols}>
        {content}
      </div>
    )
  }

  const modelTitle = translateOr(
    i18n.t,
    [boundApp && boundModel ? `${boundApp}.model.${boundModel}` : ''],
    humanizeLabel(boundModel) || boundModel,
  )
  const editTitle = i18n.t('k.form.edit_title', modelTitle)
  const newTitle = i18n.t('k.form.new_title', modelTitle)
  const headerTitle = editing
    ? editTitle !== 'k.form.edit_title'
      ? editTitle
      : modelTitle
        ? `Edit ${modelTitle}`
        : 'Edit'
    : newTitle !== 'k.form.new_title'
      ? newTitle
      : modelTitle
        ? `New ${modelTitle}`
        : 'New'
  const newLabel = translateOr(i18n.t, [`${boundApp}.create`, 'k.form.new'], 'New')
  const cancelLabel = translateOr(i18n.t, ['k.form.cancel'], 'Cancel')
  const embedded = props.chrome === 'plain'
  const readOnlyForm =
    fields.length > 0 &&
    fields.every((field) => isFieldReadonly(field)) &&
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
  const actionsInPageHeader = showActions && !embedded && !loading && Boolean(pageChrome)
  const footerFormActions = showActions && !actionsInPageHeader
  const showFooter = footerFormActions || viewActionsInFooter
  const pageHeaderViewActions =
    viewActionsInPageHeader && actionRecord ? renderViewActions(actionRecord, 'header') : null
  useRegisterPageHeaderAction(`form:view-actions:${modelRef}`, pageHeaderViewActions)

  function startNew() {
    if (linkSelection && screenRecord && modelKey) screenRecord.clearRecord(modelKey)
  }

  const invalidFields = [...fields]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .filter((field) => fieldErrors[field.key])
  const recordNav =
    editing && modelKey && screenRecord
      ? screenRecord.recordNav(modelKey, boundId)
      : null
  const saveDisabled = saving || (editing && !isDirty)
  const saveTitle =
    editing && !isDirty ? tr('k.form.no_changes', 'No changes to save') : undefined

  function formActionButtons(mode: 'header' | 'footer') {
    const size = mode === 'header' ? 'sm' : undefined
    return (
      <>
        {props.onCancel ? (
          <Button type="button" size={size} variant="ghost" onClick={() => void handleCancel()}>
            {cancelLabel}
          </Button>
        ) : null}
        {isDirty ? (
          <Button
            type="button"
            size={size}
            variant="ghost"
            onClick={discardChanges}
            disabled={saving}
            {...{ [KEYMAP_ID_ATTR]: 'form-discard' }}
          >
            {tr('k.form.discard', 'Discard')}
          </Button>
        ) : null}
        <Button
          type={mode === 'header' ? 'button' : 'submit'}
          size={size}
          disabled={saveDisabled}
          title={saveTitle}
          onClick={mode === 'header' ? requestSubmit : undefined}
          {...{ [KEYMAP_ID_ATTR]: 'form-save' }}
        >
          {saving ? translateOr(i18n.t, ['k.form.saving'], 'Saving…') : buttonLabel}
        </Button>
      </>
    )
  }

  const pageHeaderFormActions = actionsInPageHeader ? (
    <div className="flex flex-wrap items-center gap-2">{formActionButtons('header')}</div>
  ) : null
  useRegisterPageHeaderAction(`form:actions:${modelRef}`, pageHeaderFormActions)

  return (
    <KFormCtx.Provider value={formContext}>
      <section
        className={cn(
          !embedded && kRecordShellClass,
          !embedded && 'kg-form-shell overflow-visible',
          props.className,
        )}
      >
        {!embedded ? (
          <header
            className={cn(
              kRecordShellHeaderClass,
              'sticky top-0 z-20 rounded-t-[var(--kg-radius)]',
            )}
          >
            <KDataRefreshButton onClick={() => void refresh()} loading={loading} />
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--kg-text)]">
              {headerTitle}
            </h2>
            {isDirty ? (
              <Badge variant="warning" className="shrink-0">
                {tr('k.form.unsaved', 'Unsaved changes')}
              </Badge>
            ) : null}
            <KRecordPager
              nav={recordNav}
              onNavigate={(id) => {
                if (screenRecord && modelKey) screenRecord.selectRecord(modelKey, id)
              }}
            />
            {editing && linkSelection && !explicitId && modelKey && !readOnlyForm ? (
              <Button type="button" variant="ghost" size="sm" onClick={startNew}>
                {newLabel}
              </Button>
            ) : null}
          </header>
        ) : null}

        <div className={cn(embedded ? 'flex min-w-0 flex-col gap-3' : kRecordShellBodyClass)}>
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
          <form ref={formRef} id={props.formId} onSubmit={submit} noValidate>
            {submitAttempted && invalidFields.length > 0 ? (
              <Alert variant="danger" className="mb-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {tr('k.form.fix_errors_title', 'Please fix the highlighted fields.')}
                  </p>
                  <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {invalidFields.map((field) => (
                      <li key={field.key}>
                        <button
                          type="button"
                          className="underline hover:no-underline"
                          onClick={() => requestFocusField(field.key)}
                        >
                          {fieldLabel(field, 0)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </Alert>
            ) : null}
            {props.children ? (
              <div className="flex flex-wrap items-start gap-5">{props.children}</div>
            ) : (
              renderSpecFields()
            )}
            {showFooter ? (
              <div
                className={cn(
                  'kg-form-actions mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--kg-border)] bg-[var(--kg-surface)] pt-3',
                  embedded
                    ? 'sticky bottom-0 z-10 -mx-5 -mb-4 mt-4 justify-end rounded-b-[var(--kg-radius-lg)] px-5 py-3'
                    : 'sticky bottom-0 z-10 -mx-3 -mb-3 justify-start rounded-b-[var(--kg-radius)] px-3 py-3',
                )}
              >
                {embedded ? (
                  <KDataRefreshButton
                    className="mr-auto"
                    onClick={() => void refresh()}
                    loading={loading || saving}
                  />
                ) : null}
                {embedded && isDirty ? (
                  <Badge variant="warning" className="shrink-0">
                    {tr('k.form.unsaved', 'Unsaved changes')}
                  </Badge>
                ) : null}
                {viewActionsInFooter && actionRecord
                  ? renderViewActions(actionRecord, 'footer')
                  : null}
                {viewActionsInFooter && footerFormActions ? <span className="min-w-2 flex-1" /> : null}
                {footerFormActions ? formActionButtons('footer') : null}
              </div>
            ) : null}
          </form>
        )}
        </div>
      </section>
    </KFormCtx.Provider>
  )
}
