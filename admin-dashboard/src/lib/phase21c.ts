// Phase 21C API — student ideas: revision quizzes (AI drafts),
// speaking tasks, leaderboard. Thin wrappers over lib/api.ts, same
// pattern as lib/phase19.ts. All calls take the org id as a query
// param; tenant isolation is server-side.
//
// Revision quizzes reuse the Phase 19 exam flow: a revision quiz IS
// an exam row with kind='revision' (see lib/types.ts Exam.kind) —
// no second MCQ builder exists. The AI draft below is only the
// lesson-text → draft → hand-edit → publish pipeline; generation
// itself returns an honest 501 until the owner connects an LLM
// provider key, and nothing is ever auto-published.

import { api, ApiError, qs } from './api'
import type { McqQuestionInput } from './phase19'
import type { Exam, Page } from './types'

export type DraftStatus = 'draft' | 'awaiting_generation' | 'ready' | 'published'

export interface DraftQuestion extends McqQuestionInput {
  id: string
  draft_id: string
  position: number
}

export interface RevisionDraft {
  id: string
  organization_id: string
  group_id: string | null
  group_name: string | null
  title: string
  lesson_text: string
  status: DraftStatus
  total_marks: number
  published_exam_id: string | null
  question_count: number
  created_by: string
  created_at: string
  updated_at: string
}

export interface RevisionDraftDetail extends RevisionDraft {
  questions: DraftQuestion[]
}

export interface SpeakingTask {
  id: string
  organization_id: string
  group_id: string
  group_name: string | null
  title: string
  instructions: string | null
  time_limit_minutes: number | null
  is_active: boolean
  created_by: string
  created_at: string
  updated_at: string
}

export interface SpeakingSubmission {
  id: string
  organization_id: string
  speaking_task_id: string
  task_title: string | null
  student_id: string
  student_name: string | null
  content: string
  status: 'submitted' | 'reviewed'
  feedback: string | null
  reviewed_by: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
}

export interface LeaderboardEntry {
  rank: number
  student_id: string
  full_name: string
  points: number
  attendance_points: number
  homework_points: number
  exam_points: number
  speaking_points: number
}

export interface Leaderboard {
  organization_id: string
  group_id: string | null
  group_name: string | null
  days: number
  visible: boolean
  top_only: boolean
  entries: LeaderboardEntry[]
  me: { student_id: string; points: number; rank: number | null } | null
}

export interface LeaderboardSettings {
  organization_id: string
  leaderboard_visible: boolean
  leaderboard_top_only: boolean
}

// --- pure helpers (Vitest, no rendering) ----------------------------------

/** A revision quiz is an exam row with kind='revision'. */
export function isRevisionQuiz(exam: Pick<Exam, 'kind'>): boolean {
  return exam.kind === 'revision'
}

export function revisionQuizzes(exams: Exam[]): Exam[] {
  return exams.filter(isRevisionQuiz)
}

export function regularExams(exams: Exam[]): Exam[] {
  return exams.filter((e) => !isRevisionQuiz(e))
}

/** How many rows a student may ever see: top 3, or 10 when the
 *  teacher turns the top-3-only toggle off. Never a full ranking. */
export function leaderboardTopN(settings: LeaderboardSettings | null): number {
  if (!settings) return 3
  return settings.leaderboard_top_only ? 3 : 10
}

/** True when the error is the honest "no LLM provider key" 501 from
 *  the AI-generate endpoint — the UI shows the server's message,
 *  never faked questions. */
export function isAiUnavailableError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 501 && err.code === 'ai_generation_unavailable'
}

// --- revision-quiz drafts ---------------------------------------------------

export async function createDraft(
  orgId: string,
  payload: { group_id: string | null; title: string; lesson_text: string; total_marks: number },
): Promise<RevisionDraft> {
  return api<RevisionDraft>(`/revision-quizzes${qs({ organization_id: orgId })}`, {
    method: 'POST',
    body: payload,
  })
}

export async function listDrafts(orgId: string, groupId?: string, page = 1): Promise<Page<RevisionDraft>> {
  return api<Page<RevisionDraft>>(
    `/revision-quizzes${qs({ organization_id: orgId, group_id: groupId || undefined, page, per_page: 20 })}`,
  )
}

