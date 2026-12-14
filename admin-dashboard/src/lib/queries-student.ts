/**
 * React Query hooks for the student/parent/public slice (internals
 * wave, group D): StudentHome, ParentHome, Revision, SmartTools,
 * WatchLesson, Notifications, Profile, Login, InviteRegister,
 * OrgLanding + Layout / ChangePasswordForm / GapQuickWins.
 *
 * Same pattern as lib/queries.ts (Dashboard reference): per-resource
 * hooks, org-scoped keys, `api()` stays the fetcher (auth + silent
 * refresh + CSRF unchanged), optional sections degrade to
 * null/empty inside the queryFn so one broken endpoint never blanks
 * a whole page. Endpoints/params mirror exactly what the pages
 * called by hand before, so behaviour is preserved — including
 * parent scoping (the backend only returns linked children; these
 * hooks add no client-side widening) and the student cinema pages
 * reading only their own record.
 *
 * The shared `queryClient` singleton is passed explicitly: App.tsx
 * provides that same instance, and Layout/GapQuickWins are also
 * rendered directly in tests without a provider — explicit client
 * keeps one cache either way instead of crashing outside App.
 */
import { useMutation, useQuery } from '@tanstack/react-query'
import { API_URL, api, fetchAllPages, qs } from './api'
import { queryClient } from './queryClient'
import {
  createDraft,
  createSpeakingTask,
  deleteDraft,
  generateDraft,
  getDraft,
  getLeaderboard,
  getLeaderboardSettings,
  listDrafts,
  listSpeakingSubmissions,
  listSpeakingTasks,
  publishDraft,
  replaceDraftQuestions,
  reviewSpeakingSubmission,
  submitSpeaking,
  updateLeaderboardSettings,
  type Leaderboard,
  type SpeakingSubmission,
} from './phase21c'
import type { McqQuestionInput } from './phase19'
import {
  createScheduledMessage,
  downloadOrgExport,
  importContacts,
  listScheduledMessages,
  previewContacts,
  scheduledMessageAction,
  type ContactRow,
} from './phase23b'
import { fetchCalendar, type CalendarEvent } from './phase23a'
import { getStudentFile, type StudentFile } from './teacherHub'
import {
  fetchLoginIdentity,
  fetchPublicOrg,
  type LoginIdentity,
  type PublicOrg,
} from './whiteLabel'
import type { QueuedAttendance } from './offlineQueue'
import {
  resolveWatchUrl,
  type AttendanceRecord,
  type CollectionHistory,
  type Exam,
  type ExamResult,
  type Fee,
  type GradeSummaryRow,
  type Group,
  type Guardian,
  type Homework,
  type HomeworkSubmission,
  type LearningMaterial,
  type Member,
  type NotificationItem,
  type Organization,
  type Page,
  type Student,
  type WatchProgress,
  type WatchUrl,
} from './types'

export const studentKeys = {
  org: (orgId: string | undefined) => ['organization', orgId] as const,
  meStudent: (orgId: string | undefined) => ['me-student', orgId] as const,
  studentHome: (orgId: string | undefined) =>
    ['student-home', orgId] as const,
  parentHome: (orgId: string | undefined) => ['parent-home', orgId] as const,
  revision: (orgId: string | undefined) => ['revision', orgId] as const,
  smart: (orgId: string | undefined) => ['smart-tools', orgId] as const,
  watch: (orgId: string | undefined, materialId: string | undefined) =>
    ['watch-lesson', orgId, materialId] as const,
  notifications: (orgId: string | undefined) =>
    ['notifications', orgId] as const,
  // Bell keys live OUTSIDE the page family: lib/queries
  // useMarkAllRead optimistically rewrites every ['notifications',
  // org] cache entry as a Page — a count/array entry there breaks it.
  bell: (orgId: string | undefined) => ['notifications-bell', orgId] as const,
}

function invalidate(key: readonly unknown[]) {
  return queryClient.invalidateQueries({ queryKey: key })
}

// --- shared: organization / groups -------------------------------------------

/** Org row (name/phone for WhatsApp links). Optional everywhere it is
 *  used: failure degrades to null, the page still renders. */
export function useOrganization(orgId: string | undefined) {
  return useQuery(
    {
      queryKey: studentKeys.org(orgId),
      queryFn: () =>
        api<Organization>(`/organizations/${orgId}`).catch(() => null),
      enabled: !!orgId,
    },
    queryClient,
  )
}

/** The orgs a user belongs to (Layout org switcher). One failing org
 *  is skipped and reported via `failed`, exactly like the hand loop. */
