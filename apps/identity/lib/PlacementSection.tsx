import { useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  confirmDelete,
  createModelRecord,
  deleteModelRecord,
  t,
  updateModelRecord,
  Card,
  type ModelField,
} from '@/lib'
import {
  usePlacement,
  type PlacementCompany,
  type PlacementProject,
  type PlacementSite,
} from '@/lib/placement'

const SITE_TYPES = [
  { value: 'office', key: 'identity.placement.site_type.office' },
  { value: 'plant', key: 'identity.placement.site_type.plant' },
  { value: 'warehouse', key: 'identity.placement.site_type.warehouse' },
  { value: 'field', key: 'identity.placement.site_type.field' },
  { value: 'other', key: 'identity.placement.site_type.other' },
] as const

const SITE_TYPE_KEYS: Record<string, string> = Object.fromEntries(
  SITE_TYPES.map((x) => [x.value, x.key]),
)

const PROJECT_STATUSES = [
  { value: 'planned', key: 'identity.placement.project_status.planned' },
  { value: 'active', key: 'identity.placement.project_status.active' },
  { value: 'on_hold', key: 'identity.placement.project_status.on_hold' },
  { value: 'done', key: 'identity.placement.project_status.done' },
  { value: 'cancelled', key: 'identity.placement.project_status.cancelled' },
] as const

const PROJECT_STATUS_KEYS: Record<string, string> = Object.fromEntries(
  PROJECT_STATUSES.map((x) => [x.value, x.key]),
)

function editorKindKey(kind: EditorKind): string {
  switch (kind) {
    case 'company':
      return 'identity.placement.company'
    case 'site':
      return 'identity.placement.site'
    default:
      return 'identity.placement.project'
  }
}

const COMPANY_FIELDS: ModelField[] = [
  { key: 'name', label: 'Name', type: 'string', required: true },
  { key: 'slug', label: 'Slug', type: 'string', required: true },
]

const SITE_FIELDS: ModelField[] = [
  { key: 'name', label: 'Name', type: 'string', required: true },
  { key: 'type', label: 'Type', type: 'string' },
  { key: 'companyId', label: 'Company', type: 'many2one', required: true },
  { key: 'address', label: 'Address', type: 'string' },
]

const PROJECT_FIELDS: ModelField[] = [
  { key: 'name', label: 'Name', type: 'string', required: true },
  { key: 'companyId', label: 'Company', type: 'many2one', required: true },
  { key: 'code', label: 'Code', type: 'string' },
  { key: 'status', label: 'Status', type: 'string' },
  { key: 'siteIds', label: 'Sites', type: 'many2many' },
]

type EditorKind = 'company' | 'site' | 'project'

type Editor = {
  kind: EditorKind
  id?: string
  name: string
  slug: string
  type: string
  companyId: string
  address: string
  code: string
  status: string
  siteIds: string[]
}

function emptyEditor(kind: EditorKind): Editor {
  return {
    kind,
    name: '',
    slug: '',
    type: kind === 'site' ? 'office' : '',
    companyId: '',
    address: '',
    code: '',
    status: kind === 'project' ? 'planned' : '',
    siteIds: [],
  }
}

