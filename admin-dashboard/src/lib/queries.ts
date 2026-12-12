/**
 * TanStack Query hooks (Phase H1 — Speed).
 *
 * Before H1 every page fetched with its own useEffect + manual loading
 * state, so every visit re-fetched everything and showed a spinner.
 * These hooks cache the response under a query key, so a revisit within
 * the stale time (30s) renders instantly from cache with no request,
 * and a background refetch only happens once the data is stale.
 * The existing `api()` helper stays the fetcher — auth + silent refresh
 * on 401 are unchanged.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, qs } from './api'
import { getHub, type TeacherHub } from './teacherHub'
import {
  getLeaderboard,
  getLeaderboardSettings,
  listDrafts,
  listSpeakingTasks,
} from './phase21c'
import { fetchCalendar, fetchTodayDigest } from './phase23a'
import type {
  Arrears,
  AttentionItems,
  Branch,
  CollectionHistory,
  Enrollment,
  Exam,
  ExamResult,
  Fee,
  GradeSummaryRow,
  Group,
  GroupSummary,
  Homework,
  HomeworkSubmission,
  LearningMaterial,
  MonthlySummary,
  NotificationItem,
  Page,
  Payment,
  Student,
  Subscription,
  WeeklyTrend,
} from './types'

export interface StudentsParams {
  q?: string
  grade_level?: string
  /** Phase 17 Step 2: filter to one branch of the org. */
  branch_id?: string
  /** Phase 20A: include archived students (default: active only). */
  include_archived?: boolean
  /** Phase 20A: list only archived students. */
  archived_only?: boolean
  page: number
  per_page?: number
}

/** Phase 17 Step 2: the org's branches, cached like the students list. */
export function useBranches(orgId: string | undefined) {
  return useQuery({
    queryKey: ['branches', orgId],
    queryFn: () =>
      api<Page<Branch>>(
        `/organizations/${orgId}/branches${qs({ per_page: 100 })}`,
      ),
    enabled: !!orgId,
  })
}

/** Invalidate the cached branches list (after create/update/deactivate). */
export function useInvalidateBranches() {
  const queryClient = useQueryClient()
  return (orgId: string | undefined) =>
    queryClient.invalidateQueries({ queryKey: ['branches', orgId] })
}

export function useStudents(
  orgId: string | undefined,
  params: StudentsParams,
) {
  return useQuery({
    queryKey: ['students', orgId, params],
    queryFn: () =>
      api<Page<Student>>(
        `/students${qs({ organization_id: orgId, ...params })}`,
      ),
    enabled: !!orgId,
  })
}

export interface DashboardData {
  students: Page<Student>
  arrears: Arrears | null
  fees: Page<Fee> | null
  subscription: Subscription | null
  /** Phase 21B: the Teacher Hub payload reused for the owner/admin
   *  dashboard (business, today's sessions, alerts, pending
   *  homework, week summary). Null when the caller may not see it
   *  (students/parents get 403 on the hub). */
  hub: TeacherHub | null
  /** Phase 21B: 4-week attendance + income chart + top students.
   *  Null for callers without finance access. */
  weeklyTrend: WeeklyTrend | null
  /** Phase 21B: groups with no video, students with no fee,
   *  ungraded exams. Null for callers without finance access. */
  attention: AttentionItems | null
}

/**
 * Phase 21B: the dashboard renders straight from these payloads, so
 * a malformed one (wrong shape, missing arrays) must degrade to
 * "section hidden", never a render crash. Each guard checks the
 * arrays the Dashboard actually reads.
 */
function isHub(v: unknown): v is TeacherHub {
  if (!v || typeof v !== 'object') return false
  const h = v as TeacherHub
  return (
    Array.isArray(h.today_sessions) &&
    Array.isArray(h.unscheduled_groups) &&
    !!h.alerts &&
    Array.isArray(h.alerts.late_payers) &&
    Array.isArray(h.alerts.many_absences) &&
    !!h.pending_homework &&
    Array.isArray(h.pending_homework.items) &&
    !!h.week_summary
  )
}

function isWeeklyTrend(v: unknown): v is WeeklyTrend {
  if (!v || typeof v !== 'object') return false
  const w = v as WeeklyTrend
  return Array.isArray(w.weeks) && Array.isArray(w.top_students)
}

function isAttention(v: unknown): v is AttentionItems {
  if (!v || typeof v !== 'object') return false
  const a = v as AttentionItems
  return (
    Array.isArray(a.groups_without_video) &&
    Array.isArray(a.students_without_fees) &&
    Array.isArray(a.ungraded_exams)
  )
}