export function useMyOrganizations(orgIds: string[]) {
  return useQuery(
    {
      queryKey: ['my-organizations', orgIds],
      queryFn: async () => {
        // Perf pass: fetch memberships in parallel (was a sequential
        // waterfall — N orgs = N round trips before the switcher
        // appeared). Order and the `failed` flag are preserved.
        const results = await Promise.all(
          orgIds.map((id) =>
            api<Organization>(`/organizations/${id}`).then(
              (org) => ({ org, failed: false }),
              () => ({ org: null, failed: true }),
            ),
          ),
        )
        return {
          orgs: results.flatMap((r) => (r.org ? [r.org] : [])),
          failed: results.some((r) => r.failed),
        }
      },
      enabled: orgIds.length > 0,
      // Org names/settings change rarely; the switcher does not
      // need a refetch on every page revisit.
      staleTime: 60_000,
    },
    queryClient,
  )
}

/** ALL groups — Revision/SmartTools pickers and the
 *  student's own groups. `degrade` mirrors pages that showed an
 *  empty picker instead of an error (SmartTools). */
export function useOrgGroups(
  orgId: string | undefined,
  opts: { degrade?: boolean } = {},
) {
  return useQuery(
    {
      queryKey: ['groups', orgId, 'picker-all'],
      queryFn: async () => {
        const fetchAll = () =>
          fetchAllPages<Group>((page) =>
            api<Page<Group>>(
              `/groups${qs({ organization_id: orgId, page, per_page: 50 })}`,
            ),
          )
        return opts.degrade ? fetchAll().catch(() => []) : fetchAll()
      },
      enabled: !!orgId,
    },
    queryClient,
  )
}

// --- StudentHome ---------------------------------------------------------------

/** My linked student record. A 404 is meaningful (not linked yet),
 *  so it is NOT swallowed and NOT retried — the page branches on it. */
export function useMyStudent(orgId: string | undefined) {
  return useQuery(
    {
      queryKey: studentKeys.meStudent(orgId),
      queryFn: () =>
        api<Student>(`/me/student${qs({ organization_id: orgId })}`),
      enabled: !!orgId,
      retry: false,
    },
    queryClient,
  )
}

function useStudentSection<T>(
  orgId: string | undefined,
  studentId: string | undefined,
  section: string,
  queryFn: () => Promise<T>,
  enabled = true,
) {
  return useQuery(
    {
      queryKey: [...studentKeys.studentHome(orgId), section, studentId ?? null],
      queryFn,
      enabled: !!orgId && enabled,
    },
    queryClient,
  )
}

export function useMyAttendance(orgId: string | undefined) {
  // Full history, not first 50: a term has more sessions than that.
  return useStudentSection(orgId, undefined, 'attendance', () =>
    fetchAllPages<AttendanceRecord>((page) =>
      api<Page<AttendanceRecord>>(
        `/attendance${qs({ organization_id: orgId, page, per_page: 50 })}`,
      ),
    ),
  )
}

export function useMyResults(
  orgId: string | undefined,
  studentId: string | undefined,
) {
  return useStudentSection(
    orgId,
    studentId,
    'results',
    () =>
      api<Page<ExamResult>>(
        `/students/${studentId}/results${qs({ organization_id: orgId, per_page: 5 })}`,
      ).then((p) => p.items),
    !!studentId,
  )
}

/** My average from the grade-summary row (null when no grades yet). */
export function useMyAverage(
  orgId: string | undefined,
  studentId: string | undefined,
) {
  return useStudentSection(
    orgId,
    studentId,
    'average',
    async () => {
      const sum = await api<Page<GradeSummaryRow>>(
        `/exams/summary${qs({ organization_id: orgId, per_page: 1 })}`,
      )
      return (
        sum.items.find((s) => s.student_id === studentId)
          ?.average_percentage ?? null
      )
    },
    !!studentId,
  )
}

export function useMyAttendanceRate(orgId: string | undefined) {
  return useStudentSection(orgId, undefined, 'attendance-rate', async () => {
    const summary = await api<Page<{ rate: number | null }>>(
      `/attendance/summary${qs({ organization_id: orgId, per_page: 1 })}`,
    )
    return summary.items[0]?.rate ?? null
  })
}

export function useMyLessons(orgId: string | undefined) {
  // ALL lessons: capping at 20 hid older lessons mid-term.
  return useStudentSection(orgId, undefined, 'lessons', () =>
    fetchAllPages<LearningMaterial>((page) =>
      api<Page<LearningMaterial>>(
        `/learning-materials${qs({ organization_id: orgId, page, per_page: 50 })}`,
      ),
    ),
  )
}

export function useMyFees(
  orgId: string | undefined,
  studentId: string | undefined,
) {
  return useStudentSection(
    orgId,
    studentId,
    'fees',
    () =>
      fetchAllPages<Fee>((page) =>
        api<Page<Fee>>(
          `/fees${qs({ organization_id: orgId, student_id: studentId, page, per_page: 50 })}`,
        ),
      ),
    !!studentId,
  )
}

export function useMyPayments(
  orgId: string | undefined,
  studentId: string | undefined,
) {
  return useStudentSection(
    orgId,
    studentId,
    'payments',
    () =>
      fetchAllPages((page) =>
        api<CollectionHistory>(
          `/finance/collection-history${qs({ organization_id: orgId, student_id: studentId, page, per_page: 50 })}`,
        ),
      ),
    !!studentId,
  )
}

