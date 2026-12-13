// Phase 19 API — QR attendance, student transfer, exams two modes
// (Google Forms link + built-in MCQ). Thin wrappers over lib/api.ts,
// same pattern as lib/teacherHub.ts. All calls take the org id as a
// query param; tenant isolation is server-side.

import { api, qs } from './api'
import { deviceFingerprint } from './phase23b'
import type { AttendanceRecord } from './types'

export type ExamMode = 'manual' | 'forms' | 'mcq'

export interface McqQuestionInput {
  question_text: string
  options: string[]
  correct_option: number
}

export interface McqQuestion extends McqQuestionInput {
  id: string
  exam_id: string
  position: number
}

export interface StudentQr {
  student_id: string
  full_name: string
  code: string
  payload: string
  qr_svg: string
}

export interface ScanResult {
  record: AttendanceRecord
  student_id: string
  full_name: string
  code: string | null
  already_recorded: boolean
}

export interface TransferResult {
  student_id: string
  full_name: string
  code: string | null
  from_group_id: string
  to_group_id: string
  ended_at: string
  enrolled_at: string
}

export interface ExamQuestions {
  exam_id: string
  title: string
  questions: McqQuestion[]
}

export interface TakeQuestion {
  id: string
  exam_id: string
  position: number
  question_text: string
  options: string[]
}

export interface ExamTake {
  exam_id: string
  title: string
  total_marks: number
  group_id: string | null
  group_name: string | null
  questions: TakeQuestion[]
  submitted: boolean
  previous_answers: Record<string, number>
  marks: number | null
  percentage: number | null
  time_limit_minutes?: number | null
  deadline_at?: string | null
  attempt_status?: 'not_started' | 'active' | 'submitted' | 'expired'
  submitted_at?: string | null
}

export interface SubmitResult {
  exam_id: string
  student_id: string
  marks: number
  total_marks: number
  percentage: number
  correct_count: number
  total_questions: number
}

export async function getStudentQr(orgId: string, studentId: string): Promise<StudentQr> {
  return api<StudentQr>(`/students/${studentId}/qr${qs({ organization_id: orgId })}`)
}

export async function scanAttendance(
  orgId: string,
  groupId: string,
  qrPayload: string,
  sessionDate?: string,
): Promise<ScanResult> {
  return api<ScanResult>(`/attendance/scan${qs({ organization_id: orgId })}`, {
    method: 'POST',
    body: { group_id: groupId, qr_payload: qrPayload, session_date: sessionDate ?? null },
  })
}

export async function transferStudent(
  orgId: string,
  studentId: string,
  toGroupId: string,
  fromGroupId?: string,
): Promise<TransferResult> {
  return api<TransferResult>(
    `/students/${studentId}/transfer${qs({ organization_id: orgId })}`,
    {
      method: 'POST',
      body: { to_group_id: toGroupId, from_group_id: fromGroupId ?? null },
    },
  )
}

export async function getExamQuestions(orgId: string, examId: string): Promise<ExamQuestions> {
  return api<ExamQuestions>(`/exams/${examId}/questions${qs({ organization_id: orgId })}`)
}

export async function replaceExamQuestions(
  orgId: string,
  examId: string,
  questions: McqQuestionInput[],
): Promise<ExamQuestions> {
  return api<ExamQuestions>(`/exams/${examId}/questions${qs({ organization_id: orgId })}`, {
    method: 'PUT',
    body: { questions },
  })
}

export async function getExamTake(orgId: string, examId: string): Promise<ExamTake> {
  return api<ExamTake>(`/exams/${examId}/take${qs({ organization_id: orgId })}`)
}

export async function submitExam(
  orgId: string,
  examId: string,
  answers: { question_id: string; selected_option: number }[],
): Promise<SubmitResult> {
  return api<SubmitResult>(`/exams/${examId}/submit${qs({ organization_id: orgId })}`, {
    method: 'POST',
    // Phase 23B (§23.7): hashed server-side, same-device FLAGS only.
    body: { answers, device_fingerprint: deviceFingerprint() },
  })
}

// --- Pure helpers (unit-tested, no network / no camera) ------------------

/** A blank MCQ question the editor starts from. */
export function blankQuestion(): McqQuestionInput {
  return { question_text: '', options: ['', ''], correct_option: 0 }
}

export type McqValidationError =
  | { kind: 'no_questions' }
  | { kind: 'empty_text'; index: number }
  | { kind: 'too_few_options'; index: number }
  | { kind: 'empty_option'; index: number }
  | { kind: 'no_correct'; index: number }

/**
 * Validate an MCQ question list exactly the way the backend does
 * (2–6 options, non-empty text/options, a correct answer in range).
 * Returns the first problem, or null when the list is submittable.
 */
export function validateMcqQuestions(
  questions: McqQuestionInput[],
): McqValidationError | null {
  if (questions.length === 0) return { kind: 'no_questions' }
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i]
    if (!q.question_text.trim()) return { kind: 'empty_text', index: i }
    if (q.options.length < 2) return { kind: 'too_few_options', index: i }
    if (q.options.some((o) => !o.trim())) return { kind: 'empty_option', index: i }
    if (q.correct_option < 0 || q.correct_option >= q.options.length)
      return { kind: 'no_correct', index: i }
  }
  return null
}

/** Google Forms links only — mirrors the backend's _FORMS_HOSTS
 * exactly (core.py): docs.google.com/forms/…, forms.gle/… (the short
 * share link Google actually gives teachers) or forms.google.com/….
 * The old check rejected forms.gle, so pasting the real share link
 * silently blocked exam creation in the UI while the API accepted it. */
export function isFormsUrl(url: string): boolean {
  try {
    const u = new URL(url.trim())
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false
    if (u.hostname === 'docs.google.com') return u.pathname.startsWith('/forms/')
    return u.hostname === 'forms.gle' || u.hostname === 'forms.google.com'
  } catch {
    return false
  }
}

/**
 * The scanner fires the same payload many times while the card stays
 * in frame. Ignore a repeat of the same payload within `windowMs`
 * (default 2.5s) so one scan records once; a different payload — the
 * next student — always goes through.
 */
export function shouldIgnoreScan(
  last: { payload: string; at: number } | null,
  payload: string,
  now: number,
  windowMs = 2500,
): boolean {
  return last !== null && last.payload === payload && now - last.at < windowMs
}

/** Build the submit body from the student's per-question answers. */
export function buildSubmitAnswers(
  answers: Record<string, number>,
): { question_id: string; selected_option: number }[] {
  return Object.entries(answers).map(([question_id, selected_option]) => ({
    question_id,
    selected_option,
  }))
}

/** True when every question in the take has an answer selected. */
export function allQuestionsAnswered(
  take: ExamTake,
  answers: Record<string, number>,
): boolean {
  return take.questions.every((q) => answers[q.id] !== undefined)
}
