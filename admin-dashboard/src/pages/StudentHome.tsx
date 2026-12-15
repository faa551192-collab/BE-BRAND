import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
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
import { ApiError } from '../lib/api'
import { apiErrorLabel, fmt, paymentMethodLabel, useLang, type Strings, gradeLabel } from '../lib/i18n'
import {
  regularExams,
  revisionQuizzes,
  type SpeakingTask,
} from '../lib/phase21c'
import {
  useMyAttendance,
  useMyAttendanceRate,
  useMyAverage,
  useMyExams,
  useMyFees,
  useMyHomework,
  useMyLeaderboard,
  useMyLessons,
  useMyPayments,
  useMyResults,
  useMySpeaking,
  useMyStudent,
  useOrgGroups,
  useOrganization,
  useRefreshStudentHome,
  useSubmitHomework,
  useSubmitSpeaking,
} from '../lib/queries-student'
import type { AttendanceRecord, Exam, Group, Homework } from '../lib/types'
import { formatDate, formatFileSize, formatMoney, formatPercent } from '../lib/format'
import { whatsappUrl } from '../lib/whatsapp'
import {
  Button,
  buttonVariants,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  PageHeader,
  HomeSkeleton,
  Textarea,
} from '../components/ui'
import ExamTakeDialog from '../components/ExamTakeDialog'
import { OrgMark } from '../components/OrgIdentityMark'
import {
  identityFromOrg,
  orgHeroIdentity,
  orgNameOrNeutral,
} from '../lib/whiteLabel'
import { ChampionEntrance } from '../components/ChampionEntrance'
import { VodafoneCashPayDialog } from '../components/VodafoneCash'

/** Attendance rate is a 0..1 fraction from the API; display via the
 *  unified formatting layer (lib/format) — never hand-glued %. */
