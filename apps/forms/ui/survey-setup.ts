import { SurveyModel } from 'survey-core'
import { getI18nLocale } from '@/lib'
import { renderTextMedia } from './text-media'
import 'survey-core/survey.i18n'
import 'survey-core/survey-core.min.css'

/** Active UI locale mapped to SurveyJS locale ids. */
export function formsLocale() {
  return getI18nLocale() === 'fa' ? 'fa' : 'en'
}

function cloneDefinition(definition: unknown): Record<string, unknown> {
  try {
    if (typeof definition === 'string') {
      const parsed = JSON.parse(definition)
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
    }
    return JSON.parse(JSON.stringify(definition ?? {})) as Record<string, unknown>
  } catch {
    return {}
  }
}

/**
 * Question-level `imageLink` is our designer's custom property; SurveyJS
 * doesn't know it on regular questions. Append it to the description as a
 * markdown image and drop the custom property before creating the model.
 * Image pickers always show choice text under the image and default to a
 * larger responsive card size so screenshots stay readable.
 */
function applyQuestionImages(definition: Record<string, unknown>): Record<string, unknown> {
  const walk = (elements: unknown[]) => {
    for (const item of elements) {
      const el = item as Record<string, unknown>
      if (!el || typeof el !== 'object') continue
      if (Array.isArray(el.elements)) walk(el.elements)
      if (el.type === 'imagepicker') {
        el.showLabel = true
        const hasFixedWidth =
          typeof el.imageWidth === 'number' && el.imageWidth > 0
        if (!hasFixedWidth) {
          if (el.minImageWidth == null) el.minImageWidth = 300
          if (el.maxImageWidth == null) el.maxImageWidth = 420
          if (el.minImageHeight == null) el.minImageHeight = 160
          if (el.maxImageHeight == null) el.maxImageHeight = 340
        }
      }
      const imageLink = typeof el.imageLink === 'string' ? el.imageLink.trim() : ''
      if (!imageLink || el.type === 'image') continue
      const title = typeof el.title === 'string' ? el.title.replace(/[[\]]/g, ' ') : ''
      const markdown = `![${title}](${imageLink})`
      const description = typeof el.description === 'string' ? el.description.trim() : ''
      el.description = description ? `${description}\n\n${markdown}` : markdown
      delete el.imageLink
    }
  }
  const pages = Array.isArray(definition.pages) ? definition.pages : []
  for (const page of pages) {
    const p = page as Record<string, unknown>
    if (Array.isArray(p?.elements)) walk(p.elements)
  }
  return definition
}

export function buildSurveyModel(definition: unknown, locale: string) {
  const prepared = applyQuestionImages(cloneDefinition(definition))
  const model = new SurveyModel(prepared)
  model.locale = locale
  // Completion is handled by our own approve flow, not SurveyJS' page.
  model.showCompletedPage = false
  model.onTextMarkdown.add((_sender, options) => {
    options.html = renderTextMedia(options.text ?? '')
  })
  return model
}
