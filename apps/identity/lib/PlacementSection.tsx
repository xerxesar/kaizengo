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
  gqlFetch,
  t,
  updateModelRecord,
  Card,
  type ModelField,
} from '@/lib'
import {
  defaultPlacementColor,
  placementColor,
  PLACEMENT_COLOR_SWATCHES,
  usePlacement,
  type PlacementCompany,
  type PlacementProject,
  type PlacementSite,
} from '@/lib/placement'

function ColorDot({ color, size = 'md' }: { color: string; size?: 'sm' | 'md' }) {
  return (
    <span
      className={`inline-block shrink-0 rounded-full border border-black/10 ${
        size === 'sm' ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5'
      }`}
      style={{ background: color }}
      aria-hidden="true"
    />
  )
}

function ColorPicker({
  id,
  value,
  onChange,
}: {
  id: string
  value: string
  onChange: (value: string) => void
}) {
  const label = t('identity.placement.field.color')
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
        {PLACEMENT_COLOR_SWATCHES.map((swatch) => {
          const active = value.toLowerCase() === swatch.toLowerCase()
          return (
            <button
              key={swatch}
              type="button"
              title={swatch}
              aria-label={swatch}
              aria-pressed={active}
              onClick={() => onChange(swatch)}
              className={`h-6 w-6 rounded-full border transition-transform hover:scale-110 ${
                active
                  ? 'border-[var(--kg-text)] ring-2 ring-[var(--kg-focus-ring)] ring-offset-1'
                  : 'border-[var(--kg-border-strong)]'
              }`}
              style={{ background: swatch }}
            />
          )
        })}
      </div>
      <label
        className="relative inline-flex h-7 w-7 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-[var(--kg-border-strong)]"
        title={label}
      >
        <span
          className="absolute inset-0"
          style={{ background: placementColor(value) }}
          aria-hidden="true"
        />
        <input
          id={id}
          type="color"
          value={placementColor(value)}
          onChange={(event) => onChange(event.target.value)}
          className="h-10 w-10 cursor-pointer opacity-0"
          aria-label={label}
        />
      </label>
      <span className="font-mono text-xs text-[var(--kg-text-muted)]">
        {placementColor(value).toUpperCase()}
      </span>
    </div>
  )
}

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

const PROJECT_STATUS_COMMANDS: Record<string, string> = {
  planned: 'identityPlanProject',
  active: 'identityActivateProject',
  on_hold: 'identityHoldProject',
  done: 'identityCompleteProject',
  cancelled: 'identityCancelProject',
}

const PROJECT_TRANSITIONS: Record<string, string[]> = {
  planned: ['planned', 'active', 'on_hold', 'cancelled'],
  active: ['active', 'planned', 'on_hold', 'done', 'cancelled'],
  on_hold: ['on_hold', 'planned', 'active', 'done', 'cancelled'],
  done: ['done', 'planned', 'active'],
  cancelled: ['cancelled', 'planned', 'active'],
}

async function setProjectStatus(id: string, status: string) {
  const field = PROJECT_STATUS_COMMANDS[status]
  if (!field) throw new Error(`unknown project status ${status}`)
  await gqlFetch(`mutation($id: ID!) { ${field}(id: $id) { id status } }`, { id })
}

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
  { key: 'color', label: 'Color', type: 'string' },
]

const SITE_FIELDS: ModelField[] = [
  { key: 'name', label: 'Name', type: 'string', required: true },
  { key: 'type', label: 'Type', type: 'string' },
  { key: 'companyId', label: 'Company', type: 'many2one', required: true },
  { key: 'color', label: 'Color', type: 'string' },
  { key: 'address', label: 'Address', type: 'string' },
]

const PROJECT_FIELDS: ModelField[] = [
  { key: 'name', label: 'Name', type: 'string', required: true },
  { key: 'companyId', label: 'Company', type: 'many2one', required: true },
  { key: 'code', label: 'Code', type: 'string' },
  { key: 'siteIds', label: 'Sites', type: 'many2many' },
  { key: 'color', label: 'Color', type: 'string' },
]

type EditorKind = 'company' | 'site' | 'project'

type Editor = {
  kind: EditorKind
  id?: string
  name: string
  slug: string
  color: string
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
    color: defaultPlacementColor(kind),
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
  const projectStatusBase =
    editor?.kind === 'project'
      ? editor.id
        ? String(projects.find((project) => project.id === editor.id)?.status ?? 'planned')
        : 'planned'
      : 'planned'
  const allowedProjectStatuses =
    PROJECT_TRANSITIONS[projectStatusBase] ?? PROJECT_TRANSITIONS.planned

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
      color: placementColor(row.color, 'company'),
    })
  }

  function openEditSite(row: PlacementSite) {
    setError('')
    setNotice('')
    setEditor({
      ...emptyEditor('site'),
      id: row.id,
      name: row.name ?? '',
      color: placementColor(row.color, 'site'),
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
      color: placementColor(row.color, 'project'),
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
        const values = { name, slug: editor.slug.trim(), color: editor.color }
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
          color: editor.color,
          address: editor.address.trim(),
        }
        if (editor.id) {
          await updateModelRecord('identity', 'site', editor.id, SITE_FIELDS, values, 'identityReviseSite')
        } else {
          await createModelRecord('identity', 'site', SITE_FIELDS, values, 'identityPostSite')
        }
      } else {
        const previousStatus = editor.id
          ? String(projects.find((project) => project.id === editor.id)?.status ?? 'planned')
          : 'planned'
        const values = {
          name,
          companyId: editor.companyId,
          code: editor.code.trim(),
          siteIds: editor.siteIds,
          color: editor.color,
        }
        let projectId = editor.id ?? ''
        if (editor.id) {
          await updateModelRecord('identity', 'project', editor.id, PROJECT_FIELDS, values, 'identityReviseProject')
        } else {
          const created = await createModelRecord('identity', 'project', PROJECT_FIELDS, values, 'identityPostProject')
          projectId = created.id
        }
        if (projectId && editor.status !== previousStatus) {
          await setProjectStatus(projectId, editor.status)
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
                    <div className="flex items-center gap-1.5">
                      <ColorDot color={placementColor(c.color, 'company')} size="sm" />
                      <div className="truncate text-sm font-medium">{c.name}</div>
                    </div>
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
                    <div className="flex items-center gap-1.5">
                      <ColorDot color={placementColor(s.color, 'site')} size="sm" />
                      <div className="truncate text-sm font-medium">{s.name}</div>
                    </div>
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
                    <div className="flex items-center gap-1.5">
                      <ColorDot color={placementColor(p.color, 'project')} size="sm" />
                      <div className="truncate text-sm font-medium">{p.name}</div>
                    </div>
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

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="placement-color">{t('identity.placement.field.color')}</Label>
                <ColorPicker
                  id="placement-color"
                  value={editor.color}
                  onChange={(color) => setEditor({ ...editor, color })}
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
                          {PROJECT_STATUSES.filter((status) =>
                            allowedProjectStatuses.includes(status.value),
                          ).map((status) => (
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