/** The dashboard's parallel calls, now one cached query. */
export function useDashboard(orgId: string | undefined) {
  return useQuery({
    queryKey: ['dashboard', orgId],
    queryFn: async (): Promise<DashboardData> => {
      const [students, arrears, fees, subscription, hub, weeklyTrend, attention] =
        await Promise.all([
          api<Page<Student>>(
            `/students${qs({ organization_id: orgId, per_page: 5 })}`,
          ),
          // Finance is OWNER/ADMIN only; a teacher sees 403 — empty, not error.
          api<Arrears>(
            `/finance/arrears${qs({ organization_id: orgId, per_page: 1 })}`,
          ).catch(() => null),
          api<Page<Fee>>(
            `/fees${qs({ organization_id: orgId, per_page: 5 })}`,
          ).catch(() => null),
          // Phase 14: subscription banner (OWNER/ADMIN only; 403 → absent).
          api<Subscription>(`/organizations/${orgId}/subscription`).catch(
            () => null,
          ),
          // Phase 21B: reuse the Teacher Hub instead of duplicating
          // its business/sessions/alerts/homework logic here.
          // The hub 403s for students/parents — absent, not error.
          // A malformed payload degrades to null (see isHub).
          orgId
            ? getHub(orgId)
                .then((h) => (isHub(h) ? h : null))
                .catch(() => null)
            : Promise.resolve(null),
          api<WeeklyTrend>(
            `/reports/weekly-trend${qs({ organization_id: orgId })}`,
          )
            .then((w) => (isWeeklyTrend(w) ? w : null))
            .catch(() => null),
          api<AttentionItems>(
            `/reports/attention${qs({ organization_id: orgId })}`,
          )
            .then((a) => (isAttention(a) ? a : null))
            .catch(() => null),
        ])
      return { students, arrears, fees, subscription, hub, weeklyTrend, attention }
    },
    enabled: !!orgId,
  })
}

export function useNotifications(
  orgId: string | undefined,
  params: { unreadOnly: boolean; page: number },
) {
  return useQuery({
    queryKey: ['notifications', orgId, params],
    queryFn: () =>
      api<Page<NotificationItem>>(
        `/notifications${qs({
          organization_id: orgId,
          unread_only: params.unreadOnly ? 1 : null,
          page: params.page,
          per_page: 20,
        })}`,
      ),
    enabled: !!orgId,
  })
}

/**
 * Optimistic "mark all as read" (Phase H1).
 *
 * Optimistic UI = the interface updates immediately, before the server
 * answers, and rolls back if the server fails — the user never waits
 * on the network for an action whose result is already known.
 *
 * onMutate: snapshot every cached notifications page for this org,
 * then mark all its items read in the cache at once — the unread chips
 * disappear instantly. onError: restore the snapshot. No invalidation
 * on success: the mutation's effect is exactly the optimistic state
 * (the server marked the same rows read), so a refetch would only
 * re-download the same list; the next stale refetch picks up any
 * server-side change.
 */
export function useMarkAllRead(orgId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () =>
      api(`/notifications/read-all${qs({ organization_id: orgId })}`, {
        method: 'POST',
      }),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ['notifications', orgId] })
      const previous = queryClient.getQueriesData<Page<NotificationItem>>({
        queryKey: ['notifications', orgId],
      })
      queryClient.setQueriesData<Page<NotificationItem>>(
        { queryKey: ['notifications', orgId] },
        (old) =>
          old
            ? {
                ...old,
                items: old.items.map((n) => ({ ...n, is_read: true })),
              }
            : old,
      )
      return { previous }
    },
    onError: (_error, _variables, context) => {
      context?.previous.forEach(([key, data]) => {
        queryClient.setQueryData(key, data)
      })
    },
  })
}

/** Invalidate the cached students list (after create/update/delete/import). */
export function useInvalidateStudents() {
  const queryClient = useQueryClient()
  return (orgId: string | undefined) =>
    queryClient.invalidateQueries({ queryKey: ['students', orgId] })
}

/**
 * Resource hooks (internals wave I3) — every main resource now has
 * a cached React Query hook so pages stop hand-rolling
 * useEffect+setLoading+setError+refetch per list. Endpoints/params
 * mirror exactly what the pages call today (verified against
 * Exams/Finance/Groups/Lessons/Homework/Revision/Calendar), so
 * adoption is a drop-in: replace the load callback + effect with
 * the hook, and invalidate the resource key after a mutation.
 *
 * Keys are centralised in `queryKeys`; invalidation helpers take
 * the org id (the tenant scope every key carries).
 */
