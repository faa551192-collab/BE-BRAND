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
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Mic, Sparkles, Trophy } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { apiErrorLabel, fmt, useLang, gradeLabel } from '../lib/i18n'
import McqEditor from '../components/McqEditor'
import {
  blankQuestion,
  validateMcqQuestions,
  type McqQuestionInput,
} from '../lib/phase19'
import {
  createDraft,
  createSpeakingTask,
  deleteDraft,
  generateDraft,
  getDraft,
  getLeaderboard,
  getLeaderboardSettings,
  isAiUnavailableError,
  listDrafts,
  listSpeakingSubmissions,
  listSpeakingTasks,
  publishDraft,
  replaceDraftQuestions,
  reviewSpeakingSubmission,
  updateLeaderboardSettings,
  type Leaderboard,
  type LeaderboardSettings,
  type RevisionDraft,
  type RevisionDraftDetail,
  type SpeakingSubmission,
  type SpeakingTask,
} from '../lib/phase21c'
import type { Group, Page } from '../lib/types'
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
  Textarea,
} from '../components/ui'
import { ConfirmDialog } from '../components/ConfirmDialog'

export default function Revision() {
  const { org } = useAuth()
  const { t } = useLang()
  const orgId = org?.organizationId

  const [groups, setGroups] = useState<Group[]>([])
  const [drafts, setDrafts] = useState<Page<RevisionDraft> | null>(null)
  const [tasks, setTasks] = useState<Page<SpeakingTask> | null>(null)
  const [settings, setSettings] = useState<LeaderboardSettings | null>(null)
  const [board, setBoard] = useState<Leaderboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<RevisionDraft | null>(null)
  const [error, setError] = useState<string | null>(null)

  // AI draft create form.
  const [draftTitle, setDraftTitle] = useState('')
  const [draftLesson, setDraftLesson] = useState('')
  const [draftGroupId, setDraftGroupId] = useState('')
  const [draftMarks, setDraftMarks] = useState('10')
  const [draftError, setDraftError] = useState<string | null>(null)
  const [aiNotice, setAiNotice] = useState<string | null>(null)

  // Draft being edited (questions in the shared McqEditor).
  const [editingDraft, setEditingDraft] = useState<RevisionDraftDetail | null>(null)
  const [editQuestions, setEditQuestions] = useState<McqQuestionInput[]>([])

  // Speaking task create form.
  const [taskTitle, setTaskTitle] = useState('')
  const [taskInstructions, setTaskInstructions] = useState('')
  const [taskGroupId, setTaskGroupId] = useState('')
  const [taskMinutes, setTaskMinutes] = useState('')
  const [taskError, setTaskError] = useState<string | null>(null)

  // Speaking submissions, per task id.
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  const [submissions, setSubmissions] = useState<SpeakingSubmission[]>([])
  const [subsLoading, setSubsLoading] = useState(false)
  const [feedback, setFeedback] = useState<Record<string, string>>({})

  const loadAll = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const [g, d, tk, s] = await Promise.all([
        api<Page<Group>>(`/groups${qs({ organization_id: orgId, per_page: 100 })}`),
        listDrafts(orgId),
        listSpeakingTasks(orgId),
        getLeaderboardSettings(orgId),
      ])
      setGroups(g.items)
      setDrafts(d)
      setTasks(tk)
      setSettings(s)
      try {
        setBoard(await getLeaderboard(orgId))
      } catch {
        setBoard(null)
      }
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, t.unknownError])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const reloadDrafts = useCallback(async () => {
    if (!orgId) return
    setDrafts(await listDrafts(orgId))
  }, [orgId])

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

  // --- AI drafts ----------------------------------------------------------

  const submitDraft = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || busy) return
    setBusy(true)
    setDraftError(null)
    try {
      await createDraft(orgId, {
        group_id: draftGroupId || null,
        title: draftTitle.trim(),
        lesson_text: draftLesson.trim(),
        total_marks: Number(draftMarks) || 10,
      })
      setDraftTitle('')
      setDraftLesson('')
      setDraftGroupId('')
      setDraftMarks('10')
      toast.success(t.draftCreated)
      await reloadDrafts()
    } catch (err) {
      setDraftError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const onGenerate = async (draft: RevisionDraft) => {
    if (!orgId) return
    setAiNotice(null)
    try {
      await generateDraft(orgId, draft.id)
      // No key exists today, so this path is not expected — if a
      // provider is ever wired, the draft comes back with questions.
      toast.success(t.draftCreated)
      await reloadDrafts()
    } catch (err) {
      if (isAiUnavailableError(err)) {
        // Honest 501: no LLM provider key is configured. Show the
        // server's message and mark the draft as waiting.
        setAiNotice(err instanceof Error ? err.message : t.aiUnavailable)
        await reloadDrafts()
      } else {
        setDraftError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      }
    }
  }

  const startEditQuestions = async (draft: RevisionDraft) => {
    if (!orgId) return
    try {
      const detail = await getDraft(orgId, draft.id)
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
    } catch (err) {
      setDraftError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const saveQuestions = async () => {
    if (!orgId || !editingDraft) return
    const err = validateMcqQuestions(editQuestions)
    if (err) {
      setDraftError(mcqErrorText(err))
      return
    }
    setDraftError(null)
    try {
      const saved = await replaceDraftQuestions(orgId, editingDraft.id, editQuestions)
      setEditingDraft(saved)
      toast.success(t.questionsSaved)
      await reloadDrafts()
    } catch (err) {
      setDraftError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const onPublish = async (draft: RevisionDraft) => {
    if (!orgId) return
    if (draft.question_count === 0) {
      setDraftError(t.publishNeedsQuestions)
      return
    }
    try {
      await publishDraft(orgId, draft.id)
      toast.success(t.draftPublished)
      setEditingDraft(null)
      await reloadDrafts()
    } catch (err) {
      setDraftError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const onDeleteDraft = async (draft: RevisionDraft) => {
    if (!orgId) return
    try {
      await deleteDraft(orgId, draft.id)
      toast.success(t.draftDeleted)
      await reloadDrafts()
    } catch (err) {
      setDraftError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  // --- speaking tasks ------------------------------------------------------

  const submitTask = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || busy) return
    setBusy(true)
    setTaskError(null)
    try {
      await createSpeakingTask(orgId, {
        group_id: taskGroupId,
        title: taskTitle.trim(),
        instructions: taskInstructions.trim() || null,
        time_limit_minutes: taskMinutes ? Number(taskMinutes) : null,
      })
      setTaskTitle('')
      setTaskInstructions('')
      setTaskGroupId('')
      setTaskMinutes('')
      toast.success(t.speakingTaskCreated)
      setTasks(await listSpeakingTasks(orgId))
    } catch (err) {
      setTaskError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const toggleSubmissions = async (task: SpeakingTask) => {
    if (!orgId) return
    if (openTaskId === task.id) {
      setOpenTaskId(null)
      return
    }
    setOpenTaskId(task.id)
    setSubsLoading(true)
    try {
      const page = await listSpeakingSubmissions(orgId, task.id)
      setSubmissions(page.items)
    } catch {
      setSubmissions([])
    } finally {
      setSubsLoading(false)
    }
  }

  const onReview = async (task: SpeakingTask, sub: SpeakingSubmission) => {
    if (!orgId) return
    try {
      await reviewSpeakingSubmission(
        orgId,
        task.id,
        sub.student_id,
        feedback[sub.id]?.trim() || null,
      )
      toast.success(t.speakingReviewed)
      const page = await listSpeakingSubmissions(orgId, task.id)
      setSubmissions(page.items)
    } catch (err) {
      setTaskError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  // --- leaderboard settings -------------------------------------------------

  const onToggleSettings = async (patch: { leaderboard_visible?: boolean; leaderboard_top_only?: boolean }) => {
    if (!orgId) return
    try {
      const next = await updateLeaderboardSettings(orgId, patch)
      setSettings(next)
      toast.success(t.leaderboardSettingsSaved)
      try {
        setBoard(await getLeaderboard(orgId))
      } catch {
        setBoard(null)
      }
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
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
        <form onSubmit={submitDraft} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={t.examTitle}>
            <Input value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)} required />
          </Field>
          <Field label={t.tableGroup}>
            <Select value={draftGroupId} onChange={(e) => setDraftGroupId(e.target.value)}>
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
              value={draftMarks}
              onChange={(e) => setDraftMarks(e.target.value)}
              dir="ltr"
              className="ltr text-left"
            />
          </Field>
          <div className="sm:col-span-2 lg:col-span-4">
            <Field label={t.lessonTextLabel}>
              <Textarea
                rows={4}
                value={draftLesson}
                onChange={(e) => setDraftLesson(e.target.value)}
                required
              />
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
                      <p className="font-bold text-text">{d.title}</p>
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
                          <Button variant="secondary" onClick={() => void onGenerate(d)}>
                            {t.generateQuestions}
                          </Button>
                          <Button variant="secondary" onClick={() => void startEditQuestions(d)}>
                            {t.editQuestions}
                          </Button>
                          <Button onClick={() => void onPublish(d)}>{t.publishDraft}</Button>
                          <Button variant="secondary" onClick={() => setPendingDelete(d)}>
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
                      <div className="mt-3 flex gap-2">
                        <Button onClick={() => void saveQuestions()}>{t.save}</Button>
                        <Button variant="secondary" onClick={() => setEditingDraft(null)}>
                          {t.cancel}
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState message={t.noDrafts} />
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
        <form onSubmit={submitTask} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={t.speakingTitle}>
            <Input value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} required />
          </Field>
          <Field label={t.tableGroup}>
            <Select value={taskGroupId} onChange={(e) => setTaskGroupId(e.target.value)} required>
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
              value={taskMinutes}
              onChange={(e) => setTaskMinutes(e.target.value)}
              placeholder={t.speakingNoLimit}
              dir="ltr"
              className="ltr text-left"
            />
          </Field>
          <div className="sm:col-span-2 lg:col-span-4">
            <Field label={t.speakingInstructions}>
              <Textarea
                rows={3}
                value={taskInstructions}
                onChange={(e) => setTaskInstructions(e.target.value)}
                placeholder={t.speakingInstructionsHint}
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
                      <p className="font-bold text-text">{task.title}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        {task.group_name ?? t.general}
                        {task.time_limit_minutes
                          ? ` · ${t.speakingTimeLimit}: ${task.time_limit_minutes}`
                          : ` · ${t.speakingNoLimit}`}
                        {!task.is_active && ` · ${t.inactive}`}
                      </p>
                    </div>
                    <Button variant="secondary" onClick={() => void toggleSubmissions(task)}>
                      {t.speakingSubmissions}
                    </Button>
                  </div>
                  {openTaskId === task.id && (
                    <div className="mt-4 space-y-3">
                      {subsLoading ? (
                        <Spinner />
                      ) : submissions.length === 0 ? (
                        <EmptyState message={t.noSubmissions} />
                      ) : (
                        submissions.map((sub) => (
                          <div
                            key={sub.id}
                            className="rounded-xl border border-border bg-surface-muted/50 p-4"
                          >
                            <p className="text-sm font-bold text-text">{sub.student_name}</p>
                            <p className="mt-1 text-sm text-text">{sub.content}</p>
                            {sub.status === 'reviewed' ? (
                              <p className="mt-2 text-sm text-muted">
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
                                />
                                <Button onClick={() => void onReview(task, sub)}>
                                  {t.speakingReview}
                                </Button>
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState message={t.noSpeakingTask} />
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
                className="h-6 w-6 shrink-0"
                checked={settings.leaderboard_visible}
                onChange={(e) => void onToggleSettings({ leaderboard_visible: e.target.checked })}
              />
              {t.showLeaderboard}
            </label>
            <label className="flex min-h-12 cursor-pointer items-center gap-2 text-sm font-medium text-text">
              <input
                type="checkbox"
                className="h-6 w-6 shrink-0"
                checked={settings.leaderboard_top_only}
                onChange={(e) => void onToggleSettings({ leaderboard_top_only: e.target.checked })}
              />
              {t.top3Only}
            </label>
          </div>
        )}
        {!settings?.leaderboard_visible && (
          <p className="mt-4 text-sm text-muted">{t.leaderboardHidden}</p>
        )}
        <div className="mt-6">
          {board && board.entries.length > 0 ? (
            <ol className="space-y-2">
              {board.entries.map((entry) => (
                <li
                  key={entry.student_id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-4 py-3"
                >
                  <span className="font-bold text-text">
                    {entry.rank}. {entry.full_name}
                  </span>
                  <span className="text-sm text-muted">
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
