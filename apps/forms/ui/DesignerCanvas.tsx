import { useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CheckSquare,
  Circle,
  CopyPlus,
  GripVertical,
  Image as ImageIcon,
  ImageUp,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn, t } from '@/lib'
import type { CalculationDef, PageDef, QuestionDef } from './form-api'
import {
  QUESTION_TYPES,
  choiceValueFor,
  isChoiceType,
  isFileType,
  questionTypeValue,
  type DesignerActions,
} from './designer-model'
import { questionTypeIcon } from './designer-icons'
import { InlineInput } from './designer-inputs'
import { ImageUrlInput } from './designer-image-input'
import { ChoiceEffectsEditor } from './designer-effects'

type DropPosition = 'before' | 'after'

type DragBridge = {
  dragging: boolean
  drop: DropPosition | null
  onDragStart: (event: React.DragEvent<HTMLButtonElement>) => void
  onDragEnd: () => void
  onDragOver: (event: React.DragEvent<HTMLDivElement>) => void
  onDrop: (event: React.DragEvent<HTMLDivElement>) => void
}

type CanvasProps = {
  page: PageDef
  pageIndex: number
  calculations: CalculationDef[]
  selectedQuestion: string | null
  onSelectQuestion: (name: string | null) => void
  actions: DesignerActions
}

type CardProps = {
  question: QuestionDef
  pageIndex: number
  index: number
  count: number
  calculations: CalculationDef[]
  selected: boolean
  drag: DragBridge
  actions: DesignerActions
  onSelect: () => void
}

function questionTypeLabel(question: QuestionDef) {
  const typeValue = questionTypeValue(question)
  const found = QUESTION_TYPES.find((type) => type.value === typeValue)
  return found ? t(found.labelKey) : question.type
}

function CardControls({
  pageIndex,
  index,
  count,
  actions,
}: Pick<CardProps, 'pageIndex' | 'index' | 'count' | 'actions'>) {
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 w-6 px-0"
        onClick={(event) => {
          event.stopPropagation()
          actions.duplicateQuestion(pageIndex, index)
        }}
        aria-label={t('forms.designer.duplicate')}
        title={t('forms.designer.duplicate')}
      >
        <CopyPlus className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 w-6 px-0"
        disabled={index === 0}
        onClick={(event) => {
          event.stopPropagation()
          actions.moveQuestion(pageIndex, index, -1)
        }}
        aria-label={t('forms.designer.move_up')}
        title={t('forms.designer.move_up')}
      >
        <ArrowUp className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 w-6 px-0"
        disabled={index >= count - 1}
        onClick={(event) => {
          event.stopPropagation()
          actions.moveQuestion(pageIndex, index, 1)
        }}
        aria-label={t('forms.designer.move_down')}
        title={t('forms.designer.move_down')}
      >
        <ArrowDown className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-6 w-6 px-0"
        onClick={(event) => {
          event.stopPropagation()
          actions.deleteQuestion(pageIndex, index)
        }}
        aria-label={t('forms.designer.delete_question')}
        title={t('forms.designer.delete_question')}
      >
        <Trash2 className="size-3.5 text-[var(--kg-danger)]" />
      </Button>
    </>
  )
}

