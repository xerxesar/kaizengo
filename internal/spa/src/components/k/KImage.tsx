import { useState } from 'react'
import { registerFieldWidget, type FieldWidgetProps } from '@/lib/field-widgets'
import { cn } from '@/lib/utils'

function valueAsString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function looksLikeImage(value: string, record?: Record<string, unknown>): boolean {
  const mime = String(record?.mimeType ?? record?.mime_type ?? '').toLowerCase()
  if (mime.startsWith('image/')) return true
  if (/^data:image\//i.test(value)) return true
  return /\.(avif|gif|jpe?g|png|svg|webp)(?:[?#]|$)/i.test(value)
}

function ImageValue({
  value,
  record,
  field,
  variant,
  surface,
}: {
  value: unknown
  record?: Record<string, unknown>
  field: FieldWidgetProps['field']
  variant: 'preview' | 'thumb'
  surface?: FieldWidgetProps['surface']
}) {
  const [failed, setFailed] = useState(false)
  const url = valueAsString(value)
  const alt = String(field.label || record?.name || record?.fileName || 'Image')
  if (!url) return <span className="text-[var(--kg-text-muted)]">—</span>
  if (!looksLikeImage(url, record) || failed) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="block max-w-full truncate text-xs text-[var(--kg-primary)] hover:underline"
        title={url}
      >
        {failed ? `${alt} (preview unavailable)` : url}
      </a>
    )
  }
  const image = (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn(
        variant === 'thumb'
          ? 'block h-10 w-10 rounded-[var(--kg-radius)] object-cover'
          : surface === 'collection'
            ? 'block h-32 w-full object-cover'
            : 'block max-h-72 max-w-full rounded-[var(--kg-radius)] object-contain',
      )}
    />
  )
  if (variant === 'thumb' || surface === 'collection') return image
  return (
    <a href={url} target="_blank" rel="noreferrer" className="inline-block max-w-full" title={url}>
      {image}
    </a>
  )
}

function ImagePreviewWidget(props: FieldWidgetProps) {
  return (
    <ImageValue
      value={props.value}
      record={props.record}
      field={props.field}
      variant="preview"
      surface={props.surface}
    />
  )
}

function ImageThumbWidget(props: FieldWidgetProps) {
  return (
    <ImageValue
      value={props.value}
      record={props.record}
      field={props.field}
      variant="thumb"
      surface={props.surface}
    />
  )
}

registerFieldWidget('image', ImagePreviewWidget)
registerFieldWidget('imageThumb', ImageThumbWidget)
