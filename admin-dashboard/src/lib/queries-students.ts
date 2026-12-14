/**
 * React Query hooks for Students / Groups / Attendance / TeacherHome
 * (frontend internals wave, group A).
 *
 * Before this module the four pages hand-rolled useEffect + setLoading
 * + setError + manual refetch per section, and one failing endpoint
 * could blank the whole page (TeacherHome's Promise.all, Attendance's
 * shared error state). Now every section is its own cached query —
 * loads/fails/retries independently, like the Dashboard slice — and
 * every write is a mutation that invalidates the affected families.
 * Toast feedback stays in the pages (localized strings live there).
 *
 * Query keys deliberately share the prefixes lib/queries.ts already
 * uses (['students', org], ['groups', org], ['exams', org],
 * ['dashboard', org, 'hub']) so a mutation here also refreshes the
 * Dashboard/Students-list caches, and vice versa. The teacher hub
 * page gets its own ['teacher-hub', org] key: the dashboard's
 * useTeacherHub swallows failures to null (optional section), while
 * TeacherHome must surface the error with a retry.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, fetchAllPages, qs, uploadWithProgress, API_URL } from './api'
import {
  duplicateExam,
  duplicateGroup,
  getHub,
  type AssistantJob,
  type TeacherHub,
} from './teacherHub'
import { scanAttendance, type ScanResult } from './phase19'
import type {
  AttendanceRecord,
  AttendanceStatus,
  AttendanceSummaryRow,
  Exam,
  Group,
  GroupSchedule,
  Page,
  Student,
} from './types'

// --- invalidation families -------------------------------------------------

function invalidateStudentsFamily(qc: QueryClient, orgId: string | undefined) {
  void qc.invalidateQueries({ queryKey: ['students', orgId] })
  void qc.invalidateQueries({ queryKey: ['groups', orgId] })
  void qc.invalidateQueries({ queryKey: ['teacher-hub', orgId] })
  void qc.invalidateQueries({ queryKey: ['dashboard', orgId, 'hub'] })
}

function invalidateGroupsFamily(qc: QueryClient, orgId: string | undefined) {
  void qc.invalidateQueries({ queryKey: ['groups', orgId] })
  void qc.invalidateQueries({ queryKey: ['teacher-hub', orgId] })
  void qc.invalidateQueries({ queryKey: ['dashboard', orgId, 'hub'] })
}

function invalidateAttendanceFamily(qc: QueryClient, orgId: string | undefined) {
  void qc.invalidateQueries({ queryKey: ['attendance', orgId] })
  void qc.invalidateQueries({ queryKey: ['teacher-hub', orgId] })
  void qc.invalidateQueries({ queryKey: ['dashboard', orgId, 'hub'] })
}

// --- shared pickers --------------------------------------------------------

/** ALL groups for selectors: bulk-move target on Students, the
 *  group picker on Attendance (fetchAllPages — page 1 alone would
 *  hide group 51+). */
export function useGroupsPicker(orgId: string | undefined) {
  return useQuery({
    queryKey: ['groups', orgId, 'picker-all'],
    queryFn: () =>
      fetchAllPages<Group>((page) =>
        api<Page<Group>>(
          `/groups${qs({ organization_id: orgId, page, per_page: 50 })}`,
        ),
      ),
    enabled: !!orgId,
  })
}

/** Server-side student search for pickers (StudentPicker): ONE
 *  request, per_page 20, backend `q` matches name OR code (Arabic
 *  variants normalized server-side). Replaces the old fetch-all
 *  picker, which at 3,000 students meant 40 capped requests,
 *  silent truncation at 2,000, and 3,000 <option> nodes. */
export function useStudentSearch(
  orgId: string | undefined,
  term: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['students', orgId, 'picker-search', term],
    queryFn: () =>
      api<Page<Student>>(
        `/students${qs({ organization_id: orgId, q: term || undefined, page: 1, per_page: 20 })}`,
      ),
    enabled: !!orgId && enabled,
    placeholderData: keepPreviousData,
  })
}

// --- students --------------------------------------------------------------

export interface StudentPayload {
  full_name: string
  code: string | null
  grade_level: string
  phone: string | null
  parent_phone: string | null
  notes: string | null
  branch_id: string | null
}

