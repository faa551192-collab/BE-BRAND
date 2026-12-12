import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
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
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { apiErrorLabel, fmt, useLang, gradeLabel } from '../lib/i18n'
import { formatDate, formatMoney } from '../lib/format'
import type { Exam, Page } from '../lib/types'
import {
  EMPTY_STUDENT_FORM,
  studentFormToPayload,
  studentSchemaFor,
  type StudentFormValues,
} from '../lib/studentForm'
import {
  duplicateExam,
  duplicateGroup,
  getHub,
  type AssistantJob,
  type HubSession,
  type TeacherHub,
} from '../lib/teacherHub'
import { Button, Card, EmptyState, ErrorBox, Field, Input, PageHeader, Select, Spinner, Stat, Textarea } from '../components/ui'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import StudentFileDialog from '../components/StudentFileDialog'
import PrintSheetDialog from '../components/PrintSheetDialog'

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
export default function TeacherHome() {
  const { org, user, canManageOrg, canManageStudents, canRecordAttendance, assistantJob } = useAuth()
  const { t, lang } = useLang()
  const [hub, setHub] = useState<TeacherHub | null>(null)
  const [exams, setExams] = useState<Page<Exam> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showAddStudent, setShowAddStudent] = useState(false)
  const [fileStudent, setFileStudent] = useState<{ id: string; name: string | null } | null>(null)
  const [printGroup, setPrintGroup] = useState<{ id: string; name: string } | null>(null)
  // Assistants form (OWNER/ADMIN only).
  const [asstEmail, setAsstEmail] = useState('')
  const [asstPassword, setAsstPassword] = useState('')
  const [asstName, setAsstName] = useState('')
  const [asstJob, setAsstJob] = useState<AssistantJob>('attendance')
  const [busy, setBusy] = useState(false)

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

  const load = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const [h, e] = await Promise.all([
        getHub(orgId),
        api<Page<Exam>>(`/exams${qs({ organization_id: orgId, per_page: 5 })}`),
      ])
      setHub(h)
      setExams(e)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId])

  useEffect(() => {
    void load()
  }, [load])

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

  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />
  if (!hub) return <ErrorBox message={t.unknownError} onRetry={() => void load()} />

  const title = isAssistant ? t.groups : t.teacherHome
  const subtitle = fmt(isAssistant ? t.assistantSubtitle : t.teacherSubtitle, { name: user?.full_name ?? '' })
  const business = hub.business

  const createStudent = async (values: StudentFormValues) => {
    if (!orgId || busy) return
    setBusy(true)
    try {
      await api(`/students${qs({ organization_id: orgId })}`, {
        method: 'POST',
        body: studentFormToPayload(values),
      })
      studentForm.reset(EMPTY_STUDENT_FORM)
      setShowAddStudent(false)
      toast.success(t.studentAdded)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const onDuplicateGroup = async (groupId: string) => {
    if (!orgId) return
    try {
      await duplicateGroup(orgId, groupId)
      toast.success(t.groupDuplicated)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const onDuplicateExam = async (examId: string) => {
    if (!orgId) return
    try {
      await duplicateExam(orgId, examId)
      toast.success(t.examDuplicated)
      const e = await api<Page<Exam>>(`/exams${qs({ organization_id: orgId, per_page: 5 })}`)
      setExams(e)
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const createAssistant = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId || busy) return
    setBusy(true)
    try {
      await api(`/organizations/${orgId}/members`, {
        method: 'POST',
        body: {
          email: asstEmail,
          password: asstPassword,
          full_name: asstName || undefined,
          role: 'ASSISTANT',
          assistant_job: asstJob,
        },
      })
      setAsstEmail('')
      setAsstPassword('')
      setAsstName('')
      toast.success(t.assistantAdded)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const changeAssistantJob = async (userId: string, job: AssistantJob) => {
    if (!orgId) return
    try {
      await api(`/organizations/${orgId}/members/${userId}/job`, {
        method: 'PATCH',
        body: { assistant_job: job },
      })
      toast.success(t.jobChanged)
      await load()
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

  const openFile = (id: string, name: string | null) => setFileStudent({ id, name })

  const sessionRow = (s: HubSession) => (
    <li key={`${s.group_id}-${s.start_time ?? 'unscheduled'}`} className="flex flex-wrap items-center justify-between gap-2 py-3">
      <div>
        <p className="font-medium text-text">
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
      <div className="flex items-center gap-2">
        {s.recorded ? (
          <span className="flex items-center gap-1 rounded-full bg-green-50 px-3 py-1 text-xs font-semibold text-green-700">
            <CheckCircle2 className="h-4 w-4" /> {t.recordedToday}
          </span>
        ) : (
          <span className="flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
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
          onClick={() => setPrintGroup({ id: s.group_id, name: s.name })}
          aria-label={`${t.printSheetBtn} — ${s.name}`}
        >
          <Printer className="h-4 w-4" />
        </Button>
      </div>
    </li>
  )

  return (
    <div>
      <PageHeader
        title={title}
        subtitle={subtitle}
        actions={
          canManageStudents ? (
            <Button onClick={() => setShowAddStudent(true)}>
              <Plus className="h-4 w-4" /> {t.addStudent}
            </Button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t.myGroupsLabel} value={String(groups.length)} />
        <Stat label={t.myStudentsStat} value={String(totalStudents)} />
        <Stat label={t.examsCount} value={String(exams?.total ?? 0)} />
        <Stat
          label={t.todayAttendanceStat}
          value={`${recordedCount} / ${groups.length}`}
          sub={groups.length === 0 ? t.noGroupsStat : t.recordedTodaySub}
        />
      </div>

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
              <p className="text-2xl font-bold text-text text-start">
                <bdi>{formatMoney(business.collected_piasters, lang)}</bdi>
              </p>
            </div>
            <div>
              <p className="text-sm text-muted">{t.remainingMoney}</p>
              <p className="text-2xl font-bold text-text text-start">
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
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-start text-muted">
                    <th className="py-2 pe-2 text-start font-medium">{t.groups}</th>
                    {business.expected_piasters != null && (
                      <>
                        <th className="py-2 pe-2 text-start font-medium">{t.expectedMoney}</th>
                        <th className="py-2 pe-2 text-start font-medium">{t.collectedMoney}</th>
                        <th className="py-2 pe-2 text-start font-medium">{t.remainingMoney}</th>
                      </>
                    )}
                    <th className="py-2 text-start font-medium">{t.paidStudentsLabel}</th>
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
                  <button
                    className="inline-flex min-h-12 items-center text-start font-medium text-text underline-offset-4 hover:underline"
                    onClick={() => openFile(u.student_id, u.full_name)}
                  >
                    {u.full_name ?? '—'}
                    {u.code ? (
                      <span className="ms-2 rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold text-muted ltr" dir="ltr">
                        #{u.code}
                      </span>
                    ) : null}
                  </button>
                  <span className="text-muted">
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
              <p className="mb-3 text-sm text-muted">{t.lessonsCardDesc}</p>
              <Link to="/lessons">
                <Button variant="secondary">{t.uploadOrViewLessons}</Button>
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
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold text-text">{t.todaySessionsTitle}</h2>
              <Link to="/attendance" className="inline-flex min-h-12 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
                {t.attendancePageLink}
              </Link>
            </div>
            {hub.today_sessions.length > 0 ? (
              <ul className="divide-y divide-border">{hub.today_sessions.map(sessionRow)}</ul>
            ) : (
              <EmptyState message={t.noSessionsToday} />
            )}
            {hub.unscheduled_groups.length > 0 && (
              <>
                <h3 className="mb-1 mt-4 font-semibold text-text">{t.unscheduledGroupsTitle}</h3>
                <ul className="divide-y divide-border">
                  {hub.unscheduled_groups.map((g) => sessionRow({ ...g, start_time: null, end_time: null }))}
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
                      <button className="inline-flex min-h-12 items-center text-start font-medium text-text underline-offset-4 hover:underline" onClick={() => openFile(a.student_id, a.full_name)}>
                        {a.full_name ?? '—'}
                        {a.code ? (
                          <span className="ms-2 rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold text-muted ltr" dir="ltr">
                            #{a.code}
                          </span>
                        ) : null}
                      </button>
                      <span className="text-muted">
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
                      <button className="inline-flex min-h-12 items-center text-start font-medium text-text underline-offset-4 hover:underline" onClick={() => openFile(a.student_id, a.full_name)}>
                        {a.full_name ?? '—'}
                        {a.code ? (
                          <span className="ms-2 rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold text-muted ltr" dir="ltr">
                            #{a.code}
                          </span>
                        ) : null}
                      </button>
                      <span className="text-muted">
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
                      <button className="inline-flex min-h-12 items-center text-start font-medium text-text underline-offset-4 hover:underline" onClick={() => openFile(f.student_id, f.full_name)}>
                        {f.full_name ?? '—'}
                        {f.code ? (
                          <span className="ms-2 rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold text-muted ltr" dir="ltr">
                            #{f.code}
                          </span>
                        ) : null}
                      </button>
                      <span className="text-muted">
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
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-bold text-text">{t.pendingHomeworkTitle}</h2>
                <Link to="/homework" className="inline-flex min-h-12 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
                  {t.openHomeworkPage}
                </Link>
              </div>
              {hub.pending_homework.items.length > 0 ? (
                <ul className="divide-y divide-border">
                  {hub.pending_homework.items.map((item) => (
                    <li key={item.homework_id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <Link to="/homework" className="hover:underline">
                        <span className="font-medium text-text">{item.title}</span>
                        {item.group_name ? (
                          <span className="text-muted"> · {item.group_name}</span>
                        ) : null}
                      </Link>
                      <span className="text-muted">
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
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <p className="text-sm text-muted">{t.weekSessions}</p>
                  <p className="text-2xl font-bold text-text ltr" dir="ltr">
                    {hub.week_summary.sessions}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-muted">{t.weekAttendanceRate}</p>
                  <p className="text-2xl font-bold text-text ltr" dir="ltr">
                    {hub.week_summary.attendance_rate_pct === null
                      ? '—'
                      : `${hub.week_summary.attendance_rate_pct}%`}
                  </p>
                </div>
                {hub.week_summary.collected_piasters !== null && (
                  <div>
                    <p className="text-sm text-muted">{t.weekCollected}</p>
                    <p className="text-2xl font-bold text-text ltr" dir="ltr">
                      <bdi>{formatMoney(hub.week_summary.collected_piasters, lang)}</bdi>
                    </p>
                  </div>
                )}
              </div>
            </Card>
          </div>

          {/* Assistants — OWNER/ADMIN only (the backend returns [] otherwise). */}
          {canManageOrg && (
            <Card className="mt-6 p-5">
              <h2 className="mb-3 font-bold text-text">{t.assistantsTitle}</h2>
              {hub.assistants.length > 0 ? (
                <ul className="mb-4 divide-y divide-border">
                  {hub.assistants.map((a) => (
                    <li key={a.user_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span>
                        <span className="font-medium text-text">{a.full_name}</span>
                        {' · '}
                        <span className="text-muted ltr" dir="ltr">{a.email}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="rounded-full bg-surface-muted px-3 py-1 text-xs font-semibold text-muted">
                          {jobLabel(a.assistant_job)}
                        </span>
                        <Select
                          value={a.assistant_job ?? ''}
                          onChange={(e) => void changeAssistantJob(a.user_id, e.target.value as AssistantJob)}
                          className="w-40"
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
              <form onSubmit={createAssistant} className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-5">
                <h3 className="font-semibold text-text sm:col-span-2 lg:col-span-5">
                  {t.addAssistantTitle}
                </h3>
                <Field label={t.email}>
                  <Input
                    type="email"
                    value={asstEmail}
                    onChange={(e) => setAsstEmail(e.target.value)}
                    required
                    dir="ltr"
                    className="ltr text-left"
                  />
                </Field>
                <Field label={t.passwordLabel}>
                  <Input
                    type="password"
                    value={asstPassword}
                    onChange={(e) => setAsstPassword(e.target.value)}
                    required
                    dir="ltr"
                    className="ltr text-left"
                  />
                </Field>
                <Field label={t.fullNameLabel}>
                  <Input value={asstName} onChange={(e) => setAsstName(e.target.value)} />
                </Field>
                <Field label={t.assistantJobLabel}>
                  <Select value={asstJob} onChange={(e) => setAsstJob(e.target.value as AssistantJob)}>
                    {JOB_OPTIONS.map((job) => (
                      <option key={job} value={job}>
                        {jobLabel(job)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="flex items-end">
                  <Button type="submit" disabled={busy}>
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
              <p className="mb-3 text-sm text-muted">{t.lessonsCardDesc}</p>
              <Link to="/lessons">
                <Button variant="secondary">{t.uploadOrViewLessons}</Button>
              </Link>
            </Card>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-bold text-text">{t.myGroupsLabel}</h2>
                <Link to="/groups" className="inline-flex min-h-12 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
                  {t.viewAll}
                </Link>
              </div>
              <ul className="divide-y divide-border">
                {groups.map((g) => (
                  <li key={g.group_id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span>
                      <Link to="/groups" className="inline-flex min-h-12 items-center text-start font-medium text-text underline-offset-4 hover:underline">
                        {g.name}
                      </Link>
                      <span className="text-muted">
                        {' · '}
                        {gradeLabel(t, g.grade_level)} ·{' '}
                        {fmt(g.student_count === 1 ? t.studentCountOne : t.studentCountOther, { count: g.student_count })}
                      </span>
                    </span>
                    <span className="flex gap-1">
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

            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-bold text-text">{t.latestExamsTitle}</h2>
                <Link to="/exams" className="inline-flex min-h-12 items-center text-sm font-semibold text-text underline-offset-4 hover:underline">
                  {t.enterGradesLink}
                </Link>
              </div>
              {exams && exams.items.length > 0 ? (
                <ul className="divide-y divide-border">
                  {exams.items.map((ex) => (
                    <li key={ex.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <span className="font-medium text-text">{ex.title}</span>
                      <span className="flex items-center gap-2">
                        <span className="text-muted">
                          {ex.group_name ?? t.general} · {fmt(ex.total_marks === 1 ? t.marksCountOne : t.marksCountOther, { marks: ex.total_marks })}
                        </span>
                        {canManageStudents && (
                          <Button
                            variant="secondary"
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
              <DialogTitle>{t.addStudentTitle}</DialogTitle>
            </DialogHeader>
            <form
              onSubmit={studentForm.handleSubmit(createStudent)}
              className="grid grid-cols-1 gap-3"
            >
              <Field label={t.fullNameLabel}>
                <Input {...studentForm.register('full_name')} />
                {studentForm.formState.errors.full_name && (
                  <p className="mt-1 text-xs font-medium text-danger">
                    {studentForm.formState.errors.full_name.message}
                  </p>
                )}
              </Field>
              <Field label={t.studentCodeLabel}>
                <Input
                  {...studentForm.register('code')}
                  dir="ltr"
                  className="ltr text-left"
                  placeholder={t.studentCodeHint}
                />
                {studentForm.formState.errors.code && (
                  <p className="mt-1 text-xs font-medium text-danger">
                    {studentForm.formState.errors.code.message}
                  </p>
                )}
              </Field>
              <Field label={t.gradeLevelLabel}>
                <Select {...studentForm.register('grade_level')}>
                  {GRADES.map((g) => (
                    <option key={g} value={g}>
                      {gradeLabel(t, g)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t.studentPhone}>
                {/* Phase 22C: numeric keyboard for phone fields. */}
                <Input {...studentForm.register('phone')} type="tel" inputMode="tel" dir="ltr" className="ltr text-left" />
              </Field>
              <Field label={t.parentPhone}>
                <Input {...studentForm.register('parent_phone')} type="tel" inputMode="tel" dir="ltr" className="ltr text-left" />
              </Field>
              <Field label={t.notesLabel}>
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
        <StudentFileDialog
          orgId={orgId}
          studentId={fileStudent.id}
          studentName={fileStudent.name}
          onClose={() => setFileStudent(null)}
        />
      )}

      {printGroup && orgId && (
        <PrintSheetDialog
          orgId={orgId}
          groupId={printGroup.id}
          groupName={printGroup.name}
          onClose={() => setPrintGroup(null)}
        />
      )}
    </div>
  )
}
