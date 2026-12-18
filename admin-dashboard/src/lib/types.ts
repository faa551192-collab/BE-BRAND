export type Role = 'SUPER_ADMIN'|'ORGANIZATION_OWNER'|'ADMIN'|'TEACHER'|'ASSISTANT'|'STUDENT'|'PARENT'
export interface Membership { organization_id: string; role: Role; assistant_job?: string|null; organization_name?: string|null; organization_slug?: string|null }
export interface Me { id: string; email: string|null; phone?: string|null; full_name: string; is_super_admin: boolean; avatar_url?: string|null; memberships: Membership[] }
export interface Page<T> { items: T[]; total: number; page: number; per_page: number }
export type Row = Record<string, unknown>
