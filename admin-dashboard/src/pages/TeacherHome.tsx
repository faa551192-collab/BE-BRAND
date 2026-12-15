import { Suspense, lazy, memo, useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  CalendarCheck,
  CheckCircle2,
  CircleAlert,
  Copy,
  Plus,
  Printer,
} from 'lucide-react'
import { z } from 'zod'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, fmt, useLang, gradeLabel, type Strings } from '../lib/i18n'
import { formatDate, formatMoney } from '../lib/format'
import { isVideoUploadEnabled } from '../lib/featureFlags'
import {
  useChangeAssistantJob,
  useCreateAssistant,
  useCreateStudent,
  useDuplicateExam,
  useDuplicateGroup,
  useLatestExams,
  useTeacherHubPage,
} from '../lib/queries-students'
import {
  EMPTY_STUDENT_FORM,
  studentFormToPayload,
  studentSchemaFor,
  type StudentFormValues,
} from '../lib/studentForm'
import type {
  AssistantJob,
  HubSession,
  TeacherHub,
} from '../lib/teacherHub'
import { OnboardingChecklist } from '../components/OnboardingChecklist'
import { CocktailCta, CocktailRing, CocktailTicket, CocktailTitle, CocktailToday } from '../components/cocktail'
import { Button, Card, EmptyState, ErrorBox, Field, Input, PageHeader, PercentText, Select, Skeleton, SkeletonRows, Textarea } from '../components/ui'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
// Perf pass: both dialogs load on first open, not with the hub —
// a teacher who never taps a student name / print button never
// downloads or parses them.
const loadStudentFileDialog = () => import('../components/StudentFileDialog')
const loadPrintSheetDialog = () => import('../components/PrintSheetDialog')
const StudentFileDialog = lazy(loadStudentFileDialog)
const OwnerAdminOverview = lazy(() => import('../components/OwnerAdminOverview'))
const PrintSheetDialog = lazy(loadPrintSheetDialog)

const GRADES = ['1', '2', '3', '4', '5', '6', 'prep1', 'prep2', 'prep3', 'sec1', 'sec2', 'sec3']

const JOB_OPTIONS: AssistantJob[] = ['attendance', 'grades', 'fees', 'all']

/** One group, once — a group with two slots today appears twice in
 *  today_sessions but counts once in the stats and the groups list. */
function dedupeGroups(hub: TeacherHub) {
  const byId = new Map<string, HubSession>()
  for (const s of [...hub.today_sessions, ...hub.unscheduled_groups]) {
    const prev = byId.get(s.group_id)
    if (!prev || s.recorded) byId.set(s.group_id, s)
  }
  return [...byId.values()]
}

function sessionTime(s: HubSession): string | null {
  if (!s.start_time) return null
  return s.end_time ? `${s.start_time} – ${s.end_time}` : s.start_time
}

/**
 * Teacher workspace (Phase 18): the whole page is one backend call
 * (GET /teacher/hub) plus the latest exams. Everything shown comes
 * from the API — no mock data. Assistants get `business: null` from
 * the backend and never see money; the sections below hide instead
 * of showing zeros as if they were real.
 */
/** Assistant form (OWNER/ADMIN): RHF + Zod like the student form.
 *  Password length is the backend's rule — only presence is checked
 *  here so the client never invents a stricter policy. */
function assistantSchemaFor(t: Strings) {
  return z.object({
    email: z
      .string()
      .trim()
      .min(1, t.fieldRequired)
      .refine((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), t.invalidEmail),
    password: z.string().min(1, t.fieldRequired),
    full_name: z.string(),
    assistant_job: z.enum(['attendance', 'grades', 'fees', 'all']),
  })
}
type AssistantFormValues = z.infer<ReturnType<typeof assistantSchemaFor>>


/** Memoized session row: the hub lists rerender only when their own
 *  data changes, not on every form/dialog state change above them. */
