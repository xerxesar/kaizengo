import { useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { t } from '@/lib'
import type { FormMeta, QuestionDef } from './form-api'
import { QUESTION_TYPES, questionTypeValue, type DesignerActions } from './designer-model'
import { questionTypeIcon } from './designer-icons'
import { ImageUrlInput } from './designer-image-input'

const SELECT_CLASS =
  'h-[var(--kg-control-height)] w-full rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] px-2 text-sm'

type Props = {
  meta: FormMeta
  pageIndex: number
  question: QuestionDef | null
  actions: DesignerActions
  onPatchMeta: (patch: Partial<FormMeta>) => void
  onDeselectQuestion: () => void
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--kg-text-muted)]">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function Labeled({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="text-[var(--kg-text-muted)]">{label}</span>
      {children}
      {hint ? <span className="block text-xs text-[var(--kg-text-muted)]">{hint}</span> : null}
    </label>
  )
}

function KeyField({ initial, onCommit }: { initial: string; onCommit: (next: string) => void }) {
  const [value, setValue] = useState(initial)

  const commit = () => {
    const next = value.trim()
    if (!next || next === initial) {
      setValue(initial)
      return
    }
    onCommit(next)
  }

  return (
    <Labeled label={t('forms.designer.key')} hint={t('forms.designer.key_hint')}>
      <Input
        value={value}
        dir="ltr"
        onChange={(event) => setValue(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
        className="font-mono text-xs"
      />
    </Labeled>
  )
}

function QuestionInspector({ question, pageIndex, actions, onDeselectQuestion }: {
  question: QuestionDef
  pageIndex: number
  actions: DesignerActions
  onDeselectQuestion: () => void
}) {
  const typeValue = questionTypeValue(question)
  const TypeIcon = questionTypeIcon(typeValue)
  const knownType = QUESTION_TYPES.some((type) => type.value === typeValue)

  return (
    <Section
      title={t('forms.designer.question_settings')}
      action={
        <Button type="button" variant="ghost" size="sm" className="h-6 gap-1 px-1.5 text-xs" onClick={onDeselectQuestion}>
          <ChevronLeft className="size-3.5 rtl:rotate-180" />
          {t('forms.designer.back_to_page')}
        </Button>
      }
    >
      <Labeled label={t('forms.designer.type')}>
        <div className="flex items-center gap-2">
          <TypeIcon className="size-4 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
          <select
            value={typeValue}
            onChange={(event) => actions.setQuestionType(pageIndex, question.name, event.target.value)}
            className={SELECT_CLASS}
          >
            {!knownType ? <option value={typeValue}>{question.type}</option> : null}
            {QUESTION_TYPES.map((type) => (
              <option key={type.value} value={type.value}>
                {t(type.labelKey)}
              </option>
            ))}
          </select>
        </div>
      </Labeled>

      <KeyField
        key={question.name}
        initial={question.name}
        onCommit={(next) => actions.renameQuestion(pageIndex, question.name, next)}
      />

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={Boolean(question.isRequired)}
          onChange={(event) =>
            actions.patchQuestion(pageIndex, question.name, { isRequired: event.target.checked })
          }
          className="size-4 accent-[var(--kg-accent)]"
        />
        {t('forms.designer.required')}
      </label>

      <div className="space-y-1">
        <span className="text-sm text-[var(--kg-text-muted)]">{t('forms.designer.question_image')}</span>
        <ImageUrlInput
          value={question.imageLink ?? ''}
          onChange={(url) => actions.patchQuestion(pageIndex, question.name, { imageLink: url || undefined })}
          showPreview={false}
        />
        {question.imageLink ? (
          <img src={question.imageLink} alt="" className="max-h-36 rounded-lg object-contain" />
        ) : null}
      </div>
    </Section>
  )
}

function FormSettings({ meta, onPatchMeta }: { meta: FormMeta; onPatchMeta: (patch: Partial<FormMeta>) => void }) {
  return (
    <Section title={t('forms.designer.form_settings')}>
      <Labeled label={t('forms.field.name')}>
        <Input value={meta.name} onChange={(event) => onPatchMeta({ name: event.target.value })} />
      </Labeled>
      <Labeled label={t('forms.field.kind')}>
        <select
          value={meta.kind}
          onChange={(event) => onPatchMeta({ kind: event.target.value })}
          className={SELECT_CLASS}
        >
          <option value="website">{t('forms.kind.website')}</option>
          <option value="service">{t('forms.kind.service')}</option>
          <option value="custom">{t('forms.kind.custom')}</option>
        </select>
      </Labeled>
      <Labeled label={t('forms.field.currency')}>
        <Input value={meta.currency} onChange={(event) => onPatchMeta({ currency: event.target.value })} />
      </Labeled>
      <Labeled label={t('forms.field.description')}>
        <Textarea
          value={meta.description}
          rows={2}
          onChange={(event) => onPatchMeta({ description: event.target.value })}
          className="min-h-0"
        />
      </Labeled>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={meta.active}
          onChange={(event) => onPatchMeta({ active: event.target.checked })}
          className="size-4 accent-[var(--kg-accent)]"
        />
        {t('forms.field.active')}
      </label>
    </Section>
  )
}

export function DesignerInspector({
  meta,
  pageIndex,
  question,
  actions,
  onPatchMeta,
  onDeselectQuestion,
}: Props) {
  return (
    <aside className="space-y-4 lg:sticky lg:top-[5.5rem] lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto">
      {question ? (
        <QuestionInspector
          question={question}
          pageIndex={pageIndex}
          actions={actions}
          onDeselectQuestion={onDeselectQuestion}
        />
      ) : (
        <>
          <p className="rounded-xl border border-dashed border-[var(--kg-border)] px-3 py-2 text-xs text-[var(--kg-text-muted)]">
            {t('forms.designer.select_hint')}
          </p>
          <FormSettings meta={meta} onPatchMeta={onPatchMeta} />
        </>
      )}
    </aside>
  )
}