export interface MyHomework {
  homework: Homework[]
  submissions: Record<string, HomeworkSubmission>
}

/** My homework + my submission per homework. Degrades to an empty
 *  section on failure (never an error page for the whole home). */
export function useMyHomework(orgId: string | undefined) {
  return useStudentSection(orgId, undefined, 'homework', async (): Promise<MyHomework> => {
    try {
      const hwItems = await fetchAllPages<Homework>((page) =>
        api<Page<Homework>>(
          `/homework${qs({ organization_id: orgId, page, per_page: 50 })}`,
        ),
      )
      const hwPage = { items: hwItems }
      // Parallel, not sequential: serial round-trips on a
      // low-end phone was the student-home bottleneck.
      const entries = await Promise.all(
        hwPage.items.map(async (hw) => {
          try {
            const data = await api<Page<HomeworkSubmission>>(
              `/homework/${hw.id}/submissions${qs({ organization_id: orgId, per_page: 1 })}`,
            )
            return data.items.length > 0 ? ([hw.id, data.items[0]] as const) : null
          } catch {
            return null // One failed homework must not hide the rest.
          }
        }),
      )
      const submissions: Record<string, HomeworkSubmission> = Object.fromEntries(
        entries.filter((e) => e !== null),
      )
      return { homework: hwPage.items, submissions }
    } catch {
      return { homework: [], submissions: {} }
    }
  })
}

/** My exams (revision quizzes + regular). Degrades to empty. */
export function useMyExams(orgId: string | undefined) {
  return useStudentSection(orgId, undefined, 'exams', () =>
    fetchAllPages<Exam>((page) =>
      api<Page<Exam>>(
        `/exams${qs({ organization_id: orgId, page, per_page: 50 })}`,
      ),
    ).catch(() => [] as Exam[]),
  )
}

export interface MySpeaking {
  tasks: Awaited<ReturnType<typeof listSpeakingTasks>>['items']
  submissions: Record<string, SpeakingSubmission>
}

/** My active speaking tasks + my submission per task. Degrades empty. */
export function useMySpeaking(orgId: string | undefined) {
  return useStudentSection(orgId, undefined, 'speaking', async (): Promise<MySpeaking> => {
    try {
      const taskPage = await listSpeakingTasks(orgId as string, {
        active_only: true,
      })
      const entries = await Promise.all(
        taskPage.items.map(async (task) => {
          try {
            const data = await listSpeakingSubmissions(orgId as string, task.id)
            return data.items.length > 0 ? ([task.id, data.items[0]] as const) : null
          } catch {
            return null // One failed task must not hide the rest.
          }
        }),
      )
      const submissions: Record<string, SpeakingSubmission> = Object.fromEntries(
        entries.filter((e) => e !== null),
      )
      return { tasks: taskPage.items, submissions }
    } catch {
      return { tasks: [], submissions: {} }
    }
  })
}

/** Leaderboard (top 3 + my points). Hidden board (403) -> null. */
export function useMyLeaderboard(orgId: string | undefined) {
  return useStudentSection(orgId, undefined, 'leaderboard', () =>
    getLeaderboard(orgId as string).catch(() => null as Leaderboard | null),
  )
}

export function useSubmitHomework(orgId: string | undefined) {
  return useMutation(
    {
      mutationFn: (input: { homeworkId: string; content: string }) =>
        api<HomeworkSubmission>(
          `/homework/${input.homeworkId}/submissions${qs({ organization_id: orgId })}`,
          { method: 'POST', body: { content: input.content } },
        ),
      onSuccess: (sub, input) => {
        // Patch the cached section in place: the graded/pending chip
        // flips instantly without re-downloading the whole home.
        queryClient.setQueryData<MyHomework>(
          [...studentKeys.studentHome(orgId), 'homework', null],
          (old) =>
            old
              ? {
                  ...old,
                  submissions: { ...old.submissions, [input.homeworkId]: sub },
                }
              : old,
        )
      },
    },
    queryClient,
  )
}

export function useSubmitSpeaking(orgId: string | undefined) {
  return useMutation(
    {
      mutationFn: (input: { taskId: string; content: string }) =>
        submitSpeaking(orgId as string, input.taskId, input.content),
      onSuccess: (sub, input) => {
        queryClient.setQueryData<MySpeaking>(
          [...studentKeys.studentHome(orgId), 'speaking', null],
          (old) =>
            old
              ? {
                  ...old,
                  submissions: { ...old.submissions, [input.taskId]: sub },
                }
              : old,
        )
      },
    },
    queryClient,
  )
}

/** Refresh the whole student home (after taking an exam). */
export function useRefreshStudentHome(orgId: string | undefined) {
  return () => invalidate(studentKeys.studentHome(orgId))
}

// --- ParentHome ----------------------------------------------------------------