function pct(rate: number | null, lang: 'ar' | 'en'): string {
  return formatPercent(rate, lang)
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
      tone: 'bg-warning-soft text-warning',
    })
  } else if (args.streak >= 3) {
    badges.push({
      title: t.badgeFireStreak,
      desc: fmt(t.badgeStreakDays, { count: args.streak }),
      tone: 'bg-warning-soft text-warning',
    })
  }
  if (args.attendanceRate !== null && args.attendanceRate >= 0.9) {
    badges.push({
      title: t.badgeGreatAttendance,
      desc: fmt(t.badgeAttendancePct, { pct: Math.round(args.attendanceRate * 100) }),
      tone: 'bg-success-soft text-success-soft-text',
    })
  }
  if (args.average !== null && args.average >= 85) {
    badges.push({
      title: t.badgeTopStudent,
      desc: fmt(t.badgeAveragePct, { average: args.average }),
      tone: 'bg-warning-soft text-warning',
    })
  }
  if (args.hasFees && args.feesBalance === 0) {
    badges.push({
      title: t.badgePaidInFull,
      desc: t.badgeNoFees,
      tone: 'bg-accent-soft text-accent-soft-text',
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
  const { lang } = useLang()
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
          {formatPercent(value, lang)}
        </span>
      </div>
      <span className="mt-2 text-xs font-medium text-muted">{label}</span>
    </div>
  )
}

function scoreColor(percentage: number | null): string {
  if (percentage === null) return 'bg-surface-muted'
  if (percentage >= 85) return 'bg-success'
  if (percentage >= 60) return 'bg-warning'
  return 'bg-danger'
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
 * Warm-light theme (Dec 13): cream surfaces, peach hero with dark
 * text, purple capsules, pastel progress. No mock data anywhere.
 */
export default function StudentHome() {
  const { org, user } = useAuth()
  const { t, lang } = useLang()
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [hwError, setHwError] = useState<string | null>(null)
  const [hwSuccess, setHwSuccess] = useState<string | null>(null)
  const [payFeeId, setPayFeeId] = useState<string | null>(null)
  const [takeExam, setTakeExam] = useState<Exam | null>(null)
  // Owner decision (Dec 13): sections are drawer/bottom-nav views
  // (/?section=…), not an in-page tab bar.
  const [searchParams] = useSearchParams()
  const sectionParam = searchParams.get('section')
  const tab: 'overview' | 'learn' | 'exams' | 'account' =
    sectionParam === 'learn' || sectionParam === 'exams' || sectionParam === 'account'
      ? sectionParam
      : 'overview'
  // Drawer/bottom-nav section switches keep the same route, so the
  // router does not reset scroll — a tap on «امتحاناتي» from the
  // bottom of the overview would land mid-page. Reset per section.
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [tab])
  const [speakingAnswers, setSpeakingAnswers] = useState<Record<string, string>>({})
  const [speakingError, setSpeakingError] = useState<string | null>(null)
  const [speakingSuccess, setSpeakingSuccess] = useState<string | null>(null)
  const [openResult, setOpenResult] = useState<string | null>(null)

  const orgId = org?.organizationId

  // Per-resource hooks (Dashboard pattern): core sections load/fail
  // together as the old Promise.all did; homework/exams/speaking/
  // leaderboard/org-phone degrade to empty, as before. Only a 404
  // from /me/student means "not linked yet".
  const meQ = useMyStudent(orgId)
  const me = meQ.data ?? null
  const notLinked =
    meQ.isError && meQ.error instanceof ApiError && meQ.error.status === 404
  const groupsQ = useOrgGroups(orgId)
  const recordsQ = useMyAttendance(orgId)
  const resultsQ = useMyResults(orgId, me?.id)
  const averageQ = useMyAverage(orgId, me?.id)
  const lessonsQ = useMyLessons(orgId)
  const feesQ = useMyFees(orgId, me?.id)
  const paymentsQ = useMyPayments(orgId, me?.id)
  const attendanceRateQ = useMyAttendanceRate(orgId)
  const homeworkQ = useMyHomework(orgId)
  const examsQ = useMyExams(orgId)
  const speakingQ = useMySpeaking(orgId)
  const boardQ = useMyLeaderboard(orgId)
  const orgQ = useOrganization(orgId)

  const groups = groupsQ.data ?? []
  const records = recordsQ.data ?? []
  const results = resultsQ.data ?? []
  const average = averageQ.data ?? null
  const attendanceRate = attendanceRateQ.data ?? null
  const lessons = lessonsQ.data ?? []
  const homework = homeworkQ.data?.homework ?? []
  const mySubmissions = homeworkQ.data?.submissions ?? {}
  const fees = feesQ.data ?? []
  const payments = paymentsQ.data ?? []
  const myExams = examsQ.data ?? []
  const speakingTasks = speakingQ.data?.tasks ?? []
  const mySpeakingSubs = speakingQ.data?.submissions ?? {}
  const board = boardQ.data ?? null
  const orgPhone = orgQ.data?.phone ?? null
  // Identity-leak fix (Dec 14): the hero wears the CURRENT org's
  // identity from the one source (lib/whiteLabel). The brand org
  // keeps its exact cinematic hero; another org's student sees
  // their own teacher's name/logo (or a neutral initial).
  const identity = identityFromOrg(orgQ.data)
  const hero = orgHeroIdentity(identity)
  const orgName = orgNameOrNeutral(identity, t.orgFallbackName)

  const coreQs = [
    groupsQ, recordsQ, resultsQ, averageQ, lessonsQ, feesQ, paymentsQ,
    attendanceRateQ,
  ]
  const loading =
    !!orgId && (meQ.isPending || (!notLinked && !!me && coreQs.some((q) => q.isPending)))
  const coreError = notLinked
    ? null
    : (meQ.isError ? meQ.error : coreQs.find((q) => q.isError)?.error)
  const error = coreError
    ? coreError instanceof Error
      ? apiErrorLabel(t, coreError.message)
      : t.unknownError
    : null
  const refreshHome = useRefreshStudentHome(orgId)
  const load = async () => {
    await meQ.refetch()
    await refreshHome()
  }

  const submitSpeakingMutation = useSubmitSpeaking(orgId)
  const submitHomeworkMutation = useSubmitHomework(orgId)
  const submitBusy =
    submitSpeakingMutation.isPending || submitHomeworkMutation.isPending

  /** Phase 21C: submit (or re-submit while unreviewed) my text
   * answer for a speaking task. A reviewed submission is final —
   * the backend rejects resubmission with 422. Voice recording is
   * parked: answers are text only. */
  const submitSpeakingAnswer = (task: SpeakingTask) => {
    if (!orgId || submitBusy) return
    // Fall back to the saved answer the textarea already shows
    // (untouched resubmit); a cleared box is '' and still errors.
    const answer = speakingAnswers[task.id] ?? mySpeakingSubs[task.id]?.content
    if (!answer || !answer.trim()) {
      setSpeakingError(t.writeAnswerFirst)
      return
    }
    setSpeakingError(null)
    setSpeakingSuccess(null)
    submitSpeakingMutation.mutate(
      { taskId: task.id, content: answer },
      {
        onSuccess: () => setSpeakingSuccess(t.speakingSubmitted),
        onError: (err) =>
          setSpeakingError(
            err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
          ),
      },
    )
  }

  /** Phase 17 Step 7 (D-06): submit (or re-submit while ungraded)
   * my answer for one homework. A graded submission is final — the
   * backend rejects resubmission with 422. */
  const submitHomework = (hw: Homework) => {
    if (!orgId || submitBusy) return
    // Same untouched-resubmit fallback as speaking above.
    const answer = answers[hw.id] ?? mySubmissions[hw.id]?.content
    if (!answer || !answer.trim()) {
      setHwError(t.writeAnswerFirst)
      return
    }
    setHwError(null)
    setHwSuccess(null)
    submitHomeworkMutation.mutate(
      { homeworkId: hw.id, content: answer },
      {
        onSuccess: () => setHwSuccess(t.homeworkSubmitted),
        onError: (err) =>
          setHwError(
            err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
          ),
      },
    )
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

  if (loading) return <HomeSkeleton />
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />

  if (notLinked || !me) {
    return (
      <div>
        <PageHeader title={fmt(t.helloName, { name: user?.full_name ?? '' })} subtitle={fmt(t.studentPageTitle, { org: orgName })} />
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
          fmt(t.payWhatsappMsgStudent, { name: me.full_name, amount: formatMoney(feesBalance, lang) }),
        )
      : null

  return (
    <div className="space-y-6">
      {/* Non-overview sections get their own visible h1 (the hero
          h1 exists only on overview) so the drawer destination is
          named on the page itself, like every other route. */}
      {tab !== 'overview' && (
        <h1 className="animate-fade-up text-3xl font-black leading-[1.15] text-text">
          {tab === 'learn' ? t.studentTabLearn : tab === 'exams' ? t.studentTabExams : t.studentTabAccount}
          <span className="text-accent" aria-hidden="true">.</span>
        </h1>
      )}
      {/* Warm hero: peach card, giant type, teacher photo, live streak */}
      {tab === 'overview' && (
      <div className="bb-hero animate-fade-up relative overflow-hidden p-6 sm:p-8">
        {hero.watermarkWord && (
          <span className="cinema-word absolute -bottom-4 start-0 max-w-full truncate whitespace-nowrap text-[92px] leading-none sm:text-[140px]" aria-hidden="true">
            {hero.watermarkWord}
          </span>
        )}
        <div className="relative">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="min-w-0">
              <p className="inline-flex items-center gap-2 text-xs font-black tracking-widest text-muted">
                <span className="h-2 w-8 rounded-full bg-accent" />
                {hero.watermarkWord ?? orgName} · {myGradeLabel}
              </p>
              <h1 className="mt-4 text-4xl font-black leading-[1.1] text-text sm:text-5xl">
                {fmt(t.helloName, { name: firstName })}
                <span className="text-accent" aria-hidden="true">.</span>
              </h1>
              {streak === 0 && (
                <p className="mt-3 max-w-md text-sm leading-relaxed text-muted sm:text-base">
                  {t.startStreak}
                </p>
              )}
              {board?.me && (
                <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-surface/70 px-3.5 py-1.5 text-sm font-extrabold text-text">
                  <Star className="h-4 w-4 text-warning" />
                  {t.myPoints}: <bdi dir="ltr">{board.me.points}</bdi> {t.pointsUnit}
                  {board.me.rank !== null ? <> · {t.myRank}: <bdi dir="ltr">{board.me.rank}</bdi></> : null}
                </p>
              )}
              <div className="mt-5 flex flex-wrap gap-2">
              {lessons.length > 0 && (
                <Link to={`/watch/${lessons[0].id}`} className="inline-block">
                  <span className="bb-capsule bb-glow inline-flex min-h-12 items-center gap-2 rounded-full bg-accent px-6 py-3 text-base font-extrabold text-on-accent transition hover:bg-accent-strong">
                    <PlayCircle className="h-5 w-5" />
                    {t.startFirstLesson}
                  </span>
                </Link>
              )}
              {lessons.length === 0 && (
                <Link to="/calendar" className="inline-block">
                  <span className="bb-capsule bb-glow inline-flex min-h-12 items-center gap-2 rounded-full bg-accent px-6 py-3 text-base font-extrabold text-on-accent transition hover:bg-accent-strong">
                    <CalendarCheck className="h-5 w-5" />
                    {t.calendar}
                  </span>
                </Link>
              )}
              </div>
            </div>
            <div className="flex flex-col items-center gap-3">
              <div className="bb-glass animate-pop flex items-center gap-3 px-5 py-4">
                <Flame className="h-10 w-10 text-flame" />
                <div>
                  <p className="text-3xl font-black leading-7 text-text ltr" dir="ltr">{streak}</p>
                  <p className="mt-1 text-xs font-medium text-muted">{t.consecutiveDays}</p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 rounded-full bg-surface/70 py-1.5 pe-4 ps-1.5">
                <OrgMark identity={identity} className="h-11 w-11" />
                <span className="max-w-40 truncate text-xs font-bold text-text">
                  {hero.isBrandOrg ? t.teacherName : orgName}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      )}

      {/* Step 5: next session with a REAL date + calendar link. */}
      {tab === 'overview' && (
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

      )}

      {/* Achievements: earned from real data only */}
      <section className={`animate-fade-up ${tab !== 'overview' ? 'hidden' : ''}`} style={{ animationDelay: '60ms' }} aria-label={t.achievements}>
        {badges.length > 0 ? (
          <div className="flex flex-wrap gap-3">
            {badges.map((b) => (
              <span
                key={b.title}
                className={`inline-flex items-center gap-2.5 rounded-[1.5rem] border border-border px-4 py-3 text-sm font-bold shadow-sm ${b.tone}`}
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
      <div className={`grid grid-cols-2 gap-4 sm:grid-cols-4 ${tab !== 'overview' ? 'hidden' : ''}`}>
        <Card className="animate-fade-up flex items-center justify-center p-6" style={{ animationDelay: '90ms' }}>
          <Ring value={attendanceRate} label={t.attendanceRateLabel} color="var(--accent)" />
        </Card>
        <Card className="animate-fade-up flex items-center justify-center p-6" style={{ animationDelay: '130ms' }}>
          <Ring
            value={average === null ? null : average / 100}
            label={t.averageGradeLabel}
            color="var(--success)"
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
        <Card className={`animate-fade-up p-6 ${tab !== 'overview' ? 'hidden' : ''}`} style={{ animationDelay: '240ms' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-text">
              <Target className="h-5 w-5 text-accent" />
              {average >= 85 ? t.reachedExcellence : t.roadToExcellence}
            </h2>
          </div>
          <div className="bb-progress mt-4" aria-hidden="true">
            <i style={{ width: `${milestoneProgress}%` }} />
          </div>
          <p className="mt-2.5 text-xs text-muted">
            {average >= 85
              ? t.keepAbove85
              : fmt(t.leftToBadge, { left: Math.round(milestoneTarget - average) })}
          </p>
        </Card>
      )}

      <div className={`grid grid-cols-1 gap-6 lg:grid-cols-2 ${tab !== 'overview' ? 'hidden' : ''}`}>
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
                    <p className="truncate font-bold text-text" title={g.name}>{g.name}</p>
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
            <Trophy className="h-5 w-5 text-warning" />
            <h2 className="text-lg font-extrabold text-text">{t.myLatestGrades}</h2>
          </div>
          {results.length === 0 ? (
            <EmptyState message={t.noGradesYet} />
          ) : (
            <ul className="space-y-4">
              {results.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="flex min-h-12 w-full items-center justify-between gap-2 text-start text-sm"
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
                        {r.percentage !== null ? ` · ${formatPercent(r.percentage / 100, lang)}` : ''}
                      </bdi>
                    </span>
                  </button>
                  {openResult === r.id && r.exam_date && (
                    <p className="mt-1 text-xs text-muted">
                      {formatDate(r.exam_date, lang)}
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
      <Card className={`animate-fade-up p-6 ${tab !== 'exams' ? 'hidden' : ''}`} style={{ animationDelay: '310ms' }}>
        <div className="mb-4 flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-extrabold text-text">{t.myRevisionTitle}</h2>
        </div>
        {examsQ.isError ? (
          <ErrorBox message={examsQ.error instanceof Error ? apiErrorLabel(t, examsQ.error.message) : t.unknownError} onRetry={() => void examsQ.refetch()} />
        ) : myRevision.length === 0 ? (
          <EmptyState message={t.noRevisionStudent} />
        ) : (
          <ul className="divide-y divide-border">
            {myRevision.map((ex) => (
              <li key={ex.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="break-words font-bold text-text">{ex.title}</p>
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
                  <a href={ex.forms_url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'secondary' })}>{t.formsOpenLink} ↗</a>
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
      <Card className={`animate-fade-up p-6 ${tab !== 'exams' || examsQ.isError ? 'hidden' : ''}`} style={{ animationDelay: '315ms' }}>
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
                  <p className="break-words font-bold text-text">{ex.title}</p>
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
                  <a href={ex.forms_url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'secondary' })}>{t.formsOpenLink} ↗</a>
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
      <Card className={`animate-fade-up p-6 ${tab !== 'learn' ? 'hidden' : ''}`} style={{ animationDelay: '320ms' }}>
        <div className="mb-4 flex items-center gap-2">
          <Mic className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-extrabold text-text">{t.mySpeakingTitle}</h2>
        </div>
        <p className="mb-4 text-xs text-muted">{t.speakingVoiceParked}</p>
        {speakingError && <ErrorBox message={speakingError} />}
        {speakingSuccess && (
          <p role="status" className="mb-3 rounded-[1.5rem] bg-surface-muted px-4 py-3 text-sm font-medium text-text">
            {speakingSuccess}
          </p>
        )}
        {speakingQ.isError ? (
          <ErrorBox message={speakingQ.error instanceof Error ? apiErrorLabel(t, speakingQ.error.message) : t.unknownError} onRetry={() => void speakingQ.refetch()} />
        ) : speakingTasks.length === 0 ? (
          <EmptyState message={t.noSpeakingTask} />
        ) : (
          <ul className="divide-y divide-border">
            {speakingTasks.map((task) => {
              const sub = mySpeakingSubs[task.id]
              const reviewed = sub?.status === 'reviewed'
              return (
                <li key={task.id} className="py-3">
                  <p className="break-words font-bold text-text">{task.title}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {task.group_name ?? t.general}
                    {task.time_limit_minutes ? ` · ${task.time_limit_minutes} ${t.minutesUnit}` : ''}
                  </p>
                  {task.instructions && (
                    <p className="mt-2 break-words text-sm text-text">{task.instructions}</p>
                  )}
                  {reviewed ? (
                    <p className="mt-3 rounded-[1.5rem] bg-surface-muted px-4 py-3 text-sm text-text">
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
                      <Button disabled={submitBusy} onClick={() => submitSpeakingAnswer(task)}>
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
        <Card className={`animate-fade-up p-6 ${tab !== 'exams' ? 'hidden' : ''}`} style={{ animationDelay: '325ms' }}>
          <div className="mb-4 flex items-center gap-2">
            <Trophy className="h-5 w-5 text-accent" />
            <h2 className="text-lg font-extrabold text-text">{t.leaderboardTitle}</h2>
          </div>
          <p className="mb-4 text-xs text-muted">{t.leaderboardHint}</p>
          {board.me && (
            <p className="mb-4 rounded-[1.5rem] bg-accent-soft px-4 py-3 text-sm font-bold text-accent-soft-text">
              {t.myPoints}: <bdi dir="ltr">{board.me.points}</bdi> {t.pointsUnit}
              {board.me.rank !== null ? <> · {t.myRank}: <bdi dir="ltr">{board.me.rank}</bdi></> : null}
            </p>
          )}
          {board.entries.length === 0 ? (
            <EmptyState message={t.noLeaderboardYet} />
          ) : (
            <>
            {tab === 'exams' && <ChampionEntrance
              key={tab}
              name={board.entries[0].full_name}
              title={t.leaderboardTitle}
              pointsLabel={`${board.entries[0].points} ${t.pointsUnit}`}
            />}
            <div className="bb-avatars mb-4" aria-hidden="true">
              {board.entries.map((entry) => (
                <span
                  key={entry.student_id}
                  className="flex h-11 w-11 items-center justify-center bg-accent text-base font-black text-on-accent"
                >
                  {entry.full_name.trim().charAt(0)}
                </span>
              ))}
            </div>
            <ol className="space-y-2">
              {board.entries.map((entry) => (
                <li
                  key={entry.student_id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[1.5rem] border border-border px-4 py-3"
                >
                  <span className="flex items-center gap-2 font-bold text-text">
                    <span dir="ltr" className="flex h-7 w-7 items-center justify-center rounded-full bg-surface-muted text-xs font-black">{entry.rank}</span>
                    <bdi>{entry.full_name}</bdi>
                  </span>
                  <span className="text-sm text-muted">
                    <bdi dir="ltr">{entry.points}</bdi> {t.pointsUnit}
                  </span>
                </li>
              ))}
            </ol>
            </>
          )}
        </Card>
      )}

      {/* My lessons — big warm cards */}
      <Card className={`animate-fade-up p-6 ${tab !== 'learn' ? 'hidden' : ''}`} style={{ animationDelay: '330ms' }}>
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
                  className="group overflow-hidden rounded-[2rem] border border-border bg-surface transition hover:border-accent/50 hover:shadow-lg"
                >
                  <Link to={`/watch/${m.id}`} className="block" aria-label={fmt(t.watchLessonAria, { title: m.title })}>
                    {/* Lesson thumb: accent-soft, not peach — peach hero is
                        once per screen (the greeting hero above). */}
                    <div className="relative flex h-32 items-center justify-center overflow-hidden bg-accent-soft">
                      <span className="cinema-word absolute -bottom-3 end-2 text-6xl" aria-hidden="true">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      <span className="bb-glow relative flex h-16 w-16 items-center justify-center rounded-full bg-accent shadow-lg transition group-hover:scale-110">
                        <PlayCircle className="h-9 w-9 text-on-accent" />
                      </span>
                      {duration && (
                        <span className="absolute bottom-2 end-2 rounded-full bg-surface/90 px-2.5 py-0.5 text-xs font-bold text-text ltr" dir="ltr">
                          {duration}
                        </span>
                      )}
                    </div>
                    <div className="p-5">
                      <p className="break-words text-base font-extrabold leading-snug text-text">{m.title}</p>
                      <p className="mt-1.5 text-xs text-muted">
                        {m.group_name ?? t.general}
                        {m.file_size_bytes !== null && m.file_size_bytes > 0
                          ? ` · ${formatFileSize(m.file_size_bytes, lang)}`
                          : ''}
                      </p>
                      <span className="bb-capsule bb-glow mt-4 inline-flex min-h-12 items-center gap-2 rounded-full bg-accent px-5 py-2 text-sm font-extrabold text-on-accent transition group-hover:bg-accent-strong">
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
      <Card className={`animate-fade-up p-6 ${tab !== 'learn' ? 'hidden' : ''}`} style={{ animationDelay: '345ms' }}>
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
          <p role="alert" className="mb-3 rounded-[1.5rem] border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger-soft-text">
            {hwError}
          </p>
        )}
        {hwSuccess && (
          <p role="status" className="mb-3 rounded-[1.5rem] border border-success/30 bg-success-soft px-4 py-3 text-sm text-success-soft-text">
            {hwSuccess}
          </p>
        )}
        {homeworkQ.isError ? (
          <ErrorBox message={homeworkQ.error instanceof Error ? apiErrorLabel(t, homeworkQ.error.message) : t.unknownError} onRetry={() => void homeworkQ.refetch()} />
        ) : homework.length === 0 ? (
          <EmptyState message={t.noHomeworkStudent} />
        ) : (
          <ul className="space-y-5">
            {homework.map((hw) => {
              const mine = mySubmissions[hw.id]
              const graded = mine?.status === 'graded'
              return (
                <li key={hw.id} className="border-b border-border pb-5 last:border-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="min-w-0 break-words font-extrabold text-text">{hw.title}</p>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        graded
                          ? 'bg-success-soft text-success-soft-text'
                          : mine
                            ? 'bg-warning-soft text-warning'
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
                    <p className="mt-2 break-words text-sm leading-relaxed text-text">{hw.description}</p>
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
                        submitHomework(hw)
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
      <Card className={`animate-fade-up p-6 ${tab !== 'account' ? 'hidden' : ''}`} style={{ animationDelay: '360ms' }}>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Wallet className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-extrabold text-text">{t.myFees}</h2>
          <span className="ms-auto rounded-full bg-accent-soft px-3 py-1.5 text-xs font-bold text-accent-soft-text">
            {t.totalBalance}: <bdi>{formatMoney(feesBalance, lang)}</bdi>
          </span>
        </div>
        {fees.length === 0 ? (
          <EmptyState message={t.noFeesStudent} />
        ) : (
          <div>
            {feesTotal > 0 && (
              <div className="mb-4">
                <div className="flex justify-between text-xs font-medium text-muted">
                  <span>{t.paidBare} <bdi>{formatMoney(feesTotal - feesBalance, lang)}</bdi></span>
                  <span>{t.total} <bdi>{formatMoney(feesTotal, lang)}</bdi></span>
                </div>
                <div className="bb-progress mt-2" aria-hidden="true">
                  <i style={{ width: `${Math.round(((feesTotal - feesBalance) / feesTotal) * 100)}%` }} />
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
                    <bdi>{formatMoney(f.amount, lang)}</bdi> · {t.paidBare} <bdi>{formatMoney(f.paid, lang)}</bdi> · {t.remainingBare} <bdi>{formatMoney(f.balance, lang)}</bdi>
                  </span>
                  {f.status !== 'paid' && (
                    <span className="flex flex-wrap items-start gap-2">
                      <Button
                        type="button"
                        className="min-h-12"
                        onClick={() => setPayFeeId(f.id)}
                      >
                        {t.vcPayTitle}
                      </Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {feesBalance > 0 && (
              <div className="mt-4 rounded-[2rem] border border-border bg-surface-muted p-5">
                <p className="font-bold text-text">
                  {t.howToPayTitle}
                </p>
                <p className="mt-1 text-sm text-muted">
                  {fmt(t.howToPayBodyStudent, { amount: formatMoney(feesBalance, lang) })}
                </p>
                {payWa && (
                  <a
                    href={payWa}
                    target="_blank"
                    rel="noreferrer"
                    className="bb-capsule mt-3 inline-flex min-h-12 items-center gap-2 rounded-full bg-whatsapp px-5 py-2 text-sm font-bold text-on-whatsapp transition hover:brightness-95"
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
                      <span className="font-bold text-success">
                        <bdi>{formatMoney(p.amount, lang)}</bdi>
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
      <Card className={`animate-fade-up p-6 ${tab !== 'account' ? 'hidden' : ''}`} style={{ animationDelay: '390ms' }}>
        <div className="mb-4 flex items-center gap-2">
          <CalendarCheck className="h-5 w-5 text-success" />
          <h2 className="text-lg font-extrabold text-text">{t.myAttendanceTitle}</h2>
          <span className="ms-auto rounded-full bg-surface-muted px-3 py-1.5 text-xs font-semibold text-muted">
            {t.attendanceLabel} <bdi dir="ltr">{pct(attendanceRate, lang)}</bdi>
          </span>
        </div>
        {records.length === 0 ? (
          <EmptyState message={t.noAttendanceStudent} />
        ) : (
          <ul className="divide-y divide-border">
            {records.slice(0, 5).map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 py-3 text-sm">
                <span className="min-w-0 break-words text-text">
                  {formatDate(r.session_date, lang)}{r.group_name ? <> · <bdi>{r.group_name}</bdi></> : null}
                </span>
                <span
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                    r.status === 'present'
                      ? 'bg-success-soft text-success-soft-text'
                      : r.status === 'late'
                        ? 'bg-warning-soft text-warning'
                        : 'bg-danger-soft text-danger-soft-text'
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
        <Star className="h-4 w-4 text-warning" />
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
