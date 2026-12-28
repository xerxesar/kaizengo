import { gqlFetch } from '@/lib/auth'

/**
 * Shared question-form API for both designers (bespoke FormDesigner and the
 * SurveyJS Creator evaluation page): record types, GraphQL documents, and
 * definition normalization.
 */

export type ChoiceEffectDef = {
  calculation: string
  operation: 'add' | 'subtract' | 'reset' | string
  value?: number
}

export type ChoiceDef = {
  value: string
  text: string
  /** Optional helper text shown with the option. */
  description?: string
  /** Calculation effects applied when this choice is selected. */
  effects?: ChoiceEffectDef[]
  /** Image URL for imagepicker choices. */
  imageLink?: string
}

export type QuestionDef = {
  type: string
  name: string
  title: string
  description?: string
  isRequired?: boolean
  inputType?: string
  /** imagepicker: multiple image choices. */
  multiSelect?: boolean
  /** file: allow multiple uploaded images. */
  allowMultiple?: boolean
  storeDataAsText?: boolean
  waitForUpload?: boolean
  acceptedTypes?: string
  maxSize?: number
  allowImagesPreview?: boolean
  /** Optional image shown with the question (URL or uploaded asset URL). */
  imageLink?: string
  choices?: ChoiceDef[]
}

export type PageDef = {
  name: string
  title?: string
  description?: string
  elements: QuestionDef[]
}

export type CalculationDef = {
  key: string
  label: string
  /** Starting value for value calculations (modified by option effects). */
  baseValue?: number
  /** Optional formula making this a derived calculation (overrides base/effects). */
  expression?: string
  format?: 'currency' | 'number' | string
  primary?: boolean
}

export type Definition = {
  title?: string
  description?: string
  showProgressBar?: string
  calculations?: CalculationDef[]
  pages: PageDef[]
}

export type FormMeta = {
  name: string
  title: string
  kind: string
  description: string
  currency: string
  active: boolean
}

export type FormRecord = FormMeta & {
  id: string
  shareToken?: string | null
  shareExpiresAt?: string | null
  shareLink?: string | null
  definition?: unknown
}

export const LOAD_FORM = `query ($id: ID!) {
  formsQuestionForm(id: $id) {
    id name title kind description currency active
    shareToken shareExpiresAt shareLink definition
  }
}`

export type ResponseRecord = {
  id: string
  formId: string
  title?: string | null
  status?: string | null
  answers?: unknown
  calculations?: unknown
  total?: number | null
  approvedAt?: string | null
  createdAt?: string | null
  updatedAt?: string | null
  customerCompany?: string | null
  customerName?: string | null
  customerPhone?: string | null
  customerEmail?: string | null
  customerNote?: string | null
}

export const LOAD_RESPONSE = `query ($id: ID!) {
  formsResponse(id: $id) {
    id formId title status answers calculations total approvedAt createdAt updatedAt
    customerCompany customerName customerPhone customerEmail customerNote
  }
}`

export const CREATE_FORM = `mutation (
  $name: String!, $title: String!, $kind: String!, $currency: String!,
  $description: String, $active: Boolean, $definition: String
) {
  formsPostQuestionForm(
    name: $name, title: $title, kind: $kind, description: $description,
    currency: $currency, active: $active, definition: $definition
  ) { id shareToken shareExpiresAt shareLink }
}`

export const REVISE_FORM = `mutation (
  $id: ID!, $name: String!, $title: String!, $kind: String!, $currency: String!,
  $description: String, $active: Boolean, $definition: String
) {
  formsReviseQuestionForm(
    id: $id, name: $name, title: $title, kind: $kind, description: $description,
    currency: $currency, active: $active, definition: $definition
  ) { id shareToken shareExpiresAt shareLink }
}`

export const SHARE_FORM = `mutation ($id: ID!) {
  formsShareQuestionForm(id: $id) { id shareToken shareExpiresAt shareLink }
}`

export const DELETE_FORM = `mutation ($id: ID!) { formsDiscardQuestionForm(id: $id) }`

export const emptyMeta: FormMeta = {
  name: '',
  title: '',
  kind: 'website',
  description: '',
  currency: 'IRR',
  active: true,
}

/** Normalize a stored definition into a sane pages/elements structure. */
export function parseDefinition(raw: unknown): Definition {
  let value: unknown = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      return { pages: [{ name: 'page1', elements: [] }] }
    }
  }
  const obj = value as Definition | null
  if (!obj || !Array.isArray(obj.pages) || obj.pages.length === 0) {
    return { pages: [{ name: 'page1', elements: [] }] }
  }
  return {
    ...obj,
    pages: obj.pages.map((page, i) => ({
      ...page,
      name: page.name || `page${i + 1}`,
      elements: Array.isArray(page.elements) ? page.elements : [],
    })),
  }
}

/** Shared save payload for create/revise mutations. */
export function formVariables(meta: FormMeta, definition: unknown) {
  return {
    name: meta.name.trim(),
    title: meta.title.trim(),
    kind: meta.kind,
    description: meta.description || null,
    currency: meta.currency.trim() || 'IRR',
    active: meta.active,
    definition: JSON.stringify(definition),
  }
}
