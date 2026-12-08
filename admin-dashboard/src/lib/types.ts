// Types mirror the backend response models exactly (see backend/app/routers/*).
// Money is integer piasters; marks are numbers (Decimal serialized as float).

export type Role =
  | 'SUPER_ADMIN'
  | 'ORGANIZATION_OWNER'
  | 'ADMIN'
  | 'TEACHER'
  | 'ASSISTANT'
  | 'STUDENT'
  | 'PARENT'

export interface Membership {
  organization_id: string
  role: Role
}

export interface Me {
  id: string
  email: string
  full_name: string
  is_super_admin: boolean
  memberships: Membership[]
}

export interface TokenPair {
  access_token: string
  refresh_token: string
  token_type: string
  expires_in: number
}

export interface Organization {
  id: string
  name: string
  slug: string
  phone: string | null
  address: string | null
  subscription_status: string
  settings: Record<string, unknown>
}

export interface Member {
  user_id: string
  email: string
  full_name: string
  role: Role
  joined_at: string | null
}

export interface Page<T> {
  items: T[]
  total: number
  page: number
  per_page: number
}

export interface Student {
  id: string
  organization_id: string
  full_name: string
  phone: string | null
  parent_phone: string | null
  grade_level: string
  notes: string | null
  created_at: string
  updated_at: string
}

export interface Guardian {
  student_id: string
  parent_user_id: string
  parent_email: string | null
  parent_full_name: string | null
}

export interface Group {
  id: string
  organization_id: string
  teacher_user_id: string | null
  name: string
  grade_level: string
  schedule_note: string | null
  student_count: number
  created_at: string
  updated_at: string
}

export interface Enrollment {
  group_id: string
  student_id: string
  full_name: string
  grade_level: string
  enrolled_at: string
}

export type AttendanceStatus = 'present' | 'absent' | 'late'

export interface AttendanceRecord {
  id: string
  organization_id: string
  group_id: string
  student_id: string
  student_name: string | null
  group_name: string | null
  session_date: string
  status: AttendanceStatus
  recorded_by: string
  created_at: string
  updated_at: string
}

export interface AttendanceSummaryRow {
  student_id: string
  full_name: string
  grade_level: string
  present: number
  absent: number
  late: number
  total: number
  rate: number | null
}

export interface Exam {
  id: string
  organization_id: string
  group_id: string | null
  group_name: string | null
  title: string
  total_marks: number
  exam_date: string | null
  created_at: string
  updated_at: string
}

export interface ExamResult {
  id: string
  organization_id: string
  exam_id: string
  student_id: string
  student_name: string | null
  marks: number
  total_marks: number
  percentage: number | null
  exam_date: string | null
  created_at: string
  updated_at: string
}

export interface GradeSummaryExamRow {
  exam_id: string
  title: string
  exam_date: string | null
  total_marks: number
  marks: number
  percentage: number | null
}

export interface GradeSummaryRow {
  student_id: string
  full_name: string
  grade_level: string
  exams_taken: number
  total_marks: number
  total_obtained: number
  average_percentage: number | null
  exams: GradeSummaryExamRow[]
}

export type FeeStatus = 'unpaid' | 'partial' | 'paid'

export interface Fee {
  id: string
  organization_id: string
  student_id: string
  student_name: string | null
  amount: number // integer piasters
  currency: string
  due_date: string | null
  description: string | null
  status: FeeStatus
  paid: number // integer piasters
  balance: number // integer piasters
  created_at: string
  updated_at: string
}

export interface Payment {
  id: string
  organization_id: string
  fee_id: string
  student_id: string
  student_name: string | null
  amount: number // integer piasters (negative = reversal)
  currency: string
  method: string
  received_by: string
  received_at: string
  idempotency_key: string | null
  reversal_of: string | null
  created_at: string
  updated_at: string
}

export interface ArrearsRow {
  fee_id: string
  student_id: string
  student_name: string | null
  amount: number
  paid: number
  balance: number
  due_date: string | null
  days_overdue: number | null
  status: string
}

export interface Arrears {
  items: ArrearsRow[]
  total: number
  total_outstanding: number
  page: number
  per_page: number
}

export interface CollectionHistory {
  items: Payment[]
  total: number
  total_collected: number
  page: number
  per_page: number
}

/** Money helpers: the API uses integer piasters everywhere. */
export function piastersToEgp(piasters: number): number {
  return piasters / 100
}

export function formatEgp(piasters: number): string {
  return `${piastersToEgp(piasters).toLocaleString('en-EG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })} ج.م`
}

/** Phase 12: learning materials (videos) + signed watch URLs. */
export interface LearningMaterial {
  id: string
  organization_id: string
  group_id: string | null
  group_name: string | null
  title: string
  mime_type: string
  file_size_bytes: number
  duration_seconds: number | null
  created_by: string
  created_at: string
  updated_at: string
}

export interface WatchUrl {
  watch_url: string
  expires_in_seconds: number
  mime_type: string
  title: string
}

/** Resolve a backend-issued relative watch URL against the API origin. */
export function resolveWatchUrl(watchUrl: string, apiBase: string): string {
  try {
    return new URL(watchUrl, apiBase).toString()
  } catch {
    return watchUrl
  }
}

/** Phase 13: in-app notifications (server-created by domain events). */
export interface NotificationItem {
  id: string
  organization_id: string
  user_id: string
  type: string
  title: string
  body: string
  entity_type: string | null
  entity_id: string | null
  is_read: boolean
  read_at: string | null
  created_at: string
  updated_at: string
}

/** Phase 13: student report (GET /reports/students/{id}). */
export interface StudentReportFinance {
  total_fees: number
  total_paid: number
  total_outstanding: number
  fees: Fee[]
}

export interface StudentReport {
  student: Student
  groups: { id: string; name: string; grade_level: string }[]
  attendance: AttendanceSummaryRow
  grades: GradeSummaryRow
  recent_attendance: AttendanceRecord[]
  finance: StudentReportFinance | null
}

/** Phase 13: group report (GET /reports/groups/{id}). */
export interface GroupRosterRow {
  student_id: string
  full_name: string
  grade_level: string
  attendance_rate: number | null
  attendance_total: number
  present: number
  absent: number
  late: number
  exams_taken: number
  average_percentage: number | null
}

export interface GroupReport {
  group: Group
  roster: GroupRosterRow[]
  exams: Exam[]
  finance: { total_fees: number; total_paid: number; total_outstanding: number } | null
}

/** Phase 13: audit log row (GET /audit-logs). */
export interface AuditLogEntry {
  id: string
  organization_id: string | null
  actor_user_id: string | null
  action: string
  target_type: string | null
  target_id: string | null
  details: Record<string, unknown>
  created_at: string
}