function ChoiceRows({
  question,
  pageIndex,
  calculations,
  actions,
}: Pick<CardProps, 'question' | 'pageIndex' | 'calculations' | 'actions'>) {
  const choices = question.choices ?? []
  const isMulti = question.type === 'checkbox' || (question.type === 'imagepicker' && Boolean(question.multiSelect))
  const isImageChoice = question.type === 'imagepicker'

  const updateText = (choiceIndex: number, text: string) => {
    actions.patchChoice(pageIndex, question.name, choiceIndex, {
      text,
      value: choiceValueFor(text, choiceIndex, choices),
    })
  }

  return (
    <div className="space-y-2">
      {choices.map((choice, choiceIndex) => (
        <div key={choiceIndex} className="space-y-1">
          <div className="flex items-center gap-1.5">
            {isImageChoice ? (
              <ImageIcon className="ms-1 size-4 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
            ) : isMulti ? (
              <CheckSquare className="ms-1 size-4 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
            ) : (
              <Circle className="ms-1 size-4 shrink-0 text-[var(--kg-text-muted)]" aria-hidden />
            )}
            <InlineInput
              value={choice.text}
              onChange={(event) => updateText(choiceIndex, event.target.value)}
              placeholder={t('forms.designer.option_text')}
              className="min-w-0 flex-1"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 w-6 shrink-0 px-0"
              onClick={(event) => {
                event.stopPropagation()
                actions.deleteChoice(pageIndex, question.name, choiceIndex)
              }}
              aria-label={t('forms.designer.remove_option')}
              title={t('forms.designer.remove_option')}
            >
              <X className="size-3.5" />
            </Button>
          </div>
          {isImageChoice ? (
            <div className="ms-6 pe-1" onClick={(event) => event.stopPropagation()}>
              <ImageUrlInput
                value={choice.imageLink ?? ''}
                onChange={(url) =>
                  actions.patchChoice(pageIndex, question.name, choiceIndex, {
                    imageLink: url || undefined,
                  })
                }
                placeholder={t('forms.designer.option_image')}
                compact
              />
            </div>
          ) : null}
          <details className="ms-6" onClick={(event) => event.stopPropagation()}>
            <summary className="cursor-pointer select-none text-xs text-[var(--kg-text-muted)]">
              {t('forms.effects.summary', (choice.effects ?? []).length)}
            </summary>
            <div className="mt-1.5 pe-1">
              <ChoiceEffectsEditor
                effects={choice.effects ?? []}
                calculations={calculations}
                onChange={(effects) =>
                  actions.patchChoice(pageIndex, question.name, choiceIndex, {
                    effects: effects.length ? effects : undefined,
                  })
                }
              />
            </div>
          </details>
        </div>
      ))}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="ms-5 gap-1 text-xs"
        onClick={(event) => {
          event.stopPropagation()
          actions.addChoice(pageIndex, question.name)
        }}
      >
        <Plus className="size-3.5" />
        {t('forms.designer.add_option')}
      </Button>
    </div>
  )
}

function QuestionCard({
  question,
  pageIndex,
  index,
  count,
  calculations,
  selected,
  drag,
  actions,
  onSelect,
}: CardProps) {
  const typeValue = questionTypeValue(question)
  const TypeIcon = questionTypeIcon(typeValue)

  return (
    <div
      onClick={onSelect}
      onDragOver={drag.onDragOver}
      onDrop={drag.onDrop}
      className={cn(
        'group relative cursor-pointer rounded-xl border bg-[var(--kg-bg)] p-3 ps-9 transition-colors',
        selected
          ? 'border-[var(--kg-accent)] ring-2 ring-[var(--kg-accent-soft)]'
          : 'border-[var(--kg-border)] hover:border-[var(--kg-border-strong)]',
        drag.dragging && 'opacity-50',
      )}
    >
      {drag.drop ? (
        <span
          className={cn(
            'pointer-events-none absolute inset-x-2 h-0.5 rounded-full bg-[var(--kg-accent)]',
            drag.drop === 'before' ? '-top-[3px]' : '-bottom-[3px]',
          )}
          aria-hidden
        />
      ) : null}

      <button
        type="button"
        draggable
        onDragStart={drag.onDragStart}
        onDragEnd={drag.onDragEnd}
        onClick={(event) => event.stopPropagation()}
        className="absolute start-2 top-3 cursor-grab rounded p-1 text-[var(--kg-text-muted)] hover:bg-[var(--kg-surface-hover)] active:cursor-grabbing"
        aria-label={t('forms.designer.drag_hint')}
        title={t('forms.designer.drag_hint')}
      >
        <GripVertical className="size-4" />
      </button>

      <div
        className={cn(
          'absolute end-1.5 top-2 flex items-center gap-0.5 transition-opacity',
          selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100',
        )}
      >
        <CardControls pageIndex={pageIndex} index={index} count={count} actions={actions} />
      </div>

      <div className="flex items-center gap-1.5 text-xs text-[var(--kg-text-muted)]">
        <TypeIcon className="size-3.5" aria-hidden />
        <span>{questionTypeLabel(question)}</span>
        {question.isRequired ? <span className="text-[var(--kg-danger)]">*</span> : null}
      </div>

      <InlineInput
        value={question.title}
        onChange={(event) => actions.patchQuestion(pageIndex, question.name, { title: event.target.value })}
        placeholder={t('forms.designer.question_title')}
        className="pe-32 text-base font-medium"
      />
      <InlineInput
        value={question.description ?? ''}
        onChange={(event) => actions.patchQuestion(pageIndex, question.name, { description: event.target.value })}
        placeholder={t('forms.designer.help_placeholder')}
        className="text-xs text-[var(--kg-text-muted)]"
      />
      {question.imageLink ? (
        <img
          src={question.imageLink}
          alt=""
          className="mt-1 max-h-40 rounded-lg object-contain"
        />
      ) : null}

      <div className="mt-2">
        {isFileType(typeValue) ? (
          <div className="ms-1 flex items-center gap-2 rounded-[var(--kg-radius)] border border-dashed border-[var(--kg-border)] bg-[var(--kg-surface)] px-3 py-2 text-sm text-[var(--kg-text-muted)]">
            <ImageUp className="size-4 shrink-0" aria-hidden />
            {question.allowMultiple
              ? t('forms.designer.answer_upload_multi')
              : t('forms.designer.answer_upload_single')}
          </div>
        ) : isChoiceType(typeValue) ? (
          <ChoiceRows
            question={question}
            pageIndex={pageIndex}
            calculations={calculations}
            actions={actions}
          />
        ) : (
          <div className="ms-1 rounded-[var(--kg-radius)] border border-dashed border-[var(--kg-border)] bg-[var(--kg-surface)] px-3 py-2 text-sm text-[var(--kg-text-muted)]">
            {t('forms.designer.answer_placeholder')}
          </div>
        )}
      </div>
    </div>
  )
}

