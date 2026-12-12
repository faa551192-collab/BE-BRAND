import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Award,
  BookOpen,
  CalendarCheck,
  Flame,
  Mic,
  PlayCircle,
  Star,
  Target,
  Trophy,
  Wallet,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api, ApiError, qs } from '../lib/api'
import { apiErrorLabel, fmt, paymentMethodLabel, useLang, type Strings, gradeLabel } from '../lib/i18n'
import {
  getLeaderboard,
  listSpeakingSubmissions,
  listSpeakingTasks,
  regularExams,
  revisionQuizzes,
  submitSpeaking,
  type Leaderboard,
  type SpeakingSubmission,
  type SpeakingTask,
} from '../lib/phase21c'
import type {
  AttendanceRecord,
  CollectionHistory,
  Exam,
  ExamResult,
  Fee,
  GradeSummaryRow,
  Group,
  Homework,
  HomeworkSubmission,
  LearningMaterial,
  Page,
  Student,
} from '../lib/types'
import { formatEgp, type Organization } from '../lib/types'
import { formatDate } from '../lib/format'
import { whatsappUrl } from '../lib/whatsapp'
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  PageHeader,
  Spinner,
  Textarea,
} from '../components/ui'
import ExamTakeDialog from '../components/ExamTakeDialog'
import { VodafoneCashPayDialog } from '../components/VodafoneCash'

/** Attendance rate is a 0..1 fraction from the API; display as %. */
function pct(rate: number | null): string {
  if (rate === null) return '—'
  return `${Math.round(rate * 100)}%`
}

/** Consecutive attended days (present or late), counting back from the
 * most recent session date. Computed from real attendance records. */
function attendanceStreak(records: AttendanceRecord[]): number {
  if (records.length === 0) return 0
  const byDate = new Map<string, AttendanceRecord>()
  for (const r of records) {
    const prev = byDate.get(r.session_date)
    if (!prev || r.status !== 'absent') byDate.set(r.session_date, r)
  }
  const dates = [...byDate.keys()].sort().reverse()
  let streak = 0
  for (const d of dates) {
    const rec = byDate.get(d)
    if (rec && (rec.status === 'present' || rec.status === 'late')) streak += 1
    else break
  }
  return streak
}

/** Real video duration (seconds from the API) as m:ss, or null. */
function formatDuration(seconds: number | null): string | null {
  if (seconds === null || seconds <= 0) return null
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/**
 * Achievements are earned ONLY from real data — a badge appears when
 * the student's actual attendance, average, streak or payments cross
 * a threshold. Nothing is shown as earned that the data does not
 * support; when nothing is earned yet, one honest next goal is shown
 * instead (a target, never a fake badge).
 */
interface Badge {
  title: string
  desc: string
  tone: string
}

// t (the strings record) is passed in: these helpers live outside
// the component, so they cannot call useLang() themselves.
function earnedBadges(
  args: {
    streak: number
    attendanceRate: number | null
    average: number | null
    feesBalance: number
    hasFees: boolean
  },
  t: Strings,
): Badge[] {
  const badges: Badge[] = []
  if (args.streak >= 7) {
    badges.push({
      title: t.badgeWeekStreak,
      desc: fmt(t.badgeStreakDays, { count: args.streak }),
      tone: 'bg-orange-500/15 text-orange-300',
    })
  } else if (args.streak >= 3) {
    badges.push({
      title: t.badgeFireStreak,
      desc: fmt(t.badgeStreakDays, { count: args.streak }),
      tone: 'bg-orange-500/15 text-orange-300',
    })
  }
  if (args.attendanceRate !== null && args.attendanceRate >= 0.9) {
    badges.push({
      title: t.badgeGreatAttendance,
      desc: fmt(t.badgeAttendancePct, { pct: Math.round(args.attendanceRate * 100) }),
      tone: 'bg-emerald-500/15 text-emerald-300',
    })
  }
  if (args.average !== null && args.average >= 85) {
    badges.push({
      title: t.badgeTopStudent,
      desc: fmt(t.badgeAveragePct, { average: args.average }),
      tone: 'bg-amber-500/15 text-amber-300',
    })
  }
  if (args.hasFees && args.feesBalance === 0) {
    badges.push({
      title: t.badgePaidInFull,
      desc: t.badgeNoFees,
      tone: 'bg-sky-500/15 text-sky-300',
    })
  }
  return badges
}

function nextGoal(
  args: {
    streak: number
    attendanceRate: number | null
    average: number | null
  },
  t: Strings,
): string {
  if (args.streak < 3) return t.goalFireStreak
  if (args.average !== null && args.average < 85)
    return fmt(t.goalTopStudent, { left: Math.round(85 - args.average) })
  if (args.attendanceRate !== null && args.attendanceRate < 0.9)
    return t.goalGreatAttendance
  return t.goalKeepGoing
}

function Ring({
  value,
  label,
  color,
}: {
  value: number | null
  label: string
  color: string
}) {
  // The arc sweeps from 0 to its value on mount (plain CSS
  // transition); the label always shows the real value so tests and
  // screen readers never see a transient 0%.
  const [swept, setSwept] = useState(false)
  useEffect(() => {
    const t = requestAnimationFrame(() => setSwept(true))
    return () => cancelAnimationFrame(t)
  }, [])
  const shown = value === null ? 0 : Math.round(value * 100)
  const r = 34
  const c = 2 * Math.PI * r
  const offset = c - (c * (swept ? shown : 0)) / 100
  return (
    <div className="flex flex-col items-center">
      <div className="relative h-20 w-20">
        <svg className="h-20 w-20 -rotate-90" viewBox="0 0 80 80">
          <circle
            cx="40"
            cy="40"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="8"
            className="text-border"
          />
          <circle
            cx="40"
            cy="40"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className="ring-arc"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-lg font-extrabold text-text ltr" dir="ltr">
          {value === null ? '—' : `${shown}%`}
        </span>
      </div>
      <span className="mt-2 text-xs font-medium text-muted">{label}</span>
    </div>
  )
}

function scoreColor(percentage: number | null): string {
  if (percentage === null) return 'bg-surface-muted'
  if (percentage >= 85) return 'bg-emerald-500'
  if (percentage >= 60) return 'bg-amber-500'
  return 'bg-rose-500'
}

/** Step 5: the REAL next session date from the group's weekly
 * schedule (weekday follows JS getDay: 0=Sunday). Returns the
 * soonest upcoming occurrence across my groups, or null when no
 * group has a structured schedule yet. */
function nextSession(groups: Group[]): { date: Date; group: Group; start: string } | null {
  const now = new Date()
  let best: { date: Date; group: Group; start: string } | null = null
  for (const g of groups) {
    for (const sch of g.schedules ?? []) {
      const [h, m] = sch.start_time.split(':').map(Number)
      for (let add = 0; add < 8; add++) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add, h || 0, m || 0)
        if (d.getDay() === sch.weekday && d.getTime() > now.getTime()) {
          if (!best || d.getTime() < best.date.getTime()) best = { date: d, group: g, start: sch.start_time }
          break
        }
      }
    }
  }
  return best
}

