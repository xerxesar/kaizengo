import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Textarea } from '@/components/ui/textarea'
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
  type Column,
  Card,
  Toolbar,
  StatCard,
  DataTable,
} from '@/lib'
import { KAppStatus } from '@/k'
import {
  ROLE_NAME_RE,
  isLastAdminHolder,
  roleIdOf,
  roleWriteFields,
  userIdOf,
  userRoleFields,
} from '../lib/assignments'
import { ChecklistPicker } from '../lib/ChecklistPicker'
import type { Role, User, UserRole } from '../lib/types'

type RoleRow = Role & { memberCount: number }
type MemberRow = { id: string; name: string; email: string; status: string }
type StatusFilter = 'all' | 'active' | 'inactive'

const emptyRole = { name: '', label: '', description: '', active: true }

export default function Roles() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [roles, setRoles] = useState<Role[]>([])
  const [userRoles, setUserRoles] = useState<UserRole[]>([])
  const [usersById, setUsersById] = useState<Record<string, User>>({})
  const [selectedRoleId, setSelectedRoleId] = useState('')
  const [roleQuery, setRoleQuery] = useState('')
  const [memberQuery, setMemberQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [createOpen, setCreateOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [draft, setDraft] = useState(emptyRole)
  const [editDraft, setEditDraft] = useState({ label: '', description: '' })
  const [pickedUsers, setPickedUsers] = useState<string[]>([])
  const loadingAll = useRef(false)

  const roleRows = useMemo<RoleRow[]>(() => {
    const counts = new Map<string, number>()
    const seen = new Set<string>()
    for (const ur of userRoles) {
      const rid = roleIdOf(ur)
      const uid = userIdOf(ur)
      if (!rid || !uid) continue
      const key = `${rid}:${uid}`
      if (seen.has(key)) continue
      seen.add(key)
      counts.set(rid, (counts.get(rid) ?? 0) + 1)
    }
    return roles
      .map((role) => ({ ...role, memberCount: counts.get(role.id) ?? 0 }))
      .sort((a, b) => String(a.label || a.name).localeCompare(String(b.label || b.name)))
  }, [roles, userRoles])

  const visibleRoles = useMemo(() => {
    const q = roleQuery.trim().toLowerCase()
    return roleRows.filter((role) => {
      if (statusFilter === 'active' && role.active === false) return false
      if (statusFilter === 'inactive' && role.active !== false) return false
      if (!q) return true
      const hay = `${role.name ?? ''} ${role.label ?? ''} ${role.description ?? ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [roleRows, roleQuery, statusFilter])

  const selectedRole = useMemo(
    () => roleRows.find((r) => r.id === selectedRoleId) ?? null,
    [roleRows, selectedRoleId],
  )

  const summary = useMemo(() => {
    const assigned = new Set(userRoles.map((ur) => userIdOf(ur)).filter(Boolean))
    const userCount = Object.keys(usersById).length
    return {
      roles: roles.length,
      active: roles.filter((r) => r.active !== false).length,
      assignments: userRoles.length,
      unassigned: Math.max(0, userCount - assigned.size),
    }
  }, [roles, userRoles, usersById])

  const roleUsers = useMemo(() => {
    if (!selectedRoleId) return [] as MemberRow[]
    const out: MemberRow[] = []
    const seen = new Set<string>()
    for (const ur of userRoles) {
      if (roleIdOf(ur) !== selectedRoleId) continue
      const uid = userIdOf(ur)
      if (!uid || seen.has(uid)) continue
      seen.add(uid)
      const u = usersById[uid]
      out.push({
        id: uid,
        name: String(u?.name ?? uid),
        email: String(u?.email ?? ''),
        status: String(u?.status ?? ''),
      })
    }
    out.sort((a, b) => a.name.localeCompare(b.name))
    return out
  }, [selectedRoleId, userRoles, usersById])

  const visibleMembers = useMemo(() => {
    const q = memberQuery.trim().toLowerCase()
    if (!q) return roleUsers
    return roleUsers.filter((row) => `${row.name} ${row.email}`.toLowerCase().includes(q))
  }, [roleUsers, memberQuery])

  const addableUsers = useMemo(() => {
    const taken = new Set(roleUsers.map((row) => row.id))
    return Object.values(usersById)
      .filter((user) => !taken.has(user.id))
      .map((user) => ({
        value: user.id,
        label: `${user.name || user.email || user.id}${user.email ? ` · ${user.email}` : ''}`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label))
  }, [usersById, roleUsers])

  const roleColumns = useMemo<Column<RoleRow>[]>(
    () => [
      { key: 'name', label: t('permissions.col.slug'), mono: true, render: (r) => String(r.name ?? '') },
      {
        key: 'label',
        label: t('permissions.col.role'),
        cell: (r) => (
          <div className="min-w-0">
            <div className="font-medium">{String(r.label || r.name || '')}</div>
            {r.description ? (
              <div className="line-clamp-2 text-xs text-[var(--kg-text-muted)]">{String(r.description)}</div>
            ) : null}
          </div>
        ),
      },
      {
        key: 'active',
        label: t('permissions.filter.status'),
        cell: (r) => <StatusBadge active={r.active !== false} />,
      },
      {
        key: 'memberCount',
        label: t('permissions.col.members'),
        align: 'right',
        render: (r) => String(r.memberCount),
      },
    ],
    [],
  )

  const userColumns = useMemo<Column<MemberRow>[]>(
    () => [
      { key: 'name', label: t('permissions.col.user'), render: (r) => r.name },
      { key: 'email', label: t('permissions.col.email'), mono: true, render: (r) => r.email },
      {
        key: 'status',
        label: t('identity.users.col.status'),
        cell: (r) => <UserStatusBadge status={r.status} />,
      },
      {
        key: 'remove',
        label: '',
        align: 'right',
        cell: (r) => (
          <Button
            size="sm"
            variant="ghost"
            disabled={saving}
            onClick={(event) => {
              event.stopPropagation()
              void removeMember(r)
            }}
          >
            {t('permissions.role.remove')}
          </Button>
        ),
      },
    ],
    [saving, selectedRoleId, userRoles, roles],
  )

  async function loadAll() {
    if (loadingAll.current) return
    loadingAll.current = true
    setLoading(true)
    setError('')
    try {
      const [roleRowsRaw, urRows, userRows] = await Promise.all([
        listModelRecords('permissions', 'role', ['name', 'label', 'description', 'active']),
        listModelRecords('permissions', 'user_role', ['userId', 'roleId']),
        listModelRecords('identity', 'user', ['name', 'email', 'status']),
      ])
      const nextRoles = roleRowsRaw as Role[]
      setRoles(nextRoles)
      setUserRoles(urRows as UserRole[])
      const map: Record<string, User> = {}
      for (const u of userRows as User[]) map[u.id] = u
      setUsersById(map)
      setSelectedRoleId((current) => {
        if (current && nextRoles.some((r) => r.id === current)) return current
        const sorted = [...nextRoles].sort((a, b) =>
          String(a.label || a.name).localeCompare(String(b.label || b.name)),
        )
        return sorted[0]?.id ?? ''
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
      loadingAll.current = false
    }
  }

  useEffect(() => {
    void loadAll()
  }, [])

  async function createRole() {
    const name = draft.name.trim().toLowerCase()
    const label = draft.label.trim() || name
    if (!ROLE_NAME_RE.test(name)) {
      setError(t('permissions.role.name_invalid'))
      return
    }
    if (roles.some((role) => String(role.name) === name)) {
      setError(t('permissions.role.name_taken'))
      return
    }
    setSaving(true)
    setError('')
    try {
      const created = await createModelRecord(
        'permissions',
        'role',
        roleWriteFields,
        { name, label, description: draft.description.trim(), active: draft.active },
        'permissionsPostRole',
      )
      setCreateOpen(false)
      setDraft(emptyRole)
      setNotice(t('permissions.role.saved'))
      setSelectedRoleId(String(created.id))
      await loadAll()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function saveRole() {
    if (!selectedRole) return
    const label = editDraft.label.trim()
    if (!label) return
    setSaving(true)
    setError('')
    try {
      await gqlFetch(
        `mutation($id: ID!, $label: String!, $description: String) {
          permissionsReviseRole(id: $id, label: $label, description: $description) { id }
        }`,
        { id: selectedRole.id, label, description: editDraft.description.trim() },
      )
      setEditOpen(false)
      setNotice(t('permissions.role.saved'))
      await loadAll()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function setRoleActive(active: boolean) {
    if (!selectedRole) return
    setSaving(true)
    setError('')
    try {
      await updateModelRecord(
        'permissions',
        'role',
        selectedRole.id,
        roleWriteFields,
        { active },
        'permissionsReviseRole',
      )
      setNotice(t('permissions.role.saved'))
      await loadAll()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function assignMembers() {
    if (!selectedRole || pickedUsers.length === 0) {
      setError(t('permissions.role.pick_users'))
      return
    }
    setSaving(true)
    setError('')
    try {
      for (const userId of pickedUsers) {
        await createModelRecord(
          'permissions',
          'user_role',
          userRoleFields,
          { userId, roleId: selectedRole.id },
          'permissionsPostUserRole',
        )
      }
      setAddOpen(false)
      setPickedUsers([])
      setNotice(t('permissions.role.assigned'))
      await loadAll()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function removeMember(member: MemberRow) {
    if (!selectedRole) return
    if (isLastAdminHolder(roles, userRoles, selectedRole.id, member.id)) {
      setError(t('permissions.role.last_admin'))
      return
    }
    if (!window.confirm(t('permissions.role.remove_confirm', member.name))) return
    setSaving(true)
    setError('')
    try {
      const rows = userRoles.filter(
        (row) => roleIdOf(row) === selectedRole.id && userIdOf(row) === member.id,
      )
      for (const row of rows) {
        await deleteModelRecord('permissions', 'user_role', row.id, 'permissionsDiscardUserRole')
      }
      setNotice(t('permissions.role.assigned'))
      await loadAll()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  if (loading && roles.length === 0) {
    return (
      <>
        <div className="flex items-center gap-[var(--kg-space-05)]">
          <div className="w-32" role="status" aria-label="Loading">
            <Progress indeterminate className="w-full" />
          </div>
          <p className="m-0 text-[var(--kg-text-muted)]">{t('permissions.loading_roles')}</p>
        </div>
        <KAppStatus />
      </>
    )
  }

  const inactive = selectedRole?.active === false

  return (
    <>
      <div className="flex flex-col gap-[var(--kg-space-06)]">
        <Toolbar
          start={
            <div className="flex min-w-0 flex-col gap-1">
              <h1 className="m-0 text-2xl font-light tracking-tight text-[var(--kg-text)]">
                {t('permissions.roles_title')}
              </h1>
              <p className="m-0 text-sm text-[var(--kg-text-muted)]">{t('permissions.roles_subtitle')}</p>
            </div>
          }
          end={
            <>
              <Button size="sm" variant="ghost" onClick={() => void loadAll()}>
                {t('permissions.refresh')}
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setDraft(emptyRole)
                  setError('')
                  setCreateOpen(true)
                }}
              >
                {t('permissions.role.new')}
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
          <StatCard label={t('permissions.stat.roles')} value={summary.roles} />
          <StatCard label={t('permissions.stat.active_roles')} value={summary.active} />
          <StatCard label={t('permissions.stat.assignments')} value={summary.assignments} />
          <StatCard label={t('permissions.role.unassigned')} value={summary.unassigned} />
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-[var(--kg-space-05)] xl:grid-cols-2">
          <Card title={t('permissions.roles_title')}>
            <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_10rem]">
              <Input
                value={roleQuery}
                placeholder={t('permissions.role.search')}
                onChange={(event) => setRoleQuery(event.target.value)}
              />
              <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as StatusFilter)}>
                <SelectTrigger aria-label={t('permissions.filter.status')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('permissions.filter.status_all')}</SelectItem>
                  <SelectItem value="active">{t('permissions.filter.status_active')}</SelectItem>
                  <SelectItem value="inactive">{t('permissions.filter.status_inactive')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {error && roleRows.length === 0 ? null : visibleRoles.length > 0 ? (
              <DataTable
                columns={roleColumns}
                rows={visibleRoles}
                onRowClick={(row) => setSelectedRoleId(row.id)}
                rowClassName={(row) =>
                  row.id === selectedRoleId ? 'bg-[var(--kg-primary-subtle)]' : undefined
                }
              />
            ) : (
              <p className="m-0 text-[var(--kg-text-muted)]">
                {roleRows.length === 0 ? t('permissions.roles_empty') : t('permissions.role.no_match')}
              </p>
            )}
          </Card>

          <Card
            title={t('permissions.users_title')}
            actions={
              selectedRole ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={saving}
                    onClick={() => {
                      setEditDraft({
                        label: String(selectedRole.label || selectedRole.name || ''),
                        description: String(selectedRole.description ?? ''),
                      })
                      setEditOpen(true)
                    }}
                  >
                    {t('permissions.role.edit')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={saving}
                    onClick={() => void setRoleActive(inactive)}
                  >
                    {inactive ? t('permissions.activate') : t('permissions.deactivate')}
                  </Button>
                  <Button size="sm" disabled={saving || inactive} onClick={() => setAddOpen(true)}>
                    {t('permissions.role.add_members')}
                  </Button>
                </div>
              ) : null
            }
          >
            {selectedRole ? (
              <>
                <p className="mb-2 mt-0 text-sm text-[var(--kg-text-muted)]">
                  <span className="font-medium text-[var(--kg-text)]">
                    {selectedRole.label || selectedRole.name}
                  </span>
                  <Badge className={cn('ms-2 inline-flex items-center rounded-[var(--kg-radius)] px-2 py-0.5 text-xs font-medium', badgeVariants.muted)}>
                    {String(selectedRole.name)}
                  </Badge>
                  <span className="ms-2">
                    <StatusBadge active={!inactive} />
                  </span>
                </p>
                <p className="mb-4 mt-0 text-sm text-[var(--kg-text-muted)]">
                  {selectedRole.description
                    ? String(selectedRole.description)
                    : t('permissions.role.description_empty')}
                </p>
                {inactive ? (
                  <Alert variant="warning" className="mb-4">
                    {t('permissions.role.inactive_assign')}
                  </Alert>
                ) : null}
                <Input
                  className="mb-4"
                  value={memberQuery}
                  placeholder={t('permissions.role.search_members')}
                  onChange={(event) => setMemberQuery(event.target.value)}
                />
                {visibleMembers.length > 0 ? (
                  <DataTable columns={userColumns} rows={visibleMembers} />
                ) : (
                  <p className="m-0 text-[var(--kg-text-muted)]">
                    {roleUsers.length === 0 ? t('permissions.users_empty') : t('permissions.role.no_match')}
                  </p>
                )}
              </>
            ) : (
              <p className="m-0 text-[var(--kg-text-muted)]">{t('permissions.select_role')}</p>
            )}
          </Card>
        </div>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void createRole()
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('permissions.role.new')}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4 px-5 py-4">
            <div className="flex flex-col gap-1">
              <Label htmlFor="role-name">{t('permissions.role.name')}</Label>
              <Input
                id="role-name"
                value={draft.name}
                placeholder="site_lead"
                onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
              />
              <p className="m-0 text-xs text-[var(--kg-text-muted)]">{t('permissions.role.name_hint')}</p>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="role-label">{t('permissions.role.label')}</Label>
              <Input
                id="role-label"
                value={draft.label}
                onChange={(event) => setDraft((current) => ({ ...current, label: event.target.value }))}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="role-description">{t('permissions.role.description')}</Label>
              <Textarea
                id="role-description"
                value={draft.description}
                onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.active}
                onChange={(event) => setDraft((current) => ({ ...current, active: event.target.checked }))}
              />
              {t('permissions.role.active')}
            </label>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
              {t('permissions.cancel')}
            </Button>
            <Button type="submit" disabled={saving || !draft.name.trim()}>
              {t('permissions.role.create')}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void saveRole()
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('permissions.role.edit')}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4 px-5 py-4">
            <div className="flex flex-col gap-1">
              <Label>{t('permissions.role.name')}</Label>
              <Input value={String(selectedRole?.name ?? '')} readOnly />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="role-edit-label">{t('permissions.role.label')}</Label>
              <Input
                id="role-edit-label"
                value={editDraft.label}
                onChange={(event) => setEditDraft((current) => ({ ...current, label: event.target.value }))}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="role-edit-description">{t('permissions.role.description')}</Label>
              <Textarea
                id="role-edit-description"
                value={editDraft.description}
                onChange={(event) => setEditDraft((current) => ({ ...current, description: event.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setEditOpen(false)}>
              {t('permissions.cancel')}
            </Button>
            <Button type="submit" disabled={saving || !editDraft.label.trim()}>
              {t('permissions.role.save')}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void assignMembers()
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {t('permissions.role.add_members_title', String(selectedRole?.label || selectedRole?.name || ''))}
            </DialogTitle>
          </DialogHeader>
          <div className="px-5 py-4">
            {addableUsers.length === 0 ? (
              <p className="m-0 text-sm text-[var(--kg-text-muted)]">{t('permissions.role.everyone_assigned')}</p>
            ) : (
              <ChecklistPicker
                options={addableUsers}
                value={pickedUsers}
                onChange={setPickedUsers}
                placeholder={t('permissions.role.pick_users')}
                emptyLabel={t('permissions.role.no_match')}
              />
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setAddOpen(false)}>
              {t('permissions.cancel')}
            </Button>
            <Button type="submit" disabled={saving || pickedUsers.length === 0}>
              {t('permissions.role.assign')}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <KAppStatus />
    </>
  )
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <Badge
      className={cn(
        'inline-flex items-center rounded-[var(--kg-radius)] px-2 py-0.5 text-xs font-medium',
        active ? badgeVariants.success : badgeVariants.muted,
      )}
    >
      {active ? t('permissions.filter.status_active') : t('permissions.filter.status_inactive')}
    </Badge>
  )
}

function UserStatusBadge({ status }: { status: string }) {
  const key =
    status === 'suspended'
      ? 'identity.users.status.suspended'
      : status === 'invited'
        ? 'identity.users.status.invited'
        : 'identity.users.status.active'
  const tone =
    status === 'suspended' ? badgeVariants.danger : status === 'invited' ? badgeVariants.warning : badgeVariants.success
  return (
    <Badge className={cn('inline-flex items-center rounded-[var(--kg-radius)] px-2 py-0.5 text-xs font-medium', tone)}>
      {t(key)}
    </Badge>
  )
}
