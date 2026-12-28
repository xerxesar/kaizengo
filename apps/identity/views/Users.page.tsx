import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  badgeVariants,
  cn,
  createModelRecord,
  deleteModelRecord,
  gqlFetch,
  listModelRecords,
  t,
  updateModelRecord,
  useAuth,
  type Column,
  Card,
  Toolbar,
  StatCard,
  DataTable,
  SearchableCombobox,
} from '@/lib'
import { KAppStatus } from '@/k'
import { usePlacement } from '@/lib/placement'
import { ChecklistPicker } from '../../permissions/lib/ChecklistPicker'
import { formatUnitType } from '../lib/graphql'
import {
  isLastAdminHolder,
  membershipWriteFields,
  roleIdOf,
  userIdOf,
  userRoleFields,
  userWriteFields,
} from '../../permissions/lib/assignments'
import type { Role, UserRole } from '../../permissions/lib/types'

type Person = { id: string; name: string; email: string; status: string }
type Unit = { id: string; name: string; type: string }
type Membership = {
  id: string
  userId: string
  orgUnitId: string
  role: string
  companyId: string
  siteId: string
  projectId: string
  effectiveFrom: string
  effectiveTo: string
}
type StatusFilter = 'all' | 'active' | 'suspended' | 'invited' | 'unassigned'

const STATUSES = ['active', 'suspended', 'invited'] as const

const MIN_PASSWORD_LENGTH = 8

const USER_STATUS_COMMANDS: Record<string, string> = {
  active: 'identityActivateUser',
  suspended: 'identitySuspendUser',
  invited: 'identityInviteUser',
}

async function setUserStatus(id: string, status: string) {
  const field = USER_STATUS_COMMANDS[status]
  if (!field) throw new Error(`unknown user status ${status}`)
  await gqlFetch(`mutation($id: ID!) { ${field}(id: $id) { id status } }`, { id })
}

