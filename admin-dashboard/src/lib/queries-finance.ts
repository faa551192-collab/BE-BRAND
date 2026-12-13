/**
 * Group B internals wave — React Query hooks for Finance / Exams /
 * Homework / Lessons that lib/queries.ts does not already cover
 * (queries.ts is shared with the other groups, so new hooks land
 * here instead of editing it; same patterns, same queryKeys).
 *
 * Reads that queries.ts already has (useFees, useFeePayments,
 * useExams, useExamResults, useGroups, useStudents, useLessons,
 * useHomework) are reused by the pages directly. This file adds:
 *  - tab/role-gated finance + exam-summary reads: the queries.ts
 *    versions fetch on mount, but arrears/history/summary must only
 *    load when their tab opens, and the monthly summary is
 *    OWNER-ONLY — a supervision role must never even request it
 *    (amounts stay hidden; the backend redacts, the page must not
 *    ask). `enabled` carries that gate.
 *  - every write as a mutation that invalidates the resource family
 *    (prefix keys from queries.ts), so lists/dialogs refresh from
 *    cache invalidation instead of hand-rolled reload callbacks.
 *  - the homework file blob fetch (bytes, not JSON — the one call
 *    that cannot be a cached query because it mints an object URL
 *    the caller must revoke).
 */
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { API_URL, api, newIdempotencyKey, qs, uploadWithProgress } from './api'
import { queryKeys } from './queries'
import {
  getExamQuestions,
  replaceExamQuestions,
  type ExamMode,
  type McqQuestionInput,
} from './phase19'
import { getCheatingFlags } from './phase23b'
import { duplicateExam } from './teacherHub'
import type {
  Arrears,
  CollectionHistory,
  Enrollment,
  Exam,
  Fee,
  FeeReceipt,
  GradeSummaryRow,
  Homework,
  HomeworkMark,
  HomeworkNotifyParentResult,
  HomeworkRoster,
  HomeworkSubmission,
  LearningMaterial,
  MonthlySummary,
  Page,
} from './types'

/** Invalidate several resource families (+ the dashboard money
 *  sections, which read fees/arrears) after a write. */
function useInvalidate() {
  const queryClient = useQueryClient()
  return (orgId: string | undefined, resources: Array<keyof typeof queryKeys>) => {
    for (const resource of resources) {
      void queryClient.invalidateQueries({ queryKey: queryKeys[resource](orgId) })
    }
    void queryClient.invalidateQueries({ queryKey: ['dashboard', orgId] })
  }
}

// --- Finance: gated reads ---------------------------------------------------

export function useArrearsTab(orgId: string | undefined, enabled: boolean, page = 1) {
  return useQuery({
    queryKey: [...queryKeys.finance(orgId), 'arrears', page],
    queryFn: () =>
      api<Arrears>(`/finance/arrears${qs({ organization_id: orgId, page, per_page: 20 })}`),
    enabled: !!orgId && enabled,
  })
}

export function useCollectionHistoryTab(
  orgId: string | undefined,
  page: number,
  enabled: boolean,
) {
  return useQuery({
    queryKey: [...queryKeys.finance(orgId), 'collection-history', { page }],
    queryFn: () =>
      api<CollectionHistory>(
        `/finance/collection-history${qs({ organization_id: orgId, page, per_page: 20 })}`,
      ),
    enabled: !!orgId && enabled,
  })
}

/** OWNER-ONLY amounts: `enabled` must include the owner check. */
export function useMonthlySummaryTab(
  orgId: string | undefined,
  year: number,
  month: number,
  enabled: boolean,
) {
  return useQuery({
    queryKey: [...queryKeys.finance(orgId), 'monthly-summary', year, month],
    queryFn: () =>
      api<MonthlySummary>(
        `/finance/monthly-summary${qs({ organization_id: orgId, year, month })}`,
      ),
    enabled: !!orgId && enabled,
  })
}