export const queryKeys = {
  groups: (orgId: string | undefined) => ['groups', orgId] as const,
  exams: (orgId: string | undefined) => ['exams', orgId] as const,
  fees: (orgId: string | undefined) => ['fees', orgId] as const,
  finance: (orgId: string | undefined) => ['finance', orgId] as const,
  lessons: (orgId: string | undefined) => ['lessons', orgId] as const,
  homework: (orgId: string | undefined) => ['homework', orgId] as const,
  revision: (orgId: string | undefined) => ['revision', orgId] as const,
  calendar: (orgId: string | undefined) => ['calendar', orgId] as const,
}

/** Invalidate one resource family after a create/update/delete. */
export function useInvalidateResource() {
  const queryClient = useQueryClient()
  return (resource: keyof typeof queryKeys, orgId: string | undefined) =>
    queryClient.invalidateQueries({ queryKey: queryKeys[resource](orgId) })
}

export interface ListParams {
  page?: number
  per_page?: number
  group_id?: string
  branch_id?: string
  status?: string
}

function listQuery<T>(
  orgId: string | undefined,
  resource: keyof typeof queryKeys,
  path: string,
  params: ListParams,
) {
  return {
    queryKey: [...queryKeys[resource](orgId), path, params],
    queryFn: () =>
      api<Page<T>>(
        `${path}${qs({ organization_id: orgId, per_page: 20, ...params })}`,
      ),
    enabled: !!orgId,
  }
}

// --- Groups ---------------------------------------------------------------

export function useGroups(orgId: string | undefined, params: ListParams = {}) {
  return useQuery(listQuery<Group>(orgId, 'groups', '/groups', params))
}

export function useGroupEnrollments(
  orgId: string | undefined,
  groupId: string | undefined,
) {
  return useQuery({
    queryKey: [...queryKeys.groups(orgId), 'enrollments', groupId],
    queryFn: () =>
      api<Enrollment[]>(
        `/groups/${groupId}/enrollments${qs({ organization_id: orgId })}`,
      ),
    enabled: !!orgId && !!groupId,
  })
}

export function useGroupSummary(
  orgId: string | undefined,
  groupId: string | undefined,
) {
  return useQuery({
    queryKey: [...queryKeys.groups(orgId), 'summary', groupId],
    queryFn: () =>
      api<GroupSummary>(
        `/groups/${groupId}/summary${qs({ organization_id: orgId })}`,
      ),
    enabled: !!orgId && !!groupId,
  })
}

// --- Exams ----------------------------------------------------------------

export function useExams(orgId: string | undefined, params: ListParams = {}) {
  return useQuery(listQuery<Exam>(orgId, 'exams', '/exams', params))
}

export function useGradeSummary(
  orgId: string | undefined,
  params: ListParams = {},
) {
  return useQuery(
    listQuery<GradeSummaryRow>(orgId, 'exams', '/exams/summary', params),
  )
}

export function useExamResults(
  orgId: string | undefined,
  examId: string | undefined,
) {
  return useQuery({
    queryKey: [...queryKeys.exams(orgId), 'results', examId],
    queryFn: () =>
      api<Page<ExamResult>>(
        `/exams/${examId}/results${qs({ organization_id: orgId, per_page: 100 })}`,
      ),
    enabled: !!orgId && !!examId,
  })
}

// --- Finance --------------------------------------------------------------

export function useFees(orgId: string | undefined, params: ListParams = {}) {
  return useQuery(listQuery<Fee>(orgId, 'fees', '/fees', params))
}

export function useFeePayments(
  orgId: string | undefined,
  feeId: string | undefined,
) {
  return useQuery({
    queryKey: [...queryKeys.fees(orgId), 'payments', feeId],
    queryFn: () =>
      api<Page<Payment>>(
        `/fees/${feeId}/payments${qs({ organization_id: orgId, per_page: 50 })}`,
      ),
    enabled: !!orgId && !!feeId,
  })
}

export function useArrears(orgId: string | undefined) {
  return useQuery({
    queryKey: [...queryKeys.finance(orgId), 'arrears'],
    queryFn: () =>
      api<Arrears>(
        `/finance/arrears${qs({ organization_id: orgId, per_page: 20 })}`,
      ),
    enabled: !!orgId,
  })
}

export function useCollectionHistory(
  orgId: string | undefined,
  params: ListParams = {},
) {
  return useQuery({
    queryKey: [...queryKeys.finance(orgId), 'collection-history', params],
    queryFn: () =>
      api<CollectionHistory>(
        `/finance/collection-history${qs({ organization_id: orgId, per_page: 20, ...params })}`,
      ),
    enabled: !!orgId,
  })
}