/**
 * Student home (Phase 12, redesigned): the student's own world, not an
 * admin table. Everything comes from the real API, scoped by the
 * backend to the student's own linked record (student_links): my
 * groups, my attendance + streak, my exam results, my video lessons.
 * Phase 13 adds my fees: the student sees their own fees (amount,
 * paid, balance) and payment history — the owner-approved RBAC rule 4
 * change. A student with no linked record yet sees a "not linked yet"
 * empty state (the backend returns 404 on /me/student) instead of an
 * error page.
 *
 * Redesign: Be Brand cinema — near-black, Be Brand red, huge display
 * type, the teacher's photo as the visual anchor. An original design
 * inspired by the HULK reference's level and direction, not a copy of
 * it. No mock data anywhere.
 */
export default function StudentHome() {
  const { org, user } = useAuth()
  const { t, lang } = useLang()
  const [me, setMe] = useState<Student | null>(null)
  const [notLinked, setNotLinked] = useState(false)
  const [groups, setGroups] = useState<Group[]>([])
  const [records, setRecords] = useState<AttendanceRecord[]>([])
  const [results, setResults] = useState<ExamResult[]>([])
  const [average, setAverage] = useState<number | null>(null)
  const [attendanceRate, setAttendanceRate] = useState<number | null>(null)
  const [lessons, setLessons] = useState<LearningMaterial[]>([])
  // Phase 17 Step 7 (D-06): my homework + my submission per homework.
  const [homework, setHomework] = useState<Homework[]>([])
  const [mySubmissions, setMySubmissions] = useState<Record<string, HomeworkSubmission>>({})
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [hwError, setHwError] = useState<string | null>(null)
  const [hwSuccess, setHwSuccess] = useState<string | null>(null)
  const [submitBusy, setSubmitBusy] = useState(false)
  const [fees, setFees] = useState<Fee[]>([])
  const [payFeeId, setPayFeeId] = useState<string | null>(null)
  const [payments, setPayments] = useState<CollectionHistory['items']>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Phase 19: my exams — MCQ (take in-app) / forms (Google Forms link).
  const [myExams, setMyExams] = useState<Exam[]>([])
  const [takeExam, setTakeExam] = useState<Exam | null>(null)
  // Phase 21C: my speaking tasks + my submissions, and the
  // leaderboard (top 3 + my own points/rank — never a full ranking).
  const [speakingTasks, setSpeakingTasks] = useState<SpeakingTask[]>([])
  const [mySpeakingSubs, setMySpeakingSubs] = useState<Record<string, SpeakingSubmission>>({})
  const [speakingAnswers, setSpeakingAnswers] = useState<Record<string, string>>({})
  const [speakingError, setSpeakingError] = useState<string | null>(null)
  const [speakingSuccess, setSpeakingSuccess] = useState<string | null>(null)
  const [board, setBoard] = useState<Leaderboard | null>(null)
  const [orgPhone, setOrgPhone] = useState<string | null>(null)
  const [openResult, setOpenResult] = useState<string | null>(null)

  const orgId = org?.organizationId

  const load = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    setNotLinked(false)
    // Only a 404 from /me/student means "not linked yet" — a 404 from
    // any later call (groups, fees, …) is a real error, not an unlinked
    // account, so the link check runs on its own first.
    let student: Student
    try {
      student = await api<Student>(`/me/student${qs({ organization_id: orgId })}`)
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setNotLinked(true)
        setLoading(false)
        return
      }
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
      setLoading(false)
      return
    }
    setMe(student)
    try {
      const [g, att, res, sum, mat, feePage, payPage] = await Promise.all([
        api<Page<Group>>(`/groups${qs({ organization_id: orgId, per_page: 100 })}`),
        api<Page<AttendanceRecord>>(
          `/attendance${qs({ organization_id: orgId, per_page: 100 })}`,
        ),
        api<Page<ExamResult>>(
          `/students/${student.id}/results${qs({ organization_id: orgId, per_page: 5 })}`,
        ),
        api<Page<GradeSummaryRow>>(
          `/exams/summary${qs({ organization_id: orgId, per_page: 1 })}`,
        ),
        api<Page<LearningMaterial>>(
          `/learning-materials${qs({ organization_id: orgId, per_page: 20 })}`,
        ),
        // Phase 13: my own fees + payment history (owner-approved
        // rule 4 change — the backend scopes these to my record).
        api<Page<Fee>>(
          `/fees${qs({ organization_id: orgId, student_id: student.id, per_page: 20 })}`,
        ),
        api<CollectionHistory>(
          `/finance/collection-history${qs({ organization_id: orgId, student_id: student.id, per_page: 10 })}`,
        ),
      ])
      setGroups(g.items)
      setRecords(att.items)
      setResults(res.items)
      setLessons(mat.items)
      setFees(feePage.items)
      setPayments(payPage.items)
      // Phase 17 Step 7 (D-06): my groups' homework (backend-scoped).
      // Fetched OUTSIDE the Promise.all above on purpose: a homework
      // failure must degrade to an empty homework section, never to
      // an error page for the whole home.
      try {
        const hwPage = await api<Page<Homework>>(
          `/homework${qs({ organization_id: orgId, per_page: 20 })}`,
        )
        setHomework(hwPage.items)
        // My submission per homework (backend returns only my row).
        const subs: Record<string, HomeworkSubmission> = {}
        for (const hw of hwPage.items) {
          try {
            const data = await api<Page<HomeworkSubmission>>(
              `/homework/${hw.id}/submissions${qs({ organization_id: orgId, per_page: 1 })}`,
            )
            if (data.items.length > 0) subs[hw.id] = data.items[0]
          } catch {
            // One failed homework must not hide the rest.
          }
        }
        setMySubmissions(subs)
      } catch {
        setHomework([])
      }
      // Phase 19: my groups' exams (backend-scoped to my record).
      // Fetched on its own so an exams failure degrades to an empty
      // exams section, never to an error page for the whole home.
      try {
        const exPage = await api<Page<Exam>>(
          `/exams${qs({ organization_id: orgId, per_page: 20 })}`,
        )
        setMyExams(exPage.items)
      } catch {
        setMyExams([])
      }
      // Phase 21C: my active speaking tasks + my submission per
      // task, and the leaderboard. Each degrades to empty on
      // failure — a hidden board (403) just means no board card.
      try {
        const taskPage = await listSpeakingTasks(orgId, { active_only: true })
        setSpeakingTasks(taskPage.items)
        const subs: Record<string, SpeakingSubmission> = {}
        for (const task of taskPage.items) {
          try {
            const data = await listSpeakingSubmissions(orgId, task.id)
            if (data.items.length > 0) subs[task.id] = data.items[0]
          } catch {
            // One failed task must not hide the rest.
          }
        }
        setMySpeakingSubs(subs)
      } catch {
        setSpeakingTasks([])
      }
      try {
        setBoard(await getLeaderboard(orgId))
      } catch {
        setBoard(null)
      }
      // Org WhatsApp for how-to-pay — the REAL org number only;
      // never a placeholder. Best-effort: no number, no button.
      try {
        const orgData = await api<Organization>(`/organizations/${orgId}`)
        setOrgPhone(orgData.phone ?? null)
      } catch {
        setOrgPhone(null)
      }
      const mySummary = sum.items.find((s) => s.student_id === student.id)
      setAverage(mySummary?.average_percentage ?? null)
      // Attendance summary for my own row (rate is a 0..1 fraction).
      const attSummary = await api<Page<{ rate: number | null }>>(
        `/attendance/summary${qs({ organization_id: orgId, per_page: 1 })}`,
      )
      setAttendanceRate(attSummary.items[0]?.rate ?? null)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId])

  useEffect(() => {
    void load()
  }, [load])

  /** Phase 21C: submit (or re-submit while unreviewed) my text
   * answer for a speaking task. A reviewed submission is final —
   * the backend rejects resubmission with 422. Voice recording is
   * parked: answers are text only. */
  const submitSpeakingAnswer = async (task: SpeakingTask) => {
    if (!orgId || submitBusy) return
    const answer = speakingAnswers[task.id]
    if (!answer || !answer.trim()) {
      setSpeakingError(t.writeAnswerFirst)
      return
    }
    setSpeakingError(null)
    setSpeakingSuccess(null)
    setSubmitBusy(true)
    try {
      const sub = await submitSpeaking(orgId, task.id, answer)
      setMySpeakingSubs((m) => ({ ...m, [task.id]: sub }))
      setSpeakingSuccess(t.speakingSubmitted)
    } catch (err) {
      setSpeakingError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setSubmitBusy(false)
    }
  }

  /** Phase 17 Step 7 (D-06): submit (or re-submit while ungraded)
   * my answer for one homework. A graded submission is final — the
   * backend rejects resubmission with 422. */
  const submitHomework = async (hw: Homework) => {
    if (!orgId || submitBusy) return
    const answer = answers[hw.id]
    if (!answer || !answer.trim()) {
      setHwError(t.writeAnswerFirst)
      return
    }
    setHwError(null)
    setHwSuccess(null)
    setSubmitBusy(true)
    try {
      const sub = await api<HomeworkSubmission>(
        `/homework/${hw.id}/submissions${qs({ organization_id: orgId })}`,
        { method: 'POST', body: { content: answer } },
      )
      setMySubmissions((m) => ({ ...m, [hw.id]: sub }))
      setHwSuccess(t.homeworkSubmitted)
    } catch (err) {
      setHwError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setSubmitBusy(false)
    }
  }

  const streak = useMemo(() => attendanceStreak(records), [records])
  const feesBalance = useMemo(() => fees.reduce((s, f) => s + (f.balance ?? 0), 0), [fees])
  const feesTotal = useMemo(() => fees.reduce((s, f) => s + (f.amount ?? 0), 0), [fees])
  const badges = useMemo(
    () =>
      earnedBadges({
        streak,
        attendanceRate,
        average,
        feesBalance,
        hasFees: fees.length > 0,
      }, t),
    [streak, attendanceRate, average, feesBalance, fees.length, t],
  )

  if (!orgId) {
    return (
      <PageHeader
        title={t.studentHome}
        subtitle={t.noOrgMember}
      />
    )
  }

  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />

  if (notLinked || !me) {
    return (
      <div>
        <PageHeader title={fmt(t.helloName, { name: user?.full_name ?? '' })} subtitle={t.studentPageTitle} />
        <Card className="p-6">
          <EmptyState message={t.notLinkedMsg} />
        </Card>
      </div>
    )
  }

  const myGradeLabel = gradeLabel(t, me.grade_level)
  const firstName = me.full_name.split(' ')[0]
  // Phase 21C: revision quizzes are exam rows with kind='revision' —
  // they get their own section; the exams card keeps regular exams.
  const myRevision = revisionQuizzes(myExams)
  const myRegularExams = regularExams(myExams)
  // Milestone toward excellence (85%): derived from the real average.
  const milestoneTarget = average !== null && average >= 85 ? 100 : 85
  const milestoneProgress =
    average === null ? null : Math.min(100, Math.round((average / milestoneTarget) * 100))
  const upcoming = nextSession(groups)
  const payWa =
    feesBalance > 0 && orgPhone
      ? whatsappUrl(
          orgPhone,
          fmt(t.payWhatsappMsgStudent, { name: me.full_name, amount: formatEgp(feesBalance, lang) }),
        )
      : null

  return (
    <div className="space-y-6">
      {/* Cinema hero: giant type, red glow, teacher photo, live streak */}
      <div className="animate-fade-up relative overflow-hidden rounded-3xl border border-border bg-[#101012] p-6 shadow-2xl sm:p-8">
        <span className="cinema-word absolute -bottom-4 start-0 whitespace-nowrap text-[92px] leading-none sm:text-[140px]" aria-hidden="true">
          BE BRAND
        </span>
        <div className="cinema-glow pointer-events-none absolute -top-24 end-0 h-72 w-72 rounded-full" aria-hidden="true" />
        <div className="relative">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="min-w-0">
              <p className="inline-flex items-center gap-2 text-xs font-black tracking-widest text-muted">
                <span className="h-2 w-8 rounded-full bg-accent" />
                BE BRAND · {myGradeLabel}
              </p>
              <h1 className="mt-4 text-4xl font-black leading-[1.1] text-white sm:text-5xl">
                {fmt(t.helloName, { name: firstName })}
                <span className="text-accent" aria-hidden="true">.</span>
              </h1>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-muted sm:text-base">
                {streak > 0
                  ? fmt(t[streak === 1 ? 'streakDaysOne' : 'streakDaysOther'], { count: streak })
                  : t.startStreak}
              </p>
              {board?.me && (
                <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-amber-500/15 px-3.5 py-1.5 text-sm font-extrabold text-amber-300">
                  <Star className="h-4 w-4" />
                  {t.myPoints}: {board.me.points} {t.pointsUnit}
                  {board.me.rank !== null ? ` · ${t.myRank}: ${board.me.rank}` : ''}
                </p>
              )}
              <div className="mt-5 flex flex-wrap gap-2">
              {lessons.length > 0 && (
                <Link to={`/watch/${lessons[0].id}`} className="inline-block">
                  <span className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-accent px-6 py-3 text-base font-extrabold text-white shadow-lg shadow-red-900/40 transition hover:bg-accent-strong">
                    <PlayCircle className="h-5 w-5" />
                    {t.startFirstLesson}
                  </span>
                </Link>
              )}
                <Link to="/calendar" className="inline-block">
                  <span className="inline-flex min-h-12 items-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-6 py-3 text-base font-extrabold text-white transition hover:bg-white/10">
                    <CalendarCheck className="h-5 w-5" />
                    {t.calendar}
                  </span>
                </Link>
              </div>
            </div>
            <div className="flex flex-col items-center gap-3">
              <div className="animate-pop flex items-center gap-3 rounded-3xl border border-white/10 bg-white/5 px-5 py-4 backdrop-blur-sm">
                <Flame className="h-10 w-10 text-orange-400" />
                <div>
                  <p className="text-3xl font-black leading-7 text-white ltr" dir="ltr">{streak}</p>
                  <p className="mt-1 text-xs font-medium text-muted">{t.consecutiveDays}</p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 rounded-full border border-white/10 bg-white/5 py-1.5 pe-4 ps-1.5">
                <img
                  src="/brand/teacher.jpg"
                  alt={t.teacherName}
                  className="h-9 w-9 rounded-full object-cover ring-2 ring-accent"
                />
                <span className="text-xs font-bold text-white">{t.teacherName}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Step 5: next session with a REAL date + calendar link. */}
      <Card className="animate-fade-up flex flex-wrap items-center gap-3 p-5" style={{ animationDelay: '40ms' }}>
        <CalendarCheck className="h-8 w-8 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-extrabold text-text">
            {t.nextSessionTitle}
          </h2>
          <p className="text-sm text-muted">
            {upcoming
              ? `${upcoming.group.name} · ${upcoming.date.toLocaleDateString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long' })} ${formatDate(upcoming.date.toISOString(), lang)} · ${upcoming.start.slice(0, 5)}`
              : groups[0]?.schedule_note
                ? groups[0].schedule_note
                : t.noScheduleYetStudent}
          </p>
        </div>
        <Link to="/calendar">
          <Button variant="secondary">{t.calendar}</Button>
        </Link>
      </Card>

      {/* Achievements: earned from real data only */}
      <section className="animate-fade-up" style={{ animationDelay: '60ms' }} aria-label={t.achievements}>
        {badges.length > 0 ? (
          <div className="flex flex-wrap gap-3">
            {badges.map((b) => (
              <span
                key={b.title}
                className={`inline-flex items-center gap-2.5 rounded-2xl border border-white/5 px-4 py-3 text-sm font-bold shadow-sm ${b.tone}`}
              >
                <Award className="h-5 w-5" />
                <span>
                  {b.title}
                  <span className="block text-xs font-medium opacity-80">{b.desc}</span>
                </span>
              </span>
            ))}
          </div>
        ) : (
          <Card className="flex items-center gap-3 p-4">
            <Target className="h-6 w-6 shrink-0 text-accent" />
            <p className="text-sm font-medium text-text">
              {nextGoal({ streak, attendanceRate, average }, t)}
            </p>
          </Card>
        )}
      </section>

      {/* Progress rings + counts */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Card className="animate-fade-up flex items-center justify-center p-6" style={{ animationDelay: '90ms' }}>
          <Ring value={attendanceRate} label={t.attendanceRateLabel} color="#e8112d" />
        </Card>
        <Card className="animate-fade-up flex items-center justify-center p-6" style={{ animationDelay: '130ms' }}>
          <Ring
            value={average === null ? null : average / 100}
            label={t.averageGradeLabel}
            color="#10b981"
          />
        </Card>
        <Card className="animate-fade-up flex flex-col items-center justify-center p-6" style={{ animationDelay: '170ms' }}>
          <BookOpen className="h-8 w-8 text-accent" />
          <p className="mt-2 text-3xl font-black text-text ltr" dir="ltr">{groups.length}</p>
          <p className="text-xs font-medium text-muted">{t.myGroupsLabel}</p>
        </Card>
        <Card className="animate-fade-up flex flex-col items-center justify-center p-6" style={{ animationDelay: '210ms' }}>
          <PlayCircle className="h-8 w-8 text-accent" />
          <p className="mt-2 text-3xl font-black text-text ltr" dir="ltr">{lessons.length}</p>
          <p className="text-xs font-medium text-muted">{t.videoLessonsLabel}</p>
        </Card>
      </div>

      {/* Milestone toward excellence (real average only) */}
      {milestoneProgress !== null && average !== null && (
        <Card className="animate-fade-up p-6" style={{ animationDelay: '240ms' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-text">
              <Target className="h-5 w-5 text-accent" />
              {average >= 85 ? t.reachedExcellence : t.roadToExcellence}
            </h2>
            <span className="rounded-full bg-accent-soft px-3 py-1 text-xs font-bold text-accent-soft-text ltr" dir="ltr">
              {average}% / {milestoneTarget}%
            </span>
          </div>
          <div className="mt-4 h-3 overflow-hidden rounded-full bg-surface-muted">
            <div
              className="h-full rounded-full bg-gradient-to-l from-accent to-amber-500 transition-all duration-700"
              style={{ width: `${milestoneProgress}%` }}
            />
          </div>
          <p className="mt-2.5 text-xs text-muted">
            {average >= 85
              ? t.keepAbove85
              : fmt(t.leftToBadge, { left: Math.round(milestoneTarget - average) })}
          </p>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* My groups */}
        <Card className="animate-fade-up p-6" style={{ animationDelay: '270ms' }}>
          <div className="mb-4 flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-accent" />
            <h2 className="text-lg font-extrabold text-text">{t.myGroupsLabel}</h2>
          </div>
          {groups.length === 0 ? (
            <EmptyState message={t.noGroupsYet} />
          ) : (
            <ul className="divide-y divide-border">
              {groups.map((g) => (
                <li key={g.id} className="flex items-center justify-between gap-3 py-4">
                  <div className="min-w-0">
                    <p className="truncate font-bold text-text">{g.name}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {gradeLabel(t, g.grade_level)}
                      {g.schedule_note ? ` · ${g.schedule_note}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-accent-soft px-3 py-1.5 text-xs font-bold text-accent-soft-text">
                    {fmt(g.student_count === 1 ? t.studentCountOne : t.studentCountOther, { count: g.student_count })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Latest results */}
        <Card className="animate-fade-up p-6" style={{ animationDelay: '300ms' }}>
          <div className="mb-4 flex items-center gap-2">
            <Trophy className="h-5 w-5 text-amber-400" />
            <h2 className="text-lg font-extrabold text-text">{t.myLatestGrades}</h2>
            {average !== null && (
              <span className="ms-auto rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-300 ltr" dir="ltr">
                {t.averageLabel} {average}%
              </span>
            )}
          </div>
          {results.length === 0 ? (
            <EmptyState message={t.noGradesYet} />
          ) : (
            <ul className="space-y-4">
              {results.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-2 text-start text-sm"
                    aria-expanded={openResult === r.id}
                    onClick={() => setOpenResult(openResult === r.id ? null : r.id)}
                  >
                    <span className="min-w-0 font-medium text-text">
                      {myExams.find((e) => e.id === r.exam_id)?.title ??
                        (r.exam_date ? formatDate(r.exam_date, lang) : t.myLatestGrades)}
                    </span>
                    <span className="shrink-0 font-bold text-text">
                      <bdi dir="ltr">
                        {r.marks} / {r.total_marks}
                        {r.percentage !== null ? ` · ${r.percentage}%` : ''}
                      </bdi>
                    </span>
                  </button>
                  {openResult === r.id && (
                    <p className="mt-1 text-xs text-muted">
                      {r.exam_date ? `${formatDate(r.exam_date, lang)} · ` : ''}
                      {t.averageLabel}:{' '}
                      <bdi dir="ltr">{r.percentage !== null ? `${r.percentage}%` : '—'}</bdi>
                      {' · '}
                      {r.marks} / {r.total_marks}
                    </p>
                  )}
                  <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-surface-muted">
                    <div
                      className={`h-full rounded-full ${scoreColor(r.percentage)}`}
                      style={{ width: `${r.percentage ?? 0}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Phase 21C: my revision quizzes — same take flow as exams
          (MCQ in-app, Google Forms link), listed separately so
          revision feels like practice, not a test. */}
      <Card className="animate-fade-up p-6" style={{ animationDelay: '310ms' }}>
        <div className="mb-4 flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-extrabold text-text">{t.myRevisionTitle}</h2>
        </div>
        {myRevision.length === 0 ? (
          <EmptyState message={t.noRevisionStudent} />
        ) : (
          <ul className="divide-y divide-border">
            {myRevision.map((ex) => (
              <li key={ex.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="font-bold text-text">{ex.title}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {ex.group_name ?? t.general}
                    {ex.exam_date ? ` · ${formatDate(ex.exam_date, lang)}` : ''}
                    {ex.mode === 'mcq' && ex.question_count
                      ? ` · ${fmt(ex.question_count === 1 ? t.questionCountOne : t.questionCountOther, { count: ex.question_count })}`
                      : ''}
                  </p>
                </div>
                {ex.mode === 'mcq' ? (
                  <Button onClick={() => setTakeExam(ex)}>{t.takeExam}</Button>
                ) : ex.mode === 'forms' && ex.forms_url ? (
                  <a href={ex.forms_url} target="_blank" rel="noreferrer">
                    <Button variant="secondary">{t.formsOpenLink} ↗</Button>
                  </a>
                ) : (
                  <span className="rounded-full bg-surface-muted px-3 py-1 text-xs font-semibold text-muted">
                    {t.examModeBadgeManual}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Phase 19: my exams — MCQ exams open the in-app take flow,
          Google Forms exams open the form; manual exams show nothing
          new (their grades already appear in Latest grades above). */}
      <Card className="animate-fade-up p-6" style={{ animationDelay: '315ms' }}>
        <div className="mb-4 flex items-center gap-2">
          <Trophy className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-extrabold text-text">{t.myExamsTitle}</h2>
        </div>
        {myRegularExams.length === 0 ? (
          <EmptyState message={t.noExamsStudent} />
        ) : (
          <ul className="divide-y divide-border">
            {myRegularExams.map((ex) => (
              <li key={ex.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="font-bold text-text">{ex.title}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {ex.group_name ?? t.general}
                    {ex.exam_date ? ` · ${formatDate(ex.exam_date, lang)}` : ''}
                    {ex.mode === 'mcq' && ex.question_count
                      ? ` · ${fmt(ex.question_count === 1 ? t.questionCountOne : t.questionCountOther, { count: ex.question_count })}`
                      : ''}
                  </p>
                </div>
                {ex.mode === 'mcq' ? (
                  <Button onClick={() => setTakeExam(ex)}>{t.takeExam}</Button>
                ) : ex.mode === 'forms' && ex.forms_url ? (
                  <a href={ex.forms_url} target="_blank" rel="noreferrer">
                    <Button variant="secondary">{t.formsOpenLink} ↗</Button>
                  </a>
                ) : (
                  <span className="rounded-full bg-surface-muted px-3 py-1 text-xs font-semibold text-muted">
                    {t.examModeBadgeManual}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Phase 21C: my speaking tasks — the current task per group,
          text answer (voice recording is parked), teacher feedback
          once reviewed. */}
      <Card className="animate-fade-up p-6" style={{ animationDelay: '320ms' }}>
        <div className="mb-4 flex items-center gap-2">
          <Mic className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-extrabold text-text">{t.mySpeakingTitle}</h2>
        </div>
        <p className="mb-4 text-xs text-muted">{t.speakingVoiceParked}</p>
        {speakingError && <ErrorBox message={speakingError} />}
        {speakingSuccess && (
          <p className="mb-3 rounded-xl bg-surface-muted px-4 py-2 text-sm font-medium text-text">
            {speakingSuccess}
          </p>
        )}
        {speakingTasks.length === 0 ? (
          <EmptyState message={t.noSpeakingTask} />
        ) : (
          <ul className="divide-y divide-border">
            {speakingTasks.map((task) => {
              const sub = mySpeakingSubs[task.id]
              const reviewed = sub?.status === 'reviewed'
              return (
                <li key={task.id} className="py-3">
                  <p className="font-bold text-text">{task.title}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {task.group_name ?? t.general}
                    {task.time_limit_minutes ? ` · ${task.time_limit_minutes} min` : ''}
                  </p>
                  {task.instructions && (
                    <p className="mt-2 text-sm text-text">{task.instructions}</p>
                  )}
                  {reviewed ? (
                    <p className="mt-3 rounded-xl bg-surface-muted px-4 py-2 text-sm text-text">
                      {t.speakingReviewed} {sub.feedback ? `— ${sub.feedback}` : ''}
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2">
                      <Field label={t.speakingAnswerPlaceholder}>
                        <Textarea
                          rows={3}
                          value={speakingAnswers[task.id] ?? sub?.content ?? ''}
                          onChange={(e) =>
                            setSpeakingAnswers((m) => ({ ...m, [task.id]: e.target.value }))
                          }
                        />
                      </Field>
                      <Button disabled={submitBusy} onClick={() => void submitSpeakingAnswer(task)}>
                        {t.submitSpeaking}
                      </Button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      {/* Phase 21C: leaderboard — top 3 only, plus my own points
          and rank. Hidden entirely when the teacher hides it. */}
      {board && board.visible && (
        <Card className="animate-fade-up p-6" style={{ animationDelay: '325ms' }}>
          <div className="mb-4 flex items-center gap-2">
            <Trophy className="h-5 w-5 text-accent" />
            <h2 className="text-lg font-extrabold text-text">{t.leaderboardTitle}</h2>
          </div>
          <p className="mb-4 text-xs text-muted">{t.leaderboardHint}</p>
          {board.me && (
            <p className="mb-4 rounded-xl bg-accent-soft px-4 py-2 text-sm font-bold text-accent-soft-text">
              {t.myPoints}: {board.me.points} {t.pointsUnit}
              {board.me.rank !== null ? ` · ${t.myRank}: ${board.me.rank}` : ''}
            </p>
          )}
          {board.entries.length === 0 ? (
            <EmptyState message={t.noLeaderboardYet} />
          ) : (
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
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      )}

      {/* My lessons — big cinematic cards */}
      <Card className="animate-fade-up p-6" style={{ animationDelay: '330ms' }}>
        <div className="mb-5 flex items-center gap-2">
          <PlayCircle className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-extrabold text-text">{t.myLessonsTitle}</h2>
          {lessons.length > 0 && (
            <span className="ms-auto rounded-full bg-accent-soft px-3 py-1 text-xs font-bold text-accent-soft-text">
              {fmt(lessons.length === 1 ? t.lessonCountOne : t.lessonCountOther, { count: lessons.length })}
            </span>
          )}
        </div>
        {lessons.length === 0 ? (
          <EmptyState message={t.noLessonsYetStudent} />
        ) : (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {lessons.map((m, i) => {
              const duration = formatDuration(m.duration_seconds)
              return (
                <li
                  key={m.id}
                  className="group overflow-hidden rounded-2xl border border-border bg-surface transition hover:border-accent/50 hover:shadow-lg hover:shadow-red-950/40"
                >
                  <Link to={`/watch/${m.id}`} className="block" aria-label={fmt(t.watchLessonAria, { title: m.title })}>
                    <div className="relative flex h-32 items-center justify-center overflow-hidden bg-gradient-to-l from-[#1c1c20] via-[#17171a] to-black">
                      <span className="cinema-word absolute -bottom-3 end-2 text-6xl" aria-hidden="true">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-accent shadow-lg shadow-red-900/50 transition group-hover:scale-110">
                        <PlayCircle className="h-9 w-9 text-white" />
                      </span>
                      {duration && (
                        <span className="absolute bottom-2 end-2 rounded-md bg-black/70 px-2 py-0.5 text-xs font-bold text-white ltr" dir="ltr">
                          {duration}
                        </span>
                      )}
                    </div>
                    <div className="p-5">
                      <p className="text-base font-extrabold leading-snug text-text">{m.title}</p>
                      <p className="mt-1.5 text-xs text-muted">
                        {m.group_name ?? t.general}
                        {m.file_size_bytes !== null && m.file_size_bytes > 0
                          ? ` · ${(m.file_size_bytes / 1024 / 1024).toFixed(1)} MB`
                          : ''}
                      </p>
                      <span className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-extrabold text-white transition group-hover:bg-accent-strong">
                        <PlayCircle className="h-4 w-4" /> {t.watchLessonBtn}
                      </span>
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      {/* My homework (Phase 17 Step 7, D-06): submit answers, see
          grades + teacher feedback. */}
      <Card className="animate-fade-up p-6" style={{ animationDelay: '345ms' }}>
        <div className="mb-5 flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-extrabold text-text">{t.myHomeworkTitle}</h2>
          {homework.length > 0 && (
            <span className="ms-auto rounded-full bg-accent-soft px-3 py-1 text-xs font-bold text-accent-soft-text">
              {fmt(homework.length === 1 ? t.homeworkCountOne : t.homeworkCountOther, { count: homework.length })}
            </span>
          )}
        </div>
        {hwError && (
          <p className="mb-3 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
            {hwError}
          </p>
        )}
        {hwSuccess && (
          <p className="mb-3 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
            {hwSuccess}
          </p>
        )}
        {homework.length === 0 ? (
          <EmptyState message={t.noHomeworkStudent} />
        ) : (
          <ul className="space-y-5">
            {homework.map((hw) => {
              const mine = mySubmissions[hw.id]
              const graded = mine?.status === 'graded'
              return (
                <li key={hw.id} className="border-b border-border pb-5 last:border-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-extrabold text-text">{hw.title}</p>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        graded
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : mine
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-surface-muted text-muted'
                      }`}
                    >
                      {graded
                        ? fmt(t.gradedScore, { grade: mine.grade, total: hw.total_marks })
                        : mine
                          ? t.submittedPending
                          : t.notSubmittedYet}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {hw.group_name ?? ''}
                    {hw.due_date ? ` · ${fmt(t.dueBefore, { date: formatDate(hw.due_date, lang) })}` : ''}
                  </p>
                  {hw.description && (
                    <p className="mt-2 text-sm leading-relaxed text-text">{hw.description}</p>
                  )}
                  {mine?.feedback && (
                    <p className="mt-2 text-sm text-text">
                      {t.teacherNote} {mine.feedback}
                    </p>
                  )}
                  {!graded && (
                    <form
                      className="mt-3"
                      onSubmit={(e) => {
                        e.preventDefault()
                        void submitHomework(hw)
                      }}
                    >
                      <Field label={t.answerLabel}>
                        <Textarea
                          value={answers[hw.id] ?? mine?.content ?? ''}
                          onChange={(e) =>
                            setAnswers((a) => ({ ...a, [hw.id]: e.target.value }))
                          }
                          rows={3}
                          placeholder={t.answerPlaceholder}
                        />
                      </Field>
                      <Button type="submit" className="mt-2" disabled={submitBusy}>
                        {mine ? t.resubmit : t.submitHomework}
                      </Button>
                    </form>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      {/* My fees (Phase 13): what I paid and what I still owe. */}
      <Card className="animate-fade-up p-6" style={{ animationDelay: '360ms' }}>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Wallet className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-extrabold text-text">{t.myFees}</h2>
          <span className="ms-auto rounded-full bg-rose-500/15 px-3 py-1.5 text-xs font-bold text-rose-300">
            {t.totalBalance}: {formatEgp(feesBalance, lang)}
          </span>
        </div>
        {fees.length === 0 ? (
          <EmptyState message={t.noFeesStudent} />
        ) : (
          <div>
            {feesTotal > 0 && (
              <div className="mb-4">
                <div className="flex justify-between text-xs font-medium text-muted">
                  <span>{t.paidBare} {formatEgp(feesTotal - feesBalance, lang)}</span>
                  <span>{t.total} {formatEgp(feesTotal, lang)}</span>
                </div>
                <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-surface-muted">
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{ width: `${Math.round(((feesTotal - feesBalance) / feesTotal) * 100)}%` }}
                  />
                </div>
              </div>
            )}
            <ul className="divide-y divide-border">
              {fees.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <span className="text-text">
                    {f.description ?? t.feeFallback}
                    {f.due_date ? ` · ${fmt(t.feeDue, { date: formatDate(f.due_date, lang) })}` : ''}
                  </span>
                  <span className="font-bold text-text">
                    {formatEgp(f.amount, lang)} · {t.paidBare} {formatEgp(f.paid, lang)} · {t.remainingBare} {formatEgp(f.balance, lang)}
                  </span>
                  {f.status !== 'paid' && (
                    <Button
                      type="button"
                      className="min-h-12"
                      onClick={() => setPayFeeId(f.id)}
                    >
                      {t.vcPayTitle}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {feesBalance > 0 && (
              <div className="mt-4 rounded-2xl border border-border bg-surface-muted p-4">
                <p className="font-bold text-text">
                  {t.howToPayTitle}
                </p>
                <p className="mt-1 text-sm text-muted">
                  {fmt(t.howToPayBodyStudent, { amount: formatEgp(feesBalance, lang) })}
                </p>
                {payWa && (
                  <a
                    href={payWa}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex items-center gap-2 rounded-xl bg-green-600 px-4 py-2 text-sm font-bold text-white hover:bg-green-700"
                  >
                    {t.payViaWhatsappStudent}
                  </a>
                )}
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
            {payments.length > 0 && (
              <div className="mt-4 border-t border-border pt-4">
                <h3 className="mb-2 text-sm font-bold text-text">{t.myPaymentsTitle}</h3>
                <ul className="divide-y divide-border">
                  {payments.map((p) => (
                    <li key={p.id} className="flex items-center justify-between py-2 text-sm">
                      <span className="text-muted">
                        {paymentMethodLabel(t, p.method)} · {formatDate(p.received_at, lang)}
                      </span>
                      <span className="font-bold text-emerald-400">
                        <bdi>{formatEgp(p.amount, lang)}</bdi>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Attendance at a glance */}
      <Card className="animate-fade-up p-6" style={{ animationDelay: '390ms' }}>
        <div className="mb-4 flex items-center gap-2">
          <CalendarCheck className="h-5 w-5 text-emerald-400" />
          <h2 className="text-lg font-extrabold text-text">{t.myAttendanceTitle}</h2>
          <span className="ms-auto rounded-full bg-surface-muted px-3 py-1.5 text-xs font-semibold text-muted">
            {t.attendanceLabel} {pct(attendanceRate)}
          </span>
        </div>
        {records.length === 0 ? (
          <EmptyState message={t.noAttendanceStudent} />
        ) : (
          <ul className="divide-y divide-border">
            {records.slice(0, 5).map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 py-3 text-sm">
                <span className="text-text">
                  {formatDate(r.session_date, lang)} · {r.group_name ?? ''}
                </span>
                <span
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                    r.status === 'present'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : r.status === 'late'
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-rose-500/15 text-rose-300'
                  }`}
                >
                  {r.status === 'present' ? t.statusPresent : r.status === 'late' ? t.statusLate : t.statusAbsent}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <p className="flex items-center justify-center gap-2 pb-2 text-center text-xs text-faint">
        <Star className="h-4 w-4 text-amber-400" />
        {t.studentFooter}
      </p>

      {takeExam && orgId && (
        <ExamTakeDialog
          orgId={orgId}
          examId={takeExam.id}
          examTitle={takeExam.title}
          onClose={() => setTakeExam(null)}
          onSubmitted={() => void load()}
        />
      )}
    </div>
  )
}
