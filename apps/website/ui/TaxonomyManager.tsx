import { useEffect, useState } from 'react'
import { Check, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Panel, PanelBody, PanelHeader } from '@/components/ui/panel'
import { Textarea } from '@/components/ui/textarea'
import { confirmDelete, t } from '@/lib'
import { gqlFetch } from '@/lib/auth'
import {
  DISCARD_CATEGORY,
  DISCARD_TAG,
  POST_CATEGORY,
  POST_TAG,
  REVISE_CATEGORY,
  REVISE_TAG,
  slugify,
  type CategoryRecord,
  type SiteRecord,
  type TagRecord,
} from './content-api'

type TaxonomyItem = CategoryRecord | TagRecord

type Draft = {
  id: string
  name: string
  slug: string
  slugTouched: boolean
  description: string
  active: boolean
  sortOrder: number
}

function emptyDraft(): Draft {
  return { id: '', name: '', slug: '', slugTouched: false, description: '', active: true, sortOrder: 0 }
}

function draftFrom(item: TaxonomyItem): Draft {
  return {
    id: item.id,
    name: item.name ?? '',
    slug: item.slug ?? '',
    slugTouched: Boolean(item.slug),
    description: item.description ?? '',
    active: item.active !== false,
    sortOrder: Number((item as CategoryRecord).sortOrder ?? 0) || 0,
  }
}

export function TaxonomyManager({
  kind,
  site,
  items,
  onChanged,
}: {
  kind: 'category' | 'tag'
  site: SiteRecord
  items: TaxonomyItem[]
  onChanged: () => void | Promise<void>
}) {
  const isCategory = kind === 'category'
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState('')

  useEffect(() => {
    setDraft(null)
    setError('')
  }, [site.id, kind])

  const label = isCategory ? 'Category' : 'Tag'
  const pluralLabel = isCategory ? t('website.ui.categories') : t('website.ui.tags')

  async function save() {
    if (!draft) return
    const name = draft.name.trim()
    const slug = (draft.slug.trim() || slugify(name)).trim()
    if (!name) {
      setError('Name is required')
      return
    }
    if (!slug) {
      setError('Slug is required')
      return
    }
    setSaving(true)
    setError('')
    try {
      if (draft.id) {
        if (isCategory) {
          await gqlFetch(REVISE_CATEGORY, {
            id: draft.id,
            name,
            slug,
            description: draft.description,
            sortOrder: draft.sortOrder,
            active: draft.active,
          })
        } else {
          await gqlFetch(REVISE_TAG, {
            id: draft.id,
            name,
            slug,
            description: draft.description,
            active: draft.active,
          })
        }
      } else if (isCategory) {
        await gqlFetch(POST_CATEGORY, {
          siteId: site.id,
          name,
          slug,
          description: draft.description,
          sortOrder: draft.sortOrder,
          active: draft.active,
        })
      } else {
        await gqlFetch(POST_TAG, {
          siteId: site.id,
          name,
          slug,
          description: draft.description,
          active: draft.active,
        })
      }
      setDraft(null)
      await onChanged()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function remove(item: TaxonomyItem) {
    const ok = await confirmDelete(item.name)
    if (!ok) return
    setBusyId(item.id)
    setError('')
    try {
      await gqlFetch(isCategory ? DISCARD_CATEGORY : DISCARD_TAG, { id: item.id })
      await onChanged()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyId('')
    }
  }

  return (
    <Panel>
      <PanelHeader>
        <h2 className="flex-1 text-sm font-semibold text-[var(--kg-text)]">{pluralLabel}</h2>
        <Button
          type="button"
          size="sm"
          onClick={() => {
            setError('')
            setDraft(emptyDraft())
          }}
        >
          <Plus className="size-4" />
          New {label.toLowerCase()}
        </Button>
      </PanelHeader>
      <PanelBody className="gap-3">
        {error ? (
          <div className="flex items-start gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-danger-border)] bg-[var(--kg-danger-bg)] px-3 py-2 text-sm text-[var(--kg-danger)]">
            <X className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="grid gap-3 md:grid-cols-2">
          {items.length === 0 ? (
            <p className="col-span-full text-sm text-[var(--kg-text-muted)]">
              No {pluralLabel.toLowerCase()} yet for this site.
            </p>
          ) : (
            items.map((item) => (
              <div
                key={item.id}
                className="flex items-start justify-between gap-3 rounded-[var(--kg-radius)] border border-[var(--kg-border)] bg-[var(--kg-surface)] p-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-[var(--kg-text)]">{item.name}</span>
                    <Badge variant={item.active === false ? 'muted' : 'success'}>
                      {item.active === false ? 'inactive' : 'active'}
                    </Badge>
                  </div>
                  <p className="font-mono text-xs text-[var(--kg-text-muted)]" dir="ltr">
                    {item.slug}
                  </p>
                  {item.description ? (
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--kg-text-secondary)]">
                      {item.description}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    title={t('website.ui.edit')}
                    onClick={() => {
                      setError('')
                      setDraft(draftFrom(item))
                    }}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    title={t('website.ui.delete')}
                    disabled={busyId === item.id}
                    onClick={() => void remove(item)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>

        {draft ? (
          <div className="space-y-3 rounded-[var(--kg-radius)] border border-[var(--kg-border-strong)] bg-[var(--kg-surface-muted)] p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--kg-text)]">
                {draft.id ? `Edit ${label.toLowerCase()}` : `New ${label.toLowerCase()}`}
              </h3>
              <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>
                <X className="size-3.5" />
              </Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-xs font-medium text-[var(--kg-text-secondary)]">Name *</span>
                <Input
                  value={draft.name}
                  onChange={(e) => {
                    const name = e.target.value
                    setDraft((prev) =>
                      prev
                        ? { ...prev, name, slug: prev.id || prev.slugTouched ? prev.slug : slugify(name) }
                        : prev,
                    )
                  }}
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-[var(--kg-text-secondary)]">Slug *</span>
                <Input
                  dir="ltr"
                  value={draft.slug}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, slug: slugify(e.target.value), slugTouched: true } : prev,
                    )
                  }
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-xs font-medium text-[var(--kg-text-secondary)]">Description</span>
                <Textarea
                  rows={2}
                  value={draft.description}
                  onChange={(e) =>
                    setDraft((prev) => (prev ? { ...prev, description: e.target.value } : prev))
                  }
                />
              </label>
              {isCategory ? (
                <label className="space-y-1">
                  <span className="text-xs font-medium text-[var(--kg-text-secondary)]">Sort order</span>
                  <Input
                    dir="ltr"
                    type="number"
                    value={draft.sortOrder}
                    onChange={(e) =>
                      setDraft((prev) =>
                        prev ? { ...prev, sortOrder: Number(e.target.value) || 0 } : prev,
                      )
                    }
                  />
                </label>
              ) : null}
              <label className="flex items-center gap-2 self-end pb-2">
                <input
                  type="checkbox"
                  checked={draft.active}
                  onChange={(e) =>
                    setDraft((prev) => (prev ? { ...prev, active: e.target.checked } : prev))
                  }
                />
                <span className="text-sm text-[var(--kg-text)]">{t('website.ui.active')}</span>
              </label>
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => setDraft(null)}>
                {t('website.ui.cancel')}
              </Button>
              <Button type="button" size="sm" disabled={saving} onClick={() => void save()}>
                {saving ? <Check className="size-4" /> : <Save className="size-4" />}
                {t('website.ui.save')}
              </Button>
            </div>
          </div>
        ) : null}
      </PanelBody>
    </Panel>
  )
}