/** Only the parent's linked children (backend guardian_links scope). */
export function useMyChildren(orgId: string | undefined) {
  return useQuery(
    {
      queryKey: [...studentKeys.parentHome(orgId), 'children'],
      queryFn: () =>
        api<Student[]>(`/me/children${qs({ organization_id: orgId })}`),
      enabled: !!orgId,
    },
    queryClient,
  )
}

export interface ChildFile {
  student: Student
  file: StudentFile
}

/** Full history file per linked child (attendance_limit=50). */
export function useChildrenFiles(
  orgId: string | undefined,
  children: Student[] | undefined,
) {
  return useQuery(
    {
      queryKey: [
        ...studentKeys.parentHome(orgId),
        'files',
        (children ?? []).map((c) => c.id),
      ],
      queryFn: async (): Promise<ChildFile[]> =>
        Promise.all(
          (children ?? []).map(async (student) => ({
            student,
            file: await getStudentFile(orgId as string, student.id, 50),
          })),
        ),
      enabled: !!orgId && !!children,
    },
    queryClient,
  )
}

export interface ChildHomeworkRow {
  hw: Homework
  sub: HomeworkSubmission | null
}

/** One child's homework rows; enabled only once the card expands
 *  (lazy, as before). Backend scopes submissions to linked children. */
export function useChildHomework(
  orgId: string | undefined,
  childId: string | undefined,
  enabled: boolean,
) {
  return useQuery(
    {
      queryKey: [...studentKeys.parentHome(orgId), 'homework', childId],
      queryFn: async (): Promise<ChildHomeworkRow[]> => {
        try {
          const hwItems = await fetchAllPages<Homework>((page) =>
            api<Page<Homework>>(
              `/homework${qs({ organization_id: orgId, page, per_page: 50 })}`,
            ),
          )
          const hwPage = { items: hwItems }
          return Promise.all(
            hwPage.items.map(async (hw): Promise<ChildHomeworkRow> => {
              try {
                const subs = await api<Page<HomeworkSubmission>>(
                  `/homework/${hw.id}/submissions${qs({ organization_id: orgId, per_page: 50 })}`,
                )
                return {
                  hw,
                  sub: subs.items.find((s) => s.student_id === childId) ?? null,
                }
              } catch {
                return { hw, sub: null }
              }
            }),
          )
        } catch {
          return []
        }
      },
      enabled: !!orgId && !!childId && enabled,
    },
    queryClient,
  )
}

/** Next upcoming session across this + next month (best-effort). */
export function useNextSessionEvent(orgId: string | undefined) {
  return useQuery(
    {
      queryKey: [...studentKeys.parentHome(orgId), 'next-session'],
      queryFn: async (): Promise<CalendarEvent | null> => {
        try {
          const now = new Date()
          const months = [0, 1].map((add) => {
            const d = new Date(now.getFullYear(), now.getMonth() + add, 1)
            return fetchCalendar(orgId as string, d.getFullYear(), d.getMonth() + 1)
          })
          const settled = await Promise.allSettled(months)
          const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
          const upcoming = settled
            .flatMap((r) => (r.status === 'fulfilled' ? r.value.events : []))
            .filter((e) => e.type === 'session' && e.date >= todayIso)
            .sort((a, b) => a.date.localeCompare(b.date))
          return upcoming[0] ?? null
        } catch {
          return null
        }
      },
      enabled: !!orgId,
    },
    queryClient,
  )
}

// --- Revision studio -------------------------------------------------------------

export function useRevisionDraftsList(orgId: string | undefined, page = 1) {
  return useQuery(
    {
      queryKey: [...studentKeys.revision(orgId), 'drafts', page],
      queryFn: () => listDrafts(orgId as string, undefined, page),
      enabled: !!orgId,
    },
    queryClient,
  )
}

export function useSpeakingTasksList(orgId: string | undefined, page = 1) {
  return useQuery(
    {
      queryKey: [...studentKeys.revision(orgId), 'speaking-tasks', page],
      queryFn: () => listSpeakingTasks(orgId as string, { page }),
      enabled: !!orgId,
    },
    queryClient,
  )
}

export function useLeaderboardSettingsQuery(orgId: string | undefined) {
  return useQuery(
    {
      queryKey: [...studentKeys.revision(orgId), 'leaderboard-settings'],
      queryFn: () => getLeaderboardSettings(orgId as string),
      enabled: !!orgId,
    },
    queryClient,
  )
}

export function useLeaderboardPreview(orgId: string | undefined) {
  return useQuery(
    {
      queryKey: [...studentKeys.revision(orgId), 'leaderboard'],
      queryFn: () =>
        getLeaderboard(orgId as string).catch(
          () => null as Leaderboard | null,
        ),
      enabled: !!orgId,
    },
    queryClient,
  )
}