const SessionRow = memo(function SessionRow({
  s,
  t,
  canRecordToday,
  onPrint,
}: {
  s: HubSession
  t: Strings
  canRecordToday: boolean
  onPrint: (group: { id: string; name: string }) => void
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3">
      <div className="min-w-0 flex-1">
        <p className="break-words font-medium text-text">
          {sessionTime(s) && (
            <span className="me-2 text-sm font-semibold text-accent ltr" dir="ltr">
              {sessionTime(s)}
            </span>
          )}
          {s.name} · {gradeLabel(t, s.grade_level)}
        </p>
        <p className="text-xs text-muted">
          {fmt(s.student_count === 1 ? t.studentCountOne : t.studentCountOther, { count: s.student_count })}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {s.recorded ? (
          <span className="flex items-center gap-1 rounded-full bg-success-soft px-3 py-1 text-xs font-semibold text-success-soft-text">
            <CheckCircle2 className="h-4 w-4" /> {t.recordedToday}
          </span>
        ) : (
          <span className="flex items-center gap-1 rounded-full bg-warning-soft px-3 py-1 text-xs font-semibold text-warning">
            <CircleAlert className="h-4 w-4" /> {t.notRecordedYet}
          </span>
        )}
        {canRecordToday && !s.recorded && (
          <Link to={`/attendance?group_id=${s.group_id}`}>
            <Button variant="secondary">
              <CalendarCheck className="h-4 w-4" /> {t.recordAttendanceBtn}
            </Button>
          </Link>
        )}
        <Button
          variant="secondary"
          onMouseEnter={() => void loadPrintSheetDialog()}
          onFocus={() => void loadPrintSheetDialog()}
          onClick={() => onPrint({ id: s.group_id, name: s.name })}
          aria-label={`${t.printSheetBtn} — ${s.name}`}
        >
          <Printer className="h-4 w-4" />
        </Button>
      </div>
    </li>
  )
})

/** Student name + code button opening the student file (used by the
 *  unpaid / late / absences / follow-up lists). Memoized like
 *  SessionRow. */
const StudentNameButton = memo(function StudentNameButton({
  id,
  name,
  code,
  onOpen,
}: {
  id: string
  name: string | null
  code?: string | null
  onOpen: (id: string, name: string | null) => void
}) {
  return (
    <button
      className="inline-flex min-h-12 min-w-0 items-center break-words text-start font-medium text-text underline-offset-4 hover:underline"
      onMouseEnter={() => void loadStudentFileDialog()}
      onFocus={() => void loadStudentFileDialog()}
      onTouchStart={() => void loadStudentFileDialog()}
      onClick={() => onOpen(id, name)}
    >
      {name ?? '—'}
      {code ? (
        <span className="ms-2 shrink-0 whitespace-nowrap rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold text-muted ltr" dir="ltr">
          #{code}
        </span>
      ) : null}
    </button>
  )
})

