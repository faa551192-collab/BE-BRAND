import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarCheck, ChevronDown, GraduationCap, NotebookPen, Users, Wallet } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { getStudentFile } from '../lib/teacherHub'
import { displayTextLabel, fmt, gradeLabel, useLang } from '../lib/i18n'
import type {
  Fee,
  Homework,
  HomeworkSubmission,
  Page,
  Student,
} from '../lib/types'
import { formatEgp, type Organization } from '../lib/types'
import { formatDate } from '../lib/format'
import { whatsappUrl } from '../lib/whatsapp'
import { fetchCalendar, type CalendarEvent } from '../lib/phase23a'
import { Button, Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../components/ui'
import { VodafoneCashPayDialog } from '../components/VodafoneCash'

interface ChildGrade {
  id: string
  title: string
  exam_date: string | null
  marks: number
  total_marks: number
  percentage: number | null
}

interface ChildAttendance {
  id: string
  session_date: string
  status: string
  group_name: string | null
}

interface ChildData {
  student: Student
  attendanceRate: number | null
  present: number
  total: number
  average: number | null
  examsTaken: number
  results: ChildGrade[]
  records: ChildAttendance[]
  fees: Fee[]
  feesBalance: number
}

function pct(rate: number | null): string {
  if (rate === null) return '—'
  return `${Math.round(rate * 100)}%`
}


/**
 * Parent home (Phase 12, redesigned): one card per linked child, with
 * that child's attendance rate, grade average, and recent results.
 * Everything comes from the real API, scoped by the backend to the
 * parent's linked children (guardian_links) — a parent never sees
 * another family's children. Phase 13 adds each child's fees (what was
 * paid and what remains) — the owner-approved RBAC rule 4 change.
 * Clicking a child expands their recent results, attendance, and fees.
 *
 * Phase 21B: the expanded card now shows the FULL history from day
 * one — all attendance records, all grades, all fees — in one call
 * per child (GET /teacher/students/{id}/file, attendance_limit=200).
 * Homework still loads lazily below (the file lists only submitted
 * homework, so the full homework list with "not submitted yet" rows
 * still comes from the homework endpoints).
 *
 * Redesign: Be Brand cinema — near-black, Be Brand red, huge display
 * type, progress bars for each child. An original design inspired by
 * the HULK reference's level and direction, not a copy of it.
 */
interface ChildHomeworkRow {
  hw: Homework
  sub: HomeworkSubmission | null
}

export default function ParentHome() {
  const { org, user } = useAuth()
  const { t, lang } = useLang()
  const [children, setChildren] = useState<ChildData[]>([])
  const [expanded, setExpanded] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Phase 17 Step 7 (D-06): each child's homework, loaded lazily when
  // the child's card expands (the backend scopes submissions to
  // linked children, so a parent only ever sees their own children).
  const [childHomework, setChildHomework] = useState<Record<string, ChildHomeworkRow[]>>({})
  const [hwLoading, setHwLoading] = useState<Record<string, boolean>>({})
  const [orgPhone, setOrgPhone] = useState<string | null>(null)
  const [payFeeId, setPayFeeId] = useState<string | null>(null)
  const [nextEvent, setNextEvent] = useState<CalendarEvent | null>(null)

  const orgId = org?.organizationId

  const loadChildHomework = useCallback(
    async (childId: string) => {
      if (!orgId || childHomework[childId] || hwLoading[childId]) return
      setHwLoading((m) => ({ ...m, [childId]: true }))
      try {
        const hwPage = await api<Page<Homework>>(
          `/homework${qs({ organization_id: orgId, per_page: 20 })}`,
        )
        const rows: ChildHomeworkRow[] = []
        for (const hw of hwPage.items) {
          try {
            const subs = await api<Page<HomeworkSubmission>>(
              `/homework/${hw.id}/submissions${qs({ organization_id: orgId, per_page: 100 })}`,
            )
            const mine = subs.items.find((s) => s.student_id === childId) ?? null
            rows.push({ hw, sub: mine })
          } catch {
            rows.push({ hw, sub: null })
          }
        }
        setChildHomework((m) => ({ ...m, [childId]: rows }))
      } catch {
        setChildHomework((m) => ({ ...m, [childId]: [] }))
      } finally {
        setHwLoading((m) => ({ ...m, [childId]: false }))
      }
    },
    [orgId, childHomework, hwLoading],
  )

  const load = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const kids = await api<Student[]>(`/me/children${qs({ organization_id: orgId })}`)
      // Phase 21B: one student-file call per child holds the FULL
      // history — every attendance record (up to 200), every exam,
      // every fee — instead of the old 3-results / 5-records caps.
      const data: ChildData[] = await Promise.all(
        kids.map(async (kid) => {
          const file = await getStudentFile(orgId, kid.id, 200)
          const totalMarks = file.exams.reduce((s, e) => s + e.total_marks, 0)
          const obtained = file.exams.reduce((s, e) => s + e.marks, 0)
          return {
            student: kid,
            attendanceRate:
              file.attendance.rate_pct === null
                ? null
                : file.attendance.rate_pct / 100,
            present: file.attendance.present,
            total: file.attendance.total,
            average:
              totalMarks > 0 ? Math.round((100 * obtained) / totalMarks * 10) / 10 : null,
            examsTaken: file.exams.length,
            results: file.exams.map((e) => ({
              id: e.exam_id,
              title: e.title,
              exam_date: e.exam_date,
              marks: e.marks,
              total_marks: e.total_marks,
              percentage:
                e.total_marks > 0
                  ? Math.round((100 * e.marks) / e.total_marks * 10) / 10
                  : null,
            })),
            records: file.attendance.recent.map((r, i) => ({
              id: `att-${i}-${r.session_date}`,
              session_date: r.session_date,
              status: r.status,
              group_name: r.group_name,
            })),
            fees: file.fees,
            feesBalance: file.fees.reduce((s, f) => s + (f.balance ?? 0), 0),
          }
        }),
      )
      setChildren(data)
      // Step 5: next session (role-scoped calendar) + the REAL org
      // WhatsApp for how-to-pay. Both best-effort, never blocking.
      try {
        const now = new Date()
        const months = [0, 1].map((add) => {
          const d = new Date(now.getFullYear(), now.getMonth() + add, 1)
          return fetchCalendar(orgId, d.getFullYear(), d.getMonth() + 1)
        })
        const settled = await Promise.allSettled(months)
        const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
        const upcoming = settled
          .flatMap((r) => (r.status === 'fulfilled' ? r.value.events : []))
          .filter((e) => e.type === 'session' && e.date >= todayIso)
          .sort((a, b) => a.date.localeCompare(b.date))
        setNextEvent(upcoming[0] ?? null)
      } catch {
        setNextEvent(null)
      }
      try {
        const orgData = await api<Organization>(`/organizations/${orgId}`)
        setOrgPhone(orgData.phone ?? null)
      } catch {
        setOrgPhone(null)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId])

  useEffect(() => {
    void load()
  }, [load])

  if (!orgId) {
    return (
      <PageHeader
        title={t.parentHome}
        subtitle={t.noOrgMember}
      />
    )
  }

  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />

  return (
    <div className="space-y-6">
      {/* Cinema hero */}
      <div className="animate-fade-up relative overflow-hidden rounded-3xl border border-border bg-[#101012] p-6 shadow-2xl sm:p-8">
        <span className="cinema-word absolute -bottom-4 start-0 whitespace-nowrap text-[84px] leading-none sm:text-[120px]" aria-hidden="true">
          BE BRAND
        </span>
        <div className="cinema-glow pointer-events-none absolute -top-24 end-0 h-72 w-72 rounded-full" aria-hidden="true" />
        <div className="relative flex flex-wrap items-center gap-5">
          <img
            src="/brand/teacher.jpg"
            alt={t.teacherName}
            className="h-16 w-16 rounded-full object-cover ring-2 ring-accent sm:h-20 sm:w-20"
          />
          <div className="min-w-0">
            <h1 className="text-4xl font-black leading-none text-white sm:text-5xl">
              {t.parentHome}<span className="text-accent" aria-hidden="true">.</span>
            </h1>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-muted sm:text-base">
              {fmt(t.parentSubtitle, { name: user?.full_name ?? '' })}
            </p>
          </div>
        </div>
      </div>

      {/* Step 5: next session with a REAL date + calendar. */}
      <Card className="animate-fade-up flex flex-wrap items-center gap-3 p-5">
        <CalendarCheck className="h-8 w-8 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-extrabold text-text">
            {t.nextSessionTitle}
          </h2>
          <p className="text-sm text-muted">
            {nextEvent
              ? `${nextEvent.title} · ${new Date(`${nextEvent.date}T00:00:00`).toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long' })} ${formatDate(nextEvent.date, lang)}${nextEvent.start_time ? ` · ${nextEvent.start_time.slice(0, 5)}` : ''}`
              : t.noScheduleYetParent}
          </p>
        </div>
        <Link to="/calendar">
          <Button variant="secondary">{t.calendar}</Button>
        </Link>
      </Card>

      {children.length === 0 ? (
        <Card className="p-6">
          <EmptyState message={t.noChildren} />
        </Card>
      ) : (
        <div className="space-y-5">
          {children.map((child, i) => {
            const open = expanded === child.student.id
            const attPct =
              child.attendanceRate === null ? 0 : Math.round(child.attendanceRate * 100)
            return (
              <Card
                key={child.student.id}
                className="animate-fade-up overflow-hidden"
                style={{ animationDelay: `${i * 70}ms` }}
              >
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => {
                    const next = open ? null : child.student.id
                    setExpanded(next)
                    if (next) void loadChildHomework(next)
                  }}
                  className="flex w-full flex-wrap items-center gap-4 p-5 text-start transition hover:bg-surface-muted sm:p-6"
                >
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-accent text-xl font-black text-white ring-2 ring-accent/40">
                    {child.student.full_name.trim().charAt(0)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xl font-extrabold text-text">
                      {child.student.full_name}
                    </span>
                    <span className="mt-0.5 block text-xs font-medium text-muted">
                      {gradeLabel(t, child.student.grade_level)}
                    </span>
                  </span>
                  <span className="flex items-center gap-2 rounded-full bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-300">
                    <CalendarCheck className="h-4 w-4" />
                    {t.attendanceLabel} <bdi dir="ltr">{pct(child.attendanceRate)}</bdi>
                  </span>
                  <span className="flex items-center gap-2 rounded-full bg-amber-500/15 px-3.5 py-2 text-xs font-bold text-amber-300">
                    <GraduationCap className="h-4 w-4" />
                    {t.averageLabel} <bdi dir="ltr">{child.average === null ? '—' : `${child.average}%`}</bdi>
                  </span>
                  <span className="flex items-center gap-2 rounded-full bg-rose-500/15 px-3.5 py-2 text-xs font-bold text-rose-300">
                    <Wallet className="h-4 w-4" />
                    {t.remaining} <bdi>{formatEgp(child.feesBalance, lang)}</bdi>
                  </span>
                  <ChevronDown
                    className={`h-5 w-5 text-faint transition ${open ? 'rotate-180' : ''}`}
                  />
                </button>

                {/* Progress bars: real attendance + average */}
                <div className="space-y-2 px-5 pb-1 sm:px-6">
                  <div className="flex items-center gap-3 text-xs text-muted">
                    <span className="w-14 shrink-0 font-medium">{t.attendanceLabel}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted">
                      <div className="h-full rounded-full bg-accent" style={{ width: `${attPct}%` }} />
                    </div>
                    <span className="w-10 shrink-0 text-end font-bold text-text ltr" dir="ltr">{attPct}%</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-muted">
                    <span className="w-14 shrink-0 font-medium">{t.gradesBar}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${child.average ?? 0}%` }}
                      />
                    </div>
                    <span className="w-10 shrink-0 text-end font-bold text-text ltr" dir="ltr">
                      {child.average === null ? '—' : `${child.average}%`}
                    </span>
                  </div>
                </div>

                {open && (
                  <div className="mt-4 border-t border-border p-5 sm:p-6">
                    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                      <div>
                        <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-text">
                          <GraduationCap className="h-4 w-4 text-amber-400" />
                          {fmt(child.examsTaken === 1 ? t.allGradesOne : t.allGradesOther, { count: child.examsTaken })}
                        </h3>
                        {child.results.length === 0 ? (
                          <p className="text-sm text-faint">{t.noGradesYetShort}</p>
                        ) : (
                          <ul className="space-y-2.5">
                            {child.results.map((r) => (
                              <li
                                key={r.id}
                                className="flex items-center justify-between gap-2 text-sm"
                              >
                                <span className="min-w-0 break-words text-text">
                                  {r.title}
                                  {r.exam_date ? ` · ${formatDate(r.exam_date, lang)}` : ''}
                                </span>
                                <span className="shrink-0 font-bold text-text">
                                  <bdi dir="ltr">
                                    {r.marks} / {r.total_marks}
                                    {r.percentage !== null ? ` · ${r.percentage}%` : ''}
                                  </bdi>
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div>
                        <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-text">
                          <CalendarCheck className="h-4 w-4 text-emerald-400" />
                          {fmt(t.allAttendance, { present: child.present, total: child.total })}
                        </h3>
                        {child.records.length === 0 ? (
                          <p className="text-sm text-faint">{t.noAttendanceYetShort}</p>
                        ) : (
                          <ul className="space-y-2.5">
                            {child.records.map((r) => (
                              <li
                                key={r.id}
                                className="flex items-center justify-between gap-2 text-sm"
                              >
                                <span className="min-w-0 break-words text-text">
                                  {formatDate(r.session_date, lang)}
                                  {r.group_name ? ` · ${r.group_name}` : ''}
                                </span>
                                <span
                                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                                    r.status === 'present'
                                      ? 'bg-emerald-500/15 text-emerald-300'
                                      : r.status === 'late'
                                        ? 'bg-amber-500/15 text-amber-300'
                                        : 'bg-rose-500/15 text-rose-300'
                                  }`}
                                >
                                  {r.status === 'present'
                                    ? t.statusPresent
                                    : r.status === 'late'
                                      ? t.statusLate
                                      : t.statusAbsent}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                    <div className="mt-5 border-t border-border pt-4">
                      <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-text">
                        <NotebookPen className="h-4 w-4 text-accent" />
                        {fmt(t.childHomeworkTitle, { name: child.student.full_name })}
                      </h3>
                      {hwLoading[child.student.id] ? (
                        <p className="text-sm text-faint">{t.loading}</p>
                      ) : (childHomework[child.student.id] ?? []).length === 0 ? (
                        <p className="text-sm text-faint">{t.noHomeworkShort}</p>
                      ) : (
                        <ul className="space-y-2.5">
                          {(childHomework[child.student.id] ?? []).map(({ hw, sub }) => (
                            <li
                              key={hw.id}
                              className="flex flex-wrap items-center justify-between gap-2 text-sm"
                            >
                              <span className="text-text">
                                {hw.title}
                                {hw.due_date ? ` · ${fmt(t.dueBefore, { date: formatDate(hw.due_date, lang) })}` : ''}
                              </span>
                              <span
                                className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                                  sub?.status === 'graded'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : sub
                                      ? 'bg-amber-500/15 text-amber-300'
                                      : 'bg-surface-muted text-muted'
                                }`}
                              >
                                {sub?.status === 'graded'
                                  ? fmt(t.gradedScore, { grade: sub.grade, total: hw.total_marks })
                                  : sub
                                    ? t.submittedPending
                                    : t.notSubmittedYet}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="mt-5 border-t border-border pt-4">
                      <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-text">
                        <Wallet className="h-4 w-4 text-accent" />
                        {fmt(t.childFeesTitle, { name: child.student.full_name, amount: formatEgp(child.feesBalance, lang) })}
                      </h3>
                      {child.fees.length === 0 ? (
                        <p className="text-sm text-faint">{t.noFeesShort}</p>
                      ) : (
                        <ul className="space-y-2.5">
                          {child.fees.map((f) => (
                            <li
                              key={f.id}
                              className="flex flex-wrap items-center justify-between gap-2 text-sm"
                            >
                              <span className="min-w-0 break-words text-text">
                                {f.description ? displayTextLabel(t, f.description) : t.feeFallback}
                                {f.due_date ? ` · ${fmt(t.feeDue, { date: formatDate(f.due_date, lang) })}` : ''}
                              </span>
                              <span className="shrink-0 font-bold text-text">
                                <bdi>{formatEgp(f.amount, lang)}</bdi> · {t.paidBare} <bdi>{formatEgp(f.paid, lang)}</bdi> · {t.remainingBare} <bdi>{formatEgp(f.balance, lang)}</bdi>
                              </span>
                              {f.status !== 'paid' && (
                                <button
                                  type="button"
                                  className="inline-flex min-h-12 items-center rounded-xl bg-accent px-4 py-2 text-sm font-bold text-white hover:opacity-90"
                                  onClick={() => setPayFeeId(f.id)}
                                >
                                  {t.vcPayTitle}
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                      {child.feesBalance > 0 && (
                        <div className="mt-4 rounded-2xl border border-border bg-surface-muted p-4">
                          <p className="font-bold text-text">
                            {t.howToPayTitle}
                          </p>
                          <p className="mt-1 text-sm text-muted">
                            {fmt(t.howToPayBodyParent, { amount: formatEgp(child.feesBalance, lang) })}
                          </p>
                          {orgPhone &&
                            whatsappUrl(
                              orgPhone,
                              fmt(t.payWhatsappMsgParent, { name: child.student.full_name, amount: formatEgp(child.feesBalance, lang) }),
                            ) && (
                              <a
                                href={
                                  whatsappUrl(
                                    orgPhone,
                                    fmt(t.payWhatsappMsgParent, { name: child.student.full_name, amount: formatEgp(child.feesBalance, lang) }),
                                  ) as string
                                }
                                target="_blank"
                                rel="noreferrer"
                                className="mt-3 inline-flex min-h-12 items-center gap-2 rounded-xl bg-green-600 px-4 py-2 text-sm font-bold text-white hover:bg-green-700"
                              >
                                {t.payViaWhatsapp}
                              </a>
                            )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}

      {orgId && (
        <VodafoneCashPayDialog
          orgId={orgId}
          feeId={payFeeId}
          open={payFeeId !== null}
          onClose={() => setPayFeeId(null)}
        />
      )}
      <p className="flex items-center justify-center gap-2 pb-2 text-center text-xs text-faint">
        <Users className="h-4 w-4" />
        {t.parentFooter}
      </p>
    </div>
  )
}