/** Submissions for the opened speaking task (lazy per task). */
export function useSpeakingSubmissions(
  orgId: string | undefined,
  taskId: string | null,
  page = 1,
) {
  return useQuery(
    {
      queryKey: [...studentKeys.revision(orgId), 'submissions', taskId, page],
      queryFn: () =>
        listSpeakingSubmissions(orgId as string, taskId as string, page)
          .catch(() => ({ items: [] as SpeakingSubmission[], total: 0, page, per_page: 20 })),
      enabled: !!orgId && !!taskId,
    },
    queryClient,
  )
}

function useRevisionMutation<TInput, TOut>(
  orgId: string | undefined,
  mutationFn: (input: TInput) => Promise<TOut>,
  invalidateSections: string[] = ['drafts'],
) {
  return useMutation(
    {
      mutationFn,
      onSuccess: () =>
        Promise.all(
          invalidateSections.map((s) =>
            invalidate([...studentKeys.revision(orgId), s]),
          ),
        ),
    },
    queryClient,
  )
}

export function useCreateDraft(orgId: string | undefined) {
  return useRevisionMutation(orgId, (input: {
    group_id: string | null
    title: string
    lesson_text: string
    total_marks: number
  }) => createDraft(orgId as string, input))
}

export function useGenerateDraft(orgId: string | undefined) {
  // Even the honest-501 path refreshed the drafts list before.
  return useMutation(
    {
      mutationFn: (draftId: string) => generateDraft(orgId as string, draftId),
      onSettled: () =>
        invalidate([...studentKeys.revision(orgId), 'drafts']),
    },
    queryClient,
  )
}

export function useDraftDetail(orgId: string | undefined) {
  return useMutation(
    { mutationFn: (draftId: string) => getDraft(orgId as string, draftId) },
    queryClient,
  )
}

export function useReplaceDraftQuestions(orgId: string | undefined) {
  return useRevisionMutation(orgId, (input: {
    draftId: string
    questions: McqQuestionInput[]
  }) => replaceDraftQuestions(orgId as string, input.draftId, input.questions))
}

export function usePublishDraft(orgId: string | undefined) {
  return useRevisionMutation(orgId, (draftId: string) =>
    publishDraft(orgId as string, draftId),
  )
}

export function useDeleteDraft(orgId: string | undefined) {
  return useRevisionMutation(orgId, (draftId: string) =>
    deleteDraft(orgId as string, draftId),
  )
}

export function useCreateSpeakingTask(orgId: string | undefined) {
  return useRevisionMutation(
    orgId,
    (input: {
      group_id: string
      title: string
      instructions: string | null
      time_limit_minutes: number | null
    }) => createSpeakingTask(orgId as string, input),
    ['speaking-tasks'],
  )
}

export function useReviewSpeaking(orgId: string | undefined) {
  return useRevisionMutation(
    orgId,
    (input: { taskId: string; studentId: string; feedback: string | null }) =>
      reviewSpeakingSubmission(
        orgId as string,
        input.taskId,
        input.studentId,
        input.feedback,
      ),
    ['submissions'],
  )
}

export function useUpdateLeaderboardSettings(orgId: string | undefined) {
  return useMutation(
    {
      mutationFn: (patch: {
        leaderboard_visible?: boolean
        leaderboard_top_only?: boolean
      }) => updateLeaderboardSettings(orgId as string, patch),
      onSuccess: (next) => {
        // Checkbox is controlled by the query — write the server's
        // answer straight into cache so it never flickers back.
        queryClient.setQueryData(
          [...studentKeys.revision(orgId), 'leaderboard-settings'],
          next,
        )
        return invalidate([...studentKeys.revision(orgId), 'leaderboard'])
      },
    },
    queryClient,
  )
}

// --- SmartTools ------------------------------------------------------------------

export function useScheduledMessages(orgId: string | undefined) {
  return useQuery(
    {
      queryKey: [...studentKeys.smart(orgId), 'scheduled-messages'],
      queryFn: () => listScheduledMessages(orgId as string),
      enabled: !!orgId,
    },
    queryClient,
  )
}

export function usePreviewContacts(orgId: string | undefined) {
  return useMutation(
    {
      mutationFn: (input: { rows: ContactRow[]; grade: string }) =>
        previewContacts(orgId as string, input.rows, input.grade),
    },
    queryClient,
  )
}

export function useImportContacts(orgId: string | undefined) {
  return useMutation(
    {
      mutationFn: (input: {
        rows: ContactRow[]
        grade: string
        groupId: string | null
      }) => importContacts(orgId as string, input.rows, input.grade, input.groupId),
      onSuccess: () => invalidate(['students', orgId]),
    },
    queryClient,
  )
}

export function useCreateScheduledMessage(orgId: string | undefined) {
  return useMutation(
    {
      mutationFn: (input: Parameters<typeof createScheduledMessage>[1]) =>
        createScheduledMessage(orgId as string, input),
      onSuccess: () =>
        invalidate([...studentKeys.smart(orgId), 'scheduled-messages']),
    },
    queryClient,
  )
}

