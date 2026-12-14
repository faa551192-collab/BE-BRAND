// Revision studio (Phase 21C) — the teacher's page for student
// ideas: AI revision-quiz drafts, speaking tasks, leaderboard
// settings.
//
// - AI drafts: the teacher pastes lesson text; generation needs an
//   LLM provider key, which the platform does NOT have — so the
//   Generate button shows the honest 501 state (no faked
//   questions), and the teacher writes/edits the questions by hand
//   in the shared McqEditor (Phase 19, reused — no second builder)
//   and publishes explicitly. Publish creates a real
//   'revision'/'mcq' exam students take in-app.
// - Speaking tasks: create a task (new one deactivates the current
//   one in the group), review text submissions. Voice recording is
//   PARKED — submissions are text only.
// - Leaderboard: show/hide + top-3-only toggles, with a live
//   preview. Points are computed from real records server-side;
//   nothing here awards points by hand.
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Mic, Sparkles, Trophy } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, fmt, useLang, gradeLabel } from '../lib/i18n'
import McqEditor from '../components/McqEditor'
import {
  blankQuestion,
  validateMcqQuestions,
  type McqQuestionInput,
} from '../lib/phase19'
import {
  isAiUnavailableError,
  type RevisionDraft,
  type RevisionDraftDetail,
  type SpeakingSubmission,
  type SpeakingTask,
} from '../lib/phase21c'
import {
  useCreateDraft,
  useCreateSpeakingTask,
  useDeleteDraft,
  useDraftDetail,
  useGenerateDraft,
  useLeaderboardPreview,
  useLeaderboardSettingsQuery,
  useOrgGroups,
  usePublishDraft,
  useReplaceDraftQuestions,
  useReviewSpeaking,
  useRevisionDraftsList,
  useSpeakingSubmissions,
  useSpeakingTasksList,
  useUpdateLeaderboardSettings,
} from '../lib/queries-student'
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