export function useFeeReceipt(orgId: string, feeId: string) {
  return useQuery({
    queryKey: [...queryKeys.fees(orgId), 'receipt', feeId],
    queryFn: () =>
      api<FeeReceipt>(`/fees/${feeId}/receipt${qs({ organization_id: orgId })}`),
    enabled: !!orgId && !!feeId,
  })
}

// --- Finance: writes --------------------------------------------------------

export interface CreateFeeInput {
  student_id: string
  /** Integer piasters (conversion happens in lib/format.ts). */
  amount: number
  due_date: string | null
  description: string | null
}

export function useCreateFee(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (input: CreateFeeInput) =>
      api<Fee>(`/fees${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => invalidate(orgId, ['fees', 'finance']),
  })
}

export interface RecordPaymentInput {
  feeId: string
  /** Signed integer piasters: negative only for a reversal/refund. */
  amount: number
  method: string
  reversalOf?: string
}

export function useRecordPayment(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ feeId, amount, method, reversalOf }: RecordPaymentInput) => {
      const body: Record<string, unknown> = { amount, method }
      if (reversalOf) body.reversal_of = reversalOf
      return api(`/fees/${feeId}/payments${qs({ organization_id: orgId })}`, {
        method: 'POST',
        // One key per attempt: a double-tap / retry can never
        // double-record the same payment.
        headers: { 'Idempotency-Key': newIdempotencyKey() },
        body,
      })
    },
    onSuccess: () => invalidate(orgId, ['fees', 'finance']),
  })
}

export interface WaiveFeeInput {
  feeId: string
  /** Integer piasters, or null = the whole remaining balance. */
  amount: number | null
  reason: string
}

export function useWaiveFee(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ feeId, amount, reason }: WaiveFeeInput) =>
      api(`/fees/${feeId}/waive${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: { amount, reason },
      }),
    onSuccess: () => invalidate(orgId, ['fees', 'finance']),
  })
}

// --- Exams ------------------------------------------------------------------

export function useGradeSummaryTab(
  orgId: string | undefined,
  params: { group_id?: string; page: number },
  enabled: boolean,
) {
  return useQuery({
    queryKey: [...queryKeys.exams(orgId), '/exams/summary', { ...params, per_page: 20 }],
    queryFn: () =>
      api<Page<GradeSummaryRow>>(
        `/exams/summary${qs({ organization_id: orgId, ...params, per_page: 20 })}`,
      ),
    enabled: !!orgId && enabled,
  })
}

/** Bulk-entry roster: the exam's group enrollments, or every org
 *  student for an org-wide ("general") exam — same two calls the
 *  page used to hand-roll, now one cached query per exam. */
export function useExamEnrollments(
  orgId: string | undefined,
  exam: Exam | null,
) {
  return useQuery({
    queryKey: [...queryKeys.exams(orgId), 'enrollments', exam?.id, exam?.group_id ?? null],
    queryFn: async (): Promise<Enrollment[]> => {
      if (exam?.group_id) {
        return api<Enrollment[]>(
          `/groups/${exam.group_id}/enrollments${qs({ organization_id: orgId })}`,
        )
      }
      const data = await api<Page<{ id: string; full_name: string; grade_level: string }>>(
        `/students${qs({ organization_id: orgId, per_page: 50 })}`,
      )
      return data.items.map((s) => ({
        group_id: '',
        student_id: s.id,
        full_name: s.full_name,
        grade_level: s.grade_level,
        enrolled_at: '',
      }))
    },
    enabled: !!orgId && !!exam,
  })
}

/** MCQ questions WITH answers (teacher view); only for mcq exams. */
export function useExamQuestions(orgId: string | undefined, exam: Exam | null) {
  return useQuery({
    queryKey: [...queryKeys.exams(orgId), 'questions', exam?.id],
    queryFn: () => getExamQuestions(orgId as string, exam?.id as string),
    enabled: !!orgId && !!exam && exam.mode === 'mcq',
  })
}

