import { useState } from 'react'
import { ArrowLeft, Check, Loader2, Save, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel'
import { Textarea } from '@/components/ui/textarea'
import { confirmDelete, t } from '@/lib'
import { gqlFetch } from '@/lib/auth'
import {
  DISCARD_CONTENT_TYPE,
  POST_CONTENT_TYPE,
  REVISE_CONTENT_TYPE,
  slugify,
  type ContentTypeRecord,
} from './content-api'

const DEFAULT_SCHEMA = JSON.stringify(
  {
    fields: [
      { name: 'title', type: 'string', required: true },
      { name: 'slug', type: 'string', required: true },
      { name: 'body', type: 'richtext' },
    ],
  },
  null,
  2,
)

type Props = {
  contentType: ContentTypeRecord | null
  onChanged: () => void | Promise<void>
  onRecordId?: (id: string) => void
  onBack: () => void
}

export function ContentTypeEditor({ contentType, onChanged, onRecordId, onBack }: Props) {
  const [id, setId] = useState(contentType?.id ?? '')
  const [name, setName] = useState(contentType?.name ?? '')
  const [nameTouched, setNameTouched] = useState(Boolean(contentType?.name))
  const [title, setTitle] = useState(contentType?.title ?? '')
  const [description, setDescription] = useState(contentType?.description ?? '')
  const [active, setActive] = useState(contentType?.active !== false)
  const [schema, setSchema] = useState(contentType?.schema || DEFAULT_SCHEMA)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function save() {
    const cleanTitle = title.trim()
    const cleanName = (name.trim() || slugify(cleanTitle)).trim()
    if (!cleanTitle) {
      setError('Title is required')
      return
    }
    if (!cleanName) {
      setError('Type key is required')
      return
    }
    try {
      JSON.parse(schema || '{}')
    } catch {
      setError('Schema must be valid JSON')
      return
    }
    const wasNew = !id
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const variables = {
        name: cleanName,
        title: cleanTitle,
        description,
        schema: schema || '{"fields":[]}',
        active,
      }
      let rec: ContentTypeRecord
      if (id) {
        const res = await gqlFetch<{ websiteReviseContentType: ContentTypeRecord }>(
          REVISE_CONTENT_TYPE,
          { id, ...variables },
        )
        rec = res.websiteReviseContentType
      } else {
        const res = await gqlFetch<{ websitePostContentType: ContentTypeRecord }>(
          POST_CONTENT_TYPE,
          variables,
        )
        rec = res.websitePostContentType
      }
      if (rec?.id) {
        setId(rec.id)
        setName(rec.name ?? cleanName)
        setNameTouched(true)
        if (wasNew) onRecordId?.(rec.id)
      }
      setNotice(t('website.ui.saved'))
      await onChanged()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!id) return
    const ok = await confirmDelete(title || name)
    if (!ok) return
    setSaving(true)
    setError('')
    try {
      await gqlFetch(DISCARD_CONTENT_TYPE, { id })
      await onChanged()
      onBack()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Panel>
      <PanelHeader>
        <Button type="button" size="sm" variant="ghost" onClick={onBack}>
          <ArrowLeft className="size-4" />
          {t('website.ui.back')}
        </Button>
        <h2 className="flex-1 text-sm font-semibold text-[var(--kg-text)]">
          {id ? t('website.ui.edit_type') : t('website.ui.new_type')}
        </h2>
        <div className="flex items-center gap-1.5">
          <Button type="button" size="sm" disabled={saving} onClick={() => void save()}>
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            {t('website.ui.save')}
          </Button>
          {id ? (
            <Button type="button" size="sm" variant="danger-soft" disabled={saving} onClick={() => void remove()}>
              <Trash2 className="size-3.5" />
            </Button>
          ) : null}
        </div>
      </PanelHeader>
      <PanelBody className="gap-4">
        {error ? (
          <div className="rounded-[var(--kg-radius)] border border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] px-3 py-2 text-sm text-[var(--kg-danger)]">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="flex items-center gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-success-border)] bg-[var(--kg-success-bg)] px-3 py-2 text-sm text-[var(--kg-success)]">
            <Check className="size-4" />
            {notice}
          </div>
        ) : null}
        <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1">
            <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
              {t('website.ui.type_title')} *
            </span>
            <Input
              value={title}
              onChange={(e) => {
                const next = e.target.value
                setTitle(next)
                if (!id && !nameTouched) setName(slugify(next))
              }}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
              {t('website.ui.type_name')} *
            </span>
            <Input
              dir="ltr"
              value={name}
              onChange={(e) => {
                setNameTouched(true)
                setName(slugify(e.target.value))
              }}
            />
          </label>
          <label className="space-y-1 md:col-span-2">
            <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
              {t('website.ui.type_description')}
            </span>
            <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            <span className="text-sm text-[var(--kg-text)]">{t('website.ui.active')}</span>
          </label>
          <label className="space-y-1 md:col-span-2">
            <span className="text-xs font-medium text-[var(--kg-text-secondary)]">
              {t('website.ui.type_schema')}
            </span>
            <Textarea
              rows={10}
              dir="ltr"
              className="font-mono text-xs"
              value={schema}
              onChange={(e) => setSchema(e.target.value)}
            />
          </label>
        </div>
      </PanelBody>
    </Panel>
  )
}
