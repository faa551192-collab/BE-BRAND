import { api, qs } from './api'
import type { Row } from './types'
import { enumLabel, gradeLabel, nameOr } from './format'
// New-backend endpoints with graceful fallback to the endpoints that
// already exist. If the new route is absent (404/405/422) or errors,
// the old route answers and the screen never breaks.
export async function tryFirst<T>(paths: string[]): Promise<T> {
  let last: unknown
  for (const p of paths) {
    try { return await api<T>(p) } catch (e) { last = e }
  }
  throw last
}
const rowsOf = (d: unknown): Row[] => {
  if (Array.isArray(d)) return d as Row[]
  const o = d as Row | null
  for (const k of ['items', 'results', 'events', 'entries', 'activity', 'students', 'roster', 'data'])
    if (Array.isArray(o?.[k])) return o[k] as Row[]
  return []
}

/* Global search: GET /search, fallback to student/group lists. */
export interface SearchHit { id: string; title: string; sub: string; to: string }
export async function globalSearch(q: string, orgId: string | null): Promise<SearchHit[]> {
  const org = { organization_id: orgId ?? undefined }
  try {
    const d = await api<unknown>(`/search${qs({ ...org, q })}`)
    const hits = rowsOf(d).map((r, i) => ({
      id: String(r.id ?? i),
      title: nameOr(r.title ?? r.full_name ?? r.name, 'بدون اسم'),
      sub: typeof r.subtitle === 'string' ? r.subtitle
        : enumLabel(r.kind ?? r.type) || gradeLabel(r.grade_level),
      to: typeof r.url === 'string' ? r.url
        : r.kind === 'group' || r.type === 'group' ? '/groups' : '/students',
    }))
    if (hits.length) return hits
    throw new Error('empty')
  } catch {
    const [students, groups] = await Promise.all([
      api<unknown>(`/students${qs({ ...org, q, per_page: 8 })}`).catch(() => null),
      api<unknown>(`/groups${qs({ ...org, q, per_page: 8 })}`).catch(() => null),
    ])
    return [
      ...rowsOf(students).map(r => ({ id: `s${String(r.id)}`, title: nameOr(r.full_name, 'طالب بدون اسم'),
        sub: ['طالب', gradeLabel(r.grade_level)].filter(Boolean).join(' · '), to: '/students' })),
      ...rowsOf(groups).map(r => ({ id: `g${String(r.id)}`, title: nameOr(r.name, 'مجموعة بدون اسم'),
        sub: ['مجموعة', gradeLabel(r.grade_level)].filter(Boolean).join(' · '), to: '/groups' })),
    ]
  }
}

/* Activity feed: GET /smart/activity, fallback notifications, then today. */
export interface ActivityEntry { id: string; title: string; sub?: string; when?: string }
export async function activityFeed(orgId: string | null, staff = false): Promise<ActivityEntry[]> {
  if (!orgId) return []
  const org = { organization_id: orgId }
  // /smart/activity + /smart/today are staff-only (403 for student/
  // parent); members read only their own notifications, which need
  // organization_id like every other endpoint.
  const paths = staff
    ? [`/smart/activity${qs({ ...org, limit: 10 })}`,
       `/notifications${qs({ ...org, per_page: 10 })}`,
       `/smart/today${qs(org)}`]
    : [`/notifications${qs({ ...org, per_page: 10 })}`]
  const d = await tryFirst<unknown>(paths).catch(() => null)
  return rowsOf(d).slice(0, 8).map((r, i) => ({
    id: String(r.id ?? i),
    title: typeof (r.title ?? r.message ?? r.text) === 'string'
      ? String(r.title ?? r.message ?? r.text) : enumLabel(r.kind) || 'نشاط',
    sub: typeof (r.subtitle ?? r.body ?? r.detail) === 'string'
      ? String(r.subtitle ?? r.body ?? r.detail) : undefined,
    when: typeof (r.created_at ?? r.at ?? r.when) === 'string'
      ? new Date(String(r.created_at ?? r.at ?? r.when)).toLocaleString('ar-EG') : undefined,
  }))
}

/* Attendance roster: GET /attendance/roster, fallback records + students. */
export interface RosterRow { student_id: string; full_name: string; code?: string;
  status: string | null; avatar_url?: unknown; photo_url?: unknown }
export async function attendanceRoster(orgId: string, groupId: string, day: string): Promise<RosterRow[]> {
  const org = { organization_id: orgId }
  try {
    const d = await api<unknown>(`/attendance/roster${qs({ ...org, group_id: groupId, session_date: day, date: day })}`)
    const rows = rowsOf(d)
    if (rows.length) return rows.map(r => ({
      student_id: String(r.student_id ?? r.id), full_name: nameOr(r.full_name ?? r.student_name, 'طالب بدون اسم'),
      code: typeof r.code === 'string' ? r.code : undefined,
      status: typeof r.status === 'string' ? r.status : null,
      avatar_url: r.avatar_url, photo_url: r.photo_url }))
    throw new Error('empty')
  } catch {
    const [students, records] = await Promise.all([
      api<unknown>(`/students${qs({ ...org, group_id: groupId, per_page: 50 })}`),
      api<unknown>(`/attendance${qs({ ...org, group_id: groupId, session_date: day, per_page: 50 })}`).catch(() => null),
    ])
    const marked = new Map(rowsOf(records).map(r => [String(r.student_id), String(r.status)]))
    return rowsOf(students).map(r => ({
      student_id: String(r.id), full_name: nameOr(r.full_name, 'طالب بدون اسم'),
      code: typeof r.code === 'string' ? r.code : undefined,
      status: marked.get(String(r.id)) ?? null,
      avatar_url: r.avatar_url, photo_url: r.photo_url }))
  }
}

/* Calendar: /smart/calendar (details variant first), normalized events. */
export interface CalEvent { id: string; title: string; date: string; kind: string; time?: string; sub?: string }
export async function calendarEvents(orgId: string, year: number, month: number): Promise<CalEvent[]> {
  const base = { organization_id: orgId, year, month }
  const d = await tryFirst<unknown>([
    `/smart/calendar${qs({ ...base, details: true })}`,
    `/smart/calendar${qs(base)}`,
  ])
  return rowsOf(d).map((r, i) => ({
    id: String(r.id ?? `${String(r.date ?? r.starts_at)}-${i}`),
    title: String(r.title ?? r.name ?? 'حدث'),
    date: String(r.date ?? r.starts_at ?? r.due_date ?? '').slice(0, 10),
    kind: String(r.kind ?? r.type ?? 'session'),
    time: typeof (r.start_time ?? r.time) === 'string' ? String(r.start_time ?? r.time).slice(0, 5) : undefined,
    sub: typeof (r.group_name ?? r.subtitle ?? r.detail) === 'string'
      ? String(r.group_name ?? r.subtitle ?? r.detail) : undefined,
  })).filter(e => e.date)
}
