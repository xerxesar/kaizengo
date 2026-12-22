import type { ModelField } from '@/lib'
import type { Role, UserRole } from './types'

export const ROLE_NAME_RE = /^[a-z][a-z0-9_]*$/

export const userRoleFields: ModelField[] = [
  { key: 'userId', label: 'User', type: 'string', required: true },
  { key: 'roleId', label: 'Role', type: 'many2one', required: true },
]

export const roleWriteFields: ModelField[] = [
  { key: 'name', label: 'Name', type: 'string', required: true },
  { key: 'label', label: 'Label', type: 'string', required: true },
  { key: 'description', label: 'Description', type: 'string' },
  { key: 'active', label: 'Active', type: 'bool', required: true },
]

export const userWriteFields: ModelField[] = [
  { key: 'name', label: 'Name', type: 'string', required: true },
  { key: 'email', label: 'Email', type: 'string', required: true },
  { key: 'status', label: 'Status', type: 'string', required: true },
]

export const membershipWriteFields: ModelField[] = [
  { key: 'userId', label: 'User', type: 'string', required: true },
  { key: 'orgUnitId', label: 'Org unit', type: 'string', required: true },
  { key: 'role', label: 'Position', type: 'string' },
  { key: 'companyId', label: 'Company', type: 'string' },
  { key: 'siteId', label: 'Site', type: 'string' },
  { key: 'projectId', label: 'Project', type: 'string' },
  { key: 'effectiveFrom', label: 'From', type: 'string' },
  { key: 'effectiveTo', label: 'To', type: 'string' },
]

export function roleIdOf(row: UserRole): string {
  return String(row.roleId ?? '')
}

export function userIdOf(row: UserRole): string {
  return String(row.userId ?? '')
}

/** True when removing this user from this role would leave the org with no admin. */
export function isLastAdminHolder(
  roles: Role[],
  assignments: UserRole[],
  roleId: string,
  userId: string,
): boolean {
  const admin = roles.find((role) => String(role.name ?? '') === 'admin')
  if (!admin || admin.id !== roleId) return false
  const holders = new Set<string>()
  for (const row of assignments) {
    if (roleIdOf(row) !== admin.id) continue
    const uid = userIdOf(row)
    if (uid) holders.add(uid)
  }
  return holders.size <= 1 && holders.has(userId)
}
