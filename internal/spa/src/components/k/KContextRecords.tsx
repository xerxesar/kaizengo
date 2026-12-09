import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { registerFieldWidget, type FieldWidgetProps } from '@/lib/field-widgets'
import {
  contextLinkLabel,
  openContextRecord,
  type ContextRecordLink,
} from '@/lib/open-context-record'

function normalizeLink(item: ContextRecordLink): ContextRecordLink {
  const label = item.label?.trim()
  if (label === '<nil>' || label === 'null') {
    return { ...item, label: null }
  }
  return item
}

export function parseContextLinks(value: unknown): ContextRecordLink[] {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is ContextRecordLink => {
        if (!item || typeof item !== 'object') return false
        const id = (item as ContextRecordLink).id
        return typeof id === 'string' && id.trim() !== ''
      })
      .map(normalizeLink)
  }
  if (typeof value === 'string') {
    const text = value.trim()
    if (!text || text === '<nil>' || text === 'null') return []
    try {
      const parsed = JSON.parse(text) as unknown
      return parseContextLinks(parsed)
    } catch {
      return []
    }
  }
  return []
}

function linksFromRecord(record?: Record<string, unknown>): ContextRecordLink[] {
  if (!record) return []
  const app = String(record.contextApp ?? record.context_app ?? '').trim()
  const model = String(record.contextModel ?? record.context_model ?? '').trim()
  const id = String(record.contextRecordId ?? record.context_record_id ?? '').trim()
  if (!app || !model || !id) return []
  return [{ app, model, id }]
}

function ContextRecordsWidget({ value, record, surface }: FieldWidgetProps) {
  const parsed = parseContextLinks(value)
  const links = parsed.length > 0 ? parsed : linksFromRecord(record)
  if (!links.length) {
    return null
  }
  if (surface === 'collection') {
    return (
      <div className="flex flex-wrap gap-1">
        {links.map((link) => {
          const key = `${link.app ?? ''}.${link.model ?? ''}:${link.id}`
          return (
            <Button
              key={key}
              type="button"
              variant="link"
              size="sm"
              className="h-auto px-0 py-0 text-xs font-normal"
              onClick={(event) => {
                event.preventDefault()
                event.stopPropagation()
                openContextRecord(link, event)
              }}
            >
              {contextLinkLabel(link)}
            </Button>
          )
        })}
      </div>
    )
  }
  return (
    <ul className="flex flex-col gap-2">
      {links.map((link) => {
        const key = `${link.app ?? ''}.${link.model ?? ''}:${link.id}`
        return (
          <li key={key}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-auto max-w-full justify-start gap-2 py-1.5 text-left font-normal"
              onClick={() => openContextRecord(link)}
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden />
              <span className="min-w-0 truncate">{contextLinkLabel(link)}</span>
            </Button>
          </li>
        )
      })}
    </ul>
  )
}

registerFieldWidget('contextRecords', ContextRecordsWidget)