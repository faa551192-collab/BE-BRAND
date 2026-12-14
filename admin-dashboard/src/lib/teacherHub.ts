// Teacher Hub API (Phase 18) — types mirror the backend responses
// in backend/app/teacher.py exactly; money is integer piasters.
// Thin wrappers over lib/api.ts, same pattern as the other pages.

import { api, qs } from './api'
import type { Exam, Fee, Group, Student } from './types'

export type AssistantJob = 'attendance' | 'grades' | 'fees' | 'all'

export interface HubBusinessPerGroup {
  group_id: string
  name: string
  expected_piasters: number | null
  collected_piasters: number | null
  remaining_piasters: number | null
  paid_students: number
  unpaid_students: number
}

export interface HubTopUnpaid {
  student_id: string
  full_name: string | null
  code: string | null
  balance_piasters: number | null
  due_date: string | null
  days_overdue: number | null
}

export interface HubBusiness {
  expected_piasters: number | null
  collected_piasters: number | null
  remaining_piasters: number | null
  paid_students: number
  unpaid_students: number
  per_group: HubBusinessPerGroup[]
  top_unpaid: HubTopUnpaid[]
}

export interface HubSession {
  group_id: string
  name: string
  grade_level: string
  start_time: string | null
  end_time: string | null
  student_count: number
  recorded: boolean
}

export interface HubAlert {
  student_id: string
  full_name: string | null
  code: string | null
  balance_piasters?: number | null
  due_date?: string | null
  days_overdue?: number
  absences_30d?: number
}

export interface HubFollowUp {
  student_id: string
  full_name: string | null
  code: string | null
  group_name: string | null
  reason: 'absences_3_consecutive' | 'late_payment'
  detail: string
}

export interface HubPendingHomeworkItem {
  homework_id: string
  title: string
  group_name: string | null
  due_date: string | null
  ungraded_count: number
}

export interface HubWeekSummary {
  week_start: string
  week_end: string
  sessions: number
  attendance_rate_pct: number | null
  /** Null for assistants — they never see money. */
  collected_piasters: number | null | null
}

export interface HubAssistant {
  user_id: string
  email: string
  full_name: string
  assistant_job: AssistantJob | null
}

export interface HubOnboarding {
  steps: { key: string; done: boolean }[]
  completed: number
  total: number
  next_step: string | null
  is_complete: boolean
}

export interface TeacherHub {
  /** First-run checklist (backend-derived); absent on old payloads. */
  onboarding?: HubOnboarding
  /** Null for assistants — they never see money. */
  business: HubBusiness | null
  today_sessions: HubSession[]
  unscheduled_groups: HubSession[]
  alerts: {
    late_payers: HubAlert[]
    many_absences: HubAlert[]
  }
  needs_follow_up: HubFollowUp[]
  pending_homework: {
    count: number
    items: HubPendingHomeworkItem[]
  }
  week_summary: HubWeekSummary
  /** OWNER/ADMIN only; [] for everyone else. */
  assistants: HubAssistant[]
}

export interface StudentFileAttendance {
  present: number
  absent: number
  late: number
  total: number
  rate_pct: number | null
  recent: {
    session_date: string
    status: string
    group_name: string | null
  }[]
}

export interface StudentFileExam {
  exam_id: string
  title: string
  total_marks: number
  exam_date: string | null
  marks: number
}

export interface StudentFileHomework {
  homework_id: string
  title: string
  due_date: string | null
  /** Null when never submitted (state === 'missing'): the file lists
   *  assignments for the student's groups, not only submissions. */
  status: string | null
  grade: number | null
  total_marks: number
  feedback: string | null
  /** Gap wave: two-state mark + derived state + file count. */
  mark?: 'pass' | 'fail' | null
  state?: 'submitted_pending' | 'pass' | 'fail' | 'missing'
  file_count?: number
  file_available?: boolean
}

