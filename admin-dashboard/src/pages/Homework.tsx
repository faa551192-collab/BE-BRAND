import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ImagePlus, Plus } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import { useAuth } from '../lib/auth'
import { API_URL, api, qs } from '../lib/api'
import { fmt, useLang } from '../lib/i18n'
import { UnsupportedImageError, resizeImageFile } from '../lib/imageUpload'
import { DictionaryText, VoiceFeedbackWidget } from '../components/SmartWidgets' // Phase 23A
import type {
  Enrollment,
  Group,
  Homework,
  HomeworkSubmission,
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
  Textarea,
} from '../components/ui'

/**
 * Homework page (Phase 17 Step 7, D-06): the homework router finally
 * has a UI. One page, three faces — the backend enforces every rule
 * below, the page only hides what a role cannot do:
 * - Owner/admin/teacher (+ assistant for creation): create homework
 *   for a group, list it, open a homework to see submissions and
 *   grade them; delete/update their own homework.
 * - Student: their own groups' homework, submit an answer, see the
 *   grade and feedback once graded. A graded submission is final.
 * - Parent: read-only — their children's homework, each child's
 *   submission status and grade.
 * Every button here hits the real API; there are no decorative
 * actions. Homework belongs to a group, and the group carries the
 * branch — so the group scope check is also the branch check.
 */