export default function TeacherHome() {
  const { org, user, canManageOrg, canManageStudents, canRecordAttendance, assistantJob } = useAuth()
  const { t, lang } = useLang()
  const [showAddStudent, setShowAddStudent] = useState(false)
  const [fileStudent, setFileStudent] = useState<{ id: string; name: string | null } | null>(null)
  const [printGroup, setPrintGroup] = useState<{ id: string; name: string } | null>(null)
  // Stable callbacks so the memoized rows below skip rerenders.
  const openFile = useCallback(
    (id: string, name: string | null) => setFileStudent({ id, name }),
    [],
  )
  const openPrint = useCallback(
    (group: { id: string; name: string }) => setPrintGroup(group),
    [],
  )

  const orgId = org?.organizationId
  const isAssistant = org?.role === 'ASSISTANT'
  // Phase 18: an assistant whose ONE job is grades/fees cannot record
  // attendance (the backend 403s the write) — hide the button for
  // them. A null job (legacy account) keeps the old behavior.
  const canRecordToday =
    canRecordAttendance &&
    (assistantJob === null ||
      assistantJob === undefined ||
      assistantJob === 'attendance' ||
      assistantJob === 'all')

  const schema = useMemo(() => studentSchemaFor(lang), [lang])
  const studentForm = useForm<StudentFormValues>({
    resolver: zodResolver(schema),
    defaultValues: EMPTY_STUDENT_FORM,
  })
  const assistantSchema = useMemo(() => assistantSchemaFor(t), [t])
  const assistantForm = useForm<AssistantFormValues>({
    resolver: zodResolver(assistantSchema),
    defaultValues: { email: '', password: '', full_name: '', assistant_job: 'attendance' },
  })

  // Group A internals: hub and exams are independent queries — an
  // exams failure no longer blanks the whole teacher home (the old
  // Promise.all did), and each section retries on its own.
  const hubQ = useTeacherHubPage(orgId)
  const hub = hubQ.data ?? null
  const examsQ = useLatestExams(orgId)
  const exams = examsQ.data ?? null

  const createStudentMutation = useCreateStudent(orgId)
  const duplicateGroupMutation = useDuplicateGroup(orgId)
  const duplicateExamMutation = useDuplicateExam(orgId)
  const createAssistantMutation = useCreateAssistant(orgId)
  const changeJobMutation = useChangeAssistantJob(orgId)
  const busy = createStudentMutation.isPending
  const assistantBusy = createAssistantMutation.isPending

  const groups = useMemo(() => (hub ? dedupeGroups(hub) : []), [hub])
  const totalStudents = groups.reduce((sum, g) => sum + g.student_count, 0)
  const recordedCount = groups.filter((g) => g.recorded).length

  if (!orgId) {
    return (
      <PageHeader
        title={t.teacherHome}
        subtitle={t.noOrgMember}
      />
    )
  }

  if (hubQ.isPending)
    return (
      <div>
        <PageHeader title={t.teacherHome} subtitle={fmt(t.teacherSubtitle, { name: user?.full_name ?? '' })} />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
        <div className="mt-6">
          <SkeletonRows rows={4} />
        </div>
      </div>
    )
  if (hubQ.isError || !hub)
    return (
      <ErrorBox
        message={hubQ.error instanceof Error ? apiErrorLabel(t, hubQ.error.message) : t.unknownError}
        onRetry={() => void hubQ.refetch()}
      />
    )

  const title = isAssistant ? t.groups : canManageOrg ? t.dashboard : t.teacherHome
  const subtitle = fmt(isAssistant ? t.assistantSubtitle : t.teacherSubtitle, { name: user?.full_name ?? '' })
  const business = hub.business

  const createStudent = async (values: StudentFormValues) => {
    if (!orgId || busy) return
    try {
      await createStudentMutation.mutateAsync(studentFormToPayload(values))
      studentForm.reset(EMPTY_STUDENT_FORM)
      setShowAddStudent(false)
      toast.success(t.studentAdded)
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const onDuplicateGroup = async (groupId: string) => {
    if (!orgId || duplicateGroupMutation.isPending) return
    try {
      await duplicateGroupMutation.mutateAsync(groupId)
      toast.success(t.groupDuplicated)
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const onDuplicateExam = async (examId: string) => {
    if (!orgId || duplicateExamMutation.isPending) return
    try {
      await duplicateExamMutation.mutateAsync(examId)
      toast.success(t.examDuplicated)
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const createAssistant = async (values: AssistantFormValues) => {
    if (!orgId || assistantBusy) return
    try {
      await createAssistantMutation.mutateAsync({
        email: values.email.trim(),
        password: values.password,
        full_name: values.full_name.trim() || undefined,
        assistant_job: values.assistant_job,
      })
      assistantForm.reset({
        email: '',
        password: '',
        full_name: '',
        assistant_job: values.assistant_job,
      })
      toast.success(t.assistantAdded)
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const changeAssistantJob = async (userId: string, job: AssistantJob) => {
    if (!orgId || changeJobMutation.isPending) return
    try {
      await changeJobMutation.mutateAsync({ userId, job })
      toast.success(t.jobChanged)
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const jobLabel = (job: AssistantJob | null): string =>
    job === 'attendance'
      ? t.jobAttendance
      : job === 'grades'
        ? t.jobGrades
        : job === 'fees'
          ? t.jobFees
          : job === 'all'
            ? t.jobAll
            : t.jobNone



  const isOwnerHome = canManageOrg && business?.collected_piasters != null
  const collectedPct =
    isOwnerHome && business.expected_piasters
      ? Math.round((business.collected_piasters! / business.expected_piasters) * 100)
      : null
  const recordedPct = groups.length ? Math.round((recordedCount / groups.length) * 100) : null
  const firstSession = hub.today_sessions[0]

  return (
    <div>
      {/* Cocktail v8 (owner-approved Dec 15): white bg, giant title,
          purple perforated ticket + ring, one orange CTA, lavender
          today card. Real hub data only; null amounts stay dashes. */}
      <CocktailTitle
        roleChip={isAssistant ? t.cocktailAssistantChip : canManageOrg ? t.cocktailOwnerChip : t.cocktailTeacherChip}
        titleLead={isOwnerHome ? t.cocktailOwnerTitleLead : t.cocktailTeacherTitleLead}
        titleAccent={isOwnerHome ? t.cocktailOwnerTitleAccent : t.cocktailTeacherTitleAccent}
        subtitle={`${subtitle} — ${isOwnerHome ? t.cocktailOwnerSub : t.cocktailTeacherSub}`}
      />
      {canManageStudents && (
        <div className="mb-4">
          <Button variant="secondary" onClick={() => setShowAddStudent(true)}>
            <Plus className="h-4 w-4" /> {t.addStudent}
          </Button>
        </div>
      )}
      {isOwnerHome ? (
        <>
          <CocktailTicket
            ariaLabel={t.businessOverview}
            label={t.cocktailCollectedSoFar}
            bigValue={Math.round(business.collected_piasters! / 100).toLocaleString('en-US')}
            bigUnit={t.cocktailEgp}
            ring={
              <CocktailRing
                pct={collectedPct}
                center={collectedPct === null ? '—' : `${collectedPct}%`}
                caption={t.cocktailOfExpected}
              />
            }
            stats={[
              { value: business.expected_piasters != null ? Math.round(business.expected_piasters / 100).toLocaleString('en-US') : '—', label: t.expectedMoney },
              { value: business.remaining_piasters != null ? Math.round(business.remaining_piasters / 100).toLocaleString('en-US') : '—', label: t.remainingMoney },
              { value: business.unpaid_students, label: t.cocktailUnpaidStudents },
            ]}
          />
          <CocktailCta to="/finance">{t.cocktailCollectCta}</CocktailCta>
        </>
      ) : (
        <>
          <CocktailTicket
            ariaLabel={title}
            label={t.cocktailMyStudents}
            bigValue={totalStudents.toLocaleString('en-US')}
            ring={
              <CocktailRing
                pct={recordedPct}
                center={recordedPct === null ? '—' : `${recordedPct}%`}
                caption={t.cocktailRecordedOfGroups}
              />
            }
            stats={[
              { value: groups.length, label: t.myGroupsLabel },
              { value: `${recordedCount} / ${groups.length}`, label: t.todayAttendanceStat },
              { value: business ? business.unpaid_students : '—', label: t.cocktailUnpaidStudents },
            ]}
          />
          <CocktailCta to="/attendance">{t.cocktailAttendanceCta}</CocktailCta>
        </>
      )}
      <CocktailToday
        title={firstSession ? `${t.cocktailTodayTitle} — ${firstSession.name}` : t.cocktailTodayTitle}
        sub={
          firstSession
            ? fmt(t.cocktailTodayRecorded, { recorded: recordedCount, total: groups.length })
            : t.cocktailTodayNone
        }
        segments={{ filled: recordedCount, total: groups.length }}
      />

      <OnboardingChecklist onboarding={hub.onboarding} />


      {/* Business overview — Dec 12 payment privacy: only the
          owner sees amounts; supervision sees paid/unpaid counts
          and who is unpaid (amounts arrive null). */}
      {business && (
        <Card className="mt-6 p-5">
          <h2 className="mb-3 font-bold text-text">{t.businessOverview}</h2>
          {business.expected_piasters != null && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <p className="text-sm text-muted">{t.expectedMoney}</p>
              <p className="text-2xl font-bold text-text text-start">
                <bdi>{formatMoney(business.expected_piasters, lang)}</bdi>
              </p>
            </div>
            <div>
              <p className="text-sm text-muted">{t.collectedMoney}</p>
              <p className="mt-1 inline-flex rounded-full bg-success px-3 py-0.5 text-2xl font-bold text-on-success">
                <bdi>{formatMoney(business.collected_piasters, lang)}</bdi>
              </p>
            </div>
            <div>
              <p className="text-sm text-muted">{t.remainingMoney}</p>
              <p className="mt-1 inline-flex rounded-full bg-danger px-3 py-0.5 text-2xl font-bold text-on-danger">
                <bdi>{formatMoney(business.remaining_piasters, lang)}</bdi>
              </p>
            </div>
          </div>
          )}
          <p className="mt-3 text-sm text-muted">
            {t.paidStudentsLabel}: {business.paid_students} · {t.unpaidStudentsLabel}:{' '}
            {business.unpaid_students}
          </p>
          {business.per_group.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[35rem] text-sm">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th scope="col" className="py-2 pe-2 text-start font-medium">{t.groups}</th>
                    {business.expected_piasters != null && (
                      <>
                        <th scope="col" className="py-2 pe-2 text-start font-medium">{t.expectedMoney}</th>
                        <th scope="col" className="py-2 pe-2 text-start font-medium">{t.collectedMoney}</th>
                        <th scope="col" className="py-2 pe-2 text-start font-medium">{t.remainingMoney}</th>
                      </>
                    )}
                    <th scope="col" className="py-2 text-start font-medium">{t.paidStudentsLabel}</th>
                  </tr>
                </thead>
                <tbody>
                  {business.per_group.map((g) => (
                    <tr key={g.group_id} className="border-b border-border">
                      <td className="py-2 pe-2 font-medium text-text">{g.name}</td>
                      {business.expected_piasters != null && (
                        <>
                          <td className="py-2 pe-2 text-muted text-start">
                            <bdi>{formatMoney(g.expected_piasters, lang)}</bdi>
                          </td>
                          <td className="py-2 pe-2 text-muted text-start">
                            <bdi>{formatMoney(g.collected_piasters, lang)}</bdi>
                          </td>
                          <td className="py-2 pe-2 text-muted text-start">
                            <bdi>{formatMoney(g.remaining_piasters, lang)}</bdi>
                          </td>
                        </>
                      )}
                      <td className="py-2 text-muted">
                        {g.paid_students} / {g.paid_students + g.unpaid_students}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <h3 className="mb-2 mt-4 font-semibold text-text">{t.topUnpaidTitle}</h3>
          {business.top_unpaid.length > 0 ? (
            <ul className="divide-y divide-border">
              {business.top_unpaid.map((u) => (
                <li key={u.student_id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <StudentNameButton id={u.student_id} name={u.full_name} code={u.code} onOpen={openFile} />
                  <span className="shrink-0 ps-2 text-end text-muted">
                    <bdi>{formatMoney(u.balance_piasters, lang)}</bdi>
                    {u.due_date ? ` · ${fmt(t.dueOn, { date: formatDate(u.due_date, lang) })}` : ''}
                    {u.days_overdue !== null && u.days_overdue !== undefined && u.days_overdue > 0
                      ? ` · ${fmt(t.overdueByDays, { days: u.days_overdue })}`
                      : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState message={t.noUnpaid} />
          )}
        </Card>
      )}

      {canManageOrg && (
        <Suspense fallback={null}>
          <OwnerAdminOverview />
        </Suspense>
      )}

      {groups.length === 0 ? (
        <>
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Card className="p-5">
              <h2 className="mb-1 font-bold text-text">{t.homework}</h2>
              <p className="mb-3 text-sm text-muted">{t.homeworkCardDesc}</p>
              <Link to="/homework">
                <Button variant="secondary">{t.openHomeworkPage}</Button>
              </Link>
            </Card>
            <Card className="p-5">
              <h2 className="mb-1 font-bold text-text">{t.lessons}</h2>
              <p className="mb-3 text-sm text-muted">{isVideoUploadEnabled() ? t.lessonsCardDesc : t.lessonsCardDescLinkOnly}</p>
              <Link to="/lessons">
                <Button variant="secondary">{isVideoUploadEnabled() ? t.uploadOrViewLessons : t.addOrViewLessons}</Button>
              </Link>
            </Card>
          </div>
          <Card className="mt-6 p-5">
            <EmptyState message={t.noGroupsAssigned} />
            <div className="mt-4 text-center">
              <Link to="/groups">
                <Button variant="secondary">{t.viewGroupsPage}</Button>
              </Link>
            </div>
          </Card>
        </>
      ) : (
        <>
          {/* Today's sessions, in time order (the backend sorts). */}
          <Card className="mt-6 p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="font-bold text-text">{t.todaySessionsTitle}</h2>
              <Link to="/attendance" className="inline-flex min-h-12 shrink-0 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
                {t.attendancePageLink}
              </Link>
            </div>
            {hub.today_sessions.length > 0 ? (
              <ul className="divide-y divide-border"> {hub.today_sessions.map((s) => (
                    <SessionRow
                      key={`${s.group_id}-${s.start_time ?? 'unscheduled'}`}
                      s={s}
                      t={t}
                      canRecordToday={canRecordToday}
                      onPrint={openPrint}
                    />
                  ))}</ul>
            ) : (
              <EmptyState message={t.noSessionsToday} />
            )}
            {hub.unscheduled_groups.length > 0 && (
              <>
                <h3 className="mb-1 mt-4 font-semibold text-text">{t.unscheduledGroupsTitle}</h3>
                <ul className="divide-y divide-border">
                  {hub.unscheduled_groups.map((g) => (
                    <SessionRow
                      key={`${g.group_id}-unscheduled`}
                      s={{ ...g, start_time: null, end_time: null }}
                      t={t}
                      canRecordToday={canRecordToday}
                      onPrint={openPrint}
                    />
                  ))}
                </ul>
              </>
            )}
          </Card>

          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Quick alerts */}
            <Card className="p-5">
              <h2 className="mb-3 font-bold text-text">{t.quickAlertsTitle}</h2>
              <h3 className="mb-1 text-sm font-semibold text-text">{t.latePayersTitle}</h3>
              {hub.alerts.late_payers.length > 0 ? (
                <ul className="mb-3 divide-y divide-border">
                  {hub.alerts.late_payers.map((a) => (
                    <li key={a.student_id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <StudentNameButton id={a.student_id} name={a.full_name} code={a.code} onOpen={openFile} />
                      <span className="shrink-0 ps-2 text-end text-muted">
                        {a.balance_piasters !== undefined && <bdi>{formatMoney(a.balance_piasters, lang)}</bdi>}
                        {a.days_overdue !== undefined && a.days_overdue > 0
                          ? ` · ${fmt(t.overdueByDays, { days: a.days_overdue })}`
                          : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mb-3 text-sm text-faint">{t.noAlerts}</p>
              )}
              <h3 className="mb-1 text-sm font-semibold text-text">{t.manyAbsencesTitle}</h3>
              {hub.alerts.many_absences.length > 0 ? (
                <ul className="divide-y divide-border">
                  {hub.alerts.many_absences.map((a) => (
                    <li key={a.student_id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <StudentNameButton id={a.student_id} name={a.full_name} code={a.code} onOpen={openFile} />
                      <span className="shrink-0 ps-2 text-end text-muted">
                        {a.absences_30d !== undefined && fmt(t.absences30d, { count: a.absences_30d })}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-faint">{t.noAlerts}</p>
              )}
            </Card>

            {/* Needs follow-up */}
            <Card className="p-5">
              <h2 className="mb-3 font-bold text-text">{t.needsFollowUpTitle}</h2>
              {hub.needs_follow_up.length > 0 ? (
                <ul className="divide-y divide-border">
                  {hub.needs_follow_up.map((f) => (
                    <li key={f.student_id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <StudentNameButton id={f.student_id} name={f.full_name} code={f.code} onOpen={openFile} />
                      <span className="min-w-0 ps-2 text-end text-muted [overflow-wrap:anywhere]">
                        {f.group_name ? `${f.group_name} · ` : ''}
                        {f.reason === 'absences_3_consecutive' ? t.followUpAbsences : t.followUpLatePayment}
                        {f.detail ? ` — ${f.detail}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState message={t.noFollowUp} />
              )}
            </Card>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Pending homework */}
            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="font-bold text-text">{t.pendingHomeworkTitle}</h2>
                <Link to="/homework" className="inline-flex min-h-12 shrink-0 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
                  {t.openHomeworkPage}
                </Link>
              </div>
              {hub.pending_homework.items.length > 0 ? (
                <ul className="divide-y divide-border">
                  {hub.pending_homework.items.map((item) => (
                    <li key={item.homework_id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <Link to="/homework" className="inline-flex min-h-12 min-w-0 items-center break-words hover:underline">
                        <span className="font-medium text-text">{item.title}</span>
                        {item.group_name ? (
                          <span className="text-muted"> · {item.group_name}</span>
                        ) : null}
                      </Link>
                      <span className="shrink-0 ps-2 text-end text-muted">
                        {fmt(t.pendingHomeworkCount, { count: item.ungraded_count })}
                        {item.due_date ? ` · ${formatDate(item.due_date, lang)}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState message={t.noPendingHomework} />
              )}
            </Card>

            {/* Week summary */}
            <Card className="p-5">
              <h2 className="mb-3 font-bold text-text">{t.weekSummaryTitle}</h2>
              <p className="mb-3 text-sm text-muted">
                {formatDate(hub.week_summary.week_start, lang)} –{' '}
                {formatDate(hub.week_summary.week_end, lang)}
              </p>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <div>
                  <p className="text-sm text-muted">{t.weekSessions}</p>
                  <p className="text-2xl font-bold text-text ltr" dir="ltr">
                    {hub.week_summary.sessions}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-muted">{t.weekAttendanceRate}</p>
                  <p className="text-2xl font-bold text-text">
                    <PercentText
                      rate={
                        hub.week_summary.attendance_rate_pct === null
                          ? null
                          : hub.week_summary.attendance_rate_pct * 0.01
                      }
                    />
                  </p>
                </div>
                {hub.week_summary.collected_piasters !== null && (
                  <div>
                    <p className="text-sm text-muted">{t.weekCollected}</p>
                    <p className="break-words text-2xl font-bold tabular-nums text-text">
                      <bdi>{formatMoney(hub.week_summary.collected_piasters, lang)}</bdi>
                    </p>
                  </div>
                )}
              </div>
            </Card>
          </div>

          {/* Assistants — OWNER/ADMIN only (the backend returns [] otherwise). */}
          {canManageOrg && (
            <Card className="mt-6 p-5 bb-cv">
              <h2 className="mb-3 font-bold text-text">{t.assistantsTitle}</h2>
              {hub.assistants.length > 0 ? (
                <ul className="mb-4 divide-y divide-border">
                  {hub.assistants.map((a) => (
                    <li key={a.user_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span className="min-w-0 break-words">
                        <span className="font-medium text-text">{a.full_name}</span>
                        {' · '}
                        <span className="text-muted ltr [overflow-wrap:anywhere]" dir="ltr">{a.email}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-surface-muted px-3 py-1 text-xs font-semibold text-muted">
                          {jobLabel(a.assistant_job)}
                        </span>
                        <Select
                          value={a.assistant_job ?? ''}
                          disabled={changeJobMutation.isPending}
                          onChange={(e) => void changeAssistantJob(a.user_id, e.target.value as AssistantJob)}
                          className="w-36 sm:w-40"
                          aria-label={`${t.assistantJobLabel} — ${a.full_name}`}
                        >
                          {JOB_OPTIONS.map((job) => (
                            <option key={job} value={job}>
                              {jobLabel(job)}
                            </option>
                          ))}
                        </Select>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mb-4 text-sm text-faint">{t.noAssistants}</p>
              )}
              <form onSubmit={assistantForm.handleSubmit(createAssistant)} className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-5">
                <h3 className="font-semibold text-text sm:col-span-2 lg:col-span-5">
                  {t.addAssistantTitle}
                </h3>
                <Field label={t.email} required error={assistantForm.formState.errors.email?.message}>
                  <Input
                    type="email"
                    {...assistantForm.register('email')}
                    dir="ltr"
                    className="ltr text-left"
                  />
                </Field>
                <Field label={t.passwordLabel} required error={assistantForm.formState.errors.password?.message}>
                  <Input
                    type="password"
                    {...assistantForm.register('password')}
                    dir="ltr"
                    className="ltr text-left"
                  />
                </Field>
                <Field label={t.fullNameLabel} error={assistantForm.formState.errors.full_name?.message}>
                  <Input {...assistantForm.register('full_name')} />
                </Field>
                <Field label={t.assistantJobLabel}>
                  <Select {...assistantForm.register('assistant_job')}>
                    {JOB_OPTIONS.map((job) => (
                      <option key={job} value={job}>
                        {jobLabel(job)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="flex items-end">
                  <Button type="submit" disabled={assistantBusy}>
                    {t.addAssistantBtn}
                  </Button>
                </div>
              </form>
            </Card>
          )}

          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Card className="p-5">
              <h2 className="mb-1 font-bold text-text">{t.homework}</h2>
              <p className="mb-3 text-sm text-muted">{t.homeworkCardDesc}</p>
              <Link to="/homework">
                <Button variant="secondary">{t.openHomeworkPage}</Button>
              </Link>
            </Card>
            <Card className="p-5">
              <h2 className="mb-1 font-bold text-text">{t.lessons}</h2>
              <p className="mb-3 text-sm text-muted">{isVideoUploadEnabled() ? t.lessonsCardDesc : t.lessonsCardDescLinkOnly}</p>
              <Link to="/lessons">
                <Button variant="secondary">{isVideoUploadEnabled() ? t.uploadOrViewLessons : t.addOrViewLessons}</Button>
              </Link>
            </Card>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="p-5 bb-cv">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="font-bold text-text">{t.myGroupsLabel}</h2>
                <Link to="/groups" className="inline-flex min-h-12 shrink-0 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
                  {t.viewAll}
                </Link>
              </div>
              <ul className="divide-y divide-border">
                {groups.map((g) => (
                  <li key={g.group_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span className="min-w-0 break-words">
                      <Link to="/groups" className="inline-flex min-h-12 min-w-0 items-center break-words text-start font-medium text-text underline-offset-4 hover:underline">
                        {g.name}
                      </Link>
                      <span className="text-muted">
                        {' · '}
                        {gradeLabel(t, g.grade_level)} ·{' '}
                        {fmt(g.student_count === 1 ? t.studentCountOne : t.studentCountOther, { count: g.student_count })}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-wrap gap-1">
                      <Button
                        variant="secondary"
                        onClick={() => setPrintGroup({ id: g.group_id, name: g.name })}
                        aria-label={`${t.printSheetBtn} — ${g.name}`}
                      >
                        <Printer className="h-4 w-4" />
                      </Button>
                      {canManageStudents && (
                        <Button
                          variant="secondary"
                          disabled={duplicateGroupMutation.isPending}
                          onClick={() => void onDuplicateGroup(g.group_id)}
                          aria-label={`${t.duplicateGroupBtn} — ${g.name}`}
                        >
                          <Copy className="h-4 w-4" /> {t.duplicateGroupBtn}
                        </Button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>

            <Card className="p-5 bb-cv">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="font-bold text-text">{t.latestExamsTitle}</h2>
                <Link to="/exams" className="inline-flex min-h-12 shrink-0 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
                  {t.enterGradesLink}
                </Link>
              </div>
              {examsQ.isPending ? (
                <SkeletonRows rows={3} />
              ) : examsQ.isError ? (
                <ErrorBox
                  message={examsQ.error instanceof Error ? apiErrorLabel(t, examsQ.error.message) : t.unknownError}
                  onRetry={() => void examsQ.refetch()}
                />
              ) : exams && exams.items.length > 0 ? (
                <ul className="divide-y divide-border">
                  {exams.items.map((ex) => (
                    <li key={ex.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span className="min-w-0 break-words font-medium text-text">{ex.title}</span>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-muted">
                          {ex.group_name ?? t.general} · {fmt(ex.total_marks === 1 ? t.marksCountOne : t.marksCountOther, { marks: ex.total_marks })}
                        </span>
                        {canManageStudents && (
                          <Button
                            variant="secondary"
                            disabled={duplicateExamMutation.isPending}
                            onClick={() => void onDuplicateExam(ex.id)}
                            aria-label={`${t.duplicateExamBtn} — ${ex.title}`}
                          >
                            <Copy className="h-4 w-4" /> {t.duplicateExamBtn}
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState message={t.noExamsYet} />
              )}
            </Card>
          </div>
        </>
      )}

      {/* Quick add student — the shared student form schema (lib/studentForm.ts). */}
      {showAddStudent && (
        <Dialog open onOpenChange={(v) => !v && setShowAddStudent(false)}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle className="pe-12 leading-snug [overflow-wrap:anywhere]">{t.addStudentTitle}</DialogTitle>
            </DialogHeader>
            <form
              onSubmit={studentForm.handleSubmit(createStudent)}
              className="grid grid-cols-1 gap-3"
            >
              <Field label={t.fullNameLabel} error={studentForm.formState.errors.full_name?.message}>
                <Input {...studentForm.register('full_name')} />
              </Field>
              <Field label={t.studentCodeLabel} error={studentForm.formState.errors.code?.message}>
                <Input
                  {...studentForm.register('code')}
                  dir="ltr"
                  className="ltr text-left"
                  placeholder={t.studentCodeHint}
                />
              </Field>
              <Field label={t.gradeLevelLabel} error={studentForm.formState.errors.grade_level?.message}>
                <Select {...studentForm.register('grade_level')}>
                  {GRADES.map((g) => (
                    <option key={g} value={g}>
                      {gradeLabel(t, g)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t.studentPhone} error={studentForm.formState.errors.phone?.message}>
                {/* Phase 22C: numeric keyboard for phone fields. */}
                <Input {...studentForm.register('phone')} type="tel" inputMode="tel" dir="ltr" className="ltr text-left" />
              </Field>
              <Field label={t.parentPhone} error={studentForm.formState.errors.parent_phone?.message}>
                <Input {...studentForm.register('parent_phone')} type="tel" inputMode="tel" dir="ltr" className="ltr text-left" />
              </Field>
              <Field label={t.notesLabel} error={studentForm.formState.errors.notes?.message}>
                <Textarea {...studentForm.register('notes')} rows={2} />
              </Field>
              <div className="flex gap-2">
                <Button type="submit" disabled={busy}>
                  {t.saveStudent}
                </Button>
                <Button variant="secondary" type="button" onClick={() => setShowAddStudent(false)}>
                  {t.cancel}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {fileStudent && orgId && (
        <Suspense fallback={null}>
        <StudentFileDialog
          orgId={orgId}
          studentId={fileStudent.id}
          studentName={fileStudent.name}
          canWithdrawConsent={canManageOrg}
          onClose={() => setFileStudent(null)}
        />
        </Suspense>
      )}

      {printGroup && orgId && (
        <Suspense fallback={null}>
        <PrintSheetDialog
          orgId={orgId}
          groupId={printGroup.id}
          groupName={printGroup.name}
          onClose={() => setPrintGroup(null)}
        />
        </Suspense>
      )}
    </div>
  )
}
