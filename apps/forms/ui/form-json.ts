import type {
  CalculationDef,
  ChoiceDef,
  ChoiceEffectDef,
  Definition,
  FormMeta,
  QuestionDef,
} from './form-api'
import { slugify, uniqueName } from './designer-model'

/**
 * JSON import/export for form definitions. The definition format is SurveyJS
 * JSON (pages -> elements -> choices) plus our extension keys: top-level
 * `calculations`, choice `effects`, question/choice `imageLink`. Imports accept
 * either a plain SurveyJS form JSON document or a KaizenGo forms export
 * (`{ format, meta, definition }`).
 */

export const FORM_JSON_FORMAT = 'kaizengo.forms/v1'

const SUPPORTED_TYPES = new Set([
  'radiogroup',
  'checkbox',
  'imagepicker',
  'dropdown',
  'ranking',
  'text',
  'comment',
  'boolean',
  'rating',
  'slider',
  'file',
  'image',
  'html',
  'panel',
])

// Common SurveyJS-ish aliases (or custom-authored types) mapped onto the real
// SurveyJS question types. Without this SurveyJS ignores the element entirely
// ("The survey doesn't contain any visible elements.").
const QUESTION_TYPE_ALIASES: Record<string, string> = {
  single: 'radiogroup',
  singlechoice: 'radiogroup',
  single_choice: 'radiogroup',
  radio: 'radiogroup',
  radiobutton: 'radiogroup',
  multichoice: 'checkbox',
  multi_choice: 'checkbox',
  multi_: 'checkbox',
  multiple: 'checkbox',
  multi: 'checkbox',
  checkboxes: 'checkbox',
  checkbox: 'checkbox',
  select: 'dropdown',
  dropdown: 'dropdown',
  shorttext: 'text',
  short_text: 'text',
  text: 'text',
  longtext: 'comment',
  long_text: 'comment',
  textarea: 'comment',
  comment: 'comment',
  number: 'text',
  email: 'text',
  phone: 'text',
  tel: 'text',
  fileupload: 'file',
  upload: 'file',
  file: 'file',
  imagechoice: 'imagepicker',
  imagechoices: 'imagepicker',
  images: 'imagepicker',
  imagepicker: 'imagepicker',
  bool: 'boolean',
  yesno: 'boolean',
  boolean: 'boolean',
  rating: 'rating',
  slider: 'slider',
  ranking: 'ranking',
  image: 'image',
  html: 'html',
  panel: 'panel',
}

function normalizeQuestionType(rawType: string): { type: string; inputType?: string } {
  const lower = rawType.trim().toLowerCase()
  if (lower === 'number' || lower === 'email' || lower === 'phone' || lower === 'tel') {
    return { type: 'text', inputType: lower === 'phone' ? 'tel' : lower }
  }
  return { type: QUESTION_TYPE_ALIASES[lower] ?? rawType.trim() }
}

const META_STRING_KEYS = ['name', 'title', 'kind', 'description', 'currency'] as const

export type ImportOutcome =
  | { ok: true; meta: Partial<FormMeta>; definition: Definition; warnings: string[] }
  | { ok: false; error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalizeMeta(raw: unknown, fallbackTitle?: unknown, fallbackDescription?: unknown): Partial<FormMeta> {
  const out: Partial<FormMeta> = {}
  const rec = isRecord(raw) ? raw : {}

  for (const key of META_STRING_KEYS) {
    if (typeof rec[key] === 'string') out[key] = rec[key] as string
  }
  if (out.title === undefined && typeof fallbackTitle === 'string') out.title = fallbackTitle
  if (out.description === undefined && typeof fallbackDescription === 'string') {
    out.description = fallbackDescription
  }
  if (out.kind && !['website', 'service', 'custom'].includes(out.kind)) out.kind = 'custom'
  if (out.currency !== undefined && !out.currency.trim()) out.currency = 'IRR'
  if (typeof rec.active === 'boolean') out.active = rec.active
  return out
}

function normalizeEffects(
  raw: unknown,
  warnings: string[],
  context: string,
): ChoiceEffectDef[] | undefined {
  if (!Array.isArray(raw)) return undefined

  const out: ChoiceEffectDef[] = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    const calculation = typeof item.calculation === 'string' ? item.calculation.trim() : ''
    const operation = typeof item.operation === 'string' ? item.operation.trim().toLowerCase() : ''
    if (!calculation) continue
    if (!['add', 'subtract', 'reset'].includes(operation)) {
      warnings.push(`${context}: unsupported effect operation "${operation}"`)
      continue
    }
    const value = Number(item.value)
    out.push({
      calculation,
      operation,
      value: operation === 'reset' ? 0 : Number.isFinite(value) ? value : 0,
    })
  }
  return out.length > 0 ? out : undefined
}