export function useCreateStudent(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: StudentPayload) =>
      api<Student>(`/students${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: payload,
      }),
    onSuccess: () => invalidateStudentsFamily(qc, orgId),
  })
}

export function useUpdateStudent(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ studentId, payload }: { studentId: string; payload: StudentPayload }) =>
      api<Student>(`/students/${studentId}${qs({ organization_id: orgId })}`, {
        method: 'PATCH',
        body: payload,
      }),
    onSuccess: () => invalidateStudentsFamily(qc, orgId),
  })
}

export function useDeleteStudent(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (studentId: string) =>
      api(`/students/${studentId}${qs({ organization_id: orgId })}`, {
        method: 'DELETE',
      }),
    onSuccess: async (_data, studentId) => {
      // Drop the row from every cached students page NOW, then
      // invalidate for server truth. Invalidation alone left the
      // deleted student on screen until the background refetch
      // landed — on a slow connection (or a failed refetch, or a
      // pre-delete list fetch resolving late) that read as "still
      // there until I refresh". Cancelling first stops an in-flight
      // pre-delete fetch from writing the stale page back.
      await qc.cancelQueries({ queryKey: ['students', orgId] })
      qc.setQueriesData<Page<Student>>(
        { queryKey: ['students', orgId] },
        (old) => {
          // Only Page<Student> entries (list / picker-search);
          // group-codes is a map, roster-search is {ids, codes}.
          if (!old || !Array.isArray(old.items)) return old
          if (!old.items.some((s) => s.id === studentId)) return old
          return {
            ...old,
            items: old.items.filter((s) => s.id !== studentId),
            total: Math.max(0, old.total - 1),
          }
        },
      )
      invalidateStudentsFamily(qc, orgId)
    },
  })
}

export function useArchiveStudent(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (studentId: string) =>
      api(`/students/${studentId}/archive${qs({ organization_id: orgId })}`, {
        method: 'POST',
      }),
    onSuccess: () => invalidateStudentsFamily(qc, orgId),
  })
}

export function useUnarchiveStudent(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (studentId: string) =>
      api<Student>(`/students/${studentId}/unarchive${qs({ organization_id: orgId })}`, {
        method: 'POST',
      }),
    onSuccess: () => invalidateStudentsFamily(qc, orgId),
  })
}

export interface BulkStudentsInput {
  student_ids: string[]
  action: 'move_group' | 'archive'
  group_id?: string
}

export interface BulkStudentsResult {
  moved?: string[]
  archived?: string[]
  skipped: { student_id: string; reason: string }[]
}

export function useBulkStudents(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: BulkStudentsInput) =>
      api<BulkStudentsResult>(`/students/bulk${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => invalidateStudentsFamily(qc, orgId),
  })
}

/** Photo upload with real progress (UploadField's onProgress). The
 *  caller prepares the file first (resizeImageFile). */
export function useUploadStudentPhoto(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      studentId,
      file,
      onProgress,
    }: {
      studentId: string
      file: File
      onProgress?: (percent: number) => void
    }) => {
      const form = new FormData()
      form.append('file', file)
      return uploadWithProgress<Student>(
        `/students/${studentId}/photo${qs({ organization_id: orgId })}`,
        form,
        { onProgress },
      )
    },
    onSuccess: () => invalidateStudentsFamily(qc, orgId),
  })
}

export function useRemoveStudentPhoto(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (studentId: string) =>
      api<Student>(`/students/${studentId}/photo${qs({ organization_id: orgId })}`, {
        method: 'DELETE',
      }),
    onSuccess: () => invalidateStudentsFamily(qc, orgId),
  })
}

/** Excel/CSV import with progress; partial failures surface as the
 *  API error, successes report how many students were created. */
export function useImportStudents(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      file,
      onProgress,
    }: {
      file: File
      onProgress?: (percent: number) => void
    }) => {
      const form = new FormData()
      form.append('file', file)
      return uploadWithProgress<{ created: number; student_ids: string[] }>(
        `/students/import${qs({ organization_id: orgId })}`,
        form,
        { onProgress },
      )
    },
    onSuccess: () => invalidateStudentsFamily(qc, orgId),
  })
}

/** CSV export: cookies authenticate the download (no token in JS).
 *  Returns the blob; the page owns the anchor-click download. */