export function useScheduledMessageAction(orgId: string | undefined) {
  return useMutation(
    {
      mutationFn: (input: { id: string; action: 'cancel' | 'mark-sent' }) =>
        scheduledMessageAction(orgId as string, input.id, input.action),
      onSuccess: () =>
        invalidate([...studentKeys.smart(orgId), 'scheduled-messages']),
    },
    queryClient,
  )
}

export function useDownloadOrgExport(orgId: string | undefined) {
  return useMutation(
    { mutationFn: () => downloadOrgExport(orgId as string) },
    queryClient,
  )
}

// --- WatchLesson -------------------------------------------------------------------

export interface WatchLessonData {
  material: LearningMaterial
  watchUrl: string | null
  materials: LearningMaterial[]
  studentName: string | null
}

/** Material + signed watch URL (uploads) + materials list + watermark
 *  name, in the same order the page fetched them. The signed URL is
 *  short-lived (15 min), so it is never served stale from cache. */
export function useWatchLesson(
  orgId: string | undefined,
  materialId: string | undefined,
  fallbackName: string | null | undefined,
) {
  return useQuery(
    {
      queryKey: studentKeys.watch(orgId, materialId),
      queryFn: async (): Promise<WatchLessonData> => {
        const m = await api<LearningMaterial>(
          `/learning-materials/${materialId}${qs({ organization_id: orgId })}`,
        )
        // A material without source_type is an upload (pre-20C shape).
        const material = { ...m, source_type: m.source_type ?? 'upload' }
        let w: WatchUrl | null = null
        if (material.source_type === 'upload') {
          w = await api<WatchUrl>(
            `/learning-materials/${materialId}/watch${qs({ organization_id: orgId })}`,
          )
        }
        const listItems = await fetchAllPages<LearningMaterial>((page) =>
          api<Page<LearningMaterial>>(
            `/learning-materials${qs({ organization_id: orgId, page, per_page: 50 })}`,
          ),
        )
        const list = { items: listItems }
        let studentName: string | null
        try {
          const me = await api<Student>(
            `/me/student${qs({ organization_id: orgId })}`,
          )
          studentName = me.full_name
        } catch {
          studentName = fallbackName ?? null
        }
        return {
          material,
          watchUrl: w ? resolveWatchUrl(w.watch_url, API_URL) : null,
          materials: list.items,
          studentName,
        }
      },
      enabled: !!orgId && !!materialId,
      staleTime: 0,
    },
    queryClient,
  )
}

export function useWatchProgress(
  orgId: string | undefined,
  materialId: string | undefined,
  isStudent: boolean,
) {
  return useQuery(
    {
      queryKey: [...studentKeys.watch(orgId, materialId), 'progress'],
      queryFn: () =>
        api<WatchProgress>(
          `/learning-materials/${materialId}/watch-progress${qs({ organization_id: orgId })}`,
        ).catch(() => null as WatchProgress | null),
      enabled: !!orgId && !!materialId && isStudent,
    },
    queryClient,
  )
}

export interface WatchSegment {
  start: number
  end: number
  playback_rate: number
}

/** Report really-played segments; a failed heartbeat is dropped,
 *  not retried (the next heartbeat reports what followed). */
export function useReportWatchSegments(
  orgId: string | undefined,
  materialId: string | undefined,
) {
  return useMutation(
    {
      mutationFn: (segments: WatchSegment[]) =>
        api<WatchProgress>(
          `/learning-materials/${materialId}/watch-segments${qs({ organization_id: orgId })}`,
          { method: 'POST', body: { segments } },
        ),
      onSuccess: (progress) => {
        queryClient.setQueryData(
          [...studentKeys.watch(orgId, materialId), 'progress'],
          progress,
        )
      },
      retry: false,
    },
    queryClient,
  )
}

// --- Notifications (page + Layout bell) -------------------------------------------

/** Mark one read; refreshes the notifications family (list + bell). */
export function useMarkNotificationRead(orgId: string | undefined) {
  return useMutation(
    {
      mutationFn: (id: string) =>
        api(`/notifications/${id}/read${qs({ organization_id: orgId })}`, {
          method: 'PATCH',
        }),
      onSuccess: () =>
        Promise.all([
          invalidate(studentKeys.notifications(orgId)),
          invalidate(studentKeys.bell(orgId)),
        ]),
    },
    queryClient,
  )
}

export function useUnreadCount(orgId: string | undefined) {
  return useQuery(
    {
      queryKey: [...studentKeys.bell(orgId), 'unread-count'],
      queryFn: () =>
        api<{ unread_count: number }>(
          `/notifications/unread-count${qs({ organization_id: orgId })}`,
        )
          .then((d) => d.unread_count)
          .catch(() => 0),
      enabled: !!orgId,
      refetchInterval: 60_000,
    },
    queryClient,
  )
}

