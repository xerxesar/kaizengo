import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { t, uploadStorageFile } from '@/lib'

type Props = {
  id?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  ownerModel?: string
  ownerRecordId?: string
  accept?: string
}

/** URL input with direct upload to the central storage app (public visibility). */
export function MediaUploadInput({
  id,
  value,
  onChange,
  placeholder,
  ownerModel,
  ownerRecordId,
  accept = 'image/*',
}: Props) {
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function upload(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      const owner =
        ownerModel && ownerRecordId
          ? { ownerApp: 'website', ownerModel, ownerRecordId }
          : {}
      const stored = await uploadStorageFile(file, {
        app: 'website',
        visibility: 'public',
        ...owner,
      })
      onChange(stored.publicUrl || stored.url)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('website.ui.upload_failed'))
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="space-y-1">
      <div className="flex min-w-0 items-center gap-2">
        <Input
          id={id}
          dir="ltr"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
        <input
          ref={fileRef}
          type="file"
          className="sr-only"
          accept={accept}
          onChange={(e) => void upload(e.target.files?.[0])}
        />
        <Button
          type="button"
          variant="secondary"
          size="md"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          title={t('website.ui.upload_image')}
        >
          <Upload className="size-4" aria-hidden />
          {busy ? t('website.ui.uploading') : t('website.ui.upload_image')}
        </Button>
      </div>
      {value ? (
        <img
          src={value}
          alt=""
          className="max-h-20 max-w-full rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface-muted)] object-contain p-1"
        />
      ) : null}
      {error ? <p className="text-xs text-[var(--kg-danger)]">{error}</p> : null}
    </div>
  )
}
