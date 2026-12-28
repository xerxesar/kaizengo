import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { registerFieldWidget, type FieldWidgetProps } from '@/lib'
import { absoluteUrl, copyText } from './copy'

/**
 * Table/form widget for shareLink: shows the relative link with a copy icon
 * that copies the absolute URL. Registered as `forms.copyLink`; importing
 * this module (the designer page does) activates it bundle-wide.
 */
export function ShareLinkWidget(props: FieldWidgetProps) {
  const [copied, setCopied] = useState(false)
  const link = typeof props.value === 'string' ? props.value : ''

  if (!link) {
    return <span className="text-[var(--kg-text-muted)]">—</span>
  }

  const copy = async (event: React.MouseEvent) => {
    event.stopPropagation()
    if (await copyText(absoluteUrl(link))) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    }
  }

  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      <span className="min-w-0 flex-1 truncate" title={link}>
        {link}
      </span>
      <button
        type="button"
        onClick={(event) => void copy(event)}
        className="shrink-0 rounded p-1 text-[var(--kg-text-muted)] transition-colors hover:bg-[var(--kg-hover)] hover:text-[var(--kg-text)]"
        aria-label="Copy link"
        title="Copy link"
      >
        {copied ? <Check className="size-3.5 text-green-600" /> : <Copy className="size-3.5" />}
      </button>
    </span>
  )
}

registerFieldWidget('forms.copyLink', ShareLinkWidget)