export async function getDraft(orgId: string, draftId: string): Promise<RevisionDraftDetail> {
  return api<RevisionDraftDetail>(
    `/revision-quizzes/${draftId}${qs({ organization_id: orgId })}`,
  )
}

export async function generateDraft(orgId: string, draftId: string): Promise<RevisionDraft> {
  return api<RevisionDraft>(
    `/revision-quizzes/${draftId}/generate${qs({ organization_id: orgId })}`,
    { method: 'POST' },
  )
}

export async function replaceDraftQuestions(
  orgId: string,
  draftId: string,
  questions: McqQuestionInput[],
): Promise<RevisionDraftDetail> {
  return api<RevisionDraftDetail>(
    `/revision-quizzes/${draftId}/questions${qs({ organization_id: orgId })}`,
    { method: 'PUT', body: { questions } },
  )
}

export async function publishDraft(orgId: string, draftId: string): Promise<Exam> {
  return api<Exam>(`/revision-quizzes/${draftId}/publish${qs({ organization_id: orgId })}`, {
    method: 'POST',
  })
}

export async function deleteDraft(orgId: string, draftId: string): Promise<void> {
  await api(`/revision-quizzes/${draftId}${qs({ organization_id: orgId })}`, {
    method: 'DELETE',
  })
}

// --- speaking tasks ---------------------------------------------------------

export async function createSpeakingTask(
  orgId: string,
  payload: { group_id: string; title: string; instructions: string | null; time_limit_minutes: number | null },
): Promise<SpeakingTask> {
  return api<SpeakingTask>(`/speaking-tasks${qs({ organization_id: orgId })}`, {
    method: 'POST',
    body: payload,
  })
}

export async function listSpeakingTasks(
  orgId: string,
  opts?: { group_id?: string; active_only?: boolean; page?: number },
): Promise<Page<SpeakingTask>> {
  return api<Page<SpeakingTask>>(
    `/speaking-tasks${qs({
      organization_id: orgId,
      group_id: opts?.group_id || undefined,
      active_only: opts?.active_only || undefined,
      page: opts?.page ?? 1,
      per_page: 20,
    })}`,
  )
}

export async function submitSpeaking(
  orgId: string,
  taskId: string,
  content: string,
): Promise<SpeakingSubmission> {
  return api<SpeakingSubmission>(
    `/speaking-tasks/${taskId}/submissions${qs({ organization_id: orgId })}`,
    { method: 'POST', body: { content } },
  )
}

export async function listSpeakingSubmissions(
  orgId: string,
  taskId: string,
  page = 1,
): Promise<Page<SpeakingSubmission>> {
  return api<Page<SpeakingSubmission>>(
    `/speaking-tasks/${taskId}/submissions${qs({ organization_id: orgId, page, per_page: 20 })}`,
  )
}

export async function reviewSpeakingSubmission(
  orgId: string,
  taskId: string,
  studentId: string,
  feedback: string | null,
): Promise<SpeakingSubmission> {
  return api<SpeakingSubmission>(
    `/speaking-tasks/${taskId}/submissions/${studentId}${qs({ organization_id: orgId })}`,
    { method: 'PATCH', body: { feedback } },
  )
}

// --- leaderboard ------------------------------------------------------------

export async function getLeaderboard(
  orgId: string,
  opts?: { group_id?: string; days?: number },
): Promise<Leaderboard> {
  return api<Leaderboard>(
    `/leaderboard${qs({
      organization_id: orgId,
      group_id: opts?.group_id || undefined,
      days: opts?.days ?? undefined,
    })}`,
  )
}

export async function getLeaderboardSettings(orgId: string): Promise<LeaderboardSettings> {
  return api<LeaderboardSettings>(`/leaderboard/settings${qs({ organization_id: orgId })}`)
}

export async function updateLeaderboardSettings(
  orgId: string,
  payload: { leaderboard_visible?: boolean; leaderboard_top_only?: boolean },
): Promise<LeaderboardSettings> {
  return api<LeaderboardSettings>(`/leaderboard/settings${qs({ organization_id: orgId })}`, {
    method: 'PATCH',
    body: payload,
  })
}