export interface StudentNote {
  id: string
  organization_id: string
  student_id: string
  teacher_user_id: string
  teacher_name: string | null
  note: string
  created_at: string
  updated_at: string
}

export interface StudentFile {
  student: Student
  groups: { id: string; name: string; grade_level: string }[]
  attendance: StudentFileAttendance
  exams: StudentFileExam[]
  fees: Fee[]
  homework: StudentFileHomework[]
  notes: StudentNote[]
}

export interface StudentInvite {
  id: string
  organization_id: string
  student_id: string | null
  group_id: string
  group_name: string | null
  token: string | null
  /** Relative path `/invite/<token>` — resolve against the site
   *  origin. Present ONLY in the create response: the backend
   *  stores just the token hash, so list/revoke return null. */
  url: string | null
  expires_at: string | null
  used_at: string | null
  revoked_at: string | null
  created_at: string
}

export interface PrintSheet {
  group: { id: string; name: string; grade_level: string }
  students: { student_id: string; full_name: string; code: string | null }[]
  session_dates: string[]
  attendance: Record<string, Record<string, string>>
  exams: {
    exam_id: string
    title: string
    total_marks: number
    exam_date: string | null
    marks: Record<string, number>
  }[]
}

export async function getHub(orgId: string): Promise<TeacherHub> {
  return api<TeacherHub>(`/teacher/hub${qs({ organization_id: orgId })}`)
}

export async function getStudentFile(
  orgId: string,
  studentId: string,
  // Phase 21B: raise the recent-attendance cap (default 30) — the
  // parent home asks for 200 so it shows the full history.
  attendanceLimit?: number,
): Promise<StudentFile> {
  return api<StudentFile>(
    `/teacher/students/${studentId}/file${qs({ organization_id: orgId, attendance_limit: attendanceLimit ?? null })}`,
  )
}

export async function createNote(
  orgId: string,
  studentId: string,
  note: string,
): Promise<StudentNote> {
  return api<StudentNote>(
    `/teacher/students/${studentId}/notes${qs({ organization_id: orgId })}`,
    { method: 'POST', body: { note } },
  )
}

export async function updateNote(
  orgId: string,
  noteId: string,
  note: string,
): Promise<StudentNote> {
  return api<StudentNote>(
    `/teacher/notes/${noteId}${qs({ organization_id: orgId })}`,
    { method: 'PATCH', body: { note } },
  )
}

export async function deleteNote(orgId: string, noteId: string): Promise<void> {
  await api(
    `/teacher/notes/${noteId}${qs({ organization_id: orgId })}`,
    { method: 'DELETE' },
  )
}

export async function createInvite(
  orgId: string,
  groupId: string,
  studentId?: string,
): Promise<StudentInvite> {
  return api<StudentInvite>(
    `/teacher/invites${qs({ organization_id: orgId })}`,
    {
      method: 'POST',
      body: { group_id: groupId, student_id: studentId ?? null },
    },
  )
}

export async function revokeInvite(
  orgId: string,
  inviteId: string,
): Promise<StudentInvite> {
  return api<StudentInvite>(
    `/teacher/invites/${inviteId}/revoke${qs({ organization_id: orgId })}`,
    { method: 'POST', body: {} },
  )
}

export async function duplicateGroup(
  orgId: string,
  groupId: string,
): Promise<Group> {
  return api<Group>(
    `/teacher/groups/${groupId}/duplicate${qs({ organization_id: orgId })}`,
    { method: 'POST', body: {} },
  )
}

export async function duplicateExam(
  orgId: string,
  examId: string,
): Promise<Exam> {
  return api<Exam>(
    `/teacher/exams/${examId}/duplicate${qs({ organization_id: orgId })}`,
    { method: 'POST', body: {} },
  )
}

export async function getPrintSheet(
  orgId: string,
  groupId: string,
): Promise<PrintSheet> {
  return api<PrintSheet>(
    `/teacher/groups/${groupId}/print-sheet${qs({ organization_id: orgId })}`,
  )
}
