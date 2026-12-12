import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Copy, Plus } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import { useAuth } from '../lib/auth'
import { api, ApiError, qs } from '../lib/api'
import { apiErrorLabel, fmt, useLang, gradeLabel } from '../lib/i18n'
import { formatDate } from '../lib/format'
import { duplicateExam } from '../lib/teacherHub'
import McqEditor from '../components/McqEditor'
import CheatingFlagsPanel from '../components/CheatingFlagsPanel' // Phase 23B
import {
  blankQuestion,
  getExamQuestions,
  isFormsUrl,
  replaceExamQuestions,
  validateMcqQuestions,
  type ExamMode,
  type ExamQuestions,
  type McqQuestionInput,
} from '../lib/phase19'
import type {
  Enrollment,
  Exam,
  ExamResult,
  GradeSummaryRow,
  Group,
  Page,
} from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Pagination,
  Select,
  Spinner,
} from '../components/ui'
import { ConfirmDialog } from '../components/ConfirmDialog'

type Tab = 'list' | 'summary'

export default function Exams() {
  const { org, canManageStudents, role, assistantJob, user } = useAuth()
  const { t, lang } = useLang()
  const [tab, setTab] = useState<Tab>('list')
  const [exams, setExams] = useState<Page<Exam> | null>(null)
  const [page, setPage] = useState(1)
  const [groups, setGroups] = useState<Group[]>([])
  const [groupFilter, setGroupFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dialogBusy, setDialogBusy] = useState(false)
  const [pendingCorrect, setPendingCorrect] = useState<{ studentId: string; name: string; total: number; value: string } | null>(null)
  const createFormRef = useRef<HTMLDivElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)

  // Create exam form.
  const [title, setTitle] = useState('')
  const [totalMarks, setTotalMarks] = useState('10')
  const [examDate, setExamDate] = useState('')
  const [examGroupId, setExamGroupId] = useState('')
  // Phase 19: exam mode — manual (grade entry) / forms (Google Forms
  // link) / mcq (built-in questions with correct answers).
  const [examMode, setExamMode] = useState<ExamMode>('manual')
  const [formsUrl, setFormsUrl] = useState('')
  const [mcqQuestions, setMcqQuestions] = useState<McqQuestionInput[]>([blankQuestion()])
  // Phase 21C: kind — a regular exam, or a revision quiz (same
  // builder, same take + auto-grade flow; the kind only decides
  // where the student sees it).
  const [examKind, setExamKind] = useState<'exam' | 'revision'>('exam')

  // Phase 19: an MCQ exam's questions WITH answers (teacher view).
  const [questions, setQuestions] = useState<ExamQuestions | null>(null)
  const [questionsLoading, setQuestionsLoading] = useState(false)
  const [editingQuestions, setEditingQuestions] = useState(false)
  const [editQuestions, setEditQuestions] = useState<McqQuestionInput[]>([])
  const [questionsLocked, setQuestionsLocked] = useState(false)

  // Selected exam → results.
  const [selected, setSelected] = useState<Exam | null>(null)
  const [results, setResults] = useState<Page<ExamResult> | null>(null)
  const [enrollments, setEnrollments] = useState<Enrollment[]>([])
  const [marks, setMarks] = useState<Record<string, string>>({})

  // Summary.
  const [summary, setSummary] = useState<Page<GradeSummaryRow> | null>(null)
  const [sumPage, setSumPage] = useState(1)

  const orgId = org?.organizationId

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

  const openCreate = () => {
    setFormError(null)
    // Preset today so the native mm/dd/yyyy date field is never a
    // field he must fight before saving (it stays optional).
    if (!examDate) {
      const now = new Date()
      setExamDate(
        `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
      )
    }
    setSuccess(null)
    // Teacher: preselect their own group instead of the forbidden
    // general exam (groups may still be loading — the effect below
    // fills it in when they arrive).
    if (isTeacherOnly && !examGroupId && selectableGroups.length > 0) {
      setExamGroupId(selectableGroups[0].id)
    }
    setShowCreate(true)
  }

  // When the form opens, bring it into view and focus the title —
  // on a phone it renders below the tabs + group filter, so a tap on
  // «إضافة امتحان» could look like nothing happened.
  useEffect(() => {
    if (!showCreate) return
    const el = createFormRef.current
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    titleInputRef.current?.focus({ preventScroll: true })
  }, [showCreate])

  useEffect(() => {
    if (showCreate && isTeacherOnly && !examGroupId && selectableGroups.length > 0) {
      setExamGroupId(selectableGroups[0].id)
    }
  }, [showCreate, isTeacherOnly, examGroupId, selectableGroups])

  const loadGroups = useCallback(async () => {
    if (!orgId) return
    try {
      const data = await api<Page<Group>>(
        `/groups${qs({ organization_id: orgId, per_page: 100 })}`,
      )
      setGroups(data.items)
    } catch {
      setGroups([])
    }
  }, [orgId])

  const loadExams = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const data = await api<Page<Exam>>(
        `/exams${qs({ organization_id: orgId, group_id: groupFilter || undefined, page, per_page: 20 })}`,
      )
      setExams(data)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, groupFilter, page])

  useEffect(() => {
    void loadGroups()
    void loadExams()
  }, [loadGroups, loadExams])

  const loadSummary = useCallback(async () => {
    if (!orgId) return
    try {
      const data = await api<Page<GradeSummaryRow>>(
        `/exams/summary${qs({ organization_id: orgId, group_id: groupFilter || undefined, page: sumPage, per_page: 20 })}`,
      )
      setSummary(data)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }, [orgId, groupFilter, sumPage])

  useEffect(() => {
    if (tab === 'summary') void loadSummary()
  }, [tab, loadSummary])

  const loadResults = useCallback(
    async (exam: Exam) => {
      if (!orgId) return
      try {
        const data = await api<Page<ExamResult>>(
          `/exams/${exam.id}/results${qs({ organization_id: orgId, per_page: 100 })}`,
        )
        setResults(data)
      } catch {
        setResults(null)
      }
      // Enrolled students for bulk entry (org-wide exam → all org students).
      try {
        if (exam.group_id) {
          const data = await api<Enrollment[]>(
            `/groups/${exam.group_id}/enrollments${qs({ organization_id: orgId })}`,
          )
          setEnrollments(data)
        } else {
          const data = await api<Page<{ id: string; full_name: string; grade_level: string }>>(
            `/students${qs({ organization_id: orgId, per_page: 100 })}`,
          )
          setEnrollments(
            data.items.map((s) => ({
              group_id: '',
              student_id: s.id,
              full_name: s.full_name,
              grade_level: s.grade_level,
              enrolled_at: '',
            })),
          )
        }
      } catch {
        setEnrollments([])
      }
    },
    [orgId],
  )

  const loadQuestions = useCallback(
    async (exam: Exam) => {
      if (!orgId || exam.mode !== 'mcq') {
        setQuestions(null)
        return
      }
      setQuestionsLoading(true)
      setQuestionsLocked(false)
      try {
        setQuestions(await getExamQuestions(orgId, exam.id))
      } catch {
        setQuestions(null)
      } finally {
        setQuestionsLoading(false)
      }
    },
    [orgId],
  )

  const openExam = (exam: Exam) => {
    setSelected(exam)
    setMarks({})
    setEditingQuestions(false)
    setEditQuestions([])
    void loadResults(exam)
    void loadQuestions(exam)
  }

  const saveQuestions = async () => {
    if (!orgId || !selected || dialogBusy) return
    const err = validateMcqQuestions(editQuestions)
    if (err) {
      setFormError(mcqErrorText(err))
      return
    }
    setFormError(null)
    setDialogBusy(true)
    try {
      const saved = await replaceExamQuestions(orgId, selected.id, editQuestions)
      setQuestions(saved)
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
    } finally {
      setDialogBusy(false)
    }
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

  const createExam = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || saving) return
    // Owner bug Dec 11: validate here, in plain words, and show the
    // error INSIDE the form next to Save. Native `required` bubbles
    // point at a field that may be scrolled off-screen on a phone,
    // so tapping Save looked like it did nothing.
    const fail = (message: string) => {
      setFormError(message)
      toast.error(message)
    }
    if (!title.trim()) {
      fail(t.examTitleRequired)
      titleInputRef.current?.focus()
      return
    }
    if (!(Number(totalMarks) > 0)) {
      fail(t.examTotalMarksRequired)
      return
    }
    if (isTeacherOnly && !examGroupId) {
      fail(selectableGroups.length === 0 ? t.examNoOwnGroup : t.examGroupRequired)
      return
    }
    // Phase 19: mode-specific validation before the request.
    if (examMode === 'forms' && !isFormsUrl(formsUrl)) {
      fail(t.mcqInvalidUrl)
      return
    }
    if (examMode === 'mcq') {
      const err = validateMcqQuestions(mcqQuestions)
      if (err) {
        fail(mcqErrorText(err))
        return
      }
    }
    setFormError(null)
    setSaving(true)
    try {
      const created = await api<Exam>(`/exams${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: {
          title: title.trim(),
          total_marks: Number(totalMarks),
          exam_date: examDate || null,
          group_id: examGroupId || null,
          mode: examMode,
          forms_url: examMode === 'forms' ? formsUrl.trim() : null,
          questions: examMode === 'mcq' ? mcqQuestions : null,
          kind: examKind,
        },
      })
      setTitle('')
      setTotalMarks('10')
      setExamDate('')
      setExamGroupId('')
      setExamMode('manual')
      setExamKind('exam')
      setFormsUrl('')
      setMcqQuestions([blankQuestion()])
      setShowCreate(false)
      // Visible proof it worked, and land on the list where the new
      // exam actually shows (a group filter / summary tab / later
      // page used to hide the just-created exam completely).
      toast.success(
        fmt(t.examCreated, { title: created.title }) +
          (created.mode === 'manual' ? ` — ${t.examCreatedManualNext}` : ''),
      )
      const needsReset = tab !== 'list' || groupFilter !== '' || page !== 1
      setTab('list')
      setGroupFilter('')
      setPage(1)
      if (!needsReset) await loadExams()
    } catch (err) {
      fail(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setSaving(false)
    }
  }

  const submitResults = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || !selected || dialogBusy) return
    setFormError(null)
    setSuccess(null)
    const resultsBody = enrollments
      .filter((en) => marks[en.student_id] !== undefined && marks[en.student_id] !== '')
      .map((en) => ({ student_id: en.student_id, marks: Number(marks[en.student_id]) }))
    if (resultsBody.length === 0) {
      setFormError(t.enterAtLeastOne)
      return
    }
    setDialogBusy(true)
    try {
      await api(`/exams/${selected.id}/results${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: { results: resultsBody },
      })
      const doneMsg = fmt(t[resultsBody.length === 1 ? 'resultsRecordedOne' : 'resultsRecordedOther'], { count: resultsBody.length })
      setSuccess(doneMsg)
      toast.success(doneMsg)
      setMarks({})
      await loadResults(selected)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setDialogBusy(false)
    }
  }

  const correctResult = async (studentId: string, newMarks: string) => {
    if (!orgId || !selected || dialogBusy) return
    setFormError(null)
    setDialogBusy(true)
    try {
      await api(`/exams/${selected.id}/results/${studentId}${qs({ organization_id: orgId })}`, {
        method: 'PATCH',
        body: { marks: Number(newMarks) },
      })
      await loadResults(selected)
      toast.success(t.gradeRecorded)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setDialogBusy(false)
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

      <div className="mb-4 flex gap-2">
        <Button variant={tab === 'list' ? 'primary' : 'secondary'} onClick={() => setTab('list')}>
          {t.examsCount}
        </Button>
        <Button variant={tab === 'summary' ? 'primary' : 'secondary'} onClick={() => setTab('summary')}>
          {t.gradesSummaryTab}
        </Button>
      </div>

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
        <div role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
          {formError}
        </div>
      )}
      {success && (
        <div role="status" className="mb-4 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
          {success}
        </div>
      )}

      {showCreate && (
        <Card className="mb-4 scroll-mt-24 p-5">
          <div ref={createFormRef} className="scroll-mt-24" />
          <h2 className="mb-4 font-bold text-text">{t.addExamTitle}</h2>
          <form onSubmit={createExam} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="col-span-2">
              <Field label={t.examTitle}>
                <Input
                  ref={titleInputRef}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </Field>
            </div>
            <Field label={t.totalMarks}>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={totalMarks}
                onChange={(e) => setTotalMarks(e.target.value)}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label={t.examDate}>
              <Input
                type="date"
                lang={lang === 'ar' ? 'ar-EG' : 'en'}
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <p className="col-span-2 -mt-1 text-xs text-muted lg:col-span-4">
              {t.examDateHint}
            </p>
            <div className="col-span-2">
            <Field label={t.groupOrGeneral}>
              <Select value={examGroupId} onChange={(e) => setExamGroupId(e.target.value)}>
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
            <div className="col-span-2">
            <Field label={t.examMode}>
              <Select
                value={examMode}
                onChange={(e) => setExamMode(e.target.value as ExamMode)}
                className="sm:col-span-2"
              >
                <option value="manual">{t.examModeManual}</option>
                <option value="forms">{t.examModeForms}</option>
                <option value="mcq">{t.examModeMcq}</option>
              </Select>
            </Field>
            </div>
            {examMode === 'manual' && (
              <p className="col-span-2 text-xs text-muted lg:col-span-4">
                {t.examModeManualHint}
              </p>
            )}
            {examMode === 'mcq' && (
              <p className="col-span-2 text-xs text-muted lg:col-span-4">
                {t.examModeMcqHint}
              </p>
            )}
            {isTeacherOnly && selectableGroups.length === 0 && (
              <p className="col-span-2 text-xs font-semibold text-danger lg:col-span-4">
                {t.examNoOwnGroup}
              </p>
            )}
            {/* Phase 21C: regular exam or revision quiz — same
                builder, the kind only decides the student's view. */}
            <div className="col-span-2">
            <Field label={t.examKind}>
              <Select
                value={examKind}
                onChange={(e) => setExamKind(e.target.value as 'exam' | 'revision')}
                className="sm:col-span-2"
              >
                <option value="exam">{t.examKindExam}</option>
                <option value="revision">{t.examKindRevision}</option>
              </Select>
            </Field>
            </div>
            {examMode === 'forms' && (
              <div className="col-span-2 lg:col-span-4">
                <Field label={t.formsUrlLabel}>
                  <Input
                    type="url"
                    value={formsUrl}
                    onChange={(e) => setFormsUrl(e.target.value)}
                    placeholder="https://forms.gle/…"
                    dir="ltr"
                    className="ltr text-left"
                  />
                </Field>
                <p className="mt-1 text-xs text-muted">{t.formsUrlHint}</p>
              </div>
            )}
            {examMode === 'mcq' && (
              <div className="col-span-2 lg:col-span-4">
                <h3 className="mb-2 font-semibold text-text">{t.mcqQuestions}</h3>
                <McqEditor value={mcqQuestions} onChange={setMcqQuestions} />
              </div>
            )}
            {formError && (
              <div
                role="alert"
                className="rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm font-semibold text-danger col-span-2 lg:col-span-4"
              >
                {formError}
              </div>
            )}
            <div className="sticky bottom-20 col-span-2 flex items-end gap-2 bg-surface py-2 lg:bottom-4 lg:col-span-4">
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
          {loading ? (
            <Spinner />
          ) : error ? (
            <ErrorBox message={error} onRetry={() => void loadExams()} />
          ) : exams && exams.items.length > 0 ? (
            <Card>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th className="px-4 py-3 text-start font-medium">{t.tableExam}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.examMode}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.tableGroup}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.totalMarks}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.tableDate}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exams.items.map((ex) => (
                      <tr
                        key={ex.id}
                        className="cursor-pointer border-b border-border hover:bg-surface-muted"
                        onClick={() => openExam(ex)}
                      >
                        <td className="px-4 py-3 font-medium text-text">
                          {ex.title}
                          {/* Phase 21C: revision quizzes carry their
                              own badge so the teacher sees at a
                              glance which rows are revision. */}
                          {ex.kind === 'revision' && (
                            <span className="ms-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent-soft-text">
                              {t.revisionBadge}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-muted">
                          <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold">
                            {modeBadge(ex.mode)}
                            {ex.mode === 'mcq' && ex.question_count
                              ? ` · ${fmt(ex.question_count === 1 ? t.questionCountOne : t.questionCountOther, { count: ex.question_count })}`
                              : ''}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-muted">{ex.group_name ?? t.general}</td>
                        <td className="px-4 py-3 text-muted">{ex.total_marks}</td>
                        <td className="px-4 py-3 text-muted">
                          {ex.exam_date ? formatDate(ex.exam_date, lang) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
          {summary && summary.items.length > 0 ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th className="px-4 py-3 text-start font-medium">{t.tableStudent}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.tableExamsTaken}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.tableObtained}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.totalMarksShort}</th>
                      <th className="px-4 py-3 text-start font-medium">{t.avgPercentage}</th>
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
                          {row.average_percentage === null
                            ? '—'
                            : `${row.average_percentage.toFixed(1)}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={sumPage} perPage={20} total={summary.total} onPage={setSumPage} />
            </>
          ) : loading ? (
            <Spinner />
          ) : error ? (
            <ErrorBox message={error} onRetry={() => void loadSummary()} />
          ) : (
            <EmptyState message={t.noGradesYet} />
          )}
        </Card>
      )}

      {selected && (
        <Dialog open onOpenChange={(v) => !v && setSelected(null)}>
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>{selected.title}</DialogTitle>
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
                    setDialogBusy(true)
                    try {
                      await duplicateExam(orgId, selected.id)
                      toast.success(t.examDuplicated)
                      await loadExams()
                    } catch (err) {
                      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
                    } finally {
                      setDialogBusy(false)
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
                <div className="mb-2 flex items-center justify-between gap-2">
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
                {questionsLoading ? (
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
                        <p className="font-medium text-text">{q.question_text}</p>
                        <ul className="mt-1 space-y-0.5">
                          {q.options.map((opt, oi) => (
                            <li
                              key={oi}
                              className={oi === q.correct_option ? 'font-semibold text-emerald-600' : 'text-muted'}
                            >
                              {oi === q.correct_option ? '✓ ' : ''}
                              {opt}
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-sm text-faint">{t.noResultsYet}</p>
                )}
              </div>
            )}

            <h3 className="mb-2 font-semibold text-text">{t.recordedResults}</h3>
            {results && results.items.length > 0 ? (
              <div className="mb-6 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-start text-muted">
                      <th className="px-3 py-2 text-start font-medium">{t.tableStudent}</th>
                      <th className="px-3 py-2 text-start font-medium">{t.tableGrade}</th>
                      <th className="px-3 py-2 text-start font-medium">{t.tableRate}</th>
                      <th className="px-3 py-2 text-start font-medium">{t.correct}</th>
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
                          {r.percentage === null ? '—' : `${r.percentage.toFixed(1)}%`}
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
                </table>
              </div>
            ) : (
              <p className="mb-6 text-sm text-faint">{t.noResultsYet}</p>
            )}

            {canManageStudents && enrollments.length > 0 && (
              <form onSubmit={submitResults}>
                <h3 className="mb-2 font-semibold text-text">{t.bulkEntry}</h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {enrollments.map((en) => (
                    <label key={en.student_id} className="flex items-center gap-2 text-sm">
                      <span className="w-40 truncate font-medium text-text">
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
                        className="ltr w-28 text-left"
                      />
                    </label>
                  ))}
                </div>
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
