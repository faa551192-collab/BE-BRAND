import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Camera, Download, Eye, FileText, FolderOpen, Plus, Trash2 } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import { useAuth } from '../lib/auth'
import { API_URL, api, qs, uploadWithProgress } from '../lib/api'
import { apiErrorLabel, fmt, useLang, gradeLabel } from '../lib/i18n'
import { formatDate, formatFileSize } from '../lib/format'
import { toast } from 'sonner'
import { UnsupportedImageError, resizeImageFile } from '../lib/imageUpload'
import { DictionaryText, VoiceFeedbackWidget } from '../components/SmartWidgets' // Phase 23A
import type {
  Group,
  Homework,
  HomeworkMark,
  HomeworkNotifyParentResult,
  HomeworkRoster,
  HomeworkState,
  HomeworkSubmission,
  HomeworkSubmissionFile,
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
  const [homework, setHomework] = useState<Page<Homework> | null>(null)
  const [page, setPage] = useState(1)
  const [groups, setGroups] = useState<Group[]>([])
  const [groupFilter, setGroupFilter] = useState('')
  const [monthFilter, setMonthFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<Homework | null>(null)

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
  // Gap wave: teacher roster = whole group, student -> files + state.
  const [roster, setRoster] = useState<HomeworkRoster | null>(null)
  const [rosterError, setRosterError] = useState<string | null>(null)
  const [expandedStudent, setExpandedStudent] = useState<string | null>(null)
  const [feedbacks, setFeedbacks] = useState<Record<string, string>>({})
  const [viewer, setViewer] = useState<{
    name: string
    mime: string
    url: string
  } | null>(null)

  // Student submit: one answer box per homework (keyed by homework id).
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [mySubmissions, setMySubmissions] = useState<Record<string, HomeworkSubmission>>({})
  // Parent: every linked child's row per homework.
  const [childSubmissions, setChildSubmissions] = useState<
    Record<string, HomeworkSubmission[]>
  >({})

  /** Fetch one submitted file as a blob URL (cookie auth — the
   *  api() helper only parses JSON). Used for inline view,
   *  thumbnails and download; bytes are auth-checked server-side. */
  const fetchFileUrl = useCallback(
    async (
      hwId: string,
      studentId: string,
      fileId: string,
    ): Promise<string> => {
      const res = await fetch(
        `${API_URL}/homework/${hwId}/submissions/${studentId}/files/${fileId}${qs({ organization_id: org?.organizationId })}`,
        { credentials: 'include' },
      )
      if (!res.ok) throw new Error(t.unknownError)
      return URL.createObjectURL(await res.blob())
    },
    [org?.organizationId, t.unknownError],
  )

  const viewFile = async (
    hwId: string,
    studentId: string,
    file: HomeworkSubmissionFile,
  ) => {
    try {
      const url = await fetchFileUrl(hwId, studentId, file.id)
      setViewer({
        name: file.original_name ?? 'homework',
        mime: file.mime_type,
        url,
      })
    } catch (err) {
      setFormError(
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
      )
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
      a.download = file.original_name ?? 'homework'
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setFormError(
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
      )
    }
  }

  /** Gap wave: upload ONE photo/PDF (UploadField calls this per
   *  file with progress + retry); the server appends it. */
  const uploadHomeworkFile = async (
    hw: Homework,
    file: File,
    onProgress: (percent: number) => void,
  ) => {
    const form = new FormData()
    form.append('file', file)
    const sub = await uploadWithProgress<HomeworkSubmission>(
      `/homework/${hw.id}/submissions/file${qs({ organization_id: org?.organizationId })}`,
      form,
      { onProgress },
    )
    setMySubmissions((m) => ({ ...m, [hw.id]: sub }))
  }

  const deleteOwnFile = async (hw: Homework, fileId: string) => {
    if (!orgId) return
    try {
      const sub = await api<HomeworkSubmission>(
        `/homework/${hw.id}/submissions/files/${fileId}${qs({ organization_id: orgId })}`,
        { method: 'DELETE' },
      )
      setMySubmissions((m) => ({ ...m, [hw.id]: sub }))
    } catch (err) {
      setFormError(
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
      )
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
        `/homework${qs({ organization_id: orgId, group_id: groupFilter || undefined, month: monthFilter || undefined, page, per_page: 20 })}`,
      )
      setHomework(data)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, groupFilter, monthFilter, page])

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
      const children: Record<string, HomeworkSubmission[]> = {}
      for (const hw of homework.items) {
        try {
          const data = await api<Page<HomeworkSubmission>>(
            `/homework/${hw.id}/submissions${qs({ organization_id: orgId, per_page: 100 })}`,
          )
          if (data.items.length > 0) byHw[hw.id] = data.items[0]
          children[hw.id] = data.items
        } catch {
          // One failed homework must not hide the rest.
        }
      }
      if (!cancelled) {
        setMySubmissions(byHw)
        setChildSubmissions(children)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [orgId, homework, isStudent, isParent])

  const loadRoster = useCallback(
    async (hw: Homework) => {
      if (!orgId) return
      setRosterError(null)
      try {
        const data = await api<HomeworkRoster>(
          `/homework/${hw.id}/roster${qs({ organization_id: orgId })}`,
        )
        setRoster(data)
      } catch (err) {
        setRoster(null)
        setRosterError(
          err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
        )
      }
    },
    [orgId, t],
  )

  const openHomework = (hw: Homework) => {
    setSelected(hw)
    setRoster(null)
    setExpandedStudent(null)
    setFeedbacks({})
    void loadRoster(hw)
  }

  const createHomework = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId) return
    if (busy) return
    setFormError(null)
    setSuccess(null)
    if (!hwGroupId) {
      setFormError(t.pickGroupFirst)
      return
    }
    setBusy(true)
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
      toast.success(t.homeworkCreated)
      await loadHomework()
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const deleteHomework = async (hw: Homework) => {
    if (!orgId || busy) return
    setBusy(true)
    setFormError(null)
    try {
      await api(`/homework/${hw.id}${qs({ organization_id: orgId })}`, {
        method: 'DELETE',
      })
      setSelected(null)
      await loadHomework()
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  /** Gap wave: exactly two marks — pass (ناجح ويعدي) / fail (فاشل). */
  const markStudent = async (studentId: string, mark: HomeworkMark) => {
    if (!orgId || !selected || busy) return
    setBusy(true)
    setFormError(null)
    try {
      await api(
        `/homework/${selected.id}/submissions/${studentId}/mark${qs({ organization_id: orgId })}`,
        {
          method: 'PATCH',
          body: { mark, feedback: feedbacks[studentId] || null },
        },
      )
      setSuccess(t.homeworkMarkSaved)
      toast.success(t.homeworkMarkSaved)
      await loadRoster(selected)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  /** One-tap «بلّغ ولي الأمر»: server sends the in-app parent
   *  notification and returns a wa.me link to open. */
  const notifyParent = async (studentId: string) => {
    if (!orgId || !selected || busy) return
    setBusy(true)
    setFormError(null)
    try {
      const result = await api<HomeworkNotifyParentResult>(
        `/homework/${selected.id}/submissions/${studentId}/notify-parent${qs({ organization_id: orgId })}`,
        { method: 'POST' },
      )
      if (result.whatsapp_url) {
        window.open(result.whatsapp_url, '_blank', 'noopener')
        toast.success(t.homeworkNotifySent)
      } else {
        toast.success(t.homeworkNotifyNoPhone)
      }
      setSuccess(t.homeworkNotifySent)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const submitAnswer = async (hw: Homework) => {
    if (!orgId || busy) return
    const answer = answers[hw.id]
    if (!answer || !answer.trim()) {
      setFormError(t.writeAnswerFirst)
      return
    }
    setBusy(true)
    setFormError(null)
    setSuccess(null)
    try {
      const sub = await api<HomeworkSubmission>(
        `/homework/${hw.id}/submissions${qs({ organization_id: orgId })}`,
        { method: 'POST', body: { content: answer } },
      )
      setMySubmissions((m) => ({ ...m, [hw.id]: sub }))
      setSuccess(t.homeworkSubmitted)
      toast.success(t.homeworkSubmitted)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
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
                    {g.name} · {gradeLabel(t, g.grade_level)}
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
              <Button type="submit" disabled={busy}>{t.saveHomework}</Button>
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
                      {hw.due_date ? ` · ${fmt(t.dueBefore, { date: formatDate(hw.due_date, lang) })}` : ''}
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
                        <span className="inline-flex rounded-full bg-surface-muted px-3 py-1 text-xs font-semibold text-muted">
                          {t.homeworkStateMissing}
                        </span>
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
                      <span className="inline-flex rounded-full bg-surface-muted px-3 py-1 text-xs font-semibold text-muted">
                        {t.notSubmittedYet}
                      </span>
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
                        <Button type="submit" className="mt-2">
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
                                ? err.message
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
                                ? err.message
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
          <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{selected.title}</DialogTitle>
              <DialogDescription>
                {selected.group_name ?? ''}
                {selected.due_date ? ` · ${fmt(t.dueBefore, { date: formatDate(selected.due_date, lang) })}` : ''}
              </DialogDescription>
            </DialogHeader>

            {rosterError ? (
              <ErrorBox message={rosterError} onRetry={() => void loadRoster(selected)} />
            ) : !roster ? (
              <Spinner />
            ) : (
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
                  {roster.students.map((entry) => {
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
                            className="flex min-h-12 flex-1 items-center gap-2 text-start font-bold text-text"
                          >
                            <FolderOpen className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
                            <span dir="auto">{entry.student_name}</span>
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
                              <p className="whitespace-pre-wrap text-sm leading-relaxed text-text">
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
                            <Field label={t.noteOptional}>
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
                                  ? 'ring-2 ring-emerald-500 ring-offset-2'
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
                                  ? 'ring-2 ring-red-500 ring-offset-2'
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
              </>
            )}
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
          <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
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
  const cls =
    resolved === 'pass'
      ? 'bg-emerald-500/15 text-emerald-600'
      : resolved === 'fail'
        ? 'bg-red-500/15 text-red-600'
        : resolved === 'missing'
          ? 'bg-surface-muted text-muted'
          : 'bg-amber-500/15 text-amber-600'
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ${cls}`}
    >
      {label}
      {sub?.grade !== null && sub?.grade !== undefined && (
        <bdi>
          {sub.grade}/{hw.total_marks}
        </bdi>
      )}
    </span>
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
              className="shrink-0"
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
              <p className="truncate text-sm font-semibold text-text" dir="auto">
                {file.original_name ?? 'homework'}
              </p>
              <p className="text-xs text-muted">
                <bdi>{formatFileSize(file.size_bytes, lang)}</bdi>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onView(file)}
              className="flex min-h-12 items-center gap-1 rounded-xl px-3 text-sm font-bold text-text hover:bg-surface-muted"
            >
              <Eye className="h-5 w-5" aria-hidden="true" />
              {t.homeworkViewFile}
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