export function useMonthlySummary(
  orgId: string | undefined,
  year: number,
  month: number,
) {
  return useQuery({
    queryKey: [...queryKeys.finance(orgId), 'monthly-summary', year, month],
    queryFn: () =>
      api<MonthlySummary>(
        `/finance/monthly-summary${qs({ organization_id: orgId, year, month })}`,
      ),
    enabled: !!orgId,
  })
}

// --- Lessons / homework -----------------------------------------------------

export function useLessons(orgId: string | undefined, params: ListParams = {}) {
  return useQuery(
    listQuery<LearningMaterial>(orgId, 'lessons', '/learning-materials', params),
  )
}

export function useHomework(
  orgId: string | undefined,
  params: ListParams = {},
) {
  return useQuery(listQuery<Homework>(orgId, 'homework', '/homework', params))
}

export function useHomeworkSubmissions(
  orgId: string | undefined,
  homeworkId: string | undefined,
) {
  return useQuery({
    queryKey: [...queryKeys.homework(orgId), 'submissions', homeworkId],
    queryFn: () =>
      api<Page<HomeworkSubmission>>(
        `/homework/${homeworkId}/submissions${qs({ organization_id: orgId, per_page: 100 })}`,
      ),
    enabled: !!orgId && !!homeworkId,
  })
}

// --- Revision ---------------------------------------------------------------

export function useRevisionDrafts(
  orgId: string | undefined,
  groupId?: string,
) {
  return useQuery({
    queryKey: [...queryKeys.revision(orgId), 'drafts', groupId ?? null],
    queryFn: () => listDrafts(orgId as string, groupId),
    enabled: !!orgId,
  })
}

export function useSpeakingTasks(
  orgId: string | undefined,
  groupId?: string,
) {
  return useQuery({
    queryKey: [...queryKeys.revision(orgId), 'speaking-tasks', groupId ?? null],
    queryFn: () =>
      listSpeakingTasks(orgId as string, { group_id: groupId }),
    enabled: !!orgId,
  })
}

export function useLeaderboard(orgId: string | undefined, groupId?: string) {
  return useQuery({
    queryKey: [...queryKeys.revision(orgId), 'leaderboard', groupId ?? null],
    queryFn: () => getLeaderboard(orgId as string, { group_id: groupId }),
    enabled: !!orgId,
  })
}

export function useLeaderboardSettings(orgId: string | undefined) {
  return useQuery({
    queryKey: [...queryKeys.revision(orgId), 'leaderboard-settings'],
    queryFn: () => getLeaderboardSettings(orgId as string),
    enabled: !!orgId,
  })
}

// --- Calendar ---------------------------------------------------------------

export function useCalendarMonth(
  orgId: string | undefined,
  year: number,
  month: number,
) {
  return useQuery({
    queryKey: [...queryKeys.calendar(orgId), year, month],
    queryFn: () => fetchCalendar(orgId as string, year, month),
    enabled: !!orgId,
  })
}

export function useTodayDigest(orgId: string | undefined) {
  return useQuery({
    queryKey: [...queryKeys.calendar(orgId), 'today'],
    queryFn: () => fetchTodayDigest(orgId as string),
    enabled: !!orgId,
  })
}

// --- Substitute delegations + org members (Calendar slice, I3) -----------
// Calendar was the last page hand-rolling useEffect+setState for these
// lists; each query is independent so one failing endpoint never blanks
// the others (the Step 5 allSettled behaviour, now structural).

export interface Delegation {
  id: string
  group_name: string | null
  substitute_name: string | null
  starts_at: string
  ends_at: string
  active: boolean
}

export interface OrgMember {
  user_id: string
  full_name?: string
  email?: string
  role: string
}

export function useDelegations(orgId: string | undefined) {
  return useQuery({
    queryKey: [...queryKeys.calendar(orgId), 'delegations'],
    queryFn: async () => {
      const rows = await api<Delegation[]>(
        `/smart/delegations${qs({ organization_id: orgId })}`,
      )
      return Array.isArray(rows) ? rows : []
    },
    enabled: !!orgId,
  })
}

export function useOrgMembers(orgId: string | undefined) {
  return useQuery({
    queryKey: ['org-members', orgId],
    queryFn: async () => {
      const page = await api<Page<OrgMember>>(
        `/organizations/${orgId}/members${qs({ per_page: 100 })}`,
      )
      return page.items ?? []
    },
    enabled: !!orgId,
  })
}

export interface CreateDelegationInput {
  group_id: string
  substitute_user_id: string
  starts_at: string
  ends_at: string
}

/** Create a substitute delegation; refreshes the delegations list and
 *  the calendar month (sessions change hands) on success. */
export function useCreateDelegation(orgId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateDelegationInput) =>
      api(`/smart/delegations${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.calendar(orgId),
      }),
  })
}