export interface CreateExamInput {
  title: string
  total_marks: number
  exam_date: string | null
  group_id: string | null
  mode: ExamMode
  forms_url: string | null
  questions: McqQuestionInput[] | null
  kind: 'exam' | 'revision'
}

export function useCreateExam(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (input: CreateExamInput) =>
      api<Exam>(`/exams${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => invalidate(orgId, ['exams']),
  })
}

export function useReplaceExamQuestions(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ examId, questions }: { examId: string; questions: McqQuestionInput[] }) =>
      replaceExamQuestions(orgId as string, examId, questions),
    onSuccess: () => invalidate(orgId, ['exams']),
  })
}

export function useSubmitExamResults(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({
      examId,
      results,
    }: {
      examId: string
      results: Array<{ student_id: string; marks: number }>
    }) =>
      api(`/exams/${examId}/results${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: { results },
      }),
    onSuccess: () => invalidate(orgId, ['exams']),
  })
}

export function useCorrectExamResult(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({
      examId,
      studentId,
      marks,
    }: {
      examId: string
      studentId: string
      marks: number
    }) =>
      api(`/exams/${examId}/results/${studentId}${qs({ organization_id: orgId })}`, {
        method: 'PATCH',
        body: { marks },
      }),
    onSuccess: () => invalidate(orgId, ['exams']),
  })
}

export function useDuplicateExam(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (examId: string) => duplicateExam(orgId as string, examId),
    onSuccess: () => invalidate(orgId, ['exams']),
  })
}

/** On-demand (button) cheating-flags check — a mutation, not a
 *  query, so opening an exam never runs the scan by itself. */
export function useCheatingFlags(orgId: string, examId: string) {
  return useMutation({
    mutationFn: () => getCheatingFlags(orgId, examId),
  })
}

// --- Homework ---------------------------------------------------------------

export function useHomeworkRoster(
  orgId: string | undefined,
  homeworkId: string | undefined,
) {
  return useQuery({
    queryKey: [...queryKeys.homework(orgId), 'roster', homeworkId],
    queryFn: () =>
      api<HomeworkRoster>(
        `/homework/${homeworkId}/roster${qs({ organization_id: orgId })}`,
      ),
    enabled: !!orgId && !!homeworkId,
  })
}

/**
 * Student/parent status view: one submissions query per listed
 * homework (backend scopes rows: student = own, parent = linked
 * children). Each is its own cached query, so one failing homework
 * never hides the rest — the old sequential loop, now structural.
 */
export function useHomeworkSubmissionMap(
  orgId: string | undefined,
  homeworkIds: string[],
  enabled: boolean,
) {
  const results = useQueries({
    queries: homeworkIds.map((homeworkId) => ({
      queryKey: [...queryKeys.homework(orgId), 'submissions', homeworkId],
      queryFn: () =>
        api<Page<HomeworkSubmission>>(
          `/homework/${homeworkId}/submissions${qs({ organization_id: orgId, per_page: 50 })}`,
        ),
      enabled: !!orgId && enabled,
    })),
  })
  const byHomework: Record<string, HomeworkSubmission[]> = {}
  homeworkIds.forEach((homeworkId, i) => {
    const items = results[i]?.data?.items
    if (items) byHomework[homeworkId] = items
  })
  return byHomework
}

export interface CreateHomeworkInput {
  group_id: string
  title: string
  description: string | null
  due_date: string | null
  total_marks: number
  model_answer: string | null
}