export function useExportStudentsCsv(orgId: string | undefined) {
  return useMutation({
    mutationFn: async () => {
      const res = await fetch(
        `${API_URL}/students/export${qs({ organization_id: orgId })}`,
        { credentials: 'include' },
      )
      if (!res.ok) throw new Error(`export failed: ${res.status}`)
      return res.blob()
    },
  })
}

// --- groups ----------------------------------------------------------------

export function useGroupsList(
  orgId: string | undefined,
  params: { page: number; branch_id?: string },
) {
  return useQuery({
    queryKey: ['groups', orgId, 'list', params],
    queryFn: () =>
      api<Page<Group>>(
        `/groups${qs({
          organization_id: orgId,
          branch_id: params.branch_id || undefined,
          page: params.page,
          per_page: 20,
        })}`,
      ),
    enabled: !!orgId,
  })
}

export interface GroupPayload {
  name: string
  grade_level: string
  schedule_note: string | null
  branch_id: string | null
  schedules: GroupSchedule[]
  /** Integer piasters; null = org grade price, 0 clears an override. */
  price_piasters: number | null
  /** null = unlimited, 0 clears a set capacity. */
  capacity: number | null
}

export function useCreateGroup(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: GroupPayload) =>
      api<Group>(`/groups${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: payload,
      }),
    onSuccess: () => invalidateGroupsFamily(qc, orgId),
  })
}

export function useUpdateGroup(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ groupId, payload }: { groupId: string; payload: GroupPayload }) =>
      api<Group>(`/groups/${groupId}${qs({ organization_id: orgId })}`, {
        method: 'PATCH',
        body: payload,
      }),
    onSuccess: () => invalidateGroupsFamily(qc, orgId),
  })
}

export function useDuplicateGroup(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (groupId: string) => duplicateGroup(orgId as string, groupId),
    onSuccess: () => invalidateGroupsFamily(qc, orgId),
  })
}

export function useEnrollStudent(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ groupId, studentId }: { groupId: string; studentId: string }) =>
      api(`/groups/${groupId}/enrollments${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: { student_id: studentId },
      }),
    onSuccess: () => invalidateGroupsFamily(qc, orgId),
  })
}

export function useUnenrollStudent(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ groupId, studentId }: { groupId: string; studentId: string }) =>
      api(
        `/groups/${groupId}/enrollments/${studentId}${qs({ organization_id: orgId })}`,
        { method: 'DELETE' },
      ),
    onSuccess: () => invalidateGroupsFamily(qc, orgId),
  })
}

export function useBulkEnroll(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ groupId, studentIds }: { groupId: string; studentIds: string[] }) =>
      api<{ added: string[]; skipped: { student_id: string; reason: string }[] }>(
        `/groups/${groupId}/enrollments/bulk${qs({ organization_id: orgId })}`,
        { method: 'POST', body: { student_ids: studentIds } },
      ),
    onSuccess: () => invalidateGroupsFamily(qc, orgId),
  })
}

// --- attendance ------------------------------------------------------------

/**
 * Marks for a roster: everyone defaults to "present", but marks the
 * teacher already set survive a roster refetch / tab switch (the old
 * page reset them all to present on every reload — losing the
 * absences just marked). A group change resets cleanly.
 */
export function attendanceMarksFor(
  prev: Record<string, AttendanceStatus>,
  roster: { student_id: string }[],
  groupChanged: boolean,
): Record<string, AttendanceStatus> {
  const next: Record<string, AttendanceStatus> = {}
  for (const en of roster) {
    next[en.student_id] = groupChanged
      ? 'present'
      : (prev[en.student_id] ?? 'present')
  }
  return next
}

/** Student codes for the roster rows (one /students call per group). */
export function useGroupStudentCodes(
  orgId: string | undefined,
  groupId: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['students', orgId, 'group-codes', groupId],
    queryFn: async () => {
      const items = await fetchAllPages<Student>((page) =>
        api<Page<Student>>(
          `/students${qs({ organization_id: orgId, group_id: groupId, page, per_page: 50 })}`,
        ),
      )
      const map: Record<string, string | null> = {}
      for (const s of items) map[s.id] = s.code ?? null
      return map
    },
    enabled: !!orgId && !!groupId && enabled,
  })
}

/** Roster search: the backend matches name OR student code. The page
 *  debounces the term; an empty term disables the query (null = no
 *  search active, show the whole roster). */