/** Latest notifications for the bell dropdown (loaded on open). */
export function useBellNotifications(
  orgId: string | undefined,
  open: boolean,
) {
  return useQuery(
    {
      queryKey: [...studentKeys.bell(orgId), 'items'],
      queryFn: () =>
        api<Page<NotificationItem>>(
          `/notifications${qs({ organization_id: orgId, per_page: 10 })}`,
        )
          .then((p) => p.items)
          .catch(() => [] as NotificationItem[]),
      enabled: !!orgId && open,
      // Mark-read/mark-all invalidate the bell family, so a short
      // stale window is safe and stops a refetch on every open.
      staleTime: 30_000,
    },
    queryClient,
  )
}

/** Bell mark-all: same endpoint as lib/queries useMarkAllRead, plus
 *  bell/count invalidation (the page hook stays for the page). */
export function useBellMarkAllRead(orgId: string | undefined) {
  return useMutation(
    {
      mutationFn: () =>
        api(`/notifications/read-all${qs({ organization_id: orgId })}`, {
          method: 'POST',
        }),
      onSuccess: () =>
        Promise.all([
          invalidate(studentKeys.notifications(orgId)),
          invalidate(studentKeys.bell(orgId)),
        ]),
    },
    queryClient,
  )
}

/** Replay one queued offline-attendance entry (Layout reconnect). */
export function useReplayAttendance() {
  return useMutation(
    {
      mutationFn: (item: QueuedAttendance) =>
        api(`/attendance${qs({ organization_id: item.organizationId })}`, {
          method: 'POST',
          body: {
            group_id: item.groupId,
            session_date: item.sessionDate,
            records: item.records,
          },
        }),
      retry: false,
    },
    queryClient,
  )
}

// --- Profile / ChangePasswordForm ---------------------------------------------------

export function useChangePassword() {
  return useMutation(
    {
      mutationFn: (input: { current_password: string; new_password: string }) =>
        api('/auth/change-password', { method: 'POST', body: input }),
      retry: false,
    },
    queryClient,
  )
}

// --- GapQuickWins ---------------------------------------------------------------------

export interface StudentLink {
  student_id: string
  user_id: string
  user_email: string | null
  user_full_name: string | null
}

const linksKey = (orgId: string, studentId: string) =>
  ['student-links', orgId, studentId] as const

export function useStudentGuardians(orgId: string, studentId: string) {
  return useQuery(
    {
      queryKey: [...linksKey(orgId, studentId), 'guardians'],
      queryFn: () =>
        api<Guardian[]>(
          `/students/${studentId}/guardians${qs({ organization_id: orgId })}`,
        )
          .then((d) => (Array.isArray(d) ? d : []))
          .catch(() => [] as Guardian[]),
    },
    queryClient,
  )
}

export function useStudentAccountLink(orgId: string, studentId: string) {
  return useQuery(
    {
      queryKey: [...linksKey(orgId, studentId), 'student-link'],
      queryFn: () =>
        api<StudentLink>(
          `/students/${studentId}/student-link${qs({ organization_id: orgId })}`,
        ).catch(() => null as StudentLink | null),
    },
    queryClient,
  )
}

export function useOrgMembersList(orgId: string) {
  return useQuery(
    {
      queryKey: ['org-members', orgId, 'per100'],
      queryFn: () =>
        api<Page<Member>>(
          `/organizations/${orgId}/members${qs({ page: 1, per_page: 50 })}`,
        )
          .then((d) => d.items ?? [])
          .catch(() => [] as Member[]),
    },
    queryClient,
  )
}

function useLinksMutation<TInput>(
  orgId: string,
  studentId: string,
  mutationFn: (input: TInput) => Promise<unknown>,
) {
  return useMutation(
    {
      mutationFn,
      onSuccess: () => invalidate(linksKey(orgId, studentId)),
    },
    queryClient,
  )
}

export function useLinkGuardian(orgId: string, studentId: string) {
  return useLinksMutation(orgId, studentId, (parentUserId: string) =>
    api(`/students/${studentId}/guardians${qs({ organization_id: orgId })}`, {
      method: 'POST',
      body: { parent_user_id: parentUserId },
    }),
  )
}

export function useUnlinkGuardian(orgId: string, studentId: string) {
  return useLinksMutation(orgId, studentId, (parentUserId: string) =>
    api(
      `/students/${studentId}/guardians/${parentUserId}${qs({ organization_id: orgId })}`,
      { method: 'DELETE' },
    ),
  )
}

export function useLinkStudentAccount(orgId: string, studentId: string) {
  return useLinksMutation(orgId, studentId, (userId: string) =>
    api(`/students/${studentId}/student-link${qs({ organization_id: orgId })}`, {
      method: 'POST',
      body: { user_id: userId },
    }),
  )
}

export function useUnlinkStudentAccount(orgId: string, studentId: string) {
  return useLinksMutation(orgId, studentId, (userId: string) =>
    api(
      `/students/${studentId}/student-link/${userId}${qs({ organization_id: orgId })}`,
      { method: 'DELETE' },
    ),
  )
}

export interface Announcement {
  id: string
  title: string
  body: string
  is_active: boolean
}

