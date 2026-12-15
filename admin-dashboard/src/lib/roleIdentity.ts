import type { Role } from './types'

/**
 * Role identities (owner-approved Dec 15, charter §3): every user
 * type has a distinct visual world, stable for everyone carrying
 * that role across screens, sessions and organizations. The org
 * white-label (name/logo) lives inside the role world; it never
 * replaces it. Resolution is by the CURRENT membership role only
 * — switching org/role context is the only thing that changes it.
 */
export type RoleIdentityKey =
  | 'owner'
  | 'teacher'
  | 'student'
  | 'parent'
  | 'assistant'
  | 'admin'
  | 'platform'

export interface RoleIdentity {
  key: RoleIdentityKey
  /** Scope class applied on the app shell (tokens/shapes in index.css). */
  className: string
  /** i18n key naming the role world (shown as the shell signature). */
  labelKey:
    | 'roleWorldOwner'
    | 'roleWorldTeacher'
    | 'roleWorldStudent'
    | 'roleWorldParent'
    | 'roleWorldAssistant'
    | 'roleWorldAdmin'
    | 'roleWorldPlatform'
}

const IDENTITIES: Record<RoleIdentityKey, RoleIdentity> = {
  owner: { key: 'owner', className: 'role-id-owner', labelKey: 'roleWorldOwner' },
  teacher: { key: 'teacher', className: 'role-id-teacher', labelKey: 'roleWorldTeacher' },
  student: { key: 'student', className: 'role-id-student', labelKey: 'roleWorldStudent' },
  parent: { key: 'parent', className: 'role-id-parent', labelKey: 'roleWorldParent' },
  assistant: { key: 'assistant', className: 'role-id-assistant', labelKey: 'roleWorldAssistant' },
  admin: { key: 'admin', className: 'role-id-admin', labelKey: 'roleWorldAdmin' },
  platform: { key: 'platform', className: 'role-id-platform', labelKey: 'roleWorldPlatform' },
}

/**
 * Current-context role -> identity. A real membership always wins
 * (a super-admin who owns an org wears the owner world inside it,
 * matching the permission rule); platform/support context (super
 * admin with no membership) is visually distinct so it can never
 * be mistaken for an org the viewer owns.
 */
export function roleIdentity(
  role: Role | null | undefined,
  _isSuperAdmin = false,
): RoleIdentity {
  switch (role) {
    case 'ORGANIZATION_OWNER':
      return IDENTITIES.owner
    case 'TEACHER':
      return IDENTITIES.teacher
    case 'STUDENT':
      return IDENTITIES.student
    case 'PARENT':
      return IDENTITIES.parent
    case 'ASSISTANT':
      return IDENTITIES.assistant
    case 'ADMIN':
      return IDENTITIES.admin
    case 'SUPER_ADMIN':
      return IDENTITIES.platform
    default:
      return IDENTITIES.platform // no membership: never dress as owner
  }
}