export default function Revision() {
  const { org } = useAuth()
  const { t } = useLang()
  const orgId = org?.organizationId

  const [draftsPage, setDraftsPage] = useState(1)
  const [tasksPage, setTasksPage] = useState(1)
  const [subsPage, setSubsPage] = useState(1)
  const groupsQ = useOrgGroups(orgId)
  const draftsQ = useRevisionDraftsList(orgId, draftsPage)
  const tasksQ = useSpeakingTasksList(orgId, tasksPage)
  const settingsQ = useLeaderboardSettingsQuery(orgId)
  const boardQ = useLeaderboardPreview(orgId)
  const groups = groupsQ.data ?? []
  const drafts = draftsQ.data ?? null
  const tasks = tasksQ.data ?? null
  const settings = settingsQ.data ?? null
  const board = boardQ.data ?? null
  const loading =
    !!orgId &&
    [groupsQ, draftsQ, tasksQ, settingsQ].some((q) => q.isPending)
  const [pendingDelete, setPendingDelete] = useState<RevisionDraft | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const queryError = [groupsQ, draftsQ, tasksQ, settingsQ].find(
    (q) => q.isError,
  )?.error
  const error =
    actionError ??
    (queryError
      ? queryError instanceof Error
        ? apiErrorLabel(t, queryError.message)
        : t.unknownError
      : null)
  const loadAll = async () => {
    setActionError(null)
    await Promise.all([
      groupsQ.refetch(), draftsQ.refetch(), tasksQ.refetch(), settingsQ.refetch(),
    ])
  }

  const createDraftM = useCreateDraft(orgId)
  const generateDraftM = useGenerateDraft(orgId)
  const draftDetailM = useDraftDetail(orgId)
  const replaceQuestionsM = useReplaceDraftQuestions(orgId)
  const publishDraftM = usePublishDraft(orgId)
  const deleteDraftM = useDeleteDraft(orgId)
  const createTaskM = useCreateSpeakingTask(orgId)
  const reviewM = useReviewSpeaking(orgId)
  const updateSettingsM = useUpdateLeaderboardSettings(orgId)
  const busy = createDraftM.isPending || createTaskM.isPending

  // AI draft create form (RHF/Zod; required = title + lesson text,
  // exactly the old native-required behaviour, errors in place).
  const draftSchema = useMemo(
    () =>
      z.object({
        title: z.string().trim().min(1, t.fieldRequired),
        groupId: z.string(),
        marks: z.string(),
        lesson: z.string().trim().min(1, t.fieldRequired),
      }),
    [t],
  )
  const draftForm = useForm({
    resolver: zodResolver(draftSchema),
    defaultValues: { title: '', groupId: '', marks: '10', lesson: '' },
  })
  const [draftError, setDraftError] = useState<string | null>(null)
  const [aiNotice, setAiNotice] = useState<string | null>(null)

  // Draft being edited (questions in the shared McqEditor).
  const [editingDraft, setEditingDraft] = useState<RevisionDraftDetail | null>(null)
  const [editQuestions, setEditQuestions] = useState<McqQuestionInput[]>([])

  // Speaking task create form (RHF/Zod).
  const taskSchema = useMemo(
    () =>
      z.object({
        title: z.string().trim().min(1, t.fieldRequired),
        groupId: z.string().min(1, t.fieldRequired),
        minutes: z.string(),
        instructions: z.string(),
      }),
    [t],
  )
  const taskForm = useForm({
    resolver: zodResolver(taskSchema),
    defaultValues: { title: '', groupId: '', minutes: '', instructions: '' },
  })
  const [taskError, setTaskError] = useState<string | null>(null)

  // Speaking submissions, per task id (lazy query on expand).
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  const submissionsQ = useSpeakingSubmissions(orgId, openTaskId, subsPage)
  const submissions = submissionsQ.data?.items ?? []
  const submissionsTotal = submissionsQ.data?.total ?? 0
  const subsLoading = !!openTaskId && submissionsQ.isPending
  const [feedback, setFeedback] = useState<Record<string, string>>({})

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

  const statusBadge = (status: RevisionDraft['status']): string => {
    if (status === 'awaiting_generation') return t.draftStatusAwaiting
    if (status === 'ready') return t.draftStatusReady
    if (status === 'published') return t.draftStatusPublished
    return t.draftStatusDraft
  }

  const errLabel = (err: unknown) =>
    err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError

  // --- AI drafts ----------------------------------------------------------

  const submitDraft = draftForm.handleSubmit((values) => {
    if (!orgId || busy) return
    setDraftError(null)
    createDraftM.mutate(
      {
        group_id: values.groupId || null,
        title: values.title.trim(),
        lesson_text: values.lesson.trim(),
        total_marks: Number(values.marks) || 10,
      },
      {
        onSuccess: () => {
          draftForm.reset()
          toast.success(t.draftCreated)
        },
        onError: (err) => setDraftError(errLabel(err)),
      },
    )
  })

  const onGenerate = (draft: RevisionDraft) => {
    if (!orgId) return
    setAiNotice(null)
    generateDraftM.mutate(draft.id, {
      // No key exists today, so this path is not expected — if a
      // provider is ever wired, the draft comes back with questions.
      onSuccess: () => toast.success(t.draftCreated),
      onError: (err) => {
        if (isAiUnavailableError(err)) {
          // Honest 501: no LLM provider key is configured. Show the
          // translated notice, never the raw English server message.
          setAiNotice(t.aiUnavailable)
        } else {
          setDraftError(errLabel(err))
        }
      },
    })
  }

  const startEditQuestions = (draft: RevisionDraft) => {
    if (!orgId) return
    draftDetailM.mutate(draft.id, {
      onSuccess: (detail) => {
        setEditingDraft(detail)
        setEditQuestions(
          detail.questions.length > 0
            ? detail.questions.map((q) => ({
                question_text: q.question_text,
                options: q.options,
                correct_option: q.correct_option,
              }))
            : [blankQuestion()],
        )
      },
      onError: (err) => setDraftError(errLabel(err)),
    })
  }

  const saveQuestions = () => {
    if (!orgId || !editingDraft) return
    const err = validateMcqQuestions(editQuestions)
    if (err) {
      setDraftError(mcqErrorText(err))
      return
    }
    setDraftError(null)
    replaceQuestionsM.mutate(
      { draftId: editingDraft.id, questions: editQuestions },
      {
        onSuccess: (saved) => {
          setEditingDraft(saved)
          toast.success(t.questionsSaved)
        },
        onError: (e) => setDraftError(errLabel(e)),
      },
    )
  }

  const onPublish = (draft: RevisionDraft) => {
    if (!orgId) return
    if (draft.question_count === 0) {
      setDraftError(t.publishNeedsQuestions)
      return
    }
    publishDraftM.mutate(draft.id, {
      onSuccess: () => {
        toast.success(t.draftPublished)
        setEditingDraft(null)
      },
      onError: (err) => setDraftError(errLabel(err)),
    })
  }

  const onDeleteDraft = async (draft: RevisionDraft) => {
    if (!orgId) return
    try {
      await deleteDraftM.mutateAsync(draft.id)
      toast.success(t.draftDeleted)
    } catch (err) {
      setDraftError(errLabel(err))
    }
  }

  // --- speaking tasks ------------------------------------------------------

  const submitTask = taskForm.handleSubmit((values) => {
    if (!orgId || busy) return
    setTaskError(null)
    createTaskM.mutate(
      {
        group_id: values.groupId,
        title: values.title.trim(),
        instructions: values.instructions.trim() || null,
        time_limit_minutes: values.minutes ? Number(values.minutes) : null,
      },
      {
        onSuccess: () => {
          taskForm.reset()
          toast.success(t.speakingTaskCreated)
        },
        onError: (err) => setTaskError(errLabel(err)),
      },
    )
  })

  const toggleSubmissions = (task: SpeakingTask) => {
    setOpenTaskId(openTaskId === task.id ? null : task.id); setSubsPage(1)
  }

  const onReview = (task: SpeakingTask, sub: SpeakingSubmission) => {
    if (!orgId) return
    reviewM.mutate(
      {
        taskId: task.id,
        studentId: sub.student_id,
        feedback: feedback[sub.id]?.trim() || null,
      },
      {
        onSuccess: () => toast.success(t.speakingReviewed),
        onError: (err) => setTaskError(errLabel(err)),
      },
    )
  }

  // --- leaderboard settings -------------------------------------------------

  const onToggleSettings = (patch: { leaderboard_visible?: boolean; leaderboard_top_only?: boolean }) => {
    if (!orgId) return
    updateSettingsM.mutate(patch, {
      onSuccess: () => toast.success(t.leaderboardSettingsSaved),
      onError: (err) => setActionError(errLabel(err)),
    })
  }

  // Step 5: org guard (same as sibling pages) — without it a super
  // admin with no org hung on the spinner forever, because loadAll
  // returns early and never clears `loading`.
  if (!orgId) {
    return <PageHeader title={t.revisionStudio} subtitle={t.noOrganization} />
  }
  if (loading) return <Spinner />

  return (
    <div className="space-y-6">
      <ConfirmDialog open={pendingDelete !== null} onOpenChange={(o) => !o && setPendingDelete(null)} title={t.deleteDraft} destructive busy={busy} onConfirm={async () => { if (pendingDelete) await onDeleteDraft(pendingDelete); setPendingDelete(null) }} />
      <PageHeader title={t.revisionStudio} subtitle={t.aiDraftHint} />

      {error && <ErrorBox message={error} onRetry={() => void loadAll()} />}

      {/* AI revision-quiz drafts */}
      <Card className="p-6">
        <div className="mb-4 flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-extrabold text-text">{t.aiDrafts}</h2>
        </div>
        <form onSubmit={submitDraft} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label={t.examTitle} required error={draftForm.formState.errors.title?.message}>
            <Input {...draftForm.register('title')} />
          </Field>
          <Field label={t.tableGroup}>
            <Select {...draftForm.register('groupId')}>
              <option value="">{t.general}</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} · {gradeLabel(t, g.grade_level)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.totalMarks}>
            <Input
              type="number"
              min="0.01"
              step="0.01"
              {...draftForm.register('marks')}
              dir="ltr"
              className="ltr text-left"
            />
          </Field>
          <div className="sm:col-span-2 lg:col-span-3">
            <Field label={t.lessonTextLabel} required error={draftForm.formState.errors.lesson?.message}>
              <Textarea rows={4} {...draftForm.register('lesson')} />
            </Field>
            <p className="mt-1 text-xs text-muted">{t.lessonTextHint}</p>
          </div>
          <div className="flex items-end">
            <Button type="submit" disabled={busy}>{t.createDraft}</Button>
          </div>
        </form>
        {draftError && <ErrorBox message={draftError} />}
        {aiNotice && (
          <div className="mt-4 rounded-xl border border-border bg-surface-muted p-4">
            <p className="text-sm font-bold text-text">{t.aiUnavailableTitle}</p>
            <p className="mt-1 text-sm text-muted">{aiNotice}</p>
          </div>
        )}
        <div className="mt-6">
          {drafts && drafts.items.length > 0 ? (
            <ul className="divide-y divide-border">
              {drafts.items.map((d) => (
                <li key={d.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words font-bold text-text">{d.title}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        {d.group_name ?? t.general}
                        {' · '}
                        {statusBadge(d.status)}
                        {d.question_count > 0 &&
                          ` · ${fmt(d.question_count === 1 ? t.questionCountOne : t.questionCountOther, { count: d.question_count })}`}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {d.status !== 'published' && (
                        <>
                          <Button variant="secondary" disabled={generateDraftM.isPending} onClick={() => onGenerate(d)}>
                            {t.generateQuestions}
                          </Button>
                          <Button variant="secondary" disabled={draftDetailM.isPending} onClick={() => startEditQuestions(d)}>
                            {t.editQuestions}
                          </Button>
                          <Button disabled={publishDraftM.isPending} onClick={() => onPublish(d)}>{t.publishDraft}</Button>
                          <Button variant="ghost" className="text-danger-soft-text hover:bg-danger-soft" disabled={deleteDraftM.isPending} onClick={() => setPendingDelete(d)}>
                            {t.deleteDraft}
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  {editingDraft?.id === d.id && (
                    <div className="mt-4 rounded-xl border border-border bg-surface-muted/50 p-4">
                      <h3 className="mb-2 font-semibold text-text">{t.mcqQuestions}</h3>
                      <McqEditor value={editQuestions} onChange={setEditQuestions} />
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button onClick={saveQuestions}>{t.save}</Button>
                        <Button variant="secondary" onClick={() => setEditingDraft(null)}>
                          {t.cancel}
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : drafts ? (
            <EmptyState message={t.noDrafts} />
          ) : null}
          {drafts && drafts.total > 20 && (
            <Pagination page={draftsPage} perPage={20} total={drafts.total} onPage={setDraftsPage} />
          )}
        </div>
      </Card>

      {/* Speaking tasks */}
      <Card className="p-6">
        <div className="mb-4 flex items-center gap-2">
          <Mic className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-extrabold text-text">{t.speakingTasks}</h2>
        </div>
        <p className="mb-4 text-xs text-muted">{t.speakingTaskReplaces}</p>
        <form onSubmit={submitTask} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label={t.speakingTitle} required error={taskForm.formState.errors.title?.message}>
            <Input {...taskForm.register('title')} />
          </Field>
          <Field label={t.tableGroup} required error={taskForm.formState.errors.groupId?.message}>
            <Select {...taskForm.register('groupId')}>
              <option value="">{t.transferPickGroup}</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} · {gradeLabel(t, g.grade_level)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.speakingTimeLimit}>
            <Input
              type="number"
              min="1"
              step="1"
              {...taskForm.register('minutes')}
              placeholder={t.speakingNoLimit}
              dir="ltr"
              className="ltr text-left"
            />
          </Field>
          <div className="sm:col-span-2 lg:col-span-3">
            <Field label={t.speakingInstructions}>
              <Textarea
                rows={3}
                placeholder={t.speakingInstructionsHint}
                {...taskForm.register('instructions')}
              />
            </Field>
          </div>
          <div className="flex items-end">
            <Button type="submit" disabled={busy}>{t.createSpeakingTask}</Button>
          </div>
        </form>
        {taskError && <ErrorBox message={taskError} />}
        <p className="mt-4 text-xs text-muted">{t.speakingVoiceParked}</p>
        <div className="mt-6">
          {tasks && tasks.items.length > 0 ? (
            <ul className="divide-y divide-border">
              {tasks.items.map((task) => (
                <li key={task.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words font-bold text-text">{task.title}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        {task.group_name ?? t.general}
                        {task.time_limit_minutes
                          ? ` · ${t.speakingTimeLimit}: ${task.time_limit_minutes}`
                          : ` · ${t.speakingNoLimit}`}
                        {!task.is_active && ` · ${t.inactive}`}
                      </p>
                    </div>
                    <Button variant="secondary" onClick={() => toggleSubmissions(task)}>
                      {t.speakingSubmissions}
                    </Button>
                  </div>
                  {openTaskId === task.id && (
                    <div className="mt-4 space-y-3">
                      {subsLoading ? (
                        <Spinner />
                      ) : submissionsQ.isError ? (
                        <ErrorBox message={submissionsQ.error instanceof Error ? apiErrorLabel(t, submissionsQ.error.message) : t.unknownError} onRetry={() => void submissionsQ.refetch()} />
                      ) : submissions.length === 0 ? (
                        <EmptyState message={t.noSubmissions} />
                      ) : (
                        submissions.map((sub) => (
                          <div
                            key={sub.id}
                            className="rounded-xl border border-border bg-surface-muted/50 p-4"
                          >
                            <p className="break-words text-sm font-bold text-text"><bdi>{sub.student_name}</bdi></p>
                            <p className="mt-1 break-words text-sm text-text">{sub.content}</p>
                            {sub.status === 'reviewed' ? (
                              <p className="mt-2 break-words text-sm text-muted">
                                {t.speakingFeedback}: {sub.feedback ?? '—'}
                              </p>
                            ) : (
                              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                                <Input
                                  value={feedback[sub.id] ?? ''}
                                  onChange={(e) =>
                                    setFeedback((prev) => ({ ...prev, [sub.id]: e.target.value }))
                                  }
                                  placeholder={t.speakingFeedbackPlaceholder}
                                  aria-label={`${t.speakingFeedback} — ${sub.student_name}`}
                                />
                                <Button disabled={reviewM.isPending} onClick={() => onReview(task, sub)}>
                                  {t.speakingReview}
                                </Button>
                              </div>
                            )}
                          </div>
                        ))
                      )}
                      {submissionsTotal > 20 && (
                        <Pagination page={subsPage} perPage={20} total={submissionsTotal} onPage={setSubsPage} />
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : tasks ? (
            <EmptyState message={t.noSpeakingTask} />
          ) : null}
          {tasks && tasks.total > 20 && (
            <Pagination page={tasksPage} perPage={20} total={tasks.total} onPage={setTasksPage} />
          )}
        </div>
      </Card>

      {/* Leaderboard settings + preview */}
      <Card className="p-6">
        <div className="mb-4 flex items-center gap-2">
          <Trophy className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-extrabold text-text">{t.leaderboardTitle}</h2>
        </div>
        <p className="mb-4 text-xs text-muted">{t.leaderboardHint}</p>
        {settings && (
          <div className="flex flex-wrap gap-4">
            <label className="flex min-h-12 cursor-pointer items-center gap-2 text-sm font-medium text-text">
              <input
                type="checkbox"
                className="h-6 w-6 shrink-0 accent-[var(--accent)]"
                checked={settings.leaderboard_visible}
                onChange={(e) => onToggleSettings({ leaderboard_visible: e.target.checked })}
              />
              {t.showLeaderboard}
            </label>
            <label className="flex min-h-12 cursor-pointer items-center gap-2 text-sm font-medium text-text">
              <input
                type="checkbox"
                className="h-6 w-6 shrink-0 accent-[var(--accent)]"
                checked={settings.leaderboard_top_only}
                onChange={(e) => onToggleSettings({ leaderboard_top_only: e.target.checked })}
              />
              {t.top3Only}
            </label>
          </div>
        )}
        {settings && !settings.leaderboard_visible && (
          <p className="mt-4 text-sm text-muted">{t.leaderboardHidden}</p>
        )}
        <div className="mt-6">
          {boardQ.isPending ? (
            <Spinner />
          ) : boardQ.isError ? (
            <ErrorBox message={boardQ.error instanceof Error ? apiErrorLabel(t, boardQ.error.message) : t.unknownError} onRetry={() => void boardQ.refetch()} />
          ) : board && board.entries.length > 0 ? (
            <ol className="space-y-2">
              {board.entries.map((entry) => (
                <li
                  key={entry.student_id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-4 py-3"
                >
                  <span className="min-w-0 break-words font-bold text-text">
                    <bdi dir="ltr">{entry.rank}.</bdi> <bdi>{entry.full_name}</bdi>
                  </span>
                  <span className="min-w-0 break-words text-sm text-muted">
                    {entry.points} {t.pointsUnit}
                    {' · '}
                    {t.pointsAttendance} {entry.attendance_points}
                    {' · '}
                    {t.pointsHomework} {entry.homework_points}
                    {' · '}
                    {t.pointsExams} {entry.exam_points}
                    {' · '}
                    {t.pointsSpeaking} {entry.speaking_points}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState message={t.noLeaderboardYet} />
          )}
        </div>
      </Card>
    </div>
  )
}