function normalizeChoices(raw: unknown, warnings: string[], context: string): ChoiceDef[] | undefined {
  if (!Array.isArray(raw)) return undefined

  const choices: ChoiceDef[] = []
  const taken = new Set<string>()
  raw.forEach((item, index) => {
    let value = ''
    let text = ''
    let imageLink: string | undefined
    let effects: ChoiceEffectDef[] | undefined
    let base: Record<string, unknown> = {}

    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
      text = String(item)
      value = text.trim() || `option${index + 1}`
    } else if (isRecord(item)) {
      base = { ...item }
      text = typeof item.text === 'string' ? item.text : typeof item.title === 'string' ? item.title : ''
      if (item.value != null) value = String(item.value).trim()
      if (!value) value = slugify(text, `option${index + 1}`)
      if (!text) text = value
      if (typeof item.imageLink === 'string' && item.imageLink.trim()) imageLink = item.imageLink.trim()
      effects = normalizeEffects(item.effects, warnings, `${context} choice "${text || value}"`)
    } else {
      return
    }

    if (!value) value = `option${index + 1}`
    if (!text) text = value

    const unique = uniqueName(value, taken)
    if (unique !== value) warnings.push(`${context}: duplicate choice value "${value}" renamed to "${unique}"`)
    value = unique
    taken.add(value)

    const choice: Record<string, unknown> = { ...base, value, text }
    if (imageLink) choice.imageLink = imageLink
    else delete choice.imageLink
    if (effects) choice.effects = effects
    else delete choice.effects
    choices.push(choice as unknown as ChoiceDef)
  })
  return choices
}

function normalizeElement(el: Record<string, unknown>, names: Set<string>, warnings: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = { ...el }
  const rawType = typeof el.type === 'string' && el.type.trim() ? el.type.trim() : 'text'
  const normalizedType = normalizeQuestionType(rawType)
  const type = normalizedType.type
  out.type = type
  if (normalizedType.inputType && typeof out.inputType !== 'string') {
    out.inputType = normalizedType.inputType
  }
  if (Array.isArray(out.choices) === false && Array.isArray(el.options)) {
    out.choices = el.options
    delete out.options
  }

  let name = typeof el.name === 'string' ? el.name.trim() : ''
  if (!name) {
    const hint = typeof el.title === 'string' && el.title.trim() ? el.title : type
    name = uniqueName(slugify(hint, 'question'), names)
  } else if (names.has(name)) {
    const next = uniqueName(name, names)
    warnings.push(`Duplicate question name "${name}" renamed to "${next}"`)
    name = next
  }
  names.add(name)
  out.name = name

  if (typeof out.title !== 'string') {
    out.title = typeof el.label === 'string' && el.label.trim() ? el.label : name
  }
  if (!SUPPORTED_TYPES.has(type)) {
    warnings.push(`Question "${name}": type "${type}" is not fully supported by the answer validator`)
  }

  if (Array.isArray(el.elements)) {
    const nested: unknown[] = []
    for (const child of el.elements) {
      if (isRecord(child)) nested.push(normalizeElement(child, names, warnings))
    }
    out.elements = nested
  }

  if (Array.isArray(el.choices)) {
    const choices = normalizeChoices(el.choices, warnings, `Question "${name}"`)
    if (choices) out.choices = choices
  }
  return out
}

function normalizeCalculations(raw: unknown, warnings: string[]): CalculationDef[] | undefined {
  if (!Array.isArray(raw)) return undefined

  const calcs: CalculationDef[] = []
  const taken = new Set<string>()
  for (const item of raw) {
    if (!isRecord(item)) continue
    const rawKey = typeof item.key === 'string' ? item.key.trim() : ''
    if (!rawKey) {
      warnings.push('Skipped a calculation without a key')
      continue
    }
    const key = uniqueName(rawKey, taken)
    if (key !== rawKey) warnings.push(`Calculation "${rawKey}" renamed to "${key}" (duplicate key)`)
    taken.add(key)

    const calc: CalculationDef = {
      key,
      label: typeof item.label === 'string' && item.label.trim() ? item.label : key,
    }
    if (typeof item.expression === 'string' && item.expression.trim()) {
      calc.expression = item.expression.trim()
    }
    const base = Number(item.baseValue)
    if (Number.isFinite(base)) calc.baseValue = base
    if (item.format === 'currency' || item.format === 'number') calc.format = item.format
    if (typeof item.primary === 'boolean') calc.primary = item.primary
    calcs.push(calc)
  }
  return calcs
}

