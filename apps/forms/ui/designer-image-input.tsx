import { useRef, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn, t } from '@/lib'
import { InlineInput } from './designer-inputs'
import { uploadStaffImage } from './uploads'

type Props = {
  value: string
  onChange: (url: string) => void
  placeholder?: string
  compact?: boolean
  showPreview?: boolean
}

/** Image URL input with staff upload button and inline thumbnail. */
export function ImageUrlInput({ value, onChange, placeholder, compact = false, showPreview = true }: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const upload = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      const asset = await uploadStaffImage(file)
      onChange(asset.url)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('forms.designer.upload_failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-w-0 space-y-1">
      <div className="flex min-w-0 items-center gap-1">
        <InlineInput
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder ?? t('forms.designer.image_url')}
          dir="ltr"
          className={cn('min-w-0 flex-1 text-xs', compact ? '' : 'font-mono')}
        />
        {showPreview && value ? (
          <img
            src={value}
            alt=""
            className={cn('shrink-0 rounded object-cover', compact ? 'size-6' : 'size-8')}
          />
        ) : null}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            void upload(file)
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 w-7 shrink-0 px-0"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
          title={t('forms.designer.upload_image')}
          aria-label={t('forms.designer.upload_image')}
        >
          <ImagePlus className={cn('size-3.5', busy && 'animate-pulse')} />
        </Button>
        {value ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 shrink-0 px-0"
            onClick={() => onChange('')}
            title={t('forms.designer.remove_image')}
            aria-label={t('forms.designer.remove_image')}
          >
            <X className="size-3.5" />
          </Button>
        ) : null}
      </div>
      {error ? <p className="text-xs text-[var(--kg-danger)]">{error}</p> : null}
    </div>
  )
}