export default function HomeworkPage() {
  const { org, canManageStudents, isStudent, isParent } = useAuth()
  const { t } = useLang()
  const [homework, setHomework] = useState<Page<Homework> | null>(null)
  const [page, setPage] = useState(1)
  const [groups, setGroups] = useState<Group[]>([])
  const [groupFilter, setGroupFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)

  // Create form (staff). Assistants may create homework too (the
  // spec grants it); they may not update, delete or grade it.
  const canCreate = canManageStudents || org?.role === 'ASSISTANT'
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [totalMarks, setTotalMarks] = useState('10')
  const [hwGroupId, setHwGroupId] = useState('')
  // Phase 23B (§23.8): model answer, revealed after the deadline.
  const [modelAnswer, setModelAnswer] = useState('')

  // Selected homework → submissions (+ enrolled students, so the
  // teacher also sees who has not submitted yet).
  const [selected, setSelected] = useState<Homework | null>(null)
  const [submissions, setSubmissions] = useState<Page<HomeworkSubmission> | null>(null)
  const [enrollments, setEnrollments] = useState<Enrollment[]>([])
  const [grades, setGrades] = useState<Record<string, string>>({})
  const [feedbacks, setFeedbacks] = useState<Record<string, string>>({})

  // Student submit: one answer box per homework (keyed by homework id).
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [mySubmissions, setMySubmissions] = useState<Record<string, HomeworkSubmission>>({})
  // Phase 20C: one file picker per homework (photo/PDF).
  const [hwFiles, setHwFiles] = useState<Record<string, File | null>>({})
  const [uploadingFile, setUploadingFile] = useState(false)

  /** Phase 20C: download one submission's uploaded file as a blob
   * (cookie auth — the api() helper only parses JSON, so the fetch
   * is done directly with credentials included). */
  const downloadFile = async (hw: Homework, sub: HomeworkSubmission) => {
    if (!orgId || !sub.file_available) return
    setFormError(null)
    try {
      const res = await fetch(
        `${API_URL}/homework/${hw.id}/submissions/${sub.student_id}/file${qs({ organization_id: orgId })}`,
        { credentials: 'include' },
      )
      if (!res.ok) throw new Error(t.unknownError)
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = sub.file_original_name ?? 'homework'
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.unknownError)
    }
  }

  const submitFile = async (hw: Homework) => {
    if (!orgId) return
    const file = hwFiles[hw.id]
    if (!file) return
    setFormError(null)
    setSuccess(null)
    setUploadingFile(true)
    try {
      // Shrink phone photos on-device (1600px keeps handwriting
      // readable); PDFs pass through untouched.
      const ready =
        file.type === 'application/pdf'
          ? file
          : await resizeImageFile(file, 1600, 10 * 1024 * 1024)
      const form = new FormData()
      form.append('file', ready)
      const sub = await api<HomeworkSubmission>(
        `/homework/${hw.id}/submissions/file${qs({ organization_id: orgId })}`,
        { method: 'POST', formData: form },
      )
      setMySubmissions((m) => ({ ...m, [hw.id]: sub }))
      setHwFiles((m) => ({ ...m, [hw.id]: null }))
      setSuccess(t.fileUploaded)
      // Refresh the staff submissions list if it is open.
      if (selected?.id === hw.id) await loadSubmissions(hw)
    } catch (err) {
      setFormError(
        err instanceof UnsupportedImageError
          ? t.imageUnsupported
          : err instanceof Error
            ? err.message
            : t.unknownError,
      )
    } finally {
      setUploadingFile(false)
    }
  }

  const orgId = org?.organizationId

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

  const loadHomework = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const data = await api<Page<Homework>>(
        `/homework${qs({ organization_id: orgId, group_id: groupFilter || undefined, page, per_page: 20 })}`,
      )
      setHomework(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, groupFilter, page])

  useEffect(() => {
    void loadGroups()
    void loadHomework()
  }, [loadGroups, loadHomework])

  // Student/parent: after the list loads, fetch each homework's
  // submissions — the backend scopes them (student: own row only,
  // parent: linked children only), so this is the status + grade view.
  useEffect(() => {
    if (!orgId || !homework || (!isStudent && !isParent)) return
    let cancelled = false
    void (async () => {
      const byHw: Record<string, HomeworkSubmission> = {}
      for (const hw of homework.items) {
        try {
          const data = await api<Page<HomeworkSubmission>>(
            `/homework/${hw.id}/submissions${qs({ organization_id: orgId, per_page: 100 })}`,
          )
          // Student: exactly their row. Parent: one row per child —
          // keep the first (the page shows it per child below via the
          // submissions list; this map holds the student's own row).
          if (data.items.length > 0) byHw[hw.id] = data.items[0]
        } catch {
          // One failed homework must not hide the rest.
        }
      }
      if (!cancelled) setMySubmissions(byHw)
    })()
    return () => {
      cancelled = true
    }
  }, [orgId, homework, isStudent, isParent])

  const loadSubmissions = useCallback(
    async (hw: Homework) => {
      if (!orgId) return
      try {
        const data = await api<Page<HomeworkSubmission>>(
          `/homework/${hw.id}/submissions${qs({ organization_id: orgId, per_page: 100 })}`,
        )
        setSubmissions(data)
      } catch {
        setSubmissions(null)
      }
      if (hw.group_id) {
        try {
          const data = await api<Enrollment[]>(
            `/groups/${hw.group_id}/enrollments${qs({ organization_id: orgId })}`,
          )
          setEnrollments(data)
        } catch {
          setEnrollments([])
        }
      }
    },
    [orgId],
  )

  const openHomework = (hw: Homework) => {
    setSelected(hw)
    setGrades({})
    setFeedbacks({})
    void loadSubmissions(hw)
  }

  const createHomework = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId) return
    setFormError(null)
    setSuccess(null)
    if (!hwGroupId) {
      setFormError(t.pickGroupFirst)
      return
    }
    try {
      await api<Homework>(`/homework${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: {
          group_id: hwGroupId,
          title,
          description: description || null,
          due_date: dueDate || null,
          total_marks: Number(totalMarks),
          model_answer: modelAnswer || null,
        },
      })
      setTitle('')
      setDescription('')
      setDueDate('')
      setTotalMarks('10')
      setHwGroupId('')
      setModelAnswer('')
      setShowCreate(false)
      setSuccess(t.homeworkCreated)
      await loadHomework()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.unknownError)
    }
  }

  const deleteHomework = async (hw: Homework) => {
    if (!orgId) return
    if (!window.confirm(fmt(t.deleteHomeworkConfirm, { title: hw.title }))) return
    setFormError(null)
    try {
      await api(`/homework/${hw.id}${qs({ organization_id: orgId })}`, {
        method: 'DELETE',
      })
      setSelected(null)
      await loadHomework()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.unknownError)
    }
  }

  const gradeSubmission = async (studentId: string) => {
    if (!orgId || !selected) return
    const grade = grades[studentId]
    if (grade === undefined || grade === '') {
      setFormError(t.enterGradeFirst)
      return
    }
    setFormError(null)
    try {
      await api(
        `/homework/${selected.id}/submissions/${studentId}${qs({ organization_id: orgId })}`,
        {
          method: 'PATCH',
          body: { grade: Number(grade), feedback: feedbacks[studentId] || null },
        },
      )
      setSuccess(t.gradeRecorded)
      await loadSubmissions(selected)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.unknownError)
    }
  }

  const submitAnswer = async (hw: Homework) => {
    if (!orgId) return
    const answer = answers[hw.id]
    if (!answer || !answer.trim()) {
      setFormError(t.writeAnswerFirst)
      return
    }
    setFormError(null)
    setSuccess(null)
    try {
      const sub = await api<HomeworkSubmission>(
        `/homework/${hw.id}/submissions${qs({ organization_id: orgId })}`,
        { method: 'POST', body: { content: answer } },
      )
      setMySubmissions((m) => ({ ...m, [hw.id]: sub }))
      setSuccess(t.homeworkSubmitted)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.unknownError)
    }
  }

  if (!orgId) {
    return <PageHeader title={t.homework} subtitle={t.noOrgShort} />
  }

  const submittedById = new Map((submissions?.items ?? []).map((s) => [s.student_id, s]))
  const notSubmitted = enrollments.filter((en) => !submittedById.has(en.student_id))

  return (
    <div>
      <PageHeader
        title={t.homework}
        subtitle={
          isStudent
            ? t.homeworkSubtitleStudent
            : isParent
              ? t.homeworkSubtitleParent
              : t.homeworkSubtitleStaff
        }
        actions={
          canCreate ? (
            <Button
              onClick={() => {
                setTitle('')
                setShowCreate((v) => !v)
              }}
            >
              <Plus className="h-4 w-4" /> {t.addHomework}
            </Button>
          ) : undefined
        }
      />

      <Card className="mb-4 p-4">
        <Field label={t.filterByGroup}>
          <Select value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} className="w-64">
            <option value="">{t.allGroups}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} · {g.grade_level}
              </option>
            ))}
          </Select>
        </Field>
      </Card>

      {formError && (
        <div className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
          {formError}
        </div>
      )}
      {success && (
        <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
          {success}
        </div>
      )}

      {showCreate && (
        <Card className="mb-4 p-5">
          <h2 className="mb-4 font-bold text-text">{t.addHomeworkTitle}</h2>
          <form onSubmit={createHomework} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={t.homeworkTitle}>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
            </Field>
            <Field label={t.groupSingular}>
              <Select value={hwGroupId} onChange={(e) => setHwGroupId(e.target.value)} required>
                <option value="">{t.pickGroupOption}</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} · {g.grade_level}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t.descriptionLabel}>
              <Input value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <Field label={t.totalMarks}>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={totalMarks}
                onChange={(e) => setTotalMarks(e.target.value)}
                required
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label={t.dueDateLabel}>
              <Input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            {/* Phase 23B (§23.8) */}
            <div className="sm:col-span-2">
              <Field label={t.modelAnswerLabel}>
                <Textarea
                  value={modelAnswer}
                  onChange={(e) => setModelAnswer(e.target.value)}
                  rows={3}
                />
              </Field>
              <p className="mt-1 text-xs text-muted">{t.modelAnswerHint}</p>
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit">{t.saveHomework}</Button>
              <Button variant="secondary" type="button" onClick={() => setShowCreate(false)}>
                {t.cancel}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <Spinner />
      ) : error ? (
        <ErrorBox message={error} onRetry={() => void loadHomework()} />
      ) : homework && homework.items.length > 0 ? (
        <div className="space-y-4">
          {homework.items.map((hw) => {
            const mine = mySubmissions[hw.id]
            return (
              <Card key={hw.id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-extrabold text-text">{hw.title}</h2>
                    <p className="mt-1 text-sm text-muted">
                      {hw.group_name ?? ''} · {t.totalMarks} {hw.total_marks}
                      {hw.due_date ? ` · ${fmt(t.dueBefore, { date: hw.due_date })}` : ''}
                    </p>
                    {hw.description && (
                      <p className="mt-2 text-sm leading-relaxed text-text"><DictionaryText text={hw.description} /></p>
                    )}
                    {/* Phase 23B (§23.8): the server only sends the
                        model answer to students after the deadline. */}
                    {hw.model_answer ? (
                      <div className="mt-3 rounded-xl border border-border bg-surface-muted/50 p-3">
                        <p className="text-sm font-semibold text-text">{t.modelAnswerTitle}</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-text">{hw.model_answer}</p>
                      </div>
                    ) : hw.has_model_answer && (isStudent || isParent) ? (
                      <p className="mt-2 text-sm text-muted">{t.modelAnswerAfterDeadline}</p>
                    ) : null}
                  </div>
                  {!isStudent && !isParent && (
                    <div className="flex gap-2">
                      <Button variant="secondary" onClick={() => openHomework(hw)}>
                        {t.submissionsAndGrading}
                      </Button>
                      {canManageStudents && (
                        <Button
                          variant="secondary"
                          onClick={() => void deleteHomework(hw)}
                        >
                          {t.delete}
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                {(isStudent || isParent) && (
                  <div className="mt-4 border-t border-border pt-4">
                    {mine ? (
                      <div className="text-sm">
                        <span
                          className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                            mine.status === 'graded'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          {mine.status === 'graded'
                            ? fmt(t.gradedScore, { grade: mine.grade, total: hw.total_marks })
                            : t.submittedPending}
                        </span>
                        {mine.feedback && (
                          <p className="mt-2 text-text">{t.teacherNote} {mine.feedback}</p>
                        )}
                        {mine.status !== 'graded' && isStudent && (
                          <p className="mt-2 text-xs text-muted">
                            {t.canEditBeforeGrading}
                          </p>
                        )}
                      </div>
                    ) : (
                      <span className="inline-flex rounded-full bg-surface-muted px-3 py-1 text-xs font-semibold text-muted">
                        {t.notSubmittedYet}
                      </span>
                    )}
                    {isStudent && mine?.status !== 'graded' && (
                      <form
                        className="mt-3"
                        onSubmit={(e) => {
                          e.preventDefault()
                          void submitAnswer(hw)
                        }}
                      >
                        <Field label={t.answerLabel}>
                          <Textarea
                            value={answers[hw.id] ?? mine?.content ?? ''}
                            onChange={(e) =>
                              setAnswers((a) => ({ ...a, [hw.id]: e.target.value }))
                            }
                            rows={4}
                            placeholder={t.answerPlaceholder}
                          />
                        </Field>
                        <Button type="submit" className="mt-2">
                          {mine ? t.resubmit : t.submitHomework}
                        </Button>
                      </form>
                    )}
                    {/* Phase 20C: file submission (photo/PDF) + open
                        the attached file. A graded submission is final. */}
                    {mine?.file_available && (
                      <p className="mt-3 text-sm">
                        {t.attachedFile}: {mine.file_original_name ?? '—'}{' '}
                        <button
                          type="button"
                          className="font-medium text-accent hover:underline"
                          onClick={() => void downloadFile(hw, mine)}
                        >
                          {t.openFile}
                        </button>
                      </p>
                    )}
                    {isStudent && mine?.status !== 'graded' && (
                      <form
                        className="mt-3"
                        onSubmit={(e) => {
                          e.preventDefault()
                          void submitFile(hw)
                        }}
                      >
                        <label
                          htmlFor={`hw-file-${hw.id}`}
                          className="inline-flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-base font-bold text-white hover:bg-accent-strong sm:w-auto"
                        >
                          <ImagePlus className="h-5 w-5 shrink-0" />
                          {hwFiles[hw.id]?.name ?? t.homeworkChoosePhoto}
                        </label>
                        <input
                          id={`hw-file-${hw.id}`}
                          type="file"
                          accept="image/*,application/pdf"
                          className="hidden"
                          aria-label={t.attachFileLabel}
                          onChange={(e) =>
                            setHwFiles((m) => ({
                              ...m,
                              [hw.id]: e.target.files?.[0] ?? null,
                            }))
                          }
                        />
                        <p className="mt-1 text-xs text-muted">{t.homeworkFileNote}</p>
                        <p className="mt-1 text-xs text-muted">{t.homeworkFileEphemeralNote}</p>
                        <Button
                          type="submit"
                          className="mt-2"
                          disabled={!hwFiles[hw.id] || uploadingFile}
                        >
                          {t.uploadFileBtn}
                        </Button>
                      </form>
                    )}
                  </div>
                )}
              </Card>
            )
          })}
          <Pagination page={page} perPage={20} total={homework.total} onPage={setPage} />
        </div>
      ) : (
        <Card>
          <EmptyState message={t.noHomeworkYet} />
        </Card>
      )}

      {selected && !isStudent && !isParent && (
        <Dialog open onOpenChange={(v) => !v && setSelected(null)}>
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>{selected.title}</DialogTitle>
              <DialogDescription>
                {t.totalMarks}: {selected.total_marks} · {selected.group_name ?? ''}
                {selected.due_date ? ` · ${fmt(t.dueBefore, { date: selected.due_date })}` : ''}
              </DialogDescription>
            </DialogHeader>

            <h3 className="mb-2 font-semibold text-text">{t.submissionsTitle}</h3>
            {submissions && submissions.items.length > 0 ? (
              <div className="mb-6 space-y-4">
                {submissions.items.map((s) => (
                  <div key={s.id} className="rounded-xl border border-border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-text">{s.student_name ?? '—'}</span>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          s.status === 'graded'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {s.status === 'graded'
                          ? fmt(t.gradedScore, { grade: s.grade, total: selected.total_marks })
                          : t.submitted}
                      </span>
                    </div>
                    {s.content && (
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-text">
                        {s.content}
                      </p>
                    )}
                    {/* Phase 20C: open the student's uploaded photo/PDF
                        and grade it below — the grade is final. */}
                    {s.file_available ? (
                      <p className="mt-2 text-sm">
                        {t.attachedFile}: {s.file_original_name ?? '—'}{' '}
                        <button
                          type="button"
                          className="font-medium text-accent hover:underline"
                          onClick={() => {
                            if (selected) void downloadFile(selected, s)
                          }}
                        >
                          {t.openFile}
                        </button>
                      </p>
                    ) : (
                      <p className="mt-2 text-xs text-muted">{t.noFileAttached}</p>
                    )}
                    {s.feedback && (
                      <p className="mt-2 text-sm text-muted">{t.yourNote} {s.feedback}</p>
                    )}
                    {orgId && (
                      <div className="mt-3">
                        <VoiceFeedbackWidget orgId={orgId} homeworkSubmissionId={s.id}
                          canRecord={canManageStudents} />
                      </div>
                    )}
                    {canManageStudents && (
                      <div className="mt-3 flex flex-wrap items-end gap-2">
                        <Field label={t.tableGrade}>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            max={selected.total_marks}
                            value={grades[s.student_id] ?? (s.grade === null ? '' : String(s.grade))}
                            onChange={(e) =>
                              setGrades((g) => ({ ...g, [s.student_id]: e.target.value }))
                            }
                            placeholder={fmt(t.outOfTotal, { total: selected.total_marks })}
                            dir="ltr"
                            className="ltr w-28 text-left"
                          />
                        </Field>
                        <Field label={t.noteOptional}>
                          <Input
                            value={feedbacks[s.student_id] ?? s.feedback ?? ''}
                            onChange={(e) =>
                              setFeedbacks((f) => ({ ...f, [s.student_id]: e.target.value }))
                            }
                          />
                        </Field>
                        <Button type="button" onClick={() => void gradeSubmission(s.student_id)}>
                          {t.saveGrade}
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="mb-6 text-sm text-faint">{t.noSubmissionsYet}</p>
            )}

            {notSubmitted.length > 0 && (
              <div>
                <h3 className="mb-2 font-semibold text-text">{t.notSubmittedList}</h3>
                <ul className="space-y-1 text-sm text-muted">
                  {notSubmitted.map((en) => (
                    <li key={en.student_id}>• {en.full_name}</li>
                  ))}
                </ul>
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