export function PlacementSection() {
  const { companies, sites, projects, refresh } = usePlacement()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(null)

  const companyName = (id: string | null | undefined) =>
    companies.find((c) => c.id === id)?.name ?? id ?? ''

  function openCreate(kind: EditorKind) {
    setError('')
    setNotice('')
    setEditor(emptyEditor(kind))
  }

  function openEditCompany(row: PlacementCompany) {
    setError('')
    setNotice('')
    setEditor({
      ...emptyEditor('company'),
      id: row.id,
      name: row.name ?? '',
      slug: row.slug ?? '',
    })
  }

  function openEditSite(row: PlacementSite) {
    setError('')
    setNotice('')
    setEditor({
      ...emptyEditor('site'),
      id: row.id,
      name: row.name ?? '',
      type: String(row.type ?? 'office'),
      companyId: String(row.companyId ?? ''),
      address: String(row.address ?? ''),
    })
  }

  function openEditProject(row: PlacementProject) {
    setError('')
    setNotice('')
    setEditor({
      ...emptyEditor('project'),
      id: row.id,
      name: row.name ?? '',
      companyId: String(row.companyId ?? ''),
      code: String(row.code ?? ''),
      status: String(row.status ?? 'planned'),
      siteIds: Array.isArray(row.siteIds) ? row.siteIds.map(String) : [],
    })
  }

  function closeEditor() {
    setEditor(null)
  }

  async function save() {
    if (!editor) return
    const name = editor.name.trim()
    if (!name) return
    if (editor.kind === 'company' && !editor.slug.trim()) return
    if (editor.kind !== 'company' && !editor.companyId.trim()) return

    setSaving(true)
    setError('')
    setNotice('')
    try {
      if (editor.kind === 'company') {
        const values = { name, slug: editor.slug.trim() }
        if (editor.id) {
          await updateModelRecord('identity', 'company', editor.id, COMPANY_FIELDS, values, 'identityReviseCompany')
        } else {
          await createModelRecord('identity', 'company', COMPANY_FIELDS, values, 'identityPostCompany')
        }
      } else if (editor.kind === 'site') {
        const values = {
          name,
          type: editor.type,
          companyId: editor.companyId,
          address: editor.address.trim(),
        }
        if (editor.id) {
          await updateModelRecord('identity', 'site', editor.id, SITE_FIELDS, values, 'identityReviseSite')
        } else {
          await createModelRecord('identity', 'site', SITE_FIELDS, values, 'identityPostSite')
        }
      } else {
        const values = {
          name,
          companyId: editor.companyId,
          code: editor.code.trim(),
          status: editor.status,
          siteIds: editor.siteIds,
        }
        if (editor.id) {
          await updateModelRecord('identity', 'project', editor.id, PROJECT_FIELDS, values, 'identityReviseProject')
        } else {
          await createModelRecord('identity', 'project', PROJECT_FIELDS, values, 'identityPostProject')
        }
      }
      setEditor(null)
      setNotice(t('identity.placement.saved'))
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function remove(kind: EditorKind, id: string, label: string) {
    if (!(await confirmDelete(label))) return
    setError('')
    setNotice('')
    try {
      const model = kind === 'company' ? 'company' : kind === 'site' ? 'site' : 'project'
      const command =
        kind === 'company'
          ? 'identityDiscardCompany'
          : kind === 'site'
            ? 'identityDiscardSite'
            : 'identityDiscardProject'
      await deleteModelRecord('identity', model, id, command)
      setNotice(t('identity.placement.deleted'))
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  function toggleSite(id: string) {
    if (!editor) return
    const has = editor.siteIds.includes(id)
    setEditor({
      ...editor,
      siteIds: has ? editor.siteIds.filter((s) => s !== id) : [...editor.siteIds, id],
    })
  }

  return (
    <Card title={t('identity.placement.title')}>
      <p className="mt-0 mb-4 text-sm text-[var(--kg-text-muted)]">
        {t('identity.placement.subtitle')}
      </p>
      {error ? (
        <Alert variant="danger" className="mb-4">
          <div className="min-w-0 flex-1">{error}</div>
          <button type="button" className="shrink-0" aria-label="Dismiss" onClick={() => setError('')}>
            ×
          </button>
        </Alert>
      ) : null}
      {notice ? (
        <Alert variant="success" className="mb-4">
          <div className="min-w-0 flex-1">{notice}</div>
          <button type="button" className="shrink-0" aria-label="Dismiss" onClick={() => setNotice('')}>
            ×
          </button>
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <section className="flex min-w-0 flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-sm font-semibold">{t('identity.placement.companies')}</h3>
            <Button size="sm" onClick={() => openCreate('company')}>
              {t('identity.placement.add')}
            </Button>
          </div>
          {companies.length === 0 ? (
            <p className="m-0 text-sm text-[var(--kg-text-muted)]">{t('identity.placement.empty_companies')}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {companies.map((c) => (
                <li
                  key={c.id}
                  className="flex items-start justify-between gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{c.name}</div>
                    <div className="truncate text-xs text-[var(--kg-text-muted)]">{c.slug}</div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openEditCompany(c)}>
                      {t('identity.placement.edit')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void remove('company', c.id, c.name)}>
                      {t('identity.placement.delete')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="flex min-w-0 flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-sm font-semibold">{t('identity.placement.sites')}</h3>
            <Button size="sm" disabled={companies.length === 0} onClick={() => openCreate('site')}>
              {t('identity.placement.add')}
            </Button>
          </div>
          {sites.length === 0 ? (
            <p className="m-0 text-sm text-[var(--kg-text-muted)]">{t('identity.placement.empty_sites')}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {sites.map((s) => (
                <li
                  key={s.id}
                  className="flex items-start justify-between gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{s.name}</div>
                    <div className="truncate text-xs text-[var(--kg-text-muted)]">
                      {t(SITE_TYPE_KEYS[String(s.type ?? 'office')] ?? 'identity.placement.site_type.office')} ·{' '}
                      {companyName(s.companyId)}
                    </div>
                    {s.address ? (
                      <div className="truncate text-xs text-[var(--kg-text-muted)]">{s.address}</div>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openEditSite(s)}>
                      {t('identity.placement.edit')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void remove('site', s.id, s.name)}>
                      {t('identity.placement.delete')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="flex min-w-0 flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-sm font-semibold">{t('identity.placement.projects')}</h3>
            <Button size="sm" disabled={companies.length === 0} onClick={() => openCreate('project')}>
              {t('identity.placement.add')}
            </Button>
          </div>
          {projects.length === 0 ? (
            <p className="m-0 text-sm text-[var(--kg-text-muted)]">{t('identity.placement.empty_projects')}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {projects.map((p) => (
                <li
                  key={p.id}
                  className="flex items-start justify-between gap-2 rounded-[var(--kg-radius)] border border-[var(--kg-border)] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{p.name}</div>
                    <div className="truncate text-xs text-[var(--kg-text-muted)]">
                      {[p.code, t(PROJECT_STATUS_KEYS[String(p.status ?? 'planned')] ?? 'identity.placement.project_status.planned')]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    <div className="truncate text-xs text-[var(--kg-text-muted)]">
                      {companyName(p.companyId)}
                      {(p.siteIds?.length ?? 0) > 0
                        ? ` · ${t('identity.placement.sites')}: ${p.siteIds?.length ?? 0}`
                        : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="ghost" onClick={() => openEditProject(p)}>
                      {t('identity.placement.edit')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void remove('project', p.id, p.name)}>
                      {t('identity.placement.delete')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <Dialog open={Boolean(editor)} onOpenChange={(open) => (open ? null : closeEditor())}>
        {editor ? (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            <DialogHeader>
              <DialogTitle>
                {editor.id ? t('identity.placement.edit') : t('identity.placement.add')}{' '}
                {t(editorKindKey(editor.kind))}
              </DialogTitle>
            </DialogHeader>
            <DialogContent className="flex flex-col gap-4 p-5">
              <div className="flex flex-col gap-1">
                <Label htmlFor="placement-name">
                  {t('identity.placement.field.name')}
                  <span className="text-[var(--kg-danger)]"> *</span>
                </Label>
                <Input
                  id="placement-name"
                  value={editor.name}
                  onChange={(event) => setEditor({ ...editor, name: event.target.value })}
                />
              </div>

              {editor.kind === 'company' ? (
                <div className="flex flex-col gap-1">
                  <Label htmlFor="placement-slug">
                    {t('identity.placement.field.slug')}
                    <span className="text-[var(--kg-danger)]"> *</span>
                  </Label>
                  <Input
                    id="placement-slug"
                    value={editor.slug}
                    onChange={(event) => setEditor({ ...editor, slug: event.target.value })}
                  />
                </div>
              ) : null}

              {editor.kind === 'site' ? (
                <>
                  <div className="flex flex-col gap-1">
                    <Label>{t('identity.placement.field.company')}</Label>
                    <Select
                      value={editor.companyId}
                      onValueChange={(companyId) => setEditor({ ...editor, companyId })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t('identity.placement.select_company')} />
                      </SelectTrigger>
                      <SelectContent>
                        {companies.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label>{t('identity.placement.field.type')}</Label>
                    <Select value={editor.type} onValueChange={(type) => setEditor({ ...editor, type })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SITE_TYPES.map((type) => (
                          <SelectItem key={type.value} value={type.value}>
                            {t(type.key)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="placement-address">{t('identity.placement.field.address')}</Label>
                    <Input
                      id="placement-address"
                      value={editor.address}
                      onChange={(event) => setEditor({ ...editor, address: event.target.value })}
                    />
                  </div>
                </>
              ) : null}

              {editor.kind === 'project' ? (
                <>
                  <div className="flex flex-col gap-1">
                    <Label>{t('identity.placement.field.company')}</Label>
                    <Select
                      value={editor.companyId}
                      onValueChange={(companyId) => setEditor({ ...editor, companyId })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t('identity.placement.select_company')} />
                      </SelectTrigger>
                      <SelectContent>
                        {companies.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="placement-code">{t('identity.placement.field.code')}</Label>
                      <Input
                        id="placement-code"
                        value={editor.code}
                        onChange={(event) => setEditor({ ...editor, code: event.target.value })}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>{t('identity.placement.field.status')}</Label>
                      <Select value={editor.status} onValueChange={(status) => setEditor({ ...editor, status })}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PROJECT_STATUSES.map((status) => (
                            <SelectItem key={status.value} value={status.value}>
                              {t(status.key)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label>{t('identity.placement.field.sites')}</Label>
                    {sites.length === 0 ? (
                      <p className="m-0 text-xs text-[var(--kg-text-muted)]">
                        {t('identity.placement.empty_sites')}
                      </p>
                    ) : (
                      <div className="flex max-h-40 flex-col gap-1 overflow-auto rounded-[var(--kg-radius)] border border-[var(--kg-border)] p-2">
                        {sites.map((s) => (
                          <label key={s.id} className="flex cursor-pointer items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              checked={editor.siteIds.includes(s.id)}
                              onChange={() => toggleSite(s.id)}
                            />
                            <span>{s.name}</span>
                            <span className="text-xs text-[var(--kg-text-muted)]">
                              {companyName(s.companyId)}
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </DialogContent>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={closeEditor}>
                {t('identity.common.cancel')}
              </Button>
              <Button type="submit" disabled={saving}>
                {t('identity.placement.save')}
              </Button>
            </DialogFooter>
          </form>
        ) : null}
      </Dialog>
    </Card>
  )
}
