import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Copy, Plus } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import { useAuth } from '../lib/auth'
import { ApiError } from '../lib/api'
import { apiErrorLabel, fmt, useLang, gradeLabel } from '../lib/i18n'
import { formatDate } from '../lib/format'
import { useExamResults, useExams } from '../lib/queries'
import { useGroupsPicker } from '../lib/queries-students'
import {
  useCorrectExamResult,
  useCreateExam,
  useDuplicateExam,
  useExamEnrollments,
  useExamQuestions,
  useGradeSummaryTab,
  useReplaceExamQuestions,
  useSubmitExamResults,
} from '../lib/queries-finance'
import McqEditor from '../components/McqEditor'
import { DataTable } from '../components/DataTable'
import { StudentPicker } from '../components/StudentPicker'
import CheatingFlagsPanel from '../components/CheatingFlagsPanel' // Phase 23B
import {
  blankQuestion,
  isFormsUrl,
  validateMcqQuestions,
  type McqQuestionInput,
} from '../lib/phase19'
import type { Exam } from '../lib/types'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Pagination,
  PercentText,
  Select,
  Skeleton,
  SkeletonRows,
  Spinner,
  useClientPage,
} from '../components/ui'
import { ConfirmDialog } from '../components/ConfirmDialog'

type Tab = 'list' | 'summary'

