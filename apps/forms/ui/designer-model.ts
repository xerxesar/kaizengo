import type { ChoiceDef, Definition, QuestionDef } from './form-api'

export type QuestionTypeOption = { value: string; labelKey: string }

export const QUESTION_TYPES: QuestionTypeOption[] = [
  { value: 'radiogroup', labelKey: 'forms.designer.type_single' },
  { value: 'checkbox', labelKey: 'forms.designer.type_multi' },
  { value: 'imagepicker:single', labelKey: 'forms.designer.type_image_single' },
  { value: 'imagepicker:multi', labelKey: 'forms.designer.type_image_multi' },
  { value: 'text', labelKey: 'forms.designer.type_text' },
  { value: 'comment', labelKey: 'forms.designer.type_long' },
  { value: 'text:email', labelKey: 'forms.designer.type_email' },
  { value: 'text:tel', labelKey: 'forms.designer.type_phone' },
  { value: 'text:number', labelKey: 'forms.designer.type_number' },
  { value: 'file:single', labelKey: 'forms.designer.type_file_single' },
  { value: 'file:multi', labelKey: 'forms.designer.type_file_multi' },
]

const DEFAULT_CHOICE_COUNT = 2
const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024

export type DesignerActions = {
  addPage: () => void
  movePage: (index: number, direction: 1 | -1) => void
  deletePage: (index: number) => void
  patchPage: (pageIndex: number, patch: Partial<PagePatch>) => void
  addQuestion: (pageIndex: number, typeValue?: string) => void
  patchQuestion: (pageIndex: number, name: string, patch: Partial<QuestionDef>) => void
  setQuestionType: (pageIndex: number, name: string, typeValue: string) => void
  renameQuestion: (pageIndex: number, name: string, nextName: string) => void
  moveQuestion: (pageIndex: number, index: number, direction: 1 | -1) => void
  moveQuestionTo: (pageIndex: number, from: number, to: number) => void
  duplicateQuestion: (pageIndex: number, index: number) => void
  deleteQuestion: (pageIndex: number, index: number) => void
  patchChoice: (
    pageIndex: number,
    questionName: string,
    choiceIndex: number,
    patch: Partial<ChoiceDef>,
  ) => void
  addChoice: (pageIndex: number, questionName: string) => void
  deleteChoice: (pageIndex: number, questionName: string, choiceIndex: number) => void
}

export type PagePatch = {
  title: string
  description: string
}

export function slugify(text: string, fallback: string) {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return slug || fallback
}

export function uniqueName(base: string, taken: Set<string>) {
  let candidate = base
  let n = 1
  while (taken.has(candidate)) {
    n += 1
    candidate = `${base}${n}`
  }
  return candidate
}

export function allQuestionNames(definition: Definition) {
  const names = new Set<string>()
  for (const page of definition.pages) {
    for (const question of page.elements) names.add(question.name)
  }
  return names
}

export function isChoiceType(typeValue: string) {
  return (
    typeValue === 'radiogroup' ||
    typeValue === 'checkbox' ||
    typeValue === 'dropdown' ||
    typeValue === 'ranking' ||
    typeValue.startsWith('imagepicker')
  )
}

export function isImageChoiceType(typeValue: string) {
  return typeValue.startsWith('imagepicker')
}

export function isFileType(typeValue: string) {
  return typeValue.startsWith('file')
}

export function questionTypeValue(question: QuestionDef) {
  if (question.type === 'text' && question.inputType) return `text:${question.inputType}`
  if (question.type === 'imagepicker') return `imagepicker:${question.multiSelect ? 'multi' : 'single'}`
  if (question.type === 'file') return `file:${question.allowMultiple ? 'multi' : 'single'}`
  return question.type
}

function clearUploadProps(question: QuestionDef) {
  delete question.allowMultiple
  delete question.storeDataAsText
  delete question.waitForUpload
  delete question.acceptedTypes
  delete question.maxSize
  delete question.allowImagesPreview
}

export function applyQuestionType(question: QuestionDef, typeValue: string) {
  const [type, variant] = typeValue.split(':')
  question.type = type

  if (type === 'text') {
    if (variant) question.inputType = variant
    else delete question.inputType
  } else {
    delete question.inputType
  }

  if (type === 'imagepicker') question.multiSelect = variant === 'multi'
  else delete question.multiSelect

  if (type === 'file') {
    question.allowMultiple = variant === 'multi'
    question.storeDataAsText = false
    question.waitForUpload = true
    question.acceptedTypes = 'image/*'
    question.maxSize = MAX_IMAGE_UPLOAD_BYTES
    question.allowImagesPreview = true
  } else {
    clearUploadProps(question)
  }

  if (isChoiceType(typeValue)) {
    if (!Array.isArray(question.choices) || question.choices.length === 0) {
      question.choices = Array.from({ length: DEFAULT_CHOICE_COUNT }, (_, i) => ({
        value: `option${i + 1}`,
        text: '',
      }))
    }
  } else {
    delete question.choices
  }
}

export function newQuestion(definition: Definition, typeValue = 'radiogroup'): QuestionDef {
  const question: QuestionDef = {
    type: 'radiogroup',
    name: uniqueName('question', allQuestionNames(definition)),
    title: '',
  }
  applyQuestionType(question, typeValue)
  return question
}

export function emptyDefinition(): Definition {
  return { showProgressBar: 'top', pages: [{ name: 'page1', title: '', elements: [] }] }
}

export function moveItem<T>(items: T[], index: number, direction: 1 | -1): T[] {
  return moveItemTo(items, index, index + direction)
}

export function moveItemTo<T>(items: T[], from: number, to: number): T[] {
  const next = [...items]
  if (from < 0 || from >= next.length) return next
  const [moved] = next.splice(from, 1)
  const target = Math.max(0, Math.min(to, next.length))
  next.splice(target, 0, moved)
  return next
}

export function newChoice(choices: ChoiceDef[]): ChoiceDef {
  const taken = new Set(choices.map((c) => c.value))
  return { value: uniqueName('option', taken), text: '' }
}

/** Derive a unique choice value from its label, avoiding the other choices. */
export function choiceValueFor(text: string, index: number, choices: ChoiceDef[]) {
  const base = slugify(text, `option${index + 1}`)
  const taken = new Set(choices.filter((_, i) => i !== index).map((c) => c.value))
  return uniqueName(base, taken)
}

/** Normalize a user entry into a valid unique question key. */
export function normalizeQuestionKey(input: string, taken: Set<string>) {
  return uniqueName(slugify(input, 'question'), taken)
}
