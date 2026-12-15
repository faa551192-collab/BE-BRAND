import { useCallback, useEffect, useMemo, useState } from 'react'
import { Camera, Download, Eye, FileText, FolderOpen, Plus, Trash2 } from 'lucide-react'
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
import { apiErrorLabel, fmt, useLang, gradeLabel } from '../lib/i18n'
import { formatDate, formatFileSize } from '../lib/format'
import { useHomework } from '../lib/queries'
import { useGroupsPicker } from '../lib/queries-students'
import {
  fetchHomeworkFileUrl,
  useCreateHomework,
  useDeleteHomework,
  useDeleteHomeworkFile,
  useHomeworkRoster,
  useHomeworkSubmissionMap,
  useMarkHomework,
  useNotifyHomeworkParent,
  useSubmitHomeworkAnswer,
  useUploadHomeworkFile,
} from '../lib/queries-finance'
import { toast } from 'sonner'
import { UnsupportedImageError, resizeImageFile } from '../lib/imageUpload'
import { DictionaryText, VoiceFeedbackWidget } from '../components/SmartWidgets' // Phase 23A
import type {
  Homework,
  HomeworkMark,
  HomeworkState,
  HomeworkSubmission,
  HomeworkSubmissionFile,
} from '../lib/types'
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
  Select,
  Skeleton,
  SkeletonRows,
  Spinner,
  Textarea,
  useClientPage,
} from '../components/ui'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { HomeworkMonthBar } from '../components/Retention'
import { UploadField } from '../components/UploadField'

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
  const { t, lang } = useLang()
  const orgId = org?.organizationId
  const [page, setPage] = useState(1)
  const [groupFilter, setGroupFilter] = useState('')
  const [monthFilter, setMonthFilter] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<Homework | null>(null)

  // Create form (staff). Assistants may create homework too (the
  // spec grants it); they may not update, delete or grade it.
  const canCreate = canManageStudents || org?.role === 'ASSISTANT'

  const [selected, setSelected] = useState<Homework | null>(null)
  const [expandedStudent, setExpandedStudent] = useState<string | null>(null)
  const [feedbacks, setFeedbacks] = useState<Record<string, string>>({})
  const [viewer, setViewer] = useState<{
    name: string
    mime: string
    url: string
  } | null>(null)
  // Student submit: one answer box per homework (keyed by homework id).
  const [answers, setAnswers] = useState<Record<string, string>>({})

  // Per-section queries: list, roster dialog and the student/parent
  // submission map each load/fail independently.
  const groupsQ = useGroupsPicker(orgId)
  const groups = groupsQ.data ?? []
  const homeworkQ = useHomework(orgId, {
    group_id: groupFilter || undefined,
    // `month` is not in queries.ts ListParams; the cast keeps the
    // exact request the page always sent (month archive filter).
    ...({ month: monthFilter || undefined } as Record<string, string | undefined>),
    page,
    per_page: 20,
  })
  const homework = homeworkQ.data ?? null
  const rosterQ = useHomeworkRoster(orgId, selected?.id)
  const roster = rosterQ.data ?? null
  const rosterPager = useClientPage(roster?.students ?? [])
  // Student/parent: one submissions query per listed homework — the
  // backend scopes them (student: own row only, parent: linked
  // children only), so this is the status + grade view.
  const childSubmissions = useHomeworkSubmissionMap(
    orgId,
    (homework?.items ?? []).map((hw) => hw.id),
    isStudent || isParent,
  )
  const mySubmissions: Record<string, HomeworkSubmission> = {}
  for (const [hwId, items] of Object.entries(childSubmissions)) {
    if (items.length > 0) mySubmissions[hwId] = items[0]
  }
  const errorOf = (q: { isError: boolean; error: unknown }) =>
    q.isError
      ? q.error instanceof Error
        ? apiErrorLabel(t, q.error.message)
        : t.unknownError
      : null

  const createHomeworkM = useCreateHomework(orgId)
  const deleteHomeworkM = useDeleteHomework(orgId)
  const markHomeworkM = useMarkHomework(orgId)
  const notifyParentM = useNotifyHomeworkParent(orgId)
  const submitAnswerM = useSubmitHomeworkAnswer(orgId)
  const uploadFileM = useUploadHomeworkFile(orgId)
  const deleteFileM = useDeleteHomeworkFile(orgId)
  const busy =
    createHomeworkM.isPending ||
    deleteHomeworkM.isPending ||
    markHomeworkM.isPending ||
    notifyParentM.isPending ||
    submitAnswerM.isPending

  // Create-homework form: RHF + Zod (Students pattern), in-place
  // Field errors from the existing i18n table.
  const homeworkSchema = useMemo(
    () =>
      z.object({
        title: z.string().trim().min(1, t.homeworkTitleRequired),
        groupId: z.string().min(1, t.pickGroupFirst),
        description: z.string(),
        totalMarks: z
          .string()
          .refine((v) => Number(v) > 0, t.examTotalMarksRequired),
        dueDate: z.string(),
        modelAnswer: z.string(),
      }),
    [t],
  )
  type HomeworkFormValues = z.infer<typeof homeworkSchema>
  const homeworkForm = useForm<HomeworkFormValues>({
    resolver: zodResolver(homeworkSchema),
    defaultValues: {
      title: '',
      groupId: '',
      description: '',
      totalMarks: '10',
      dueDate: '',
      modelAnswer: '',
    },
  })

  /** One submitted file as a blob URL (auth-checked server-side). */
  const fetchFileUrl = useCallback(
    (hwId: string, studentId: string, fileId: string) =>
      fetchHomeworkFileUrl(orgId, hwId, studentId, fileId),
    [orgId],
  )

  const viewFile = async (
    hwId: string,
    studentId: string,
    file: HomeworkSubmissionFile,
  ) => {
    try {
      const url = await fetchFileUrl(hwId, studentId, file.id)
      setViewer({
        name: file.original_name ?? t.homework,
        mime: file.mime_type,
        url,
      })
    } catch {
      setFormError(t.unknownError)
    }
  }

  const downloadFile = async (
    hwId: string,
    studentId: string,
    file: HomeworkSubmissionFile,
  ) => {
    try {
      const url = await fetchFileUrl(hwId, studentId, file.id)
      const a = document.createElement('a')
      a.href = url
      a.download = file.original_name ?? t.homework
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      setFormError(t.unknownError)
    }
  }

  /** Gap wave: upload ONE photo/PDF (UploadField calls this per
   *  file with progress + retry); the server appends it. The
   *  mutation invalidates the submissions query, so the file list
   *  refreshes from cache. */
  const uploadHomeworkFile = async (
    hw: Homework,
    file: File,
    onProgress: (percent: number) => void,
  ) => {
    await uploadFileM.mutateAsync({ homeworkId: hw.id, file, onProgress })
  }

  const deleteOwnFile = async (hw: Homework, fileId: string) => {
    if (!orgId) return
    try {
      await deleteFileM.mutateAsync({ homeworkId: hw.id, fileId })
    } catch (err) {
      setFormError(
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
      )
    }
  }

  const openHomework = (hw: Homework) => {
    setSelected(hw)
    setExpandedStudent(null)
    setFeedbacks({})
  }

  const failWith = (err: unknown) => {
    const message =
      err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError
    setFormError(message)
  }

  const createHomework = homeworkForm.handleSubmit(async (values) => {
    if (!orgId || busy) return
    setFormError(null)
    setSuccess(null)
    try {
      await createHomeworkM.mutateAsync({
        group_id: values.groupId,
        title: values.title.trim(),
        description: values.description || null,
        due_date: values.dueDate || null,
        total_marks: Number(values.totalMarks),
        model_answer: values.modelAnswer || null,
      })
      homeworkForm.reset()
      setShowCreate(false)
      setSuccess(t.homeworkCreated)
      toast.success(t.homeworkCreated)
    } catch (err) {
      failWith(err)
    }
  })

  const deleteHomework = async (hw: Homework) => {
    if (!orgId || busy) return
    setFormError(null)
    try {
      await deleteHomeworkM.mutateAsync(hw.id)
      setSelected(null)
    } catch (err) {
      failWith(err)
    }
  }

  /** Gap wave: exactly two marks — pass (ناجح ويعدي) / fail (فاشل). */
  const markStudent = async (studentId: string, mark: HomeworkMark) => {
    if (!orgId || !selected || busy) return
    setFormError(null)
    try {
      await markHomeworkM.mutateAsync({
        homeworkId: selected.id,
        studentId,
        mark,
        feedback: feedbacks[studentId] || null,
      })
      setSuccess(t.homeworkMarkSaved)
      toast.success(t.homeworkMarkSaved)
    } catch (err) {
      failWith(err)
    }
  }

  /** One-tap «بلّغ ولي الأمر»: server sends the in-app parent
   *  notification and returns a wa.me link to open. */
  const notifyParent = async (studentId: string) => {
    if (!orgId || !selected || busy) return
    setFormError(null)
    try {
      const result = await notifyParentM.mutateAsync({
        homeworkId: selected.id,
        studentId,
      })
      if (result.whatsapp_url) {
        window.open(result.whatsapp_url, '_blank', 'noopener')
        toast.success(t.homeworkNotifySent)
      } else {
        toast.success(t.homeworkNotifyNoPhone)
      }
      setSuccess(t.homeworkNotifySent)
    } catch (err) {
      failWith(err)
    }
  }

  const submitAnswer = async (hw: Homework) => {
    if (!orgId || busy) return
    // Fall back to the saved answer the textarea already shows
    // (untouched resubmit); a cleared box is '' and still errors.
    const answer = answers[hw.id] ?? mySubmissions[hw.id]?.content
    if (!answer || !answer.trim()) {
      setFormError(t.writeAnswerFirst)
      return
    }
    setFormError(null)
    setSuccess(null)
    try {
      await submitAnswerM.mutateAsync({ homeworkId: hw.id, content: answer })
      setSuccess(t.homeworkSubmitted)
      toast.success(t.homeworkSubmitted)
    } catch (err) {
      setFormError(
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
      )
    }
  }

  if (!orgId) {
    return <PageHeader title={t.homework} subtitle={t.noOrgShort} />
  }


  return (
    <div>
      <ConfirmDialog open={pendingDelete !== null} onOpenChange={(o) => !o && setPendingDelete(null)} title={pendingDelete ? fmt(t.deleteHomeworkConfirm, { title: pendingDelete.title }) : ''} destructive busy={busy} onConfirm={async () => { if (pendingDelete) await deleteHomework(pendingDelete); setPendingDelete(null) }} />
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
              onClick={() => setShowCreate((v) => !v)}
            >
              <Plus className="h-4 w-4" /> {t.addHomework}
            </Button>
          ) : undefined
        }
      />

      {homeworkQ.isPending && <Skeleton className="mb-4 h-[104px] w-full rounded-3xl" />}
      {homework && (
        <Card variant="hero" className="animate-fade-up mb-4 p-5">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-[13px] font-medium text-muted">{t.homework}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums text-text"><bdi>{homework.total}</bdi></p>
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
          <Select value={groupFilter} onChange={(e) => { setGroupFilter(e.target.value); setMonthFilter(''); setPage(1) }} className="w-full sm:w-64">
            <option value="">{t.allGroups}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} · {gradeLabel(t, g.grade_level)}
              </option>
            ))}
          </Select>
        </Field>
        {orgId && groupFilter && (
          <div className="mt-4">
            <HomeworkMonthBar
              orgId={orgId}
              groupId={groupFilter}
              selectedMonth={monthFilter}
              onSelectMonth={(m) => { setMonthFilter(m); setPage(1) }}
              canClose={canManageStudents}
            />
          </div>
        )}
      </Card>

      {formError && (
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
        <Card className="mb-4 p-5">
          <h2 className="mb-4 font-bold text-text">{t.addHomeworkTitle}</h2>
          <form onSubmit={createHomework} noValidate className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={t.homeworkTitle} error={homeworkForm.formState.errors.title?.message}>
              <Input {...homeworkForm.register('title')} />
            </Field>
            <Field label={t.groupSingular} error={homeworkForm.formState.errors.groupId?.message}>
              <Select {...homeworkForm.register('groupId')}>
                <option value="">{t.pickGroupOption}</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} · {gradeLabel(t, g.grade_level)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t.descriptionLabel}>
              <Input {...homeworkForm.register('description')} />
            </Field>
            <Field label={t.totalMarks} error={homeworkForm.formState.errors.totalMarks?.message}>
              <Input
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                {...homeworkForm.register('totalMarks')}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label={t.dueDateLabel}>
              <Input
                type="date"
                {...homeworkForm.register('dueDate')}
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            {/* Phase 23B (§23.8) */}
            <div className="sm:col-span-2">
              <Field label={t.modelAnswerLabel}>
                <Textarea {...homeworkForm.register('modelAnswer')} rows={3} />
              </Field>
              <p className="mt-1 text-xs text-muted">{t.modelAnswerHint}</p>
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" disabled={busy}>{t.saveHomework}</Button>
              <Button variant="secondary" type="button" onClick={() => setShowCreate(false)}>
                {t.cancel}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {homeworkQ.isPending ? (
        <SkeletonRows rows={3} />
      ) : errorOf(homeworkQ) ? (
        <ErrorBox message={errorOf(homeworkQ) as string} onRetry={() => void homeworkQ.refetch()} />
      ) : homework && homework.items.length > 0 ? (
        <div className="space-y-4">
          {homework.items.map((hw) => {
            const mine = mySubmissions[hw.id]
            return (
              <Card key={hw.id} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="break-words font-extrabold text-text">{hw.title}</h2>
                    <p className="mt-1 text-sm text-muted">
                      {hw.group_name ?? ''} · {t.totalMarks} {hw.total_marks}
                      {hw.due_date ? ` · ${fmt(t.dueBefore, { date: formatDate(hw.due_date, lang) })}` : ''}
                    </p>
                    {hw.description && (
                      <p className="mt-2 break-words text-sm leading-relaxed text-text"><DictionaryText text={hw.description} /></p>
                    )}
                    {/* Phase 23B (§23.8): the server only sends the
                        model answer to students after the deadline. */}
                    {hw.model_answer ? (
                      <div className="mt-3 rounded-xl border border-border bg-surface-muted/50 p-3">
                        <p className="text-sm font-semibold text-text">{t.modelAnswerTitle}</p>
                        <p className="mt-1 whitespace-pre-wrap break-words text-sm text-text">{hw.model_answer}</p>
                      </div>
                    ) : hw.has_model_answer && (isStudent || isParent) ? (
                      <p className="mt-2 text-sm text-muted">{t.modelAnswerAfterDeadline}</p>
                    ) : null}
                  </div>
                  {!isStudent && !isParent && (
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <Button variant="secondary" onClick={() => openHomework(hw)}>
                        {t.submissionsAndGrading}
                      </Button>
                      {canManageStudents && (
                        <Button
                          variant="secondary"
                          onClick={() => setPendingDelete(hw)}
                        >
                          {t.delete}
                        </Button>
                      )}
                    </div>
                  )}
                </div>

                {(isStudent || isParent) && (
                  <div className="mt-4 border-t border-border pt-4">
                    {isParent ? (
                      /* Parent: each linked child's result + files. */
                      (childSubmissions[hw.id] ?? []).length > 0 ? (
                        <div className="space-y-3">
                          {(childSubmissions[hw.id] ?? []).map((child) => (
                            <div key={child.id} className="text-sm">
                              <span className="font-bold text-text">
                                {child.student_name ?? '—'}
                              </span>{' '}
                              <StateBadge sub={child} hw={hw} />
                              {child.feedback && (
                                <p className="mt-1 text-text">
                                  {t.teacherNote} {child.feedback}
                                </p>
                              )}
                              <SubmissionFiles
                                hwId={hw.id}
                                studentId={child.student_id}
                                files={child.files ?? []}
                                fetchFileUrl={fetchFileUrl}
                                onView={(f) =>
                                  void viewFile(hw.id, child.student_id, f)
                                }
                                onDownload={(f) =>
                                  void downloadFile(hw.id, child.student_id, f)
                                }
                              />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <Badge>{t.homeworkStateMissing}</Badge>
                      )
                    ) : mine ? (
                      <div className="text-sm">
                        <StateBadge sub={mine} hw={hw} />
                        {mine.feedback && (
                          <p className="mt-2 text-text">{t.teacherNote} {mine.feedback}</p>
                        )}
                        {!mine.mark && mine.status !== 'graded' && (
                          <p className="mt-2 text-xs text-muted">
                            {t.canEditBeforeGrading}
                          </p>
                        )}
                      </div>
                    ) : (
                      <Badge>{t.notSubmittedYet}</Badge>
                    )}
                    {isStudent && !mine?.mark && mine?.status !== 'graded' && (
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
                        <Button type="submit" className="mt-2" disabled={busy}>
                          {mine ? t.resubmit : t.submitHomework}
                        </Button>
                      </form>
                    )}
                    {/* Gap wave: submitted photos/PDF + multi-photo
                        upload (camera or gallery) with progress,
                        thumbnail and retry via UploadField. */}
                    {isStudent && mine && (
                      <SubmissionFiles
                        hwId={hw.id}
                        studentId={mine.student_id}
                        files={mine.files ?? []}
                        fetchFileUrl={fetchFileUrl}
                        onView={(f) => void viewFile(hw.id, mine.student_id, f)}
                        onDownload={(f) =>
                          void downloadFile(hw.id, mine.student_id, f)
                        }
                        onDelete={
                          !mine.mark && mine.status !== 'graded'
                            ? (f) => void deleteOwnFile(hw, f.id)
                            : undefined
                        }
                      />
                    )}
                    {isStudent && !mine?.mark && mine?.status !== 'graded' && (
                      <div className="mt-4 space-y-3">
                        <UploadField
                          label={t.homeworkCameraLabel}
                          accept="image/*"
                          capture="environment"
                          multiple
                          maxBytes={10 * 1024 * 1024}
                          prepare={async (file) =>
                            file.type === 'application/pdf'
                              ? file
                              : resizeImageFile(file, 1600, 10 * 1024 * 1024)
                          }
                          formatError={(err) =>
                            err instanceof UnsupportedImageError
                              ? t.imageUnsupported
                              : err instanceof Error
                                ? apiErrorLabel(t, err.message)
                                : t.unknownError
                          }
                          onUpload={(file, onProgress) =>
                            uploadHomeworkFile(hw, file, onProgress)
                          }
                        />
                        <UploadField
                          label={t.homeworkGalleryLabel}
                          accept="image/*,application/pdf"
                          multiple
                          maxBytes={10 * 1024 * 1024}
                          prepare={async (file) =>
                            file.type === 'application/pdf'
                              ? file
                              : resizeImageFile(file, 1600, 10 * 1024 * 1024)
                          }
                          formatError={(err) =>
                            err instanceof UnsupportedImageError
                              ? t.imageUnsupported
                              : err instanceof Error
                                ? apiErrorLabel(t, err.message)
                                : t.unknownError
                          }
                          onUpload={(file, onProgress) =>
                            uploadHomeworkFile(hw, file, onProgress)
                          }
                        />
                        <p className="text-xs text-muted">{t.homeworkFileNote}</p>
                      </div>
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
              <DialogTitle className="pe-12 leading-snug [overflow-wrap:anywhere]">{selected.title}</DialogTitle>
              <DialogDescription>
                {selected.group_name ?? ''}
                {selected.due_date ? ` · ${fmt(t.dueBefore, { date: formatDate(selected.due_date, lang) })}` : ''}
              </DialogDescription>
            </DialogHeader>

            {rosterQ.isPending ? (
              <Spinner />
            ) : errorOf(rosterQ) ? (
              <ErrorBox message={errorOf(rosterQ) as string} onRetry={() => void rosterQ.refetch()} />
            ) : roster ? (
              <>
                {/* Group glance: states + counts. */}
                <p className="mb-3 rounded-xl bg-surface-muted px-3 py-2 text-sm font-semibold text-text">
                  {fmt(t.homeworkCountsLine, {
                    pending: roster.counts.submitted_pending,
                    pass: roster.counts.pass,
                    fail: roster.counts.fail,
                    missing: roster.counts.missing,
                    total: roster.counts.total,
                  })}
                </p>
                <div className="space-y-3">
                  {rosterPager.pageItems.map((entry) => {
                    const sub = entry.submission
                    const expanded = expandedStudent === entry.student_id
                    return (
                      <div
                        key={entry.student_id}
                        className="rounded-xl border border-border p-4"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() =>
                              setExpandedStudent(
                                expanded ? null : entry.student_id,
                              )
                            }
                            className="flex min-h-12 min-w-0 flex-1 items-center gap-2 text-start font-bold text-text"
                          >
                            <FolderOpen className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
                            <span dir="auto" className="min-w-0 break-words">{entry.student_name}</span>
                            {entry.student_code && (
                              <span className="text-xs font-medium text-muted">
                                <bdi>{entry.student_code}</bdi>
                              </span>
                            )}
                            <span className="text-xs font-medium text-muted">
                              {fmt(t.homeworkStudentFilesCount, {
                                count: sub?.files?.length ?? 0,
                              })}
                            </span>
                          </button>
                          <StateBadge state={entry.state} sub={sub} hw={selected} />
                        </div>

                        {expanded && (
                          <div className="mt-2">
                            {sub?.content && (
                              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-text">
                                {sub.content}
                              </p>
                            )}
                            <SubmissionFiles
                              hwId={selected.id}
                              studentId={entry.student_id}
                              files={sub?.files ?? []}
                              fetchFileUrl={fetchFileUrl}
                              onView={(f) =>
                                void viewFile(selected.id, entry.student_id, f)
                              }
                              onDownload={(f) =>
                                void downloadFile(selected.id, entry.student_id, f)
                              }
                            />
                            {sub?.feedback && (
                              <p className="mt-2 text-sm text-muted">
                                {t.yourNote} {sub.feedback}
                              </p>
                            )}
                            {orgId && sub && (
                              <div className="mt-3">
                                <VoiceFeedbackWidget
                                  orgId={orgId}
                                  homeworkSubmissionId={sub.id}
                                  canRecord={canManageStudents}
                                />
                              </div>
                            )}
                          </div>
                        )}

                        {canManageStudents && (
                          <div className="mt-3 flex flex-wrap items-end gap-2">
                            <Field label={t.noteOptional} className="min-w-0 flex-1 basis-56">
                              <Input
                                value={feedbacks[entry.student_id] ?? sub?.feedback ?? ''}
                                onChange={(e) =>
                                  setFeedbacks((f) => ({
                                    ...f,
                                    [entry.student_id]: e.target.value,
                                  }))
                                }
                              />
                            </Field>
                            <Button
                              type="button"
                              disabled={busy}
                              onClick={() => void markStudent(entry.student_id, 'pass')}
                              className={
                                entry.state === 'pass'
                                  ? 'ring-2 ring-success ring-offset-2'
                                  : ''
                              }
                            >
                              {t.homeworkMarkPass}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busy}
                              onClick={() => void markStudent(entry.student_id, 'fail')}
                              className={
                                entry.state === 'fail'
                                  ? 'ring-2 ring-danger ring-offset-2'
                                  : ''
                              }
                            >
                              {t.homeworkMarkFail}
                            </Button>
                            {(entry.state === 'fail' ||
                              entry.state === 'missing') && (
                              <Button
                                type="button"
                                variant="secondary"
                                disabled={busy}
                                onClick={() => void notifyParent(entry.student_id)}
                              >
                                {t.homeworkNotifyParent}
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
                {roster.students.length === 0 && (
                  <p className="text-sm text-faint">{t.noStudentsInGroup}</p>
                )}
                {rosterPager.total > rosterPager.perPage && (
                  <Pagination page={rosterPager.page} perPage={rosterPager.perPage} total={rosterPager.total} onPage={rosterPager.setPage} />
                )}
              </>
            ) : null}
          </DialogContent>
        </Dialog>
      )}

      {/* Inline viewer: image or PDF inside the page. */}
      {viewer && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) {
              URL.revokeObjectURL(viewer.url)
              setViewer(null)
            }
          }}
        >
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle className="pe-12 leading-snug [overflow-wrap:anywhere]">
                <span dir="auto">{viewer.name}</span>
              </DialogTitle>
            </DialogHeader>
            {viewer.mime === 'application/pdf' ? (
              <iframe
                title={viewer.name}
                src={viewer.url}
                className="h-[70vh] w-full rounded-xl border border-border"
              />
            ) : (
              <img
                src={viewer.url}
                alt={viewer.name}
                className="max-h-[75vh] w-full rounded-xl object-contain"
              />
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

/** Derived-state badge: pass / fail / submitted-pending / missing.
 *  Falls back to the legacy graded/submitted status for old rows. */
function StateBadge({
  state,
  sub,
  hw,
}: {
  state?: HomeworkState
  sub?: HomeworkSubmission | null
  hw: Homework
}) {
  const { t } = useLang()
  const resolved: HomeworkState =
    state ??
    sub?.state ??
    (sub?.mark === 'pass'
      ? 'pass'
      : sub?.mark === 'fail'
        ? 'fail'
        : sub
          ? 'submitted_pending'
          : 'missing')
  const label =
    resolved === 'pass'
      ? t.homeworkMarkPass
      : resolved === 'fail'
        ? t.homeworkMarkFail
        : resolved === 'missing'
          ? t.homeworkStateMissing
          : t.submittedPending
  const tone =
    resolved === 'pass'
      ? 'success'
      : resolved === 'fail'
        ? 'danger'
        : resolved === 'missing'
          ? 'neutral'
          : 'warning'
  return (
    <Badge tone={tone}>
      {label}
      {sub?.grade !== null && sub?.grade !== undefined && (
        <bdi>
          {sub.grade}/{hw.total_marks}
        </bdi>
      )}
    </Badge>
  )
}

/** A student's submitted photos/PDF: image thumbnails (auth-checked
 *  blob URLs), inline view, download, optional delete (own files). */
function SubmissionFiles({
  hwId,
  studentId,
  files,
  fetchFileUrl,
  onView,
  onDownload,
  onDelete,
}: {
  hwId: string
  studentId: string
  files: HomeworkSubmissionFile[]
  fetchFileUrl: (
    hwId: string,
    studentId: string,
    fileId: string,
  ) => Promise<string>
  onView: (file: HomeworkSubmissionFile) => void
  onDownload: (file: HomeworkSubmissionFile) => void
  onDelete?: (file: HomeworkSubmissionFile) => void
}) {
  const { t, lang } = useLang()
  const [thumbs, setThumbs] = useState<Record<string, string>>({})

  useEffect(() => {
    let cancelled = false
    const urls: string[] = []
    void (async () => {
      for (const file of files) {
        if (!file.mime_type.startsWith('image/')) continue
        try {
          const url = await fetchFileUrl(hwId, studentId, file.id)
          urls.push(url)
          if (!cancelled) {
            setThumbs((m) => ({ ...m, [file.id]: url }))
          }
        } catch {
          // A missing thumbnail must not hide the file row.
        }
      }
    })()
    return () => {
      cancelled = true
      urls.forEach((u) => URL.revokeObjectURL(u))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hwId, studentId, files.map((f) => f.id).join(',')])

  if (files.length === 0) {
    return <p className="mt-2 text-xs text-muted">{t.homeworkNoFilesYet}</p>
  }
  return (
    <div className="mt-3">
      <p className="mb-2 text-sm font-semibold text-text">
        {t.homeworkFilesTitle}
      </p>
      <ul className="space-y-2">
        {files.map((file) => (
          <li
            key={file.id}
            className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3"
          >
            <button
              type="button"
              onClick={() => onView(file)}
              aria-label={`${t.homeworkViewFile} ${file.original_name ?? ''}`}
              className="flex min-h-12 min-w-12 shrink-0 items-center justify-center"
            >
              {thumbs[file.id] ? (
                <img
                  src={thumbs[file.id]}
                  alt=""
                  className="h-16 w-16 rounded-xl border border-border object-cover"
                />
              ) : (
                <span className="flex h-16 w-16 items-center justify-center rounded-xl bg-surface-muted text-muted">
                  {file.mime_type === 'application/pdf' ? (
                    <FileText className="h-7 w-7" aria-hidden="true" />
                  ) : (
                    <Camera className="h-7 w-7" aria-hidden="true" />
                  )}
                </span>
              )}
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-text" dir="auto" title={file.original_name ?? undefined}>
                {file.original_name ?? t.homework}
              </p>
              <p className="text-xs text-muted">
                <bdi>{formatFileSize(file.size_bytes, lang)}</bdi>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onView(file)}
              aria-label={`${t.homeworkViewFile} ${file.original_name ?? ''}`}
              className="flex min-h-12 shrink-0 items-center gap-1 rounded-xl px-3 text-sm font-bold text-text hover:bg-surface-muted"
            >
              <Eye className="h-5 w-5" aria-hidden="true" />
              <span className="hidden sm:inline">{t.homeworkViewFile}</span>
            </button>
            <button
              type="button"
              onClick={() => onDownload(file)}
              aria-label={t.homeworkDownloadFile}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface-muted hover:text-text"
            >
              <Download className="h-5 w-5" aria-hidden="true" />
            </button>
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(file)}
                aria-label={t.homeworkDeleteFile}
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface-muted hover:text-danger"
              >
                <Trash2 className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