export function DesignerCanvas({
  page,
  pageIndex,
  calculations,
  selectedQuestion,
  onSelectQuestion,
  actions,
}: CanvasProps) {
  const [dragging, setDragging] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ name: string; position: DropPosition } | null>(null)

  const resetDrag = () => {
    setDragging(null)
    setDropTarget(null)
  }

  const startDrag = (event: React.DragEvent<HTMLButtonElement>, name: string) => {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', name)
    setDragging(name)
  }

  const dragOver = (event: React.DragEvent<HTMLDivElement>, name: string) => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const rect = event.currentTarget.getBoundingClientRect()
    const position: DropPosition = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
    setDropTarget((prev) => (prev?.name === name && prev.position === position ? prev : { name, position }))
  }

  const drop = (event: React.DragEvent<HTMLDivElement>, targetName: string) => {
    event.preventDefault()
    const sourceName = event.dataTransfer.getData('text/plain') || dragging
    const position = dropTarget?.name === targetName ? dropTarget.position : 'before'
    resetDrag()
    if (!sourceName || sourceName === targetName) return

    const from = page.elements.findIndex((element) => element.name === sourceName)
    const targetIndex = page.elements.findIndex((element) => element.name === targetName)
    if (from < 0 || targetIndex < 0) return

    let insertAt = position === 'after' ? targetIndex + 1 : targetIndex
    if (from < insertAt) insertAt -= 1
    actions.moveQuestionTo(pageIndex, from, insertAt)
  }

  return (
    <section className="min-w-0 rounded-2xl border border-[var(--kg-border)] bg-[var(--kg-surface)] p-4 sm:p-6">
      <div
        onClick={() => onSelectQuestion(null)}
        className="mb-4 space-y-1 border-b border-[var(--kg-border)] pb-4"
      >
        <InlineInput
          value={page.title ?? ''}
          onChange={(event) => actions.patchPage(pageIndex, { title: event.target.value })}
          placeholder={t('forms.designer.page_title')}
          aria-label={t('forms.designer.page_title')}
          className="text-2xl font-bold"
        />
        <InlineInput
          value={page.description ?? ''}
          onChange={(event) => actions.patchPage(pageIndex, { description: event.target.value })}
          placeholder={t('forms.field.description')}
          aria-label={t('forms.field.description')}
          className="text-xs text-[var(--kg-text-muted)]"
        />
      </div>

      {page.elements.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-[var(--kg-border)] px-4 py-10 text-center">
          <p className="text-sm text-[var(--kg-text-muted)]">{t('forms.designer.empty_page')}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => actions.addQuestion(pageIndex)}>
            <Plus className="size-4" />
            {t('forms.designer.add_question')}
          </Button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {page.elements.map((question, index) => (
            <QuestionCard
              key={question.name}
              question={question}
              pageIndex={pageIndex}
              index={index}
              count={page.elements.length}
              calculations={calculations}
              selected={selectedQuestion === question.name}
              actions={actions}
              onSelect={() => onSelectQuestion(question.name)}
              drag={{
                dragging: dragging === question.name,
                drop: dropTarget?.name === question.name ? dropTarget.position : null,
                onDragStart: (event) => startDrag(event, question.name),
                onDragEnd: resetDrag,
                onDragOver: (event) => dragOver(event, question.name),
                onDrop: (event) => drop(event, question.name),
              }}
            />
          ))}
        </div>
      )}

      {page.elements.length > 0 ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-3 gap-1"
          onClick={() => actions.addQuestion(pageIndex)}
        >
          <Plus className="size-4" />
          {t('forms.designer.add_question')}
        </Button>
      ) : null}
    </section>
  )
}