export function useCreateHomework(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (input: CreateHomeworkInput) =>
      api<Homework>(`/homework${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => invalidate(orgId, ['homework']),
  })
}

export function useDeleteHomework(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (homeworkId: string) =>
      api(`/homework/${homeworkId}${qs({ organization_id: orgId })}`, {
        method: 'DELETE',
      }),
    onSuccess: () => invalidate(orgId, ['homework']),
  })
}

export function useMarkHomework(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({
      homeworkId,
      studentId,
      mark,
      feedback,
    }: {
      homeworkId: string
      studentId: string
      mark: HomeworkMark
      feedback: string | null
    }) =>
      api(
        `/homework/${homeworkId}/submissions/${studentId}/mark${qs({ organization_id: orgId })}`,
        { method: 'PATCH', body: { mark, feedback } },
      ),
    onSuccess: () => invalidate(orgId, ['homework']),
  })
}

export function useNotifyHomeworkParent(orgId: string | undefined) {
  return useMutation({
    mutationFn: ({
      homeworkId,
      studentId,
    }: {
      homeworkId: string
      studentId: string
    }) =>
      api<HomeworkNotifyParentResult>(
        `/homework/${homeworkId}/submissions/${studentId}/notify-parent${qs({ organization_id: orgId })}`,
        { method: 'POST' },
      ),
  })
}

export function useSubmitHomeworkAnswer(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ homeworkId, content }: { homeworkId: string; content: string }) =>
      api<HomeworkSubmission>(
        `/homework/${homeworkId}/submissions${qs({ organization_id: orgId })}`,
        { method: 'POST', body: { content } },
      ),
    onSuccess: () => invalidate(orgId, ['homework']),
  })
}

/** Upload ONE photo/PDF with progress (UploadField calls per file). */
export function useUploadHomeworkFile(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({
      homeworkId,
      file,
      onProgress,
    }: {
      homeworkId: string
      file: File
      onProgress: (percent: number) => void
    }) => {
      const form = new FormData()
      form.append('file', file)
      return uploadWithProgress<HomeworkSubmission>(
        `/homework/${homeworkId}/submissions/file${qs({ organization_id: orgId })}`,
        form,
        { onProgress },
      )
    },
    onSuccess: () => invalidate(orgId, ['homework']),
  })
}

export function useDeleteHomeworkFile(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ homeworkId, fileId }: { homeworkId: string; fileId: string }) =>
      api<HomeworkSubmission>(
        `/homework/${homeworkId}/submissions/files/${fileId}${qs({ organization_id: orgId })}`,
        { method: 'DELETE' },
      ),
    onSuccess: () => invalidate(orgId, ['homework']),
  })
}

/**
 * Fetch one submitted file as a blob object URL (cookie auth — the
 * api() helper only parses JSON). Used for inline view, thumbnails
 * and download; bytes are auth-checked server-side. The caller owns
 * the URL and must revoke it.
 */
export async function fetchHomeworkFileUrl(
  orgId: string | undefined,
  homeworkId: string,
  studentId: string,
  fileId: string,
): Promise<string> {
  const res = await fetch(
    `${API_URL}/homework/${homeworkId}/submissions/${studentId}/files/${fileId}${qs({ organization_id: orgId })}`,
    { credentials: 'include' },
  )
  if (!res.ok) throw new Error('homework-file')
  return URL.createObjectURL(await res.blob())
}

// --- Lessons ----------------------------------------------------------------

export interface CreateLessonLinkInput {
  title: string
  source_type: 'drive' | 'youtube'
  source_url: string
  group_id: string | null
}

export function useCreateLessonLink(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (input: CreateLessonLinkInput) =>
      api<LearningMaterial>(`/learning-materials/link${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => invalidate(orgId, ['lessons']),
  })
}

export function useUploadLesson(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({
      title,
      groupId,
      file,
    }: {
      title: string
      groupId: string
      file: File
    }) => {
      const form = new FormData()
      form.append('file', file)
      form.append('title', title)
      if (groupId) form.append('group_id', groupId)
      return api<LearningMaterial>(
        `/learning-materials/upload${qs({ organization_id: orgId })}`,
        { method: 'POST', formData: form },
      )
    },
    onSuccess: () => invalidate(orgId, ['lessons']),
  })
}

export function useDeleteLesson(orgId: string | undefined) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (materialId: string) =>
      api(`/learning-materials/${materialId}${qs({ organization_id: orgId })}`, {
        method: 'DELETE',
      }),
    onSuccess: () => invalidate(orgId, ['lessons']),
  })
}