export default function Exams() {
  const { org, canManageStudents, role, assistantJob, user } = useAuth()
  const { t, lang } = useLang()
  const orgId = org?.organizationId
  const [tab, setTab] = useState<Tab>('list')
  const [page, setPage] = useState(1)
  const [resultsPage, setResultsPage] = useState(1)
  const [groupFilter, setGroupFilter] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [pendingCorrect, setPendingCorrect] = useState<{ studentId: string; name: string; total: number; value: string } | null>(null)
  const createFormRef = useRef<HTMLDivElement>(null)
  const titleInputRef = useRef<HTMLInputElement | null>(null)
  const [mcqQuestions, setMcqQuestions] = useState<McqQuestionInput[]>([blankQuestion()])
  const [selected, setSelected] = useState<Exam | null>(null)
  const [marks, setMarks] = useState<Record<string, string>>({})
  // General-exam marks: students added via search picker, one row
  // each — never a 3,000-input roster (see useExamEnrollments).
  const [pickedStudents, setPickedStudents] = useState<
    { student_id: string; full_name: string }[]
  >([])
  const [editingQuestions, setEditingQuestions] = useState(false)
  const [editQuestions, setEditQuestions] = useState<McqQuestionInput[]>([])
  const [questionsLocked, setQuestionsLocked] = useState(false)
  const [sumPage, setSumPage] = useState(1)

  // Per-section queries: list / summary / dialog sections each
  // load and fail on their own; summary only when its tab opens.
  const groupsQ = useGroupsPicker(orgId)
  const groups = groupsQ.data ?? []
  const examsQ = useExams(orgId, {
    group_id: groupFilter || undefined,
    page,
    per_page: 20,
  })
  const exams = examsQ.data ?? null
  const summaryQ = useGradeSummaryTab(
    orgId,
    { group_id: groupFilter || undefined, page: sumPage },
    tab === 'summary',
  )
  const summary = summaryQ.data ?? null
  const resultsQ = useExamResults(orgId, selected?.id, resultsPage)
  const results = resultsQ.data ?? null
  const enrollmentsQ = useExamEnrollments(orgId, selected)
  const enrollments = enrollmentsQ.data ?? []
  const marksRoster = selected?.group_id ? enrollments : pickedStudents
  // Render 50 mark inputs/page (group of 100 = 2 pages); marks
  // state survives paging, so Save still sends every entered mark.
  const marksPager = useClientPage(marksRoster, 50)
  const questionsQ = useExamQuestions(orgId, selected)
  const questions = questionsQ.data ?? null
  const errorOf = (q: { isError: boolean; error: unknown }) =>
    q.isError
      ? q.error instanceof Error
        ? apiErrorLabel(t, q.error.message)
        : t.unknownError
      : null

  const createExamM = useCreateExam(orgId)
  const replaceQuestionsM = useReplaceExamQuestions(orgId)
  const submitResultsM = useSubmitExamResults(orgId)
  const correctResultM = useCorrectExamResult(orgId)
  const duplicateExamM = useDuplicateExam(orgId)
  const saving = createExamM.isPending
  const dialogBusy =
    replaceQuestionsM.isPending ||
    submitResultsM.isPending ||
    correctResultM.isPending ||
    duplicateExamM.isPending

  // Owner bug Dec 11: who may create, mirrored from the backend
  // (_exam_write_scope): OWNER/ADMIN any exam, TEACHER only their own
  // group's exam (an organization-wide "general" exam is a 403 for a
  // teacher), a grades/all assistant org-wide. The form used to
  // default EVERYONE to the general exam, so a teacher's save was
  // rejected — with the error in a banner above the form, off-screen
  // on a phone. Offer only what the backend will accept.
  const canCreateExam =
    canManageStudents ||
    (role === 'ASSISTANT' && (assistantJob === 'grades' || assistantJob === 'all'))
  const isTeacherOnly = role === 'TEACHER'
  const selectableGroups = isTeacherOnly
    ? groups.filter((g) => g.teacher_user_id === user?.id)
    : groups

  // Create-exam form: RHF + Zod (Students pattern). Mode-specific
  // rules (Forms URL, MCQ questions, teacher group) stay in the
  // submit handler; every failure lands in the in-form alert next
  // to Save (owner bug Dec 11 — never only a banner off-screen).
  const examSchema = useMemo(
    () =>
      z.object({
        title: z.string().trim().min(1, t.examTitleRequired),
        totalMarks: z
          .string()
          .refine((v) => Number(v) > 0, t.examTotalMarksRequired),
        examDate: z.string(),
        groupId: z.string(),
        mode: z.enum(['manual', 'forms', 'mcq']),
        formsUrl: z.string(),
        kind: z.enum(['exam', 'revision']),
      }),
    [t],
  )
  type ExamFormValues = z.infer<typeof examSchema>
  const examForm = useForm<ExamFormValues>({
    resolver: zodResolver(examSchema),
    defaultValues: {
      title: '',
      totalMarks: '10',
      examDate: '',
      groupId: '',
      mode: 'manual',
      formsUrl: '',
      kind: 'exam',
    },
  })
  const examMode = examForm.watch('mode')
  const titleField = examForm.register('title')
  const examGroupId = examForm.watch('groupId')

  const openCreate = () => {
    setFormError(null)
    setSuccess(null)
    // Teacher: preselect their own group instead of the forbidden
    // general exam (groups may still be loading — the effect below
    // fills it in when they arrive).
    if (isTeacherOnly && !examForm.getValues('groupId') && selectableGroups.length > 0) {
      examForm.setValue('groupId', selectableGroups[0].id)
    }
    setShowCreate(true)
  }

  // When the form opens, bring it into view and focus the title —
  // on a phone it renders below the tabs + group filter, so a tap on
  // «إضافة امتحان» could look like nothing happened.
  useEffect(() => {
    if (!showCreate) return
    // Preset today AFTER the form mounts: setValue on an
    // unregistered field does not reach the date input.
    if (!examForm.getValues('examDate')) {
      const now = new Date()
      examForm.setValue(
        'examDate',
        `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
      )
    }
    const el = createFormRef.current
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    titleInputRef.current?.focus({ preventScroll: true })
  }, [showCreate])

  useEffect(() => {
    if (showCreate && isTeacherOnly && !examGroupId && selectableGroups.length > 0) {
      examForm.setValue('groupId', selectableGroups[0].id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCreate, isTeacherOnly, examGroupId, selectableGroups])

  const openExam = (exam: Exam) => {
    setSelected(exam); setResultsPage(1)
    setMarks({}); setPickedStudents([])
    setEditingQuestions(false)
    setEditQuestions([])
    setQuestionsLocked(false)
  }

  const mcqErrorText = (err: NonNullable<ReturnType<typeof validateMcqQuestions>>): string => {
    switch (err.kind) {
      case 'no_questions':
        return t.mcqNeedQuestion
      case 'empty_text':
        return fmt(t.mcqQuestionEmpty, { n: err.index + 1 })
      case 'too_few_options':
        return fmt(t.mcqOptionsFew, { n: err.index + 1 })
      case 'empty_option':
        return fmt(t.mcqOptionEmpty, { n: err.index + 1 })
      case 'no_correct':
        return fmt(t.mcqNoCorrect, { n: err.index + 1 })
    }
  }

  const modeBadge = (mode?: string): string => {
    if (mode === 'forms') return t.examModeBadgeForms
    if (mode === 'mcq') return t.examModeBadgeMcq
    return t.examModeBadgeManual
  }

  const fail = (message: string) => {
    setFormError(message)
    toast.error(message)
  }

  const saveQuestions = async () => {
    if (!orgId || !selected || dialogBusy) return
    const err = validateMcqQuestions(editQuestions)
    if (err) {
      setFormError(mcqErrorText(err))
      return
    }
    setFormError(null)
    try {
      await replaceQuestionsM.mutateAsync({
        examId: selected.id,
        questions: editQuestions,
      })
      setEditingQuestions(false)
      toast.success(t.questionsSaved)
    } catch (err) {
      // 422 = locked: students have submitted (or results exist).
      if (err instanceof ApiError && err.status === 422) {
        setQuestionsLocked(true)
        setEditingQuestions(false)
        setFormError(t.questionsLocked)
      } else {
        setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      }
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const createExam = examForm.handleSubmit(
    async (values) => {
      if (!orgId || saving) return
      if (isTeacherOnly && !values.groupId) {
        fail(selectableGroups.length === 0 ? t.examNoOwnGroup : t.examGroupRequired)
        return
      }
      // Phase 19: mode-specific validation before the request.
      if (values.mode === 'forms' && !isFormsUrl(values.formsUrl)) {
        fail(t.mcqInvalidUrl)
        return
      }
      if (values.mode === 'mcq') {
        const err = validateMcqQuestions(mcqQuestions)
        if (err) {
          fail(mcqErrorText(err))
          return
        }
      }
      setFormError(null)
      try {
        const created = await createExamM.mutateAsync({
          title: values.title.trim(),
          total_marks: Number(values.totalMarks),
          exam_date: values.examDate || null,
          group_id: values.groupId || null,
          mode: values.mode,
          forms_url: values.mode === 'forms' ? values.formsUrl.trim() : null,
          questions: values.mode === 'mcq' ? mcqQuestions : null,
          kind: values.kind,
        })
        // Clear the fields but keep the date: reset() would also
        // blank the (detached) date input, and reopening presets
        // today again anyway.
        examForm.setValue('title', '')
        examForm.setValue('totalMarks', '10')
        examForm.setValue('groupId', '')
        examForm.setValue('mode', 'manual')
        examForm.setValue('formsUrl', '')
        examForm.setValue('kind', 'exam')
        setMcqQuestions([blankQuestion()])
        setShowCreate(false)
        // Visible proof it worked, and land on the list where the new
        // exam actually shows (a group filter / summary tab / later
        // page used to hide the just-created exam completely).
        toast.success(
          fmt(t.examCreated, { title: created.title }) +
            (created.mode === 'manual' ? ` — ${t.examCreatedManualNext}` : ''),
        )
        setTab('list')
        setGroupFilter('')
        setPage(1)
      } catch (err) {
        fail(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      }
    },
    (errors) => {
      // Zod failures surface in the same in-form alert next to Save.
      const first = errors.title ?? errors.totalMarks
      if (first?.message) fail(first.message)
      if (errors.title) titleInputRef.current?.focus()
    },
  )

  const submitResults = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !selected || dialogBusy) return
    setFormError(null)
    setSuccess(null)
    const resultsBody = marksRoster
      .filter((en) => marks[en.student_id] !== undefined && marks[en.student_id] !== '')
      .map((en) => ({ student_id: en.student_id, marks: Number(marks[en.student_id]) }))
    if (resultsBody.length === 0) {
      setFormError(t.enterAtLeastOne)
      return
    }
    try {
      await submitResultsM.mutateAsync({ examId: selected.id, results: resultsBody })
      const doneMsg = fmt(t[resultsBody.length === 1 ? 'resultsRecordedOne' : 'resultsRecordedOther'], { count: resultsBody.length })
      setSuccess(doneMsg)
      toast.success(doneMsg)
      setMarks({}); setPickedStudents([])
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const correctResult = async (studentId: string, newMarks: string) => {
    if (!orgId || !selected || dialogBusy) return
    setFormError(null)
    try {
      await correctResultM.mutateAsync({
        examId: selected.id,
        studentId,
        marks: Number(newMarks),
      })
      toast.success(t.gradeRecorded)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  if (!orgId) {
    return <PageHeader title={t.exams} subtitle={t.noOrgShort} />
  }

  return (
    <div>
      <ConfirmDialog open={pendingCorrect !== null} onOpenChange={(o) => !o && setPendingCorrect(null)} title={pendingCorrect ? fmt(t.correctPrompt, { name: pendingCorrect.name, total: pendingCorrect.total }) : ''} busy={dialogBusy} onConfirm={async () => { if (pendingCorrect && pendingCorrect.value !== '') await correctResult(pendingCorrect.studentId, pendingCorrect.value); setPendingCorrect(null) }}>
        <Input type="number" inputMode="decimal" min="0" value={pendingCorrect?.value ?? ''} onChange={(e) => setPendingCorrect((p) => (p ? { ...p, value: e.target.value } : p))} aria-label={t.correct} />
      </ConfirmDialog>
      <PageHeader
        title={t.exams}
        subtitle={t.examsSubtitle}
        actions={
          canCreateExam ? (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" /> {t.addExam}
            </Button>
          ) : undefined
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        <Button variant={tab === 'list' ? 'primary' : 'secondary'} className="flex-1 px-3 sm:flex-none" onClick={() => setTab('list')}>
          {t.examsCount}
        </Button>
        <Button variant={tab === 'summary' ? 'primary' : 'secondary'} className="flex-1 px-3 sm:flex-none" onClick={() => setTab('summary')}>
          {t.gradesSummaryTab}
        </Button>
      </div>

      {examsQ.isPending && <Skeleton className="mb-4 h-[104px] w-full rounded-3xl" />}
      {exams && (
        <Card variant="hero" className="animate-fade-up mb-4 p-5">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-[13px] font-medium text-muted">{t.examsCount}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums text-text"><bdi>{exams.total}</bdi></p>
            </div>
            <div>
              <p className="text-[13px] font-medium text-muted">{t.groups}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums text-text"><bdi>{groups.length}</bdi></p>
            </div>
          </div>
        </Card>
      )}

      <Card className="mb-4 p-4">
        <Field label={t.filterByGroup}>
          <Select value={groupFilter} onChange={(e) => { setGroupFilter(e.target.value); setPage(1); setSumPage(1) }} className="w-full sm:w-64">
            <option value="">{t.allGroupsPlusGeneral}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} · {gradeLabel(t, g.grade_level)}
              </option>
            ))}
          </Select>
        </Field>
      </Card>

      {formError && !showCreate && (
        <div role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-soft-text">
          {formError}
        </div>
      )}
      {success && (
        <div role="status" className="mb-4 rounded-xl border border-success/30 bg-success-soft px-3 py-2 text-sm text-success-soft-text">
          {success}
        </div>
      )}

      {showCreate && (
        <Card className="mb-4 scroll-mt-24 p-5">
          <div ref={createFormRef} className="scroll-mt-24" />
          <h2 className="mb-4 font-bold text-text">{t.addExamTitle}</h2>
          <form onSubmit={createExam} noValidate className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <Field label={t.examTitle}>
                <Input
                  {...titleField}
                  ref={(el) => {
                    titleField.ref(el)
                    titleInputRef.current = el
                  }}
                />
              </Field>
            </div>
            <Field label={t.totalMarks}>
              <Input
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                {...examForm.register('totalMarks')}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label={t.examDate}>
              <Input
                type="date"
                lang={lang === 'ar' ? 'ar-EG' : 'en'}
                {...examForm.register('examDate')}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <p className="sm:col-span-2 -mt-1 text-xs text-muted lg:col-span-4">
              {t.examDateHint}
            </p>
            <div className="sm:col-span-2">
            <Field label={t.groupOrGeneral}>
              <Select {...examForm.register('groupId')}>
                {isTeacherOnly ? (
                  <option value="">{t.examPickGroup}</option>
                ) : (
                  <option value="">{t.generalExam}</option>
                )}
                {selectableGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} · {gradeLabel(t, g.grade_level)}
                  </option>
                ))}
              </Select>
            </Field>
            </div>
            <div className="sm:col-span-2">
            <Field label={t.examMode}>
              <Select {...examForm.register('mode')} className="sm:col-span-2">
                <option value="manual">{t.examModeManual}</option>
                <option value="forms">{t.examModeForms}</option>
                <option value="mcq">{t.examModeMcq}</option>
              </Select>
            </Field>
            </div>
            {examMode === 'manual' && (
              <p className="sm:col-span-2 text-xs text-muted lg:col-span-4">
                {t.examModeManualHint}
              </p>
            )}
            {examMode === 'mcq' && (
              <p className="sm:col-span-2 text-xs text-muted lg:col-span-4">
                {t.examModeMcqHint}
              </p>
            )}
            {isTeacherOnly && selectableGroups.length === 0 && (
              <p className="sm:col-span-2 text-xs font-semibold text-danger lg:col-span-4">
                {t.examNoOwnGroup}
              </p>
            )}
            {/* Phase 21C: regular exam or revision quiz — same
                builder, the kind only decides the student's view. */}
            <div className="sm:col-span-2">
            <Field label={t.examKind}>
              <Select {...examForm.register('kind')} className="sm:col-span-2">
                <option value="exam">{t.examKindExam}</option>
                <option value="revision">{t.examKindRevision}</option>
              </Select>
            </Field>
            </div>
            {examMode === 'forms' && (
              <div className="sm:col-span-2 lg:col-span-4">
                <Field label={t.formsUrlLabel}>
                  <Input
                    type="url"
                    {...examForm.register('formsUrl')}
                    placeholder="https://forms.gle/…"
                    dir="ltr"
                    className="ltr text-left"
                  />
                </Field>
                <p className="mt-1 text-xs text-muted">{t.formsUrlHint}</p>
              </div>
            )}
            {examMode === 'mcq' && (
              <div className="sm:col-span-2 lg:col-span-4">
                <h3 className="mb-2 font-semibold text-text">{t.mcqQuestions}</h3>
                <McqEditor value={mcqQuestions} onChange={setMcqQuestions} />
              </div>
            )}
            {formError && (
              <div
                role="alert"
                className="rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm font-semibold text-danger-soft-text sm:col-span-2 lg:col-span-4"
              >
                {formError}
              </div>
            )}
            <div className="sticky bottom-20 sm:col-span-2 flex items-end gap-2 bg-surface py-2 lg:bottom-4 lg:col-span-4">
              <Button type="submit" disabled={saving}>
                {t.saveExam}
              </Button>
              <Button variant="secondary" type="button" onClick={() => setShowCreate(false)}>
                {t.cancel}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {tab === 'list' && (
        <>
          {examsQ.isPending ? (
            <SkeletonRows rows={4} />
          ) : errorOf(examsQ) ? (
            <ErrorBox message={errorOf(examsQ) as string} onRetry={() => void examsQ.refetch()} />
          ) : exams && exams.items.length > 0 ? (
            <Card>
              <DataTable label={t.exams} minWidthClassName="min-w-[36rem]">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableExam}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.examMode}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableGroup}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.totalMarks}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableDate}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exams.items.map((ex) => (
                      <tr
                        key={ex.id}
                        className="cursor-pointer border-b border-border hover:bg-surface-muted"
                        onClick={() => openExam(ex)}
                      >
                        <td className="min-w-[10rem] break-words px-4 py-3 font-medium text-text">
                          {ex.title}
                          {/* Phase 21C: revision quizzes carry their
                              own badge so the teacher sees at a
                              glance which rows are revision. */}
                          {ex.kind === 'revision' && (
                            <Badge tone="accent" className="ms-2">
                              {t.revisionBadge}
                            </Badge>
                          )}
                        </td>
                        <td className="px-4 py-3 text-muted">
                          <Badge>
                            {modeBadge(ex.mode)}
                            {ex.mode === 'mcq' && ex.question_count
                              ? ` · ${fmt(ex.question_count === 1 ? t.questionCountOne : t.questionCountOther, { count: ex.question_count })}`
                              : ''}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-muted">{ex.group_name ?? t.general}</td>
                        <td className="px-4 py-3 text-muted">{ex.total_marks}</td>
                        <td className="px-4 py-3 text-muted">
                          {ex.exam_date ? formatDate(ex.exam_date, lang) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
              </DataTable>
              <Pagination page={page} perPage={20} total={exams.total} onPage={setPage} />
            </Card>
          ) : (
            <Card>
              <EmptyState
                message={groupFilter ? t.empty : t.noExamsYet}
                action={canCreateExam && !groupFilter ? <Button onClick={openCreate}>{t.addExam}</Button> : undefined}
              />
            </Card>
          )}
        </>
      )}

      {tab === 'summary' && (
        <Card>
          {summaryQ.isPending ? (
            <SkeletonRows rows={4} />
          ) : errorOf(summaryQ) && !summary ? (
            <ErrorBox message={errorOf(summaryQ) as string} onRetry={() => void summaryQ.refetch()} />
          ) : summary && summary.items.length > 0 ? (
            <>
              <DataTable label={t.summaryTab} minWidthClassName="min-w-[36rem]">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableStudent}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableExamsTaken}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.tableObtained}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.totalMarksShort}</th>
                      <th scope="col" className="px-4 py-3 text-start font-medium">{t.avgPercentage}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.items.map((row) => (
                      <tr key={row.student_id} className="border-b border-border">
                        <td className="px-4 py-3 font-medium text-text">{row.full_name}</td>
                        <td className="px-4 py-3 text-muted">{row.exams_taken}</td>
                        <td className="px-4 py-3 text-muted">{row.total_obtained}</td>
                        <td className="px-4 py-3 text-muted">{row.total_marks}</td>
                        <td className="px-4 py-3 text-muted">
                          <PercentText
                            rate={
                              row.average_percentage === null
                                ? null
                                : row.average_percentage / 100
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
              </DataTable>
              <Pagination page={sumPage} perPage={20} total={summary.total} onPage={setSumPage} />
            </>
          ) : (
            <EmptyState message={t.noGradesYet} />
          )}
        </Card>
      )}

      {selected && (
        <Dialog open onOpenChange={(v) => !v && setSelected(null)}>
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle className="pe-12 leading-snug [overflow-wrap:anywhere]">{selected.title}</DialogTitle>
              <DialogDescription>
                {t.totalMarks}: {selected.total_marks} · {selected.group_name ?? t.generalExam}
              </DialogDescription>
            </DialogHeader>

            {canManageStudents && (
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  disabled={dialogBusy}
                  onClick={async () => {
                    if (!orgId || dialogBusy) return
                    try {
                      await duplicateExamM.mutateAsync(selected.id)
                      toast.success(t.examDuplicated)
                    } catch (err) {
                      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
                    }
                  }}
                >
                  <Copy className="h-4 w-4" /> {t.duplicateExamBtn}
                </Button>
              </div>
            )}

            {/* Phase 19: forms exam — students take it on Google Forms,
                grades are entered manually from the form's responses. */}
            {selected.mode === 'forms' && selected.forms_url && (
              <div className="rounded-xl border border-border bg-surface-muted/50 p-4">
                <a
                  href={selected.forms_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-12 items-center font-semibold text-text underline-offset-4 hover:underline"
                >
                  {t.formsOpenLink} ↗
                </a>
                <p className="mt-1 text-sm text-muted">{t.formsGradesHint}</p>
              </div>
            )}

            {/* Phase 23B (§23.7): cheating flags, review only. */}
            {selected.mode === 'mcq' && orgId && (
              <CheatingFlagsPanel orgId={orgId} examId={selected.id} />
            )}

            {/* Phase 19: MCQ questions with answers (teacher view) —
                editable until submissions lock them (422). */}
            {selected.mode === 'mcq' && (
              <div className="rounded-xl border border-border p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold text-text">
                    {t.mcqQuestions}
                    {questions ? ` (${questions.questions.length})` : ''}
                  </h3>
                  {canManageStudents && !editingQuestions && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setEditQuestions(
                          (questions?.questions ?? []).map((q) => ({
                            question_text: q.question_text,
                            options: [...q.options],
                            correct_option: q.correct_option,
                          })),
                        )
                        setEditingQuestions(true)
                      }}
                    >
                      {t.editQuestions}
                    </Button>
                  )}
                </div>
                {questionsQ.isPending ? (
                  <Spinner />
                ) : editingQuestions ? (
                  <div className="space-y-3">
                    <McqEditor value={editQuestions} onChange={setEditQuestions} />
                    <div className="flex gap-2">
                      <Button disabled={dialogBusy} onClick={() => void saveQuestions()}>{t.save}</Button>
                      <Button variant="secondary" onClick={() => setEditingQuestions(false)}>
                        {t.cancel}
                      </Button>
                    </div>
                  </div>
                ) : questionsLocked ? (
                  <p className="text-sm text-muted">{t.questionsLocked}</p>
                ) : questions && questions.questions.length > 0 ? (
                  <ol className="list-decimal space-y-3 ps-5 text-sm">
                    {questions.questions.map((q) => (
                      <li key={q.id}>
                        <p className="font-medium text-text [overflow-wrap:anywhere]">{q.question_text}</p>
                        <ul className="mt-1 space-y-0.5">
                          {q.options.map((opt, oi) => (
                            <li
                              key={oi}
                              className={oi === q.correct_option ? 'font-semibold text-success' : 'text-muted'}
                            >
                              {oi === q.correct_option ? '✓ ' : ''}
                              {opt}
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ol>
                ) : errorOf(questionsQ) ? (
                  <ErrorBox message={errorOf(questionsQ) as string} onRetry={() => void questionsQ.refetch()} />
                ) : (
                  <p className="text-sm text-faint">{t.noResultsYet}</p>
                )}
              </div>
            )}

            <h3 className="mb-2 font-semibold text-text">{t.recordedResults}</h3>
            {resultsQ.isPending ? (
              <Spinner />
            ) : errorOf(resultsQ) ? (
              <ErrorBox message={errorOf(resultsQ) as string} onRetry={() => void resultsQ.refetch()} />
            ) : results && results.items.length > 0 ? (
              <div className="mb-6">
                <DataTable label={t.recordedResults} minWidthClassName="min-w-[36rem]" maxHeightClassName="">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th scope="col" className="px-3 py-2 text-start font-medium">{t.tableStudent}</th>
                      <th scope="col" className="px-3 py-2 text-start font-medium">{t.tableGrade}</th>
                      <th scope="col" className="px-3 py-2 text-start font-medium">{t.tableRate}</th>
                      <th scope="col" className="px-3 py-2 text-start font-medium">{t.correct}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.items.map((r) => (
                      <tr key={r.id} className="border-b border-border">
                        <td className="px-3 py-2 font-medium text-text">
                          {r.student_name ?? '—'}
                        </td>
                        <td className="px-3 py-2 text-muted">
                          {r.marks} / {r.total_marks}
                        </td>
                        <td className="px-3 py-2 text-muted">
                          <PercentText
                            rate={r.percentage === null ? null : r.percentage / 100}
                          />
                        </td>
                        <td className="px-3 py-2">
                          {canManageStudents && (
                            <button
                              className="inline-flex min-h-12 items-center text-sm font-semibold text-text underline-offset-4 hover:underline"
                              onClick={() =>
                                setPendingCorrect({
                                  studentId: r.student_id,
                                  name: r.student_name ?? '',
                                  total: r.total_marks,
                                  value: String(r.marks),
                                })
                              }
                            >
                              {t.correct}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
                {results.total > 20 && (
                  <Pagination page={resultsPage} perPage={20} total={results.total} onPage={setResultsPage} />
                )}
              </div>
            ) : (
              <p className="mb-6 text-sm text-faint">{t.noResultsYet}</p>
            )}

            {canManageStudents && (selected.group_id ? enrollments.length > 0 : true) && (
              <form onSubmit={submitResults}>
                <h3 className="mb-2 font-semibold text-text">{t.bulkEntry}</h3>
                {!selected.group_id && (
                  <StudentPicker
                    orgId={orgId}
                    value=""
                    onChange={(id, student) => {
                      if (!id || !student) return
                      setPickedStudents((prev) =>
                        prev.some((x) => x.student_id === id)
                          ? prev
                          : [...prev, { student_id: id, full_name: student.full_name }],
                      )
                    }}
                    placeholder={t.pickStudent}
                    ariaLabel={t.pickStudent}
                    excludeIds={new Set(pickedStudents.map((x) => x.student_id))}
                    className="mb-3 max-w-md"
                  />
                )}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {marksPager.pageItems.map((en) => (
                    <label key={en.student_id} className="flex items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1 break-words font-medium text-text">
                        {en.full_name}
                      </span>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        max={selected.total_marks}
                        value={marks[en.student_id] ?? ''}
                        onChange={(e) =>
                          setMarks((m) => ({ ...m, [en.student_id]: e.target.value }))
                        }
                        placeholder={fmt(t.outOfTotal, { total: selected.total_marks })}
                        dir="ltr"
                        className="ltr w-28 shrink-0 text-left"
                      />
                    </label>
                  ))}
                </div>
                {marksPager.total > marksPager.perPage && (
                  <Pagination page={marksPager.page} perPage={marksPager.perPage} total={marksPager.total} onPage={marksPager.setPage} />
                )}
                <Button type="submit" className="mt-4" disabled={dialogBusy}>
                  {t.saveGrades}
                </Button>
              </form>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