/** Serialize a form (meta + definition) as pretty JSON for export. */
export function exportFormJson(meta: FormMeta, definition: Definition): string {
  return JSON.stringify({ format: FORM_JSON_FORMAT, meta, definition }, null, 2)
}

/** Parse and normalize a SurveyJS / exported form JSON document. */
export function importFormJson(text: string): ImportOutcome {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Invalid JSON' }
  }
  if (!isRecord(parsed)) return { ok: false, error: 'JSON must be an object' }

  const wrapper = isRecord(parsed.definition) && !Array.isArray(parsed.pages)
  const rawDefinition = wrapper ? (parsed.definition as Record<string, unknown>) : parsed
  const meta = wrapper
    ? normalizeMeta(parsed.meta, rawDefinition.title, rawDefinition.description)
    : normalizeMeta(undefined, parsed.title, parsed.description)

  if (!Array.isArray(rawDefinition.pages) || rawDefinition.pages.length === 0) {
    return { ok: false, error: 'Form JSON must contain a non-empty "pages" array' }
  }

  const normalized = normalizeDefinitionData(rawDefinition)
  return {
    ok: true,
    meta,
    definition: normalized.definition,
    warnings: normalized.warnings,
  }
}

/**
 * Normalize a stored or imported definition: page/question names, SurveyJS
 * type aliases (`single` -> radiogroup, `multi` -> checkbox, ...), choices,
 * calculation effects. Safe to call on forms loaded from the database too
 * (e.g. forms saved before type aliases were normalized).
 */
export function normalizeDefinitionData(raw: unknown): { definition: Definition; warnings: string[] } {
  let parsedRaw: unknown = raw
  if (typeof raw === 'string' && raw.trim()) {
    try {
      parsedRaw = JSON.parse(raw) as unknown
    } catch {
      parsedRaw = {}
    }
  }
  const rawDefinition: Record<string, unknown> = isRecord(parsedRaw) ? parsedRaw : {}
  const warnings: string[] = []
  const names = new Set<string>()
  const pageNames = new Set<string>()

  const rawPages =
    Array.isArray(rawDefinition.pages) && rawDefinition.pages.length > 0
      ? rawDefinition.pages
      : [{ name: 'page1', elements: [] }]

  const pages = rawPages.map((rawPage, index) => {
    const page = isRecord(rawPage) ? rawPage : {}
    let pageName = typeof page.name === 'string' ? page.name.trim() : ''
    if (!pageName) pageName = uniqueName(`page${index + 1}`, pageNames)
    else if (pageNames.has(pageName)) pageName = uniqueName(pageName, pageNames)
    pageNames.add(pageName)

    const elements: unknown[] = []
    if (Array.isArray(page.elements)) {
      for (const el of page.elements) {
        if (isRecord(el)) elements.push(normalizeElement(el, names, warnings))
      }
    }
    return { ...page, name: pageName, elements }
  })

  const calculations = normalizeCalculations(rawDefinition.calculations, warnings)
  const definition: Record<string, unknown> = { ...rawDefinition, pages }
  if (calculations !== undefined) definition.calculations = calculations
  else delete definition.calculations

  // Warn about effects pointing at calculations that do not exist.
  const calcKeys = new Set((calculations ?? []).map((calc) => calc.key))
  const seenEffectWarnings = new Map<string, boolean>()
  for (const page of pages) {
    for (const el of page.elements as QuestionDef[]) {
      for (const choice of el.choices ?? []) {
        for (const effect of choice.effects ?? []) {
          if (!calcKeys.has(effect.calculation)) {
            const effectKey = `${el.name}:${choice.value}:${effect.calculation}`
            if (!seenEffectWarnings.has(effectKey)) {
              seenEffectWarnings.set(effectKey, true)
              warnings.push(`Question "${el.name}": effect targets unknown calculation "${effect.calculation}"`)
            }
          }
        }
      }
    }
  }

  return { definition: definition as unknown as Definition, warnings }
}