export function useRosterSearch(
  orgId: string | undefined,
  groupId: string | undefined,
  term: string,
) {
  return useQuery({
    queryKey: ['students', orgId, 'roster-search', groupId, term],
    queryFn: async () => {
      const data = await api<Page<Student>>(
        `/students${qs({
          organization_id: orgId,
          group_id: groupId,
          q: term,
          per_page: 50,
        })}`,
      )
      const codes: Record<string, string | null> = {}
      for (const s of data.items) codes[s.id] = s.code ?? null
      return { ids: data.items.map((s) => s.id), codes }
    },
    enabled: !!orgId && !!groupId && term.length > 0,
  })
}

export function useAttendanceRecords(
  orgId: string | undefined,
  params: { group_id?: string; page: number },
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['attendance', orgId, 'records', params],
    queryFn: () =>
      api<Page<AttendanceRecord>>(
        `/attendance${qs({
          organization_id: orgId,
          group_id: params.group_id || undefined,
          page: params.page,
          per_page: 20,
        })}`,
      ),
    enabled: !!orgId && enabled,
  })
}

export function useAttendanceSummary(
  orgId: string | undefined,
  params: { group_id?: string; page: number },
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['attendance', orgId, 'summary', params],
    queryFn: () =>
      api<Page<AttendanceSummaryRow>>(
        `/attendance/summary${qs({
          organization_id: orgId,
          group_id: params.group_id || undefined,
          page: params.page,
          per_page: 20,
        })}`,
      ),
    enabled: !!orgId && enabled,
  })
}

export interface RecordAttendanceInput {
  group_id: string
  session_date: string
  records: { student_id: string; status: AttendanceStatus }[]
}

export function useRecordAttendance(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: RecordAttendanceInput) =>
      api<AttendanceRecord[]>(`/attendance${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => invalidateAttendanceFamily(qc, orgId),
  })
}

export function useCorrectAttendance(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      recordId,
      status,
    }: {
      recordId: string
      status: AttendanceStatus
    }) =>
      api<AttendanceRecord>(
        `/attendance/${recordId}${qs({ organization_id: orgId })}`,
        { method: 'PATCH', body: { status } },
      ),
    onSuccess: () => invalidateAttendanceFamily(qc, orgId),
  })
}

export function useScanAttendance(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      groupId,
      payload,
      sessionDate,
    }: {
      groupId: string
      payload: string
      sessionDate: string
    }): Promise<ScanResult> =>
      scanAttendance(orgId as string, groupId, payload, sessionDate),
    onSuccess: () => invalidateAttendanceFamily(qc, orgId),
  })
}

// --- teacher home ----------------------------------------------------------

export function useTeacherHubPage(orgId: string | undefined) {
  return useQuery({
    queryKey: ['teacher-hub', orgId],
    queryFn: (): Promise<TeacherHub> => getHub(orgId as string),
    enabled: !!orgId,
  })
}

export function useLatestExams(orgId: string | undefined) {
  return useQuery({
    queryKey: ['exams', orgId, 'latest-5'],
    queryFn: () =>
      api<Page<Exam>>(`/exams${qs({ organization_id: orgId, per_page: 5 })}`),
    enabled: !!orgId,
  })
}

export function useDuplicateExam(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (examId: string) => duplicateExam(orgId as string, examId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['exams', orgId] })
      void qc.invalidateQueries({ queryKey: ['teacher-hub', orgId] })
    },
  })
}

export interface CreateAssistantInput {
  email: string
  password: string
  full_name?: string
  assistant_job: AssistantJob
}

export function useCreateAssistant(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateAssistantInput) =>
      api(`/organizations/${orgId}/members`, {
        method: 'POST',
        body: { ...input, role: 'ASSISTANT' },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['teacher-hub', orgId] })
      void qc.invalidateQueries({ queryKey: ['org-members', orgId] })
    },
  })
}

export function useChangeAssistantJob(orgId: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ userId, job }: { userId: string; job: AssistantJob }) =>
      api(`/organizations/${orgId}/members/${userId}/job`, {
        method: 'PATCH',
        body: { assistant_job: job },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['teacher-hub', orgId] })
      void qc.invalidateQueries({ queryKey: ['org-members', orgId] })
    },
  })
}