export function useActiveAnnouncements() {
  return useQuery(
    {
      queryKey: ['announcements', 'active'],
      queryFn: () =>
        api<Announcement[]>('/announcements/active')
          .then((d) => (Array.isArray(d) ? d : []).filter((a) => a.is_active))
          .catch(() => [] as Announcement[]),
      // Platform announcements change rarely; don't refetch on
      // every navigation back to a page.
      staleTime: 5 * 60_000,
    },
    queryClient,
  )
}

export function useNotificationPreferences(orgId: string) {
  return useQuery(
    {
      queryKey: ['notification-preferences', orgId],
      queryFn: () =>
        api<{ opted_in: boolean }>(
          `/me/notification-preferences${qs({ organization_id: orgId, channel: 'whatsapp' })}`,
        )
          .then((d) => d.opted_in)
          .catch(() => false),
    },
    queryClient,
  )
}

export function useUpdateNotificationPreferences(orgId: string) {
  return useMutation(
    {
      mutationFn: (optedIn: boolean) =>
        api<{ opted_in: boolean }>('/me/notification-preferences', {
          method: 'PUT',
          body: { organization_id: orgId, channel: 'whatsapp', opted_in: optedIn },
        }),
      onSuccess: (data) => {
        queryClient.setQueryData(
          ['notification-preferences', orgId],
          data.opted_in,
        )
      },
    },
    queryClient,
  )
}

export interface SupportStatus {
  support_active: boolean
  ends_at: string | null
}

export function useSupportStatus(orgId: string) {
  return useQuery(
    {
      queryKey: ['support-status', orgId],
      queryFn: () =>
        api<SupportStatus>(
          `/auth/support/status${qs({ organization_id: orgId })}`,
        ),
      enabled: !!orgId,
      retry: false,
    },
    queryClient,
  )
}

export function useSupportGrant() {
  return useMutation(
    {
      mutationFn: (input: {
        organization_id: string
        duration_minutes: number
        reason: string
      }) => api('/auth/support/grant', { method: 'POST', body: input }),
      onSuccess: (_data, input) =>
        invalidate(['support-status', input.organization_id]),
    },
    queryClient,
  )
}

export function useSupportRevoke() {
  return useMutation(
    {
      mutationFn: (input: {
        organization_id: string
        reason: string | null
      }) => api('/auth/support/revoke', { method: 'POST', body: input }),
      onSuccess: (_data, input) =>
        invalidate(['support-status', input.organization_id]),
    },
    queryClient,
  )
}

// --- Public: Login identity / OrgLanding / InviteRegister ------------------------------

/** Login identity for ?org=<slug>. Unknown slug -> null (neutral
 *  login); any failure also degrades to neutral, never a wrong
 *  identity flash. No retry: identity must resolve fast. */
export function useLoginIdentity(slug: string | null | undefined) {
  return useQuery(
    {
      queryKey: ['login-identity', slug],
      queryFn: (): Promise<LoginIdentity | null> =>
        fetchLoginIdentity(slug as string).catch(() => null),
      enabled: !!slug,
      retry: false,
      staleTime: 5 * 60_000,
    },
    queryClient,
  )
}

/** Public org landing. Unknown/hidden slug -> null (not-found state);
 *  a real failure surfaces as the query error. */
export function usePublicOrg(slug: string | undefined) {
  return useQuery(
    {
      queryKey: ['public-org', slug],
      queryFn: (): Promise<PublicOrg | null> => fetchPublicOrg(slug as string),
      enabled: !!slug,
      retry: false,
      staleTime: 5 * 60_000,
    },
    queryClient,
  )
}

export interface PublicInvite {
  organization_name: string | null
  group_name: string | null
  grade_level: string | null
  student_name: string | null
  expires_at: string | null
  /** Launch blocker: current guardian-consent text + version. */
  consent: { version: string; text_ar: string; text_en: string }
}

export interface InviteRedeemResult {
  student_id: string
  full_name: string
  group_id: string
  group_name: string | null
  status: string
}

/** Invite lookup. 404 = wrong token, 410 = used/revoked/expired —
 *  both branch in the page, so errors are not swallowed/retried. */
export function usePublicInvite(token: string | undefined) {
  return useQuery(
    {
      queryKey: ['public-invite', token],
      queryFn: () =>
        api<PublicInvite>(`/invites/${encodeURIComponent(token as string)}`),
      enabled: !!token,
      retry: false,
    },
    queryClient,
  )
}

export function useRedeemInvite(token: string | undefined) {
  return useMutation(
    {
      mutationFn: (input: {
        full_name: string
        phone: string | null
        parent_phone: string | null
        guardian_name: string
        guardian_phone: string
        relationship: string | null
        consent_version: string
        consent_accepted: boolean
        whatsapp_opt_in: boolean
      }) =>
        api<InviteRedeemResult>(
          `/invites/${encodeURIComponent(token as string)}/redeem`,
          { method: 'POST', body: input },
        ),
      retry: false,
    },
    queryClient,
  )
}