export default function Users() {
  const { user: current } = useAuth()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [people, setPeople] = useState<Person[]>([])
  const [roles, setRoles] = useState<Role[]>([])
  const [userRoles, setUserRoles] = useState<UserRole[]>([])
  const [units, setUnits] = useState<Unit[]>([])
  const [memberships, setMemberships] = useState<Membership[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [draft, setDraft] = useState({ name: '', email: '', status: 'active' })
  const [createOpen, setCreateOpen] = useState(false)
  const [createDraft, setCreateDraft] = useState({ name: '', email: '', status: 'active', roles: [] as string[] })
  const [rolesOpen, setRolesOpen] = useState(false)
  const [pickedRoles, setPickedRoles] = useState<string[]>([])
  const [placeOpen, setPlaceOpen] = useState(false)
  const [place, setPlace] = useState({
    orgUnitId: '',
    role: '',
    companyId: '',
    siteId: '',
    projectId: '',
    from: '',
    to: '',
  })
  const placement = usePlacement()
  const placeSites = placement.sites.filter(
    (s) => !place.companyId || !s.companyId || s.companyId === place.companyId,
  )
  const placeProjects = placement.projects.filter(
    (p) => !place.companyId || !p.companyId || p.companyId === place.companyId,
  )

  const rolesById = useMemo(() => {
    const map: Record<string, Role> = {}
    for (const role of roles) map[role.id] = role
    return map
  }, [roles])

  const unitsById = useMemo(() => {
    const map: Record<string, Unit> = {}
    for (const unit of units) map[unit.id] = unit
    return map
  }, [units])

  const rolesForUser = useMemo(() => {
    const map = new Map<string, Role[]>()
    for (const row of userRoles) {
      const uid = userIdOf(row)
      const role = rolesById[roleIdOf(row)]
      if (!uid || !role) continue
      const list = map.get(uid) ?? []
      if (!list.some((item) => item.id === role.id)) list.push(role)
      map.set(uid, list)
    }
    for (const list of map.values()) {
      list.sort((a, b) => String(a.label || a.name).localeCompare(String(b.label || b.name)))
    }
    return map
  }, [userRoles, rolesById])

  const summary = useMemo(() => {
    const assigned = new Set(userRoles.map((row) => userIdOf(row)).filter(Boolean))
    return {
      total: people.length,
      active: people.filter((person) => person.status === 'active' || !person.status).length,
      suspended: people.filter((person) => person.status === 'suspended').length,
      invited: people.filter((person) => person.status === 'invited').length,
      unassigned: people.filter((person) => !assigned.has(person.id)).length,
    }
  }, [people, userRoles])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return people.filter((person) => {
      const status = person.status || 'active'
      if (statusFilter === 'unassigned') {
        if (rolesForUser.has(person.id)) return false
      } else if (statusFilter !== 'all' && status !== statusFilter) return false
      if (!q) return true
      const roleNames = (rolesForUser.get(person.id) ?? [])
        .map((role) => `${role.label ?? ''} ${role.name ?? ''}`)
        .join(' ')
      return `${person.name} ${person.email} ${roleNames}`.toLowerCase().includes(q)
    })
  }, [people, query, statusFilter, rolesForUser])

  const selected = people.find((person) => person.id === selectedId) ?? null
  const selectedRoles = selected ? (rolesForUser.get(selected.id) ?? []) : []
  const selectedMemberships = memberships.filter((row) => row.userId === selectedId)

  const addableRoles = roles
    .filter((role) => role.active !== false && !selectedRoles.some((item) => item.id === role.id))
    .map((role) => ({
      value: role.id,
      label: `${role.label || role.name} (${role.name})`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label))

  const unitOptions = units
    .map((unit) => ({
      value: unit.id,
      label: `${unit.name} · ${formatUnitType(unit.type, t)}`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label))

  const columns = useMemo<Column<Person>[]>(
    () => [
      {
        key: 'name',
        label: t('identity.users.col.name'),
        cell: (row) => (
          <span className="inline-flex items-center gap-2">
            {row.name}
            {row.id === current.id ? (
              <Badge className={cn('rounded-[var(--kg-radius)] px-1.5 py-0.5 text-[10px] font-medium', badgeVariants.info)}>
                {t('identity.users.you')}
              </Badge>
            ) : null}
          </span>
        ),
      },
      { key: 'email', label: t('identity.users.col.email'), mono: true, render: (row) => row.email },
      {
        key: 'status',
        label: t('identity.users.col.status'),
        cell: (row) => <UserStatusBadge status={row.status || 'active'} />,
      },
      {
        key: 'roles',
        label: t('identity.users.col.roles'),
        cell: (row) => {
          const list = rolesForUser.get(row.id) ?? []
          if (list.length === 0) {
            return <span className="text-[var(--kg-text-muted)]">{t('identity.users.no_roles')}</span>
          }
          const shown = list.slice(0, 3)
          return (
            <span className="flex flex-wrap gap-1">
              {shown.map((role) => (
                <Badge
                  key={role.id}
                  className={cn('rounded-[var(--kg-radius)] px-1.5 py-0.5 text-[10px] font-medium', badgeVariants.muted)}
                >
                  {String(role.label || role.name)}
                </Badge>
              ))}
              {list.length > shown.length ? (
                <span className="text-xs text-[var(--kg-text-muted)]">+{list.length - shown.length}</span>
              ) : null}
            </span>
          )
        },
      },
    ],
    [current.id, rolesForUser],
  )

  async function loadAll(preferId?: string) {
    setLoading(true)
    setError('')
    try {
      const [userRows, roleRows, assignmentRows, unitRows, membershipRows] = await Promise.all([
        listModelRecords('identity', 'user', ['name', 'email', 'status']),
        listModelRecords('permissions', 'role', ['name', 'label', 'description', 'active']),
        listModelRecords('permissions', 'user_role', ['userId', 'roleId']),
        listModelRecords('identity', 'org_unit', ['name', 'type']),
        listModelRecords('identity', 'membership', [
          'userId',
          'orgUnitId',
          'role',
          'companyId',
          'siteId',
          'projectId',
          'effectiveFrom',
          'effectiveTo',
        ]),
      ])
      const nextPeople = (userRows as Array<Record<string, unknown>>)
        .map((row) => ({
          id: String(row.id),
          name: String(row.name ?? ''),
          email: String(row.email ?? ''),
          status: String(row.status ?? 'active'),
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
      setPeople(nextPeople)
      setRoles(roleRows as Role[])
      setUserRoles(assignmentRows as UserRole[])
      setUnits(
        (unitRows as Array<Record<string, unknown>>).map((row) => ({
          id: String(row.id),
          name: String(row.name ?? ''),
          type: String(row.type ?? ''),
        })),
      )
      setMemberships(
        (membershipRows as Array<Record<string, unknown>>).map((row) => ({
          id: String(row.id),
          userId: String(row.userId ?? ''),
          orgUnitId: String(row.orgUnitId ?? ''),
          role: String(row.role ?? ''),
          companyId: String(row.companyId ?? ''),
          siteId: String(row.siteId ?? ''),
          projectId: String(row.projectId ?? ''),
          effectiveFrom: String(row.effectiveFrom ?? ''),
          effectiveTo: String(row.effectiveTo ?? ''),
        })),
      )
      setSelectedId((currentId) => {
        const preferred = preferId || currentId
        if (preferred && nextPeople.some((person) => person.id === preferred)) return preferred
        return nextPeople[0]?.id ?? ''
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [])

  useEffect(() => {
    if (!selected) return
    setDraft({ name: selected.name, email: selected.email, status: selected.status || 'active' })
  }, [selected?.id, selected?.name, selected?.email, selected?.status])

  async function saveProfile() {
    if (!selected) return
    const name = draft.name.trim()
    const email = draft.email.trim().toLowerCase()
    if (!name || !email) return
    setSaving(true)
    setError('')
    try {
      const previousStatus = selected.status || 'active'
      await updateModelRecord(
        'identity',
        'user',
        selected.id,
        userWriteFields,
        { name, email },
        'identityReviseUser',
      )
      if (draft.status !== previousStatus) {
        await setUserStatus(selected.id, draft.status)
      }
      setNotice(t('identity.users.saved'))
      await loadAll(selected.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function createUser() {
    const name = createDraft.name.trim()
    const email = createDraft.email.trim().toLowerCase()
    if (!name || !email) return
    setSaving(true)
    setError('')
    try {
      const created = await createModelRecord(
        'identity',
        'user',
        userWriteFields,
        { name, email },
        'identityPostUser',
      )
      if (createDraft.status !== 'active') {
        await setUserStatus(created.id, createDraft.status)
      }
      for (const roleId of createDraft.roles) {
        await createModelRecord(
          'permissions',
          'user_role',
          userRoleFields,
          { userId: created.id, roleId },
          'permissionsPostUserRole',
        )
      }
      setCreateOpen(false)
      setCreateDraft({ name: '', email: '', status: 'active', roles: [] })
      setNotice(t('identity.created'))
      await loadAll(String(created.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function assignRoles() {
    if (!selected || pickedRoles.length === 0) return
    setSaving(true)
    setError('')
    try {
      for (const roleId of pickedRoles) {
        await createModelRecord(
          'permissions',
          'user_role',
          userRoleFields,
          { userId: selected.id, roleId },
          'permissionsPostUserRole',
        )
      }
      setRolesOpen(false)
      setPickedRoles([])
      setNotice(t('identity.users.roles_updated'))
      await loadAll(selected.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function removeRole(role: Role) {
    if (!selected) return
    if (isLastAdminHolder(roles, userRoles, role.id, selected.id)) {
      setError(t('identity.users.last_admin'))
      return
    }
    if (!window.confirm(t('identity.users.remove_role_confirm', String(role.label || role.name)))) return
    setSaving(true)
    setError('')
    try {
      const rows = userRoles.filter((row) => userIdOf(row) === selected.id && roleIdOf(row) === role.id)
      for (const row of rows) {
        await deleteModelRecord('permissions', 'user_role', row.id, 'permissionsDiscardUserRole')
      }
      setNotice(t('identity.users.roles_updated'))
      await loadAll(selected.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function addMembership() {
    if (!selected || !place.orgUnitId) return
    if (place.from && place.to && place.to < place.from) {
      setError(t('identity.users.date_order'))
      return
    }
    if (selectedMemberships.some((row) => row.orgUnitId === place.orgUnitId)) {
      setError(t('identity.users.membership_exists'))
      return
    }
    setSaving(true)
    setError('')
    try {
      await createModelRecord(
        'identity',
        'membership',
        membershipWriteFields,
        {
          userId: selected.id,
          orgUnitId: place.orgUnitId,
          role: place.role.trim(),
          companyId: place.companyId,
          siteId: place.siteId,
          projectId: place.projectId,
          effectiveFrom: place.from ? `${place.from}T00:00:00Z` : '',
          effectiveTo: place.to ? `${place.to}T00:00:00Z` : '',
        },
        'identityPostMembership',
      )
      setPlaceOpen(false)
      setPlace({ orgUnitId: '', role: '', companyId: '', siteId: '', projectId: '', from: '', to: '' })
      setNotice(t('identity.users.membership_added'))
      await loadAll(selected.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function removeMembership(row: Membership) {
    if (!selected) return
    const unit = unitsById[row.orgUnitId]
    if (!window.confirm(t('identity.users.remove_membership_confirm', unit?.name || row.orgUnitId))) return
    setSaving(true)
    setError('')
    try {
      await deleteModelRecord('identity', 'membership', row.id, 'identityDiscardMembership')
      setNotice(t('identity.saved'))
      await loadAll(selected.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  if (loading && people.length === 0 && !error) {
    return (
      <>
        <div className="flex items-center gap-[var(--kg-space-05)]">
          <div className="w-32" role="status" aria-label="Loading">
            <Progress indeterminate className="w-full" />
          </div>
          <p className="m-0 text-[var(--kg-text-muted)]">{t('identity.users.loading')}</p>
        </div>
        <KAppStatus />
      </>
    )
  }

  const roleChoices = roles
    .filter((role) => role.active !== false)
    .map((role) => ({ value: role.id, label: `${role.label || role.name} (${role.name})` }))

  return (
    <>
      <div className="flex flex-col gap-[var(--kg-space-06)]">
        <Toolbar
          start={
            <div className="flex min-w-0 flex-col gap-1">
              <h1 className="m-0 text-xl font-semibold tracking-tight text-[var(--kg-text)]">
                {t('identity.tab.users')}
              </h1>
              <p className="m-0 text-sm text-[var(--kg-text-muted)]">{t('identity.users.subtitle')}</p>
            </div>
          }
          end={
            <>
              <Button size="sm" variant="ghost" onClick={() => void loadAll(selectedId)}>
                {t('permissions.refresh')}
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setCreateDraft({ name: '', email: '', status: 'active', roles: [] })
                  setCreateOpen(true)
                }}
              >
                {t('identity.users.create')}
              </Button>
            </>
          }
        />

        {error ? (
          <Alert variant="danger">
            <div className="min-w-0 flex-1">{error}</div>
            <button type="button" className="shrink-0" aria-label="Dismiss" onClick={() => setError('')}>
              ×
            </button>
          </Alert>
        ) : null}
        {notice ? (
          <Alert variant="success">
            <div className="min-w-0 flex-1">{notice}</div>
            <button type="button" className="shrink-0" aria-label="Dismiss" onClick={() => setNotice('')}>
              ×
            </button>
          </Alert>
        ) : null}

        <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3">
          <StatCard label={t('identity.stat.users')} value={summary.total} active={statusFilter === 'all'} onClick={() => setStatusFilter('all')} />
          <StatCard label={t('identity.users.status.active')} value={summary.active} active={statusFilter === 'active'} onClick={() => setStatusFilter('active')} />
          <StatCard label={t('identity.users.stat.suspended')} value={summary.suspended} active={statusFilter === 'suspended'} onClick={() => setStatusFilter('suspended')} />
          <StatCard label={t('identity.users.stat.invited')} value={summary.invited} active={statusFilter === 'invited'} onClick={() => setStatusFilter('invited')} />
          <StatCard label={t('permissions.role.unassigned')} value={summary.unassigned} active={statusFilter === 'unassigned'} onClick={() => setStatusFilter('unassigned')} />
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-[var(--kg-space-05)] xl:grid-cols-[minmax(0,1.3fr)_minmax(20rem,0.9fr)]">
          <Card title={t('identity.users.count', visible.length, people.length)}>
            <div className="mb-4">
              <Input
                value={query}
                placeholder={t('identity.users.search')}
                onChange={(event) => setQuery(event.target.value)}
                aria-label={t('identity.users.search')}
              />
            </div>
            {error && people.length === 0 ? null : visible.length > 0 ? (
              <DataTable
                columns={columns}
                rows={visible}
                onRowClick={(row) => setSelectedId(row.id)}
                rowClassName={(row) => (row.id === selectedId ? 'bg-[var(--kg-primary-subtle)]' : undefined)}
              />
            ) : (
              <p className="m-0 text-[var(--kg-text-muted)]">
                {people.length === 0 ? t('identity.users.empty') : t('identity.users.empty_search')}
              </p>
            )}
          </Card>

          <Card title={t('identity.users.detail_title')}>
            {selected ? (
              <div className="flex flex-col gap-6">
                <form
                  className="flex flex-col gap-3"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void saveProfile()
                  }}
                >
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="user-name">{t('identity.users.name')}</Label>
                    <Input
                      id="user-name"
                      value={draft.name}
                      onChange={(event) => setDraft((currentDraft) => ({ ...currentDraft, name: event.target.value }))}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="user-email">{t('identity.users.email')}</Label>
                    <Input
                      id="user-email"
                      type="email"
                      value={draft.email}
                      onChange={(event) => setDraft((currentDraft) => ({ ...currentDraft, email: event.target.value }))}
                    />
                    <p className="m-0 text-xs text-[var(--kg-text-muted)]">{t('identity.users.email_hint')}</p>
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label>{t('identity.users.col.status')}</Label>
                    <Select
                      value={draft.status}
                      onValueChange={(value) => setDraft((currentDraft) => ({ ...currentDraft, status: value }))}
                    >
                      <SelectTrigger aria-label={t('identity.users.col.status')}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STATUSES.map((status) => (
                          <SelectItem key={status} value={status}>
                            {t(`identity.users.status.${status}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {draft.status === 'suspended' ? (
                      <p className="m-0 text-xs text-[var(--kg-text-muted)]">{t('identity.users.suspended_hint')}</p>
                    ) : null}
                  </div>
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={saving}>
                      {t('identity.save')}
                    </Button>
                  </div>
                </form>

                <UserPasswordSection
                  key={selected.id}
                  userId={selected.id}
                  disabled={saving}
                  onError={(message) => {
                    setNotice('')
                    setError(message)
                  }}
                  onSuccess={() => {
                    setError('')
                    setNotice(t('identity.users.password_set'))
                  }}
                />

                <section className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="m-0 text-sm font-semibold">{t('identity.users.security_roles')}</h3>
                    <Button size="sm" variant="secondary" disabled={saving} onClick={() => setRolesOpen(true)}>
                      {t('identity.users.add_roles')}
                    </Button>
                  </div>
                  {selectedRoles.length === 0 ? (
                    <p className="m-0 text-sm text-[var(--kg-text-muted)]">{t('identity.users.no_roles')}</p>
                  ) : (
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                      {selectedRoles.map((role) => (
                        <li key={role.id} className="flex items-center justify-between gap-2">
                          <span className="min-w-0">
                            <span className="font-medium">{String(role.label || role.name)}</span>
                            <span className="ms-2 font-mono text-xs text-[var(--kg-text-muted)]">
                              {String(role.name)}
                            </span>
                            {role.active === false ? (
                              <Badge className={cn('ms-2 rounded-[var(--kg-radius)] px-1.5 py-0.5 text-[10px]', badgeVariants.muted)}>
                                {t('permissions.filter.status_inactive')}
                              </Badge>
                            ) : null}
                          </span>
                          <Button size="sm" variant="ghost" disabled={saving} onClick={() => void removeRole(role)}>
                            {t('permissions.role.remove')}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="m-0 text-sm font-semibold">{t('identity.users.memberships')}</h3>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={saving || units.length === 0}
                      onClick={() => {
                        setPlace({
                          orgUnitId: '',
                          role: '',
                          companyId: '',
                          siteId: '',
                          projectId: '',
                          from: '',
                          to: '',
                        })
                        setPlaceOpen(true)
                      }}
                    >
                      {t('identity.users.add_membership')}
                    </Button>
                  </div>
                  {units.length === 0 ? (
                    <p className="m-0 text-sm text-[var(--kg-text-muted)]">{t('identity.users.no_units')}</p>
                  ) : selectedMemberships.length === 0 ? (
                    <p className="m-0 text-sm text-[var(--kg-text-muted)]">{t('identity.users.no_memberships')}</p>
                  ) : (
                    <ul className="m-0 flex list-none flex-col gap-3 p-0">
                      {selectedMemberships.map((row) => {
                        const unit = unitsById[row.orgUnitId]
                        return (
                          <li key={row.id} className="flex items-start justify-between gap-2">
                            <span className="min-w-0 text-sm">
                              <span className="font-medium">{unit?.name || row.orgUnitId}</span>
                              {unit ? (
                                <span className="ms-2 text-[var(--kg-text-muted)]">
                                  {formatUnitType(unit.type, t)}
                                </span>
                              ) : null}
                              {row.role ? <span className="mt-0.5 block text-[var(--kg-text-muted)]">{row.role}</span> : null}
                              <span className="mt-0.5 block text-xs text-[var(--kg-text-muted)]">
                                {dateLabel(row.effectiveFrom)} – {dateLabel(row.effectiveTo) || t('identity.users.open_ended')}
                              </span>
                            </span>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={saving}
                              onClick={() => void removeMembership(row)}
                            >
                              {t('permissions.role.remove')}
                            </Button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </section>
              </div>
            ) : (
              <p className="m-0 text-[var(--kg-text-muted)]">{t('identity.users.select')}</p>
            )}
          </Card>
        </div>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void createUser()
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('identity.users.create_title')}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4 px-5 py-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor="create-name">{t('identity.users.name')}</Label>
              <Input
                id="create-name"
                value={createDraft.name}
                placeholder={t('identity.users.placeholder.name')}
                onChange={(event) => setCreateDraft((currentDraft) => ({ ...currentDraft, name: event.target.value }))}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="create-email">{t('identity.users.email')}</Label>
              <Input
                id="create-email"
                type="email"
                value={createDraft.email}
                placeholder={t('identity.users.placeholder.email')}
                onChange={(event) => setCreateDraft((currentDraft) => ({ ...currentDraft, email: event.target.value }))}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label>{t('identity.users.col.status')}</Label>
              <Select
                value={createDraft.status}
                onValueChange={(value) => setCreateDraft((currentDraft) => ({ ...currentDraft, status: value }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {t(`identity.users.status.${status}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <Label>{t('identity.users.initial_roles')}</Label>
              <ChecklistPicker
                options={roleChoices}
                value={createDraft.roles}
                onChange={(roles) => setCreateDraft((currentDraft) => ({ ...currentDraft, roles }))}
                placeholder={t('identity.users.add_roles')}
                emptyLabel={t('identity.users.no_more_roles')}
              />
            </div>
            <p className="m-0 text-xs text-[var(--kg-text-muted)]">{t('identity.users.password_hint')}</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
              {t('identity.common.cancel')}
            </Button>
            <Button type="submit" disabled={saving || !createDraft.name.trim() || !createDraft.email.trim()}>
              {t('identity.create')}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <Dialog open={rolesOpen} onOpenChange={setRolesOpen}>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void assignRoles()
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('identity.users.add_roles_title')}</DialogTitle>
          </DialogHeader>
          <div className="px-5 py-4">
            {addableRoles.length === 0 ? (
              <p className="m-0 text-sm text-[var(--kg-text-muted)]">{t('identity.users.no_more_roles')}</p>
            ) : (
              <ChecklistPicker
                options={addableRoles}
                value={pickedRoles}
                onChange={setPickedRoles}
                placeholder={t('identity.users.add_roles')}
                emptyLabel={t('identity.users.no_more_roles')}
              />
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setRolesOpen(false)}>
              {t('identity.common.cancel')}
            </Button>
            <Button type="submit" disabled={saving || pickedRoles.length === 0}>
              {t('permissions.role.assign')}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <Dialog open={placeOpen} onOpenChange={setPlaceOpen}>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void addMembership()
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('identity.users.add_membership')}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4 px-5 py-4">
            <div className="flex flex-col gap-1">
              <Label>{t('identity.users.org_unit')}</Label>
              <SearchableCombobox
                options={unitOptions}
                value={place.orgUnitId}
                onChange={(orgUnitId) => setPlace((currentPlace) => ({ ...currentPlace, orgUnitId }))}
                placeholder={t('identity.users.org_unit')}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="place-role">{t('identity.users.position')}</Label>
              <Input
                id="place-role"
                value={place.role}
                placeholder={t('identity.users.position_placeholder')}
                onChange={(event) => setPlace((currentPlace) => ({ ...currentPlace, role: event.target.value }))}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1">
                <Label>{t('identity.users.placement.company')}</Label>
                <Select
                  value={place.companyId || '__all__'}
                  onValueChange={(v) =>
                    setPlace((currentPlace) => ({
                      ...currentPlace,
                      companyId: v === '__all__' ? '' : v,
                      siteId: '',
                      projectId: '',
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t('identity.users.placement.all')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">{t('identity.users.placement.all')}</SelectItem>
                    {placement.companies.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <Label>{t('identity.users.placement.site')}</Label>
                <Select
                  value={place.siteId || '__all__'}
                  onValueChange={(v) =>
                    setPlace((currentPlace) => ({ ...currentPlace, siteId: v === '__all__' ? '' : v }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t('identity.users.placement.all')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">{t('identity.users.placement.all')}</SelectItem>
                    {placeSites.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <Label>{t('identity.users.placement.project')}</Label>
                <Select
                  value={place.projectId || '__all__'}
                  onValueChange={(v) =>
                    setPlace((currentPlace) => ({ ...currentPlace, projectId: v === '__all__' ? '' : v }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t('identity.users.placement.all')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">{t('identity.users.placement.all')}</SelectItem>
                    {placeProjects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="place-from">{t('identity.users.effective_from')}</Label>
                <Input
                  id="place-from"
                  type="date"
                  value={place.from}
                  onChange={(event) => setPlace((currentPlace) => ({ ...currentPlace, from: event.target.value }))}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="place-to">{t('identity.users.effective_to')}</Label>
                <Input
                  id="place-to"
                  type="date"
                  value={place.to}
                  onChange={(event) => setPlace((currentPlace) => ({ ...currentPlace, to: event.target.value }))}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setPlaceOpen(false)}>
              {t('identity.common.cancel')}
            </Button>
            <Button type="submit" disabled={saving || !place.orgUnitId}>
              {t('identity.users.add_membership')}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <KAppStatus />
    </>
  )
}

function UserPasswordSection({
  userId,
  disabled,
  onError,
  onSuccess,
}: {
  userId: string
  disabled: boolean
  onError: (message: string) => void
  onSuccess: () => void
}) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)

  async function submitPassword(event: FormEvent) {
    event.preventDefault()
    onError('')

    if (password.length < MIN_PASSWORD_LENGTH) {
      onError(t('identity.users.password_too_short', MIN_PASSWORD_LENGTH))
      return
    }
    if (password !== confirm) {
      onError(t('identity.users.password_mismatch'))
      return
    }

    setSaving(true)
    try {
      await gqlFetch(
        `mutation ($userId: ID!, $newPassword: String!) {
          setUserPassword(userId: $userId, newPassword: $newPassword)
        }`,
        { userId, newPassword: password },
      )
      setPassword('')
      setConfirm('')
      onSuccess()
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="flex flex-col gap-3 border-t border-[var(--kg-border)] pt-5">
      <div>
        <h3 className="m-0 text-sm font-semibold">{t('identity.users.password_title')}</h3>
        <p className="m-0 text-xs text-[var(--kg-text-muted)]">{t('identity.users.password_desc')}</p>
      </div>
      <form className="flex flex-col gap-3" onSubmit={submitPassword}>
        <div className="flex flex-col gap-1">
          <Label htmlFor="user-new-password">{t('identity.users.new_password')}</Label>
          <Input
            id="user-new-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="user-confirm-password">{t('identity.users.confirm_password')}</Label>
          <Input
            id="user-confirm-password"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
        </div>
        <div className="flex justify-end">
          <Button type="submit" size="sm" disabled={saving || disabled || !password || !confirm}>
            {t('identity.users.set_password')}
          </Button>
        </div>
      </form>
    </section>
  )
}

function UserStatusBadge({ status }: { status: string }) {
  const tone =
    status === 'suspended' ? badgeVariants.danger : status === 'invited' ? badgeVariants.warning : badgeVariants.success
  return (
    <Badge className={cn('inline-flex items-center rounded-[var(--kg-radius)] px-2 py-0.5 text-xs font-medium', tone)}>
      {t(`identity.users.status.${status === 'suspended' || status === 'invited' ? status : 'active'}`)}
    </Badge>
  )
}

function dateLabel(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  return trimmed.slice(0, 10)
}
